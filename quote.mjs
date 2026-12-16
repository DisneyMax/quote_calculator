// All booked money amounts are integer cents. Decimal usage stays exact
// until its cost line is booked, using half-up rounding.
function decimal(value, label) {
  const match = /^(\d+)(?:\.(\d{1,9}))?$/.exec(String(value));
  if (!match) throw new RangeError(`${label} must be a nonnegative decimal with up to nine decimal places`);
  const fraction = match[2] ?? "";
  return [BigInt(match[1] + fraction), 10n ** BigInt(fraction.length)];
}

function integer(value, label, minimum = 0) {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new RangeError(`${label} must be a safe integer of at least ${minimum}`);
  }
  return BigInt(value);
}

function cents(value) {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < -BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("Amount exceeds the supported currency range");
  }
  return Number(value);
}

function round(numerator, denominator) {
  return (2n * numerator + denominator) / (2n * denominator);
}

export function machineRate(profile, electricityCents) {
  const watts = integer(profile.watts, "Average watts");
  const electricity = integer(electricityCents, "Electricity rate");
  const maintenance = integer(profile.maintenanceCents, "Maintenance per hour");
  const replacement = integer(profile.replacementCents, "Replacement cost");
  const lifetime = integer(profile.lifetimeHours, "Lifetime hours");
  if (replacement && !lifetime) throw new RangeError("Enter lifetime hours to include replacement cost.");
  // Price per 100 hours retains precision for electricity and replacement rates.
  const power = round(watts * electricity, 10n);
  const wear = lifetime ? round(replacement * 100n, lifetime) : 0n;
  return { cents: cents(power + maintenance * 100n + wear), units: 6000 };
}

function decimalQuantity(numerator, scale) {
  const remainder = String(numerator % scale).padStart(String(scale).length - 1, "0").replace(/0+$/, "");
  return String(numerator / scale) + (remainder ? "." + remainder : "");
}

const squareMillimeters = new Map([
  ["sqft", 92903.04], ["squarefeet", 92903.04], ["squarefoot", 92903.04], ["ft2", 92903.04],
  ["sqin", 645.16], ["squareinches", 645.16], ["in2", 645.16],
  ["sqm", 1000000], ["squaremeters", 1000000], ["squaremetres", 1000000], ["m2", 1000000],
  ["sqcm", 100], ["squarecentimeters", 100], ["squarecentimetres", 100], ["cm2", 100],
  ["sqmm", 1], ["squaremillimeters", 1], ["squaremillimetres", 1], ["mm2", 1],
]);
const dimensionMillimeters = { mm: 1, cm: 10, in: 25.4 };

export function calculateCutArea({ length, width, pieces, dimensionUnit }, materialUnit) {
  const unit = materialUnit.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]/g, "");
  const squareUnit = squareMillimeters.get(unit);
  if (!squareUnit) throw new RangeError("This material is priced by a non-area unit. Choose leather priced by area.");
  if (!Number.isFinite(length) || length <= 0 || !Number.isFinite(width) || width <= 0 ||
      !Number.isSafeInteger(pieces) || pieces < 1 || !Object.hasOwn(dimensionMillimeters, dimensionUnit)) {
    throw new RangeError("Enter positive dimensions and a whole number of pieces.");
  }
  const scale = dimensionMillimeters[dimensionUnit];
  const area = (length * scale) * (width * scale) * pieces / squareUnit;
  if (!Number.isFinite(area) || area >= 1e15 || area < 0.0000000005) {
    throw new RangeError("The cut area is outside the supported range.");
  }
  return area.toFixed(9).replace(/0+$/, "").replace(/\.$/, "");
}

export function fitsSlot(row,material){
  const slot=row.slot;
  if(!slot||!material?.id||material.type!==slot.type||material.unit!==row.material?.unit)return false;
  return (slot.min==null||Number(material.weight)>=slot.min)&&(slot.max==null||Number(material.weight)>0&&Number(material.weight)<=slot.max);
}

export function materialParts(lines){
  return lines.flatMap(line=>line.parts??[line]);
}

// Split the total, including any batch waste, by finished item count. Round cumulative
// quantities to nine decimal places so the parts always add back to the original.
function allocateLine(line,quantity){
  const {slot,mix=[]}=line;
  if(!slot&&!mix.length)return line;
  if(!slot?.type||!["material","packaging"].includes(line.category)||!Array.isArray(mix)||
    [slot.min,slot.max].some(n=>n!=null&&(slot.type!=="leather"||!Number.isInteger(n*2)||n<1||n>16))||
    (slot.min??1)>(slot.max??16))throw new RangeError("Check the material type and leather weight range (1–16 oz).");
  const ids=new Set();
  const total=integer(quantity,"Items for material selection",1);
  let rest=total;
  for(const part of mix)rest-=integer(part.quantity,"Items per material",1);
  if(rest<1n)throw new RangeError("Leave at least one item for the first material or remove a split.");
  const [usage,scale]=decimal(line.totalUsage,"Material amount");
  let count=0n,used=0n;
  const parts=[{material:line.material,label:line.label,rate:line.rate,quantity:Number(rest)},...mix].map(part=>{
    if(!fitsSlot(line,part.material))throw new RangeError("Choose a matching material type, unit and leather weight.");
    if(ids.has(part.material.id))throw new RangeError("Choose each material only once per split.");
    ids.add(part.material.id);
    count+=BigInt(part.quantity);
    const end=round(usage*1000000000n*count,scale*total);
    const share=end-used;
    used=end;
    const [units,unitScale]=decimal(part.rate.units,"Rate quantity");
    if(!units)throw new RangeError("Rate quantity must be positive");
    const amount=round(share*integer(part.rate.cents,"Rate cost")*unitScale,units*1000000000n);
    const value=decimalQuantity(share,1000000000n);
    return {id:line.id,category:line.category,scope:"order",orderItemId:line.orderItemId,material:part.material,
      itemCount:part.quantity,label:part.label,rate:part.rate,count:1,usage:value,totalUsage:value,amountCents:cents(amount),minutes:0};
  });
  if(!mix.length)return line;
  return {...line,parts,amountCents:cents(parts.reduce((n,p)=>n+BigInt(p.amountCents),0n))};
}

export function calculateQuote({ items, quantity, batch, recipe, priceCents, setupCents = 0,
  discountCents = 0, shippingCents = 0, shippingChargeCents = 0, feeBasisPoints = 0, fixedFeeCents = 0 }) {
  const sellable = integer(quantity, "Quote quantity", 1);
  const expected = integer(batch.sellable, "Sellable units per run", 1);
  const started = integer(batch.started, "Started units per run", batch.sellable);
  const runs = (sellable + expected - 1n) / expected;
  const remainder = sellable % expected;
  let startedUnits = started * runs;
  if (remainder && batch.partialStarted != null) {
    const partial = integer(batch.partialStarted, "Started units in last run", Number(remainder));
    if (partial > started) throw new RangeError("Last run cannot start more units than a full run");
    startedUnits = started * (runs - 1n) + partial;
  }
  const price = integer(priceCents, "Selling price");
  const setup = integer(setupCents, "Setup charge");
  const discount = integer(discountCents, "Discount");
  const shipping = integer(shippingCents, "Seller-paid shipping");
  const shippingCharge = integer(shippingChargeCents, "Shipping charged to customer");
  const feeRate = integer(feeBasisPoints, "Fee basis points");
  const fixedFee = integer(fixedFeeCents, "Fixed fee");
  if (feeRate > 10000n) throw new RangeError("Fee cannot exceed 100%");

  const itemCounts=new Map((items??[]).map(i=>[i.id,i.quantity]));
  const ids = new Set();
  const lines = recipe.map(row => {
    if (!row.id || ids.has(row.id)) throw new RangeError("Recipe rows require unique IDs");
    ids.add(row.id);
    const counts = { order: 1n, batch: runs, sellableUnit: sellable, startedUnit: startedUnits };
    if (!Object.hasOwn(counts, row.scope)) throw new RangeError(`Unknown scope: ${row.scope}`);
    const count = counts[row.scope];
    const [usage, usageScale] = decimal(row.usage, "Usage");
    const [rateUnits, rateScale] = decimal(row.rate.units, "Rate quantity");
    if (rateUnits === 0n) throw new RangeError("Rate quantity must be positive");
    const rateCents = integer(row.rate.cents, "Rate cost");
    const amount = round(usage * count * rateCents * rateScale, usageScale * rateUnits);
    if(row.parts!==undefined)throw new RangeError("Unexpected material breakdown.");
    return allocateLine({ ...row, count: cents(count), amountCents: cents(amount), totalUsage: decimalQuantity(usage * count, usageScale),
      minutes: ["machine", "labor", "ownerLabor"].includes(row.category) ? Number(usage * count) / Number(usageScale) : 0 },itemCounts.get(row.orderItemId)??quantity);
  });

  const production = lines.reduce((total, line) => total + BigInt(line.amountCents), 0n);
  const itemSubtotal = items ? items.reduce((sum,item)=>sum+integer(item.priceCents,"Item price")*integer(item.quantity,"Item quantity",1),0n) : price * sellable;
  const revenue = itemSubtotal + setup + shippingCharge - discount;
  if (revenue < 0n) throw new RangeError("Discount exceeds the customer subtotal");
  const fee = round(revenue * feeRate, 10000n) + fixedFee;
  const profit = revenue - production - shipping - fee;
  return {
    runs: cents(runs),
    startedUnits: cents(startedUnits),
    lines,
    itemSubtotalCents: cents(itemSubtotal),
    setupCents: cents(setup),
    discountCents: cents(discount),
    shippingChargeCents: cents(shippingCharge),
    customerTotalCents: cents(revenue),
    productionCents: cents(production),
    shippingCents: cents(shipping),
    feeCents: cents(fee),
    profitCents: cents(profit),
    profitPerUnitCents: cents(profit) / quantity,
    actualMargin: revenue === 0n ? null : Number(profit) / Number(revenue),
  };
}

// Solve against the configured order-level fee and check the booked result.
export function solvePrice(quote, targetBasisPoints) {
  if(quote.items) throw new RangeError("Set individual prices below. The target margin applies to the whole order.");
  const target = integer(targetBasisPoints, "Target margin");
  const fee = integer(quote.feeBasisPoints, "Fee basis points");
  const denominator = 10000n - target - fee;
  if (denominator <= 0n) throw new RangeError("Target margin plus percentage fee must be below 100%");
  const costs = calculateQuote({ ...quote, priceCents: 0, setupCents: 0, discountCents: 0, shippingChargeCents: 0 });
  const fixed = BigInt(costs.productionCents) + BigInt(costs.shippingCents) + BigInt(costs.feeCents);
  const adjustment = BigInt(quote.setupCents ?? 0) + BigInt(quote.shippingChargeCents ?? 0) - BigInt(quote.discountCents ?? 0);
  const quantity = BigInt(quote.quantity);
  // Allow for up to half a cent of percentage-fee rounding if needed.
  for (const allowance of [0n, fee ? 5000n : 0n]) {
    const requiredRevenue = (fixed * 10000n + allowance + denominator - 1n) / denominator;
    const requiredSales = (requiredRevenue < 1n ? 1n : requiredRevenue) - adjustment;
    const priceCents = cents(requiredSales > 0n ? (requiredSales + quantity - 1n) / quantity : 0n);
    const result = calculateQuote({ ...quote, priceCents });
    if (BigInt(result.profitCents) * 10000n >= BigInt(result.customerTotalCents) * target) return priceCents;
  }
  throw new RangeError("Unable to meet that margin target");
}

export function quoteWorkflowStage(quote) {
  if (!quote.final) return "draft";
  if (quote.cancelledAt) return "cancelled";
  if (quote.completedAt || quote.stockRecordedAt) return "completed";
  if (quote.acceptedAt) return "accepted";
  return quote.sentAt ? "sent" : "ready";
}

export function advanceQuoteWorkflow(quote, next, date = new Date().toISOString()) {
  const stage = quoteWorkflowStage(quote);
  if (stage === "ready" && next === "sent") return { ...quote, sentAt: date };
  if ((stage === "ready" || stage === "sent") && next === "accepted") return { ...quote, acceptedAt: date };
  if (stage === "accepted" && next === "cancelled") return { ...quote, cancelledAt: date, pendingStock:false };
  if (stage === "accepted" && next === "completed") return { ...quote, completedAt: date };
  throw new RangeError("This quote cannot move to that status.");
}

export function calculateActualJob(input, amounts, selections={}) {
  const estimated = calculateQuote(input);
  const actual = calculateQuote({ ...input, recipe: input.recipe.map(row => {
    if (!Object.hasOwn(amounts, row.id)) throw new RangeError("Enter an actual quantity for every cost line.");
    const choice=Object.hasOwn(selections,row.id)?selections[row.id]:null;
    if(choice&&!row.slot)throw new RangeError("Only configurable materials can be substituted.");
    const selected=choice?{material:choice.material,label:choice.label,rate:choice.rate,mix:choice.mix??[]}:{};
    if(choice&&choice.material?.unit!==row.material.unit)throw new RangeError("Use the original material unit.");
    return { ...row,...selected, scope: "order", usage: amounts[row.id] };
  }) });
  return { estimated, actual, costDifferenceCents: actual.productionCents - estimated.productionCents };
}

export function applyActualsToRecipe(template, job, amounts) {
  const { estimated } = calculateActualJob(job, amounts);
  const jobLines = new Map(estimated.lines.map(line => [line.id, line]));
  let changed = 0;
  const recipe = template.recipe.map(row => {
    const line = jobLines.get(row.id);
    if (!line || line.mix?.length || row.scope !== line.scope || row.category !== line.category ||
        row.material?.id !== line.material?.id || row.material?.unit !== line.material?.unit || !line.count) return row;
    const [total, scale] = decimal(amounts[row.id], "Actual quantity");
    const usage = decimalQuantity(round(total * 1000000000n, scale * BigInt(line.count)), 1000000000n);
    const [previous, previousScale] = decimal(row.usage, "Recipe quantity");
    if (usage === decimalQuantity(previous, previousScale)) return row;
    changed++;
    const { cutArea, ...rest } = row;
    return { ...rest, usage };
  });
  return { recipe, changed };
}

// Job economics use the agreed order value. Cash collection is tracked separately.
export function jobEconomics(job, recorded=job.actualJob) {
  const {input}=job;
  const {estimated,actual}=calculateActualJob(input,recorded.amounts,recorded.selections);
  // Supplemental runs are already deducted. Only include them in economic results.
  const extraLines=(job.unquoted??[]).filter(entry=>!entry.undoneAt).flatMap(entry=>
    calculateQuote({quantity:1,batch:{started:1,sellable:1},priceCents:0,recipe:entry.lines}).lines.map(line=>({
      ...line,orderItemId:null,extraId:entry.id,label:entry.product+" · "+(line.label||line.category)
    })));
  const extraCost=extraLines.reduce((n,line)=>n+line.amountCents,0);
  actual.lines.push(...extraLines);
  actual.productionCents+=extraCost;
  integer(actual.productionCents,"Production total");
  actual.profitCents-=extraCost;
  actual.profitPerUnitCents=actual.profitCents/input.quantity;
  actual.actualMargin=actual.customerTotalCents?actual.profitCents/actual.customerTotalCents:null;
  const charged={...input,shippingChargeCents:(input.shippingChargeCents??0)+(job.additionalShippingCents??0)};
  const order=calculateQuote(charged);
  const payments=job.payments??(job.payment?[job.payment]:[]);
  const paid=payments.reduce((sum,p)=>sum+p.cents,0);
  const tax=payments.reduce((sum,p)=>sum+Math.sign(p.cents)*(p.book?.tax??0),0);
  const revenue=order.customerTotalCents-tax;
  const recordedFees=payments.reduce((sum,p)=>sum+(p.book?.fee??0),0);
  const paidFeesKnown=paid===order.customerTotalCents && recordedFees>0;
  const shipping=recorded.shippingCents??order.shippingCents;
  const fees=recorded.feeCents??(paidFeesKnown?recordedFees:order.feeCents);
  integer(shipping,"Job shipping");
  integer(fees,"Job fees");
  const profit=revenue-actual.productionCents-shipping-fees;
  const sum=(quote,types,key)=>quote.lines.reduce((s,l)=>s+(types.includes(l.category)?l[key]:0),0);
  const ownerCost=sum(actual,["ownerLabor"],"amountCents");
  const ownerMinutes=sum(actual,["ownerLabor"],"minutes");
  const ownerEarnings=ownerMinutes?profit+ownerCost:0;
  const materials=q=>sum(q,["material","packaging"],"amountCents");
  const minutes=q=>sum(q,["labor","ownerLabor"],"minutes");
  const machine=q=>sum(q,["machine"],"minutes");
  const differences=actual.lines.flatMap((group,i)=>{
    const before=estimated.lines[i]?materialParts([estimated.lines[i]]):[];
    const after=materialParts([group]);
    const ids=new Set([...before,...after].map(l=>l.material?.id));
    return [...ids].map(id=>{
      const old=before.find(l=>l.material?.id===id);
      const current=after.find(l=>l.material?.id===id);
      const line=current??old;
      const quoted=old?.totalUsage??"0",used=current?.totalUsage??"0";
      return {label:line.label||line.category,category:line.category,
        unit:line.material?.unit||(["labor","ownerLabor","machine"].includes(line.category)?"min":"units"),
        quoted,used,delta:Number(used)-Number(quoted),cost:(current?.amountCents??0)-(old?.amountCents??0)};
    });
  }).filter(row=>row.delta!==0||row.cost!==0);
  return {job,estimated,actual,extraCost,revenue,profit,shipping,fees,tax,
    shippingSource:recorded.shippingCents==null?"quoted":"recorded",
    feeSource:recorded.feeCents!=null?"recorded":paidFeesKnown?"payments":"estimated",
    outstanding:order.customerTotalCents-paid,
    margin:revenue>0?profit/revenue:null,
    ownerCost,ownerMinutes,ownerEarnings,hourly:ownerMinutes?ownerEarnings*60/ownerMinutes:null,
    profitDelta:profit-estimated.profitCents,
    materialDelta:materials(actual)-materials(estimated),
    laborDelta:minutes(actual)-minutes(estimated),
    machineDelta:machine(actual)-machine(estimated),differences};
}

export function costComparison(result) {
  const {estimated,actual}=result;
  const sum=(quote,categories,key)=>quote.lines.reduce((total,line)=>
    total+(categories.includes(line.category)?line[key]:0),0);
  const row=(label,quoted,used,unit="money")=>({label,quoted,used,delta:used-quoted,unit});
  const category=(label,types,time=false)=>{
    const key=time?"minutes":"amountCents";
    return row(label,sum(estimated,types,key),sum(actual,types,key),time?"minutes":"money");
  };
  return [
    category("Materials and packaging",["material","packaging"]),
    category("Labor time",["ownerLabor","labor"],true),
    category("Labor cost",["ownerLabor","labor"]),
    category("Machine time",["machine"],true),
    category("Machine cost",["machine"]),
    row("Production cost",estimated.productionCents,actual.productionCents),
    row("Seller shipping",estimated.shippingCents,result.shipping),
    row("Selling fees",estimated.feeCents,result.fees),
    row("Profit",estimated.profitCents,result.profit)
  ];
}

export function summarizeJobs(rows) {
  const sum=key=>rows.reduce((s,r)=>s+r[key],0);
  const revenue=sum("revenue"),profit=sum("profit"),ownerMinutes=sum("ownerMinutes");
  const units=rows.reduce((s,r)=>s+r.job.input.quantity,0);
  return {count:rows.length,units,revenue,profit,margin:revenue>0?profit/revenue:null,
    perItem:units?profit/units:null,ownerMinutes,hourly:ownerMinutes?sum("ownerEarnings")*60/ownerMinutes:null,
    profitDelta:sum("profitDelta"),materialDelta:sum("materialDelta"),laborDelta:sum("laborDelta"),
    machineDelta:sum("machineDelta"),outstanding:sum("outstanding")};
}

export function productResults(row){
  if(!row.job.input.items) return [row];
  return itemResults(row.job.input,row.actual,row.profit,row.revenue).map(part=>{
    const owner=row.actual.lines.filter(line=>line.orderItemId===part.item.id && line.category==="ownerLabor");
    const ownerMinutes=part.extraMinutes+owner.reduce((sum,line)=>sum+line.minutes,0);
    const ownerCost=part.extraOwner+owner.reduce((sum,line)=>sum+line.amountCents,0);
    return {...row,job:{...row.job,input:part.item},profit:part.profit,revenue:part.revenue,ownerMinutes,
      ownerEarnings:ownerMinutes?part.profit+ownerCost:0};
  });
}

export function rankProducts(rows) {
  const products=new Map();
  for(const row of rows.flatMap(productResults)) {
    const name=row.job.input.product.trim()||"Untitled product";
    if(!products.has(name)) products.set(name,[]);
    products.get(name).push(row);
  }
  return [...products].map(([name,group])=>({name,...summarizeJobs(group)}))
    .sort((a,b)=>b.profit-a.profit || a.name.localeCompare(b.name));
}

// Retain the original selling terms for a repeat order. Strip customer-specific data.
export function repeatPrice(job,target=job.input.targetBasisPoints) {
  const {input,actualJob}=job;
  if(input.items) throw new RangeError("Duplicate this order to adjust individual prices.");
  const {recipe}=applyActualsToRecipe(input,input,actualJob.amounts);
  const {customer,shippingDestinations,depositTerms,additionalShippingCents,...terms}=input;
  const repeat={...terms,recipe,shippingCents:actualJob.shippingCents??input.shippingCents??0,targetBasisPoints:target};
  if(!calculateQuote(repeat).productionCents) throw new RangeError("Add production costs before pricing a repeat order.");
  const priceCents=solvePrice(repeat,target);
  return {...repeat,priceCents};
}

// Each item retains its own batch rules and rate snapshots. The combined recipe
// uses whole-order quantities so reservations, actuals and forecasts share one ledger.
export function orderItem(input,id){
  const {product,quantity,priceCents,recipe,batch,useBatches,recipeId,variantId}=input;
  return {id,product,quantity,priceCents,recipe,batch,useBatches,recipeId,variantId,
    description:input.customer?.description??"",photo:input.customer?.photo};
}

export function combineItems(base,extras){
  if(!extras.length) return base;
  const {recipeId,variantId,...order}=base;
  const items=[orderItem(base,"first"),...extras];
  const recipe=[];
  const ids=new Set();
  let quantity=0;
  for(const item of items){
    if(typeof item.id!=="string"||!item.id||ids.has(item.id)||!item.product?.trim()) throw new RangeError("Give each order item a name and unique ID.");
    ids.add(item.id);
    if(item.items || !Array.isArray(item.recipe) || typeof item.description!=="string") throw new RangeError("Check order item details.");
    quantity+=item.quantity;
    const result=calculateQuote(item);
    for(const [i,line] of result.lines.entries()){
      const {cutArea,...row}=item.recipe[i];
      recipe.push({...row,id:JSON.stringify([item.id,line.id]),orderItemId:item.id,
        label:item.product+" · "+(line.label||line.category),scope:"order",usage:line.totalUsage});
    }
  }
  const customer={...base.customer};
  delete customer.photo;
  delete customer.description;
  return {...order,customer,items,recipe,quantity,priceCents:0,product:items.map(i=>i.product).join(" + "),
    useBatches:false,batch:{started:1,sellable:1}};
}

export function firstItem(order){
  if(!order.items) return order;
  const {items,...terms}=order;
  const {id,description,photo,...first}=items[0];
  return {...terms,...first,customer:{...terms.customer,description,photo}};
}

export function validateOrder(order){
  if(!order.items) return;
  if(!Array.isArray(order.items)||order.items.length<2||order.items.some(i=>i.items)) throw Error("Invalid order items.");
  const rebuilt=combineItems(firstItem(order),order.items.slice(1));
  if(order.product!==rebuilt.product || order.quantity!==rebuilt.quantity ||
    JSON.stringify(order.recipe)!==JSON.stringify(rebuilt.recipe)) throw Error("Order items and production recipe do not match.");
  if(order.shippingDestinations){
    const totals=order.items.map(()=>0);
    for(const dest of order.shippingDestinations){
      if(!Array.isArray(dest.allocations)||dest.allocations.length!==totals.length ||
        dest.allocations.some(n=>!Number.isSafeInteger(n)||n<0)||
        dest.allocations.reduce((a,b)=>a+b,0)!==dest.quantity) throw new RangeError("Check the item counts at each destination.");
      dest.allocations.forEach((n,i)=>totals[i]+=n);
    }
    order.items.forEach((item,i)=>{
      if(totals[i]!==item.quantity) throw new RangeError(item.product+" · assigned "+totals[i]+" of "+item.quantity+" items to destinations.");
    });
  }
}

export function itemResults(input,quote=calculateQuote(input),profit=quote.profitCents,revenue=quote.customerTotalCents){
  let weight=0,allocated=0,booked=0;
  const extras=quote.lines.filter(l=>l.extraId);
  const owner=extras.filter(l=>l.category==="ownerLabor");
  const additional=extras.reduce((n,l)=>n+l.amountCents,0);
  const extraLabor=owner.reduce((n,l)=>n+l.amountCents,0);
  const extraTime=owner.reduce((n,l)=>n+l.minutes,0);
  const shared=profit+quote.productionCents-quote.itemSubtotalCents;
  const denominator=quote.itemSubtotalCents||input.quantity;
  return input.items.map(item=>{
    const sale=item.quantity*item.priceCents;
    weight+=quote.itemSubtotalCents?sale:item.quantity;
    const target=Math.round(shared*weight/denominator);
    const targetRevenue=Math.round(revenue*weight/denominator);
    const basis=quote.itemSubtotalCents?sale:item.quantity;
    const share=n=>Math.round(n*weight/denominator)-Math.round(n*(weight-basis)/denominator);
    const extraMinutes=extraTime*basis/denominator,extraOwner=share(extraLabor);
    const cost=share(additional)+quote.lines.filter(l=>l.orderItemId===item.id).reduce((n,l)=>n+l.amountCents,0);
    const amount=sale-cost+target-allocated;
    const net=targetRevenue-booked;
    allocated=target;
    booked=targetRevenue;
    return {item,sale,cost,extraMinutes,extraOwner,profit:amount,revenue:net,margin:net>0?amount/net:null};
  });
}

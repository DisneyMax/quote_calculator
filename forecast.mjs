import {calculateQuote} from "./quote.mjs";
const percent=new Intl.NumberFormat("en-US",{style:"percent",maximumFractionDigits:2});
export function monthly(plan) {
  const adminRate = plan.adminRate ?? 0;
  if (typeof plan.name !== "string" || !Array.isArray(plan.orders) || !Number.isFinite(plan.admin) ||
      plan.admin < 0 || ![plan.overhead, plan.marketing, plan.savings, plan.reserve, adminRate]
        .every(value => Number.isSafeInteger(value) && value >= 0) || plan.savings > 10000 || plan.reserve > 10000) {
    throw new RangeError("Invalid monthly plan inputs.");
  }
  const categories = new Map();
  const productionDetail = [];
  let revenue = 0, production = 0, selling = 0, labor = 0, owner = 0, machine = 0;
  const contributions = [];
  for (const { quote, count } of plan.orders) {
    if (!Number.isSafeInteger(count) || count < 0) throw new RangeError("Order counts must be nonnegative whole numbers.");
    const result = calculateQuote(quote);
    revenue += result.customerTotalCents * count;
    production += result.productionCents * count;
    selling += (result.feeCents + result.shippingCents) * count;
    labor += result.lines.filter(line => line.category === "labor").reduce((sum, line) => sum + line.minutes, 0) * count;
    owner += result.lines.filter(line => line.category === "ownerLabor").reduce((sum, line) => sum + line.minutes, 0) * count;
    machine += result.lines.filter(line => line.category === "machine").reduce((sum, line) => sum + line.minutes, 0) * count;
    for (const line of result.lines) {
      const amount = line.amountCents * count;
      categories.set(line.category, (categories.get(line.category) ?? 0) + amount);
      productionDetail.push([quote.product, quote.channel, line.category, line.label, count, line.count,
        line.usage, line.rate.cents, line.rate.units, amount]);
    }
    contributions.push([`${quote.product} · ${quote.channel}`, result.profitCents * count]);
  }
  const adminCost = adminRate ? calculateQuote({
    quantity: 1, batch: { started: 1, sellable: 1 }, priceCents: 0,
    recipe: [{ id: "admin", scope: "order", usage: plan.admin.toFixed(6), rate: { cents: adminRate, units: 1 } }],
  }).productionCents : 0;
  const {allocations, extra, warnings, groups, volume} = allocate(plan,contributions);
  if (![revenue, production, selling, extra + plan.marketing + selling + plan.overhead + production + adminCost]
    .every(Number.isSafeInteger)) throw new RangeError("Monthly amounts exceed the supported range.");
  const gross = revenue - production;
  const contribution = gross - selling - plan.marketing - extra;
  const operating = contribution - plan.overhead - adminCost;
  const allocation = (base, rate) => Number((BigInt(base) * BigInt(rate) + 5000n) / 10000n);
  const savings = allocation(revenue, plan.savings);
  const reserve = allocation(Math.max(operating, 0), plan.reserve);
  const unpaid = (categories.get("ownerLabor") ?? 0) + adminCost;
  const cash = operating + unpaid - savings - reserve;
  if (!Number.isSafeInteger(cash)) throw new RangeError("Monthly cash exceeds the supported range.");
  return { sellingCostTotal:plan.marketing+extra, allocations, warnings, groups, volume, contributions, productionDetail, overview: { revenue, operating, cash, ownerHours: owner / 60 + plan.admin, adminCost }, hours: [["Paid production hours", labor / 60], ["Owner production hours", owner / 60], ["Machine hours", machine / 60], ["Owner admin hours", plan.admin]],
    statement: [["Revenue", revenue],
      ...Object.entries({ material: "Materials", packaging: "Packaging", machine: "Machine cost",
        labor: "Paid production labor", ownerLabor: "Imputed owner production labor" }).map(([id, label]) => [label, categories.get(id) ?? 0]),
      ["Production COGS", production], ["Gross profit", gross],
      ["Fees and seller-paid shipping", selling], ["Shared selling costs", plan.marketing],
      ...(plan.costs||[]).filter(c=>!c.included).map(c=>[c.name,c.amount]),
      ["Contribution after selling costs", contribution], ["Overhead", plan.overhead], ["Imputed owner admin labor", adminCost],
      ["Operating profit", operating], ["Add back unpaid owner labor", unpaid],
      [`Savings (${percent.format(plan.savings / 10000)} of revenue)`, savings],
      [`Tax reserve (${percent.format(plan.reserve / 10000)} of positive operating profit)`, reserve], ["Planned cash remaining", cash]],
  };
}


function allocate(plan,contributions) {
  const warnings=[], allocations=[], volume=[], groups=[];
  let extra=0;
  const rows=plan.orders.map(({quote,count},index)=>{
    const lines=calculateQuote(quote).lines;
    const hours=types=>lines.filter(l=>types.includes(l.category)).reduce((s,l)=>s+l.minutes*count/60,0);
    volume.push([quote.product+" · "+quote.channel,quote.quantity,count,count*quote.quantity,hours(["ownerLabor"]),hours(["machine"])]);
    return {quote,count,index,labor:hours(["ownerLabor","labor"]),machine:hours(["machine"])};
  });
  const shared={name:"Shared selling costs",basis:"Shared",amount:plan.marketing};
  for(const cost of [shared,...(plan.costs||[])]){
    const {name,basis,target,amount,kind,acquired,capacity}=cost;
    if(!name?.trim()||!Number.isSafeInteger(amount)||amount<0||!["Shared","channel","product"].includes(basis))
      throw Error("Name each cost and check its amount and allocation.");
    if(cost.included){
      warnings.push(name+" · Included in quote fees or shipping. No extra expense.");
      continue;
    }
    if(cost!==shared) extra+=amount;
    const selected=rows.filter(r=>r.count&&(basis==="Shared"||r.quote[basis]===target));
    const count=selected.reduce((s,r)=>s+r.count,0);
    if(!count && basis!=="Shared") throw Error("Choose an active order type for "+name+".");
    if(!count && amount) allocations.push([name+" · Unassigned",amount]);
    let allocated=0, orders=0;
    for(const r of selected){
      orders+=r.count;
      const part=Number(BigInt(amount)*BigInt(orders)/BigInt(count))-allocated;
      allocated+=part;
      contributions[r.index][1]-=part;
      if(amount) allocations.push([name+" → "+contributions[r.index][0],part]);
    }
    if(kind==="Advertising"){
      if(!acquired) warnings.push(name+" · Add estimated acquired orders for cost per acquisition.");
      else if(!Number.isSafeInteger(acquired)||acquired<0) throw Error("Check acquired orders.");
      else warnings.push(name+" · $"+(amount/100/acquired).toFixed(2)+" per acquired order"+(acquired>count?" · exceeds forecast orders":""));
    }
    if(kind==="Event"){
      const units=selected.reduce((s,r)=>s+r.count*r.quote.quantity,0);
      const time=selected.reduce((s,r)=>s+r.labor+r.machine,0);
      warnings.push(name+" · "+count+" orders · "+units+" units · "+time.toFixed(2)+" production hours"+
        (capacity==null?" · Add available production hours": " of "+capacity+" available"+(time>capacity?" · Over capacity":"")));
    }
  }
  for(const key of ["channel","product"]){
    const totals=new Map();
    for(const r of rows) totals.set(r.quote[key],(totals.get(r.quote[key])||0)+contributions[r.index][1]);
    for(const [label,value] of totals) groups.push([key+" · "+label,value]);
  }
  return {warnings,allocations,extra,groups,volume};
}

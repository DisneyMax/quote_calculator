import { materialParts, calculateQuote, quoteWorkflowStage } from "./quote.mjs";

function scaled(value, precision = 6) {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(value));
  if (!match || (match[2]?.length ?? 0) > precision) throw new Error("Enter a nonnegative quantity with up to six decimal places.");
  return BigInt(match[1] + (match[2] ?? "").padEnd(precision, "0"));
}

function quantity(value, precision = 6) {
  const factor = 10n ** BigInt(precision);
  const fraction = String(value % factor).padStart(precision, "0").replace(/0+$/, "");
  return String(value / factor) + (fraction ? "." + fraction : "");
}

export function receiptKey(source) {
  return source?.vendor && source?.order ? JSON.stringify([source.vendor, source.order]) : "";
}

export function belowStockThreshold(item) {
  return Number(item.stock) <= Number(item.lowStock ?? 0);
}

export function matchesMaterialSearch(item, typeLabel, sources, words) {
  const fields = [item.name, typeLabel, item.cut, item.weight,
    ...sources.flatMap(source => [source.vendor, source.sku, source.description, source.order])];
  const searchable = fields.filter(Boolean).join(" ").toLowerCase();
  return words.every(word => searchable.includes(word));
}

export function canonicalStockUnit(unit) {
  return /^meteres?$/i.test(unit?.trim() ?? "") ? "meters" : unit;
}

const unitConversions = new Map([
  ["sq ft", ["area", 9290304n]], ["sq in", ["area", 64516n]], ["sq m", ["area", 100000000n]],
  ["sq cm", ["area", 10000n]], ["sq mm", ["area", 100n]],
  ["meters", ["length", 1000000n]], ["cm", ["length", 10000n]], ["mm", ["length", 1000n]],
  ["in", ["length", 25400n]], ["ft", ["length", 304800n]],
  ["grams", ["mass", 1n]], ["kg", ["mass", 1000n]],
]);
const conversionAliases = new Map([
  ["ft2", "sq ft"], ["in2", "sq in"], ["m2", "sq m"], ["cm2", "sq cm"], ["mm2", "sq mm"],
  ["m", "meters"], ["meter", "meters"], ["metre", "meters"], ["metres", "meters"], ["g", "grams"], ["gram", "grams"],
]);

function conversionUnit(value) {
  const unit = canonicalStockUnit(value).trim().toLowerCase().replaceAll("²", "2");
  return conversionAliases.get(unit) ?? unit;
}

export function convertStockQuantity(value, from, to, precision = 6) {
  const source = conversionUnit(from);
  const target = conversionUnit(to);
  if (source === target) return String(value);
  const a = unitConversions.get(source);
  const b = unitConversions.get(target);
  if (!a || !b || a[0] !== b[0]) {
    throw new Error("These units cannot be converted. Create a separate material for the new unit.");
  }
  const original = scaled(value, precision);
  const numerator = original * a[1];
  const converted = (2n * numerator + b[1]) / (2n * b[1]);
  if (original > 0n && converted === 0n) throw new Error("The converted quantity is too small to store in that unit.");
  return quantity(converted, precision);
}

export function convertMaterialUnit(item, unit) {
  const converted = { ...item, unit };
  for (const key of ["purchase", "purchaseUpper", "stock", "stockUpper", "lowStock"]) {
    if (item[key] != null) converted[key] = convertStockQuantity(item[key], item.unit, unit);
  }
  return converted;
}

// Reservations are derived from saved jobs, never written as stock movements.
export function reservesStock(job) {
  const stage = quoteWorkflowStage(job);
  return !job.stockRecordedAt && !job.actualJob &&
    (stage === "accepted" || (stage === "completed" && job.pendingStock === true));
}

// Keep overrides in the unit used when edited. Reuse normal conversion on each read.
export function reservationNeeds(job, materials, reservations) {
  const lines = materialParts(calculateQuote(job.input).lines);
  const edits = job.reservationOverrides ?? [];
  if (!Array.isArray(edits)) throw Error("Invalid material reservations.");
  const changed = new Map();
  for (const edit of edits) {
    if (!edit?.id || !lines.some(line=>line.material?.id===edit.id) || changed.has(edit.id) ||
        typeof edit.unit!=="string" || !edit.unit.trim() || typeof edit.amount!=="string") {
      throw Error("Check the job’s reservation materials and units.");
    }
    const amount=quantity(scaled(edit.amount,9),9);
    changed.set(edit.id,{material:{id:edit.id,unit:edit.unit},totalUsage:amount,label:edit.label});
  }
  const adjusted=lines.filter(line=>!changed.has(line.material?.id)).concat([...changed.values()]);
  return quoteMaterialNeeds(adjusted,materials,reservations,job.id);
}

export function reservationIndex(jobs, materials) {
  const index = new Map();
  for (const job of jobs) {
    if (!reservesStock(job)) continue;
    const needs = reservationNeeds(job, materials);
    for (const need of needs) {
      if (!index.has(need.id)) index.set(need.id, []);
      index.get(need.id).push({ job, amount: need.required, unit: need.unit, compatible: need.matchingUnit });
    }
  }
  return index;
}

export function stockPosition(item, reservations, excludeJob) {
  const holds = (reservations?.get(item.id) ?? []).filter(hold => hold.job.id !== excludeJob);
  const reserved = holds.reduce((sum, hold) => hold.compatible ? sum + scaled(hold.amount, 9) : sum, 0n);
  const lower = scaled(item.stock, 9) - reserved;
  const upper = scaled(item.stockUpper ?? item.stock, 9) - reserved;
  const unknown = holds.some(hold => !hold.compatible);
  return {
    holds, unknown, reserved: quantity(reserved, 9),
    available: quantity(lower > 0n ? lower : 0n, 9),
    availableUpper: upper > 0n && upper > lower ? quantity(upper, 9) : undefined,
    shortage: lower < 0n ? quantity(-lower, 9) : "0",
    low: unknown || lower <= scaled(item.lowStock || "0", 9)
  };
}

export function quoteMaterialNeeds(lines, materials, reservations, excludeJob) {
  const stock = new Map(materials.map(item => [item.id, item]));
  const needs = new Map();
  for (const line of materialParts(lines)) {
    if (!line.material?.id) continue;
    const use = scaled(line.totalUsage, 9);
    if (!use) continue;
    const { id } = line.material;
    let unit = line.material.unit;
    let converted = line.totalUsage;
    const item = stock.get(id);
    if (item && canonicalStockUnit(unit) !== canonicalStockUnit(item.unit)) {
      try {
        converted = convertStockQuantity(converted, unit, item.unit, 9);
        unit = item.unit;
      } catch { /* An incompatible or unrepresentable quantity is flagged below. */ }
    }
    const key = JSON.stringify([id, canonicalStockUnit(unit)]);
    const entry = needs.get(key) ?? { id, unit, label: line.label, use: 0n };
    entry.use += scaled(converted, 9);
    needs.set(key, entry);
  }
  return Array.from(needs.values(), ({ id, unit, label, use }) => {
    const item = stock.get(id);
    const matchingUnit = canonicalStockUnit(item?.unit) === canonicalStockUnit(unit);
    let availability = "unavailable";
    const position = item && stockPosition(item, reservations, excludeJob);
    if (matchingUnit && !position.unknown) {
      const lower = scaled(position.available, 9);
      const upper = scaled(position.availableUpper ?? position.available, 9);
      availability = use <= lower ? "enough" : use <= upper || item.stockPlus ? "possible" : "short";
    }
    return { id, unit, label: item?.name ?? label, item, matchingUnit, availability, position,
      required: quantity(use, 9), movementQuantity: quantity((use + 500n) / 1000n) };
  });
}

export function applyQuoteUsage(materials, uses, product, date) {
  const next = new Map(materials.map(item => [item.id, item]));
  let recorded = false;
  for (const { id, unit, amount } of uses) {
    if (scaled(amount) === 0n) continue;
    const item = next.get(id);
    if (!item || canonicalStockUnit(item.unit) !== canonicalStockUnit(unit)) throw new Error("A material is missing or its unit has changed. Check the library before recording its usage.");
    try {
      next.set(id, recordStock(item, { kind: "use", amount, note: product, date }));
      recorded = true;
    } catch (error) {
      throw new Error(`${item.name}: ${error.message}`);
    }
  }
  if (!recorded) throw new Error("Enter at least one amount used.");
  return Array.from(next.values());
}

export function recordStock(item, { kind, amount, upper, plus, partial = false, note = "", source, date = new Date().toISOString() }) {
  const current = scaled(item.stock);
  const currentUpper = scaled(item.stockUpper ?? item.stock);
  const change = scaled(amount);
  const changeUpper = scaled(upper ?? amount);
  if (!["receive", "use", "adjust"].includes(kind)) throw new Error("Choose a stock movement type.");
  if (kind !== "adjust" && change === 0n) throw new Error("Enter a quantity greater than zero.");
  if (upper != null && (item.type !== "leather" || changeUpper <= change)) {
    throw new Error("The upper estimate must be greater than the lower estimate.");
  }
  if (plus && upper == null) throw new Error("Enter an upper estimate before marking it with a plus.");
  if (kind === "use" && change > current) throw new Error("Usage exceeds the available stock or its lower estimate.");
  const orderKey = kind === "receive" || kind === "adjust" ? receiptKey(source) : "";
  if (orderKey && item.movements?.some(movement => movement.orderKey === orderKey && !movement.partial)) {
    throw new Error("Stock was already received for this order.");
  }
  const next = kind === "adjust" ? change : kind === "receive" ? current + change : current - change;
  const nextUpper = kind === "adjust" ? changeUpper : kind === "receive" ? currentUpper + changeUpper : currentUpper - change;
  const nextPlus = kind === "adjust" ? plus : item.stockPlus || (kind === "receive" && plus);
  const result = { ...item, stock: quantity(next) };
  delete result.stockUpper;
  delete result.stockPlus;
  if (nextUpper > next) {
    result.stockUpper = quantity(nextUpper);
    result.stockPlus = Boolean(nextPlus);
  }
  const movement = { kind, amount: quantity(change), unit: item.unit, before: item.stock, after: result.stock, date, note };
  if (upper != null) movement.amountUpper = quantity(changeUpper);
  if (plus && upper != null) movement.amountPlus = true;
  if (item.stockUpper) { movement.beforeUpper = item.stockUpper; movement.beforePlus = item.stockPlus; }
  if (result.stockUpper) { movement.afterUpper = result.stockUpper; movement.afterPlus = result.stockPlus; }
  if(orderKey && kind==="receive" && partial) movement.partial=true;
  if (orderKey) Object.assign(movement, { orderKey, order: source.order, vendor: source.vendor });
  result.movements = [...(item.movements ?? []), movement];
  return result;
}

export function openPurchase(order) {
  return ["ordered","partial"].includes(order.status);
}

export function remainingOrderQuantity(line) {
  const left=scaled(line.amount)-scaled(line.received??"0");
  if(left<0n) throw Error("Received quantity exceeds the order.");
  return quantity(left);
}

// The threshold itself triggers low stock, so replenish strictly above it.
export function restockPlan(item, reservations, orders) {
  const position=stockPosition(item,reservations);
  let incoming=0n;
  const drafts=[];
  for(const order of orders){
    const line=order.lines.find(l=>l.materialId===item.id);
    if(!line) continue;
    if(order.status==="draft") drafts.push(order);
    if(openPurchase(order)) incoming+=scaled(remainingOrderQuantity(line),9);
  }
  const deficit=scaled(position.reserved,9)+scaled(item.lowStock||"0",9)-scaled(item.stock,9)-incoming;
  const pack=scaled(item.purchase,9);
  const packs=position.unknown||deficit<0n?0n:deficit/pack+1n;
  return {position,drafts,incoming:quantity(incoming,9),packs:Number(packs),
    amount:quantity(packs*pack,9),cost:Number(packs*BigInt(item.cost))};
}

export function validatePurchaseOrders(orders,materials) {
  const library=new Map(materials.map(m=>[m.id,m]));
  const numbers=new Set();
  for(const order of orders){
    if(!["draft","ordered","partial","received","cancelled"].includes(order.status) ||
      !order.vendor?.trim() || !order.order?.trim() || !order.lines?.length ||
      !Number.isSafeInteger(order.shipping)||order.shipping<0 ||
      !Number.isFinite(Date.parse(order.date)) || (order.expected&&!Number.isFinite(Date.parse(order.expected))))
      throw Error("Check the supplier, reference, dates and order lines.");
    const key=JSON.stringify([order.vendor.trim().toLowerCase(),order.order.trim().toLowerCase()]);
    if(numbers.has(key)) throw Error("This supplier order number is already in use.");
    numbers.add(key);
    const ids=new Set();
    let any=false,complete=true,total=order.shipping;
    for(const line of order.lines){
      const material=library.get(line.materialId);
      if(!line.materialId||!line.name||!line.unit||ids.has(line.materialId)||scaled(line.amount)<=0n||
        !Number.isSafeInteger(line.cost)||line.cost<0) throw Error("Choose each material once and enter a positive quantity and valid cost.");
      ids.add(line.materialId);
      total+=line.cost;
      if(!Number.isSafeInteger(total)) throw Error("Order total is too large.");
      if((order.status==="draft"||openPurchase(order))&&(!material||canonicalStockUnit(material.unit)!==canonicalStockUnit(line.unit)))
        throw Error("Finish or cancel the purchase order for "+line.name+" before deleting it or changing its unit.");
      if(remainingOrderQuantity(line)!=="0") complete=false;
      if(scaled(line.received??"0")>0n) any=true;
    }
    if(order.status!=="cancelled" && (complete?order.status!=="received":any?order.status!=="partial":!["draft","ordered"].includes(order.status)))
      throw Error("The order status does not match its receipts.");
  }
}

export function receivePurchase(order,materials,amounts,date=new Date().toISOString()) {
  if(!openPurchase(order)) throw Error("Only outstanding orders can be received.");
  const library=new Map(materials.map(m=>[m.id,m]));
  let changed=false;
  const lines=order.lines.map(line=>{
    const amount=scaled(amounts.get(line.materialId)||"0");
    if(!amount) return line;
    if(amount>scaled(remainingOrderQuantity(line))) throw Error("Check the outstanding quantity for "+line.name+".");
    const item=library.get(line.materialId);
    if(!item||canonicalStockUnit(item.unit)!==canonicalStockUnit(line.unit)) throw Error("Review the stock unit for "+line.name+".");
    const received=scaled(line.received||"0")+amount;
    const source={vendor:order.vendor,order:order.order,date:order.date,document:"Purchase order",unit:line.unit,purchase:line.amount};
    const next=recordStock(item,{kind:"receive",source,amount:quantity(amount),partial:received<scaled(line.amount),date,note:"Purchase order receipt"});
    next.movements.at(-1).purchaseOrderId=order.id;
    const sources=item.sources?.length?item.sources:item.source?[item.source]:[];
    if(!sources.some(s=>receiptKey(s)===receiptKey(source))) next.sources=[...sources,source];
    library.set(item.id,next);
    changed=true;
    return {...line,received:quantity(received)};
  });
  if(!changed) throw Error("Enter at least one quantity received.");
  const status=lines.every(l=>remainingOrderQuantity(l)==="0")?"received":"partial";
  return {order:{...order,lines,status},materials:[...library.values()]};
}

export function stockChange(from,to){
  const diff=scaled(to)-scaled(from);
  return {kind:diff>0n?"use":"receive",amount:quantity(diff<0n?-diff:diff)};
}

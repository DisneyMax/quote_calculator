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

export function quoteMaterialNeeds(lines, materials) {
  const needs = new Map();
  for (const line of lines) {
    if (!line.material?.id) continue;
    const use = scaled(line.totalUsage, 9);
    if (!use) continue;
    const { id, unit } = line.material;
    const key = JSON.stringify([id, canonicalStockUnit(unit)]);
    const entry = needs.get(key) ?? { id, unit, label: line.label, use: 0n };
    entry.use += use;
    needs.set(key, entry);
  }
  const stock = new Map(materials.map(item => [item.id, item]));
  return Array.from(needs.values(), ({ id, unit, label, use }) => {
    const item = stock.get(id);
    const matchingUnit = canonicalStockUnit(item?.unit) === canonicalStockUnit(unit);
    let availability = "unavailable";
    if (matchingUnit) {
      const lower = scaled(item.stock, 9);
      const upper = scaled(item.stockUpper ?? item.stock, 9);
      availability = use <= lower ? "enough" : use <= upper || item.stockPlus ? "possible" : "short";
    }
    return { id, unit, label: item?.name ?? label, item, matchingUnit, availability,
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

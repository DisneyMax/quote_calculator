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

export function calculateQuote({ quantity, batch, recipe, priceCents, setupCents = 0,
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
    return { ...row, count: cents(count), amountCents: cents(amount), totalUsage: decimalQuantity(usage * count, usageScale),
      minutes: ["machine", "labor", "ownerLabor"].includes(row.category) ? Number(usage * count) / Number(usageScale) : 0 };
  });

  const production = lines.reduce((total, line) => total + BigInt(line.amountCents), 0n);
  const itemSubtotal = price * sellable;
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
  if (quote.completedAt || quote.stockRecordedAt) return "completed";
  if (quote.acceptedAt) return "accepted";
  return quote.sentAt ? "sent" : "ready";
}

export function advanceQuoteWorkflow(quote, next, date = new Date().toISOString()) {
  const stage = quoteWorkflowStage(quote);
  if (stage === "ready" && next === "sent") return { ...quote, sentAt: date };
  if ((stage === "ready" || stage === "sent") && next === "accepted") return { ...quote, acceptedAt: date };
  if (stage === "accepted" && next === "completed") return { ...quote, completedAt: date };
  throw new RangeError("This quote cannot move to that status.");
}

export function calculateActualJob(input, amounts) {
  const estimated = calculateQuote(input);
  const actual = calculateQuote({ ...input, recipe: input.recipe.map(row => {
    if (!Object.hasOwn(amounts, row.id)) throw new RangeError("Enter an actual quantity for every cost line.");
    return { ...row, scope: "order", usage: amounts[row.id] };
  }) });
  return { estimated, actual, costDifferenceCents: actual.productionCents - estimated.productionCents };
}

export function applyActualsToRecipe(template, job, amounts) {
  const { estimated } = calculateActualJob(job, amounts);
  const jobLines = new Map(estimated.lines.map(line => [line.id, line]));
  let changed = 0;
  const recipe = template.recipe.map(row => {
    const line = jobLines.get(row.id);
    if (!line || row.scope !== line.scope || row.category !== line.category ||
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

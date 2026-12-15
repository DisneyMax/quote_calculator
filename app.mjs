import { advanceQuoteWorkflow, applyActualsToRecipe, calculateActualJob, calculateCutArea, calculateQuote, machineRate, quoteWorkflowStage, solvePrice } from "./quote.mjs";
import { luggageTag } from "./examples/luggage-tag-data.mjs";
import { applyImportedMaterial, importDocumentKey, matchesImport, materialSources, readMaterialImport } from "./material-import.mjs";
import { applyQuoteUsage, belowStockThreshold, matchesMaterialSearch, quoteMaterialNeeds, receiptKey, recordStock } from "./inventory.mjs";

const byId = id => document.getElementById(id);
const form = byId("quote-form");
const machinePresets = {
  "xtool-s1-electricity": { label: "xTool S1 40W electricity", runtime: "Laser minutes", watts: 300 },
  "bambu-a1-electricity": { label: "Bambu Lab A1 printing electricity", runtime: "Print minutes", watts: 100 },
};
const defaultShopRates = {
  ownerRateCents: null, electricityCents: 20,
  machines: Object.entries(machinePresets).map(([id, machine]) => ({
    id, label: machine.label.replace(/(?: printing)? electricity$/, ""), watts: machine.watts,
    maintenanceCents: 0, replacementCents: 0, lifetimeHours: 0,
  })),
};
const ownerRateId = "shop-owner-labor";
const quoteStageLabels = { draft: "Draft", ready: "Ready to send", sent: "Sent", accepted: "Accepted", completed: "Completed" };
const recipe = byId("recipe");
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 2 });
const formatMoney = cents => money.format(cents / 100);
const totals = ["total", "revenue", "production", "shipping-total", "fees", "profit", "unit-profit", "margin"];
let openQuote = null;
let quotePhoto = "";
let pendingQuotePhoto = null;
let openPlan = null;
let editingMaterial = null;
let materialPendingDelete = null;
let stockMaterialId = null;
let editingImport = null;
let materialImports = [];
const storageKey = "dacha-craft-workspace-v1";
const emptyWorkspace = () => ({ version: 1, materials: [], quotes: [], plans: [], products: [], customers: [], shopRates: null });
let workspace = emptyWorkspace();
try {
  const stored = localStorage.getItem(storageKey);
  if (stored) workspace = validateBackup(JSON.parse(stored));
} catch {
  notify("Saved workspace could not be loaded. Your browser data has not been overwritten.");
  byId("workspace-status").dataset.storageBlocked = "true";
}

function notify(message) {
  const status = byId("workspace-status");
  status.hidden = false;
  status.textContent = message;
}

function persist(next, message) {
  if (byId("workspace-status").dataset.storageBlocked) throw new Error("Storage is unavailable. Existing browser data was preserved.");
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch (error) {
    if (error.name === "QuotaExceededError") {
      throw new Error("Browser storage is full. The change was not saved and existing records were preserved.");
    }
    throw error;
  }
  workspace = next;
  renderWorkspace();
  if (message) notify(message);
}

function safely(action) {
  return (...args) => {
    try { return action(...args); }
    catch (error) { notify(error.message); }
  };
}

function showView(id) {
  byId("customer-view").hidden = id !== "customer-view";
  document.body.classList.toggle("customer-preview", id === "customer-view");
  for (const button of document.querySelectorAll("[data-view]")) {
    const active = button.dataset.view === id;
    byId(button.dataset.view).hidden = !active;
    button.setAttribute("aria-pressed", String(active));
  }
  if (id === "quote-view") update();
  if (id === "rates-view") showShopRates();
}

function hundredths(input) {
  const match = /^(\d*)(?:\.(\d{0,2}))?$/.exec(input.value);
  if (!match || !input.value) throw new RangeError("Enter dollar amounts and percentages with at most two decimal places.");
  return Number(match[1] + (match[2] ?? "").padEnd(2, "0"));
}

function readQuote(rows = Array.from(recipe.children)) {
  if (pendingQuotePhoto) throw new RangeError("Wait for the product photo to finish loading.");
  const invalid = form.querySelector("input:invalid:not([data-cut])");
  if (invalid) {
    invalid.setAttribute("aria-invalid", "true");
    throw new RangeError(`${invalid.labels[0].textContent.trim()}. ${invalid.validationMessage}`);
  }
  const quantity = byId("quantity").valueAsNumber;
  const shippingDestinations = readShippingDestinations();
  const depositKind = byId("quote-deposit-kind").value;
  const useBatches = byId("use-batches").checked;
  return {
    product: byId("product").value.trim() || "Untitled product",
    customer: {
      ...(byId("quote-customer-picker").value ? { id: byId("quote-customer-picker").value } : {}),
      name: byId("quote-customer").value.trim(),
      email: byId("quote-email").value.trim(),
      phone: byId("quote-phone").value.trim(),
      reference: byId("quote-reference").value.trim(),
      issued: byId("quote-issued").value,
      expiration: byId("quote-expiration").value,
      description: byId("quote-description").value.trim(),
      included: byId("quote-included").value.trim(),
      leadTime: byId("quote-lead-time").value.trim(),
      ...(quotePhoto ? { photo: quotePhoto } : {}),
    },
    channel: byId("channel").value.trim() || "Direct",
    targetBasisPoints: hundredths(byId("target")),
    quantity,
    useBatches,
    batch: useBatches ? {
      started: byId("started").valueAsNumber, sellable: byId("sellable").valueAsNumber,
      partialStarted: !byId("partial").disabled && byId("partial").value ? byId("partial").valueAsNumber : null,
    } : { started: quantity, sellable: quantity },
    priceCents: hundredths(byId("price")),
    setupCents: hundredths(byId("setup")),
    discountCents: hundredths(byId("discount")),
    shippingCents: hundredths(byId("shipping")),
    shippingChargeCents: shippingDestinations ? shippingDestinationTotal(shippingDestinations, quantity)
      : hundredths(byId("shipping-charge")),
    ...(shippingDestinations ? { shippingDestinations } : {}),
    ...(depositKind ? { depositTerms: { kind: depositKind, amount: hundredths(byId(`quote-deposit-${depositKind}`)) } } : {}),
    feeBasisPoints: hundredths(byId("fee")),
    fixedFeeCents: hundredths(byId("fixed")),
    recipe: rows.map(row => {
      const input = field => row.querySelector(`[data-field="${field}"]`);
      return {
        id: row.dataset.id,
        label: input("label").value,
        category: input("category").value,
        scope: input("scope").value,
        usage: normalizeDecimal(input("usage").value),
        material: row.materialSnapshot ?? null,
        ...(row.dataset.preset ? { preset: row.dataset.preset } : {}),
        ...(row.shopRate ? { shopRate: row.shopRate } : {}),
        ...(row.cutArea ? { cutArea: row.cutArea } : {}),
        rate: { cents: hundredths(input("rateCost")), units: normalizeDecimal(input("rateUnits").value) },
      };
    }),
  };
}

function normalizeDecimal(value) {
  return String(value).replace(/^\./, "0.").replace(/\.$/, "");
}

function update() {
  byId("quote-save-status").hidden = true;
  syncBatchControls();
  syncQuoteDepositControls();
  const rows = Array.from(recipe.children);
  const error = byId("error");
  byId("product-summary").textContent = byId("product").value.trim() || "Untitled product";
  form.querySelectorAll("[aria-invalid]").forEach(input => input.removeAttribute("aria-invalid"));
  try {
    const input = readQuote(rows);
    const quote = calculateQuote(input);
    renderQuoteDepositSummary(input, quote);
    renderQuoteStock(quoteMaterialNeeds(quote.lines, workspace.materials));
    try {
      const price = solvePrice(input, input.targetBasisPoints);
      byId("suggested-price").textContent = `Suggested for a ${percent.format(input.targetBasisPoints / 10000)} margin · ${formatMoney(price)} per item`;
      byId("solve-price").disabled = false;
    } catch (issue) {
      if (!(issue instanceof RangeError)) throw issue;
      byId("suggested-price").textContent = issue.message;
      byId("solve-price").disabled = true;
    }
    const batchLabel = quote.runs === 1 ? "batch" : "batches";
    byId("runs").textContent = `${quote.runs} ${batchLabel} planned · start ${quote.startedUnits} pieces to fill an order for ${input.quantity}`;
    rows.forEach((row, index) => {
      row.querySelector("output").textContent = formatMoney(quote.lines[index].amountCents);
    });
    const values = [
      formatMoney(quote.customerTotalCents), formatMoney(quote.customerTotalCents),
      formatMoney(quote.productionCents), formatMoney(quote.shippingCents), formatMoney(quote.feeCents),
      formatMoney(quote.profitCents), formatMoney(quote.profitPerUnitCents),
      quote.actualMargin === null ? "—" : percent.format(quote.actualMargin),
    ];
    totals.forEach((id, index) => { byId(id).textContent = values[index]; });
    byId("profit").classList.toggle("loss", quote.profitCents < 0);
    const target = input.targetBasisPoints / 10000;
    byId("target-status").textContent = quote.actualMargin === null ? "" :
      `${quote.actualMargin >= target ? "Meets" : "Below"} the ${percent.format(target)} target.`;
    error.hidden = true;
    error.textContent = "";
  } catch (issue) {
    if (!(issue instanceof RangeError)) throw issue;
    byId("quote-deposit-summary").hidden = true;
    totals.forEach(id => { byId(id).textContent = "—"; });
    rows.forEach(row => { row.querySelector("output").textContent = "—"; });
    byId("runs").textContent = "";
    byId("target-status").textContent = "";
    byId("suggested-price").textContent = "";
    byId("solve-price").disabled = true;
    renderQuoteStock([]);
    byId("profit").classList.remove("loss");
    error.hidden = false;
    error.textContent = issue.message;
  }
}

function materialNeedDetail(need) {
  if (!need.item) return "Material is no longer in the library";
  if (!need.matchingUnit) return `Library uses ${need.item.unit}. Check the unit before recording usage`;
  const labels = { enough: "Enough stock", possible: "Possible shortage", short: "Shortage" };
  return `${quantityRange(need.item.stock, need.item.stockUpper, need.item.stockPlus)} ${need.unit} on hand · ${labels[need.availability]}`;
}

function renderQuoteStock(needs) {
  const details = byId("quote-stock");
  details.hidden = !needs.length;
  const issues = needs.filter(need => need.availability !== "enough").length;
  byId("quote-stock-heading").textContent = issues ? `Material availability · ${issues} to check` : "Material availability";
  byId("quote-stock-list").replaceChildren(...needs.map(materialNeedRow));
}

function materialNeedRow(need) {
  const line = element("p", `${need.label} · need ${need.required} ${need.unit} · ${materialNeedDetail(need)}`, "hint");
  if (need.availability !== "enough") line.classList.add("loss");
  return line;
}

function addRow(cost) {
  const row = byId("cost-row").content.firstElementChild.cloneNode(true);
  row.dataset.id = cost.id ?? crypto.randomUUID();
  row.querySelector("legend").textContent = cost.label || "New production cost";
  const fields = {
    label: cost.label, category: cost.category, scope: cost.scope,
    usage: cost.usage, rateCost: cost.rate.cents / 100, rateUnits: cost.rate.units,
  };
  Object.entries(fields).forEach(([field, value]) => {
    row.querySelector(`[data-field="${field}"]`).value = value;
  });
  if (cost.material) {
    row.materialSnapshot = { ...cost.material };
    for (const field of ["label", "rateCost", "rateUnits"]) {
      row.querySelector(`[data-field="${field}"]`).readOnly = true;
    }
    const source = row.querySelector(".material-source");
    source.hidden = false;
    source.textContent = cost.material.purchaseUpper
      ? `Library rate · using ${cost.rate.units} ${cost.material.unit} from a ${quantityRange(cost.rate.units, cost.material.purchaseUpper, cost.material.purchasePlus)} ${cost.material.unit} purchase`
      : `Library rate · ${cost.material.unit}`;
    const type = cost.material.type ?? workspace.materials.find(item => item.id === cost.material.id)?.type;
    if (type === "leather") enableCutArea(row, cost);
    if (type === "filament" && /^(?:g|grams?)$/i.test(cost.material.unit.trim())) {
      row.querySelector('[data-field="usage"]').closest("label").querySelector("span").textContent = "Filament used (grams)";
    }
  }
  if (cost.preset && Object.hasOwn(machinePresets, cost.preset)) configureMachineElectricity(row, cost, machinePresets[cost.preset]);
  if (cost.shopRate) configureShopRate(row, cost);
  row.querySelector('[data-field="label"]').addEventListener("input", event => {
    row.querySelector("legend").textContent = event.target.value.trim() || "Production cost";
  });
  row.querySelector(".remove").addEventListener("click", () => {
    const next = row.nextElementSibling ?? row.previousElementSibling;
    row.remove();
    (next?.querySelector(".remove") ?? byId("add-row")).focus();
    update();
  });
  recipe.append(row);
  return row;
}

function currentShopRates() {
  return workspace.shopRates ?? defaultShopRates;
}

function shopRateCost(id, existing = {}) {
  const settings = currentShopRates();
  let rate, label, category;
  if (id === ownerRateId && settings.ownerRateCents != null) {
    rate = { cents: settings.ownerRateCents, units: 60 };
    label = "Owner labor";
    category = "ownerLabor";
  } else {
    const machine = settings.machines.find(item => item.id === id);
    if (!machine) return null;
    rate = machineRate(machine, settings.electricityCents);
    const electricityOnly = !machine.maintenanceCents && !machine.replacementCents;
    const suffix = id === "bambu-a1-electricity" ? " printing electricity" : " electricity";
    label = electricityOnly ? machine.label + suffix : machine.label;
    category = "machine";
  }
  return { id: existing.id, label, category, scope: existing.scope ?? "sellableUnit",
    usage: existing.usage ?? 0, rate, shopRate: { id } };
}

function configureShopRate(row, cost) {
  row.shopRate = { ...cost.shopRate };
  row.classList.add("electricity-cost");
  const fieldLabel = field => row.querySelector(`[data-field="${field}"]`).closest("label");
  for (const field of ["label", "category", "rateCost", "rateUnits"]) fieldLabel(field).hidden = true;
  row.querySelector(".row-top").prepend(element("strong", cost.label));
  const options = element("details", null, "quote-options");
  options.append(element("summary", "Rate details"),
    element("p", `${formatMoney(cost.rate.cents * 60 / cost.rate.units)} per hour · copied from Shop rates`, "hint"),
    fieldLabel("scope"));
  row.append(options);
  const runtime = fieldLabel("usage").querySelector("span");
  const scope = fieldLabel("scope").querySelector("select");
  const updateLabel = () => {
    const labels = { sellableUnit: "per item", order: "for the order", batch: "per batch", startedUnit: "per piece started" };
    runtime.textContent = `${cost.category === "ownerLabor" ? "Hands-on minutes" : machinePresets[cost.shopRate.id]?.runtime ?? "Run minutes"} ${labels[scope.value]}`;
  };
  scope.addEventListener("change", updateLabel);
  updateLabel();
}

function configureMachineElectricity(row, cost, machine) {
  row.dataset.preset = cost.preset;
  row.classList.add("electricity-cost");
  const fieldLabel = field => row.querySelector(`[data-field="${field}"]`).closest("label");
  for (const field of ["label", "category", "rateUnits"]) fieldLabel(field).hidden = true;
  row.querySelector(".row-top").prepend(element("strong", cost.label));

  const options = element("details", null, "quote-options");
  options.append(element("summary", "Electricity settings"),
    element("p", `Estimated average draw is ${machine.watts} W. Enter the rate from your electricity bill if it differs.`, "hint"));
  const fields = element("div", null, "fields");
  const scope = fieldLabel("scope");
  const tariff = fieldLabel("rateCost");
  tariff.querySelector("span").textContent = "Electricity rate ($/kWh)";
  fields.append(scope, tariff);
  options.append(fields);
  row.append(options);

  const runtime = fieldLabel("usage").querySelector("span");
  const scopeInput = scope.querySelector("select");
  const updateLabel = () => {
    const scopeLabel = {
      sellableUnit: "per item", order: "for the order", batch: "per batch", startedUnit: "per piece started",
    }[scopeInput.value];
    runtime.textContent = `${machine.runtime} ${scopeLabel}`;
  };
  scopeInput.addEventListener("change", updateLabel);
  updateLabel();
}

function enableCutArea(row, cost) {
  const panel = row.querySelector(".leather-area");
  panel.hidden = false;
  const usage = row.querySelector('[data-field="usage"]');
  const status = panel.querySelector(".cut-area-status");
  const fields = Object.fromEntries(Array.from(panel.querySelectorAll("[data-cut]"), input => {
    input.disabled = false;
    return [input.dataset.cut, input];
  }));
  if (cost.cutArea) {
    row.cutArea = cost.cutArea;
    Object.entries(fields).forEach(([key, field]) => {
      if (cost.cutArea[key] != null) field.value = cost.cutArea[key];
    });
  }
  usage.addEventListener("input", () => {
    delete row.cutArea;
    status.hidden = true;
  });
  panel.querySelector(".apply-cut-area").addEventListener("click", () => {
    status.hidden = false;
    try {
      const cut = { length: fields.length.valueAsNumber, width: fields.width.valueAsNumber,
        pieces: fields.pieces.valueAsNumber, dimensionUnit: fields.dimensionUnit.value };
      usage.value = calculateCutArea(cut, cost.material.unit);
      row.cutArea = cut;
      status.textContent = `Amount used set to ${usage.value} ${cost.material.unit}.`;
      status.classList.remove("loss");
      update();
    } catch (error) {
      status.textContent = error.message;
      status.classList.add("loss");
    }
  });
}

function loadQuote(sample, id = null) {
  openQuote = id;
  const savedQuote = workspace.quotes.find(item => item.id === id);
  byId("finalize-quote").hidden = Boolean(savedQuote && quoteWorkflowStage(savedQuote) === "ready");
  byId("quote-description-status").hidden = true;
  byId("quote-included-status").hidden = true;
  const customer = sample.customer ?? {};
  byId("quote-customer-picker").value = customer.id ?? matchingCustomerByEmail(customer.email)?.id ?? "";
  setQuotePhoto(customer.photo);
  const values = {
    product: sample.product, quantity: sample.quantity, price: sample.priceCents / 100,
    started: sample.batch.started, sellable: sample.batch.sellable,
    setup: (sample.setupCents ?? 0) / 100, discount: (sample.discountCents ?? 0) / 100,
    shipping: (sample.shippingCents ?? 0) / 100,
    "shipping-charge": (sample.shippingChargeCents ?? 0) / 100,
    "quote-customer": customer.name ?? "", "quote-reference": customer.reference ?? "",
    "quote-email": customer.email ?? "", "quote-phone": customer.phone ?? "",
    "quote-issued": customer.issued || quoteDate(), "quote-expiration": customer.expiration ?? "",
    "quote-description": customer.description ?? "",
    "quote-included": customer.included ?? "", "quote-lead-time": customer.leadTime ?? "",
    fee: (sample.feeBasisPoints ?? 0) / 100, fixed: (sample.fixedFeeCents ?? 0) / 100,
    partial: sample.batch.partialStarted ?? "", channel: sample.channel ?? "Direct",
    target: (sample.targetBasisPoints ?? 5000) / 100,
  };
  Object.entries(values).forEach(([id, value]) => { byId(id).value = value; });
  byId("quote-deposit-kind").value = sample.depositTerms?.kind ?? "";
  byId("quote-deposit-percent").value = sample.depositTerms?.kind === "percent" ? sample.depositTerms.amount / 100 : 50;
  byId("quote-deposit-fixed").value = sample.depositTerms?.kind === "fixed" ? sample.depositTerms.amount / 100 : "";
  loadShippingDestinations(sample.shippingDestinations);
  byId("use-batches").checked = sample.useBatches ?? true;
  byId("batch-settings").open = false;
  recipe.replaceChildren();
  sample.recipe.forEach(addRow);
  update();
}

function shippingDestinationTotal(destinations, orderQuantity) {
  if (!Array.isArray(destinations) || destinations.length < 2) throw new RangeError("Add at least two shipping destinations.");
  let count = 0;
  let total = 0;
  for (const destination of destinations) {
    if (typeof destination?.label !== "string" || !destination.label.trim() ||
        !Number.isSafeInteger(destination.quantity) || destination.quantity < 1 ||
        !Number.isSafeInteger(destination.chargeCents) || destination.chargeCents < 0) {
      throw new RangeError("Enter a label, item count, and shipping charge for each destination.");
    }
    count += destination.quantity;
    total += destination.chargeCents;
  }
  if (count !== orderQuantity) throw new RangeError(`Shipping destinations cover ${count} items. The order has ${orderQuantity}.`);
  if (!Number.isSafeInteger(total)) throw new RangeError("The total shipping charge is too large.");
  return total;
}

function readShippingDestinations() {
  if (!byId("multi-shipping").checked) return null;
  return Array.from(byId("shipping-destination-rows").children, row => {
    const field = name => row.querySelector(`[data-shipping="${name}"]`);
    return { label: field("label").value.trim(), address: field("address").value.trim(),
      quantity: field("quantity").valueAsNumber, chargeCents: hundredths(field("charge")) };
  });
}

function addShippingDestination({ label = "", address = "", quantity = 1, chargeCents = 0 } = {}) {
  const row = byId("shipping-destination-row").content.firstElementChild.cloneNode(true);
  const values = { label, address, quantity, charge: chargeCents / 100 };
  for (const [key, value] of Object.entries(values)) row.querySelector(`[data-shipping="${key}"]`).value = value;
  row.querySelector(".remove-destination").addEventListener("click", () => {
    row.remove();
    syncShippingDestinations();
    byId("add-destination").focus();
    update();
  });
  byId("shipping-destination-rows").append(row);
  return row;
}

function syncShippingDestinations() {
  const enabled = byId("multi-shipping").checked;
  const container = byId("shipping-destinations");
  container.hidden = !enabled;
  container.querySelectorAll("input, textarea, button").forEach(field => { field.disabled = !enabled; });
  const single = byId("shipping-charge");
  single.disabled = enabled;
  single.closest("label").hidden = enabled;
  Array.from(byId("shipping-destination-rows").children).forEach((row, index) => {
    row.querySelector("legend").textContent = `Destination ${index + 1}`;
  });
}

function loadShippingDestinations(destinations) {
  byId("multi-shipping").checked = Boolean(destinations);
  byId("shipping-destination-rows").replaceChildren();
  destinations?.forEach(addShippingDestination);
  syncShippingDestinations();
}

byId("multi-shipping").addEventListener("input", () => {
  if (byId("multi-shipping").checked && !byId("shipping-destination-rows").children.length) {
    addShippingDestination({ quantity: Math.max(1, byId("quantity").valueAsNumber - 1) || 1 });
    addShippingDestination();
  }
  syncShippingDestinations();
});
byId("add-destination").addEventListener("click", () => {
  addShippingDestination().querySelector('[data-shipping="label"]').focus();
  syncShippingDestinations();
  update();
});

function quoteDate(date = new Date()) {
  if (Number.isNaN(date.getTime())) return quoteDate();
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(value => String(value).padStart(2, "0")).join("-");
}

function syncBatchControls() {
  const enabled = byId("use-batches").checked;
  const quantity = byId("quantity").valueAsNumber;
  const good = byId("sellable").valueAsNumber;
  const partial = enabled && Number.isInteger(good) && good > 0 && Number.isInteger(quantity) && quantity % good !== 0;
  byId("batch-fields").hidden = !enabled;
  byId("partial-field").hidden = !partial;
  byId("partial-help").hidden = !partial;
  byId("runs").hidden = !enabled;
  for (const id of ["started", "sellable"]) byId(id).disabled = !enabled;
  byId("partial").disabled = !partial;
  byId("batch-summary").textContent = enabled ? "Batch settings · on" : "Batch settings (optional)";
  byId("cost-scope-hint").textContent = enabled
    ? "Per item delivered uses the order quantity. Per piece started also counts pieces you expect to reject. Batch setup can charge once per batch."
    : "Most materials charge per item delivered. Use once per order for costs like design or setup. Without batch settings, the whole order counts as one batch.";
}

function newQuote() {
  loadQuote({
    product: "", quantity: 1, useBatches: false, batch: { started: 1, sellable: 1 },
    priceCents: 0, setupCents: 0, discountCents: 0, shippingCents: 0, feeBasisPoints: 0, fixedFeeCents: 0, recipe: [],
  });
}

form.addEventListener("submit", event => event.preventDefault());
form.addEventListener("input", update);
byId("load-sample").addEventListener("click", () => loadQuote(luggageTag));
byId("new-quote").addEventListener("click", newQuote);
byId("add-row").addEventListener("click", () => {
  const row = addRow({ label: "", category: "material", scope: "sellableUnit", usage: 1, rate: { cents: 0, units: 1 } });
  row.querySelector('[data-field="label"]').focus();
  update();
});
newQuote();

const materialForm = byId("material-form");
const materialType = materialForm.elements.namedItem("type");
const materialWeight = materialForm.elements.namedItem("weight");
const quantityFormats = [
  { key: "purchase", formatField: "leather-range-field", exactLabel: "Usable quantity purchased", rangeLabel: "Range lower estimate" },
  { key: "stock", formatField: "leather-stock-format-field", exactLabel: "Quantity on hand", rangeLabel: "Stock lower estimate" },
];
const photoInput = materialForm.elements.namedItem("photo");
let materialPhoto = "";
let pendingPhoto = null;
const pickMaterial = byId("pick-material");
const storedQuote = byId("plan-quote");
const planForm = byId("plan-form");
const planOrders = byId("plan-orders");

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function action(label, run) {
  const button = element("button", label);
  button.type = "button";
  button.addEventListener("click", safely(run));
  return button;
}

function record(title, detail, buttons, photo) {
  const row = element("div", null, "record");
  const description = element("div");
  description.append(element("strong", title), element("p", detail));
  const identity = element("div", null, "record-identity");
  if (photo) {
    const image = element("img", null, "material-thumbnail");
    image.src = photo;
    image.alt = "";
    image.loading = "lazy";
    identity.append(image);
  }
  identity.append(description);
  const actions = element("div", null, "actions");
  actions.append(...buttons);
  row.append(identity, actions);
  return row;
}

function choices(select, placeholder, entries) {
  const previous = select.value;
  select.replaceChildren(new Option(placeholder, ""), ...entries.map(([label, id]) => new Option(label, id)));
  if (entries.some(([, id]) => previous === id)) select.value = previous;
}

function quantityRange(lower, upper, plus) {
  return upper ? `${lower}–${upper}${plus ? "+" : ""}` : lower;
}

function materialGroups() {
  const types = Array.from(materialType.options);
  const ordered = [...types.filter(type => type.value !== "other"), types.find(type => type.value === "other")];
  const groups = new Map(ordered.map(type => [type.value, { label: type.textContent.trim(), items: [] }]));
  for (const item of workspace.materials) {
    (groups.get(item.type) ?? groups.get("other")).items.push(item);
  }
  return Array.from(groups.values()).filter(group => group.items.length).map(group => ({
    ...group, items: group.items.sort((first, second) => first.name.localeCompare(second.name)),
  }));
}

function renderWorkspace() {
  renderCustomers();
  const groups = materialGroups();
  const previousMaterial = pickMaterial.value;
  const presets = element("optgroup");
  presets.label = "Shop rates";
  const rates = currentShopRates();
  const rateIds = [...(rates.ownerRateCents == null ? [] : [ownerRateId]), ...rates.machines.map(machine => machine.id)];
  presets.append(...rateIds.map(id => new Option(shopRateCost(id).label, id)));
  pickMaterial.replaceChildren(new Option("Select a material or shop rate", ""), ...groups.map(group => {
    const options = element("optgroup");
    options.label = group.label;
    options.append(...group.items.map(item => new Option(materialOptionLabel(item), item.id)));
    return options;
  }), presets);
  if (rateIds.includes(previousMaterial) ||
      workspace.materials.some(item => item.id === previousMaterial)) pickMaterial.value = previousMaterial;
  byId("add-material").disabled = !pickMaterial.value;
  const products = byId("pick-product");
  choices(products, "Select a product", workspace.products.map(item => [item.input.product, item.id]));
  byId("start-product-quote").disabled = !products.value;
  choices(storedQuote, "Select a saved quote", workspace.quotes.map(item =>
    [`${item.input.product} · ${item.input.channel} · ${item.input.quantity} units`, item.id]));
  byId("add-plan-order").disabled = !storedQuote.value;
  const materialRecord = item => {
    const controls = [
      action("Edit material", () => editMaterial(item)),
      action("Record stock", () => openStockDialog(item)),
      action("Duplicate material", () => duplicateMaterial(item)),
      action("Delete material", () => requestMaterialDeletion(item)),
    ];
    if (item.link) {
      const link = element("a", "Supplier");
      link.href = item.link;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      controls.unshift(link);
    }
    const type = Array.from(materialType.options).find(option => option.value === item.type);
    const description = [
      type?.value !== "other" ? type?.textContent.trim() : "",
      item.type === "leather" && item.weight ? `${item.weight} oz leather` : "",
      `${quantityRange(item.stock, item.stockUpper, item.stockPlus)} ${item.unit} on hand`,
      item.cut,
      item.purchaseUpper
        ? `${formatMoney(item.cost)} per ${quantityRange(item.purchase, item.purchaseUpper, item.purchasePlus)} ${item.unit} · quotes use ${item.purchase} ${item.unit}`
        : `${formatMoney(item.cost)} per ${item.purchase} ${item.unit}`,
    ].filter(Boolean).join(" · ");
    const row = record(item.name, description, controls, item.photo);
    const content = row.querySelector(".record-identity > div");
    if (belowStockThreshold(item)) {
      const message = Number(item.stockUpper ?? item.stock) === 0
        ? "Out of stock"
        : item.lowStock == null ? "Low stock · lower estimate is zero" : `Low stock · threshold ${item.lowStock} ${item.unit}`;
      content.append(element("p", message, "stock-low"));
    }
    if (item.movements?.length) {
      const history = element("details", null, "material-source-details");
      history.append(element("summary", "Stock history"), ...item.movements.slice().reverse().map(entry => {
        const labels = { receive: "Received", use: "Used", adjust: "Count set to" };
        return element("p", [new Date(entry.date).toLocaleDateString(),
          `${labels[entry.kind]} ${quantityRange(entry.amount, entry.amountUpper, entry.amountPlus)} ${entry.unit}`,
          entry.order && `Order ${entry.order}`,
          `${quantityRange(entry.before, entry.beforeUpper, entry.beforePlus)} → ${quantityRange(entry.after, entry.afterUpper, entry.afterPlus)} ${entry.unit}`,
          entry.note].filter(Boolean).join(" · "));
      }));
      content.append(history);
    }
    const sources = materialSources(item);
    if (sources.length) {
      const details = element("details", null, "material-source-details");
      details.append(element("summary", "Order history"), ...sources.map(source => element("p", sourceSummary(source))));
      content.append(details);
    }
    return row;
  };
  const query = byId("material-search").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filter = byId("material-stock-filter").value;
  const visible = groups.map(({ label, items }) => ({ label, items: items.filter(item => {
    if (filter === "low" && !belowStockThreshold(item)) return false;
    if (filter === "available" && Number(item.stockUpper ?? item.stock) <= 0) return false;
    return matchesMaterialSearch(item, label, materialSources(item), query);
  }) })).filter(group => group.items.length);
  byId("materials").replaceChildren(...visible.map(({ label, items }) => {
    const group = element("section", null, "material-group");
    group.append(element("h2", label), ...items.map(materialRecord));
    return group;
  }));
  if (!workspace.materials.length) byId("materials").append(element("p", "Your material library is empty.", "hint"));
  else if (!visible.length) byId("materials").append(element("p", "No materials match these filters.", "hint"));
  renderSavedQuotes();
  byId("saved-plans").replaceChildren(...workspace.plans.map(item => record(item.input.name,
    `${item.input.orders.length} order types · ${new Date(item.savedAt).toLocaleDateString()}`,
    [
      action("Open", () => loadPlan(item.input, item.id)),
      action("Duplicate", () => {
        const copy = { ...item, id: crypto.randomUUID(), savedAt: new Date().toISOString(),
          input: { ...item.input, name: `${item.input.name} (copy)` } };
        persist({ ...workspace, plans: [...workspace.plans, copy] }, "Monthly plan duplicated.");
        loadPlan(copy.input, copy.id);
      }),
    ])));
  if (!workspace.plans.length) byId("saved-plans").append(element("p", "No saved plans yet.", "hint"));
}

function editMaterial(item, id = item.id) {
  editingImport = null;
  editingMaterial = id;
  byId("material-import-edit").hidden = true;
  resetPhoto(item.photo);
  for (const [name, value] of Object.entries({ name: item.name, type: item.type ?? "other",
    weight: item.weight ?? "", unit: item.unit, cost: item.cost == null ? "" : item.cost / 100,
    cut: item.cut ?? "", purchase: item.purchase, purchaseUpper: item.purchaseUpper ?? "",
    purchaseFormat: item.purchaseUpper ? (item.purchasePlus ? "rangePlus" : "range") : "exact",
    stockUpper: item.stockUpper ?? "", stockFormat: item.stockUpper ? (item.stockPlus ? "rangePlus" : "range") : "exact",
    stock: item.stock, link: item.link, lowStock: item.lowStock ?? "" })) {
    const field = materialForm.elements.namedItem(name);
    if (field) field.value = value;
  }
  updateMaterialType();
  byId("material-submit").textContent = id ? "Save material" : "Add material";
  byId("cancel-material").hidden = false;
  byId("cancel-material").textContent = id ? "Cancel edit" : "Cancel duplicate";
  materialForm.elements.namedItem("name").focus();
}

const stockForm = byId("stock-form");
const stockField = name => stockForm.elements.namedItem(name);

function openStockDialog(item) {
  stockMaterialId = item.id;
  stockForm.reset();
  const orders = new Map();
  const received = new Set(item.movements?.map(entry => entry.orderKey).filter(Boolean));
  for (const source of materialSources(item)) {
    const key = receiptKey(source);
    if (key && !received.has(key)) orders.set(key, source);
  }
  stockForm.pendingOrders = orders;
  const order = stockField("order");
  order.replaceChildren(new Option("No order", ""), ...Array.from(orders, ([key, source]) =>
    new Option([source.vendor, source.order, source.date].filter(Boolean).join(" · "), key)));
  if (orders.size === 1) order.value = orders.keys().next().value;
  byId("stock-material-description").textContent =
    `${item.name} · ${quantityRange(item.stock, item.stockUpper, item.stockPlus)} ${item.unit} on hand`;
  byId("stock-error").hidden = true;
  updateStockDialog(true);
  byId("stock-dialog").showModal();
  stockField("amount").focus();
}

function updateStockDialog(prefill = false) {
  const item = workspace.materials.find(material => material.id === stockMaterialId);
  if (!item) return;
  const kind = stockField("kind").value;
  const ranged = item.type === "leather" && kind !== "use";
  const upper = stockField("upper");
  const plus = stockField("plus");
  byId("stock-order-field").hidden = kind !== "receive";
  stockField("order").disabled = kind !== "receive";
  byId("movement-upper-field").hidden = !ranged;
  byId("movement-plus-field").hidden = !ranged;
  upper.disabled = !ranged;
  plus.disabled = !ranged;
  stockField("amount").min = kind === "adjust" ? "0" : "0.5";
  byId("movement-quantity-label").textContent = `Quantity (${item.unit})`;
  if (!prefill) return;
  const source = stockForm.pendingOrders.get(stockField("order").value);
  const ordered = source?.unit === item.unit ? source : null;
  stockField("amount").value = kind === "adjust" ? item.stock : kind === "receive" ? ordered?.purchase ?? "" : "";
  upper.value = kind === "adjust" ? item.stockUpper ?? "" : kind === "receive" ? ordered?.purchaseUpper ?? "" : "";
  plus.checked = kind === "adjust" ? Boolean(item.stockPlus) : kind === "receive" && Boolean(ordered?.purchasePlus);
}

stockField("kind").addEventListener("change", () => updateStockDialog(true));
stockField("order").addEventListener("change", () => updateStockDialog(true));
byId("cancel-stock").addEventListener("click", () => byId("stock-dialog").close());
stockForm.addEventListener("submit", event => {
  event.preventDefault();
  const error = byId("stock-error");
  try {
    const item = workspace.materials.find(material => material.id === stockMaterialId);
    if (!item) throw new Error("This material is no longer in the library.");
    const upper = stockField("upper");
    const updated = recordStock(item, { kind: stockField("kind").value,
      amount: normalizeDecimal(stockField("amount").value),
      upper: !upper.disabled && upper.value ? normalizeDecimal(upper.value) : undefined,
      plus: !stockField("plus").disabled && stockField("plus").checked,
      note: stockField("note").value.trim(), source: stockForm.pendingOrders.get(stockField("order").value) });
    validateMaterial(updated);
    persist({ ...workspace, materials: workspace.materials.map(material => material.id === item.id ? updated : material) },
      `Stock updated for ${item.name}.`);
    byId("stock-dialog").close();
    renderMaterialImports();
  } catch (issue) {
    error.hidden = false;
    error.textContent = issue.message;
  }
});

byId("material-search").addEventListener("input", renderWorkspace);
byId("material-stock-filter").addEventListener("change", renderWorkspace);

function duplicateMaterial(item) {
  editMaterial({
    ...item, name: `${item.name} (copy)`, stock: "0", stockUpper: undefined, stockPlus: undefined,
  }, null);
  notify("Material copied into the form. Save it to create a separate record.");
}

function requestMaterialDeletion(item) {
  materialPendingDelete = item.id;
  const dialog = byId("delete-material-dialog");
  dialog.returnValue = "cancel";
  byId("delete-material-description").textContent =
    `Delete ${item.name} from the material library? Saved quotes retain the rates they already used.`;
  dialog.showModal();
}

byId("delete-material-dialog").addEventListener("close", safely(event => {
  const id = materialPendingDelete;
  materialPendingDelete = null;
  if (event.currentTarget.returnValue !== "delete" || !id) return;
  const removed = workspace.materials.find(material => material.id === id);
  if (!removed) return;
  persist({ ...workspace, materials: workspace.materials.filter(material => material.id !== id) },
    `${removed.name} deleted from the library.`);
  if (editingMaterial === id) resetMaterialForm();
  for (const draft of materialImports) {
    if (draft.destination === id) delete draft.destination;
  }
  renderMaterialImports();
  byId("library-heading").focus();
}));

function resetMaterialForm() {
  editingMaterial = null;
  editingImport = null;
  byId("material-import-edit").hidden = true;
  materialForm.reset();
  updateMaterialType();
  resetPhoto();
  byId("material-submit").textContent = "Add material";
  byId("cancel-material").hidden = true;
}

function updateMaterialType(applyUnit = false) {
  const leather = materialType.value === "leather";
  byId("material-weight-field").hidden = !leather;
  materialWeight.disabled = !leather;
  byId("leather-cut-field").hidden = !leather;
  materialForm.elements.namedItem("cut").disabled = !leather;
  for (const { key, formatField, exactLabel, rangeLabel } of quantityFormats) {
    const format = materialForm.elements.namedItem(`${key}Format`);
    const upper = materialForm.elements.namedItem(`${key}Upper`);
    const range = leather && format.value !== "exact";
    byId(formatField).hidden = !leather;
    format.disabled = !leather;
    byId(`${key}-upper-field`).hidden = !range;
    byId(`${key}-quantity-label`).textContent = range ? rangeLabel : exactLabel;
    upper.disabled = !range;
    upper.required = range;
  }
  byId("leather-range-hint").hidden = !leather || materialForm.elements.namedItem("purchaseFormat").value === "exact";
  const unit = materialType.selectedOptions[0]?.dataset.unit;
  if (applyUnit && unit) materialForm.elements.namedItem("unit").value = unit;
}

function showPhoto(photo) {
  materialPhoto = photo ?? "";
  const image = byId("material-photo");
  if (materialPhoto) image.src = materialPhoto;
  else image.removeAttribute("src");
  byId("material-photo-preview").hidden = !materialPhoto;
}

function resetPhoto(photo) {
  pendingPhoto = null;
  photoInput.value = "";
  byId("material-submit").disabled = false;
  showPhoto(photo);
}

async function makeThumbnail(file, maxEdge = 480) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 15 * 1024 * 1024) {
    throw new Error("Choose a JPEG, PNG, or WebP image up to 15 MB.");
  }
  let image;
  try { image = await createImageBitmap(file); }
  catch { throw new Error("This photo could not be opened. Choose another image."); }
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.8);
  } finally {
    image.close();
  }
}

function validateQuotePhoto(photo) {
  if (photo != null && photo !== "" && (typeof photo !== "string" || photo.length > 1000000 ||
      !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo))) {
    throw new Error("Invalid product photo.");
  }
}

function setQuotePhoto(photo) {
  pendingQuotePhoto = null;
  quotePhoto = photo ?? "";
  byId("quote-photo-file").value = "";
  byId("quote-photo-status").hidden = true;
  const preview = byId("quote-photo-thumbnail");
  if (quotePhoto) preview.src = quotePhoto;
  else preview.removeAttribute("src");
  byId("quote-photo-preview").hidden = !quotePhoto;
}

function validateMaterial(item) {
  if (!item || typeof item.id !== "string" || !item.id || typeof item.name !== "string" ||
      !item.name.trim() || typeof item.unit !== "string" || !item.unit.trim() ||
      !Number.isSafeInteger(item.cost) || item.cost < 0 ||
      !/^\d+(?:\.\d{1,6})?$/.test(item.purchase) || !Number.isFinite(Number(item.purchase)) ||
      Number(item.purchase) <= 0 || !/^\d+(?:\.\d{1,6})?$/.test(item.stock) ||
      !Number.isFinite(Number(item.stock)) || typeof item.link !== "string") {
    throw new Error("Enter a material name, unit, cost, usable purchase quantity, and stock on hand.");
  }
  if (item.link && !["https:", "http:"].includes(new URL(item.link).protocol)) {
    throw new Error("Supplier links must use HTTP or HTTPS.");
  }
  if (item.type != null && !["other", "leather", "thread", "filament", "hardware", "sheet", "packaging"].includes(item.type)) {
    throw new Error("Invalid material type.");
  }
  if (item.weight != null && (item.type !== "leather" || typeof item.weight !== "string" ||
      !/^\d+(?:\.\d{1,2})?$/.test(item.weight) || !Number.isFinite(Number(item.weight)) || Number(item.weight) <= 0)) {
    throw new Error("Enter a positive leather weight in ounces, with up to two decimal places.");
  }
  if (item.cut != null && (item.type !== "leather" || typeof item.cut !== "string" || item.cut.length > 60)) {
    throw new Error("Enter a leather cut or size up to 60 characters.");
  }
  for (const [key, label] of [["purchase", "purchase area"], ["stock", "stock on hand"]]) {
    const upper = item[`${key}Upper`];
    const plus = item[`${key}Plus`];
    if (upper != null && (item.type !== "leather" || typeof upper !== "string" ||
        !/^\d+(?:\.\d{1,6})?$/.test(upper) || !Number.isFinite(Number(upper)) || Number(upper) <= Number(item[key]))) {
      throw new Error(`The upper ${label} estimate must be greater than the lower estimate.`);
    }
    if (plus != null && (typeof plus !== "boolean" || !upper)) {
      throw new Error(`A ${label} range is required for a plus estimate.`);
    }
  }
  if (item.photo != null && (typeof item.photo !== "string" || item.photo.length > 400000 ||
      !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(item.photo))) {
    throw new Error("Invalid material photo.");
  }
  if (item.lowStock != null && (typeof item.lowStock !== "string" ||
      !/^\d+(?:\.\d{1,6})?$/.test(item.lowStock) || !Number.isFinite(Number(item.lowStock)))) {
    throw new Error("Enter a nonnegative low-stock threshold using the material unit.");
  }
  if (item.movements != null && (!Array.isArray(item.movements) ||
      item.movements.some(entry => !entry || !["receive", "use", "adjust"].includes(entry.kind)))) {
    throw new Error("Invalid stock history.");
  }
}

function sourceSummary(source) {
  return [source.vendor, source.document, source.order && `Order ${source.order}`, source.date,
    source.sku && `SKU ${source.sku}`, source.unitCost != null ? `${formatMoney(source.unitCost)} per ordered unit` : "",
    source.orderQuantity != null ? `Ordered: ${source.orderQuantity}` : "", source.description]
    .filter(Boolean).join(" · ");
}

function reviewIssue(item) {
  if (!item.purchase) return "Enter the usable quantity.";
  if (item.cost == null) return "Enter the purchase cost.";
  if (!item.unit) return "Enter the unit used in quotes.";
  if (item.name.length > 120) return "Shorten the material name to 120 characters.";
  try {
    validateMaterial(item);
    return "";
  } catch (error) {
    return error.message;
  }
}

function matchingMaterials(item) {
  return workspace.materials.filter(material => matchesImport(material, item));
}

function saveCandidate({ skipped, destination, ...item }, matches, materials) {
  const issue = reviewIssue(item);
  if (issue) throw new Error(issue);
  if (matches.length && !destination) throw new Error("Choose whether to update the match or create a separate record.");
  if (item.source) {
    item.source = { ...item.source, unit: item.unit, purchase: item.purchase,
      purchaseUpper: item.purchaseUpper, purchasePlus: item.purchasePlus };
  }
  if (!destination || destination === "new") {
    if (!Number(item.stock) && !item.stockUpper) return item;
    return recordStock({ ...item, stock: "0", stockUpper: undefined, stockPlus: undefined }, {
      kind: "adjust", amount: item.stock, upper: item.stockUpper, plus: item.stockPlus, note: "Opening stock from import",
      source: item.source,
    });
  }
  const existing = materials.find(material => material.id === destination);
  if (!existing) throw new Error("Choose an existing material again.");
  const merged = applyImportedMaterial(existing, item);
  validateMaterial(merged);
  return merged;
}

function importSaveStatus(message) {
  const status = byId("material-import-save-status");
  status.textContent = message;
  status.hidden = !message;
}

function renderMaterialImports() {
  const hasItems = materialImports.length > 0;
  byId("material-import-actions").hidden = !hasItems;
  const selected = materialImports.filter(item => !item.skipped);
  byId("save-material-import").textContent = "Save ready materials";
  byId("save-material-import").disabled = !selected.length;
  byId("material-import-list").replaceChildren(...materialImports.map(item => {
    const matches = matchingMaterials(item);
    const detail = () => {
      let progress = item.skipped ? "Skipped" : "Ready to save";
      if (!item.skipped) {
        try { saveCandidate(item, matches, workspace.materials); }
        catch (error) { progress = error.message; }
      }
      return [progress, item.cost == null ? "" : formatMoney(item.cost),
        item.weight ? `${item.weight} oz` : "",
        item.purchase ? quantityRange(item.purchase, item.purchaseUpper, item.purchasePlus) + " " + item.unit : "",
        sourceSummary(item.source)].filter(Boolean).join(" · ");
    };
    const controls = [
      action("Review or edit", () => {
        editMaterial(item, null);
        editingImport = item.id;
        byId("material-import-edit").hidden = false;
        byId("material-import-edit").textContent = [`Reviewing ${item.name}`, sourceSummary(item.source),
          "For an update, quantity on hand is the amount received to add to existing stock."].join(" · ");
        byId("material-submit").textContent = "Keep draft changes";
        byId("cancel-material").textContent = "Cancel review";
      }),
      action(item.skipped ? "Include" : "Skip", () => {
        item.skipped = !item.skipped;
        renderMaterialImports();
      }),
    ];
    if (workspace.materials.length && !item.skipped) {
      const label = element("label", matches.length ? "Possible inventory matches" : "Save as");
      const select = element("select");
      const addOptions = (heading, materials) => {
        if (!materials.length) return;
        const group = element("optgroup");
        group.label = heading;
        group.append(...materials.map(material => new Option(
          [`Update ${material.name}`, material.weight ? `${material.weight} oz` : "",
            `${material.stock} ${material.unit} on hand`].filter(Boolean).join(" · "), material.id)));
        select.append(group);
      };
      if (matches.length) select.append(new Option("Choose what to save", ""));
      select.append(new Option("Create a separate material", "new"));
      addOptions("Suggested matches", matches);
      addOptions("Other existing materials", workspace.materials.filter(material => !matches.includes(material)));
      select.value = item.destination || (matches.length ? "" : "new");
      select.addEventListener("change", () => {
        item.destination = select.value;
        row.querySelector(".record-identity p").textContent = detail();
        importSaveStatus("");
      });
      label.append(select);
      controls.unshift(label);
    }
    const row = record(item.name, detail(), controls);
    return row;
  }));
}

byId("material-import-files").addEventListener("change", async event => {
  const input = event.target;
  const files = Array.from(input.files);
  if (!files.length) return;
  importSaveStatus("");
  const status = byId("material-import-status");
  status.hidden = false;
  status.textContent = "Reading import files…";
  input.disabled = true;
  let added = 0;
  let repeated = 0;
  const problems = [];
  try {
    for (const file of files) {
      try {
        const rows = await readMaterialImport(file);
        const known = new Set([...workspace.materials, ...materialImports].flatMap(item =>
          materialSources(item).map(source => importDocumentKey(source, item.name))).filter(Boolean));
        for (const row of rows) {
          const key = importDocumentKey(row.source, row.name);
          if (key && known.has(key)) { repeated++; continue; }
          materialImports.push({ ...row, id: crypto.randomUUID(), effectiveAt: new Date().toISOString(), skipped: false });
          if (key) known.add(key);
          added++;
        }
      } catch (error) {
        problems.push(`${file.name} — ${error.message}`);
      }
    }
  } catch {
    problems.push("The importer could not load. Restart the local calculator server and refresh this page.");
  } finally {
    input.disabled = false;
    input.value = "";
    status.textContent = [`${added} drafts added.`, repeated ? `${repeated} order lines already imported or in review.` : "", ...problems]
      .filter(Boolean).join(" ");
    renderMaterialImports();
  }
});

function saveMaterialImports() {
  if (editingImport) throw new Error("Keep or cancel the open draft changes before saving the import.");
  const selected = materialImports.filter(item => !item.skipped);
  const materials = [...workspace.materials];
  const saved = new Set();
  const pending = [];
  for (const draft of selected) {
    try {
      const item = saveCandidate(draft, matchingMaterials(draft), materials);
      const index = materials.findIndex(material => material.id === item.id);
      if (index < 0) materials.push(item);
      else materials[index] = item;
      saved.add(draft.id);
    } catch (error) {
      pending.push(`${draft.name}: ${error.message}`);
    }
  }
  if (saved.size) {
    persist({ ...workspace, materials }, `${saved.size} imported materials saved.`);
    materialImports = materialImports.filter(item => !saved.has(item.id));
    renderMaterialImports();
  }
  const result = saved.size ? `Saved ${saved.size} ${saved.size === 1 ? "material" : "materials"}.` : "No materials are ready to save.";
  const remaining = pending.length ? ` ${pending.length} ${pending.length === 1 ? "draft needs" : "drafts need"} review. ${pending[0]}` : "";
  importSaveStatus(result + remaining);
}

byId("save-material-import").addEventListener("click", () => {
  try { saveMaterialImports(); }
  catch (error) { importSaveStatus(error.message); }
});

byId("discard-material-import").addEventListener("click", () => {
  if (editingImport) resetMaterialForm();
  materialImports = [];
  renderMaterialImports();
  importSaveStatus("");
  byId("material-import-status").textContent = "Import drafts discarded.";
});

byId("material-import-template").addEventListener("click", () => download("dacha-craft-materials.csv", "text/csv", csv([
  ["name", "type", "unit", "purchase_cost", "purchase", "stock", "link", "weight", "cut",
    "purchaseUpper", "purchasePlus", "stockUpper", "stockPlus", "description"],
  ["Example quarter hide", "leather", "sq ft", "48.00", "3", "0", "", "4.5", "1/4 hide", "4", "true", "", "", ""],
])));

function materialOptionLabel(item) {
  const details = item.type === "leather" && item.weight ? `${item.weight} oz · ${item.unit}` : item.unit;
  return `${item.name} (${details})`;
}

function materialRow(item, existing = {}) {
  return {
    id: existing.id, category: existing.category ?? "material",
    scope: existing.scope ?? "sellableUnit", usage: existing.usage ?? 1,
    label: materialOptionLabel(item), material: { id: item.id, name: item.name, type: item.type, unit: item.unit, effectiveAt: item.effectiveAt,
      purchaseUpper: item.purchaseUpper, purchasePlus: item.purchasePlus },
    rate: { cents: item.cost, units: item.purchase },
    ...(existing.cutArea ? { cutArea: existing.cutArea } : {}),
  };
}

function useCurrentRates(input) {
  return {
    ...input,
    recipe: input.recipe.map(row => {
      if (row.shopRate || row.preset) return shopRateCost(row.shopRate?.id ?? row.preset, row) ?? row;
      const item = workspace.materials.find(material => material.id === row.material?.id);
      return item && item.unit === row.material.unit ? materialRow(item, row) : row;
    }),
  };
}

function validateShopRates(rates) {
  if (!rates || (rates.ownerRateCents !== null && (!Number.isSafeInteger(rates.ownerRateCents) || rates.ownerRateCents < 0)) ||
      !Number.isSafeInteger(rates.electricityCents) || rates.electricityCents < 0 || !Array.isArray(rates.machines) ||
      new Set(rates.machines.map(item => item?.id)).size !== rates.machines.length) {
    throw new Error("Invalid shop rates.");
  }
  for (const machine of rates.machines) {
    if (typeof machine?.id !== "string" || !machine.id || machine.id === ownerRateId || typeof machine.label !== "string" || !machine.label.trim()) {
      throw new Error("Each machine needs a name and a unique ID.");
    }
    machineRate(machine, rates.electricityCents);
  }
}

const shopRateForm = byId("shop-rates-form");
const machineRateForm = byId("machine-rate-form");
const machineField = name => machineRateForm.elements.namedItem(name);

function showShopRates(selectedId = machineField("profile").value) {
  const settings = currentShopRates();
  shopRateForm.elements.namedItem("owner").value = settings.ownerRateCents == null ? "" : settings.ownerRateCents / 100;
  shopRateForm.elements.namedItem("electricity").value = settings.electricityCents / 100;
  const picker = machineField("profile");
  picker.replaceChildren(...settings.machines.map(machine => new Option(machine.label, machine.id)), new Option("Add a machine", ""));
  if (selectedId && settings.machines.some(machine => machine.id === selectedId)) picker.value = selectedId;
  fillMachineRate();
}

function fillMachineRate() {
  const machine = currentShopRates().machines.find(item => item.id === machineField("profile").value);
  const values = { label: machine?.label ?? "", watts: machine?.watts ?? 0,
    maintenance: (machine?.maintenanceCents ?? 0) / 100, replacement: (machine?.replacementCents ?? 0) / 100,
    lifetime: machine?.lifetimeHours ?? 0 };
  for (const [key, value] of Object.entries(values)) machineField(key).value = value;
  previewMachineRate();
}

function readMachineRate() {
  return {
    id: machineField("profile").value, label: machineField("label").value.trim(),
    watts: machineField("watts").valueAsNumber, maintenanceCents: hundredths(machineField("maintenance")),
    replacementCents: hundredths(machineField("replacement")), lifetimeHours: machineField("lifetime").valueAsNumber,
  };
}

function previewMachineRate() {
  const output = byId("machine-rate-preview");
  try {
    const rate = machineRate(readMachineRate(), currentShopRates().electricityCents);
    output.textContent = `Estimated running cost · ${formatMoney(rate.cents / 100)} per hour`;
  } catch (error) {
    output.textContent = error.message;
  }
}

shopRateForm.addEventListener("submit", safely(event => {
  event.preventDefault();
  const owner = shopRateForm.elements.namedItem("owner");
  const shopRates = { ...currentShopRates(), ownerRateCents: owner.value ? hundredths(owner) : null,
    electricityCents: hundredths(shopRateForm.elements.namedItem("electricity")) };
  validateShopRates(shopRates);
  persist({ ...workspace, shopRates }, "Shop rates saved.");
  previewMachineRate();
}));
machineField("profile").addEventListener("change", fillMachineRate);
machineRateForm.addEventListener("input", previewMachineRate);
machineRateForm.addEventListener("submit", safely(event => {
  event.preventDefault();
  const machine = readMachineRate();
  if (!machine.id) machine.id = crypto.randomUUID();
  const settings = currentShopRates();
  const machines = settings.machines.some(item => item.id === machine.id)
    ? settings.machines.map(item => item.id === machine.id ? machine : item) : [...settings.machines, machine];
  const shopRates = { ...settings, machines };
  validateShopRates(shopRates);
  persist({ ...workspace, shopRates }, "Machine profile saved.");
  showShopRates(machine.id);
}));

byId("pick-product").addEventListener("change", event => { byId("start-product-quote").disabled = !event.target.value; });
byId("save-product-recipe").addEventListener("click", safely(() => {
  const input = readQuote();
  if (!byId("product").value.trim() || !input.recipe.length) throw new Error("Enter a product name and add its recipe costs first.");
  calculateQuote(input);
  const existing = workspace.products.find(item => item.input.product.toLowerCase() === input.product.toLowerCase());
  const item = { id: existing?.id ?? crypto.randomUUID(), input: {
    ...reusableQuoteInput(input), batch: { ...input.batch, partialStarted: null },
    customer: customerQuoteContent(input.customer),
  } };
  persist({ ...workspace, products: [...workspace.products.filter(entry => entry.id !== item.id), item] },
    existing ? "Product recipe updated." : "Product recipe saved.");
  byId("pick-product").value = item.id;
  byId("start-product-quote").disabled = false;
}));
byId("start-product-quote").addEventListener("click", safely(() => {
  const item = workspace.products.find(product => product.id === byId("pick-product").value);
  if (!item) return;
  loadQuote(useCurrentRates(item.input));
  byId("quantity").focus();
}));

function openSavedQuote(item, editReady = false) {
  if (editReady && quoteWorkflowStage(item) !== "ready") throw new Error("Only ready-to-send quotes can be edited in place.");
  const customer = { issued: quoteDate(new Date(item.savedAt)), ...item.input.customer };
  loadQuote({ ...item.input, customer }, item.final && !editReady ? null : item.id);
  showView("quote-view");
}

function renderSavedQuotes() {
  const list = byId("saved-quotes");
  const groups = Object.fromEntries(Object.keys(quoteStageLabels).map(stage => [stage, []]));
  for (const item of workspace.quotes) groups[quoteWorkflowStage(item)].push(item);
  list.replaceChildren(...Object.entries(quoteStageLabels).flatMap(([stage, label]) => {
    if (!groups[stage].length) return [];
    const section = element("section", null, "saved-quote-group");
    const heading = element("h3", label);
    heading.id = `saved-quotes-${stage}`;
    section.setAttribute("aria-labelledby", heading.id);
    section.append(heading, ...groups[stage].map(item => savedQuoteRow(item, stage)));
    return [section];
  }));
  if (!workspace.quotes.length) list.append(element("p", "No saved quotes yet.", "hint"));
}

function savedQuoteRow(item, stage) {
  const quote = calculateQuote(item.input);
  const hasCosts = quote.lines.length > 0;
  const customer = () => previewCustomerQuote(item.input, "saved-view", item.savedAt);
  const review = () => openSavedQuote(item);
  const actions = [];
  let primary;
  if (stage === "draft") {
    primary = action("Review quote", review);
  } else if (stage === "ready" || stage === "sent") {
    primary = action("Open customer quote", customer);
    actions.push(stage === "ready" ? action("Mark sent", () => moveSavedQuote(item.id, "sent"))
      : action("Mark accepted", () => moveSavedQuote(item.id, "accepted")));
  } else if (stage === "accepted") {
    primary = action("Check materials", () => checkSavedQuoteMaterials(item, quote));
    actions.push(action("Mark completed", () => moveSavedQuote(item.id, "completed")));
  } else {
    primary = hasCosts
      ? action(item.actualJob ? "View job costs" : "Record job actuals", () => openQuoteUsage(item))
      : action("Open customer quote", customer);
  }
  primary.classList.add("quote-primary");
  const more = element("details", null, "quote-more");
  const options = element("div", null, "actions");
  options.append(action("View detailed quote", () => previewCustomerQuote(item.input, "saved-view", item.savedAt, true)));
  const payments = quotePayments(item);
  const orderTotal = orderPaymentTotal(item);
  const balance = paymentBalance(orderTotal, payments);
  const paymentActions = element("div", null, "quote-payment-actions");
  if (stage === "accepted" || stage === "completed") {
    if (balance > 0) paymentActions.append(action("Record payment", () => requestQuotePayment(item)));
    if (payments.length) paymentActions.append(action("View receipts", () => viewQuoteReceipts(item)));
  }
  if (stage !== "draft" && balance > 0) {
    paymentActions.append(action("Payment request", () => openPaymentRequest(item)));
  }
  if (canEditCompletedShipping(item)) {
    paymentActions.append(action(item.additionalShippingCents ? "Edit shipping charge" : "Add shipping charge",
      () => openCompletedShipping(item)));
  }
  if (stage === "draft" || stage === "accepted" || (stage === "completed" && hasCosts)) {
    options.append(action("Open customer quote", customer));
  }
  if (stage === "ready") options.append(action("Edit ready-to-send quote", () => openSavedQuote(item, true)),
    action("Mark accepted", () => moveSavedQuote(item.id, "accepted")));
  if (item.final) options.append(action("Open as draft", review));
  options.append(action("Duplicate as new quote", () => {
    const copy = { id: crypto.randomUUID(), final: false, savedAt: new Date().toISOString(),
      input: { ...reusableQuoteInput(item.input), customer: { ...customerQuoteContent(item.input.customer), issued: quoteDate() } } };
    persist({ ...workspace, quotes: [...workspace.quotes, copy] }, "Quote duplicated.");
    openSavedQuote(copy);
  }));
  options.append(action("Delete quote", () => requestQuoteDeletion(item)));
  more.append(element("summary", "More"), options);
  const details = [item.input.customer?.name, item.input.customer?.reference,
    formatMoney(orderTotal), new Date(item.savedAt).toLocaleDateString(),
    item.additionalShippingCents ? `${formatMoney(item.additionalShippingCents)} additional shipping` : "",
    payments.length || item.additionalShippingCents ? (balance === 0 ? "Paid in full" : `${formatMoney(balance)} balance due`) : "",
    item.actualJob ? "Job costs recorded" : "",
    item.stockRecordedAt ? "Stock usage recorded" : ""].filter(Boolean).join(" · ");
  const row = record(item.input.product, details,
    [primary, ...actions, more, ...(paymentActions.childElementCount ? [paymentActions] : [])]);
  row.classList.add("saved-quote-row");
  for (const button of actions) button.classList.add("quote-transition");
  row.dataset.quoteId = item.id;
  return row;
}

function receiptLabel(payment, index) {
  return `Receipt ${index + 1} · ${formatMoney(payment.cents)}`;
}

function viewQuoteReceipts(item) {
  const payments = quotePayments(item);
  if (payments.length === 1) {
    openReceipt(item, 0);
    return;
  }
  const dialog = byId("quote-receipts-dialog");
  byId("quote-receipts-list").replaceChildren(...payments.map((payment, index) =>
    action(`${receiptLabel(payment, index)} · ${payment.date}`, () => {
      openReceipt(item, index);
      dialog.close();
    })));
  dialog.showModal();
}

function requestQuoteDeletion(item) {
  const dialog = byId("delete-quote-dialog");
  dialog.dataset.quoteId = item.id;
  dialog.returnValue = "cancel";
  const quote = calculateQuote(item.input);
  const label = [item.input.product, item.input.customer?.reference,
    formatMoney(quote.customerTotalCents), new Date(item.savedAt).toLocaleDateString()].filter(Boolean).join(" · ");
  byId("delete-quote-description").textContent = `Permanently delete ${label} from Saved work?`;
  dialog.showModal();
}

const quotePaymentForm = byId("quote-payment-form");
const completedShippingForm = byId("completed-shipping-form");

function canEditCompletedShipping(item) {
  return quoteWorkflowStage(item) === "completed" && !quotePayments(item).some(payment => payment.additionalShippingCents > 0);
}

function openCompletedShipping(item) {
  const dialog = byId("completed-shipping-dialog");
  dialog.dataset.quoteId = item.id;
  completedShippingForm.elements.namedItem("shipping").value = (item.additionalShippingCents ?? 0) / 100;
  byId("completed-shipping-error").hidden = true;
  dialog.showModal();
}

byId("cancel-completed-shipping").addEventListener("click", () => byId("completed-shipping-dialog").close());
completedShippingForm.addEventListener("submit", event => {
  event.preventDefault();
  const dialog = byId("completed-shipping-dialog");
  const error = byId("completed-shipping-error");
  try {
    const item = workspace.quotes.find(quote => quote.id === dialog.dataset.quoteId);
    if (!item || !canEditCompletedShipping(item)) throw new Error("The shipping charge is already on a receipt and cannot be edited.");
    const additionalShippingCents = hundredths(completedShippingForm.elements.namedItem("shipping"));
    const updated = { ...item, additionalShippingCents };
    orderPaymentTotal(updated);
    persist({ ...workspace, quotes: workspace.quotes.map(quote => quote.id === item.id ? updated : quote) }, "Shipping charge saved.");
    dialog.close();
  } catch (issue) {
    error.textContent = issue.message;
    error.hidden = false;
  }
});

function requestQuotePayment(item) {
  const dialog = byId("quote-payment-dialog");
  dialog.dataset.quoteId = item.id;
  quotePaymentForm.reset();
  const date = quotePaymentForm.elements.namedItem("date");
  date.value = date.max = quoteDate();
  const total = orderPaymentTotal(item);
  const balance = paymentBalance(total, quotePayments(item));
  const amount = quotePaymentForm.elements.namedItem("amount");
  amount.value = amount.max = (balance / 100).toFixed(2);
  byId("quote-payment-summary").textContent = `${item.input.product} · ${formatMoney(balance)} balance due. Enter the amount you received.`;
  byId("quote-payment-error").hidden = true;
  dialog.showModal();
}

byId("cancel-quote-payment").addEventListener("click", () => byId("quote-payment-dialog").close());
quotePaymentForm.addEventListener("submit", event => {
  event.preventDefault();
  const dialog = byId("quote-payment-dialog");
  const error = byId("quote-payment-error");
  try {
    const item = workspace.quotes.find(quote => quote.id === dialog.dataset.quoteId);
    if (!item || !["accepted", "completed"].includes(quoteWorkflowStage(item))) {
      throw new Error("Choose an accepted or completed quote.");
    }
    const fields = new FormData(quotePaymentForm);
    const payment = { date: fields.get("date"), method: fields.get("method").trim(),
      reference: fields.get("reference").trim(), cents: hundredths(quotePaymentForm.elements.namedItem("amount")),
      ...(item.additionalShippingCents ? { additionalShippingCents: item.additionalShippingCents } : {}) };
    const payments = [...quotePayments(item), payment];
    validateQuotePayments(item.input, payments, item.additionalShippingCents);
    const updated = { ...item, payments };
    delete updated.payment;
    persist({ ...workspace, quotes: workspace.quotes.map(quote => quote.id === item.id ? updated : quote) }, "Payment recorded.");
    dialog.close();
    openReceipt(updated, payments.length - 1);
  } catch (issue) {
    error.hidden = false;
    error.textContent = issue.message;
  }
});

byId("delete-quote-dialog").addEventListener("close", safely(event => {
  const dialog = event.currentTarget;
  const id = dialog.dataset.quoteId;
  delete dialog.dataset.quoteId;
  if (dialog.returnValue !== "delete") return;
  const item = workspace.quotes.find(quote => quote.id === id);
  if (!item) return;
  persist({ ...workspace, quotes: workspace.quotes.filter(quote => quote.id !== id) }, `Quote deleted for ${item.input.product}.`);
  if (openQuote === id) newQuote();
  byId("saved-quotes-heading").focus();
}));

function moveSavedQuote(id, next) {
  const item = workspace.quotes.find(quote => quote.id === id);
  if (!item) throw new Error("This quote is no longer in Saved work.");
  const updated = advanceQuoteWorkflow(item, next);
  persist({ ...workspace, quotes: workspace.quotes.map(quote => quote.id === id ? updated : quote) },
    next === "sent" ? "Quote marked sent." : next === "accepted" ? "Quote marked accepted." : "Job marked completed.");
  byId("saved-quotes").querySelector(`[data-quote-id="${CSS.escape(id)}"] .quote-primary`)?.focus();
}

function checkSavedQuoteMaterials(item, quote) {
  const needs = quoteMaterialNeeds(quote.lines, workspace.materials);
  byId("quote-materials-product").textContent = item.input.product;
  byId("quote-materials-list").replaceChildren(...(needs.length
    ? needs.map(materialNeedRow)
    : [element("p", "This quote has no materials linked to the library.", "hint")]));
  byId("quote-materials-dialog").showModal();
}

function saveQuote(final) {
  const input = readQuote();
  const quote = calculateQuote(input);
  if (input.depositTerms) depositSplit(quote.customerTotalCents, input.depositTerms);
  validateCustomerDetails(input.customer);
  const existingIndex = workspace.quotes.findIndex(item => item.id === openQuote);
  const existing = workspace.quotes[existingIndex];
  const stage = existing ? quoteWorkflowStage(existing) : null;
  if (openQuote && stage !== "draft" && stage !== "ready") {
    throw new Error("This quote is no longer editable in place. Open it as a new draft to make changes.");
  }
  const id = existing?.id ?? crypto.randomUUID();
  const item = { ...existing, id, savedAt: new Date().toISOString(), input, final: final || stage === "ready" };
  const quotes = [...workspace.quotes];
  if (existingIndex < 0) quotes.push(item);
  else quotes[existingIndex] = item;
  persist({ ...workspace, quotes },
    final ? "Quote finalized and ready to send." : null);
  if (final) {
    newQuote();
    showView("saved-view");
    byId("saved-quotes-heading").focus();
  } else openQuote = id;
  return stage;
}

const quoteUsageForm = byId("quote-usage-form");
let quoteUsageId = null;

function openQuoteUsage(item) {
  quoteUsageId = item.id;
  const quote = calculateQuote(item.input);
  const recorded = Boolean(item.actualJob);
  const needs = quoteMaterialNeeds(quote.lines, workspace.materials);
  const tracked = quote.lines.some(line => line.material?.id);
  const lines = byId("quote-usage-lines");
  lines.replaceChildren(...quote.lines.map(line => {
    const isTime = ["labor", "ownerLabor", "machine"].includes(line.category);
    const unit = isTime ? "minutes" : line.material?.unit ?? "units";
    const field = element("label", `${line.label || line.category} · ${unit}`);
    const amount = element("input");
    Object.assign(amount, { type: "number", min: "0", step: "any", required: true,
      value: item.actualJob?.amounts[line.id] ?? line.totalUsage, readOnly: recorded });
    amount.dataset.lineId = line.id;
    field.append(amount, element("span", `Quoted ${line.totalUsage} ${unit} · ${formatMoney(line.amountCents)}`, "hint"));
    return field;
  }));
  const stock = quoteUsageForm.elements.namedItem("deduct-stock");
  stock.checked = !recorded && tracked && !item.stockRecordedAt;
  byId("job-stock-option").hidden = recorded || !tracked || Boolean(item.stockRecordedAt);
  const stockNote = byId("job-stock-note");
  stockNote.textContent = item.stockRecordedAt ? "Stock usage is already recorded for this job."
    : needs.some(need => !need.matchingUnit) ? "Some materials are missing or have changed units. Check the library before deducting stock."
    : "";
  stockNote.hidden = !stockNote.textContent;
  byId("quote-usage-heading").textContent = recorded ? "Quoted vs. actual job costs" : "Record job actuals";
  byId("job-actual-instructions").textContent = recorded
    ? "Actual quantities are priced using the original quote’s rates."
    : "Enter totals for the whole job. Change what you used or how long you worked. Costs use the original quote’s rates.";
  byId("cancel-quote-usage").textContent = recorded ? "Close" : "Cancel";
  byId("save-job-actuals").hidden = recorded;
  byId("use-actual-recipe").hidden = !recorded || Boolean(item.actualJob?.recipeUpdatedAt) || !savedRecipeFor(item);
  byId("quote-usage-error").hidden = true;
  updateJobActuals();
  const dialog = byId("quote-usage-dialog");
  if (!dialog.open) dialog.showModal();
}

function savedRecipeFor(item) {
  return workspace.products.find(product => product.input.product.toLowerCase() === item.input.product.toLowerCase());
}

function jobActualAmounts() {
  return Object.fromEntries(Array.from(quoteUsageForm.querySelectorAll("[data-line-id]"), input =>
    [input.dataset.lineId, normalizeDecimal(input.value)]));
}

function updateJobActuals() {
  const item = workspace.quotes.find(quote => quote.id === quoteUsageId);
  const totals = byId("job-actual-totals");
  if (!item) return;
  try {
    const { estimated, actual, costDifferenceCents } = calculateActualJob(item.input, jobActualAmounts());
    const values = [["Quoted production cost", estimated.productionCents], ["Actual production cost", actual.productionCents],
      ["Cost difference", costDifferenceCents], ["Quoted profit", estimated.profitCents], ["Profit using actual costs", actual.profitCents]];
    totals.replaceChildren(...values.map(([label, cents]) => {
      const row = element("div");
      row.append(element("dt", label), element("dd", formatMoney(cents)));
      return row;
    }));
  } catch {
    totals.replaceChildren();
  }
}

byId("cancel-quote-usage").addEventListener("click", () => byId("quote-usage-dialog").close());
quoteUsageForm.addEventListener("input", updateJobActuals);
quoteUsageForm.addEventListener("submit", event => {
  event.preventDefault();
  const error = byId("quote-usage-error");
  try {
    const item = workspace.quotes.find(quote => quote.id === quoteUsageId);
    if (!item || quoteWorkflowStage(item) !== "completed" || item.actualJob) {
      throw new Error("Actuals can only be recorded once for a completed job.");
    }
    const amounts = jobActualAmounts();
    const { actual } = calculateActualJob(item.input, amounts);
    const now = new Date().toISOString();
    const deduct = !item.stockRecordedAt && quoteUsageForm.elements.namedItem("deduct-stock").checked;
    const uses = deduct ? quoteMaterialNeeds(actual.lines, workspace.materials).map(need => ({
      id: need.id, unit: need.unit, amount: need.movementQuantity,
    })).filter(use => Number(use.amount) > 0) : [];
    const note = `${item.input.product}${item.input.customer?.reference ? " · " + item.input.customer.reference : ""}`;
    const materials = uses.length ? applyQuoteUsage(workspace.materials, uses, note, now) : workspace.materials;
    const updated = { ...item, actualJob: { recordedAt: now, amounts },
      ...(uses.length ? { stockRecordedAt: now } : {}) };
    const quotes = workspace.quotes.map(quote => quote.id === item.id ? updated : quote);
    persist({ ...workspace, materials, quotes }, `Job actuals saved for ${item.input.product}.`);
    openQuoteUsage(updated);
  } catch (issue) {
    error.hidden = false;
    error.textContent = issue.message;
  }
});

byId("use-actual-recipe").addEventListener("click", () => {
  const error = byId("quote-usage-error");
  try {
    const item = workspace.quotes.find(quote => quote.id === quoteUsageId);
    const product = item && savedRecipeFor(item);
    if (!item?.actualJob || !product) throw new Error("There is no saved recipe for this job.");
    const { recipe, changed } = applyActualsToRecipe(product.input, item.input, item.actualJob.amounts);
    if (!changed) throw new Error("No matching recipe quantities need updating.");
    const updated = { ...item, actualJob: { ...item.actualJob, recipeUpdatedAt: new Date().toISOString() } };
    const products = workspace.products.map(entry => entry.id === product.id
      ? { ...entry, input: { ...entry.input, recipe } } : entry);
    const quotes = workspace.quotes.map(quote => quote.id === item.id ? updated : quote);
    persist({ ...workspace, products, quotes }, `${changed} saved recipe quantities updated.`);
    openQuoteUsage(updated);
    error.hidden = false;
    error.textContent = `${changed} saved recipe quantities updated for future quotes.`;
  } catch (issue) {
    error.hidden = false;
    error.textContent = issue.message;
  }
});

function validateCustomerDetails(customer) {
  if (customer?.expiration && customer.expiration < customer.issued) {
    throw new RangeError("The quote expiration date must be on or after the quote date.");
  }
}

function customerQuoteContent({ description = "", included = "", leadTime = "", photo } = {}) {
  return { description, included, leadTime, ...(photo ? { photo } : {}) };
}

function customerEmailKey(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function matchingCustomerByEmail(email) {
  const key = customerEmailKey(email);
  if (!key) return null;
  const matches = workspace.customers.filter(customer => customerEmailKey(customer.email) === key);
  return matches.length === 1 ? matches[0] : null;
}

function customerForQuote(item) {
  const contact = item.input.customer;
  return contact?.id ? workspace.customers.find(customer => customer.id === contact.id)
    : matchingCustomerByEmail(contact?.email);
}

function validateCustomerRecord(customer) {
  if (typeof customer.name !== "string" || !customer.name.trim() || customer.name.length > 120 ||
      typeof customer.email !== "string" || customer.email.length > 160 ||
      (customer.email && !/^[^\s@,;?]+@[^\s@,;?]+$/.test(customer.email)) ||
      typeof customer.phone !== "string" || customer.phone.length > 50 ||
      (customer.marketingOptInAt != null && (!customer.email || Number.isNaN(Date.parse(customer.marketingOptInAt))))) {
    throw new Error("Enter a customer name and valid contact details. Marketing opt-in requires an email address.");
  }
}

const customerForm = byId("customer-form");
let editingCustomer = null;

function renderCustomers() {
  const picker = byId("quote-customer-picker");
  const customers = [...workspace.customers].sort((a, b) => a.name.localeCompare(b.name));
  choices(picker, "Enter customer manually", customers.map(customer =>
    [customer.email ? `${customer.name} · ${customer.email}` : customer.name, customer.id]));
  const query = byId("customer-search").value.trim().toLowerCase();
  const list = byId("customer-list");
  const quotesByCustomer = new Map();
  for (const quote of workspace.quotes) {
    const contact = customerForQuote(quote);
    if (!contact) continue;
    const existing = quotesByCustomer.get(contact.id) ?? [];
    existing.push(quote);
    quotesByCustomer.set(contact.id, existing);
  }
  list.replaceChildren(...customers.filter(customer =>
    [customer.name, customer.email, customer.phone].some(value => value.toLowerCase().includes(query))).map(customer => {
    const quotes = (quotesByCustomer.get(customer.id) ?? []).slice()
      .sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
    const detail = [customer.email, customer.phone, customer.marketingOptInAt ? "Marketing opted in" : "",
      `${quotes.length} ${quotes.length === 1 ? "quote" : "quotes"}`].filter(Boolean).join(" · ");
    const row = record(customer.name, detail, [
      action("New quote", () => {
        newQuote();
        applyCustomerToQuote(customer);
        showView("quote-view");
        byId("product").focus();
      }),
      action("Edit customer", () => editCustomer(customer)),
    ]);
    if (quotes.length) {
      const history = element("details", null, "customer-history");
      history.append(element("summary", "Quotes and receipts"), ...quotes.map(item => {
        const status = quoteStageLabels[quoteWorkflowStage(item)];
        const actions = [action(item.final ? "Customer quote" : "Review draft", () =>
          item.final ? previewCustomerQuote(item.input, "customers-view", item.savedAt) : openSavedQuote(item)),
        action("Repeat order", () => repeatCustomerQuote(item, customer))];
        quotePayments(item).forEach((payment, index) => actions.push(action(receiptLabel(payment, index), () =>
          openReceipt(item, index, "customers-view"))));
        return record(item.input.product, [status, formatMoney(orderPaymentTotal(item)),
          new Date(item.savedAt).toLocaleDateString()].join(" · "), actions);
      }));
      row.append(history);
    }
    return row;
  }));
  if (!list.childElementCount) list.append(element("p", query ? "No customers match your search." : "No customers saved yet.", "hint"));
}

function applyCustomerToQuote(customer) {
  byId("quote-customer-picker").value = customer.id;
  byId("quote-customer").value = customer.name;
  byId("quote-email").value = customer.email;
  byId("quote-phone").value = customer.phone;
  update();
}

function repeatCustomerQuote(item, customer) {
  const input = reusableQuoteInput(item.input);
  loadQuote(useCurrentRates({ ...input, customer: { ...customerQuoteContent(input.customer),
    id: customer.id, name: customer.name, email: customer.email, phone: customer.phone, issued: quoteDate() } }));
  showView("quote-view");
  byId("quantity").focus();
}

function editCustomer(customer) {
  editingCustomer = customer.id;
  for (const key of ["name", "email", "phone"]) customerForm.elements.namedItem(key).value = customer[key];
  customerForm.elements.namedItem("marketing").checked = Boolean(customer.marketingOptInAt);
  byId("save-customer").textContent = "Save customer";
  byId("cancel-customer").hidden = false;
  customerForm.elements.namedItem("name").focus();
}

function resetCustomerForm() {
  editingCustomer = null;
  customerForm.reset();
  byId("save-customer").textContent = "Add customer";
  byId("cancel-customer").hidden = true;
}

customerForm.addEventListener("submit", safely(event => {
  event.preventDefault();
  const fields = new FormData(customerForm);
  const previous = workspace.customers.find(customer => customer.id === editingCustomer);
  const customer = { id: previous?.id ?? crypto.randomUUID(), name: fields.get("name").trim(),
    email: fields.get("email").trim(), phone: fields.get("phone").trim() };
  if (fields.has("marketing")) {
    customer.marketingOptInAt = previous?.email === customer.email && previous.marketingOptInAt
      ? previous.marketingOptInAt : new Date().toISOString();
  }
  validateCustomerRecord(customer);
  const key = customerEmailKey(customer.email);
  if (key && workspace.customers.some(item => item.id !== customer.id && customerEmailKey(item.email) === key)) {
    throw new Error("A customer already uses that email. Edit the existing customer instead.");
  }
  persist({ ...workspace, customers: [...workspace.customers.filter(item => item.id !== customer.id), customer] }, "Customer saved.");
  resetCustomerForm();
}));
byId("cancel-customer").addEventListener("click", resetCustomerForm);
customerForm.elements.namedItem("email").addEventListener("input", () => {
  const previous = workspace.customers.find(customer => customer.id === editingCustomer);
  if (previous?.marketingOptInAt && customerEmailKey(previous.email) !==
      customerEmailKey(customerForm.elements.namedItem("email").value)) {
    customerForm.elements.namedItem("marketing").checked = false;
  }
});
byId("customer-search").addEventListener("input", renderCustomers);
byId("quote-customer-picker").addEventListener("change", event => {
  const customer = workspace.customers.find(item => item.id === event.target.value);
  if (customer) applyCustomerToQuote(customer);
});
byId("save-quote-customer").addEventListener("click", safely(() => {
  const selected = workspace.customers.find(item => item.id === byId("quote-customer-picker").value);
  if (selected) { notify("This quote already has a saved customer. Edit their contact details in Customers."); return; }
  const email = byId("quote-email").value.trim();
  const existing = matchingCustomerByEmail(email);
  if (existing) {
    byId("quote-customer-picker").value = existing.id;
    notify("Quote linked to the existing customer.");
    return;
  }
  const customer = { id: crypto.randomUUID(), name: byId("quote-customer").value.trim(),
    email, phone: byId("quote-phone").value.trim() };
  validateCustomerRecord(customer);
  persist({ ...workspace, customers: [...workspace.customers, customer] }, "Customer saved and linked to this quote.");
  byId("quote-customer-picker").value = customer.id;
}));
byId("export-marketing-customers").addEventListener("click", safely(() => {
  const optedIn = workspace.customers.filter(customer => customer.email && customer.marketingOptInAt);
  if (!optedIn.length) throw new Error("No customers have opted in to marketing email.");
  download("dacha-craft-marketing-customers.csv", "text/csv", csv([
    ["Name", "Email", "Opted in on"], ...optedIn.map(customer => [customer.name, customer.email, customer.marketingOptInAt]),
  ]));
}));

function reusableQuoteInput(input) {
  const { shippingDestinations, depositTerms, ...copy } = input;
  return shippingDestinations ? { ...copy, shippingChargeCents: 0 } : copy;
}

function materialDescription(lines) {
  const names = new Map();
  for (const { category, usage, label, material } of lines) {
    if (category !== "material" || !(Number(usage) > 0)) continue;
    const name = (material?.name ?? (material ? label.replace(/\s+\([^()]*\)$/, "") : label)).trim();
    if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  }
  if (!names.size) return "";
  const list = new Intl.ListFormat("en-US", { type: "conjunction" });
  return `Made with ${list.format(Array.from(names.values()))}.`;
}

function includedFromRecipe(lines) {
  const work = new Set();
  const steps = [
    ["Personalization", /\bpersonali[sz]/i], ["Engraving", /\bengrav(?:e|ed|ing)\b/i],
    ["Printing", /\bprint(?:ed|ing)?\b/i], ["Stitching", /\bstitch(?:ed|ing)?\b/i],
    ["Assembly", /\bassembl(?:e|ed|y|ing)\b/i],
    ["Hand finishing", /\bhand[- ]finish(?:ed|ing)?\b/i], ["Finishing", /\bfinish(?:ed|ing)?\b/i],
    ["Packaging", /\bpack(?:ed|ing|aging)?\b/i],
  ];
  for (const { category, usage, label, material } of lines) {
    if (!(Number(usage) > 0)) continue;
    if (category === "packaging" || material?.type === "packaging") work.add("Packaging");
    if (!["ownerLabor", "labor", "machine"].includes(category) || /\b(?:electricity|maintenance|depreciation)\b/i.test(label)) continue;
    for (const [name, pattern] of steps) {
      if (pattern.test(label)) work.add(name);
    }
  }
  if (work.has("Hand finishing")) work.delete("Finishing");
  return steps.filter(([name]) => work.has(name)).map(([name]) => name).join("\n");
}

function quotePayments(item) {
  return item.payments ?? (item.payment ? [item.payment] : []);
}

function paymentBalance(total, payments) {
  return payments.reduce((balance, payment) => balance - payment.cents, total);
}

function orderPaymentInput(input, additionalShippingCents = 0) {
  if (!Number.isSafeInteger(additionalShippingCents) || additionalShippingCents < 0) throw new Error("Enter a valid shipping charge.");
  return additionalShippingCents ? { ...input, additionalShippingCents,
    shippingChargeCents: (input.shippingChargeCents ?? 0) + additionalShippingCents } : input;
}

function orderPaymentTotal(item) {
  return calculateQuote(orderPaymentInput(item.input, item.additionalShippingCents)).customerTotalCents;
}

function validateQuotePayments(input, payments, additionalShippingCents = 0) {
  if (!Array.isArray(payments)) throw new Error("Invalid payment history.");
  let balance = calculateQuote(input).customerTotalCents;
  let appliedShipping = 0;
  for (const payment of payments) {
    const date = typeof payment?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(payment.date)
      ? new Date(`${payment.date}T00:00:00Z`) : null;
    if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== payment.date ||
        typeof payment.method !== "string" || typeof payment.reference !== "string" ||
        !Number.isSafeInteger(payment.cents) || payment.cents <= 0) {
      throw new Error("Enter a valid payment date and an amount greater than zero.");
    }
    const shipping = payment.additionalShippingCents ?? 0;
    if (!Number.isSafeInteger(shipping) || shipping < appliedShipping || shipping > additionalShippingCents) {
      throw new Error("Invalid shipping amount in payment history.");
    }
    balance += shipping - appliedShipping;
    appliedShipping = shipping;
    balance -= payment.cents;
    if (balance < 0) throw new Error("The payment amount exceeds the balance due.");
  }
}

function openReceipt(item, index, returnView = "saved-view") {
  const payments = quotePayments(item);
  validateQuotePayments(item.input, payments, item.additionalShippingCents);
  const payment = payments[index];
  if (!payment) throw new Error("This payment is no longer available.");
  const input = orderPaymentInput(item.input, payment.additionalShippingCents);
  const total = calculateQuote(input).customerTotalCents;
  const receipt = { ...payment, number: index + 1, orderTotal: total,
    balance: paymentBalance(total, payments.slice(0, index + 1)) };
  previewCustomerQuote(input, returnView, item.savedAt, false, receipt);
}

function openPaymentRequest(item) {
  if (quoteWorkflowStage(item) === "completed") {
    previewCustomerQuote(orderPaymentInput(item.input, item.additionalShippingCents),
      "saved-view", item.savedAt, false, null, paymentRequestAmounts(item, "balance"));
    return;
  }
  const dialog = byId("payment-request-dialog");
  dialog.dataset.quoteId = item.id;
  paymentRequestForm.reset();
  const terms = item.input.depositTerms;
  if (terms) {
    paymentRequestForm.elements.namedItem("kind").value = terms.kind;
    paymentRequestForm.elements.namedItem(terms.kind).value = terms.amount / 100;
  }
  updatePaymentRequest();
  dialog.showModal();
}

function paymentRequestAmounts(item, kind, amount = 0) {
  const total = orderPaymentTotal(item);
  const balance = paymentBalance(total, quotePayments(item));
  if (balance <= 0) throw new Error("This quote has no outstanding balance.");
  const paid = total - balance;
  if (kind === "balance") return { dueNow: balance, dueOnCompletion: 0, paid };
  const split = depositSplit(total, { kind, amount });
  if (split.upfront <= paid) throw new Error("Payments already recorded cover this deposit. Choose the outstanding balance to request the rest.");
  return { dueNow: split.upfront - paid, dueOnCompletion: split.onCompletion, paid };
}

function depositSplit(total, { kind, amount }) {
  if (!Number.isSafeInteger(amount) || amount <= 0 ||
      (kind === "percent" && amount >= 10000) || !["percent", "fixed"].includes(kind)) {
    throw new Error("Enter a deposit greater than zero and less than the full order total.");
  }
  const deposit = kind === "percent" ? Number((BigInt(total) * BigInt(amount) + 5000n) / 10000n) : amount;
  if (deposit >= total || deposit <= 0) throw new Error("Enter a deposit greater than zero and less than the full order total.");
  return { upfront: deposit, onCompletion: total - deposit };
}

function syncQuoteDepositControls() {
  const mode = byId("quote-deposit-kind").value;
  for (const kind of ["percent", "fixed"]) {
    byId(`quote-deposit-${kind}-field`).hidden = mode !== kind;
    byId(`quote-deposit-${kind}`).disabled = mode !== kind;
  }
}

function renderQuoteDepositSummary(input, quote) {
  const status = byId("quote-deposit-summary");
  status.hidden = !input.depositTerms;
  if (!input.depositTerms) return;
  try {
    const { upfront, onCompletion } = depositSplit(quote.customerTotalCents, input.depositTerms);
    status.textContent = `${formatMoney(upfront)} upfront · ${formatMoney(onCompletion)} due on completion`;
    status.classList.remove("loss");
  } catch (error) {
    status.textContent = error.message;
    status.classList.add("loss");
  }
}

const paymentRequestForm = byId("payment-request-form");

function updatePaymentRequest() {
  const fields = paymentRequestForm.elements;
  const kind = fields.namedItem("kind").value;
  for (const mode of ["percent", "fixed"]) {
    byId(`deposit-${mode}-field`).hidden = mode !== kind;
    fields.namedItem(mode).disabled = mode !== kind;
  }
  const status = byId("payment-request-summary");
  const preview = byId("preview-payment-request");
  try {
    const item = workspace.quotes.find(quote => quote.id === byId("payment-request-dialog").dataset.quoteId);
    if (!item) throw new Error("This quote is no longer in Saved work.");
    if (kind !== "balance" && !fields.namedItem(kind).value) throw new Error("Enter the deposit amount.");
    const request = paymentRequestAmounts(item, kind, kind === "balance" ? 0 : hundredths(fields.namedItem(kind)));
    status.textContent = `${formatMoney(request.dueNow)} due now${request.dueOnCompletion ? ` · ${formatMoney(request.dueOnCompletion)} due on completion` : ""}`;
    status.classList.remove("loss");
    preview.disabled = false;
    return { item, request };
  } catch (error) {
    status.textContent = error.message;
    status.classList.add("loss");
    preview.disabled = true;
    return null;
  }
}

paymentRequestForm.addEventListener("input", updatePaymentRequest);
byId("cancel-payment-request").addEventListener("click", () => byId("payment-request-dialog").close());
paymentRequestForm.addEventListener("submit", safely(event => {
  event.preventDefault();
  const result = updatePaymentRequest();
  if (!result) return;
  const { item, request } = result;
  byId("payment-request-dialog").close();
  previewCustomerQuote(item.input, "saved-view", item.savedAt, false, null, request);
}));

function receiptEmailLink(input, quote, customer, payment, dateLabel, request = null) {
  const email = typeof customer.email === "string" && /^[^\s@,;?]+@[^\s@,;?]+$/.test(customer.email)
    ? customer.email.split("@").map(encodeURIComponent).join("@") : "";
  const kind = request ? "payment request" : `receipt ${payment.number}`;
  const subject = `Dacha Craft ${kind}${customer.reference ? " · " + customer.reference : ""}`.replace(/[\r\n]+/g, " ");
  const body = [
    customer.name ? `Hi ${customer.name},` : "Hello,",
    "",
    request ? "Here is the outstanding balance for your Dacha Craft order."
      : "Thank you for your payment. Here is your receipt from Dacha Craft.",
    customer.reference && `Quote reference: ${customer.reference}`,
    `${input.product} × ${input.quantity} at ${formatMoney(input.priceCents)}: ${formatMoney(quote.itemSubtotalCents)}`,
    quote.setupCents ? `Setup: ${formatMoney(quote.setupCents)}` : null,
    input.shippingChargeCents > (input.additionalShippingCents ?? 0)
      ? `Shipping: ${formatMoney(input.shippingChargeCents - (input.additionalShippingCents ?? 0))}` : null,
    ...(input.shippingDestinations?.map(destination =>
      `  ${destination.label} · ${destination.quantity} items · ${formatMoney(destination.chargeCents)} shipping`) ?? []),
    input.additionalShippingCents ? `Additional shipping: ${formatMoney(input.additionalShippingCents)}` : null,
    quote.discountCents ? `Discount: ${formatMoney(-quote.discountCents)}` : null,
    `Order total (USD): ${formatMoney(quote.customerTotalCents)}`,
    ...(request ? [
      `Payments already received (USD): ${formatMoney(request.paid)}`,
      `Due now (USD): ${formatMoney(request.dueNow)}`,
      ...(request.dueOnCompletion ? [`Due when the order is completed (USD): ${formatMoney(request.dueOnCompletion)}`] : []),
    ] : [
      `Payment received (USD): ${formatMoney(payment.cents)}`,
      `Balance after this payment (USD): ${formatMoney(payment.balance)}`,
      `Paid on: ${dateLabel(payment.date)}`,
      payment.method && `Payment method: ${payment.method}`,
      payment.reference && `Payment reference: ${payment.reference}`,
    ]),
  ].filter(line => line != null && line !== false);
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.join("\r\n"))}`;
}

function previewCustomerQuote(input, returnView = "quote-view", savedAt, internal = false, payment = null, request = null) {
  const quote = calculateQuote(input);
  const customer = { issued: quoteDate(savedAt ? new Date(savedAt) : undefined), ...input.customer };
  validateCustomerDetails(customer);
  const dateLabel = value => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" })
    .format(new Date(`${value}T00:00:00Z`));
  const pair = (label, value) => {
    const row = element("div");
    row.append(element("dt", label), element("dd", value));
    return row;
  };
  const metadata = [];
  if (customer.name) metadata.push(pair("Prepared for", customer.name));
  if (customer.email) metadata.push(pair("Email", customer.email));
  if (customer.phone) metadata.push(pair("Phone", customer.phone));
  metadata.push(pair("Quote date", dateLabel(customer.issued)));
  if (customer.reference) metadata.push(pair("Quote reference", customer.reference));
  if (request) {
    metadata.push(pair("Request date", dateLabel(quoteDate())));
  } else if (payment) {
    metadata.push(pair("Payment number", String(payment.number)));
    metadata.push(pair("Paid on", dateLabel(payment.date)));
    if (payment.method) metadata.push(pair("Payment method", payment.method));
    if (payment.reference) metadata.push(pair("Payment reference", payment.reference));
  } else if (customer.expiration) metadata.push(pair("Valid through", dateLabel(customer.expiration)));
  byId("customer-quote-meta").replaceChildren(...metadata);

  const row = element("tr");
  const product = element("td", input.product);
  if (customer.description) product.append(element("p", customer.description, "customer-description"));
  row.append(product, element("td", input.quantity), element("td", formatMoney(input.priceCents)),
    element("td", formatMoney(quote.itemSubtotalCents)));
  byId("customer-quote-items").replaceChildren(row);
  const productImage = byId("customer-product-image");
  const photo = payment || request ? "" : customer.photo;
  byId("customer-product-photo").hidden = !photo;
  if (photo) {
    productImage.src = photo;
    productImage.alt = input.product;
  } else {
    productImage.removeAttribute("src");
    productImage.alt = "";
  }

  const adjustments = [];
  if (quote.setupCents) adjustments.push(pair("Setup", formatMoney(quote.setupCents)));
  const originalShipping = quote.shippingChargeCents - (input.additionalShippingCents ?? 0);
  if (originalShipping) adjustments.push(pair("Shipping", formatMoney(originalShipping)));
  if (input.additionalShippingCents) adjustments.push(pair("Additional shipping", formatMoney(input.additionalShippingCents)));
  if (quote.discountCents) adjustments.push(pair("Discount", formatMoney(-quote.discountCents)));
  const total = pair(payment || request ? "Order total (USD)" : "Quote total (USD)", formatMoney(quote.customerTotalCents));
  total.classList.add("customer-total");
  adjustments.push(total);
  if (request) {
    adjustments.push(pair("Payments already received (USD)", formatMoney(request.paid)),
      pair("Due now (USD)", formatMoney(request.dueNow)));
    adjustments.at(-1).classList.add("customer-total");
    if (request.dueOnCompletion) {
      adjustments.push(pair("Due when the order is completed (USD)", formatMoney(request.dueOnCompletion)));
    }
  } else if (payment) {
    adjustments.push(
      pair("Payment received (USD)", formatMoney(payment.cents)),
      pair("Balance after this payment (USD)", formatMoney(payment.balance)));
  } else if (input.depositTerms) {
    const { upfront, onCompletion } = depositSplit(quote.customerTotalCents, input.depositTerms);
    adjustments.push(pair("Deposit due upfront (USD)", formatMoney(upfront)),
      pair("Balance due on completion (USD)", formatMoney(onCompletion)));
  }
  byId("customer-quote-totals").replaceChildren(...adjustments);
  const destinations = input.shippingDestinations ?? [];
  byId("customer-shipping-breakdown").hidden = !destinations.length;
  byId("customer-shipping-rows").replaceChildren(...destinations.map(destination => {
    const shippingRow = element("tr");
    shippingRow.append(element("td", destination.label), element("td", destination.quantity),
      element("td", formatMoney(destination.chargeCents)));
    return shippingRow;
  }));
  const scope = byId("customer-quote-scope");
  const notes = payment || request ? [] : [["What’s included", customer.included], ["Lead time", customer.leadTime]];
  scope.replaceChildren(...notes.filter(([, value]) => value).map(([label, value]) => {
    const block = element("section");
    block.append(element("h2", label), element("p", value, "customer-description"));
    return block;
  }));
  scope.hidden = !scope.childElementCount;
  byId("customer-quote-heading").textContent = input.product;
  byId("customer-document-type").textContent = request ? "Payment request"
    : payment ? `Receipt ${payment.number}` : internal ? "Internal estimate" : "Customer quote";
  byId("customer-quote-footer").hidden = internal;
  const emailReceipt = byId("email-receipt");
  emailReceipt.hidden = !payment && !request;
  byId("email-receipt-pdf").hidden = !payment && !request;
  byId("email-receipt-pdf").dataset.filename = request ? "dacha-craft-payment-request" : payment ? `dacha-craft-receipt-${payment.number}` : "";
  if (payment || request) emailReceipt.href = receiptEmailLink(input, quote, customer, payment, dateLabel, request);
  else emailReceipt.removeAttribute("href");
  byId("internal-quote-details").hidden = !internal;
  byId("internal-quote-lines").replaceChildren();
  byId("internal-quote-totals").replaceChildren();
  if (internal) renderInternalQuote(input, quote, pair);
  byId("back-from-customer").dataset.returnView = returnView;
  showView("customer-view");
  byId("customer-quote-heading").focus();
}

function renderInternalQuote(input, quote, pair) {
  const labels = { material: "Material", machine: "Machine time", labor: "Paid labor",
    ownerLabor: "Owner labor", packaging: "Packaging" };
  byId("internal-quote-table").hidden = !quote.lines.length;
  byId("internal-quote-no-costs").hidden = Boolean(quote.lines.length);
  byId("internal-quote-lines").replaceChildren(...quote.lines.map(line => {
    const category = labels[line.category] ?? "Production cost";
    const time = ["labor", "ownerLabor", "machine"].includes(line.category);
    const unit = time ? "min" : line.material?.unit ?? "units";
    const name = element("td", line.label || category);
    if (line.label) name.append(element("p", category, "customer-description"));
    const amount = element("td", `${line.totalUsage} ${unit}`);
    if (line.count > 1) amount.append(element("p", `${line.usage} × ${line.count}`, "customer-description"));
    const rate = time
      ? `${formatMoney(line.rate.cents * 60 / Number(line.rate.units))} / hr`
      : `${formatMoney(line.rate.cents)} / ${line.rate.units} ${unit}`;
    const row = element("tr");
    row.append(name, amount, element("td", rate), element("td", formatMoney(line.amountCents)));
    return row;
  }));
  const materials = quote.lines.reduce((sum, line) => sum + (line.category === "material" ? line.amountCents : 0), 0);
  const productionTotal = pair("Total production cost", formatMoney(quote.productionCents));
  const profit = pair("Order profit", formatMoney(quote.profitCents));
  productionTotal.classList.add("customer-total");
  profit.classList.add("customer-total");
  const totals = [
    pair("Material cost", formatMoney(materials)),
    pair("Other production costs", formatMoney(quote.productionCents - materials)),
    productionTotal,
    pair("Seller-paid shipping", formatMoney(quote.shippingCents)),
    pair("Selling fees", formatMoney(quote.feeCents)),
    profit,
    pair("Profit per item", formatMoney(quote.profitPerUnitCents)),
    pair("Actual margin", quote.actualMargin == null ? "—" : percent.format(quote.actualMargin)),
    pair("Target margin", percent.format(input.targetBasisPoints / 10000)),
  ];
  byId("internal-quote-totals").replaceChildren(...totals);
}

function download(filename, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = element("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function downloadReceiptEmail() {
  const button = byId("email-receipt-pdf");
  const mailto = byId("email-receipt").getAttribute("href");
  if (!mailto) return;
  const name = button.dataset.filename;
  const dlRows = id => Array.from(byId(id).children, row => Array.from(row.children, cell => cell.textContent));
  const tableRows = id => Array.from(byId(id).rows, row => Array.from(row.cells, cell => cell.innerText));
  const itemRows = tableRows("customer-quote-items").map(([item, quantity, rate, amount]) =>
    [item, `${quantity} × ${rate}   |   ${amount}`]);
  const shippingRows = tableRows("customer-shipping-rows").map(([label, quantity, amount]) =>
    [label, `${quantity} items   |   ${amount}`]);
  const logo = document.querySelector(".customer-logo");
  const details = {
    title: byId("customer-quote-heading").textContent, type: byId("customer-document-type").textContent,
    logo: logo?.complete && logo.naturalWidth ? logo : null,
    sections: [
      { heading: "Payment details", rows: dlRows("customer-quote-meta") },
      { heading: "Order items", rows: itemRows },
      { heading: "Shipping breakdown", rows: shippingRows },
      { heading: "Payment summary", rows: dlRows("customer-quote-totals") },
    ],
  };
  button.disabled = true;
  try {
    const { receiptDraft, renderReceiptPdf } = await import("./receipt-mail.mjs");
    const pdf = renderReceiptPdf(details);
    download(`${name}.eml`, "message/rfc822", receiptDraft(mailto, pdf, `${name}.pdf`));
  } catch (error) {
    window.alert(`The attached draft could not be created. ${error.message}`);
  } finally {
    button.disabled = false;
  }
}

function csv(rows) {
  const cell = value => {
    let escaped = String(value ?? "");
    if (typeof value === "string" && /^\s*[=+@-]/.test(value)) escaped = "'" + escaped;
    return '"' + escaped.replaceAll('"', '""') + '"';
  };
  return rows.map(row => row.map(cell).join(",")).join("\r\n");
}

function quoteCsv() {
  const input = readQuote();
  const result = calculateQuote(input);
  download("dacha-craft-quote.csv", "text/csv", csv([
    ["Product", "Channel", "Category", "Name", "Material ID", "Scope", "Count", "Usage", "Rate cents", "Rate quantity", "Amount cents"],
    ...result.lines.map(line => [input.product, input.channel, line.category, line.label, line.material?.id,
      line.scope, line.count, line.usage, line.rate.cents, line.rate.units, line.amountCents]),
    ...[["Customer total", result.customerTotalCents], ["Production total", result.productionCents],
      ["Shipping charged to customer", result.shippingChargeCents], ["Seller-paid shipping", result.shippingCents],
      ["Selling fees", result.feeCents], ["Profit", result.profitCents]]
      .map(([label, amount]) => [input.product, input.channel, "Summary", label, "", "", "", "", "", "", amount]),
  ]));
}

function addPlanOrder(order) {
  const row = element("div", null, "record");
  row.quote = structuredClone(order.quote);
  const label = element("label", `${order.quote.product} · ${order.quote.channel} · orders per month`);
  const input = element("input");
  Object.assign(input, { type: "number", min: "0", step: "1", required: true, value: order.count });
  label.append(input);
  row.append(label, action("Remove", () => { row.remove(); updatePlan(); }));
  planOrders.append(row);
}

function readPlan() {
  if (!planForm.checkValidity()) throw new RangeError("Check monthly plan quantities, amounts, and percentages.");
  return {
    name: byId("plan-name").value.trim() || "Monthly plan",
    overhead: hundredths(byId("overhead")), marketing: hundredths(byId("marketing")),
    admin: byId("admin").valueAsNumber, adminRate: hundredths(byId("admin-rate")),
    savings: hundredths(byId("savings")), reserve: hundredths(byId("reserve")),
    orders: Array.from(planOrders.children, row => ({ quote: row.quote, count: row.querySelector("input").valueAsNumber })),
  };
}

function monthly(plan) {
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
  if (![revenue, production, selling, plan.marketing + selling + plan.overhead + production + adminCost]
    .every(Number.isSafeInteger)) throw new RangeError("Monthly amounts exceed the supported range.");
  const gross = revenue - production;
  const contribution = gross - selling - plan.marketing;
  const operating = contribution - plan.overhead - adminCost;
  const allocation = (base, rate) => Number((BigInt(base) * BigInt(rate) + 5000n) / 10000n);
  const savings = allocation(revenue, plan.savings);
  const reserve = allocation(Math.max(operating, 0), plan.reserve);
  const unpaid = (categories.get("ownerLabor") ?? 0) + adminCost;
  const cash = operating + unpaid - savings - reserve;
  if (!Number.isSafeInteger(cash)) throw new RangeError("Monthly cash exceeds the supported range.");
  return { contributions, productionDetail, hours: [["Paid production hours", labor / 60], ["Owner production hours", owner / 60], ["Machine hours", machine / 60], ["Owner admin hours", plan.admin]],
    statement: [["Revenue", revenue],
      ...Object.entries({ material: "Materials", packaging: "Packaging", machine: "Machine cost",
        labor: "Paid production labor", ownerLabor: "Imputed owner production labor" }).map(([id, label]) => [label, categories.get(id) ?? 0]),
      ["Production COGS", production], ["Gross profit", gross],
      ["Fees and seller-paid shipping", selling], ["Shared selling costs", plan.marketing],
      ["Contribution after selling costs", contribution], ["Overhead", plan.overhead], ["Imputed owner admin labor", adminCost],
      ["Operating profit", operating], ["Add back unpaid owner labor", unpaid],
      [`Savings (${percent.format(plan.savings / 10000)} of revenue)`, savings],
      [`Tax reserve (${percent.format(plan.reserve / 10000)} of positive operating profit)`, reserve], ["Planned cash remaining", cash]],
  };
}

function updatePlan() {
  const target = byId("plan-result");
  target.replaceChildren();
  try {
    const result = monthly(readPlan());
    for (const [heading, rows, format] of [
      ["Monthly statement", result.statement, formatMoney],
      ["Contribution by order type", result.contributions, formatMoney],
      ["Monthly hours", result.hours, value => value.toLocaleString(undefined, { maximumFractionDigits: 2 })],
    ]) {
      if (!rows.length) continue;
      const list = element("dl");
      for (const [label, value] of rows) {
        const row = element("div");
        row.append(element("dt", label), element("dd", format(value)));
        list.append(row);
      }
      target.append(element("h2", heading), list);
    }
  } catch (error) {
    target.append(element("p", error.message, "loss"));
  }
}

function loadPlan(input, id) {
  openPlan = id;
  for (const [key, value] of Object.entries({ "plan-name": input.name, overhead: input.overhead / 100,
    marketing: input.marketing / 100, admin: input.admin, "admin-rate": (input.adminRate ?? 0) / 100,
    savings: input.savings / 100, reserve: input.reserve / 100 })) {
    byId(key).value = value;
  }
  planOrders.replaceChildren();
  input.orders.forEach(addPlanOrder);
  updatePlan();
  showView("plan-view");
}

function validateBackup(data) {
  if (data?.version !== 1) throw new Error("Unsupported backup version.");
  data.products ??= [];
  data.customers ??= [];
  if (data.shopRates != null) validateShopRates(data.shopRates);
  for (const key of ["materials", "quotes", "plans", "products", "customers"]) {
    if (!Array.isArray(data[key]) || data[key].some(item => !item || typeof item.id !== "string" || !item.id) ||
        new Set(data[key].map(item => item.id)).size !== data[key].length) throw new Error("Invalid backup records.");
  }
  data.materials.forEach(validateMaterial);
  data.customers.forEach(validateCustomerRecord);
  const validateQuoteRecord = item => {
    if (typeof item?.product !== "string" || typeof item.channel !== "string" ||
        !Number.isSafeInteger(item.targetBasisPoints) || item.targetBasisPoints < 0 || item.targetBasisPoints >= 10000) {
      throw new Error("Invalid quote in backup.");
    }
    const quote = calculateQuote(item);
    if (item.depositTerms) depositSplit(quote.customerTotalCents, item.depositTerms);
    if (item.shippingDestinations != null &&
        shippingDestinationTotal(item.shippingDestinations, item.quantity) !== item.shippingChargeCents) {
      throw new Error("Shipping charges do not match the saved destinations.");
    }
    validateQuotePhoto(item.customer?.photo);
    if (item.recipe.some(line => !["material", "packaging", "machine", "labor", "ownerLabor"].includes(line.category))) {
      throw new Error("Invalid quote cost category.");
    }
  };
  data.quotes.forEach(item => {
    validateQuoteRecord(item.input);
    if (item.additionalShippingCents != null) orderPaymentTotal(item);
    if (item.actualJob) calculateActualJob(item.input, item.actualJob.amounts);
    if (item.payment || item.payments) validateQuotePayments(item.input, quotePayments(item), item.additionalShippingCents);
  });
  data.products.forEach(item => validateQuoteRecord(item.input));
  data.plans.forEach(item => {
    monthly(item.input);
    item.input.orders.forEach(order => validateQuoteRecord(order.quote));
  });
  return data;
}

document.querySelectorAll("[data-view]").forEach(button => button.addEventListener("click", () => showView(button.dataset.view)));
materialForm.addEventListener("submit", safely(event => {
  event.preventDefault();
  if (pendingPhoto) return;
  const fields = materialForm.elements;
  const value = name => fields.namedItem(name).value.trim();
  const leather = value("type") === "leather";
  const previous = editingImport
    ? materialImports.find(material => material.id === editingImport)
    : workspace.materials.find(material => material.id === editingMaterial);
  let item = {
    id: previous?.id ?? crypto.randomUUID(),
    name: value("name"), type: value("type"), unit: value("unit"), cost: hundredths(fields.namedItem("cost")),
    purchase: normalizeDecimal(value("purchase")), stock: normalizeDecimal(value("stock")), link: value("link"),
    effectiveAt: new Date().toISOString(),
    ...(leather && value("weight") ? { weight: normalizeDecimal(value("weight")) } : {}),
    ...(leather && value("cut") ? { cut: value("cut") } : {}),
    ...(materialPhoto ? { photo: materialPhoto } : {}),
    ...(value("lowStock") ? { lowStock: normalizeDecimal(value("lowStock")) } : {}),
    ...(previous?.source ? { source: previous.source } : {}),
    ...(previous?.sources ? { sources: previous.sources } : {}),
    ...(previous?.movements ? { movements: previous.movements } : {}),
  };
  for (const { key } of quantityFormats) {
    const format = value(`${key}Format`);
    if (!leather || format === "exact") continue;
    item[`${key}Upper`] = normalizeDecimal(value(`${key}Upper`));
    item[`${key}Plus`] = format === "rangePlus";
  }
  validateMaterial(item);
  if (editingImport) {
    materialImports = materialImports.map(material => material.id === item.id
      ? { ...item, skipped: material.skipped, destination: material.destination } : material);
    resetMaterialForm();
    renderMaterialImports();
    notify("Draft updated. Save the import when the selected materials are ready.");
    return;
  }
  const oldStock = previous?.stock ?? "0";
  if (Number(oldStock) !== Number(item.stock) || Number(previous?.stockUpper ?? 0) !== Number(item.stockUpper ?? 0) ||
      Boolean(previous?.stockPlus) !== Boolean(item.stockPlus)) {
    item = recordStock({ ...item, stock: oldStock, stockUpper: previous?.stockUpper, stockPlus: previous?.stockPlus },
      { kind: "adjust", amount: item.stock, upper: item.stockUpper, plus: item.stockPlus, note: "Material form" });
  }
  persist({ ...workspace, materials: [...workspace.materials.filter(material => material.id !== item.id), item] }, "Material saved.");
  resetMaterialForm();
}));
byId("cancel-material").addEventListener("click", resetMaterialForm);
materialType.addEventListener("change", () => updateMaterialType(true));
for (const { key } of quantityFormats) {
  materialForm.elements.namedItem(`${key}Format`).addEventListener("change", () => updateMaterialType());
}
byId("remove-material-photo").addEventListener("click", () => resetPhoto());
photoInput.addEventListener("change", async () => {
  const file = photoInput.files[0];
  if (!file) return;
  const task = makeThumbnail(file);
  pendingPhoto = task;
  byId("material-submit").disabled = true;
  try {
    const photo = await task;
    if (pendingPhoto === task) showPhoto(photo);
  } catch (error) {
    if (pendingPhoto === task) {
      photoInput.value = "";
      notify(error.message);
    }
  } finally {
    if (pendingPhoto === task) {
      pendingPhoto = null;
      byId("material-submit").disabled = false;
    }
  }
});
pickMaterial.addEventListener("change", () => { byId("add-material").disabled = !pickMaterial.value; });
storedQuote.addEventListener("change", () => { byId("add-plan-order").disabled = !storedQuote.value; });
byId("add-material").addEventListener("click", () => {
  const item = workspace.materials.find(material => material.id === pickMaterial.value);
  const cost = item ? materialRow(item) : shopRateCost(pickMaterial.value);
  if (cost) {
    addRow(cost).querySelector('[data-field="usage"]').focus();
    update();
  }
});
byId("refresh-rates").addEventListener("click", safely(() => {
  const input = readQuote();
  let updated = 0;
  let incompatible = 0;
  input.recipe = input.recipe.map(row => {
    if (row.shopRate || row.preset) {
      const latest = shopRateCost(row.shopRate?.id ?? row.preset, row);
      if (!latest) return row;
      updated++;
      return latest;
    }
    const item = workspace.materials.find(material => material.id === row.material?.id);
    if (!item) return row;
    if (item.unit !== row.material.unit) {
      incompatible++;
      return row;
    }
    updated++;
    return materialRow(item, row);
  });
  loadQuote(input, openQuote);
  notify(`${updated} saved rates refreshed.${incompatible ? " Re-add materials whose units changed to revise their usage." : ""}`);
}));
byId("solve-price").addEventListener("click", safely(() => {
  const input = readQuote();
  byId("price").value = (solvePrice(input, input.targetBasisPoints) / 100).toFixed(2);
  update();
}));
byId("save-quote").addEventListener("click", () => {
  const status = byId("quote-save-status");
  try {
    const previousStage = saveQuote(false);
    status.classList.remove("loss");
    status.textContent = previousStage === "ready" ? "Ready-to-send quote updated."
      : previousStage === "draft" ? "Draft updated in Saved work." : "Quote saved in Saved work.";
  } catch (error) {
    status.classList.add("loss");
    status.textContent = error.message;
  }
  status.hidden = false;
});
byId("finalize-quote").addEventListener("click", safely(() => saveQuote(true)));
byId("quote-csv").addEventListener("click", safely(quoteCsv));
byId("preview-customer-quote").addEventListener("click", safely(() => previewCustomerQuote(readQuote())));
byId("preview-detailed-quote").addEventListener("click", safely(() => previewCustomerQuote(readQuote(), "quote-view", undefined, true)));
byId("quote-photo-file").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  const status = byId("quote-photo-status");
  const task = makeThumbnail(file, 900);
  pendingQuotePhoto = task;
  status.hidden = false;
  status.textContent = "Preparing product photo…";
  try {
    const photo = await task;
    if (pendingQuotePhoto !== task) return;
    validateQuotePhoto(photo);
    setQuotePhoto(photo);
    status.hidden = false;
    status.textContent = "Photo ready. Save the product recipe to reuse it.";
  } catch (error) {
    if (pendingQuotePhoto !== task) return;
    pendingQuotePhoto = null;
    event.target.value = "";
    status.textContent = error.message;
  } finally {
    if (!pendingQuotePhoto) update();
  }
});
byId("remove-quote-photo").addEventListener("click", () => {
  setQuotePhoto();
  update();
});
function generateQuoteText(key, generate, emptyMessage) {
  const status = byId(`quote-${key}-status`);
  const field = byId(`quote-${key}`);
  const draft = generate(Array.from(recipe.children, row => {
    const value = name => row.querySelector(`[data-field="${name}"]`).value;
    return { category: value("category"), usage: value("usage"), label: value("label"), material: row.materialSnapshot };
  }));
  status.hidden = false;
  if (!draft || draft.length > field.maxLength) {
    status.textContent = draft ? "The generated text is too long. Enter a shorter version." : emptyMessage;
    return;
  }
  if (field.value.trim() && field.value.trim() !== draft && !window.confirm("Replace the existing text in this field?")) {
    status.hidden = true;
    return;
  }
  field.value = draft;
  status.textContent = "Draft generated. Edit it as needed before sharing.";
}

byId("generate-quote-description").addEventListener("click", () =>
  generateQuoteText("description", materialDescription, "Add a named material and enter the amount used first."));
byId("generate-quote-included").addEventListener("click", () =>
  generateQuoteText("included", includedFromRecipe, "Add named work such as engraving or finishing, or add packaging to the recipe."));
byId("back-from-customer").addEventListener("click", event => showView(event.currentTarget.dataset.returnView));
byId("print-customer-quote").addEventListener("click", () => window.print());
byId("email-receipt-pdf").addEventListener("click", downloadReceiptEmail);
byId("export-backup").addEventListener("click", () =>
  download("dacha-craft-backup.json", "application/json", JSON.stringify(workspace, null, 2)));
byId("import-backup").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const incoming = validateBackup(JSON.parse(await file.text()));
    const next = { ...workspace };
    if (next.shopRates == null && incoming.shopRates != null) next.shopRates = incoming.shopRates;
    for (const key of ["materials", "quotes", "plans", "products", "customers"]) {
      const existing = new Set(workspace[key].map(item => item.id));
      next[key] = [...workspace[key], ...incoming[key].filter(item => !existing.has(item.id))];
    }
    persist(next, "Backup imported. Existing records were kept for matching IDs.");
  } catch (error) {
    notify(`Backup could not be imported. ${error.message}`);
  } finally {
    event.target.value = "";
  }
});
byId("add-plan-order").addEventListener("click", () => {
  const item = workspace.quotes.find(quote => quote.id === storedQuote.value);
  if (item) {
    addPlanOrder({ quote: item.input, count: 1 });
    updatePlan();
  }
});
byId("new-plan").addEventListener("click", () =>
  loadPlan({ name: "Monthly plan", overhead: 0, marketing: 0, admin: 0, adminRate: 0, savings: 0, reserve: 0, orders: [] }, null));
planForm.addEventListener("input", updatePlan);
planForm.addEventListener("submit", safely(event => {
  event.preventDefault();
  const input = readPlan();
  monthly(input);
  const id = openPlan ?? crypto.randomUUID();
  persist({ ...workspace, plans: [...workspace.plans.filter(item => item.id !== id), { id, input, savedAt: new Date().toISOString() }] }, "Monthly plan saved.");
  openPlan = id;
}));
byId("plan-csv").addEventListener("click", safely(() => {
  const result = monthly(readPlan());
  download("dacha-craft-monthly-plan.csv", "text/csv", csv([
    ["Section", "Line", "Amount", "Unit"],
    ...result.statement.map(([label, value]) => ["Statement", label, value, "cents"]),
    ...result.contributions.map(([label, value]) => ["Order contribution", label, value, "cents"]),
    ...result.hours.map(([label, value]) => ["Hours", label, value, "hours"]),
    [],
    ["Product", "Channel", "Category", "Cost", "Orders", "Count per order", "Usage", "Rate cents", "Rate quantity", "Monthly cents"],
    ...result.productionDetail,
  ]));
}));
renderWorkspace();
updatePlan();

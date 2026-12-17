import {validateBank,ledger,allocations,categoryAmounts} from "./banking.mjs";
import {setupBank} from "./bank-ui.mjs";
import {legacy,profile,locked,slug,formatter,contacts,published,identity,validateBusiness,checkMerge,defaults} from "./business.mjs";
import {checkSteps,productionSteps,runningSteps,trackedMinutes,validateProduction,recordProduction,stepMillis,productionProgress} from "./production.mjs";
import {reviewPrices,productInput,validateCatalog,updateProductUsage,catalogEstimate} from "./catalog.mjs";
import {monthly} from "./forecast.mjs";
import {monthToDate, contributesTo, cashBreakdown, collectionState, validateRequests, needsReview, confirmPurchase, attach, bundle, restoreDocuments, restoreSummary, verifyDocuments, documentBytes, paymentRows, balanceAfter, receiptDate, previewDocument, purchaseFor, materialPosting, receiptPlan, storeReceiptFiles, orderId, cash, validateEntry} from "./books.mjs";
import { dailyQueue, dueWork, triage, planSchedule, weeklyLoad, shiftDay, weekday } from "./calendar.mjs";
import { recoveryPoints, recoverySetting, saveRecoverySetting, saveRecoveryPoint, readRecoveryPoint, writeFolderBackup, createWorkspaceStore, emptyWorkspace, previewWorkspaceMerge, reviewWorkspaceChanges, validateWorkspace, WorkspaceConflict, workspaceKey } from "./workspace-store.mjs";
import { materialParts, fitsSlot, productResults, combineItems, firstItem, orderItem, validateOrder, itemResults, costComparison, jobEconomics, summarizeJobs, rankProducts, repeatPrice, advanceQuoteWorkflow, applyActualsToRecipe, calculateActualJob, calculateCutArea, calculateQuote, machineRate, quoteWorkflowStage, solvePrice } from "./quote.mjs";
import { luggageTag } from "./examples/luggage-tag-data.mjs";
import { applyImportedMaterial, importDocumentKey, matchesImport, materialSources, readMaterialImport } from "./material-import.mjs";
import { restockPlan, openPurchase, receivePurchase, remainingOrderQuantity, validatePurchaseOrders, applyQuoteUsage, canonicalStockUnit, convertMaterialUnit, convertStockQuantity, reservationNeeds, reservationIndex, stockPosition, reservesStock, matchesMaterialSearch, quoteMaterialNeeds, receiptKey, recordStock } from "./inventory.mjs";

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
const quoteStageLabels = { draft: "Draft", ready: "Ready to send", sent: "Sent", accepted: "Accepted", completed: "Completed", cancelled: "Cancelled" };
const recipe = byId("recipe");

const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 2 });
let formatMoney=formatter(legacy);
const totals = ["total", "revenue", "production", "shipping-total", "fees", "profit", "unit-profit", "margin"];
let openQuote = null;
let activeRecipeId = null;
let activeVariantId = null;
let applyQuoteReview = null;
let quotePreviewTrigger = null;
let receiptPhotoTarget = null;
let quoteProductRequired = false;
let quoteFieldErrorId = 0;
let lastPaymentConfirmation = null;
let savedEditorState = "";
const channelPresets = {
  direct: { name: "Direct", fee: 0, fixed: 0 },
  card: { name: "Card payment", fee: 2.9, fixed: 0.3 },
};
let quotePhoto = "";
let pendingQuotePhoto = null;
let openPlan = null;
let editingMaterial = null;
let materialPendingDelete = null;
let stockMaterialId = null;
let editingImport = null;
let materialImports = [];
const store = createWorkspaceStore({
  storage: { getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value) },
  locks: navigator.locks,
  validate: validateBackup,
});
let workspaceSnapshot = { raw: null, data: emptyWorkspace() };
let workspace = workspaceSnapshot.data;
formatMoney=formatter(profile(workspace));
const reservationCache = new WeakMap();
function reservations(data = workspace) {
  if (!reservationCache.has(data)) reservationCache.set(data, reservationIndex(data.quotes, data.materials));
  return reservationCache.get(data);
}

function availableLabel(item, position = stockPosition(item, reservations())) {
  if (position.unknown) return "Check reservation units";
  return quantityRange(position.available, position.availableUpper, item.stockPlus && position.availableUpper) + " " + canonicalStockUnit(item.unit);
}

function jobNeeds(item, lines = calculateQuote(item.input).lines) {
  if(reservesStock(item)) return reservationNeeds(item,workspace.materials,reservations());
  return quoteMaterialNeeds(lines, workspace.materials, reservations(), item.id);
}
let pendingWorkspaceWrites = 0;
try {
  workspaceSnapshot = store.read();
  workspace = workspaceSnapshot.data;
  formatMoney=formatter(profile(workspace));
} catch {
  notify("Saved workspace could not be loaded. Your browser data has not been overwritten.");
  byId("workspace-status").dataset.storageBlocked = "true";
}

function notify(message) {
  const status = byId("workspace-status");
  status.hidden = false;
  status.textContent = message;
}

async function persist(next, message, prepare) {
  if (byId("workspace-status").dataset.storageBlocked) throw new Error("Storage is unavailable. Existing browser data was preserved.");
  const expected = workspaceSnapshot;
  pendingWorkspaceWrites++;
  try {
    try {
      workspaceSnapshot = await store.save(expected, next, prepare);
    } catch (error) {
      if (!(error instanceof WorkspaceConflict) || byId("workspace-conflict-dialog").open) throw error;
      if(prepare)throw Error("Another tab changed the workspace. Reload and review the receipts again before saving.");
      const latest = store.read();
      const previousRuns=new Map(extraHistory(expected.data).map(({entry})=>[entry.id,entry]));
      if(extraHistory(next).some(({entry})=>{
        const previous=previousRuns.get(entry.id);
        return !previous||previous.revision!==entry.revision||previous.undoneAt!==entry.undoneAt;
      }))throw Error("Stock or reservations may have changed in another tab. Reload and review production again.");
      if(profile(expected.data).currency!==profile(latest.data).currency) throw Error("The currency changed in another tab. Reload before saving.");
      if(next.bank!==expected.data.bank && (latest.raw!==expected.raw)) throw Error("Bank review changed in another tab. Reload before saving bank activity.");
      if(next.quotes.some(q=>q.requests?.length&&q.requests.length!==expected.data.quotes.find(old=>old.id===q.id)?.requests?.length))
        throw Error("Another tab changed the workspace. Reload and check payment history before recording this request.");
      const review = reviewWorkspaceChanges(expected.data, next, latest.data);
      if (!await confirmWorkspaceReapply(review)) throw error;
      for (const change of review.changes) {
        if(change.key==="materials" && !change.edited && reservations(latest.data).has(change.id))
          throw Error("Another tab reserved this material. Review the job before deleting it.");
      }
      workspaceSnapshot = await store.save(latest, review.next);
    }
    workspace = workspaceSnapshot.data;
    queueBackup(workspace);
  } finally {
    pendingWorkspaceWrites--;
  }
  byId("workspace-revision-status").textContent = "";
  renderWorkspace();
  if (message) notify(message);
}

function workspaceRecordName(record, id) {
  return record?.name || record?.input?.product || record?.input?.name || id || "Shop rates";
}

function prepareJobRetry(review) {
  const change=review.changes.length===1 && review.changes[0];
  if(!change?.conflict || change.key!=="quotes" || !change.remote.length) return;
  const {local,remote,edited,saved}=change;
  const onlySchedule=keys=>keys.length===1 && keys[0]==="schedule";
  const onlyPayments=keys=>keys.length && keys.every(k=>k==="payments"||k==="payment");
  let merged;
  if(onlySchedule(local)&&onlySchedule(remote)&&byId("schedule-dialog").open){
    merged={...saved,schedule:edited.schedule};
    change.retry="Replace latest schedule with mine";
  } else if(onlyPayments(local)&&onlyPayments(remote)&&byId("quote-payment-dialog").open){
    const payment=quotePayments(edited).at(-1);
    const latest=quotePayments(saved);
    if(latest.some(p=>p.id===payment.id)){
      change.reason="This payment has already been recorded.";
      return;
    }
    const balance=paymentBalance(orderPaymentTotal(saved),latest);
    if(payment.cents>balance){
      change.reason="Your payment exceeds the revised balance. Keep editing and correct the amount.";
      quotePaymentForm.elements.amount.max=(balance/100).toFixed(2);
      byId("quote-payment-summary").textContent="Latest balance due "+formatMoney(balance);
      previewQuotePayment();
      return;
    }
    merged={...saved,payments:[...latest,payment]};
    delete merged.payment;
    change.retry="Confirm separate payment of "+formatMoney(payment.cents);
    change.reason="Confirm this is a separate payment. Remaining after saving "+formatMoney(balance-payment.cents)+".";
  }
  if(merged){
    change.conflict=false;
    review.next.quotes=review.next.quotes.map(q=>q.id===merged.id?merged:q);
  }
}

function confirmWorkspaceReapply(review) {
  prepareJobRetry(review);
  const {changes}=review;
  const retry=changes.find(c=>c.retry)?.retry;
  byId("reapply-workspace-changes").textContent=retry||"Reapply and save";
  const dialog = byId("workspace-conflict-dialog");
  const conflict = changes.some(change => change.conflict);
  byId("workspace-conflict-summary").textContent = conflict
    ? "Review the latest values. Keep editing to preserve your inputs or open the latest workspace separately."
    : retry ? "Both tabs edited the same information. Check the differences before confirming." :
      "You can save your edits together with the other tab’s changes.";
  byId("workspace-conflict-records").replaceChildren(...changes.map(change => {
    const name = change.key==="bank"?"Bank activity":change.key === "business" ? "Business settings" : change.key === "capacity" ? "Weekly capacity" : workspaceRecordName(change.edited ?? change.saved ?? change.original, change.id);
    const row = element("li", name + (change.conflict ? " · changed in both versions" : " · ready to reapply"));
    if(change.remote?.length){
      const {original,saved,edited}=change;
      const balance=q=>formatMoney(paymentBalance(orderPaymentTotal(q),quotePayments(q)));
      row.append(element("p","Balance due "+balance(original)+" → "+balance(saved)));
      for(const p of quotePayments(saved).slice(quotePayments(original).length))
        row.append(element("p",(p.refund?"New refund ":"New payment ")+formatMoney(Math.abs(p.cents))+" · "+p.date+" · "+p.method+" "+p.reference));
      if(change.remote.includes("schedule")||change.local.includes("schedule")){
        const before=saved.schedule||{}, after=change.local.includes("schedule")?edited.schedule||{}:original.schedule||{};
        for(const field of Object.keys({...before,...after})){
          if(["shipBy","startBy"].includes(field)) continue;
          const val=v=>{
            if(!Array.isArray(v)) return v==null||v===""?"unset":typeof v==="boolean"?(v?"yes":"no"):String(v);
            if(field==="shipments") return v.map(s=>[s.label,s.status,s.delivery&&"delivery "+s.delivery,s.ship&&"ship "+s.ship].filter(Boolean).join(" · ")).join(", ");
            return v.map(day=>dayNames[day]).join(", ");
          };
          const label=field.replace(/[A-Z]/g,c=>" "+c.toLowerCase());
          if(val(before[field])!==val(after[field])) row.append(element("p",label+" · latest "+val(before[field])+
            (change.local.includes("schedule")?" · yours "+val(after[field]):" · retained")));
        }
      }
      if(change.reason) row.append(element("p",change.reason,"loss"));
    }
    if (change.conflict) {
      const latest = change.saved;
      const details = latest?.input?.recipe && change.key === "quotes"
        ? "Latest balance " + formatMoney(paymentBalance(orderPaymentTotal(latest), quotePayments(latest)))
        : change.key === "materials" && latest ? "Latest stock " + quantityRange(latest.stock, latest.stockUpper, latest.stockPlus) + " " + latest.unit
        : latest ? "The latest record has edits that need review." : "The record was removed in the latest workspace.";
      row.append(element("p", details, "hint"));
    }
    return row;
  }));
  byId("reapply-workspace-changes").hidden = conflict || !changes.length;
  dialog.returnValue = "";
  return new Promise(resolve => {
    const form=dialog.querySelector("form");
    const finish=value=>{
      form.onsubmit=null;
      dialog.oncancel=null;
      dialog.close(value);
      resolve(value==="reapply" && !conflict && changes.length>0);
    };
    form.onsubmit=event=>{
      event.preventDefault();
      finish(event.submitter?.value||"cancel");
    };
    dialog.oncancel=event=>{event.preventDefault();finish("cancel")};
    dialog.showModal();
  });
}

function safely(action) {
  return async (...args) => {
    try { return await action(...args); }
    catch (error) { notify(error.message); }
  };
}

window.addEventListener("storage", event => {
  if (event.storageArea !== localStorage || (event.key !== workspaceKey && event.key !== null)) return;
  const status = byId("workspace-revision-status");
  try {
    const incoming = store.read();
    if (incoming.raw === workspaceSnapshot.raw) return;
    const canRefresh = !pendingWorkspaceWrites && !openQuote && !openPlan && !materialImports.length &&
      !document.querySelector("dialog[open]") && byId("material-form").hidden && byId("customer-form").hidden &&
      (!byId("products-view").hidden || !byId("dashboard-view").hidden || !byId("saved-view").hidden || !byId("library-view").hidden || !byId("books-view").hidden) && JSON.stringify(readQuote()) === savedEditorState;
    if (canRefresh) {
      const fresh=emptyEditor();
      workspaceSnapshot = incoming;
      workspace = incoming.data;
      byId("workspace-status").dataset.storageBlocked = "";
      renderWorkspace();
      if(fresh) newQuote();
      status.textContent = "Quotes and jobs updated from another tab.";
    } else {
      status.textContent = "Quotes and jobs changed in another tab. Your current inputs are still here.";
    }
  } catch {
    status.textContent = "New saved data could not be loaded. Your current inputs are still here.";
  }
});

function showView(id,fromHistory=false) {
  if(!fromHistory && id!=="customer-view"){
    const path=id==="plan-view" && !byId("calendar-panel").hidden ? "/plan/calendar" :
      viewTabs.find(link=>link.dataset.view===id).pathname;
    if(location.pathname+location.hash!==path) history.pushState(null,"",path);
  }
  if(id==="products-view") renderCatalog();
  if(id==="dashboard-view") renderDashboard();
  if(id==="saved-view") renderSavedQuotes();
  if (id === "books-view") bankUI.resume();
  if (id === "plan-view" && !byId("calendar-panel").hidden) renderCalendar();
  if (id !== "customer-view") document.title = "Quote calculator | "+profile(workspace).displayName;
  const status = byId("workspace-status");
  if (!status.dataset.storageBlocked) status.hidden = true;
  byId("quote-save-status").textContent = "";
  byId("payment-announcement").textContent = "";
  byId("payment-filter-feedback").hidden = true;
  byId("customer-view").hidden = id !== "customer-view";
  document.body.classList.toggle("customer-preview", id === "customer-view");
  for (const button of document.querySelectorAll("[data-view]")) {
    const active = button.dataset.view === id;
    byId(button.dataset.view).hidden = !active;
    markCurrent(button,active,button.pathname===location.pathname || location.pathname==="/" ? "page":"location");
  }
  if (id === "quote-view") update();
  if (id === "rates-view" && !pendingRateForms.size) showShopRates();
}

function hundredths(input) {
  const match = /^(\d*)(?:\.(\d{0,2}))?$/.exec(input.value);
  if (!match || !input.value) throw new RangeError("Enter dollar amounts and percentages with at most two decimal places.");
  return Number(match[1] + (match[2] ?? "").padEnd(2, "0"));
}

function markQuoteField(field, message) {
  let note = field.nextElementSibling;
  if (!note?.matches(".quote-field-error")) {
    note = element("span", null, "quote-field-error");
    note.id = `quote-field-error-${++quoteFieldErrorId}`;
    field.after(note);
    field.setAttribute("aria-describedby", [field.getAttribute("aria-describedby"), note.id].filter(Boolean).join(" "));
  }
  note.textContent = message;
  note.hidden = false;
  field.setAttribute("aria-invalid", "true");
  return new RangeError(message);
}

function clearQuoteFieldErrors() {
  for (const note of form.querySelectorAll(".quote-field-error")) {
    note.hidden = true;
    note.previousElementSibling?.removeAttribute("aria-invalid");
  }
}

function quoteHundredths(field) {
  try { return hundredths(field); }
  catch (error) { throw markQuoteField(field, error.message); }
}

function extraItems(){
  return [...byId("order-extras").children].map(box=>{
    const get=k=>box.querySelector('[data-item="'+k+'"]');
    const quantity=get("quantity").valueAsNumber;
    const item={...box.snapshot,product:get("product").value.trim(),quantity,
      priceCents:quoteHundredths(get("price")),description:get("description").value.trim()};
    if(!item.product) throw markQuoteField(get("product"),"Enter an item name.");
    if(item.useBatches===false) item.batch={started:quantity,sellable:quantity};
    return item;
  });
}

function syncCart(){
  const multi=!!byId("order-extras").childElementCount;
  byId("order-heading").textContent=multi?"First product":"Order details";
  byId("recipe-heading").textContent=multi?"First product recipe":"Production recipe";
  byId("save-product-recipe").hidden=multi||Boolean(activeVariantId);
  byId("start-product-quote").hidden=multi;
  byId("order-summary").hidden=!multi;
  byId("order-terms-hint").hidden=!multi;
  byId("remove-first").hidden=!multi;
  byId("solve-price").hidden=multi;
  byId("product-recipe-heading").textContent=multi?"Order products":"Saved products";
  byId("first-quantity-label").textContent=multi?"First product quantity":"Items in the order";
  byId("first-description-label").textContent=multi?"First product description":"Item description";
}

function addOrderBox(item){
  const box=element("fieldset",null,"order-item");
  box.snapshot=structuredClone(item);
  const fields=element("div",null,"fields");
  const photo=element("img");
  const showPhoto=()=>{
    photo.hidden=!box.snapshot.photo;
    if(box.snapshot.photo) photo.src=box.snapshot.photo;
    else photo.removeAttribute("src");
  };
  photo.alt="Product preview";
  showPhoto();
  const field=(key,label,type,value)=>{
    const wrap=element("label",label);
    const control=element(type==="textarea"?"textarea":"input");
    control.dataset.item=key;
    if(type!=="textarea") control.type=type;
    if(type==="number") Object.assign(control,{min:key==="quantity"?1:0,step:key==="quantity"?1:0.01});
    if(type==="file") control.accept="image/jpeg,image/png,image/webp";
    else control.value=value??"";
    control.required=type!=="file"&&type!=="textarea";
    if(type==="textarea") control.maxLength=600;
    wrap.append(control);
    fields.append(wrap);
    return control;
  };
  field("product","Product","text",item.product);
  field("quantity","Quantity","number",item.quantity);
  field("price","Unit price ("+profile(workspace).currency+")","number",item.priceCents/100);
  field("description","Item description","textarea",item.description);
  const file=field("photo","Product photo","file");
  file.onchange=async()=>{
    if(!file.files[0]) return;
    const task=makeThumbnail(file.files[0],900);
    box.pending=task;
    update();
    try{
      const src=await task;
      validateQuotePhoto(src);
      if(box.pending===task) box.snapshot.photo=src;
    }catch(error){notify(error.message)}
    finally{if(box.pending===task){box.pending=null;showPhoto();update()}}
  };
  const controls=element("div",null,"actions");
  controls.append(action("Remove photo",()=>{box.pending=null;box.snapshot.photo=undefined;file.value="";showPhoto();update()}),
    action("Remove item",()=>{
      const index=[...byId("order-extras").children].indexOf(box)+1;
      for(const row of byId("shipping-destination-rows").children) row.querySelectorAll("[data-allocation]")[index]?.closest("label").remove();
      box.remove();syncCart();syncAllocations();update();
    }));
  box.append(element("legend",item.product),fields,photo,controls);
  for(const row of box.snapshot.recipe.filter(r=>r.slot))box.append(materialPicker(row,()=>box.querySelector('[data-item="quantity"]').valueAsNumber,update));
  byId("order-extras").append(box);
}

function syncAllocations(){
  const names=[byId("product").value||"First product",...[...byId("order-extras").children].map(box=>box.querySelector('[data-item="product"]').value)];
  for(const row of byId("shipping-destination-rows").children){
    const qty=row.querySelector('[data-shipping="quantity"]');
    const existing=[...row.querySelectorAll("[data-allocation]")];
    const multi=names.length>1;
    qty.closest("label").hidden=multi;
    qty.disabled=multi||!byId("multi-shipping").checked;
    if(!multi){
      if(existing.length) qty.value=existing[0].value;
      existing.forEach(e=>e.closest("label").remove());
      continue;
    }
    names.forEach((name,i)=>{
      let field=existing[i];
      if(!field){
        const label=element("label");
        field=element("input");
        Object.assign(field,{type:"number",step:1,min:0,required:true,value:row.initialCounts?.[i]??(i?0:qty.value)});
        field.dataset.allocation="";
        label.append(element("span"),field);
        row.querySelector(".fields").append(label);
      }
      field.disabled=!byId("multi-shipping").checked;
      field.previousElementSibling.textContent="Qty · "+name;
    });
    row.initialCounts=null;
  }
}

function orderBreakdown(input,quote,profit,revenue){
  const data=itemResults(input,quote,profit,revenue);
  const table=insightTable("Product profitability",["Product","Qty","Subtotal","Production","Profit","Margin"],
    data.map(r=>[r.item.product,String(r.item.quantity),formatMoney(r.sale),formatMoney(r.cost),formatMoney(r.profit),marginText(r.margin)]));
  const wrap=element("div");
  wrap.append(table,element("p","Shared charges, discounts and selling costs are allocated by sales value, or by quantity when all items are free.","hint"));
  return wrap;
}

function destinationLabel(destination,input){
  if(!destination.allocations) return destination.label;
  return [destination.label,...destination.allocations.map((n,i)=>n?n+" × "+input.items[i].product:"")].filter(Boolean).join(" · ");
}

function readQuote(rows = Array.from(recipe.children)) {
  if([...byId("order-extras").children].some(box=>box.pending)) throw new RangeError("Wait for the item photo to finish loading.");
  const extras=extraItems();
  const input=combineItems(readFirstProduct(rows,extras),extras);
  validateOrder(input);
  return input;
}

function readFirstProduct(rows,extras) {
  if (pendingQuotePhoto) throw new RangeError("Wait for the prototype photo to finish loading.");
  const invalid = [...form.querySelectorAll("input:invalid:not([data-cut])")];
  for (const field of invalid) markQuoteField(field, field.validationMessage);
  if (invalid.length) throw new RangeError("Correct the highlighted quote fields.");
  const quantity = byId("quantity").valueAsNumber;
  const shippingDestinations = readShippingDestinations();
  let shippingChargeCents;
  if (shippingDestinations) {
    try { shippingChargeCents = shippingDestinationTotal(shippingDestinations, quantity+extras.reduce((n,r)=>n+r.quantity,0)); }
    catch (error) {
      const field = byId("shipping-destination-rows").querySelector('[data-shipping="quantity"]') ?? byId("multi-shipping");
      throw markQuoteField(field, error.message);
    }
  } else shippingChargeCents = quoteHundredths(byId("shipping-charge"));
  const depositKind = byId("quote-deposit-kind").value;
  const useBatches = byId("use-batches").checked;
  return {
    product: byId("product").value.trim() || "Untitled product",
    ...(activeVariantId ? {variantId:activeVariantId} : {}),
    ...(activeRecipeId ? { recipeId: activeRecipeId } : {}),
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
    targetBasisPoints: quoteHundredths(byId("target")),
    quantity,
    useBatches,
    batch: useBatches ? {
      started: byId("started").valueAsNumber, sellable: byId("sellable").valueAsNumber,
      partialStarted: !byId("partial").disabled && byId("partial").value ? byId("partial").valueAsNumber : null,
    } : { started: quantity, sellable: quantity },
    priceCents: quoteHundredths(byId("price")),
    setupCents: quoteHundredths(byId("setup")),
    discountCents: quoteHundredths(byId("discount")),
    shippingCents: quoteHundredths(byId("shipping")),
    shippingChargeCents,
    ...(shippingDestinations ? { shippingDestinations } : {}),
    ...(depositKind ? { depositTerms: { kind: depositKind, amount: quoteHundredths(byId(`quote-deposit-${depositKind}`)) } } : {}),
    feeBasisPoints: quoteHundredths(byId("fee")),
    fixedFeeCents: quoteHundredths(byId("fixed")),
    recipe: rows.map(row => {
      const input = field => row.querySelector(`[data-field="${field}"]`);
      return {
        id: row.dataset.id,
        label: input("label").value,
        category: input("category").value,
        scope: input("scope").value,
        usage: normalizeDecimal(input("usage").value),
        material: row.materialSnapshot ?? null,
        ...(row.choice?.slot?structuredClone({slot:row.choice.slot,mix:row.choice.mix??[]}):{}),
        ...(row.dataset.preset ? { preset: row.dataset.preset } : {}),
        ...(row.shopRate ? { shopRate: row.shopRate } : {}),
        ...(row.cutArea ? { cutArea: row.cutArea } : {}),
        rate: { cents: quoteHundredths(input("rateCost")), units: normalizeDecimal(input("rateUnits").value) },
      };
    }),
  };
}

function normalizeDecimal(value) {
  return String(value).replace(/^\./, "0.").replace(/\.$/, "");
}

function calculateEditorQuote(input) {
  if (input.batch.started < input.batch.sellable) {
    throw markQuoteField(byId("started"), "Enter at least as many items as you expect to sell per batch.");
  }
  const partial = input.batch.partialStarted;
  if (partial != null && (partial > input.batch.started || partial < input.quantity % input.batch.sellable)) {
    throw markQuoteField(byId("partial"), "Enter enough items to fill the rest of the order without exceeding a full batch.");
  }
  if (input.discountCents > (input.items?input.items.reduce((n,i)=>n+i.priceCents*i.quantity,0):input.priceCents * input.quantity) + input.setupCents + input.shippingChargeCents) {
    throw markQuoteField(byId("discount"), "Enter a discount no greater than the customer subtotal.");
  }
  return calculateQuote(input);
}

function validateEditorCustomer(customer) {
  try { validateCustomerDetails(customer); }
  catch (error) { throw markQuoteField(byId("quote-expiration"), error.message); }
}

function syncMobileQuoteTotals() {
  for (const id of ["total", "profit", "margin", "target-status"]) {
    byId(`mobile-${id}`).textContent = byId(id).textContent;
  }
}

function syncChannelControls() {
  const choice = byId("channel-preset").value;
  byId("channel-name-field").hidden = choice !== "custom";
  byId("channel-assumptions").textContent = choice === "card"
    ? "Example only. Confirm your processor’s rates or choose Custom. Fees shown apply per order."
    : "The percentage applies to the customer total. The fixed fee applies once per order.";
}

function syncQuoteCustomerLink() {
  const linked = Boolean(byId("quote-customer-picker").value);
  byId("save-quote-customer").hidden = linked || !byId("quote-customer").value.trim();
  const status = byId("quote-customer-link-status");
  const message = linked ? "Saved to customer list." : "";
  if (status.textContent !== message) status.textContent = message;
}

function update() {
  form.querySelectorAll(".material-picker").forEach(panel=>panel.sync());
  syncAllocations();
  byId("order-summary").replaceChildren();
  syncQuoteCustomerLink();
  byId("quote-save-status").textContent = "";
  syncBatchControls();
  syncQuoteDepositControls();
  const rows = Array.from(recipe.children);
  refreshPriceStatus();
  const error = byId("error");
  byId("product-summary").textContent = byId("product").value.trim() || "Untitled product";
  clearQuoteFieldErrors();
  const expiration = byId("quote-expiration");
  const issued = byId("quote-issued");
  if (expiration.value && issued.value && expiration.value < issued.value) {
    markQuoteField(expiration, "Choose an expiration date on or after the quote date.");
  }
  if (quoteProductRequired && !byId("product").value.trim()) {
    markQuoteField(byId("product"), "Enter a product name for the customer quote.");
  }
  try {
    const input = readQuote(rows);
    const quote = calculateEditorQuote(input);
    if(input.items){
      byId("order-summary").append(orderBreakdown(input,quote));
      byId("product-summary").textContent=input.product;
    }
    renderQuoteDepositSummary(input, quote);
    renderQuoteStock(quoteMaterialNeeds(quote.lines, workspace.materials, reservations()));
    byId("shipping-destination-summary").textContent = input.shippingDestinations ?
      input.shippingDestinations.length + " destinations · " + input.quantity + " items · " + formatMoney(input.shippingChargeCents) + " shipping charged" : "";
    const hasBasis = quote.productionCents > 0;
    byId("zero-cost-field").hidden = hasBasis;
    try {
      if (!hasBasis && !byId("allow-zero-cost").checked) {
        throw new RangeError("Add a production cost to the recipe or choose to price with zero production cost.");
      }
      const price = solvePrice(input, input.targetBasisPoints);
      byId("suggested-price").textContent = `Suggested for a ${percent.format(input.targetBasisPoints / 10000)} margin · ${formatMoney(price)} per item`;
      byId("solve-price").disabled = false;
    } catch (issue) {
      if (!(issue instanceof RangeError)) throw issue;
      byId("suggested-price").textContent = issue.message;
      byId("solve-price").disabled = true;
    }
    const batchLabel = quote.runs === 1 ? "batch" : "batches";
    byId("runs").textContent = `${quote.runs} ${batchLabel} planned · start ${quote.startedUnits} items to fill an order for ${input.quantity}`;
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
    byId("shipping-destination-summary").textContent = "";
    byId("zero-cost-field").hidden = true;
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
  syncMobileQuoteTotals();
}

function materialNeedDetail(need) {
  if (!need.item) return "Material is no longer in the library";
  if (!need.matchingUnit) return `Library uses ${need.item.unit}. Check the unit before recording usage`;
  if (need.position.unknown) return "A reservation uses incompatible units. Check the library.";
  const labels = { enough: "Enough stock", possible: "Possible shortage", short: "Shortage" };
  return [availableLabel(need.item,need.position)+" available", need.position.holds.length && need.position.reserved+" "+need.unit+" reserved for other jobs", labels[need.availability]].filter(Boolean).join(" · ");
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

function materialChoice(item){
  const {label,material,rate}=materialRow(item);
  return {label,material,rate};
}

function pickSnapshot(row){
  const {label,material,rate,mix=[]}=row;
  return structuredClone({label,material,rate,mix});
}

// A picker owns only the calling editor's working copy. Never mutate a saved quote or catalog entry.
function materialPicker(line,getCount,changed,{configure=false,locked=false,quoted=null}={}){
  const panel=element("div",null,"material-picker");
  const body=element("div",null,"material-choices");
  const initial=[line,...(line.mix??[]),...(quoted?[quoted,...(quoted.mix??[])]:[])].map(({material,rate,label})=>({material,rate,label}));
  const type=line.material.type??workspace.materials.find(m=>m.id===line.material.id)?.type??"other";
  if(configure){
    const label=element("label",null,"slot-toggle");
    const toggle=element("input");
    toggle.type="checkbox";
    toggle.checked=!!line.slot;
    toggle.onchange=()=>{
      if(toggle.checked){
        const item=workspace.materials.find(m=>m.id===line.material.id);
        if(item)line.material={...line.material,type,weight:line.material.weight??item.weight};
        line.slot={type};
      }else{
        delete line.slot;
        delete line.mix;
      }
      render();changed();
    };
    label.append(toggle,"Allow material choices for this recipe");
    panel.append(label);
  }
  panel.append(body);
  let remaining;
  panel.sync=()=>{
    if(!remaining||!line.slot)return;
    const count=getCount();
    const left=count-(line.mix??[]).reduce((n,p)=>n+p.quantity,0);
    remaining.textContent=Number.isSafeInteger(left)?left+" of "+count+" items · "+line.material.name:"Enter whole item counts";
    remaining.className=left>=1?"hint":"loss";
  };
  function render(){
    body.replaceChildren();
    if(!line.slot)return;
    const slot=line.slot;
    if(configure&&type==="leather"){
      const rules=element("div",null,"fields");
      for(const [key,title] of [["min","Min weight (oz)"],["max","Max weight (oz)"]]){
        const label=element("label",title);
        const input=element("input");
        Object.assign(input,{type:"number",min:1,max:16,step:0.5,placeholder:"Any",value:slot[key]??""});
        input.oninput=()=>{
          if(!input.value)delete slot[key];else slot[key]=input.valueAsNumber;
          options();changed();
        };
        label.append(input);rules.append(label);
      }
      body.append(rules);
    }
    const list=element("div",null,"material-choices");
    body.append(list);
    function options(){
      const available=workspace.materials.filter(m=>fitsSlot(line,m));
      list.replaceChildren();
      const selected=[line,...(line.mix??[])];
      for(const [index,part] of selected.entries()){
        const group=element("div",null,index?"slot-split":"slot-primary");
        const label=element("label",index?"Additional material":"Material · "+slot.type+" · "+line.material.unit);
        const picker=element("select");
        const choices=available.filter(m=>!selected.some(other=>other!==part&&other.material.id===m.id));
        if(!choices.some(m=>m.id===part.material.id))picker.add(new Option(part.material.name+" · check compatibility",part.material.id));
        for(const m of choices){
          const rate=initial.find(i=>i.material.id===m.id)?.rate??{cents:m.cost,units:m.purchase};
          picker.add(new Option(materialOptionLabel(m)+" · "+m.stock+" on hand · "+formatMoney(rate.cents)+" / "+rate.units+" "+m.unit,m.id));
        }
        picker.value=part.material.id;
        picker.disabled=locked;
        picker.onchange=()=>{
          const source=choices.find(m=>m.id===picker.value);
          Object.assign(part,initial.find(i=>i.material.id===source.id&&fitsSlot(line,i.material))??materialChoice(source));
          options();changed();
        };
        label.append(picker);
        group.append(label);
        if(index){
          const count=element("input");
          Object.assign(count,{type:"number",min:1,step:1,required:true,value:part.quantity,disabled:locked});
          count.oninput=()=>{part.quantity=count.valueAsNumber;panel.sync();changed();};
          const qty=element("label","Items");
          qty.append(count);
          group.append(qty);
          if(!locked)group.append(action("Remove split",()=>{line.mix.splice(index-1,1);options();changed();}));
        }else{
          remaining=element("span");
          group.append(remaining);
        }
        list.append(group);
      }
      const next=available.find(m=>!selected.some(p=>p.material.id===m.id));
      if(next&&!locked)list.append(action("Split materials",()=>{
        (line.mix??=[]).push({...materialChoice(next),quantity:1});options();changed();
      }));
      if(configure)list.append(element("small","Saving the recipe keeps the first material as default. Splits apply to this order only.","hint"));
      if(locked)list.append(element("small","Saved material selections","hint"));
      panel.sync();
    }
    options();
  }
  render();
  return panel;
}

function configureRecipeLine(row,cost){
  const line=structuredClone(cost);
  row.choice=line;
  const field=name=>row.querySelector('[data-field="'+name+'"]');
  const picker=materialPicker(line,()=>byId("quantity").valueAsNumber,()=>{
    row.materialSnapshot=line.material;
    row.querySelector("legend").textContent=field("label").value=line.label;
    field("rateCost").value=line.rate.cents/100;
    field("rateUnits").value=line.rate.units;
    row.querySelector(".material-source").textContent=line.mix?.length?"Rate fields show the first material. Line total includes all selections.":"Library rate · "+line.material.unit;
    update();
  },{configure:true});
  row.querySelector(".material-source").after(picker);
}

function addRow(cost) {
  const row = byId("cost-row").content.firstElementChild.cloneNode(true);
  row.dataset.id = cost.id ?? crypto.randomUUID();
  const unit = cost.material?.unit ?? (["labor", "ownerLabor", "machine"].includes(cost.category) ? "minutes" : "units");
  row.querySelector(".usage-unit").textContent = unit;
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
    configureRecipeLine(row,cost);
    for (const field of ["label", "rateCost", "rateUnits"]) {
      row.querySelector(`[data-field="${field}"]`).readOnly = true;
    }
    const source = row.querySelector(".material-source");
    source.hidden = false;
    source.textContent = cost.material.purchaseUpper
      ? `Library rate · using ${cost.rate.units} ${cost.material.unit} from a ${quantityRange(cost.rate.units, cost.material.purchaseUpper, cost.material.purchasePlus)} ${cost.material.unit} purchase`
      : `Library rate · ${cost.material.unit}`;
    const type = cost.material.type ?? workspace.materials.find(item => item.id === cost.material.id)?.type;
    if(cost.mix?.length)source.textContent="Rate fields show the first material. Line total includes all selections.";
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
  tariff.querySelector("span").textContent = "Electricity rate ("+profile(workspace).currency+"/kWh)";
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

function confirmQuoteReplacement() {
  try {
    if (JSON.stringify(readQuote()) === savedEditorState) return true;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
  return window.confirm("Discard unsaved changes to the current quote?");
}

function setQuoteSaveActions(stage) {
  const ready = stage === "ready";
  byId("save-quote").textContent = ready ? "Update ready-to-send quote" : "Save draft";
  byId("save-quote").classList.toggle("primary-action", ready);
  byId("finalize-quote").hidden = ready;
}

function loadQuote(sample, id = null, refresh = false) {
  byId("order-extras").replaceChildren();
  sample.items?.slice(1).forEach(addOrderBox);
  sample=firstItem(sample);
  openQuote = id;
  activeVariantId = sample.variantId ?? null;
  activeRecipeId = sample.recipeId ?? null;
  syncActiveRecipe();
  syncCart();
  if (!refresh) quoteProductRequired = false;
  const savedQuote = workspace.quotes.find(item => item.id === id);
  setQuoteSaveActions(savedQuote && quoteWorkflowStage(savedQuote));
  if (!refresh) byId("allow-zero-cost").checked = false;
  byId("quote-description-status").hidden = true;
  byId("quote-included-status").hidden = true;
  const customer = sample.customer ?? {};
  if (!refresh) {
    byId("quote-customer-search").value = "";
    renderQuoteCustomerPicker();
  }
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
  byId("channel-preset").value = Object.entries(channelPresets).find(([, preset]) =>
    preset.name === values.channel && preset.fee === values.fee && preset.fixed === values.fixed)?.[0] ?? "custom";
  syncChannelControls();
  byId("quote-deposit-kind").value = sample.depositTerms?.kind ?? "";
  byId("quote-deposit-percent").value = sample.depositTerms?.kind === "percent" ? sample.depositTerms.amount / 100 : 50;
  byId("quote-deposit-fixed").value = sample.depositTerms?.kind === "fixed" ? sample.depositTerms.amount / 100 : "";
  loadShippingDestinations(sample.shippingDestinations);
  byId("use-batches").checked = sample.useBatches ?? true;
  byId("batch-settings").open = false;
  recipe.replaceChildren();
  sample.recipe.forEach(addRow);
  update();
  if (!refresh) {
    try { savedEditorState = JSON.stringify(readQuote()); }
    catch (error) {
      if (!(error instanceof RangeError)) throw error;
      savedEditorState = "";
    }
  }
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
    if (!field("label").value.trim()) throw markQuoteField(field("label"), "Enter a destination label.");
    const allocations=[...row.querySelectorAll("[data-allocation]")].map(f=>f.valueAsNumber);
    return { label: field("label").value.trim(), address: field("address").value.trim(),
      ...(allocations.length?{allocations}:{}),
      quantity: allocations.length?allocations.reduce((a,b)=>a+b,0):field("quantity").valueAsNumber, chargeCents: quoteHundredths(field("charge")) };
  });
}

function addShippingDestination({ label = "", address = "", quantity = 1, chargeCents = 0, allocations } = {}) {
  const row = byId("shipping-destination-row").content.firstElementChild.cloneNode(true);
  row.initialCounts=allocations;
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
  loadQuote(defaults(profile(workspace),quoteDate(),{
    product: "", quantity: 1, useBatches: false, batch: { started: 1, sellable: 1 },
    priceCents: 0, setupCents: 0, discountCents: 0, shippingCents: 0, recipe: [],
  }));
}

form.addEventListener("submit", event => event.preventDefault());
form.addEventListener("input", update);
byId("channel-preset").addEventListener("input", event => {
  const preset = channelPresets[event.target.value];
  if (preset) {
    byId("channel").value = preset.name;
    byId("fee").value = preset.fee;
    byId("fixed").value = preset.fixed;
  }
  syncChannelControls();
});
for (const id of ["fee", "fixed"]) {
  byId(id).addEventListener("input", () => {
    byId("channel-preset").value = "custom";
    syncChannelControls();
  });
}
byId("load-sample").addEventListener("click", () => {
  if (!confirmQuoteReplacement()) return;
  loadQuote(luggageTag);
  savedEditorState = "";
  byId("load-sample").closest("details").open = false;
  byId("quantity").focus();
});
byId("new-quote").addEventListener("click", () => {
  if (!confirmQuoteReplacement()) return;
  newQuote();
  byId("product").focus();
});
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

function renderQuoteMaterialPicker() {
  const query = byId("quote-material-search").value.trim().toLowerCase();
  const groups = materialGroups();
  const previousMaterial = pickMaterial.value;

  const rates = currentShopRates();
  const rateIds = [...(rates.ownerRateCents == null ? [] : [ownerRateId]), ...rates.machines.map(machine => machine.id)];
  const ratesByType = ["Labor rates", "Machine rates"].map(label => {
    const group = element("optgroup");
    group.label = label;
    group.append(...rateIds.filter(id => (id === ownerRateId) === (label === "Labor rates"))
      .map(id => {
        const {label,rate}=shopRateCost(id);
        return new Option(label+" · "+formatMoney(rate.cents*60/rate.units)+"/hour",id);
      }).filter(option => option.text.toLowerCase().includes(query)));
    return group;
  });
  pickMaterial.replaceChildren(new Option("Select a material or shop rate", ""), ...groups.map(group => {
    const options = element("optgroup");
    options.label = group.label;
    for(const item of group.items){
      const label=[materialOptionLabel(item),item.cut,availableLabel(item)+" available",unitPrice(item)].filter(Boolean).join(" · ");
      if(!query||label.toLowerCase().includes(query)||matchesMaterialSearch(item,group.label,materialSources(item),query.split(/\s+/)))
        options.append(new Option(label,item.id));
    }
    return options;
  }).filter(group => group.children.length), ...ratesByType.filter(group => group.children.length));
  if (rateIds.includes(previousMaterial) ||
      workspace.materials.some(item => item.id === previousMaterial)) pickMaterial.value = previousMaterial;
  byId("add-material").disabled = !pickMaterial.value;
}
byId("quote-material-search").addEventListener("input", renderQuoteMaterialPicker);

function renderWorkspace() {
  refreshPriceStatus();
  renderExtras();
  applyBusiness();
  renderActiveTimers();
  renderPurchasing();
  if(!byId("products-view").hidden) renderCatalog();
  if(!byId("dashboard-view").hidden) renderDashboard();
  if (!byId("books-view").hidden) renderBooks();
  if (!byId("calendar-panel").hidden) renderCalendar();
  const groups = materialGroups();
  renderCustomers();
  renderQuoteMaterialPicker();
  const products = byId("pick-product");
  choices(products, "Select a product", workspace.products.map(item => [item.input.product, item.id]));
  variantPicker();
  byId("start-product-quote").disabled = !products.value;
  choices(storedQuote, "Select a saved quote", workspace.quotes.map(item =>
    [item.input.product + " · " + item.input.channel + " · " + item.input.quantity + " items", item.id]));
  byId("add-plan-order").disabled = !storedQuote.value;
  const materialRecord = item => {
    const controls = [
      action("Edit material", () => editMaterial(item)),
      action("Duplicate material", () => duplicateMaterial(item)),
      action("Order material", () => startPurchase(item)),
      action("Delete material", () => requestMaterialDeletion(item)),
    ];
    if (item.link) {
      const link = element("a", "Supplier");
      link.href = item.link;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      controls.unshift(link);
    }
    const more = element("details", null, "secondary-actions");
    const label = element("summary", "More");
    label.setAttribute("aria-label", "More actions for " + item.name);
    const actions = element("div", null, "actions");
    actions.append(...controls);
    more.append(label, actions);
    const row = record(item.name, "", [action("Record stock", () => openStockDialog(item)), more], item.photo);
    row.dataset.materialId=item.id;
    const identity = row.querySelector(".record-identity > div");
    const unit = canonicalStockUnit(item.unit);
    identity.querySelector("p").textContent = [item.weight && item.weight + " oz", item.cut].filter(Boolean).join(" · ");
    const {position,incoming} = restockPlan(item,reservations(),workspace.purchaseOrders);
    const figures = element("dl", null, "inventory-figures");
    for (const [label,value] of [
      ["On hand",quantityRange(item.stock,item.stockUpper,item.stockPlus)+" "+unit],
      ["Reserved",position.unknown?"Check units":position.reserved+" "+unit],
      ["Incoming",incoming+" "+unit],
      ["Available",availableLabel(item,position)]
    ]) {
      const field=element("div");
      field.append(element("dt",label),element("dd",value));
      figures.append(field);
    }
    identity.append(figures,
      element("p", "Quote rate · " + unitPrice(item) + " · priced using " + item.purchase + " " + unit +
        (item.purchaseUpper ? " · purchased " + quantityRange(item.purchase, item.purchaseUpper, item.purchasePlus) + " " + unit : "")));
    const content = row.querySelector(".record-identity > div");
    if (position.holds.length) {
      const details=element("details",null,"material-source-details reservation-list");
      details.append(element("summary","Reserved for "+position.holds.length+" "+(position.holds.length===1?"job":"jobs")));
      for (const {job,amount,unit:heldUnit} of position.holds) {
        const label=[job.input.product,job.input.customer?.name,job.input.customer?.reference,amount+" "+heldUnit,
          job.pendingStock?"Awaiting actuals":"Accepted"].filter(Boolean).join(" · ");
        details.append(jobLink(job,label));
      }
      content.append(details);
    }
    if (position.low) {
      const message = position.unknown ? "Check incompatible reservation units"
        : position.shortage!=="0" ? "Reservations exceed confirmed stock by "+position.shortage+" "+unit
        : Number(item.stockUpper ?? item.stock) === 0 ? "Out of stock"
        : position.holds.length && position.available==="0" ? "All confirmed stock reserved"
        : "Low available stock · threshold "+(item.lowStock||"0")+" "+unit;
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
    const {entry,source,status}=materialPosting(workspace.transactions,item,sources);
    const purchase=element("div",null,"material-posting");
    purchase.dataset.state=!entry?"missing":needsReview(entry)?"review":"recorded";
    const title=entry?(needsReview(entry)?"Review purchase":entry.kind==="Purchase"?"View purchase":"View expense"):"Record expense";
    const open=action(title,()=>openMaterialExpense(item));
    open.setAttribute("aria-label",title+" for "+item.name);
    purchase.append(element("strong",status),open);
    if(source?.order||entry?.order)purchase.insertBefore(element("span","Order #"+(source?.order||entry.order)),open);
    content.append(purchase);
    if (sources.length) {
      const details = element("details", null, "material-source-details");
      details.append(element("summary", "Order history"), ...sources.map(origin=>{
        const line=element("p",sourceSummary(origin));
        const posting=purchaseFor(workspace.transactions,origin);
        if(posting){
          const link=action(needsReview(posting)?"Review purchase":"View purchase",()=>openMaterialExpense(item,posting));
          link.dataset.postingId=posting.id;
          link.setAttribute("aria-label",link.textContent+" · "+origin.vendor+" "+(origin.order||origin.date||""));
          line.append(" ",link);
        }
        return line;
      }));
      content.append(details);
    }
    return row;
  };
  const query = byId("material-search").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filter = byId("material-stock-filter").value;
  const visible = groups.map(({ label, items }) => ({ label, items: items.filter(item => {
    const position=stockPosition(item,reservations());
    if (filter === "low" && !position.low) return false;
    if (filter === "reserved" && !position.holds.length) return false;
    if (filter === "short" && !position.unknown && position.shortage==="0") return false;
    if (filter === "available" && (position.unknown || position.available==="0")) return false;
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
      action("Duplicate", async () => {
        const copy = { ...item, id: crypto.randomUUID(), savedAt: new Date().toISOString(),
          input: { ...item.input, name: `${item.input.name} (copy)` } };
        await persist({ ...workspace, plans: [...workspace.plans, copy] }, "Monthly plan duplicated.");
        loadPlan(copy.input, copy.id);
      }),
    ])));
  if (!workspace.plans.length) {
    byId("saved-plans").append(element("p", "No saved plans yet.", "hint"),
      action("Create a monthly plan", newMonthlyPlan));
  }
  syncPlanEmptyState();
}

function editMaterial(item, id = item.id) {
  materialForm.hidden = false;
  editingImport = null;
  editingMaterial = id;
  byId("material-import-edit").hidden = true;
  resetPhoto(item.photo);
  for (const [name, value] of Object.entries({ name: item.name, type: item.type ?? "other",
    weight: item.weight ?? "", unit: canonicalStockUnit(item.unit), cost: item.cost == null ? "" : item.cost / 100,
    cut: item.cut ?? "", purchase: item.purchase, purchaseUpper: item.purchaseUpper ?? "",
    purchaseFormat: item.purchaseUpper ? (item.purchasePlus ? "rangePlus" : "range") : "exact",
    stockUpper: item.stockUpper ?? "", stockFormat: item.stockUpper ? (item.stockPlus ? "rangePlus" : "range") : "exact",
    stock: item.stock, link: item.link, lowStock: item.lowStock ?? "" })) {
    const field = materialForm.elements.namedItem(name);
    if (field) field.value = value;
  }
  syncMaterialUnit();
  updateMaterialType();
  previewMaterialUnitCost();
  byId("material-submit").textContent = id ? "Save material" : "Add material";
  byId("cancel-material").hidden = false;
  byId("cancel-material").textContent = id ? "Cancel edit" : "Cancel duplicate";
  materialForm.elements.namedItem("name").focus();
}

const stockForm = byId("stock-form");
const stockField = name => stockForm.elements.namedItem(name);

function openStockDialog(item) {
  stockMaterialId = item.id;
  stockForm.dataset.eventId=crypto.randomUUID();
  stockForm.reset();
  const orders = new Map();
  const incoming=workspace.purchaseOrders.filter(o=>openPurchase(o)&&o.lines.some(l=>l.materialId===item.id&&remainingOrderQuantity(l)!=="0"));
  const received = new Set(item.movements?.filter(entry=>!entry.partial).map(entry => entry.orderKey).filter(Boolean));
  for (const source of materialSources(item)) {
    const key = receiptKey(source);
    if (key && !received.has(key) && !linkedPurchase(source)) orders.set(key, source);
  }
  stockForm.pendingOrders = orders;
  const order = stockField("order");
  order.replaceChildren(new Option("No order", ""), ...Array.from(orders, ([key, source]) =>
    new Option([source.vendor, source.order, source.date].filter(Boolean).join(" · "), key)));
  if (orders.size === 1) order.value = orders.keys().next().value;
  byId("stock-material-description").textContent =
    `${item.name} · ${quantityRange(item.stock, item.stockUpper, item.stockPlus)} ${item.unit} on hand` + (incoming.length?" · For orders "+incoming.map(o=>o.order).join(", ")+", use Purchase orders → Receive stock to update incoming quantities.":"");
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
  byId("partial-receipt").hidden=kind!=="receive"||!source;
  stockField("partial").checked=false;
  const incomplete=source&&item.movements?.some(m=>m.orderKey===receiptKey(source)&&m.partial);
  const ordered = !incomplete && source && canonicalStockUnit(source.unit) === canonicalStockUnit(item.unit) ? source : null;
  stockField("amount").value = kind === "adjust" ? item.stock : kind === "receive" ? ordered?.purchase ?? "" : "";
  upper.value = kind === "adjust" ? item.stockUpper ?? "" : kind === "receive" ? ordered?.purchaseUpper ?? "" : "";
  plus.checked = kind === "adjust" ? Boolean(item.stockPlus) : kind === "receive" && Boolean(ordered?.purchasePlus);
  previewStockMovement();
}

stockField("kind").addEventListener("change", () => updateStockDialog(true));
stockField("order").addEventListener("change", () => updateStockDialog(true));
function projectedStockMovement(item) {
    const upper = stockField("upper");
    return recordStock(item, { kind: stockField("kind").value,
      amount: normalizeDecimal(stockField("amount").value),
      upper: !upper.disabled && upper.value ? normalizeDecimal(upper.value) : undefined,
      plus: !stockField("plus").disabled && stockField("plus").checked,
      partial:stockField("partial").checked, note: stockField("note").value.trim(),
      source:stockField("kind").value==="receive"?stockForm.pendingOrders.get(stockField("order").value):undefined });
}

function previewStockMovement() {
  const item = workspace.materials.find(material => material.id === stockMaterialId);
  const output = byId("stock-preview");
  output.textContent = "";
  if (!item || !stockField("amount").value) return;
  try {
    const next = projectedStockMovement(item);
    const position=stockPosition(next,reservations());
    output.textContent = "Resulting stock " + quantityRange(next.stock, next.stockUpper, next.stockPlus) + " " + canonicalStockUnit(item.unit) +
      " · available "+availableLabel(next,position)+(position.shortage!=="0"?" · short by "+position.shortage+" for reserved jobs":"");
  } catch (error) {
    output.textContent = error.message;
  }
}
stockForm.addEventListener("input", previewStockMovement);
byId("cancel-stock").addEventListener("click", () => byId("stock-dialog").close());
stockForm.addEventListener("submit", async event => {
  event.preventDefault();
  const error = byId("stock-error");
  try {
    const item = workspace.materials.find(material => material.id === stockMaterialId);
    if (!item) throw new Error("This material is no longer in the library.");
    const updated = projectedStockMovement(item);
    updated.movements.at(-1).id=stockForm.dataset.eventId;
    if(item.movements?.some(m=>m.id===stockForm.dataset.eventId)) throw Error("This movement was already saved.");
    validateMaterial(updated);
    await persist({ ...workspace, materials: workspace.materials.map(material => material.id === item.id ? updated : material) },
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
  if(reservations().has(item.id)) throw Error("This material is reserved. Open its reservation list and resolve the linked jobs before deleting it.");
  materialPendingDelete = item.id;
  const dialog = byId("delete-material-dialog");
  dialog.returnValue = "cancel";
  const linked = workspace.products.filter(product => product.input.recipe.some(row => row.material?.id === item.id) || product.variants?.some(v=>v.lines.some(l=>l.replacement?.material.id===item.id)));
  byId("delete-material-description").textContent =
    "Delete " + item.name + " from the material library? Saved quotes retain their rates." +
    (linked.length ? " Linked recipes will lose inventory tracking for this material: " + linked.map(recipe => recipe.input.product).join(", ") + "." : "");
  dialog.showModal();
}

byId("delete-material-dialog").addEventListener("close", safely(async event => {
  const id = materialPendingDelete;
  materialPendingDelete = null;
  if (event.currentTarget.returnValue !== "delete" || !id) return;
  const removed = workspace.materials.find(material => material.id === id);
  if (!removed) return;
  await persist({ ...workspace, materials: workspace.materials.filter(material => material.id !== id) },
    `${removed.name} deleted from the library.`);
  if (editingMaterial === id) resetMaterialForm();
  for (const draft of materialImports) {
    if (draft.destination === id) delete draft.destination;
  }
  renderMaterialImports();
  byId("library-heading").focus();
}));

function resetMaterialForm() {
  byId("material-save-expense").hidden = false;
  materialForm.hidden = true;
  editingMaterial = null;
  editingImport = null;
  byId("material-import-edit").hidden = true;
  materialForm.reset();
  syncMaterialUnit();
  updateMaterialType();
  previewMaterialUnitCost();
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
  if (applyUnit && unit) {
    materialForm.elements.namedItem("unit").value = unit;
    syncMaterialUnit();
  }
}

function syncMaterialUnit() {
  const choice = byId("material-unit-choice");
  const unit = materialForm.elements.namedItem("unit");
  choice.value = [...choice.options].some(option => option.value === unit.value) ? unit.value : "custom";
  byId("material-custom-unit").hidden = choice.value !== "custom";
}

function previewMaterialUnitCost() {
  const fields = materialForm.elements;
  const cost = fields.namedItem("cost");
  const purchase = fields.namedItem("purchase").valueAsNumber;
  byId("material-unit-cost").textContent = cost.value && purchase > 0
    ? "Estimated quote rate " + new Intl.NumberFormat(profile(workspace).locale, { style: "currency", currency: profile(workspace).currency, maximumFractionDigits: 4 })
      .format(cost.valueAsNumber / purchase) + " per " + (fields.namedItem("unit").value || "unit")
    : "";
}
byId("open-material-form").addEventListener("click", () => {
  resetMaterialForm();
  materialForm.hidden = false;
  materialForm.elements.namedItem("name").focus();
});
byId("material-unit-choice").addEventListener("change", event => {
  const unit = materialForm.elements.namedItem("unit");
  unit.value = event.target.value === "custom" ? "" : event.target.value;
  syncMaterialUnit();
  previewMaterialUnitCost();
  if (event.target.value === "custom") unit.focus();
});
materialForm.addEventListener("input", previewMaterialUnitCost);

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

function validateExtraPhotos(photos,input){
  if(photos==null)return;
  if(!Array.isArray(photos)||photos.length>(input.items?.length??1)-1)throw Error("Invalid additional product photos.");
  photos.forEach(validateQuotePhoto);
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
  if(linkedPurchase(item.source)) throw Error("This order is tracked under Purchase orders. Receive stock there.");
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
      let progress = item.skipped ? "Skipped" : matches.length ? "Matched material" : "New material";
      if (!item.skipped) {
        try { saveCandidate(item, matches, workspace.materials); }
        catch (error) { progress += " · Needs review · " + error.message; }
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
        byId("material-save-expense").hidden = true;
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

let receipts=[],receiptSnapshot=null,postingReceipts=false;
const receiptFields=byId("receipt-fields"),receiptAccount=byId("material-import-account");
function refreshReceipts(){
  const feedback=byId("receipt-feedback"),confirm=byId("confirm-receipts");
  confirm.disabled=true;
  try{
    const plan=receiptPlan(workspace.transactions,receipts,receiptAccount.value);
    const cards=byId("receipt-rows").children;
    plan.rows.forEach(({posting,previous,action,duplicate},i)=>{
      const card=cards[i];
      const locked=!!previous||duplicate;
      const account=card.querySelector("[data-account]"),paid=card.querySelector("[data-paid]");
      account.disabled=paid.disabled=locked;
      if(locked){
        account.value=posting.account||"";
        paid.value=posting.paid||"";
      }else{
        account.placeholder=receiptAccount.value.trim()||"Use default account";
      }
      const state=card.querySelector(".receipt-action");
      state.textContent=action+(duplicate?" · no changes":needsReview(posting)?" · Needs review":" · record payment");
      state.classList.toggle("loss",!duplicate&&needsReview(posting));
      card.querySelector(".receipt-issue").textContent=duplicate?"":posting.issue||"";
      if(previous&&!duplicate)card.querySelector(".receipt-issue").textContent+=" · Saved amount "+formatMoney(previous.cents);
    });
    const count=plan.changes.length;
    const pending=plan.changes.filter(needsReview).length;
    feedback.textContent=count?count+" purchase"+(count===1?"":"s")+" to save · "+pending+(pending===1?" needs":" need")+" review. Stock will not change.":"All documents already recorded. No purchases to save.";
    confirm.disabled=!count;
    receiptSnapshot=workspace;
    return plan;
  }catch(error){feedback.textContent=error.message;return null;}
}

function renderReceipts(){
  const list=byId("receipt-rows");
  list.replaceChildren();
  byId("receipt-review").hidden=!receipts.length;
  if(!receipts.length){
    receiptAccount.value="";
    receiptSnapshot=null;
    return;
  }
  for(const doc of receipts){
    const {source,file,blob}=doc,charges=source.charges??{};
    const card=element("article",null,"receipt-card");
    const title=element("div",null,"panel-heading");
    title.append(element("strong",source.vendor+" · "+(source.order?"#"+source.order:"Missing order number")),
      action("Download PDF",()=>download(file.name,"application/pdf",blob)));
    const details=element("p",[file.name,source.document,"Transaction date · "+(receiptDate(source)||"Missing"),
      charges.total==null?"Total missing · estimated "+formatMoney(doc.estimate):"Total · "+formatMoney(charges.total)].join(" · "));
    const fields=element("div",null,"fields");
    const account=element("input"),paid=element("input");
    account.setAttribute("list","book-account-options");
    account.dataset.account="";
    account.value=doc.account??"";
    account.oninput=()=>{doc.account=account.value.trim()?account.value:null;refreshReceipts();};
    paid.type="date";
    paid.dataset.paid="";
    paid.value=doc.paid;
    paid.oninput=()=>{doc.paid=paid.value;refreshReceipts();};
    for(const [name,input] of [["Payment account",account],["Payment date",paid]]){
      const label=element("label",name);
      label.append(input);fields.append(label);
    }
    card.append(title,details,element("p",charges.evidence?"Payment evidence · "+charges.evidence:"No payment evidence found","hint"),
      fields,element("strong","","receipt-action"),element("p","","hint receipt-issue"));
    list.append(card);
  }
  refreshReceipts();
}
receiptAccount.oninput=refreshReceipts;
byId("cancel-receipts").onclick=()=>{
  receipts=[];
  renderReceipts();
  byId("receipt-result").textContent="Purchase import cancelled. Material drafts are separate.";
};
byId("confirm-receipts").onclick=async()=>{
  if(postingReceipts||!receipts.length)return;
  try{
    const latest=store.read();
    if(latest.raw!==workspaceSnapshot.raw){
      if(pendingWorkspaceWrites||openQuote||openPlan||editingImport||!byId("material-form").hidden||
         profile(workspace).currency!==profile(latest.data).currency||JSON.stringify(readQuote())!==savedEditorState)
        throw Error("Another tab saved changes. Finish any open edits, then reload and select the receipts again.");
      workspaceSnapshot=latest;
      workspace=latest.data;
      renderWorkspace();
      renderMaterialImports();
    }
  }catch(error){
    byId("receipt-feedback").textContent=error.message;
    return;
  }
  const stale=receiptSnapshot!==workspace;
  const plan=refreshReceipts();
  if(!plan)return;
  if(stale){
    renderReceipts();
    byId("receipt-feedback").textContent="The workspace changed. "+(plan.changes.length?"Check the refreshed actions and confirm again.":"All documents are already recorded.");
    return;
  }
  if(!plan.changes.length)return;
  postingReceipts=true;
  receiptFields.disabled=true;
  const picker=byId("material-import-files");
  picker.disabled=true;
  try{
    await persist({...workspace,transactions:plan.transactions},"Supplier purchases saved.",()=>storeReceiptFiles(plan.files));
    receipts=[];
    renderReceipts();
    byId("receipt-result").textContent="Saved "+plan.changes.length+" purchase"+(plan.changes.length===1?"":"s")+" · Needs review: "+plan.changes.filter(needsReview).length+". Inventory unchanged.";
  }catch(error){
    byId("receipt-feedback").textContent=error.message;
  }finally{
    postingReceipts=false;
    receiptFields.disabled=false;
    picker.disabled=false;
  }
};

byId("material-import-files").addEventListener("change", async event => {
  const input = event.target;
  const files = Array.from(input.files);
  if (!files.length) return;
  importSaveStatus("");
  const status = byId("material-import-status");
  status.hidden = false;
  status.textContent = "Reading import files…";
  input.disabled = true;
  byId("material-import-list").setAttribute("aria-busy", "true");
  let added = 0;
  let repeated = 0;
  receiptFields.disabled=true;
  byId("receipt-result").textContent="";
  const problems = [];
  try {
    for (const file of files) {
      try {
        const rows = await readMaterialImport(file);
        const source=rows[0]?.source;
        if(source?.document&&source.vendor){
          const doc=await previewDocument(file);
          for(const row of rows)row.source.receiptId=doc.id;
          const paid=source.charges?.evidence&&source.charges.total>0?receiptDate(source):"";
          receipts.push({source,file:doc,blob:file,estimate:rows.reduce((sum,row)=>sum+(row.cost||0),0),paid});
          if(linkedPurchase(source)){
            problems.push("Matched purchase order. Receive materials under Purchase orders.");
            repeated+=rows.length;
            continue;
          }
          if([...workspace.materials,...materialImports].some(m=>materialSources(m).some(s=>s.receiptId===doc.id||(orderId(source)&&orderId(s)===orderId(source)&&s.document!==source.document)))){
            repeated+=rows.length;
            continue;
          }
        }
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
    receiptFields.disabled=false;
    renderReceipts();
    input.value = "";
    byId("material-import-list").setAttribute("aria-busy", "false");
    status.textContent = [`${added} drafts added.`, repeated ? `${repeated} order lines already imported or in review.` : "", ...problems]
      .filter(Boolean).join(" ");
    renderMaterialImports();
  }
});

async function saveMaterialImports() {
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
    await persist({ ...workspace, materials }, `${saved.size} imported materials saved.`);
    materialImports = materialImports.filter(item => !saved.has(item.id));
    renderMaterialImports();
  }
  const result = saved.size ? `Saved ${saved.size} ${saved.size === 1 ? "material" : "materials"}.` : "No materials are ready to save.";
  const remaining = pending.length ? ` ${pending.length} ${pending.length === 1 ? "draft needs" : "drafts need"} review. ${pending[0]}` : "";
  importSaveStatus(result + remaining);
}

byId("save-material-import").addEventListener("click", async () => {
  try { await saveMaterialImports(); }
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

function unitPrice(item){
  const price=new Intl.NumberFormat(profile(workspace).locale,{style:"currency",currency:profile(workspace).currency,maximumFractionDigits:5});
  return price.format(item.cost/100/Number(item.purchase))+" / "+canonicalStockUnit(item.unit);
}
function materialOptionLabel(item) {
  const details = item.type === "leather" && item.weight ? `${item.weight} oz · ${item.unit}` : item.unit;
  return `${item.name} (${details})`;
}

function materialRow(item, existing = {}) {
  return {
    id: existing.id, category: existing.category ?? "material",
    scope: existing.scope ?? "sellableUnit", usage: existing.usage ?? 1,
    ...(existing.slot?{slot:existing.slot,mix:existing.mix??[]}:{}),
    label: materialOptionLabel(item), material: { id: item.id, name: item.name, type: item.type, weight:item.weight, unit: item.unit, effectiveAt: item.effectiveAt,
      purchaseUpper: item.purchaseUpper, purchasePlus: item.purchasePlus },
    rate: { cents: item.cost, units: item.purchase },
    ...(existing.cutArea ? { cutArea: existing.cutArea } : {}),
  };
}

function useCurrentRates(input) {
  if(input.items) return combineItems(useCurrentRates(firstItem(input)),input.items.slice(1).map(useCurrentRates));
  return {
    ...input,
    recipe: input.recipe.map(row => {
      if (row.shopRate || row.preset) return shopRateCost(row.shopRate?.id ?? row.preset, row) ?? row;
      const item = workspace.materials.find(material => material.id === row.material?.id);
      const refreshed=item && canonicalStockUnit(item.unit)===canonicalStockUnit(row.material.unit) ? materialRow(item,row) : row;
      if(!row.mix?.length)return refreshed;
      return {...refreshed,mix:row.mix.map(part=>{
        const source=workspace.materials.find(m=>m.id===part.material.id);
        return source&&fitsSlot(row,source)?{...materialChoice(source),quantity:part.quantity}:part;
      })};
    }),
  };
}

function reviewMaterialConversion(previous, edited) {
  const keys = ["purchase", "purchaseUpper", "stock", "stockUpper", "lowStock"];
  if (previous.cost !== edited.cost || keys.some(key => Number(previous[key] ?? 0) !== Number(edited[key] ?? 0)) ||
      Boolean(previous.purchasePlus) !== Boolean(edited.purchasePlus) || Boolean(previous.stockPlus) !== Boolean(edited.stockPlus)) {
    throw new Error("Save purchase cost and quantity edits in the original unit first. Then change the unit on its own.");
  }
  const converted = convertMaterialUnit({ ...edited, unit: previous.unit }, edited.unit);
  validateMaterial(converted);
  const linked = record => record.input.recipe.some(row => row.material?.id === previous.id||row.mix?.some(p=>p.material.id===previous.id));
  const recipes = workspace.products.filter(linked).length;
  const drafts = workspace.quotes.filter(item => !item.final && linked(item)).length;
  const labels = { purchase: "Purchase quantity", purchaseUpper: "Purchase upper estimate", stock: "Stock on hand",
    stockUpper: "Stock upper estimate", lowStock: "Low-stock threshold" };
  const list = element("ul");
  for (const key of keys) {
    if (previous[key] == null) continue;
    list.append(element("li", labels[key] + " · " + previous[key] + " " + previous.unit + " → " + converted[key] + " " + converted.unit));
  }
  const note = element("p", "Purchase cost stays " + formatMoney(previous.cost) +
    ". History and finalized quotes keep their original units. Linked recipes (" + recipes + ") and drafts (" + drafts +
    ") can be converted in Check for price changes.", "hint");
  reviewQuoteChange("Review material unit conversion", [list, note], "Convert and save", async () => {
    await persist({ ...workspace, materials: workspace.materials.map(item => item.id === converted.id ? converted : item) },
      "Material unit converted.");
    resetMaterialForm();
    byId("open-material-form").focus();
  });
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
const pendingRateForms = new Set();
for (const editor of [shopRateForm,machineRateForm]) {
  editor.addEventListener("input",()=>pendingRateForms.add(editor));
}
const machineField = name => machineRateForm.elements.namedItem(name);

function showShopRates(selectedId = machineField("profile").value) {
  const settings = currentShopRates();
  shopRateForm.elements.namedItem("owner").value = settings.ownerRateCents == null ? "" : settings.ownerRateCents / 100;
  shopRateForm.elements.namedItem("electricity").value = settings.electricityCents / 100;
  const picker = machineField("profile");
  picker.replaceChildren(new Option("New machine", ""), ...settings.machines.map(machine => new Option(machine.label, machine.id)));
  if (selectedId && settings.machines.some(machine => machine.id === selectedId)) picker.value = selectedId;
  fillMachineRate();
}

function fillMachineRate() {
  byId("machine-save-status").textContent = "";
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
    const machine = readMachineRate();
    const electricityRate = currentShopRates().electricityCents;
    const rate = machineRate(machine, electricityRate);
    const electricity = machineRate({ ...machine, maintenanceCents: 0, replacementCents: 0 }, electricityRate).cents / 100;
    const wear = rate.cents / 100 - electricity - machine.maintenanceCents;
    output.textContent = "Estimated per hour · " + formatMoney(rate.cents / 100) + " total · " +
      formatMoney(electricity) + " electricity · " + formatMoney(machine.maintenanceCents) + " maintenance · " + formatMoney(wear) + " replacement";
  } catch (error) {
    output.textContent = error.message;
  }
}

shopRateForm.addEventListener("submit", safely(async event => {
  event.preventDefault();
  const owner = shopRateForm.elements.namedItem("owner");
  const shopRates = { ...currentShopRates(), ownerRateCents: owner.value ? hundredths(owner) : null,
    electricityCents: hundredths(shopRateForm.elements.namedItem("electricity")) };
  validateShopRates(shopRates);
  await persist({ ...workspace, shopRates });
  pendingRateForms.delete(shopRateForm);
  byId("shop-rates-status").textContent = "Shop rates saved.";
  previewMachineRate();
}));
byId("add-machine").addEventListener("click", () => {
  machineField("profile").value = "";
  fillMachineRate();
  machineField("label").focus();
});
shopRateForm.addEventListener("input", () => { byId("shop-rates-status").textContent = ""; });
machineField("profile").addEventListener("change", fillMachineRate);
machineRateForm.addEventListener("input", () => {
  byId("machine-save-status").textContent = "";
  previewMachineRate();
});
machineRateForm.addEventListener("submit", safely(async event => {
  event.preventDefault();
  const machine = readMachineRate();
  if (!machine.id) machine.id = crypto.randomUUID();
  const settings = currentShopRates();
  const machines = settings.machines.some(item => item.id === machine.id)
    ? settings.machines.map(item => item.id === machine.id ? machine : item) : [...settings.machines, machine];
  const shopRates = { ...settings, machines };
  validateShopRates(shopRates);
  await persist({ ...workspace, shopRates });
  pendingRateForms.delete(machineRateForm);
  const unsavedRates = pendingRateForms.has(shopRateForm) ? new FormData(shopRateForm) : null;
  showShopRates(machine.id);
  if(unsavedRates) for(const [key,value] of unsavedRates) shopRateForm.elements.namedItem(key).value=value;
  byId("machine-save-status").textContent = "Machine profile saved.";
}));

function syncActiveRecipe() {
  const active = workspace.products.find(item => item.id === activeRecipeId);
  byId("save-product-recipe").hidden=Boolean(activeVariantId);
  byId("active-recipe").textContent = activeVariantId ? "Variant loaded. Customize this quote here or edit the variant in Products." : active ? "Loaded recipe: " + active.input.product : "";
  byId("save-product-recipe").textContent = active ? "Update recipe" : "Save as recipe";
}

byId("pick-product").addEventListener("change", event => { variantPicker(); byId("start-product-quote").disabled = !event.target.value; });
byId("save-product-recipe").addEventListener("click", safely(async () => {
  const input = readQuote();
  if(input.items) throw Error("Save individual products separately.");
  if (!byId("product").value.trim() || !input.recipe.length) throw new Error("Enter a product name and add its recipe costs first.");
  calculateQuote(input);
  const existing = workspace.products.find(item => item.id === activeRecipeId);
  const duplicate = workspace.products.some(item => item.id !== existing?.id && item.input.product.toLowerCase() === input.product.toLowerCase());
  if (duplicate) throw new Error("A recipe already uses this name. Load it to update it or choose a different product name.");
  const { recipeId, ...content } = reusableQuoteInput(input);
  content.recipe=content.recipe.map(({mix,...row})=>row);
  const item = { ...existing, id: existing?.id ?? crypto.randomUUID(), input: {
    ...content, batch: { ...input.batch, partialStarted: null },
    customer: customerQuoteContent(input.customer),
  } };
  await persist({ ...workspace, products: [...workspace.products.filter(entry => entry.id !== item.id), item] },
    existing ? "Product recipe updated." : "Product recipe saved.");
  activeRecipeId = item.id;
  syncActiveRecipe();
  byId("pick-product").value = item.id;
  variantPicker();
  byId("pick-variant").value="";
  byId("start-product-quote").disabled = false;
}));
byId("start-product-quote").addEventListener("click", safely(() => {
  const item = workspace.products.find(product => product.id === byId("pick-product").value);
  if(item) startProduct(item,byId("pick-variant").value);
}));

function openSavedQuote(item, editReady = false, replacementConfirmed = false) {
  if (!replacementConfirmed && !confirmQuoteReplacement()) return;
  if (editReady && quoteWorkflowStage(item) !== "ready") throw new Error("Only ready-to-send quotes can be edited in place.");
  const customer = { issued: quoteDate(new Date(item.savedAt)), ...item.input.customer };
  loadQuote({ ...item.input, customer }, item.final && !editReady ? null : item.id);
  showView("quote-view");
  byId("product").focus();
}

function packedDestinations(item,stage){
  return ["accepted","completed"].includes(stage)&&item.schedule
    ?planSchedule(item.schedule).shipments.filter(s=>s.status==="packed"):[];
}
byId("awaiting").onclick=()=>{
  const payment=byId("saved-quote-payment");
  payment.value=payment.value==="outstanding"?"":"outstanding";
  renderSavedQuotes();
};
byId("packed").onclick=()=>{
  const button=byId("packed");
  button.setAttribute("aria-pressed",String(button.getAttribute("aria-pressed")!=="true"));
  renderSavedQuotes();
};
byId("clear-jobs").onclick=()=>{
  byId("saved-quote-filters").querySelectorAll("input,select").forEach(f=>f.value="");
  byId("packed").setAttribute("aria-pressed","false");
  renderSavedQuotes();
};
function renderSavedQuotes() {
  const list = byId("saved-quotes");
  if(renderJobDetail(list)) return;
  const search = byId("saved-quote-search").value.trim().toLowerCase();
  const stageFilter = byId("saved-quote-stage").value;
  const paymentFilter = byId("saved-quote-payment").value;
  byId("awaiting").setAttribute("aria-pressed",String(paymentFilter==="outstanding"));
  const packed=byId("packed").getAttribute("aria-pressed")==="true";
  const actualsFilter = byId("saved-quote-actuals").value;
  const groups = Object.fromEntries(Object.keys(quoteStageLabels).map(stage => [stage, []]));
  for (const item of workspace.quotes) {
    const stage = quoteWorkflowStage(item);
    const customer = item.input.customer;
    const match = [item.input.product, customer?.name, customer?.reference, customer?.email].join(" ").toLowerCase();
    const total = orderPaymentTotal(item);
    const balance = paymentBalance(total, quotePayments(item));
    if(packed&&!packedDestinations(item,stage).length)continue;
    if (stageFilter && stageFilter !== stage || !match.includes(search)) continue;
    if (["outstanding","overdue","requested","unsent","followup"].includes(paymentFilter) && !jobPaymentsDue(item,quoteDate())[paymentFilter]) continue;
    if (stage==="cancelled" && paymentFilter) continue;
    if (paymentFilter === "due" && (!item.final || balance <= 0)) continue;
    if (paymentFilter === "paid" && (!item.final || total <= 0 || balance !== 0)) continue;
    if (actualsFilter === "pending" && (stage !== "completed" || item.actualJob || (!item.input.recipe.length && !item.unquoted?.some(e=>!e.undoneAt)))) continue;
    if (actualsFilter === "recorded" && !item.actualJob) continue;
    groups[stage].push(item);
  }
  list.replaceChildren(...Object.entries(quoteStageLabels).flatMap(([stage, label]) => {
    if (!groups[stage].length) return [];
    const section = element("section", null, "saved-quote-group");
    const heading = element("h3", label);
    heading.id = `saved-quotes-${stage}`;
    section.setAttribute("aria-labelledby", heading.id);
    section.append(heading, ...groups[stage].map(item => savedQuoteRow(item, stage)));
    return [section];
  }));
  if (!list.childElementCount) list.append(element("p", workspace.quotes.length ? "No matching quotes or jobs." : "No saved quotes yet.", "hint"));
  const feedback = byId("payment-filter-feedback");
  const confirmed = lastPaymentConfirmation;
  feedback.hidden = !confirmed || Boolean(list.querySelector('.payment-confirmation'));
  feedback.textContent = feedback.hidden ? "" : confirmed.product + " · " + confirmed.message;
}

for (const id of ["saved-quote-search", "saved-quote-stage", "saved-quote-payment", "saved-quote-actuals"]) {
  byId(id).addEventListener("input", renderSavedQuotes);
}

function closeQuoteMenu(menu, restoreFocus = false) {
  const returnFocus = restoreFocus || menu.querySelector(".actions").contains(document.activeElement);
  menu.open = false;
  if (returnFocus) menu.querySelector("summary").focus();
}

document.addEventListener("click", event => {
  for (const menu of document.querySelectorAll(".quote-more[open]")) {
    if (!menu.contains(event.target)) closeQuoteMenu(menu);
  }
});

function savedQuoteRow(item, stage, detail=false) {
  const quote = calculateQuote(item.input);
  const activeRuns=item.unquoted?.filter(e=>!e.undoneAt).length;
  const hasCosts = quote.lines.length > 0 || !!activeRuns;
  const customer = () => previewCustomerQuote(item.input, "saved-view", item.savedAt, false, null, null, item);
  const review = () => openSavedQuote(item);
  const internal = () => previewCustomerQuote(item.input, "saved-view", item.savedAt, true, null, null, item);
  const payments = quotePayments(item);
  const orderTotal = orderPaymentTotal(item);
  const balance = paymentBalance(orderTotal, payments);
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
    if(!detail) actions.push(productionLink(item,"Production"));
    actions.push(action("Mark completed", () => moveSavedQuote(item.id, "completed")));
  } else {
    primary = stage==="cancelled" ? action("View customer quote",customer) : balance > 0 ? action("Record payment", () => requestQuotePayment(item))
      : hasCosts ? action(item.actualJob ? "View job costs" : "Record actuals", () => openQuoteUsage(item))
      : action("Open customer quote", customer);
  }
  primary.classList.add("quote-primary");
  const more = element("details", null, "quote-more");
  const options = element("div", null, "actions");
  options.append(action("View internal estimate", internal));
  const collection=jobPaymentsDue(item,quoteDate());
  const paymentActions = element("div", null, "quote-payment-actions");
  if (stage === "accepted" || stage === "completed") paymentActions.append(action("Schedule", () => editSchedule(item)));
  if (stage === "accepted" || stage === "completed") {
    if (stage === "accepted" && balance > 0) paymentActions.append(action("Record payment", () => requestQuotePayment(item)));
    if (stage === "completed" && balance > 0 && hasCosts) {
      paymentActions.append(action(item.actualJob ? "View job costs" : "Record actuals", () => openQuoteUsage(item)));
    }
    if (payments.length) paymentActions.append(action("View receipts", () => viewQuoteReceipts(item)));
  }
  if(stage==="accepted") options.append(action("Cancel job",()=>cancelAcceptedJob(item)));
  if(stage==="cancelled" && payments.length) paymentActions.append(action("View receipts",()=>viewQuoteReceipts(item)));
  if(stage==="completed" && reservesStock(item)){
    paymentActions.append(action("Release reservations",()=>closeReservations(item)));
  }
  if (stage !== "cancelled" && stage !== "draft" && balance > 0) {
    paymentActions.append(action("Preview payment request", () => openPaymentRequest(item)));
    if(collection.requested)paymentActions.append(action("Send reminder",()=>previewReminder(item)));
  }
  if (stage==="accepted" || stage==="completed") paymentActions.append(action("Add unquoted production",()=>openExtra(item.id)));
  if (canEditCompletedShipping(item)) {
    paymentActions.append(action(item.additionalShippingCents ? "Edit shipping charge" : "Add shipping to balance",
      () => openCompletedShipping(item)));
  }
  if (stage === "draft" || stage === "accepted" || (stage === "completed" && hasCosts)) {
    options.append(action("View customer quote", customer));
  }
  if (stage === "ready") options.append(action("Edit ready-to-send quote", () => openSavedQuote(item, true)),
    action("Mark accepted", () => moveSavedQuote(item.id, "accepted")));
  options.append(action(item.final ? "Create draft from quote" : "Edit draft", review));
  options.append(action("Duplicate as new quote", async () => {
    if (!confirmQuoteReplacement()) return;
    const copy = { id: crypto.randomUUID(), final: false, savedAt: new Date().toISOString(),
      input: defaults(profile(workspace),quoteDate(),{ ...reusableQuoteInput(item.input), customer:customerQuoteContent(item.input.customer) }) };
    await persist({ ...workspace, quotes: [...workspace.quotes, copy] }, "Quote duplicated.");
    openSavedQuote(copy, false, true);
  }));
  const linked=item.unquoted?.length||payments.length||workspace.transactions.some(t=>t.job===item.id);
  const remove = action(item.unquoted?.length?"Deletion unavailable · production recorded":linked?"Deletion unavailable · linked transactions":"Delete quote", () => requestQuoteDeletion(item));
  remove.disabled=!!linked;
  remove.classList.add("quote-delete-action");
  options.append(remove);
  const moreLabel = element("summary", "More");
  moreLabel.setAttribute("aria-label", `More actions for ${item.input.product}`);
  more.append(moreLabel, options);
  moreLabel.addEventListener("keydown", event => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (more.open) closeQuoteMenu(more, true);
    else {
      more.open = true;
      options.querySelector("button").focus();
    }
  });
  more.addEventListener("focusout",()=>queueMicrotask(()=>{
    if(more.open&&!more.contains(document.activeElement)) closeQuoteMenu(more);
  }));
  more.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !more.open) return;
    event.preventDefault();
    closeQuoteMenu(more, true);
  });
  more.addEventListener("click", event => {
    if (options.contains(event.target)) closeQuoteMenu(more, true);
  }, { capture: true });
  const row = record(item.input.product, "",
    [primary, more, ...actions, ...(paymentActions.childElementCount ? [paymentActions] : [])]);
  const identity = row.querySelector(".record-identity > div");
  const title = detail ? action("View detailed quote",internal) : jobLink(item,item.input.product);
  title.classList.add("saved-quote-title");
  const facts = element("dl", null, "saved-quote-facts");
  const date = item.input.customer?.issued || quoteDate(new Date(item.savedAt));
  const values = [["Customer", item.input.customer?.name || "—"], ["Quote date", date],
    [item.additionalShippingCents ? "Order total with added shipping" : "Quote total", formatMoney(orderTotal)]];
  if (item.final && stage!=="cancelled") values.push(["Balance due", formatMoney(balance)]);
  const late=collection.overdue;
  if(collection.requested){
    values.push([collection.deposit?"Deposit requested":"Payment requested",formatMoney(collection.requested)],["Due",collection.deadline]);
  }
  if(late) values.push(["Overdue", formatMoney(late)]);
  for (const [label, value] of values) {
    const fact = element("div");
    fact.append(element("dt", label), element("dd", value));
    facts.append(fact);
  }
  const destinations=packedDestinations(item,stage);
  const statuses = [quoteStageLabels[stage],
    collection.unsent?(collection.requested?"New balance to request":"Request not sent"):"",
    collection.requested&&(collection.last.reminder?"Reminder sent ":"Payment request sent ")+collection.last.sent,
    collection.requested&&(collection.followup?"Follow-up due ":"Follow up ")+collection.last.follow,
    collection.last?.type==="Deposit"&&!collection.requested&&stage==="accepted"&&"Deposit received", destinations.length?"Ready to ship · "+destinations.map(s=>s.label).join(", "):"", activeRuns && activeRuns+" unquoted "+(activeRuns===1?"run":"runs"), productionProgress(item), item.input.customer?.reference,
    stage==="cancelled" ? "Cancelled "+quoteDate(new Date(item.cancelledAt)) : item.final && balance > 0 ? (balance < orderTotal ? "Partially paid" : payments.length ? "Refunded" : "Unpaid") : item.final && orderTotal > 0 ? "Paid in full" : "",
    item.actualJob ? "Actuals recorded" : stage === "completed" && hasCosts ? "Actuals pending" : "",
    reservationStatus(item), item.stockRecordedAt ? "Stock usage recorded" : ""].filter(Boolean);
  identity.replaceChildren(title, facts, ...(statuses.length ? [element("p", statuses.join(" · "))] : []));
  if(item.requests?.length){
    const history=element("details",null,"request-history");
    history.append(element("summary","Payment request history ("+item.requests.length+")"));
    for(const event of [...item.requests].reverse()){
      history.append(element("p",[event.type+(event.reminder?" reminder":" request"),formatMoney(event.amount),
        "Sent "+event.sent,"Due "+event.due,"Follow-up "+event.follow,event.email||"No email recorded"].join(" · ")));
    }
    identity.append(history);
  }
  if(reservesStock(item)){
    for(const need of jobNeeds(item).filter(n=>n.availability!=="enough")){
      identity.append(element("p",reservationWarning(need),"loss"));
    }
  }
  if (lastPaymentConfirmation?.id === item.id) {
    identity.append(element("p", lastPaymentConfirmation.message, "payment-confirmation"));
  }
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
  byId("quote-receipts-list").replaceChildren(...payments.map((payment, index) => payment.refund ? element("p", "Refund · "+payment.date+" · "+formatMoney(-payment.cents)) :
    action(`${receiptLabel(payment, index)} · ${payment.date}`, () => {
      openReceipt(item, index);
      dialog.close();
    })));
  dialog.showModal();
}

function requestQuoteDeletion(item) {
  if(runningSteps(item).length) throw Error("Pause this job’s timers before deleting it.");
  const dialog = byId("delete-quote-dialog");
  dialog.dataset.quoteId = item.id;
  dialog.returnValue = "cancel";
  const quote = calculateQuote(item.input);
  const label = [item.input.product, item.input.customer?.reference,
    formatMoney(quote.customerTotalCents), new Date(item.savedAt).toLocaleDateString()].filter(Boolean).join(" · ");
  byId("delete-quote-description").textContent =
    `Permanently delete ${label} from Quotes and jobs? This cannot be undone. Existing stock movements are retained.${reservesStock(item)?" Any material reservations will be released.":""}`;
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
  previewCompletedShipping();
  dialog.showModal();
}

function previewCompletedShipping() {
  const item = workspace.quotes.find(quote => quote.id === byId("completed-shipping-dialog").dataset.quoteId);
  if (!item) return;
  const output = byId("completed-shipping-preview");
  try {
    const additionalShippingCents = hundredths(completedShippingForm.elements.namedItem("shipping"));
    const payments = quotePayments(item);
    const before = paymentBalance(orderPaymentTotal(item), payments);
    const after = paymentBalance(orderPaymentTotal({ ...item, additionalShippingCents }), payments);
    output.textContent = `Current balance ${formatMoney(before)} · Revised balance ${formatMoney(after)}`;
  } catch {
    output.textContent = "Enter a valid shipping amount to preview the balance.";
  }
}

completedShippingForm.addEventListener("input", previewCompletedShipping);
byId("cancel-completed-shipping").addEventListener("click", () => byId("completed-shipping-dialog").close());
completedShippingForm.addEventListener("submit", async event => {
  event.preventDefault();
  const dialog = byId("completed-shipping-dialog");
  const error = byId("completed-shipping-error");
  try {
    const item = workspace.quotes.find(quote => quote.id === dialog.dataset.quoteId);
    if (!item || !canEditCompletedShipping(item)) throw new Error("The shipping charge is already on a receipt and cannot be edited.");
    const additionalShippingCents = hundredths(completedShippingForm.elements.namedItem("shipping"));
    const updated = { ...item, additionalShippingCents };
    orderPaymentTotal(updated);
    await persist({ ...workspace, quotes: workspace.quotes.map(quote => quote.id === item.id ? updated : quote) }, "Shipping charge saved.");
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
  dialog.dataset.eventId=crypto.randomUUID();
  const date = quotePaymentForm.elements.namedItem("date");
  date.value = date.max = quoteDate();
  const total = orderPaymentTotal(item);
  const balance = paymentBalance(total, quotePayments(item));
  const amount = quotePaymentForm.elements.namedItem("amount");
  amount.max = (balance / 100).toFixed(2);
  byId("quote-payment-summary").textContent = `${item.input.product} · Balance due ${formatMoney(balance)}`;
  byId("quote-payment-error").hidden = true;
  previewQuotePayment();
  dialog.showModal();
}

function previewQuotePayment() {
  const amount = quotePaymentForm.elements.namedItem("amount");
  const output = byId("quote-payment-preview");
  try {
    const received = amount.value ? hundredths(amount) : 0;
    const remaining = hundredths({ value: amount.max }) - received;
    output.textContent = remaining < 0 ? "Payment exceeds the balance due."
      : `Payment received ${formatMoney(received)} · Remaining after payment ${formatMoney(remaining)}`;
  } catch {
    output.textContent = "Enter a valid payment amount.";
  }
}

quotePaymentForm.addEventListener("input", previewQuotePayment);
byId("use-full-payment-balance").addEventListener("click", () => {
  const amount = quotePaymentForm.elements.namedItem("amount");
  amount.value = amount.max;
  previewQuotePayment();
  amount.focus();
});
byId("cancel-quote-payment").addEventListener("click", () => byId("quote-payment-dialog").close());
quotePaymentForm.addEventListener("submit", async event => {
  event.preventDefault();
  const dialog = byId("quote-payment-dialog");
  const error = byId("quote-payment-error");
  try {
    const item = workspace.quotes.find(quote => quote.id === dialog.dataset.quoteId);
    if (!item || !["accepted", "completed"].includes(quoteWorkflowStage(item))) {
      throw new Error("Choose an accepted or completed quote.");
    }
    const fields = new FormData(quotePaymentForm);
    const payment = { id: dialog.dataset.eventId, book: {files:[], review:false}, date: fields.get("date"), method: fields.get("method").trim(),
      reference: fields.get("reference").trim(), cents: hundredths(quotePaymentForm.elements.namedItem("amount")),
      ...(item.additionalShippingCents ? { additionalShippingCents: item.additionalShippingCents } : {}) };
    const payments = [...quotePayments(item), payment];
    validateQuotePayments(item.input, payments, item.additionalShippingCents);
    const updated = { ...item, payments };
    delete updated.payment;
    const remaining = paymentBalance(orderPaymentTotal(updated), payments);
    let message = "Recorded " + formatMoney(payment.cents) + " payment. " + formatMoney(remaining) + " remaining.";
    const previousConfirmation = lastPaymentConfirmation;
    lastPaymentConfirmation = { id: item.id, product: item.input.product, message };
    try {
      await persist({ ...workspace, quotes: workspace.quotes.map(quote => quote.id === item.id ? updated : quote) });
    } catch (error) {
      lastPaymentConfirmation = previousConfirmation;
      throw error;
    }
    const committed=workspace.quotes.find(q=>q.id===item.id);
    message="Recorded "+formatMoney(payment.cents)+" payment. "+formatMoney(paymentBalance(orderPaymentTotal(committed),quotePayments(committed)))+" remaining.";
    lastPaymentConfirmation.message=message;
    renderSavedQuotes();
    dialog.close();
    const row = byId("saved-quotes").querySelector('[data-quote-id="' + CSS.escape(item.id) + '"]');
    (row?.querySelector(".saved-quote-title") ?? byId("saved-quotes-heading")).focus();
    byId("payment-announcement").textContent = item.input.product + " · " + message;
  } catch (issue) {
    error.hidden = false;
    error.textContent = issue.message;
  }
});

byId("delete-quote-dialog").addEventListener("close", safely(async event => {
  const dialog = event.currentTarget;
  const id = dialog.dataset.quoteId;
  delete dialog.dataset.quoteId;
  if (dialog.returnValue !== "delete") return;
  const item = workspace.quotes.find(quote => quote.id === id);
  if (!item) return;
  if (item.unquoted?.length) throw Error("This job has production history and cannot be deleted.");
  if (quotePayments(item).length || workspace.transactions.some(row=>row.job===id)) throw Error("This job has bookkeeping history and cannot be deleted.");
  await persist({ ...workspace, quotes: workspace.quotes.filter(quote => quote.id !== id) }, `Quote deleted for ${item.input.product}.`);
  if (openQuote === id) newQuote();
  byId("saved-quotes-heading").focus();
}));

function reservationStatus(item) {
  if(!reservesStock(item)) return item.reservationsReleasedAt && !item.actualJob?"Reservations released":"";
  const needs=jobNeeds(item);
  if(!needs.length) return item.reservationOverrides?.length?"No materials held":"";
  const issues=needs.filter(n=>n.availability!=="enough").length;
  return (item.pendingStock?"Materials held until actuals":"Materials reserved")+
    (issues?" · "+issues+" to check":"");
}

async function moveSavedQuote(id, next) {
  const item = workspace.quotes.find(quote => quote.id === id);
  if (!item) throw new Error("This quote is no longer in Quotes and jobs.");
  if(next==="completed"){
    if(runningSteps(item).length) throw Error("Pause all timers on this job before marking it completed.");
    if(item.production?.startedAt!=null && item.production.steps.some(s=>!s.done) &&
      !window.confirm("Some checklist steps are unfinished. Complete this job and keep its time log as recorded?")) return;
  }
  const updated = advanceQuoteWorkflow(item, next);
  if(next==="accepted"){
    const labels=item.input.items?item.input.items.flatMap(part=>{
      const checks=workspace.products.find(p=>p.id===part.recipeId)?.checklist??[];
      return [part.product+" · Final check",...checks.map(c=>part.product+" · "+c)].map(s=>s.slice(0,160));
    }):savedRecipeFor(item)?.checklist??[];
    updated.production={steps:productionSteps(item,labels)};
  }
  if(next==="completed" && jobNeeds(item).length) updated.pendingStock=true;
  await persist({ ...workspace, quotes: workspace.quotes.map(quote => quote.id === id ? updated : quote) },
    [next === "sent" ? "Quote marked sent." : next === "accepted" ? "Quote marked accepted." : "Job marked completed.",reservationStatus(updated)].filter(Boolean).join(" "));
  byId("saved-quotes").querySelector(`[data-quote-id="${CSS.escape(id)}"] .quote-primary`)?.focus();
}

function reservationWarning(need){
  if(!need.item || !need.matchingUnit || need.position.unknown) return need.label+" · check material and unit";
  const all=stockPosition(need.item,reservations());
  const jobs=all.holds.length;
  return need.label+" · "+(jobs>1?"Shared shortage across "+jobs+" jobs":"Shortage")+
    " · "+all.shortage+" "+need.unit+" above confirmed stock";
}

function checkSavedQuoteMaterials(item, quote) {
  const dialog=byId("quote-materials-dialog");
  const list=byId("quote-materials-list");
  const error=byId("reservation-error");
  const original=quoteMaterialNeeds(quote.lines,workspace.materials,reservations(),item.id);
  const current=jobNeeds(item);
  const fields=[];
  error.textContent="";
  byId("quote-materials-product").textContent=item.input.product;
  list.replaceChildren();
  for(const need of original){
    const box=element("section");
    list.append(box);
    const hold=current.find(row=>row.id===need.id);
    if(!need.matchingUnit || (hold && !hold.matchingUnit) || original.filter(row=>row.id===need.id).length>1){
      box.append(materialNeedRow(hold??need));
      if(!hold || !need.item || original.filter(row=>row.id===need.id).length>1) continue;
      const label=element("label","Release this incompatible hold");
      const field=element("input");
      field.type="checkbox";
      label.className="check-label";
      label.prepend(field);
      box.append(label);
      fields.push({field,need,releaseOnly:true});
      continue;
    }
    const label=element("label",need.label+" · reserve ("+need.unit+")");
    const field=element("input");
    const initial=hold?.required??"0";
    Object.assign(field,{type:"number",min:"0",step:"any",required:true,value:initial});
    fields.push({field,need,initial});
    label.append(field);
    const detail=element("p",null,"hint");
    box.append(label,element("p","Quoted "+need.required+" · On hand "+
      quantityRange(need.item.stock,need.item.stockUpper,need.item.stockPlus)+" "+need.unit,"hint"),detail);
    const preview=()=>{
      try{
        const proposed={...item,reservationOverrides:[{id:need.id,unit:need.unit,amount:field.value}]};
        const next=reservationNeeds(proposed,workspace.materials,reservations()).find(n=>n.id===need.id);
        detail.textContent=next?materialNeedDetail(next):"No stock held";
        detail.classList.toggle("loss",Boolean(next && next.availability!=="enough"));
      }catch{detail.textContent="Enter a nonnegative quantity with up to nine decimal places."}
    };
    field.oninput=preview;
    preview();
    for(const other of need.position.holds){
      box.append(element("p",[other.job.input.product,other.job.input.customer?.name,other.job.input.customer?.reference,
        "holds "+other.amount+" "+other.unit].filter(Boolean).join(" · "),"hint"));
    }
  }
  if(!original.length) list.append(element("p","This quote has no materials linked to the library.","hint"));
  const save=byId("save-reservations");
  const restore=byId("restore-reservations");
  save.hidden=restore.hidden=!fields.length;
  restore.onclick=()=>{
    for(const {field,need,releaseOnly} of fields){
      if(releaseOnly) field.checked=false;
      else {field.value=need.required;field.oninput()}
    }
  };
  save.onclick=async()=>{
    if(!dialog.querySelector("form").reportValidity()) return;
    save.disabled=true;
    try{
      if(!workspace.quotes.includes(item)) throw Error("This job changed. Close and reopen its materials.");
      const overrides=new Map((item.reservationOverrides??[]).map(edit=>[edit.id,edit]));
      for(const {field,need,initial,releaseOnly} of fields){
        if(releaseOnly){
          if(field.checked) overrides.set(need.id,{id:need.id,label:need.label,unit:need.unit,amount:"0"});
          continue;
        }
        if(field.value===initial) continue;
        if(field.value===need.required) overrides.delete(need.id);
        else overrides.set(need.id,{id:need.id,label:need.label,unit:need.unit,amount:field.value});
      }
      const updated={...item,reservationOverrides:[...overrides.values()]};
      reservationNeeds(updated,workspace.materials);
      await persist({...workspace,quotes:workspace.quotes.map(job=>job===item?updated:job)},"Reservations updated. Stock on hand is unchanged.");
      dialog.close();
    }catch(issue){error.textContent=issue.message}
    finally{save.disabled=false}
  };
  dialog.querySelector("form").onkeydown=event=>{
    if(event.key==="Enter" && event.target.type==="number"){event.preventDefault();save.click()}
  };
  dialog.showModal();
}

async function cancelAcceptedJob(item){
  if(runningSteps(item).length) throw Error("Pause this job’s timers before cancelling it.");
  if(!workspace.quotes.includes(item)) throw Error("Reopen the latest job before cancelling.");
  const message="Cancel "+item.input.product+" and release its reservations? Stock on hand will not change. "+
    (quotePayments(item).length?"Payments and receipts will be kept. No refund is issued. ":"")+
    "The job will remain in Cancelled.";
  if(!window.confirm(message)) return;
  const updated=advanceQuoteWorkflow(item,"cancelled");
  await persist({...workspace,quotes:workspace.quotes.map(job=>job===item?updated:job)},"Job cancelled. Reservations released.");
}

async function closeReservations(item){
  if(!workspace.quotes.includes(item) || !item.pendingStock) throw Error("Reopen the latest job.");
  if(!window.confirm("Release all remaining holds for "+item.input.product+" without deducting stock? You can still record actual usage later.")) return;
  const updated={...item,pendingStock:false,reservationsReleasedAt:new Date().toISOString()};
  await persist({...workspace,quotes:workspace.quotes.map(job=>job===item?updated:job)},"Reservations released. Stock on hand is unchanged.");
}

async function saveQuote(final) {
  const input = readQuote();
  const quote = calculateEditorQuote(input);
  if (input.depositTerms) {
    try { depositSplit(quote.customerTotalCents, input.depositTerms); }
    catch (error) { throw markQuoteField(byId("quote-deposit-" + input.depositTerms.kind), error.message); }
  }
  validateEditorCustomer(input.customer);
  const existingIndex = workspace.quotes.findIndex(item => item.id === openQuote);
  const existing = workspace.quotes[existingIndex];
  const stage = existing ? quoteWorkflowStage(existing) : null;
  if (openQuote && stage !== "draft" && stage !== "ready") {
    throw new Error("This quote is no longer editable in place. Open it as a new draft to make changes.");
  }
  if (final || stage === "ready") {
    const product = byId("product");
    if (!product.value.trim()) {
      quoteProductRequired = true;
      throw markQuoteField(product, "Enter a product name for the customer quote.");
    }
    if (quote.customerTotalCents === 0 && !window.confirm("The customer total is "+formatMoney(0)+". Save this customer quote?")) return;
  }
  const id = existing?.id ?? crypto.randomUUID();
  const item = { ...existing, id, savedAt: new Date().toISOString(), input, final: final || stage === "ready" };
  if(item.final) item.business=identity(existing,profile(workspace));
  const quotes = [...workspace.quotes];
  if (existingIndex < 0) quotes.push(item);
  else quotes[existingIndex] = item;
  await persist({ ...workspace, quotes });
  savedEditorState = JSON.stringify(input);
  if (final) {
    newQuote();
    showView("saved-view");
    notify("Quote finalized and ready to send.");
    byId("saved-quotes-heading").focus();
  } else openQuote = id;
  return stage;
}

const quoteUsageForm = byId("quote-usage-form");
let quoteUsageId = null;

function openQuoteUsage(item, correcting = false) {
  quoteUsageId = item.id;
  renderExtras(item);
  const quote = calculateQuote(item.input);
  const recorded = Boolean(item.actualJob) && !correcting;
  const needs = quoteMaterialNeeds(quote.lines,workspace.materials,reservations(),item.id);
  const tracked = quote.lines.some(line => line.material?.id);
  const logged=trackedMinutes(item);
  const selectors=byId("actual-selections");
  selectors.replaceChildren();
  selectors.records=[];
  for(const row of item.input.recipe.filter(r=>r.slot)){
    const saved=item.actualJob?.selections?.[row.id];
    const current=structuredClone({...row,...saved});
    const part=item.input.items?.find(p=>p.id===row.orderItemId);
    selectors.records.push(current);
    selectors.append(element("strong","Actual material · "+row.label),
      materialPicker(current,()=>part?.quantity??item.input.quantity,updateJobActuals,{locked:recorded||!!item.stockRecordedAt,quoted:row}));
  }
  if(selectors.records.length)selectors.append(element("p","Enter the total used across all colors below. It is divided by item count. The original quote stays unchanged.","hint"));
  const lines = byId("quote-usage-lines");
  lines.replaceChildren(...quote.lines.map(line => {
    const isTime = ["labor", "ownerLabor", "machine"].includes(line.category);
    const unit = isTime ? "minutes" : line.material?.unit ?? "units";
    const name = line.label || line.category;
    const unitSuffix = " (" + unit + ")";
    const variantSuffix = " · " + unit + ")";
    const label = name.endsWith(unitSuffix) ? name.slice(0, -unitSuffix.length) + " · " + unit
      : name.endsWith(variantSuffix) ? name.slice(0, -variantSuffix.length) + ") · " + unit
      : name + " · " + unit;
    const row = element("tr");
    const heading = element("th", label);
    heading.scope = "row";
    if(logged.has(line.id)) heading.append(element("small","Logged "+logged.get(line.id)+" min","hint"));
    const amount = element("input");
    Object.assign(amount, { type: "number", min: "0", step: "any", required: true,
      value: item.actualJob?.amounts[line.id] ?? logged.get(line.id) ?? line.totalUsage, readOnly: recorded });
    amount.setAttribute("aria-label", "Actual amount for " + label);
    amount.dataset.lineId = line.id;
    const cell = element("td");
    cell.append(amount);
    row.append(heading, element("td", displayActualQuantity(line.totalUsage)), cell, element("td", "", "actual-difference"));
    return row;
  }));
  for(const [id,key] of [["actual-shipping","shippingCents"],["actual-fees","feeCents"]]){
    const field=byId(id);
    field.readOnly=recorded;
    const value=item.actualJob?.[key];
    field.value=value==null?"":(value/100).toFixed(2);
    field.placeholder="Automatic";
  }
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
    ? "Actual quantities use the original quote rates. Correcting actuals does not change stock already deducted. Use Correct stock count in the Material library if inventory needs an adjustment."
    : "Enter totals for the whole job. Change what you used or how long you worked. Costs use the original quote’s rates.";
  if(selectors.records.length)byId("job-actual-instructions").textContent=recorded?
    "Saved rates are preserved. Correcting actual quantities does not change stock already deducted.":
    "Quoted materials keep their original rates. New substitutions use current library rates. Review the stock preview before saving.";
  if(logged.size && !item.actualJob) byId("job-actual-instructions").textContent+=" Logged minutes replace quoted time on matching rows. Review all other estimates before saving.";
  byId("cancel-quote-usage").textContent = recorded ? "Close" : "Cancel";
  byId("save-job-actuals").hidden = recorded;
  byId("edit-job-actuals").hidden = !recorded;
  clearRecipePreview();
  const product=savedRecipeFor(item);
  byId("use-actual-recipe").hidden=!recorded || !product ||
    !applyActualsToRecipe(productInput(product,item.input.variantId),item.input,item.actualJob.amounts).changed;
  byId("quote-usage-error").hidden = true;
  updateJobActuals();
  const dialog = byId("quote-usage-dialog");
  if (!dialog.open) dialog.showModal();
}

function savedRecipeFor(item) {
  if(item.input.items) return null;
  if(item.input.recipeId){
    const product=workspace.products.find(p=>p.id===item.input.recipeId);
    if(item.input.variantId && !product?.variants?.some(v=>v.id===item.input.variantId)) return null;
    return product;
  }
  const matches=workspace.products.filter(product=>product.input.product.toLowerCase()===item.input.product.toLowerCase());
  return matches.length===1?matches[0]:null;
}

function actualSelections(){
  return Object.fromEntries(byId("actual-selections").records.map(row=>[row.id,pickSnapshot(row)]));
}

function jobActualAmounts() {
  return Object.fromEntries(Array.from(quoteUsageForm.querySelectorAll("[data-line-id]"), input =>
    [input.dataset.lineId, normalizeDecimal(input.value)]));
}

function actualSellingCosts() {
  const read=id=>byId(id).value===""?null:hundredths(byId(id));
  return {shippingCents:read("actual-shipping"), feeCents:read("actual-fees")};
}

function updateJobActuals() {
  const item = workspace.quotes.find(quote => quote.id === quoteUsageId);
  const totals = byId("job-actual-totals");
  if (!item) return;
  const stockPreview = byId("job-stock-preview");
  stockPreview.replaceChildren();
  for (const cell of quoteUsageForm.querySelectorAll(".actual-difference")) cell.textContent = "—";
  try {
    const result=jobEconomics(item,{amounts:jobActualAmounts(),selections:actualSelections(),...actualSellingCosts()});
    const {estimated,actual}=result;
    const fields = quoteUsageForm.querySelectorAll("[data-line-id]");
    estimated.lines.forEach((line, index) => {
      const field = fields[index];
      if(line.slot){
        const heading=field.closest("tr").querySelector("th");
        const selected=materialParts([actual.lines[index]]).map(p=>p.material.name).join(" + ");
        heading.textContent=selected+" · "+line.material.unit;
        heading.append(element("small","Quoted · "+materialParts([line]).map(p=>p.material.name).join(" + "),"hint"));
      }
      field.closest("tr").querySelector(".actual-difference").textContent =
        displayActualQuantity(field.valueAsNumber - Number(line.totalUsage));
    });
    const comparison=costComparison(result).map(({label,quoted,used,delta,unit})=>{
      const time=unit==="minutes";
      const format=time?value=>displayActualQuantity(value)+" min":formatMoney;
      return [label,format(quoted),format(used),time?signedMinutes(delta):signedMoney(delta)];
    });
    byId("job-comparison").replaceChildren(element("h3","Cost and time review"),
      insightTable("Cost and time review",["Measure","Quoted","Actual","Difference"],comparison),
      element("p","Seller shipping · "+result.shippingSource+" · Selling fees · "+result.feeSource+". Labor includes owner time.","hint"));
    if(item.input.items) byId("job-comparison").append(orderBreakdown(item.input,result.actual,result.profit,result.revenue));
    const values=[["Order value less sales tax",result.revenue]];
    if(result.hourly!=null) values.push(["Owner earnings per hour",result.hourly]);
    if (reservesStock(item)) {
      const deduct=quoteUsageForm.elements.namedItem("deduct-stock").checked;
      stockPreview.append(element("p",deduct?
        "Saving releases this job’s reservation and deducts only the actual quantities.":
        "Saving releases this job’s reservation without changing stock on hand.",deduct?"hint":"loss"));
    }
    if (!item.stockRecordedAt && quoteUsageForm.elements.namedItem("deduct-stock").checked) {
      const uses = actualStockUses(actual);
      if (uses.length) {
        try {
          const projected = applyQuoteUsage(workspace.materials, uses, item.input.product);
          const list = element("ul");
          list.append(...uses.map(use => {
            const next = projected.find(material => material.id === use.id);
            const position=stockPosition(next,reservations(),item.id);
            const short=position.shortage!=="0";
            return element("li", next.name + " · deduct " + displayActualQuantity(use.amount) + " " + canonicalStockUnit(use.unit) +
              " · remaining " + quantityRange(next.stock, next.stockUpper, next.stockPlus) +
              " · available "+availableLabel(next,position)+(short?" · short by "+position.shortage+" for other jobs":""),short?"loss":"");
          }));
          stockPreview.append(element("p", "Projected stock after saving", "hint"), list);
        } catch (error) { stockPreview.append(element("p", error.message, "loss")); }
      }
    }
    totals.replaceChildren(...values.map(([label, cents]) => {
      const row = element("div");
      row.append(element("dt", label), element("dd", formatMoney(cents)));
      return row;
    }));
  } catch(issue) {
    byId("job-comparison").replaceChildren();
    stockPreview.append(element("p",issue.message,"loss"));
    totals.replaceChildren();
  }
}

function displayActualQuantity(value) {
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: 6 });
}

function actualStockUses(actual) {
  return quoteMaterialNeeds(actual.lines.filter(l=>!l.extraId), workspace.materials).map(need => {
    if (need.movementQuantity==="0") throw Error(need.label+" usage is too small to deduct. Use a smaller inventory unit.");
    return {id:need.id,unit:need.unit,amount:need.movementQuantity};
  });
}

byId("edit-job-actuals").addEventListener("click", () => {
  const item = workspace.quotes.find(quote => quote.id === quoteUsageId);
  if (item) openQuoteUsage(item, true);
});
byId("cancel-quote-usage").addEventListener("click", () => byId("quote-usage-dialog").close());
quoteUsageForm.addEventListener("input", updateJobActuals);
quoteUsageForm.addEventListener("submit", async event => {
  event.preventDefault();
  const error = byId("quote-usage-error");
  try {
    const item = workspace.quotes.find(quote => quote.id === quoteUsageId);
    if (!item || quoteWorkflowStage(item) !== "completed") {
      throw new Error("Actuals can only be recorded for a completed job.");
    }
    const amounts = jobActualAmounts();
    const selections=actualSelections();
    const { actual } = calculateActualJob(item.input, amounts, selections);
    const now = new Date().toISOString();
    const deduct = !item.stockRecordedAt && quoteUsageForm.elements.namedItem("deduct-stock").checked;
    const uses = deduct ? actualStockUses(actual) : [];
    if(deduct && uses.some(use=>!workspace.materials.some(m=>m.id===use.id && canonicalStockUnit(m.unit)===canonicalStockUnit(use.unit))))
      throw Error("A linked material is missing or its unit is incompatible. Review the library before deducting stock.");
    const note = `${item.input.product}${item.input.customer?.reference ? " · " + item.input.customer.reference : ""}`;
    const materials = uses.length ? applyQuoteUsage(workspace.materials, uses, note, now) : workspace.materials;
    const updated = { ...item, pendingStock:false, actualJob: { recordedAt: item.actualJob?.recordedAt ?? now, amounts, selections, ...actualSellingCosts() },
      ...(uses.length ? { stockRecordedAt: now } : {}) };
    const quotes = workspace.quotes.map(quote => quote.id === item.id ? updated : quote);
    await persist({ ...workspace, materials, quotes }, `Job actuals saved for ${item.input.product}.`);
    openQuoteUsage(updated);
  } catch (issue) {
    error.hidden = false;
    error.textContent = issue.message;
  }
});

let recipePreview=null;
function clearRecipePreview(){
  recipePreview=null;
  byId("recipe-preview").hidden=true;
  byId("recipe-changes").replaceChildren();
}

byId("cancel-recipe-changes").onclick=()=>{
  clearRecipePreview();
  byId("use-actual-recipe").focus();
};
byId("quote-usage-dialog").addEventListener("close",clearRecipePreview);
byId("use-actual-recipe").onclick=()=>{
  const job=workspace.quotes.find(q=>q.id===quoteUsageId);
  const product=job && savedRecipeFor(job);
  if(!job?.actualJob || !product) return;
  const template=productInput(product,job.input.variantId);
  const {recipe,changed}=applyActualsToRecipe(template,job.input,job.actualJob.amounts);
  if(!changed) return;
  const scopes={order:"Per order",batch:"Per batch",sellableUnit:"Per item",startedUnit:"Per piece started"};
  const rows=[];
  for(const [index,line] of recipe.entries()){
    const old=template.recipe[index];
    if(line===old) continue;
    const unit=line.material?.unit || (["machine","labor","ownerLabor"].includes(line.category)?"min":"units");
    rows.push([line.label||line.category,scopes[line.scope]||line.scope,old.usage+" "+unit,line.usage+" "+unit]);
  }
  recipePreview={job,product,recipe};
  const panel=byId("recipe-preview");
  byId("recipe-preview-heading").textContent="Recipe changes · "+template.product;
  const changes=byId("recipe-changes");
  changes.replaceChildren(element("p","Job totals are converted to the recipe’s units. Only these rows will change for future quotes. Rates and saved jobs stay unchanged.","hint"),
    insightTable("Proposed recipe quantities",["Cost item","Basis","Current","Proposed"],rows));
  if(recipe.some((line,i)=>template.recipe[i].cutArea && !line.cutArea)){
    changes.append(element("p","Updated cut areas will use a fixed amount instead of the saved dimensions.","loss"));
  }
  panel.hidden=false;
  byId("recipe-preview-heading").focus();
  panel.scrollIntoView({block:"nearest"});
};
byId("apply-recipe-changes").onclick=async event=>{
  if(!recipePreview) return;
  const {job,product,recipe}=recipePreview;
  const button=event.currentTarget;
  const error=byId("quote-usage-error");
  button.disabled=true;
  try{
    if(job.id!==quoteUsageId || !workspace.quotes.includes(job) || !workspace.products.includes(product))
      throw Error("The job or recipe changed. Reopen job costs and preview the changes again.");
    const products=workspace.products.map(p=>p===product?updateProductUsage(product,job.input.variantId,recipe):p);
    await persist({...workspace,products},"Recipe updated for future quotes.");
    openQuoteUsage(workspace.quotes.find(q=>q.id===job.id));
    byId("job-actual-instructions").textContent="Recipe updated for future quotes. The original quote and recorded actuals are unchanged.";
    byId("cancel-quote-usage").focus();
  }catch(issue){
    error.hidden=false;
    error.textContent=issue.message;
  }finally{button.disabled=false}
};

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

function renderQuoteCustomerPicker() {
  const picker = byId("quote-customer-picker");
  const query = byId("quote-customer-search").value.trim().toLowerCase();
  const selected = picker.value;
  choices(picker, "Enter customer manually", [...workspace.customers]
    .filter(customer => customer.id === selected || [customer.name, customer.email, customer.phone].some(value => value.toLowerCase().includes(query)))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(customer => [[customer.name, customer.email].filter(Boolean).join(" · "), customer.id]));
}
byId("quote-customer-search").addEventListener("input", renderQuoteCustomerPicker);

function optedInCustomers() {
  return workspace.customers.filter(customer => customer.email && customer.marketingOptInAt);
}

function renderCustomers() {
  const eligible = optedInCustomers().length;
  byId("marketing-eligible").textContent = eligible + (eligible === 1 ? " eligible contact" : " eligible contacts");
  byId("export-marketing-customers").disabled = !eligible;
  renderQuoteCustomerPicker();
  const customers = [...workspace.customers].sort((a, b) => a.name.localeCompare(b.name));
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
        if (!confirmQuoteReplacement()) return;
        newQuote();
        applyCustomerToQuote(customer);
        showView("quote-view");
        byId("product").focus();
      }),
      action("Edit customer", () => editCustomer(customer)),
    ]);
    row.querySelector(".actions button").classList.add("primary-action");
    if (quotes.length) {
      const history = element("details", null, "customer-history");
      history.append(element("summary", "Quotes and receipts"), ...quotes.map(item => {
        const status = quoteStageLabels[quoteWorkflowStage(item)];
        const actions = [jobLink(item,"View job"),action(item.final ? "Customer quote" : "Review draft", () =>
          item.final ? previewCustomerQuote(item.input, "customers-view", item.savedAt, false, null, null, item) : openSavedQuote(item)),
        action("Repeat order", () => repeatCustomerQuote(item, customer))];
        quotePayments(item).forEach((payment, index) => !payment.refund && actions.push(action(receiptLabel(payment, index), () =>
          openReceipt(item, index, "customers-view"))));
        return record(item.input.product, [status, formatMoney(orderPaymentTotal(item)),
          item.input.customer?.issued || quoteDate(new Date(item.savedAt))].join(" · "), actions);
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
  if (!confirmQuoteReplacement()) return;
  const input = reusableQuoteInput(item.input);
  loadQuote(defaults(profile(workspace),quoteDate(),useCurrentRates({ ...input, customer: { ...customerQuoteContent(input.customer),
    id: customer.id, name: customer.name, email: customer.email, phone: customer.phone, issued: quoteDate() } })));
  savedEditorState = "";
  showView("quote-view");
  byId("quantity").focus();
}

function editCustomer(customer) {
  customerForm.hidden = false;
  byId("customer-save-status").textContent = "";
  editingCustomer = customer.id;
  for (const key of ["name", "email", "phone"]) customerForm.elements.namedItem(key).value = customer[key];
  customerForm.elements.namedItem("marketing").checked = Boolean(customer.marketingOptInAt);
  byId("save-customer").textContent = "Save customer";
  byId("cancel-customer").hidden = false;
  previewDuplicateCustomer();
  customerForm.elements.namedItem("name").focus();
}

function resetCustomerForm() {
  editingCustomer = null;
  customerForm.reset();
  customerForm.hidden = true;
  previewDuplicateCustomer();
  byId("save-customer").textContent = "Add customer";
  byId("cancel-customer").hidden = true;
}

function previewDuplicateCustomer() {
  const email = customerForm.elements.namedItem("email");
  const key = customerEmailKey(email.value);
  const existing = key && workspace.customers.find(item => item.id !== editingCustomer && customerEmailKey(item.email) === key);
  byId("customer-email-feedback").textContent = existing ? "This email belongs to " + existing.name + ". Edit that customer to update their details." : "";
  email.setCustomValidity(existing ? "This email is already in Customers." : "");
  if (existing) email.setAttribute("aria-invalid", "true");
  else email.removeAttribute("aria-invalid");
}

byId("open-customer-form").addEventListener("click", () => {
  resetCustomerForm();
  byId("customer-save-status").textContent = "";
  customerForm.hidden = false;
  customerForm.elements.namedItem("name").focus();
});

customerForm.addEventListener("submit", safely(async event => {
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
  await persist({ ...workspace, customers: [...workspace.customers.filter(item => item.id !== customer.id), customer] });
  resetCustomerForm();
  byId("customer-save-status").textContent = customer.name + " saved.";
  byId("open-customer-form").focus();
}));
byId("cancel-customer").addEventListener("click", () => {
  resetCustomerForm();
  byId("open-customer-form").focus();
});
customerForm.elements.namedItem("email").addEventListener("input", () => {
  previewDuplicateCustomer();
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
  else update();
});
byId("save-quote-customer").addEventListener("click", safely(async () => {
  const picker = byId("quote-customer-picker");
  const name = byId("quote-customer").value.trim();
  if (picker.value || !name) return;
  const email = byId("quote-email").value.trim();
  const existing = matchingCustomerByEmail(email);
  const customer = existing ?? { id: crypto.randomUUID(), name, email, phone: byId("quote-phone").value.trim() };
  if (!existing) {
    validateCustomerRecord(customer);
    await persist({ ...workspace, customers: [...workspace.customers, customer] });
  }
  byId("quote-customer-search").value = "";
  renderQuoteCustomerPicker();
  picker.value = customer.id;
  update();
  if (existing) byId("quote-customer-link-status").textContent = "Linked to an existing customer.";
  picker.focus();
}));
byId("export-marketing-customers").addEventListener("click", safely(() => {
  const optedIn = optedInCustomers();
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
  return balanceAfter(total,payments);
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
        !Number.isSafeInteger(payment.cents) || (payment.refund ? payment.cents >= 0 : payment.cents <= 0)) {
      throw new Error("Enter a valid payment date and an amount greater than zero.");
    }
    const shipping = payment.additionalShippingCents ?? 0;
    validateQuotePhoto(payment.photo);
    validateExtraPhotos(payment.extraPhotos,input);
    if (!Number.isSafeInteger(shipping) || shipping < appliedShipping || shipping > additionalShippingCents) {
      throw new Error("Invalid shipping amount in payment history.");
    }
    balance += shipping - appliedShipping;
    appliedShipping = shipping;
    balance -= payment.cents;
    if (balance > calculateQuote(input).customerTotalCents + appliedShipping) throw Error("Refund exceeds payments received.");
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
  previewCustomerQuote(input, returnView, item.savedAt, false, receipt, null, item);
  receiptPhotoTarget = { id: item.id, index };
}

function setReceiptPhoto(image, photo, title) {
  byId("customer-product-photo").hidden = !photo;
  if (photo) image.src = photo;
  else image.removeAttribute("src");
  image.alt = photo ? title : "";
}

function showProductPhoto(index,photo){
  const rows=byId("customer-quote-items").rows;
  const cell=rows[index].cells[0];
  if(rows.length===1){
    setReceiptPhoto(byId("customer-product-image"),photo,cell.firstChild.textContent);
    return;
  }
  cell.querySelector(".item-photo")?.remove();
  if(photo){
    const image=element("img",null,"item-photo");
    image.src=photo;
    image.alt=cell.firstChild.textContent;
    cell.prepend(image);
  }
}

function selectPhotoItem(){
  const index=byId("photo-item").selectedIndex;
  const rows=byId("customer-quote-items").rows;
  byId("remove-receipt-photo").hidden=rows.length===1?byId("customer-product-photo").hidden:!rows[index].querySelector(".item-photo");
  byId("receipt-photo-status").textContent="";
}
byId("photo-item").onchange=selectPhotoItem;

function applyPhotoSize(size){
  const select=byId("photo-size");
  select.value=String(size??100);
  if(!select.value)select.value="100";
  const products=document.querySelector(".document-products");
  products.style.setProperty("--photo-scale",Number(select.value)/100);
  byId("photo-size-label").hidden=byId("receipt-photo-control").hidden||!products.querySelector("img[src]");
}

byId("photo-size").onchange=async event=>{
  const select=event.target,target=receiptPhotoTarget;
  if(!target)return;
  const previous=Number(document.querySelector(".document-products").style.getPropertyValue("--photo-scale"))*100;
  select.disabled=true;
  try{
    await savePaymentDocumentPhoto(target,{size:Number(select.value)});
  }catch(error){
    if(target===receiptPhotoTarget){
      applyPhotoSize(previous);
      byId("receipt-photo-status").textContent=error.message;
    }
  }finally{select.disabled=false}
};

async function savePaymentDocumentPhoto(target, {photo,size,productIndex=byId("photo-item").selectedIndex}) {
  const item = workspace.quotes.find(quote => quote.id === target.id);
  if (!item) throw new Error("This order is no longer available.");
  const updated = { ...item };
  if (target.index == null) {
    if(size)updated.paymentRequestPhotoSize=size;
    else if(productIndex===0)updated.paymentRequestPhoto=photo;
    else{
      updated.paymentRequestExtraPhotos=[...(item.paymentRequestExtraPhotos??[])];
      updated.paymentRequestExtraPhotos[productIndex-1]=photo;
    }
  } else {
    const payments = quotePayments(item);
    if (!payments[target.index]) throw new Error("This receipt is no longer available.");
    function withPhoto(payment){
      if(size)return {...payment,photoSize:size};
      if(productIndex===0)return {...payment,photo};
      const extraPhotos=[...(payment.extraPhotos??[])];
      extraPhotos[productIndex-1]=photo;
      return {...payment,extraPhotos};
    }
    updated.payments = payments.map((payment, index) => index === target.index ? withPhoto(payment) : payment);
    delete updated.payment;
  }
  await persist({ ...workspace, quotes: workspace.quotes.map(quote => quote.id === updated.id ? updated : quote) });
  if (receiptPhotoTarget === target && !byId("customer-view").hidden) {
    if(size){
      applyPhotoSize(size);
      byId("receipt-photo-status").textContent="Photo size saved.";
      return;
    }
    showProductPhoto(productIndex,photo);
    applyPhotoSize(byId("photo-size").value);
    selectPhotoItem();
    if(byId("photo-item").selectedIndex!==productIndex)return;
    byId("receipt-photo-status").textContent = photo ? "Finished product photo saved." : "Finished product photo removed.";
  }
}

function previewReminder(item,returnView){
  const state=jobPaymentsDue(item,quoteDate());
  if(!state.requested)throw Error("This request is already covered.");
  const total=orderPaymentTotal(item),balance=paymentBalance(total,quotePayments(item));
  previewPaymentRequest(item,{reminder:true,dueNow:state.requested,
    paid:total-balance,dueOnCompletion:balance-state.requested,
    remainderLabel:quoteWorkflowStage(item)==="completed"||!state.deposit?"Balance outside this request":null},returnView);
}

function previewPaymentRequest(item, request,returnView="saved-view") {
  const today=quoteDate();
  const last=item.requests?.at(-1);
  const repeat=jobPaymentsDue(item,today).requested===request.dueNow;
  const original=repeat&&item.requests.findLast(event=>!event.reminder);
  const due=repeat?last.due:shiftDay(today,profile(workspace).paymentDays??0);
  previewCustomerQuote(orderPaymentInput(item.input, item.additionalShippingCents),
    returnView, item.savedAt, false, null, { ...request, sent:request.reminder?today:original?.sent||today,due,
      email:last?.email||item.input.customer?.email||"",
      photo: item.paymentRequestPhoto, extraPhotos:item.paymentRequestExtraPhotos, photoSize:item.paymentRequestPhotoSize }, item);
  receiptPhotoTarget = { id: item.id };
}

function setupCollection(item,request,refresh){
  const form=byId("collection-form"),fields=form.elements;
  const submit=byId("mark-request-sent"),status=byId("collection-status");
  const today=quoteDate(),days=profile(workspace).paymentDays??0;
  const initial=jobPaymentsDue(item,today),last=initial.last;
  const reminder=!!request.reminder;
  const type=reminder?last.type:request.dueOnCompletion?"Deposit":request.paid?"Balance":"Full payment";
  const duplicate=!reminder&&initial.requested===request.dueNow;
  const blocked=duplicate||reminder&&last.sent>=today;
  for(const control of form.elements)control.disabled=false;
  fields.sent.max=today;
  fields.sent.min=duplicate?"":last?.sent||"";
  fields.sent.value=request.sent;
  fields.recipient.value=request.email;
  fields.due.value=request.due;
  fields.due.readOnly=reminder;
  const defaultFollow=()=>fields.due.value===fields.sent.value&&fields.due.value?
    shiftDay(fields.due.value,1):fields.due.value;
  fields.follow.value=duplicate?last.follow:reminder?shiftDay(today,7):defaultFollow();
  if(duplicate)for(const control of form.elements)control.disabled=true;
  submit.textContent=reminder?"Mark reminder as sent":"Mark as sent";
  submit.disabled=blocked;
  status.textContent=duplicate?"Already requested. Use Send reminder from the job.":blocked?
    "Already contacted today.":"After sending, record "+formatMoney(request.dueNow)+". This button does not send email.";
  const sync=()=>{
    fields.due.min=reminder?"":fields.sent.value;
    fields.follow.min=fields.sent.value;
    if(fields.sent.value&&fields.due.value){
      request.sent=fields.sent.value;
      request.due=fields.due.value;
      request.email=fields.recipient.value.trim();
      refresh();
    }
    const valid=form.checkValidity();
    for(const id of ["download-customer-pdf","email-receipt-pdf","print-customer-quote","email-receipt"]){
      const control=byId(id);
      if(id==="email-receipt")control.hidden=!valid;
      else control.disabled=!valid;
    }
  };
  form.oninput=e=>{
    if(e.target===fields.sent&&fields.sent.value&&!reminder)
      fields.due.value=shiftDay(fields.sent.value,days);
    if(!reminder&&(e.target===fields.due||e.target===fields.sent))fields.follow.value=defaultFollow();
    sync();
  };
  sync();
  form.onkeydown=e=>{if(e.key==="Enter"&&e.target!==submit)e.preventDefault()};
  form.onsubmit=async e=>{
    e.preventDefault();
    if(submit.disabled||blocked)return;
    const current=workspace.quotes.find(q=>q.id===item.id);
    const entry={type,reminder,sent:request.sent,due:request.due,follow:fields.follow.value,
      email:request.email,amount:request.dueNow,paid:request.paid};
    try{
      if(!current||current.requests?.length!==item.requests?.length||
        quoteWorkflowStage(current)!==quoteWorkflowStage(item)||
        orderPaymentTotal(current)!==orderPaymentTotal(item)||
        paymentBalance(orderPaymentTotal(current),quotePayments(current))!==initial.balance)
        throw Error("Order changed. Reopen the request.");
      const requests=[...(current.requests??[]),entry];
      validateRequests(requests);
      if(!reminder&&initial.requested&&!confirm("Replace the active request for "+formatMoney(initial.requested)+" with "+formatMoney(entry.amount)+"? Its history will be kept."))return;
      submit.disabled=true;
      await persist({...workspace,quotes:workspace.quotes.map(q=>q===current?{...q,requests}:q)});
      if(receiptPhotoTarget?.id!==item.id)return;
      for(const control of form.elements)control.disabled=true;
      status.textContent=(reminder?"Reminder":"Payment request")+" recorded as sent · "+entry.sent;
    }catch(error){status.textContent=error.message;submit.disabled=false}
  };
}

function openPaymentRequest(item,returnView="saved-view") {
  if (quoteWorkflowStage(item) === "completed") {
    previewPaymentRequest(item, paymentRequestAmounts(item, "balance"),returnView);
    return;
  }
  const dialog = byId("payment-request-dialog");
  dialog.dataset.quoteId = item.id;
  dialog.dataset.returnView=returnView;
  paymentRequestForm.reset();
  const terms = item.input.depositTerms;
  if (terms && jobPaymentsDue(item,quoteDate()).balance>orderPaymentTotal(item)-depositSplit(orderPaymentTotal(item),terms).upfront) {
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
  status.hidden = !input.depositTerms || (!quote.customerTotalCents&&!byId("product").value);
  if (status.hidden) return;
  try {
    const { upfront, onCompletion } = depositSplit(quote.customerTotalCents, input.depositTerms);
    status.textContent = `${formatMoney(upfront)} upfront · ${formatMoney(onCompletion)} due on completion`;
    status.classList.remove("loss");
  } catch (error) {
    status.textContent = "";
    status.hidden = true;
    markQuoteField(byId("quote-deposit-" + input.depositTerms.kind), error.message);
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
    if (!item) throw new Error("This quote is no longer in Quotes and jobs.");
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
  previewPaymentRequest(item, request,byId("payment-request-dialog").dataset.returnView);
}));

function receiptEmailLink(input, quote, customer, payment, dateLabel, request, brand) {
  const formatMoney=formatter(brand);
  if(request)customer={...customer,email:request.email};
  const email = typeof customer.email === "string" && /^[^\s@,;?]+@[^\s@,;?]+$/.test(customer.email)
    ? customer.email.split("@").map(encodeURIComponent).join("@") : "";
  const kind = request?.reminder?"payment reminder":request ? "payment request" : `receipt ${payment.number}`;
  const subject = `${brand.displayName} ${kind}${customer.reference ? " · " + customer.reference : ""}`.replace(/[\r\n]+/g, " ");
  const body = [
    customer.name ? `Hi ${customer.name},` : "Hello,",
    "",
    request?.reminder ? "A friendly reminder about the outstanding payment for your order." : request ? "Here is the outstanding balance for your "+brand.displayName+" order."
      : "Thank you for your payment. Here is your receipt from "+brand.displayName+".",
    customer.reference && `Quote reference: ${customer.reference}`,
    ...(input.items??[{...input,description:customer.description}]).flatMap(part=>[
      part.product+" × "+part.quantity+" at "+formatMoney(part.priceCents)+" · "+formatMoney(part.quantity*part.priceCents),
      request && part.description ? part.description : null
    ]),
    quote.setupCents ? `Setup: ${formatMoney(quote.setupCents)}` : null,
    input.shippingChargeCents > (input.additionalShippingCents ?? 0)
      ? `Shipping: ${formatMoney(input.shippingChargeCents - (input.additionalShippingCents ?? 0))}` : null,
    ...(input.shippingDestinations?.map(destination =>
      `  ${destinationLabel(destination,input)} · ${destination.quantity} items · ${formatMoney(destination.chargeCents)} shipping`) ?? []),
    input.additionalShippingCents ? `Additional shipping: ${formatMoney(input.additionalShippingCents)}` : null,
    quote.discountCents ? `Discount: ${formatMoney(-quote.discountCents)}` : null,
    `Order total (${brand.currency}): ${formatMoney(quote.customerTotalCents)}`,
    ...(request ? [
      `Payments already received (${brand.currency}): ${formatMoney(request.paid)}`,
      "Payment due: "+dateLabel(request.due),
      `${request.due>quoteDate()?"Amount requested":"Due now"} (${brand.currency}): ${formatMoney(request.dueNow)}`,
      ...(request.dueOnCompletion ? [`${request.remainderLabel||"Due when the order is completed"} (${brand.currency}): ${formatMoney(request.dueOnCompletion)}`] : []),
    ] : [
      `Payment received (${brand.currency}): ${formatMoney(payment.cents)}`,
      `Balance after this payment (${brand.currency}): ${formatMoney(payment.balance)}`,
      `Paid on: ${dateLabel(payment.date)}`,
      payment.method && `Payment method: ${payment.method}`,
      payment.reference && `Payment reference: ${payment.reference}`,
    ]),
    request && brand.instructions || null, brand.legalName||brand.displayName, ...contacts.map(k=>brand[k]),brand.footer||null,
  ].filter(line => line != null && line !== false);
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.join("\r\n"))}`;
}

function previewCustomerQuote(input, returnView = "quote-view", savedAt, internal = false, payment = null, request = null, order=workspace.quotes.find(q=>q.id===openQuote)) {
  const settings=profile(workspace);
  const original=identity(order,settings);
  // A fresh request uses today's footer without rewriting issued documents.
  const brand=request?{...original,footer:settings.footer}:original;
  const formatMoney=formatter(brand);
  printBrand(brand);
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
  const requestDate=pair(request?.reminder?"Reminder date":"Request date",""),dueDate=pair("Payment due","");
  const contact=pair("Email","");
  if (customer.name) metadata.push(pair("Prepared for", customer.name));
  if (customer.email||request) {
    const email=contact;
    email.lastElementChild.textContent=customer.email||"";
    email.className="document-email";
    metadata.push(email);
  }
  if (customer.phone) metadata.push(pair("Phone", customer.phone));
  metadata.push(pair("Quote date", dateLabel(customer.issued)));
  if (customer.reference) metadata.push(pair("Quote reference", customer.reference));
  if (request) {
    metadata.push(requestDate,dueDate);
  } else if (payment) {
    metadata.push(pair("Payment number", String(payment.number)));
    metadata.push(pair("Paid on", dateLabel(payment.date)));
    if (payment.method) metadata.push(pair("Payment method", payment.method));
    if (payment.reference) metadata.push(pair("Payment reference", payment.reference));
  } else if (customer.expiration) metadata.push(pair("Valid through", dateLabel(customer.expiration)));
  byId("customer-quote-meta").replaceChildren(...metadata);

  const parts=input.items??[{...input,description:customer.description}];
  const descriptions=parts.map(part=>element("p",part.description,"customer-description"));
  byId("customer-quote-items").replaceChildren(...parts.map((part,i)=>{
    const row=element("tr");
    const product=element("td",part.product);
    descriptions[i].hidden=!part.description;
    product.append(descriptions[i]);
    row.append(product,element("td",part.quantity),element("td",formatMoney(part.priceCents)),
      element("td",formatMoney(part.priceCents*part.quantity)));
    ["Qty","Unit price","Amount"].forEach((label,j)=>row.cells[j+1].dataset.label=label);
    return row;
  }));
  receiptPhotoTarget = null;
  const documentPayment=request||payment;
  setReceiptPhoto(byId("customer-product-image"),null,"");
  parts.forEach((part,i)=>{
    const src=documentPayment
      ? (i===0?documentPayment.photo:documentPayment.extraPhotos?.[i-1])
      : part.photo||(i===0?customer.photo:null);
    showProductPhoto(i,src);
  });
  byId("photo-item-label").hidden=!documentPayment||parts.length===1;
  byId("photo-item").replaceChildren(...parts.map((part,i)=>new Option((i+1)+". "+part.product,i)));
  byId("receipt-photo-control").hidden=!documentPayment;
  applyPhotoSize(documentPayment?.photoSize);
  byId("receipt-photo-file").value="";
  selectPhotoItem();
  if(!documentPayment)byId("remove-receipt-photo").hidden=true;

  const adjustments = [];
  if (quote.setupCents) adjustments.push(pair("Setup", formatMoney(quote.setupCents)));
  const originalShipping = quote.shippingChargeCents - (input.additionalShippingCents ?? 0);
  if (originalShipping) adjustments.push(pair("Shipping", formatMoney(originalShipping)));
  if (input.additionalShippingCents) adjustments.push(pair("Additional shipping", formatMoney(input.additionalShippingCents)));
  if (quote.discountCents) adjustments.push(pair("Discount", formatMoney(-quote.discountCents)));
  const total = pair(payment || request ? "Order total ("+brand.currency+")" : "Quote total ("+brand.currency+")", formatMoney(quote.customerTotalCents));
  total.classList.add("customer-total");
  adjustments.push(total);
  if (request) {
    adjustments.push(pair("Payments already received ("+brand.currency+")", formatMoney(request.paid)),
      pair("Due now ("+brand.currency+")", formatMoney(request.dueNow)));
    adjustments.at(-1).classList.add("customer-total");
    adjustments.at(-1).dataset.requestAmount="true";
    if (request.dueOnCompletion) {
      adjustments.push(pair((request.remainderLabel||"Due when the order is completed")+" ("+brand.currency+")", formatMoney(request.dueOnCompletion)));
    }
  } else if (payment) {
    adjustments.push(
      pair("Payment received ("+brand.currency+")", formatMoney(payment.cents)),
      pair("Balance after this payment ("+brand.currency+")", formatMoney(payment.balance)));
  } else if (input.depositTerms) {
    const { upfront, onCompletion } = depositSplit(quote.customerTotalCents, input.depositTerms);
    adjustments.push(pair("Deposit due upfront ("+brand.currency+")", formatMoney(upfront)),
      pair("Balance due on completion ("+brand.currency+")", formatMoney(onCompletion)));
  }
  byId("customer-quote-totals").replaceChildren(...adjustments);
  const destinations = input.shippingDestinations ?? [];
  byId("customer-shipping-breakdown").hidden = !destinations.length;
  byId("customer-shipping-rows").replaceChildren(...destinations.map(destination => {
    const shippingRow = element("tr");
    shippingRow.append(element("td", destinationLabel(destination,input)), element("td", destination.quantity),
      element("td", formatMoney(destination.chargeCents)));
    return shippingRow;
  }));
  const scope = byId("customer-quote-scope");
  const notes = payment || request ? [] : [["What’s included", customer.included], ["Lead time", customer.leadTime]];
  if(!payment&&brand.instructions) notes.push(["Payment instructions",brand.instructions]);
  scope.replaceChildren(...notes.filter(([, value]) => value).map(([label, value]) => {
    const block = element("section");
    block.append(element("h2", label), element("p", value, "customer-description"));
    return block;
  }));
  scope.hidden = !scope.childElementCount;
  byId("customer-quote-heading").textContent = input.items?"Order · "+input.items.length+" products":input.product;
  byId("customer-document-type").textContent = request?.reminder?"Payment reminder":request ? "Payment request"
    : payment ? `Receipt ${payment.number}` : internal ? "Internal estimate" : "Customer quote";
  byId("customer-quote-footer").hidden = internal;
  const emailReceipt = byId("email-receipt");
  emailReceipt.hidden=internal;
  byId("email-receipt-pdf").hidden=internal;
  byId("download-customer-pdf").hidden=internal;
  byId("customer-pdf-status").textContent="";
  byId("print-customer-quote").textContent=internal?"Print / Save as PDF":"Print PDF";
  const title=byId("customer-document-type").textContent;
  const product=input.items?input.items[0].product+" and "+(input.items.length-1)+" more":input.product;
  const safeName=text=>text.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-zA-Z0-9]+/g,"-").slice(0,55).replace(/^-|-$/g,"");
  const fileType=title.replace(/\b[a-z]/g,letter=>letter.toUpperCase());
  byId("download-customer-pdf").dataset.filename=[brand.displayName,fileType,product].map(safeName).filter(Boolean).join("-");
  if(payment||request)emailReceipt.href=receiptEmailLink(input,quote,customer,payment,dateLabel,request,brand);
  else if(!internal){
    const recipient=encodeURIComponent(customer.email||"").replace("%40","@");
    const subject=brand.displayName+" quote for "+product;
    const body=["Hello,","","Please find your quote for "+product+" attached.","Quote total: "+formatMoney(quote.customerTotalCents),customer.expiration&&"Valid through "+dateLabel(customer.expiration),"",brand.displayName,brand.footer].filter(v=>typeof v==="string").join("\r\n");
    emailReceipt.href="mailto:"+recipient+"?subject="+encodeURIComponent(subject)+"&body="+encodeURIComponent(body);
  }else emailReceipt.removeAttribute("href");
  byId("collection-form").hidden=!request;
  for(const id of ["download-customer-pdf","email-receipt-pdf","print-customer-quote"])byId(id).disabled=false;
  const editor=byId("request-description");
  const restore=byId("restore-request-description");
  byId("request-description-editor").hidden=!request;
  const selector=byId("request-item");
  byId("request-item-label").hidden=!input.items;
  selector.replaceChildren(...parts.map((p,i)=>new Option(p.product,i)));
  editor.oninput=restore.onclick=selector.onchange=null;
  if(request){
    const texts=parts.map(p=>p.description??"");
    const select=()=>{
      const i=selector.selectedIndex;
      editor.value=texts[i];
      restore.disabled=texts[i]===(parts[i].description??"");
    };
    selector.onchange=select;
    select();
    editor.oninput=()=>{
      const i=selector.selectedIndex;
      texts[i]=editor.value;
      descriptions[i].textContent=texts[i].trim();
      descriptions[i].hidden=!texts[i].trim();
      restore.disabled=texts[i]===(parts[i].description??"");
      const edited=input.items?{...input,items:parts.map((p,j)=>({...p,description:texts[j].trim()}))}:input;
      emailReceipt.href=receiptEmailLink(edited,quote,{...customer,description:texts[0].trim()},payment,dateLabel,request,brand);
    };
    setupCollection(order,request,()=>{
      contact.hidden=!request.email;
      contact.lastElementChild.textContent=request.email;
      requestDate.lastElementChild.textContent=dateLabel(request.sent);
      dueDate.lastElementChild.textContent=dateLabel(request.due);
      adjustments.find(row=>row.dataset.requestAmount).firstElementChild.textContent=
        (request.due>quoteDate()?"Amount requested":"Due now")+" ("+brand.currency+")";
      editor.oninput();
    });
    restore.onclick=()=>{
      editor.value=parts[selector.selectedIndex].description??"";
      editor.oninput();
      editor.focus();
    };
  }
  byId("internal-quote-details").hidden = !internal;
  byId("internal-quote-lines").replaceChildren();
  byId("internal-quote-totals").replaceChildren();
  byId("internal-order-items").replaceChildren();
  if (internal) renderInternalQuote(input, quote, pair);
  const back = byId("back-from-customer");
  back.dataset.returnView = returnView;
  back.textContent = returnView==="dashboard-view"?"Back to dashboard":returnView === "quote-view" ? "Back to quote editor" : returnView === "customers-view" ? "Back to customers" : returnView==="books-view" ? "Back to bookkeeping" : "Back to quotes and jobs";
  byId("customer-preview-key").textContent = internal ? "Internal · contains costs and margins" :
    payment || request ? "" : [formatMoney(quote.customerTotalCents) + " total",
      customer.expiration && "Valid through " + dateLabel(customer.expiration),
      customer.leadTime && "Lead time " + customer.leadTime,
      input.depositTerms && formatMoney(depositSplit(quote.customerTotalCents, input.depositTerms).upfront) + " deposit upfront"
    ].filter(Boolean).join(" · ");
  quotePreviewTrigger = document.activeElement;
  document.title = title+" - "+input.product+" | "+brand.displayName;
  showView("customer-view");
  byId("customer-quote-heading").focus();
}

function renderInternalQuote(input, quote, pair) {
  const labels = { material: "Material", machine: "Machine time", labor: "Paid labor",
    ownerLabor: "Owner labor", packaging: "Packaging" };
  byId("internal-quote-table").hidden = !quote.lines.length;
  byId("internal-quote-no-costs").hidden = Boolean(quote.lines.length);
  byId("internal-quote-lines").replaceChildren(...materialParts(quote.lines).map(line => {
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
  if(input.items) byId("internal-order-items").append(orderBreakdown(input,quote));
  byId("internal-quote-totals").replaceChildren(...totals);
}

function download(filename, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = element("a");
  link.href = url;
  link.download = type==="message/rfc822"?filename:(type==="text/csv"||filename.startsWith("dacha-craft-")?slug(profile(workspace))+"-"+filename.replace(/^dacha-craft-/,""):filename);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Only the public paper goes to the local renderer. Never serialize the workspace.
function paperSnapshot(node){
  if(node.nodeType===Node.TEXT_NODE)return node.data;
  const attrs={};
  for(const key of ["id","class","hidden","alt","width","height","src","href","data-label","scope"]){
    if(node.hasAttribute(key))attrs[key]=node.getAttribute(key);
  }
  const children=Array.from(node.childNodes)
    .filter(n=>n.nodeType===Node.TEXT_NODE||n.nodeType===Node.ELEMENT_NODE&&n.id!=="internal-quote-details")
    .map(paperSnapshot);
  return {tag:node.localName,attrs,children,accent:node.style.getPropertyValue("--quote-accent"),scale:node.style.getPropertyValue("--photo-scale")};
}

let lastPdf;
async function customerPdf(name){
  const body=JSON.stringify({name,paper:paperSnapshot(document.querySelector(".customer-paper"))});
  const key=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(body));
  const fingerprint=new Uint8Array(key).join("-");
  if(lastPdf?.fingerprint===fingerprint)return lastPdf.pdf;
  const response=await fetch("/customer.pdf",{method:"POST",headers:{"Content-Type":"application/json"},body});
  if(!response.ok||!response.headers.get("Content-Type")?.startsWith("application/pdf"))
    throw Error("Check the local PDF service and restart serve.ps1.");
  const pdf=new Uint8Array(await response.arrayBuffer());
  lastPdf={fingerprint,pdf};
  return pdf;
}

async function exportCustomerPdf(mode){
  if(!byId("internal-quote-details").hidden)return;
  const controls=["download-customer-pdf","email-receipt-pdf","print-customer-quote"].map(byId);
  const name=controls[0].dataset.filename;
  const mailto=byId("email-receipt").href;
  const status=byId("customer-pdf-status");
  const viewer=mode==="print"?window.open("about:blank","_blank"):null;
  if(viewer)viewer.opener=null;
  controls.forEach(b=>b.disabled=true);
  status.textContent="Preparing PDF…";
  try{
    const pdf=await customerPdf(name);
    if(mode==="email"){
      const {receiptDraft}=await import("./receipt-mail.mjs");
      download(name+".eml","message/rfc822",receiptDraft(mailto,pdf,name+".pdf"));
    }else if(viewer&&!viewer.closed){
      const url=URL.createObjectURL(new Blob([pdf],{type:"application/pdf"}));
      viewer.location.replace(url);
      setTimeout(()=>URL.revokeObjectURL(url),300000);
    }else download(name+".pdf","application/pdf",pdf);
    status.textContent=mode==="print"?"Use the PDF viewer’s Print command.":"";
  }catch(error){
    viewer?.close();
    status.textContent="PDF unavailable. "+error.message;
  }finally{controls.forEach(b=>b.disabled=false)}
}

function csv(rows) {
  const cell = value => {
    let escaped = String(value ?? "");
    if (typeof value === "string" && /^\s*[=+@-]/.test(value)) escaped = "'" + escaped;
    return '"' + escaped.replaceAll('"', '""') + '"';
  };
  return rows.map((row,i) => row.map(v=>cell(i===0&&typeof v==="string"?v.replaceAll("USD",profile(workspace).currency):v)).join(",")).join("\r\n");
}

function quoteCsv() {
  const input = readQuote();
  const result = calculateQuote(input);
  download("dacha-craft-quote.csv", "text/csv", csv([
    ["Product", "Channel", "Category", "Name", "Material ID", "Scope", "Count", "Usage", "Rate cents "+profile(workspace).currency, "Rate quantity", "Amount cents "+profile(workspace).currency],
    ...(input.items??[]).map(i=>[i.product,input.channel,"Sale","","","",i.quantity,"",i.priceCents,1,i.quantity*i.priceCents]),
    ...materialParts(result.lines).map(line => [input.product, input.channel, line.category, line.label, line.material?.id,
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
  const name = element("strong", order.quote.product + " · " + order.quote.channel);
  const summary = element("p", "", "plan-order-summary");
  const label = element("label", "Orders per month");
  const identity = element("div");
  identity.append(name, summary);
  const input = element("input");
  Object.assign(input, { type: "number", min: "0", step: "1", required: true, value: order.count });
  label.append(input);
  row.append(identity, label, action("Remove", () => { row.remove(); updatePlan(); storedQuote.focus(); }));
  planOrders.append(row);
}

function readPlan() {
  if (!planForm.checkValidity()) throw new RangeError("Check monthly plan quantities, amounts, and percentages.");
  return {
    name: byId("plan-name").value.trim() || "Monthly plan",
    overhead: hundredths(byId("overhead")), marketing: hundredths(byId("marketing")),
    admin: byId("admin").valueAsNumber, adminRate: hundredths(byId("admin-rate")),
    savings: hundredths(byId("savings")), reserve: hundredths(byId("reserve")),
    costs: Array.from(byId("plan-costs").children,row=>row.readCost()),
    orders: Array.from(planOrders.children, row => ({ quote: row.quote, count: row.querySelector("input").valueAsNumber })),
  };
}

function syncPlanEmptyState() {
  const empty = byId("plan-empty");
  empty.hidden = Boolean(planOrders.children.length);
  empty.replaceChildren();
  if (empty.hidden) return;
  empty.textContent = workspace.quotes.length ? "Choose a saved quote and add it as an order type." : "Save a quote before adding an order type. ";
  if (!workspace.quotes.length) empty.append(action("Go to quote editor", () => {
    showView("quote-view");
    byId("product").focus();
  }));
}

function updatePlan() {
  for(const row of byId("plan-costs").children) row.sync();
  syncPlanEmptyState();
  byId("plan-save-status").textContent = "";
  for (const row of planOrders.children) {
    const { quote } = row;
    const count = row.querySelector("input").valueAsNumber;
    const monthlyItems = Number.isSafeInteger(count) && count >= 0 ? (BigInt(count) * BigInt(quote.quantity)).toLocaleString() : "—";
    row.querySelector(".plan-order-summary").textContent = quote.quantity + " items per order × " +
      (Number.isFinite(count) ? count : "—") + " orders per month = " + monthlyItems +
      " monthly items · " + formatMoney(calculateQuote(quote).customerTotalCents) + " per order";
  }
  const overview = byId("plan-overview");
  overview.replaceChildren();
  byId("plan-admin-cost").textContent = "—";
  const target = byId("plan-result");
  target.replaceChildren();
  try {
    byId("selling-total").textContent="—";
    const result = monthly(readPlan());
    byId("selling-total").textContent=formatMoney(result.sellingCostTotal);
    if(!planOrders.children.length&&!byId("plan-costs").children.length&&!result.sellingCostTotal) return;
    for(const text of result.warnings) target.append(element("p",text,text.includes("Over capacity")?"loss":"hint"));
    for(const [name,units,count,total,owner,machine] of result.volume)
      target.append(element("p",name+" · "+units+" units × "+count+" orders = "+total+" units · "+owner.toFixed(2)+" owner hours · "+machine.toFixed(2)+" machine hours"));
    const { revenue, operating, cash, ownerHours, adminCost } = result.overview;
    byId("plan-admin-cost").textContent = formatMoney(adminCost);
    for (const [label, value] of [["Revenue", formatMoney(revenue)], ["Operating profit", formatMoney(operating)],
      ["Cash remaining", formatMoney(cash)], ["Owner hours", displayActualQuantity(ownerHours)]]) {
      const item = element("div");
      item.append(element("dt", label), element("dd", value));
      overview.append(item);
    }
    for (const [heading, rows, format] of [
      ["Monthly statement", result.statement, formatMoney],
      ["Selling cost allocations",result.allocations,formatMoney],
      ["Contribution by order type", result.contributions, formatMoney],
      ["Contribution by channel and product",result.groups,formatMoney],
      ["Monthly hours", result.hours, value => value.toLocaleString(undefined, { maximumFractionDigits: 2 })],
    ]) {
      if (!rows.length) continue;
      const list = element("dl");
      for (const [label, value] of rows) {
        const row = element("div");
        row.append(element("dt", label), element("dd", format(value)));
        list.append(row);
      }
      const details = element("details", null, "secondary-actions");
      details.open=heading==="Selling cost allocations"||heading==="Contribution by channel and product";
      details.append(element("summary", heading), list);
      target.append(details);
    }
  } catch (error) {
    target.append(element("p", error.message, "loss"));
  }
}

function loadPlan(input, id) {
  selectCalendar(false);
  openPlan = id;
  for (const [key, value] of Object.entries({ "plan-name": input.name, overhead: input.overhead / 100,
    marketing: input.marketing / 100, admin: input.admin, "admin-rate": (input.adminRate ?? 0) / 100,
    savings: input.savings / 100, reserve: input.reserve / 100 })) {
    byId(key).value = value;
  }
  planOrders.replaceChildren();
  input.orders.forEach(addPlanOrder);
  byId("plan-costs").replaceChildren();
  (input.costs||[]).forEach(addSellingCost);
  updatePlan();
  showView("plan-view");
}

function validateBackup(source) {
  return validateWorkspace(source, validateWorkspaceRecords);
}

function validateWorkspaceRecords(data) {
  validateBusiness(profile(data));
  validateBank(data);
  validateExtras(data);
  for(const order of data.quotes){
    if(order.business) validateBusiness(order.business,true);
    if(order.final&&identity(order,profile(data)).currency!==profile(data).currency) throw Error("Order currency mismatch.");
  }
  if (data.shopRates != null) validateShopRates(data.shopRates);
  if (data.capacity) validateCapacity(data.capacity);
  const entryIds=new Set();
  function checkEntry(entry){
    validateEntry(entry);
    if(entryIds.has(entry.id)) throw Error("Duplicate transaction ID.");
    entryIds.add(entry.id);
  }
  for(const entry of data.transactions){
    if(!["Expense","Supplier refund","Purchase","Income","Owner withdrawal","Owner contribution"].includes(entry.kind)||entry.index!=null)
      throw Error("Customer payments must be linked to a job.");
    checkEntry(entry);
  }
  data.materials.forEach(validateMaterial);
  validatePurchaseOrders(data.purchaseOrders,data.materials);
  data.customers.forEach(validateCustomerRecord);
  const validateQuoteRecord = item => {
    validateOrder(item);
    for(const part of item.items??[]) validateQuotePhoto(part.photo);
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
    if(item.reservationOverrides!=null) reservationNeeds(item,data.materials);
    if(item.cancelledAt!=null && (!item.acceptedAt || item.completedAt || item.stockRecordedAt || !Number.isFinite(Date.parse(item.cancelledAt)))) throw Error("Invalid cancelled job.");
    if (item.schedule) planSchedule(item.schedule);
    validateRequests(item.requests);
    validateQuotePhoto(item.paymentRequestPhoto);
    validateExtraPhotos(item.paymentRequestExtraPhotos,item.input);
    if (item.additionalShippingCents != null) orderPaymentTotal(item);
    if (item.actualJob) jobEconomics(item);
    paymentRows(item).forEach(checkEntry);
    if (item.payment || item.payments) validateQuotePayments(item.input, quotePayments(item), item.additionalShippingCents);
  });
  validateProduction(data.quotes);
  validateCatalog(data.products);
  data.products.forEach(item=>{
    checkSteps(item.checklist??[]);
    validateQuoteRecord(item.input);
    for(const v of item.variants??[]) validateQuoteRecord(productInput(item,v.id));
  });
  data.plans.forEach(item => {
    monthly(item.input);
    item.input.orders.forEach(order => validateQuoteRecord(order.quote));
  });
}

const viewTabs=[...document.querySelectorAll("[data-view]")];
const planLinks=[byId("forecast-tab"),byId("calendar-tab")];

function markCurrent(link,active,value="page"){
  if(active) link.setAttribute("aria-current",value);
  else link.removeAttribute("aria-current");
}

function jobLink(item,label){
  const link=element("a",label,"job-link");
  link.href="/quotes/"+encodeURIComponent(item.id);
  return link;
}

function productionLink(job,label){
  const link=jobLink(job,label);
  link.hash="job-production";
  return link;
}

function navigatePath(path){
  if(path!=="/settings"&&!leaveSettings()) return;
  if(location.pathname+location.hash!==path) history.pushState(null,"",path);
  revealPath();
}

function revealPath(){
  if(location.pathname==="/today")history.replaceState(null,"","/dashboard"+location.search+"#action-center");
  const path=location.pathname;
  const job=path.startsWith("/quotes/");
  const calendar=path==="/plan/calendar";
  const view=job?"saved-view":calendar?"plan-view":
    viewTabs.find(link=>link.pathname===path)?.dataset.view??"quote-view";
  if(view==="plan-view") selectCalendar(calendar);
  showView(view,true);
  if(view==="dashboard-view"&&location.hash==="#action-center")focusActionCenter();
}

document.addEventListener("click",event=>{
  const link=event.target.closest(".workspace-nav a, a.job-link, .calendar-shortcut");
  if(!link || event.defaultPrevented || event.button!==0 || event.ctrlKey || event.metaKey ||
    event.altKey || event.shiftKey || link.target || link.hasAttribute("download")) return;
  event.preventDefault();
  navigatePath(link.pathname+link.hash);
  if(link.classList.contains("job-link")) {
    const heading=(link.hash==="#job-production" && byId("job-production")) || byId("saved-heading");
    heading.tabIndex=-1;
    heading.focus();
    heading.scrollIntoView({block:"start"});
  }
});
for(const links of [viewTabs,planLinks]){
  links.forEach((link,i)=>link.addEventListener("keydown",event=>{
    if(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const next={Home:0,End:links.length-1,ArrowRight:(i+1)%links.length,ArrowLeft:(i+links.length-1)%links.length}[event.key];
    if(typeof next!=="number") return;
    event.preventDefault();
    links[next].focus();
    links[next].click();
  }));
}
window.addEventListener("popstate",()=>{if(location.pathname!=="/settings"&&!leaveSettings()) history.pushState(null,"","/settings");else revealPath()});
// In-app navigation keeps the editor mounted. Guard reloads and exits that destroy it.
window.addEventListener("beforeunload",event=>{
  if(recoveryReload) return;
  try { if(!dirty&&!pendingRateForms.size && JSON.stringify(readQuote())===savedEditorState) return; }
  catch { /* Incomplete fields are also unsaved work. */ }
  event.preventDefault();
  event.returnValue=true;
});

function productionKind(step){
  return {ownerLabor:"Owner labor",labor:"Paid labor",machine:"Machine",check:"Checklist only · excluded from costs"}[step.kind];
}

function elapsedText(ms){
  const seconds=Math.floor(ms/1000);
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,"0")).join(":");
}

function productionClock(step){
  const clock=element("span",elapsedText(stepMillis(step)),"work-clock");
  if(step.started!=null){
    clock.dataset.since=step.started-step.entries.reduce((sum,e)=>sum+e.ms,0);
    clock.classList.add("running");
  }
  return clock;
}
setInterval(()=>{
  for(const clock of document.querySelectorAll(".work-clock[data-since]")){
    clock.textContent=elapsedText(Math.max(0,Date.now()-Number(clock.dataset.since)));
  }
},1000);

function renderActiveTimers(){
  const bar=byId("active-timers");
  bar.replaceChildren();
  for(const job of workspace.quotes){
    for(const step of runningSteps(job)){
      const link=productionLink(job,job.input.product+" · "+step.label+" ");
      link.append(productionClock(step));
      const pause=action("Pause",()=>saveProduction(job,job.production.steps.indexOf(step),{type:"pause"}));
      pause.setAttribute("aria-label","Pause "+job.input.product+" · "+step.label);
      bar.append(link,pause);
    }
  }
  bar.hidden=!bar.childElementCount;
}

async function saveProduction(job,index,change){
  if(!workspace.quotes.includes(job)) throw Error("This job changed. Reopen its production checklist.");
  const updated=recordProduction(job,index,change);
  const quotes=workspace.quotes.map(q=>q===job?updated:q);
  validateProduction(quotes);
  await persist({...workspace,quotes});
  const panel=byId("job-production");
  if(panel && !byId("saved-view").hidden){
    const row=panel.querySelectorAll(".work-step")[change.type==="add"?updated.production.steps.length-1:index];
    (row??panel).focus({preventScroll:true});
  }
}

function productionDialog(job,index,entry){
  const dialog=byId("work-dialog"),form=byId("work-form");
  const field=byId("work-value"),error=byId("work-error");
  const step=index==null?null:productionSteps(job)[index];
  error.textContent="";
  byId("work-heading").textContent=step?step.label:"Add checklist step";
  byId("work-label").textContent=step?(entry==null?"Add minutes":"Replace entry (minutes)"):"Step name";
  field.type=step?"number":"text";
  field.value=entry==null?"":displayMinutes(step.entries[entry].ms);
  byId("work-help").textContent=step?productionKind(step):"Additional steps track progress and time only. Add labor to the recipe for costed time.";
  form.onsubmit=async e=>{
    e.preventDefault();
    const button=byId("work-save");
    button.disabled=true;
    try{
      await saveProduction(job,index,step?{type:"log",minutes:field.valueAsNumber,entry}:{type:"add",label:field.value});
      dialog.close();
    }catch(issue){error.textContent=issue.message}
    finally{button.disabled=false}
  };
  dialog.showModal();
  field.focus();
}
const displayMinutes=ms=>String(Number((ms/60000).toFixed(6)));
byId("work-cancel").onclick=()=>byId("work-dialog").close();

function productionPanel(job,editable){
  const panel=element("section");
  panel.id="job-production";
  panel.tabIndex=-1;
  const steps=productionSteps(job);
  const done=steps.filter(s=>s.done).length;
  const header=element("div",null,"panel-heading");
  header.append(element("h2","Production checklist"),element("strong",done+" of "+steps.length+" done"));
  panel.append(header);
  if(steps.length){
    const progress=element("progress");
    progress.value=done;
    progress.max=steps.length;
    progress.setAttribute("aria-label","Production progress");
    panel.append(progress);
  }
  if(editable) panel.append(element("p","Timers keep running when you leave. One labor timer and one machine timer can run together. Checking a step pauses its timer.","hint"));
  const summary=element("p",null,"hint");
  for(const kind of ["ownerLabor","labor","machine","check"]){
    const group=steps.filter(s=>s.kind===kind);
    if(!group.length) continue;
    const total={entries:group.flatMap(s=>s.entries),started:group.find(s=>s.started!=null)?.started};
    summary.append((summary.childNodes.length?" · ":"")+(kind==="check"?"Other":productionKind(group[0]))+" ",productionClock(total));
  }
  if(summary.childNodes.length) panel.append(summary);
  steps.forEach((step,index)=>{
    const row=element("div",null,"work-step");
    row.tabIndex=-1;
    const info=element("div"),controls=element("div",null,"actions");
    const label=element("label",null,"check-label");
    const check=element("input");
    check.type="checkbox";
    check.checked=!!step.done;
    check.disabled=!editable;
    check.onchange=safely(async()=>{
      check.checked=!!step.done;
      await saveProduction(job,index,{type:"toggle"});
    });
    label.append(check,element("strong",step.label));
    info.append(label,element("p",productionKind(step)+(step.lineId!=null?" · "+displayActualQuantity(step.planned)+" min quoted":""),"hint"));
    const active=step.started!=null;
    controls.append(productionClock(step));
    if(editable){
      if(!step.done){
        const button=action(active?"Pause":step.entries.length?"Resume":"Start",()=>saveProduction(job,index,{type:active?"pause":"start"}));
        if(active) button.classList.add("primary-action");
        else if(workspace.quotes.some(q=>runningSteps(q).some(other=>(other.kind==="machine")===(step.kind==="machine")))){
          button.disabled=true;
          button.title="Pause the other "+(step.kind==="machine"?"machine":"labor")+" timer first.";
        }
        controls.append(button);
      }
      if(!active) controls.append(action("Log minutes",()=>productionDialog(job,index)));
      if(step.kind==="check"&&!active&&!step.done&&!step.entries.length)
        controls.append(action("Remove",()=>saveProduction(job,index,{type:"remove"})));
    }
    row.append(info,controls);
    if(step.entries.length){
      const log=element("details");
      log.append(element("summary","Time entries ("+step.entries.length+")"));
      step.entries.forEach((entry,i)=>{
        const line=element("div",null,"actions");
        line.append(element("span",new Date(entry.at).toLocaleString()+" · "+(entry.manual?"Manual":"Timer")+" · "+displayMinutes(entry.ms)+" min"));
        if(editable&&!active) line.append(action("Edit",()=>productionDialog(job,index,i)),action("Delete",()=>{
          if(window.confirm("Delete this "+displayMinutes(entry.ms)+" minute entry from "+step.label+"?"))
            return saveProduction(job,index,{type:"delete",entry:i});
        }));
        log.append(line);
      });
      row.append(log);
    }
    panel.append(row);
  });
  if(editable) panel.append(action("Add step",()=>productionDialog(job)));
  return panel;
}

function renderJobDetail(list){
  const detail=location.pathname.startsWith("/quotes/");
  byId("saved-view").classList.toggle("job-detail",detail);
  byId("packed").parentElement.hidden=detail;
  const heading=byId("saved-heading");
  heading.textContent="Quotes and jobs";
  if(!detail) return false;
  let id;
  try {id=decodeURIComponent(location.pathname.slice("/quotes/".length))} catch { /* invalid bookmark */ }
  const item=workspace.quotes.find(job=>job.id===id);
  const back=element("a","All quotes and jobs","job-link");
  back.href="/quotes";
  list.replaceChildren(back);
  if(!item){
    heading.textContent="Job not found";
    list.append(element("p","This job is unavailable in this browser’s workspace."));
    return true;
  }
  heading.textContent=item.input.product || "Untitled product";
  const stage=quoteWorkflowStage(item);
  const row=savedQuoteRow(item,stage,true);
  const primary=row.querySelector(".actions button");
  list.append(element("p","Next action · "+primary.textContent,"hint"),row);
  if(stage==="accepted" || item.production) list.append(productionPanel(item,stage==="accepted"));
  if(["accepted","completed"].includes(stage)){
    const schedule=item.schedule??scheduleDefaults(item);
    const plan=planSchedule(schedule,readiness(item,schedule));
    list.append(element("h2","Production schedule"),
      element("p",plan.start?"Start by "+plan.start:"Start date not scheduled"));
    for(const shipment of plan.shipments){
      list.append(element("p",shipmentSummary(shipment)));
    }
  }else if(stage==="cancelled") list.append(element("p","Cancelled jobs have no active schedule or reservations. Payment history is retained.","hint"));
  else list.append(element("p","Scheduling is available after acceptance.","hint"));
  return true;
}
materialForm.addEventListener("submit", safely(async event => {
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
  if (previous && previous.unit !== item.unit) {
    reviewMaterialConversion(previous, item);
    return;
  }
  const oldStock = previous?.stock ?? "0";
  if (Number(oldStock) !== Number(item.stock) || Number(previous?.stockUpper ?? 0) !== Number(item.stockUpper ?? 0) ||
      Boolean(previous?.stockPlus) !== Boolean(item.stockPlus)) {
    item = recordStock({ ...item, stock: oldStock, stockUpper: previous?.stockUpper, stockPlus: previous?.stockPlus },
      { kind: "adjust", amount: item.stock, upper: item.stockUpper, plus: item.stockPlus, note: "Material form" });
  }
  await persist({ ...workspace, materials: [...workspace.materials.filter(material => material.id !== item.id), item] }, "Material saved.");
  resetMaterialForm();
  if (event.submitter?.id === "material-save-expense") openMaterialExpense(item);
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
const quoteReviewDialog = byId("quote-review-dialog");
function reviewQuoteChange(title, content, actionLabel, apply) {
  byId("quote-review-heading").textContent = title;
  byId("quote-review-content").replaceChildren(...content);
  byId("apply-quote-review").textContent = actionLabel;
  byId("apply-quote-review").hidden = !apply;
  quoteReviewDialog.querySelector('[value="cancel"]').textContent=apply?"Cancel":"Close";
  applyQuoteReview = apply;
  quoteReviewDialog.returnValue = "";
  quoteReviewDialog.showModal();
}

quoteReviewDialog.addEventListener("close", safely(async () => {
  const apply = applyQuoteReview;
  applyQuoteReview = null;
  if (quoteReviewDialog.returnValue === "apply") await apply?.();
}));

function priceReview(recipes){
  return reviewPrices(recipes,{materials:workspace.materials,materialChoice,shopRateCost,
    final:workspace.quotes.some(q=>q.id===openQuote&&q.final)});
}

function refreshPriceStatus(){
  // Read only the pricing fields so incomplete customer or shipping details don't hide a warning.
  const rows=Array.from(recipe.children,row=>{
    const get=name=>row.querySelector('[data-field="'+name+'"]').value;
    return {material:row.materialSnapshot,slot:row.choice?.slot,mix:row.choice?.mix,
      label:get("label"),usage:normalizeDecimal(get("usage")),shopRate:row.shopRate,preset:row.dataset.preset,
      rate:{cents:Math.round(Number(get("rateCost"))*100),units:get("rateUnits")}};
  });
  const review=priceReview([rows,...Array.from(byId("order-extras").children,box=>box.snapshot.recipe)]);
  const status=byId("price-status");
  const button=byId("refresh-rates");
  button.disabled=!review.count;
  button.title=review.count?"":"Add a library material or shop rate to check prices.";
  status.hidden=!review.count;
  status.dataset.state=review.state;
  if(status.textContent!==review.status)status.textContent=review.status;
}

byId("refresh-rates").addEventListener("click", safely(() => {
  const input=readQuote();
  const parts=[firstItem(input),...(input.items?.slice(1)??[])];
  const review=priceReview(parts.map(item=>item.recipe));
  const {proposed,changes,missing,warnings,status}=review;
  const content=[element("p",status,"price-status")];
  content[0].dataset.state=review.state;
  for(const m of missing)content.push(element("p",m.label+" · "+(m.kind==="material"?
    "Choose a replacement in the recipe or add the material again from the library.":
    "Select a replacement from Shop rates.")+" The saved rate is unchanged.","loss"));
  for(const warning of warnings)content.push(element("p",warning,"loss"));
  if(!changes.length){
    if(review.state==="current")content.push(element("p","Checked "+review.count+" linked "+(review.count===1?"rate.":"rates."),"hint"));
    reviewQuoteChange("Check for price changes",content,"",null);
    return;
  }
  const updated=parts.map((item,i)=>({...item,recipe:proposed[i]}));
  const revised=combineItems(updated[0],updated.slice(1));
  const before=calculateQuote(input),after=calculateQuote(revised);
  content.push(element("p","Production cost "+formatMoney(before.productionCents)+" → "+formatMoney(after.productionCents)+
    " · estimated profit "+formatMoney(before.profitCents)+" → "+formatMoney(after.profitCents),"hint"));
  const rateText=row=>row.material?formatMoney(row.rate.cents)+" per "+row.rate.units+" "+row.material.unit:
    formatMoney(row.rate.cents*60/Number(row.rate.units))+" per hour";
  const list=element("ul");
  for(const {label,old,next,usage} of changes){
    const conversion=usage?" · usage "+usage[0]+" "+old.material.unit+" → "+usage[1]+" "+next.material.unit:"";
    list.append(element("li",label+" · "+rateText(old)+" → "+rateText(next)+conversion));
  }
  content.push(list,element("p","Applying updates only the open quote. The selling price stays the same.","hint"));
  const snapshot=workspace;
  reviewQuoteChange("Check for price changes",content,"Apply rates",()=>{
    if(workspace!==snapshot)throw Error("Prices may have changed. Check again before applying.");
    loadQuote(revised,openQuote,true);
    byId("refresh-rates").focus();
  });
}));
byId("solve-price").addEventListener("click", safely(() => {
  if (byId("solve-price").disabled) return;
  const input = readQuote();
  byId("price").value = (solvePrice(input, input.targetBasisPoints) / 100).toFixed(2);
  update();
}));
function focusQuoteFieldError() {
  const field = form.querySelector('[aria-invalid="true"]');
  if (!field) return;
  for (let parent = field.parentElement; parent && parent !== form; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement) parent.open = true;
  }
  field.focus();
}

byId("save-quote").addEventListener("click", async () => {
  const status = byId("quote-save-status");
  try {
    const previousStage = await saveQuote(false);
    if (previousStage === undefined) return;
    status.classList.remove("loss");
    status.textContent = previousStage === "ready" ? "Ready-to-send quote updated."
      : previousStage === "draft" ? "Draft updated in Quotes and jobs." : "Quote saved in Quotes and jobs.";
  } catch (error) {
    focusQuoteFieldError();
    status.classList.add("loss");
    status.textContent = error.message;
  }
});
byId("finalize-quote").addEventListener("click", async () => {
  try { await saveQuote(true); }
  catch (error) {
    focusQuoteFieldError();
    const status = byId("quote-save-status");
    status.classList.add("loss");
    status.textContent = error.message;
  }
});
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
  status.textContent = "Preparing prototype photo…";
  try {
    const photo = await task;
    if (pendingQuotePhoto !== task) return;
    validateQuotePhoto(photo);
    setQuotePhoto(photo);
    status.hidden = false;
    status.textContent = "Prototype photo ready. Save the product recipe to reuse it.";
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
  const field = byId("quote-" + key);
  const draft = generate(Array.from(recipe.children, row => {
    const value = name => row.querySelector(`[data-field="${name}"]`).value;
    return [{label:value("label"),material:row.materialSnapshot},...(row.choice?.mix??[])].map(part=>({
      category:value("category"),usage:value("usage"),label:part.label,material:part.material
    }));
  }).flat());
  status.hidden = false;
  if (!draft || draft.length > field.maxLength) {
    status.textContent = draft ? "The generated text is too long. Enter a shorter version." : emptyMessage;
    return;
  }
  status.textContent = "";
  reviewQuoteChange(key === "description" ? "Review item description" : "Review what’s included",
    [element("p", draft, "customer-description")], "Use this text", () => {
      field.value = draft;
      status.textContent = "Text inserted. You can edit it before sharing.";
      update();
      field.focus();
    });
}

byId("generate-quote-description").addEventListener("click", () =>
  generateQuoteText("description", materialDescription, "Add a named material and enter the amount used first."));
byId("generate-quote-included").addEventListener("click", () =>
  generateQuoteText("included", includedFromRecipe, "Add named work such as engraving or finishing, or add packaging to the recipe."));
byId("back-from-customer").addEventListener("click", event => {
  const view = event.currentTarget.dataset.returnView;
  showView(view,view==="saved-view" && location.pathname.startsWith("/quotes/"));
  if(view==="dashboard-view"){focusActionCenter();quotePreviewTrigger=null;return}
  if (quotePreviewTrigger?.isConnected && quotePreviewTrigger.closest("#" + view)) quotePreviewTrigger.focus();
  else document.querySelector('[data-view="' + view + '"]')?.focus();
  quotePreviewTrigger = null;
});
byId("print-customer-quote").onclick=()=>byId("internal-quote-details").hidden?exportCustomerPdf("print"):window.print();
byId("receipt-photo-file").addEventListener("change", async event => {
  const field = event.target;
  const file = field.files[0];
  const target = receiptPhotoTarget;
  const productIndex=byId("photo-item").selectedIndex;
  if (!file || !target) return;
  const status = byId("receipt-photo-status");
  field.disabled = true;
  status.textContent = "Preparing finished product photo…";
  try {
    const photo = await makeThumbnail(file, 900);
    validateQuotePhoto(photo);
    await savePaymentDocumentPhoto(target,{photo,productIndex});
  } catch (error) {
    if (receiptPhotoTarget === target) status.textContent = error.message;
  } finally {
    field.value = "";
    field.disabled = false;
  }
});
byId("remove-receipt-photo").addEventListener("click", async () => {
  if (!receiptPhotoTarget) return;
  try {
    await savePaymentDocumentPhoto(receiptPhotoTarget,{photo:null});
    byId("receipt-photo-file").focus();
  } catch (error) {
    byId("receipt-photo-status").textContent = error.message;
  }
});
byId("email-receipt-pdf").onclick=()=>exportCustomerPdf("email");
byId("download-customer-pdf").onclick=()=>exportCustomerPdf("download");
byId("export-backup").addEventListener("click", safely(async () =>
  download("dacha-craft-backup.json", "application/json", JSON.stringify(await bundle(workspace), null, 2))));
byId("import-backup").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const {documents,...records} = JSON.parse(await file.text());
    byId("backup-feedback").textContent="Checking backup and supporting files…";
    const incoming = validateBackup(records);
    await verifyDocuments(incoming,documents);
    const current = workspace;
    const merge = previewWorkspaceMerge(current, incoming);
    checkProductionMerge(incoming,merge.next);
    const counts = element("ul");
    const choices = element("div");
    const replacements = [];
    const labels = { unquoted:"Unquoted runs", purchaseOrders:"Purchase orders",transactions:"Transactions", materials: "Materials", quotes: "Quotes and jobs", plans: "Monthly plans", products: "Recipes", customers: "Customers" };
    let additions = 0;
    if(incoming.bank && !current.bank){
      merge.next.bank=incoming.bank;
      additions++;
      counts.append(element("li","Include bank accounts, activity and links."));
    }else if(incoming.bank && JSON.stringify(incoming.bank)!==JSON.stringify(current.bank)){
      throw Error("Bank histories differ. Use full recovery in a separate workspace to preserve links.");
    }
    for (const [key, label] of Object.entries(labels)) {
      const info = merge.counts[key];
      additions += info.additions;
      counts.append(element("li", label + " · add " + info.additions + " · skip identical " + info.skipped +
        " · keep current on conflict " + info.conflicts.length));
      if (["materials","quotes","transactions","purchaseOrders","unquoted"].includes(key)) continue;
      for (const id of info.conflicts) {
        const original = current[key].find(item => item.id === id);
        const record = incoming[key].find(item => item.id === id);
        const field = element("input");
        field.type = "checkbox";
        const choice = element("label", null, "check-label");
        choice.append(field, "Replace " + workspaceRecordName(original, id) + " with " +
          workspaceRecordName(record, id) + " from the backup");
        const details = element("details", null, "secondary-actions");
        const summary = element("summary", "Compare versions");
        const reviewCopy = item => {
          const copy = structuredClone(item);
          if (copy.input?.customer?.photo) copy.input.customer.photo = "Photo saved";
          return JSON.stringify(copy, null, 2);
        };
        details.append(summary, element("h3", "Current"), element("pre", reviewCopy(original)),
          element("h3", "Backup"), element("pre", reviewCopy(record)));
        choices.append(choice, details);
        replacements.push({ key, id, record, field });
      }
    }
    if(JSON.stringify(profile(current))!==JSON.stringify(profile(incoming))){
      const field=element("input");
      field.type="checkbox";
      const label=element("label",null,"check-label");
      label.append(field,"Replace business settings with "+profile(incoming).displayName+" ("+profile(incoming).currency+")");
      const details=element("details");
      details.append(element("summary","Compare settings"));
      for(const p of [profile(current),profile(incoming)]) details.append(element("pre",JSON.stringify({...p,logo:p.logo?"Logo included":"None"},null,2)));
      choices.append(label,details);
      replacements.push({key:"business",field,record:profile(incoming)});
    }
    const addsCapacity = !current.capacity && incoming.capacity;
    if (addsCapacity) merge.next.capacity = incoming.capacity;
    if (incoming.capacity) counts.append(element("li", addsCapacity ? "Weekly capacity · add settings" : "Weekly capacity · keep current settings"));
    const addsRates = merge.rates === "add";
    if (merge.rates) counts.append(element("li", addsRates ? "Shop rates · add settings"
      : merge.rates === "skip" ? "Shop rates · skip identical settings" : "Shop rates · keep current on conflict"));
    const receipt=restoreSummary(current,incoming,merge.next);
    counts.append(element("li","After merge · "+receipt));
    byId("backup-feedback").textContent = additions||addsRates||addsCapacity?"":"No additions. "+receipt;
    const summary = element("p", "Matching IDs keep the current records unless you select a replacement below. Quotes and materials retain their payment and stock history.", "hint");
    reviewQuoteChange("Review backup merge", [summary, counts, choices], "Merge backup", additions || addsRates || addsCapacity || replacements.length ? async () => {
      if (workspace !== current) {
        byId("backup-feedback").textContent = "The workspace changed during review. Select the backup again for updated counts.";
        return;
      }
      try {
        const selected = replacements.filter(item => item.field.checked);
        if (!additions && !addsRates && !addsCapacity && !selected.length) {
          byId("backup-feedback").textContent = "No changes selected.";
          return;
        }
        checkMerge(current,incoming,selected.some(x=>x.key==="business"));
        for (const { key, id, record } of selected) {
          if(key==="business"){merge.next.business=record;continue}
          merge.next[key] = merge.next[key].map(item => item.id === id ? record : item);
        }
        const additionsOnly={...incoming};
        for(const key of ["quotes","transactions"]){
          const existing=new Set(current[key].map(r=>r.id));
          additionsOnly[key]=incoming[key].filter(r=>!existing.has(r.id));
        }
        await restoreDocuments(additionsOnly,documents);
        if(workspace!==current) throw Error("Workspace changed. Review the backup again.");
        const fresh=emptyEditor();
        if((!fresh||materialImports.length||receipts.length)&&profile(current).currency!==profile(merge.next).currency) throw Error("Start a blank quote before changing currency.");
        await persist(merge.next);
        if(fresh) newQuote();
        byId("backup-feedback").textContent = "Backup merged. Added " + additions + " and updated " + selected.length + " records. "+receipt;
      } catch (error) {
        byId("backup-feedback").textContent = "Backup could not be merged. " + error.message;
      }
    } : null);
  } catch (error) {
    byId("backup-feedback").textContent = "Backup could not be imported. " + error.message;
  } finally {
    event.target.value = "";
  }
});
byId("add-plan-order").addEventListener("click", () => {
  const item = workspace.quotes.find(quote => quote.id === storedQuote.value);
  if (item) {
    addPlanOrder({ quote: item.input, count: 1 });
    planOrders.lastElementChild.querySelector("input").focus();
    updatePlan();
  }
});
function newMonthlyPlan() {
  loadPlan({ name: "Monthly plan", overhead: 0, marketing: 0, admin: 0, adminRate: 0, savings: 0, reserve: 0, orders: [] }, null);
  if (workspace.quotes.length) storedQuote.focus();
  else byId("plan-empty").querySelector("button")?.focus();
}
byId("new-plan").addEventListener("click", newMonthlyPlan);
planForm.addEventListener("input", updatePlan);
planForm.addEventListener("submit", safely(async event => {
  event.preventDefault();
  const input = readPlan();
  monthly(input);
  const id = openPlan ?? crypto.randomUUID();
  await persist({ ...workspace, plans: [...workspace.plans.filter(item => item.id !== id), { id, input, savedAt: new Date().toISOString() }] });
  byId("plan-save-status").textContent = "Monthly plan saved.";
  openPlan = id;
}));
byId("plan-csv").addEventListener("click", safely(() => {
  const result = monthly(readPlan());
  download("dacha-craft-monthly-plan.csv", "text/csv", csv([
    ["Section", "Line", "Amount "+profile(workspace).currency, "Unit"],
    ...result.statement.map(([label, value]) => ["Statement", label, value, "cents"]),
    ...result.contributions.map(([label, value]) => ["Order contribution", label, value, "cents"]),
    ["Summary","Total additional selling costs",result.sellingCostTotal,"cents"],
    ...result.allocations.map(([label,value])=>["Allocation",label,value,"cents"]),
    ...result.groups.map(([label,value])=>["Contribution",label,value,"cents"]),
    ...result.hours.map(([label, value]) => ["Hours", label, value, "hours"]),
    [],
    ["Order type","Units/order","Orders","Units","Owner hours","Machine hours"],...result.volume,
    ...result.warnings.map(w=>[w]),[],
    ["Product", "Channel", "Category", "Cost", "Orders", "Count per order", "Usage", "Rate cents", "Rate quantity", "Monthly cents"],
    ...result.productionDetail,
  ]));
}));
let calendarMonth = quoteDate().slice(0, 7) + "-01";
let scheduledJob = null;
let originalScheduleForm = "";
let capacityEdited = false;
const scheduleForm = byId("schedule-form");
const scheduleField = name => scheduleForm.elements.namedItem(name);
const hourLabels = { prep: "Prep hours", labor: "Hands-on hours", machine: "Machine hours", dry: "Passive days", finish: "Finishing hours", pack: "Packing hours" };
const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function selectCalendar(active) {
  byId("forecast-panel").hidden = active;
  byId("calendar-panel").hidden = !active;
  byId("new-plan").hidden = active;
  for(const [tab,selected] of [[byId("forecast-tab"),!active],[byId("calendar-tab"),active]]){
    markCurrent(tab,selected);
  }
  if (active) renderCalendar();
}

function validateCapacity(capacity) {
  for (const key of ["labor", "machine"]) {
    const value = capacity[key];
    if (value !== null && (!Number.isFinite(value) || value < 0 || (key === "labor" && value > 168))) {
      throw new Error("Check the weekly hours for labor and machines.");
    }
  }
}

function scheduleDefaults(item) {
  const lines = calculateQuote(item.input).lines;
  function hours(categories) {
    const timed = lines.filter(line => categories.includes(line.category));
    return timed.length ? Number((timed.reduce((sum, line) => sum + line.minutes, 0) / 60).toFixed(4)) : null;
  }
  return {
    transit: 2, buffer: 1, session: 8, shop: [1, 2, 3, 4, 5], pickup: [1, 2, 3, 4, 5],
    prep: 0, labor: hours(["labor", "ownerLabor"]), machine: hours(["machine"]), dry: 0, finish: 0, pack: 0,
    artwork: "unknown", artDate: "", materialDate: "", depositDate: "", start: "",
    shipments: (item.input.shippingDestinations ?? [{ label: "Order" }]).map(d => ({ label:destinationLabel(d,item.input), delivery: "", ship: "" })),
  };
}

function readiness(item, schedule) {
  if (quoteWorkflowStage(item) === "completed") return [];
  const blockers = [];
  const needs = jobNeeds(item);
  const shortages = needs.filter(need => need.availability !== "enough");
  if (schedule.materials === "waiting" || (schedule.materials !== "ready" && shortages.length)) {
    const detail = shortages.length ? " (" + shortages.map(need => need.label).join(", ") + ")" : "";
    blockers.push(["Materials" + detail, schedule.materialDate]);
  }
  if (schedule.artwork !== "none" && schedule.artwork !== "approved") blockers.push(["Artwork approval", schedule.artDate]);
  if (item.input.depositTerms) {
    const due = depositSplit(calculateQuote(item.input).customerTotalCents, item.input.depositTerms).upfront;
    const paid = quotePayments(item).reduce((sum, payment) => sum + payment.cents, 0);
    if (paid < due) blockers.push(["Deposit " + formatMoney(due - paid), schedule.depositDate]);
  }
  return blockers;
}

function dateInput(label, key, value) {
  const field = element("label", label);
  const input = element("input");
  input.type = "date";
  input.dataset.deadline = key;
  input.value = value || "";
  field.append(input);
  return field;
}

function shipmentSummary(row){
  return [row.label,row.status || "pending",row.due && (row.ship?"Ship by ":"Estimated ship by ")+row.due,
    row.delivery && "Deliver by "+row.delivery,row.shippedDate && "Shipped "+row.shippedDate,
    row.carrier,row.tracking && "Tracking "+row.tracking].filter(Boolean).join(" · ");
}

function shipmentField(label,key,shipment){
  const field=element("label",label);
  const input=element("input");
  input.dataset.shippingField=key;
  input.maxLength=160;
  input.value=shipment[key]??"";
  field.append(input);
  return field;
}

function editSchedule(item) {
  scheduledJob = item;
  const schedule = item.schedule ?? scheduleDefaults(item);
  byId("schedule-title").textContent = "Schedule · " + item.input.product;
  byId("schedule-error").textContent = "";
  byId("shipment-dates").replaceChildren(...schedule.shipments.map(shipment => {
    const group = element("fieldset", null, "schedule-group");
    const progress = element("label", "Shipment status");
    const status = element("select");
    status.append(new Option("Pending", "pending"), new Option("Packed","packed"), new Option("Shipped", "shipped"), new Option("Delivered", "delivered"));
    status.value = shipment.status || "pending";
    progress.append(status);
    const sent=dateInput("Shipped date","shippedDate",shipment.shippedDate);
    const date=sent.querySelector("input");
    date.max=quoteDate();
    const syncDate=()=>{
      sent.hidden=!(status.value==="shipped" || status.value==="delivered");
      date.disabled=sent.hidden;
    };
    syncDate();
    status.onchange=()=>{
      syncDate();
      if(!sent.hidden && !date.value && !["shipped","delivered"].includes(shipment.status)) date.value=quoteDate();
      previewSchedule();
    };
    group.append(element("legend", shipment.label), dateInput("Deliver by", "delivery", shipment.delivery),
      dateInput("Ship by override", "ship", shipment.ship), progress, sent,
      shipmentField("Carrier","carrier",shipment),shipmentField("Tracking number","tracking",shipment));
    return group;
  }));
  for (const name of ["transit", "buffer", "session", "start", "artwork", "artDate", "materialDate", "depositDate", ...Object.keys(hourLabels)]) {
    scheduleField(name).value = schedule[name] ?? "";
  }
  for (const field of scheduleForm.querySelectorAll('input[name=shop], input[name=pickup]')) field.checked = schedule[field.name].includes(Number(field.value));
  scheduleField("started").disabled=Boolean(item.completedAt || item.production?.startedAt!=null);
  scheduleField("started").checked = scheduleField("started").disabled || Boolean(schedule.started);
  scheduleField("materials").value = schedule.materials ?? "auto";
  originalScheduleForm = JSON.stringify(scheduleFromForm());
  previewSchedule();
  byId("schedule-dialog").showModal();
}

function scheduleFromForm() {
  const schedule = { started: scheduleField("started").checked, materials: scheduleField("materials").value };
  for (const key of ["transit", "buffer", "session", ...Object.keys(hourLabels)]) {
    const field = scheduleField(key);
    schedule[key] = field.value === "" ? null : field.valueAsNumber;
  }
  for (const key of ["start", "artwork", "artDate", "materialDate", "depositDate"]) schedule[key] = scheduleField(key).value;
  for (const key of ["shop", "pickup"]) {
    schedule[key] = Array.from(scheduleForm.querySelectorAll('input[name="' + key + '"]:checked'), field => Number(field.value));
  }
  schedule.shipments = Array.from(byId("shipment-dates").children, group => ({
    label: group.querySelector("legend").textContent,
    status: group.querySelector("select").value,
    carrier: group.querySelector('[data-shipping-field="carrier"]').value.trim(),
    tracking: group.querySelector('[data-shipping-field="tracking"]').value.trim(),
    shippedDate: group.querySelector('[data-deadline="shippedDate"]:enabled')?.value || "",
    delivery: group.querySelector('[data-deadline="delivery"]').value,
    ship: group.querySelector('[data-deadline="ship"]').value,
  }));
  return schedule;
}

function previewSchedule() {
  const preview = byId("schedule-preview");
  preview.replaceChildren();
  try {
    const schedule = scheduleFromForm();
    const blockers = readiness(scheduledJob, schedule);
    const plan = planSchedule(schedule, blockers);
    byId("schedule-readiness").textContent = blockers.length ? blockers.map(([name]) => name).join(" · ") : "No known blockers.";
    const start = schedule.start ? "Start override " + schedule.start + " · estimated " + (plan.estimatedStart || "unknown")
      : "Estimated start " + (plan.start || "pending dates or hours");
    preview.append(element("strong", start));
    for (const shipment of plan.shipments) {
      preview.append(element("p", shipment.label + " · estimated ship by " + (shipment.estimate || "awaiting delivery date") +
        (shipment.ship ? " · override " + shipment.ship : "")));
    }
    for (const warning of plan.warnings) preview.append(element("p", warning, "loss"));
    if (scheduledJob.schedule && JSON.stringify(schedule) !== originalScheduleForm) {
      preview.append(element("p", "Unsaved scheduling changes", "hint"));
    }
    return { schedule, plan };
  } catch (error) {
    preview.textContent = error.message;
  }
}


byId("calendar-filter").onchange=renderCalendar;
function renderCalendar() {
  const today = quoteDate();
  const events = [];
  const plans = [];
  const jobs = byId("calendar-jobs");
  jobs.replaceChildren();
  const queue=byId("calendar-filter").value;
  const history=queue==="history";
  const groups={"Start this week":[],"Ship this week":[],Blocked:[]};
  for (const item of workspace.quotes) {
    const stage = quoteWorkflowStage(item);
    if (!["accepted", "completed"].includes(stage)) continue;
    const schedule = item.schedule ?? scheduleDefaults(item);
    const blockers=readiness(item,schedule);
    const plan=planSchedule(schedule,blockers);
    const summaryWeek=triage(today,stage,schedule,plan,blockers);
    const link=text=>jobLink(item,item.input.product+" · "+text);
    if(summaryWeek.start) groups["Start this week"].push(link(summaryWeek.start));
    for(const s of summaryWeek.shipments) groups["Ship this week"].push(link(s.label+" · "+s.due));
    if(summaryWeek.blocked.length) groups.Blocked.push(link(summaryWeek.blocked.join(" · ")));
    const notes = [];
    if (stage === "accepted") {
      if (plan.start && !schedule.started) events.push({ day: plan.start, label: "Start", item });
      if (plan.days.length) plans.push(plan);
      if (!schedule.started && plan.start && plan.start < today) notes.push("Start date passed");
    }
    for (const shipment of plan.shipments) {
      const suffix = plan.shipments.length > 1 ? " · " + shipment.label : "";
      if (shipment.shippedDate) events.push({day:shipment.shippedDate,label:"Shipped"+suffix,item});
      if (shipment.status === "delivered") continue;
      if (shipment.delivery) events.push({ day: shipment.delivery, label: "Deliver" + suffix, item });
      else notes.push(shipment.label + " · awaiting delivery date");
      if (shipment.status === "shipped") continue;
      if (shipment.due) events.push({ day: shipment.due, label: (shipment.status==="packed"?"Ship (packed)":"Ship") + suffix, item });
      if (shipment.due && shipment.due < today) notes.push("Ship date passed" + suffix);
    }
    if(history ? stage!=="completed" : !summaryWeek.inQueue) continue;
    const due=dueWork(stage,schedule,plan,today);
    if((queue==="start"&&!due.start)||(queue==="ship"&&!due.shipments.length)) continue;
    const dates = plan.shipments.map(shipmentSummary);
    const summary = [quoteStageLabels[stage],productionProgress(item), item.input.customer?.name, plan.start && "Start by " + plan.start, ...dates].filter(Boolean);
    const row = record(item.input.product, summary.join(" · "), [
      action(item.schedule ? "Edit schedule" : "Set schedule", () => editSchedule(item)),
      jobLink(item,"View job"),
    ]);
    if (stage === "accepted") notes.push(...plan.warnings);
    if (notes.length) row.querySelector(".record-identity > div").append(element("p", notes.join(" · "), "loss"));
    jobs.append(row);
  }
  if (!jobs.childElementCount) jobs.append(element("p", history?"No completed jobs.":queue==="active"?"No active jobs or pending shipments.":"No jobs due for this selection.", "hint"));
  byId("calendar-triage").replaceChildren(...Object.entries(groups).map(([label,buttons])=>{
    const section=element("section");
    section.append(element("h3",label+" ("+buttons.length+")"),...buttons);
    return section;
  }));
  const grid = byId("month-grid");
  grid.replaceChildren(...dayNames.map(name => element("strong", name)));
  byId("calendar-month").textContent = new Date(calendarMonth + "T00:00:00Z").toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
  events.sort((a, b) => a.day.localeCompare(b.day));
  for (let day = calendarMonth; day.slice(0, 7) === calendarMonth.slice(0, 7); day = shiftDay(day, 1)) {
    const cell = element("div", null, "calendar-day");
    if (day === calendarMonth) cell.style.gridColumnStart = weekday(day) + 1;
    if (day === today) cell.setAttribute("aria-current", "date");
    cell.append(element("strong", String(Number(day.slice(-2)))));
    for (const event of events.filter(entry => entry.day === day)) {
      const button = jobLink(event.item,event.label + " · " + event.item.input.product);
      button.setAttribute("aria-label", day + " " + button.textContent);
      cell.append(button);
    }
    grid.append(cell);
  }
  const agenda = byId("calendar-agenda");
  agenda.replaceChildren();
  for (const event of events.filter(entry => entry.day < shiftDay(today, 7))) {
    const label = (event.day < today ? "Overdue · " : "") + event.day + " · " + event.label + " · " + event.item.input.product;
    agenda.append(jobLink(event.item,label));
  }
  if (!agenda.childElementCount) agenda.append(element("p", "No upcoming or overdue dates.", "hint"));
  const capacity = byId("calendar-capacity");
  capacity.replaceChildren(element("p", "Estimated hours are split evenly across scheduled shop sessions. Jobs missing dates or hours are excluded.", "hint"));
  if (!capacityEdited) {
    for (const key of ["labor", "machine"]) byId("weekly-" + key).value = workspace.capacity?.[key] ?? "";
  }
  for (const [week, load] of weeklyLoad(plans)) {
    const labels = ["labor", "machine"].map(key => {
      const limit = workspace.capacity?.[key];
      return key + " " + displayActualQuantity(load[key]) + " h" + (limit == null ? " · capacity unset" : " of " + limit + " h");
    });
    const over = ["labor", "machine"].some(key => workspace.capacity?.[key] != null && load[key] > workspace.capacity[key]);
    capacity.append(element("p", (over ? "Over capacity · " : "") + "Week of " + week + " · " + labels.join(" · "), over ? "loss" : "hint"));
  }
}

for (const [key, label] of Object.entries(hourLabels)) {
  const field = element("label", label);
  const input = element("input");
  Object.assign(input, { type: "number", min: "0", max: key === "dry" ? "365" : "10000", step: key === "dry" ? "1" : "any", name: key });
  field.append(input);
  byId("schedule-hours").append(field);
}
for (const [key, label] of [["shop", "Shop workdays"], ["pickup", "Carrier pickup days"]]) {
  const group = element("fieldset", null, "schedule-group");
  group.append(element("legend", label));
  dayNames.forEach((day, index) => {
    const field = element("label", null, "check-label");
    const input = element("input");
    Object.assign(input, { type: "checkbox", name: key, value: index });
    field.append(input, day);
    group.append(field);
  });
  byId("schedule-days").append(group);
}
byId("calendar-today").addEventListener("click", () => {
  calendarMonth = quoteDate().slice(0, 7) + "-01";
  renderCalendar();
});
for (const [id, offset] of [["prev-month", -1], ["next-month", 32]]) {
  byId(id).addEventListener("click", () => {
    calendarMonth = shiftDay(calendarMonth, offset).slice(0, 7) + "-01";
    renderCalendar();
  });
}
byId("schedule-cancel").addEventListener("click", () => byId("schedule-dialog").close());
scheduleForm.addEventListener("input", previewSchedule);
scheduleForm.addEventListener("submit", async event => {
  event.preventDefault();
  const result = previewSchedule();
  if (!result) return;
  const { schedule, plan } = result;
  schedule.startBy = plan.start;
  schedule.shipBy = plan.shipments.map(row => row.due);
  try {
    const quotes = workspace.quotes.map(item => item.id === scheduledJob.id ? { ...item, schedule } : item);
    await persist({ ...workspace, quotes }, "Schedule saved.");
    byId("schedule-dialog").close();
  } catch (error) {
    byId("schedule-error").textContent = error.message;
  }
});
for (const key of ["labor", "machine"]) {
  byId("weekly-" + key).addEventListener("input", () => {
    capacityEdited = true;
    byId("calendar-status").textContent = "";
  });
}
byId("save-capacity").addEventListener("click", safely(async () => {
  const capacity = {};
  for (const key of ["labor", "machine"]) {
    const field = byId("weekly-" + key);
    if (!field.reportValidity()) return;
    capacity[key] = field.value === "" ? null : field.valueAsNumber;
  }
  await persist({ ...workspace, capacity });
  capacityEdited = false;
  byId("calendar-status").textContent = "Weekly capacity saved.";
}));

// Bookkeeping projects job events directly so they never need a second cash entry.
function openMaterialExpense(item,historical){
  const {entry,source}=materialPosting(workspace.transactions,item,materialSources(item));
  const order=orderId(source??{});
  const date=source?.document?receiptDate(source):receiptDate(source??{})||quoteDate();
  // The library stays mounted with its search and stock filters unchanged.
  const rows=()=>Array.from(document.querySelectorAll("[data-material-id]"));
  const index=rows().findIndex(r=>r.dataset.materialId===item.id);
  const y=window.scrollY;
  byId("book-dialog").addEventListener("close",()=>{
    const list=rows();
    const row=list.find(r=>r.dataset.materialId===item.id)??list[Math.min(index,list.length-1)];
    const prior=historical&&Array.from(row?.querySelectorAll("[data-posting-id]")??[]).find(b=>b.dataset.postingId===historical.id);
    if(prior)prior.closest("details").open=true;
    const target=prior||row?.querySelector(".material-posting button")||byId("material-search");
    window.scrollTo(0,y);
    target.focus({preventScroll:true});
    target.scrollIntoView({block:"nearest"});
  },{once:true});
  editBook(historical??entry??{
    materialExpenseId:order||"material-expense:"+item.id,kind:order?"Purchase":"Expense",
    category:"Materials",cents:source?.charges?.total??item.cost,date,
    paid:source?.document&&!source.charges?.evidence?"":date,vendor:source?.vendor,order:source?.order
  });
}

function registerRows() {
  const rows=[...workspace.transactions,...workspace.quotes.flatMap(paymentRows)];
  for(const job of workspace.quotes) {
    if(quoteWorkflowStage(job)==="completed" && !quotePayments(job).length && orderPaymentTotal(job)>0 && !job.unpaidConfirmed)
      rows.push({kind:"Check unpaid job",job:job.id,review:true,files:[],cents:0});
  }
  const links=new Map((workspace.bank?.lines??[]).filter(l=>l.link?.entry).map(l=>[l.link.entry,l]));
  return rows.map(r=>links.has(r.id)?{...r,matched:true,bankLine:links.get(r.id)}:r);
}

function bookEntries() {
  const filters=Object.fromEntries(new FormData(byId("book-filters")));
  const missing=byId("missing").getAttribute("aria-pressed")==="true";
  return registerRows().filter(r=>!missing||(["Expense","Purchase"].includes(r.kind)&&!r.files?.length)).map(row=>{
    const job=workspace.quotes.find(j=>j.id===row.job);
    const sourceAccount=workspace.bank?.accounts.find(a=>a.id===row.bankLine?.account)?.label;
    return {...row,sourceAccount,customer:job?.input.customer?.name||"",product:job?.input.product||"",event:row.paid||row.date||""};
  }).filter(row=>contributesTo(row,filters.metric)&&(!filters.from||!row.event||row.event>=filters.from)&&(!filters.through||row.event<=filters.through)&&
    (!filters.month||row.event.startsWith(filters.month))&&
    (!filters.reconciliation||filters.reconciliation===(row.personal?"personal":row.bankLine?"linked":row.matched?"manual":"pending"))&&
    (row.sourceAccount||row.account||"").toLowerCase().includes(filters.account.trim().toLowerCase())&&
    [row.category,...(row.splits??[]).map(s=>s.category)].some(v=>(v||"").toLowerCase().includes(filters.category.trim().toLowerCase()))&&
    ["vendor","customer","product"].every(k=>(row[k]||"").toLowerCase().includes(filters[k].trim().toLowerCase())) &&
    (filters.view!=="Needs review"||needsReview(row))).sort((a,b)=>b.event.localeCompare(a.event));
}

function renderBooks() {
  bankUI.render();
  byId("book-account-options").replaceChildren(...(workspace.bank?.accounts??[]).map(a=>new Option(a.label,a.label)));
  const rows=bookEntries();
  const month=byId("book-filters").elements.view.value==="Month-end review";
  byId("statement").hidden=!month;
  const sum=fn=>rows.reduce((s,r)=>s+fn(r),0);
  const total=sum(cash);
  const metric=byId("book-filters").elements.metric.value;
  const metrics=metric?{[({revenue:"Revenue after refunds",expenses:"Expenses after supplier refunds",net:"Net cash"})[metric]]:sum(r=>cashBreakdown(r)[metric])}:{
    "Sales before tax":sum(r=>cash(r)&&["Payment","Income"].includes(r.kind)?r.cents-(r.tax||0):0),
    "Sales tax":sum(r=>cash(r)&&["Payment","Income"].includes(r.kind)?r.tax||0:0),
    "Customer refunds":sum(r=>r.kind==="Customer refund"&&!r.review?r.cents:0),
    "Processing fees":sum(r=>r.paid&&!r.review?r.fee||0:0),
    "Net deposits":sum(r=>r.index!=null?cash(r):0),"Net cash":total
  };
  byId("book-summary").textContent=Object.entries(metrics).map(([k,v])=>k+" "+formatMoney(v)).join(" · ");
  const reviewCount=byId("book-review-count");
  reviewCount.textContent="Needs review ("+rows.filter(needsReview).length+")";
  reviewCount.setAttribute("aria-pressed",String(byId("book-filters").elements.view.value==="Needs review"));
  const net=byId("statement-net").value;
  byId("statement-gap").textContent=rows.filter(r=>!r.files.length).length+" without documents · "+
    rows.filter(r=>r.paid&&!r.matched).length+" unmatched · "+(net?"Difference "+formatMoney(Math.round(Number(net)*100)-total):"Enter statement change for the filtered dates.");
  byId("book-feedback").textContent="";
  const list=byId("book-rows");
  list.replaceChildren();
  for(const row of rows){
    const job=workspace.quotes.find(j=>j.id===row.job);
    const buttons=[];
    const review=needsReview(row);
    const evidence=row.reports?.map(r=>r.charges.evidence).filter(Boolean).join(" · ");
    const reason=review ? row.issue || (row.id?"Earlier payment needs verification":"Completed without payment history") : "";
    if(row.id) buttons.push(action(!review?"Details":row.reports?"Confirm payment details":"Verify payment",()=>editBook(row,review&&byId("book-filters").elements.view.value==="Needs review")));
    else buttons.push(action("Record payment",()=>requestQuotePayment(job)));
    if(row.id && review && !row.date) buttons.push(element("span","Missing date","loss"));
    if(!row.id) buttons.push(reviewUnpaid(job));
    if(row.bankLine)buttons.push(action("Bank evidence",()=>bankUI.evidence(row.bankLine.id)));
    if(job) buttons.push(jobLink(job,"Open job"));
    if(row.kind==="Payment") buttons.push(action("Receipt",()=>openReceipt(job,row.index,"books-view")));
    for(const f of row.files) buttons.push(action(f.name,async()=>download(f.name,"application/octet-stream",await documentBytes(f.id))));
    const stock=workspace.materials.filter(m=>materialSources(m).some(s=>row.kind==="Purchase"&&orderId(s)&&orderId(s)===orderId(row)));
    for(const m of stock) buttons.push(action(m.name,()=>{showView("library-view");editMaterial(m)}));
    for(const q of workspace.quotes.filter(q=>q.actualJob&&stock.length&&materialParts(jobEconomics(q).actual.lines).some(line=>stock.some(m=>m.id===line.material?.id))))
      buttons.push(action("Actuals · "+q.input.product,()=>openQuoteUsage(q)));
    list.append(record([row.kind, row.id?formatMoney(row.cents):formatMoney(orderPaymentTotal(job))+" due",row.vendor,row.order,row.customer,row.product].filter(Boolean).join(" · "),
      [metric&&"Included "+formatMoney(cashBreakdown(row)[metric]),row.event,row.category,row.splits?.map(s=>s.category+" "+formatMoney(s.cents)).join(" / "),row.personal?"Paid personally":row.sourceAccount||row.account,row.bankLine&&("Statement "+row.bankLine.posted+" · "+row.bankLine.description),review?"Needs review":!row.paid?"Unpaid":row.matched?"Matched":"Unmatched",
        reason,review&&evidence,row.pendingEvidence?"Previous confirmation still applies":"",month&&!row.files.length?"Missing evidence":"",row.fee?"Fee "+formatMoney(row.fee):""].filter(Boolean).join(" · "),buttons));
  }
  if(!rows.length) list.append(element("p","No entries in this view."));
}

function editBook(row={},queue=false) {
  const advance=byId("book-next");
  advance.hidden=!queue;
  const ids=queue?bookEntries().filter(r=>r.id&&needsReview(r)).map(r=>r.id):[];
  const start=ids.indexOf(row.id)+1;
  const initial=workspace;
  if(row.id)row={...row,...registerRows().find(record=>record.id===row.id)};
  const form=byId("book-form"), fields=form.elements, dialog=byId("book-dialog");
  form.reset();
  const event=row.index!=null;
  byId("book-title").textContent=row.id?"Review "+row.kind.toLowerCase():"Record transaction";
  byId("book-error").textContent="";
  const info=byId("book-source");
  info.replaceChildren();
  for (const file of row.files ?? []) {
    info.append(action("Download " + file.name, async () =>
      download(file.name, "application/octet-stream", await documentBytes(file.id))));
  }
  for(const report of row.reports||[]) info.append(element("p",report.document+" · "+
    ["subtotal","discount","shipping","tax","fee","total"].map(k=>k+" "+(report.charges[k]==null?"—":formatMoney(report.charges[k]))).join(" · ")+
    " · "+(report.charges.evidence||"No payment evidence detected")));
  if(row.reports){
    const {subtotal,shipping=0,tax=0,fee=0,discount=0}=row.charges;
    if(subtotal!=null) info.append(element("p","Calculated invoice total · "+formatMoney(subtotal+shipping+tax+fee-discount)+" (missing charges treated as zero for comparison)"));
  }
  if(row.issue) info.append(element("strong",row.issue));
  if(row.reports) info.append(element("p","Enter the final invoice total including supplier fees. Check any missing charges against the original. Leave payment date empty until paid."));
  if(row.pendingEvidence) info.append(element("p","Last confirmed · "+formatMoney(row.cents)+" · "+(row.paid||"Unpaid")+". Changing financial details clears the statement match."));
  for(const prior of row.history||[]) info.append(element("p","Previous amount · "+formatMoney(prior.cents)+" · "+(prior.paid||"Unpaid")));
  const jobs=workspace.quotes.filter(q=>["accepted","completed","cancelled"].includes(quoteWorkflowStage(q)));
  choices(fields.job,"No linked job",jobs.map(q=>[[q.input.product,q.input.customer?.name,q.savedAt?.slice(0,10),q.cancelledAt?"Cancelled":formatMoney(balanceAfter(orderPaymentTotal(q),quotePayments(q)))+" due"].filter(Boolean).join(" · "),q.id]));
  const defaults=row.id?row:{date:quoteDate(),paid:quoteDate(),kind:"Expense",category:"Other",...row};
  for(const key of ["kind","job","date","paid","category","vendor","order","account","cents","tax","fee"]){
    const f=fields.namedItem(key);
    const v=defaults[key]??(key==="tax"?row.charges?.tax:null);
    f.value=v==null?"":["cents","tax","fee"].includes(key)?v/100:v;
    f.disabled=(event&&!["tax","fee","category"].includes(key)) || (!!row.id&&key==="kind") ||
      (["vendor","order"].includes(key)&&!!row.reports);
  }
  fields.personal.checked=!!row.personal;
  fields.splits.value=(row.splits??[]).map(s=>s.category+" = "+(s.cents/100).toFixed(2)).join("\n");
  fields.matched.checked=!!row.matched;
  fields.matched.disabled=!!row.bankLine;
  if(row.reports&&!row.order)fields.order.disabled=false;
  const supplier=!!row.reports;
  byId("book-unpaid").hidden=!supplier;
  const syncPayment=()=>{
    const personal=!event&&["Expense","Purchase"].includes(fields.kind.value);
    byId("book-personal").hidden=!personal;
    byId("book-split").hidden=event||fields.kind.value.startsWith("Owner ")||fields.kind.value==="Customer refund";
    fields.paid.disabled=event||(supplier&&fields.unpaid.checked);
    fields.paid.required=supplier&&!fields.unpaid.checked;
    fields.personal.disabled=!!row.bankLine;
    fields.matched.disabled=!!row.bankLine||personal&&fields.personal.checked||supplier&&fields.unpaid.checked;
    form.querySelector("button.primary").textContent=!supplier?"Confirm transaction":
      fields.unpaid.checked?"Save unpaid invoice":"Confirm payment details";
    for(const key of ["date","paid","cents","tax"]){
      const field=fields.namedItem(key);
      const conflict=row.issue?.includes("conflicting") && (key==="cents"||key==="tax"&&row.issue.includes("tax"));
      field.classList.toggle("review-field",supplier&&!!(conflict||field.required&&!field.value));
    }
  };
  form.oninput=syncPayment;
  syncPayment();
  fields.kind.onchange=()=>{
    if(fields.kind.value==="Customer refund") fields.category.value="Refunds";
    if(fields.kind.value==="Purchase") {fields.category.value="Materials";fields.paid.value=""}
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    const submit=form.querySelector("button.primary");
    if(submit.disabled)return;
    submit.disabled=advance.disabled=true;
    try{
      const files=[...(row.files||[])];
      for(const file of fields.files.files){
        const doc=await attach(file);
        if(!files.some(f=>f.id===doc.id)) files.push(doc);
      }
      if(initial!==workspace) throw Error("Data changed. Reopen this transaction.");
      const value=k=>fields.namedItem(k).value.trim();
      const amount=k=>value(k)?hundredths(fields.namedItem(k)):0;
      const book={category:value("category"),tax:amount("tax"),fee:amount("fee"),matched:row.bankLine?!!ledger(workspace).find(t=>t.id===row.id)?.matched:fields.matched.checked,files,review:false};
      if(!book.category) throw Error("Enter a category.");
      const kind=value("kind"),job=jobs.find(q=>q.id===value("job"));
      const next={...workspace};
      if(event||kind==="Customer refund"){
        if(!job) throw Error("Select the job to refund.");
        if(!event&&row.id) throw Error("Record a refund as a new transaction to keep the original entry.");
        const payments=[...quotePayments(job)];
        if(event) payments[row.index]={...payments[row.index],id:row.id,book};
        else {
          if(!value("paid")||value("paid")!==value("date")) throw Error("Use the actual refund date for both dates.");
          payments.push({id:crypto.randomUUID(),book,refund:true,cents:-amount("cents"),date:value("paid"),method:value("account"),reference:"Refund",additionalShippingCents:job.additionalShippingCents||0});
        }
        const updated={...job,payments};
        delete updated.payment;
        next.quotes=workspace.quotes.map(q=>q===job?updated:q);
      } else {
        const entry={...row,...book,kind,job:value("job"),date:value("date"),paid:value("paid"),vendor:value("vendor"),order:value("order"),
          cents:amount("cents"),account:value("account"),issue:""};
        for(const key of ["customer","product","event","bankLine","sourceAccount"]) delete entry[key];
        entry.personal=!byId("book-personal").hidden&&fields.personal.checked;
        entry.owner=kind.startsWith("Owner ");
        if(entry.personal)entry.matched=false;
        entry.splits=byId("book-split").hidden?[]:allocations(value("splits"),entry.cents);
        if(entry.splits.length)entry.category="Split";
        entry.id=row.id||row.materialExpenseId||(kind==="Purchase"&&orderId(entry))||crypto.randomUUID();
        if(workspace.transactions.some(t=>t.id!==row.id && (t.id===entry.id || (kind==="Purchase" && t.kind===kind && orderId(entry) && orderId(entry)===orderId(t))))) throw Error("This order already exists. Review the existing purchase.");
        if(supplier&&fields.unpaid.checked) entry.paid="";
        next.transactions=[...workspace.transactions.filter(t=>t.id!==row.id),kind==="Purchase"?confirmPurchase(row,entry):entry];
      }
      await persist(next,"Transaction saved.");
      if(queue&&e.submitter===advance){
        const pending=new Map(bookEntries().filter(r=>r.id&&needsReview(r)).map(r=>[r.id,r]));
        const following=ids.slice(start).concat(ids.slice(0,start-1)).find(id=>pending.has(id));
        const nextRow=pending.get(following)??pending.values().next().value;
        if(nextRow){
          editBook(nextRow,true);
          byId("book-title").tabIndex=-1;
          byId("book-title").focus();
          return;
        }
        dialog.close();
        byId("book-feedback").textContent="All filtered transactions reviewed. Unpaid jobs are reviewed separately.";
        byId("book-review-count").focus();
        return;
      }
      dialog.close();
      const feedback=byId("dashboard-view").hidden?"book-feedback":"dashboard-feedback";
      byId(feedback).textContent=kind+" saved · "+formatMoney(amount("cents"));
    }catch(err){byId("book-error").textContent=err.message}
    finally{submit.disabled=advance.disabled=false}
  };
  if(!dialog.open)dialog.showModal();
}
byId("book-review-count").onclick=()=>{
  const view=byId("book-filters").elements.view;
  view.value=view.value==="Needs review"?"Register":"Needs review";
  byId("book-filters").elements.metric.value="";
  renderBooks();
  byId("book-rows").querySelector("button")?.focus();
};
byId("book-add").onclick=()=>editBook();
byId("book-cancel").onclick=()=>byId("book-dialog").close();
byId("book-filters").oninput=event=>{
  const fields=event.currentTarget.elements;
  if(event.target===fields.view) fields.metric.value="";
  if(event.target===fields.metric) fields.view.value="Register";
  renderBooks();
};
byId("book-filters").onsubmit=e=>e.preventDefault();
byId("book-filters").onreset=()=>{byId("missing").setAttribute("aria-pressed","false");queueMicrotask(renderBooks)};
byId("statement-net").oninput=renderBooks;
function exportBooks(categories){
  const rows=bookEntries().filter(r=>r.id);
  const totals=new Map();
  for(const r of rows)for(const [category,value] of categoryAmounts(r)) totals.set(category,(totals.get(category)||0)+value);
  const data=categories?[["Category","Signed total including personally paid USD"],...Array.from(totals,([k,v])=>[k,v/100])]:
    [["ID","Transaction date","Paid","Type","Category","Vendor","Order","Customer","Job","Job ID","Account","Total USD","Tax","Fee","Net cash","Status","Matched","Documents","Statement ID","Personal","Category splits"],
      ...rows.map(r=>[r.id,r.date,r.paid,r.kind,r.category,r.vendor,r.order,r.customer,r.product,r.job,r.sourceAccount||r.account,r.cents/100,(r.tax||0)/100,(r.fee||0)/100,cash(r)/100,needsReview(r)?"Review":"Confirmed",!!r.matched,r.files.map(f=>f.name).join(" | "),r.bankLine?.id,!!r.personal,r.splits?.map(s=>s.category+"="+s.cents/100).join(" | ")])];
  download(categories?"category-totals.csv":"register.csv","text/csv",csv(data));
}
byId("book-csv").onclick=()=>exportBooks(false);
byId("category-csv").onclick=()=>exportBooks(true);

function addSellingCost(cost={}){
  const row=element("fieldset",null,"book-fields");
  row.innerHTML=`<legend>Selling cost</legend>
    <label>Name<input required></label>
    <label>Cost type<select><option>Advertising</option><option>Event</option><option>Other</option></select></label>
    <label>Monthly cost (${profile(workspace).currency})<input type="number" min="0" step=".01" required></label>
    <label>Allocate by<select><option>Shared</option><option value="channel">Channel</option><option value="product">Product</option></select></label>
    <label>Assign to<select></select></label>
    <label>Acquired orders<input type="number" min="1" step="1"></label>
    <label>Available hours for event<input type="number" min="0" step="any"></label>
    <label class="check-label"><input type="checkbox"> Already in quote fees or shipping</label>`;
  const [name,kind,amount,basis,target,acquired,capacity,included]=row.querySelectorAll("input,select");
  name.value=cost.name||"";
  kind.value=cost.kind||"Advertising";
  amount.value=(cost.amount??0)/100;
  basis.value=cost.basis||"Shared";
  acquired.value=cost.acquired??"";
  capacity.value=cost.capacity??"";
  included.checked=!!cost.included;
  let previous;
  row.sync=()=>{
    for(const [field,hide] of [[acquired,kind.value!=="Advertising"],[capacity,kind.value!=="Event"],[target,basis.value==="Shared"]]){
      field.parentElement.hidden=hide;field.disabled=hide;
    }
    const values=[...new Set(Array.from(planOrders.children,r=>r.quote[basis.value]))].filter(Boolean);
    const signature=JSON.stringify([basis.value,values]);
    if(signature!==previous) choices(target,"Select",values.map(v=>[v,v]));
    previous=signature;
  };
  row.sync();target.value=cost.target||"";
  row.readCost=()=>({included:included.checked,name:name.value.trim(),kind:kind.value,amount:hundredths(amount),basis:basis.value,target:target.value,
    acquired:acquired.valueAsNumber||null,capacity:capacity.value===""?null:capacity.valueAsNumber});
  row.append(action("Remove cost",()=>{row.remove();updatePlan();byId("add-selling").focus()}));
  byId("plan-costs").append(row);
}
byId("add-selling").onclick=()=>{addSellingCost();updatePlan();byId("plan-costs").lastElementChild.querySelector("input").focus()};

// Dashboard figures and their destination filters use the same eligibility rules.
function jobPaymentsDue(item,today){
  const stage=quoteWorkflowStage(item);
  if(stage==="draft"||stage==="cancelled")return {balance:0,outstanding:false,overdue:0};
  const total=orderPaymentTotal(item);
  const balance=paymentBalance(total,quotePayments(item));
  const upfront=item.input.depositTerms?
    depositSplit(calculateQuote(item.input).customerTotalCents,item.input.depositTerms).upfront:0;
  return collectionState(item.requests,stage,total,balance,today,upfront);
}

function dashboardRegister(metric,today){
  bankUI.show("register");
  const fields=byId("book-filters").elements;
  for(const name of ["category","customer","vendor","product"]) fields.namedItem(name).value="";
  fields.view.value=metric?"Register":"Needs review";
  fields.metric.value=metric;
  fields.from.value=metric?today.slice(0,7)+"-01":"";
  fields.through.value=metric?today:"";
  showView("books-view");
  fields.view.focus();
}

function dashboardJobs(filter){
  for(const id of ["saved-quote-stage","saved-quote-actuals","saved-quote-search"]) byId(id).value="";
  byId("packed").setAttribute("aria-pressed","false");
  byId("saved-quote-payment").value=filter;
  showView("saved-view");
  byId("saved-quote-payment").focus();
}

function reviewUnpaid(item){
  return action("Confirm unpaid",()=>persist({...workspace,
    quotes:workspace.quotes.map(q=>q.id===item.id?{...q,unpaidConfirmed:true}:q)
  },"Unpaid status confirmed."));
}

function todayRow(task){
  const {kind,item,row,shipment,date}=task;
  const buttons=[];
  const details=[];
  let title;
  if(kind==="inventory"){
    const material=task.material;
    title=material.name;
    details.push(material.stock+" "+material.unit+" on hand",task.low&&"Low stock");
    if(task.restock){
      const plan=restockPlan(material,reservations(),workspace.purchaseOrders);
      details.push(plan.packs+" packs suggested",formatMoney(plan.cost)+" estimated");
      buttons.push(action(plan.drafts.length?"Open draft":"Create order",()=>{openPurchasing();startPurchase(material)}));
    }
    buttons.push(action("Record stock",()=>openStockDialog(material)));
  }else if(kind==="unsent"){
    title="Payment request to send";
    details.push(formatMoney(task.amount)+" outstanding");
    buttons.push(action("Preview payment request",()=>openPaymentRequest(item,"dashboard-view")));
  }else if(kind==="production"){
    title=runningSteps(item).length?"Timer running":"In production";
    details.push(productionProgress(item));
  }else if(kind==="review"){
    title=[row.kind,row.vendor,row.order,row.id && formatMoney(row.cents)].filter(Boolean).join(" · ");
    details.push(row.paid||row.date,row.issue||row.category);
    if(row.id) buttons.push(action("Review entry",()=>editBook(row)));
    else {
      details.push(formatMoney(orderPaymentTotal(item))+" without a recorded payment");
      buttons.push(action("Record payment",()=>requestQuotePayment(item)),reviewUnpaid(item));
    }
  }else{
    details.push(date);
    if(kind==="payment"){
      title=(task.late?(task.deposit?"Deposit overdue":"Balance overdue"):task.deposit?"Deposit requested":"Payment requested")+" · "+formatMoney(task.amount);
      if(task.followup)details.push("Follow-up due");
      buttons.push(action("Send reminder",()=>previewReminder(item,"dashboard-view")));
      if(["accepted","completed"].includes(quoteWorkflowStage(item)))buttons.push(action("Record payment",()=>{
        requestQuotePayment(item);
        quotePaymentForm.elements.namedItem("amount").value=(task.amount/100).toFixed(2);
        previewQuotePayment();
      }));
    }else{
      title=kind==="start"?"Start production":"Ship · "+shipment.label;
      if(shipment?.status==="packed") details.push("Packed");
      if(shipment && !shipment.ship) details.push("Estimated ship date");
      buttons.push(action("Edit schedule",()=>editSchedule(item)));
    }
  }
  if(item){
    details.push(item.input.product,item.input.customer?.name,item.input.customer?.reference);
    buttons.push(kind==="production"?productionLink(item,"Open checklist"):jobLink(item,"Open job"));
  }
  const entry=record(title,details.filter(Boolean).join(" · "),buttons);
  entry.dataset.task=kind;
  return entry;
}

function focusActionCenter(){
  byId("action-center").focus({preventScroll:true});
  byId("action-center").scrollIntoView({block:"start"});
}

function matchesTask(task,filter){
  if(!filter)return true;
  if(filter==="requested")return task.kind==="payment";
  if(filter==="payment")return task.late;
  if(["followup","low","restock"].includes(filter))return task[filter];
  return task.kind===filter;
}

const collapsedGroups=new Set();
function renderActionCenter(queue,today){
  const select=byId("today-filter");
  const cards=byId("dashboard-tasks");
  cards.replaceChildren();
  function choose(value){
    select.value=value;
    collapsedGroups.clear();
    display();
  }
  function display(){
    const filter=select.value;
    for(const card of cards.children)card.setAttribute("aria-pressed",String(card.dataset.filter===filter));
    byId("all-tasks").hidden=!filter;
    const tasks=queue.filter(t=>matchesTask(t,filter));
    const list=byId("today-list");
    list.replaceChildren();
    byId("today-count").textContent=tasks.length+" of "+queue.length+(queue.length===1?" task":" tasks");
    if(!tasks.length)list.append(element("p",filter?"No matching tasks.":"No pending tasks in this period."));
    for(const [name,match] of [
      ["Overdue",t=>t.date&&t.date<today],
      ["Due today",t=>t.date===today],
      ["Requests to send",t=>t.kind==="unsent"],
      ["In production",t=>t.kind==="production"],
      ["Upcoming",t=>t.date>today&&t.kind!=="payment"],
      ["Awaiting payment",t=>t.kind==="payment"&&t.date>today],
      ["Bookkeeping review",t=>t.kind==="review"],
      ["Inventory",t=>t.kind==="inventory"]
    ]){
      const rows=tasks.filter(match);
      if(!rows.length)continue;
      const group=element("details");
      group.open=!collapsedGroups.has(name);
      group.ontoggle=()=>{
        if(!group.isConnected)return;
        if(group.open)collapsedGroups.delete(name);
        else collapsedGroups.add(name);
      };
      group.append(element("summary",name+" ("+rows.length+")"),...rows.map(todayRow));
      list.append(group);
    }
  }
  for(const option of select.options){
    const key=option.value;
    if(!key)continue;
    const items=queue.filter(task=>matchesTask(task,key));
    const card=action("",()=>{
      choose(select.value===key?"":key);
      focusActionCenter();
    });
    card.dataset.filter=key;
    card.setAttribute("aria-controls","today-list");
    card.classList.toggle("has-work",items.length>0);
    card.append(element("span",items.length,"task-count"),element("span",option.textContent));
    if(key==="payment"&&items.length)card.append(element("small",formatMoney(items.reduce((sum,t)=>sum+t.amount,0))+" overdue"));
    cards.append(card);
  }
  select.onchange=()=>choose(select.value);
  byId("all-tasks").onclick=()=>{choose("");select.focus()};
  display();
}

function renderDashboard(){
  renderInsights();
  const now=new Date(), today=quoteDate(now);
  const date=byId("dashboard-date");
  date.dateTime=today;
  date.textContent=now.toLocaleDateString(undefined,{weekday:"long",month:"long",day:"numeric",year:"numeric"});
  const entries=registerRows();
  const totals=monthToDate(entries,today);
  const jobs=workspace.quotes.map(item=>({item,stage:quoteWorkflowStage(item),payment:jobPaymentsDue(item,today)}));
  const outstanding=jobs.reduce((sum,job)=>sum+job.payment.balance,0);
  const queue=dailyQueue(today,jobs,entries.filter(needsReview));
  const inventory=reservations();
  for(const material of workspace.materials){
    const low=stockPosition(material,inventory).low;
    const restock=restockPlan(material,inventory,workspace.purchaseOrders).packs>0;
    if(low||restock)queue.push({kind:"inventory",material,low,restock});
  }
  renderActionCenter(queue,today);
  const money=byId("dashboard-money");
  money.replaceChildren();
  for(const [key,label,value,note] of [
    ["revenue","Revenue",totals.revenue,"After customer refunds"],
    ["expenses","Expenses",totals.expenses,"Including processing fees"],
    ["net","Net cash flow",totals.net,"Money in less money out"],
    ["outstanding","Outstanding balances",outstanding,"All open balances"]
  ]){
    const button=action("",()=>key==="outstanding"?dashboardJobs(key):dashboardRegister(key,today));
    button.dataset.metric=key;
    button.append(element("span",label),element("strong",formatMoney(value)),element("small",note));
    money.append(button);
  }
  byId("dashboard-payment").disabled=!outstanding;
  byId("dashboard-feedback").textContent=outstanding?"":"Record payment becomes available when an accepted or completed job has a balance.";
}

byId("dashboard-quote").onclick=()=>{
  if(!confirmQuoteReplacement()) return;
  showView("quote-view");
  newQuote();
  byId("product").focus();
};
byId("dashboard-expense").onclick=()=>editBook();
byId("dashboard-material").onclick=()=>{
  showView("library-view");
  if(materialForm.hidden) byId("open-material-form").click();
  else materialForm.elements.namedItem("name").focus();
};
byId("dashboard-payment").onclick=()=>{
  dashboardJobs("outstanding");
  const jobs=workspace.quotes.filter(item=>jobPaymentsDue(item,quoteDate()).outstanding);
  if(jobs.length===1)requestQuotePayment(jobs[0]);
  else byId("payment-filter-feedback").textContent="Choose Record payment on the matching order.";
  byId("payment-filter-feedback").hidden=jobs.length<2;
};

function refreshDashboardDay(){
  if(!byId("dashboard-view").hidden && byId("dashboard-date").dateTime!==quoteDate()) renderDashboard();
}
document.addEventListener("visibilitychange",refreshDashboardDay);
setInterval(refreshDashboardDay,60000);

// Purchase orders track commitments. Only a confirmed receipt changes physical stock.
const purchaseForm=byId("po-form");
const poFields=purchaseForm.elements;
const poLines=byId("po-lines");
const poDialog=byId("po-dialog");
let editingPurchase=null;

function linkedPurchase(source){
  if(!source||!orderId(source)) return null;
  return workspace.purchaseOrders.find(order=>order.status!=="draft" && orderId(order)===orderId(source));
}

function purchaseTotal(order){
  return order.lines.reduce((sum,line)=>sum+line.cost,order.shipping);
}

function supplierFor(item){
  return workspace.purchaseOrders.find(o=>o.status!=="cancelled" && o.lines.some(l=>l.materialId===item.id))?.vendor ||
    materialSources(item).filter(s=>s.vendor).at(-1)?.vendor||"";
}

function restockItems(){
  return workspace.materials.filter(item=>restockPlan(item,reservations(),workspace.purchaseOrders).packs>0);
}

function openPurchasing(){
  showView("library-view");
  const panel=byId("purchasing");
  panel.open=true;
  panel.querySelector("summary").focus();
  panel.scrollIntoView({block:"start"});
}

function renderPurchasing(){
  const list=byId("restock-list");
  const orders=workspace.purchaseOrders;
  const suggestions=restockItems();
  const incoming=orders.filter(openPurchase);
  byId("po-count").textContent=" · "+suggestions.length+" to restock · "+incoming.length+" incoming";
  list.replaceChildren();
  const grouped=new Map();
  for(const item of suggestions){
    const vendor=supplierFor(item);
    if(!vendor || restockPlan(item,reservations(),orders).drafts.length) continue;
    if(!grouped.has(vendor)) grouped.set(vendor,[]);
    grouped.get(vendor).push(item);
  }
  for(const [vendor,items] of grouped){
    if(items.length<2) continue;
    const estimate=items.reduce((sum,item)=>sum+restockPlan(item,reservations(),orders).cost,0);
    list.append(record(vendor+" · "+items.length+" materials",formatMoney(estimate)+" before shipping and tax",[
      action("Review together",()=>{editPurchase();for(const item of items) addPurchaseLine(item)})
    ]));
  }
  for(const item of suggestions){
    const plan=restockPlan(item,reservations(),orders);
    const detail=[supplierFor(item),plan.position.reserved+" reserved",item.stock+" on hand",
      plan.incoming+" incoming","threshold "+(item.lowStock||"0"),plan.packs+" × "+item.purchase+" "+item.unit,
      formatMoney(plan.cost)+" estimated"].filter(Boolean).join(" · ");
    const buttons=[action(plan.drafts.length?"Open draft":"Create order",()=>startPurchase(item))];
    if(item.link){
      const link=element("a","Supplier");
      link.href=item.link;
      link.target="_blank";
      link.rel="noopener noreferrer";
      buttons.push(link);
    }
    const draft=orders.find(o=>o.status==="draft"&&supplierFor(item)&&o.vendor===supplierFor(item));
    if(draft&&!plan.drafts.length) buttons.unshift(action("Add to "+draft.order,()=>{
      editPurchase(draft);
      addPurchaseLine(item);
    }));
    list.append(record(item.name+" · order "+plan.amount+" "+item.unit,detail,buttons));
  }
  if(!suggestions.length) list.append(element("p","No additional purchases suggested.","hint"));
  if(workspace.materials.some(m=>stockPosition(m,reservations()).unknown))
    list.append(element("p","Resolve incompatible reservation units in the library before ordering those materials.","loss"));
  const filter=byId("po-filter").value;
  const target=byId("po-list");
  target.replaceChildren();
  for(const order of orders){
    const active=openPurchase(order)||order.status==="draft";
    if(filter!=="all" && (filter==="open")!==active) continue;
    const buttons=[];
    if(order.status==="draft") buttons.push(action("Edit draft",()=>editPurchase(order)));
    if(openPurchase(order)) buttons.push(action("Receive stock",()=>editPurchase(order,true)));
    buttons.push(action("Export CSV",()=>exportPurchase(order)));
    const transaction=workspace.transactions.find(t=>t.kind==="Purchase" && orderId(t)===orderId(order));
    if(transaction) buttons.push(action("View purchase",()=>{showView("books-view");editBook(transaction)}));
    else if(order.status!=="draft"&&order.status!=="cancelled") buttons.push(action("Record purchase",()=>{
      showView("books-view");
      editBook();
      const fields=byId("book-form").elements;
      fields.kind.value="Purchase";
      fields.kind.onchange();
      for(const key of ["vendor","order","date"]) fields.namedItem(key).value=order[key];
      fields.cents.value=purchaseTotal(order)/100;
    }));
    if(active) buttons.push(action(order.status==="partial"?"Cancel remainder":"Cancel order",async()=>{
      if(!window.confirm("Cancel "+order.order+"? Received stock and bookkeeping records will be kept.")) return;
      await savePurchase({...order,status:"cancelled"},workspace.materials,"Order cancelled.");
    }));
    const status={draft:"Draft",ordered:"Ordered",partial:"Partially received",received:"Received",cancelled:"Cancelled"}[order.status];
    const row=record(order.vendor+" · "+order.order+" · "+status,[order.date,formatMoney(purchaseTotal(order)),
      order.expected&&"Expected "+order.expected].filter(Boolean).join(" · "),buttons);
    const details=row.querySelector(".record-identity > div");
    for(const line of order.lines) details.append(element("p",line.name+" · "+line.received+" of "+line.amount+" "+line.unit+" received · "+formatMoney(line.cost)));
    if(transaction && transaction.cents!==purchaseTotal(order))
      details.append(element("p","Bookkeeping total "+formatMoney(transaction.cents)+" differs from the order estimate. Review the purchase.","loss"));
    if(openPurchase(order)&&order.expected&&order.expected<quoteDate()) details.append(element("p","Delivery overdue","loss"));
    target.append(row);
  }
  if(!target.children.length) target.append(element("p","No orders in this view.","hint"));
}

function startPurchase(item){
  const draft=workspace.purchaseOrders.find(o=>o.status==="draft"&&o.lines.some(l=>l.materialId===item.id));
  editPurchase(draft);
  if(!draft) addPurchaseLine(item);
}

function addPurchaseLine(item,line){
  if([...poLines.children].some(row=>row.dataset.id===item.id)){
    byId("po-error").textContent="This material is already listed. Change its quantity instead.";
    return;
  }
  byId("po-error").textContent="";
  const receiving=editingPurchase.receiving;
  const plan=restockPlan(item,reservations(),workspace.purchaseOrders);
  const original=line||{materialId:item.id,name:item.name,unit:item.unit,received:"0",
    amount:plan.packs?plan.amount:item.purchase,cost:plan.packs?plan.cost:item.cost};
  if(!poFields.vendor.value) poFields.vendor.value=supplierFor(item);
  const row=element("fieldset",null,"book-fields");
  row.dataset.id=item.id;
  row.append(element("legend",original.name+" · "+original.unit));
  const input=(title,value,step,min)=>{
    const label=element("label",title);
    const field=element("input");
    Object.assign(field,{value,type:"number",min,step,required:true});
    label.append(field);
    row.append(label);
    return field;
  };
  const remaining=remainingOrderQuantity(original);
  if(receiving) row.append(element("span",original.received+" received · "+remaining+" outstanding"));
  const amount=input(receiving?"Received now":"Quantity ordered",receiving?"0":original.amount,"0.000001",receiving?"0":"0.000001");
  if(receiving){
    amount.max=remaining;
    amount.disabled=remaining==="0";
    row.append(action("Receive remaining",()=>{amount.value=remaining;updatePurchaseTotal()}));
    row.read=()=>[item.id,amount.value||"0"];
  }else{
    const cost=input("Line total ("+profile(workspace).currency+")",original.cost/100,"0.01","0");
    amount.oninput=()=>{cost.value=(Math.round(item.cost*Number(amount.value)/Number(item.purchase))/100).toFixed(2)};
    row.append(element("span","Library rate · "+formatMoney(item.cost)+" per "+item.purchase+" "+item.unit,"hint"),
      action("Remove",()=>{row.remove();updatePurchaseTotal()}));
    row.read=()=>({...original,amount:amount.value,cost:hundredths(cost)});
  }
  poLines.append(row);
  updatePurchaseTotal();
}

function updatePurchaseTotal(){
  const output=byId("po-total");
  try{
    const lines=Array.from(poLines.children,r=>r.read());
    if(editingPurchase.receiving){
      const selected=lines.filter(([,v])=>Number(v)>0);
      output.textContent=selected.length?selected.map(([id,v])=>{
        const item=workspace.materials.find(m=>m.id===id);
        return item.name+" · on hand after receipt "+Number((Number(item.stock)+Number(v)).toFixed(6))+" "+item.unit;
      }).join(" · "):"Enter quantities delivered in this shipment.";
    }else{
      output.textContent="Estimated order total · "+formatMoney(purchaseTotal({lines,shipping:hundredths(poFields.shipping)}));
    }
  }catch{output.textContent="Check quantities and amounts."}
}

function editPurchase(order=null,receiving=false){
  editingPurchase={order,receiving,base:workspace};
  poLines.replaceChildren();
  purchaseForm.reset();
  byId("po-error").textContent="";
  byId("po-heading").textContent=receiving?"Receive stock · "+order.order:order?"Edit purchase order":"New purchase order";
  byId("po-help").textContent=receiving?"Record only what arrived. This updates stock and the outstanding quantities. Payments are recorded in Bookkeeping.":
    "Use the supplier’s order number for invoice matching. Mark ordered after placing the order externally. Changing quantity recalculates the line total from the library rate. You can edit it.";
  byId("po-picker").hidden=receiving;
  byId("po-draft").hidden=receiving;
  byId("po-confirm").textContent=receiving?"Save receipt":"Mark ordered";
  byId("po-confirm").value=receiving?"receive":"ordered";
  const defaults=order||{vendor:"",date:quoteDate(),order:"PO-"+crypto.randomUUID().slice(0,8).toUpperCase(),shipping:0};
  for(const key of ["vendor","order","date","expected","shipping"]){
    const field=poFields.namedItem(key);
    field.value=key==="shipping"?defaults.shipping/100:defaults[key]||"";
    field.disabled=receiving;
  }
  const vendors=new Set([...workspace.materials.map(supplierFor),...workspace.purchaseOrders.map(o=>o.vendor)].filter(Boolean));
  byId("po-vendors").replaceChildren(...Array.from(vendors,v=>new Option(v,v)));
  choices(byId("po-material"),"Choose a material",workspace.materials.map(m=>[materialOptionLabel(m),m.id]));
  for(const line of order?.lines||[]) addPurchaseLine(workspace.materials.find(m=>m.id===line.materialId),line);
  updatePurchaseTotal();
  poDialog.showModal();
}

async function savePurchase(order,materials,message){
  const purchaseOrders=[order,...workspace.purchaseOrders.filter(o=>o.id!==order.id)];
  await persist({...workspace,purchaseOrders,materials});
  byId("po-filter").value=order.status==="draft"||openPurchase(order)?"open":"history";
  renderPurchasing();
  if(materialImports.length) renderMaterialImports();
  byId("po-feedback").textContent=message;
  byId("purchasing").open=true;
}

function exportPurchase(order){
  download("purchase-order.csv","text/csv",csv([
    ["Supplier","Order","Date","Expected","Status"],[order.vendor,order.order,order.date,order.expected,order.status],
    [],["Material","Unit","Ordered","Received","Line total "+profile(workspace).currency],
    ...order.lines.map(l=>[l.name,l.unit,l.amount,l.received,(l.cost/100).toFixed(2)]),
    ["Shipping, tax and fees","","","",(order.shipping/100).toFixed(2)],
    ["Order total","","","",(purchaseTotal(order)/100).toFixed(2)]
  ]));
}

byId("po-new").onclick=()=>editPurchase();
byId("po-filter").onchange=renderPurchasing;
byId("po-close").onclick=()=>poDialog.close();
byId("po-add").onclick=()=>{
  const item=workspace.materials.find(m=>m.id===byId("po-material").value);
  if(item) addPurchaseLine(item);
  else byId("po-error").textContent="Choose a material first.";
};
purchaseForm.oninput=updatePurchaseTotal;
purchaseForm.onsubmit=async event=>{
  event.preventDefault();
  const {order,receiving,base}=editingPurchase;
  const submit=event.submitter||byId("po-confirm");
  if(purchaseForm.dataset.saving) return;
  purchaseForm.dataset.saving="true";
  try{
    if(base!==workspace) throw Error("Data changed. Reopen the purchase order.");
    const lines=Array.from(poLines.children,row=>row.read());
    if(receiving){
      const result=receivePurchase(order,workspace.materials,new Map(lines));
      await savePurchase(result.order,result.materials,result.order.status==="received"?"Order received. Stock updated.":"Partial receipt saved. Remaining quantities are still on order.");
    }else{
      if(!lines.length) throw Error("Add a material to the order.");
      const next={id:order?.id||crypto.randomUUID(),vendor:poFields.vendor.value.trim(),order:poFields.order.value.trim(),
        date:poFields.date.value,expected:poFields.expected.value,shipping:hundredths(poFields.shipping),lines,status:submit.value};
      if(next.status==="ordered"&&workspace.materials.some(m=>m.movements?.some(move=>orderId(move)===orderId(next))))
        throw Error("Stock has already been recorded for this supplier order. Check stock history before ordering.");
      await savePurchase(next,workspace.materials,next.status==="draft"?"Draft saved.":"Order marked as placed. Receive stock when it arrives.");
    }
    poDialog.close();
  }catch(error){byId("po-error").textContent=error.message}
  finally{delete purchaseForm.dataset.saving}
};

function completionDate(job){
  const stamp=job.completedAt||job.stockRecordedAt||job.actualJob?.recordedAt;
  return stamp && Number.isFinite(Date.parse(stamp))?quoteDate(new Date(stamp)):"";
}

function insightData(){
  const completed=workspace.quotes.filter(job=>quoteWorkflowStage(job)==="completed");
  const month=byId("insight-month").value;
  const product=byId("insight-product");
  const channel=byId("insight-channel");
  const options=key=>[...new Set(completed.flatMap(j=>key==="product"?(j.input.items??[j.input]).map(i=>i.product):[j.input[key]]))].filter(Boolean).sort().map(v=>[v,v]);
  choices(product,"All products",options("product"));
  choices(channel,"All channels",options("channel"));
  const selected=completed.filter(j=>(!month||completionDate(j).startsWith(month))&&
    (!product.value||(j.input.items??[j.input]).some(i=>i.product===product.value))&&(!channel.value||channel.value===j.input.channel))
    .sort((a,b)=>completionDate(b).localeCompare(completionDate(a)));
  const rows=selected.filter(j=>j.actualJob).map(job=>jobEconomics(job));
  return {rows,pending:selected.filter(j=>!j.actualJob)};
}

const signedMoney=value=>(value>0?"+":"")+formatMoney(value);
const signedMinutes=value=>(value>0?"+":"")+displayActualQuantity(value)+" min";
const marginText=value=>value==null?"—":percent.format(value);
const hourlyText=value=>value==null?"—":formatMoney(value)+"/hr";

function insightTable(label,headers,rows){
  const wrap=element("div",null,"table-scroll");
  wrap.tabIndex=0;
  wrap.setAttribute("role","region");
  wrap.setAttribute("aria-label",label);
  const table=element("table",null,"actuals-table insight-table");
  const header=table.createTHead().insertRow();
  for(const title of headers){
    const th=element("th",title);
    th.scope="col";
    header.append(th);
  }
  const body=table.createTBody();
  for(const cells of rows){
    const tr=body.insertRow();
    cells.forEach((value,i)=>{
      const cell=element(i?"td":"th");
      if(!i) cell.scope="row";
      cell.append(value);
      tr.append(cell);
    });
  }
  wrap.append(table);
  return wrap;
}

function pricingPanel(row){
  const job=row.job;
  const input=job.input;
  const panel=element("div",null,"repeat-price");
  const field=element("input");
  Object.assign(field,{type:"number",min:"0",max:"99.99",step:"0.01",required:true,value:input.targetBasisPoints/100});
  const label=element("label","Target margin (%)");
  label.append(field);
  const result=element("p");
  result.setAttribute("role","status");
  const draft=action("Start new quote",()=>{
    const repeat=repeatPrice(job,hundredths(field));
    if(!confirmQuoteReplacement()) return;
    loadQuote(repeat);
    savedEditorState="";
    showView("quote-view");
    byId("price").focus();
    byId("quote-save-status").textContent="New unsaved quote based on job actuals. Check current rates, shipping and fees before sharing.";
  });
  const updatePrice=()=>{
    try {
      if(!field.checkValidity()) throw Error("Enter a target from 0 to 99.99%.");
      const repeat=repeatPrice(job,hundredths(field));
      const gap=repeat.priceCents-input.priceCents;
      result.textContent="For "+input.quantity+" items · "+formatMoney(repeat.priceCents)+" per item · "+
        (gap?signedMoney(gap)+" vs. original":"same as original");
      draft.disabled=false;
    }catch(error){
      result.textContent=error.message;
      draft.disabled=true;
    }
  };
  field.oninput=updatePrice;
  updatePrice();
  panel.append(label,result,draft);
  return panel;
}

function insightJob(row){
  const {job}=row;
  const details=element("details",null,"secondary-actions insight-job");
  const summary=element("summary");
  const title=[job.input.product,job.input.customer?.name,job.input.customer?.reference,job.input.channel,completionDate(job)].filter(Boolean).join(" · ");
  summary.append(element("span",title),element("strong",formatMoney(row.profit)+" profit · "+marginText(row.margin),row.profit<0?"loss":""));
  details.append(summary);
  const comparison=element("dl",null,"plan-overview");
  for(const [name,value] of [
    ["Quoted profit",formatMoney(row.estimated.profitCents)],["Profit change",signedMoney(row.profitDelta)],
    ["Materials & packaging",signedMoney(row.materialDelta)],["Labor time",signedMinutes(row.laborDelta)],
    ["Machine time",signedMinutes(row.machineDelta)],["Owner earnings",hourlyText(row.hourly)],
    ["Balance due",formatMoney(row.outstanding)],...(job.input.items?[]:[["Original price per item",formatMoney(job.input.priceCents)]])
  ]){
    const fact=element("div");
    fact.append(element("dt",name),element("dd",value));
    comparison.append(fact);
  }
  details.append(comparison,element("p","Order value "+formatMoney(row.revenue)+" after sales tax · Production "+formatMoney(row.actual.productionCents)+
    " · Shipping "+formatMoney(row.shipping)+" ("+row.shippingSource+") · Fees "+formatMoney(row.fees)+" ("+row.feeSource+")","hint"));
  if(row.differences.length){
    details.append(element("h3","Usage changes"),insightTable("Usage changes",["Cost item","Quoted","Actual","Change","Cost change"],
      row.differences.map(d=>[d.label,d.quoted+" "+d.unit,d.used+" "+d.unit,
        (d.delta>0?"+":"")+displayActualQuantity(d.delta)+" "+d.unit,signedMoney(d.cost)])));
  }else details.append(element("p","Recorded usage matched the quote.","hint"));
  if(job.input.items) details.append(orderBreakdown(job.input,row.actual,row.profit,row.revenue));
  else details.append(element("h3","Price a repeat order"),pricingPanel(row),
    element("p","Uses this job’s quantities, original rates, fee terms, setup, discount and quoted shipping charge, with the seller shipping cost shown above. Later shipping charges and customer details are excluded. Review rates before reusing.","hint"));
  const controls=element("div",null,"actions");
  controls.append(action("View job costs",()=>openQuoteUsage(job)),jobLink(job,"Open job"));
  details.append(controls);
  return details;
}

function renderInsights(){
  const {rows,pending}=insightData();
  const target=byId("insight-results");
  const missing=byId("insight-pending");
  target.replaceChildren();
  missing.replaceChildren();
  byId("insight-export").disabled=!rows.length;
  byId("insight-status").textContent=rows.length+" completed "+(rows.length===1?"job":"jobs")+" with actuals · "+pending.length+" excluded without actuals";
  if(pending.length){
    const details=element("details",null,"secondary-actions");
    details.open=!rows.length;
    details.append(element("summary","Missing actuals ("+pending.length+")"));
    for(const job of pending){
      const canRecord=job.input.recipe.length>0 || !!job.unquoted?.some(e=>!e.undoneAt);
      details.append(record(job.input.product,[job.input.customer?.name,completionDate(job),!canRecord&&"No production recipe"].filter(Boolean).join(" · "),
        [canRecord?action("Record actuals",()=>openQuoteUsage(job)):jobLink(job,"Open job")]));
    }
    missing.append(details);
  }
  if(!rows.length){
    target.append(element("p","Complete a job and record its materials and time to compare profit with your quote.","hint"));
    return;
  }
  const totals=summarizeJobs(rows);
  const figures=element("dl",null,"plan-overview");
  for(const [name,value] of [
    ["Job profit",formatMoney(totals.profit)],["Margin",marginText(totals.margin)],
    ["Profit vs. quoted",signedMoney(totals.profitDelta)],["Owner earnings",hourlyText(totals.hourly)],
    ["Balance due",formatMoney(totals.outstanding)]
  ]){
    const cell=element("div");
    cell.append(element("dt",name),element("dd",value));
    figures.append(cell);
  }
  target.append(figures,element("p","Profit includes the cost of owner labor. Hourly earnings add that cost back to profit and divide by recorded owner hours. Jobs without owner time are excluded from that rate.","hint"),
    element("h3","Products by total profit"),
    insightTable("Product profitability",["Product","Jobs","Items","Profit","Per item","Margin","Owner earnings"],
      rankProducts(rows).map(p=>[p.name,String(p.count),String(p.units),formatMoney(p.profit),formatMoney(p.perItem),marginText(p.margin),hourlyText(p.hourly)])),
    element("h3","Actual versus quoted"),
    element("p","Materials and packaging "+signedMoney(totals.materialDelta)+" · Labor "+signedMinutes(totals.laborDelta)+" · Machine "+signedMinutes(totals.machineDelta)),
    element("p","Open a job to see usage changes and calculate a repeat price.","hint"));
  for(const row of rows) target.append(insightJob(row));
}

for(const id of ["insight-month","insight-product","insight-channel"]) byId(id).onchange=renderInsights;
byId("insight-clear").onclick=()=>{
  for(const id of ["insight-month","insight-product","insight-channel"]) byId(id).value="";
  renderInsights();
};
byId("insight-export").onclick=safely(()=>{
  const {rows}=insightData();
  const dollars=cents=>cents==null?"":Number((cents/100).toFixed(2));
  download("dacha-craft-profitability.csv","text/csv",csv([
    ["Completed","Job ID","Product","Channel","Quantity","Order less tax USD","Outstanding USD","Production USD","Shipping USD","Shipping source","Fees USD","Fee source","Quoted profit USD","Job profit USD","Margin %","Owner minutes","Owner USD per hour","Materials change USD","Labor change min","Machine change min","Original USD per item","Target %","Repeat USD per item"],
    ...rows.map(r=>{
      const {job}=r;
      let price;
      try {price=repeatPrice(job).priceCents} catch {price=null}
      return [completionDate(job),job.id,job.input.product,job.input.channel,job.input.quantity,dollars(r.revenue),dollars(r.outstanding),
        dollars(r.actual.productionCents),dollars(r.shipping),r.shippingSource,dollars(r.fees),r.feeSource,dollars(r.estimated.profitCents),
        dollars(r.profit),r.margin==null?"":Number((100*r.margin).toFixed(2)),r.ownerMinutes,dollars(r.hourly),dollars(r.materialDelta),
        r.laborDelta,r.machineDelta,job.input.items?"":dollars(job.input.priceCents),job.input.targetBasisPoints/100,dollars(price)];
    })
  ]));
});

byId("add-order-item").onclick=safely(()=>{
  const product=workspace.products.find(p=>p.id===byId("pick-product").value);
  if(!product) return;
  const item=productInput(product,byId("pick-variant").value);
  if(!byId("product").value.trim() && !recipe.children.length && !byId("order-extras").childElementCount){
    const base=readQuote();
    loadQuote({...base,...orderItem(item,"first"),customer:{...base.customer,...item.customer}},openQuote,true);
    return;
  }
  addOrderBox(orderItem(item,crypto.randomUUID()));
  syncCart();
  update();
  byId("order-extras").lastElementChild.querySelector("input").focus();
});
byId("remove-first").onclick=safely(()=>{
  const order=readQuote();
  const first=firstItem(order);
  const {id,description,photo,...part}=order.items[1];
  const next={...first,...part,customer:{...first.customer,description,photo}};
  if(next.shippingDestinations){
    next.shippingDestinations=next.shippingDestinations.map(d=>{
      const allocations=d.allocations.slice(1);
      return {...d,allocations:allocations.length>1?allocations:undefined,quantity:allocations.reduce((a,b)=>a+b,0)};
    });
  }
  loadQuote(combineItems(next,order.items.slice(2)),openQuote,true);
});
function variantPicker(){
  const product=workspace.products.find(p=>p.id===byId("pick-product").value);
  byId("add-order-item").disabled=!product;
  const variants=product?.variants??[];
  byId("pick-variant-label").hidden=!variants.length;
  choices(byId("pick-variant"),"Base product",variants.map(v=>[v.name,v.id]));
}

function catalogRates(input){
  const result=useCurrentRates(input);
  result.recipe=result.recipe.map(row=>{
    if(!row.material){
      if((row.shopRate||row.preset) && !shopRateCost(row.shopRate?.id??row.preset,row)) throw Error(row.label+" · check the saved shop rate.");
      return row;
    }
    const item=workspace.materials.find(m=>m.id===row.material.id);
    if(!item) throw Error(row.label+" is missing from the material library.");
    if(canonicalStockUnit(row.material.unit)===canonicalStockUnit(item.unit)) return row;
    const usage=convertStockQuantity(row.usage,row.material.unit,item.unit,9);
    return materialRow(item,{...row,usage});
  });
  return result;
}

function startProduct(product,variantId,fromCatalog=false,ratesReviewed=false){
  const input=productInput(product,variantId);
  const current=ratesReviewed?catalogRates(input):input;
  if(fromCatalog && byId("catalog-quantity").value) current.quantity=byId("catalog-quantity").valueAsNumber;
  if(current.useBatches===false) current.batch={started:current.quantity,sellable:current.quantity};
  calculateQuote(current);
  if(!confirmQuoteReplacement()) return;
  const customer=fromCatalog?workspace.customers.find(c=>c.id===byId("catalog-customer").value):
    workspace.customers.find(c=>c.id===byId("quote-customer-picker").value);
  loadQuote(defaults(profile(workspace),quoteDate(),current));
  if(customer) applyCustomerToQuote(customer);
  byId("pick-product").value=product.id;
  variantPicker();
  byId("pick-variant").value=variantId??"";
  byId("start-product-quote").disabled=false;
  savedEditorState="";
  showView("quote-view");
  byId("quantity").focus();
}

async function saveCatalogEntry(original,next,message){
  if(!workspace.products.includes(original)) throw Error("The product changed. Reopen it before saving.");
  const products=workspace.products.map(p=>p===original?next:p);
  validateCatalog(products);
  await persist({...workspace,products},message);
}

function replaceVariant(product,variant){
  const variants=[...(product.variants??[])];
  const index=variants.findIndex(v=>v.id===variant.id);
  if(index<0) variants.push(variant);
  else variants[index]=variant;
  return {...product,variants};
}

function editCatalog(product,variant=null){
  const dialog=byId("catalog-dialog"), form=byId("catalog-form"), fields=form.elements;
  const base=product.input, entry=variant??product;
  const error=byId("catalog-error");
  form.reset();
  error.textContent="";
  byId("catalog-title").textContent=variant?(variant.id?"Edit variant":"Add variant")+" · "+base.product:"Product details";
  byId("catalog-name-label").textContent=variant?"Variant name":"Product name";
  fields.title.value=variant?variant.name??"":base.product;
  fields.sku.value=entry.sku??"";
  byId("product-checks").hidden=Boolean(variant);
  fields.checklist.value=(product.checklist??[]).join("\n");
  fields.group.value=product.category??"";
  byId("catalog-group").hidden=Boolean(variant);
  for(const [field,key] of [[fields.price,"priceCents"],[fields.margin,"targetBasisPoints"]]){
    const amount=(variant??base)[key];
    field.value=amount==null?"":amount/100;
    field.placeholder="Base "+base[key]/100;
    field.required=!variant;
  }
  fields.description.value=(variant??base.customer)?.description??"";
  fields.description.placeholder=variant?"Use base description":"";
  fields.removePhoto.parentElement.hidden=!(variant??base.customer)?.photo;
  byId("variant-adjustments").hidden=!variant;
  const list=byId("variant-lines");
  list.replaceChildren();
  const editors=[];
  if(variant) for(const row of base.recipe){
    const edit=variant.lines?.find(e=>e.id===row.id);
    const box=element("div",null,"variant-line");
    const unit=row.material?.unit??(["labor","ownerLabor","machine"].includes(row.category)?"min":"units");
    const basis={order:"per order",batch:"per batch",sellableUnit:"per item",startedUnit:"per piece started"}[row.scope];
    box.append(element("strong",row.label||row.category));
    const picker=element("select");
    if(row.material){
      const label=element("label","Material");
      const options=workspace.materials.filter(m=>m.unit===unit && m.id!==row.material.id && (!row.slot||fitsSlot(row,m)));
      choices(picker,"Base · "+row.material.name,options.map(m=>[materialOptionLabel(m),m.id]));
      const selected=edit?.replacement?.material;
      if(selected){
        if(!options.some(m=>m.id===selected.id)) picker.add(new Option("Check unit or availability · "+selected.name,selected.id));
        picker.value=selected.id;
      }
      label.append(picker);
      box.append(label);
    }
    const label=element("label",unit+" "+basis);
    const amount=element("input");
    Object.assign(amount,{type:"number",min:"0",step:"any",placeholder:"Base "+row.usage,value:edit?.usage??""});
    label.append(amount);
    box.append(label);
    list.append(box);
    editors.push({row,picker,amount,edit});
  }
  form.onsubmit=async event=>{
    event.preventDefault();
    const save=byId("catalog-save");
    save.disabled=true;
    error.textContent="";
    try{
      const name=fields.title.value.trim(),sku=fields.sku.value.trim();
      if(!name) throw Error("Enter a name.");
      const file=fields.photo.files[0];
      const photo=file?await makeThumbnail(file,1000):fields.removePhoto.checked?undefined:(variant??base.customer)?.photo;
      if(!dialog.open) return;
      validateQuotePhoto(photo);
      const description=fields.description.value.trim();
      const priceCents=fields.price.value?hundredths(fields.price):undefined;
      const targetBasisPoints=fields.margin.value?hundredths(fields.margin):undefined;
      let next;
      if(!variant){
        if(workspace.products.some(p=>p.id!==product.id && p.input.product.toLowerCase()===name.toLowerCase())) throw Error("Choose a unique product name.");
        const checklist=checkSteps(fields.checklist.value.split("\n").map(s=>s.trim()).filter(Boolean));
        next={...product,sku,checklist,category:fields.group.value.trim(),input:{...base,product:name,priceCents,targetBasisPoints,
          customer:{...base.customer,description,photo}}};
        calculateQuote(next.input);
      }else{
        const lines=[];
        for(const {row,picker,amount,edit} of editors){
          const line={id:row.id,category:row.category,scope:row.scope,unit:row.material?.unit};
          if(amount.value) line.usage=normalizeDecimal(amount.value);
          if(picker.value){
            if(edit?.replacement?.material.id===picker.value) line.replacement=edit.replacement;
            else{
              const item=workspace.materials.find(m=>m.id===picker.value);
              const {label,material,rate}=materialRow(item);
              line.replacement={label,material,rate};
            }
          }
          if(line.replacement || line.usage!=null) lines.push(line);
        }
        next=replaceVariant(product,{...variant,id:variant.id??crypto.randomUUID(),name,sku,priceCents,targetBasisPoints,photo,description,lines});
      }
      await saveCatalogEntry(product,next,variant?"Variant saved.":"Product saved.");
      dialog.close();
    }catch(issue){error.textContent=issue.message}
    finally{save.disabled=false}
  };
  dialog.showModal();
}
byId("catalog-close").onclick=()=>byId("catalog-dialog").close();
byId("catalog-new").onclick=()=>{
  if(!confirmQuoteReplacement()) return;
  newQuote();
  showView("quote-view");
  byId("quote-save-status").textContent="Enter a product name, add production costs and choose Save as recipe to add it to Products.";
  byId("product").focus();
};

function catalogHistory(product,variant){
  const matches=input=>(input.recipeId?input.recipeId===product.id:!variant && input.product===product.input.product) &&
    (input.variantId??null)===(variant?.id??null);
  const jobs=workspace.quotes.filter(q=>quoteWorkflowStage(q)==="completed" && (q.input.items??[q.input]).some(matches));
  const parts=jobs.flatMap(q=>(q.input.items??[q.input]).filter(matches));
  const units=parts.reduce((sum,i)=>sum+i.quantity,0);
  const sales=parts.reduce((sum,i)=>sum+i.quantity*i.priceCents,0);
  const rows=jobs.filter(q=>q.actualJob).flatMap(q=>productResults(jobEconomics(q))).filter(row=>matches(row.job.input));
  const totals=summarizeJobs(rows);
  const details=element("details");
  details.append(element("summary",jobs.length+" completed · "+units+" items · "+formatMoney(sales)+" item sales"));
  details.append(element("p",rows.length?"Profit "+formatMoney(totals.profit)+" · "+marginText(totals.margin)+" margin from "+jobs.filter(q=>q.actualJob).length+" jobs with actuals":"No recorded actuals yet.","hint"));
  for(const job of jobs) details.append(jobLink(job,[job.input.customer?.name,completionDate(job),formatMoney(orderPaymentTotal(job))].filter(Boolean).join(" · ")));
  return details;
}

function catalogRow(product,variant){
  const entry=variant??product;
  const saved=productInput(product,variant?.id);
  const box=element("section",null,"catalog-row");
  const info=element("div");
  const controls=element("div",null,"actions");
  const intro=element("div",null,"catalog-intro");
  if(saved.customer?.photo){
    const img=element("img");
    img.alt=saved.product;
    img.src=saved.customer.photo;
    intro.append(img);
  }
  const title=element("div");
  title.append(element("h3",variant?.name??"Base product"),element("p",[entry.sku && "SKU "+entry.sku,
    formatMoney(saved.priceCents)+" per item","Target "+marginText(saved.targetBasisPoints/10000)].filter(Boolean).join(" · ")));
  if(saved.customer?.description) title.append(element("p",saved.customer.description,"hint"));
  intro.append(title);
  info.append(intro);
  box.append(info,controls);
  const edit=action(variant?"Edit variant":"Product details",()=>editCatalog(product,variant));
  if(!variant){
    controls.append(edit,action("Edit recipe",()=>startProduct(product,null)),action("Add variant",()=>editCatalog(product,{})));
  }else controls.append(edit);
  try{
    const qty=byId("catalog-quantity");
    if(!qty.checkValidity()) throw Error("Enter a whole quantity of at least one.");
    if(qty.value) saved.quantity=qty.valueAsNumber;
    if(saved.useBatches===false) saved.batch={started:saved.quantity,sellable:saved.quantity};
    const current=catalogRates(saved);
    const {quote,old,labor,machine,weekly,changes,suggested,signature}=catalogEstimate(saved,current,workspace.capacity);
    const start=action("Start quote",()=>startProduct(product,variant?.id,true,entry.reviewed===signature));
    start.classList.add("primary-action");
    controls.prepend(start);
    const needs=quoteMaterialNeeds(quote.lines,workspace.materials,reservations());
    const issues=needs.filter(n=>n.availability!=="enough");
    info.append(element("p",saved.quantity+" items · "+formatMoney(quote.productionCents)+" production · "+
      formatMoney(quote.profitCents)+" profit · "+marginText(quote.actualMargin)+" margin"));
    info.append(element("p",displayActualQuantity(labor)+" min labor · "+displayActualQuantity(machine)+" min machine · "+
      (weekly==null?"Weekly capacity unset":weekly+" items/week"),"hint"));
    const details=element("details");
    details.append(element("summary","Recipe · "+(issues.length?issues.length+" materials to check":needs.length?"Enough stock":"No linked materials")));
    if(issues.length) details.querySelector("summary").className="loss";
    for(const n of needs) details.append(materialNeedRow(n));
    for(const line of quote.lines){
      if(line.slot)details.append(element("strong","Configurable · "+line.slot.type+
        (line.slot.min||line.slot.max?" · "+(line.slot.min??1)+"–"+(line.slot.max??16)+" oz":"")+" · "+line.material.unit));
      const unit=line.material?.unit??(["machine","ownerLabor","labor"].includes(line.category)?"min":"units");
      details.append(element("p",(line.label||line.category)+" · "+line.totalUsage+" "+unit+" · "+formatMoney(line.amountCents),"hint"));
    }
    info.append(details);
    if(changes.length && entry.reviewed!==signature){
      const review=element("div",null,"catalog-review");
      review.append(element("strong","Rates changed · margin "+marginText(old.actualMargin)+" → "+marginText(quote.actualMargin)));
      for(const change of changes) review.append(element("p",change.label+" · "+formatMoney(change.from)+" → "+formatMoney(change.to)+" for this order","hint"));
      const buttons=element("div",null,"actions");
      const decide=async apply=>{
        if(apply && !window.confirm("Based on "+saved.quantity+" items, set "+saved.product+" to "+formatMoney(suggested)+" per item for future quotes?"+
          (!variant?" Variants inheriting the base price will also change.":""))) return;
        const price=apply?suggested:saved.priceCents;
        const reviewed=catalogEstimate({...saved,priceCents:price},{...current,priceCents:price},workspace.capacity).signature;
        const next=variant?replaceVariant(product,{...variant,reviewed,...(apply?{priceCents:price}:{})}):
          {...product,reviewed,input:{...product.input,priceCents:price}};
        await saveCatalogEntry(product,next,apply?"New default price saved.":"Current price kept.");
      };
      if(suggested!=null && suggested!==saved.priceCents) buttons.append(action("Use "+formatMoney(suggested)+" per item",()=>decide(true)));
      if(suggested==null) review.append(element("p","Check production costs, target margin and selling fees."));
      buttons.append(action("Keep current price",()=>decide(false)));
      review.append(buttons);
      info.append(review);
    }
  }catch(issue){info.append(element("p",issue.message,"loss"))}
  info.append(catalogHistory(product,variant));
  return box;
}

function renderCatalog(){
  const category=byId("catalog-category");
  const categories=[...new Set(workspace.products.map(p=>p.category).filter(Boolean))].sort();
  choices(category,"All categories",categories.map(c=>[c,c]));
  choices(byId("catalog-customer"),"Choose later",workspace.customers.map(c=>[[c.name,c.email].filter(Boolean).join(" · "),c.id]));
  const search=byId("catalog-search").value.trim().toLowerCase();
  const match=(...values)=>values.join(" ").toLowerCase().includes(search);
  const list=byId("catalog-list");
  list.replaceChildren();
  let count=0;
  for(const p of workspace.products){
    if(category.value && p.category!==category.value) continue;
    const all=match(p.input.product,p.category,p.sku);
    const variants=(p.variants??[]).filter(v=>all||match(v.name,v.sku));
    if(!all&&!variants.length) continue;
    const panel=element("article",null,"panel");
    panel.append(element("h2",p.input.product));
    if(p.category) panel.append(element("p",p.category,"hint"));
    if(all) panel.append(catalogRow(p,null));
    for(const v of variants) panel.append(catalogRow(p,v));
    list.append(panel);
    count++;
  }
  byId("catalog-count").textContent=count+" of "+workspace.products.length+" products";
  if(!count) list.append(element("p",workspace.products.length?"No matching products.":"Choose New product to save your first recipe.","panel"));
}
for(const id of ["catalog-search","catalog-category","catalog-quantity"]) byId(id).oninput=renderCatalog;

let recoveryReload=false;
let backupSequence=Promise.resolve();
const recoveryMessage=byId("recovery-status");
const folderMessage=byId("folder-status");

function backupIssue(error){
  const message="Automatic backup needs attention. "+error.message;
  recoveryMessage.textContent=message;
  byId("backup-alert").hidden=false;
  byId("backup-alert").textContent=message+" Open Settings → Data & backup.";
}

function pointCounts(data){
  return [profile(data).displayName,profile(data).currency,data.quotes.length+" jobs",data.products.length+" products",data.materials.length+" materials",
    data.customers.length+" customers",data.transactions.length+" transactions",
    data.quotes.reduce((sum,q)=>sum+quotePayments(q).length,0)+" payments and refunds"].join(" · ");
}

async function checkpoint(data,reason){
  const text=JSON.stringify(await bundle(data));
  await saveRecoveryPoint(text,{at:Date.now(),day:quoteDate(),revision:data.revision,reason,summary:pointCounts(data)});
  return text;
}

async function listBackups(){
  const points=(await recoveryPoints()).reverse();
  const select=byId("recovery-list");
  const previous=select.value;
  select.replaceChildren(...points.map(p=>new Option(new Date(p.at).toLocaleString()+" · "+p.reason+" · v"+p.revision,p.id)));
  if(points.some(p=>String(p.id)===previous)) select.value=previous;
  const refresh=()=>{
    const point=points.find(p=>String(p.id)===select.value);
    byId("recovery-counts").textContent=point?.summary??"No recovery points yet.";
    for(const id of ["recover-point","download-point"]) byId(id).disabled=!point;
    byId("recover-point").onclick=safely(async()=>reviewRecovery(await readRecoveryPoint(point),new Date(point.at).toLocaleString()));
    byId("download-point").onclick=safely(async()=>download("dacha-craft-"+point.day+"-"+point.id+".json","application/json",await readRecoveryPoint(point)));
  };
  select.onchange=refresh;
  refresh();
  recoveryMessage.textContent=points.length?"Last browser backup · "+new Date(points[0].at).toLocaleString():"Waiting for the first save.";
  byId("download-damaged").hidden=!(await recoverySetting("damaged"));
}

async function runBackup(data,reason){
  if(!navigator.locks?.request) throw Error("Use a browser that supports workspace locking.");
  await navigator.locks.request("dacha-recovery-write",async()=>{
    const text=await checkpoint(data,reason);
    await listBackups();
    byId("backup-alert").hidden=true;
    const folder=await recoverySetting("folder");
    byId("backup-disconnect").hidden=!folder;
    if(!folder) return;
    if(localStorage.getItem(workspaceKey)!==workspaceSnapshot.raw || data!==workspace) return;
    try{
      await writeFolderBackup(folder,quoteDate(),text,slug(profile(data)));
      folderMessage.textContent="Folder copy verified · "+folder.name+" · "+new Date().toLocaleString();
    }catch(error){
      folderMessage.textContent="Browser backup saved. Folder copy failed. "+error.message;
      byId("backup-alert").textContent=folderMessage.textContent;
      byId("backup-alert").hidden=false;
    }
  });
}

function queueBackup(data,reason="Automatic"){
  backupSequence=backupSequence.then(()=>runBackup(data,reason)).catch(backupIssue);
  return backupSequence;
}

async function reviewRecovery(text,label){
  const {documents,...records}=JSON.parse(text);
  const incoming=validateBackup(records);
  await verifyDocuments(incoming,documents);
  const raw=localStorage.getItem(workspaceKey);
  if(!byId("workspace-status").dataset.storageBlocked && raw!==workspaceSnapshot.raw)
    throw Error("The workspace changed. Reload before restoring.");
  const warnings=[element("p","Restore "+label+" and replace the entire workspace in this browser?","loss"),
    element("p","Current · "+pointCounts(workspace)),
    element("p","Backup · "+pointCounts(incoming)),
    element("p","This replaces orders, inventory, payments, settings, plans and all other saved records. Unsaved edits will be lost. A safety copy is made before replacement. Use Import and merge to keep current records instead.")];
  const active=incoming.quotes.flatMap(runningSteps).length;
  if(active) warnings.push(element("p",active+" running timers will resume from their original start times.","loss"));
  reviewQuoteChange("Review full recovery",warnings,"Replace workspace",async()=>{
    if(pendingWorkspaceWrites) throw Error("Wait for pending saves and try again.");
    await backupSequence;
    const result=await store.recover(raw,incoming,async()=>{
      if(raw!==null){
        let prior;
        try{prior=store.read().data}catch{ /* Unreadable original. */ }
        if(prior){
          try{await checkpoint(prior,"Before recovery")}
          catch(error){
            if(!window.confirm("Unable to back up the current documents. Save the current records alone and continue recovery? "+error.message)) throw error;
            await saveRecoverySetting("damaged",raw);
          }
        }else await saveRecoverySetting("damaged",raw);
      }
      await restoreDocuments(incoming,documents);
    });
    workspaceSnapshot=result;
    workspace=result.data;
    recoveryReload=true;
    location.reload();
  });
}

byId("backup-now").onclick=()=>{
  if(byId("workspace-status").dataset.storageBlocked) return notify("Recover the unreadable workspace before making a new backup.");
  recoveryMessage.textContent="Creating backup…";
  queueBackup(workspace,"Manual");
};
byId("download-damaged").onclick=safely(async()=>download("previous-workspace-records.json","application/json",await recoverySetting("damaged")));
byId("recover-file").onchange=safely(async event=>{
  const file=event.target.files[0];
  event.target.value="";
  if(file) await reviewRecovery(await file.text(),file.name);
});
byId("backup-folder").disabled=!window.showDirectoryPicker;
if(!window.showDirectoryPicker) folderMessage.textContent="Folder backups are unavailable here. Export a JSON backup to keep an external copy.";
byId("backup-folder").onclick=safely(async()=>{
  try{
    const root=await window.showDirectoryPicker({mode:"readwrite"});
    const folderName=await recoverySetting("folderName")??profile(workspace).displayName.replace(/[^a-zA-Z0-9 -]/g,"")+" backups "+crypto.randomUUID().slice(0,8);
    const folder=await root.getDirectoryHandle(folderName,{create:true});
    await saveRecoverySetting("folderName",folderName);
    await saveRecoverySetting("folder",folder);
    byId("backup-disconnect").hidden=false;
    byId("backup-now").click();
  }catch(error){if(error.name!=="AbortError") throw error}
});
byId("backup-disconnect").onclick=safely(async()=>{
  await saveRecoverySetting("folder",null);
  byId("backup-disconnect").hidden=true;
  folderMessage.textContent="Disconnected. Existing folder copies remain in place.";
});
byId("data-backup").addEventListener("toggle",()=>{
  if(byId("data-backup").open) listBackups().catch(backupIssue);
});
async function initializeBackups(){
  await listBackups();
  byId("backup-disconnect").hidden=!(await recoverySetting("folder"));
  if(workspaceSnapshot.raw!==null) queueBackup(workspace,"Opened workspace");
  if(byId("workspace-status").dataset.storageBlocked){
    byId("backup-alert").hidden=false;
    byId("backup-alert").textContent="Workspace unreadable. Go to Settings → Data & backup to review recovery points.";
  }
}

const settings=byId("business-form");
const field=k=>settings.elements.namedItem(k);
const businessStatus=byId("business-status");
let dirty=false, logoDraft="", uploadId=0;
function brandImage(img,p){
  img.hidden=!p.logo;
  if(p.logo) img.src=p.logo;
  else img.removeAttribute("src");
  img.alt=p.displayName;
}
function footerFor(node,p){
  node.replaceChildren(element("strong",p.legalName||p.displayName));
  for(const k of contacts){
    if(!p[k]) continue;
    const label=p[k]===legacy.social?"Instagram · @dacha.craft":p[k];
    const link=element(k==="address"?"span":"a",label);
    if(k!=="address") link.href=(k==="email"?"mailto:":k==="phone"?"tel:":"")+p[k];
    node.append(link);
  }
  if(p.footer) node.append(element("span",p.footer));
}
function printBrand(p){
  const paper=document.querySelector(".customer-paper");
  paper.style.setProperty("--quote-accent",p.accent);
  brandImage(paper.querySelector(".customer-logo"),p);
  const name=paper.querySelector(".brand-name");
  name.hidden=Boolean(p.logo);
  name.textContent=p.displayName;
  footerFor(byId("customer-quote-footer"),p);
}
function applyBusiness(){
  const p=profile(workspace);
  formatMoney=formatter(p);
  document.querySelector(".header-inner strong").textContent=p.displayName;
  brandImage(document.querySelector(".header-logo"),p);
  if(byId("customer-view").hidden) document.title="Quote calculator | "+p.displayName;
  for(const label of [document,...Array.from(document.querySelectorAll("template"),t=>t.content)].flatMap(root=>[...root.querySelectorAll("label, label span, th, legend")])){
    for(const child of label.childNodes) if(child.nodeType===3)
      child.data=child.data.replace(/\((?:\$|USD|EUR|CAD)(?=[/)])/g,"("+p.currency);
  }
  if(!dirty) loadSettings(p);
}
function loadSettings(p,changed=false){
  uploadId++;
  byId("business-save").disabled=false;
  byId("brand-file").value="";
  for(const k of Object.keys(legacy)) if(field(k)) field(k).value=p[k]??legacy[k];
  for(const k of contacts) field("show-"+k).checked=p.visible.includes(k);
  field("currency").disabled=locked(workspace);
  logoDraft=p.logo;
  sampleBusiness(changed);
}
function readBusiness(){
  const p={...legacy,logo:logoDraft,visible:contacts.filter(k=>field("show-"+k).checked)};
  for(const k of Object.keys(legacy)) if(field(k))
    p[k]=k==="paymentDays"?Number(field(k).value):typeof legacy[k]==="number"?field(k).valueAsNumber:field(k).value.trim();
  if(!p.deposit) p.amount=0;
  validateBusiness(p);
  return p;
}
function sampleBusiness(changed=true){
  dirty=changed;
  field("amount").disabled=!field("deposit").value;
  businessStatus.textContent=dirty?"Unsaved changes":"";
  const box=byId("brand-preview");
  box.replaceChildren();
  try{
    const p=readBusiness(), brand=published(p), fmt=formatter(p);
    const terms=defaults(p,quoteDate());
    const kind=byId("sample-kind");
    const total=Math.max(20000,p.deposit==="fixed"?terms.depositTerms.amount*2:0);
    const split=depositSplit(total,terms.depositTerms??{kind:"percent",amount:5000});
    const img=element("img");
    brandImage(img,brand);
    box.style.setProperty("--quote-accent",p.accent);
    box.append(brand.logo?img:element("h3",p.displayName),element("strong",kind.value),
      element("p","Wallet × 1 · "+fmt(total/2)+"\nLuggage tag × 2 · "+fmt(total/2)),
      element("strong","Total · "+fmt(total)+" "+p.currency));
    const sample=kind.value;
    if(sample==="Customer quote"){
      if(terms.customer.expiration) box.append(element("p","Valid through "+terms.customer.expiration));
      if(p.leadTime) box.append(element("p",p.leadTime));
    }
    if(sample==="Payment request"){
      const paid=terms.depositTerms?split.upfront:0;
      if(paid)box.append(element("p","Example deposit received · "+fmt(paid)));
      box.append(element("p",(p.paymentDays?"Due in "+p.paymentDays+" days":"Due now")+" · "+fmt(total-paid)+" "+p.currency));
    }else if(terms.depositTerms||sample!=="Customer quote") box.append(element("p",
      (!terms.depositTerms?"Example with 50% deposit\n":"")+
      (sample==="Receipt"?"Received ":"Deposit due ")+fmt(split.upfront)+"\nDue on completion "+fmt(split.onCompletion)));
    if(p.instructions&&sample!=="Receipt") box.append(element("p",p.instructions));
    const footer=element("footer",null,"customer-footer");
    footerFor(footer,brand);
    box.append(footer);
  }catch(e){box.textContent=e.message;businessStatus.textContent="Unsaved changes · "+e.message}
}
settings.oninput=()=>sampleBusiness();
byId("sample-kind").onchange=()=>sampleBusiness(dirty);
byId("business-cancel").onclick=()=>loadSettings(profile(workspace));
byId("blank-maker").onclick=()=>{
  loadSettings({...legacy,currency:profile(workspace).currency,displayName:"",legalName:"",logo:"",social:"",visible:[]},true);
  field("displayName").focus();
};
byId("reset-brand").onclick=()=>{
  if(!confirm("Restore the Dacha Craft logo, original accent and empty footer message? Names, contacts and prices stay unchanged.")) return;
  field("accent").value=legacy.accent;
  field("footer").value="";
  setLogo(legacy.logo);
};
function setLogo(src){
  uploadId++;
  logoDraft=src;
  byId("brand-file").value="";
  byId("business-save").disabled=false;
  sampleBusiness();
}
byId("remove-logo").onclick=()=>setLogo("");
byId("brand-file").onchange=async event=>{
  const file=event.target.files[0];
  if(!file) return;
  const id=++uploadId;
  byId("business-save").disabled=true;
  try{
    const src=await makeThumbnail(file,280);
    if(id===uploadId) setLogo(src);
  }catch(e){if(id===uploadId) businessStatus.textContent=e.message}
  finally{if(id===uploadId) byId("business-save").disabled=false}
};
function emptyEditor(){
  try{return !openQuote&&!byId("product").value&&!recipe.children.length&&JSON.stringify(readQuote())===savedEditorState}
  catch{return false}
}
settings.onsubmit=async event=>{
  event.preventDefault();
  try{
    const business=readBusiness(), fresh=emptyEditor();
    if((materialImports.length||receipts.length)&&business.currency!==profile(workspace).currency) throw Error("Finish reviewing imported costs before changing currency.");
    if(!fresh&&business.currency!==profile(workspace).currency) throw Error("Start a blank quote before changing currency.");
    await persist({...workspace,business});
    loadSettings(profile(workspace));
    if(fresh) newQuote();
    updatePlan();
    businessStatus.textContent="Changes saved. Defaults apply to new quotes.";
  }catch(e){businessStatus.textContent=e.message}
};
function leaveSettings(){
  if(!dirty) return true;
  if(!confirm("Discard unsaved business settings?")) return false;
  loadSettings(profile(workspace));
  return true;
}

import {reasons,productionLines,history as extraHistory,validateExtras,previewEdit,saveEdit,previewExtra,saveExtra,undoExtra,checkProductionMerge} from "./unquoted.mjs";

function extraUnit(line){
  return line.material?.unit || (["labor","ownerLabor","machine"].includes(line.category)?"min":"units");
}
function extraJobName(job){
  return [job.input.product,job.input.customer?.name,job.input.customer?.reference,job.savedAt?.slice(0,10)].filter(Boolean).join(" · ");
}
function renderExtras(item){
  const box=byId(item?"extra-job-history":"extra-history");
  const rows=extraHistory(workspace).filter(r=>!item||r.job===item);
  box.replaceChildren();
  if(!rows.length){
    if(!item)box.append(element("p","No production recorded yet.","hint"));
    return;
  }
  const active=rows.filter(r=>!r.entry.undoneAt);
  if(item&&active.length)box.append(element("p","Unquoted costs included in actuals · "+formatMoney(active.reduce((n,r)=>n+r.entry.cost,0))+
    ". Stock already deducted. Leave these quantities out of the job totals below.","hint"));
  for(const {entry,job} of rows){
    const row=element("details");
    row.append(element("summary",[new Date(entry.at).toLocaleString(),entry.reason,entry.quantity+" × "+entry.product,formatMoney(entry.cost)].join(" · ")+(entry.undoneAt?" · Undone":"")));
    if(!item)row.append(job?jobLink(job,extraJobName(job)):element("p","Standalone"));
    if(entry.note)row.append(element("p",entry.note));
    const list=element("ul");
    for(const l of entry.lines)list.append(element("li",(l.label||l.category)+(l.itemCount?" · "+l.itemCount+" items":"")+" · "+l.usage+" "+extraUnit(l)));
    row.append(list);
    if(entry.undoneAt)row.append(element("p","Undone "+new Date(entry.undoneAt).toLocaleString()+" · excluded from costs","hint"));
    else row.append(action("Edit production",()=>openExtra(job?.id,entry)),action("Undo production",()=>confirmUndoRun(entry.id)));
    if(entry.editedAt)row.append(element("p","Last edited "+new Date(entry.editedAt).toLocaleString(),"hint"));
    box.append(row);
  }
}

function confirmUndoRun(id){
  const dialog=byId("undo-run");
  const preview=byId("undo-run-preview");
  const error=byId("undo-run-error");
  const save=byId("undo-run-save");
  const cancel=byId("undo-run-cancel");
  const original=workspace;
  preview.replaceChildren();
  error.textContent="";
  cancel.disabled=save.disabled=false;
  cancel.onclick=()=>dialog.close();
  dialog.oncancel=e=>{if(cancel.disabled)e.preventDefault();};
  dialog.showModal();
  try{
    const {entry,stock,job}=undoExtra(original,id);
    preview.append(element("strong",entry.quantity+" × "+entry.product+" · "+entry.reason),
      element("p",job?"Remove "+formatMoney(entry.cost)+" from job costs for "+extraJobName(job)+".":"Standalone run · no job costs to change."));
    for(const s of stock)preview.append(element("p",s.name+" · restore "+s.amount+" "+s.unit+" · on hand "+s.before+" → "+s.after));
    if(!stock.length)preview.append(element("p","This run had no stock deductions."));
  }catch(e){error.textContent=e.message;save.disabled=true;return;}
  save.onclick=async()=>{
    if(save.disabled)return;
    cancel.disabled=save.disabled=true;
    try{
      if(original!==workspace)throw Error("Stock or jobs changed. Reopen the run to review the updated quantities.");
      await persist(undoExtra(workspace,id).next,"Production undone.");
      dialog.close();
      if(byId("quote-usage-dialog").open){
        renderExtras(workspace.quotes.find(q=>q.id===quoteUsageId));
        updateJobActuals();
      }
    }catch(e){error.textContent=e.message;}
    finally{cancel.disabled=false;}
  };
}

const extraDialog=byId("extra-dialog");
const extraForm=byId("extra-form");
const extraSource=byId("extra-source");
const extraJob=byId("extra-job");
const extraCount=byId("extra-count");
let extraSession;
function openExtra(jobId="",original=null){
  extraForm.reset();
  extraSession={data:workspace,id:crypto.randomUUID(),sources:[],lines:[]};
  choices(extraJob,"Standalone · no order",workspace.quotes.filter(q=>["accepted","completed"].includes(quoteWorkflowStage(q))).map(q=>[extraJobName(q),q.id]));
  extraJob.value=jobId;
  extraJob.disabled=!!jobId||!!original;
  extraSource.disabled=!!original;
  extraSource.closest("label").hidden=!!original;
  byId("extra-heading").textContent=original?"Edit production · "+original.product:"Record unquoted production";
  byId("extra-save").textContent=original?"Save changes":"Record production";
  byId("extra-heading").nextElementSibling.textContent=original?
    "Changing quantity scales recorded totals proportionally, except known fixed costs. Review the amounts, especially batch and setup time. Only differences are posted. Customer prices stay unchanged.":
    "Saving deducts stock immediately. Linked costs count toward job actuals. Customer prices and documents stay unchanged.";
  byId("extra-reason").replaceChildren(...reasons.map(r=>new Option(r,r)));
  if(original){
    if(jobId&&!extraJob.value)extraJob.add(new Option(extraJobName(workspace.quotes.find(q=>q.id===jobId)),jobId,true,true));
    Object.assign(extraSession,{original,id:original.id,product:original.product,lines:structuredClone(original.lines),
      basis:new Map(original.lines.map(l=>[l.id,{usage:l.usage,quantity:original.quantity}]))});
    byId("extra-selections").replaceChildren();
    byId("extra-note").value=original.note;
    byId("extra-reason").value=original.reason;
    extraCount.value=original.quantity;
    editRunLines();
    extraDialog.showModal();
    return;
  }
  extraSource.replaceChildren(new Option("Choose a recipe or material",""));
  function group(label,entries){
    if(!entries.length)return;
    const group=element("optgroup");
    group.label=label;
    for(const source of entries)group.append(new Option(source.name,String(extraSession.sources.push(source))));
    extraSource.append(group);
  }
  group("Products",workspace.products.flatMap(p=>[null,...(p.variants??[])].map(v=>({
    name:[p.input.product,v?.name].filter(Boolean).join(" · "),input:()=>catalogRates(productInput(p,v?.id))
  }))));
  group("Materials",workspace.materials.map(m=>({name:materialOptionLabel(m),input:()=>({
    useBatches:false,recipe:[materialRow(m,{id:crypto.randomUUID()})]
  })})));
  buildExtraLines();
  extraDialog.showModal();
}
function buildExtraLines(){
  const session=extraSession;
  const box=byId("extra-selections");
  box.replaceChildren();
  const source=session.sources[Number(extraSource.value)-1];
  session.input=null;
  session.product=source?.name;
  try{
    if(source){
      session.input=structuredClone(source.input());
      for(const row of session.input.recipe.filter(r=>r.slot)){
        box.append(element("strong",row.label),materialPicker(row,()=>extraCount.valueAsNumber,()=>updateRunLines(true)));
      }
    }
  }catch(error){
    session.error=error.message;
    byId("extra-lines").replaceChildren();
    previewRun();return;
  }
  updateRunLines();
}

function updateRunLines(keepEdits=false){
  const session=extraSession;
  const previous=new Map(keepEdits?session.lines.filter(l=>l.edited).map(l=>[l.id,l.usage]):[]);
  session.lines=[];
  byId("extra-selections").querySelectorAll(".material-picker").forEach(panel=>panel.sync());
  const container=byId("extra-lines");
  container.replaceChildren();
  session.error="";
  if(session.input&&extraCount.validity.valid){
    try{
      session.lines=productionLines(session.input,extraCount.valueAsNumber);
      container.append(element("strong","Total used for this run"),element("p","Changing quantity resets these amounts. Only library materials reduce stock.","hint"));
      for(const line of session.lines){
        const label=element("label",(line.label||line.category)+(line.itemCount?" · "+line.itemCount+" items":"")+" ("+extraUnit(line)+")"+(line.material?.id?"":" · cost only"));
        const input=element("input");
        Object.assign(input,{type:"number",step:"any",min:"0",required:true,value:line.usage});
        if(previous.has(line.id)&&!line.material){
          line.edited=true;
          input.value=line.usage=previous.get(line.id);
        }
        input.oninput=()=>{line.usage=input.value;line.edited=true;previewRun();};
        label.append(input);
        container.append(label);
      }
    }catch(error){session.error=error.message;}
  }
  previewRun();
}
function editRunLines(){
  const s=extraSession;
  const box=byId("extra-lines");
  box.replaceChildren();
  for(const line of s.lines){
    const original=s.original.lines.find(l=>l.id===line.id);
    const wrap=element("fieldset",null,"cost-row");
    wrap.append(element("legend",line.label||line.category));
    if(["material","packaging"].includes(line.category)){
      const picker=element("select");
      const label=element("label","Material");
      if(original)picker.add(new Option((original.label||"Cost only")+" · original rate",""));
      else picker.add(new Option("Choose a material",""));
      for(const m of workspace.materials){
        if(original?.material&&(m.unit!==original.material.unit||
           (original.rule&&!fitsSlot({slot:original.rule,material:original.material},m))))continue;
        if(m.id!==original?.material?.id)picker.add(new Option(materialOptionLabel(m)+" · "+m.stock+" on hand",m.id));
      }
      if(line.material&&line.material.id!==original?.material?.id)picker.value=line.material.id;
      picker.onchange=()=>{
        const item=workspace.materials.find(m=>m.id===picker.value);
        if(item)Object.assign(line,materialChoice(item));
        else if(original)Object.assign(line,{material:original.material,label:original.label,rate:original.rate});
        else {delete line.material;line.label="New material";line.rate={cents:0,units:1};}
        editRunLines();
      };
      label.append(picker);
      wrap.append(label);
      if(line.material)wrap.append(element("small",formatMoney(line.rate.cents)+" / "+line.rate.units+" "+line.material.unit,"hint"));
    }
    const label=element("label","Total used ("+extraUnit(line)+")");
    const amount=element("input");
    Object.assign(amount,{type:"number",min:0,step:"any",required:true,value:line.usage});
    amount.oninput=()=>{
      line.usage=normalizeDecimal(amount.value);
      if(extraCount.validity.valid&&amount.value)s.basis.set(line.id,{usage:line.usage,quantity:extraCount.valueAsNumber});
      previewRun();
    };
    label.append(amount);
    wrap.append(label,action("Remove line",()=>{s.lines=s.lines.filter(l=>l!==line);editRunLines();}));
    box.append(wrap);
  }
  box.append(action("Add material",()=>{
    const id=crypto.randomUUID();
    s.lines.push({id,category:"material",scope:"order",label:"New material",usage:"1",rate:{cents:0,units:1}});
    s.basis.set(id,{usage:"1",quantity:extraCount.valueAsNumber||1});
    editRunLines();
  }));
  previewRun();
}

function resizeEdit(){
  const s=extraSession;
  if(extraCount.validity.valid){
    const qty=extraCount.valueAsNumber;
    for(const line of s.lines){
      const basis=s.basis.get(line.id);
      if(!line.fixed)line.usage=qty===basis.quantity?basis.usage:
        (Number(basis.usage)*qty/basis.quantity).toFixed(9).replace(/\.?0+$/,"");
      if(qty!==s.original.quantity)delete line.itemCount;
    }
    editRunLines();
  }else previewRun();
}

function runEntry(){
  const s=extraSession;
  if(s.data!==workspace)throw Error("Stock or jobs changed. Close and reopen production to review current quantities.");
  if(s.original&&s.lines.some(l=>!l.material&&!s.original.lines.some(old=>old.id===l.id)))throw Error("Choose a library material for the new line.");
  return {id:s.id,product:s.product,quantity:extraCount.valueAsNumber,lines:s.lines.map(({edited,...line})=>line),at:new Date().toISOString(),
    reason:byId("extra-reason").value,note:byId("extra-note").value.trim()};
}
function previewRun(){
  const box=byId("extra-preview");
  box.replaceChildren();
  byId("extra-confirm").checked=false;
  byId("extra-warning").hidden=true;
  byId("extra-save").disabled=true;
  byId("extra-error").textContent=extraSession.error;
  if(extraSession.error||!extraSession.product||!extraCount.validity.valid)return;
  try{
    const original=extraSession.original;
    const {cost,stock}=original?previewEdit(workspace,original,runEntry()):previewExtra(workspace,runEntry(),extraJob.value);
    box.append(element("strong","Production cost · "+(original?formatMoney(original.cost)+" → ":"")+formatMoney(cost.productionCents)));
    for(const s of stock)box.append(element("p",s.name+(s.kind==="receive"?" · return ":" · use ")+s.amount+" "+s.unit+" · on hand "+s.before+" → "+s.after,s.warning?"loss":"hint"));
    if(original&&extraJob.value){
      box.append(element("p","Change in job cost · "+signedMoney(cost.productionCents-original.cost),"hint"));
    }
    if(!stock.length)box.append(element("p",original?"Stock unchanged.":"No stock will be deducted.","hint"));
    byId("extra-warning").hidden=!stock.some(s=>s.warning);
    byId("extra-save").disabled=false;
  }catch(error){byId("extra-error").textContent=error.message;}
}
byId("extra-open").onclick=()=>openExtra();
byId("extra-add").onclick=()=>openExtra(quoteUsageId);
byId("extra-cancel").onclick=()=>extraDialog.close();
extraSource.onchange=buildExtraLines;
extraCount.oninput=()=>extraSession.original?resizeEdit():updateRunLines();
extraJob.onchange=previewRun;
extraDialog.oncancel=e=>{if(extraSession.busy)e.preventDefault();};
extraForm.onsubmit=async e=>{
  e.preventDefault();
  const session=extraSession;
  if(session.busy)return;
  session.busy=true;
  const fields=[...extraForm.elements].filter(f=>!f.disabled);
  try{
    const entry=runEntry();
    const confirmed=byId("extra-confirm").checked;
    const next=session.original?saveEdit(workspace,session.original,entry,confirmed):saveExtra(workspace,entry,extraJob.value,confirmed);
    fields.forEach(f=>f.disabled=true);
    await persist(next,session.original?"Production updated. Customer total unchanged.":"Production recorded. Customer total unchanged.");
    extraDialog.close();
    if(byId("quote-usage-dialog").open){
      renderExtras(workspace.quotes.find(q=>q.id===quoteUsageId));
      updateJobActuals();
    }
  }catch(error){byId("extra-error").textContent=error.message;}
  finally{session.busy=false;fields.forEach(f=>f.disabled=false);}
};

const bankUI=setupBank({get:()=>workspace,save:persist,el:element,format:n=>formatMoney(n),rows:registerRows,
  filtered:bookEntries,bundle,cash,currency:()=>profile(workspace).currency,
  outstanding:()=>workspace.quotes.reduce((n,q)=>n+jobPaymentsDue(q,quoteDate()).balance,0),
  openEntry:editBook,download,csv,openJob:id=>navigatePath('/quotes/'+encodeURIComponent(id)),refresh:renderBooks});
renderWorkspace();
updatePlan();
revealPath();
initializeBackups().catch(backupIssue);

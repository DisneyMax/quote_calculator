export function balanceAfter(total, events) {
  return events.reduce((balance, event) => balance - event.cents, total);
}

export function orderId({vendor,order}) {
  return vendor && order ? "order:" + JSON.stringify([vendor.trim().toLowerCase(),order.trim().toLowerCase()]) : "";
}

export function supplierSummary(lines) {
  const totals = {};
  for (const line of lines) {
    const match = line.trim().match(/^(sub\s*total|discounts?|shipping(?: & handling)?|(?:sales )?tax|fees?|grand total|order total|total paid|total)\s*:?\s*-?\s*\$?([\d,]+\.\d\d)(?:\s*USD)?$/i);
    if (!match) continue;
    const field = ["subtotal","discount","shipping","tax","fee"].find(k=>match[1].toLowerCase().replaceAll(" ","").includes(k)) || "total";
    totals[field] = Math.round(Number(match[2].replaceAll(",","")) * 100);
    if (/paid/i.test(line)) totals.evidence = line;
  }
  return totals;
}

export function mergeOrder(old, source, file, estimate) {
  if (old?.files.some(f=>f.id===file.id)) return old;
  const {vendor,order,date,document,charges={}} = source;
  const parsed = Date.parse(date);
  const row = old || {id:orderId(source),kind:"Purchase",category:"Materials",vendor,order,
    date:Number.isFinite(parsed)?new Date(parsed).toISOString().slice(0,10):"",paid:"",
    cents:charges.total ?? estimate, account:"",files:[],charges:{},reports:[]};
  const merged={...row.charges};
  const conflicts=[];
  for(const [key,value] of Object.entries(charges)){
    if(key==="evidence") continue;
    if(merged[key]!=null && merged[key]!==value) conflicts.push(key);
    else merged[key]=value;
  }
  if(merged.subtotal!=null && merged.total!=null &&
    merged.subtotal-(merged.discount||0)+(merged.shipping||0)+(merged.tax||0)+(merged.fee||0)!==merged.total)
    conflicts.push("invoice breakdown");
  if(old && charges.total!=null && row.cents!==charges.total) conflicts.push("invoice amount");
  const confirmed=old?.review===false;
  return {...row,charges:merged,review:!confirmed,pendingEvidence:confirmed,matched:confirmed&&!!old.matched,files:[...row.files,file],
    reports:[...(row.reports||[]),{document,charges}],issue:conflicts.length?"Check conflicting "+conflicts.join(", "):
      merged.total==null?"Verify missing invoice total and payment evidence":"Confirm charges and payment evidence"};
}

export function paymentRows(job) {
  return (job.payments ?? (job.payment?[job.payment]:[])).map((p,index)=>({
    id:p.id || job.id+"/"+index, job:job.id, index, date:p.date, paid:p.date, account:p.method,
    kind:p.cents<0?"Customer refund":"Payment",cents:Math.abs(p.cents),
    category:p.book?.category || (p.cents<0?"Refunds":"Sales"),review:!p.book,
    tax:p.book?.tax??0,fee:p.book?.fee??0,matched:!!p.book?.matched,files:p.book?.files??[]
  }));
}

export function needsReview(row) {
  return Boolean(row.review || row.pendingEvidence);
}

export function confirmPurchase(previous, entry) {
  const next={...entry,review:false,pendingEvidence:false};
  if(previous?.review===false && ["paid","cents","fee","tax","account"].some(k=>(previous[k]||0)!==(entry[k]||0))){
    const {paid,cents,fee,tax,account,matched}=previous;
    next.history=[...(previous.history||[]),{paid,cents,fee,tax,account,matched}];
    next.matched=false;
  }
  if(!next.paid) next.matched=false;
  return next;
}

export function cash(row) {
  if (!row.paid || row.review || row.personal || row.owner) return 0;
  return (["Payment","Supplier refund","Income"].includes(row.kind)?row.cents:-row.cents)-(row.fee||0);
}

export function validateEntry(row) {
  if(!!row.owner!==["Owner withdrawal","Owner contribution"].includes(row.kind))throw Error("Check owner transfer type.");
  if(row.personal&&!["Expense","Purchase"].includes(row.kind))throw Error("Only purchases and expenses can be personally paid.");
  if(row.splits?.length&&(!Array.isArray(row.splits)||row.splits.some(s=>!s.category?.trim()||!Number.isSafeInteger(s.cents)||s.cents<=0)||row.splits.reduce((sum,s)=>sum+s.cents,0)!==row.cents))throw Error("Invalid category split.");
  for(const date of [row.date,row.paid]){
    if(date && (!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||
      new Date(date).toISOString().slice(0,10)!==date)) throw Error("Invalid bookkeeping date.");
  }
  if(!["Payment","Customer refund","Expense","Purchase","Supplier refund","Income","Owner contribution","Owner withdrawal"].includes(row.kind) ||
    typeof row.category!=="string" || !row.category.trim()) throw Error("Invalid bookkeeping category or transaction type.");
  for(const n of [row.cents,row.tax??0,row.fee??0]){
    if(!Number.isSafeInteger(n)||n<0) throw Error("Invalid transaction amount.");
  }
  if((!row.review && (!row.cents || !row.date)) || row.tax>row.cents ||
    !Array.isArray(row.files) || row.files.some(f=>typeof f.name!=="string"||!/^[a-f0-9]{64}$/.test(f.id))) throw Error("Check transaction date, amount, tax and attachments.");
}

function storage(key, bytes) {
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open("dacha-documents",1);
    open.onupgradeneeded=()=>open.result.createObjectStore("files");
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result;
      const tx=db.transaction("files",bytes?"readwrite":"readonly");
      const files=tx.objectStore("files");
      const request=bytes?files.put(bytes,key):files.get(key);
      tx.oncomplete=()=>{db.close();resolve(request.result)};
      tx.onabort=()=>{db.close();reject(tx.error)};
    };
  });
}
async function digest(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
}
export async function attach(file) {
  const bytes=await file.arrayBuffer(), id=await digest(bytes);
  await storage(id,bytes);
  return {id,name:file.name};
}
export async function documentBytes(id) {
  const bytes=await storage(id);
  if(!bytes || await digest(bytes)!==id) throw Error("Missing or damaged supporting document.");
  return bytes;
}
function references(data) {
  const refs=new Map();
  for(const row of [...data.transactions,...data.quotes.flatMap(paymentRows)]){
    for(const file of row.files){
      const description=[file.name,row.vendor,row.order,row.job].filter(Boolean).join(" · ");
      refs.set(file.id,description);
    }
  }
  return refs;
}

export function restoreSummary(before,incoming,after){
  function counts(data){
    return {
      jobs:data.quotes.length,
      "purchase orders":data.purchaseOrders?.length||0,
      payments:data.quotes.flatMap(paymentRows).filter(p=>p.kind==="Payment").length,
      refunds:data.quotes.flatMap(paymentRows).filter(p=>p.kind==="Customer refund").length,
      "stock movements":data.materials.reduce((sum,m)=>sum+(m.movements?.length||0),0),
      attachments:references(data).size
    };
  }
  const initial=counts(before), totals=counts(after);
  return Object.entries(counts(incoming)).map(([label,count])=>{
    const added=totals[label]-initial[label];
    return label+" · "+added+" restored, "+(count-added)+" skipped";
  }).join(" | ");
}
export async function bundle(data) {
  const documents={};
  for(const [id,name] of references(data)){
    let bytes;
    try { bytes=new Uint8Array(await documentBytes(id)); }
    catch {throw Error("Cannot export missing or damaged file · "+name)}
    let binary="";
    for(let i=0;i<bytes.length;i+=16384) binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
    documents[id]=btoa(binary);
  }
  return {...data,documents};
}
export async function verifyDocuments(data,documents){
  const checked=new Map();
  for(const [id,name] of references(data)){
    if(!documents?.[id]) throw Error("Missing attachment · "+name);
    let bytes;
    try {bytes=Uint8Array.from(atob(documents[id]),v=>v.charCodeAt(0)).buffer}
    catch {throw Error("Unreadable attachment · "+name)}
    if(!bytes.byteLength || await digest(bytes)!==id) throw Error("Damaged attachment · "+name);
    checked.set(id,{bytes,name});
  }
  return checked;
}

export async function restoreDocuments(data,documents){
  const checked=await verifyDocuments(data,documents);
  for(const [id,{bytes,name}] of checked){
    try {
      await storage(id,bytes);
      await documentBytes(id);
    }catch{ throw Error("Could not restore attachment · "+name) }
  }
}

// Signed amounts for the cash-based dashboard. Sales tax stays separate from revenue.
export function cashBreakdown(row) {
  const net=cash(row);
  if(!row.paid || row.review || row.personal || row.owner) return {revenue:0,expenses:0,net};
  const direction=["Payment","Income"].includes(row.kind)?1:row.kind==="Customer refund"?-1:0;
  const revenue=direction*(row.cents-(row.tax||0));
  const expenses=direction?(row.fee||0):-net;
  return {revenue,expenses,net};
}

export function contributesTo(row,metric){
  if(!metric) return true;
  if(metric==="net") return !!row.paid && !row.review;
  return cashBreakdown(row)[metric]!==0;
}

export function monthToDate(rows,today){
  const start=today.slice(0,7)+"-01";
  const totals={revenue:0,expenses:0,net:0};
  for(const row of rows){
    if(!row.paid || row.paid<start || row.paid>today) continue;
    const breakdown=cashBreakdown(row);
    for(const key of Object.keys(totals)) totals[key]+=breakdown[key];
  }
  return totals;
}

export function paymentPriority(stage,balance,depositRemaining,accepted,completed,today){
  const outstanding=["accepted","completed"].includes(stage)&&balance>0;
  const finalLate=stage==="completed" && completed && completed<today;
  const depositLate=depositRemaining>0 && accepted && accepted<today;
  const overdue=outstanding ? finalLate?balance:depositLate?Math.min(balance,depositRemaining):0 : 0;
  return {outstanding,overdue};
}

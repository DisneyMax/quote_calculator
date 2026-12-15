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
  return {...row,charges:merged,review:true,matched:false,files:[...row.files,file],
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

export function cash(row) {
  if (!row.paid || row.review) return 0;
  return (["Payment","Supplier refund"].includes(row.kind)?row.cents:-row.cents)-(row.fee||0);
}

export function validateEntry(row) {
  for(const date of [row.date,row.paid]){
    if(date && (!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||
      new Date(date).toISOString().slice(0,10)!==date)) throw Error("Invalid bookkeeping date.");
  }
  if(!["Payment","Customer refund","Expense","Purchase","Supplier refund"].includes(row.kind) ||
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
function ids(data) {
  return new Set([...data.transactions,...data.quotes.flatMap(paymentRows)].flatMap(row=>row.files.map(f=>f.id)));
}
export async function bundle(data) {
  const documents={};
  for(const id of ids(data)){
    const bytes=new Uint8Array(await documentBytes(id));
    let binary="";
    for(let i=0;i<bytes.length;i+=16384) binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
    documents[id]=btoa(binary);
  }
  return {...data,documents};
}
export async function restoreDocuments(data,documents) {
  for(const id of ids(data)){
    const bytes=Uint8Array.from(atob(documents?.[id]||""),v=>v.charCodeAt(0)).buffer;
    if(await digest(bytes)!==id) throw Error("Missing or damaged document in backup.");
    await storage(id,bytes);
    await documentBytes(id);
  }
}

import {locked, profile} from "./business.mjs";
export const workspaceKey = "dacha-craft-workspace-v1";
export const workspaceVersion = 2;
export const workspaceCollections = ["materials", "quotes", "plans", "products", "customers", "transactions", "purchaseOrders", "unquoted"];

export function emptyWorkspace() {
  return {
    version: workspaceVersion, revision: 0,
    unquoted: [], purchaseOrders: [], transactions: [], materials: [], quotes: [], plans: [], products: [], customers: [], shopRates: null,
  };
}

export function validateWorkspace(source, validateRecords) {
  if (source?.version !== 1 && source?.version !== workspaceVersion) {
    throw new Error("Unsupported backup version.");
  }
  source = { unquoted: [], purchaseOrders: [], transactions: [], ...source };
  const data = source.version === 1
    ? { ...source, version: workspaceVersion, revision: 0, products: source.products ?? [], customers: source.customers ?? [] }
    : source;
  if (!Number.isSafeInteger(data.revision) || data.revision < 0) throw new Error("Invalid workspace revision.");
  for (const key of workspaceCollections) {
    if (!Array.isArray(data[key]) || data[key].some(item => !item || typeof item.id !== "string" || !item.id) ||
        new Set(data[key].map(item => item.id)).size !== data[key].length) {
      throw new Error("Invalid backup records.");
    }
  }
  validateRecords(data);
  return data;
}

function canonicalJson(value) {
  return JSON.stringify(value, (_, item) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
    : item);
}

export class WorkspaceConflict extends Error {
  constructor() {
    super("Saved work changed while you were editing. Your inputs are still here.");
  }
}

export function reviewWorkspaceChanges(base, proposed, latest) {
  const same = (a, b) => canonicalJson(a) === canonicalJson(b);
  const next = { ...latest };
  const changes = [];
  for (const key of workspaceCollections) {
    const before = new Map(base[key].map(record => [record.id, record]));
    const after = new Map(proposed[key].map(record => [record.id, record]));
    const current = new Map(latest[key].map(record => [record.id, record]));
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      const original = before.get(id);
      const edited = after.get(id);
      if (same(original, edited)) continue;
      const saved = current.get(id);
      let conflict = !same(original, saved);
      let candidate=edited;
      const changed=record=>Object.keys({...original,...record}).filter(k=>!same(original[k],record[k]));
      const paymentOnly=keys=>keys.length && keys.every(k=>["payment","payments","unpaidConfirmed"].includes(k));
      const scheduleOnly=keys=>keys.length===1 && keys[0]==="schedule";
      let local=[],remote=[];
      if(conflict && key==="quotes" && original && edited && saved){
        local=changed(edited);
        remote=changed(saved);
        if((scheduleOnly(local)&&paymentOnly(remote))||(paymentOnly(local)&&scheduleOnly(remote))){
          candidate=scheduleOnly(local)?{...saved,schedule:edited.schedule}:{...edited,schedule:saved.schedule};
          conflict=false;
        }
      }
      changes.push({ key, id, original, edited, saved, conflict,local,remote });
      if (!conflict) {
        if (candidate) current.set(id, candidate);
        else current.delete(id);
      }
    }
    next[key] = [...current.values()];
  }
  for (const key of ["shopRates", "capacity","business","bank"]) {
    if (same(base[key], proposed[key])) continue;
    const conflict = !same(base[key], latest[key]);
    changes.push({ key, edited: proposed[key], saved: latest[key], conflict });
    if (!conflict) next[key] = proposed[key];
  }
  return { next, changes };
}

export function previewWorkspaceMerge(current, incoming) {
  const next = { ...current };
  const counts = {};
  for (const key of workspaceCollections) {
    const existing = new Map(current[key].map(record => [record.id, record]));
    const additions = [];
    const conflicts = [];
    let skipped = 0;
    for (const record of incoming[key]) {
      const saved = existing.get(record.id);
      if (!saved) additions.push(record);
      else if (canonicalJson(saved) === canonicalJson(record)) skipped++;
      else conflicts.push(record.id);
    }
    next[key] = [...current[key], ...additions];
    counts[key] = { additions: additions.length, skipped, conflicts };
  }
  let rates = null;
  if (incoming.shopRates != null) {
    rates = current.shopRates == null ? "add"
      : canonicalJson(current.shopRates) === canonicalJson(incoming.shopRates) ? "skip" : "conflict";
    if (rates === "add") next.shopRates = incoming.shopRates;
  }
  return { next, counts, rates };
}

// Share repeated thumbnails in local storage. Portable backups stay self-contained.
function serializeWorkspace(data){
  const logos=[];
  function compact(record){
    const logo=record.business?.logo;
    if(!logo?.startsWith("data:")) return record;
    const index=logos.indexOf(logo);
    if(index<0){logos.push(logo);return record}
    return {...record,business:{...record.business,logo:{thumbnail:index}}};
  }
  compact(data);
  return JSON.stringify({...data,quotes:data.quotes.map(compact)});
}

function unpackWorkspace(raw){
  const data=JSON.parse(raw);
  const logos=[];
  for(const record of [data,...(data.quotes??[])]){
    const logo=record.business?.logo;
    if(typeof logo==="string"&&logo.startsWith("data:")) logos.push(logo);
    else if(Number.isInteger(logo?.thumbnail)){
      if(!logos[logo.thumbnail]) throw Error("Missing logo in workspace.");
      record.business.logo=logos[logo.thumbnail];
    }
  }
  return data;
}

export function createWorkspaceStore({ storage, locks, validate }) {
  function read() {
    const raw = storage.getItem(workspaceKey);
    return { raw, data: raw === null ? emptyWorkspace() : validate(unpackWorkspace(raw)) };
  }

  async function save(expected, next, prepare) {
    if (!locks?.request) throw new Error("Saving requires a browser that supports cross-tab locking. Open the calculator in a current browser on localhost.");
    return locks.request(workspaceKey, { mode: "exclusive" }, async () => {
      const current = read();
      if (current.data.revision !== expected.data.revision || current.raw !== expected.raw) {
        throw new WorkspaceConflict();
      }
      if(locked(current.data)&&profile(current.data).currency!==profile(next).currency) throw Error("Currency is locked.");
      const data = validate({ ...next, ...((locked(current.data)||locked(next))?{currencyLocked:true}:{}), version: workspaceVersion, revision: current.data.revision + 1 });
      const raw = serializeWorkspace(data);
      const rollback=prepare?await prepare():null;
      try {
        storage.setItem(workspaceKey, raw);
      } catch (error) {
        if(rollback)await rollback();
        if (error.name === "QuotaExceededError") {
          throw new Error("Browser storage is full. The change was not saved and existing records were preserved.");
        }
        throw error;
      }
      return { raw, data };
    });
  }

  async function recover(expectedRaw,incoming,protect){
    if(!locks?.request) throw Error("Recovery needs cross-tab locking.");
    return locks.request(workspaceKey,{mode:"exclusive"},async()=>{
      if(storage.getItem(workspaceKey)!==expectedRaw) throw new WorkspaceConflict();
      let revision=incoming.revision;
      try{revision=Math.max(revision,read().data.revision)}catch{ /* Keep damaged bytes for recovery. */ }
      const data=validate({...incoming,version:workspaceVersion,revision:revision+1});
      await protect();
      if(storage.getItem(workspaceKey)!==expectedRaw) throw new WorkspaceConflict();
      const raw=serializeWorkspace(data);
      storage.setItem(workspaceKey,raw);
      return {raw,data};
    });
  }
  return { read, save, recover };
}

// Recovery points are independent of the active localStorage record and document store.
export async function recoveryDigest(text){
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
}

export function expiredPoints(entries){
  const days=new Set();
  const expired=[];
  entries.slice().sort((a,b)=>b.id-a.id).forEach((point,i)=>{
    if(days.size<7 && !days.has(point.day)){days.add(point.day);return}
    if(i>=12) expired.push(point.id);
  });
  return expired;
}

async function recoveryDB(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open("dacha-craft-recovery",1);
    request.onupgradeneeded=()=>{
      const db=request.result;
      db.createObjectStore("points",{keyPath:"id",autoIncrement:true});
      db.createObjectStore("payload");
      db.createObjectStore("settings");
    };
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result);
  });
}

async function recoveryTransaction(write,execute){
  const db=await recoveryDB();
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction(["points","payload","settings"],write?"readwrite":"readonly");
      const result=execute(tx.objectStore("points"),tx.objectStore("payload"),tx.objectStore("settings"));
      tx.oncomplete=()=>resolve(result?.result);
      tx.onabort=()=>reject(tx.error??Error("Backup storage unavailable."));
    });
  }finally{db.close()}
}
export const recoveryPoints=()=>recoveryTransaction(false,points=>points.getAll());
export const recoverySetting=key=>recoveryTransaction(false,(p,b,settings)=>settings.get(key));
export const saveRecoverySetting=(key,value)=>recoveryTransaction(true,(p,b,settings)=>settings.put(value,key));

export async function saveRecoveryPoint(text,metadata){
  const digest=await recoveryDigest(text);
  await recoveryTransaction(true,(points,data)=>{
    const all=points.getAll();
    all.onsuccess=()=>{
      const previous=all.result;
      if(previous.at(-1)?.digest===digest && previous.at(-1).day===metadata.day) return;
      const add=points.add({...metadata,digest});
      add.onsuccess=()=>{
        data.put(text,add.result);
        for(const id of expiredPoints([...previous,{...metadata,id:add.result}])){
          points.delete(id);
          data.delete(id);
        }
      };
    };
  });
}

export async function readRecoveryPoint(point){
  const text=await recoveryTransaction(false,(points,data)=>data.get(point.id));
  if(!text || await recoveryDigest(text)!==point.digest) throw Error("Recovery point missing or damaged. Choose another copy.");
  return text;
}

export async function writeFolderBackup(folder,day,text,prefix="Dacha-Craft"){
  if(await folder.queryPermission({mode:"readwrite"})!=="granted") throw Error("Reconnect your backup folder to allow writing.");
  const file=await folder.getFileHandle(prefix+"-"+day+".json",{create:true});
  const writer=await file.createWritable();
  try{await writer.write(text);await writer.close()}
  catch(error){await writer.abort().catch(()=>{});throw error}
  if(await (await file.getFile()).text()!==text) throw Error("Could not verify the backup file.");
}

export const workspaceKey = "dacha-craft-workspace-v1";
export const workspaceVersion = 2;
export const workspaceCollections = ["materials", "quotes", "plans", "products", "customers", "transactions", "purchaseOrders"];

export function emptyWorkspace() {
  return {
    version: workspaceVersion, revision: 0,
    purchaseOrders: [], transactions: [], materials: [], quotes: [], plans: [], products: [], customers: [], shopRates: null,
  };
}

export function validateWorkspace(source, validateRecords) {
  if (source?.version !== 1 && source?.version !== workspaceVersion) {
    throw new Error("Unsupported backup version.");
  }
  source = { purchaseOrders: [], transactions: [], ...source };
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
  for (const key of ["shopRates", "capacity"]) {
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

export function createWorkspaceStore({ storage, locks, validate }) {
  function read() {
    const raw = storage.getItem(workspaceKey);
    return { raw, data: raw === null ? emptyWorkspace() : validate(JSON.parse(raw)) };
  }

  async function save(expected, next) {
    if (!locks?.request) throw new Error("Saving requires a browser that supports cross-tab locking. Open the calculator in a current browser on localhost.");
    return locks.request(workspaceKey, { mode: "exclusive" }, () => {
      const current = read();
      if (current.data.revision !== expected.data.revision || current.raw !== expected.raw) {
        throw new WorkspaceConflict();
      }
      const data = validate({ ...next, version: workspaceVersion, revision: current.data.revision + 1 });
      const raw = JSON.stringify(data);
      try {
        storage.setItem(workspaceKey, raw);
      } catch (error) {
        if (error.name === "QuotaExceededError") {
          throw new Error("Browser storage is full. The change was not saved and existing records were preserved.");
        }
        throw error;
      }
      return { raw, data };
    });
  }

  return { read, save };
}

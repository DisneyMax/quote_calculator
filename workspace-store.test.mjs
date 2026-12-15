import assert from "node:assert/strict";
import test from "node:test";
import { createWorkspaceStore, emptyWorkspace, previewWorkspaceMerge, reviewWorkspaceChanges, validateWorkspace, workspaceKey } from "./workspace-store.mjs";
import { convertMaterialUnit, convertStockQuantity } from "./inventory.mjs";

function fixture(initial = null) {
  let raw = initial;
  let queue = Promise.resolve();
  let writeError;
  const storage = {
    getItem: key => {
      assert.equal(key, workspaceKey);
      return raw;
    },
    setItem: (key, value) => {
      assert.equal(key, workspaceKey);
      if (writeError) throw writeError;
      raw = value;
    },
  };
  const locks = {
    request(key, options, run) {
      assert.equal(key, workspaceKey);
      assert.equal(options.mode, "exclusive");
      const operation = queue.then(run);
      queue = operation.catch(() => {});
      return operation;
    },
  };
  const store = createWorkspaceStore({ storage, locks, validate: data => validateWorkspace(data, () => {}) });
  return { ...store, bytes: () => raw, failWrites: error => { writeError = error; } };
}

test("legacy records retain their IDs and payment history when first saved", async () => {
  const original = JSON.stringify({
    version: 1, materials: [], plans: [],
    quotes: [{ id: "job", payment: { cents: 7500, date: "2026-12-15" } }],
  });
  const store = fixture(original);
  const initial = store.read();
  assert.equal(initial.data.version, 2);
  assert.equal(initial.data.revision, 0);
  assert.equal(store.bytes(), original);
  const saved = await store.save(initial, initial.data);
  assert.equal(saved.data.revision, 1);
  assert.deepEqual(store.read().data.quotes, JSON.parse(original).quotes);
});

test("competing stale writes cannot erase a payment or stock receipt", async () => {
  const store = fixture();
  const first = store.read();
  const second = store.read();
  const payment = { id: "job", payments: [{ cents: 7500 }] };
  const receipt = { id: "hide", stock: "4", movements: [{ kind: "receive", amount: "4" }] };
  const results = await Promise.allSettled([
    store.save(first, { ...first.data, quotes: [payment], materials: [receipt] }),
    store.save(second, { ...second.data, plans: [{ id: "stale-plan" }] }),
  ]);
  assert.equal(results[0].status, "fulfilled");
  assert.equal(results[1].status, "rejected");
  assert.match(results[1].reason.message, /Saved work changed/);
  assert.deepEqual(store.read().data.quotes, [payment]);
  assert.deepEqual(store.read().data.materials, [receipt]);
});

test("malformed storage and quota failures leave the persisted bytes intact", async () => {
  const broken = fixture("{");
  assert.throws(() => broken.read(), SyntaxError);
  const store = fixture();
  const before = await store.save(store.read(), store.read().data);
  store.failWrites(Object.assign(new Error(), { name: "QuotaExceededError" }));
  await assert.rejects(store.save(before, before.data), /Browser storage is full/);
  assert.equal(store.bytes(), before.raw);
});

test("backup preview separates additions, identical records, and conflicts", () => {
  const paid = { id: "job", payments: [{ cents: 7500 }] };
  const customer = { id: "customer", name: "Taylor" };
  const current = { ...emptyWorkspace(), quotes: [paid], customers: [customer] };
  const incoming = {
    ...emptyWorkspace(), quotes: [{ id: "job", payments: [] }, { id: "new-job" }],
    customers: [{ name: "Taylor", id: "customer" }],
  };
  const merge = previewWorkspaceMerge(current, incoming);
  assert.deepEqual(merge.counts.quotes, { additions: 1, skipped: 0, conflicts: ["job"] });
  assert.equal(merge.counts.customers.skipped, 1);
  assert.deepEqual(merge.next.quotes, [paid, { id: "new-job" }]);
  assert.deepEqual(current.quotes, [paid]);
});

test("reapply preserves unrelated changes and blocks concurrent changes to the same record", () => {
  const base = { ...emptyWorkspace(), quotes: [{ id: "job", payments: [] }], plans: [{ id: "plan", name: "April" }] };
  const proposed = { ...base, plans: [{ id: "plan", name: "May" }] };
  const latest = { ...base, quotes: [{ id: "job", payments: [{ cents: 7500 }] }] };
  const safe = reviewWorkspaceChanges(base, proposed, latest);
  assert.equal(safe.changes[0].conflict, false);
  assert.deepEqual(safe.next.quotes, latest.quotes);
  assert.deepEqual(safe.next.plans, proposed.plans);
  const competingPayment = { ...base, quotes: [{ id: "job", payments: [{ cents: 500 }] }] };
  const conflict = reviewWorkspaceChanges(base, competingPayment, latest);
  assert.equal(conflict.changes[0].conflict, true);
  assert.deepEqual(conflict.next.quotes, latest.quotes);
});

test("square-foot conversion preserves purchase cost, ranges, and movement history", () => {
  const material = {
    unit: "sq ft", cost: 6000, purchase: "4", purchaseUpper: "5",
    stock: "2", stockUpper: "3", stockPlus: true, lowStock: "0.5", movements: [{ unit: "sq ft", amount: "2" }],
  };
  const converted = convertMaterialUnit(material, "sq in");
  assert.deepEqual(converted, {
    ...material, unit: "sq in", purchase: "576", purchaseUpper: "720", stock: "288",
    stockUpper: "432", lowStock: "72",
  });
  assert.equal(convertStockQuantity("144", "sq in", "sq ft", 9), "1");
  assert.equal(convertStockQuantity("2", "meteres", "meters"), "2");
  assert.throws(() => convertMaterialUnit(material, "pieces"), /Create a separate material/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { planSchedule, shipBy, weeklyLoad, shiftDay } from "./calendar.mjs";
import { reviewWorkspaceChanges, emptyWorkspace } from "./workspace-store.mjs";

const schedule = {
  transit: 2, buffer: 1, session: 4, shop: [1, 6], pickup: [1, 2, 3, 4, 5],
  prep: 0, labor: 6, machine: 2, dry: 0, finish: 0, pack: 0,
  shipments: [{ label: "First", delivery: "2026-12-18" }],
};

test("Friday delivery, Tuesday pickup and two shop sessions", () => {
  const plan = planSchedule(schedule, [["Materials", "2026-12-14"]]);
  assert.equal(plan.shipments[0].due, "2026-12-15");
  assert.equal(plan.start, "2026-12-12");
  assert.match(plan.warnings[0], /after start/);
  assert.equal(shiftDay("2026-03-08", 1), "2026-03-09");
  assert.equal(shipBy("2026-12-18", 2, 1, [1]), "2026-12-14");
});

test("overrides, missing estimates, passive days and shipment dates", () => {
  assert.equal(planSchedule({ ...schedule, labor: null }).start, "");
  assert.equal(planSchedule({ ...schedule, shipments: [{ label: "Unknown" }] }).start, "");
  assert.equal(planSchedule({ ...schedule, dry: 1 }).start, "2026-12-07");
  const result = planSchedule({ ...schedule, start: "2026-12-14",
    shipments: [...schedule.shipments, { label: "Second", ship: "2026-12-14" }] });
  assert.equal(result.start, "2026-12-14");
  assert.equal(result.estimatedStart, "2026-12-07");
  assert.ok(result.warnings.length);
  assert.throws(() => planSchedule({ ...schedule, pickup: [] }));
});

test("overlapping jobs contribute both resources to weekly loads", () => {
  const plan = planSchedule(schedule);
  const weeks = weeklyLoad([plan, plan]);
  assert.deepEqual(weeks[1], ["2026-12-14", { labor: 6, machine: 2 }]);
});

test("a stale schedule cannot overwrite a concurrent payment or schedule", () => {
  const base = { ...emptyWorkspace(), quotes: [{ id: "job" }] };
  const proposed = { ...base, quotes: [{ id: "job", schedule }] };
  for (const other of [{ payments: [{ cents: 7500 }] }, { schedule: { ...schedule, transit: 5 } }]) {
    const latest = { ...base, quotes: [{ id: "job", ...other }] };
    const review = reviewWorkspaceChanges(base, proposed, latest);
    assert.equal(review.changes[0].conflict, !!other.schedule);
    assert.deepEqual(review.next.quotes, other.schedule ? latest.quotes : [{id:"job",schedule,...other}]);
    if(other.payments) assert.deepEqual(reviewWorkspaceChanges(base,latest,proposed).next.quotes,review.next.quotes);
  }
});
import {triage} from "./calendar.mjs";
test("Monday to Sunday queue separates completed work from pending shipments",()=>{
 const plan={start:"2026-12-13",shipments:[{due:"2026-12-14"},{due:"2026-12-14",status:"shipped"},{status:"delivered",due:"2026-12-15"}]};
 const run=(day,stage="accepted",s={})=>triage(day,stage,s,plan,[["Leather","2026-12-14"]]);
 assert.equal(run("2026-12-13").start,plan.start);
 assert.equal(run("2026-12-13","accepted",{started:true}).start,"");
 assert.equal(run("2026-12-14").start,"");
 assert.match(run("2026-12-14").blocked[0],/12-14.*12-13/);
 assert.equal(run("2026-12-14","completed").shipments.length,1);
 for(const stage of ["accepted","completed"]) assert.equal(triage("2026-12-14",stage,{},{shipments:[{}]}).inQueue,stage==="accepted");
});

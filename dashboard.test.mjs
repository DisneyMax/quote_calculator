import test from "node:test";
import assert from "node:assert/strict";
import {monthToDate,contributesTo,collectionState,validateRequests} from "./books.mjs";
import {emptyWorkspace,previewWorkspaceMerge} from "./workspace-store.mjs";
import {dailyQueue,dueWork,planSchedule,triage} from "./calendar.mjs";

const today="2026-12-15";
test("month to date reconciles reviews, fees, taxes, refunds and date boundaries",()=>{
 const rows=[
   {kind:"Payment",paid:"2026-12-01",cents:11000,tax:1000,fee:300},
   {kind:"Customer refund",paid:today,cents:2200,tax:200},
   {kind:"Purchase",paid:today,cents:1000,review:false,pendingEvidence:true},
   {kind:"Supplier refund",paid:today,cents:200},
   {kind:"Expense",paid:today,cents:100,review:true},
   {kind:"Payment",paid:"2026-12-16",cents:100},
   {kind:"Payment",paid:"2026-11-30",cents:100},
   {kind:"Purchase",paid:"",cents:300}
 ];
 const totals=monthToDate(rows,today);
 assert.deepEqual(totals,{revenue:8000,expenses:1100,net:7700});
 for(const metric of Object.keys(totals)){
   const filtered=rows.filter(r=>contributesTo(r,metric));
   assert.equal(monthToDate(filtered,today)[metric],totals[metric]);
 }
});
const request={sent:"2026-12-10",due:"2026-12-14",follow:today,amount:5000,paid:0,
  email:"user@example.org",type:"Deposit",reminder:false};
test("Only the unpaid requested portion goes overdue, including after a refund",()=>{
  const due=(balance,stage="accepted",day=today)=>collectionState([request],stage,10000,balance,day);
  assert.equal(due(10000,"accepted",request.due).overdue,0);
  assert.equal(due(8000).overdue,3000);
  assert.equal(due(8000).followup,true);
  assert.equal(due(5000).unsent,false);
  assert.equal(due(5000,"completed").unsent,true);
  assert.equal(due(6000).requested,1000);
  assert.equal(due(0).followup,false);
  assert.equal(due(10000,"cancelled").outstanding,false);
  assert.equal(collectionState([],"completed",10000,10000,today).overdue,0);
});
test("Adding shipping leaves the old request untouched until explicitly replaced",()=>{
  const first={...request,type:"Full payment",amount:10000};
  const state=collectionState([first],"completed",12000,11000,today);
  assert.equal(state.overdue,9000);
  assert.ok(state.unsent);
  const next={...request,type:"Balance",sent:today,due:today,paid:1000,amount:11000};
  const revised=collectionState([first,next],"completed",12000,11000,today);
  assert.equal(revised.overdue,0);
  assert.equal(revised.requested,11000);
  assert.equal(revised.unsent,false);
});
test("Reminder history keeps the requested target and deadline across partial payments",()=>{
  const reminder={...request,sent:today,reminder:true,paid:2000,amount:3000,follow:"2026-12-22"};
  validateRequests([request,reminder]);
  assert.equal(collectionState([request,reminder],"accepted",10000,8000,today).followup,false);
  for(const change of [{amount:4000},{due:today},{sent:request.sent},{follow:"2026-02-30"},{email:"bad address"}])
    assert.throws(()=>validateRequests([request,{...reminder,...change}]));
  assert.throws(()=>validateRequests([reminder]));
  assert.throws(()=>validateRequests([{...request,due:"2026-12-09"}]));
});
test("only unstarted work and pending shipments due through today appear",()=>{
 const plan={start:today,shipments:[{due:today},{due:"2026-12-14"},{due:"2026-12-16"},{due:today,status:"shipped"},{due:today,status:"delivered"}]};
 assert.equal(dueWork("accepted",{},plan,today).start,today);
 assert.equal(dueWork("accepted",{started:true},plan,today).start,"");
 assert.equal(dueWork("completed",{},plan,today).start,"");
 assert.equal(dueWork("completed",{},plan,today).shipments.length,2);
});

const schedule={
  start:today, shop:[1,2,3,4,5],pickup:[1,2,3,4,5],session:4,
  labor:1,machine:0,prep:0,finish:0,pack:0,dry:0,transit:0,buffer:0,
  shipments:[{label:"North",ship:"2026-12-21"},{label:"South",ship:"2026-12-22"},
    {label:"West",ship:"2026-12-14"},{label:"East",ship:today,status:"delivered"}]
};
test("Today sorts pending destinations across a seven-day window and respects production progress",()=>{
  const list=(stage,changes={})=>dailyQueue(today,[{stage,item:{id:"job",schedule:{...schedule,...changes}},payment:{}}],[]);
  assert.deepEqual(list("accepted").map(t=>t.shipment?.label||t.kind),["West","start","North"]);
  assert.deepEqual(list("accepted",{started:true}).map(t=>t.kind),["ship","ship"]);
  assert.deepEqual(list("completed").map(t=>t.kind),["ship","ship"]);
  assert.equal(list("accepted",{start:"2026-12-22"}).length,2);
  assert.equal(list("draft").length,0);
});
test("Today requires a known past deadline and keeps reviews separate from payment status",()=>{
  const item={id:"job"};
  const queue=(deadline,overdue=500)=>dailyQueue(today,[{item,stage:"completed",payment:{deadline,overdue}}],[{job:"job"}]);
  for(const day of ["",undefined,today,"2026-12-16"]) assert.deepEqual(queue(day).map(t=>t.kind),["review"]);
  const tasks=queue("2026-12-14");
  assert.equal(tasks[0].amount,500);
  assert.equal(tasks[1].item,item);
  assert.deepEqual(queue("2026-12-14",0).map(t=>t.kind),["review"]);
});
test("split shipment tracking survives backup merge and keeps only packed work in the queue",()=>{
 const shipments=[
   {label:"East",status:"shipped",carrier:"Post",tracking:"0012",shippedDate:today,ship:today,delivery:"2026-12-19"},
   {label:"West",status:"packed",tracking:"0013",ship:"2026-12-16",delivery:"2026-12-21"}
 ];
 const item={id:"job",schedule:{...schedule,shipments}};
 const backup=JSON.parse(JSON.stringify({...emptyWorkspace(),quotes:[item]}));
 const restored=previewWorkspaceMerge(emptyWorkspace(),backup).next.quotes[0];
 const plan=planSchedule(restored.schedule);
 assert.deepEqual(restored,item);
 assert.equal(plan.shipments[0].due,today);
 assert.equal(plan.shipments[1].due,"2026-12-16");
 assert.deepEqual(dailyQueue(today,[{stage:"completed",item:restored,payment:{}}],[]).map(t=>t.shipment.label),["West"]);
 assert.equal(triage(today,"completed",restored.schedule,plan).inQueue,true);
 assert.throws(()=>planSchedule({...schedule,shipments:[{...shipments[0],status:"packed"}]}));
 assert.throws(()=>planSchedule({...schedule,shipments:[{...shipments[0],shippedDate:"2026-02-30"}]}));
 assert.doesNotThrow(()=>planSchedule({...schedule,shipments:[{status:"shipped"}]}));
});

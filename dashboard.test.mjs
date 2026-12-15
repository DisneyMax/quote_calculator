import test from "node:test";
import assert from "node:assert/strict";
import {monthToDate,contributesTo,paymentPriority} from "./books.mjs";
import {dueWork} from "./calendar.mjs";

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
test("overdue amounts respect acceptance, partial deposit, completion and the current day",()=>{
 const due=(stage,completed)=>paymentPriority(stage,15000,3750,"2026-12-14",completed,today);
 assert.equal(due("sent").outstanding,false);
 assert.equal(due("accepted").overdue,3750);
 assert.equal(due("completed",today).overdue,3750);
 assert.equal(due("completed","2026-12-14").overdue,15000);
 assert.equal(paymentPriority("accepted",15000,0,"2026-12-14","",today).overdue,0);
 assert.equal(paymentPriority("completed",0,0,"","2026-12-14",today).outstanding,false);
});
test("only unstarted work and pending shipments due through today appear",()=>{
 const plan={start:today,shipments:[{due:today},{due:"2026-12-14"},{due:"2026-12-16"},{due:today,status:"shipped"},{due:today,status:"delivered"}]};
 assert.equal(dueWork("accepted",{},plan,today).start,today);
 assert.equal(dueWork("accepted",{started:true},plan,today).start,"");
 assert.equal(dueWork("completed",{},plan,today).start,"");
 assert.equal(dueWork("completed",{},plan,today).shipments.length,2);
});

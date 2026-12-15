import test from "node:test";
import assert from "node:assert/strict";
import {reservationIndex,stockPosition,quoteMaterialNeeds,applyQuoteUsage,convertMaterialUnit} from "./inventory.mjs";
import {advanceQuoteWorkflow,quoteWorkflowStage,calculateQuote} from "./quote.mjs";

const leather={id:"m",name:"Leather",unit:"sq ft",stock:"10",purchase:"5",lowStock:"2"};
const line={id:"a",scope:"sellableUnit",usage:"1.25",rate:{cents:100,units:1},material:{id:"m",unit:"sq ft"}};
const job={id:"one",final:true,acceptedAt:"2026-12-15",input:{quantity:2,priceCents:1000,batch:{started:1,sellable:1},
  recipe:[line,{...line,id:"b",usage:"0.5",scope:"order"}]}};
const position=(jobs,item=leather)=>stockPosition(item,reservationIndex(jobs,[item]));
test("acceptance reserves linked recipe totals without mutating physical stock",()=>{
 const before=structuredClone(leather);
 for(const other of [{final:false},{acceptedAt:null},{acceptedAt:null,sentAt:"sent"},{completedAt:"old"},{stockRecordedAt:"done"},{actualJob:{}}])
   assert.equal(position([{...job,...other}]).reserved,"0");
 assert.equal(position([job]).reserved,"3");
 assert.equal(position([job]).available,"7");
 assert.deepEqual(leather,before);
});
test("job excludes its own hold, while new quotes see all holds and shortages",()=>{
 const item={...leather,stock:"6"};
 const jobs=[job,{...job,id:"two"}];
 const index=reservationIndex(jobs,[item]);
 const lines=calculateQuote(job.input).lines;
 assert.equal(quoteMaterialNeeds(lines,[item],index,"one")[0].availability,"enough");
 assert.equal(quoteMaterialNeeds(lines,[item],index)[0].availability,"short");
 assert.equal(stockPosition(item,index).low,true);
 assert.equal(position([...jobs,{...job,id:"three"}],item).shortage,"3");
 assert.equal(position([job],item).available,"3");
});
test("pending actuals keep the hold, then release it for the actual deduction",()=>{
 const pending={...job,completedAt:"done",pendingStock:true};
 assert.equal(position([pending]).reserved,"3");
 const [used]=applyQuoteUsage([leather],[{id:"m",unit:"sq ft",amount:"2.75"}],"Job");
 const saved={...pending,actualJob:{},stockRecordedAt:"saved"};
 assert.equal(position([saved],used).available,"7.25");
 assert.equal(position([{...pending,actualJob:{}}]).available,"10");
 assert.equal(position(JSON.parse(JSON.stringify([pending]))).reserved,"3");
});
test("ranges and compatible unit changes retain reservations without editing the quote",()=>{
 const ranged={...leather,stock:"2",stockUpper:"4",stockPlus:true};
 const pos=position([job],ranged);
 assert.equal(pos.available,"0");
 assert.equal(pos.availableUpper,"1");
 assert.equal(pos.shortage,"1");
 const converted=convertMaterialUnit(leather,"sq in");
 assert.equal(position([job],converted).reserved,"432");
 assert.equal(position([job],converted).available,"1008");
 assert.equal(quoteMaterialNeeds(calculateQuote(job.input).lines,[converted])[0].movementQuantity,"432");
 assert.equal(line.material.unit,"sq ft");
 assert.equal(position([job],{...leather,unit:"grams"}).unknown,true);
});
test("shared shortage resolves after an edit or cancellation with no change to stock or issued lines",()=>{
 const other={...job,id:"two",payments:[{cents:500}]};
 const item={...leather,stock:"5"};
 const before=structuredClone(other);
 assert.equal(position([job,other],item).shortage,"1");
 const adjusted={...other,reservationOverrides:[{id:"m",amount:"1.5",unit:"sq ft"}]};
 assert.equal(position([job,adjusted],item).available,"0.5");
 const cancelled=advanceQuoteWorkflow(adjusted,"cancelled");
 assert.equal(quoteWorkflowStage(cancelled),"cancelled");
 assert.equal(position([job,cancelled],item).available,"2");
 assert.deepEqual(cancelled.input,before.input);
 assert.deepEqual(cancelled.payments,before.payments);
 assert.deepEqual(other,before);
 assert.equal(item.stock,"5");
 assert.throws(()=>advanceQuoteWorkflow(cancelled,"completed"));
 assert.throws(()=>advanceQuoteWorkflow({...job,completedAt:"done"},"cancelled"));
});
test("reservation adjustments survive conversion and can release a single material or the completed hold",()=>{
 const edit={id:"m",amount:"2",unit:"sq ft"};
 const adjusted={...job,reservationOverrides:[edit]};
 assert.equal(position([adjusted],convertMaterialUnit(leather,"sq in")).reserved,"288");
 assert.equal(position([{...adjusted,reservationOverrides:[{...edit,amount:"0"}]}]).reserved,"0");
 const done={...adjusted,completedAt:"done",pendingStock:true};
 assert.equal(position([done]).reserved,"2");
 assert.equal(position([{...done,pendingStock:false}]).reserved,"0");
 for(const edits of [[edit,edit],[{...edit,id:"missing"}],[{...edit,amount:"-1"}]])
   assert.throws(()=>position([{...job,reservationOverrides:edits}]));
});

import test from "node:test";
import assert from "node:assert/strict";
import {productionSteps,recordProduction,trackedMinutes,validateProduction,stepMillis,productionProgress} from "./production.mjs";
import {calculateActualJob} from "./quote.mjs";
import {dailyQueue} from "./calendar.mjs";
import {emptyWorkspace,previewWorkspaceMerge,reviewWorkspaceChanges} from "./workspace-store.mjs";

const time=(id,category)=>({id,category,label:id,scope:"sellableUnit",usage:"15",rate:{cents:2500,units:60}});
const job={id:"j",final:true,acceptedAt:"2026-12-15",input:{
  quantity:2,priceCents:5000,batch:{started:1,sellable:1},
  recipe:[time("Finish","ownerLabor"),time("Assemble","labor"),time("Print","machine")]
}};
const start=(item,i=0,now=1000)=>recordProduction(item,i,{type:"start"},now);
const base=items=>({...emptyWorkspace(),quotes:items});

test("checklist captures whole-job estimates and extra checks without changing recipe lines",()=>{
  const labels=["Inspect stitching"];
  const steps=productionSteps(job,labels);
  assert.equal(steps[0].planned,30);
  const saved={...job,production:{steps}};
  labels[0]="Different";
  const done=recordProduction(saved,3,{type:"toggle"});
  assert.equal(productionSteps(done)[3].label,"Inspect stitching");
  assert.equal(productionProgress(done),"1 of 4 steps done");
  assert.equal(done.input,job.input);
  assert.equal(saved.production.steps[3].done,undefined);
});

test("pause, resume, finish and backup restore preserve elapsed time without counting breaks",()=>{
  const running=start(job);
  const restored=previewWorkspaceMerge(emptyWorkspace(),JSON.parse(JSON.stringify(base([running])))).next.quotes;
  validateProduction(restored);
  assert.equal(stepMillis(restored[0].production.steps[0],61000),60000);
  const paused=recordProduction(restored[0],0,{type:"pause"},61000);
  assert.throws(()=>recordProduction(paused,0,{type:"pause"},62000));
  const finished=recordProduction(start(paused,0,121000),0,{type:"toggle"},181000);
  assert.equal(trackedMinutes(finished).get("Finish"),"2");
  assert.equal(finished.production.steps[0].entries.length,2);
  assert.throws(()=>start(finished));
  assert.throws(()=>start({...finished,completedAt:"done"},1));
  assert.throws(()=>validateProduction([{...running,cancelledAt:"now"}]));
});

test("labor and machine timers can overlap while duplicate clocks and stale writes are blocked",()=>{
  const working=start(job);
  const parallel=start(working,2);
  validateProduction([parallel]);
  assert.throws(()=>start(working,1));
  assert.throws(()=>validateProduction([working,start({...job,id:"another"},1)]));
  assert.throws(()=>validateProduction([parallel,start({...job,id:"another"},2)]));
  const retry=reviewWorkspaceChanges(base([job]),base([working]),base([start(job,1)]));
  assert.ok(retry.changes.some(c=>c.conflict));
  assert.equal(retry.next.quotes[0].production.steps[1].started,1000);
});

test("manual corrections replace one entry, custom checks are excluded and actuals use the logged total once",()=>{
  const extra=recordProduction(job,null,{type:"add",label:"Check packaging"});
  const log=(j,i,minutes,entry)=>recordProduction(j,i,{type:"log",minutes,entry});
  const a=log(log(extra,0,25),0,12);
  const b=log(log(a,0,10,1),3,5);
  const totals=trackedMinutes(b);
  assert.deepEqual([...totals],[["Finish","35"]]);
  const result=calculateActualJob(job.input,{Finish:totals.get("Finish"),Assemble:"30",Print:"30"});
  assert.equal(result.actual.lines[0].amountCents,1458);
  assert.equal(result.estimated.lines[0].amountCents,1250);
  assert.equal(trackedMinutes(recordProduction(b,0,{type:"delete",entry:0})).get("Finish"),"10");
  assert.throws(()=>log(a,0,-1));
  assert.throws(()=>recordProduction(a,0,{type:"remove"}));
  assert.throws(()=>recordProduction(a,null,{type:"add",label:"  "}));
});

test("starting work removes the scheduled start and Today clears production after completion",()=>{
  const schedule={shop:[1,2,3,4,5],pickup:[1,2,3,4,5],start:"2026-12-15",shipments:[{label:"Order"}],
    labor:1,machine:1,prep:0,pack:0,finish:0,session:8,buffer:1,dry:0,transit:2};
  const scheduled={...job,schedule};
  const queue=(item,stage="accepted")=>dailyQueue("2026-12-15",[{item,stage,payment:{}}],[]).map(t=>t.kind);
  assert.deepEqual(queue(scheduled),["start"]);
  const working=start(scheduled);
  assert.deepEqual(queue(working),["production"]);
  assert.deepEqual(queue(working,"completed"),[]);
  assert.deepEqual(queue(working,"cancelled"),[]);
  assert.equal(scheduled.schedule.started,undefined);
});

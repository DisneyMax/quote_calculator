import test from 'node:test';
import assert from 'node:assert/strict';
import {productionLines,saveExtra,previewExtra,validateExtras,history,checkProductionMerge} from './unquoted.mjs';
import {emptyWorkspace,validateWorkspace,previewWorkspaceMerge} from './workspace-store.mjs';
import {jobEconomics,combineItems,itemResults} from './quote.mjs';

const at='2026-12-16T12:00:00Z';
const ring={id:'ring',name:'Ring',unit:'pieces',stock:'10'};
const row={id:'r',category:'material',material:ring,scope:'sellableUnit',usage:'1',rate:{cents:250,units:10}};
const input={quantity:1,batch:{started:1,sellable:1},product:'Bag',priceCents:1000,recipe:[row]};
const job={id:'job',input,final:true,acceptedAt:at,payments:[{cents:100}]};
const data={...emptyWorkspace(),materials:[ring],quotes:[job]};
const labor={id:'time',category:'ownerLabor',usage:'2',scope:'sellableUnit',rate:{cents:3000,units:60}};
const entry={id:'run',at,product:'Keychain',reason:'Complimentary item',note:'Gift',quantity:2,
  lines:productionLines({...input,recipe:[row,labor]},2)};

test('Linked production counts labor and material once, preserving customer and payment data',()=>{
  const next=saveExtra(data,entry,'job');
  const updated=next.quotes[0];
  assert.equal(updated.input,input);
  assert.equal(updated.payments,job.payments);
  assert.equal(next.materials[0].stock,'8');
  assert.equal(next.materials[0].movements[0].productionId,'run');
  assert.equal(ring.stock,'10');
  const result=jobEconomics(updated,{amounts:{r:1}});
  assert.equal(result.extraCost,250);
  assert.equal(result.ownerMinutes,4);
  assert.equal(result.materialDelta,50);
  assert.equal(result.profit,725);
  assert.equal(result.outstanding,900);
  assert.throws(()=>saveExtra(next,entry),/already recorded/);
});
test('Reservations require consent, physical shortage blocks saving, and duplicate ingredients are grouped',()=>{
  const ten={...entry,lines:[{...entry.lines[0],usage:5},{...entry.lines[0],id:'second',usage:5}]};
  assert.throws(()=>saveExtra(data,ten),/reservation/);
  const next=saveExtra(data,ten,null,true);
  assert.equal(next.materials[0].movements.length,1);
  assert.equal(next.materials[0].stock,'0');
  assert.equal(next.quotes,data.quotes);
  assert.throws(()=>saveExtra(next,{...entry,id:'another'},null,true),/exceeds/);
  assert.throws(()=>previewExtra(data,entry,'missing'),/accepted/);
  assert.throws(()=>previewExtra(data,{...entry,lines:[]}),/positive/);
});
test('Backup round trip validates snapshots and refuses a partial stock merge',()=>{
  const next=saveExtra(saveExtra(data,entry,'job'),{...entry,id:'standalone'});
  const copy=validateWorkspace(JSON.parse(JSON.stringify(next)),validateExtras);
  assert.equal(history(copy).length,2);
  checkProductionMerge(copy,previewWorkspaceMerge(emptyWorkspace(),copy).next);
  assert.throws(()=>checkProductionMerge(copy,previewWorkspaceMerge(data,copy).next),/separate/);
  copy.unquoted[0].cost++;
  assert.throws(()=>validateExtras(copy),/cost/);
});
test('Completed multi-product jobs share supplemental costs without changing recorded usage',()=>{
  const order=combineItems(input,[{...input,id:'tag',description:'',product:'Tag',priceCents:500}]);
  const amounts=Object.fromEntries(order.recipe.map(l=>[l.id,1]));
  const completed={...job,input:order,completedAt:at,actualJob:{amounts}};
  const updated=saveExtra({...data,quotes:[completed]},entry,'job').quotes[0];
  const result=jobEconomics(updated);
  const parts=itemResults(order,result.actual);
  assert.equal(parts.reduce((n,p)=>n+p.profit,0),1200);
  assert.equal(parts.reduce((n,p)=>n+p.cost,0),300);
  assert.equal(updated.actualJob,completed.actualJob);
});

import {undoExtra} from './unquoted.mjs';
import {convertMaterialUnit,recordStock} from './inventory.mjs';

test('Undo restores completed job profit and time while retaining later usage and payments',()=>{
  const completed={...job,completedAt:at,actualJob:{amounts:{r:1}},stockRecordedAt:at};
  const saved=saveExtra({...data,quotes:[completed]},entry,'job');
  const later=saveExtra(saved,{...entry,id:'second'});
  const {next,stock}=undoExtra(later,'run');
  assert.equal(later.materials[0].stock,'6');
  assert.equal(stock[0].amount,'2');
  assert.equal(next.materials[0].stock,'8');
  assert.equal(next.materials[0].movements.length,3);
  const restored=next.quotes[0];
  assert.equal(restored.actualJob,completed.actualJob);
  assert.equal(restored.payments,job.payments);
  assert.equal(restored.input,job.input);
  assert.equal(jobEconomics(restored).profit,jobEconomics(completed).profit);
  assert.equal(jobEconomics(restored).ownerMinutes,0);
  assert.equal(jobEconomics(restored).extraCost,0);
  assert.equal(next.unquoted[0].undoneAt,undefined);
  const copy=validateWorkspace(JSON.parse(JSON.stringify(next)),validateExtras);
  assert.throws(()=>undoExtra(copy,'run'),/already undone/);
  assert.throws(()=>checkProductionMerge(next,later),/separate/);
  assert.equal(undoExtra(copy,'second').next.materials[0].stock,'10');
});

test('Undo uses posted quantities after unit conversion and preserves later leather range receipts',()=>{
  const leather={...ring,type:'leather',unit:'sq ft',stockUpper:'12',stockPlus:true};
  const lines=[{...entry.lines[0],material:leather,usage:'0.5000001'}];
  const saved=saveExtra({...data,quotes:[],materials:[leather]},{...entry,lines});
  const received=recordStock(convertMaterialUnit(saved.materials[0],'sq in'),{kind:'receive',amount:'10'});
  const {next}=undoExtra({...saved,materials:[received]},entry.id);
  const item=next.materials[0];
  assert.equal(item.stock,'1450');
  assert.equal(item.stockUpper,'1738');
  assert.equal(item.stockPlus,true);
  assert.equal(item.movements.at(-1).amount,'72');
});

test('Undo is atomic with missing or duplicate deductions and supports cost-only runs',()=>{
  const saved=saveExtra(data,entry,'job');
  assert.throws(()=>undoExtra({...saved,materials:[]},entry.id),/deleted/);
  const item=saved.materials[0];
  for(const movements of [[],[...item.movements,...item.movements]])
    assert.throws(()=>undoExtra({...saved,materials:[{...item,movements}]},entry.id),/verify/);
  assert.equal(item.stock,'8');
  const onlyTime=saveExtra(data,{...entry,lines:[entry.lines[1]]},'job');
  const {next,stock}=undoExtra(onlyTime,entry.id);
  assert.deepEqual(stock,[]);
  assert.equal(next.materials[0],ring);
  assert.equal(jobEconomics(next.quotes[0],{amounts:{r:1}}).extraCost,0);
});

import {previewEdit,saveEdit} from './unquoted.mjs';

test('Revisions preserve later receipts, original dates, payments and actuals, undo only current usage',()=>{
  const completed={...job,completedAt:at,actualJob:{amounts:{r:1}}};
  const second={...ring,id:'brass',name:'Brass',stock:'12'};
  const start=saveExtra({...data,materials:[ring,second],quotes:[completed]},entry,'job');
  const original=start.quotes[0].unquoted[0];
  const later={...start,materials:[recordStock(start.materials[0],{kind:'receive',amount:'5'}),second]};
  const changed={...entry,quantity:3,lines:[{...entry.lines[0],usage:3},{...entry.lines[1],usage:6}]};
  const next=saveEdit(later,original,changed);
  assert.equal(next.materials[0].stock,'12');
  assert.equal(next.materials[0].movements.at(-1).amount,'1');
  assert.equal(jobEconomics(next.quotes[0]).profit,600);
  assert.equal(next.quotes[0].actualJob,completed.actualJob);
  assert.equal(next.quotes[0].payments,completed.payments);
  assert.equal(next.quotes[0].input,completed.input);
  assert.throws(()=>saveEdit(next,original,changed),/changed/);
  const swapped=saveEdit(next,history(next)[0].entry,{...changed,lines:[{...changed.lines[0],material:second}]});
  assert.deepEqual(swapped.materials.map(m=>m.stock),['15','9']);
  const edited=history(swapped)[0].entry;
  assert.equal(edited.at,at);
  assert.equal(edited.revision,2);
  const revised=saveEdit(swapped,edited,{...edited,note:'Revised'});
  assert.equal(revised.materials[1],swapped.materials[1]);
  const copy=validateWorkspace(JSON.parse(JSON.stringify(revised)),validateExtras);
  const restored=undoExtra(copy,entry.id).next;
  assert.deepEqual(restored.materials.map(m=>m.stock),['15','12']);
  assert.equal(jobEconomics(restored.quotes[0]).profit,jobEconomics(completed).profit);
  assert.throws(()=>saveEdit(restored,edited,changed),/undone/);
});

test('Edit requires reservation consent and rejects shortage without partial changes',()=>{
  const start=saveExtra(data,entry);
  const original=start.unquoted[0];
  const change=n=>({...original,lines:[{...entry.lines[0],usage:n}]});
  assert.equal(previewEdit(start,original,change(10)).stock[0].warning,true);
  assert.throws(()=>saveEdit(start,original,change(10)),/reservation/);
  assert.throws(()=>saveEdit(start,original,change(11),true),/exceeds/);
  assert.equal(start.materials[0].stock,'8');
  const full=saveEdit(start,original,change(10),true);
  const partial=saveEdit(full,full.unquoted[0],change(4));
  assert.equal(partial.materials[0].stock,'6');
  assert.equal(undoExtra(partial,original.id).next.materials[0].stock,'10');
});

test('Cost-only history can be linked to stock, unlinked, then corrected again',()=>{
  const laborOnly={...entry,lines:[entry.lines[1]]};
  const start=saveExtra(data,laborOnly);
  const first=saveEdit(start,start.unquoted[0],entry);
  const second=saveEdit(first,first.unquoted[0],laborOnly);
  const third=saveEdit(second,second.unquoted[0],entry);
  assert.equal(third.materials[0].stock,'8');
  assert.equal(undoExtra(third,entry.id).next.materials[0].stock,'10');
});

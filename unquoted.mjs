import {materialParts,calculateQuote,quoteWorkflowStage} from './quote.mjs';
import {stockChange,recordStock,convertStockQuantity,quoteMaterialNeeds,applyQuoteUsage,reservationIndex,stockPosition} from './inventory.mjs';

export const reasons=['Complimentary item','Promotional sample','Replacement','Material waste','Rework','Prototype','Personal use','Other'];

export function productionLines(input,quantity){
  const batch=input.useBatches===false?{started:quantity,sellable:quantity}:input.batch;
  const sources=new Map(input.recipe.map(r=>[r.id,r]));
  return materialParts(calculateQuote({batch,quantity,recipe:input.recipe,priceCents:0}).lines).map(line=>{
    const source=sources.get(line.id);
    const {id,category,label,material,rate,totalUsage}=line;
    return {id:material?JSON.stringify([id,material.id]):id,category,label,material,rate,
      ...(source.scope==="order"?{fixed:true}:{}),
      ...(source.slot?{rule:source.slot}:{}),
      ...(line.itemCount?{itemCount:line.itemCount}:{}),usage:totalUsage,scope:'order'};
  });
}

export function productionCost(entry){
  if(!entry.id||!entry.product?.trim()||!reasons.includes(entry.reason)||typeof entry.note!=='string'||
    entry.note.length>200||!Number.isFinite(Date.parse(entry.at))||!Array.isArray(entry.lines)||
    entry.lines.some(l=>l.scope!=='order'||!['material','packaging','ownerLabor','labor','machine'].includes(l.category)))
    throw Error('Check the production details.');
  const cost=calculateQuote({quantity:entry.quantity,batch:{started:1,sellable:1},priceCents:0,recipe:entry.lines});
  if(!cost.lines.some(l=>Number(l.totalUsage)>0))throw Error('Enter a positive amount for at least one line.');
  return cost;
}
export function history(data){
  return [...(data.unquoted??[]).map(entry=>({entry})),
    ...data.quotes.flatMap(job=>(job.unquoted??[]).map(entry=>({entry,job})))].sort((a,b)=>b.entry.at.localeCompare(a.entry.at));
}
export function validateExtras(data){
  const ids=new Set();
  for(const {entry,job} of history(data)){
    if(ids.has(entry.id)||job&&!['completed','accepted','cancelled'].includes(quoteWorkflowStage(job)))throw Error('Duplicate or invalid production record.');
    if(entry.undoneAt!==undefined && (typeof entry.undoneAt!=="string"||!Number.isFinite(Date.parse(entry.undoneAt))))throw Error("Invalid production reversal date.");
    if(entry.revision!==undefined&&(!Number.isSafeInteger(entry.revision)||entry.revision<1||!Number.isFinite(Date.parse(entry.editedAt))))
      throw Error("Invalid production edit history.");
    ids.add(entry.id);
    if(productionCost(entry).productionCents!==entry.cost)throw Error('Production cost does not match saved usage.');
  }
}
export function previewExtra(data,entry,jobId){
  const job=jobId?data.quotes.find(q=>q.id===jobId):null;
  if(jobId&&(!job||!['accepted','completed'].includes(quoteWorkflowStage(job))))throw Error('Select an accepted or completed order.');
  if(entry.undoneAt!==undefined)throw Error("Cannot record an undone run.");
  if(history(data).some(r=>r.entry.id===entry.id))throw Error('This production was already recorded.');
  const cost=productionCost(entry);
  const reservations=reservationIndex(data.quotes,data.materials);
  const needs=quoteMaterialNeeds(cost.lines,data.materials,reservations);
  const uses=needs.map(n=>{
    if(!n.matchingUnit)throw Error(n.label+' is missing or has changed units.');
    if(n.movementQuantity==='0')throw Error(n.label+' usage is too small for stock tracking.');
    return {id:n.id,unit:n.unit,amount:n.movementQuantity};
  });
  const note=[entry.reason,entry.quantity+' × '+entry.product,job?.input.product,job?.input.customer?.reference,entry.note].filter(Boolean).join(' · ').slice(0,200);
  const materials=uses.length?applyQuoteUsage(data.materials,uses,note,entry.at):data.materials;
  const stock=needs.map(n=>{
    const after=materials.find(m=>m.id===n.id);
    after.movements.at(-1).productionId=entry.id;
    const position=stockPosition(after,reservations);
    return {name:n.label,unit:n.unit,amount:n.movementQuantity,before:n.item.stock,after:after.stock,
      available:position.available,warning:position.unknown||position.shortage!=='0'};
  });
  return {job,cost,stock,materials};
}

export function saveExtra(data,entry,jobId,allowReserved=false){
  const {job,cost,stock,materials}=previewExtra(data,entry,jobId);
  if(!allowReserved&&stock.some(s=>s.warning))throw Error('Confirm the stock reservation warning before saving.');
  const saved={...entry,cost:cost.productionCents};
  if(!job)return {...data,materials,unquoted:[...(data.unquoted??[]),saved]};
  return {...data,materials,quotes:data.quotes.map(q=>q===job?{...q,unquoted:[...(q.unquoted??[]),saved]}:q)};
}

export function checkProductionMerge(incoming,next){
  const rows=new Map(history(next).map(r=>[r.entry.id,r]));
  const materials=new Map(next.materials.map(m=>[m.id,m]));
  const error="This merge would separate production history from its stock movements. Restore the complete backup instead.";
  for(const {entry,job} of history(incoming)){
    const match=rows.get(entry.id);
    if(!match||match.job?.id!==job?.id||JSON.stringify(match.entry)!==JSON.stringify(entry))throw Error(error);
  }
  for(const item of incoming.materials){
    for(const movement of item.movements??[]){
      if(movement.productionId&&!materials.get(item.id)?.movements?.some(m=>m.productionId===movement.productionId&&m.kind===movement.kind&&m.productionRevision===movement.productionRevision&&m.amount===movement.amount))throw Error(error);
    }
  }
}

export function undoExtra(data,id,at=new Date().toISOString()){
  const row=history(data).find(r=>r.entry.id===id);
  if(!row||row.entry.undoneAt)throw Error("This production run is missing or was already undone.");
  const {entry,job}=row;
  const remaining=new Set(productionCost(entry).lines.filter(l=>l.material?.id&&Number(l.totalUsage)>0).map(l=>l.material.id));
  const stock=[];
  const materials=data.materials.map(item=>{
    const moves=item.movements?.filter(m=>m.productionId===id)??[];
    const expected=remaining.delete(item.id);
    if(!expected&&!moves.length)return item;
    const latest=moves.at(-1);
    let revision=-1;
    for(const move of moves){
      const n=move.productionRevision??0;
      if(!Number.isSafeInteger(n)||n<=revision||n>(entry.revision??0)||
        (n===0?move.kind!=="use":typeof move.productionBalance!=="string"))
        throw Error("Cannot verify the production changes for "+item.name+".");
      revision=n;
    }
    const balance=latest?.productionBalance??latest?.amount;
    if(!expected&&balance==="0")return item;
    if(!expected||!latest||balance==="0")
      throw Error("Cannot verify the original stock deduction for "+item.name+". Nothing was changed.");
    // Restore the actual rounded deduction in today's unit, preserving later movements.
    const amount=convertStockQuantity(balance,latest.unit,item.unit);
    const result=recordStock(item,{kind:"receive",amount,date:at,note:("Undo production · "+entry.reason+" · "+entry.product).slice(0,200)});
    Object.assign(result.movements.at(-1),{productionId:id,productionRevision:(entry.revision??0)+1,productionBalance:"0"});
    stock.push({id:item.id,name:item.name,unit:item.unit,amount,before:item.stock,after:result.stock});
    return result;
  });
  if(remaining.size)throw Error("A material used in this run was deleted. Restore the material from backup before undoing production.");
  const reverse=entries=>entries.map(e=>e===entry?{...e,undoneAt:at}:e);
  const next={...data,materials};
  if(job)next.quotes=data.quotes.map(q=>q===job?{...q,unquoted:reverse(q.unquoted)}:q);
  else next.unquoted=reverse(data.unquoted);
  return {next,stock,job,entry};
}

// Compare against the posted deduction, including prior corrections, in today's units.
// The simulated undo is never persisted. Only the difference moves stock.
export function previewEdit(data,original,changes,at=new Date().toISOString()){
  const {entry,job,stock:posted}=undoExtra(data,original.id,at);
  if(entry!==original)throw Error("Production changed. Reopen the record before editing.");
  const revision=(entry.revision??0)+1;
  const edited={...entry,quantity:changes.quantity,reason:changes.reason,note:changes.note,
    lines:changes.lines,editedAt:at,revision};
  const cost=productionCost(edited);
  edited.cost=cost.productionCents;
  const before=new Map(posted.map(s=>[s.id,s.amount]));
  const after=new Map();
  for(const need of quoteMaterialNeeds(cost.lines,data.materials)){
    if(!need.matchingUnit||need.movementQuantity==="0")throw Error("Check the unit and amount for "+need.label+".");
    after.set(need.id,need.movementQuantity);
  }
  const reservations=reservationIndex(data.quotes,data.materials);
  const stock=[];
  const materials=data.materials.map(item=>{
    const balance=after.get(item.id)??"0";
    const {amount,kind}=stockChange(before.get(item.id)??"0",balance);
    if(amount==="0")return item;
    let result;
    try{
      result=recordStock(item,{kind,amount,date:at,note:("Edit production · "+edited.product+" · "+edited.reason).slice(0,200)});
    }catch(e){throw Error(item.name+" · "+e.message);}
    Object.assign(result.movements.at(-1),{productionId:entry.id,productionRevision:revision,productionBalance:balance});
    const position=stockPosition(result,reservations);
    stock.push({name:item.name,amount,unit:item.unit,kind,before:item.stock,after:result.stock,
      warning:kind==="use"&&(position.unknown||position.shortage!=="0")});
    return result;
  });
  const replace=rows=>rows.map(r=>r===entry?edited:r);
  const next={...data,materials};
  if(job)next.quotes=data.quotes.map(q=>q===job?{...q,unquoted:replace(q.unquoted)}:q);
  else next.unquoted=replace(data.unquoted);
  return {next,stock,cost};
}

export function saveEdit(data,original,changes,allowReserved=false){
  const {next,stock}=previewEdit(data,original,changes);
  if(!allowReserved&&stock.some(s=>s.warning))throw Error("Confirm the stock reservation warning before saving.");
  return next;
}

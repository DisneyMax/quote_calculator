import {canonicalStockUnit,convertStockQuantity} from "./inventory.mjs";
import {calculateQuote, solvePrice, fitsSlot} from "./quote.mjs";

export function productInput(product,variantId){
  const input=product.input;
  const base={...input,recipeId:product.id};
  if(!variantId) return base;
  const variant=product.variants?.find(v=>v.id===variantId);
  if(!variant) throw Error("This variant is no longer available.");
  const edits=new Map(variant.lines.map(line=>[line.id,line]));
  const recipe=input.recipe.map(row=>{
    const edit=edits.get(row.id);
    if(!edit) return row;
    const next={...row,...edit.replacement};
    if(edit.usage!=null){
      next.usage=edit.usage;
      delete next.cutArea;
    }
    return next;
  });
  const customer={...input.customer};
  if(variant.photo) customer.photo=variant.photo;
  if(variant.description) customer.description=variant.description;
  return {...base,variantId,product:input.product+" · "+variant.name,customer,recipe,
    priceCents:variant.priceCents??input.priceCents,targetBasisPoints:variant.targetBasisPoints??input.targetBasisPoints};
}

export function validateCatalog(products){
  const skus=new Set();
  for(const product of products){
    if(product.category!=null && typeof product.category!=="string") throw Error("Invalid product category.");
    const variants=product.variants??[];
    if(!Array.isArray(variants)) throw Error("Invalid variants.");
    const ids=new Set(),names=new Set();
    for(const entry of [product,...variants]){
      const sku=(entry.sku??"").trim().toLowerCase();
      if(sku && skus.has(sku)) throw Error("This SKU is already in use. Enter a unique SKU.");
      if(sku) skus.add(sku);
      if(entry===product) continue;
      if(!Array.isArray(entry.lines) || (entry.description!=null && typeof entry.description!=="string"))
        throw Error("Invalid variant details.");
      const name=entry.name.trim().toLowerCase();
      if(!name || names.has(name) || !entry.id || typeof entry.id!=="string" || ids.has(entry.id))
        throw Error("Give each variant a unique name.");
      names.add(name);
      ids.add(entry.id);
      const seen=new Set();
      for(const line of entry.lines){
        const original=product.input.recipe.find(r=>r.id===line.id);
        if(!original || seen.has(line.id)) throw Error("Update the affected variant before removing that recipe line.");
        seen.add(line.id);
        if(line.category!==original.category || line.scope!==original.scope || line.unit!==original.material?.unit)
          throw Error("Clear the variant override before changing this line’s category, basis or unit.");
        const replacement=line.replacement;
        if(replacement && (!original.material || !replacement.material?.id || replacement.material.unit!==original.material.unit ||
          Object.keys(replacement).some(key=>!["material","rate","label"].includes(key)))) throw Error("Check the replacement material and unit.");
      }
      const input=productInput(product,entry.id);
      if(!Number.isInteger(input.targetBasisPoints)||input.targetBasisPoints<0||input.targetBasisPoints>=10000)
        throw Error("Enter a margin below 100%.");
      calculateQuote(input);
    }
  }
}

// A variant job may change only that variant's usage overrides.
export function updateProductUsage(product,variantId,recipe){
  if(!variantId) return {...product,input:{...product.input,recipe}};
  const current=productInput(product,variantId);
  const variants=product.variants.map(v=>{
    if(v.id!==variantId) return v;
    const lines=new Map(v.lines.map(line=>[line.id,line]));
    recipe.forEach((row,i)=>{
      if(row.usage===current.recipe[i].usage) return;
      const {id,category,scope,material}=product.input.recipe[i];
      const edit={...lines.get(id),id,category,scope,unit:material?.unit};
      if(Number(row.usage)===Number(product.input.recipe[i].usage)) delete edit.usage;
      else edit.usage=row.usage;
      if(edit.usage==null && !edit.replacement) lines.delete(id);
      else lines.set(id,edit);
    });
    return {...v,lines:[...lines.values()]};
  });
  return {...product,variants};
}

export function catalogEstimate(saved,current,capacity={}){
  const old=calculateQuote(saved);
  const quote=calculateQuote(current);
  const minutes=types=>quote.lines.reduce((n,r)=>types.includes(r.category)?n+r.minutes:n,0);
  const labor=minutes(["ownerLabor","labor"]),machine=minutes(["machine"]);
  const limits=[];
  if(labor && capacity?.labor!=null) limits.push(capacity.labor*60/labor);
  if(machine && capacity?.machine!=null) limits.push(capacity.machine*60/machine);
  const weekly=limits.length?Math.floor(Math.min(...limits))*current.quantity:null;
  const changes=quote.lines.flatMap((line,i)=>{
    const previous=old.lines[i];
    if(previous.amountCents===line.amountCents) return [];
    return [{label:line.label,from:previous.amountCents,to:line.amountCents}];
  });
  let suggested=null;
  try {if(quote.productionCents>0) suggested=solvePrice(current,current.targetBasisPoints)} catch { /* Unreachable margin. */ }
  // A decision covers the same rates across order sizes. A new rate prompts review again.
  const signature=JSON.stringify([current.priceCents,current.targetBasisPoints,current.feeBasisPoints,
    current.fixedFeeCents,current.shippingCents,current.shippingChargeCents,current.setupCents,current.discountCents,
    current.recipe.map(r=>[r.id,r.material?.id,r.usage,r.scope,r.rate.cents,r.rate.units])]);
  return {old,quote,labor,machine,weekly,changes,suggested,signature};
}

// Inspect saved rates without mutating the editor. A split must keep one common unit.
export function reviewPrices(recipes,{materials,materialChoice,shopRateCost,final=false}){
  const library=new Map(materials.map(m=>[m.id,m]));
  const missing=new Map(),warnings=new Set(),changes=[],checked=new Set();
  function compare(old,next,label,usage){
    const converted=canonicalStockUnit(old.material?.unit)!==canonicalStockUnit(next.material?.unit);
    if(!converted&&old.rate.cents===next.rate.cents&&Number(old.rate.units)===Number(next.rate.units))return old;
    changes.push({label,old,next,usage:converted?usage:null});
    return {...old,...next};
  }
  function inspect(row){
    const rateId=row.shopRate?.id??row.preset;
    if(rateId){
      checked.add("rate:"+rateId);
      const next=shopRateCost(rateId,row);
      if(!next){
        missing.set("rate:"+rateId,{label:row.label||rateId,kind:"shop rate"});
        return row;
      }
      const updated=compare(row,next,row.label||next.label);
      if(updated!==row)delete updated.preset;
      return updated;
    }
    if(!row.material?.id)return row;
    const parts=[row,...(row.mix??[])];
    const sources=parts.map(part=>{
      const key="material:"+part.material.id;
      checked.add(key);
      const item=library.get(part.material.id);
      if(!item)missing.set(key,{label:part.label||part.material.name,kind:"material"});
      return item;
    });
    const unit=canonicalStockUnit(row.material.unit);
    const units=sources.map(m=>m?canonicalStockUnit(m.unit):unit);
    let usage=row.usage;
    if(units.some(u=>u!==unit)){
      try{
        if(final)throw Error("Create a draft to convert finalized quote units.");
        if(new Set(units).size!==1)throw Error("Split materials must share one unit. Review the selected materials.");
        usage=convertStockQuantity(row.usage,unit,units[0],9);
      }catch(e){
        warnings.add(row.label+" · "+e.message);
        return row;
      }
    }
    if(row.slot&&sources.some(m=>m&&!fitsSlot({...row,material:{unit:units[0]}},m))){
      warnings.add(row.label+" · Check the selected materials against the recipe type and weight limits.");
      return row;
    }
    const updated=parts.map((part,i)=>sources[i]?compare(part,materialChoice(sources[i]),part.label,[row.usage,usage]):part);
    return {...updated[0],usage,...(row.mix?{mix:updated.slice(1)}:{})};
  }
  const proposed=recipes.map(lines=>lines.map(inspect));
  const messages=[];
  for(const kind of ["material","shop rate"]){
    const count=[...missing.values()].filter(m=>m.kind===kind).length;
    if(count)messages.push(count+" "+kind+(count===1?"":"s")+" missing from "+(kind==="material"?"library":"Shop rates"));
  }
  if(warnings.size)messages.push(warnings.size+(warnings.size===1?" line needs review":" lines need review"));
  const prices=changes.filter(c=>!c.usage).length;
  const units=changes.length-prices;
  if(prices)messages.push(prices+(prices===1?" price change available":" price changes available"));
  if(units)messages.push(units+(units===1?" unit change available":" unit changes available"));
  const status=messages.length?messages.join(" · "):checked.size?"All rates are up to date":"";
  const state=missing.size||warnings.size?"issue":changes.length?"changed":checked.size?"current":"empty";
  return {proposed,changes,missing:[...missing.values()],warnings:[...warnings],status,state,count:checked.size};
}

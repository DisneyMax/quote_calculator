import {calculateQuote, solvePrice} from "./quote.mjs";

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

import test from "node:test";
import assert from "node:assert/strict";
import {calculateQuote,combineItems,fitsSlot,jobEconomics,materialParts,validateOrder} from "./quote.mjs";
import {reservationIndex,quoteMaterialNeeds} from "./inventory.mjs";
import {productionLines,productionCost} from "./unquoted.mjs";
import {productInput} from "./catalog.mjs";

function color(id,weight,cost){
  return {label:id,material:{id,name:id,type:"leather",weight,unit:"sq ft"},rate:{cents:cost,units:1}};
}
const red=color("Red",3,1000),olive=color("Olive",3.5,2000),black=color("Black",4,1500);
const strip={...red,id:"strip",category:"material",scope:"sellableUnit",usage:"0.1",
  slot:{type:"leather",min:3,max:4},mix:[{...olive,quantity:2}]};
const ring={id:"ring",category:"material",material:{id:"ring",unit:"pieces"},scope:"sellableUnit",usage:1,rate:{cents:30,units:1}};
const labor={id:"work",category:"ownerLabor",scope:"order",usage:6,rate:{cents:3000,units:60}};
const input={product:"Keychain",quantity:5,batch:{started:1,sellable:1},priceCents:2000,recipe:[strip,ring,labor]};
const materials=[red,olive,black,ring].map(p=>({...p.material,stock:"10"}));
const job={input,id:"order",final:true,acceptedAt:"2026-12-16"};

test("Material choices enforce type, stock unit, half-ounce bounds and distinct positive counts",()=>{
  assert.ok(fitsSlot(strip,black.material));
  for(const patch of [{weight:5},{weight:null},{type:"thread"},{unit:"sq in"}])
    assert.ok(!fitsSlot(strip,{...black.material,...patch}));
  for(const patch of [{slot:{type:"leather",min:2.25}},{mix:[{...red,quantity:1}]},
    ...[0,1.2,5,6].map(quantity=>({mix:[{...olive,quantity}]}))])
    assert.throws(()=>calculateQuote({...input,recipe:[{...strip,...patch}]}),RangeError);
});

test("A color split keeps fixed costs and saved prices, with independent reservations and overrides",()=>{
  const saved=structuredClone(input);
  const quote=calculateQuote(input);
  assert.deepEqual(quote.lines.map(l=>l.amountCents),[700,150,300]);
  assert.equal(quote.productionCents,1150);
  const index=reservationIndex([job],materials);
  assert.deepEqual([...index].map(([id,list])=>[id,list[0].amount]),[["Red","0.3"],["Olive","0.2"],["ring","5"]]);
  const override={...job,reservationOverrides:[{id:"Olive",unit:"sq ft",amount:"0.25"}]};
  assert.equal(reservationIndex([override],materials).get("Olive")[0].amount,"0.25");
  const result=jobEconomics(job,{amounts:{strip:"0.5",ring:5,work:6},selections:{strip:black}});
  assert.equal(result.materialDelta,50);
  assert.deepEqual(result.differences.map(l=>l.cost),[-300,-400,750]);
  assert.deepEqual(quoteMaterialNeeds(result.actual.lines,materials).map(l=>l.id),["Black","ring"]);
  assert.equal(result.estimated.productionCents,1150);
  assert.equal(result.actual.customerTotalCents,10000);
  assert.deepEqual(input,saved);
});

test("Batch waste and fractional usage are apportioned exactly across three materials",()=>{
  const recipe=[{...strip,scope:"startedUnit",usage:"0.033333333",mix:[{...olive,quantity:2},{...black,quantity:1}]},ring,labor];
  const batch={...input,recipe,quantity:6,batch:{started:7,sellable:6}};
  const result=calculateQuote(batch);
  const parts=materialParts(result.lines);
  assert.deepEqual(parts.slice(0,3).map(l=>l.itemCount),[3,2,1]);
  assert.equal(parts.slice(0,3).reduce((n,l)=>n+Math.round(Number(l.totalUsage)*1e9),0),233333331);
  const lines=productionLines(batch,6);
  assert.equal(lines.length,5);
  assert.equal(productionCost({id:"run",product:"Keychain",quantity:6,at:"2026-12-16",reason:"Prototype",note:"",lines}).productionCents,result.productionCents);
});

test("Multi-product allocations use each product quantity and do not alter variant defaults",()=>{
  const second={...input,id:"second",description:"",quantity:3,product:"Tag"};
  const order=combineItems(input,[second]);
  validateOrder(order);
  assert.deepEqual(quoteMaterialNeeds(calculateQuote(order).lines,materials).map(n=>n.required),["0.4","0.4","8"]);
  const base={...input,recipe:[{...strip,mix:[]}]};
  const variant=productInput({id:"p",input:base,variants:[{id:"v",name:"Large",lines:[{id:"strip",replacement:olive}]}]},"v");
  assert.equal(variant.recipe[0].slot.min,3);
  assert.equal(variant.recipe[0].material.id,"Olive");
  assert.equal(base.recipe[0].material.id,"Red");
});

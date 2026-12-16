import test from "node:test";
import assert from "node:assert/strict";
import {reviewPrices,productInput,validateCatalog,updateProductUsage,catalogEstimate} from "./catalog.mjs";
import {emptyWorkspace,previewWorkspaceMerge} from "./workspace-store.mjs";
import {reservationIndex,stockPosition} from "./inventory.mjs";

const hide={id:"front",category:"material",scope:"sellableUnit",usage:"1",material:{id:"red",unit:"sq ft"},label:"Red",rate:{cents:1000,units:1}};
const time={id:"finish",category:"ownerLabor",scope:"order",usage:"30",rate:{cents:3000,units:60}};
const input={product:"Wallet",priceCents:6000,targetBasisPoints:5000,quantity:2,batch:{started:1,sellable:1},
  feeBasisPoints:0,customer:{description:"Leather"},recipe:[hide,time]};
const blue={id:"blue",unit:"sq ft",stock:"4"};
const variant={id:"ocean",name:"Ocean",sku:"W2",lines:[
  {id:hide.id,unit:"sq ft",scope:hide.scope,category:hide.category,replacement:{material:{id:blue.id,unit:blue.unit},label:"Blue",rate:{cents:1500,units:1}}},
  {id:time.id,scope:time.scope,category:time.category,usage:"45"}
]};
const product={id:"p",input,sku:"W1",variants:[variant]};

test("legacy recipes work directly and variants inherit base changes without mutating issued inputs",()=>{
  validateCatalog([{id:"p",input}]);
  const issued=productInput(product,"ocean");
  const updated=productInput({...product,input:{...input,priceCents:7000,recipe:[{...hide,usage:"2"},time]}},"ocean");
  assert.equal(updated.recipe[0].usage,"2");
  assert.equal(updated.recipe[1].usage,"45");
  assert.equal(updated.priceCents,7000);
  assert.equal(issued.priceCents,6000);
  assert.equal(issued.recipe[0].usage,"1");
  assert.equal(issued.customer.description,"Leather");
  assert.equal(input.recipe[0].material.id,"red");
});
test("catalog validates duplicate SKUs, missing rows and incompatible materials",()=>{
  const check=v=>validateCatalog([{...product,variants:[v]}]);
  check(variant);
  assert.throws(()=>check({...variant,sku:" w1 "}));
  assert.throws(()=>check({...variant,lines:[{...variant.lines[0],id:"gone"}]}));
  assert.throws(()=>check({...variant,lines:[{...variant.lines[0],unit:"grams"}]}));
  assert.throws(()=>productInput(product,"missing"));
});
test("backup restores the variant and accepted jobs reserve the replacement material",()=>{
  const backup=JSON.parse(JSON.stringify({...emptyWorkspace(),products:[product]}));
  const restored=previewWorkspaceMerge(emptyWorkspace(),backup).next.products;
  validateCatalog(restored);
  const order={id:"job",input:productInput(restored[0],"ocean"),final:true,acceptedAt:"2026-12-15"};
  const index=reservationIndex([order],[blue]);
  assert.equal(stockPosition(blue,index).reserved,"2");
  assert.equal(index.has("red"),false);
});
test("material rate changes affect margin and suggested price, keeping the original estimate",()=>{
  const saved=productInput(product,"ocean");
  const current={...saved,recipe:[{...saved.recipe[0],rate:{cents:2000,units:1}},saved.recipe[1]]};
  const report=catalogEstimate(saved,current,{labor:3,machine:null});
  assert.equal(report.labor,45);
  assert.equal(report.weekly,8);
  assert.equal(report.changes.length,1);
  assert.equal(report.suggested,6250);
  assert.equal(report.quote.profitCents,report.old.profitCents-1000);
  assert.equal(saved.priceCents,6000);
  assert.equal(report.signature,catalogEstimate({...saved,quantity:3},{...current,quantity:3}).signature);
});
test("applying variant actuals affects only that variant and retains its material",()=>{
  const issued=productInput(product,"ocean");
  const next=updateProductUsage(product,"ocean",[issued.recipe[0],{...issued.recipe[1],usage:"65"}]);
  validateCatalog([next]);
  assert.equal(productInput(next,"ocean").recipe[1].usage,"65");
  assert.equal(productInput(next,"ocean").recipe[0].material.id,"blue");
  assert.equal(next.input.recipe[1].usage,"30");
  assert.equal(issued.recipe[1].usage,"45");
});

const rates={
  materials:[{...hide.material,type:"leather",cost:1000},{...blue,type:"leather",cost:1800}],
  materialChoice:m=>({material:m,label:m.id,rate:{cents:m.cost,units:"1.0"}}),
  shopRateCost:()=>null
};

test("Automatic checks ignore custom costs and match numerically equivalent rate units",()=>{
  assert.equal(reviewPrices([[],[time]],rates).state,"empty");
  assert.equal(reviewPrices([[hide]],rates).state,"current");
});

test("Multiple products and a split report both missing links and available changes without mutating saved rates",()=>{
  const mixed={...hide,slot:{type:"leather"},mix:[{material:blue,label:"Blue",rate:{cents:1200,units:1},quantity:1}]};
  const recipes=[[mixed],[{...time,shopRate:{id:"owner"}},{...hide,material:{id:"gone",unit:"sq ft"}}]];
  const before=structuredClone(recipes);
  const review=reviewPrices(recipes,rates);
  assert.equal(review.state,"issue");
  assert.equal(review.missing.length,2);
  assert.equal(review.changes.length,1);
  assert.equal(review.proposed[0][0].mix[0].rate.cents,1800);
  assert.equal(review.proposed[0][0].mix[0].quantity,1);
  assert.deepEqual(recipes,before);
});

test("Unit conversions respect finalized quotes and incompatible split units",()=>{
  const options={...rates,materials:[{...rates.materials[0],unit:"sq in"},rates.materials[1]]};
  assert.equal(reviewPrices([[hide]],options).proposed[0][0].usage,"144");
  const locked=reviewPrices([[hide]],{...options,final:true});
  assert.equal(locked.state,"issue");
  assert.equal(locked.changes.length,0);
  const mixed={...hide,mix:[{...hide,material:blue,quantity:1}]};
  assert.equal(reviewPrices([[mixed]],options).state,"issue");
});

import test from "node:test";
import assert from "node:assert/strict";
import {calculateQuote,orderItem,combineItems,firstItem,validateOrder,itemResults,jobEconomics,rankProducts} from "./quote.mjs";
import {reservationIndex,stockPosition} from "./inventory.mjs";
import {productionSteps} from "./production.mjs";
const material={id:"m",unit:"sq ft",stock:"50"};
const first={product:"Wallet",quantity:2,priceCents:8500,batch:{started:1,sellable:1},customer:{description:"Red"},feeBasisPoints:300,
  fixedFeeCents:30,discountCents:200,shippingChargeCents:1500,setupCents:200,recipe:[
  {id:"hide",material,category:"material",scope:"sellableUnit",usage:"1.5",rate:{cents:100,units:1}},
  {id:"finish",category:"ownerLabor",scope:"order",usage:"30",rate:{cents:2500,units:60}}]};
const second=orderItem({...first,quantity:5,batch:{started:3,sellable:2},priceCents:4500,product:"Tag",
  recipe:[{...first.recipe[0],scope:"startedUnit",usage:"1"},{...first.recipe[1],scope:"batch",usage:"10"}]},"tags");
const order=combineItems(first,[second]);
test("cart keeps each batch basis, applies shared costs once and reconciles to cents",()=>{
  const result=calculateQuote(order);
  assert.equal(result.customerTotalCents,41000);
  assert.equal(result.feeCents,1260);
  assert.equal(result.productionCents,3700);
  assert.deepEqual(result.lines.map(l=>l.totalUsage),["3","30","9","30"]);
  const parts=itemResults(order);
  assert.equal(parts.reduce((s,p)=>s+p.profit,0),result.profitCents);
  assert.equal(parts.reduce((s,p)=>s+p.revenue,0),41000);
  assert.equal(firstItem(order).customer.description,"Red");
});
test("shared stock, distinct timer IDs and actual profits survive a round trip",()=>{
  const input=JSON.parse(JSON.stringify(order));
  validateOrder(input);
  const job={id:"one",input,final:true,acceptedAt:"now"};
  assert.equal(stockPosition(material,reservationIndex([job],[material])).reserved,"12");
  const steps=productionSteps(job);
  assert.equal(steps.length,2);
  assert.notEqual(steps[0].lineId,steps[1].lineId);
  const amounts=Object.fromEntries(input.recipe.map(row=>[row.id,row.usage]));
  amounts[steps[0].lineId]="65";
  const row=jobEconomics({...job,actualJob:{amounts}});
  const ranked=rankProducts([row]);
  assert.equal(ranked.length,2);
  assert.equal(ranked[0].profit+ranked[1].profit,row.profit);
});
test("shipping checks each item even if the destination totals match",()=>{
  const shippingDestinations=[{quantity:3,allocations:[2,1]},{quantity:4,allocations:[0,4]}];
  validateOrder({...order,shippingDestinations});
  shippingDestinations[0].allocations=[1,2];
  assert.throws(()=>validateOrder({...order,shippingDestinations}),/Wallet/);
  assert.throws(()=>validateOrder({...order,recipe:[]}));
});

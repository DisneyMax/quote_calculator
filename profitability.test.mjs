import test from "node:test";
import assert from "node:assert/strict";
import {costComparison,applyActualsToRecipe,jobEconomics,summarizeJobs,rankProducts,repeatPrice,calculateQuote} from "./quote.mjs";

const input={product:"Tag",channel:"Direct",priceCents:5000,quantity:2,batch:{started:1,sellable:1},
 targetBasisPoints:5000,shippingCents:500,feeBasisPoints:300,customer:{name:"Example"},
 recipe:[
  {id:"hide",category:"material",label:"Leather",scope:"sellableUnit",rate:{cents:1000,units:1},usage:"1"},
  {id:"owner",category:"ownerLabor",scope:"order",rate:{cents:2400,units:60},usage:"30"},
  {id:"laser",category:"machine",scope:"order",rate:{cents:60,units:60},usage:"10"}
 ]};
const job={input,actualJob:{amounts:{hide:"2.5",owner:"60",laser:"12"}}};
test("recorded usage changes job profit, owner earnings and time without charging twice",()=>{
 const r=jobEconomics(job);
 assert.equal(r.profit,10000-2500-2400-12-500-300);
 assert.equal(r.ownerCost,2400);
 assert.equal(r.hourly,r.profit+2400);
 assert.equal(r.materialDelta,500);
 assert.equal(r.laborDelta,30);
 assert.equal(r.machineDelta,2);
 assert.equal(r.outstanding,10000);
 assert.equal(r.differences.length,3);
});
test("added shipping, reviewed taxes and fees, unpaid orders and overrides reconcile",()=>{
 const paid={...job,additionalShippingCents:900,payments:[{cents:10900,book:{fee:180,tax:300}}]};
 const r=jobEconomics(paid);
 assert.equal(r.revenue,10600);assert.equal(r.fees,180);assert.equal(r.outstanding,0);
 const override=jobEconomics(paid,{...job.actualJob,shippingCents:1000,feeCents:0});
 assert.equal(override.profit,r.profit-320);
 const refund=jobEconomics({...paid,payments:[...paid.payments,{cents:-1000,book:{tax:20}}]});
 assert.equal(refund.outstanding,1000);assert.equal(refund.tax,280);
 assert.throws(()=>jobEconomics(job,{...job.actualJob,feeCents:-1}));
});
test("summary weights margins and excludes jobs without owner hours from hourly earnings",()=>{
 const a=jobEconomics(job);
 const b=jobEconomics({input:{...input,product:"Case",priceCents:15000},actualJob:{amounts:{...job.actualJob.amounts,owner:"0"}}});
 const totals=summarizeJobs([a,b]);
 assert.equal(totals.margin,(a.profit+b.profit)/40000);
 assert.equal(totals.hourly,a.hourly);assert.equal(b.hourly,null);
 assert.equal(rankProducts([a,b])[0].name,"Case");
 assert.equal(rankProducts([a,a])[0].count,2);
 assert.equal(summarizeJobs([]).margin,null);
});
test("repeat pricing preserves the order, strips private fields and meets the selected margin",()=>{
 const original=structuredClone(job);
 const price=repeatPrice(job,4500);
 assert.ok(calculateQuote(price).actualMargin>=0.45);
 assert.equal(price.recipe[0].usage,"1.25");
 assert.equal(price.customer,undefined);
 assert.deepEqual(job,original);
 assert.throws(()=>repeatPrice(job,9800));
 assert.throws(()=>repeatPrice({...job,actualJob:{amounts:{hide:"0",owner:"0",laser:"0"}}}));
});
test("cost review reconciles materials, owner labor, machine usage and profit",()=>{
 const actualJob={amounts:{...job.actualJob.amounts,owner:"65"}};
 const report=costComparison(jobEconomics({input,actualJob}));
 const find=label=>report.find(row=>row.label===label);
 assert.equal(find("Labor time").delta,35);
 assert.equal(find("Labor cost").delta,1400);
 assert.equal(find("Machine time").delta,2);
 assert.equal(find("Materials and packaging").delta,500);
 assert.equal(find("Profit").delta,-1902);
 assert.equal(find("Production cost").delta,1902);
});
test("recipe preview normalizes per-item amounts and preserves job history and unrelated rows",()=>{
 const saved=structuredClone(job);
 const template=structuredClone(input);
 template.recipe.push({...template.recipe[1],id:"new"});
 const preview=applyActualsToRecipe(template,input,job.actualJob.amounts);
 assert.equal(preview.changed,3);
 assert.equal(preview.recipe[0].usage,"1.25");
 assert.equal(preview.recipe[3],template.recipe[3]);
 assert.deepEqual(job,saved);
 assert.equal(template.recipe[0].usage,"1");
 const next={...template,recipe:preview.recipe};
 assert.equal(applyActualsToRecipe(next,input,job.actualJob.amounts).changed,0);
 assert.deepEqual(job,saved);
});

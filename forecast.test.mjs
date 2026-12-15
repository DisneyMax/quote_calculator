import test from "node:test";
import assert from "node:assert/strict";
import {monthly} from "./forecast.mjs";
const quote={product:"Tag",channel:"Shop",quantity:2,batch:{started:1,sellable:1},priceCents:5000,recipe:[]};
const plan={name:"Test",marketing:500,overhead:1000,admin:1,adminRate:2000,savings:1000,reserve:0,
 orders:[{quote,count:2},{quote:{...quote,channel:"Web"},count:1}]};
test("legacy shared selling costs and unpaid admin reconcile",()=>{
 assert.deepEqual(monthly(plan).overview,{revenue:30000,operating:26500,cash:25500,ownerHours:1,adminCost:2000});
});
test("named channel and shared costs allocated to the cent once",()=>{
 const result=monthly({...plan,costs:[{kind:"Advertising",name:"Web ads",basis:"channel",target:"Web",amount:1001}]});
 assert.equal(result.overview.operating,25499);
 assert.equal(result.allocations.reduce((s,[,v])=>s+v,0),1501);
 assert.equal(result.groups.find(([k])=>k==="channel · Web")[1],8832);
 assert.match(result.warnings[0],/acquired orders/);
 assert.equal(result.statement.filter(([k])=>k==="Web ads").length,1);
});
test("event capacity includes machine time and product volume",()=>{
 const recipe=[{id:"laser",category:"machine",scope:"order",usage:"60",rate:{cents:100,units:60}}];
 const result=monthly({...plan,orders:[{quote:{...quote,recipe},count:2}],costs:[{kind:"Event",name:"Fair",basis:"product",target:"Tag",amount:500,capacity:1}]});
 assert.match(result.warnings[0],/4 units.*Over capacity/);
});
test("a quoted shipping expense does not get counted twice",()=>{
 const result=monthly({...plan,costs:[{name:"Shipping",amount:900,basis:"Shared",included:true}]});
 assert.equal(result.overview.operating,26500);
 assert.match(result.warnings[0],/No extra expense/);
});
test("shared field survives reopen and excluded expenses stay out of the statement",()=>{
 const legacy=monthly(plan);
 const reopened=JSON.parse(JSON.stringify({...plan,costs:[]}));
 assert.deepEqual(monthly(reopened),legacy);
 const result=monthly({...reopened,costs:[
  {name:"Web only",amount:701,basis:"channel",target:"Web"},
  {name:"Already quoted",amount:200,basis:"Shared",included:true}
 ]});
 assert.equal(result.sellingCostTotal,1201);
 assert.equal(result.allocations.reduce((sum,[,v])=>sum+v,0),1201);
 assert.ok(!result.statement.some(([label])=>label==="Already quoted"));
 assert.equal(result.overview.cash,legacy.overview.cash-701);
 const empty=monthly({...plan,orders:[]});
 assert.deepEqual(empty.allocations,[["Shared selling costs · Unassigned",500]]);
});

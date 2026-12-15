import test from "node:test";
import assert from "node:assert/strict";
import {restockPlan,receivePurchase,validatePurchaseOrders,remainingOrderQuantity} from "./inventory.mjs";
import {emptyWorkspace,validateWorkspace,previewWorkspaceMerge,reviewWorkspaceChanges} from "./workspace-store.mjs";

const leather={id:"m",name:"Red",stock:"3",stockUpper:"4",stockPlus:true,unit:"sq ft",purchase:"3",cost:4800};
const thread={id:"t",name:"Thread",stock:"0",unit:"meters",purchase:"100",cost:1200};
const line=m=>({materialId:m.id,name:m.name,unit:m.unit,amount:m.purchase,cost:m.cost,received:"0"});
const order={id:"po",order:"101",vendor:"Shop",date:"2026-12-15",shipping:500,status:"ordered",lines:[line(leather),line(thread)]};
const holds=new Map([["m",[{job:{id:"q"},compatible:true,amount:"3"}]]]);
const materials=[leather,thread];
test("restocking uses lower bound, reservations, incoming orders, and exact pack boundaries",()=>{
 assert.equal(restockPlan(leather,holds,[]).amount,"3");
 assert.equal(restockPlan({...leather,lowStock:"3"},holds,[]).cost,9600);
 assert.equal(restockPlan(leather,holds,[order]).packs,0);
 assert.equal(restockPlan(leather,holds,[{...order,status:"draft"}]).packs,1);
 assert.equal(restockPlan(leather,holds,[{...order,status:"cancelled"}]).incoming,"0");
 assert.equal(restockPlan({...thread,stock:"0.1",lowStock:"0.3",purchase:"0.1"},holds,[]).amount,"0.3");
});
test("partial delivery changes physical stock once and retains the rest as incoming",()=>{
 const partial=receivePurchase(order,materials,new Map([["m","1.5"]]));
 assert.equal(partial.order.status,"partial");
 assert.equal(partial.materials[0].stock,"4.5");
 assert.equal(partial.materials[0].stockUpper,"5.5");
 assert.equal(remainingOrderQuantity(partial.order.lines[0]),"1.5");
 assert.equal(restockPlan(partial.materials[0],holds,[partial.order]).incoming,"1.5");
 assert.equal(restockPlan(partial.materials[0],holds,[{...partial.order,status:"cancelled"}]).incoming,"0");
 const received=receivePurchase(partial.order,partial.materials,new Map([["m","1.5"],["t","100"]]));
 assert.equal(received.order.status,"received");
 assert.equal(received.materials[0].movements.length,2);
 assert.equal(received.materials[1].movements.length,1);
 assert.equal(leather.stock,"3");
 assert.throws(()=>receivePurchase(received.order,received.materials,new Map([["m","1"]])));
 assert.throws(()=>receivePurchase(order,materials,new Map([["m","2"],["t","101"]])));
 assert.throws(()=>receivePurchase(order,materials,new Map()));
});
test("open purchases require matching units, distinct lines and unique supplier references",()=>{
 validatePurchaseOrders([order],materials);
 assert.throws(()=>validatePurchaseOrders([order],[]));
 assert.throws(()=>validatePurchaseOrders([order],[{...leather,unit:"sq in"},thread]));
 assert.throws(()=>validatePurchaseOrders([order,{...order,id:"another",vendor:"shop"}],materials));
 assert.throws(()=>validatePurchaseOrders([{...order,lines:[line(thread),line(thread)]}],materials));
});
test("legacy workspaces, backup merges and stale receipts preserve purchase history",()=>{
 const {purchaseOrders,...old}=emptyWorkspace();
 assert.deepEqual(validateWorkspace(old,()=>{}).purchaseOrders,[]);
 const base={...emptyWorkspace(),materials,purchaseOrders:[order]};
 const restored=previewWorkspaceMerge(emptyWorkspace(),base).next;
 assert.equal(previewWorkspaceMerge(restored,base).counts.purchaseOrders.skipped,1);
 const partial=receivePurchase(order,materials,new Map([["m","1"]]));
 const next={...base,materials:partial.materials,purchaseOrders:[partial.order]};
 const retry=reviewWorkspaceChanges(base,next,next);
 assert.ok(retry.changes.some(c=>c.key==="purchaseOrders"&&c.conflict));
 assert.equal(retry.next.materials[0].stock,"4");
});

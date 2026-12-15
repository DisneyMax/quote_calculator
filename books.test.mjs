import test from "node:test";
import assert from "node:assert/strict";
import {balanceAfter,paymentRows,cash,mergeOrder,supplierSummary} from "./books.mjs";
import {applyQuoteUsage,recordStock} from "./inventory.mjs";
import {calculateQuote} from "./quote.mjs";
test("completed job stays due and partial payments and refunds reconcile",()=>{
 const total=calculateQuote({quantity:1,batch:{started:1,sellable:1},recipe:[],priceCents:22500}).customerTotalCents;
 assert.equal(balanceAfter(total,[]),22500);
 const payments=[{id:"a",date:"2026-12-01",cents:10000,book:{fee:200}},{date:"2026-12-02",cents:-2500,book:{}}];
 const rows=paymentRows({id:"q",payments});
 assert.equal(balanceAfter(total,payments),15000);
 assert.equal(rows[0].id,"a");assert.equal(rows[1].paid,"2026-12-02");
 assert.equal(rows.reduce((s,r)=>s+cash(r),0),7300);
 assert.equal(cash(paymentRows({payment:{cents:1000,date:"2026-12-01"}})[0]),0);
});
test("confirmation and invoice reconcile once, conflicts require review",()=>{
 const s={vendor:"Test",order:"1",date:"2026-10-30",document:"Confirmation",charges:supplierSummary(["Subtotal: $10.00","Shipping: $2.00","Total paid $12.00"])};
 const first=mergeOrder(null,s,{id:"a"},1000);
 assert.equal(first.cents,1200);assert.equal(first.charges.shipping,200);
 assert.equal(mergeOrder(first,s,{id:"a"}),first);
 const next=mergeOrder(first,{...s,document:"Invoice",charges:{total:1300}},{id:"b"});
 assert.equal(next.id,first.id);assert.equal(next.files.length,2);assert.match(next.issue,/conflicting/);
 assert.equal(cash(next),0);
 const received=recordStock({id:"m",name:"Leather",stock:"0",unit:"sq ft"},{kind:"receive",amount:"3",source:s});
 assert.throws(()=>recordStock(received,{kind:"receive",amount:"3",source:s}),/already/);
 const used=applyQuoteUsage([received],[{id:"m",unit:"sq ft",amount:"1"}],"Job");
 assert.equal(used[0].stock,"2");assert.equal(paymentRows({actualJob:{}}).length,0);
});
test("a split delivery stays open until its last receipt",()=>{
 const source={vendor:"Supply",order:"42"};
 const first=recordStock({id:"m",name:"Thread",stock:"0",unit:"meters"},{kind:"receive",amount:"2",source,partial:true});
 const last=recordStock(first,{kind:"receive",amount:"3",source});
 assert.equal(last.stock,"5");
 assert.equal(last.movements[0].orderKey,last.movements[1].orderKey);
 assert.throws(()=>recordStock(last,{kind:"receive",amount:"3",source}),/already/);
});

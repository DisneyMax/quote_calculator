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
import {needsReview,confirmPurchase} from "./books.mjs";
test("later evidence keeps confirmed cash and matching until explicit correction",()=>{
 for(const document of ["Invoice","Confirmation"]){
   const source={vendor:"Supplier",order:"A",date:"2026-12-04",document,charges:{total:4500,evidence:"Total paid $45.00"}};
   const draft=mergeOrder(null,source,{id:"a"});
   assert.equal(cash(draft),0);
   const paid=confirmPurchase(draft,{...draft,paid:source.date,matched:true});
   const conflict=mergeOrder(paid,{...source,document:document==="Invoice"?"Confirmation":"Invoice",charges:{total:4700}},{id:"b"});
   assert.ok(needsReview(conflict)&&conflict.matched);
   assert.equal(cash(conflict),-4500);
   assert.equal(mergeOrder(conflict,source,{id:"a"}),conflict);
   const corrected=confirmPurchase(conflict,{...conflict,cents:4700});
   assert.equal(corrected.matched,false);
   assert.equal(corrected.history[0].cents,4500);
   assert.equal(cash(confirmPurchase(corrected,corrected)),-4700);
   assert.equal(needsReview(corrected),false);
 }
});
import {restoreSummary,verifyDocuments} from "./books.mjs";
test("restore counts unique attachments and identifies the broken file before writing",async()=>{
 const file={id:"a".repeat(64),name:"Order.pdf"};
 const base={quotes:[],materials:[],transactions:[]};
 const incoming={quotes:[{payments:[{cents:100,book:{files:[file]}}]}],materials:[{movements:[{}]}],transactions:[{files:[file]}]};
 assert.match(restoreSummary(base,incoming,incoming),/payments · 1 restored.*stock movements · 1 restored.*attachments · 1 restored/);
 assert.match(restoreSummary(incoming,incoming,incoming),/attachments · 0 restored, 1 skipped/);
 await assert.rejects(verifyDocuments(incoming,{}),/Missing attachment.*Order.pdf/);
 await assert.rejects(verifyDocuments(incoming,{[file.id]:"!"}),/Unreadable attachment.*Order.pdf/);
 await assert.rejects(verifyDocuments(incoming,{[file.id]:"YQ=="}),/Damaged attachment.*Order.pdf/);
});

import {receiptPlan,receiptDate} from "./books.mjs";
function receipt(id,order="A",extra={}){
  return {source:{vendor:"Studio",order,document:"Invoice",date:"2026-12-01",
    charges:{subtotal:2000,total:2000,evidence:"Total paid $20.00"},receiptId:id.repeat(64),...extra},
    file:{id:id.repeat(64),name:id+".pdf"},paid:"2026-12-01",estimate:2000};
}
test("Receipt preview groups orders, preserves account overrides and leaves the original register unchanged",()=>{
  const first=receipt("a"),second={...receipt("b","B"),account:"Card",paid:"2026-12-02"};
  const old=[];
  const plan=receiptPlan(old,[first,second,first],"Bank");
  assert.equal(old.length,0);
  assert.deepEqual(plan.changes.map(r=>[r.account,r.paid,cash(r)]),[["Bank","2026-12-01",-2000],["Card","2026-12-02",-2000]]);
  assert.equal(plan.files.length,2);
  assert.equal(receiptPlan(plan.transactions,[second,first]).changes.length,0);
  assert.equal(receiptDate({date:"2026-02-31"}),"");
});
test("Missing and conflicting evidence stays in review, even within one batch",()=>{
  for(const doc of [receipt("a","A",{charges:{total:2000}}),receipt("a","A",{date:""}),receipt("a",""),
    receipt("a","A",{charges:supplierSummary(["Total $21.00","Total paid $20.00"])})]){
    const row=receiptPlan([],[doc],"Card").changes[0];
    assert.ok(needsReview(row));
    assert.equal(cash(row),0);
  }
  assert.equal(receiptPlan([],[receipt("a",""),receipt("b","")]).changes.length,2);
  for(const second of [{...receipt("b"),account:"Other"},receipt("b","A",{charges:{total:3000}})]){
    const plan=receiptPlan([],[receipt("a"),second],"Bank");
    assert.equal(plan.changes.length,1);
    assert.match(plan.changes[0].issue,/conflict/i);
    assert.equal(cash(plan.changes[0]),0);
  }
});
test("Later invoice preserves posted amount, account, match and downloadable references",()=>{
  const saved=receiptPlan([],[receipt("a","A",{document:"Confirmation"})],"Bank").changes[0];
  saved.matched=true;
  const invoice=receipt("b","A",{charges:{total:3000}});
  const plan=receiptPlan([saved],[invoice],"Card");
  const [next]=plan.transactions;
  assert.equal(plan.transactions.length,1);
  assert.equal(next.files.length,2);
  assert.equal(saved.files.length,1);
  assert.ok(next.matched&&next.pendingEvidence);
  assert.equal(next.account,"Bank");
  assert.equal(cash(next),-2000);
  assert.equal(receiptPlan(plan.transactions,[invoice]).changes.length,0);
});

import {materialPosting,purchaseFor} from "./books.mjs";
test("Material status follows the current order and vendor, without reusing an unrelated expense",()=>{
  const one=receipt("a","1"),two=receipt("b","2"),other=receipt("c","2",{vendor:"Other"});
  const entries=receiptPlan([],[one,two,other],"Bank").transactions;
  const item={id:"strap",source:two.source};
  const history=[two.source,one.source];
  assert.equal(materialPosting(entries,item,history).entry,entries[1]);
  assert.equal(purchaseFor(entries,other.source),entries[2]);
  assert.equal(purchaseFor(entries,one.source),entries[0]);
  entries[1].pendingEvidence=true;
  assert.equal(materialPosting(entries,item,history).status,"Needs review");
  const manual={id:"material-expense:strap",kind:"Expense"};
  assert.equal(materialPosting([entries[0],manual],item,history).status,"No expense recorded");
  assert.equal(materialPosting([manual],{id:"strap"},[]).status,"Purchase recorded");
});

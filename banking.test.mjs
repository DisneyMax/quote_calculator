import test from 'node:test';
import assert from 'node:assert/strict';
import * as bank from './banking.mjs';
import {emptyWorkspace,reviewWorkspaceChanges} from './workspace-store.mjs';
const checking='Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #,\n';
const card='Transaction Date,Post Date,Description,Category,Type,Amount,Memo\n';
const base=()=>bank.addAccount(bank.addAccount(emptyWorkspace(),'Chase checking','checking'),'Chase card','card');
const preview=(d,i,text)=>bank.previewCSV(d,d.bank.accounts[i].id,'month.csv',text);
const load=async(d,i,text)=>bank.importCSV(d,await preview(d,i,text));
test('checking repeats survive, overlap is quarantined and malformed dates are rejected',async()=>{
  const row='DEBIT,12/05/2026,"Shop, Inc.",-45.00,ACH,100,,\n';
  const d=await load(base(),0,checking+row+row);
  assert.equal(d.bank.lines.length,2);
  assert.equal(d.transactions.length,0);
  assert.deepEqual((await preview(d,0,checking+row+row)).result.map(r=>r.status),['duplicate','duplicate']);
  const next=await preview(d,0,checking+row+row.replace('12/05','02/30'));
  assert.deepEqual(next.result.map(r=>r.status),['review','rejected']);
  assert.throws(()=>bank.importCSV({...d},next));
  bank.validateBank(d);
});
test('card sign, reference and account-scoped IDs survive repeat imports and conflict review',async()=>{
  const d=base(),csv=card.trim()+',Transaction ID\n12/01/2026,12/02/2026,Rivets,Materials,Sale,-45.00,,X1';
  const a=await load(d,1,csv);
  assert.equal(a.bank.lines[0].amount,-4500);
  assert.equal(a.bank.lines[0].posted,'2026-12-02');
  assert.equal((await preview(a,1,csv.replace('Materials','Goods'))).result[0].status,'duplicate');
  assert.equal((await preview(a,1,csv.replace('-45','-46'))).result[0].status,'rejected');
  await assert.rejects(preview(a,0,csv));
  const other=await load(d,1,csv);
  assert.ok(reviewWorkspaceChanges(d,a,other).changes.some(r=>r.conflict));
  assert.equal(bank.cents('($1,250.09)'),-125009);
});

test('card purchase and transfer link once, deposit keeps original payment, undo retains evidence',async()=>{
  let d=await load(base(),1,card+'12/01/2026,12/02/2026,Rivets,,Sale,-45.00,\n12/08/2026,12/08/2026,Payment Thank You,,Payment,45.00,');
  d=await load(d,0,checking+'X,12/08/2026,Card payment,-45.00,,,\nX,12/09/2026,Deposit ABC1,75,,,');
  d.transactions=[{id:'expense',kind:'Purchase',vendor:'Rivets',account:'Chase card',cents:4500,paid:'2026-12-01',files:[{name:'proof'}]}];
  d.quotes=[{id:'job',input:{product:'Wallet'},payments:[{id:'p1',date:'2026-12-09',cents:7500,method:'Chase checking',reference:'ABC1',book:{}}]}];
  const original=structuredClone(d),matched=bank.approve(d);
  assert.deepEqual(matched.transactions,original.transactions);
  assert.deepEqual(matched.quotes,original.quotes);
  assert.equal(matched.bank.lines[0].link.entry,'expense');
  assert.equal(matched.bank.lines[3].link.entry,'p1');
  assert.equal(matched.bank.lines[1].link.peer,matched.bank.lines[2].id);
  const next=bank.undo(matched,matched.bank.lines[2].id);
  assert.ok(!next.bank.lines[1].link&&!next.bank.lines[2].link);
  assert.throws(()=>bank.match(next,next.bank.lines[0].id,{entry:'expense'}));
});
test('ambiguous entries and competing statement lines cannot be bulk approved',async()=>{
  const d=await load(base(),0,checking+'X,12/01/2026,Shop,-45,,,\nX,12/02/2026,Shop,-45,,,');
  const r={id:'a',vendor:'Shop',paid:'2026-12-01',kind:'Expense',cents:4500,account:'Chase checking'};
  d.transactions=[r];
  assert.equal(bank.approve(d),d);
  d.transactions.push({...r,id:'b'});
  assert.equal(bank.approve(d),d);
  const chosen=bank.match(d,d.bank.lines[0].id,{entry:'a'});
  assert.throws(()=>bank.match(chosen,d.bank.lines[1].id,{entry:'a'}));
});

import {cash,validateEntry} from './books.mjs';
test('mixed rules, exact splits and personal expense isolation',async()=>{
  let d=await load(base(),0,checking+'X,12/01/2026,Pirate Ship,-100,,,');
  const [line]=d.bank.lines;
  d=bank.setRule(d,'Pirate','Postage');
  assert.equal(bank.ruleFor(d,line).category,'Postage');
  d=bank.setRule(d,'Ship','',true);
  assert.equal(bank.ruleFor(d,line),null);
  assert.throws(()=>bank.post(d,line.id,'Expense','','Boxes=30\nParts=69'));
  const posted=bank.post(d,line.id,'Expense','','Boxes=30\nParts=70');
  const r=posted.transactions[0];
  validateEntry(r);
  assert.deepEqual(bank.categoryAmounts(r),[['Boxes',-3000],['Parts',-7000]]);
  assert.equal(cash({...r,personal:true}),0);
  assert.throws(()=>bank.post(bank.undo(posted,line.id),line.id,'Expense','Other',''));
  assert.equal(bank.receiptHints(['Tools','12/03/2026','TOTAL $45.00']).amount,45);
  assert.equal(bank.receiptHints(['Total $1.00','Total $10.00']).amount,'');
});

test('account close verifies statement lines and card debt, transfer has no additional cash posting',async()=>{
  let d=await load(base(),1,card+'12/01/2026,12/02/2026,Rivets,,Sale,-45.00,\n12/08/2026,12/08/2026,Payment Thank You,,Payment,45.00,');
  d=await load(d,0,checking+'X,12/08/2026,Card payment,-45,,,');
  const period={account:d.bank.accounts[1].id,opening:0,closing:0,from:'2026-12-01',to:'2026-12-31'};
  assert.equal(bank.reconcile(d,period).ready,false);
  d=bank.post(d,d.bank.lines[0].id,'Purchase','Inventory','');
  d=bank.approve(d);
  assert.equal(d.transactions.reduce((sum,r)=>sum+cash(r),0),-4500);
  assert.equal(bank.reconcile(d,{...period,to:'2026-12-04',closing:4500}).ready,true);
  assert.equal(bank.reconcile(d,{...period,account:d.bank.accounts[0].id,opening:10000,closing:5500}).ready,true);
  assert.throws(()=>bank.savePeriod(d,{...period,closing:20}));
  d=bank.savePeriod(d,period);
  assert.ok(bank.periodCurrent(d,d.bank.periods[0]));
  d=bank.undo(d,d.bank.lines[0].id);
  assert.equal(bank.reconcile(d,period).missing.length,1);
  assert.ok(!bank.periodCurrent(d,d.bank.periods[0]));
});

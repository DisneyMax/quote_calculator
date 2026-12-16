import test from 'node:test';
import assert from 'node:assert/strict';
import {readMaterialImport,parseOrderText,applyImportedMaterial,matchesImport,importDocumentKey} from './material-import.mjs';
import {receiptDraft,imagePagesToPdf} from './receipt-mail.mjs';

test('Rocky Mountain thread colors and leather area ranges survive extraction',()=>{
  const [red,tan,hide]=parseOrderText(['ORDER RM123','Order summary',
    'Red Tiger Thread 100 meters x 2 $27.98','Tan Tiger Thread 100 meters x 1 $13.99',
    'Buttero leather 4.5 oz 3-4+ sq ft x 1 $42.00','Shipping $8.00']);
  assert.equal(red.purchase,'200');
  assert.equal(red.cost,2798);
  assert.equal(tan.source.order,'RM123');
  assert.ok(!matchesImport(red,tan));
  assert.equal(hide.weight,'4.5');
  assert.equal(hide.purchaseUpper,'4');
  assert.ok(hide.purchasePlus);
});
test('BuckleGuy confirmation and invoice match a purchase without double receiving',()=>{
  const [a]=parseOrderText(['BuckleGuy order ID is 101','Order Details:','Brass rivets 25 pack','Quantity: 2 $20.00','Total: $20.00']);
  const [b]=parseOrderText(['BuckleGuy Invoice for Order: #101','Order Date: 12/01/26','Order Items','2 AA Brass rivets 25 pack $10.00 $20.00']);
  assert.equal(a.purchase,'50');
  assert.equal(b.source.date,'2026-12-01');
  assert.equal(b.source.sku,'AA');
  assert.ok(matchesImport(a,b));
  assert.ok(importDocumentKey(b.source,b.name));
  assert.throws(()=>applyImportedMaterial(a,{...b,stock:'50'}),/already/);
  assert.throws(()=>applyImportedMaterial(a,{...b,unit:'yards'}),/convert/);
  const next=applyImportedMaterial({...a,id:'1'},{...b,source:{...b.source,order:'102'},stock:'50'});
  assert.equal(next.stock,'50');
  assert.equal(a.stock,'0');
});
test('CSV preserves quoted names, escaped quotes and blank stock. JSON preserves ranges.',async()=>{
  const [row]=await readMaterialImport(new File(['name,type,purchase_cost,purchase,unit\r\n"Brown, ""A""",thread,13.99,100,meters'],'items.csv'));
  assert.equal(row.name,'Brown, "A"');
  assert.equal(row.cost,1399);
  assert.equal(row.stock,'0');
  const [item]=await readMaterialImport(new File([JSON.stringify({materials:[{name:'Hide',type:'leather',stockUpper:4,stockPlus:'yes'}]})],'items.json'));
  assert.ok(item.stockPlus);
  assert.equal(item.stockUpper,'4');
});
test('Malformed tables, large imports and unknown orders fail before review',async()=>{
  for(const data of ['name,name\nA,B','name,cost\nA','name\n"bad','name\n'+Array(501).fill('item').join('\n')])
    await assert.rejects(readMaterialImport(new File([data],'bad.csv')));
  await assert.rejects(readMaterialImport({name:'bad.pdf',size:21*1024*1024}));
  await assert.rejects(readMaterialImport(new File([],'bad.txt')));
  assert.throws(()=>parseOrderText(['Unknown supplier']));
  assert.throws(()=>parseOrderText(['BuckleGuy','Order Details']));
});
test('Email keeps Unicode descriptions, attaches a PDF and blocks injected headers and filenames',()=>{
  const pdf=imagePagesToPdf([Uint8Array.from([255,216,255,217])],612,792);
  const draft=receiptDraft('mailto:buyer@example.test?subject=Sample&body=Caf%C3%A9',pdf,'sample.pdf');
  assert.ok(draft.includes(Buffer.from('Café').toString('base64')));
  assert.match(draft,/application\/pdf/);
  assert.match(draft,/filename="sample.pdf"/);
  assert.match(Buffer.from(pdf).toString('latin1'),/^%PDF-/);
  assert.throws(()=>receiptDraft('mailto:a%0ABcc:b',pdf,'safe.pdf'));
  assert.throws(()=>receiptDraft('mailto:a',pdf,'../x.pdf'));
});

test('Wrapped confirmations retain leather splitting, strap detail, swatches and separate prices',()=>{
  const [strap,swatches]=parseOrderText(['Rocky Mountain Leather Supply ORDER RM123','Order summary',
    'Vegetable tanned leather','Strap x 2','Red / 1 inch strap','Custom Splitting: Requested (4 oz)','$15.00',
    'Color swatches x 1 $4.00','Subtotal $19.00']);
  assert.equal(strap.cut,'1 inch strap');
  assert.equal(strap.weight,'4');
  assert.equal(strap.cost,1500);
  assert.equal(swatches.unit,'sets');
});
test('Invoice continuation lines preserve SKU, material weight and description',()=>{
  const [item]=parseOrderText(['BuckleGuy Invoice for Order: #200','Order Items',
    'Qty Code/SKU Description','1 AB- Leather $15.00 $15.00','123 Brown','Belly',
    'Weight/Thickness: 4.5 oz','Subtotal $15.00']);
  assert.equal(item.source.sku,'AB-123');
  assert.match(item.name,/Brown Belly/);
  assert.equal(item.weight,'4.5');
  assert.throws(()=>applyImportedMaterial({...item,type:'packaging'},item),/material type/);
});

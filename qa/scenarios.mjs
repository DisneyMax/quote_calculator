import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
export const cases=[];
const scenario=(...args)=>cases.push(args);
const state=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1')));
const nav=(page,path)=>page.locator('.workspace-nav a[data-view][href="/'+path+'"]').click();
const button=(p,name)=>p.getByRole('button',{name,exact:true}).first().click();
const contains=async(p,selector,s)=>{
  await p.waitForFunction(([selector,s])=>document.querySelector(selector)?.innerText.includes(s),[selector,s]);
};
const fill=async(p,form,values)=>{
  for(const [name,value] of Object.entries(values))await p.fill('#'+form+' [name="'+name+'"]',String(value));
};
const download=async(p,selector,encoding="utf8")=>{
  const [file]=await Promise.all([p.waitForEvent('download'),p.click(selector)]);
  return readFileSync(await file.path(),encoding);
};
async function checkCustomerPdf(p,expected){
  const [file]=await Promise.all([p.waitForEvent('download'),p.click('#download-customer-pdf')]);
  const name=file.suggestedFilename();
  assert.match(name,/^[A-Za-z0-9-]+\.pdf$/);
  const pdf=readFileSync(await file.path());
  const email=await download(p,'#email-receipt-pdf');
  assert.ok(email.includes('filename="'+name+'"'));
  const payload=email.split('Content-Disposition: attachment;')[1].split(/\r?\n\r?\n/)[1].split(/\r?\n--/)[0];
  assert.ok(Buffer.from(payload,'base64').equals(pdf));
  const info=await p.evaluate(async bytes=>{
    const lib=await import('/vendor/pdfjs/pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc='/vendor/pdfjs/pdf.worker.min.mjs';
    const doc=await lib.getDocument({data:Uint8Array.from(atob(bytes),c=>c.charCodeAt(0)),isEvalSupported:false}).promise;
    const result={text:'',links:[]};
    for(let i=1;i<=doc.numPages;i++){
      const page=await doc.getPage(i);
      result.text+=(await page.getTextContent()).items.map(t=>t.str).join(' ');
      result.links.push(...(await page.getAnnotations()).map(a=>a.url));
    }
    await doc.destroy();
    return result;
  },pdf.toString('base64'));
  assert.ok(info.text.replace(/\s+/g,' ').includes(expected),info.text);
  assert.doesNotMatch(info.text,/localhost|Production costs|Internal estimate|Next follow-up|Mark as sent/);
  assert.ok(info.links.some(link=>link?.includes('instagram.com/dacha.craft')));
}
const run=(p,id)=>p.evaluate(async id=>{
  const g=id=>document.getElementById(id);
  const c=id=>g(id).click();
  const check=(pass,label)=>{if(!pass)throw Error(label)};
  const wait=async predicate=>{
    for(let i=0;i<125;i++){if(predicate())return;await new Promise(r=>setTimeout(r,40))}
    throw Error('Timed out. '+g('workspace-status').textContent+' '+g('error').textContent);
  };
  const act=label=>{
    const button=[...g('saved-quotes').querySelectorAll('button')].find(b=>b.textContent===label);
    check(button,'Missing action '+label);
    button.click();
  };
  const state=()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1'));
  if(['LIFE','RESTORE','ALLOC'].includes(id)){
    const nav=v=>document.querySelector('[href="/'+v+'"]').click(),biz=g("business-form").elements;
    if(id!=='ALLOC'){
      nav('settings');
      c('blank-maker');
      biz.displayName.value='Maker One';
      biz.legalName.value='Maker LLC';
      biz.email.value='private@example.com';
      biz.instructions.value='Pay by transfer';
      biz.validity.value=15;
      biz.deposit.value="percent";
      biz.amount.value=50;
      biz.deposit.dispatchEvent(new Event('input',{bubbles:true}));
      const up=new DataTransfer();
      up.items.add(new File([await (await fetch('/assets/dacha-craft-logo.jpg')).blob()],'test.jpg',{type:'image/jpeg'}));
      g('brand-file').files=up.files;
      g('brand-file').dispatchEvent(new Event('change'));
      await wait(()=>!g('business-save').disabled);
      c('business-save');
      await wait(()=>state()?.business);
      check(state()?.business,g("business-status").textContent);
    }
    const show=v=>document.querySelector('[data-view="'+v+'-view"]').click();
    show('library');
    let dt=new DataTransfer();
    dt.items.add(new File(["name,type,unit,purchase_cost,purchase,stock,weight\nRed,leather,sq ft,48,3,3,4.5\nBlue,leather,sq ft,60,3,5,4.5"],"material.csv"));
    g("material-import-files").files=dt.files;
    g("material-import-files").dispatchEvent(new Event('change'));
    await wait(()=>g("material-import-list").children.length);
    c("save-material-import");
    await wait(()=>state()?.materials.length);
    check(g('pick-material').textContent.includes('4.5 oz'),'weight');

    const material=()=>state().materials.find(m=>m.name==="Red"), initial=material().movements?.length||0;
    show('quote');
    g('pick-material').value=material().id;
    g('pick-material').dispatchEvent(new Event('change'));
    c('add-material');
    g('quantity').value=3;

    c('add-row');
    const field=k=>g('recipe').lastElementChild.querySelector('[data-field="'+k+'"]');
    field('category').value='ownerLabor';
    field('category').dispatchEvent(new Event('change',{bubbles:true}));
    field('scope').value='order';
    field('label').value='Finishing';
    field('usage').value=30;
    field('rateCost').value=25;
    field('rateUnits').value=60;
    g('product').value='Test wallet';
    g('price').value='150';
    c('save-product-recipe');
    await wait(()=>state()?.products.length);
    const product=()=>state().products[0],click=(label,i=0)=>[...g('catalog-list').querySelectorAll('button')].filter(b=>b.innerText===label)[i].click();
    show('products');
    const form=g('catalog-form'),f=form.elements;
    click('Product details');
    f.group.value='Wallets';
    f.sku.value='W1';
    f.description.value='Leather wallet';
    c('catalog-save');
    await wait(()=>product().sku==='W1');
    click('Add variant');
    f.title.value='Ocean';
    f.sku.value='W2';
    f.price.value=175;
    const blue=state().materials.find(m=>m.name==='Blue');
    g('variant-lines').querySelector('select').value=blue.id;
    g('variant-lines').querySelectorAll('input')[1].value=45;
    c('catalog-save');
    await wait(()=>product().variants?.length);
    g('catalog-quantity').value=2;
    g('catalog-quantity').dispatchEvent(new Event('input'));
    check(document.body.scrollWidth===innerWidth,'overflow '+document.body.scrollWidth);
    click('Start quote');
    g('pick-variant').value=product().variants[0].id;
    c('add-order-item');
    const second=g('order-extras').querySelector('[data-item=quantity]');
    second.value=1;
    second.dispatchEvent(new Event('input',{bubbles:true}));
    c('multi-shipping');[...g('shipping-destination-rows').children].forEach((row,i)=>{row.querySelector('[data-shipping=label]').value=['East','West'][i];
      row.querySelector('[data-shipping=charge]').value=5;
      const counts=row.querySelectorAll('[data-allocation]');
      counts[0].value=1;
      counts[1].value=i;
      counts[1].dispatchEvent(new Event('input',{bubbles:true}))});
    if(id==='ALLOC'){
      const counts=g('shipping-destination-rows').querySelectorAll('[data-allocation]');
      counts[0].value=0;
      counts[1].value=1;
      counts[1].dispatchEvent(new Event('input',{bubbles:true}));
      check(!g('error').hidden,'invalid allocation');
      counts[0].value=1;
      counts[1].value=0;
      g('quote-deposit-kind').value='percent';
      g('quote-deposit-kind').dispatchEvent(new Event('input',{bubbles:true}));
      check(g('quote-deposit-summary').innerText.includes('$242.50'),g('quote-deposit-summary').innerText);
      c('finalize-quote');
      await wait(()=>state().quotes[0]?.final);
      act('Mark accepted');
      await wait(()=>state().quotes[0].acceptedAt);
      act('Preview payment request');
      c('preview-payment-request');
      check(g('customer-quote-totals').innerText.includes('$242.50'),'request');
      let blob;
      URL.createObjectURL=b=>{blob=b;
        return 'blob:test'};
      HTMLAnchorElement.prototype.click=()=>{};
      c('email-receipt-pdf');
      await wait(()=>blob);
      check((await blob.text()).includes('application/pdf'),'PDF');

      return;
    }
    check(g('total').innerText==='$485.00',g('total').innerText);
    c('save-quote');
    await wait(()=>state().quotes.length);
    show('saved');
    act('Review quote');
    check(g('total').innerText==='$485.00','reload '+g('error').textContent);
    c('finalize-quote');
    await wait(()=>state().quotes[0].final);
    act('Open customer quote');
    check(g('customer-quote-items').rows.length===2&&g('customer-shipping-rows').innerText.includes('Ocean'),'doc');
    c('back-from-customer');
    act('Mark accepted');
    await wait(()=>state().quotes[0].acceptedAt);
    check(state().quotes[0].production.steps.length===4,'production');
    act('Preview payment request');
    c('preview-payment-request');
    g('request-item').value=1;
    g('request-item').onchange();
    g('request-description').value='Blue hand stitched';
    g('request-description').oninput();
    check(new URL(g('email-receipt').href).searchParams.get('body').includes('Blue hand stitched'),'draft');
    c('back-from-customer');
    act('Record payment');
    g('quote-payment-form').elements.amount.value=242.50;
    g('quote-payment-form').requestSubmit();
    await wait(()=>state().quotes[0].payments?.length);
    act('Mark completed');
    await wait(()=>state().quotes[0].completedAt);
    act('Record actuals');
    c('save-job-actuals');
    await wait(()=>state().quotes[0].actualJob);
    check(material().stock==='1'&&state().materials.find(m=>m.name==='Blue').stock==='4','stock');
    c('cancel-quote-usage');
    act('View receipts');
    check(biz.currency.disabled,'currency');
    check(state().business.logo.startsWith('data:'),'logo');
    check(!state().quotes[0].business.email,'private');
    const prior=state();
    prior.quotes[0].business.logo=prior.business.logo;
    const old=JSON.stringify(prior.quotes);
    const previous=g("customer-view").innerText;
    const report=async()=>{let blob;
      URL.createObjectURL=b=>{blob=b;
        return 'blob:test'};
      const click=HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click=()=>{};
      c('email-receipt-pdf');
      await wait(()=>blob);
      HTMLAnchorElement.prototype.click=click;
      return await blob.text()};
    const pdf=await report();
    check(pdf.includes("application/pdf")&&/maker-one-receipt-1-.+\.pdf/i.test(pdf),'pdf');
    c("back-from-customer");
    nav("settings");
    biz.displayName.value='New shop';
    biz.legalName.value='New Inc';
    c('remove-logo');
    c("business-save");
    await wait(()=>state().business.displayName==='New shop');
    if(id==='RESTORE'){
      await wait(()=>[...g("recovery-list").options].some(o=>o.text.endsWith("v"+state().revision)));
      const point=[...g("recovery-list").options].find(o=>o.text.endsWith("v"+state().revision)).value;
      biz.displayName.value="Changed";
      c('business-save');
      await wait(()=>state().business.displayName==='Changed');
      await wait(()=>[...g("recovery-list").options].some(o=>o.text.endsWith("v"+state().revision)));
      return {point,old};
    }
    nav("quotes");
    act('View receipts');
    check(previous===g("customer-view").innerText,'changed receipt');
    check((await report()).split("application/pdf").pop().split("\n--")[0]===pdf.split("application/pdf").pop().split("\n--")[0],'changed PDF');
    c("back-from-customer");
    act("View customer quote");
    check(g("customer-quote-footer").innerText.includes("Maker LLC"),"quote brand");
    c('back-from-customer');
    act("Preview payment request");
    check(g("customer-quote-footer").innerText.includes("Maker LLC")&&g('customer-quote-totals').innerText.includes("242.50"),'request');
    c('back-from-customer');
    check(old===JSON.stringify(state().quotes),'mutated history');
    nav('quote');
    c('new-quote');
    g('product').value='New wallet';
    g('price').value=100;
    c("preview-customer-quote");
    check(document.title.includes('New shop')&&g('customer-quote-footer').innerText.includes('New Inc'),'new identity');
    return;
  }
  if(id==='MAIL'){
    c('add-row');
    g('recipe').querySelector('[data-field=rateCost]').value=5;
    g('product').value='Wallet';
    g('price').value=100;
    g('quote-description').value='Original leather';
    c('finalize-quote');
    await wait(()=>state()?.quotes.length);
    act('Mark accepted');
    await wait(()=>state().quotes[0].acceptedAt);
    const edit=text=>{g('request-description').value=text;
      g('request-description').dispatchEvent(new Event('input'))};
    const checkText=t=>{check(g('customer-quote-items').innerText.includes(t),'preview');
      check(new URL(g('email-receipt').href).searchParams.get('body').includes(t),'email')};
    act('Preview payment request');
    const kind=g('payment-request-form').elements.kind;
    kind.value='percent';
    kind.dispatchEvent(new Event('input',{bubbles:true}));
    c('preview-payment-request');
    checkText('Original leather');
    edit('Custom & engraved');
    checkText('Custom & engraved');
    edit('');
    check(!g('customer-quote-items').innerText.includes('Original leather'),'clear');
    c('restore-request-description');
    checkText('Original leather');
    c('back-from-customer');
    act('Mark completed');
    await wait(()=>state().quotes[0].completedAt);
    const original=JSON.stringify(state().quotes);
    act('Preview payment request');
    checkText('Original leather');
    edit('Finished wallet');
    checkText('Finished wallet');
    let blob;
    URL.createObjectURL=b=>{blob=b;
      return 'blob:test'};
    HTMLAnchorElement.prototype.click=()=>{};
    c('email-receipt-pdf');
    await wait(()=>blob);
    check((await blob.text()).includes('application/pdf'),'attachment');
    c('back-from-customer');
    act('View customer quote');
    check(g('request-description-editor').hidden&&g('customer-quote-items').innerText.includes('Original leather'),'quote');
    check(original===JSON.stringify(state().quotes),'saved change');

    return;
  }
  if(id==='MERGE'){
    const nav=v=>document.querySelector('[href="/'+v+'"]').click(),biz=g("business-form").elements;
    nav('settings');
    c('blank-maker');
    biz.displayName.value='Maker One';
    biz.legalName.value='Maker LLC';
    biz.email.value='private@example.com';
    biz.instructions.value='Pay by transfer';
    biz.validity.value=15;
    biz.deposit.value="percent";
    biz.amount.value=50;
    biz.deposit.dispatchEvent(new Event('input',{bubbles:true}));
    c("business-save");
    await wait(()=>state()?.business);
    check(state()?.business,g("business-status").textContent);
    biz.displayName.value='Cancel';
    c('business-cancel');
    check(biz.displayName.value==='Maker One','cancel');
    nav("quotes");
    const merge=async replace=>{let dt=new DataTransfer();
      const records=state();
      records.business.displayName='Imported';
      dt.items.add(new File([JSON.stringify({...records,documents:{}})],"backup.json"));
      g('import-backup').files=dt.files;
      g('import-backup').dispatchEvent(new Event('change'));
      await wait(()=>g('quote-review-dialog').open);
      if(replace)g('quote-review-dialog').querySelector('input[type=checkbox]').click();
      c('apply-quote-review');
      await wait(()=>replace?state().business.displayName==='Imported':g('backup-feedback').textContent.includes('No changes'));
    };
    await merge(false);
    check(state().business.displayName==='Maker One','default');
    await merge(true);
    check(state().business.displayName==='Imported',g('backup-feedback').textContent);
    nav('settings');
    const win=window.open('/settings');
    const el=id=>win.document.getElementById(id);
    await wait(()=>el('business-form')?.elements.displayName.value==='Imported');
    el('business-form').elements.displayName.value='Concurrent';
    el('business-form').dispatchEvent(new Event('input'));
    biz.displayName.value='First';
    c('business-save');
    await wait(()=>state().business.displayName==='First');
    el('business-save').click();
    await wait(()=>el('workspace-conflict-dialog').open);
    check(el('reapply-workspace-changes').hidden,'unsafe');
    return el("workspace-conflict-records").innerText;
  }
  if(id==='LOCALE'){
    const nav=v=>document.querySelector('[href="/'+v+'"]').click(),biz=g("business-form").elements;
    const link=document.querySelector('[href="/plan"]');
    link.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
    check(location.pathname==='/settings','keyboard');
    c('blank-maker');
    biz.displayName.value='Maker One';
    biz.legalName.value='Maker LLC';
    biz.email.value='private@example.com';
    biz.instructions.value='Pay by transfer';
    biz.currency.value='EUR';
    biz.locale.value='de-DE';
    biz.validity.value=15;
    biz.deposit.value="percent";
    biz.amount.value=50;
    biz.deposit.dispatchEvent(new Event('input',{bubbles:true}));
    c("business-save");
    await wait(()=>state()?.business);
    check(state()?.business,g("business-status").textContent);
    check(state().business.currency==="EUR","currency");
    check(document.body.scrollWidth===375,'overflow');
    biz.accent.value="#ffffff";
    biz.accent.dispatchEvent(new Event("input",{bubbles:true}));
    check(g('business-status').innerText.includes("darker"),'contrast');
    window.confirm=()=>false;
    nav("quote");
    check(!g("settings-view").hidden,'dirty');
    c('business-cancel');
    nav('quote');
    g('product').value="Wallet";
    g('price').value=100;
    c('preview-customer-quote');
    check(g("customer-quote-totals").innerText.includes("100,00"),'locale');
    check(!g('customer-view').innerText.includes('private@example.com'),'privacy');
    return;
  }
  if(id==='SCHEDULE'){

    g('product').value='Calendar fixture';
    g('price').value='225';
    c('finalize-quote');
    await wait(()=>state()?.quotes.length);
    act('Mark sent');
    await wait(()=>state().quotes[0].sentAt);
    act('Mark accepted');
    await wait(()=>state().quotes[0].acceptedAt);
    document.querySelector('[data-view="plan-view"]').click();
    c('calendar-tab');
    check(g('calendar-jobs').textContent.includes('awaiting delivery'),'awaiting date');
    g('calendar-jobs').querySelector('button').click();
    const f=g('schedule-form');
    f.querySelector('[data-deadline=delivery]').value='2026-12-18';
    for(const field of f.querySelectorAll('[name=shop]'))field.checked=[1,6].includes(+field.value);
    f.elements.labor.value=6;
    f.elements.machine.value=2;
    f.elements.session.value=4;
    f.elements.artDate.value='2026-12-14';
    f.dispatchEvent(new Event('input'));
    check(g('schedule-preview').textContent.includes('2026-12-12')&&g('schedule-preview').textContent.includes('after start'),'preview '+g('schedule-preview').textContent);
    f.requestSubmit();
    await wait(()=>state().quotes[0].schedule);
    check(state().quotes[0].schedule.shipBy[0]==='2026-12-15','ship date');
    g('weekly-labor').value='1';
    c('save-capacity');
    await wait(()=>state().capacity);
    check(g('calendar-capacity').textContent.includes('Over capacity'),'over capacity');
    g('calendar-jobs').querySelector('button').click();
    check(f.elements.labor.value==='6','reopened');
    c('schedule-cancel');
    g('calendar-jobs').querySelector('a.job-link').click();
    check(!g('saved-view').hidden,'link to job');

    return;
  }
  throw Error('Unknown case '+id);
},id);
scenario('LIFE',"Import two leathers, create a variant, split three items across two addresses, accept, collect half, complete, deduct actual stock and rebrand. Preserve the original receipt, PDF and balance.",async page=>{
  await run(page,'LIFE');
  assert.equal((await page.pdf()).subarray(0,5).toString(),'%PDF-');
},375);
scenario('ALLOC',"Reject misallocated shipments. Request half of $485 and generate an attached PDF.",async page=>{
  await run(page,'ALLOC');
},375);
scenario('MAIL',"Edit, clear and restore request descriptions without changing the saved quote. Generate an email with a PDF attachment.",async page=>{
  await run(page,'MAIL');
},375);
scenario('RESTORE',"Cancel and then restore an earlier workspace with the original payment and historical logo.",async page=>{
  const {point,old}=await run(page,'RESTORE');
  const other=await page.context().newPage();
  await other.goto('/settings');
  await other.click('#data-backup summary');
  await other.selectOption('#recovery-list',point);
  await other.click('#recover-point');
  await other.click('#quote-review-dialog [value=cancel]');
  assert.equal((await state(page)).business.displayName,'Changed');
  await other.click('#recover-point');
  await contains(other,'#quote-review-content','New shop');
  await Promise.all([other.waitForEvent('load'),other.click('#apply-quote-review')]);
  assert.equal((await state(page)).business.displayName,'New shop');
  assert.deepEqual((await state(page)).quotes,JSON.parse(old));
},375);
scenario('MERGE',"Keep current settings by default, allow reviewed replacement and block conflicting edits from a second tab.",async page=>{
  await run(page,'MERGE');
},375);
scenario('LOCALE',"Use keyboard navigation, validate color contrast, protect unsaved changes and display a euro quote with German formatting.",async page=>{
  await run(page,'LOCALE');
},375);
scenario('SCHEDULE',"Send and accept a quote. Calculate ship and start dates, flag late artwork and show weekly overload. Reopen the schedule and job.",async page=>{
  await run(page,'SCHEDULE');
},375);
// Drive real controls with Playwright, including the disclosure menus.
async function expose(p,selector){
  await p.locator(selector).first().evaluate(el=>{
    for(let node=el.parentElement;node;node=node.parentElement)
      if(node.tagName==='DETAILS')node.open=true;
  });
}
async function action(p,selector,name){
  const control=p.locator(selector+' button').filter({hasText:new RegExp('^'+name+'$')}).first();
  await control.evaluate(el=>{
    for(let node=el.parentElement;node;node=node.parentElement)
      if(node.tagName==='DETAILS')node.open=true;
  });
  await control.click();
}
async function saveOrder(p){
  await nav(p,'quote');
  await p.fill('#product','Studio wallet');
  await p.fill('#price','100');
  await p.click('#finalize-quote');
  await p.waitForSelector('#saved-quotes a');
}
scenario('MATERIALALIGN','Keep stock and More aligned while expanding supplier and material actions.',async p=>{
  await nav(p,'materials');
  await p.click('#open-material-form');
  await p.selectOption('#material-form [name=type]','leather');
  await fill(p,'material-form',{name:'Conceria Walpier Buttero 7oz vegetable tanned leather straps in olive green',weight:5,cost:14,purchase:2,stock:1,link:'https://example.org/leather'});
  await p.click('#material-submit');
  const row=p.locator('#materials .record').first();
  const more=row.locator('.secondary-actions summary');
  await more.waitFor();
  for(const width of [1104,800,375]){
    await p.setViewportSize({width,height:900});
    const stock=row.getByRole('button',{name:'Record stock'});
    const before=await stock.boundingBox();
    await more.click();
    await row.getByRole('link',{name:'Supplier'}).waitFor();
    const after=await stock.boundingBox(),toggle=await more.boundingBox();
    const boxes=await row.locator('.secondary-actions .actions > *').evaluateAll(els=>els.map(e=>e.getBoundingClientRect().toJSON()));
    assert.ok(Math.abs(before.x-after.x)<2 && Math.abs(after.y-toggle.y)<2,JSON.stringify({width,before,after,toggle}));
    assert.ok(boxes.every(b=>b.y>=after.y+after.height && b.left>=0 && b.right<=width),JSON.stringify({width,boxes}));
    assert.equal(boxes[0].y,boxes[1].y);
    assert.equal(boxes[0].height,boxes[1].height);
    await more.click();
    assert.ok(await row.getByRole('link',{name:'Supplier'}).isHidden());
  }
});
async function material(p){
  await nav(p,'materials');
  await p.click('#open-material-form');
  await p.selectOption('#material-form [name=type]','leather');
  await fill(p,'material-form',{name:'Red hide',weight:4.5,cost:42,purchase:3,stock:0,lowStock:1});
  await p.click('#material-submit');
  await p.waitForSelector('#material-form',{state:'hidden'});
}
scenario('ROUTES','Every navigation link must open directly, survive refresh and display one matching workspace at phone and desktop widths.',async p=>{
  const links=await p.locator('[data-view]').evaluateAll(nodes=>nodes.map(n=>[n.pathname,n.dataset.view]));
  assert.equal(links.length,10);
  assert.ok(!links.some(([path])=>path==='/today'));
  for(const width of [375,1366]){
    await p.setViewportSize({width,height:850});
    for(const [path,id] of links){
      await p.goto(path);
      await p.waitForSelector('#'+id);
      assert.deepEqual(await p.locator('main > [id$="-view"]:visible').evaluateAll(nodes=>nodes.map(n=>n.id)),[id]);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),path+' overflows at '+width);
    }
  }
  await p.reload();
  await p.waitForSelector('#settings-view');
  await p.goBack();
  await p.waitForSelector('#plan-view');
  await p.goto('/today');
  await p.waitForURL('**/dashboard#action-center');
  await p.waitForSelector('#action-center');
  assert.ok(await p.locator('#action-center').evaluate(h=>h===document.activeElement));
  await p.click('.calendar-shortcut');
  await p.waitForSelector('#calendar-panel');
  await p.goBack();
  await p.waitForSelector('#action-center');
});
scenario('STOCK','Create weighted leather. Find zero stock, record a half-unit receipt, check search, duplicate and delete only the copy.',async p=>{
  await material(p);
  assert.equal((await state(p)).materials[0].unit,'sq ft');
  await p.selectOption('#material-stock-filter','low');
  await contains(p,'#materials','Red hide');
  await action(p,'#materials','Record stock');
  await fill(p,'stock-form',{amount:0.5});
  await button(p,'Save stock movement');
  await p.waitForSelector('#stock-dialog',{state:'hidden'});
  assert.equal((await state(p)).materials[0].stock,'0.5');
  await p.fill('#material-search','Blue');
  assert.ok(!(await p.innerText('#materials')).includes('Red hide'));
  await p.fill('#material-search','Red');
  await action(p,'#materials','Duplicate material');
  await fill(p,'material-form',{name:'Red light',weight:2});
  await p.click('#material-submit');
  await p.selectOption('#material-stock-filter','all');
  await p.fill('#material-search','light');
  await action(p,'#materials','Delete material');
  await p.click('#confirm-delete-material');
  await p.waitForSelector('#delete-material-dialog',{state:'hidden'});
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1')).materials.length===1);
  assert.deepEqual((await state(p)).materials.map(m=>m.name),['Red hide']);
});
scenario('PO','Order low stock, save a draft, receive in two deliveries and reconcile the remaining inventory exactly once.',async p=>{
  await material(p);
  await p.click('#purchasing summary');
  await contains(p,'#restock-list','Red hide');
  await action(p,'#materials','Order material');
  await fill(p,'po-form',{vendor:'Test Supply',order:'PO-1'});
  await p.locator('#po-lines input').first().fill('3');
  await p.click('#po-draft');
  await action(p,'#po-list','Edit draft');
  await p.click('#po-confirm');
  assert.equal((await state(p)).materials[0].stock,'0');
  await action(p,'#po-list','Receive stock');
  await p.locator('#po-lines input').first().fill('1');
  await p.click('#po-confirm');
  await contains(p,'#po-list','Partially received');
  assert.equal((await state(p)).materials[0].stock,'1');
  await action(p,'#po-list','Receive stock');
  await button(p,'Receive remaining');
  await p.click('#po-confirm');
  await p.waitForSelector('#po-dialog',{state:'hidden'});
  const saved=await state(p);
  assert.equal(saved.materials[0].stock,'3');
  assert.equal(saved.purchaseOrders[0].status,'received');
});
scenario('CONTACT','Save and edit a customer, filter the list, require marketing opt-in for export and prefill the next quote.',async p=>{
  await nav(p,'customers');
  await p.click('#open-customer-form');
  await fill(p,'customer-form',{name:'Sample Buyer',email:'sample@example.test'});
  await p.click('#save-customer');
  await action(p,'#customer-list','Edit customer');
  assert.equal(await p.isEnabled('#export-marketing-customers'),false);
  await p.check('#customer-form [name=marketing]');
  await p.click('#save-customer');
  await p.waitForSelector('#customer-form',{state:'hidden'});
  await expose(p,'#export-marketing-customers');
  assert.match(await download(p,'#export-marketing-customers'),/sample@example.test/);
  await p.fill('#customer-search','Unknown');
  assert.ok(!(await p.innerText('#customer-list')).includes('Sample Buyer'));
  await p.fill('#customer-search','Sample');
  await action(p,'#customer-list','New quote');
  assert.equal(await p.inputValue('#quote-email'),'sample@example.test');
});
scenario('RATES','Save owner labor and electricity, create a custom machine and preserve the electrical input across reload.',async p=>{
  await nav(p,'shop-rates');
  await fill(p,'shop-rates-form',{owner:25,electricity:0.2});
  await button(p,'Save shop rates');
  await contains(p,'#shop-rates-status','saved');
  await p.click('#add-machine');
  await fill(p,'machine-rate-form',{label:'Test press',watts:500,maintenance:2,replacement:1000,lifetime:1000});
  await button(p,'Save machine profile');
  await p.waitForFunction(()=>document.querySelector('#machine-save-status').textContent.length>0);
  await p.reload();
  await p.selectOption('#machine-rate-form [name=profile]',{label:'Test press'});
  assert.equal(+await p.inputValue('#machine-rate-form [name=watts]'),500);
  assert.equal(+await p.inputValue('#shop-rates-form [name=owner]'),25);
  await nav(p,'quote');
  await p.selectOption('#pick-material','shop-owner-labor');
  await p.click('#add-material');
  await contains(p,'#price-status','All rates are up to date');
  await nav(p,'shop-rates');
  await fill(p,'shop-rates-form',{owner:30});
  await button(p,'Save shop rates');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1')).shopRates.ownerRateCents===3000);
  await nav(p,'quote');
  await contains(p,'#price-status','1 price change available');
  await p.click('#refresh-rates');
  await contains(p,'#quote-review-content','25.00 per hour');
  await contains(p,'#quote-review-content','30.00 per hour');
  await p.click('#apply-quote-review');
  await contains(p,'#price-status','All rates are up to date');
  assert.equal(+await p.inputValue('#recipe [data-field=rateCost]'),30);
});
scenario('LEDGER','Enter a paid expense with evidence. Filter it, reconcile the month and export register and category totals.',async p=>{
  await nav(p,'bookkeeping');
  await p.click('#book-add');
  const date=await p.inputValue('#book-form [name=date]');
  await fill(p,'book-form',{category:'Packaging',vendor:'Test boxes',cents:15,paid:date,account:'Cash'});
  await p.setInputFiles('#book-form [name=files]','assets/dacha-craft-logo.jpg');
  await p.check('#book-form [name=matched]');
  await button(p,'Confirm transaction');
  await p.waitForSelector('#book-dialog',{state:'hidden'});
  assert.equal((await state(p)).transactions[0].cents,1500);
  await fill(p,'book-filters',{vendor:'Test boxes'});
  assert.match(await download(p,'#book-csv'),/Test boxes/);
  assert.match(await download(p,'#category-csv'),/Packaging/);
  await p.selectOption('#book-filters [name=view]','Month-end review');
  await p.fill('#statement-net','-15');
  await contains(p,'#statement-gap','0.00');
});
scenario('PLAN','Build a forecast from a saved quote, add an expense, export the statement and reopen the saved plan.',async p=>{
  await saveOrder(p);
  await nav(p,'plan');
  await p.selectOption('#plan-quote',{index:1});
  await p.click('#add-plan-order');
  await p.fill('#plan-name','Winter studio');
  await p.fill('#overhead','12');
  await p.click('#add-selling');
  await p.locator('#plan-costs input').first().fill('Promotions');
  await p.locator('#plan-costs input[type=number]').first().fill('5');
  await button(p,'Save plan');
  await p.waitForFunction(()=>document.querySelector('#plan-save-status').textContent.includes('plan saved'));
  assert.match(await download(p,'#plan-csv'),/Statement/);
  await nav(p,'quotes');
  await action(p,'#saved-plans','Open');
  assert.equal(await p.inputValue('#plan-name'),'Winter studio');
  assert.equal(+await p.inputValue('#overhead'),12);
});
scenario('EDIT','Change the ready quote in place, filter jobs by name, duplicate as a draft, then delete the duplicate only.',async p=>{
  await saveOrder(p);
  await action(p,'#saved-quotes','Edit ready-to-send quote');
  await p.fill('#price','150');
  await p.click('#save-quote');
  await nav(p,'quotes');
  const records=(await state(p)).quotes;
  assert.equal(records.length,1);
  assert.equal(records[0].input.priceCents,15000);
  await p.fill('#saved-quote-search','Missing');
  assert.doesNotMatch(await p.innerText('#saved-quotes'),/Studio wallet/);
  await p.fill('#saved-quote-search','Studio');
  await action(p,'#saved-quotes','Duplicate as new quote');
  await nav(p,'quotes');
  await p.selectOption('#saved-quote-stage','draft');
  await action(p,'#saved-quotes','Delete quote');
  await p.click('#delete-quote-dialog .confirm-delete');
  await p.waitForSelector('#delete-quote-dialog',{state:'hidden'});
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1')).quotes.length===1);
  assert.deepEqual((await state(p)).quotes.map(q=>q.id),[records[0].id]);
});

scenario('PDF','Extract real PDF text, recognize BuckleGuy invoice lines and keep order, amount, date and quantity through review.',async p=>{
  const supplier=await p.context().newPage();
  await supplier.setContent('<pre>BuckleGuy Invoice for Order: #BG123\nOrder Date: 12/01/2026\nOrder Items\n2 BX1 Brass Rivets 25 pack $10.00 $20.00\nSubtotal $20.00</pre>');
  const buffer=await supplier.pdf();
  await supplier.close();
  await nav(p,'materials');
  await p.click('#material-import-panel summary');
  await p.setInputFiles('#material-import-files',{name:'invoice.pdf',buffer,mimeType:'application/pdf'});
  await p.waitForSelector('#material-import-list button');
  await contains(p,'#material-import-list','BG123');
  await p.click('#save-material-import');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1'))?.materials.length);
  const [item]=(await state(p)).materials;
  assert.equal(item.purchase,'50');
  assert.equal(item.cost,2000);
  assert.match(JSON.stringify(item),/2026-12-01/);
  await p.setInputFiles('#material-import-files',{name:'duplicate.pdf',buffer,mimeType:'application/pdf'});
  await p.waitForFunction(()=>document.querySelector('#material-import-status').innerText.includes('already'));
  assert.equal((await state(p)).materials.length,1);
});
scenario('TIMER','Add a production step, run and pause its timer from another page, log extra minutes and persist completion.',async p=>{
  await saveOrder(p);
  await action(p,'#saved-quotes','Mark accepted');
  await p.locator('#saved-quotes a.job-link').first().click();
  await button(p,'Add step');
  await p.fill('#work-value','Edge paint');
  await p.click('#work-save');
  await p.waitForSelector('#work-dialog',{state:'hidden'});
  await contains(p,'#job-production','Edge paint');
  await button(p,'Start');
  await nav(p,'dashboard');
  await p.click('#active-timers button');
  await p.waitForSelector('#active-timers',{state:'hidden'});
  await nav(p,'quotes');
  await p.locator('#saved-quotes a.job-link').first().click();
  await button(p,'Log minutes');
  await p.fill('#work-value','15');
  await p.click('#work-save');
  await p.waitForSelector('#work-dialog',{state:'hidden'});
  // Checklist events revert the old checkbox until the persisted row is rendered.
  const done=p.locator('#job-production input[type=checkbox]').first();
  await done.click();
  await p.waitForFunction(()=>document.querySelector('#job-production input[type=checkbox]')?.checked);
  await p.reload();
  const first=(await state(p)).quotes[0].production.steps[0];
  assert.ok(first.done);
  assert.ok(first.entries.some(e=>e.ms===900000));
});
scenario('HOLD','Reserve linked leather, override the hold, restore the recipe requirement and cancel without reducing physical stock.',async p=>{
  await material(p);
  await nav(p,'quote');
  await p.selectOption('#pick-material',{index:1});
  await p.click('#add-material');
  await p.fill('#product','Wallet');
  await p.fill('#price','45');
  await p.click('#finalize-quote');
  await action(p,'#saved-quotes','Mark accepted');
  await action(p,'#saved-quotes','Check materials');
  await p.locator('#quote-materials-list input[type=number]').first().fill('0.5');
  await p.click('#save-reservations');
  await p.waitForSelector('#quote-materials-dialog',{state:'hidden'});
  assert.equal((await state(p)).quotes[0].reservationOverrides[0].amount,'0.5');
  await action(p,'#saved-quotes','Check materials');
  await p.click('#restore-reservations');
  await p.click('#save-reservations');
  await p.waitForSelector('#quote-materials-dialog',{state:'hidden'});
  await action(p,'#saved-quotes','Cancel job');
  await p.selectOption('#saved-quote-stage','cancelled');
  await contains(p,'#saved-quotes','Wallet');
  const data=await state(p);
  assert.deepEqual(data.quotes[0].reservationOverrides,[]);
  assert.equal(data.materials[0].stock,'0');
});
scenario('BALANCE','Record a down payment. Add shipping after completion, collect the remainder, verify both receipts and the bookkeeping payment trail.',async p=>{
  await saveOrder(p);
  const job=name=>action(p,'#saved-quotes',name);
  await job('Mark accepted');
  async function pay(amount){
    await job('Record payment');
    await fill(p,'quote-payment-form',{amount,method:'Cash'});
    await p.locator('#quote-payment-form').evaluate(f=>f.requestSubmit());
    await p.waitForSelector('#quote-payment-dialog',{state:'hidden'});
  }
  await pay(40);
  await job('Mark completed');
  await job('Add shipping to balance');
  await fill(p,'completed-shipping-form',{shipping:12});
  await button(p,'Save shipping charge');
  await job('Preview payment request');
  await contains(p,'#customer-quote-totals','$72.00');
  await p.click('#back-from-customer');
  await pay(72);
  for(const [index,balance] of [[0,'$60.00'],[1,'$0.00']]){
    await job('View receipts');
    await p.locator('#quote-receipts-list button').nth(index).click();
    await contains(p,'#customer-quote-totals',balance);
    await p.click('#back-from-customer');
  }
  await nav(p,'bookkeeping');
  await contains(p,'#book-rows','Studio wallet');
  assert.equal((await state(p)).quotes[0].payments.length,2);
});
scenario('DAILY','Use dashboard shortcuts, locate an outstanding order in the daily queue, then inspect job costs and export profitability.',async p=>{
  await nav(p,'dashboard');
  await p.click('#dashboard-expense');
  assert.ok(await p.isVisible('#book-dialog'));
  await p.click('#book-cancel');
  await nav(p,'dashboard');
  await p.click('#dashboard-material');
  assert.ok(await p.isVisible('#material-form'));
  await p.click('#open-material-form');
  await nav(p,'dashboard');
  await p.click('#dashboard-quote');
  await p.fill('#product','Studio wallet');
  await p.fill('#price','100');
  await p.click('#add-row');
  await p.fill('#recipe [data-field=rateCost]','12');
  await p.click('#finalize-quote');
  await action(p,'#saved-quotes','Mark accepted');
  await action(p,'#saved-quotes','Mark completed');
  await nav(p,'dashboard');
  await contains(p,'#today-list','Studio wallet');
  await nav(p,'quotes');
  await action(p,'#saved-quotes','Record actuals');
  await p.click('#save-job-actuals');
  await p.click('#cancel-quote-usage');
  await nav(p,'dashboard');
  await expose(p,'#insight-export');
  await contains(p,'#insight-results','Studio wallet');
  assert.match(await download(p,'#insight-export'),/Studio wallet/);
  await p.selectOption('#insight-product',{index:1});
  await p.click('#insight-clear');
  assert.equal(await p.inputValue('#insight-product'),'');
});
scenario('PRICING','Calculate a sample recipe, solve a target price and export costs. Keep internal data out of customer print and keep prototype photos separate.',async p=>{
  await expose(p,'#load-sample');
  await p.click('#load-sample');
  await p.fill('#target','40');
  await p.click('#solve-price');
  assert.ok(+await p.inputValue('#price')>0);
  await expose(p,'#quote-csv');
  assert.match(await download(p,'#quote-csv'),/Production total/);
  await p.setInputFiles('#quote-photo-file','assets/dacha-craft-logo.jpg');
  await p.waitForSelector('#quote-photo-preview',{state:'attached'});
  await p.waitForFunction(()=>!document.querySelector('#quote-photo-preview').hidden);
  await expose(p,'#preview-detailed-quote');
  await p.click('#preview-detailed-quote');
  assert.ok(await p.isVisible('#internal-quote-details'));
  await p.click('#back-from-customer');
  await p.click('#preview-customer-quote');
  assert.ok(await p.isHidden('#internal-quote-details'));
  assert.ok(await p.isVisible('#customer-product-image'));
  await p.emulateMedia({media:'print'});
  assert.ok(await p.isHidden('#back-from-customer'));
});

scenario('CUT','Convert two 120 by 100 mm cuts to square feet. Review the material unit change and explicitly refresh draft usage without changing production cost.',async p=>{
  await material(p);
  await nav(p,'quote');
  await p.fill('#product','Cut sample');
  await p.fill('#price','35');
  await p.selectOption('#pick-material',{index:1});
  await p.click('#add-material');
  await p.click('.leather-area summary');
  for(const [k,v] of Object.entries({length:120,width:100,pieces:2}))await p.fill('[data-cut='+k+']',String(v));
  await p.click('.apply-cut-area');
  const usage=()=>p.inputValue('#recipe [data-field=usage]');
  assert.ok(Math.abs(Number(await usage())-24000/92903.04)<0.0001);
  const cost=await p.textContent('#production');
  await p.click('#save-quote');
  await nav(p,'materials');
  await action(p,'#materials','Edit material');
  await p.selectOption('#material-unit-choice','sq in');
  await p.click('#material-submit');
  await contains(p,'#quote-review-content','432');
  await p.click('#apply-quote-review');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1')).materials[0].unit==='sq in');
  await nav(p,'quote');
  await expose(p,'#refresh-rates');
  await p.click('#refresh-rates');
  await contains(p,'#quote-review-content','sq in');
  await p.click('#apply-quote-review');
  await p.waitForFunction(()=>Number(document.querySelector('#recipe [data-field=usage]').value)>1);
  assert.ok(Math.abs(Number(await usage())-24000/645.16)<0.002);
  assert.equal(await p.textContent('#production'),cost);
});
scenario('BULK','Review JSON against existing stock, skip and reinstate a row, update one material, then reject a malformed CSV without changing inventory.',async p=>{
  await material(p);
  await p.click('#material-import-panel summary');
  const upload=(name,content)=>p.setInputFiles('#material-import-files',{name,buffer:Buffer.from(content),mimeType:'text/plain'});
  await upload('update.json',JSON.stringify([{name:'Red hide',unit:'sq ft',type:'leather',weight:4.5,purchase:3,purchase_cost:60,stock:3}]));
  await action(p,'#material-import-list','Skip');
  await action(p,'#material-import-list','Include');
  const before=(await state(p)).materials[0];
  await p.selectOption('#material-import-list select',before.id);
  await action(p,'#material-import-list','Review or edit');
  await p.click('#material-submit');
  await p.click('#save-material-import');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1')).materials[0].cost===6000);
  const after=(await state(p)).materials;
  assert.deepEqual(after.map(i=>[i.id,i.stock]),[[before.id,'3']]);
  await upload('bad.csv','name,name\n1,2');
  await p.getByText(/unique column names/).first().waitFor();
  assert.deepEqual((await state(p)).materials,after);
  assert.match(await download(p,'#material-import-template'),/purchase_cost/);
});
scenario('COPY','Generate the description and included services from recipe lines, allow edits, link a customer and repeat an order with current prices.',async p=>{
  await material(p);
  await nav(p,'quote');
  await p.fill('#product','Gift tag');
  await p.fill('#price','40');
  await p.selectOption('#pick-material',{index:1});
  await p.click('#add-material');
  await p.click('#add-row');
  await p.locator('#recipe [data-field=category]').last().selectOption('ownerLabor');
  await p.locator('#recipe [data-field=label]').last().fill('Engraving and hand finishing');
  await p.locator('#recipe [data-field=usage]').last().fill('10');
  await p.locator('#recipe [data-field=rateCost]').last().fill('25');
  await expose(p,'#generate-quote-description');
  await p.click('#generate-quote-description');
  await p.click('#apply-quote-review');
  await p.click('#generate-quote-included');
  await p.click('#apply-quote-review');
  await p.waitForFunction(()=>document.querySelector('#quote-included').value.length>0);
  assert.match(await p.inputValue('#quote-description'),/Red hide/);
  assert.match(await p.inputValue('#quote-included'),/Engraving\nHand finishing/);
  await p.fill('#quote-description','Custom tag');
  await expose(p,'#quote-customer');
  await p.fill('#quote-customer','Test buyer');
  await p.fill('#quote-email','buyer@example.test');
  await p.click('#save-quote-customer');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1')).customers.length===1);
  await p.click('#finalize-quote');
  await p.waitForSelector('#saved-view');
  await nav(p,'customers');
  await action(p,'#customer-list','Repeat order');
  assert.equal(await p.inputValue('#quote-description'),'Custom tag');
  assert.equal(await p.inputValue('#quote-email'),'buyer@example.test');
  assert.equal((await state(p)).quotes.length,1);
});
scenario('REFUND','Reject an overpayment, settle an order from the dashboard and post a partial refund that reopens the balance.',async p=>{
  await saveOrder(p);
  await action(p,'#saved-quotes','Mark accepted');
  await nav(p,'dashboard');
  await p.click('#dashboard-payment');
  await fill(p,'quote-payment-form',{amount:110});
  await p.click('#quote-payment-form button:last-child');
  assert.ok(await p.isVisible('#quote-payment-dialog'));
  await p.click('#use-full-payment-balance');
  await p.click('#quote-payment-form button:last-child');
  await p.waitForSelector('#quote-payment-dialog',{state:'hidden'});
  await nav(p,'bookkeeping');
  await p.click('#book-add');
  await p.selectOption('#book-form [name=kind]','Customer refund');
  await p.selectOption('#book-form [name=job]',{index:1});
  await fill(p,'book-form',{cents:20,account:'Cash'});
  await button(p,'Confirm transaction');
  await p.waitForSelector('#book-dialog',{state:'hidden'});
  await nav(p,'quotes');
  await contains(p,'#saved-quotes','$20.00');
  assert.deepEqual((await state(p)).quotes[0].payments.map(r=>r.cents),[10000,-2000]);
});
scenario('ACTUAL','Review recipe updates from actual use, cancel and then apply only to future quotes. Keep the sold quantity and historical price.',async p=>{
  await nav(p,'quote');
  await p.fill('#product','Leather band');
  await p.fill('#price','75');
  await p.click('#add-row');
  await p.fill('#recipe [data-field=label]','Clasp');
  await p.fill('#recipe [data-field=usage]','1');
  await p.fill('#recipe [data-field=rateCost]','2');
  await expose(p,'#save-product-recipe');
  await p.click('#save-product-recipe');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1'))?.products.length);
  await p.click('#finalize-quote');
  for(const name of ['Mark accepted','Mark completed','Record actuals'])await action(p,'#saved-quotes',name);
  await p.locator('#quote-usage-lines input[type=number]').first().fill('2');
  await p.click('#save-job-actuals');
  await p.click('#use-actual-recipe');
  await contains(p,'#recipe-changes','Clasp');
  await p.click('#cancel-recipe-changes');
  assert.equal(+(await state(p)).products[0].input.recipe[0].usage,1);
  await p.click('#use-actual-recipe');
  await p.click('#apply-recipe-changes');
  await p.waitForFunction(()=>+JSON.parse(localStorage.getItem('dacha-craft-workspace-v1')).products[0].input.recipe[0].usage===2);
  const saved=await state(p);
  assert.equal(+saved.quotes[0].input.recipe[0].usage,1);
  assert.equal(saved.quotes[0].input.priceCents,7500);
});
scenario('PHOTOS','Save an image and area range with leather. Attach a finished photo to a request and remove it independently of the material.',async p=>{
  await material(p);
  await action(p,'#materials','Edit material');
  await p.selectOption('#material-form [name=purchaseFormat]','rangePlus');
  await fill(p,'material-form',{purchaseUpper:4});
  await p.setInputFiles('#material-form [name=photo]','assets/dacha-craft-logo.jpg');
  await p.waitForFunction(()=>!document.getElementById('material-photo-preview').hidden);
  await p.click('#material-submit');
  await saveOrder(p);
  await action(p,'#saved-quotes','Mark accepted');
  const footer='Thank you for supporting our studio.';
  await nav(p,'settings');
  await fill(p,'business-form',{footer});
  await p.click('#business-save');
  await nav(p,'quotes');
  await action(p,'#saved-quotes','Preview payment request');
  await p.click('#preview-payment-request');
  await contains(p,'#customer-quote-footer',footer);
  assert.ok(new URL(await p.getAttribute('#email-receipt','href')).searchParams.get('body').includes(footer));
  await checkCustomerPdf(p,footer);
  await p.setInputFiles('#receipt-photo-file','assets/dacha-craft-logo.jpg');
  await p.waitForSelector('#customer-product-image');
  await p.click('#remove-receipt-photo');
  await p.waitForSelector('#customer-product-image',{state:'hidden'});
  const data=await state(p);
  assert.ok(data.materials[0].photo&&data.materials[0].purchasePlus);
  assert.ok(!data.quotes[0].paymentRequestPhoto);
  assert.ok(!data.quotes[0].business?.footer);
});
scenario('PORTABLE','Download a self-contained JSON backup, trigger a manual recovery point and reject corrupted imports without overwriting a quote.',async p=>{
  await saveOrder(p);
  await nav(p,'settings');
  await p.click('#data-backup summary');
  assert.equal(await p.locator('#saved-view #data-backup').count(),0);
  assert.ok(await p.isVisible('#settings-view #export-backup'));
  const original=(await state(p)).quotes;
  assert.deepEqual(JSON.parse(await download(p,'#export-backup')).quotes,original);
  await p.click('#backup-now');
  await p.waitForFunction(()=>document.getElementById('recovery-list').options.length>0);
  assert.deepEqual(JSON.parse(await download(p,'#download-point')).quotes,original);
  await p.setInputFiles('#import-backup',{name:'bad.json',buffer:Buffer.from('{'),mimeType:'application/json'});
  await p.waitForFunction(()=>document.getElementById('backup-feedback').textContent.length>0);
  assert.deepEqual((await state(p)).quotes,original);
});

scenario('BATCH','Reject impossible yields. For 13 sales, start 12 plus 4 pieces, charge two batches and one order fee and preserve the discount and shipping.',async p=>{
  await nav(p,'quote');
  await p.fill('#quantity','13');
  await p.fill('#price','10');
  await p.click('#batch-summary');
  await p.check('#use-batches');
  await p.fill('#started','9');
  await p.fill('#sellable','10');
  assert.ok(await p.isVisible('#error'));
  await p.fill('#started','12');
  await p.fill('#partial','4');
  for(const scope of ['startedUnit','batch','order','sellableUnit']){
    await p.click('#add-row');
    const row=p.locator('#recipe > *').last();
    await row.locator('[data-field=scope]').selectOption(scope);
    await row.locator('[data-field=usage]').fill('1');
    await row.locator('[data-field=rateCost]').fill('1');
  }
  await expose(p,'#production');
  await contains(p,'#production','$32.00');
  for(const [id,value] of Object.entries({setup:10,discount:5,'shipping-charge':3,shipping:2,fee:10,fixed:1})){
    await expose(p,'#'+id);
    await p.fill('#'+id,String(value));
  }
  await contains(p,'#total','$138.00');
  await contains(p,'#fees','$14.80');
  await contains(p,'#profit','$89.20');
  await p.locator('#recipe .remove').last().click();
  await contains(p,'#production','$19.00');
});
scenario('MACHINE','Price grams of filament, minutes of owner labor and Bambu runtime from saved rates. Save the three distinct lines.',async p=>{
  await nav(p,'shop-rates');
  await fill(p,'shop-rates-form',{owner:30,electricity:0.2});
  await button(p,'Save shop rates');
  await nav(p,'materials');
  await p.click('#open-material-form');
  await p.selectOption('#material-form [name=type]','filament');
  await fill(p,'material-form',{name:'PLA',cost:20,purchase:1000,stock:500});
  await p.click('#material-submit');
  await nav(p,'quote');
  await p.fill('#product','Stamp');
  await p.fill('#price','50');
  for(const [name,amount] of [['PLA',50],['Owner labor',30],['Bambu',60]]){
    await p.fill('#quote-material-search',name);
    await p.selectOption('#pick-material',{index:1});
    await p.click('#add-material');
    await p.locator('#recipe [data-field=usage]').last().fill(String(amount));
  }
  await p.click('#save-quote');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1')).quotes.length);
  const {recipe}=(await state(p)).quotes[0].input;
  assert.deepEqual(recipe.map(r=>r.category),['material','ownerLabor','machine']);
  assert.equal(recipe[0].material.unit,'grams');
  assert.equal(+recipe[1].rate.units,60);
  assert.match(await p.textContent('#production'),/16\.\d+/);
});
scenario('SHIP','Move a packed shipment from Today to shipped, retain tracking and remove it from pending shipments. Navigate calendar months.',async p=>{
  await saveOrder(p);
  await action(p,'#saved-quotes','Mark accepted');
  await nav(p,'plan');
  await p.click('#calendar-tab');
  const month=await p.innerText('#calendar-month');
  await p.click('#next-month');
  assert.notEqual(await p.innerText('#calendar-month'),month);
  await p.click('#prev-month');
  await p.click('#calendar-today');
  assert.equal(await p.innerText('#calendar-month'),month);
  await p.locator('#calendar-jobs button').first().click();
  const date=await p.locator('#dashboard-date').getAttribute('datetime')||await p.inputValue('#quote-issued');
  await p.fill('[data-deadline=delivery]',date);
  await p.fill('[data-deadline=ship]',date);
  await p.selectOption('#shipment-dates select','packed');
  await p.locator('#shipment-dates input[type=text],#shipment-dates input:not([type])').last().fill('TRACK-1');
  await p.locator('#schedule-form').evaluate(f=>f.requestSubmit());
  await p.waitForSelector('#schedule-dialog',{state:'hidden'});
  await nav(p,'quotes');
  await p.click('#packed');
  await p.click('#awaiting');
  await contains(p,'#saved-quotes','Ready to ship');
  await nav(p,'dashboard');
  await p.click('#dashboard-tasks [data-filter=ship]');
  await contains(p,'#today-list','Studio wallet');
  await action(p,'#today-list','Edit schedule');
  await p.selectOption('#shipment-dates select','shipped');
  await p.locator('#schedule-form').evaluate(f=>f.requestSubmit());
  await p.waitForSelector('#schedule-dialog',{state:'hidden'});
  assert.doesNotMatch(await p.innerText('#today-list'),/Studio wallet/);
  assert.equal((await state(p)).quotes[0].schedule.shipments[0].tracking,'TRACK-1');
  await nav(p,'quotes');
  await contains(p,'#saved-quotes','No matching');
  await p.click('#clear-jobs');
  await contains(p,'#saved-quotes','Studio wallet');
});
scenario('CONFLICT','Keep draft edits when another tab adds a material. Review and reapply both independent changes without losing either record.',async p=>{
  await nav(p,'quote');
  await p.fill('#product','Draft A');
  await p.fill('#price','25');
  const other=await p.context().newPage();
  other.setDefaultTimeout(4500);
  await other.goto('/');
  await material(other);
  await p.click('#save-quote');
  await p.waitForSelector('#workspace-conflict-dialog');
  await p.click('#reapply-workspace-changes');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1')).quotes.length);
  const data=await state(p);
  assert.equal(data.materials[0].name,'Red hide');
  assert.equal(data.quotes[0].input.product,'Draft A');
});
scenario('FOLDER','Connect a disposable browser directory, verify a daily JSON copy with the saved quote, disconnect and keep the file.',async p=>{
  await saveOrder(p);
  await nav(p,'settings');
  await p.click('#data-backup summary');
  await p.evaluate(()=>{
    window.showDirectoryPicker=async()=>navigator.storage.getDirectory();
  });
  await p.click('#backup-folder');
  await p.waitForFunction(()=>document.querySelector('#folder-status').textContent.includes('verified'));
  await p.click('#backup-disconnect');
  await p.waitForSelector('#backup-disconnect',{state:'hidden'});
  const copy=await p.evaluate(async()=>{
    const root=await navigator.storage.getDirectory();
    for await(const dir of root.values())if(dir.kind==='directory')
      for await(const file of dir.values())if(file.name.endsWith('.json'))return JSON.parse(await (await file.getFile()).text());
  });
  assert.equal(copy.quotes[0].input.product,'Studio wallet');
});
scenario('REPRICE','Filter the product catalog, inspect a material rate increase, explicitly retain the old price and start a quote with refreshed costs.',async p=>{
  await material(p);
  await nav(p,'quote');
  await p.fill('#product','Wallet');
  await p.fill('#price','60');
  await p.selectOption('#pick-material',{index:1});
  await p.click('#add-material');
  await expose(p,'#save-product-recipe');
  await p.click('#save-product-recipe');
  await nav(p,'materials');
  await action(p,'#materials','Edit material');
  await fill(p,'material-form',{cost:54});
  await p.click('#material-submit');
  await nav(p,'products');
  await p.fill('#catalog-search','Belts');
  assert.doesNotMatch(await p.innerText('#catalog-list'),/Wallet/);
  await p.fill('#catalog-search','Wallet');
  await action(p,'#catalog-list','Keep current price');
  await action(p,'#catalog-list','Start quote');
  assert.equal(+await p.inputValue('#price'),60);
  assert.equal(+await p.inputValue('#recipe [data-field=rateCost]'),54);
});

scenario('FIXED','Preview a fixed deposit, reject a deposit equal to the total and show the remaining amount without recording a payment.',async p=>{
  await saveOrder(p);
  await action(p,'#saved-quotes','Preview payment request');
  await p.selectOption('#payment-request-form [name=kind]','fixed');
  await fill(p,'payment-request-form',{fixed:100});
  assert.ok(await p.isDisabled('#preview-payment-request'));
  assert.ok(await p.isVisible('#payment-request-dialog'));
  await fill(p,'payment-request-form',{fixed:35});
  await p.click('#preview-payment-request');
  await contains(p,'#customer-quote-totals','$35.00');
  await contains(p,'#customer-quote-totals','$65.00');
  assert.ok(!(await state(p)).quotes[0].payments?.length);
});
scenario('METRICS','Follow dashboard totals into scoped register and job filters, then open a job by URL and recover from an unknown bookmark.',async p=>{
  await saveOrder(p);
  await action(p,'#saved-quotes','Mark accepted');
  for(const key of ['net','expenses','revenue','outstanding']){
    await nav(p,'dashboard');
    await p.click('#dashboard-money [data-metric='+key+']');
    if(key==='outstanding')assert.equal(await p.inputValue('#saved-quote-payment'),key);
    else assert.equal(await p.inputValue('#book-filters [name=metric]'),key);
  }
  await p.locator('#saved-quotes a.job-link').first().click();
  await p.reload();
  await contains(p,'#saved-quotes','Next action');
  await p.goto('/quotes/missing');
  await contains(p,'#saved-quotes','unavailable');
  await p.getByRole('link',{name:'All quotes and jobs'}).click();
  await contains(p,'#saved-quotes','Studio wallet');
});
scenario('BRAND','Change public visibility, inspect all three branding samples, reset only branding, preserve fees and leave sensitive details private.',async p=>{
  await nav(p,'settings');
  await p.click('#blank-maker');
  await fill(p,'business-form',{displayName:'Sample studio',email:'public@example.test',phone:'5551234567',channel:'Craft fair',fee:3,footer:'Thank you'});
  await p.check('#business-form [name=show-email]');
  await fill(p,'business-form',{instructions:'Pay by bank transfer'});
  for(const text of ['Deposit request','Payment request','Receipt','Customer quote']){
    await p.selectOption('#sample-kind',text);
    await contains(p,'#brand-preview',text);
    if(text==='Payment request'){
      await contains(p,'#brand-preview','Due now');
      await contains(p,'#brand-preview','Pay by bank transfer');
    }
    if(text==='Receipt')assert.doesNotMatch(await p.innerText('#brand-preview'),/Pay by bank transfer/);
    await contains(p,'#brand-preview','public@example.test');
    assert.doesNotMatch(await p.innerText('#brand-preview'),/5551234567/);
  }
  await p.click('#reset-brand');
  await p.click('#business-save');
  await p.waitForFunction(()=>document.querySelector('#business-status').textContent.startsWith('Changes saved.'));
  const data=await state(p);
  assert.equal(data.business.displayName,'Sample studio');
  assert.equal(data.business.footer,'');
  assert.equal(data.business.fee,3);
  assert.equal(data.business.logo,'/assets/dacha-craft-logo.jpg');
  await nav(p,'quote');
  assert.equal(await p.inputValue('#channel'),'Craft fair');
});
scenario('DOCUMENT','Save a receipt photo, reopen it, download the actual draft file and verify the PDF bytes. Keep the customer quote photo empty.',async p=>{
  await saveOrder(p);
  await action(p,'#saved-quotes','Mark accepted');
  await action(p,'#saved-quotes','Record payment');
  await p.click('#use-full-payment-balance');
  await p.locator('#quote-payment-form button').last().click();
  await action(p,'#saved-quotes','View receipts');
  await p.setInputFiles('#receipt-photo-file','assets/dacha-craft-logo.jpg');
  await p.waitForSelector('#customer-product-image');
  const height=async()=> (await p.locator('#customer-product-image').boundingBox()).height;
  const initialHeight=await height();
  await p.selectOption('#photo-size','150');
  await contains(p,'#receipt-photo-status','Photo size saved');
  assert.ok(await height()>initialHeight);
  await p.emulateMedia({media:'print'});
  assert.ok(await height()>initialHeight);
  await p.emulateMedia({media:'screen'});
  await p.click('#back-from-customer');
  await action(p,'#saved-quotes','View receipts');
  await p.waitForSelector('#customer-product-image');
  assert.equal(await p.inputValue('#photo-size'),'150');
  await checkCustomerPdf(p,'Studio wallet');
  const email=await download(p,'#email-receipt-pdf');
  const payload=email.split('Content-Disposition: attachment;')[1].split(/\r?\n\r?\n/)[1].split(/\r?\n--/)[0];
  const pdf=Buffer.from(payload,'base64');
  assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
  assert.ok(pdf.toString('latin1').trimEnd().endsWith('%%EOF'));
  await p.click('#back-from-customer');
  await action(p,'#saved-quotes','View customer quote');
  assert.ok(await p.isHidden('#customer-product-image'));
});
scenario('RECOVER','Restore a portable backup in a clean browser, check the quoted amount after reload and retain the original tab.',async p=>{
  await saveOrder(p);
  await nav(p,'settings');
  await p.click('#data-backup summary');
  const buffer=Buffer.from(await download(p,'#export-backup'));
  const other=await p.context().browser().newPage();
  try{
    other.setDefaultTimeout(6500);
    await other.goto(p.url());
    await other.click('#data-backup summary');
    await other.setInputFiles('#recover-file',{name:'snapshot.json',mimeType:'application/json',buffer});
    await Promise.all([other.waitForEvent('load'),other.click('#apply-quote-review')]);
    await nav(other,'quotes');
    await other.getByText('Studio wallet',{exact:true}).first().waitFor();
    assert.deepEqual((await state(other)).quotes,(await state(p)).quotes);
  }finally{await other.close()}
});

async function bankTab(p,name){await p.click('[data-bank="'+name+'"]')}
async function account(p,label,type){
  await bankTab(p,'accounts');
  await fill(p,'bank-add',{label});
  await p.selectOption('#bank-add [name=type]',type);
  await button(p,'Add account');
  await contains(p,'#bank-status','Account added');
}
async function statement(p,text,expected){
  await p.setInputFiles('#bank-file',{name:'activity.csv',mimeType:'text/csv',buffer:Buffer.from(text)});
  await contains(p,'#bank-preview',expected);
}
const checksCSV='Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #,\n';
const cardCSV='Transaction Date,Post Date,Description,Category,Type,Amount,Memo\n';
async function importLines(p,text,expected='new'){
  await statement(p,text,expected);
  await button(p,'Import for review');
  await contains(p,'#bank-status','Activity imported');
}
scenario('BANK','Preview checking and card CSVs, preserve repeats and quarantine overlaps without posting expenses.',async p=>{
  await nav(p,'bookkeeping');
  await account(p,'Business','checking');
  const row='DEBIT,12/02/2026,Shop,-12.00,ACH,100,,\n';
  await importLines(p,checksCSV+row+row,'2 new');
  await statement(p,checksCSV+row+row,'2 duplicates');
  await button(p,'Discard preview');
  await importLines(p,checksCSV+row,'1 possible');
  await account(p,'Card','card');
  await importLines(p,cardCSV+'12/01/2026,12/02/2026,Rivets,,Sale,-45.00,');
  const data=await state(p);
  assert.equal(data.bank.lines.length,4);
  assert.equal(data.transactions.length,0);
  assert.ok(data.bank.lines[2].possibleDuplicate);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
},375);

scenario('MATCH','Match a deposit to an existing job and pair card payments without double posting. Undo a match.',async p=>{
  await nav(p,'quote');
  await p.fill('#product','Tag');
  await p.fill('#price','225');
  await p.click('#finalize-quote');
  await action(p,'#saved-quotes','Mark accepted');
  await action(p,'#saved-quotes','Record payment');
  await fill(p,'quote-payment-form',{amount:75,date:'2026-12-09',method:'Checking',reference:'ABC1'});
  await p.locator('#quote-payment-form button').last().click();
  await p.waitForSelector('#quote-payment-dialog',{state:'hidden'});
  await nav(p,'bookkeeping');
  await account(p,'Checking','checking');
  await importLines(p,checksCSV+'X,12/09/2026,Deposit ABC1,75,,,\nX,12/08/2026,Card payment,-45,,,');
  await account(p,'Card','card');
  await importLines(p,cardCSV+'12/08/2026,12/08/2026,Payment Thank You,,Payment,45.00,');
  await bankTab(p,'inbox');
  await button(p,'Pair transfer');
  await contains(p,'#bank-inbox-list','1 pending');
  await p.click('#unmatched');
  assert.equal(await p.locator('#bank-inbox-list .bank-card').count(),1);
  await button(p,'Match record');
  await contains(p,'#bank-inbox-list','0 pending');
  assert.equal(await p.locator('#bank-inbox-list .bank-card').count(),0);
  await p.click('#clear-books');
  await p.locator('#bank-inbox-list summary').filter({hasText:'ABC1'}).click();
  await button(p,'Undo match');
  await contains(p,'#bank-inbox-list','1 pending');
  assert.equal((await state(p)).quotes[0].payments.length,1);
  await nav(p,'quotes');
  await p.click('#awaiting');
  await contains(p,'#saved-quotes','$150.00');
  await p.click('#saved-quotes a.saved-quote-title');
  await p.waitForURL('**/quotes/*');
  await p.goBack();
  assert.equal(await p.getAttribute('#awaiting','aria-pressed'),'true');
  await action(p,'#saved-quotes','Record payment');
  await fill(p,'quote-payment-form',{amount:150,method:'Cash'});
  await p.locator('#quote-payment-form').evaluate(f=>f.requestSubmit());
  await p.waitForSelector('#quote-payment-dialog',{state:'hidden'});
  await contains(p,'#saved-quotes','No matching');
});

scenario('EXPENSE','Suggest a category, require an exact split and review a personal receipt without changing business cash.',async p=>{
  await nav(p,'bookkeeping');
  await account(p,'Checking','checking');
  await importLines(p,checksCSV+'X,12/01/2026,Pirate Ship,-100,,,');
  await bankTab(p,'rules');
  await fill(p,'bank-rule',{vendor:'Pirate Ship',category:'Postage'});
  await button(p,'Save rule');
  await contains(p,'#bank-rule-list','Postage');
  await bankTab(p,'inbox');
  await p.click('#bank-inbox-list summary');
  assert.equal(await p.inputValue('#bank-inbox-list input'),'Postage');
  await p.fill('#bank-inbox-list textarea','Materials = 70\nEquipment = 29');
  await button(p,'Post transaction');
  await contains(p,'#bank-status','full amount');
  await p.fill('#bank-inbox-list textarea','Materials = 70\nEquipment = 30');
  await button(p,'Post transaction');
  await contains(p,'#bank-inbox-list','0 pending');
  await p.setInputFiles('#bank-receipt','assets/dacha-craft-logo.jpg');
  await fill(p,'book-form',{date:'2026-12-05',paid:'2026-12-05',vendor:'Hand tools',cents:25,category:'Tools'});
  await p.check('#book-form [name=personal]');
  await button(p,'Confirm transaction');
  await p.waitForSelector('#book-dialog',{state:'hidden'});
  await bankTab(p,'register');
  await contains(p,'#book-summary','-$100.00');
  assert.match(await download(p,'#category-csv'),/Equipment/);
  assert.equal((await state(p)).transactions[1].files.length,1);
});

scenario('CLOSE','Reconcile a card purchase, export evidence and restore the linked register and original attachment in another browser.',async p=>{
  await nav(p,'bookkeeping');
  await account(p,'Chase card','card');
  await importLines(p,cardCSV+'12/01/2026,12/02/2026,Rivets,,Sale,-45.00,');
  await p.click('#book-add');
  await fill(p,'book-form',{date:'2026-12-01',paid:'2026-12-01',vendor:'Rivets',account:'Chase card',cents:45,category:'Materials'});
  await p.setInputFiles('#book-form [name=files]','assets/dacha-craft-logo.jpg');
  await button(p,'Confirm transaction');
  await p.waitForSelector('#book-dialog',{state:'hidden'});
  await bankTab(p,'inbox');
  await button(p,'Approve unique suggestions');
  await contains(p,'#bank-inbox-list','0 pending');
  await bankTab(p,'close');
  await fill(p,'bank-period',{from:'2026-12-01',to:'2026-12-31',opening:0,closing:50});
  await contains(p,'#bank-comparison','$5.00');
  assert.ok(await p.isDisabled('#bank-finish'));
  await fill(p,'bank-period',{closing:45});
  await p.click('#bank-finish');
  await contains(p,'#bank-periods','Balanced');
  assert.match(await download(p,'#bank-statement'),/Rivets/);
  await bankTab(p,'register');
  await p.selectOption('#book-filters [name=reconciliation]','linked');
  await contains(p,'#book-rows','Rivets');
  await bankTab(p,'overview');
  const evidence=JSON.parse(await download(p,'#bank-package'));
  assert.equal(evidence.entries.length,1);
  assert.deepEqual(Buffer.from(Object.values(evidence.documents)[0],'base64'),readFileSync('assets/dacha-craft-logo.jpg'));
  await nav(p,'settings');
  await p.click('#data-backup summary');
  const buffer=Buffer.from(await download(p,'#export-backup'));
  const target=await p.context().browser().newPage();
  try{
    target.setDefaultTimeout(8000);
    await target.goto(p.url());
    await target.click('#data-backup summary');
    await target.setInputFiles('#recover-file',{name:'books.json',mimeType:'application/json',buffer});
    await Promise.all([target.waitForEvent('load'),target.click('#apply-quote-review')]);
    await nav(target,'bookkeeping');
    await bankTab(target,'close');
    await contains(target,'#bank-periods','Balanced');
    await bankTab(target,'overview');
    assert.deepEqual(JSON.parse(await download(target,'#bank-package')),evidence);
  }finally{await target.close()}
});

scenario('EXTRA','Deduct complimentary recipe stock, then record job actuals and standalone waste.',async p=>{
  await nav(p,'materials');
  await p.click('#material-import-panel summary');
  await p.setInputFiles('#material-import-files',{name:'rings.csv',mimeType:'text/csv',buffer:Buffer.from('name,type,unit,purchase_cost,purchase,stock\nRing,hardware,pieces,25,25,20')});
  await p.click('#save-material-import');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1'))?.materials.length);
  await nav(p,'quote');
  await p.selectOption('#pick-material',{index:1});
  await p.click('#add-material');
  await p.fill('#product','Keychain');
  await p.fill('#price','45');
  await expose(p,'#save-product-recipe');
  await p.click('#save-product-recipe');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1'))?.products.length);
  await p.fill('#product','Wallet');
  await p.click('#finalize-quote');
  await action(p,'#saved-quotes','Mark accepted');
  await action(p,'#saved-quotes','Add unquoted production');
  const original=(await state(p)).quotes[0].input;
  await p.selectOption('#extra-source',{index:1});
  await p.fill('#extra-count','2');
  await contains(p,'#extra-preview','2.00');
  await p.click('#extra-save');
  await p.waitForSelector('#extra-dialog',{state:'hidden'});
  assert.equal((await state(p)).materials[0].stock,'18');
  for(const name of ['Mark completed','Record actuals'])await action(p,'#saved-quotes',name);
  await contains(p,'#extra-job-history','Keychain');
  await p.check('#quote-usage-form [name=deduct-stock]');
  await p.click('#save-job-actuals');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1')).quotes[0].actualJob);
  assert.equal((await state(p)).materials[0].stock,'17');
  assert.deepEqual((await state(p)).quotes[0].input,original);
  await p.reload();
  await nav(p,'materials');
  await p.click('#extra-open');
  await p.selectOption('#extra-reason','Material waste');
  await p.selectOption('#extra-source',{index:2});
  await p.fill('#extra-lines input','0.5');
  await p.click('#extra-save');
  await p.waitForSelector('#extra-dialog',{state:'hidden'});
  assert.equal((await state(p)).materials[0].stock,'16.5');
  assert.equal((await state(p)).unquoted[0].cost,50);
  await expose(p,'#extra-history');
  const waste=p.locator('#extra-history details').filter({hasText:'Material waste'});
  await waste.locator('summary').click();
  await waste.getByRole('button',{name:'Edit production'}).click();
  await p.click('#extra-lines button:text("Remove line")');
  await p.click('#extra-lines button:text("Add material")');
  assert.ok(await p.isDisabled('#extra-save'));
  await p.selectOption('#extra-lines select',{index:1});
  await p.fill('#extra-lines input','0.5');
  await contains(p,'#extra-preview','Stock unchanged');
  await p.click('#extra-save');
  await p.waitForSelector('#extra-dialog',{state:'hidden'});
  await waste.locator('summary').click();
  await waste.getByRole('button',{name:'Undo production'}).click();
  await contains(p,'#undo-run-preview','16.5 → 17');
  await p.click('#undo-run-cancel');
  assert.equal((await state(p)).materials[0].stock,'16.5');
  await waste.getByRole('button',{name:'Undo production'}).click();
  await p.click('#undo-run-save');
  await p.waitForSelector('#undo-run',{state:'hidden'});
  assert.equal((await state(p)).materials[0].stock,'17');
  await nav(p,'quotes');
  await action(p,'#saved-quotes','View job costs');
  await p.click('#extra-job-history summary');
  await p.click('#extra-job-history button:text("Edit production")');
  await p.fill('#extra-count','4');
  await contains(p,'#extra-preview','4.00');
  await p.click('#extra-cancel');
  assert.equal((await state(p)).materials[0].stock,'17');
  await p.click('#extra-job-history button:text("Edit production")');
  await p.fill('#extra-count','3');
  await contains(p,'#extra-preview','17 → 16');
  await p.click('#extra-save');
  await contains(p,'#extra-job-history','3.00');
  assert.equal((await state(p)).materials[0].stock,'16');
  assert.equal((await state(p)).quotes[0].unquoted.length,1);
  await p.click('#extra-job-history summary');
  await p.click('#extra-job-history button:text("Undo production")');
  await contains(p,'#undo-run-preview','3.00');
  await p.click('#undo-run-save');
  await contains(p,'#extra-job-history','Undone');
  assert.equal((await state(p)).materials[0].stock,'19');
  assert.deepEqual((await state(p)).quotes[0].input,original);
  await p.reload();
  await nav(p,'materials');
  await expose(p,'#extra-history');
  assert.equal(await p.locator('#extra-history summary').filter({hasText:'Undone'}).count(),2);
  assert.equal(await p.locator('#extra-history button').count(),0);
});

scenario('SLOTS','Split leather on a quote, substitute at completion and undo a mixed standalone run.',async p=>{
  await nav(p,'materials');
  await p.click('#material-import-panel summary');
  await p.setInputFiles('#material-import-files',{name:'leathers.csv',mimeType:'text/csv',buffer:Buffer.from('name,type,unit,purchase_cost,purchase,stock,weight\nRed,leather,sq ft,30,3,8,3\nOlive,leather,sq ft,60,3,8,3.5\nHeavy,leather,sq ft,30,3,8,8')});
  await p.click('#save-material-import');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1'))?.materials.length===3);
  const stock=async()=>Object.fromEntries((await state(p)).materials.map(m=>[m.name,m.stock]));
  const id=name=>materials.find(m=>m.name===name).id;
  const {materials}=await state(p);
  await nav(p,'quote');
  await p.selectOption('#pick-material',id('Red'));
  await p.click('#add-material');
  await p.fill('#product','Keychain');
  await p.fill('#quantity','5');
  await p.fill('#price','25');
  await p.fill('#recipe [data-field=usage]','0.1');
  await p.check('#recipe .slot-toggle input');
  await p.fill('#recipe .material-choices input[max="16"] >> nth=0','3');
  await p.fill('#recipe .material-choices input[max="16"] >> nth=1','4');
  assert.equal(await p.locator('#recipe .material-picker option').count(),2);
  await expose(p,'#save-product-recipe');
  await p.click('#save-product-recipe');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1')).products.length);
  await p.click('#recipe .material-picker button');
  await p.fill('#recipe .slot-split input','2');
  await contains(p,'#recipe output','7.00');
  await p.setViewportSize({width:375,height:820});
  assert.ok(await p.locator('#recipe .material-picker').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await p.setViewportSize({width:1280,height:900});
  await p.click('#finalize-quote');
  await action(p,'#saved-quotes','Mark accepted');
  await action(p,'#saved-quotes','Check materials');
  await contains(p,'#quote-materials-list','Olive');
  await p.keyboard.press('Escape');
  await action(p,'#saved-quotes','Mark completed');
  await action(p,'#saved-quotes','Record actuals');
  await p.click('#actual-selections .slot-split button');
  await p.selectOption('#actual-selections select',id('Olive'));
  await p.check('#quote-usage-form [name=deduct-stock]');
  await p.click('#save-job-actuals');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1')).quotes[0].actualJob);
  assert.deepEqual(await stock(),{Red:'8',Olive:'7.5',Heavy:'8'});
  assert.equal((await state(p)).quotes[0].input.recipe[0].mix[0].quantity,2);
  await p.reload();
  await action(p,'#saved-quotes','View job costs');
  assert.equal(await p.inputValue('#actual-selections select'),id('Olive'));
  assert.ok(await p.isDisabled('#actual-selections select'));
  await p.click('#cancel-quote-usage');
  await nav(p,'materials');
  await p.click('#extra-open');
  await p.selectOption('#extra-source',{index:1});
  await p.fill('#extra-count','5');
  await p.click('#extra-selections .material-picker button');
  await p.fill('#extra-selections .slot-split input','2');
  await contains(p,'#extra-preview','7.00');
  await p.click('#extra-save');
  await p.waitForSelector('#extra-dialog',{state:'hidden'});
  assert.deepEqual(await stock(),{Red:'7.7',Olive:'7.3',Heavy:'8'});
  await expose(p,'#extra-history');
  await p.click('#extra-history summary');
  await p.click('#extra-history button:text("Edit production")');
  await p.selectOption('#extra-lines select >> nth=0',id('Olive'));
  await contains(p,'#extra-preview','10.00');
  await p.fill('#extra-lines input >> nth=0','99');
  assert.ok(await p.isDisabled('#extra-save'));
  await p.fill('#extra-lines input >> nth=0','0.3');
  await p.click('#extra-save');
  await p.waitForSelector('#extra-dialog',{state:'hidden'});
  assert.deepEqual(await stock(),{Red:'8',Olive:'7',Heavy:'8'});
  await p.reload();
  await expose(p,'#extra-history');
  await p.click('#extra-history summary');
  await p.click('#extra-history button:text("Undo production")');
  await p.click('#undo-run-save');
  await p.waitForSelector('#undo-run',{state:'hidden'});
  assert.deepEqual(await stock(),{Red:'8',Olive:'7.5',Heavy:'8'});
});

scenario('PRICECHECK','Show automatic price status, preserve saved rates and review updates and missing links.',async p=>{
  await nav(p,'quote');
  assert.ok(await p.isDisabled('#refresh-rates'));
  await p.click('#add-row');
  assert.ok(await p.isDisabled('#refresh-rates'));
  await p.click('#recipe .remove');
  await material(p);
  await nav(p,'quote');
  await p.fill('#product','Keychain');
  await p.fill('#price','60');
  await p.selectOption('#pick-material',{index:1});
  await p.click('#add-material');
  await contains(p,'#price-status','All rates are up to date');
  await p.click('#refresh-rates');
  assert.ok(await p.isHidden('#apply-quote-review'));
  await p.click('#quote-review-dialog [value=cancel]');
  await p.click('#save-product-recipe');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1')).products.length);
  await nav(p,'materials');
  await action(p,'#materials','Edit material');
  await fill(p,'material-form',{cost:54});
  await p.click('#material-submit');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1')).materials[0].cost===5400);
  await nav(p,'quote');
  await contains(p,'#price-status','1 price change available');
  await p.selectOption('#pick-product',{index:1});
  await p.click('#start-product-quote');
  await contains(p,'#price-status','1 price change available');
  const cost=async()=>Number(await p.inputValue('#recipe [data-field=rateCost]'));
  assert.equal(await cost(),42);
  await p.click('#refresh-rates');
  await contains(p,'#quote-review-content','54.00');
  await p.click('#quote-review-dialog [value=cancel]');
  assert.equal(await cost(),42);
  await p.click('#refresh-rates');
  await p.click('#apply-quote-review');
  await contains(p,'#price-status','All rates are up to date');
  assert.equal(await cost(),54);
  assert.equal((await state(p)).products[0].input.recipe[0].rate.cents,4200);
  assert.equal(+await p.inputValue('#price'),60);
  await nav(p,'materials');
  await action(p,'#materials','Delete material');
  await p.click('#confirm-delete-material');
  await p.waitForFunction(()=>!JSON.parse(localStorage.getItem('dacha-craft-workspace-v1')).materials.length);
  await nav(p,'quote');
  await contains(p,'#price-status','1 material missing from library');
  await p.click('#refresh-rates');
  await contains(p,'#quote-review-content','Red hide');
  assert.ok(await p.isHidden('#apply-quote-review'));
  await p.click('#quote-review-dialog [value=cancel]');
  await p.click('#recipe .remove');
  assert.ok(await p.isDisabled('#refresh-rates'));
  assert.ok(await p.isHidden('#price-status'));
},375);

scenario('BOOKALIGN','Keep bookkeeping actions aligned for short and wrapping product names.',async p=>{
  for(const name of ['Tag','Destination Canada luggage tags with personalization and matching keychains for the traveling team']){
    await nav(p,'quote');
    await p.click('#new-quote');
    await p.fill('#product',name);
    await p.fill('#price','100');
    await p.click('#finalize-quote');
    for(const label of ['Mark accepted','Mark completed'])await action(p,'#saved-quotes',label);
    await p.waitForFunction(name=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1')).quotes.some(q=>q.input.product===name&&q.completedAt),name);
  }
  for(const [path,selector] of [['dashboard','#today-list [data-task=review]'],['bookkeeping','#book-rows .record']]){
    await nav(p,path);
    for(const width of [1104,860,375]){
      await p.setViewportSize({width,height:900});
      const rows=await p.locator(selector).filter({hasText:'Check unpaid job'}).evaluateAll(rows=>rows.map(row=>{
        const details=row.querySelector('.record-identity').getBoundingClientRect();
        const buttons=[...row.querySelector('.actions').children].map(b=>b.getBoundingClientRect());
        return {positions:buttons.map(b=>[b.x,b.y-buttons[0].y]),top:buttons[0].y-details.y,
          stacked:buttons[0].y>=details.bottom,inside:buttons.every(b=>b.left>=0&&b.right<=innerWidth)};
      }));
      assert.equal(rows.length,2,path);
      assert.deepEqual(rows[0].positions,rows[1].positions);
      assert.ok(rows.every(r=>r.inside&&(width>840?r.top===0:r.stacked)));
    }
  }
});

async function supplierDocument(p,order,total='20.00',paid=true,confirmation=false){
  const tab=await p.context().newPage();
  try{
    const lines=confirmation?['BuckleGuy order ID is '+order,'Tue, Dec 1, 2026','Order Details:','Brass rivets 25 pack','Quantity: 2 $20.00']:
      ['BuckleGuy Invoice for Order: #'+order,'Order Date: 12/01/2026','Order Items','2 BX1 Brass Rivets 25 pack $10.00 $20.00'];
    lines.push('Subtotal $20.00',(paid?'Total paid $':'Total $')+total);
    await tab.setContent('<pre>'+lines.join('\n')+'</pre>');
    return {name:order+(confirmation?'-order':'-invoice')+'.pdf',mimeType:'application/pdf',buffer:await tab.pdf()};
  }finally{await tab.close()}
}
scenario('RECEIPTS','Review paid and unpaid supplier documents before committing purchases.',async p=>{
  await nav(p,'materials');
  await p.click('#material-import-panel summary');
  const batch=await Promise.all([supplierDocument(p,'BG100','20.00',true,true),supplierDocument(p,'BG200'),supplierDocument(p,'BG300','20.00',false)]);
  const upload=files=>p.setInputFiles('#material-import-files',files);
  await upload(batch);
  await contains(p,'#receipt-rows','BG300');
  assert.equal((await state(p))?.transactions.length??0,0);
  await p.click('#cancel-receipts');
  assert.equal((await state(p))?.transactions.length??0,0);
  assert.equal(await p.evaluate(async()=> (await indexedDB.databases()).some(db=>db.name==='dacha-documents')),false);
  await upload(batch);
  await contains(p,'#receipt-rows','BG300');
  const cards=p.locator('.receipt-card');
  assert.equal(await cards.count(),3);
  assert.ok(await p.locator('#receipt-review').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  assert.equal(await cards.nth(1).locator('[data-paid]').inputValue(),'2026-12-01');
  assert.equal(await cards.last().locator('[data-paid]').inputValue(),'');
  await cards.nth(1).locator('[data-account]').fill('Cash');
  await cards.nth(1).locator('[data-paid]').fill('2026-12-03');
  await p.fill('#material-import-account','Card');
  await contains(p,'#receipt-feedback','1 needs review');
  await p.evaluate(()=>{const b=document.querySelector('#confirm-receipts');b.click();b.click()});
  await contains(p,'#receipt-result','Saved 3');
  const saved=await state(p);
  assert.equal(saved.materials.length,0);
  assert.deepEqual(saved.transactions.map(t=>[t.account,t.paid,t.review]),[['Card','2026-12-01',false],['Cash','2026-12-03',false],['','',true]]);
  await upload([batch[0],await supplierDocument(p,'BG100','21.00',false)]);
  await contains(p,'#receipt-rows','conflicting');
  await p.click('#confirm-receipts');
  await contains(p,'#receipt-result','Saved 1');
  const current=(await state(p)).transactions;
  assert.equal(current.length,3);
  const first=current.find(t=>t.order==='BG100');
  assert.equal(first.files.length,2);
  assert.equal(first.cents,2000);
  assert.ok(first.pendingEvidence);
  await upload(batch[0]);
  await contains(p,'#receipt-feedback','already recorded');
  assert.ok(await p.isDisabled('#confirm-receipts'));
},375);

scenario('POSTING','Open the current material purchase and download an older supplier document.',async p=>{
  await nav(p,'materials');
  await p.click('#material-import-panel summary');
  const original=await supplierDocument(p,'OLD');
  const latest=await supplierDocument(p,'NEW','20.00',false);
  for(const file of [original,latest]){
    await p.setInputFiles('#material-import-files',file);
    await p.waitForSelector('#receipt-rows article');
    await p.fill('#material-import-account','Card');
    await p.click('#confirm-receipts');
    await p.waitForSelector('#receipt-review',{state:'hidden'});
    if(file===latest)await p.selectOption('#material-import-list select',(await state(p)).materials[0].id);
    await p.click('#save-material-import');
    await p.waitForSelector('#material-import-list button',{state:'hidden'});
    await contains(p,'.material-posting',file===original?'Purchase recorded':'Needs review');
  }
  assert.equal((await state(p)).materials.length,1);
  await p.reload();
  await contains(p,'.material-posting','NEW');
  await p.click('.material-posting button');
  assert.equal(await p.inputValue('#book-form [name=order]'),'NEW');
  assert.deepEqual(await download(p,'#book-source button',null),latest.buffer);
  await p.click('#book-cancel');
  await nav(p,'materials');
  const prior=p.locator('#materials details').filter({hasText:'Order history'});
  await prior.locator('summary').click();
  await prior.locator('p').filter({hasText:'OLD'}).locator('button').click();
  assert.equal(await p.inputValue('#book-form [name=order]'),'OLD');
  assert.deepEqual(await download(p,'#book-source button',null),original.buffer);
  await p.click('#book-cancel');
  await nav(p,'settings');
  await p.click('#data-backup summary');
  const buffer=await download(p,'#export-backup',null);
  const other=await p.context().browser().newPage();
  try{
    await other.goto(p.url());
    await other.click('#data-backup summary');
    await other.setInputFiles('#recover-file',{name:'orders.json',mimeType:'application/json',buffer});
    await Promise.all([other.waitForEvent('load'),other.click('#apply-quote-review')]);
    await nav(other,'materials');
    await contains(other,'.material-posting','NEW');
    await other.click('.material-posting button');
    assert.deepEqual(await download(other,'#book-source button',null),latest.buffer);
  }finally{await other.close()}
},375);

scenario('MANUALCOST','Save an expense directly from the library and reopen it without duplication.',async p=>{
  await material(p);
  await p.fill('#material-search','Red');
  await p.click('.material-posting button');
  await p.keyboard.press('Escape');
  await p.waitForFunction(()=>document.activeElement.matches('.material-posting button'));
  await contains(p,'.material-posting','No expense recorded');
  await p.click('.material-posting button');
  assert.equal(+await p.inputValue('#book-form [name=cents]'),42);
  await fill(p,'book-form',{account:'Card'});
  await p.click('#book-form button.primary');
  await p.waitForSelector('#book-dialog',{state:'hidden'});
  await p.waitForFunction(()=>document.activeElement.matches('.material-posting button'));
  assert.equal(await p.inputValue('#material-search'),'Red');
  await contains(p,'.material-posting','Purchase recorded');
  await p.click('.material-posting button');
  await fill(p,'book-form',{cents:43});
  await p.click('#book-form button.primary');
  await p.waitForSelector('#book-dialog',{state:'hidden'});
  assert.deepEqual((await state(p)).transactions.map(t=>t.cents),[4300]);
  await nav(p,'bookkeeping');
  await p.click('#missing');
  await action(p,'#book-rows','Details');
  await p.setInputFiles('#book-form [name=files]','assets/dacha-craft-logo.jpg');
  await p.click('#book-form button.primary');
  await p.waitForSelector('#book-dialog',{state:'hidden'});
  assert.equal(await p.locator('#book-rows button').count(),0);
});

scenario('RECEIPTCONFLICT','Retain receipt inputs after a failed save and recheck a duplicate posted from another tab.',async p=>{
  const other=await p.context().newPage();
  try{
    await other.goto('/');
    const file=await supplierDocument(p,'BG409');
    for(const tab of [p,other]){
      await nav(tab,'materials');
      await tab.click('#material-import-panel summary');
      await tab.setInputFiles('#material-import-files',file);
      await tab.waitForSelector('#receipt-rows article');
      await tab.fill('#material-import-account','Bank');
    }
    await p.evaluate(()=>{
      const set=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(k==='dacha-craft-workspace-v1'){
          Storage.prototype.setItem=set;
          throw new DOMException('Full','QuotaExceededError');
        }
        return set.call(this,k,v);
      };
    });
    await p.click('#confirm-receipts');
    await contains(p,'#receipt-feedback','storage is full');
    assert.equal((await state(p))?.transactions.length??0,0);
    assert.equal(await p.inputValue('#material-import-account'),'Bank');
    await other.click('#confirm-receipts');
    await contains(other,'#receipt-result','Saved 1');
    await p.click('#confirm-receipts');
    await contains(p,'#receipt-feedback','already recorded');
    assert.ok(await p.isDisabled('#confirm-receipts'));
    assert.equal((await state(p)).transactions.length,1);
  }finally{await other.close()}
});

scenario('QUEUE','Advance through filtered purchases after a valid save only.',async p=>{
  await nav(p,'materials');
  await p.click('#material-import-panel summary');
  await p.setInputFiles('#material-import-files',await Promise.all(['BG600','BG700'].map(n=>supplierDocument(p,n,'20.00',false))));
  await contains(p,'#receipt-rows','BG700');
  await p.click('#confirm-receipts');
  await contains(p,'#receipt-result','Saved 2');
  await nav(p,'bookkeeping');
  await p.click('#book-review-count');
  await p.locator('#book-rows button').first().click();
  const order='#book-form [name=order]',first=await p.inputValue(order);
  await p.click('#book-next');
  assert.equal(await p.inputValue(order),first);
  await fill(p,'book-form',{paid:'2026-12-02',account:'Card'});
  await p.evaluate(()=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key==='dacha-craft-workspace-v1'){
        Storage.prototype.setItem=original;
        throw new DOMException('Full','QuotaExceededError');
      }
      return original.call(this,key,value);
    };
  });
  await p.click('#book-next');
  await p.waitForFunction(()=>!!document.getElementById('book-error').textContent);
  assert.equal(await p.inputValue(order),first);
  assert.equal(await p.inputValue('#book-form [name=account]'),'Card');
  for(let i=0;i<2;i++){
    await fill(p,'book-form',{paid:'2026-12-02',account:'Card'});
    await p.click('#book-next');
    if(!i)await p.waitForFunction(v=>document.querySelector('#book-form [name=order]').value!==v,first);
  }
  await contains(p,'#book-feedback','All filtered transactions reviewed');
},375);

scenario('GUIDE','Reach local help by keyboard without losing edits.',async p=>{
  for(const width of [1280,375]){
    await p.setViewportSize({width,height:900});
    for(const page of ['dashboard','materials']){
      await nav(p,page);
      const link=p.locator('.guide-link:visible').first();
      const box=await link.boundingBox();
      const title=await p.locator('h1:visible').first().boundingBox();
      assert.ok(Math.abs(box.x-title.x-title.width-12)<1 && box.x+box.width<=width);
      assert.ok(Math.abs(box.y+box.height/2-title.y-title.height/2)<1);
    }
  }
  const check=async selector=>{
    const link=p.locator(selector+' .guide-link').first();
    const url=p.url();
    const popup=p.waitForEvent('popup');
    await link.press('Enter');
    const guide=await popup;
    try{
      await guide.waitForSelector((await link.getAttribute('href')).slice(10),{timeout:5000});
      const targets=await p.locator('.guide-link').evaluateAll(links=>links.map(a=>a.hash.slice(1)));
      assert.equal(targets.length,16);
      assert.deepEqual(await guide.evaluate(ids=>ids.filter(id=>!document.getElementById(id)),targets),[]);
      assert.equal(p.url(),url);
    }finally{await guide.close()}
  };
  await nav(p,'quote');
  await p.fill('#product','Unsaved');
  await check('#quote-view');
  assert.equal(await p.inputValue('#product'),'Unsaved');
  await saveOrder(p);
  await p.click('#saved-quotes a.saved-quote-title');
  await p.waitForURL('**/quotes/*');
  await check('#saved-view');
  await p.goto('/plan/calendar');
  await check('#calendar-panel');
  await nav(p,'bookkeeping');
  await p.click('#book-add');
  await p.fill('#book-form [name=vendor]','Unsaved');
  await check('#book-form');
  assert.equal(await p.inputValue('#book-form [name=vendor]'),'Unsaved');
},375);

scenario('ITEMPHOTOS','Check card placement and separate finished thumbnails by product and document.',async p=>{
  const file='assets/dacha-craft-logo.jpg';
  await expose(p,'#load-sample');
  await p.click('#load-sample');
  await expose(p,'#quote-email');
  await p.fill('#quote-email','customer.name27@example.com');
  await p.setInputFiles('#quote-photo-file',file);
  await p.waitForFunction(()=>!document.querySelector('#quote-photo-preview').hidden);
  await p.click('#preview-customer-quote');
  await p.waitForSelector('#customer-product-image');
  for(const media of ['screen','print']){
    await p.emulateMedia({media});
    const image=await p.locator('#customer-product-image').boundingBox();
    const cell=await p.locator('#customer-quote-items td').first().boundingBox();
    assert.ok(image.x+image.width<=cell.x);
    assert.ok(await p.locator('.document-email dd').evaluate(d=>{const r=document.createRange();r.selectNodeContents(d);return r.getClientRects().length===1}));
  }
  await p.emulateMedia({media:'screen'});
  await p.click('#back-from-customer');
  await expose(p,'#save-product-recipe');
  await p.click('#save-product-recipe');
  await p.waitForFunction(()=>document.querySelector('#pick-product').options.length>1);
  await p.selectOption('#pick-product',{index:1});
  await p.click('#add-order-item');
  await p.fill('#order-extras [data-item=product]','Extra tag');
  await p.click('#preview-customer-quote');
  await checkCustomerPdf(p,'Extra tag');
  const thumbs=p.locator('#customer-quote-items .item-photo');
  assert.ok(await p.isVisible('.customer-logo'));
  assert.ok(await p.isHidden('.customer-masthead .brand-name'));
  assert.equal(await thumbs.count(),2);
  await p.click('#back-from-customer');
  await p.click('#finalize-quote');
  await action(p,'#saved-quotes','Mark accepted');
  const openRequest=async()=>{
    await action(p,'#saved-quotes','Preview payment request');
    await p.click('#preview-payment-request');
    await p.waitForSelector('#photo-item');
  };
  await openRequest();
  assert.equal(await thumbs.count(),0);
  await p.selectOption('#photo-item','1');
  await p.setInputFiles('#receipt-photo-file',file);
  await thumbs.first().waitFor();
  await p.selectOption('#photo-size','175');
  await contains(p,'#receipt-photo-status','Photo size saved');
  await p.click('#back-from-customer');
  await openRequest();
  assert.equal(await p.inputValue('#photo-size'),'175');
  assert.equal(await thumbs.first().getAttribute('alt'),'Extra tag');
  await p.click('#back-from-customer');
  await action(p,'#saved-quotes','Record payment');
  await p.click('#use-full-payment-balance');
  await p.locator('#quote-payment-form button').last().click();
  await action(p,'#saved-quotes','View receipts');
  assert.equal(await thumbs.count(),0);
  assert.equal(await p.inputValue('#photo-size'),'100');
  assert.ok(await p.isHidden('#photo-size-label'));
  for(const idx of ['0','1']){
    await p.selectOption('#photo-item',idx);
    await p.setInputFiles('#receipt-photo-file',file);
    await thumbs.nth(Number(idx)).waitFor();
  }
  await p.reload();
  await nav(p,'quotes');
  await action(p,'#saved-quotes','View receipts');
  assert.equal(await thumbs.count(),2);
  assert.match(await download(p,'#email-receipt-pdf'),/application\/pdf/);
  await p.setViewportSize({width:375,height:900});
  assert.ok(await p.locator('.document-products').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
});

scenario('COLLECTIONS','Track deposits, reminders and final collections separately from job stage.',async p=>{
  await nav(p,'settings');
  await p.selectOption('#business-form [name=paymentDays]','7');
  await p.click('#business-save');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dacha-craft-workspace-v1'))?.business?.paymentDays===7);
  await saveOrder(p);
  const job=label=>action(p,'#saved-quotes',label);
  const back=()=>p.click('#back-from-customer');
  const pay=async amount=>{
    await job('Record payment');
    await fill(p,'quote-payment-form',{amount,method:'Cash'});
    await p.locator('#quote-payment-form').evaluate(f=>f.requestSubmit());
    await p.waitForSelector('#quote-payment-dialog',{state:'hidden'});
  };
  const mark=async()=>{
    await p.click('#mark-request-sent');
    await contains(p,'#collection-status','recorded as sent');
    assert.ok(await p.isDisabled('#mark-request-sent'));
  };
  await job('Mark accepted');
  await contains(p,'#saved-quotes','Request not sent');
  await job('Preview payment request');
  await p.selectOption('#payment-request-form [name=kind]','percent');
  await fill(p,'payment-request-form',{percent:50});
  await p.click('#preview-payment-request');
  const today=await p.inputValue('#collection-form [name=sent]');
  const day=n=>new Date(Date.parse(today)+n*86400000).toISOString().slice(0,10);
  assert.equal(await p.inputValue('#collection-form [name=due]'),day(7));
  await fill(p,'collection-form',{recipient:'buyer@example.test',sent:day(-8)});
  await contains(p,'#customer-quote-meta','buyer@example.test');
  assert.equal(await p.inputValue('#collection-form [name=due]'),day(-1));
  await checkCustomerPdf(p,'Payment due');
  assert.ok(!(await state(p)).quotes[0].requests);
  assert.ok(await p.locator('#collection-form').evaluate(f=>f.scrollWidth<=f.clientWidth+1));
  await mark();
  await back();
  await pay(20);
  await contains(p,'#saved-quotes','Deposit requested');
  await contains(p,'#saved-quotes','$30.00');
  await nav(p,'dashboard');
  await contains(p,'#dashboard-tasks','$30.00 overdue');
  await p.click('#dashboard-tasks [data-filter=followup]');
  await contains(p,'#today-list','Deposit overdue');
  await action(p,'#today-list','Send reminder');
  await contains(p,'#customer-quote-totals','$30.00');
  assert.ok(decodeURIComponent(await p.getAttribute('#email-receipt','href')).includes('payment reminder'));
  await mark();
  await back();
  await nav(p,'quotes');
  await job('Send reminder');
  assert.ok(await p.isDisabled('#mark-request-sent'));
  await back();
  await pay(30);
  await contains(p,'#saved-quotes','Deposit received');
  await job('Mark completed');
  await job('Preview payment request');
  await mark();
  await back();
  await p.reload();
  await nav(p,'quotes');
  await job('Preview payment request');
  assert.ok(await p.isDisabled('#mark-request-sent'));
  await back();
  await pay(50);
  await contains(p,'#saved-quotes','Paid in full');
  await p.click('.request-history summary');
  await contains(p,'.request-history','buyer@example.test');
  const log=(await state(p)).quotes[0].requests;
  assert.deepEqual(log.map(e=>[e.type,e.amount,e.due]),[['Deposit',5000,day(-1)],['Deposit',3000,day(-1)],['Balance',5000,day(7)]]);
  await p.selectOption('#saved-quote-payment','requested');
  await contains(p,'#saved-quotes','No matching');
},375);

scenario('ACTIONCENTER','Use dashboard priorities and return to a filtered action center.',async p=>{
  await material(p);
  await saveOrder(p);
  await action(p,'#saved-quotes','Mark accepted');
  await nav(p,'dashboard');
  const cards=p.locator('#dashboard-tasks button');
  assert.equal(await cards.count(),10);
  assert.equal(await p.locator('#today-list [data-task=inventory]').count(),1);
  for(const width of [1280,375]){
    await p.setViewportSize({width,height:900});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    for(const card of await cards.all()){
      const count=Number(await card.locator('.task-count').textContent());
      await card.click();
      assert.equal(await card.getAttribute('aria-pressed'),'true');
      assert.equal(await p.locator('#today-list .record').count(),count);
    }
    await p.click('#all-tasks');
  }
  await p.click('#dashboard-tasks [data-filter=low]');
  await p.click('#today-list summary');
  assert.ok(await p.isHidden('#today-list .record'));
  await p.click('#today-list summary');
  await action(p,'#today-list','Record stock');
  await p.click('#cancel-stock');
  await p.click('#dashboard-tasks [data-filter=unsent]');
  await action(p,'#today-list','Preview payment request');
  await p.click('#preview-payment-request');
  await p.click('#back-from-customer');
  assert.equal(await p.inputValue('#today-filter'),'unsent');
  assert.equal(new URL(p.url()).pathname,'/dashboard');
  await p.click('#all-tasks');
  assert.equal(await p.inputValue('#today-filter'),'');
});

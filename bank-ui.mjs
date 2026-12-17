import * as bank from './banking.mjs';

export function setupBank({get,save,el,format,rows,filtered,bundle,cash,outstanding,currency,openEntry,download,csv,openJob,refresh}){
  const g=id=>document.getElementById(id);
  const current=()=>bank.banking(get());
  const account=id=>current().accounts.find(a=>a.id===id)?.label||'Unknown account';
  const message=text=>g('bank-status').textContent=text;
  let busy=false;
  const run=fn=>async event=>{
    event.preventDefault();
    if(busy)return;
    busy=true;
    message('');
    try{await fn(event)}
    catch(error){message(error.message)}
    finally{busy=false}
  };
  function button(label,fn){
    const control=el('button',label);
    control.type='button';
    control.onclick=run(fn);
    return control;
  }
  function listOptions(select,options,placeholder){
    const selected=select.value;
    select.replaceChildren(...(placeholder?[new Option(placeholder,'')]:[]),...options.map(([id,label])=>new Option(label,id)));
    if([...select.options].some(o=>o.value===selected))select.value=selected;
  }
  let tab='register';
  const unmatched=g('unmatched'),missing=g('missing');
  for(const [button,name] of [[unmatched,'inbox'],[missing,'register']]){
    button.onclick=()=>{
      button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));
      show(name);
    };
  }
  g('clear-books').onclick=()=>{
    unmatched.setAttribute('aria-pressed','false');
    missing.setAttribute('aria-pressed','false');
    g('book-filters').reset();
    show(tab);
  };
  function show(name){
    tab=name;
    if(name!=='inbox')unmatched.setAttribute('aria-pressed','false');
    if(name!=='register')missing.setAttribute('aria-pressed','false');
    for(const b of g('bank-tabs').children){
      const on=b.dataset.bank===name;
      b.setAttribute('aria-pressed',String(on));
      g('bank-'+b.dataset.bank).hidden=!on;
    }
    message('');
    refresh();
  }
  for(const b of g('bank-tabs').children)b.onclick=()=>show(b.dataset.bank);
  const source=g('bank-source'),file=g('bank-file'),preview=g('bank-preview');
  const clear=()=>{preview.replaceChildren();file.value=''};
  source.onchange=clear;
  const add=g('bank-add');
  add.onsubmit=run(async()=>{
    const data=bank.addAccount(get(),add.elements.label.value,add.elements.type.value);
    await save(data);
    clear();
    source.value=data.bank.accounts.at(-1).id;
    add.reset();
    message('Account added.');
  });
  file.onchange=run(async()=>{
    const selected=file.files[0],base=get(),target=source.value;
    clear();
    if(!selected)return;
    if(selected.size>3000000)throw Error('Choose a CSV under 3 MB.');
    const pending=await bank.previewCSV(base,target,selected.name,await selected.text());
    if(target!==source.value||get()!==base)throw Error('Choose the file again for the current account.');
    const counts=['new','review','duplicate','rejected'].map(k=>pending.result.filter(r=>r.status===k).length);
    preview.append(el('h3',selected.name+' · '+account(target)),el('p',counts[0]+' new · '+counts[1]+' possible overlaps · '+counts[2]+' duplicates · '+counts[3]+' rejected'));
    const details=el('div',null,'bank-scroll');
    for(const {row,line,status,error} of pending.result){
      details.append(el('p',[row,status,error||[line.posted,line.description,format(line.amount)].join(' · ')].join(' · ')));
    }
    preview.append(details);
    if(counts[0]+counts[1])preview.append(button('Import for review',async()=>{
      if(target!==source.value)throw Error('Preview the file again.');
      await save(bank.importCSV(get(),pending));
      clear();
      message('Activity imported. Open Inbox to review.');
    }));
    preview.append(button('Discard preview',clear));
  });
  const ruleForm=g('bank-rule');
  ruleForm.onsubmit=run(async()=>{
    const f=ruleForm.elements;
    await save(bank.setRule(get(),f.vendor.value,f.category.value,f.mixed.checked));
    ruleForm.reset();
    message('Rule saved.');
  });
  function renderRules(){
    g('bank-rule-list').replaceChildren(...current().rules.map(r=>{
      const group=el('div',null,'actions');
      group.append(el('span',r.vendor+' → '+(r.mixed?'Always review':r.category)),button('Remove rule',async()=>{
        const data=get(),b=bank.banking(data);
        await save({...data,bank:{...b,rules:b.rules.filter(other=>other.id!==r.id)}});
      }));
      return group;
    }));
  }
  function postForm(line,commit,base,hasCandidates){
    const panel=el('details');
    const vendorRule=bank.ruleFor(base,line);
    panel.append(el('summary','Create transaction'+(vendorRule?' · '+vendorRule.category:'')));
    const form=el('form',null,'book-fields');
    const field=(name,node)=>{
      const label=el('label',name);label.append(node);form.append(label);return node;
    };
    const type=field('Type',el('select'));
    for(const name of line.amount<0?['Expense','Purchase','Owner withdrawal']:['Supplier refund','Income','Owner contribution'])
      type.add(new Option(name));
    if(line.amount>0)type.value='Income';
    const category=field('Category',el('input'));
    category.value=vendorRule?.category||'';
    category.setAttribute('list','categories');
    const split=field('Optional split · one per line',el('textarea'));
    split.placeholder='Materials = 70\nEquipment = 30';
    if(vendorRule)panel.append(el('p','Suggested by rule · '+vendorRule.vendor+' → '+vendorRule.category));
    else if(bank.banking(base).rules.some(r=>line.description.toLowerCase().includes(r.vendor.toLowerCase())))
      panel.append(el('p','Mixed or overlapping rules. Choose a category manually.'));
    panel.append(el('p','Use Match record for existing purchases, deposits and refunds. Creating a transaction adds a separate entry.'));
    form.append(el('button','Post transaction'));
    form.onsubmit=run(async()=>{
      if(hasCandidates&&!confirm('Possible matches exist. Create a separate register entry anyway?'))return;
      await commit(bank.post(base,line.id,type.value,category.value,split.value));
    });
    panel.append(form);
    return panel;
  }
  const receipt=g('bank-receipt');
  receipt.onchange=run(async()=>{
    const file=receipt.files[0];
    receipt.value='';
    if(!file)return;
    if(!['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type)||file.size>20000000)
      throw Error('Choose a PDF, JPEG, PNG or WebP up to 20 MB.');
    let hints={};
    if(file.type==='application/pdf'){
      try{
        const {readPdfLines}=await import('./pdf-order-text.mjs');
        hints=bank.receiptHints(await readPdfLines(new Uint8Array(await file.arrayBuffer())));
      }catch{ /* The original remains available for manual entry. */ }
    }
    openEntry();
    const f=g('book-form').elements,files=new DataTransfer();
    files.items.add(file);
    f.files.files=files.files;
    f.vendor.value=hints.vendor||'';
    f.date.value=f.paid.value=hints.date||'';
    f.cents.value=hints.amount||'';
    g('book-source').append(el('p','Check the original receipt. Verify vendor, dates and total before confirming.'));
  });
  function showEvidence(){
    const box=g('bank-evidence');
    const needs=rows().filter(r=>r.id&&(!r.files.length&&['Expense','Purchase'].includes(r.kind)||r.review||r.pendingEvidence));
    box.replaceChildren();
    if(!needs.length)return;
    const panel=el('details');
    panel.append(el('summary',needs.length+' entries need review or a receipt'));
    for(const r of needs){
      const item=el('div',null,'actions');
      item.append(el('span',[r.vendor||r.kind,r.date,format(r.cents),r.review||r.pendingEvidence?'Check details':'Receipt missing'].join(' · ')),
        button('Review entry',()=>openEntry(r)));
      panel.append(item);
    }
    box.append(panel);
  }
  function evidence(id){
    unmatched.setAttribute('aria-pressed','false');
    show('inbox');
    const row=[...g('bank-inbox-list').children].find(node=>node.dataset.line===id);
    if(row){
      row.open=true;
      row.scrollIntoView({block:'center'});
      row.querySelector('summary')?.focus();
    }
  }
  function renderInbox(){
    showEvidence();
    const b=current(),base=get(),target=g('bank-inbox-list');
    target.replaceChildren();
    const options=bank.proposals(base);
    const grouped=rows();
    const repeats=new Map();
    const frequency=x=>JSON.stringify([x.account,x.description,x.amount]);
    for(const line of b.lines)if(!line.ignored)repeats.set(frequency(line),(repeats.get(frequency(line))||0)+1);
    const lines=unmatched.getAttribute('aria-pressed')==='true'?b.lines.filter(bank.isOpen):b.lines;
    const pending=lines.filter(l=>!l.link&&!l.ignored);
    const safe=[...options].filter(([key,[c]])=>c?.safe&&(!c.peer||key<c.peer));
    const commit=async update=>{
      if(get()!==base)throw Error('This review has changed. Reopen the inbox.');
      await save(update);
    };
    target.append(el('h3',pending.length+' pending · '+safe.length+' unique suggestions'));
    if(safe.length)target.append(button('Approve unique suggestions',async()=>{
      const details=safe.map(([key,[c]])=>b.lines.find(l=>l.id===key).description+' → '+c.evidence);
      if(confirm('Approve these links?\n'+details.join('\n')))await commit(bank.approve(base));
    }));
    for(const l of lines.slice().reverse()){
      const batch=b.imports.find(i=>i.id===l.batch);
      const card=el(l.link||l.ignored?'details':'article',null,'bank-card');
      card.dataset.line=l.id;
      const title=[l.posted,account(l.account),l.description,format(l.amount)].join(' · ');
      card.append(el(l.link||l.ignored?'summary':'strong',title));
      card.append(el('p',[batch.file,'row '+l.row,l.sourceId,l.reference,l.type,l.category,'transaction '+l.date].filter(Boolean).join(' · '),'hint'));
      const controls=el('div',null,'actions');
      if(l.possibleDuplicate||l.ignored){
        card.append(el('p',l.ignored?'Excluded duplicate':'Possible overlap · compare with earlier imports.'));
        controls.append(button('Keep as separate',()=>commit(bank.resolveOverlap(base,l.id,true))));
        if(!l.ignored)controls.append(button('Exclude duplicate',()=>commit(bank.resolveOverlap(base,l.id,false))));
      }else if(l.link){
        const r=grouped.find(r=>r.id===l.link.entry);
        card.append(el('p',r?[r.kind,r.product||r.vendor,r.category,r.order,r.paid].filter(Boolean).join(' · '):
          'Transfer · '+account(b.lines.find(x=>x.id===l.link.peer).account)));
        if(r)controls.append(button('View record',()=>openEntry(r)));
        if(r?.job)controls.append(button('Open job',()=>openJob(r.job)));
        controls.append(button('Undo match',()=>commit(bank.undo(base,l.id))));
      }else{
        const candidates=options.get(l.id)??[];
        card.append(el('p',candidates.length>1?'Multiple matches · choose one':candidates.length?'Review suggestion':'No match · check for an existing record or categorize.'));
        if(repeats.get(frequency(l))>1)
          card.append(el('p','Repeated charge or deposit · check for a recurring payment.','hint'));
        card.append(postForm(l,commit,base,candidates.length));
        for(const c of candidates){
          const area=el('div',null,'actions');
          area.append(el('span',(c.safe?'Unique · ':'')+c.evidence));
          if(c.entry)area.append(button('Review record',()=>openEntry(grouped.find(r=>r.id===c.entry))));
          if(!c.needsPayment)area.append(button(c.peer?'Pair transfer':'Match record',()=>commit(bank.match(base,l.id,c))));
          card.append(area);
        }
      }
      card.append(controls);
      const history=b.history.filter(h=>h.line===l.id);
      if(history.length)card.append(el('p',history.map(h=>h.at.slice(0,16).replace('T',' ')+' UTC · '+h.reason).join(' / '),'hint'));
      target.append(card);
    }
    if(!b.lines.length)target.append(el('p','Add an account and preview your Chase CSV to begin.'));
  }
  const period=g('bank-period'),f=period.elements;
  const today=new Date();
  const month=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0');
  f.from.value=month+'-01';
  f.to.value=month+'-'+new Date(today.getFullYear(),today.getMonth()+1,0).getDate();
  g('bank-month').value=month;
  function periodInput(){
    return {account:f.account.value,from:f.from.value,to:f.to.value,opening:bank.cents(f.opening.value),closing:bank.cents(f.closing.value)};
  }
  function statement(){
    const panel=g('bank-comparison');
    panel.replaceChildren();
    g('bank-finish').disabled=g('bank-statement').disabled=true;
    if(!f.account.value){panel.textContent='Add an account first.';return}
    if(!f.opening.value||!f.closing.value)return;
    try{
      const result=bank.reconcile(get(),periodInput());
      const {lines,pending,missing,unverified,activityGap,difference,ready}=result;
      panel.append(el('h3','Remaining difference · '+format(difference)),
        el('p','Statement vs imported activity · '+format(activityGap)),
        el('p',lines.length+' lines · '+pending.length+' unmatched · '+missing.length+' register entries missing from activity · '+unverified.length+' awaiting verification'));
      for(const r of [...missing,...unverified])panel.append(el('p',[r.paid,r.vendor||r.product||r.category,format(r.cents),missing.includes(r)?'Missing in statement':'Verify record'].join(' · ')));
      const records=new Map(rows().map(r=>[r.id,r]));
      for(const l of lines){
        const row=el('div',null,'bank-card');
        const r=l.link?.entry&&records.get(l.link.entry);
        row.append(el('span',[l.posted,l.description,format(l.amount),r?'Linked · '+(r.vendor||r.product||r.category):l.link?'Transfer':l.possibleDuplicate?'Possible overlap':'Unmatched'].join(' · ')));
        if(r)row.append(button('View record',()=>openEntry(r)));
        else if(!l.link)row.append(button('Review in inbox',()=>evidence(l.id)));
        panel.append(row);
      }
      g('bank-finish').disabled=!ready;
      g('bank-statement').disabled=false;
    }catch(e){panel.textContent=e.message}
  }
  period.oninput=statement;
  period.onsubmit=run(async()=>{
    await save(bank.savePeriod(get(),periodInput()));
    message('Reconciliation saved.');
  });
  g('bank-statement').onclick=run(()=>{
    const input=periodInput();
    const result=bank.reconcile(get(),input);
    download('statement.csv','text/csv',csv([['Account','Posted','Description','Amount','Linked entry','Transfer peer','Source file','Row'],
      ...result.lines.map(l=>[account(l.account),l.posted,l.description,l.amount/100,l.link?.entry,l.link?.peer,
        current().imports.find(i=>i.id===l.batch).file,l.row])]));
  });
  function periodHistory(){
    const box=g('bank-periods');
    box.replaceChildren();
    for(const r of current().periods.slice().reverse()){
      const label=[account(r.account),r.from,r.to,bank.periodCurrent(get(),r)?'Balanced':'Review changes'].join(' · ');
      box.append(button(label,()=>{
        for(const k of ['account','from','to','opening','closing'])f[k].value=['opening','closing'].includes(k)?r[k]/100:r[k];
        statement();
      }));
    }
  }
  function overview(){
    const box=g('bank-summary'),data=get(),b=current();
    const period=g('bank-month').value;
    const paid=rows().filter(r=>r.paid?.startsWith(period)&&!r.review);
    const sum=fn=>paid.reduce((n,r)=>n+fn(r),0);
    const category=new Map();
    for(const r of paid)if(['Expense','Purchase','Supplier refund'].includes(r.kind))
      for(const [name,value] of bank.categoryAmounts(r))category.set(name,(category.get(name)||0)-value);
    box.replaceChildren(el('h3','Payments received · '+format(sum(r=>r.kind==='Payment'?r.cents:0))),
      el('p','Net register cash · '+format(sum(cash))),
      el('p','Personally paid · '+format(sum(r=>r.personal?r.cents:0))),
      el('p','Outstanding customer balances · '+format(outstanding())),
      el('p','Unresolved bank lines · '+b.lines.filter(l=>!l.ignored&&!l.link&&l.posted.startsWith(period)).length),
      el('p','Entries awaiting review · '+rows().filter(r=>r.review||r.pendingEvidence).length),
      el('h3','Expenses by category including personal purchases'));
    for(const [name,value] of category)box.append(el('p',name+' · '+format(value)));
    if(!category.size)box.append(el('p','No expenses in this period.'));
  }
  g('bank-month').oninput=overview;
  g('bank-package').onclick=run(async()=>{
    const entries=filtered().filter(r=>r.id);
    const {documents}=await bundle({transactions:entries,quotes:[]});
    const sources=current().imports.filter(b=>entries.some(r=>r.bankLine?.batch===b.id));
    download('bookkeeping-evidence.json','application/json',JSON.stringify({currency:currency(),entries,sources,documents},null,2));
    message(entries.length+' records exported with '+Object.keys(documents).length+' supporting files.');
  });
  function render(){
    unmatched.textContent='Unmatched activity ('+current().lines.filter(bank.isOpen).length+')';
    if(tab==='inbox')renderInbox();
    if(tab==='rules')renderRules();
    const data=current();
    const options=data.accounts.map(a=>[a.id,a.label+' · '+a.type]);
    listOptions(source,options);
    listOptions(f.account,options);
    if(tab==='close'){statement();periodHistory()}
    if(tab==='overview')overview();
    file.disabled=!source.value;
    g('bank-history').replaceChildren(...data.imports.slice().reverse().map(b=>el('p',[account(b.account),b.file,b.at.slice(0,10),b.count+' rows'].join(' · '))));
  }
  return {render,show,evidence,resume:()=>show(tab)};
}

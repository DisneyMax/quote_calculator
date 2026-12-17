import {paymentRows} from './books.mjs';

export function banking(data){
  return data.bank??{accounts:[],imports:[],lines:[],rules:[],history:[],periods:[]};
}
const id=()=>crypto.randomUUID();
const ensure=(ok,message)=>{if(!ok)throw Error(message)};
const clean=text=>text.trim().toLowerCase().replace(/\s+/g,' ');
export function addAccount(data,label,type){
  const bank=banking(data);
  label=label.trim();
  ensure(label&&label.length<=70&&['checking','card'].includes(type),'Enter a short, unique account nickname.');
  ensure(!bank.accounts.some(a=>clean(a.label)===clean(label)),'Account already exists.');
  return {...data,bank:{...bank,accounts:[...bank.accounts,{id:id(),label,type}]}};
}
export function cents(value){
  const raw=String(value).trim().replace(/^\((.*)\)$/,'-$1');
  ensure(/^[+-]?\$?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(raw),'Invalid amount.');
  const n=Math.round(Number(raw.replace(/[$,]/g,''))*100);
  ensure(Number.isSafeInteger(n),'Amount out of range.');
  return n;
}
function date(value){
  const match=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  const v=match?match[3]+'-'+match[1].padStart(2,'0')+'-'+match[2].padStart(2,'0'):value;
  ensure(/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,'Invalid date.');
  return v;
}
function rows(text){
  const result=[];
  let fields=[],value='',quoted=false,closed=false;
  for(let i=0;i<=text.length;i++){
    const ch=text[i]??'\n';
    if(quoted){
      if(ch!=='"')value+=ch;
      else if(text[i+1]==='"'){value+='"';i++}
      else{quoted=false;closed=true}
    }else if(ch===','||ch==='\n'){
      fields.push(value.trim());value='';closed=false;
      if(ch==='\n'){result.push(fields);fields=[]}
    }else if(ch==='"'&&!value&&!closed)quoted=true;
    else{
      ensure(!closed||/\s/.test(ch),'Malformed quoted field.');
      value+=ch;
    }
  }
  ensure(!quoted,'Unclosed CSV quotation.');
  return result;
}
const key=l=>JSON.stringify([l.posted,l.amount,clean(l.description)]);
export async function previewCSV(data,account,file,text){
  const bank=banking(data),source=bank.accounts.find(a=>a.id===account);
  ensure(source,'Choose an account first.');
  ensure(text.length<=3000000,'Choose a smaller statement export.');
  const normalized=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(normalized))),n=>n.toString(16).padStart(2,'0')).join('');
  const [header,...records]=rows(normalized);
  const names=header.map(clean);
  const card=source.type==='card';
  const posted=card?'post date':'posting date';
  ensure([posted,'description','amount',...(card?['transaction date']:[])].every(k=>names.includes(k))&&
    new Set(names.filter(Boolean)).size===names.filter(Boolean).length,'Expected Chase '+source.type+' CSV with '+posted+', description and amount.');
  const previous=bank.lines.filter(l=>l.account===account);
  const seen=new Map(previous.filter(l=>l.sourceId).map(l=>[l.sourceId,l]));
  const overlap=new Set(previous.map(key));
  const repeated=bank.imports.some(b=>b.account===account&&b.hash===hash);
  const batch={id:id(),file,hash,account,at:new Date().toISOString()};
  const result=[];
  records.forEach((fields,i)=>{
    if(!fields.some(Boolean))return;
    const row=i+2;
    const get=k=>fields[names.indexOf(k)]??'';
    try{
      ensure(!fields.slice(names.length).some(Boolean),'Unexpected extra columns.');
      const amount=cents(get('amount')),description=get('description');
      ensure(amount&&description,'Missing description or zero amount.');
      const sourceId=get('transaction id')||get('transactionid')||get('id');
      const line={id:id(),batch:batch.id,account,row,description,amount,sourceId,
        posted:date(get(posted)),date:date(get('transaction date')||get(posted)),
        type:get('type')||get('details'),reference:get('check or slip #')||get('reference'),category:get('category')};
      const prior=sourceId&&seen.get(sourceId);
      if(prior)ensure(key(prior)===key(line)&&prior.date===line.date,'Conflicting bank transaction ID. Check the original file.');
      const status=repeated||prior?'duplicate':overlap.has(key(line))&&(!sourceId||previous.some(l=>!l.sourceId&&key(l)===key(line)))?'review':'new';
      if(sourceId)seen.set(sourceId,line);
      result.push({row,status,line});
    }catch(e){result.push({row,status:'rejected',error:e.message})}
  });
  ensure(result.length&&result.length<=5000,'Choose a CSV containing 1 to 5,000 activity rows.');
  return {base:data,batch,result};
}
export function importCSV(data,preview){
  ensure(preview.base===data,'Workspace changed. Preview this file again.');
  const bank=banking(data);
  const lines=preview.result.filter(r=>['new','review'].includes(r.status)).map(r=>({...r.line,possibleDuplicate:r.status==='review'}));
  ensure(lines.length,'No additional rows to import.');
  return {...data,bank:{...bank,lines:[...bank.lines,...lines],imports:[...bank.imports,{...preview.batch,count:lines.length}]}};
}
export function validateBank(data){
  if(!data.bank)return;
  const b=banking(data);
  for(const k of ['accounts','imports','lines','rules','history','periods']){
    ensure(Array.isArray(b[k])&&b[k].every(r=>typeof r?.id==='string'&&r.id)&&new Set(b[k].map(r=>r.id)).size===b[k].length,'Invalid bank records.');
  }
  for(const h of b.history)ensure(typeof h.at==='string'&&typeof h.reason==='string','Invalid bank audit history.');
  for(const i of b.imports)ensure(typeof i.at==='string'&&typeof i.file==='string'&&/^[a-f0-9]{64}$/.test(i.hash)&&b.accounts.some(a=>a.id===i.account),'Invalid statement provenance.');
  for(const r of data.bank.rules)ensure(typeof r.vendor==='string'&&r.vendor.trim()&&typeof r.category==='string','Invalid rule.');
  validateLinks(data);
  for(const period of data.bank.periods){reconcile(data,period);ensure(Array.isArray(period.snapshot),"Invalid period.");}
  for(const a of b.accounts)ensure(typeof a.label==='string'&&a.label.trim()&&['checking','card'].includes(a.type),'Invalid account.');
  ensure(new Set(b.accounts.map(a=>clean(a.label))).size===b.accounts.length,'Duplicate account nickname.');
  const ids=new Set();
  for(const l of b.lines){
    ensure(b.accounts.some(a=>a.id===l.account)&&b.imports.some(i=>i.id===l.batch&&i.account===l.account)&&
      Number.isSafeInteger(l.amount)&&l.amount&&typeof l.description==='string'&&l.description.trim()&&date(l.posted)&&date(l.date),'Invalid bank activity.');
    if(l.sourceId){
      const unique=JSON.stringify([l.account,l.sourceId]);
      ensure(!ids.has(unique),'Duplicate bank transaction ID.');
      ids.add(unique);
    }
  }
}

export function ledger(data){
  return [...data.transactions,...data.quotes.flatMap(q=>paymentRows(q).map(row=>({...row,
    reference:(q.payments??[q.payment])[row.index]?.reference,product:q.input.product,customer:q.input.customer?.name})))];
}
export function signed(row){
  return (['Payment','Supplier refund','Income','Owner contribution'].includes(row.kind)?row.cents:-row.cents)-(row.fee||0);
}
const gap=(a,b)=>Math.abs(Date.parse(a)-Date.parse(b))/86400000;
export const isOpen=l=>!l.link&&!l.ignored&&!l.possibleDuplicate;
const transferHint=l=>/card (?:payment|pymt)|payment (?:to|thank)|autopay|automatic payment|chase credit|online payment/i.test(l.description+' '+l.type);
export function proposals(data){
  const b=banking(data),open=b.lines.filter(isOpen);
  const accounts=new Map(b.accounts.map(a=>[a.id,a]));
  const used=new Set(b.lines.map(l=>l.link?.entry));
  const available=ledger(data).filter(r=>!r.personal&&!used.has(r.id));
  function index(items,value){
    const groups=new Map();
    for(const item of items){
      const k=value(item);
      if(!groups.has(k))groups.set(k,[]);
      groups.get(k).push(item);
    }
    return groups;
  }
  const peers=index(open,l=>l.amount),records=index(available,signed);
  const options=new Map(),demand=new Map();
  for(const l of open){
    const account=accounts.get(l.account);
    const candidates=[];
    for(const peer of peers.get(-l.amount)??[]){
      if(peer.amount!==-l.amount||accounts.get(peer.account).type===account.type||gap(peer.posted,l.posted)>5)continue;
      if((account.type==='card')!==(l.amount>0))continue;
      candidates.push({peer:peer.id,high:transferHint(l)&&transferHint(peer),
        evidence:'Opposite amount · '+accounts.get(peer.account).label+' · '+peer.posted+' · '+peer.description});
    }
    for(const r of records.get(l.amount)??[]){
      if(signed(r)!==l.amount)continue;
      const days=Math.min(gap(r.paid||r.date,l.posted),gap(r.paid||r.date,l.date));
      if(!(days<=7))continue;
      const exact=!!r.account&&clean(r.account)===clean(account.label);
      if(!exact&&r.account&&b.accounts.some(a=>clean(a.label)===clean(r.account)))continue;
      const ref=[r.order,r.reference,r.vendor,r.customer].find(x=>x&&x.trim().length>=3&&clean(l.description+' '+l.reference).includes(clean(x)));
      const high=!!r.paid&&days<=2&&exact&&!!ref&&!r.review&&!r.pendingEvidence&&!transferHint(l)&&!r.matched;
      candidates.push({entry:r.id,high,needsPayment:!r.paid,
        evidence:[r.kind,r.vendor||r.product||r.category,r.order,r.paid||r.date,'same signed amount',days+' day gap',
          exact?'account matches':'verify account',ref?'reference '+ref:'no shared reference',!r.paid?'confirm payment first':''].filter(Boolean).join(' · ')});
      demand.set(r.id,(demand.get(r.id)??0)+1);
    }
    options.set(l.id,candidates.sort((a,b)=>Number(b.high)-Number(a.high)));
  }
  for(const candidates of options.values())for(const c of candidates){
    c.safe=c.high&&candidates.length===1&&(c.entry?demand.get(c.entry)===1:options.get(c.peer)?.length===1);
  }
  return options;
}
function changed(data,updates,reason){
  const b=banking(data);
  const history=[...b.history];
  const lines=b.lines.map(l=>{
    if(!updates.has(l.id))return l;
    const next={...l,...updates.get(l.id)};
    history.push({id:id(),line:l.id,at:new Date().toISOString(),reason,before:l.link??null,after:next.link??null});
    return next;
  });
  const result={...data,bank:{...b,lines,history}};
  validateBank(result);
  return result;
}
export function resolveOverlap(data,line,keep){
  ensure(banking(data).lines.some(l=>l.id===line&&(l.possibleDuplicate||l.ignored)),'Review the latest overlap.');
  return changed(data,new Map([[line,{possibleDuplicate:false,ignored:!keep}]]),keep?'Kept activity':'Excluded duplicate');
}
export function match(data,line,choice){
  const candidate=proposals(data).get(line)?.find(c=>choice.entry?c.entry===choice.entry:c.peer===choice.peer);
  ensure(candidate&&!candidate.needsPayment,'Review the latest candidates and confirm any unpaid purchase first.');
  const changes=new Map();
  if(candidate.peer){
    changes.set(line,{link:{peer:candidate.peer}});
    changes.set(candidate.peer,{link:{peer:line}});
  }else changes.set(line,{link:{entry:candidate.entry}});
  return changed(data,changes,candidate.peer?'Paired transfer':'Linked record');
}
export function approve(data){
  const options=proposals(data);
  // Evaluate uniqueness against one snapshot, then write all approved links atomically.
  const changes=new Map();
  for(const [line,[choice]] of options){
    if(choice?.safe)changes.set(line,{link:choice.peer?{peer:choice.peer}:{entry:choice.entry}});
  }
  return changes.size?changed(data,changes,'Approved unique suggestions'):data;
}
export function undo(data,line){
  const b=banking(data);
  const item=b.lines.find(l=>l.id===line);
  ensure(item?.link,'This line has no match.');
  const changes=new Map([[line,{link:null}]]);
  if(item.link.peer)changes.set(item.link.peer,{link:null});
  return changed(data,changes,'Unlinked · original record retained');
}
function validateLinks(data){
  const b=banking(data),used=new Set();
  const entries=new Map(ledger(data).map(r=>[r.id,r]));
  const lines=new Map(b.lines.map(l=>[l.id,l]));
  for(const l of b.lines){
    if(!l.link)continue;
    const {entry,peer}=l.link;
    ensure(!l.ignored&&!l.possibleDuplicate&&!!entry!==!!peer,'Invalid activity match.');
    if(entry){
      const r=entries.get(entry);
      ensure(!used.has(entry)&&r?.paid&&!r.personal&&!r.owner&&signed(r)===l.amount,'Record missing, changed or already matched. Undo the bank link before editing its amount.');
      used.add(entry);
    }else{
      const other=lines.get(peer);
      ensure(other?.link?.peer===l.id&&other.amount===-l.amount&&other.account!==l.account,'Invalid transfer pairing.');
    }
  }
}

export function ruleFor(data,line){
  const hits=banking(data).rules.filter(r=>clean(line.description).includes(clean(r.vendor)));
  return hits.length===1&&!hits[0].mixed?hits[0]:null;
}
export function setRule(data,vendor,category,mixed=false){
  const b=banking(data);
  vendor=vendor.trim();category=category.trim();
  ensure(vendor&&(mixed||category),'Enter the vendor and a category or choose mixed purchases.');
  const existing=b.rules.find(r=>clean(r.vendor)===clean(vendor));
  const item={id:existing?.id??id(),vendor,category,mixed};
  return {...data,bank:{...b,rules:[...b.rules.filter(r=>r!==existing),item]}};
}
export function allocations(text,total){
  if(!text.trim())return [];
  const result=text.trim().split(/\r?\n/).map(line=>{
    const pivot=line.lastIndexOf('=');
    const category=line.slice(0,pivot).trim();
    ensure(pivot>0&&category,'Enter one Category = amount per line.');
    const amount=cents(line.slice(pivot+1).trim());
    ensure(amount>0,'Use a positive amount for each split.');
    return {category,cents:amount};
  });
  ensure(result.length>=2&&result.reduce((n,r)=>n+r.cents,0)===total,'Enter at least two categories that add up to the full amount.');
  return result;
}
export function post(data,lineId,kind,category,splitText){
  const b=banking(data),line=b.lines.find(l=>l.id===lineId);
  ensure(line&&isOpen(line),'Review this activity again.');
  const account=b.accounts.find(a=>a.id===line.account);
  const allowed=line.amount<0?['Expense','Purchase','Owner withdrawal']:['Supplier refund','Income','Owner contribution'];
  ensure(allowed.includes(kind),'Select a category for this direction.');
  const amount=Math.abs(line.amount),splits=allocations(splitText,amount);
  const owner=kind.startsWith('Owner ');
  ensure(!owner||!splits.length,'Owner movements cannot have expense splits.');
  ensure(owner||category.trim()||splits.length,'Enter a category.');
  const entry={id:'bank/'+line.id,kind,category:owner?kind:splits.length?'Split':category.trim(),splits,owner,
    account:account.label,bankAccount:account.id,date:line.date,paid:line.posted,vendor:line.description,files:[],
    cents:amount,review:false,fee:0,tax:0,matched:false};
  ensure(!data.transactions.some(r=>r.id===entry.id),'Previously posted. Relink the existing record instead.');
  return changed({...data,transactions:[...data.transactions,entry]},new Map([[lineId,{link:{entry:entry.id}}]]),'Created and linked '+kind);
}
export function categoryAmounts(row){
  if(!row.paid||row.review||row.owner)return [];
  const sign=['Payment','Supplier refund','Income'].includes(row.kind)?1:-1;
  const items=row.splits?.length?row.splits:[row];
  return [...items.map(x=>[x.category,x.cents*sign]),...(row.fee?[['Processing fees',-row.fee]]:[])];
}
export function receiptHints(lines){
  const text=lines.join('\n');
  const amounts=[...text.matchAll(/^\s*(?:grand total|total(?: paid)?)\s*:?\s*\$?([\d,]+\.\d\d)\s*$/gim)];
  const found=text.match(/\b(?:\d{4}-\d\d-\d\d|\d{1,2}\/\d{1,2}\/\d{4})\b/);
  let day='';
  if(found)try{day=date(found[0])}catch{}
  return {date:day,vendor:lines[0]?.slice(0,100)??'',amount:amounts.length===1?cents(amounts[0][1])/100:''};
}

// Card balances are entered as amounts owed. A purchase increases the debt.
export function reconcile(data,{account,from,to,opening,closing}){
  const b=banking(data);
  const source=b.accounts.find(a=>a.id===account);
  ensure(source&&date(from)<=date(to),'Choose an account and valid statement dates.');
  ensure(Number.isSafeInteger(opening)&&Number.isSafeInteger(closing),'Enter opening and closing balances.');
  const direction=source.type==='card'?-1:1;
  const lines=b.lines.filter(l=>l.account===account&&l.posted>=from&&l.posted<=to&&!l.ignored)
    .sort((a,b)=>a.posted.localeCompare(b.posted)||a.row-b.row);
  const pending=lines.filter(l=>!l.link);
  const net=items=>items.reduce((s,l)=>s+direction*l.amount,0);
  const linked=new Set(b.lines.filter(l=>l.link?.entry).map(l=>l.link.entry));
  const records=ledger(data);
  const missing=records.filter(r=>!r.personal&&r.paid>=from&&r.paid<=to&&!linked.has(r.id)&&
    (r.bankAccount?r.bankAccount===account:r.account&&clean(r.account)===clean(source.label)));
  const selected=new Set(lines.map(l=>l.link?.entry));
  const unverified=records.filter(r=>selected.has(r.id)&&(r.review||r.pendingEvidence));
  const activityGap=closing-opening-net(lines);
  const difference=closing-opening-net(lines.filter(l=>l.link));
  const ready=!pending.length&&!missing.length&&!unverified.length&&!difference&&!activityGap;
  return {lines,pending,missing,unverified,activityGap,difference,ready};
}
export function savePeriod(data,input){
  const b=banking(data),result=reconcile(data,input);
  ensure(result.ready,'Resolve statement differences and outstanding items first.');
  const period={...input,id:id(),at:new Date().toISOString(),snapshot:result.lines.map(l=>[l.id,l.link])};
  return {...data,bank:{...b,periods:[...b.periods,period]}};
}
export function periodCurrent(data,period){
  const result=reconcile(data,period);
  return result.ready&&JSON.stringify(result.lines.map(l=>[l.id,l.link]))===JSON.stringify(period.snapshot);
}

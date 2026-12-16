import test from "node:test";
import assert from "node:assert/strict";
import {legacy,profile,locked,identity,published,defaults,validateBusiness,checkMerge,formatter} from "./business.mjs";
import {emptyWorkspace,createWorkspaceStore,reviewWorkspaceChanges,validateWorkspace} from "./workspace-store.mjs";

const shop={...legacy,displayName:"Oak",email:"private@example.com",visible:["phone"],phone:"123",logo:"data:image/jpeg;base64,/9j/AA=="};
test("legacy workspaces keep historical identity, payments and stock without rewriting records",()=>{
  const old={...emptyWorkspace(),quotes:[{id:"Q",final:true,input:{priceCents:1200},payments:[{cents:400}]}],materials:[{id:"A",stock:"3"}]};
  const copy=structuredClone(old);
  const migrated=validateWorkspace(old,()=>{});
  assert.equal(profile(migrated).currency,"USD");
  assert.equal(identity(migrated.quotes[0],shop).displayName,"Dacha Craft");
  assert.deepEqual(migrated,copy);
  assert.ok(locked(migrated));
});
test("finalized orders retain only approved public contacts and original branding",()=>{
  const order={final:true,business:published(shop)};
  const current={...shop,displayName:"New",logo:""};
  validateBusiness(order.business,true);
  assert.equal(identity(order,current).logo,shop.logo);
  assert.equal(identity(order,current).email,undefined);
  assert.equal(identity(order,current).phone,"123");
  assert.equal(identity({final:false},current).displayName,"New");
});
test("new quote dates and deposits respect product overrides",()=>{
  const p={...shop,target:45,fee:3,fixed:0.25,validity:10,deposit:"percent",amount:50};
  const q=defaults(p,"2028-02-20",{priceCents:4200,targetBasisPoints:4000,customer:{leadTime:"3 days"}});
  assert.equal(q.customer.expiration,"2028-03-01");
  assert.equal(q.targetBasisPoints,4000);
  assert.equal(q.priceCents,4200);
  assert.equal(q.fixedFeeCents,25);
  assert.equal(q.depositTerms.amount,5000);
  assert.equal(q.customer.leadTime,"3 days");
  assert.deepEqual(defaults({...p,deposit:"fixed"},"2026-01-01").depositTerms,{kind:"fixed",amount:5000});
});
test("unsafe settings fail validation",()=>{
  validateBusiness(shop);
  for(const invalid of [{accent:"#ffffff"},{website:"javascript:alert(1)"},{email:"?"},{displayName:" "},
    {target:90,fee:10},{deposit:"percent",amount:100},{validity:-1},{currency:"XYZ"},{logo:"https://example.org"}])
    assert.throws(()=>validateBusiness({...shop,...invalid}));
});
test("currency changes require an empty workspace and explicit profile adoption",()=>{
  const euros={...emptyWorkspace(),business:{...shop,currency:"EUR",locale:"de-DE"},materials:[{id:"m"}]};
  assert.throws(()=>checkMerge(emptyWorkspace(),euros,false));
  checkMerge(emptyWorkspace(),euros,true);
  assert.throws(()=>checkMerge({...emptyWorkspace(),currencyLocked:true},euros,true));
  assert.match(formatter(euros.business)(1200),/12,00/);
});
test("concurrent settings edits cannot silently overwrite each other",()=>{
  const base=emptyWorkspace();
  const review=reviewWorkspaceChanges(base,{...base,business:shop},{...base,business:legacy});
  assert.equal(review.changes[0].conflict,true);
  assert.equal(review.next.business,legacy);
});
test("repeated logos survive save and recovery and currency stays locked after deletions",async()=>{
  let raw=null;
  const store=createWorkspaceStore({storage:{getItem:()=>raw,setItem:(k,v)=>raw=v},locks:{request:(k,o,fn)=>fn()},validate:data=>validateWorkspace(data,()=>{})});
  const data={...emptyWorkspace(),business:shop,quotes:["a","b"].map(id=>({id,final:true,business:published(shop)}))};
  await store.save(store.read(),data);
  assert.equal(raw.split(shop.logo).length,2);
  assert.deepEqual(store.read().data.quotes,data.quotes);
  await store.recover(raw,data,async()=>{});
  assert.deepEqual(store.read().data.quotes,data.quotes);
  await store.save(store.read(),{...data,quotes:[]});
  await assert.rejects(store.save(store.read(),{...emptyWorkspace(),business:{...shop,currency:"CAD"}}));
});

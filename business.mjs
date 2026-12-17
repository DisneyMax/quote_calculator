export const legacy = {
  version:1, displayName:"Dacha Craft", legalName:"Dacha Craft LLC",
  logo:"/assets/dacha-craft-logo.jpg", accent:"#702d23", footer:"",
  email:"", phone:"", address:"", website:"", social:"https://www.instagram.com/dacha.craft/",
  visible:["social"], currency:"USD", locale:"en-US", instructions:"",
  target:50, channel:"Direct", fee:0, fixed:0, validity:0, paymentDays:0, leadTime:"", deposit:"", amount:0
};
export const contacts=["email","phone","address","website","social"];
export const profile=data=>data.business??legacy;
export const locked=data=>Boolean(data.unquoted?.length || data.bank?.lines?.length || data.currencyLocked || data.shopRates ||
  ["materials","products","quotes","plans","purchaseOrders","transactions"].some(k=>data[k]?.length));
export const slug=p=>p.displayName.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"business";
export function formatter(p,precision=2){
  const fmt=new Intl.NumberFormat(p.locale,{style:"currency",currency:p.currency,maximumFractionDigits:precision});
  return cents=>fmt.format(cents/100);
}
export function published(p){
  const {version,displayName,legalName,logo,accent,footer,currency,locale,instructions}=p;
  const result={version,displayName,legalName,logo,accent,footer,currency,locale,instructions};
  for(const key of contacts) if(p.visible.includes(key)&&p[key]) result[key]=p[key];
  return result;
}
export function identity(order,p){
  return order?.final ? order.business??published(legacy) : published(p);
}
export function validateBusiness(p,snapshot=false){
  const require=(ok,msg)=>{if(!ok) throw Error(msg)};
  const valid=(s,max=120)=>typeof s==="string" && s.length<=max && !/[\r\n]/.test(s);
  require(p?.version===1 && valid(p.displayName,70)&&p.displayName.trim()&&valid(p.legalName)&&
    valid(p.footer,160)&&typeof p.instructions==="string"&&p.instructions.length<=400,"Check business name, footer and instructions.");
  require(["USD","CAD","EUR"].includes(p.currency)&&["en-US","en-CA","en-GB","de-DE","fr-FR"].includes(p.locale),"Unsupported currency or locale.");
  require(p.logo===legacy.logo||p.logo===""||(typeof p.logo==="string"&&p.logo.length<150000&&/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/i.test(p.logo)),"Invalid business logo.");
  require(/^#[0-9a-f]{6}$/i.test(p.accent),"Choose an accent color.");
  const [r,g,b]=p.accent.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  require(.2126*r+.7152*g+.0722*b<=.16,"Choose a darker accent for readable text.");
  for(const k of contacts){
    if(snapshot && p[k]===undefined) continue;
    require(valid(p[k],220),"Check business "+k+".");
    if(!p[k]) continue;
    if(k==="email") require(/^[^\s@?#]+@[^\s@?#]+\.[^\s@?#]+$/.test(p[k]),"Check business email.");
    if(k==="phone") require(/^[+(). \d-]+$/.test(p[k])&&/\d/.test(p[k]),"Check business phone.");
    if(k==="social"||k==="website") require(/^https?:\/\/\S+$/i.test(p[k]) && URL.canParse(p[k]),"Use a full http or https link.");
  }
  if(snapshot) return;
  require([0,7,14,30].includes(p.paymentDays??0),"Choose valid payment terms.");
  require(Array.isArray(p.visible)&&p.visible.every(k=>contacts.includes(k)),"Check contact visibility.");
  require(valid(p.channel,60)&&p.channel.trim()&&valid(p.leadTime),"Check sales channel and lead time.");
  for(const k of ["target","fee","fixed","amount","validity"])
    require(Number.isFinite(p[k])&&p[k]>=0&&p[k]<=1000000&&Math.abs(p[k]*100-Math.round(p[k]*100))<1e-6,"Check "+k+".");
  require(Number.isInteger(p.validity)&&p.validity<=3650,"Choose 0 to 3650 days.");
  require(p.target+p.fee<100,"Margin plus percentage fee must be under 100%.");
  require(["","fixed","percent"].includes(p.deposit)&&(!p.deposit||p.amount>0&&(p.deposit!=="percent"||p.amount<100)),"Enter a positive deposit below the total.");
}
export function checkMerge(current,incoming,replace){
  const currency=profile(replace?incoming:current).currency;
  for(const data of [current,incoming]) if(locked(data)&&profile(data).currency!==currency)
    throw Error("Currencies differ. Only an empty workspace can adopt a different currency. Select the matching business profile.");
}
export function defaults(p,issued,input={}){
  const date=new Date(issued+"T00:00:00Z");
  date.setUTCDate(date.getUTCDate()+p.validity);
  return {channel:p.channel,targetBasisPoints:Math.round(p.target*100),feeBasisPoints:Math.round(p.fee*100),
    fixedFeeCents:Math.round(p.fixed*100),
    ...(p.deposit?{depositTerms:{kind:p.deposit,amount:Math.round(p.amount*100)}}:{}),
    ...input,customer:{issued,expiration:p.validity?date.toISOString().slice(0,10):"",...input.customer,leadTime:input.customer?.leadTime||p.leadTime}};
}

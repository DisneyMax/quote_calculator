import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const styles=readFileSync(new URL('../styles.css',import.meta.url),'utf8');
const logo='data:image/jpeg;base64,'+readFileSync(new URL('../assets/dacha-craft-logo.jpg',import.meta.url)).toString('base64');

// Rebuild only the customer paper in a fresh, offline context. Never run submitted HTML.
export async function customerPdf(browser,documentData){
  const context=await browser.newContext({offline:true,serviceWorkers:'block'});
  try{
    const page=await context.newPage();
    await page.setContent('<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:"><body class="customer-preview"><main><section id="customer-view"></section></main>');
    await page.addStyleTag({content:styles});
    await page.emulateMedia({media:'print'});
    await page.evaluate(async ({data,logo})=>{
      const allowed=new Set('article header div img strong h1 p dl dt dd figure table thead tbody tr th td section h2 footer a span br'.split(' '));
      function build(node){
        if(typeof node==='string')return document.createTextNode(node);
        const {tag,attrs,children}=node;
        if(!allowed.has(tag)||attrs.id==='internal-quote-details')throw Error('Invalid document');
        const el=document.createElement(tag);
        for(const key of ['id','class','hidden','alt','width','height','data-label','scope']){
          if(key in attrs)el.setAttribute(key,attrs[key]);
        }
        if(tag==='img'&&attrs.src){
          if(attrs.src==='/assets/dacha-craft-logo.jpg')el.src=logo;
          else if(/^data:image\/(jpeg|png|webp);base64,/i.test(attrs.src))el.src=attrs.src;
          else throw Error('Unsupported image');
        }
        if(tag==='a'&&/^(https?:\/\/|mailto:|tel:)/i.test(attrs.href))el.href=attrs.href;
        if(/^#[a-f0-9]{6}$/i.test(node.accent))el.style.setProperty('--quote-accent',node.accent);
        if(node.scale)el.style.setProperty('--photo-scale',String(Number(node.scale)));
        for(const child of children)el.append(build(child));
        return el;
      }
      document.title=data.name;
      document.getElementById('customer-view').append(build(data.paper));
      await Promise.all([...document.images].filter(i=>i.hasAttribute('src')).map(i=>i.decode()));
      await document.fonts.ready;
    },{data:documentData,logo});
    return await page.pdf({format:'Letter',displayHeaderFooter:false,printBackground:true,
      margin:{top:'0.45in',right:'0.45in',bottom:'0.45in',left:'0.45in'}});
  }finally{await context.close()}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const require=createRequire(import.meta.url);
  let pw;
  try{pw=require('playwright')}catch{pw=require(join(dirname(process.execPath),'../node_modules/playwright'))}
  const data=JSON.parse(readFileSync(0,'utf8'));
  const options=process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'};
  const browser=await pw.chromium.launch(options).catch(()=>pw.chromium.launch());
  try{process.stdout.write(await customerPdf(browser,data))}
  finally{await browser.close()}
}

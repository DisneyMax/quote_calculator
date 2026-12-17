import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { cases } from './scenarios.mjs';
import { report } from './report.mjs';
import { customerPdf } from '../server/customer-pdf.mjs';
const require=createRequire(import.meta.url);
const pw=existsSync('node_modules/playwright') ? require('playwright') :
  require(join(dirname(process.execPath),'../node_modules/playwright'));
const files=new Set([...readFileSync('serve.ps1','utf8').matchAll(/'(\/[^']*)' = '/g)].map(m=>m[1]));
const routes=readFileSync('serve.ps1','utf8').split('foreach ($route in ')[1].split(')')[0].replaceAll("'","").split(',');
const registry=readFileSync('docs/REQUIREMENTS.md','utf8');
const ids=cases.map(([id])=>id);
if(new Set(ids).size!==ids.length)throw Error('Duplicate scenario IDs');
for(const id of ids)if(!registry.includes('| '+id+' |'))throw Error('Missing requirement for '+id);
for(const [,id] of registry.matchAll(/^\| ([A-Z]+) \|/gm))if(!ids.includes(id))throw Error('Missing scenario for '+id);
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/customer.pdf'&&req.method==='POST'){
    try{
      const chunks=[];
      for await(const chunk of req)chunks.push(chunk);
      const pdf=await customerPdf(browser,JSON.parse(Buffer.concat(chunks).toString()));
      res.writeHead(200,{'Content-Type':'application/pdf'}).end(pdf);
    }catch(error){console.error(error.message);res.writeHead(500).end()}
    return;
  }
  const file=path==='/'||routes.includes(path)||/^\/quotes\/[\w-]+$/.test(path)?'/index.html':path;
  if(!files.has(file)){res.writeHead(404).end();return}
  res.setHeader('Content-Type',({'md':'text/plain','mjs':'text/javascript','html':'text/html','css':'text/css','jpg':'image/jpeg'})[file.split('.').pop()]);
  res.end(readFileSync('.'+file));
});
mkdirSync('test-results',{recursive:true});
const browser=await pw.chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:
  process.platform==='win32'?{channel:'chrome'}:{});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const results=[],coverage=[];
try{
  for(const [id,requirement,test,width=1280] of cases){
    if(process.argv[2]&&!id.match(process.argv[2]))continue;
    const ctx=await browser.newContext({baseURL:origin,viewport:{width,height:900},locale:'en-US'});
    const errors=[];
    ctx.on('page',tab=>tab.on('pageerror',e=>errors.push(e.message)));
    const page=await ctx.newPage();
    page.setDefaultTimeout(9000);
    page.on('dialog',dialog=>dialog.accept());
    await page.coverage.startJSCoverage({resetOnNavigation:false});
    try{
      await page.goto('/');
      await page.waitForFunction(()=>document.getElementById('quote-issued').value);
      await test(page);
      if(errors.length)throw Error(errors.join('; '));
      results.push([id,requirement,true]);
      console.log('PASS',id);
    }catch(error){
      process.exitCode=1;
      results.push([id,requirement,false]);
      console.error('FAIL',id,...errors,String(error.stack).slice(0,650));
      await page.screenshot({path:'test-results/'+id+'.png'}).catch(()=>{});
    }finally{
      coverage.push(...(await page.coverage.stopJSCoverage()).filter(e=>e.url.startsWith(origin+'/')&&!e.url.includes('/vendor/')));
      await ctx.close();
    }
  }
  if(!results.length)throw Error('No matching scenarios');
  if(!process.argv[2]) report(results,coverage);
}finally{await browser.close();server.close()}

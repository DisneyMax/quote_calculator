import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const sources=readdirSync('.').filter(f=>f.endsWith('.mjs')&&!f.endsWith('.test.mjs'));
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const percent=(hit,total)=>(100*hit/total).toFixed(2)+'%';

// Mark a line if its first non-whitespace character falls within a live V8
// range. Nested zero-count blocks override the enclosing function.
function browserHits(entries,source){
  const hits=new Set();
  for(const script of entries){
    if(script.source!==source)throw Error('Coverage source mismatch: '+script.url);
    const ranges=script.functions.flatMap(f=>f.ranges)
      .sort((a,b)=>a.startOffset-b.startOffset||b.endOffset-a.endOffset);
    let index=0,offset=0;
    const stack=[];
    for(const [i,line] of source.split('\n').entries()){
      const at=offset+line.search(/\S/);
      offset+=line.length+1;
      while(index<ranges.length&&ranges[index].startOffset<=at)stack.push(ranges[index++]);
      while(stack.length&&stack.at(-1).endOffset<=at)stack.pop();
      if(stack.at(-1)?.count>0)hits.add(i+1);
    }
  }
  return hits;
}

export function report(results,coverage){
  const unit=spawnSync(process.execPath,['--experimental-test-coverage','--test-reporter=lcov','--test',
    ...readdirSync('.').filter(f=>f.endsWith('.test.mjs'))],{encoding:'utf8',maxBuffer:1e7});
  if(unit.status!==0)throw Error('Unit suite failed. Run node --test *.test.mjs for details. '+unit.stderr);
  const units={};
  let current;
  for(const line of unit.stdout.split(/\r?\n/)){
    if(line.startsWith('SF:'))current=units[line.slice(3)]=new Set();
    const found=/^DA:(\d+),(\d+)/.exec(line);
    if(found&&Number(found[2])>0)current.add(Number(found[1]));
  }
  if(!units['quote.mjs']?.size)throw Error('Missing unit coverage');
  const stats=[],details=[];
  for(const name of sources){
    const src=readFileSync(name,'utf8');
    const ui=browserHits(coverage.filter(e=>new URL(e.url).pathname==='/'+name),src);
    const lines=src.split('\n').map((line,i)=>({line,n:i+1})).filter(({line})=>line.trim()&&!line.trim().startsWith('//'));
    const hit=n=>units[name]?.has(n)||ui.has(n);
    const count=lines.filter(({n})=>hit(n)).length;
    stats.push([name,count,lines.length,percent(count,lines.length)]);
    details.push('<details><summary>'+name+' · '+(lines.length-count)+' missed</summary><pre>'+
      lines.filter(({n})=>!hit(n)).map(({line,n})=>n+' '+esc(line)).join('\n')+'</pre></details>');
  }
  const sum=i=>stats.reduce((n,r)=>n+r[i],0);
  const all=[sum(1),sum(2)];
  stats.push(['Overall',...all,percent(...all)]);
  console.table(stats);
  const table=rows=>'<table>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</table>';
  const html='<!doctype html><meta charset=utf-8><title>Calculator verification</title><style>body{font:16px system-ui;margin:4% auto;width:90%;max-width:1100px;color:#203231}table{border-collapse:collapse;width:100%}tr:first-child{font-weight:bold;background:#e4ede6}td{padding:8px;border-bottom:1px solid #ddd}summary{cursor:pointer;padding:8px}pre{overflow:auto}</style>'+
    '<h1>Calculator verification · '+results.filter(r=>r[2]).length+'/'+results.length+' scenarios passed</h1><p>'+new Date().toISOString()+'</p>'+
    '<h2>Estimated combined line reach</h2><p>Node LCOV and Chromium V8 union. Excludes blank lines and standalone // comments. A hit does not prove an assertion.</p>'+
    table([['Module','Hit','Lines','Reach'],...stats])+'<h2>Requirements</h2>'+
    table([['ID','Expected behavior','Result'],...results.map(([id,r,ok])=>[id,r,ok?'PASS':'FAIL'])])+
    '<h2>Unreached source lines</h2>'+details.join('');
  writeFileSync('test-results/index.html',html);
  writeFileSync('test-results/results.json',JSON.stringify({stats,results},null,2));
}

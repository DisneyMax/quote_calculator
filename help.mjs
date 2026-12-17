const main=document.querySelector('main');
function add(parent,tag,value=''){
  const node=document.createElement(tag);
  value.split('**').forEach((part,i)=>{
    if(i%2)add(node,'strong',part);
    else node.append(part);
  });
  parent.append(node);
  return node;
}
// Only the guide's headings, emphasis, lists and tables are interpreted.
function render(source){
  main.replaceChildren();
  let nav,block;
  for(const line of source.split(/\r?\n/).map(s=>s.trim())){
    if(!line){block=null;continue}
    const heading=line.match(/^(#{1,3}) (.+)/);
    if(heading){
      const level=heading[1].length,title=heading[2];
      const h=add(main,'h'+level,title);
      h.id=title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/-$/,'');
      h.tabIndex=-1;
      if(level===1){
        nav=add(main,'nav');
        nav.setAttribute('aria-label','Guide contents');
      }else add(nav,'a',title).href='#'+h.id;
      block=null;
    }else if(line.startsWith('|')){
      if(/^\|\s*---/.test(line))continue;
      const type=block?'td':'th';
      block??=add(main,'table');
      const row=add(block,'tr');
      for(const cell of line.slice(1,-1).split('|'))add(row,type,cell.trim());
    }else if(/^(\d+\.|-) /.test(line)){
      block??=add(main,line.startsWith('-')?'ul':'ol');
      add(block,'li',line.replace(/^(\d+\.|-) /,''));
    }else{
      block=null;
      add(main,'p',line);
    }
  }
  add(main,'a','Back to contents').href='#guide';
  const target=document.getElementById(location.hash.slice(1));
  target?.focus();
  target?.scrollIntoView();
}
try{
  const response=await fetch('/DACHA_CRAFT_CALCULATOR_USER_GUIDE.md');
  if(!response.ok)throw Error();
  render(await response.text());
}catch{
  main.textContent='The guide could not load. Check the local calculator server and refresh this page.';
}

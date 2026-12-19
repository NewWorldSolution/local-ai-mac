'use strict';
// Replies are data. Build nodes directly, even for code and table cells.
function inlineText(node,s){
  for(const [index,part] of s.split(/(\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60)/).entries()){
    if(index%2)node.append(part.startsWith('*')?el('strong','',part.slice(2,-2)):el('code','',part.slice(1,-1)));
    else node.append(part)
  }
}
function tableCells(row){
  const cells=[];let current='',code=false;
  const line=row.trim();
  for(let i=0;i<line.length;i++){
    const c=line[i];
    if(c==='\\'&&line[i+1]==='|'){current+='|';i++;continue}
    if(c==='\x60')code=!code;
    if(c==='|'&&!code){cells.push(current.trim());current=''}
    else current+=c
  }
  cells.push(current.trim());
  if(line.startsWith('|'))cells.shift();
  if(line.endsWith('|')&&cells.at(-1)==='')cells.pop();
  return cells
}
function richText(node,txt){
  node.replaceChildren();
  const lines=txt.replace(/\r\n?/g,'\n').split('\n');
  for(let i=0;i<lines.length;){
    const s=lines[i++],fence=s.match(/^\s*(\x60{3,}|~{3,})\s*([^\s\x60]*)[^\x60]*$/);
    if(fence){
      const code=[],end=new RegExp('^\\s*'+fence[1][0]+'{'+fence[1].length+',}\\s*$');
      while(i<lines.length&&!end.test(lines[i]))code.push(lines[i++]);
      if(i<lines.length)i++;
      const text=code.join('\n'),wrap=el('div','codeBlock'),head=el('div','codeHead');
      const copy=action('copyCode','Copy code',()=>{
        post({action:'copy',text});
        copy.replaceChildren(icon('check'),'Copied');
        setTimeout(()=>copy.replaceChildren(icon('copy'),'Copy code'),1300)
      });
      copy.append(icon('copy'),'Copy code');
      head.append(el('span','',fence[2]||'Code'),copy);
      wrap.append(head,el('pre','',text));node.append(wrap);continue
    }
    if(s.includes('|')&&i<lines.length&&lines[i].includes('|')){
      const titles=tableCells(s),rules=tableCells(lines[i]);
      if(titles.length&&titles.length===rules.length&&rules.every(r=>/^:?-{3,}:?$/.test(r))){
        const wrap=el('div','tableWrap'),table=el('table'),head=el('thead'),body=el('tbody');
        function row(parts,header){
          const tr=el('tr');
          for(let k=0;k<Math.max(titles.length,parts.length);k++){
            const cell=el(header?'th':'td'),rule=rules[k]||'';
            if(header)cell.scope='col';
            cell.style.textAlign=rule.endsWith(':')?(rule.startsWith(':')?'center':'right'):'left';
            inlineText(cell,parts[k]||'');tr.append(cell)
          }
          return tr
        }
        head.append(row(titles,true));i++;
        while(i<lines.length&&lines[i].includes('|')&&!/^\s*(\x60{3}|~~~)/.test(lines[i])){
          const parts=tableCells(lines[i]);
          if(!parts.length)break;
          body.append(row(parts,false));i++
        }
        table.append(head,body);wrap.append(table);node.append(wrap);continue
      }
    }
    const heading=s.match(/^(#{1,4})\s+(.+)/),line=el('span',heading?'heading'+(heading[1].length<3?' big':''):'');
    inlineText(line,(heading?heading[2]:s).replace(/^(\s*)[-*] /,'$1• '));
    node.append(line);if(i<lines.length)node.append('\n')
  }
}

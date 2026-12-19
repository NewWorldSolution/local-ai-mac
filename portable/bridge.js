'use strict';
// Browser edition. The local service never accepts a path to a user's files.
(()=>{
  // A new launch needs the code printed by this launcher. Never put it in a URL.
  let key='';
  try{key=sessionStorage.getItem('desk')||''}catch{}
  async function unlock(){
    if(key)return;
    const modal=document.createElement('dialog'),form=document.createElement('form');
    const label=document.createElement('label'),code=document.createElement('input'),submit=document.createElement('button'),note=document.createElement('p');
    label.textContent='Enter the one-time code from the Local AI terminal';
    code.type='password';code.autocomplete='off';code.spellcheck=false;code.required=true;
    submit.type='submit';submit.textContent='Open workspace';
    note.textContent='Keep this code private. It expires in three minutes. Press Enter in the launcher for a new code.';
    label.append(code);form.append(label,note,submit);modal.append(form);document.body.append(modal);
    modal.oncancel=e=>e.preventDefault();modal.showModal();code.focus();
    await new Promise(resolve=>{
      form.onsubmit=async e=>{
        e.preventDefault();submit.disabled=true;
        try{
          const reply=await fetch('/api',{method:'POST',credentials:'omit',redirect:'error',
            headers:{'Content-Type':'application/json','X-Desk-Code':code.value.trim()}});
          if(!reply.ok)throw Error();
          key=(await reply.json()).key;
          if(!key)throw Error();
          try{sessionStorage.setItem('desk',key)}catch{}
          modal.close();modal.remove();resolve()
        }catch{note.textContent='Check the code or press Enter in the launcher for a fresh one.'}
        finally{submit.disabled=false;code.value=''}
      }
    })
  }
  function reconnect(previous){
    // Share a single prompt, including when several startup reads are refused.
    if(key===previous && previous){
      key='';
      try{sessionStorage.removeItem('desk')}catch{}
      access=unlock()
    }
    return access
  }
  let access=new Promise(resolve=>window.addEventListener('DOMContentLoaded',()=>resolve(unlock()),{once:true}));
  const receive=event=>window.receive(event);
  const warn=text=>receive({kind:'sourceWarning',text});
  let revision=null, queue=Promise.resolve(), checking=false, job=null;
  async function send(body,retried=false){
    await access;
    if(body.action==='status'){
      if(checking)return;
      checking=true;
    }
    try{
      if(body.action==='storeWorkspace')body.rev=revision;
      const previous=key;
      const response=await fetch('/api',{method:'POST',credentials:'omit',redirect:'error',
        headers:{'Content-Type':'application/json','X-Desk-Key':key||''},body:JSON.stringify(body)});
      if(response.status===403){
        await reconnect(previous);
        // Only replay rejected reads. Never replay a delete, save or model job.
        if(!retried&&['loadWorkspace','listSessions','status'].includes(body.action)){
          if(body.action==='status')checking=false;
          return await send(body,true)
        }
        throw Error('reconnected')
      }
      if(!response.ok)throw Error('Local request failed');
      if(body.action==='run'){
        const reader=response.body.getReader(),decoder=new TextDecoder();
        let pending='',finished=false;
        try{
          for(;;){
            const {done,value}=await reader.read();
            pending+=decoder.decode(value,{stream:!done});
            const lines=pending.split('\n');
            pending=lines.pop();
            for(const line of lines){
              if(!line)continue;
              const event=JSON.parse(line);
              receive(event);
              if(event.kind==='done'){finished=true;if(body.job===job)job=null}
            }
            if(done)break;
          }
          if(!finished)throw Error('Interrupted');
        }finally{reader.releaseLock()}
      }else{
        const event=await response.json();
        if(event.kind==='workspaceLoaded'||event.kind==='workspaceStored')revision=event.rev;
        if(event.kind==='workspaceStored'&&body.removal)event.projectID=body.projectID;
        if(event.kind!=='stopping')receive(event);
      }
    }catch(error){
      const text=error.message==='reconnected'?'Access renewed. The previous request was refused. Check your work and try again.':'Connection lost. Copy unsaved work and reopen the address in the launcher window.';
      if(body.action.endsWith('Workspace'))receive({kind:'workspaceError',text});
      else if(body.action.endsWith('Session')||body.action.endsWith('Sessions'))
        receive({kind:'sessionError',text,action:body.action,id:body.id});
      else if(body.action==='run'&&error.message==='reconnected'){
        job=null;receive({kind:'error',text});receive({kind:'done'})
      }else receive({kind:'offline',text});
    }finally{if(body.action==='status')checking=false}
  }

  function picker(folder,markdown,callback){
    const input=document.createElement('input');
    input.type='file';input.hidden=true;input.multiple=!markdown;
    if(markdown)input.accept='.md,.markdown';
    if(folder){
      if(!('webkitdirectory' in input)){warn('Use Attach files in this browser.');return}
      input.webkitdirectory=true;
    }
    (document.querySelector('dialog[open]')||document.body).append(input);
    const finish=files=>{input.remove();callback(files)};
    input.oncancel=()=>finish([]);
    input.onchange=()=>finish(Array.from(input.files));
    input.click();
  }
  const MiB=1024**2, readUTF=async file=>{
    const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    if(!text.trim()||text.includes('\0'))throw Error('Empty or binary');
    return text.replace(/\r\n?/g,'\n');
  };
  async function markdown(request,file){
    const event={kind:'markdownPicked',request,cancelled:!file};
    if(file){
      try{
        if(!/\.(md|markdown)$/i.test(file.name)||file.size>512*1024)throw Error('Type or size');
        Object.assign(event,{name:file.name,parent:'',text:await readUTF(file)});
      }catch{event.error='Choose a readable UTF-8 Markdown file up to 512 KiB.'}
    }
    receive(event);
  }

  const library=new Map(), filepath=file=>file.webkitRelativePath||file.name;
  const extensions=new Set(('txt md markdown rst csv tsv json jsonl yaml yml xml html css scss js mjs cjs jsx ts tsx vue '+
    'py rb java kt scala rs go swift c h cc cpp hpp m mm cs sql php sh ps1 lua r toml ini tex').split(' '));
  function allowed(file){
    const segments=filepath(file).toLowerCase().split('/');
    if(segments.some(s=>s.startsWith('.')||
        /^(node_modules|__pycache__|vendor|dist|build|target|venv|out|coverage|bower_components)$/.test(s)||
        /(?:^|[-_. ])(?:credentials?|secrets?|tokens?|passwords?|private[-_ ]?key|api[-_ ]?key|id_rsa)(?:$|[-_. ])/.test(s)))return false;
    return file.size>0&&file.size<=2*MiB&&extensions.has(segments.pop().split('.').pop());
  }
  function eligibleFiles(group){
    const files=group.filter(allowed);
    return {selected:files.slice(0,2000),filtered:group.length-files.length,capped:Math.max(0,files.length-2000)}
  }
  function selectionCounts(total,filtered,capped,unreadable){
    const fmt=n=>n.toLocaleString('en-US');
    return fmt(total)+' selected · '+fmt(filtered)+' filtered · '+fmt(capped)+' over the file cap · '+fmt(unreadable)+' unreadable or over the memory limit'
  }
  function chunks(text,id,revision,name,base){
    const parts=[];
    let line=1;
    for(let i=0;i<text.length;){
      let end=Math.min(text.length,i+800);
      if(end<text.length){
        const newline=i+text.slice(i,end).lastIndexOf('\n');
        if(newline>i+400)end=newline+1;
        if(/[\uD800-\uDBFF]/.test(text[end-1]))end--;
      }
      const part=text.slice(i,end);
      if(part.trim())parts.push({id,key:base+parts.length,revision,name,location:'line '+line,text:part});
      line+=part.split('\n').length-1;
      i=end;
    }
    for(const entry of parts)entry.parts=parts.length;
    return parts;
  }
  async function index(files,folder,target){
    if(!files.length)return;
    const groups=folder?[files]:files.slice(0,16).map(file=>[file]);
    if(!folder&&files.length>16)warn('Choose up to 16 files at once. Only the first 16 will be considered.');
    for(const group of groups){
      if(library.size>=16){warn('The library holds 16 sources. Revoke a source before adding more.');break}
      const id=crypto.randomUUID(),revision=crypto.randomUUID();
      const name=folder?filepath(group[0]).split('/')[0]:group[0].name;
      const source={id,revision,name,folder,state:'reading',files:0,skipped:0,
        path:folder?'Selected folder · read-only':'Selected file · read-only'};
      const entry={bytes:0,passages:[]};
      library.set(id,entry);
      receive({kind:'sourceAdded',target,source:{...source}});
      const {selected,filtered,capped}=eligibleFiles(group);
      for(const file of selected){
        if(!library.has(id))break;
        const used=Array.from(library.values()).reduce((n,s)=>n+s.bytes,0);
        if(used+file.size>32*MiB)continue;
        entry.bytes+=file.size;
        try{
          const text=await readUTF(file);
          if(!library.has(id))break;
          const path=folder?filepath(file).split('/').slice(1).join('/'):file.name;
          entry.passages.push(...chunks(text,id,revision,path,entry.passages.length));
          source.files++;
        }catch{entry.bytes-=file.size}
      }
      if(!library.has(id))continue;
      source.state=source.files?'ready':'empty';
      source.skipped=group.length-source.files;
      source.message=selectionCounts(group.length,filtered,capped,selected.length-source.files);
      if(source.skipped)source.reasons='Check the file type, UTF-8 encoding and size. Hidden, sensitive and build filenames are filtered. See limits below.';
      receive({kind:'sourceUpdate',source});
    }
  }

  function search({query,request,ids,pins,purpose}){
    const result={kind:'sourceResults',request,hits:[]};
    if(pins?.length){
      for(const pin of pins){
        const h=library.get(pin.id)?.passages[pin.key];
        if(!h||!ids.includes(pin.id)||pin.revision!==h.revision){
          receive({...result,error:'A pin is unavailable. Reconnect and select passages again.',hits:[]});return;
        }
        result.hits.push(h);
      }
    }else{
      const words=[...new Set(query.toLowerCase().match(/[\p{L}\d_]+/gu)||[])].slice(0,32);
      const ranked=[];
      for(const id of ids){
        const best=[];
        for(const h of library.get(id)?.passages||[]){
          const title=(h.name+' '+h.location).toLowerCase(),content=h.text.toLowerCase();
          let score=0;
          for(const word of words){
            if(title.includes(word))score+=3;
            if(content.includes(word))score++;
          }
          if(!score&&words.length&&purpose==='browse')continue;
          if(best.length===12&&score<=best[11].score)continue;
          best.push({score,h});best.sort((a,b)=>b.score-a.score);
          if(best.length>12)best.pop();
        }
        if(best.length)ranked.push(best);
      }
      if(purpose==='answer'){
        for(const list of ranked.sort((a,b)=>b[0].score-a[0].score))result.hits.push(list.shift().h);
      }
      const remaining=ranked.flat().filter(x=>x.score||!words.length).sort((a,b)=>b.score-a.score);
      result.hits.push(...remaining.map(x=>x.h));
      result.hits=result.hits.slice(0,12);
    }
    receive(result);
  }
  function download(blocks){
    try{
      const prefix={title:'# ',heading:'## ',note:'> ',text:''};
      const text=blocks.map(b=>(prefix[b.kind]||'')+b.text).join('\n\n');
      const url=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'}));
      const link=document.createElement('a');
      link.href=url;link.download='Local-AI-chat.md';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
      receive({kind:'exportComplete',ok:true});
    }catch{receive({kind:'exportComplete',ok:false})}
  }

  window.localBridge=message=>{
    switch(message.action){
      case 'appearance':case 'sourceCancel':return;
      case 'run':job=crypto.randomUUID();send({...message,job});return;
      case 'cancel':if(job)send({...message,job});return;
      case 'status':queue.then(()=>send(message));return;
      case 'copy':
        navigator.clipboard?.writeText(message.text).catch(()=>warn('Select the text and copy it manually.'));
        return;
      case 'exportChat':download(message.blocks);return;
      case 'importMarkdown':picker(false,true,files=>markdown(message.request,files[0]));return;
      case 'pickFolders':case 'pickFiles':{
        const folder=message.action==='pickFolders';
        picker(folder,false,files=>index(files,folder,message.target));return;
      }
      case 'sourceRevoke':library.delete(message.id);return;
      case 'sourceSearch':setTimeout(()=>search(message),0);return;
      case 'loadWorkspace':case 'storeWorkspace':{
        const snapshot=structuredClone(message);
        queue=queue.then(()=>send(snapshot));return;
      }
      default:send(message);
    }
  };
  window.addEventListener('dragover',e=>{
    if(e.dataTransfer.types.includes('Files'))e.preventDefault();
  });
  window.addEventListener('drop',e=>{
    if(!e.dataTransfer.types.includes('Files'))return;
    e.preventDefault();
    const target=window.canAddSources();
    if(target)index(Array.from(e.dataTransfer.files),false,target);
  });
  window.addEventListener('keydown',e=>{
    if(e.isComposing||e.metaKey||document.querySelector('dialog[open]'))return;
    const key=(e.ctrlKey?'Ctrl+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+e.key.toUpperCase();
    const shortcuts={
      'F1':()=>window.localHelp(),'Alt+N':()=>window.newLocalChat(),
      'Alt+Shift+N':()=>window.localAction('project'),'Ctrl+S':()=>window.saveLocalChat(),
      'Ctrl+O':()=>window.localSources('files'),'Alt+Shift+O':()=>window.localSources('folders'),
      'Alt+L':()=>window.localSources('library'),'Ctrl+K':()=>window.localAction('search'),
      'Ctrl+,':()=>window.localAction('settings'),'Ctrl+Shift+E':()=>window.localAction('export')
    };
    if(Object.hasOwn(shortcuts,key)){
      e.preventDefault();e.stopPropagation();
      if(!e.repeat)shortcuts[key]();
    }
  },true);

  const limits=[
    'Use UTF-8 text, Markdown, CSV, TSV, JSON or common code files. Convert PDFs and office documents to text first.',
    'Select up to 16 sources. The first 2,000 files per folder are considered. Individual files are limited to 2 MiB and the combined library to 32 MiB.',
    'Hidden items, some sensitive filenames and build folders are filtered. Check the selection yourself. Revoke and re-add a source to read recent changes.',
    'Search by keyword or filename, then pin passages for a precise answer. For general questions, automatic selection can include the first excerpt of a file without a keyword match.'
  ];
  const details=document.querySelector('#libraryHelp');
  details.replaceChildren(details.querySelector('summary'));
  for(const text of limits){
    const p=document.createElement('p');p.textContent=text;details.append(p);
  }
  document.querySelector('#deviceStatus + p').textContent=
    'Keep Ollama running locally with cloud features disabled. Manage installed models in Ollama, then refresh here.';
  document.querySelector('#exportStatus').textContent='Download a Markdown copy using your browser.';
  document.querySelector('#selectModels').disabled=true;
  document.querySelector('#resetModels').disabled=true;
  document.querySelectorAll('textarea,input[type=text],input[type=search]').forEach(field=>{
    field.spellcheck=false;field.autocomplete='off';
  });
  window.portableTopics=pages=>{
    const change=(id,fields)=>Object.assign(pages.find(p=>p.id===id),fields);
    change('setup',{title:'Set up Windows or Linux',why:'Keep the launcher window open while you use the app.',steps:[
      'Press Enter in the launcher for a fresh code. If access expires, enter the new code and retry unsaved work.',
      'Start Ollama locally with cloud features disabled and at least one local chat model installed. The app does not download weights.',
      'Open Settings → This computer & local models and click Refresh. A model already loaded by another session can block a new request.',
      'Choose a small local model. Use Model default and 8K context to begin. Enable Remember model in Settings to keep that choice.',
      'Save chats before reloading or closing the tab. Stop the local service with Ctrl+C in the launcher window.'
    ],tags:'setup windows linux python ollama install service terminal launcher local model refresh'});
    change('models',{title:'Choose a local chat model',why:'This edition uses Ollama on this computer.',steps:[
      'Install a local chat model separately in Ollama. Some models only support embeddings or special inputs.',
      'Pick a model in the header. Try Model default if a model does not support switching thinking on or off.',
      'The app estimates available system RAM, including a reserve. Close other jobs, wait for Ollama to unload, or use a smaller model if memory is low.'
    ],tags:'ollama model memory slow unavailable'});
    change('files',{steps:[
      'Press + and select Attach files or Add folder. Choose downloaded text files. A browser folder prompt grants read access in this tab.',
      'Open Library, check the selected sources and search by keyword. Pin up to six excerpts to use those in place of automatic selection.',
      'Ask a specific question. Check citation labels and the actual passages in the reply.',
      'Revoke disconnects that source across chats in the tab. Reloading or closing clears all sources. Answers and citation labels may remain in saved chats.'
    ]});
    change('formats',{steps:limits});
    change('export',{steps:[
      'Use Copy for an answer or Export → Markdown for the full conversation.',
      'Check your browser downloads. Choose a local destination outside synced folders for private content.',
      'Review the document before sharing. Messages from before compaction and citation labels may be included.'
    ],tags:'markdown export copy download document'});
    change('shortcuts',{why:'Use the buttons or these keys. Some browsers reserve shortcuts. Type / to browse skills.'});
    const privacy=pages.find(p=>p.id==='privacy');
    privacy.steps[0]='The library stays in tab memory until you revoke it, reload or close the tab. Only selected excerpts are sent to the local service for replies.';
    privacy.steps.push('Keep the launcher address private. Use a trusted browser without extensions that read your pages. Disable cloud features in Ollama before chatting.');
    return pages;
  };
})();

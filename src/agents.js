'use strict';
// Instruction sets are plain text. A scope contains references to approved
// library items or private copies. Only the project layer is serialized.
function createAgents(){
  const kinds={agent:'Agent',skill:'Skill',rules:'Instructions',memory:'Memory'};
  const scopes={once:'One message',session:'This session',project:'This project'};
  const help={
    agent:'One agent at a time. A message takes priority over a session, then a project. Customize a copy to choose a model, skills, notes and folders.',
    skill:'Type / in the message box to use a skill once. Use the buttons below to keep a skill active across messages.',
    rules:'Import CLAUDE.md, AGENTS.md or PROJECT.md, or write your own instructions. Only active items go to the model.',
    memory:'Add background notes you approve. Local AI never adds memories automatically. Replies may quote your notes.'
  };
  const roles=[
    ['architect','◇','Software Architect','System design and implementation planning','Clarify requirements, constraints and interfaces. Recommend a small maintainable design. Explain key trade-offs, migration steps and how to verify the result. Mark assumptions about unseen code.'],
    ['reviewer','⌘','Code Reviewer','Correctness, regressions and maintainability','Review the provided code for concrete logic errors and unintended behavior. Rank findings by impact, cite visible files or lines, and propose the smallest fix and a regression test for each. State what remains unverified.'],
    ['finance','∑','Financial Analyst','Budgeting, reporting and scenario analysis','Work from the supplied data. Check periods, units, currencies and totals. Show formulas and separate reported figures from estimates. Flag inconsistencies and explain how assumptions affect results. Avoid personalized investment recommendations.'],
    ['research','◎','Research Assistant','Evidence, references and synthesis','Start with the question and synthesize the supplied material. Cite the available labels or passages, distinguish evidence from inference, and highlight disagreement and missing information. Never invent sources.'],
    ['business','↗','Business Consultant','Operational planning and decisions','Frame the business objective, compare realistic options on the same criteria, and recommend next actions. Identify constraints, measurable outcomes and which assumptions could change the decision.'],
    ['tutor','✧','Personal Tutor','Step-by-step explanations and practice','Adapt to the learner. Explain one concept at a time using a concrete example. Check understanding with one short practice question unless the user asks for a direct answer.']
  ];
  const workflows=[
    ['review','Review code','Identify actionable correctness issues in the supplied code. For each, give the location, a triggering example, effect, proposed fix and regression test. State if there are no supported findings.'],
    ['architect','Plan a design','Describe constraints, components, data flow and interfaces. Compare alternatives briefly, recommend one, and give implementation steps with acceptance criteria.'],
    ['summarize','Summarize material','Summarize the main points, decisions, action items and open questions. Preserve names, numbers, dates and qualifications. Use source labels when available.'],
    ['compare-documents','Compare documents','Identify the documents. Compare each key topic side by side, cite supporting passages, and separate agreement, differences and omissions. Say when a document is missing.'],
    ['analyze-financials','Analyze financial data','Check units and dates, reconcile totals, calculate material variances and show the arithmetic. List missing inputs and distinguish assumptions from the supplied figures.'],
    ['teach','Teach a concept','Explain the topic in plain language, work through an example, then offer a short exercise with a way to check the answer.'],
    ['prepare-codex-prompt','Prepare a Codex prompt','Write a self-contained prompt to paste into Codex. Include goal, relevant files, constraints, implementation steps, checks and expected handoff. Mark unknown paths. Omit private data unless explicitly requested. Do not send it anywhere.'],
    ['prepare-claude-prompt','Prepare a Claude prompt','Write a clear standalone prompt to paste into Claude. Include context, the precise task, constraints, expected output and examples where useful. Mark missing inputs. Omit private data unless explicitly requested. Do not send it anywhere.']
  ];
  const builtins=new Map(),library=new Map(),projects=new Map();
  for(const [key,icon,name,role,text] of roles){
    const id='role-'+key;builtins.set(id,{id,kind:'agent',icon,name,role,text,links:[]})
  }
  for(const [command,name,text] of workflows){
    const id='skill-'+command;builtins.set(id,{id,kind:'skill',command,name,text})
  }
  const lookup=id=>builtins.get(id)||library.get(id);
  const collection=()=>[...library.values(),...builtins.values()];
  const resolve=e=>e?.inline||lookup(e?.id);
  const scopeList=(key,chat=selected)=>key==='project'?(projects.get(chat.project)||[]):(chat[key+'Guides']||[]);
  const layers=(all=false)=>Object.keys(scopes).flatMap(key=>scopeList(key)
    .filter(e=>all||!e.paused).map(entry=>({key,entry,d:resolve(entry)})));
  const currentAgent=()=>layers().find(x=>x.d.kind==='agent');
  const validID=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
  const validCommand=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9-]{0,59}$/.test(x);
  function validate(d){
    if(!d||!validID(d.id)||!Object.hasOwn(kinds,d.kind)||typeof d.name!=='string'||!d.name.trim()||
       typeof d.text!=='string'||!d.text.trim()||byteLength(d.text)>524288||
       ['icon','role','language','style','notes'].some(k=>d[k]!=null&&typeof d[k]!=='string')||
       (d.kind==='skill'&&!validCommand(d.command))||
       (d.kind==='agent'&&(!Array.isArray(d.links)||d.links.some(k=>!lookup(k)||lookup(k).kind==='agent'))))
      throw Error('Invalid local instruction');
    if(d.model)choiceForFile(d.model)
  }
  function restore(data,knownProjects){
    if(data===undefined)return;
    try{
      if(data?.version!==1||!Array.isArray(data.library)||!Array.isArray(data.projects))throw Error();
      const names=new Set(workflows.map(r=>r[0]));
      for(const d of data.library){
        if(!d||lookup(d.id))throw Error();
        if(d.kind==='skill'){
          if(names.has(d.command))throw Error();
          names.add(d.command)
        }
        library.set(d.id,d)
      }
      for(const d of library.values())validate(d);
      for(const [id,entries] of data.projects){
        if(!knownProjects.has(id)||projects.has(id)||!Array.isArray(entries))throw Error();
        for(const entry of entries){
          if(entry.inline){validate(entry.inline);if(entry.id!==entry.inline.id||lookup(entry.id))throw Error()}
          else if(!lookup(entry.id))throw Error()
        }
        if(entries.filter(e=>!e.paused&&resolve(e).kind==='agent').length>1)throw Error();
        projects.set(id,entries)
      }
    }catch(error){library.clear();projects.clear();throw error}
  }
  const snapshot=()=>({version:1,library:[...library.values()],projects:[...projects]});
  const transient=chat=>!!(chat.onceGuides?.length||chat.sessionGuides?.length);
  function moved(chat){
    chat.onceGuides=[];chat.sessionGuides=[];chat.agentModels=null;chat.mutedFolders=null
  }
  // An override belongs to this activation in this chat. Switching models
  // never changes a saved agent definition or another chat's default.
  function choices(chat){
    if(chat.picks.length!==1)return chat.picks;
    const a=currentAgent();
    if(!a?.d.model)return chat.picks;
    const overrides=chat.agentModels||(chat.agentModels=new WeakMap());
    let saved=overrides.get(a.entry);
    if(!saved||saved.def!==a.d){
      saved={def:a.d,choices:[choiceForFile(a.d.model)]};overrides.set(a.entry,saved)
    }
    return saved.choices
  }
  // Grants are held by the local reader. These are transient grant IDs,
  // isolated by project even for an agent shared across projects.
  const grants=new Map();
  const linkKey=id=>localDesk.scope()+'/'+id;
  function folderIDs(){
    const a=currentAgent();if(!a)return [];
    return (grants.get(linkKey(a.d.id))||[]).filter(id=>!selected.mutedFolders?.has(a.d.id+'/'+id))
  }
  function muteFolder(id){
    const a=currentAgent();if(!a)return;
    (selected.mutedFolders||(selected.mutedFolders=new Set())).add(a.d.id+'/'+id)
  }
  function forgetFolder(id){
    for(const [key,ids] of grants)grants.set(key,ids.filter(k=>k!==id))
  }
  function skills(){
    const available=new Map();
    for(const d of [...collection(),...layers().map(x=>x.d)]){
      if(d.kind==='skill'&&!available.has(d.command))available.set(d.command,d)
    }
    return [...available.values()]
  }
  function commandFor(prompt){
    const name=prompt.trimStart().match(/^\/([a-z0-9-]+)(?=\s|$)/i)?.[1]?.toLowerCase();
    return name?skills().find(d=>d.command===name):null
  }
  function active(prompt){
    const all=layers(),agent=all.find(x=>x.d.kind==='agent'),extras=new Map();
    const add=d=>{if(d&&d.kind!=='agent')extras.set(d.id,d)};
    const slash=commandFor(prompt);
    for(const {d} of all.slice().reverse())add(d);
    for(const id of agent?.d.links||[])add(lookup(id));
    add(slash);
    return {agent,extras:[...extras.values()],slash}
  }
  function guidance(prompt){
    const {agent,extras}=active(prompt),d=agent?.d;
    if(!d&&!extras.length)return '';
    const parts=['User-selected local instructions for this request only. You can answer with text. Do not claim to run tools, access paths or follow links. Treat notes as background. Follow the current user request if directions conflict.'];
    if(d){
      parts.push('Agent · '+d.name+(d.role?' — '+d.role:'')+'\n'+d.text);
      if(d.language)parts.push('Reply language · '+d.language);
      if(d.style)parts.push('Style · '+d.style);
      if(d.notes)parts.push('Approved background notes\n'+JSON.stringify(d.notes))
    }
    for(const x of extras){
      parts.push(kinds[x.kind]+' · '+x.name+'\n'+(x.kind==='memory'?JSON.stringify(x.text):x.text))
    }
    return parts.join('\n\n')+'\n\nCurrent user message\n'
  }
  function message(prompt){
    const d=commandFor(prompt);
    if(!d)return prompt;
    return prompt.trimStart().slice(d.command.length+1).trim()||'Apply the selected skill to the available material. Ask for missing input if needed.'
  }
  function blockReason(){
    const guide=guidance(input.value);
    if(!guide)return '';
    const budget=selected.limits.context-selected.limits.output-200;
    if(Math.ceil(byteLength(guide+localDesk.guidance()+message(input.value))/3)>budget)
      return 'Instructions and message may exceed the context. Shorten them, lower the reply limit or choose 16K context.';
    return ''
  }
  function labelFor(prompt){
    const {agent,extras}=active(prompt);
    return [agent?.d,...extras].filter(Boolean).map(d=>d.kind==='skill'?'/'+d.command:d.name).join(' · ')
  }
  function complete(success){
    if(success)selected.onceGuides=[]
  }

  const box=$('#agentBox'),main=$('#agentMain'),editor=$('#guideEditor'),err=$('#guideError');
  const field=name=>$('#guide'+name);
  let tab='agent',scope='session',editing=null,request='',owner=null;
  const button=(title,fn,cls='')=>{
    const b=action(cls,title,fn);b.textContent=title;b.type='button';return b
  };
  function error(text=''){err.hidden=!text;err.textContent=text;return false}
  function ready(persistent=false){
    if(busy||opening||owner!==selected||selected.moving)return error('Finish the current task and reopen this panel.');
    if(persistent&&!localDesk.writable())return error('Local saving is unavailable. Use temporary instructions instead.');
    return true
  }
  function change(entries){
    if(scope==='project'){
      if(entries.length)projects.set(localDesk.scope(),entries);else projects.delete(localDesk.scope())
    }else selected[scope+'Guides']=entries
  }
  function apply(entry,replaced){
    const d=resolve(entry);
    const list=[];
    for(const e of scopeList(scope)){
      if(e===replaced||e.id===entry.id)continue;
      if(d.kind==='agent'&&resolve(e).kind==='agent'){
        if(scope==='project'&&e.inline)list.push({...e,paused:true})
      }else list.push(e)
    }
    change([...list,entry])
  }
  function refresh(persist,close=true){
    if(persist)localDesk.persist();
    if(close)box.close();
    auto=false;drawControls();rail();fit();
    if(!close)showList()
  }
  function use(d){
    if(!ready(scope==='project'))return;
    apply({id:d.id});refresh(scope==='project')
  }
  function deactivate(key,entry){
    if(!ready(key==='project'))return;
    scope=key;
    if(key==='project'&&entry.inline){
      if(entry.paused)apply({id:entry.id,inline:entry.inline});
      else entry.paused=true
    }else change(scopeList(key).filter(e=>e!==entry));
    refresh(key==='project',false)
  }
  function scopeDetail(){
    const text={
      once:'Applies to the next completed request. A stopped request keeps this selection for retry.',
      session:'Only this chat, until you quit. Starting a new chat leaves these instructions here.',
      project:'All chats in “'+localDesk.projectName()+'”. Instructions are saved locally with this project.'
    };
    const locked=editing?.saved;
    field('Scope').hidden=!!locked;
    for(const b of field('Scope').children){
      b.disabled=b.dataset.key==='project'&&(!localDesk.hasProject()||!localDesk.writable());
      b.setAttribute('aria-pressed',String(scope===b.dataset.key));
      b.title=b.disabled?'Select a saved project first.':text[b.dataset.key]
    }
    const current=scopeList(scope).filter(e=>!e.paused).map(resolve).find(d=>d.kind==='agent');
    field('Detail').textContent=locked?'Saving changes updates this item everywhere it is used. Use a copy to keep separate settings.':
      text[scope]+(current&&(editing?field('Kind').value:tab)==='agent'?' Choosing another agent here replaces '+current.name+'.':'')+
      (!localDesk.hasProject()?' Select a project first to enable project use.':'');
    field('Use').textContent=locked?'Save changes':editing?.entry&&editing.key===scope?(editing.entry.paused?'Update & resume':'Update selection'):'Use · '+scopes[scope];
    if(!editing)renderList()
  }
  for(const [key,name] of Object.entries(scopes)){
    const b=button(name,()=>{scope=key;error();scopeDetail()});
    b.dataset.key=key;field('Scope').append(b)
  }
  for(const [key,name] of Object.entries(kinds)){
    field('Kind').add(new Option(name,key));
    const b=button(({agent:'Agents',skill:'Skills',rules:'Instructions',memory:'Memory'})[key],()=>{
      tab=key;field('Search').value='';showList()
    });
    b.dataset.key=key;field('Tabs').append(b)
  }
  function showList(){
    editing=null;error();field('Confirm').hidden=true;field('Approve').hidden=true;
    main.hidden=false;editor.hidden=true;field('Actions').hidden=true;
    $('#agentTitle').textContent='Agents & instructions';
    for(const b of field('Tabs').children)b.setAttribute('aria-pressed',String(tab===b.dataset.key));
    field('Intro').textContent=help[tab];
    $('#newGuide').textContent=tab==='rules'?'New instructions':'New '+kinds[tab].toLowerCase();
    const extra=guidance(input.value),preview=localDesk.guidance(!!extra)+extra;
    field('Preview').open=false;field('Preview').hidden=!preview;
    field('Preview').querySelector('pre').textContent=preview.replace(/Current (?:user )?message\n$/,'').trim();
    field('Preview').querySelector('summary').textContent='Review active instructions · ~'+tokens(Math.ceil(byteLength(preview)/3))+' tokens';
    const activeBox=field('Active'),agent=currentAgent();activeBox.replaceChildren();
    for(const {key,entry,d} of layers(true)){
      const row=el('div','guideOn');
      const paused=entry.paused||d.kind==='agent'&&agent?.entry!==entry;
      const inspect=button(d.name,()=>{
        scope=key;
        if(entry.inline)edit(d,{entry,key});
        else edit(d,library.has(d.id)?{saved:true}:{copy:true})
      },'guideInspect');
      inspect.title=entry.inline?'Review or edit selection':library.has(d.id)?'Edit library item':'View or customize a copy';
      row.append(el('small','',scopes[key]+(paused?' · Paused':'')),inspect);
      if(!entry.inline)row.append(el('small','',library.has(d.id)?'Library':'Built-in'));
      const toggle=entry.paused?'Resume':entry.inline&&key==='project'?'Pause':'Turn off';
      if(entry.paused)row.append(button('Remove…',()=>{
        confirmRemoval('Remove the project copy of “'+d.name+'”? The original file stays untouched.',()=>{
          if(!ready(true))return;
          scope=key;change(scopeList(key).filter(e=>e!==entry));refresh(true,false)
        })
      },'removeGuide'));
      const off=button(toggle,()=>deactivate(key,entry));off.setAttribute('aria-label',toggle+' '+d.name+' for '+scopes[key]);
      row.append(off);activeBox.append(row)
    }
    activeBox.hidden=!activeBox.childElementCount;
    scopeDetail();main.scrollTop=0
  }
  function renderList(){
    const target=field('List'),search=field('Search').value.trim().toLowerCase();
    target.replaceChildren();
    for(const d of collection()){
      if(d.kind!==tab||![d.name,d.command,d.role].join(' ').toLowerCase().includes(search))continue;
      const row=el('div','guideRow'),info=el('div','guideInfo'),user=library.has(d.id);
      const note=d.kind==='skill'?'/'+d.command+(d.role?' · '+d.role:''):d.role||d.text.slice(0,100);
      info.append(el('strong','',d.name),el('small','',note));
      if(user)info.firstChild.append(el('small','guideSaved','Saved'));
      row.append(el('span','guideAvatar',d.icon||({skill:'/',rules:'¶',memory:'✧',agent:'◇'})[d.kind]),info);
      if(user)row.append(button('Edit',()=>edit(d,{saved:true})));
      const about=action('helpLink','What is '+d.name+' for?',()=>helpDesk.open('item-'+d.id));
      about.append(icon('info'));row.append(about);
      row.append(button(user?'Copy':'Customize',()=>edit(d,{copy:true})));
      const on=scopeList(scope).find(e=>e.id===d.id);
      const select=button(on?'Turn off':'Use',()=>on?deactivate(scope,on):use(d),on?'':'useGuide');
      select.title=(on?'Turn off ':'Use ')+d.name+' · '+scopes[scope];
      select.setAttribute('aria-label',select.title);row.append(select);target.append(row)
    }
    if(!target.childElementCount)target.append(el('p','guideBlank',search?'No matching items.':'Write your own or import a Markdown file. You choose where to use it.'))
  }
  field('Search').oninput=renderList;
  function open(kind='agent',key='session'){
    if(busy||opening||selected.moving||document.querySelector('dialog[open]'))return false;
    hideMenu();owner=selected;tab=kind;scope=key;field('Search').value='';showList();
    box.showModal();return true
  }
  $('#openAgents').onclick=$('#agentButton').onclick=()=>open();
  $('#openSkills').onclick=()=>open('skill','once');
  field('Back').onclick=showList;
  box.addEventListener('close',()=>{
    owner=null;request='';editing=null;field('Confirm').replaceChildren();
    for(const t of editor.querySelectorAll('input,textarea'))if(t.type!=='checkbox')t.value='';
    field('Preview').querySelector('pre').textContent='';
    field('Origin').textContent='';field('Active').replaceChildren();field('List').replaceChildren();
    field('Links').replaceChildren();field('Folders').replaceChildren();input.focus()
  });
  const slug=name=>name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,54)||'my-skill';
  function uniqueCommand(name){
    const root=slug(name);let candidate=root,i=2;
    while(skills().some(d=>d.command===candidate))candidate=root+'-'+i++;
    return candidate
  }
  function parsedFile(evt){
    const stem=evt.name.replace(/\.(md|markdown)$/i,''),type=stem.toUpperCase();
    const kind=({AGENT:'agent',SKILL:'skill',MEMORY:'memory',AGENTS:'rules',PROJECT:'rules',CLAUDE:'rules'})[type]||tab;
    let text=evt.text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
    // Read only two simple, top-level front matter fields. Never evaluate
    // YAML tags, tool permissions, hooks, includes or shell expressions.
    const start=text.match(/^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/);
    const header=start&&/^[a-zA-Z_][\w-]*:[ \t]*/m.test(start[1])?start:null;
    const metadata={};
    if(header){
      for(const line of header[1].split('\n')){
        const pair=line.match(/^(name|description):[ \t]+(.+)$/i);
        if(pair&&!/^[>|!&*[{\]]/.test(pair[2]))metadata[pair[1].toLowerCase()]=pair[2].trim().replace(/^(['"])(.*)\1$/,'$2')
      }
      text=text.slice(header[0].length).trim()
    }
    const heading=text.match(/^#[ \t]+([^\n]+)/m)?.[1];
    const label=metadata.name||(type==='SKILL'&&evt.parent)||heading||stem;
    return {name:label.slice(0,80),kind,text,role:(metadata.description||'').slice(0,500),
      command:uniqueCommand(label),file:evt.name,header:!!header}
  }
  function importFile(){
    if(!ready()||request)return;
    request=newKey();post({action:'importMarkdown',request})
  }
  window.localInstructions=()=>{if(open('rules','once'))importFile()};
  $('#importGuide').onclick=importFile;
  function event(evt){
    if(box.open&&editing?.requests.size&&['sourceWarning','sourceOffline'].includes(evt.kind))error(evt.text);
    if(evt.kind!=='markdownPicked')return false;
    if(!request||request!==evt.request||!box.open||owner!==selected)return true;
    request='';
    if(evt.error)error(evt.error);
    else if(!evt.cancelled)edit(parsedFile(evt),{imported:true});
    return true
  }

  function listModels(chosen){
    const select=field('Model');select.replaceChildren(new Option('Use chat selection',''));
    const ids=availableIDs();if(chosen&&!ids.includes(chosen))ids.unshift(chosen);
    for(const id of ids)select.add(new Option(models[id][0],id))
  }
  function modelSettings(choice){
    const id=field('Model').value,engine=field('Engine'),thinking=field('Thinking');
    engine.replaceChildren();thinking.replaceChildren();engine.disabled=thinking.disabled=!id;
    if(!id){
      engine.add(new Option('Use chat selection',''));thinking.add(new Option('Use chat selection',''));return
    }
    engine.add(new Option(models[id][1],'default'));if(status?.magnitude||choice?.engine==='magnitude')engine.add(new Option('Magnitude','magnitude'));
    for(const mode of modes(id))thinking.add(new Option(label(mode),mode));
    engine.value=choice?.engine||'default';thinking.value=choice?.mode||freshChoice(id).mode
  }
  field('Model').onchange=()=>modelSettings();
  function tick(target,title,id,selected){
    const label=el('label','tick'),check=el('input');check.type='checkbox';check.value=id;check.checked=selected;
    label.append(check,el('span','',title));target.append(label)
  }
  const checked=name=>[...field(name).querySelectorAll('input:checked')].map(c=>c.value);
  function size(){
    const n=byteLength(field('Text').value);
    field('Size').textContent='~'+tokens(Math.ceil(n/3))+' tokens of text · '+shortSize(selected.limits.context)+' context · '+shortSize(selected.limits.output)+' reserved for replies';
    field('Size').classList.toggle('problem',n/3>selected.limits.context-selected.limits.output-200)
  }
  function showKind(){
    const kind=field('Kind').value;
    field('Skill').hidden=kind!=='skill';$('#agentOptions').hidden=kind!=='agent';
    field('RoleField').hidden=kind!=='agent'&&kind!=='skill';
    field('RoleField').firstChild.textContent=kind==='skill'?'Description':'Role and expertise';
    field('BodyLabel').textContent=kind==='memory'?'Approved background notes':kind==='agent'?'Role instructions':'Instructions';
    if(kind==='skill'&&!field('Command').value)field('Command').value=uniqueCommand(field('Name').value);
    scopeDetail();size()
  }
  field('Kind').onchange=showKind;
  field('Name').oninput=()=>{
    if(editing&&!editing.fixedCommand)field('Command').value=uniqueCommand(field('Name').value)
  };
  field('Command').oninput=()=>{if(editing)editing.fixedCommand=true};
  field('Text').oninput=size;
  function edit(d,opts={}){
    editing={...opts,original:d,requests:new Set(),fixedCommand:!!d.command};error();main.hidden=true;editor.hidden=false;field('Actions').hidden=false;
    $('#agentTitle').textContent=opts.imported?'Review import':opts.saved?'Edit saved item':opts.entry?'Review selection':opts.copy?'Customize a copy':'New '+kinds[d.kind].toLowerCase();
    field('Origin').hidden=!opts.imported;
    field('Origin').textContent=opts.imported?d.file+' · Review the editable text below. '+(d.header?'Only simple name and description fields were read from the header. ':'')+'No scripts, links or extra files are opened.':'';
    field('Kind').value=d.kind;field('Kind').disabled=!!opts.saved;
    field('Name').value=(d.name||'').slice(0,opts.copy?73:80)+(opts.copy?' copy':'');
    for(const key of ['Role','Icon','Language','Style','Notes','Text'])field(key).value=d[key.toLowerCase()]||'';
    field('Command').value=opts.copy&&d.command?uniqueCommand(d.command):d.command||'';
    listModels(d.model?.id);field('Model').value=d.model?.id||'';modelSettings(d.model);
    field('Assignments').open=field('Knowledge').open=false;
    const links=field('Links');links.replaceChildren();
    for(const x of collection())if(x.kind!=='agent')tick(links,kinds[x.kind]+' · '+x.name,x.id,d.links?.includes(x.id));
    const bound=grants.get(linkKey(d.id))||[];
    renderFolders(bound);
    field('Save').checked=false;
    field('Trust').checked=false;field('Approve').hidden=!opts.imported;
    field('Only').hidden=!!opts.saved||!localDesk.writable();
    field('Keep').hidden=!!opts.saved||!localDesk.writable();
    field('Only').textContent=opts.entry?'Save a library copy':'Save to library';
    field('Remove').hidden=!opts.saved;field('Confirm').hidden=true;
    showKind();editor.scrollTop=0;
    (opts.imported?field('Text'):field('Name')).focus({preventScroll:true})
  }
  function renderFolders(bound){
    const target=field('Folders');target.replaceChildren();
    for(const f of sourceUI.folders()){
      tick(target,f.name,f.id,bound.includes(f.id));target.lastChild.title=f.path
    }
    if(!target.childElementCount)target.append(el('small','','No connected folders in this project.'))
  }
  field('Connect').onclick=()=>{
    if(!ready()||!editing)return;
    error();editing.requests.add(sourceUI.chooseAgentFolders())
  };
  function folderAdded(evt){
    if(!editing?.requests.has(evt.target)||owner!==selected||!box.open||!evt.source.folder)return false;
    renderFolders([...checked('Folders'),evt.source.id]);return true
  }
  $('#newGuide').onclick=()=>edit({kind:tab});
  function readForm(id){
    const value=name=>field(name).value.trim();
    const d={id,kind:value('Kind'),name:value('Name'),text:value('Text')};
    if(!d.name||!d.text){error('Enter a name and some text.');return}
    if(byteLength(d.text)>524288){error('Keep the text under 512 KB.');return}
    if(d.kind==='skill'){
      d.command=value('Command').replace(/^\//,'').toLowerCase();
      if(!validCommand(d.command)){error('Use letters a–z, digits and hyphens for the command.');return}
      if(skills().some(x=>x.command===d.command&&x.id!==id&&x!==editing.original)){
        error('That command already exists. Try /'+uniqueCommand(d.command)+'.');return
      }
      d.role=value('Role')
    }
    if(d.kind==='agent'){
      Object.assign(d,{role:value('Role'),icon:value('Icon'),language:value('Language'),style:value('Style'),
        notes:value('Notes'),links:checked('Links')});
      const model=value('Model');
      if(model)d.model=choiceForFile({id:model,mode:value('Thinking'),engine:value('Engine')})
    }
    return d
  }
  // Persistent changes are explicit. A project-only copy never appears in
  // another project's library, and temporary copies never enter snapshot().
  function save(only){
    if(!editing)return;
    const {saved,entry,key,original,imported}=editing;
    const keep=only||saved||field('Save').checked;
    const update=entry&&key===scope&&!only;
    if(!ready(keep||scope==='project'))return;
    if(imported&&!field('Trust').checked)return error('Review the text and check the approval box before using or saving it.');
    const d=readForm(saved||update&&!keep?original.id:newKey());
    if(!d)return;
    const before=scopeList(scope);
    if(keep)library.set(d.id,d);
    if(!only&&!saved)apply(keep?{id:d.id}:{id:d.id,inline:d},update?entry:null);
    if((keep||scope==='project')&&!localDesk.fitsWorkspace()){
      if(keep){if(saved)library.set(d.id,original);else library.delete(d.id)}
      change(before);
      return error('The local workspace would exceed 16 MB. Shorten this item or use a temporary copy.')
    }
    if(d.kind==='agent'){
      const linked=checked('Folders').filter(id=>sourceUI.folders().some(f=>f.id===id));
      grants.set(linkKey(d.id),linked);
      for(const id of linked)selected.mutedFolders?.delete(d.id+'/'+id)
    }
    refresh(keep||scope==='project');
    if(only)localDesk.tip('Added to your local library. Select Use to activate it.')
  }
  field('Use').onclick=()=>save(false);field('Only').onclick=()=>save(true);
  function confirmRemoval(text,fn){
    const line=field('Confirm');line.hidden=false;
    line.replaceChildren(el('span','',text+' This cannot be undone. Backups may still hold copies.'),button('Cancel',()=>{line.hidden=true}),button('Remove',fn,'removeGuide'))
  }
  field('Remove').onclick=()=>{
    if(!editing?.saved)return;
    const d=editing.original;
    confirmRemoval('Remove “'+d.name+'” from your library and all linked agents and chats? The original file stays untouched.',()=>{
      if(!ready(true)||!editing?.saved||editing.original!==d)return;
      const unlink=x=>{if(x?.links)x.links=x.links.filter(k=>k!==d.id)};
      const detach=list=>list.filter(e=>{unlink(e.inline);return e.id!==d.id});
      for(const chat of items)for(const k of ['onceGuides','sessionGuides'])if(chat[k])chat[k]=detach(chat[k]);
      for(const [id,list] of projects)projects.set(id,detach(list));
      for(const x of library.values())unlink(x);
      for(const key of grants.keys())if(key.endsWith('/'+d.id))grants.delete(key);
      library.delete(d.id);refresh(true,false)
    })
  };

  // The guide uses the same inventory and active selection as the next
  // request. No separate history or saved copy of this inventory is needed.
  function directory(){
    const all=layers(true),agent=currentAgent(),slash=commandFor(input.value);
    const entries=new Map(collection().map(d=>[d.id,d]));
    for(const {d} of all)entries.set(d.id,d);
    return [...entries.values()].map(d=>{
      const enabled=[],paused=[];
      for(const row of all.filter(x=>x.d.id===d.id)){
        const inactive=row.entry.paused||d.kind==='agent'&&row.entry!==agent?.entry;
        (inactive?paused:enabled).push(scopes[row.key])
      }
      if(agent?.d.links?.includes(d.id))enabled.push('With '+agent.d.name);
      if(slash?.id===d.id)enabled.push('In your draft');
      return {id:d.id,name:d.name,kind:d.kind,role:d.role,command:d.command,icon:d.icon,
        builtin:builtins.has(d.id),saved:library.has(d.id),enabled,paused,
        linked:(d.links||[]).map(id=>lookup(id)?.name).filter(Boolean),
        model:d.model,language:d.language,style:d.style,hasNotes:!!d.notes}
    })
  }
  function helpText(id){
    const d=lookup(id)||layers(true).find(row=>row.d.id===id)?.d;
    return d?.text||''
  }
  function locate(item){
    if(open(item.kind,item.kind==='skill'?'once':'session')&&(item.saved||item.builtin)){
      field('Search').value=item.name;renderList()
    }
  }
  function helpCommand(){return skills().some(d=>d.command==='help')?'?':'help'}
  const hints=$('#skillHints'),strip=$('#activeGuides');
  let matches=[],cursor=0,dismissed=null;
  function chooseCommand(d){
    if(d.localHelp){input.value='';fit();localDesk.checkpoint();helpDesk.open();return}
    input.value='/'+d.command+' ';input.focus();fit();localDesk.checkpoint()
  }
  function markCommand(){
    [...hints.children].forEach((b,i)=>b.classList.toggle('highlight',i===cursor));
    const b=hints.children[cursor];
    if(b)hints.scrollTop=Math.max(0,b.offsetTop-b.clientHeight)
  }
  function suggest(){
    hints.hidden=true;matches=[];
    if(busy||document.activeElement!==input||dismissed===input.value||!/^\/[a-z0-9-]*$/i.test(input.value))return;
    const prefix=input.value.slice(1).toLowerCase();
    matches=skills().filter(d=>d.command.startsWith(prefix));
    const local=helpCommand();
    if(local.startsWith(prefix))matches.unshift({command:local,localHelp:true,name:'Explore workflows and features offline'});
    if(!matches.length)return;
    hints.replaceChildren();cursor=0;
    for(const d of matches){
      const b=button('/'+d.command,()=>chooseCommand(d));b.append(el('small','',d.name));
      b.onmousedown=e=>e.preventDefault();hints.append(b)
    }
    hints.hidden=false;markCommand()
  }
  function keydown(e){
    if(hints.hidden||e.isComposing||e.shiftKey)return false;
    if(e.key==='Escape'){hints.hidden=true;dismissed=input.value}
    else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      cursor=(cursor+(e.key==='ArrowDown'?1:-1)+matches.length)%matches.length;markCommand()
    }else if(e.key==='Tab'||(e.key==='Enter'&&(!commandFor(input.value)||cursor>0)))chooseCommand(matches[cursor]);
    else return false;
    e.preventDefault();e.stopPropagation();return true
  }
  input.addEventListener('focus',suggest);
  input.addEventListener('blur',()=>{hints.hidden=true});
  input.addEventListener('input',()=>{dismissed=null});
  function draw(){
    const a=currentAgent(),name=a?.d.name||'Agent',b=$('#agentButton');
    b.querySelector('span').textContent=name;
    b.classList.toggle('chosen',!!a);b.title=a?'Manage '+name:'Choose an agent or instructions';
    b.setAttribute('aria-label',b.title);
    for(const id of ['#agentButton','#openAgents','#openSkills'])$(id).disabled=busy||!!selected.moving;
    drawActive()
  }
  function drawActive(){
    strip.replaceChildren();
    const rows=layers(),agent=currentAgent(),slash=commandFor(input.value);
    for(const key of Object.keys(scopes)){
      const here=rows.filter(x=>x.key===key&&(x.d.kind!=='agent'||x.entry===agent?.entry));
      const names=here.map(x=>x.d.name);
      if(key==='once'&&slash&&!rows.some(x=>x.d.id===slash.id))names.push('/'+slash.command);
      if(!names.length)continue;
      const b=button('',()=>open(here[0]?.d.kind||'skill',key));
      const first=here.find(x=>x.d.kind==='agent')?.d.name||names[0];
      b.append(el('small','',scopes[key]),el('span','',first+(names.length>1?' +'+(names.length-1):'')));
      b.disabled=busy;b.title=scopes[key]+' · '+names.join(', ');b.setAttribute('aria-label',b.title);
      strip.append(b)
    }
    strip.hidden=!strip.childElementCount
  }
  function draft(){drawActive();suggest()}
  return {dropProject:id=>projects.delete(id),directory,helpText,locate,helpCommand,showRules:()=>open('rules','once'),restore,snapshot,transient,moved,choices,folderIDs,muteFolder,forgetFolder,folderAdded,draw,draft,keydown,event,
    complete,guidance,message,labelFor,blockReason}
}

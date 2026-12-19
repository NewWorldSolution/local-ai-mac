'use strict';
// Workspace data is separate from transcripts. A project ID associates chats
// and user-authored guidance. No path, library grant or source excerpt is saved here.
function projectRemoval(){
  let pending='';
  return {
    active:()=>!!pending,
    begin(id){if(pending)return false;pending=id;return true},
    fields:()=>pending?{removal:true,projectID:pending}:{},
    stored(id){if(!pending||pending!==id)return false;pending='';return true}
  }
}
function createWorkspace(){
  const removal=projectRemoval();
  let removalWarning='';
  const projects=new Map(),unopenedDrafts=new Map();
  const validID=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
  const scope=()=>selected?.project||'';
  const project=()=>projects.get(scope());
  const projectName=id=>id?(projects.get(id)?.name||'Unlinked project'):'No project';
  const prefsBox=$('#settingsBox'),projectBox=$('#projectBox'),findBox=$('#searchBox'),exportBox=$('#exportBox');
  let prefs={theme:'system',size:15,remember:false,automatic:false,recover:false};
  let ready=false,writable=false,archive=false,editing='',projectModel=null;
  let searchKey='',searchTimer=null,searchHits=[],jump=null,tipTimer=null,runEstimate=0;
  let globalDefaults=null,activeProject=null;
  const empty=()=>!document.querySelector('dialog[open]');
  const idle=()=>!busy&&!opening&&empty();
  function tip(text){
    clearTimeout(tipTimer);
    const t=$('#toast');t.hidden=false;t.textContent=text;
    tipTimer=setTimeout(()=>{t.hidden=true},4600)
  }
  function defaultProfile(){
    return {single:dup(preferred),pair:dup(pair),limits:dup(defaults)}
  }
  function currentProfile(){
    const profile=defaultProfile();
    if(duo()){profile.pair=dup(pick());profile.single=dup(pick()[0])}
    else profile.single=dup(pick()[0]);
    profile.limits=dup(selected.limits);
    return profile
  }
  function profileOrNull(data){
    try{
      if(!data||!Array.isArray(data.pair)||data.pair.length!==2)return null;
      return {single:choiceForFile(data.single),pair:data.pair.map(choiceForFile),limits:restoredLimits(data.limits)}
    }catch{return null}
  }
  function options(selector,id,all=false){
    const select=$(selector);
    select.replaceChildren();
    function add(value,caption){const o=el('option','',caption);o.value=value;select.append(o)}
    if(all)add('*','All projects');
    add('','No project');
    const groups=['Pinned','Projects','Archived'];
    for(let n=0;n<3;n++){
      const group=document.createElement('optgroup');group.label=groups[n];
      for(const p of [...projects.values()].filter(p=>(p.archived?2:p.pinned?0:1)===n).sort((a,b)=>a.name.localeCompare(b.name))){
        const o=el('option','',p.name);o.value=p.id;group.append(o)
      }
      if(group.childElementCount)select.append(group)
    }
    if(id&&id!=='*'&&!projects.has(id))add(id,'Unlinked project');
    select.value=id
  }
  const darkMode=window.matchMedia('(prefers-color-scheme: dark)');
  function palette(){
    const dark=prefs.theme==='dark'||prefs.theme==='system'&&darkMode.matches;
    document.documentElement.dataset.palette=dark?'dark':'light'
  }
  darkMode.addEventListener('change',palette);
  function appearance(){
    palette();
    document.documentElement.dataset.theme=prefs.theme;
    document.documentElement.style.setProperty('--reading',prefs.size+'px');
    post({action:'appearance',theme:prefs.theme})
  }
  function restoreDraft(d){
    if(!d||typeof d.text!=='string'||!d.text.trim())return;
    if(validID(d.saved)){unopenedDrafts.set(d.saved,d);return}
    const picks=d.picks.map(choiceForFile);
    if(picks.length!==1&&picks.length!==2)return;
    items.push({turns:[],picks,limits:restoredLimits(d.limits),draft:d.text,
      project:projects.has(d.project)?d.project:'',autoEligible:prefs.automatic,recovered:true})
  }
  function load(state){
    if(ready)return;
    ready=true;
    if(!state){storageWarning('Workspace unavailable. Your saved settings have been left untouched.');return}
    const s=state.settings||{};
    prefs={theme:['system','dark','light'].includes(s.theme)?s.theme:'system',size:[13,15,17,19].includes(s.size)?s.size:15,
      remember:s.remember===true,automatic:s.automatic===true,recover:s.recover===true};
    globalDefaults=prefs.remember?profileOrNull(s.profile):null;
    for(const p of state.projects||[]){
      if(!p||!validID(p.id)||typeof p.name!=='string'||!p.name.trim()||projects.has(p.id)||
        !['guide','notes','starter'].every(k=>typeof p[k]==='string')){
        storageWarning('One project is unreadable. Workspace changes are disabled to preserve your records.');return
      }
      const tasks=Array.isArray(p.tasks)?p.tasks.filter(t=>t&&typeof t.text==='string').map(t=>({text:t.text,done:t.done===true})):[];
      projects.set(p.id,{id:p.id,name:p.name,guide:p.guide,notes:p.notes,starter:p.starter,tasks,
        pinned:p.pinned===true,archived:p.archived===true,profile:profileOrNull(p.profile)})
    }
    try{agentDesk.restore(state.agents,projects)}catch{
      storageWarning('Your instructions could not be opened. Workspace changes are disabled to preserve your records.');return
    }
    if(prefs.recover){
      for(const d of state.drafts||[]){
        try{restoreDraft(d)}catch{storageWarning('A recovered draft could not be opened. Check your workspace backup.');return}
      }
    }
    if(globalDefaults){
      preferred=dup(globalDefaults.single);pair=dup(globalDefaults.pair);defaults=dup(globalDefaults.limits);
      if(auto&&!selected.turns.length&&!busy&&!selected.saved){
        selected.picks=dup(duo()?pair:[preferred]);selected.limits=dup(defaults);auto=false
      }
    }
    if(!selected.saved&&!selected.turns.length)selected.autoEligible=prefs.automatic;
    if((state.drafts||[]).length||projects.size)document.body.classList.remove('hide');
    for(const entry of library.values())if(!projects.has(entry.project))entry.project='';
    writable=true;appearance();rail();drawControls();fit()
  }
  function workspaceState(){
    const drafts=[];
    if(prefs.recover){
      for(const d of unopenedDrafts.values())drafts.push({saved:d.saved,text:d.text});
      for(const chat of items){
        const text=(chat===selected?input.value:chat.draft)||chat.inFlight||'';
        if(!text.trim())continue;
        if(chat.saved)drafts.push({saved:chat.saved.id,text});
        else drafts.push({project:chat.project||'',text,picks:chat.picks.map(choiceForFile),limits:chat.limits})
      }
    }
    return {version:1,agents:agentDesk.snapshot(),settings:{...prefs,profile:prefs.remember?globalDefaults:null},
      projects:[...projects.values()],drafts}
  }
  function store(draftOnly=false){
    if(!ready||!writable||draftOnly&&!prefs.recover)return;
    post({action:'storeWorkspace',draftOnly,...removal.fields(),state:workspaceState()})
  }
  function changedChoices(){
    if(!prefs.remember||!writable)return;
    globalDefaults=globalDefaults||defaultProfile();
    if(duo())globalDefaults.pair=dup(pick());else globalDefaults.single=dup(selected.picks[0]);
    globalDefaults.limits=dup(selected.limits);store()
  }
  function newProfile(id,withDraft){
    if(withDraft)return {single:dup(preferred),pair:dup(pair),limits:dup(selected.limits)};
    return dup(projects.get(id)?.profile||globalDefaults||defaultProfile())
  }
  function settings(){
    if(!idle())return;
    hideMenu();
    $('#devicePanel').open=!!offline||!!status?.setup;
    deviceInfo();
    $('#theme').value=prefs.theme;$('#fontSize').value=String(prefs.size);
    $('#autoStore').checked=prefs.automatic;$('#recover').checked=prefs.recover;$('#persistPicks').checked=prefs.remember;
    $('#sampleText').style.fontSize=prefs.size+'px';prefsBox.showModal()
  }
  $('#fontSize').onchange=()=>{$('#sampleText').style.fontSize=$('#fontSize').value+'px'};
  $('#prefsForm').onsubmit=e=>{
    e.preventDefault();
    if(!writable){prefsBox.close();storageWarning('Cannot save settings. Check the local workspace.');return}
    const remember=$('#persistPicks').checked,automatic=$('#autoStore').checked;
    if(remember&&!prefs.remember){
      globalDefaults=currentProfile();
      if(!duo())globalDefaults.single=dup(selected.picks[0])
    }
    if(!remember)globalDefaults=null;
    prefs={theme:$('#theme').value,size:Number($('#fontSize').value),remember,automatic,recover:$('#recover').checked};
    if(!prefs.recover)unopenedDrafts.clear();
    for(const chat of items)if(!chat.turns.length||!prefs.automatic)chat.autoEligible=prefs.automatic;
    appearance();store();prefsBox.close();rail();fit()
  };
  function projectSize(){
    const n=byteLength($('#projectGuide').value.trim())+byteLength($('#projectNotes').value.trim());
    $('#projectBudget').textContent=tokens(n)+' / 3,000 bytes of shared context';
    $('#projectBudget').classList.toggle('problem',n>3000);
    $('#projectApply').disabled=n>3000||!$('#projectName').value.trim()
  }
  function showModel(){
    const m=projectModel.single;
    $('#projectChoiceLabel').textContent='Start with '+models[m.id][0]+' · '+engineName(m)+' · '+label(m.mode)+' · '+shortSize(projectModel.limits.context)+' context'
  }
  function tasksFromForm(){
    return [...$('#taskRows').children].map(row=>({text:row.querySelector('input[type=text]').value.trim(),
      done:row.querySelector('input[type=checkbox]').checked})).filter(t=>t.text)
  }
  function taskTitle(){
    const tasks=tasksFromForm();
    $('#taskTitle').textContent=tasks.length?'Project checklist · '+tasks.filter(t=>!t.done).length+' open of '+tasks.length:'Project checklist'
  }
  function taskRow(task){
    const row=el('div','taskRow'),check=el('input'),text=el('input');
    check.type='checkbox';check.checked=task?.done||false;check.setAttribute('aria-label','Task complete');
    text.type='text';text.maxLength=250;text.placeholder='Next task';text.value=task?.text||'';
    text.setAttribute('aria-label','Task description');text.autocomplete='off';
    text.oninput=check.onchange=taskTitle;
    text.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(text.value.trim())taskRow()}};
    row.append(check,text);$('#taskRows').append(row);
    if(!task)text.focus()
  }
  $('#addTask').onclick=()=>taskRow();
  $('#pinProject').onchange=()=>{if($('#pinProject').checked)$('#archiveProject').checked=false};
  $('#archiveProject').onchange=()=>{if($('#archiveProject').checked)$('#pinProject').checked=false};
  function manage(create,checklist=false){
    if(!idle())return;
    if(!writable){storageWarning('Projects are unavailable until the local workspace is loaded.');return}
    hideMenu();
    const p=create?null:project();
    editing=p?.id||'';$('#deleteProject').hidden=!editing;
    $('#projectTitle').textContent=p?'Manage project':'New project';
    $('#projectApply').textContent=p?'Save project':'Create project';
    $('#projectName').value=p?.name||'';$('#projectGuide').value=p?.guide||'';
    $('#projectNotes').value=p?.notes||'';$('#projectStarter').value=p?.starter||'';
    $('#pinProject').checked=!!p?.pinned;$('#archiveProject').checked=!!p?.archived;
    $('#taskList').open=checklist;$('#taskRows').replaceChildren();for(const t of p?.tasks||[])taskRow(t);
    taskTitle();
    $('#projectChoice').checked=!!p?.profile;projectModel=dup(p?.profile||currentProfile());
    $('#projectExtra').open=false;$('#projectError').textContent='';
    showModel();projectSize();projectBox.showModal();projectBox.scrollTop=0;
    if(checklist)$('#taskList').scrollIntoView({block:'center'});else $('#projectName').focus()
  }
  for(const id of ['#projectName','#projectGuide','#projectNotes'])$(id).oninput=projectSize;
  $('#useCurrent').onclick=()=>{projectModel=currentProfile();$('#projectChoice').checked=true;showModel()};
  $('#projectForm').onsubmit=e=>{
    e.preventDefault();
    const name=$('#projectName').value.trim(),id=editing||newKey();
    if(!name||$('#projectApply').disabled)return;
    if([...projects.values()].some(p=>p.id!==id&&p.name.toLocaleLowerCase()===name.toLocaleLowerCase())){
      $('#projectError').textContent='Choose a different project name.';return
    }
    projects.set(id,{id,name,tasks:tasksFromForm(),pinned:$('#pinProject').checked,archived:$('#archiveProject').checked,guide:$('#projectGuide').value.trim(),notes:$('#projectNotes').value.trim(),
      starter:$('#projectStarter').value.trim(),profile:$('#projectChoice').checked?projectModel:null});
    store();projectBox.close();document.body.classList.remove('hide');
    if(!editing){auto=false;start(false,false,id)}
    else {drawControls();rail()}
  };
  function guidance(more=false){
    const p=project();
    if(!p||!p.guide&&!p.notes)return '';
    return (p.guide?'Project instructions from the user\n'+p.guide+'\n\n':'')+
      (p.notes?'Approved project notes for background only\n'+JSON.stringify(p.notes)+'\n\n':'')+
      (more?'':'Current message\n')
  }
  function projectHeader(){
    options('#projectSelect',scope());
    $('#projectSelect').disabled=busy||!!opening;$('#newProject').disabled=busy;
    $('#editProject').disabled=busy||!project();$('#starter').hidden=!project()?.starter;
    $('#starter').disabled=busy;$('#settingsButton').disabled=busy;$('#searchChats').disabled=busy;
    $('#archiveView').disabled=busy;
    const archived=[...library.values()].filter(e=>e.archived&&(e.project||'')===scope()).length;
    $('#archiveView').replaceChildren(icon('archive'),archive?'Back to chats':'Archived',el('small','',String(archived)));
    $('#archiveView').setAttribute('aria-pressed',String(archive));
    const tags=$('#chatTags');tags.replaceChildren();
    if(project()){
      const b=action('projectTag','Manage '+project().name,()=>manage(false));
      b.append(icon(project().archived?'archive':'folder'),el('span','',project().name));b.disabled=busy;tags.append(b);
      if(project().tasks.length){
        const tasks=action('taskTag','Open project checklist',()=>manage(false,true));
        tasks.textContent=project().tasks.filter(t=>!t.done).length+' open';tasks.disabled=busy;tags.append(tasks)
      }
    }
    if(selected.origin)tags.append(el('span','branchTag',selected.origin));
    if(selected.saved?.archived)tags.append(el('span','branchTag','Archived'));
    tags.hidden=!tags.childElementCount
  }
  $('#projectSelect').onchange=e=>{
    if(!idle())return;
    const id=e.target.value;archive=false;auto=false;
    const prior=items.find(c=>(c.project||'')===id&&!c.saved?.archived);
    if(prior)show(prior);else start(false,false,id)
  };
  $('#editProject').onclick=()=>manage(false);
  $('#newProject').onclick=()=>manage(true);
  $('#settingsButton').onclick=settings;
  $('#archiveView').onclick=()=>{archive=!archive;rail()};
  $('#starter').onclick=()=>{
    if(!busy&&project()?.starter){input.value+=(input.value?'\n\n':'')+project().starter;fit();store(true);input.focus()}
  };
  function prepareSave(){
    options('#moveProject',scope());
    $('#pinChat').checked=!!selected.saved?.pinned;$('#archiveChat').checked=!!selected.saved?.archived;
    $('#moveNote').hidden=true
  }
  $('#moveProject').onchange=()=>{$('#moveNote').hidden=$('#moveProject').value===scope()};
  $('#pinChat').onchange=()=>{if($('#pinChat').checked)$('#archiveChat').checked=false};
  $('#archiveChat').onchange=()=>{if($('#archiveChat').checked)$('#pinChat').checked=false};
  const saveMeta=()=>({project:$('#moveProject').value,pinned:$('#pinChat').checked,archived:$('#archiveChat').checked});
  function saved(chat,entry){
    if((chat.project||'')!==(entry.project||'')){
      agentDesk.moved(chat);
      chat.project=entry.project||'';chat.sourceIDs=[];chat.pins=[];chat.sourceTarget=null;
      for(const t of chat.turns)t.references=sourceUI.labels(t.references);
      if(selected===chat){renderTurns();drawControls();tip('Moved to '+projectName(chat.project)+'. Recheck sources in Library.')}
    }
    if(selected===chat){archive=!!entry.archived;updateSend()}
    store(true)
  }
  function openChat(chat){
    if(activeProject!==(chat.project||'')){
      activeProject=chat.project||'';
      const profile=projects.get(activeProject)?.profile||globalDefaults;
      if(profile){
        pair=dup(profile.pair);preferred=dup(profile.single);
        defaults=dup(profile.limits)
      }
    }
    if(chat.saved&&unopenedDrafts.has(chat.saved.id)){
      chat.draft=unopenedDrafts.get(chat.saved.id).text;unopenedDrafts.delete(chat.saved.id)
    }
    archive=!!chat.saved?.archived
  }
  function scrollToHit(chat){
    if(!jump||jump.id!==chat.saved?.id)return;
    const row=$('#turns').children;
    const target=[...row].filter(r=>r.classList.contains('turn'))[jump.turn];jump=null;
    if(target){
      target.scrollIntoView({block:'start'});target.classList.add('found');
      setTimeout(()=>target.classList.remove('found'),2300)
    }
  }
  function renderSearch(){
    const list=$('#findResults'),project=$('#findProject').value,state=$('#findStatus').value;
    const hasText=!!$('#findQuery').value.trim();
    const entries=(hasText?searchHits:[...library.keys()].map(id=>({id,turn:-1})))
      .map(h=>({...h,entry:library.get(h.id)})).filter(({entry:e})=>e&&
        (project==='*'||(e.project||'')===project)&&
        (state==='all'||state==='active'&&!e.archived||state==='archived'&&e.archived||state==='pinned'&&e.pinned))
      .sort((a,b)=>b.entry.updated-a.entry.updated);
    list.replaceChildren();
    $('#findInfo').textContent=entries.length?tokens(entries.length)+' saved '+(entries.length===1?'chat':'chats'):'No matching saved chats.';
    for(const h of entries){
      const e=h.entry;
      const button=action('findResult',e.name,()=>{
        jump={id:e.id,turn:h.turn};findBox.close();openStored(e)
      });
      button.append(el('strong','',e.name),el('small','',projectName(e.project)+' · '+
        new Date(e.updated).toLocaleDateString()+(e.archived?' · Archived':e.pinned?' · Pinned':'')));
      if(h.snippet)button.append(el('span','',h.snippet.replace(/\s+/g,' ')));
      list.append(button)
    }
  }
  function search(){
    if(!idle())return;
    hideMenu();options('#findProject','*',true);$('#findStatus').value='all';$('#findQuery').value='';
    renderSearch();findBox.showModal();$('#findQuery').focus()
  }
  $('#searchChats').onclick=search;
  $('#findProject').onchange=$('#findStatus').onchange=renderSearch;
  $('#findQuery').oninput=()=>{
    clearTimeout(searchTimer);searchKey='';searchHits=[];
    const query=$('#findQuery').value.trim();
    if(!query){renderSearch();return}
    $('#findResults').replaceChildren();$('#findInfo').textContent='Searching on this Mac…';
    searchTimer=setTimeout(()=>{searchKey=newKey();post({action:'searchSessions',query,key:searchKey})},180)
  };
  findBox.addEventListener('close',()=>{clearTimeout(searchTimer);searchKey='';searchHits=[];$('#findResults').replaceChildren()});
  function formattedBlocks(content,append){
    let paragraph='';
    function flush(){if(paragraph.trim())append('text',paragraph.trim());paragraph=''}
    for(const node of content.childNodes){
      if(node.classList?.contains('codeBlock')){
        flush();append('code',node.querySelector('pre').textContent);continue
      }
      if(node.classList?.contains('tableWrap')){
        flush();
        const rows=[...node.querySelectorAll('tr')].map(tr=>[...tr.cells].map(cell=>cell.textContent));
        const widths=[];
        for(const row of rows)row.forEach((v,i)=>{widths[i]=Math.max(widths[i]||0,v.length)});
        if(widths.reduce((sum,n)=>sum+n+3,0)<=86){
          append('code',rows.map(row=>row.map((v,i)=>v.padEnd(widths[i])).join(' | ').trimEnd()).join('\n'))
        }else{
          for(const row of rows.slice(1))append('text',row.map((v,i)=>(rows[0][i]||'Column '+(i+1))+' — '+v).join('\n'));
          if(rows.length===1)append('text',rows[0].join(' · '))
        }
        continue
      }
      if(node.classList?.contains('heading')){flush();append('subheading',node.textContent);continue}
      paragraph+=node.textContent
    }
    flush()
  }
  function openExport(){
    if(!idle())return;
    if(!selected.turns.length){tip('Send a message first to export this chat.');return}
    hideMenu();$('#exportStatus').textContent='The new file will be shown in Local AI’s Exports folder in Finder.';
    exportBox.showModal()
  }
  $('#export').onclick=openExport;
  for(const button of document.querySelectorAll('#formats button'))button.onclick=()=>{
    if(busy||!selected.turns.length)return;
    const blocks=[];
    const append=(kind,text)=>blocks.push({kind,text});
    append('title',titleOf(selected));
    append('note','Local AI · '+new Date().toLocaleDateString()+(project()?' · '+project().name:''));
    for(const [index,t] of selected.turns.entries()){
      append('heading',(index+1)+' · You');append('text',t.prompt);
      for(const ref of t.references||[])append('note','['+ref.label+'] '+ref.name+' · '+ref.location);
      if(t.sourceNote)append('note',t.sourceNote);
      for(const [n,r] of t.outputs.entries()){
        append('heading',(duo()?(n?'B':'A')+' · ':'')+models[r.id][0]+' · '+engineName(r)+' · '+label(r.mode));
        if(r.text){
          if(button.dataset.format==='md'||!r.ui?.content)append('text',r.text);
          else formattedBlocks(r.ui.content,append)
        }
        if(r.warning)append('note','Incomplete reply — '+r.warning)
      }
      if(index+1===selected.compact?.through){
        append('heading','Approved summary up to this point');append('text',selected.compact.text)
      }
    }
    for(const b of document.querySelectorAll('#formats button'))b.disabled=true;
    $('#exportStatus').textContent='Preparing a local copy…';
    post({action:'exportChat',format:button.dataset.format,blocks})
  };
  function estimate(history){
    return history.reduce((n,m)=>n+Math.ceil(byteLength(m.content)/3)+10,8)
  }
  function meter(){
    if(!selected)return;
    const m=$('#meter'),{context,output}=selected.limits;
    let used=0,mode='Estimated input';
    if(busy&&!summaryJob&&runEstimate){
      const replies=selected.turns.at(-1)?.outputs||[];
      used=Math.max(runEstimate,...replies.map(r=>(r.usage?.prompt||runEstimate)+(r.usage?.generated||Math.ceil(byteLength(r.text)/3))));
      mode='Estimated usage during reply'
    }else used=estimate(historyFor(input.value));
    const pct=Math.ceil(100*used/context);
    m.querySelector('i').style.width=Math.min(100,pct)+'%';
    m.querySelector('b').textContent='~'+pct+'%';
    m.classList.toggle('tight',used+output>context);
    m.title=mode+' · ~'+tokens(used)+' of '+tokens(context)+' tokens. '+tokens(output)+' reserved for the reply. '+
      'Estimate uses UTF-8 bytes. Future search excerpts and model formatting can change usage.';
    m.setAttribute('aria-label',m.title);m.disabled=busy;
    $('#export').disabled=busy||!selected.turns.length
  }
  $('#meter').onclick=()=>$('#ctx').click();
  function beginRequest(history,prompt){
    runEstimate=estimate(history);selected.inFlight=prompt;store(true)
  }
  function endRequest(){
    runEstimate=0;selected.inFlight='';store(true);
    if(!selected.saved&&selected.autoEligible&&prefs.automatic&&!selected.saveFailed){
      saveSession(selected,titleOf(selected));return true
    }
    return false
  }
  function continuation(history){
    // This one request can use a smaller context without altering the branch.
    const {context,output}=selected.limits,budget=context-output-420;
    const cost=history.reduce((n,m)=>n+byteLength(m.content)+20,0);
    if(history.length<3||cost<=budget)return {history,note:''};
    const [question,answer,request]=history.slice(-3);
    const available=budget-byteLength(request.content)-200;
    if(available<640){
      tip('Choose 16K context or a smaller reply limit, then send to continue.');return null
    }
    const original=selected.turns.at(-1).prompt;
    const size=Math.max(Math.floor(available*.34),available-byteLength(answer.content));
    let prompt=original.slice(0,sectionEnd(original,0,size));
    if(prompt.length<original.length)prompt+='… [question shortened]';
    const remaining=available-byteLength(prompt);
    let tail=answer.content;
    if(byteLength(tail)>remaining){
      let start=tail.length,used=0;
      while(start>0){
        const low=tail.charCodeAt(start-1);
        const width=low>=0xdc00&&low<=0xdfff&&start>1?2:1;
        const next=used+(width===2?4:low<128?1:low<2048?2:3);
        if(next>remaining)break;
        used=next;start-=width
      }
      tail='[Earlier text omitted] …'+tail.slice(start)
    }
    return {history:[{role:question.role,content:prompt},{role:answer.role,content:tail},request],
      note:'Limited space. This continuation used the latest question and the end of the interrupted answer. The full transcript is unchanged.'}
  }
  function copyTurn(t,which){
    const outputs=which===undefined?t.outputs:[t.outputs[which]];
    return {prompt:t.prompt,sourceNote:t.sourceNote||'',references:dup(t.references||[]),keepPartial:!!t.keepPartial,
      outputs:outputs.map(({ui,...r})=>dup(r))}
  }
  function branch(index,n,kind){
    if(!idle()||selected.moving)return;
    const parent=selected,t=parent.turns[index],answer=t.outputs[n],compare=duo();
    if(!answer?.done)return;
    const edit=kind==='edit',again=kind==='again',resume=kind==='continue';
    const include=!edit&&!again;
    const prefix=compare?(edit?parent.turns.slice(0,index).map(v=>copyTurn(v)):[]):
      parent.turns.slice(0,index).map(v=>copyTurn(v));
    if(include){
      const copy=copyTurn(t,n);
      if(copy.outputs[0].warning&&copy.outputs[0].text.trim())copy.keepPartial=true;
      prefix.push(copy)
    }
    const picks=compare&&edit?dup(parent.picks):[again||resume||compare?choiceForFile(answer):dup(pick()[0])];
    const compact=!compare&&parent.compact&&parent.compact.through<=prefix.length?dup(parent.compact):null;
    const actionName=edit?'Edit':again?'Retry':resume?'Continuation':'Branch';
    const origin=actionName+' · '+titleOf(parent).slice(0,55)+' · '+(index+1)+(compare?(n?'B':'A'):'');
    const fresh={turns:prefix,picks,origin,compact,project:scope(),limits:dup(parent.limits),
      autoEligible:prefs.automatic,sourceIDs:[...(parent.sourceIDs||[])],pins:[],draft:edit||again?t.prompt:''};
    if(resume){
      fresh.draft='Continue the interrupted answer exactly where it stopped. Avoid repeating text already shown.';
      fresh.sourceIDs=[];fresh.continueOnce=fresh.draft;
      if(fresh.compact?.through===prefix.length)fresh.compact=null
    }
    items.unshift(fresh);auto=false;show(fresh);store(true);
    if(edit){input.focus();input.setSelectionRange(input.value.length,input.value.length);tip('Edit the message and send. The original conversation is unchanged.');return}
    if((again||resume)&&agentDesk.transient(parent)){
      tip('This is a new chat. Choose any temporary instructions you need before sending.');return
    }
    if(again&&t.references?.length&&!t.references.every(r=>r.id&&fresh.sourceIDs.includes(r.id))){
      tip('The original sources are no longer checked. Review the selection before sending.');return
    }
    if(again||resume){
      if(!block()&&!sourceUI.blockReason())submit();
      else tip('The prompt is ready. Check the message below the editor before sending.')
    }else tip('Created a new branch. The original conversation is unchanged.')
  }
  function questionActions(row,index){
    const b=action('turnEdit','Edit and resend in a new branch',()=>branch(index,0,'edit'));
    b.append(icon('edit'),'Edit');row.append(b)
  }
  function answerActions(meta,index,n,r){
    const group=el('div','answerActions');
    function add(kind,title,art,tip){
      const b=action(kind,tip,()=>branch(index,n,kind));b.append(icon(art),title);group.append(b)
    }
    add('again','Regenerate','refresh','Regenerate this answer in a new chat using current sources');
    if(r.text.trim())add('branch','Branch','branch','Continue from this answer in a new chat');
    if(r.warning&&r.text.trim())add('continue','Continue','forward','Continue this partial answer in its own chat, without a new source search');
    meta.after(group)
  }
  const removeOK=text=>confirm(text+' This cannot be undone. Deleted text can remain on disk, in backups or in exports.');
  $('#deleteChat').onclick=()=>{
    if(!selected.saved||selected.storing||busy||!writable)return;
    const {id,name,updated}=selected.saved;
    if(removeOK('Delete “'+name+'” and its draft?'))post({action:'deleteSession',id,previous:updated,confirmed:true})
  };
  $('#deleteProject').onclick=()=>{
    if(removal.active()){tip('Retrying the previous project change. Wait for it to save before deleting another project.');store();return}
    const p=projects.get(editing);
    if(!p||busy||saving.size||!removeOK('Delete project “'+p.name+'”, its tasks and instructions? Chats move to No project.'))return;
    removal.begin(editing);
    projects.delete(editing);agentDesk.dropProject(editing);sourceUI.dropProject(editing);
    for(const entry of library.values())if(entry.project===editing)entry.project='';
    for(const c of items)if(c.project===editing){
      c.project='';if(c.saved)c.saved.project='';c.sourceIDs=[];c.pins=[];c.sourceTarget=null;agentDesk.moved(c)
    }
    activeProject='';projectBox.close();
    store();drawControls();rail()
  };
  function event(evt){
    if(evt.maintenanceWarning)tip(evt.maintenanceWarning);
    switch(evt.kind){
      case 'chatDeleted':{
        const id=evt.id;searchKey='';searchHits=searchHits.filter(h=>h.id!==id);library.delete(id);unopenedDrafts.delete(id);
        const current=selected.saved?.id===id;
        items=items.filter(c=>c.saved?.id!==id);
        if(current){saveBox.close();input.value='';start(false,false,scope())}
        post({action:'storeWorkspace',removal:true,...removal.fields(),state:workspaceState()});
        rail();if(findBox.open)renderSearch();break
      }
      case 'workspaceLoaded':load(evt.state);break;
      case 'workspaceError':{
        const text=removal.active()?'Project removal still pending. '+evt.text:evt.text;
        if(removal.active())removalWarning=text;
        storageWarning(text);tip(text);break
      }
      case 'workspaceStored':
        if(removal.stored(evt.projectID)&&removalWarning){
          if($('#storageWarning').textContent===removalWarning)storageWarning();
          removalWarning='';if(!evt.maintenanceWarning)tip('Project removal and workspace changes saved.')
        }
        break;
      case 'searchMatches':
        if(findBox.open&&evt.key===searchKey){searchHits=evt.results;renderSearch()}break;
      case 'exportComplete':
        for(const b of document.querySelectorAll('#formats button'))b.disabled=false;
        if(evt.ok){exportBox.close();tip('Exported a new copy to Local AI’s Exports folder.')}
        else {$('#exportStatus').textContent='Could not export. Check available disk space or try another format.';if(!exportBox.open)tip('Could not export the chat.')}
        break;
      default:return false
    }
    return true
  }
  for(const b of document.querySelectorAll('.sheet .dismiss'))b.onclick=()=>b.closest('dialog').close();
  for(const box of [projectBox,prefsBox,findBox,exportBox])box.addEventListener('close',()=>{if(empty())input.focus()});
  window.localAction=kind=>({search,settings,project:()=>manage(true),export:openExport})[kind]?.();
  return {link:id=>ready&&!projects.has(id)?'':id,event,projectHeader,prepareSave,saveMeta,saved,openChat,scrollToHit,changedChoices,newProfile,guidance,meter,
    beginRequest,endRequest,continuation,questionActions,answerActions,tip,scope,archive:()=>archive,automatic:()=>prefs.automatic,
    hasDraft:id=>unopenedDrafts.has(id)||items.some(c=>c.saved?.id===id&&(c===selected?input.value:c.draft)),
    projectName:()=>project()?.name||'',persist:()=>store(),writable:()=>writable,
    fitsWorkspace:()=>byteLength(JSON.stringify(workspaceState()))<=16*1024*1024,
    hasProject:()=>!!project(),checkpoint:()=>store(true)}
}

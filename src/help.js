'use strict';
// This manual works entirely in the window. Opening it does not search
// sources, prepare a request, load a model or change the current selection.
function createHelp(){
  const box=$('#help'),query=$('#helpSearch'),list=$('#helpList'),article=$('#helpArticle');
  const filters=$('#helpFilters'),count=$('#helpCount');
  const categories=['Start here','Workflows','Agents','Features','My items'];
  const names={agent:'Agent',skill:'Skill',rules:'Instructions',memory:'Memory'};
  let inventory=[],pages=[],group=0,activeID='',parentDialog=null,priorFocus=null;
  const btn=(name,fn,cls='')=>{
    const b=action(cls,name,fn);b.type='button';b.textContent=name;return b
  };
  const page=(id,title,why,steps,extra={})=>({id,title,why,steps,group:3,...extra});
  // Built-in examples are fictitious and self-contained. Commands, names,
  // assigned items and user-created descriptions come from the live library.
  const examples={
    review:['Find a bug before you accept a change.','Paste the code and describe the intended behavior. Include a small input that went wrong.','A list of concrete issues, fixes and regression tests to try. The app does not run the code.',
      'This should return the mean of a nonempty list. What goes wrong with [3, 5]?\n\ndef mean(values):\n    return sum(values) / (len(values) - 1)','debug python tests inspect fix'],
    architect:['Plan how to build a feature.','Describe the goal, the existing system and constraints such as offline use or memory.','A proposed design, alternatives, trade-offs and implementation steps.',
      'Design an offline search feature for 500 Markdown notes on a Mac. Keep the notes read-only. Compare two approaches.','plan system design development build app'],
    summarize:['Turn long material into a short briefing.','Paste your notes or attach a document. For longer files, check the selected passages in Library.','Key points, decisions, action items and open questions. Your chat history stays unchanged.',
      'Give me the decisions, owners and deadlines from these notes. We chose the smaller venue. Sam will book it by Friday. The start time is still open.','summary meeting notes brief shorten report'],
    'compare-documents':['Find what changed between two versions.','Provide both versions and label them. For large files, select a passage from each in Library.','A side-by-side comparison of agreements, differences and missing details. Use Compare in the header to compare model answers instead.',
      'Compare these two delivery terms. Which important details changed?\nVersion A — Delivery in 5 business days. Shipping included.\nVersion B — Delivery in 3 business days. Shipping billed separately.','difference two pdf versions contracts changes files'],
    'analyze-financials':['Understand changes in a budget or report.','Give the figures, dates, currency and units. Include totals or targets if available.','Calculations, changes from one period to another and missing inputs. Check the arithmetic against the source.',
      'Compare these example figures in EUR. In April, revenue was 12,000 and costs were 8,000. In May, revenue was 13,500 and costs were 9,500. Show the change in profit and profit margin.','money spreadsheet budget finance excel revenue'],
    teach:['Learn a topic with an example and practice.','Name the topic and say how much you already know.','A plain-language explanation, a worked example and a short exercise.',
      'I am new to programming. Explain a dictionary in Python using a small address book. Give me one exercise.','tutor lesson learn explain beginner'],
    'prepare-codex-prompt':['Prepare a development task for Codex.','Give the change you want, known files, constraints and how to tell when it works.','A prompt you can review and copy to Codex yourself. Nothing is sent to Codex automatically.',
      'I want a keyboard shortcut to search saved notes in a Mac app. Preserve the current draft. Include acceptance checks and ask Codex to identify the relevant files first.','handoff coding implementation developer openai'],
    'prepare-claude-prompt':['Prepare a clear request for Claude.','Give the background, question, constraints and desired format.','A standalone prompt you can edit and copy to Claude. Remove any private details before sharing.',
      'Ask Claude to review a proposed launch plan for missing dependencies. I want a short table with gaps, consequences and questions to resolve.','handoff write request review anthropic']
  };
  const roles={
    'role-architect':['You need an ongoing design partner for technical decisions.','Help me decide whether to save notes in individual files or a local database. I need offline search and easy backups.','architect'],
    'role-reviewer':['You want feedback on code, changes and test coverage across several messages.','Review this function for mistakes and suggest a regression test.\n\ndef discount(price, percent):\n    return price - percent','review'],
    'role-finance':['You want to work through budgets, forecasts and assumptions over several questions.','Compare monthly costs of €1,200 and €1,450 against a €1,300 budget. Show the calculations.','analyze-financials'],
    'role-research':['You need to separate what your sources say from what you can infer.','Note A says 20 people registered. Note B says 14 attended. What can we conclude, and what remains unknown?','compare-documents'],
    'role-business':['You want to weigh business options, costs and next steps.','I run a small studio with one designer. Should I take on another client or improve delivery for current clients? List the facts needed to decide.','summarize'],
    'role-tutor':['You want a teacher who adapts to your level as you ask follow-up questions.','Teach me percentages with a shopping example. Ask one question at a time and wait for my answer.','teach']
  };
  function topics(){
    return [
      page('home','What do you want to do?','Choose a task below or search in your own words. You can try an example without sending it.',[],{group:0,tags:'start guide help workflows basics'}),
      page('now','What’s active in this chat?','See the setup for your next message and which workflows you used here. Open this page again after changing a selection.',[],
        {group:0,tags:'my setup current agent selected active previous recent used enabled remembered what do i have'}),
      page('instructions','Agent, skill or instructions?','An agent gives the assistant a role. A skill gives it a task. They can work together.',[
        'Choose an agent for a recurring role, such as a Code Reviewer for the whole chat.',
        'Choose a skill for a specific result. Type / to browse, or type /review followed by your code.',
        'Use Instructions for rules such as “Write in plain English”. Use Memory for approved background facts.',
        'Open Agents → Review active instructions to see the text the model will receive. You can turn items off there.'
      ],{group:0,links:['scope','import','item-skill-review'],target:'agents',tags:'difference skill custom role rules workflow create persona'}),
      page('scope','How long should it apply?','Pick a scope before clicking Use. Start with one message if you are trying something new.',[
        'One message applies to the next completed request. A stopped request keeps the selection for retry. A typed slash command belongs to its own prompt.',
        'This session applies to this chat until you quit. Starting another chat leaves the settings here.',
        'This project applies across chats in the selected project, including after reopening. Select or create a project first.',
        'A one-message agent takes priority over a session agent, then a project agent. Active skills and notes combine. Check the labels above the message box.'
      ],{group:0,links:['now','project','import'],tags:'scope lifetime persistence temporary permanent session all chats override'}),
      page('shortcuts','Keyboard shortcuts','Use the Mac menus for shortcuts or type / to browse skills.',[],{group:0,tags:'keyboard keys commands hotkeys enter return help shortcut'}),
      page('files','Ask about files and folders','Use local files as evidence for an answer. You control which material is available.',[
        'Click + → Attach files, Add folder or Enter path. You can also drop files into the window. Choose a downloaded local copy.',
        'Open Library and check the sources you want. Wait for indexing. Search a filename or exact phrase to choose specific passages.',
        'Ask a focused question and request citations. Expand the source passages below the question to check what the model saw.',
        'Refresh after changing files. Uncheck to stop using a source here. Revoke ends access everywhere. Quitting clears access and the index.'
      ],{target:'files',links:['formats','item-skill-compare-documents','privacy'],tags:'upload add attach data folder path read only reference citation library search sources documents pdf'}),
      page('formats','File types and missing results','Use this when a source is skipped or the answer misses part of a document.',[
        'Use selectable PDFs, Word documents, .xlsx, CSV, TSV, RTF, Markdown, plain text or supported code. Scanned pages need selectable text first.',
        'Excel uses stored values from visible sheets. Formulas are not recalculated. Convert older .xls documents to .xlsx or CSV first.',
        'Look at skipped items in Library. Hidden files, links and some sensitive names are skipped. Open Formats, limits and privacy for size limits.',
        'Search for a filename and a location such as “page 12” or “row 6”. Pin up to six passages. Only the passages that fit are supplied.'
      ],{target:'files',links:['files','limits'],tags:'excel pdf word scanned file skipped source no match unsupported missing index search'}),
      page('import','Import CLAUDE.md or SKILL.md','Use a Markdown file as instructions when you want it to direct how the assistant answers. Attach it as a source to discuss its contents instead.',[
        'Click + → Import instructions. Pick one local .md or .markdown file of up to 512 KB.',
        'Review the editable text and check Use as. CLAUDE.md, AGENTS.md and PROJECT.md start as instructions. SKILL.md starts as a skill. AGENT.md and MEMORY.md have their own types.',
        'Choose the scope and approve the text. Click Use to apply it or Save to library to keep it for later. Also save in my library makes it available across projects.',
        'This is a copy. Import it again for changes to the original. Scripts, linked files and permissions are ignored. Shorten long text if it exceeds the model’s context.'
      ],{target:'rules',links:['scope','custom','files'],tags:'claude.md agents.md skill.md memory.md project.md markdown import rules instructions path'}),
      page('custom','Create your own assistant','Save a reusable agent for work you do often.',[
        'Open Agents → New agent or choose Customize next to a built-in role. Enter a name, expertise and instructions.',
        'Optionally choose language, style, a Chat model, engine and thinking level. Compare uses its own two selections.',
        'Expand Skills, instructions & memory to add saved workflows or notes. Under Read-only folders, choose folders you want it to search. Reconnect folders after quitting.',
        'Save to library for later or choose a scope and Use. Edit updates a saved item everywhere. Choose Copy for a separate version.'
      ],{target:'agents',links:['instructions','scope','now'],tags:'new create agent profile setup personal knowledge custom workflow assistant language'}),
      page('project','Organize a project','Keep related chats together and carry decisions into new conversations.',[
        'Click + next to Project or press ⇧⌘N. Add a name, goal and the notes you approve for all its chats.',
        'Use the pencil by Project to edit tasks, defaults and a reusable prompt. Tasks stay outside the prompt unless you include them yourself.',
        'Use the sidebar project menu to switch. Saved chats can be moved through Manage. A move clears active sources and temporary instructions.',
        'Choose This project in Agents or Skills to add shared behavior. Select No project to work outside a project.'
      ],{target:'project',links:['scope','save','import'],tags:'manage tasks checklist archive shared instructions project memory defaults'}),
      page('save','Save and reopen a chat','Keep a conversation on this Mac so you can return to it later.',[
        'After a reply, press ⌘S, name the chat and choose its project. Later replies update that saved chat.',
        'Find it in the sidebar or search saved chats across projects with ⌘K. Check Archived if you cannot see it.',
        'Use Manage to rename, move, pin, archive or delete. Deleting a project keeps its chats under No project. If saving fails, the next workspace save retries the removal. Wait for it to finish before deleting another project. Deletion cannot be undone. Deleted text can remain on disk, in backups or in exports. Settings offers automatic saving and draft recovery separately. This public edition stores records without encryption. The Mac worker and engine have no full OS sandbox. The Mac app has no hardened runtime. The portable edition runs a local web server.',
        'Before quitting, save chats you want to keep. Copy unsent text if draft recovery is off. Reconnect any sources when you return.'
      ],{target:'search',links:['export','privacy','project'],tags:'find reopen missing session saved chat history draft recovery autosave settings archive search'}),
      page('export','Export an answer or chat','Use Copy for one answer. Use Export to make a local document from the conversation.',[
        'Click Copy on a completed reply, or press ⌘E for the whole chat.',
        'Choose Markdown, PDF or Word. Finder shows the new document in the local Exports folder.',
        'Check the document before sharing. It can include private replies, source labels and messages from before compaction.'
      ],{target:'export',links:['save','privacy'],tags:'share copy pdf word docx export markdown handoff'}),
      page('compare','Compare two model answers','Use Compare for the same question answered twice. For differences between two files, use /compare-documents.',[
        'Choose Compare in the header. Set model, engine and thinking independently for A and B.',
        'Enter a self-contained question. Each comparison starts fresh with the same current message, active instructions and selected excerpts.',
        'Models run one at a time. Compare waits for memory between replies. Ollama must report a valid version before receiving a question. Compare accuracy, completeness and timing. Use Branch on an answer for a single-model follow-up.'
      ],{links:['item-skill-compare-documents','models','branch'],tags:'compare chat a b fresh prompts models side by side speed benchmark'}),
      page('setup','Set up this Mac','Local AI Mac uses this computer’s installed Python, Ollama and local weights. It never requests model downloads.',[
        'Install a current Python 3 and Ollama on this Mac. Make at least one local chat model available in Ollama. The app checks model metadata for chat support. If the local list omits capabilities, it rechecks the selected tag’s local manifest. Quit other model sessions so memory is free.',
        'Open Settings → This Mac & local models to see memory, the model folder and available models. The default folder is ~/.ollama/models.',
        'For a separate local drive, click Choose folder and select the parent of manifests and blobs. Click Refresh after adding a model. Reopen after installing Python or Ollama.',
        'Choose a small model in the header, leave thinking at Model default and try a short question. Use Remember model in Settings to keep that choice.'
      ],{target:'settings',links:['models','limits','privacy'],tags:'installation configure setup missing custom directory ollama python device compatibility path'}),
      page('models','Choose a model and engine','The model produces the answer. The engine is the local software that runs it.',[
        'Choose an installed model from the header. Models with lower estimated memory needs appear first. Start with Model default if you are unsure whether a model supports thinking.',
        'Ollama is the default. The alternative engine menu is available with a compatible local Magnitude installation. Compatibility depends on the model.',
        'Choose Compare both engines to hold model and thinking settings constant. A timing includes loading and generating the reply.',
        'A memory warning can block a request. Finish other model jobs or choose a smaller model or 8K context. Refresh the estimate under This Mac.'
      ],{links:['setup','limits','compare'],tags:'ollama llama-server strata magnitude engine gemma qwen model change memory slow speed unavailable'}),
      page('limits','Thinking, context and reply limits','Use these settings when an answer stops early or a long prompt no longer fits.',[
        'Thinking uses part of the reply budget. Turn it off for a short direct answer or enable it for more involved reasoning.',
        'Click the context control by the message box. Context holds the history, instructions, excerpts, thinking and answer together. The percentage below is an estimate.',
        'For a longer reply, try 16K context with an 8K reply if memory allows. For more input space, lower the reply limit or use Compact.',
        'If a response stops early, look for Continue. Use the stop button to cancel an active request.'
      ],{target:'limits',links:['compact','branch','models'],tags:'tokens 8k 16k truncated cut short thinking budget context long reply stop cancel incomplete'}),
      page('compact','Make room in a long chat','Compact shortens the history sent with future questions. Use /summarize to get a summary as an ordinary answer.',[
        'In Chat, click Compact after a complete exchange. Choose how many recent exchanges to keep in full.',
        'Write a summary or click Generate summary to draft one locally. Review key details, names and numbers, then choose Use summary.',
        'The original transcript remains. Open Compact again to update the summary or choose Restore full history.',
        'Unfinished replies are skipped unless you continued or branched from them.'
      ],{target:'compact',links:['item-skill-summarize','limits'],tags:'compact summarize compression shorten history memory full chat restore'}),
      page('branch','Edit, retry or continue','Explore a different answer while preserving the original conversation.',[
        'Edit opens a new chat with the question ready to revise. Regenerate retries it in a new chat with current sources.',
        'Branch continues from a chosen answer. Continue picks up from an interrupted answer and may use just the end if space is tight.',
        'Check the project, temporary instructions and source selections in the new chat. Send when the draft is ready.'
      ],{links:['compare','save','limits'],tags:'edit retry regenerate branch continue resume partial fork response'}),
      page('privacy','What stays on this Mac?','The assistant works with local text. Models cannot browse the web, run imported scripts or write to the folders you connect.',[
        'Only selected source excerpts are included. Folder access is read-only and ends on revoke or quit. Unchecking a source stops its use in this chat.',
        'Project settings, saved instructions, approved notes and saved chats are local plain text. Answers and citation labels may include private details.',
        'Chat saving and draft recovery are optional. One-message and session instruction bodies stay out of chat files. A reply may quote them.',
        'Help searches topic text, names and descriptions here in the app. It does not search your files, call a model or keep a separate usage log.'
      ],{target:'settings',links:['save','files','scope'],tags:'private local offline access permission revoke data stored safety privacy'}),
    ]
  }
  function itemPage(d){
    const type=names[d.kind],skill=d.kind==='skill',agent=d.kind==='agent';
    const sample=d.builtin&&skill?examples[d.command]:null,role=d.builtin&&agent?roles[d.id]:null;
    const title=d.name,location=d.saved?'Saved library':d.builtin?'Built-in':'Current selection';
    const why=sample?.[0]||role?.[0]||d.role||({
      agent:'A custom role for your assistant. Review its instructions in Agents.',
      skill:'A custom workflow. Check its instructions in Skills to see what input it needs.',
      rules:'A set of directions for how the assistant should respond.',
      memory:'Background notes you approved for the assistant to use.'
    })[d.kind];
    const available=d.saved||d.builtin;
    const steps=[];
    if(skill){
      if(sample)steps.push(sample[1]);
      if(available)steps.push('Start your message with /'+d.command+' followed by your task or material.');
      else steps.push('Find this skill above the tabs in Skills. When active, it already applies to messages in its scope.');
      steps.push(sample?sample[2]:'Select the item in Skills to review its text. For a reusable command, save a copy to the library.')
    }else{
      const section=agent?'Agents':type;
      const path=agent?'Agents':'Agents → '+section;
      steps.push(available?'Open '+path+', choose a scope and click Use beside “'+title+'”.':'Open Agents. Click its name above the tabs to review or adjust it. A paused project item can be resumed there.');
      if(agent)steps.push('Check the model and the label above your message, then describe your task. You can also use a skill for one message.');
      else steps.push('Open Review active instructions in Agents to check what will accompany your question.');
      steps.push('Use the active list above the tabs to turn an item off or pause a project copy.')
    }
    const example=sample?'/'+d.command+' '+sample[3]:role?.[1];
    return page('item-'+d.id,title,why,steps,{
      item:d,group:agent?2:skill?1:4,example,command:skill?'/'+d.command:'',location,
      tags:[type,location,d.role,sample?.[4],skill?'task workflow':'',...d.linked].filter(Boolean).join(' '),
      links:role?['item-skill-'+role[2],'scope']:skill?['instructions','scope']:['scope','custom']
    })
  }
  function titleFor(p){return p.command||p.title}
  function getPage(id){return pages.find(p=>p.id===id)}
  function navigate(id){
    const p=getPage(id)||pages[0];query.value='';group=p.group;render(p.id);
    article.focus({preventScroll:true})
  }
  function linked(id,name,art){
    const p=getPage(id),b=btn(name||titleFor(p),()=>navigate(id),'helpRelated');
    if(art)b.prepend(icon(art));return b
  }
  function section(title){article.append(el('h4','',title))}
  function line(label,value){
    const row=el('div','helpLine');row.append(el('span','',label),el('strong','',value));article.append(row)
  }
  function home(){
    const grid=el('div','helpGoals');
    for(const [id,title,art] of [
      ['setup','Set up this Mac','mac'],['models','Choose a model','brain'],
      ['now','See my current setup','gear'],['instructions','Pick an agent or skill','gem'],
      ['files','Ask about a file','folder'],['item-skill-compare-documents','Compare two documents','columns'],
      ['item-skill-review','Review code','code'],['item-skill-summarize','Summarize notes','book'],
      ['item-skill-prepare-codex-prompt','Prepare a Codex task','forward'],['item-skill-prepare-claude-prompt','Draft a Claude prompt','edit']
    ])if(getPage(id))grid.append(linked(id,title,art));
    article.append(grid);
    section('Try it from the message box');
    article.append(el('p','','Type / to browse skills. Enter /'+agentDesk.helpCommand()+' review to look up a workflow without running it. Press ⌘? to open this guide from the app.'))
  }
  function setup(){
    const src=sourceUI.helpStatus();
    line('Project',localDesk.projectName()||'No project');
    line('Conversation',(duo()?'Compare':'Chat')+' · '+$('#saveStatus').textContent);
    pick().forEach((c,n)=>line(duo()?'Model '+(n?'B':'A'):'Model',models[c.id][0]+' · '+engineName(c)+' · '+label(c.mode)));
    line('Limits',shortSize(selected.limits.context)+' context · '+shortSize(selected.limits.output)+' reply');
    line('History',duo()?'Fresh prompt each time':selected.compact?'Approved summary and recent exchanges':'Full eligible exchanges');
    line('Local sources',src.checked+' checked of '+src.connected+' connected · '+src.pinned+' passages selected');
    line('Project guidance',localDesk.guidance()?'Includes instructions or notes':'None');
    section('Active for the next message');
    const on=inventory.filter(x=>x.enabled.length);
    if(!on.length)article.append(el('p','','No additional agent, skill, instructions or memory selected.'));
    for(const d of on){
      const b=linked('item-'+d.id,d.name);b.append(el('small','',d.enabled.join(' · ')));b.classList.add('helpActive');article.append(b)
    }
    const paused=inventory.filter(x=>x.paused.length);
    if(paused.length)line('Paused or overridden',paused.map(x=>x.name).join(' · '));
    const recent=[...new Set(selected.turns.slice().reverse().map(t=>t.guideLabel).filter(Boolean))].slice(0,4);
    if(recent.length){
      section('Recently used here');
      for(const value of recent)article.append(el('p','helpRecent',value));
      article.append(el('small','','Based on requests in this open chat. These labels are not saved to a separate history.'))
    }
  }
  function shortcuts(){
    for(const [key,what] of [
      ['⌘?','Open Help & workflows'],['/'+agentDesk.helpCommand()+' topic','Search the guide from the message box'],
      ['/','Browse skills, then use ↑ ↓ and Tab to insert one'],['Return','Send a message'],['⇧ Return','Add a line'],
      ['⌘N','New chat'],['⇧⌘N','New project'],['⌘O','Attach files'],['⇧⌘O','Add folders'],
      ['⌘L','Local library'],['⌘K','Search saved chats'],['⌘S','Save or manage this chat'],['⌘E','Export chat'],['⌘,','Settings'],['Esc','Close this guide']
    ])line(key,what)
  }
  function describe(d){
    if(d.enabled.length)line('Active',d.enabled.join(' · '));
    if(d.paused.length)line('Paused',d.paused.join(' · '));
    if(d.model)line('Chat preference',models[d.model.id][0]+' · '+engineName(d.model)+' · '+label(d.model.mode));
    if(d.language||d.style)line('Replies',[d.language,d.style].filter(Boolean).join(' · '));
    if(d.linked.length)line('Includes',d.linked.join(' · '));
    if(d.hasNotes)line('Notes','Approved background notes included');
    if(d.command)line('Command','/'+d.command);
    const details=el('details','helpText');
    const body=el('pre','helpExample');
    details.append(el('summary','',d.kind==='memory'?'View the approved note':'View the exact instructions'),body);
    details.ontoggle=()=>{body.textContent=details.open?agentDesk.helpText(d.id):''};
    article.append(details);
  }
  function ready(){return !busy&&!opening&&!parentDialog&&!selected.moving}
  function leave(fn){
    if(!ready())return;
    priorFocus=null;box.close();fn()
  }
  function insert(text){
    leave(()=>{
      input.value=text;fit();localDesk.checkpoint();input.focus();
      input.setSelectionRange(text.length,text.length)
    })
  }
  function actions(p){
    const buttons=el('div','helpActions');
    const d=p.item,skill=d?.kind==='skill';
    if(p.example){
      section(skill?'Example message':'Example after selecting the agent');
      article.append(el('pre','helpExample',p.example));
      if(skill&&ready()&&!input.value.trim())buttons.append(btn('Insert example',()=>insert(p.example),'primary'));
      if(ready()&&input.value.trim()&&skill&&!input.value.trimStart().startsWith('/'))
        buttons.append(btn('Use with my draft',()=>insert(p.command+' '+input.value),'primary'));
      const copy=btn('Copy example',()=>{
        post({action:'copy',text:p.example});copy.textContent='Copied'
      });
      buttons.append(copy)
    }
    if(ready()&&d){
      if(skill&&!p.example&&(d.saved||d.builtin)&&!input.value.trimStart().startsWith('/'))
        buttons.append(btn(input.value.trim()?'Use with my draft':'Insert command',()=>insert(p.command+' '+input.value),'primary'));
      buttons.append(btn(d.kind==='skill'?'Find in Skills':'Find in Agents',()=>leave(()=>agentDesk.locate(d))))
    }
    const destinations={
      agents:['Open Agents','#openAgents'],rules:['Open Instructions',null],files:['Open Library','#openLibrary'],
      search:['Search chats','#searchChats'],settings:['Open Settings','#settingsButton'],
      compact:['Open Compact','#compact'],limits:['View limits','#ctx'],export:['Open Export','#export'],
      project:localDesk.hasProject()?['Manage project','#editProject']:['New project','#newProject']
    };
    if(ready()&&p.target){
      const [name,selector]=destinations[p.target],target=selector?$(selector):null;
      if(!target||!target.disabled&&!target.hidden)buttons.append(btn(name,()=>leave(()=>{
        if(target)target.click();else agentDesk.showRules()
      }),'primary'))
    }
    if(buttons.childElementCount)article.append(buttons);
    if(p.example&&skill&&ready())article.append(el('small','','You review the draft before sending. Your current sources and instructions still apply.'));
  }
  function show(p){
    article.replaceChildren();activeID=p?.id||'';
    for(const b of list.children)b.setAttribute('aria-current',String(b.dataset.topic===activeID));
    article.scrollTop=0;
    if(!p){
      const empty=query.value.trim()?'No topics match this search':'Your own items will appear here';
      article.append(el('h3','',empty),el('p','',query.value.trim()?'Try a shorter phrase such as “PDF”, “review” or “save”.':'Create an agent, import instructions or save a skill. This list includes your library and items in the current chat or project.'),linked('home','Back to the guide'));return
    }
    const tag=p.item?p.location+' · '+names[p.item.kind]:categories[p.group];
    article.append(el('div','helpCategory',tag),el('h3','',p.title),el('p','helpWhy',p.why));
    if(p.id==='home')home();
    if(p.id==='now')setup();
    if(p.id==='shortcuts')shortcuts();
    if(p.item)describe(p.item);
    if(p.steps.length){
      section('How to use it');
      const steps=el('ol');for(const text of p.steps)steps.append(el('li','',text));
      article.append(steps)
    }
    actions(p);
    if(p.links?.length){
      section('Related topics');const links=el('div','helpLinks');
      for(const id of p.links)if(getPage(id))links.append(linked(id));
      article.append(links)
    }
    article.scrollTop=0
  }
  function normalized(s){
    return s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
  }
  function search(s){
    const text=normalized(s);
    const ignore=new Set('how can could would do i the to a an for my in on of and with you use using want what is are it please help me'.split(' '));
    const words=text.split(' ').filter(x=>x&&!ignore.has(x));
    if(!words.length)return pages;
    const points=p=>{
      const head=normalized([p.title,p.command].join(' '));
      const keys=normalized(p.tags||'');
      const body=normalized([p.why,...p.steps,p.example||''].join(' '));
      let n=0;
      for(const token of words){
        const word=token.length>4?token.replace(/s$/,''):token;
        n+=head.includes(word)?12:keys.includes(word)?7:body.includes(word)?2:0
      }
      if(text===normalized(p.command||''))n+=100;
      if(text===normalized(p.title))n+=90;
      if(head.includes(text))n+=30;
      return n
    };
    return pages.map(p=>[p,points(p)]).filter(row=>row[1]>0).sort((a,b)=>b[1]-a[1]).map(row=>row[0])
  }
  function render(preferred){
    const searching=!!query.value.trim();
    const results=searching?search(query.value):pages.filter(p=>group===4?p.item&&!p.item.builtin:p.group===group);
    [...filters.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(!searching&&i===group)));
    count.textContent=results.length+(results.length===1?' topic':' topics')+(searching?' · All categories':'');
    list.replaceChildren();
    for(const p of results){
      const b=btn('',()=>show(p),'helpTopic');b.dataset.topic=p.id;
      const title=titleFor(p);
      const note=p.command?p.title:p.item?(p.item.builtin?p.item.role:names[p.item.kind]+' · '+p.location):null;
      b.append(el('span','',title));
      if(note)b.append(el('small','',note));
      if(p.item?.enabled.length)b.append(el('small','helpEnabled','Active'));
      b.setAttribute('aria-label',[title,note].filter(Boolean).join(' · '));list.append(b)
    }
    const current=results.find(p=>p.id===preferred)||results[0];show(current);
    list.scrollTop=0;
    if(preferred)list.querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest'})
  }
  categories.forEach((name,i)=>filters.append(btn(name,()=>{
    query.value='';group=i;render()
  })));
  query.oninput=()=>render();
  query.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'&&query.value){
      e.preventDefault();e.stopPropagation();query.value='';render();return
    }
    if(!['ArrowDown','ArrowUp','Enter'].includes(e.key)||!list.children.length)return;
    e.preventDefault();
    if(e.key==='Enter'){article.focus({preventScroll:true});return}
    const all=[...list.children],index=all.findIndex(b=>b.dataset.topic===activeID);
    const next=all[(index+(e.key==='ArrowDown'?1:-1)+all.length)%all.length];
    next.click();next.scrollIntoView({block:'nearest'})
  };
  function open(id='home',term=''){
    if(box.open){query.focus();return}
    hideMenu();priorFocus=document.activeElement;
    parentDialog=document.querySelector('dialog[open]');
    inventory=agentDesk.directory();pages=[...(window.portableTopics?window.portableTopics(topics()):topics()),...inventory.map(itemPage)];
    if(id==='home'&&parentDialog){
      const byDialog={agentBox:'instructions',sourceBox:'files',limits:'limits',compactBox:'compact',
        saveBox:'save',exportBox:'export',projectBox:'project',settingsBox:'setup',searchBox:'save'};
      id=byDialog[parentDialog.id]||id
    }
    group=getPage(id)?.group||0;
    query.value=term;box.showModal();render(id==='home'&&term?null:id);query.focus({preventScroll:true});
  }
  function command(text){
    const m=text.match(/^[ \t]*\/(help|\?)(?=[ \t\n]|$)([^\n]*)/i);
    if(!m||m[1]!=='?'&&agentDesk.helpCommand()!=='help')return null;
    return {term:m[2].trim(),rest:text.slice(m[0].length).replace(/^\n/,'')}
  }
  function handleCommand(){
    const match=command(input.value);
    if(!match)return false;
    input.value=match.rest;fit();localDesk.checkpoint();
    open('home',match.term);return true
  }
  for(const b of document.querySelectorAll('[data-help]'))b.onclick=()=>open(b.dataset.help);
  $('#close').onclick=()=>box.close();
  box.addEventListener('close',()=>{
    if(box.open)return;
    const old=priorFocus;
    inventory=[];pages=[];priorFocus=null;parentDialog=null;
    query.value='';article.replaceChildren();list.replaceChildren();
    if(old&&old.isConnected&&old!==document.body)old.focus({preventScroll:true})
  });
  window.localHelp=()=>open();
  return {open,command,handleCommand}
}

const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const src=fs.readFileSync('portable/bridge.js','utf8');
const env={store:'fiction',prompts:0,events:[],submitted:[]};
const code=src.slice(src.indexOf('  function reconnect('),src.indexOf('  function picker('));
vm.runInNewContext(`
  let key='fiction';
  const sessionStorage={removeItem(k){store=null}};
  const unlock=()=>{if(key)return;prompts++;return new Promise(resolve=>{globalThis.accept=()=>{key='new';resolve()}})};
  const window={addEventListener(_,ready){globalThis.ready=ready},receive(e){events.push(e)}};
  const fetch=async (_,opt)=>{
    submitted.push(JSON.parse(opt.body).action);
    if(opt.headers['X-Desk-Key']==='fiction')return {status:403};
    return {ok:true,json:async()=>({kind:'workspaceLoaded',rev:1})}
  };
  ${code}
  globalThis.test=()=>Promise.all([send({action:'loadWorkspace'}),send({action:'deleteSession'})])
`,env);
(async()=>{
  env.ready();
  const result=env.test();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(env.store,null);assert.equal(env.prompts,1);
  env.accept();await result;
  assert.equal(env.submitted.filter(s=>s==='deleteSession').length,1);
  assert.ok(env.events.some(e=>e.kind==='sessionError'));
  assert.ok(env.events.some(e=>e.kind==='workspaceLoaded'));
})().catch(err=>{console.error(err);process.exitCode=1});

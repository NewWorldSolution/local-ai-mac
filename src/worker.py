#!/usr/bin/env python3
"""Single-job local worker. Standard input/output carry JSON lines from the desktop app."""
from pathlib import Path
import contextlib, fcntl, http.client, json, os, re, secrets, signal, socket
import subprocess as sp
import sys, tempfile, threading, time

ROOT=Path.home()/'Library/Application Support/Local AI Mac'
RES=S=STRATA_PROFILE=TOKENIZER=MAG_HOME=MAG=MAG_BIN=None

def device_path(config,key):
    name=config.get(key)
    if not isinstance(name,str) or not name or '\0' in name:raise ValueError()
    path=Path(name).expanduser()
    if not path.is_absolute():raise ValueError()
    return path

def optional_engines(cfg):
    global RES,S,STRATA_PROFILE,TOKENIZER,MAG_HOME,MAG,MAG_BIN
    RES=S=STRATA_PROFILE=TOKENIZER=MAG_HOME=MAG=MAG_BIN=None
    if cfg.get('enableStrata') is True:
        obj=cfg.get('strata')
        if not isinstance(obj,dict):raise ValueError()
        tag=obj.get('tag')
        if not isinstance(tag,str) or not re.fullmatch(r'[A-Za-z0-9._+-]{1,128}',tag):raise ValueError()
        RES=device_path(obj,'resources')
        S=RES/'control/bin/strata'
        STRATA_PROFILE=device_path(obj,'profile')
        TOKENIZER=device_path(obj,'tokenizer')
        MODELS['4']=(tag,tag,'Strata')
    if cfg.get('enableMagnitude') is True:
        obj=cfg.get('magnitude')
        if not isinstance(obj,dict):raise ValueError()
        MAG_HOME=device_path(obj,'home')
        MAG=MAG_HOME/'bin/magnitude'
        MAG_BIN=device_path(obj,'inference')
        if MAG_HOME.resolve() not in MAG_BIN.resolve().parents:raise ValueError()

def executable(*names):
    paths=[Path(name) for name in names]
    return next((p for p in paths if p.is_file() and os.access(p,os.X_OK)), paths[0])

O=executable('/opt/homebrew/bin/ollama','/usr/local/bin/ollama',
             '/Applications/Ollama.app/Contents/Resources/ollama',
             Path.home()/'Applications/Ollama.app/Contents/Resources/ollama')
LL=executable('/opt/homebrew/bin/llama-server','/usr/local/bin/llama-server',
              '/opt/homebrew/opt/ollama/libexec/lib/ollama/llama-server',
              '/usr/local/opt/ollama/libexec/lib/ollama/llama-server')
DEFAULT_MODELS=Path.home()/'.ollama/models'
M=DEFAULT_MODELS
MODELS={}
MANIFESTS={}
# Use stable IDs so a saved conversation can never silently switch models
# when the user adds or removes a local installation.
def local_version(data):
    version=data.get('version') if isinstance(data,dict) else None
    if not isinstance(version,str) or not re.fullmatch(r'\d+\.\d+\.\d+(?:[-+][\w.+-]+)?',version):
        raise RuntimeError('Cannot confirm the local Ollama version. No model request sent.')
    return version

def chat_manifest(path,tag):
    try:
        data=json.loads(path.read_bytes())
        if not isinstance(data,dict) or data.get('remote_host') or data.get('remote_model'):return False
        config={}
        if data.get('config'):
            source=blob_path(data['config'])
            if source.is_file() and source.resolve()==source and source.stat().st_size<=1048576:
                config=json.loads(source.read_bytes())
        if not isinstance(config,dict) or config.get('remote_host') or config.get('remote_model'):return False
        for source in (config,data):
            caps=source.get('capabilities')
            if caps:return isinstance(caps,list) and 'completion' in caps
        families=config.get('model_families') or []
        if not isinstance(families,list):return False
        text=':'.join([tag,str(config.get('model_family','')),str(config.get('model_type',''))]+[str(f) for f in families])
        return not re.search(r'embed|(?:^|[/_.:-])(?:bge|bert|nomic-bert|e5|minilm|gte|rerank)(?:[/_.:-]|$)',text,re.I)
    except (ValueError,TypeError,RuntimeError,OSError,AttributeError):return False

def require_chat(rows,tag):
    row=next((x for x in rows if isinstance(x,dict) and x.get('name')==tag),None)
    if row is None:raise RuntimeError('That local model was not found. No download was started.')
    caps=row.get('capabilities')
    if caps is None or caps==[]:
        # A local listing can omit capabilities. Recheck the exact discovered
        # registry and tag, without constructing a new path from the response.
        manifest=MANIFESTS.get('model:'+tag)
        if manifest is not None and chat_manifest(manifest,tag):return
    elif isinstance(caps,list) and 'completion' in caps:
        return
    raise RuntimeError('This model does not advertise chat support. Choose a chat model.')

def discover():
    global M
    MODELS.clear()
    optional_engines({})
    MANIFESTS.clear()
    path=ROOT/'Device.json'
    try:
        cfg=json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
        if not isinstance(cfg,dict):raise ValueError()
        location=ROOT/'Device/Models.json'
        selected=json.loads(location.read_text(encoding='utf-8')) if location.exists() else {}
        if not isinstance(selected,dict):raise ValueError()
        M=Path(selected.get('folder') or os.environ.get('OLLAMA_MODELS') or DEFAULT_MODELS).expanduser()
        if not M.is_absolute():raise ValueError()
        llama=cfg.get('llamaModels',[])
        if not isinstance(llama,list) or not all(isinstance(x,str) for x in llama):raise ValueError()
    except (ValueError,TypeError,OSError,RuntimeError):
        return 'Check Device.json in Application Support → Local AI Mac, then refresh.'
    root=M/'manifests'
    try:
        for path in sorted(root.glob('*/*/*/*')):
            registry,namespace,group,key=path.relative_to(root).parts
            if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]*(?::[0-9]{1,5})?',registry):continue
            if path.resolve()!=root.resolve()/path.relative_to(root):continue
            if (not all(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.+-]{0,127}',v) for v in (namespace,group,key))
                    or not path.is_file() or path.is_symlink() or path.stat().st_size>1048576):
                continue
            tag=('' if namespace=='library' else namespace+'/')+group+':'+key
            if registry!='registry.ollama.ai':tag=registry+'/'+namespace+'/'+group+':'+key
            if tag.lower().endswith(('-cloud',':cloud')) or not chat_manifest(path,tag):continue
            i='model:'+tag
            MODELS[i]=(tag,tag,'llama-server' if tag in llama else 'Ollama')
            MANIFESTS[i]=path
    except OSError:
        return 'Could not read the local Ollama model directory. Check Settings.'
    try:optional_engines(cfg)
    except (ValueError,TypeError,OSError,RuntimeError):
        optional_engines({})
        MODELS.pop('4',None)
        return 'Check optional engine settings in Device.json. Use absolute local paths.'
    if not MODELS:
        return 'No local models found. Open Settings for device setup, then refresh.'
    if not O.is_file() and all(ollama(i) for i in MODELS):
        return 'Install Ollama on this Mac, then reopen the app. See Settings for setup.'
    return ''

def ollama(i):
    return MODELS[i][2]=='Ollama'

def blob_path(layer):
    digest=layer.get('digest','')
    if not isinstance(digest,str) or not re.fullmatch('sha256:[0-9a-f]{64}',digest):
        raise RuntimeError('Invalid local model manifest.')
    return M/'blobs'/digest.replace(':','-')

CTX=8192
OUTPUT=4096
BUDGETS={8192:(2048,4096,6144),16384:(2048,4096,6144,8192)}

def token_limits(request):
    ctx=request.get('context',CTX)
    output=request.get('output',OUTPUT)
    if type(ctx) is not int or type(output) is not int or output not in BUDGETS.get(ctx,()):
        raise RuntimeError('Choose a supported context and reply limit.')
    return ctx,output

def extra_room(ctx):
    # Conservative allowance in GiB for the larger cache. The pressure monitor stays active.
    return (ctx-CTX)/8192

def context_hint(ctx):
    return ('Try 16K context, a shorter prompt or Compact in Chat.' if ctx==CTX
            else 'Shorten the prompt or use Compact in Chat to summarize earlier messages.')

def length_hint(ctx,output,seen,thinking,prompt_count,generated):
    if not seen and thinking:
        prefix='Thinking reached a token limit before a visible answer.'
    elif not seen:
        prefix='The model reached a token limit before a visible answer.'
    else:
        prefix='The answer stopped at a token limit.'
    if generated is not None and generated>=output:
        prefix+=f' It used the full {output:,}-token reply budget.'
    elif prompt_count is not None and generated is not None and prompt_count+generated>=ctx-1:
        return prefix+' '+context_hint(ctx)
    if not seen and thinking:
        return prefix+' Turn thinking off for a short request, or raise the reply limit if possible.'
    if output<max(BUDGETS[ctx]):
        return prefix+' Raise the reply limit or ask for a shorter answer.'
    if ctx==CTX:
        return prefix+' Try 16K context and an 8K reply.'
    return prefix+' Ask for the answer in smaller sections.'

os.umask(0o077)

def pressure():
    t=sp.check_output(['/usr/sbin/sysctl','kern.memorystatus_vm_pressure_level','vm.swapusage'],text=True)
    return int(re.search(r'pressure_level:\s*(\d+)',t)[1]),float(re.search(r'used\s*=\s*([\d.]+)M',t)[1])

def available():
    t=sp.check_output(['/usr/bin/vm_stat'],text=True)
    pages=sum(int(re.search(k+r':\s*(\d+)',t)[1]) for k in ('Pages free','File-backed pages'))
    return pages*int(re.search(r'page size of (\d+)',t)[1])/2**30

def package(i):
    if i=='4':
        config=STRATA_PROFILE
        if not (S.is_file() and config.is_file() and (TOKENIZER/'vocab.json').is_file()):
            raise RuntimeError('Strata or the prepared tokenizer is missing.')
        prof=json.loads(config.read_text())
        if Path(prof['exe']).resolve().parent.parent!=RES/'engine-bundle' or not Path(prof['exe']).is_file():
            raise RuntimeError('The tested Strata engine is missing or changed.')
        args=prof['args']
        for k in ('--native','--ple-gguf','--expert-profile','--pack'):
            if not Path(args[args.index(k)+1]).exists():raise RuntimeError('A local Strata model component is missing.')
        return 16.0,prof
    manifest=MANIFESTS[i]
    if not manifest.is_file():raise RuntimeError('This model is missing from Ollama.')
    data=json.loads(manifest.read_text())
    if data.get('remote_host') or data.get('remote_model'):raise RuntimeError('Choose a local model.')
    layers=data['layers']
    if not all(type(x.get('size')) is int and x['size']>=0 for x in layers):
        raise RuntimeError('Invalid model size.')
    weights=next(x for x in layers if x['mediaType'].endswith('.model'))
    blob=blob_path(weights)
    if not blob.is_file() or blob.stat().st_size!=weights['size']:raise RuntimeError('The model file is missing or incomplete.')
    if MODELS[i][2]=='llama-server' and not LL.is_file():raise RuntimeError('The installed text engine was not found.')
    if ollama(i) and not O.is_file():raise RuntimeError('The Ollama program is missing.')
    return (weights['size'] if MODELS[i][2]=='llama-server' else sum(x['size'] for x in layers))/2**30+3,blob

# Magnitude 0.3.41. Start only for a user request. No pull, connect or update commands.
MAG_SANDBOX=Path('/usr/bin/sandbox-exec')
MAG_PROFILE='(version 1) (allow default) (deny network-outbound (remote ip "*:*")) (allow network-outbound (remote ip "localhost:*"))'

def mag_present():
    return (MAG is not None and MAG_BIN is not None and MAG.is_file() and MAG_BIN.is_file() and MAG_SANDBOX.is_file()
            and MAG.resolve()==MAG_HOME/'cli/0.3.41/magnitude'
            and MAG_BIN.name=='magnitude-inference' and MAG_HOME.resolve() in MAG_BIN.resolve().parents)

def mag_command(*args):
    return [str(MAG_SANDBOX),'-p',MAG_PROFILE,str(MAG),*args]

def mag_setup(port,tmp):
    if not mag_present():
        raise RuntimeError('The installed Magnitude 0.3.41 runtime is unavailable.')
    cfg=json.loads((MAG_HOME/'config.json').read_text())
    if cfg.get('network',{}).get('enabled') or cfg.get('providers'):
        raise RuntimeError('Magnitude must use this Mac only, with no external providers.')
    if cfg.get('autoDownloadUpdates') is not False or cfg.get('pinnedVersion')!='0.3.41':
        raise RuntimeError('The offline Magnitude configuration changed. Check the version and update settings.')
    env={k:os.environ[k] for k in ('HOME','USER','LOGNAME','LANG','TMPDIR','LC_ALL','LC_CTYPE') if k in os.environ}
    env.update(PATH='/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
               MAGNITUDE_HOME=str(MAG_HOME),MAGNITUDE_PORT=str(port),NO_PROXY='localhost,127.0.0.1,::1',
               HF_HUB_OFFLINE='1',HF_HUB_DISABLE_TELEMETRY='1',NO_COLOR='1')
    return mag_command('serve'),env,tmp,'/inference/v1/models'

def mag_sizes(i,path):
    # External installations may include their projector. Do not select by display name.
    if i=='4':
        args=path['args']
        files=[Path(args[args.index(key)+1]) for key in ('--native','--ple-gguf')]
        if len(set(files))!=2 or len({p.parent for p in files})!=1:
            raise RuntimeError('The split model files do not share a folder.')
        return {sum(p.stat().st_size for p in files)},files[0].parent.resolve()
    manifest=MANIFESTS[i]
    size=path.stat().st_size
    sizes={size}
    for layer in json.loads(manifest.read_text())['layers']:
        if layer['mediaType'].endswith('.projector'):
            projector=blob_path(layer)
            if projector.is_file() and projector.stat().st_size==layer['size']:
                sizes.add(size+layer['size'])
    return sizes,None

def mag_existing(rows,sizes,folder):
    matches=[]
    for row in rows:
        origin=row.get('origin') or {}
        source=origin.get('source') or {}
        state=row.get('acquisitionState') or {}
        if origin.get('_tag')!='Found' or state.get('_tag')!='External':continue
        if folder is not None:
            if source.get('_tag')!='Folder' or Path(source.get('path','')).resolve()!=folder:continue
        elif source.get('_tag')!='Ollama':continue
        counts=[row.get('storageBytes'),(state.get('installation') or {}).get('installedBytes'),
                ((row.get('servingState') or {}).get('metadata') or {}).get('storageBytes')]
        if not sizes.intersection(counts):continue
        if not re.fullmatch(r'local:[a-z0-9._+-]+:[a-f0-9]+',row.get('modelId','')):continue
        matches.append(row)
    if len(matches)>1:raise RuntimeError('Several local files match. Magnitude did not choose one.')
    return matches[0] if matches else None

def mag_cli(proc,env,cancel,*args,timeout=55):
    if cancel.is_set():raise Cancelled()
    if proc.poll() is not None:raise RuntimeError('Magnitude stopped before the request finished.')
    with sp.Popen(mag_command('models',*args,'--json'),env=env,stdin=sp.DEVNULL,
                  stdout=sp.PIPE,stderr=sp.PIPE) as cli:
        deadline=time.monotonic()+timeout
        try:
            while True:
                if cancel.is_set():raise Cancelled()
                if proc.poll() is not None:raise RuntimeError('Magnitude stopped during setup.')
                if time.monotonic()>=deadline:raise RuntimeError('Magnitude took too long to prepare this model.')
                try:out,err=cli.communicate(timeout=.35);break
                except sp.TimeoutExpired:pass
        finally:
            if cli.poll() is None:cli.kill()
    if cancel.is_set():raise Cancelled()
    if cli.returncode:
        # Keep server diagnostics and local paths out of the conversation.
        raise RuntimeError('Magnitude could not complete the local '+args[0]+' command. No download was requested.')
    try:return json.loads(out)
    except ValueError:raise RuntimeError('Magnitude returned an unreadable model list.')

def mag_prepare(proc,env,i,path,mode,send,cancel,ctx=CTX):
    sizes,folder=mag_sizes(i,path)
    send('phase',text='Finding existing weights')
    def find():
        data=mag_cli(proc,env,cancel,'list','--all')
        return mag_existing(data.get('models',[]),sizes,folder)
    row=None
    for _ in range(10):
        row=find()
        if row:break
        if cancel.wait(1):raise Cancelled()
    if not row:
        raise RuntimeError('Magnitude could not match this installed GGUF. No files were downloaded. Try the original engine.')
    mid=row['modelId']
    send('phase',text='Preparing Magnitude')
    if (row.get('drafterChoice') or {}).get('_tag')!='None':
        mag_cli(proc,env,cancel,'drafter',mid,'none',timeout=120)
    if (row.get('contextChoice') or {}).get('tokens')!=ctx:
        mag_cli(proc,env,cancel,'context',mid,f'{ctx//1024}k',timeout=120)
    for _ in range(15):
        row=find()
        if row and row['modelId']==mid:
            serving=row.get('servingState') or {}
            if ((row.get('contextChoice') or {}).get('tokens')==ctx
                and (row.get('drafterChoice') or {}).get('_tag')=='None'
                and not row.get('drafter') and not row.get('drafterPending')
                and serving.get('_tag')=='Assessed'):
                if (serving.get('assessment') or {}).get('_tag')!='Fits':
                    raise RuntimeError(f'Magnitude cannot run this GGUF at {ctx//1024}K on the current hardware.')
                caps=(serving.get('capabilities') or {}).get('reasoning') or {}
                efforts=caps.get('efforts') or []
                effort='none' if mode=='off' else mode
                if mode=='on':
                    effort=caps.get('defaultEffort')
                    if not effort or effort=='none':
                        effort=next((x for x in ('medium','high','low','minimal','max','xhigh','adaptive') if x in efforts),None)
                if (efforts and effort not in efforts) or (not efforts and mode!='off'):
                    raise RuntimeError('Magnitude does not offer that thinking setting for this file. Choose another level or the original engine.')
                return mid,effort if efforts else None
        if cancel.wait(1):raise Cancelled()
    raise RuntimeError(f'Magnitude did not confirm the local {ctx//1024}K setup. Try the original engine.')


def already_running():
    names=sp.check_output(['/bin/ps','-A','-o','ucomm='],text=True)
    return any(s.strip().lower().startswith('magnitude') or s.strip() in ('strata','llama-server','ollama-mlx','ollama_llama_ser','mlx_lm.server') for s in names.splitlines())

def clean(s):
    return ''.join(c for c in s if c in '\n\t' or (ord(c)>=32 and not 127<=ord(c)<=159))

def configure(i,mode,path,tmp,port,token,ctx=CTX):
    tag=MODELS[i][1]
    env=dict(os.environ,PATH='/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',PYTHONDONTWRITEBYTECODE='1',
             HF_HUB_OFFLINE='1',OLLAMA_NO_CLOUD='1',OLLAMA_NOPRUNE='1',OLLAMA_NOHISTORY='1',
             OLLAMA_MODELS=str(M),OLLAMA_HOST='127.0.0.1:'+str(port),OLLAMA_CONTEXT_LENGTH=str(ctx),
             OLLAMA_NUM_PARALLEL='1',OLLAMA_MAX_LOADED_MODELS='1')
    if ollama(i):
        # The model store is input only. Run our private server with the
        # same local-only outbound policy used by the alternate runtime.
        policy=MAG_PROFILE+' (deny file-write* (subpath (param "MODEL_ROOT")))'
        return [str(MAG_SANDBOX),'-D','MODEL_ROOT='+str(M.resolve()),'-p',policy,
                str(O),'serve'],env,tmp,'/api/version'
    if MODELS[i][2]=='llama-server':
        env['LLAMA_API_KEY']=token
        cmd=[str(LL),'-m',str(path),'--alias',tag,'--offline','--parallel','1','--host','127.0.0.1','--port',str(port),
             '--ctx-size',str(ctx),'--reasoning','off' if mode=='off' else 'on','--reasoning-format','deepseek',
             '--jinja','--no-ui','--no-agent','--no-slots','--cache-ram','0','--flash-attn','on','--fit','on',
             '--fit-target','3072','--load-mode','mmap','--no-warmup','-t','4','--no-repack','--ubatch-size','128',
             '--batch-size','256','--threads-batch','4']
        return cmd,env,tmp,'/health'
    env['STRATA_API_KEY']=token
    args=list(path['args'])
    if '--max-context' not in args:raise RuntimeError('The Strata profile needs a context setting.')
    args[args.index('--max-context')+1]=str(ctx)
    prof=dict(exe=path['exe'],args=args,cwd=str(RES/'control'),tokenizer=str(TOKENIZER),
              model_name=tag,host='127.0.0.1',port=port,log=str(tmp/'session.log'),backend='metal',lib_dirs=[],
              env={'STRATA_METAL_STREAM':'1','STRATA_METAL_ARENA_GB':'6','STRATA_PLE_AUTO_RAM':'0'},
              open_browser=False,drafting='off',mtp=False)
    cfg=tmp/'profile.json'
    cfg.write_text(json.dumps(prof))
    return [str(S),'serve','--profile',str(cfg),'--parallel','1','--offline','--shutdown-timeout','4'],env,RES/'control','/v1/models'

def message(i,mode,history,ctx=CTX,output=OUTPUT):
    body=dict(model=MODELS[i][1],messages=history,stream=True)
    if ollama(i):
        body.update(keep_alive=0,truncate=False,options={'num_ctx':ctx,'num_predict':output})
        if mode!='auto':body['think']=mode=='on'
        return '/api/chat',body
    body.update(max_tokens=output,chat_template_kwargs={'enable_thinking':mode!='off'})
    if i=='4':body['reasoning_effort']='none' if mode=='off' else mode
    return '/v1/chat/completions',body

def stop_owned(proc,force=False):
    if proc.poll() is None:
        with contextlib.suppress(ProcessLookupError,PermissionError):
            os.killpg(proc.pid,signal.SIGKILL if force else signal.SIGTERM)

def monitor(proc,base,done,guard,cancel):
    streak=0
    while not done.wait(.5):
        if cancel.is_set():
            stop_owned(proc)
            if not done.wait(4):stop_owned(proc,True)
            return
        if proc.poll() is not None:return
        try:
            level,swap=pressure()
            streak=streak+1 if level>=2 or swap-base>768 else 0
            if level<4 and streak<2:continue
            warning='Memory pressure rose. Try a smaller model after closing unused apps.'
        except Exception:
            warning='Memory monitoring stopped, so this chat was unloaded.'
        guard.append(warning)
        stop_owned(proc)
        if not done.wait(8):stop_owned(proc,True)
        return


class Cancelled(Exception):pass

def stream(port,headers,i,mode,history,send,cancel,magnitude=None,ctx=CTX,output=OUTPUT):
    if magnitude is None:
        route,body=message(i,mode,history,ctx,output)
    else:
        mid,effort=magnitude
        route='/inference/v1/chat/completions'
        body=dict(model=mid,messages=history,stream=True,max_tokens=output)
        if effort is not None:body['reasoning_effort']=effort
    con=http.client.HTTPConnection('127.0.0.1',port,timeout=420)
    finish=None
    seen=thinking=visible=False
    prompt_count=generated=None
    send('phase',text='Processing prompt')
    try:
        con.request('POST',route,json.dumps(body),headers)
        response=con.getresponse()
        if response.status!=200:
            reason=response.read(700).decode(errors='replace')
            if any(w in reason.lower() for w in ('context','length','too long','tokens')):
                raise RuntimeError('The conversation and requested reply exceed the available space. '+context_hint(ctx))
            raise RuntimeError('The local engine could not answer. '+clean(reason)[:160])
        for raw in response:
            if cancel.is_set():raise Cancelled()
            if not raw.strip():continue
            if magnitude is None and ollama(i):
                evt=json.loads(raw)
                if evt.get('error'):raise RuntimeError(clean(str(evt['error']))[:200])
                item=evt.get('message',{})
                if evt.get('done'):
                    finish=evt.get('done_reason') or 'stop'
                    prompt_count=evt.get('prompt_eval_count')
                    generated=evt.get('eval_count')
            else:
                if not raw.startswith(b'data:'):continue
                if raw[5:].strip()==b'[DONE]':break
                evt=json.loads(raw[5:].strip())
                if 'error' in evt:raise RuntimeError('The local engine interrupted the answer.')
                if isinstance(evt.get('usage'),dict):
                    prompt_count=evt['usage'].get('prompt_tokens')
                    generated=evt['usage'].get('completion_tokens')
                if not evt.get('choices'):continue
                choice=evt['choices'][0]
                finish=choice.get('finish_reason') or finish
                item=choice.get('delta',{})
            if not visible and not thinking and (item.get('thinking') or item.get('reasoning') or item.get('reasoning_content')):
                send('phase',text='Thinking')
                thinking=True
            piece=clean(item.get('content') or '')
            if piece:
                if not seen:send('phase',text='Answering')
                seen=True
                if piece.strip():visible=True
                send('text',text=piece)
            if finish:break
    finally:
        con.close()
    if not finish:raise RuntimeError('The response was interrupted. Try again.')
    if type(prompt_count) is not int:prompt_count=None
    if type(generated) is not int:generated=None
    if prompt_count is not None or generated is not None:
        send('usage',prompt=prompt_count,generated=generated)
    if finish in ('length','max_tokens'):
        return length_hint(ctx,output,visible,thinking,prompt_count,generated)
    if finish not in ('stop','eos','end_turn'):return 'The engine ended this response early.'
    if not visible:raise RuntimeError('No final answer arrived. Try a shorter prompt or turn thinking off.')
    return ''

def run_model(i,mode,history,send,cancel,engine='default',ctx=CTX,output=OUTPUT):
    mag=engine=='magnitude'
    if mode=='auto' and (mag or not ollama(i)):mode='on'
    start=time.monotonic()
    send("phase",text="Checking memory")
    need,path=package(i)
    need+=extra_room(ctx)
    level,base=pressure()
    if already_running():raise RuntimeError('A model is already running. Stop that chat before loading another.')
    if level!=1 or available()<need:raise RuntimeError('Not enough headroom right now. Close unused apps and refresh, or try a smaller model.')
    with tempfile.TemporaryDirectory(prefix='local-ai-') as name:
        tmp=Path(name)
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0))
            port=sock.getsockname()[1]
        token=secrets.token_hex(24)
        if mag:cmd,env,cwd,route=mag_setup(port,tmp)
        else:cmd,env,cwd,route=configure(i,mode,path,tmp,port,token,ctx)
        headers={'Content-Type':'application/json'}
        if not mag and not ollama(i):headers['Authorization']='Bearer '+token
        send("phase",text="Starting Magnitude" if mag else "Loading model")
        if cancel.is_set():raise Cancelled()
        done=threading.Event();guard=[]
        proc=sp.Popen(cmd,cwd=cwd,env=env,stdin=sp.DEVNULL,stdout=sp.DEVNULL,stderr=sp.DEVNULL,start_new_session=True)
        worker=threading.Thread(target=monitor,args=(proc,base,done,guard,cancel),daemon=True)
        worker.start()
        try:
            started=time.monotonic()
            while time.monotonic()-started<240:
                if cancel.is_set():raise Cancelled()
                if guard:raise RuntimeError(guard[0])
                if proc.poll() is not None:
                    if mag:raise RuntimeError('Magnitude did not start in local-only mode. Check the installed runtime before retrying.')
                    raise RuntimeError('The engine stopped during startup. Check free memory or try a smaller model.')
                con=http.client.HTTPConnection('127.0.0.1',port,timeout=2)
                try:
                    con.request('GET',route,headers=headers)
                    resp=con.getresponse()
                    raw=resp.read()
                    if resp.status==200:
                        if not mag and ollama(i) and route=='/api/version':
                            local_version(json.loads(raw))
                            route='/api/tags'
                            continue
                        if not mag and ollama(i):
                            require_chat(json.loads(raw)['models'],MODELS[i][1])
                        break
                except OSError:pass
                finally:con.close()
                time.sleep(.25)
            else:raise RuntimeError('The model took too long to start.')
            if cancel.is_set():raise Cancelled()
            match=mag_prepare(proc,env,i,path,mode,send,cancel,ctx) if mag else None
            if (mag or ollama(i)) and available()<need:
                raise RuntimeError('Available memory changed before loading. Try a smaller model.')
            if cancel.is_set():raise Cancelled()
            if guard:raise RuntimeError(guard[0])
            warning=stream(port,headers,i,mode,history,send,cancel,match,ctx,output)
            elapsed=round(time.monotonic()-start,2)
        except Exception:
            if cancel.is_set():raise Cancelled()
            if guard:raise RuntimeError(guard[0])
            raise
        finally:
            # Give an owned foreground server the opportunity to close its local model.
            # Terminate only this request's group. Never issue a global stop.
            if mag and proc.poll() is None and not cancel.is_set() and not guard:
                with contextlib.suppress(ProcessLookupError,sp.TimeoutExpired):
                    proc.terminate()
                    proc.wait(timeout=4)
            done.set()
            stop_owned(proc)
            try:proc.wait(timeout=7)
            except sp.TimeoutExpired:
                stop_owned(proc,True)
                proc.wait(timeout=5)
            worker.join(timeout=2)
        if guard:raise RuntimeError(guard[0])
        if cancel.is_set():raise Cancelled()
        return elapsed,warning

@contextlib.contextmanager
def lock():
    ROOT.mkdir(mode=0o700,parents=True,exist_ok=True)
    with (ROOT/'.session.lock').open('a') as f:
        try:fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:raise RuntimeError('Another Local AI session is open. If it’s in Terminal, type /bye there when finished.')
        yield

def snapshot():
    setup=discover()
    total=int(sp.check_output(['/usr/sbin/sysctl','-n','hw.memsize'],text=True))/2**30
    level,_=pressure()
    room=min(available(),total)
    models={}
    conflict=''
    try:
        with lock():
            if already_running():conflict='Another model is active. Finish that session first.'
    except RuntimeError as err:conflict=str(err)
    if level!=1:conflict='Mac memory pressure is elevated. Wait before starting a model.'
    for i in MODELS:
        try:
            need,_=package(i)
            models[i]=dict(need=round(need,2),fits=room>=need,installed=True,
                           extendedNeed=round(need+extra_room(16384),2),extendedFits=room>=need+extra_room(16384))
        except (OSError,ValueError,RuntimeError,KeyError,StopIteration,TypeError,AttributeError):
            models[i]=dict(need=0,fits=False,installed=False)
        models[i].update(name=MODELS[i][0],engine=MODELS[i][2])
    if not setup and not any(m['installed'] for m in models.values()):
        setup='No usable local weights found. Check your installation in Settings.'
    return dict(room=round(room,1),total=round(total,1),models=models,conflict=conflict,magnitude=mag_present(),
                setup=setup,modelDirectory=str(M),ollamaReady=O.is_file())

def validate(request):
    choices=request['choices']
    if not isinstance(choices,list) or len(choices) not in (1,2):raise ValueError()
    for c in choices:
        if c.get('engine','default') not in ('default','magnitude'):raise ValueError()
        if c['id'] not in MODELS or c['mode'] not in (('off','low','medium','high') if c['id']=='4' else ('off','on','auto')):raise ValueError()
    history=request['history']
    if not isinstance(history,list) or len(history)%2!=1 or (len(choices)==2 and len(history)!=1):raise ValueError()
    if any(m['role']!=('assistant' if n%2 else 'user') or not isinstance(m['content'],str) or not m['content'].strip() for n,m in enumerate(history)):raise ValueError()
    ctx,_=token_limits(request)
    if sum(len(m['content']) for m in history)>40000*(ctx//CTX):
        raise RuntimeError('This conversation exceeds the input size limit. '+context_hint(ctx))
    return choices,[dict(role=m['role'],content=m['content']) for m in history]

def run(request,cancel,emit):
    try:
        choices,history=validate(request)
        ctx,output=token_limits(request)
        with lock():
            for n,c in enumerate(choices):
                if cancel.is_set():return
                def send(kind,**kwargs):emit(kind,index=n,**kwargs)
                try:
                    if n:
                        send('phase',text='Waiting for memory after the first model')
                        for _ in range(60):
                            if cancel.wait(.5):return
                            if not already_running() and pressure()[0]==1 and available()>=package(c['id'])[0]+extra_room(ctx):break
                    seconds,warning=run_model(c['id'],c['mode'],history,send,cancel,c.get('engine','default'),ctx,output)
                    send('result',seconds=seconds,warning=warning)
                except Cancelled:return
                except RuntimeError as err:
                    send('error',text=clean(str(err))[:230])
                    if 'pressure' in str(err) or 'monitoring' in str(err):return
                except Exception:
                    send('error',text='Could not complete the local request. Check the engine and memory, then try again.')
    except RuntimeError as err:emit('error',text=str(err))
    except Exception:emit('error',text='Invalid request. Start a new chat.')

def main():
    import queue
    inbox=queue.Queue()
    def read():
        try:
            for line in sys.stdin:
                try:obj=json.loads(line)
                except ValueError:continue
                if isinstance(obj,dict):inbox.put(obj)
        finally:inbox.put({'action':'quit'})
    def emit(kind,**fields):
        try:print(json.dumps(dict(kind=kind,**fields),ensure_ascii=True),flush=True)
        except BrokenPipeError:inbox.put({'action':'quit'})
    def report():
        try:emit('status',**snapshot())
        except Exception:emit('offline',text='Could not check the Mac. Reopen Local AI.')
    def job(data,stop):
        try:run(data,stop,emit)
        finally:inbox.put({'action':'finished'})
    def finish(*args):inbox.put({'action':'quit'})
    signal.signal(signal.SIGTERM,finish)
    signal.signal(signal.SIGHUP,finish)
    threading.Thread(target=read,daemon=True).start()
    active=None
    stop=threading.Event()
    while True:
        obj=inbox.get()
        action=obj.get('action')
        if action=='quit':
            stop.set()
            if active:active.join(timeout=14)
            return
        if action=='cancel':stop.set()
        if action=='finished':
            if active:active.join()
            active=None
            report()
            emit('done',cancelled=stop.is_set())
        if action=='status' and not active:report()
        if action=='run' and not active:
            stop=threading.Event()
            active=threading.Thread(target=job,args=(obj,stop))
            active.start()

if __name__=='__main__':main()

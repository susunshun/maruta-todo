'use strict';
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const run=promisify(execFile);
const path=require('node:path');
const executable=process.env.ORCA_CLI_COMMAND || '/Applications/Orca.app/Contents/Resources/bin/orca';
function sessionId(value){
  const id=typeof value==='string'?value.trim().replace(/^orca_session_id:/,''):'';
  if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(id))throw new Error('Orcaの「Copy Orca Session ID」で取得したIDを入力してください。');
  return id;
}
async function query(args){
  const sendsMail=args[0]==='orchestration'&&args[1]==='send';
  const startsAgent=args[1]==='launch'||args[1]==='create';
  try{
    const {stdout}=await run(executable,[...args,'--environment','local','--json'],{timeout:startsAgent?90000:10000,maxBuffer:16*1024*1024});
    const reply=JSON.parse(stdout);
    if(reply.ok)return reply.result;
    if(sendsMail)throw Object.assign(new Error(),{stdout});
  }catch(error){
    if(sendsMail){
      let code=error.code;
      try{code=JSON.parse(error.stdout).error?.code??code;}catch{}
      const rejection={
        ENOENT:'Orca CLIがありません。インストール先を確認してください。',
        runtime_access_denied:'Orcaへのアクセスが拒否されました。接続設定を確認してください。',
        no_active_sender_terminal:'送信元のOrcaセッションを特定できません。Marutaを終了し、ローカルOrcaの専用ターミナルから起動してください。',
        method_not_found:'このOrcaはセッションへのメール送信に対応していません。Orcaのバージョンを確認してください。',
        invalid_argument:'Orcaが宛先または送信引数を拒否しました。CLIの対応版と宛先を確認してください。',
        not_found:'送信先が見つかりません。セッションを選び直してください。'
      }[code];
      if(rejection)throw Object.assign(new Error(rejection),{notSent:true});
      throw new Error('Orcaの送信結果を取得できません。履歴と受領状況を確認してください。');
    }
    if(startsAgent&&error.code!=='ENOENT')throw new Error('開始結果を確認できません。再度開始する前にOrcaのセッション一覧を確認してください。');
    if(error.code==='ENOENT')throw new Error('Orca CLIが見つかりません。Orcaのインストール先を確認してください。');
  }
  throw new Error('Orcaに照会できませんでした。ローカルのOrcaが起動しているか、セッションIDが正しいか確認してください。');
}
function place(row){
  return {title:row.title||'無題のセッション',workspace:row.workspace||'',repo:row.repo||'',state:row.state||''};
}
async function sessions(){
  const result=await query(['agent','list']);
  return result.agents.filter(row=>row.agent==='codex'&&row.orcaSessionId)
    .sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0))
    .map(row=>({...place(row),id:sessionId(row.orcaSessionId),worktreeId:row.worktreeId,
      repoKey:row.worktreeId?.split('::')[0]||row.repo}));
}
async function locate(value,request=query){
  const id=sessionId(value);
  const result=await request(['agent','show','orca_session_id:'+id]);
  if(sessionId(result.orcaSessionId)!==id)throw new Error('Orcaの応答のセッションIDが一致しません。');
  return result.places.map(row=>({
    ...place(row),kind:row.kind,worktreeId:row.worktreeId,paneKey:row.paneKey,
    key:JSON.stringify([row.worktreeId,row.paneKey,row.kind])
  }));
}
async function openLocation(id,key,request=query){
  sessionId(id);
  await request(['open']);
  const places=await locate(id,request);
  if(key==null&&places.length!==1)return {places};
  const target=key==null?places[0]:places.find(row=>row.key===key);
  if(!target)throw new Error('作業場所が変わりました。「作業場所を確認」で再取得してください。');
  if(!target.worktreeId)throw new Error('このセッションのワークスペースを特定できません。');
  const selector='id:'+target.worktreeId;
  if(target.kind==='terminal'){
    const {terminals}=await request(['terminal','list','--worktree',selector,'--limit','10000']);
    const terminal=terminals.find(row=>row.worktreeId===target.worktreeId&&
      row.tabId+':'+row.leafId===target.paneKey&&!row.orphaned&&row.handle);
    if(!terminal)throw new Error('対象のターミナルは現在開いていません。Orcaでワークスペースを確認してください。');
    await request(['terminal','switch','--terminal',terminal.handle]);
  }else if(target.kind==='chat'){
    if(target.worktreeId.startsWith('folder:'))throw new Error('フォルダ型ワークスペースはOrcaのサイドバーから開いてください。');
    await request(['worktree','activate','--worktree',selector]);
  }else{
    throw new Error('この種類のセッションは開けません。');
  }
  return {opened:target.kind,places};
}
function clip(value,limit){
  const text=typeof value==='string'?value.trim():'';
  if(text.length<=limit)return text;
  // Preserve both the opening topic and the conclusion of longer reports.
  const head=Math.floor(limit*0.65);
  return text.slice(0,head)+' … '+text.slice(-(limit-head));
}
async function summary(value,request=query){
  const id=sessionId(value);
  const history=await request(['agent','read','orca_session_id:'+id,'--limit','100']);
  if(sessionId(history.orcaSessionId)!==id)throw new Error('Orcaの履歴が一致しません。');
  const turns=[];
  for(const e of history.entries){
    if(e.kind==='message'&&e.role==='user'&&e.text?.trim()){
      turns.push({request:clip(e.text,900),reports:[],activity:''});
      continue;
    }
    const report=e.kind==='message'&&e.role==='assistant'&&e.text?.trim();
    const tool=e.kind==='tool'&&e.name;
    if(!report&&!tool)continue;
    if(!turns.length)turns.push({request:'',reports:[],activity:''});
    const turn=turns.at(-1);
    if(report){
      turn.reports.push(clip(e.text,1400));
      if(turn.reports.length>3)turn.reports.splice(1,1);
    }
    if(tool)turn.activity=clip(e.name,100);
  }
  return {state:history.state||'',turns:turns.slice(-5)};
}
async function workspaces(request=query){
  await request(['open']);
  const result=await request(['worktree','list','--limit','10000']);
  const roots=new Map(result.worktrees.filter(w=>w.isMainWorktree&&w.repoId&&w.path).map(w=>[w.repoId,w.path]));
  return result.worktrees.filter(w=>!w.isArchived&&!w.isBare&&(!w.hostId||w.hostId==='local'))
     .sort((a,b)=>(b.lastActivityAt||0)-(a.lastActivityAt||0))
    .map(w=>{
      const root=roots.get(w.repoId);
      return {id:w.id,name:w.displayName||w.branch||w.path,path:w.path,branch:w.branch,
        repoKey:w.repoId,repo:root?path.basename(root):w.repoId};
    });
}
async function launch(task,target,request=query){
  const options=await workspaces(request);
  const prompt=['次のTodoの目的と、最初に取り組む作業を整理してください。',task.title,task.notes].filter(Boolean).join('\n\n');
  let worktreeId,args;
  if(typeof target==='string'){
    worktreeId=target;
    if(!options.some(w=>w.id===worktreeId))throw new Error('開始先のワークツリーを選び直してください。');
    args=['agent','launch','--agent','codex','--surface','chat','--worktree','id:'+worktreeId,'--prompt',prompt];
  }else{
    const repo=target?.repoKey;
    const name=typeof target?.name==='string'?target.name.trim():'';
    if(!repo||!options.some(w=>w.repoKey===repo))throw new Error('作成先のリポジトリを選び直してください。');
    if(!name||name.length>120||/[\x00-\x1f]/.test(name)||name.startsWith('-'))throw new Error('ワークツリー名を確認してください。');
    args=['worktree','create','--repo','id:'+repo,'--name',name,'--no-parent','--agent','codex','--surface','chat','--prompt',prompt];
  }
  const result=await request(args);
  worktreeId??=result.worktree?.id??result.worktreeId??result.id;
  const launch=result.launch??result;
  const outcome=launch.outcome;
  if(outcome?.kind==='structured'&&outcome.sessionId)return sessionId(outcome.sessionId);
  if(outcome?.kind==='terminal'&&outcome.handle&&worktreeId){
    const list=await request(['terminal','list','--worktree','id:'+worktreeId,'--limit','10000']);
    const pane=list.terminals.find(t=>t.handle===outcome.handle);
    if(pane){
      const agents=await request(['agent','list','--worktree','id:'+worktreeId]);
      const agent=agents.agents.find(a=>a.worktreeId===worktreeId&&a.paneKey===pane.tabId+':'+pane.leafId&&a.orcaSessionId);
      if(agent)return sessionId(agent.orcaSessionId);
    }
  }
  throw new Error('開始結果からセッションIDを取得できませんでした。Orcaを確認し、「セッションを選ぶ」から紐付けてください。');
}
module.exports={query,sessionId,sessions,locate,openLocation,summary,workspaces,launch};

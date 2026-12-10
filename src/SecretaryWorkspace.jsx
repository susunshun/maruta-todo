import React,{useEffect,useState} from 'react';
import Secretary from './Secretary.jsx';
import SecretaryConversation from './SecretaryConversation.jsx';
import ChatMarkdown from './ChatMarkdown.jsx';

const api=window.michi;
const states={
  working:'作業中',blocked:'停止中',waiting:'待機中',idle:'待機中',done:'待機中',
  failed:'失敗',unknown:'状態不明'
};
const actions={answer:'回答待ち',approval:'承認待ち',review:'レビュー待ち',unblock:'対応が必要'};
const resultHistoryKey='maruta.secretary.readResults';
const sessionViewKey='maruta.secretary.sessionView';
const date=new Intl.DateTimeFormat('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});

function loadReadResults(){
  try {return new Map(JSON.parse(localStorage.getItem(resultHistoryKey))??[]);}
  catch {return new Map();}
}

function groupByWorktree(sessions) {
  // The API orders sessions by most recent update, so each group's first session also ranks its group.
  const groups=new Map();
  for(const session of sessions){
    const key=session.worktreeId || '';
    if(!groups.has(key)){
      groups.set(key,{key,name:key&&session.workspace||'ワークツリー不明',repo:session.repo,sessions:[]});
    }
    groups.get(key).sessions.push(session);
  }
  return [...groups.values()];
}

function WorkingBadge({count}) {
  return <span className="secretary-state secretary-working">作業中{count!=null&&' '+count+'件'}</span>;
}

function SessionCard({session,onReply,onOpenTask,resultRead,onReadResult,showWorkspace,Icon}) {
  const [places,setPlaces]=useState(null),[error,setError]=useState(''),[opening,setOpening]=useState(false);
  const {id,title,workspace,state,todos,report,action,artifact,updatedAt}=session;
  const label=action?.type==='result'?(resultRead?'結果あり':'新着結果'):actions[action?.type];
  const requiresAction=Boolean(actions[action?.type]);
  const unread=action?.type==='result'&&!resultRead;
  async function open(key) {
    if (opening) return;
    setError('');setOpening(true);
    try {
      const result=await api.orcaOpen(id,key);
      setPlaces(result.places??null);
    } catch(e){setError(e.message);}
    finally{setOpening(false);}
  }
  return <details className="secretary-session" onToggle={event=>{
    if(event.currentTarget.open&&unread)onReadResult(id,action.resultKey);
  }}>
    <summary>
      <strong>{title}</strong>
      {showWorkspace&&<span className="secretary-session-workspace">
        <Icon name="folder" size={13}/><span>{workspace||'ワークツリー不明'}</span>
      </span>}
      {label&&<span className="secretary-next">
        <span className={'secretary-state'+(requiresAction?' attention':unread?' fresh':'')}>{label}</span>
        <span className="secretary-next-summary">{action.summary}</span>
      </span>}
      <span className="secretary-session-meta">
        {state==='working'?<WorkingBadge/>:<span className="secretary-runtime-state">{states[state]||states.unknown}</span>}
        <span>{updatedAt>1?'更新 '+date.format(updatedAt):'更新日時不明'}</span>
      </span>
      {!label&&report&&<span className="secretary-session-preview">{report}</span>}
    </summary>
    <div className="secretary-session-body">
      {!showWorkspace&&workspace&&<small>{workspace}</small>}
      {report&&<ChatMarkdown body={report}/>}
      {artifact&&<p><strong>成果物　</strong>{artifact}</p>}
      <div className="secretary-actions">
        <button className="btn small" disabled={opening} onClick={()=>open()}>Orcaで開く</button>
        <button className="btn small" onClick={()=>onReply(id)}>{action?.type==='answer'?'このセッションに回答':'このセッションについて相談'}</button>
        {unread&&<button className="text-btn" onClick={()=>onReadResult(id,action.resultKey)}>既読にする</button>}
      </div>
      {todos.length>0&&<div className="secretary-actions">{todos.map(todo=>
        <button className="text-btn" key={todo.id} onClick={async()=>{
          try{await onOpenTask(todo.id,todo.projectId);}
          catch(e){setError(e.message);}
        }}>Todo　{todo.title}</button>
      )}</div>}
      {places&&(places.length===0?<p>現在開いている作業場所はありません。</p>:
        <div className="secretary-actions">{places.map(place=>
          <button key={place.key} className="btn small" disabled={opening}
            onClick={()=>open(place.key)}>{[place.workspace,place.title].filter(Boolean).join(' / ')}</button>
        )}</div>)}
      {error&&<p className="secretary-error" role="alert">{error}</p>}
    </div>
  </details>;
}

function WorktreeGroup({group,open,onToggle,Icon,renderSession}) {
  const confirmations=group.sessions.filter(session=>actions[session.action?.type]).length;
  const working=group.sessions.filter(session=>session.state==='working').length;
  return <details className="secretary-worktree" open={open}>
    <summary onClick={event=>{event.preventDefault();onToggle(group.key);}}>
      <Icon name="folder" size={15}/>
      <span className="secretary-worktree-name"><strong>{group.name}</strong>
        {group.repo&&group.repo!==group.name&&<small>{group.repo}</small>}
      </span>
      <span className="secretary-worktree-counts">
        {confirmations>0&&<span className="secretary-state attention">要対応 {confirmations}件</span>}
        {working>0&&<WorkingBadge count={working}/>}
        <small>{group.sessions.length}件</small>
      </span>
    </summary>
    <div className="secretary-worktree-sessions">
      {group.sessions.map(renderSession)}
    </div>
  </details>;
}

export default function SecretaryWorkspace(props) {
  const [sessions,setSessions]=useState([]),[status,setStatus]=useState('loading');
  const [archive,setArchive]=useState(false),[replyTo,setReplyTo]=useState(null);
  const [revision,refresh]=useState(0);
  const [expanded,setExpanded]=useState(null);
  const [readResults,setReadResults]=useState(loadReadResults);
  const [showSessions,setShowSessions]=useState(()=>{
    try{return localStorage.getItem(sessionViewKey)==='sessions';}catch{return false;}
  });
  const groups=showSessions?[]:groupByWorktree(sessions);
  useEffect(()=>{
    try{localStorage.setItem(resultHistoryKey,JSON.stringify([...readResults]));}catch{}
  },[readResults]);
  function changeSessionView(show){
    setShowSessions(show);
    try{localStorage.setItem(sessionViewKey,show?'sessions':'worktrees');}catch{}
  }
  function markResultRead(id,key){
    setReadResults(previous=>{
      if(previous.get(id)===key)return previous;
      const next=new Map(previous);
      next.delete(id);
      next.set(id,key);
      if(next.size>500)next.delete(next.keys().next().value);
      return next;
    });
  }
  function toggleGroup(key){
    setExpanded(previous=>{
      const next=new Set(previous??[groups[0]?.key]);
      if(next.has(key))next.delete(key);else next.add(key);
      return next;
    });
  }
  function renderSession(session){
    return <SessionCard key={session.id} session={session} Icon={props.Icon} showWorkspace={showSessions}
      onReply={setReplyTo} onOpenTask={props.onOpenTask} onReadResult={markResultRead}
      resultRead={readResults.get(session.id)===session.action?.resultKey}/>;
  }
  useEffect(()=>{
    let live=true,timer;
    async function update(){
      try{
        const list=await api.secretarySessions();
        if(live){
          setSessions(list);setStatus('ready');
        }
      }catch(e){if(live)setStatus(e.message);}
      finally{if(live)timer=setTimeout(update,5000);}
    }
    update();
    return ()=>{live=false;clearTimeout(timer);};
  },[revision,props.relatedRevision]);
  return <>
    <main className="main-panel secretary" aria-label="秘書エージェント" hidden={archive}>
      <header className="main-header secretary-header">
        <h1>秘書に相談</h1>
        <div className="secretary-actions">
          <button className="text-btn" onClick={()=>setArchive(true)}>依頼・送信履歴</button>
          <button className="text-btn" onClick={props.onBack}>戻る</button>
        </div>
      </header>
      <div className="secretary-session-layout">
        <div className="secretary-consultation" role="region" aria-label="秘書チャット">
          <SecretaryConversation sessions={sessions} replyTo={replyTo} onClearReply={()=>setReplyTo(null)}/>
        </div>
        <aside className="secretary-session-panel" aria-label="Orca セッション">
          <header className="secretary-pane-header"><div>
            <h2>Orca セッション</h2><small>更新が新しい順</small>
          </div><button className="btn small" onClick={()=>refresh(n=>n+1)}>更新</button></header>
          <div className="project-views secretary-session-views" role="group" aria-label="Orcaセッションの表示方法">
            <button type="button" aria-pressed={!showSessions} onClick={()=>changeSessionView(false)}>ワークツリー別</button>
            <button type="button" aria-pressed={showSessions} onClick={()=>changeSessionView(true)}>セッション別</button>
          </div>
          {showSessions?sessions.map(renderSession):groups.map((group,index)=><WorktreeGroup key={group.key} group={group}
            open={expanded?.has(group.key)??index===0} onToggle={toggleGroup} Icon={props.Icon} renderSession={renderSession}/>)}
          {status==='loading'&&<p className="muted" role="status">セッションを確認中…</p>}
          {status==='ready'&&!sessions.length&&<p className="muted">表示できるOrcaセッションはありません。</p>}
          {status!=='ready'&&status!=='loading'&&<p className="secretary-error" role="alert">{status}</p>}
        </aside>
      </div>
    </main>
    {archive&&<Secretary {...props} onBack={()=>setArchive(false)}/>}
  </>;
}

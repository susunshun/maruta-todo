import React,{useEffect,useState} from 'react';
import ChatMarkdown from './ChatMarkdown.jsx';
import {stateLabels,runtimeState,groupStates} from './orca-overview-model.cjs';

const api=window.michi;
const actions={answer:'回答待ち',approval:'承認待ち',review:'レビュー待ち',unblock:'対応が必要'};
// Keep existing preferences and read-result history across the consultation removal.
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

function StatusBadge({state,count}) {
  state=runtimeState(state);
  return <span className={'orca-overview-state'+(state==='working'?' orca-overview-working':['failed','blocked','waiting'].includes(state)?' attention':'')}
    data-state={state}>{stateLabels[state]}{count!=null&&' '+count+'件'}</span>;
}

function IdentityIcon({bot,group=false,Icon}) {
  return <span className={'orca-overview-kind-icon'+(bot?' bot':'')} role="img" aria-label={bot?'Bot':group?'ワークツリー':'セッション'} title={bot?'Bot: '+bot.name:group?'ワークツリー':'Orcaセッション'}>
    {bot?<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v3M10 3h4M5 7h14v13H5zM2 11v5m20-5v5M9 12h.01M15 12h.01M9 16h6"/>
    </svg>:<Icon name={group?'folder':'chat'} size={16}/>}
  </span>;
}

function SessionCard({session,onOpenTask,resultRead,onReadResult,showWorkspace,Icon}) {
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
  return <details className="orca-overview-session" onToggle={event=>{
    if(event.currentTarget.open&&unread)onReadResult(id,action.resultKey);
  }}>
    <summary>
      <strong className="orca-overview-session-title"><IdentityIcon bot={session.bot} Icon={Icon}/><span>{title}</span></strong>
      {showWorkspace&&<span className="orca-overview-session-workspace">
        <Icon name="folder" size={13}/><span>{workspace||'ワークツリー不明'}</span>
      </span>}
      {label&&<span className="orca-overview-next">
        <span className={'orca-overview-state'+(requiresAction?' attention':unread?' fresh':'')}>{label}</span>
        <span className="orca-overview-next-summary">{action.summary}</span>
      </span>}
      <span className="orca-overview-session-meta">
        <StatusBadge state={state}/>
        <span>{updatedAt>1?'更新 '+date.format(updatedAt):'更新日時不明'}</span>
      </span>
      {!label&&report&&<span className="orca-overview-session-preview">{report}</span>}
    </summary>
    <div className="orca-overview-session-body">
      {!showWorkspace&&workspace&&<small>{workspace}</small>}
      {report&&<ChatMarkdown body={report}/>}
      {artifact&&<p><strong>成果物　</strong>{artifact}</p>}
      <div className="orca-overview-actions">
        <button className="btn small" disabled={opening} onClick={()=>open()}>Orcaで開く</button>
        {unread&&<button className="text-btn" onClick={()=>onReadResult(id,action.resultKey)}>既読にする</button>}
      </div>
      {todos.length>0&&<div className="orca-overview-actions">{todos.map(todo=>
        <button className="text-btn" key={todo.id} onClick={async()=>{
          try{await onOpenTask(todo.id,todo.projectId);}
          catch(e){setError(e.message);}
        }}>Todo　{todo.title}</button>
      )}</div>}
      {places&&(places.length===0?<p>現在開いている作業場所はありません。</p>:
        <div className="orca-overview-actions">{places.map(place=>
          <button key={place.key} className="btn small" disabled={opening}
            onClick={()=>open(place.key)}>{[place.workspace,place.title].filter(Boolean).join(' / ')}</button>
        )}</div>)}
      {error&&<p className="orca-overview-error" role="alert">{error}</p>}
    </div>
  </details>;
}

function WorktreeGroup({group,open,onToggle,Icon,renderSession}) {
  const confirmations=group.sessions.filter(session=>actions[session.action?.type]).length;
  const statuses=groupStates(group.sessions);
  const bot=group.sessions[0]?.bot;
  const groupBot=bot&&group.sessions.every(session=>session.bot?.id===bot.id)?bot:null;
  return <details className="orca-overview-worktree" open={open}>
    <summary onClick={event=>{event.preventDefault();onToggle(group.key);}}>
      <IdentityIcon bot={groupBot} group Icon={Icon}/>
      <span className="orca-overview-worktree-name"><strong>{group.name}</strong>
        {group.repo&&group.repo!==group.name&&<small>{group.repo}</small>}
      </span>
      <span className="orca-overview-worktree-counts">
        {confirmations>0&&<span className="orca-overview-state attention">要対応 {confirmations}件</span>}
        {statuses.map(status=><StatusBadge key={status.state} state={status.state} count={status.count}/>)}
        <small>{group.sessions.length}件</small>
      </span>
    </summary>
    <div className="orca-overview-worktree-sessions">
      {group.sessions.map(renderSession)}
    </div>
  </details>;
}

export default function OrcaOverview(props) {
  const [sessions,setSessions]=useState([]),[status,setStatus]=useState('loading');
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
      onOpenTask={props.onOpenTask} onReadResult={markResultRead}
      resultRead={readResults.get(session.id)===session.action?.resultKey}/>;
  }
  useEffect(()=>{
    let live=true,timer;
    async function update(){
      try{
        const list=await api.orcaSessionList();
        if(live){
          setSessions(list);setStatus('ready');
        }
      }catch(e){if(live)setStatus(e.message);}
      finally{if(live)timer=setTimeout(update,5000);}
    }
    update();
    return ()=>{live=false;clearTimeout(timer);};
  },[revision,props.relatedRevision]);
  return <main className="main-panel orca-overview" aria-label="Orca セッション">
      <header className="main-header orca-overview-header">
        <h1>Orca セッション</h1>
        <button className="text-btn" onClick={props.onBack}>戻る</button>
      </header>
      <section className="orca-overview-session-panel" aria-label="セッション一覧">
          <header className="orca-overview-pane-header"><div>
            <small>更新が新しい順</small>
          </div><button className="btn small" onClick={()=>refresh(n=>n+1)}>更新</button></header>
          <div className="project-views orca-overview-session-views" role="group" aria-label="Orcaセッションの表示方法">
            <button type="button" aria-pressed={!showSessions} onClick={()=>changeSessionView(false)}>ワークツリー別</button>
            <button type="button" aria-pressed={showSessions} onClick={()=>changeSessionView(true)}>セッション別</button>
          </div>
          {showSessions?sessions.map(renderSession):groups.map((group,index)=><WorktreeGroup key={group.key} group={group}
            open={expanded?.has(group.key)??index===0} onToggle={toggleGroup} Icon={props.Icon} renderSession={renderSession}/>)}
          {status==='loading'&&<p className="muted" role="status">セッションを確認中…</p>}
          {status==='ready'&&!sessions.length&&<p className="muted">表示できるOrcaセッションはありません。</p>}
          {status!=='ready'&&status!=='loading'&&<p className="orca-overview-error" role="alert">{status}</p>}
      </section>
    </main>;
}

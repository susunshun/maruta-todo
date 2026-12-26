import React,{useEffect,useState,useRef,useLayoutEffect} from 'react';
import ChatMarkdown from './ChatMarkdown.jsx';
import {stateLabels,runtimeState,groupStates,groupByWorktree,projectName} from './orca-overview-model.cjs';

const api=window.michi;
const actions={answer:'回答待ち',approval:'承認待ち',review:'レビュー待ち',unblock:'対応が必要'};
// Keep existing preferences and read-result history across the consultation removal.
const resultHistoryKey='maruta.secretary.readResults';
const sessionViewKey='maruta.secretary.sessionView';
const date=new Intl.DateTimeFormat('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
const clock=new Intl.DateTimeFormat('ja-JP',{hour:'2-digit',minute:'2-digit'});

function loadReadResults(){
  try {return new Map(JSON.parse(localStorage.getItem(resultHistoryKey))??[]);}
  catch {return new Map();}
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

function SessionStatus({session,resultRead}) {
  const {action,state}=session;
  const label=action?.type==='result'?(!session.reply?'返信確認中':resultRead?'結果あり':'新着結果'):actions[action?.type]|| (session.reply?(resultRead?'返信あり':'新着返信'):null);
  return <span className="orca-table-status">
    {label&&<span className={'orca-overview-state'+(actions[action?.type]?' attention':session.reply?.unread?' fresh':'')}>{label}</span>}
    {actions[action?.type]&&session.reply?.unread&&<span className="orca-overview-state fresh">新着返信</span>}
    <StatusBadge state={state}/>
  </span>;
}

function SessionCard({session,onOpenTask,resultRead,onReadResult,showWorkspace,compact=false,Icon}) {
  const [places,setPlaces]=useState(null),[error,setError]=useState(''),[opening,setOpening]=useState(false);
  const {id,title,workspace,state,todos,report,action,artifact,updatedAt}=session;
  const label=action?.type==='result'?(!session.reply?'返信確認中':resultRead?'結果あり':'新着結果'):actions[action?.type]|| (session.reply?(resultRead?'返信あり':'新着返信'):null);
  const requiresAction=Boolean(actions[action?.type]);
  const unread=Boolean(session.reply)&&!resultRead;
  const openedReply=useRef(null);
  async function open(key) {
    if (opening) return;
    setError('');setOpening(true);
    try {
      const result=await api.orcaOpen(id,key);
      setPlaces(result.places??null);
      if(result.opened&&session.reply)await onReadResult(id,session.reply.revision);
    } catch(e){setError(e.message);}
    finally{setOpening(false);}
  }
  async function confirm(snapshot){
    if(!snapshot?.revision)return;
    try{await onReadResult(id,snapshot.revision);}catch(e){setError(e.message);}
  }
  return <details className={'orca-overview-session'+(compact?' orca-table-session':'')} onToggle={event=>{
    if(event.currentTarget.open){
      const snapshot=openedReply.current||session.reply;
      openedReply.current=snapshot;
      if(snapshot)confirm(snapshot);
    }else openedReply.current=null;
  }}>
    <summary onClick={event=>{if(!event.currentTarget.parentElement.open)openedReply.current=session.reply||{revision:null};}}>
      <strong className="orca-overview-session-title"><IdentityIcon bot={session.bot} Icon={Icon}/><span>{title}</span></strong>
      {compact?<span className="orca-table-preview">{action?.summary||report||'表示できる作業履歴はまだありません。'}</span>:<>
      {showWorkspace&&<span className="orca-overview-session-workspace">
        <Icon name="folder" size={13}/><span>{workspace||'ワークツリー不明'}</span>
      </span>}
      {label&&<span className="orca-overview-next">
        <span className={'orca-overview-state'+(requiresAction?' attention':unread?' fresh':'')}>{label}</span>
        <span className="orca-overview-next-summary">{action.summary}</span>
      </span>}
      {requiresAction&&unread&&<span className="orca-overview-state fresh">新着返信</span>}
      <span className="orca-overview-session-meta">
        <StatusBadge state={state}/>
        <span>{updatedAt>1?'更新 '+date.format(updatedAt):'更新日時不明'}</span>
      </span>
      {!label&&report&&<span className="orca-overview-session-preview">{report}</span>}
      </>}
    </summary>
    <div className="orca-overview-session-body">
      {!showWorkspace&&workspace&&<small>{workspace}</small>}
      {report&&<ChatMarkdown body={report}/>}
      {artifact&&<p><strong>成果物　</strong>{artifact}</p>}
      <div className="orca-overview-actions">
        <button className="btn small" disabled={opening} onClick={()=>open()}>Orcaで開く</button>
        {unread&&<button className="text-btn" onClick={()=>confirm(session.reply)}>既読にする</button>}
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

function WorktreeTable({groups,Icon,renderSession}) {
  const wrap=useRef(null);
  const [widths,setWidths]=useState({project:78,worktree:66});
  useLayoutEffect(()=>{
    const root=wrap.current;
    if(!root)return;
    function measure(){
      const headerWidth=index=>{
        const header=root.querySelectorAll('th')[index],range=document.createRange();
        range.selectNodeContents(header);
        return range.getBoundingClientRect().width;
      };
      const width=(selector,header)=>Math.ceil(Math.max(header,...[...root.querySelectorAll(selector)].map(node=>node.getBoundingClientRect().width))+12);
      const project=width('.orca-table-project',headerWidth(1)),worktree=width('.orca-table-worktree',headerWidth(2));
      setWidths(previous=>previous.project===project&&previous.worktree===worktree?previous:{project,worktree});
    }
    measure();
    const observer=new ResizeObserver(measure);observer.observe(root);
    return ()=>observer.disconnect();
  },[groups]);
  return <div ref={wrap} className="orca-table-wrap" role="region" aria-label="ワークツリー別セッション表" tabIndex="0">
    <table className="orca-compact-table" style={{'--orca-project-width':widths.project+'px','--orca-worktree-width':widths.worktree+'px'}}>
      <caption className="sr-only">ワークツリーごとにまとめたOrcaセッション。セッション名から詳細と操作を開けます。</caption>
      <colgroup><col className="orca-col-update"/><col className="orca-col-project"/><col className="orca-col-worktree"/><col className="orca-col-state"/><col className="orca-col-session"/></colgroup>
      <thead><tr>{['更新','プロジェクト','ワークツリー','状態','セッション'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
      {groups.map(group=><tbody key={group.key} className="orca-table-group" data-worktree-key={group.key} aria-label={group.projectName+' / '+group.name}>
        {group.sessions.map((session,index)=><tr key={session.id} className={'orca-table-row'+(index===0?' group-start':'')} data-session-id={session.id}>
          <td className="orca-table-update">{session.updatedAt>1?<time title={date.format(session.updatedAt)} dateTime={new Date(session.updatedAt).toISOString()}>{clock.format(session.updatedAt)}</time>:<span title="更新日時不明">—</span>}</td>
          <td className={index?'orca-table-repeat-project':''} title={groupStates(group.sessions).map(status=>status.label+' '+status.count+'件').join(' / ')}>
            <span className="orca-table-project" title={projectName(session)}><IdentityIcon bot={session.bot} group Icon={Icon}/><strong>{projectName(session)}</strong></span>
          </td>
          <td><span className="orca-table-worktree" title={group.name}>{session.bot&&group.name===session.bot.name?<IdentityIcon bot={session.bot} Icon={Icon}/>:<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 6v12m0-6h6a6 6 0 0 0 6-6"/><circle cx="6" cy="4" r="2"/><circle cx="6" cy="20" r="2"/><circle cx="18" cy="4" r="2"/></svg>}<span>{group.name}</span></span>
            {session.bot&&group.name!==session.bot.name&&<small className="orca-table-worktree orca-table-bot-owner"><IdentityIcon bot={session.bot} Icon={Icon}/><span>{session.bot.name}</span></small>}
            {group.disambiguation&&<small className="orca-table-path" title={group.disambiguation}>{group.disambiguation}</small>}
          </td>
          <td><SessionStatus session={session} resultRead={Boolean(session.reply&&!session.reply.unread)}/></td>
          <td>{renderSession(session,true)}</td>
        </tr>)}
      </tbody>)}
    </table>
  </div>;
}

export default function OrcaOverview(props) {
  const [sessions,setSessions]=useState([]),[status,setStatus]=useState('loading');
  const [revision,refresh]=useState(0);
  const acknowledgements=useRef(new Set());
  const [showSessions,setShowSessions]=useState(()=>{
    try{return localStorage.getItem(sessionViewKey)==='sessions';}catch{return false;}
  });
  const groups=showSessions?[]:groupByWorktree(sessions);
  function changeSessionView(show){
    setShowSessions(show);
    try{localStorage.setItem(sessionViewKey,show?'sessions':'worktrees');}catch{}
  }
  async function markResultRead(id,key){
    if(!key)return;
    await api.orcaReadReply(id,key);
    acknowledgements.current.add(id+':'+key);
    setSessions(previous=>previous.map(row=>row.id===id&&row.reply?.revision===key?{...row,reply:{...row.reply,unread:false}}:row));
  }
  function renderSession(session,compact=false){
    return <SessionCard key={session.id} session={session} Icon={props.Icon} showWorkspace={showSessions} compact={compact}
      onOpenTask={props.onOpenTask} onReadResult={markResultRead}
      resultRead={Boolean(session.reply&&!session.reply.unread)}/>;
  }
  useEffect(()=>{
    let live=true,timer;
    async function update(){
      try{
        const list=await api.orcaSessionList();
        if(live){
          setSessions(list.map(row=>row.reply&&acknowledgements.current.has(row.id+':'+row.reply.revision)?{...row,reply:{...row.reply,unread:false}}:row));setStatus('ready');
        }
      }catch(e){if(live)setStatus(e.message);}
      finally{if(live)timer=setTimeout(update,5000);}
    }
    (async()=>{try{await api.orcaMigrateReads([...loadReadResults()]);}catch{}if(live)update();})();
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
          {showSessions?sessions.map(session=>renderSession(session)):<WorktreeTable groups={groups} Icon={props.Icon} renderSession={renderSession}/>}
          {status==='loading'&&<p className="muted" role="status">セッションを確認中…</p>}
          {status==='ready'&&!sessions.length&&<p className="muted">表示できるOrcaセッションはありません。</p>}
          {status!=='ready'&&status!=='loading'&&<p className="orca-overview-error" role="alert">{status}</p>}
      </section>
    </main>;
}

import React,{useEffect,useState} from 'react';
import Secretary from './Secretary.jsx';
import SecretaryConversation from './SecretaryConversation.jsx';
import ChatMarkdown from './ChatMarkdown.jsx';

const api=window.michi;
const states={
  working:'作業中',blocked:'入力待ち',waiting:'待機中',idle:'待機中',done:'応答終了',
  question:'回答待ち',completed:'完了報告あり',failed:'失敗',unknown:'状態不明'
};
const date=new Intl.DateTimeFormat('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});

function SessionCard({session,onReply,onOpenTask}) {
  const [places,setPlaces]=useState(null),[error,setError]=useState(''),[opening,setOpening]=useState(false);
  const {id,title,workspace,state,todos,report,question,artifact,updatedAt}=session;
  async function open(key) {
    if (opening) return;
    setError('');setOpening(true);
    try {
      const result=await api.orcaOpen(id,key);
      setPlaces(result.places??null);
    } catch(e){setError(e.message);}
    finally{setOpening(false);}
  }
  return <details className="secretary-session">
    <summary>
      <strong>{title}</strong>
      <span className="secretary-session-meta">
        <span className={'secretary-state'+(['question','blocked','failed'].includes(state)?' attention':'')}>{states[state]||state}</span>
        <span>{updatedAt>1?'更新 '+date.format(updatedAt):'更新日時不明'}</span>
      </span>
      {report&&<span className="secretary-session-preview">{report}</span>}
    </summary>
    <div className="secretary-session-body">
      {workspace&&<small>{workspace}</small>}
      {report&&<ChatMarkdown body={report}/>}
      {question&&<div className="secretary-question"><strong>あなたへの質問</strong><p>{question}</p></div>}
      {artifact&&<p><strong>成果物　</strong>{artifact}</p>}
      <div className="secretary-actions">
        <button className="btn small" disabled={opening} onClick={()=>open()}>Orcaで開く</button>
        <button className="btn small" onClick={()=>onReply(id)}>{question?'このセッションに回答':'このセッションについて相談'}</button>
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

export default function SecretaryWorkspace(props) {
  const [sessions,setSessions]=useState([]),[status,setStatus]=useState('loading');
  const [archive,setArchive]=useState(false),[replyTo,setReplyTo]=useState(null);
  const [revision,refresh]=useState(0);
  useEffect(()=>{
    let live=true,timer;
    async function update(){
      try{
        const list=await api.secretarySessions();
        if(live){setSessions(list);setStatus('ready');}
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
            <h2>Orca セッション</h2><small>秘書が作業を渡したセッション · 更新が新しい順</small>
          </div><button className="btn small" onClick={()=>refresh(n=>n+1)}>更新</button></header>
          {sessions.map(session=><SessionCard key={session.id} session={session}
            onReply={setReplyTo} onOpenTask={props.onOpenTask}/>)}
          {status==='loading'&&<p className="muted" role="status">セッションを確認中…</p>}
          {status==='ready'&&!sessions.length&&<p className="muted">秘書がOrcaに作業を渡すと、ここに表示されます。</p>}
          {status!=='ready'&&status!=='loading'&&<p className="secretary-error" role="alert">{status}</p>}
        </aside>
      </div>
    </main>
    {archive&&<Secretary {...props} onBack={()=>setArchive(false)}/>}
  </>;
}

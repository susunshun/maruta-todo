import React,{useEffect,useRef,useState} from 'react';

import ChatMarkdown from './ChatMarkdown.jsx';

const api=window.michi;

export default function SecretaryConversation({onRequest}) {
  const [chat,setChat]=useState(null);
  const [draft,setDraft]=useState('');
  const [error,setError]=useState('');
  const [sending,setSending]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const [outbox,setOutbox]=useState('');
  const end=useRef(null), lock=useRef(false), live=useRef(true);
  useEffect(()=>{
    live.current=true;
    let stopped=false,timer;
    async function update(first) {
      try {
        const value=first?await api.secretaryConnect():await api.secretaryRead();
        if(stopped)return;
        setChat(value);
        if(!value.pending)setOutbox('');
        setError(previous=>previous.startsWith('接続：')?'':previous);
      } catch(e) {
        if(!stopped)setError('接続：'+e.message);
        if(first)return;
      }
      if(!stopped)timer=setTimeout(()=>update(false),2000);
    }
    update(true);
    return ()=>{stopped=true;live.current=false;clearTimeout(timer);};
  },[attempt]);
  const last=chat?.messages.at(-1);
  useEffect(()=>{end.current?.scrollIntoView({block:'nearest'});},[last?.body,outbox]);
  async function send(e) {
    e.preventDefault();
    if(lock.current||!draft.trim()||!chat?.connected||chat.pending||outbox)return;
    lock.current=true;setSending(true);setError('');
    const message=draft.trim();
    try {
      await api.secretaryTalk(message);
      if(live.current){setOutbox(message);setDraft('');}
    } catch(e) {if(live.current)setError(e.message);}
    finally {lock.current=false;if(live.current)setSending(false);}
  }
  const waiting=chat?.pending||outbox||chat?.state==='working';
  return <div className="secretary-conversation">
    <div className="secretary-feed" role="log" aria-label="秘書との会話">
      {chat?.messages.map((m,i)=><div className={'secretary-message '+m.role} key={i}>
        <small>{m.role==='user'?'あなた':'秘書'}</small><ChatMarkdown body={m.body}/>
      </div>)}
      {outbox&&<div className="secretary-message user"><small>あなた · 送信済み</small><ChatMarkdown body={outbox}/></div>}
      <div ref={end}/>
    </div>
    {(!chat&&!error||waiting)&&<small role="status">{!chat?'Orcaの秘書に接続中…':chat.pending?'Orcaの履歴に反映中…':'秘書が応答中…'}</small>}
    <form onSubmit={send}><textarea autoFocus aria-label="秘書へのメッセージ" placeholder="秘書に話しかける…" value={draft} maxLength={10000} rows={3}
      onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(!e.nativeEvent.isComposing&&e.key==='Enter'&&(e.metaKey||e.ctrlKey))e.currentTarget.form.requestSubmit();}}/>
      <button className="btn primary" disabled={!chat?.connected||!draft.trim()||sending||!!waiting}>送信</button>
    </form>
    {error&&<p role="alert" className="secretary-error">{error} <button className="text-btn" onClick={()=>setAttempt(a=>a+1)}>再接続</button></p>}
    {chat?.reconcile&&<button className="text-btn" onClick={async()=>{
      try{setChat(await api.secretaryAcknowledge(chat.pending));setOutbox('');}
      catch(e){setError(e.message);}
    }}>Orcaで前回の送信状況を確認した</button>}
    {chat?.id&&<div className="secretary-actions">
      <button className="text-btn" onClick={()=>api.orcaOpen(chat.id).catch(e=>setError(e.message))}>Orcaで開く</button>
      {chat.messages.some(m=>m.role==='user')&&<button className="text-btn" onClick={()=>onRequest(chat.messages.filter(m=>m.role==='user').at(-1).body)}>直近の相談から依頼を作成</button>}
    </div>}
  </div>;
}

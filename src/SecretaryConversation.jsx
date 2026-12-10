import React,{useEffect,useRef,useState} from 'react';

import ChatMarkdown from './ChatMarkdown.jsx';

const api=window.michi;

export default function SecretaryConversation({sessions,replyTo,onClearReply}) {
  const [chat,setChat]=useState(null);
  const [draft,setDraft]=useState('');
  const [error,setError]=useState('');
  const [sending,setSending]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const [outbox,setOutbox]=useState(null);
  const feed=useRef(null), composer=useRef(null), lock=useRef(false), live=useRef(true);
  const sessionTitle=id=>sessions.find(session=>session.id===id)?.title || id;
  useEffect(()=>{if(replyTo)composer.current?.focus();},[replyTo]);
  useEffect(()=>{
    live.current=true;
    let stopped=false,timer;
    async function update(first) {
      try {
        const value=first?await api.secretaryConnect():await api.secretaryRead();
        if(stopped)return;
        setChat(value);
        if(!value.pending)setOutbox(null);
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
  useEffect(()=>{if(feed.current)feed.current.scrollTop=feed.current.scrollHeight;},[chat?.messages.length,last?.body,last?.topic,outbox]);
  async function send(e) {
    e.preventDefault();
    if(lock.current||!draft.trim()||!chat?.connected||chat.pending||outbox)return;
    lock.current=true;setSending(true);setError('');
    const message=draft.trim();
    try {
      await api.secretaryTalk(message,replyTo);
      if(live.current){setOutbox({body:message,replyTo});setDraft('');onClearReply();}
    } catch(e) {if(live.current)setError(e.message);}
    finally {lock.current=false;if(live.current)setSending(false);}
  }
  const waiting=chat?.pending||outbox||chat?.state==='working';
  return <div className="secretary-conversation">
    <div className="secretary-feed" ref={feed} role="log" aria-label="秘書との会話">
      {chat?.messages.map((m,i)=><div className={'secretary-message '+m.role} key={i}>
        <small>{m.role==='user'?'あなた':'秘書'}{m.replyTo&&' · '+sessionTitle(m.replyTo)}</small>
        {m.topic&&<strong className="secretary-message-topic">{m.topic}</strong>}
        <ChatMarkdown body={m.body}/>
      </div>)}
      {outbox&&<div className="secretary-message user"><small>あなた · 送信済み{outbox.replyTo&&' · '+sessionTitle(outbox.replyTo)}</small><ChatMarkdown body={outbox.body}/></div>}
      {chat?.connected&&!chat.messages.length&&!outbox&&<p className="muted">秘書に話しかけて相談を始めます。</p>}
    </div>
    {(!chat&&!error||waiting)&&<small role="status">{!chat?'Orcaの秘書に接続中…':chat.pending?'Orcaの履歴に反映中…':'秘書が応答中…'}</small>}
    <form onSubmit={send}>
      {replyTo&&<div className="secretary-reply-target"><strong>返信先　{sessionTitle(replyTo)}</strong>
        <button type="button" className="text-btn" disabled={sending} onClick={onClearReply}>解除</button></div>}
      <textarea ref={composer} aria-label="秘書へのメッセージ" placeholder={replyTo?'このセッションへの回答…':'秘書に話しかける…'} value={draft} maxLength={10000} rows={3}
      onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(!e.nativeEvent.isComposing&&e.key==='Enter'&&(e.metaKey||e.ctrlKey))e.currentTarget.form.requestSubmit();}}/>
      <button className="btn primary" disabled={!chat?.connected||!draft.trim()||sending||!!waiting}>送信</button>
    </form>
    {error&&<p role="alert" className="secretary-error">{error} <button className="text-btn" onClick={()=>setAttempt(a=>a+1)}>再接続</button></p>}
    {chat?.reconcile&&<button className="text-btn" onClick={async()=>{
      try{setChat(await api.secretaryAcknowledge(chat.pending));setOutbox(null);}
      catch(e){setError(e.message);}
    }}>Orcaで前回の送信状況を確認した</button>}
    {chat?.id&&<div className="secretary-actions">
      <button className="text-btn" onClick={()=>api.orcaOpen(chat.id).catch(e=>setError(e.message))}>Orcaで開く</button>
    </div>}
  </div>;
}

import React,{useEffect,useRef,useState} from 'react';
import {useEscapeClose} from './use-escape.jsx';

const api=window.michi;
const defaultQuestion='この投稿から、実行しやすいタスク名と進め方を提案してください。';

export default function SlackTaskDraft({item,projectId,projectName,lanes,mode,consultFirst,sample,initialDraft,Icon,onClose,onAdded}){
 const originalNotes=item.body.slice(0,9500);
 const [title,setTitle]=useState(initialDraft?.title??item.title),[notes,setNotes]=useState(initialDraft?.notes??originalNotes);
 const [status,setStatus]=useState((lanes.find(l=>!l.is_done)??lanes[0]).id);
 const [consult,setConsult]=useState(consultFirst),[question,setQuestion]=useState(defaultQuestion);
 const [history,setHistory]=useState([]),[suggestion,setSuggestion]=useState(null);
 const [pending,setPending]=useState(''),[error,setError]=useState('');
 const request=useRef(false);
 const dialog=useEscapeClose(onClose,!pending);
 useEffect(()=>{
  api.slackLaterPause(true).catch(()=>{});
  return ()=>{api.slackLaterPause(false).catch(()=>{});};
 },[]);
 async function perform(kind,action){
  if(request.current)return;
  request.current=true;
  setPending(kind);
  setError('');
  try{await action();}catch(e){setError(e.message);}
  finally{request.current=false;setPending('');}
 }
 function ask(){
  const message=question.trim();
  if(!message)return;
  perform('consult',async()=>{
   const answer=await api.slackLaterSuggest({key:item.key,title,notes,question:message,history:history.slice(-12)});
   setHistory(current=>[...current,{role:'user',message},{role:'assistant',message:answer.message}]);
   setSuggestion(answer);
   setQuestion('');
  });
 }
 function add(e){
  e.preventDefault();
  perform('add',async()=>{
   const draft=title===item.title&&notes===originalNotes?undefined:{title,notes};
   const result=await api.slackLaterImport({key:item.key,projectId,status,draft});
   if(!result.added)throw new Error('この項目は取り込み済みです。');
   onAdded(result.taskIds[0]);
  });
 }
 return <div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget&&!pending)onClose();}}>
  <section ref={dialog} className="modal slack-task-draft" role="dialog" aria-modal="true" aria-labelledby="slack-task-title">
   <div className="modal-title"><h2 id="slack-task-title">Laterからタスクを追加</h2><button className="icon-btn" aria-label="閉じる" disabled={Boolean(pending)} onClick={onClose}><Icon name="close"/></button></div>
   <p className="small muted">追加先プロジェクト · {projectName}</p>
   <details className="slack-task-source"><summary>{sample?'サンプルの投稿':'Slackの元の投稿'}</summary><p>{item.body}</p></details>
   <form onSubmit={add}>
    <label>タスク名<input autoFocus={!consultFirst} value={title} maxLength={300} disabled={Boolean(pending)} onChange={e=>setTitle(e.target.value)} required/></label>
    <label>メモ<textarea rows={4} value={notes} maxLength={9500} disabled={Boolean(pending)} onChange={e=>setNotes(e.target.value)}/></label>
    <label>追加先レーン<select value={status} disabled={Boolean(pending)} onChange={e=>setStatus(e.target.value)}>{lanes.map(l=><option value={l.id} key={l.id}>{l.name}</option>)}</select></label>
    {!consult&&<button type="button" className="btn small" onClick={()=>setConsult(true)}><Icon name="spark" size={15}/>AIに相談</button>}
    {consult&&<section className="slack-task-consult" aria-label="追加前の相談">
     <strong>{mode==='codex'?'AIに相談':'デモ相談'}</strong>
     {mode==='codex'&&<p className="small muted">送信すると、この投稿の本文をCodexが処理します。</p>}
     {history.length>0&&<ol className="slack-task-history" aria-label="相談履歴">{history.map((entry,i)=><li key={i}><strong>{entry.role==='user'?'あなた':mode==='codex'?'Codex':'デモ'}</strong><p>{entry.message}</p></li>)}</ol>}
     {suggestion&&(suggestion.title!==null||suggestion.notes!==null)&&<div className="slack-task-suggestion">
      {suggestion.title!==null&&<strong>{suggestion.title}</strong>}
      {suggestion.notes!==null&&<p>{suggestion.notes}</p>}
      <button type="button" className="btn small" disabled={Boolean(pending)} onClick={()=>{if(suggestion.title!==null)setTitle(suggestion.title);if(suggestion.notes!==null)setNotes(suggestion.notes);setSuggestion(null);}}>提案を下書きに反映</button>
     </div>}
     <label>相談内容<textarea autoFocus={consultFirst} rows={2} maxLength={2000} value={question} disabled={Boolean(pending)} onChange={e=>setQuestion(e.target.value)}/></label>
     <button type="button" className="btn small" disabled={Boolean(pending)||!question.trim()} onClick={ask}>{pending==='consult'?'回答を待っています…':'相談を送信'}</button>
    </section>}
    {error&&<p className="slack-error" role="alert">{error}</p>}
    <button className="btn primary modal-submit" disabled={Boolean(pending)||!title.trim()}>{pending==='add'?'追加中…':'タスクに追加'}</button>
   </form>
  </section>
 </div>;
}

import React,{useRef,useState} from 'react';
export function summaryLabel(summary){return summary?.basis==='excerpt'?'説明文・メモからの要約':summary?.partial?'本文の一部を要約':'本文のAI要約';}
export default function ArticleSummary({id,title,summary,onSummarize,mode,onAISettings}){
 const [error,setError]=useState(''),[starting,setStarting]=useState(false),pending=useRef(false);
 const status=summary?.status,busy=starting||['queued','working'].includes(status);
 async function generate(force=false){
  if(pending.current)return;pending.current=true;setStarting(true);setError('');
  try{await onSummarize([id],force);}catch(e){setError(e.message);}finally{pending.current=false;setStarting(false);}
 }
 function toggle(e){if(e.currentTarget.open&&mode==='codex'&&!pending.current&&(!status||status==='idle'))void generate();}
 return <details className="article-summary" onToggle={toggle}>
 <summary aria-label={`「${title}」の要約`}><span className="article-summary-chevron" aria-hidden="true">›</span><strong>要約</strong><small>{busy?(status==='queued'?'待機中…':'生成中…'):status==='error'||error?'生成できませんでした':status==='ready'?summaryLabel(summary):''}</small></summary>
 <div className="article-summary-body">
 {mode!=='codex'&&status!=='ready'?<p>要約にはCodexモードが必要です。<button className="text-btn" onClick={onAISettings}>設定を開く</button></p>:busy?<p role="status">{status==='queued'?'要約の生成を待っています…':'要約を生成しています…'}</p>:status==='ready'?<><p>{summary.summary}</p><button className="text-btn article-summary-retry" onClick={()=>generate(true)}>再生成</button></>:status==='error'||error?<><p role="alert">{error||summary.error}</p><button className="text-btn article-summary-retry" onClick={()=>generate()}>再試行</button></>:<p role="status">要約を準備しています…</p>}
 </div></details>;
}

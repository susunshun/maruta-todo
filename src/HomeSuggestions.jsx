import React,{useEffect,useRef,useState} from 'react';
import HomeFeedHeading from './HomeFeedHeading.jsx';
const api=window.michi;
export default function HomeSuggestions({autoRefresh,data,later,Icon,onTask,onLater,onDraft,onSettings,onRaindrop,externalRevision}){
 const [state,setState]=useState(null),[error,setError]=useState(''),[working,setWorking]=useState(false);
 const attempted=useRef(null);
 const active=useRef(true),request=useRef(false),revision=useRef(0);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 useEffect(()=>{const current=++revision.current;api.homeSuggestionsState().then(value=>{if(active.current&&current===revision.current)setState(value);}).catch(e=>{if(active.current)setError(e.message);});},[data.tasks,data.settings.mode,later,externalRevision]);
 useEffect(()=>{if(!state?.busy||working)return;const timer=setInterval(()=>{api.homeSuggestionsState().then(value=>{if(active.current)setState(value);}).catch(e=>{if(active.current)setError(e.message);});},2000);return()=>clearInterval(timer);},[state?.busy,working]);
 useEffect(()=>{
  if(!autoRefresh||!later||later.busy||working||state?.busy||state?.mode!=='codex'||data.settings.mode!=='codex')return;
  if(state.generatedAt&&!state.stale)return;
  let timer;
  function schedule(){
   clearTimeout(timer);
   if(document.visibilityState==='visible'&&attempted.current!==state.signature)
    timer=setTimeout(()=>{if(!request.current)void generate();},500);
  }
  schedule();
  document.addEventListener('visibilitychange',schedule);
  return()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',schedule);};
 },[autoRefresh,state?.signature,state?.mode,state?.busy,state?.generatedAt,state?.stale,working,Boolean(later),later?.busy,data.settings.mode]);
 async function generate(){if(request.current)return;request.current=true;attempted.current=state?.signature;++revision.current;setWorking(true);setError('');try{const value=await api.homeSuggestionsGenerate();if(active.current)setState(value);}catch(e){if(active.current)setError(e.message);}finally{request.current=false;if(active.current)setWorking(false);}}
 async function review(s){setError('');try{const current=await api.homeSuggestionReview(s.id);if(current.kind==='task')await onTask({taskId:current.targetTaskId,projectId:current.projectId});else if(current.kind==='raindrop')await onRaindrop(current.raindropIds[0],current);else{const item=later?.items.find(i=>i.key===current.laterKeys[0]);if(!item)throw new Error('Laterを更新して、再提案してください。');await onDraft(item,current);}}catch(e){setError(e.message);}}
 async function dismiss(s){try{setState(await api.homeSuggestionsDismiss(s.id));}catch(e){setError(e.message);}}
 async function openReference(ref){try{if(ref.kind==='task')await onTask({taskId:ref.id,projectId:ref.projectId});else if(ref.kind==='raindrop')await onRaindrop(ref.id);else await onLater(ref.key);}catch(e){setError(e.message);}}
 return <aside className="google-today-sidebar home-suggestions" aria-label="AIによるタスク提案"><div className="home-suggestions-heading"><span className="eyebrow">AI SUGGESTIONS</span><Icon name="spark" size={17}/></div><HomeFeedHeading Icon={Icon} dateLabel="最終生成" updatedAt={state?.generatedAt} busy={working||state?.busy} disabled={state?.mode!=='codex'} onRefresh={generate} onSettings={onSettings}>次にやること</HomeFeedHeading>
 {state?.mode!=='codex'?<p className="home-suggestions-empty">CodexモードでAI提案を利用できます。</p>:<><p className="home-suggestions-disclosure">各プロジェクトのタスク・メモと取得済みLaterの本文からCodexが提案します。{state?.coverage.raindropEnabled?'Raindropのタイトル・抜粋・メモ・タグも含みます。':''}</p></>}
 {error&&<p className="google-error" role="alert">{error}</p>}
 {state?.stale&&<p className="home-suggestions-stale" role="status">入力内容が更新されています。</p>}
 {state?.suggestions.map(s=><article className="home-suggestion" key={s.id}><span className="home-suggestion-kind">{s.kind==='task'?'既存タスクを進める':s.kind==='raindrop'?'Raindropからのタスク候補':'Laterからのタスク候補'}</span><h3>{s.title}</h3><p>{s.reason}</p><div className="home-suggestion-refs">{s.references.map((ref,i)=><button key={i} className="text-btn" onClick={()=>openReference(ref)}>{ref.kind==='task'?'Maruta':ref.kind==='raindrop'?'Raindrop':'Later'} · {ref.title} ›</button>)}</div><div className="home-suggestion-actions"><button className="btn small soft" disabled={state.stale||working} onClick={()=>review(s)}>{s.kind==='task'?'タスクを開く':'提案を確認'}</button><button className="text-btn" disabled={working} onClick={()=>dismiss(s)}>今は見送る</button></div></article>)}
 {state?.generatedAt&&!state.suggestions.length&&<p className="google-read-note">現在の提案はありません。</p>}
 {state?.generatedAt&&<p className="home-suggestions-disclosure">対象：タスク {state.coverage.tasks}/{state.coverage.totalTasks}件 · Later {state.coverage.later}/{state.coverage.totalLater}件{state.coverage.hasMoreLater?'（取得範囲のみ）':''}{state.coverage.raindropEnabled?' · Raindrop '+state.coverage.raindrops+'件':''}</p>}
 {state?.coverage.laterError&&<p className="home-suggestions-disclosure">Laterの更新に失敗しています。前回取得した内容が対象です。</p>}
 <p className="home-suggestions-disclosure">提案理由と参照元を確認して採用できます。タスクは自動追加しません。</p></aside>;
}

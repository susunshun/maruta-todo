import React,{useEffect,useImperativeHandle,useRef,useState} from 'react';
const api=window.michi;
const levels={auto:'Auto',quick:'Quick',smart:'Smart',deep:'Deep'};
const descriptions={auto:'目的と不確実性からレベルを選ぶ',quick:'メモを簡潔な依頼文にする',smart:'短い依頼文（目安200〜400字）。成果物と完成条件を絞る',deep:'メモをもとに一問ずつヒアリングし、回答を詳細な依頼書にまとめる'};
const axes={goalAmbiguity:'目的の曖昧さ',deliverableAmbiguity:'成果物の曖昧さ',analysisComplexity:'分析・調査の複雑性',dependencies:'関係者・依存関係',impactRisk:'影響・手戻りリスク'};

// Render brief headings, paragraphs, emphasis and lists as React text, including untrusted source material.
function inline(line){
 return line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part,i)=>part.startsWith('**')?<strong key={i}>{part.slice(2,-2)}</strong>:part.startsWith('`')?<code key={i}>{part.slice(1,-1)}</code>:part);
}
function Preview({markdown}){
 const nodes=[];
 let group=[],kind='';
 function flush(){
  if(!group.length)return;
  const Tag=kind==='ul'?'ul':kind==='ol'?'ol':'p';
  nodes.push(<Tag key={nodes.length}>{kind==='p'?inline(group.join('\n')):group.map((line,i)=><li key={i}>{inline(line)}</li>)}</Tag>);
  group=[];
 }
 for(const line of markdown.split(/\r?\n/)){
  const heading=line.match(/^(#{1,6})\s+(.+)/);
  if(heading){flush();const Tag='h'+Math.min(6,heading[1].length+2);nodes.push(<Tag key={nodes.length}>{inline(heading[2])}</Tag>);continue;}
  if(!line.trim()){flush();continue;}
  const bullet=line.match(/^\s*([-*+]|\d+\.)\s+(.+)/);
  const next=bullet?(/\d/.test(bullet[1])?'ol':'ul'):'p';
  if(next!==kind)flush();
  kind=next;group.push(bullet?bullet[2]:line);
 }
 flush();
 return <article className="brief-preview">{nodes}</article>;
}
export default function TaskRefinement({task,demo,sourceDirty,saveSource,ref}){
 const [mode,setMode]=useState('auto'),[result,setResult]=useState(null),[markdown,setMarkdown]=useState(''),[answers,setAnswers]=useState([]);
 const [revision,setRevision]=useState(0),[editing,setEditing]=useState(false),[dirty,setDirty]=useState(false);
 const [operation,setOperation]=useState('load'),[loaded,setLoaded]=useState(false),[message,setMessage]=useState('');
 const [interview,setInterview]=useState(null);
 const offer=interview?.stage==='offer';
 const currentQuestion=interview?.questions?.[0];
 const currentAnswer=answers.find(a=>a.question===currentQuestion?.question)?.answer??'';
 const handEdited=useRef(false);
 const alive=useRef(true),active=useRef(false),cancelled=useRef(false);
 useImperativeHandle(ref,()=>({canLeave:()=>operation!=='save'&&(!dirty||window.confirm('未保存の依頼書や回答を破棄して移動しますか？'))}));
 async function load(){
  setOperation('load');setMessage('');
  try{
   const saved=await api.refinementLoad(task.id);
   if(!alive.current)return;
   if(saved){setResult(saved);setMarkdown(saved.markdown);setAnswers(saved.answers);setMode(saved.requestedMode);setRevision(saved.revision);}
   setLoaded(true);
  }catch(e){if(alive.current)setMessage(e.message);}
  finally{if(alive.current)setOperation('');}
 }
 useEffect(()=>{alive.current=true;void load();return()=>{alive.current=false;if(active.current)api.refinementCancel(task.id).catch(()=>{});};},[task.id]);
 async function generate(phase,skip=false){
  if(operation||active.current)return;
  active.current=true;cancelled.current=false;setOperation('generate');setMessage('');
  try{
   if(!await saveSource())throw new Error('先にタスクの保存状態を確認してください。');
   if(!alive.current)return;
   if(cancelled.current)throw new Error('生成を中断しました。');
   let submitted=answers;
   if(currentQuestion&&(skip||!currentAnswer.trim())){
    submitted=[...answers.filter(a=>a.question!==currentQuestion.question),{question:currentQuestion.question,answer:''}];
   }
   const next=await api.refinementGenerate(task.id,mode,submitted,phase,mode==='deep'||Boolean(interview),interview?.draft??'');
   if(!alive.current)return;
   if(next.stage==='offer'){setInterview(next);return;}
   setAnswers(submitted);setDirty(true);
   if(next.stage==='interview'){setInterview(next);return;}
   if(handEdited.current&&!window.confirm('手動で編集した依頼書を新しい生成結果に置き換えますか？'))return;
   setInterview(null);handEdited.current=false;setResult(next);setMarkdown(next.markdown);setEditing(false);setDirty(true);
  }catch(e){if(alive.current)setMessage(e.message);}
  finally{active.current=false;if(alive.current)setOperation('');}
 }
 function answer(question,value){
  setAnswers(current=>[...current.filter(a=>a.question!==question),{question,answer:value}]);
  setDirty(true);
 }
 async function save(){
  setOperation('save');setMessage('');
  try{
   const saved=await api.refinementSave(task.id,{...result,markdown,answers},revision);
   handEdited.current=false;setRevision(saved.revision);setDirty(false);setMessage('依頼書を保存しました。');
  }catch(e){setMessage(e.message);}finally{setOperation('');}
 }
 async function copy(){
  try{await api.refinementCopy(markdown);setMessage('表示中の依頼書をコピーしました。');}catch{setMessage('コピーできませんでした。編集欄からコピーしてください。');}
 }
 return <details className="task-refinement"><summary>AIで依頼内容を洗練</summary>
  <p>{demo&&mode!=='deep'&&!interview?'デモでは端末上のルールで生成します。':'このタスクのタイトル・メモ・属性と回答を、依頼書の生成用にCodexへ渡します。'} URLは参照先として保持します。</p>
  <div className="brief-actions"><label>洗練レベル <select value={mode} disabled={!!operation} onChange={e=>{setInterview(null);setMode(e.target.value);}}>{Object.entries(levels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
  {!interview&&<button className="btn primary small" disabled={!loaded||!!operation} onClick={()=>generate(mode==='smart'||mode==='quick'?'brief':'start')}>{operation==='generate'?'生成中…':mode==='deep'?'Codexでヒアリングを始める':result?'回答を反映して再生成':'生成'}</button>}
  {operation==='generate'&&<button className="text-btn" onClick={()=>{cancelled.current=true;api.refinementCancel(task.id).catch(e=>setMessage(e.message));}}>中断</button>}
  {!loaded&&!operation&&<button className="text-btn" onClick={load}>読み込みを再試行</button>}</div>
  <p>{descriptions[mode]}</p>
  {offer&&<><p>{interview.decisionReason}</p><button className="btn primary small" disabled={!!operation} onClick={()=>generate('continue')}>Codexでヒアリングを始める</button></>}
  {currentQuestion&&<><h3>Codexと依頼文を磨く</h3><p>{levels[mode]} 指定 · {interview.decisionReason}</p>
   {(sourceDirty||task.version!==interview.sourceVersion)&&<p>元のメモが更新されました。次の応答には最新のメモを使います。</p>}
   {answers.some(a=>a.question!==currentQuestion.question)&&<details><summary>これまでの回答</summary>{answers.filter(a=>a.question!==currentQuestion.question).map(a=><p key={a.question}><strong>{a.question}</strong><br/>{a.answer||'スキップ'}</p>)}</details>}
   <h4>現在の依頼文</h4><Preview markdown={interview.draft}/>
   <fieldset disabled={!!operation}><legend>次に確認したいこと</legend><div className="brief-question">
    <label>{currentQuestion.question}<small>{currentQuestion.reason}</small><textarea key={currentQuestion.question} maxLength={2000} value={currentAnswer} onChange={e=>answer(currentQuestion.question,e.target.value)}/></label>
    <div className="brief-actions">{currentQuestion.options.map(o=><button className="btn small" key={o} onClick={()=>answer(currentQuestion.question,o)}>{o}</button>)}</div>
   </div><div className="brief-actions"><button className="btn primary small" disabled={!currentAnswer.trim()} onClick={()=>generate('continue')}>回答して進む</button><button className="text-btn" onClick={()=>generate('continue',true)}>この質問をスキップ</button><button className="btn small" onClick={()=>generate('finish')}>ここまでで依頼書を作る</button></div></fieldset>
   {operation==='generate'&&<p role="status">回答を整理しています…</p>}</>}
  {result&&!interview&&<><p><strong>{levels[result.requestedMode]} 指定 · {levels[result.resolvedLevel]} で生成</strong>　{result.decisionReason}</p>
  <details><summary>判定の詳細</summary><p>{result.taskTypes.join('・')}</p>{result.scores&&Object.entries(axes).map(([k,label])=><div key={k}>{label}　{result.scores[k]} / 2</div>)}</details>
  {(sourceDirty||task.version!==result.sourceVersion)&&<p role="status">元のタスクが変わりました。依頼書が古い可能性があります。</p>}
  {result.questions.length>0&&<fieldset disabled={!!operation}><legend>確認事項（任意）</legend>{result.questions.map(q=>{
   const entry=answers.find(a=>a.question===q.question);
   return <div className="brief-question" key={q.question}><label>{q.question}<small>{q.reason}</small><textarea value={entry?.answer??''} maxLength={2000} onChange={e=>answer(q.question,e.target.value)} /></label>
   <div className="brief-actions">{q.options.map(o=><button key={o} className="btn small" onClick={()=>answer(q.question,o)}>{o}</button>)}<button className="text-btn" onClick={()=>answer(q.question,'')}>{entry?.answer===''?'スキップ済み':'回答せず進む'}</button></div></div>;
  })}</fieldset>}
  <div className="brief-actions"><h3>Agent Work Brief {result.questions.length>0?'（暫定版）':''}</h3><button className="text-btn" disabled={!!operation} onClick={()=>setEditing(!editing)}>{editing?'プレビュー':'編集'}</button></div>
  {editing?<textarea className="brief-editor" aria-label="実行用依頼書 Markdown" maxLength={80000} disabled={!!operation} value={markdown} onChange={e=>{handEdited.current=true;setMarkdown(e.target.value);setDirty(true);}}/>:<Preview markdown={markdown}/>}
  <div className="brief-actions"><button className="btn small" disabled={!markdown.trim()} onClick={copy}>コピー</button><button className="btn primary small" disabled={!!operation||!dirty||!markdown.trim()} onClick={save}>保存</button><small>{dirty?'未保存':'保存済み'}</small></div></>}
  {message&&<p role="status">{message}</p>}
 </details>;
}

import TaskRefinement from './TaskRefinement.jsx';
import OrcaSessions from './OrcaSessions.jsx';
import NoteEditor from './NoteEditor.jsx';
import {useEscapeClose} from './use-escape.jsx';
import React,{useState,useEffect,useRef,useImperativeHandle} from 'react';
const api=window.michi;
const priorities={high:'優先',normal:'通常',low:'低め'};
const asEditor=t=>({id:t.id,version:t.version,title:t.title,epic:t.epic??'',notes:t.notes,dueDate:t.due_date??'',estimateMinutes:t.estimate_minutes??'',priority:t.priority,...(!t.parent_id?{status:t.status}:{})});
export default function TaskDetail({projectId,taskId,epics,Icon,onClose,onNavigate,onChanged,ref}){
 const escapeRef=useEscapeClose(close);
 const chatDetails=useRef(null);
 const [closing,setClosing]=useState(false);
 const refinementRef=useRef(null);
 async function leaveDetail(){return (refinementRef.current?.canLeave()??true)&&await saveBeforeLeaving();}
 useImperativeHandle(ref,()=>({saveBeforeLeaving:leaveDetail}));
 useEffect(()=>{if(!closing)return;const timer=setTimeout(onClose,180);return()=>clearTimeout(timer);},[closing,onClose]);
 const draftRef=useRef(null),savingRef=useRef(null),composing=useRef(false);
 const [saving,setSaving]=useState(false),[saveError,setSaveError]=useState('');
 const [data,setData]=useState(null),[editor,setEditor]=useState(null),[dirty,setDirty]=useState(false),[childTitle,setChildTitle]=useState(''),[composer,setComposer]=useState(''),[working,setWorking]=useState(false),[sending,setSending]=useState(false),[run,setRun]=useState(null),[progress,setProgress]=useState(''),[partial,setPartial]=useState(''),[notice,setNotice]=useState(null),[picks,setPicks]=useState({}),[lastChange,setLastChange]=useState(null);
 const alive=useRef(true),dirtyRef=useRef(false),refreshSeq=useRef(0),endRef=useRef(null),lastFinished=useRef(null),scopeRef=useRef(null);
 async function refresh(){const seq=++refreshSeq.current;const value=await api.taskState(projectId,taskId);if(!alive.current||seq!==refreshSeq.current)return value;scopeRef.current=value;setData(value);setRun(value.running);const task=value.tasks.find(t=>t.id===taskId);if(task&&!dirtyRef.current&&!savingRef.current){draftRef.current=asEditor(task);setEditor(draftRef.current);}return value;}
 function fail(error){if(alive.current)setNotice({type:'error',text:error.message??String(error)});}
 async function changed(){await refresh();await onChanged();}
 useEffect(()=>{alive.current=true;refresh().catch(fail);const off=api.onEvent(event=>{
   if(event.type==='codex-inbox'){if(event.task?.project_id===projectId)refresh().catch(fail);return;}
   if(event.projectId!==projectId){if(event.type==='idle')refresh().catch(fail);return;}
   if(event.scopeTaskId!==taskId){if(event.type==='idle')refresh().catch(fail);else if(event.type==='progress'||event.type==='partial')setRun({id:event.runId,projectId,scopeTaskId:event.scopeTaskId??null});return;}
   if(event.type==='idle'){lastFinished.current=event.runId;setRun(null);setPartial('');changed().catch(fail);}
   else if(event.type==='completed'){lastFinished.current=event.runId;refresh().catch(fail);}
   else if(event.type==='failed')fail(new Error(event.text));
   else {setRun({id:event.runId,projectId,scopeTaskId:taskId});if(event.type==='partial')setPartial(event.text);if(event.type==='progress')setProgress(event.text);}
 });return()=>{alive.current=false;off();};},[projectId,taskId]);
 useEffect(()=>{const scroll=endRef.current?.parentElement;if(chatDetails.current?.open&&scroll)scroll.scrollTop=scroll.scrollHeight;},[data?.messages.length,partial]);
 useEffect(()=>{if(notice?.type==='success'){const timer=setTimeout(()=>setNotice(null),4000);return()=>clearTimeout(timer);}},[notice]);
 const task=data?.tasks.find(t=>t.id===taskId),lanes=data?.lanes??[],children=data?.tasks.filter(t=>t.parent_id===taskId)??[];
 const busy=Boolean(run)||sending,ownRun=run?.projectId===projectId&&run?.scopeTaskId===taskId;
 function patch(key,value){
  draftRef.current={...draftRef.current,[key]:value};
  dirtyRef.current=true;
  setDirty(true);
  setSaveError('');
  setEditor(draftRef.current);
 }
 function save(){
  if(savingRef.current)return savingRef.current;
  if(!dirtyRef.current)return Promise.resolve(true);
  const draft=draftRef.current;
  setSaving(true);
  const pending=(async()=>{
   try{
    const {id,version,title,notes,epic,dueDate,estimateMinutes,priority,status}=draft;
    const saved=await api.updateTask({id,version,title,notes,epic,dueDate,estimateMinutes:estimateMinutes===''?null:Number(estimateMinutes),priority,...(status===undefined?{}:{status})});
    dirtyRef.current=draftRef.current!==draft;
    draftRef.current={...draftRef.current,version:saved.version};
    if(alive.current){
     setData(current=>({...current,tasks:current.tasks.map(task=>task.id===saved.id&&task.version<=saved.version?saved:task)}));
     setEditor(draftRef.current);
     setDirty(dirtyRef.current);
     setSaveError('');
     onChanged().catch(fail);
    }
    return true;
   }catch(error){
    if(alive.current)setSaveError(error.message);
    return false;
   }finally{
    savingRef.current=null;
    if(alive.current)setSaving(false);
   }
  })();
  savingRef.current=pending;
  return pending;
 }
 useEffect(()=>{
  if(!dirty||saving||working||saveError)return;
  const timer=setTimeout(()=>{if(!composing.current)void save();},450);
  return ()=>clearTimeout(timer);
 },[editor,dirty,saving,working,saveError]);
 async function saveBeforeLeaving(){
  if(working||composing.current)return false;
  while(dirtyRef.current){
   if(!await save())return false;
  }
  return true;
 }
 async function close(){if(await leaveDetail())setClosing(true);}
 async function toggleChild(child){
  if(working)return;
  setWorking(true);
  try{
   const saved=await api.updateTask({id:child.id,version:child.version,subtaskDone:!child.subtask_done});
   setData(current=>({...current,tasks:current.tasks.map(task=>task.id===saved.id?saved:task)}));
   await changed();
  }catch(error){fail(error);}
  finally{if(alive.current)setWorking(false);}
 }
 async function addChild(e){e.preventDefault();if(!childTitle.trim()||working)return;setWorking(true);try{await api.addTask({projectId,parentId:taskId,title:childTitle});setChildTitle('');await changed();setNotice({type:'success',text:'サブタスクを追加しました。'});}catch(error){fail(error);}finally{if(alive.current)setWorking(false);}}

 async function send(text=composer){if(!text.trim()||busy||working)return;if(chatDetails.current)chatDetails.current.open=true;setSending(true);setPartial('');setProgress('このタスクについて考えています…');try{if(!await saveBeforeLeaving())return;const result=await api.send({projectId,scopeTaskId:taskId,taskId,text});if(!alive.current)return;setComposer('');if(lastFinished.current!==result.runId)setRun({id:result.runId,projectId,scopeTaskId:taskId});await refresh();await onChanged();}catch(error){fail(error);}finally{if(alive.current)setSending(false);}}
 async function navigate(id){if(await saveBeforeLeaving())onNavigate(id);}
 function chosen(p){return picks[p.id]??p.operations.map((_,i)=>i);}
 async function apply(p){setWorking(true);try{const change=await api.applyProposal(p.id,chosen(p));setLastChange(change);await changed();setNotice({type:'success',text:'このタスク内に変更を反映しました。'});}catch(error){fail(error);}finally{if(alive.current)setWorking(false);}}
 async function dismiss(p){setWorking(true);try{await api.dismissProposal(p.id);await refresh();}catch(error){fail(error);}finally{if(alive.current)setWorking(false);}}
 async function undo(){setWorking(true);try{await api.undo(lastChange);setLastChange(null);await changed();setNotice({type:'success',text:'直前の反映を元に戻しました。'});}catch(error){fail(error);}finally{if(alive.current)setWorking(false);}}
 async function archive(){if(working||busy||dirty||saving||refinementRef.current?.canLeave()===false)return;setWorking(true);try{await api.archiveTask({id:task.id,version:task.version});await onChanged();onClose();}catch(error){fail(error);}finally{if(alive.current)setWorking(false);}}
 function proposal(p){const selected=chosen(p);return <div className={`proposal-card ${p.status!=='pending'?'inactive':''}`} key={p.id}><div className="proposal-head"><span><Icon name="spark" size={14}/>このタスクの変更案</span><span className="tiny">{p.status==='pending'?`${p.operations.length}件`:({applied:`${p.appliedIndices.length}/${p.operations.length}件を反映`,dismissed:'見送り',undone:'元に戻しました'}[p.status]??p.status)}</span></div>{p.operations.map((op,i)=><label className="proposal-op" key={i}><input type="checkbox" disabled={p.status!=='pending'||working} checked={p.status==='pending'?selected.includes(i):p.status==='applied'&&p.appliedIndices.includes(i)} onChange={()=>setPicks({...picks,[p.id]:selected.includes(i)?selected.filter(n=>n!==i):[...selected,i]})}/><span><span className="op-label">{op.type==='create_task'?'サブタスク追加':'更新'}</span><strong>{op.fields.title??data.tasks.find(t=>t.id===op.taskId)?.title??'タスク'}</strong><span className="op-details">{op.parentId&&`「${data.tasks.find(t=>t.id===op.parentId)?.title??task.title}」の中`}{op.fields.status&&` · ${lanes.find(l=>l.id===op.fields.status)?.name??'削除されたレーン'}`}{op.fields.estimate_minutes&&` · ${op.fields.estimate_minutes}分`}{op.fields.due_date&&` · ${op.fields.due_date}`}{op.fields.priority&&` · ${priorities[op.fields.priority]}`}</span>{op.fields.notes&&<span className="op-notes">{op.fields.notes}</span>}</span></label>)}{p.status==='pending'&&<div className="proposal-actions"><button className="text-btn" disabled={working} onClick={()=>dismiss(p)}>見送る</button><button className="btn primary small" disabled={working||!selected.length} onClick={()=>apply(p)}>{selected.length}件をこのタスクに反映<Icon name="arrow" size={12}/></button></div>}</div>}
 return <section ref={escapeRef} className={`task-detail ${closing?'is-closing':''}`} role="dialog" aria-modal="false" aria-label="タスクの詳細と相談"><header className="task-detail-top"><div className="task-path"><Icon name="folder" size={14}/><span>{data?.projects.find(p=>p.id===projectId)?.name??'タスク'}</span>{data?.parentContext.map(parent=><React.Fragment key={parent.id}><Icon name="chevron" size={11}/><button onClick={()=>navigate(parent.id)}>{parent.title}</button></React.Fragment>)}<Icon name="chevron" size={11}/><strong>{task?.title??'読み込み中…'}</strong></div><button className="icon-btn" aria-label="タスク詳細を閉じる" onClick={close}><Icon name="close" size={18}/></button></header>{notice&&<div className={`detail-notice ${notice.type}`} role="status"><span>{notice.text}</span>{lastChange&&<button className="text-btn" disabled={working} onClick={undo}>元に戻す</button>}<button className="icon-btn" aria-label="タスク内の通知を閉じる" onClick={()=>setNotice(null)}><Icon name="close" size={13}/></button></div>}{!data||!editor?<div className="detail-loading">{notice?.type==='error'?'タスクを開けませんでした。閉じてもう一度確認してください。':'タスクを開いています…'}</div>:<div className="detail-overview-scroll">
  <header className="overview-title" onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;setEditor({...draftRef.current});}}><label className="detail-title-label">タスク名<input form="task-info-form" aria-label="詳細のタスク名" value={editor.title} maxLength={300} onChange={e=>patch('title',e.target.value)}/></label>{!task.parent_id&&<span className="overview-status">{lanes.find(l=>l.id===task.status)?.name}</span>}</header>
  <div className="overview-upper">
    <section className="overview-ticket"><h2>チケット情報</h2>
    <form id="task-info-form" className="task-edit-form" onSubmit={e=>{e.preventDefault();if(!working&&!composing.current)void save();}} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;setEditor({...draftRef.current});}}><NoteEditor value={editor.notes} onChange={value=>patch('notes',value)} onError={fail}/><details className="ticket-properties"><summary>チケット属性 <span>{[priorities[editor.priority],editor.dueDate].filter(Boolean).join(' · ')}</span></summary><label>Epic<input value={editor.epic} maxLength={80} list="task-epic-options" onChange={e=>patch('epic',e.target.value)} placeholder="既存のEpicを選択、または新しい名前を入力"/></label><datalist id="task-epic-options">{epics.map(epic=><option key={epic} value={epic}/>)}</datalist><div className="detail-fields">{!task.parent_id&&<label>ステータス<select aria-label="詳細のステータス" value={editor.status} onChange={e=>patch('status',e.target.value)}>{lanes.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}<label>優先度<select value={editor.priority} onChange={e=>patch('priority',e.target.value)}>{Object.entries(priorities).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label><label>期限<input aria-label="詳細の期限" type="date" value={editor.dueDate} onChange={e=>patch('dueDate',e.target.value)}/></label><label>見積時間（分）<input aria-label="詳細の見積時間" type="number" min="1" max="10080" value={editor.estimateMinutes} onChange={e=>patch('estimateMinutes',e.target.value)}/></label></div></details><div className="detail-save-bar" role="status">
  <span>{saveError?`保存できませんでした。 ${saveError}`:saving?'保存中…':dirty?'自動保存を待っています…':'保存済み'}</span>
  {saveError&&<button type="button" className="text-btn" disabled={working||saving} onClick={()=>{dirtyRef.current=false;setDirty(false);setSaveError('');draftRef.current=asEditor(task);setEditor(draftRef.current);refresh().catch(fail);}}>保存済みの内容に戻す</button>}
 </div></form><TaskRefinement ref={refinementRef} task={task} sourceDirty={dirty} demo={data.settings.mode==='demo'} saveSource={saveBeforeLeaving}/></section>
    <section className="subtasks-section overview-subtasks"><div className="subtasks-heading"><h2>サブタスク<span>{children.filter(child=>child.subtask_done).length}/{children.length}完了</span></h2><button className="text-btn" disabled={busy||working} onClick={()=>send('このタスクと既存のサブタスクを踏まえて、足りない作業を小さなサブタスクに分けてください。重複は避けてください。')}><Icon name="spark" size={13}/>AIと細分化</button></div><div className="subtask-items">{children.length===0&&<div className="subtask-empty"><Icon name="leaf" size={25}/><strong>次の一歩を、小さく。</strong><p>ここで追加するか、「AIと細分化」で作業を分けられます。</p></div>}{children.map(child=>{const nested=data.tasks.filter(t=>t.parent_id===child.id).length;return <div className={`subtask-item ${child.subtask_done?'is-done':''}`} key={child.id}><input type="checkbox" className="subtask-check" aria-label={`${child.title}の完了`} checked={Boolean(child.subtask_done)} disabled={working} onChange={()=>toggleChild(child)}/><button className="subtask-title" onClick={()=>navigate(child.id)}><span>{child.title}</span><small>{child.estimate_minutes?`${child.estimate_minutes}分`:''}{nested?` · さらに${nested}件のサブタスク`:''}{child.notes?' · メモあり':''}</small></button><button className="icon-btn" title="このサブタスクを開いて相談" aria-label={`${child.title}を開いて相談`} onClick={()=>navigate(child.id)}><Icon name="chevron" size={15}/></button></div>})}</div><form className="subtask-add" onSubmit={addChild}><div><Icon name="plus" size={16}/><input aria-label="新しいサブタスク名" placeholder="サブタスクを追加…" maxLength={300} value={childTitle} onChange={e=>setChildTitle(e.target.value)}/></div><div><button className="btn primary small" disabled={working||!childTitle.trim()} type="submit">サブタスクを追加</button></div></form></section></div>
  <OrcaSessions key={taskId} taskId={taskId} saveTask={saveBeforeLeaving} onLinksChanged={onChanged}/>
  <details ref={chatDetails} className="overview-consult"><summary>このタスクについて相談 <span>{data.settings.mode==='demo'?'DEMO':'CODEX'}</span></summary><aside className="task-chat"><div className="chat-scroll task-chat-scroll">{data.messages.length===0&&<div className="task-chat-welcome"><span>✦</span><h3>このタスクの次の一歩を、一緒に。</h3><p>目的や悩みを話したり、サブタスクへの分解を相談できます。親タスクの文脈も引き継ぎます。</p></div>}{data.messages.map(m=><React.Fragment key={m.id}><div className={`message ${m.role}`}>{m.role==='assistant'&&<span className="message-author"><Icon name="spark" size={12}/>{data.settings.mode==='demo'?'Maruta Demo':'Codex'}</span>}<div>{m.body}</div></div>{data.proposals.filter(p=>p.message_id===m.id).map(proposal)}</React.Fragment>)}{[...data.proposals].reverse().filter(p=>!p.message_id).map(proposal)}{ownRun&&<div className="message assistant live"><span className="message-author"><span className="pulse"/>{progress||'このタスクについて考えています…'}</span>{partial&&<div>{partial}</div>}</div>}<div ref={endRef}/></div><div className="composer-area task-composer-area"><div className="detail-chat-scope"><Icon name="folder" size={11}/><span>{task.title} と、そのサブタスク</span></div>{!data.messages.length&&<div className="suggestions"><button disabled={busy||working} onClick={()=>send('このタスクを小さなサブタスクに分けてください。')}><Icon name="spark" size={11}/>サブタスクに分ける</button><button disabled={busy||working} onClick={()=>send('このタスクで不明な点や先に決めるべき条件を教えてください。変更案はまだ不要です。')}>進め方を相談</button></div>}{run&&!ownRun&&<p className="other-run">別の相談を実行中です。完了後にこのタスクで相談できます。</p>}<form className="composer" onSubmit={e=>{e.preventDefault();send();}}><textarea aria-label="このタスクへのAI相談" placeholder="このタスクの気になることを相談…" maxLength={8000} value={composer} onChange={e=>setComposer(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();send();}}}/><div className="composer-bottom"><span>⌘ Enter で送信</span>{ownRun?<button type="button" className="send stop" aria-label="このタスクの相談を中断" onClick={()=>api.cancel(run.id).catch(fail)}><Icon name="stop" size={13}/></button>:<button type="submit" className="send" aria-label="このタスクの相談を送信" disabled={busy||working||!composer.trim()}><Icon name="send" size={16}/></button>}</div></form><p className="composer-note">{data.settings.mode==='demo'?'デモ中はAIへの送信はありません。':'このタスク・子孫タスク・親の文脈・専用の会話を送信します。'}<br/>変更案は反映するまでタスクに影響しません。</p></div></aside></details>
  <div className="detail-archive"><button className="text-btn danger" disabled={working||busy||dirty||saving} onClick={archive}><Icon name="archive" size={13}/>このタスクをアーカイブ</button><span>子タスクも対象・変更履歴から戻せます</span></div></div>}</section>;
}

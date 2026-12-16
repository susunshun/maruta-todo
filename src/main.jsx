import OrcaSessionBadge from './OrcaSessionBadge.jsx';
import {useEscapeClose} from './use-escape.jsx';
import React,{useState,useEffect,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
import GoogleHome from './GoogleHome.jsx';
import ServiceIcon from './ServiceIcon.jsx';
import LiquidGlass,{useGlassLighting} from './LiquidGlass.jsx';
import Secretary from './SecretaryWorkspace.jsx';
import TaskDetail from './TaskDetail.jsx';
import BackupPanel from './BackupPanel.jsx';
import LaneBoard from './LaneBoard.jsx';
import SlackPanel,{SlackIcon} from './SlackPanel.jsx';
import SlackLater from './SlackLater.jsx';
import SlackTaskDraft from './SlackTaskDraft.jsx';
const api=window.michi;
function CodexModelField({value,onChange,executable}){
 const [options,setOptions]=useState([]),[error,setError]=useState('');
 useEffect(()=>{
  let active=true;setError('');setOptions([]);
  api.codexModels().then(models=>{if(active)setOptions(models);}).catch(()=>{if(active)setError('モデル一覧を取得できません。モデルIDを直接入力できます。');});
  return()=>{active=false;};
 },[executable]);
 return <><label>このアプリで使うCodexモデル<input list="codex-model-options" value={value} onChange={e=>onChange(e.target.value)} placeholder="空欄でCLIの既定モデル" maxLength={120}/></label>
 <datalist id="codex-model-options">{options.map(model=><option key={model.id} value={model.id}>{model.label}</option>)}</datalist>
 {error&&<p className="small muted" role="status">{error}</p>}</>;
}
function Icon({name,size=18,...props}){const paths={paw:'M7 11c-2 0-3-3-2-4s3 0 3 2c0 1 0 2-1 2Zm4-4c-2 0-3-3-2-4s3 0 3 2c0 1 0 2-1 2Zm5 1c-2 0-2-2-1-4s3-1 3 1-1 3-2 3Zm3 5c-2 0-2-2-1-4s3-1 3 1-1 3-2 3ZM6 18c0-2 2-3 3-5s4-3 6 0 4 4 3 6-3 2-5 1-4 1-6 0c-1 0-1-1-1-2Z',board:'M3 4h7v16H3z M14 4h7v10h-7z',list:'M4 6h2m4 0h10M4 12h2m4 0h10M4 18h2m4 0h10',home:'m3 11 9-8 9 8M5 10v11h5v-7h4v7h5V10',sliders:'M4 7h7m4 0h5M4 17h3m4 0h9M11 4v6M7 14v6',book:'M3 4h7l2 2 2-2h7v16h-7l-2 2-2-2H3V4Zm9 2v16',bookmark:'M6 3h12v18l-6-4-6 4V3Z',clock:'M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',mail:'M3 5h18v14H3ZM3 6l9 7 9-7',plus:'M12 5v14M5 12h14',check:'m5 12 4 4L19 6',spark:'m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4Z',search:'m21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',settings:'M9 4h6l1 3 3 1v8l-3 1-1 3H9l-1-3-3-1V8l3-1Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',arrow:'M5 12h14m-6-6 6 6-6 6',send:'m4 4 17 8-17 8 3-8-3-8Zm3 8h14',stop:'M6 6h12v12H6Z',back:'M8 5 2 11l6 6M3 11h10a7 7 0 0 1 7 7',chevron:'m9 5 7 7-7 7',close:'m6 6 12 12M6 18 18 6',folder:'M3 6h7l2 3h9v11H3V6Z',archive:'M4 4h16v4H4ZM6 8v12h12V8m-9 5h6',download:'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',calendar:'M4 5h16v16H4ZM7 2v6m10-6v6M4 11h16',leaf:'M20 4C8 2 2 10 7 17c7 6 15-1 13-13ZM7 17l8-8',chat:'M4 4h16v13H9l-5 4V4Z'};return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d={paths[name]||paths.spark}/></svg>}
const priorityLabel={high:'優先',normal:'通常',low:'低め'};
const labelOp=op=>op.type==='create_task'?'追加':'更新';
const laneColors={slate:'グレー',blue:'ブルー',amber:'イエロー',purple:'パープル',sage:'グリーン',rose:'ピンク',teal:'ティール',orange:'オレンジ'};
function LaneManager({data,onClose,onSave,working}){
 const escapeRef=useEscapeClose(onClose,!working);
 const [rows,setRows]=useState(()=>data.lanes.map(l=>({...l}))),[removed,setRemoved]=useState([]),[moves,setMoves]=useState({}),[error,setError]=useState('');
 function patch(id,change){setRows(current=>current.map(l=>l.id===id?{...l,...change}:l));}
 function reorder(index,offset){setRows(current=>{const next=[...current];[next[index],next[index+offset]]=[next[index+offset],next[index]];return next;});}
 function remove(lane){setRows(current=>current.filter(l=>l.id!==lane.id));if(data.lanes.some(l=>l.id===lane.id))setRemoved(current=>[...current,lane]);}
 async function submit(e){e.preventDefault();setError('');try{await onSave({projectId:data.projectId,version:data.laneVersion,lanes:rows,moves});}catch(error){setError(error.message);}}
 return <div className="modal-backdrop"><section ref={escapeRef} className="modal lane-manager" role="dialog" aria-modal="true" aria-label="レーンをカスタマイズ"><div className="modal-title"><div><h2>レーンをカスタマイズ</h2><p className="small muted">このプロジェクトだけに反映されます。</p></div><button className="icon-btn" aria-label="閉じる" disabled={working} onClick={onClose}><Icon name="close"/></button></div><form onSubmit={submit}><div className="lane-config-labels"><span>名前 / 色</span><span>完了</span><span>順序</span></div><div className="lane-config-list">{rows.map((lane,i)=><div className={`lane-config-row tone-${lane.color}`} key={lane.id}><span className="lane-dot"/><input aria-label={`${i+1}番目のレーン名`} value={lane.name} maxLength={32} onChange={e=>patch(lane.id,{name:e.target.value})}/><select aria-label={`${lane.name}の色`} value={lane.color} onChange={e=>patch(lane.id,{color:e.target.value})}>{Object.entries(laneColors).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select><input type="radio" name="doneLane" aria-label={`${lane.name}を完了レーンにする`} checked={Boolean(lane.is_done)} onChange={()=>setRows(current=>current.map(l=>({...l,is_done:l.id===lane.id?1:0})))}/><div className="lane-order"><button type="button" className="icon-btn" aria-label={`${lane.name}を上へ`} disabled={i===0||working} onClick={()=>reorder(i,-1)}>↑</button><button type="button" className="icon-btn" aria-label={`${lane.name}を下へ`} disabled={i===rows.length-1||working} onClick={()=>reorder(i,1)}>↓</button></div><button type="button" className="icon-btn" aria-label={`${lane.name}を削除`} disabled={rows.length<=2||working} onClick={()=>remove(lane)}><Icon name="close" size={14}/></button></div>)}</div><button type="button" className="btn small add-lane" disabled={rows.length>=12||working} onClick={()=>setRows(current=>[...current,{id:'new:'+crypto.randomUUID(),name:'新しいレーン',color:'teal',is_done:0}])}><Icon name="plus" size={14}/>レーンを追加</button><p className="lane-help">完了として集計するレーンを1つ選んでください。新しいタスクは、先頭の未完了レーンに入ります。レーンは2〜12個まで設定できます。</p>{removed.length>0&&<div className="lane-migrations"><h3>削除するレーンのタスクを移動</h3>{removed.map(lane=><div className="lane-move-row" key={lane.id}><span><strong>{lane.name}</strong><small>{data.laneUsage[lane.id]??0}件（アーカイブ含む）</small></span>{(data.laneUsage[lane.id]??0)>0?<select required aria-label={`${lane.name}のタスクの移動先`} value={moves[lane.id]??''} onChange={e=>setMoves({...moves,[lane.id]:e.target.value})}><option value="">移動先を選択</option>{rows.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select>:<span className="small muted">移動するタスクなし</span>}</div>)}<p>タスクは削除しません。削除したレーンへの移動を含む古い変更案や履歴は、適用・取り消しできなくなる場合があります。</p></div>}{error&&<p className="lane-error" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="text-btn" disabled={working} onClick={onClose}>キャンセル</button><button className="btn primary" disabled={working}>{working?'保存中…':'レーン設定を保存'}</button></div></form></section></div>;
}

function App(){
 useGlassLighting();
 const taskDetailRef=useRef(null),readingRef=useRef(null);
 const [secretary,setSecretary]=useState(null);
 const [home,setHome]=useState(true),[homeService,setHomeService]=useState('later');
 const [data,setData]=useState(null),[selectedId,setSelectedId]=useState(null),[filter,setFilter]=useState('all'),[query,setQuery]=useState(''),[draft,setDraft]=useState(''),[composer,setComposer]=useState(''),[submitting,setSubmitting]=useState(false),[run,setRun]=useState(null),[progress,setProgress]=useState(''),[partial,setPartial]=useState(''),[notice,setNotice]=useState(null),[modal,setModal]=useState(null),[projectName,setProjectName]=useState(''),[settings,setSettings]=useState({mode:'demo',model:''}),[check,setCheck]=useState(null),[working,setWorking]=useState(false),[picks,setPicks]=useState({}),[tab,setTab]=useState('chat'),[view,setView]=useState('board'),[chatOpen,setChatOpen]=useState(false),[addStatus,setAddStatus]=useState(''),[openTaskId,setOpenTaskId]=useState(null),[slackOpen,setSlackOpen]=useState(false),[backupOpen,setBackupOpen]=useState(false);
 const [petsVisible,setPetsVisible]=useState(null),[petsChanging,setPetsChanging]=useState(false);
 useEffect(()=>{
  if(petsChanging)return;
  let active=true;
  async function refresh(){try{const visible=await api.petsVisible();if(active)setPetsVisible(visible);}catch(error){if(active)showError(error);}}
  refresh();
  const timer=setInterval(()=>{if(!document.hidden)refresh();},1000);
  window.addEventListener('focus',refresh);
  return ()=>{active=false;clearInterval(timer);window.removeEventListener('focus',refresh);};
 },[petsChanging]);
 async function togglePets(){
  setPetsChanging(true);
  try{setPetsVisible(await api.setPetsVisible(!petsVisible));}catch(error){showError(error);}finally{setPetsChanging(false);}
 }
 const [laneDraft,setLaneDraft]=useState(null);
 const [laneAddError,setLaneAddError]=useState('');
 const [slackDraft,setSlackDraft]=useState(null);
 const [epicFilter,setEpicFilter]=useState(null);
 const [laterOpen,setLaterOpen]=useState(false);
 const dataRef=useRef(null),messagesEnd=useRef(null),lastFinished=useRef(null);
 const modalEscapeRef=useEscapeClose(()=>setModal(null),Boolean(modal)&&modal!=='lanes'&&!working);
 const selected=data?.tasks.find(t=>t.id===selectedId)??null;
 const busy=Boolean(run)||submitting;
 async function load(projectId){const s=await api.state(projectId);dataRef.current=s;setData(s);setRun(s.running);setSelectedId(id=>s.tasks.some(t=>t.id===id)?id:null);setOpenTaskId(id=>s.tasks.some(t=>t.id===id)?id:null);return s;}
 function showError(error){setNotice({type:'error',text:error.message||String(error)});}
 async function act(fn,success){try{const result=await fn();await load(dataRef.current?.projectId);if(success)setNotice({type:'success',text:success});return result;}catch(error){showError(error);return null;}}
 useEffect(()=>{load().catch(showError);const off=api.onEvent(event=>{if(event.type==='codex-inbox'){if(event.error){setNotice({type:'error',text:'Codex CLIからの依頼を取り込めませんでした。'+event.error});}else{if(event.task.project_id===dataRef.current?.projectId)load(event.task.project_id).catch(showError);setNotice({type:'success',text:'Codex CLIから「'+event.task.title+'」を'+(event.operation==='update_status'?'更新':'追加')+'しました。'});}return;}if(event.type==='backup-failed'){setNotice({type:'error',text:event.text});return;}if(event.type==='idle'){lastFinished.current=event.runId;setRun(null);setPartial('');load(dataRef.current?.projectId).catch(showError);}else if(event.type==='completed'){lastFinished.current=event.runId;load(dataRef.current?.projectId).catch(showError);}else if(event.type==='failed'){lastFinished.current=event.runId;setNotice({type:'error',text:event.text});}else{setRun({id:event.runId,projectId:event.projectId,scopeTaskId:event.scopeTaskId??null});if(event.type==='partial'&&!event.scopeTaskId)setPartial(event.text);if(event.type==='progress')setProgress(event.text);}});return off;},[]);
 useEffect(()=>{messagesEnd.current?.scrollIntoView({behavior:'smooth',block:'nearest'});},[data?.messages.length,partial]);
 useEffect(()=>{if(notice?.type==='success'){const timer=setTimeout(()=>setNotice(null),4000);return()=>clearTimeout(timer);}},[notice]);
 if(!api)return <div className="boot">Electronから起動してください。</div>;
 useEffect(()=>{
  function navigateSidebar(event) {
   if (!event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.repeat ||
       event.isComposing || event.defaultPrevented || !['1','2','3'].includes(event.key)) return;
   if (document.querySelector('[aria-modal="true"]')) return;
   const destination=document.querySelector(`.sidebar button[aria-keyshortcuts="Meta+${event.key}"]`);
   if (destination) {
    event.preventDefault();
    destination.click();
   }
  }
  window.addEventListener('keydown',navigateSidebar);
  return ()=>window.removeEventListener('keydown',navigateSidebar);
 },[]);
 if(!data)return <div className="boot"><div className="logo"><Icon name="leaf" size={28}/></div><h2>Maruta TODO</h2><p>ワークスペースを開いています…</p>{notice&&<p>{notice.text}</p>}</div>;
 const tasks=data.tasks,lanes=data.lanes,defaultLane=lanes.find(l=>!l.is_done),doneLane=lanes.find(l=>l.is_done),isDone=t=>Boolean(lanes.find(l=>l.id===t.status)?.is_done),roots=tasks.filter(t=>!t.parent_id),done=roots.filter(isDone).length;
 const completion=roots.length?Math.round(done/roots.length*100):0;
 const project=data.projects.find(p=>p.id===data.projectId);
 const mode=data.settings.mode;
 const epics=[...new Set(tasks.map(t=>t.epic).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ja'));
 const boardEpics=[...new Set(roots.map(t=>t.epic).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ja'));
 const activeEpic=epicFilter===''||boardEpics.includes(epicFilter)?epicFilter:null;
 const matches=t=>(activeEpic===null||(t.epic??'')===activeEpic)&&(filter==='all'||(filter==='done'?isDone(t):!isDone(t)))&&(!query||`${t.title} ${t.notes}`.toLowerCase().includes(query.toLowerCase()));
 function descendants(id){return tasks.filter(t=>t.parent_id===id);}
 function visibleTree(task){if(!matches(task))return null;const children=descendants(task.id),lane=lanes.find(l=>l.id===task.status);return <div className={`task-row ${selectedId===task.id?'selected':''} ${isDone(task)?'is-done':''}`} key={task.id}><span className={`readonly-status-dot tone-${lane?.color??'slate'}`} aria-hidden="true"/><button className="task-content" onClick={()=>openTask(task.id)}><span className="task-title">{task.title}</span><span className="task-meta"><OrcaSessionBadge count={task.orcaSessionCount}/>{task.epic&&<span className="epic-badge">{task.epic}</span>}{task.priority==='high'&&<span className="priority-dot">優先</span>}{task.estimate_minutes&&<span>{task.estimate_minutes}分</span>}{children.length>0&&<span>サブタスク {children.filter(child=>child.subtask_done).length}/{children.length}完了</span>}</span></button><span className="readonly-lane">{lane?.name}</span><button className="icon-btn row-edit" title="タスクの詳細と相談" aria-label={`${task.title}を開く`} onClick={()=>openEditor(task)}><Icon name="chevron" size={15}/></button></div>}


 async function switchProject(id){if(readingRef.current&&!await readingRef.current.saveBeforeLeaving())return;if(taskDetailRef.current&&!await taskDetailRef.current.saveBeforeLeaving())return;setSecretary(null);setHome(false);setSelectedId(null);setOpenTaskId(null);setQuery('');setFilter('all');setEpicFilter(null);setAddStatus('');setPartial('');await act(()=>load(id));}

 const addLane=lanes.find(lane=>lane.id===laneDraft?.laneId);
 const quickAddStatus=lanes.some(lane=>lane.id===addStatus)?addStatus:defaultLane.id;
 function openLaneAdd(laneId){
  if(working)return;
  setLaneDraft({laneId,title:''});
  setLaneAddError('');
  setModal('lane-task');
 }
 async function saveLanes(payload){setWorking(true);try{await api.saveLanes(payload);await load(data.projectId);setAddStatus('');setModal(null);setNotice({type:'success',text:'レーン設定を保存しました。'});}finally{setWorking(false);}}
 async function openSecretary(taskId=null){
  if(secretary)return;
  if(readingRef.current&&!await readingRef.current.saveBeforeLeaving())return;
  if(taskDetailRef.current&&!await taskDetailRef.current.saveBeforeLeaving())return;
  setSecretary({taskId,returnTaskId:openTaskId});setOpenTaskId(null);
 }
 function leaveSecretary(){
  setOpenTaskId(tasks.some(t=>t.id===secretary.returnTaskId)?secretary.returnTaskId:null);setSecretary(null);
 }
 async function openSecretaryTask(id,projectId){
  if(taskDetailRef.current&&!await taskDetailRef.current.saveBeforeLeaving())return;
  const current=projectId===data.projectId?data:await load(projectId);
  if(!current.tasks.some(task=>task.id===id))throw new Error('関連するTodoが見つかりません。');
  setSelectedId(id);setOpenTaskId(id);
 }
 async function openTask(id){if(readingRef.current&&!await readingRef.current.saveBeforeLeaving())return;if(id!==openTaskId&&taskDetailRef.current&&!await taskDetailRef.current.saveBeforeLeaving())return;setSelectedId(id);setOpenTaskId(id);}
 async function openHome(service="later"){if(readingRef.current&&!await readingRef.current.saveBeforeLeaving())return;if(taskDetailRef.current&&!await taskDetailRef.current.saveBeforeLeaving())return;setSecretary(null);setOpenTaskId(null);setHomeService(service);setHome(true);setChatOpen(false);}
 async function openGoogleTask(result){
  if(readingRef.current&&!await readingRef.current.saveBeforeLeaving())return;
  if(result.archived){setNotice({type:'error',text:'このTODOはアーカイブされています。変更履歴から確認してください。'});return;}
  if(taskDetailRef.current&&!await taskDetailRef.current.saveBeforeLeaving())return;
  await load(result.projectId);setSelectedId(result.taskId);setOpenTaskId(result.taskId);
 }
 async function beforeGoogleSource(){if(readingRef.current&&!await readingRef.current.saveBeforeLeaving())return false;if(taskDetailRef.current&&!await taskDetailRef.current.saveBeforeLeaving())return false;setOpenTaskId(null);return true;}
 async function openSlackDraft(item,consultFirst,sample,proposal){
  if(!await beforeGoogleSource())return;
  if(proposal)await load(proposal.projectId);
  setSlackDraft({item,consultFirst,sample,initialDraft:proposal?{title:proposal.title,notes:[proposal.notes,'AIの提案理由: '+proposal.reason,'元の投稿:',item.body.slice(0,5500)].filter(Boolean).join('\n\n').slice(0,9500)}:undefined});
 }
 function openAISettings(){setSettings({mode:data.settings.mode,model:data.settings.model??''});setCheck(null);setModal('settings');}
 function openEditor(task){openTask(task.id);}
 async function addTask(e,fromLane=false){
  e.preventDefault();
  const title=fromLane?laneDraft.title:draft;
  if(!title.trim()||working||(fromLane&&!addLane))return;
  setWorking(true);
  setLaneAddError('');
  try{
   const task=await api.addTask({projectId:data.projectId,title,epic:activeEpic??'',status:fromLane?addLane.id:quickAddStatus});
   if(fromLane){
    setModal(null);
    setLaneDraft(null);
    if((filter==='done'&&!addLane.is_done)||(filter==='todo'&&addLane.is_done))setFilter('all');
    if(query&&!task.title.toLowerCase().includes(query.toLowerCase()))setQuery('');
    setNotice({type:'success',text:`${addLane.name}にタスクを追加しました。`});
   }else{
    setDraft('');
   }
   await load(data.projectId).catch(showError);
   setSelectedId(task.id);
  }catch(error){
   if(fromLane)setLaneAddError(error.message);
   else showError(error);
  }finally{setWorking(false);}
 }
 async function send(textValue=composer){if(!textValue.trim()||busy)return;setChatOpen(true);setSubmitting(true);setPartial('');setProgress(mode==='demo'?'デモの回答を準備しています…':'Codexに接続しています…');try{const result=await api.send({projectId:data.projectId,taskId:selectedId,text:textValue});setComposer('');if(lastFinished.current!==result.runId)setRun({id:result.runId,projectId:data.projectId});await load(data.projectId);}catch(error){showError(error);}finally{setSubmitting(false);}}
 function indices(p){return picks[p.id]??p.operations.map((_,i)=>i);}
 function proposalCard(p){const selected=indices(p);return <div className={`proposal-card ${p.status!=='pending'?'inactive':''}`} key={p.id}><div className="proposal-head"><span><Icon name="spark" size={15}/>タスクの変更案</span><span className="tiny">{p.status==='pending'?`${p.operations.length}件`:({applied:`${p.appliedIndices?.length??0}/${p.operations.length}件を反映済み`,dismissed:'見送り',undone:'元に戻しました'}[p.status]??p.status)}</span></div>{p.operations.map((op,i)=><label className="proposal-op" key={i}><input type="checkbox" disabled={p.status!=='pending'} checked={p.status==='pending'?selected.includes(i):p.status==='applied'&&p.appliedIndices?.includes(i)} onChange={()=>setPicks({...picks,[p.id]:selected.includes(i)?selected.filter(n=>n!==i):[...selected,i]})}/><span><span className="op-label">{labelOp(op)}</span><strong>{op.fields.title??tasks.find(t=>t.id===op.taskId)?.title??'タスクを更新'}</strong><span className="op-details">{op.parentId&&`「${tasks.find(t=>t.id===op.parentId)?.title??'選択タスク'}」の子タスク`}{op.fields.estimate_minutes&&` · ${op.fields.estimate_minutes}分`}{op.fields.due_date&&` · ${op.fields.due_date}`}{op.fields.status&&` · レーン：${lanes.find(l=>l.id===op.fields.status)?.name??'削除されたレーン'}`}{op.fields.priority&&` · 優先度：${priorityLabel[op.fields.priority]}`}</span>{op.fields.notes&&<span className="op-notes">{op.fields.notes}</span>}</span></label>)}{p.status==='pending'&&<div className="proposal-actions"><button className="text-btn" disabled={working} onClick={()=>act(()=>api.dismissProposal(p.id))}>見送る</button><button className="btn primary small" disabled={!selected.length||working} onClick={async()=>{setWorking(true);await act(()=>api.applyProposal(p.id,selected),'タスクに反映しました。');setWorking(false);}}>{selected.length}件を反映 <Icon name="arrow" size={13}/></button></div>}</div>}
 return <div className={`app board-layout ${chatOpen&&!home&&!secretary?'chat-open':'chat-closed'} ${home&&!secretary?'google-home-layout':''}`}><div className="dragbar"/><LiquidGlass/><aside className="sidebar"><div className="wordmark"><span className="logo"><img src="maruta-log.svg" alt="丸太" width="32" height="32"/></span><span>Maruta TODO</span></div><div className="home-app-launchers" role="group" aria-label="連携サービス">
 {[
  ['calendar','カレンダー'],['gmail','Gmail'],['slack','Slack Later'],
  ['chat','Google Chat'],['raindrop','Raindrop'],['reading','Reading List']
 ].map(([service,label])=>{
  const slack=service==='slack';
  return <button key={service} type="button" className="service-tile" data-service={service} title={label+(service==='chat'?'をブラウザで開く':'を開く')} aria-label={label+(service==='chat'?'をブラウザで開く':'を開く')}
   aria-pressed={slack?undefined:!secretary&&home&&homeService===service} aria-haspopup={slack?'dialog':undefined} aria-expanded={slack?laterOpen:undefined}
   onClick={()=>slack?setLaterOpen(true):service==='chat'?api.openExternal('https://chat.google.com/').catch(showError):openHome(service)}>
   {slack?<SlackIcon size={18}/>:<ServiceIcon service={service} size={18}/>}
  </button>;
 })}
 </div><div className="sidebar-divider"/><button aria-keyshortcuts="Meta+1" title="今日のホーム（⌘1）" className={`project google-home-nav ${!secretary&&home&&homeService==='later'?'active':''}`} aria-current={!secretary&&home&&homeService==='later'?'page':undefined} onClick={()=>openHome()}><Icon name="home" size={17}/><span>今日のホーム</span></button><button aria-keyshortcuts="Meta+2" title="秘書に相談（⌘2）" className={`project ${secretary?'active':''}`} aria-current={secretary?'page':undefined} onClick={()=>openSecretary()}><Icon name="spark" size={17}/>秘書に相談</button><nav className="projects">{data.projects.map(p=><button key={p.id} aria-keyshortcuts={p.id==='inbox'?'Meta+3':undefined} title={p.id==='inbox'?p.name+'（⌘3）':undefined} className={`project ${!secretary&&!home&&p.id===data.projectId?'active':''}`} aria-current={!secretary&&!home&&p.id===data.projectId?'page':undefined} onClick={()=>switchProject(p.id)}><Icon name="folder" size={17}/><span>{p.name}</span><span className="project-count">{p.id===data.projectId?roots.filter(t=>!isDone(t)).length:''}</span></button>)}</nav><div className="sidebar-management pets-management"><button className="project-manage pets-setting" role="switch" aria-label="Petsの表示" aria-checked={petsVisible===true} disabled={petsChanging||petsVisible===null} onClick={togglePets}><Icon name="paw" size={17}/><span>Petsを表示</span><span className="pets-switch" aria-hidden="true"/></button></div><div className="sidebar-management"><button className="project-manage" onClick={()=>setModal('projects')}><Icon name="sliders" size={17}/><span>プロジェクト管理</span></button><button className="icon-btn" title="プロジェクトを追加" aria-label="プロジェクトを追加" onClick={()=>{setProjectName('');setModal('project');}}><Icon name="plus" size={17}/></button></div><div className="sidebar-bottom"><span className={`mode-dot ${mode==='demo'?'demo':''}`}/><span>{mode==='demo'?'デモモード':'Codexモード'}</span><button className="icon-btn" title="設定" aria-label="設定" onClick={()=>{setSettings({mode:data.settings.mode,model:data.settings.model??''});setCheck(null);setModal('settings');}}><Icon name="settings" size={17}/></button></div></aside>
 {secretary?<Secretary Icon={Icon} project={project} taskId={secretary.taskId} tasks={data.tasks} relatedRevision={openTaskId} onOpenTask={openSecretaryTask} onBack={leaveSecretary} onChanged={()=>load(data.projectId)}/>:home?<GoogleHome readingRef={readingRef} onService={openHome} service={homeService} onSlackTask={openSlackDraft} onSlackSettings={()=>setSlackOpen(true)} onAISettings={openAISettings} data={data} Icon={Icon} onTask={openTask} onImported={openGoogleTask} onBeforeSource={beforeGoogleSource}/>:<main className="main-panel"><header className="main-header"><div className="breadcrumb">{project?.name}</div><div className="header-tools"><div className="action-tools" role="group" aria-label="プロジェクトの操作">
 <button aria-label="インポートとバックアップ" aria-haspopup="dialog" onClick={()=>setBackupOpen(true)}><Icon name="archive" size={15}/>バックアップ</button>
 <button title="Slack Laterを開く" aria-label="Slack Laterを開く" aria-haspopup="dialog" aria-expanded={laterOpen} onClick={()=>setLaterOpen(true)}><SlackIcon size={15}/>Slack</button>
 <button title={chatOpen?'AI相談を閉じる':'AIに相談'} aria-pressed={chatOpen} onClick={()=>setChatOpen(!chatOpen)}><Icon name="spark" size={15}/>AI相談</button>
 </div><button className="icon-btn" title="JSONで書き出す" aria-label="JSONで書き出す" onClick={()=>act(()=>api.export(data.projectId),'書き出しました。')}><Icon name="download"/></button></div></header><div className="page-intro"><div className="progress-area"><span>進み具合</span><div className="progress-track"><div className={`progress-fill progress-${Math.round(completion/10)*10}`}/></div><span>{done}<span className="muted"> / {roots.length}</span></span><b>{completion}%</b></div></div><div className="board-controls"><div className="project-views" role="group" aria-label="タスクの表示形式">
 {[['board','ボード'],['list','リスト']].map(([key,label])=><button key={key} aria-pressed={view===key} onClick={()=>setView(key)}><Icon name={key} size={14}/>{label}</button>)}
 </div><button className="btn small" onClick={()=>setModal('lanes')}><Icon name="settings" size={13}/>レーンを編集</button></div><div className="task-toolbar"><div className="filters">{[['all','すべて'],['todo','未完了'],['done','完了']].map(([key,label])=><button className={filter===key?'active':''} key={key} onClick={()=>setFilter(key)}>{label}</button>)}</div><label className="epic-filter">Epic<select aria-label="Epicで絞り込む" value={activeEpic===null?'all':`epic:${activeEpic}`} onChange={e=>setEpicFilter(e.target.value==='all'?null:e.target.value.slice(5))}><option value="all">すべて</option><option value="epic:">Epicなし</option>{boardEpics.map(epic=><option key={epic} value={`epic:${epic}`}>{epic}</option>)}</select></label><div className="search"><Icon name="search" size={14}/><input aria-label="タスクを検索" placeholder="検索" value={query} onChange={e=>setQuery(e.target.value)}/></div></div><form className="quick-add" onSubmit={addTask}><Icon name="plus" size={18}/><input aria-label="新しいタスク" placeholder="やりたいことを追加…" value={draft} maxLength={300} onChange={e=>setDraft(e.target.value)}/><select className="quick-status" aria-label="新しいタスクのレーン" value={quickAddStatus} onChange={e=>setAddStatus(e.target.value)}>{lanes.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select><button disabled={!draft.trim()||working} type="submit" className="add-key">追加 ↵</button></form>{view==='board'?<LaneBoard lanes={lanes} tasks={roots.filter(matches)} allTasks={tasks} selectedId={selectedId} onSelect={openTask} onAdd={openLaneAdd} Icon={Icon} onMove={(task,status,beforeId)=>act(()=>api.moveTask({id:task.id,version:task.version,status,beforeId}),'並び順を保存しました。')}/>:<div className="task-list">{roots.map(task=>visibleTree(task))}{!roots.some(matches)&&<div className="empty-tasks"><Icon name="leaf" size={30}/><p>{query||activeEpic!==null?'一致するタスクはありません。':filter==='done'?'完了したタスクはまだありません。':'タスクはありません。'}</p></div>}</div>}{selected&&<section className="selection-detail"><div className="detail-top"><span className="eyebrow">SELECTED TASK</span><button className="text-btn" onClick={()=>openEditor(selected)}>編集する <Icon name="chevron" size={13}/></button></div><h3>{selected.title}</h3>{!selected.parent_id&&<span className="selected-status">{lanes.find(l=>l.id===selected.status)?.name}</span>}{selected.notes&&<p>{selected.notes}</p>}<div className="selection-actions"><button className="btn soft small" disabled={busy} onClick={()=>openTask(selected.id)}><Icon name="spark" size={14}/>タスク内で相談する</button><button className="text-btn" onClick={()=>openTask(selected.id)}>＋ サブタスクを作成</button></div></section>}<div className="main-foot"><Icon name="check" size={13}/><span>変更は自動でこのMacに保存されます</span><button className="text-btn" onClick={()=>{setTab(tab==='history'?'chat':'history');setChatOpen(true);}}><Icon name="back" size={13}/>変更履歴</button></div></main>}
 <aside className="chat-panel"><header className="chat-header"><div className="assistant-icon"><Icon name="spark" size={20}/></div><div><h2>一緒に考える</h2><p>{mode==='demo'?'固定ルールの体験デモ':'Powered by your Codex CLI'}</p></div><span className={`mode-chip ${mode==='demo'?'demo':''}`}>{mode==='demo'?'DEMO':'CODEX'}</span></header><div className="chat-tabs"><button className={tab==='chat'?'active':''} onClick={()=>setTab('chat')}>AIとの相談</button><button className={tab==='history'?'active':''} onClick={()=>setTab('history')}>変更履歴</button></div>{tab==='history'?<div className="history-list"><p className="small muted">直近の変更を確認できます。後から編集された操作は、そのまま元に戻せません。</p>{data.history.length===0&&<p className="muted">変更履歴はまだありません。</p>}{data.history.map(h=><div className="history-item" key={h.id}><div><strong>{h.label}</strong><small>{new Date(h.created_at).toLocaleString('ja-JP')}</small></div><button className="text-btn" disabled={Boolean(h.undone)||working} onClick={()=>act(()=>api.undo(h.id),'変更を元に戻しました。')}>{h.undone?'取り消し済み':'元に戻す'}</button></div>)}</div>:<><div className="chat-scroll"><div className="welcome"><div className="welcome-symbol">✦</div><h3>AI相談</h3><p>タスクの整理・細分化・変更を相談できます。</p><span className="private-note">{mode==='demo'?'デモ中はAIへの送信はありません':'選択中プロジェクトのタスクと会話をCodexへ送信します'}</span></div>{data.messages.map(m=><React.Fragment key={m.id}><div className={`message ${m.role}`}>{m.role==='assistant'&&<span className="message-author"><Icon name="spark" size={12}/>{mode==='demo'?'Maruta Demo':'Codex'}</span>}<div>{m.body}</div></div>{data.proposals.filter(p=>p.message_id===m.id).map(proposalCard)}</React.Fragment>)}{[...data.proposals].reverse().filter(p=>!p.message_id).map(proposalCard)}{run?.projectId===data.projectId&&!run.scopeTaskId&&<div className="message assistant live"><span className="message-author"><span className="pulse"/> {progress||'考えています…'}</span>{partial&&<div>{partial}</div>}</div>}<div ref={messagesEnd}/></div><div className="composer-area">{selected?<div className="context-tag"><Icon name="folder" size={12}/><span>{selected.title}</span><button className="icon-btn" title="相談対象の選択を解除" aria-label="相談対象の選択を解除" onClick={()=>setSelectedId(null)}><Icon name="close" size={12}/></button></div>:<div className="context-label">{project?.name} 全体について相談</div>}{data.messages.length===0&&<div className="suggestions"><button disabled={busy} onClick={()=>send(selected?'このタスクを小さな作業に分けてください。':'やりたいことが多くて整理できません。何から考えればよいですか？')}><Icon name="spark" size={12}/>{selected?'小さな作業に分ける':'何から始める？'}</button><button disabled={busy} onClick={()=>send('「今週の振り返り」をタスクに追加してください。')}>＋ タスクを追加</button></div>}<form className="composer" onSubmit={e=>{e.preventDefault();send();}}><textarea aria-label="AIへの相談" value={composer} onChange={e=>setComposer(e.target.value)} placeholder="気になることを話してみる…" maxLength={8000} onKeyDown={e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();send();}}}/><div className="composer-bottom"><span>{busy?'相談を進めています…':'⌘ Enter で送信'}</span>{busy?<button type="button" className="send stop" title="相談を中断" aria-label="相談を中断" onClick={()=>run&&act(()=>api.cancel(run.id))}><Icon name="stop" size={14}/></button>:<button className="send" type="submit" title="相談を送信" aria-label="相談を送信" disabled={!composer.trim()}><Icon name="send" size={17}/></button>}</div></form><p className="composer-note">変更案は、反映するまでタスクに影響しません。</p></div></>}</aside>
 {notice&&<div role="status" className={`toast ${notice.type}`}><span>{notice.text}</span><button className="icon-btn" title="通知を閉じる" aria-label="通知を閉じる" onClick={()=>setNotice(null)}><Icon name="close" size={15}/></button></div>}
 {modal&&modal!=='lanes'&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!working)setModal(null);}}><section ref={modalEscapeRef} className="modal" role="dialog" aria-modal="true" aria-label={modal==='settings'?'設定':modal==='lane-task'?'タスクを追加':modal==='edit'?'タスクを編集':modal==='projects'?'プロジェクト管理':'プロジェクトを追加'}><div className="modal-title"><h2>{modal==='settings'?'Maruta TODOの設定':modal==='lane-task'?'タスクを追加':modal==='edit'?'タスクを編集':modal==='projects'?'プロジェクト管理':'プロジェクトを追加'}</h2><button className="icon-btn" aria-label="閉じる" disabled={working} onClick={()=>setModal(null)}><Icon name="close"/></button></div>
 {modal==='lane-task'&&<form onSubmit={e=>addTask(e,true)}>
  <p className="small muted">追加先レーン <strong>{addLane?.name??'レーンが見つかりません'}</strong></p>
  <label>タスク名<input autoFocus required value={laneDraft.title} maxLength={300} disabled={working} onChange={e=>setLaneDraft({...laneDraft,title:e.target.value})}/></label>
  {laneAddError&&<p className="check-result" role="alert">{laneAddError}</p>}
  <button type="submit" className="btn primary modal-submit" disabled={working||!addLane||!laneDraft.title.trim()}>{working?'追加中…':'追加する'}</button>
 </form>}
 {modal==='projects'&&<div className="project-management"><div className="project-management-list">{data.projects.map(p=><button key={p.id} className={`project ${p.id===data.projectId?'active':''}`} onClick={async()=>{if(readingRef.current&&!await readingRef.current.saveBeforeLeaving())return;if(taskDetailRef.current&&!await taskDetailRef.current.saveBeforeLeaving())return;await switchProject(p.id);setModal(null);}}><Icon name="folder" size={17}/><span>{p.name}</span>{p.id===data.projectId&&<small>選択中</small>}</button>)}</div><button className="btn small" onClick={()=>{setProjectName('');setModal('project');}}><Icon name="plus" size={15}/>プロジェクトを追加</button></div>}
 {modal==='project'&&<form onSubmit={async e=>{e.preventDefault();setWorking(true);try{const id=await api.addProject(projectName);await switchProject(id);setModal(null);}catch(error){showError(error);}finally{setWorking(false);}}}><label>プロジェクト名<input autoFocus value={projectName} maxLength={60} onChange={e=>setProjectName(e.target.value)} placeholder="例：新しいサービスの準備"/></label><button className="btn primary modal-submit" disabled={!projectName.trim()||working}>作成する</button></form>}{modal==='settings'&&<><p className="small muted">まずデモで試し、準備ができたらローカルのCodexに接続できます。</p><label>相談モード<select value={settings.mode} onChange={e=>setSettings({...settings,mode:e.target.value})}><option value="demo">デモ（固定ルール・AIへの送信なし）</option><option value="codex">Codex CLI（設定済みの認証を利用）</option></select></label><label>Codex CLI<div className="path-row"><code>{data.codexPath||'未検出'}</code><button className="btn small" disabled={busy||working} onClick={async()=>{await act(()=>api.chooseCodex());}}>選択</button></div></label><CodexModelField value={settings.model} onChange={model=>setSettings({...settings,model})} executable={data.codexPath}/><div className="settings-tools"><button className="btn small" disabled={busy||working} onClick={async()=>{setWorking(true);setCheck({text:'Codexとの接続を確認しています…'});try{const result=await api.checkCodex();setCheck({text:`${result.version} / ${result.message}`,ok:result.authenticated!==false});}catch(error){setCheck({text:error.message,ok:false});}finally{setWorking(false);}}}>接続を確認</button><button className="text-btn" disabled={busy||working} onClick={()=>act(()=>api.resetConversation(data.projectId),'次の相談から新しいCodexスレッドを使います。')}>AIの会話接続をリセット</button></div>{check&&<p className={`check-result ${check.ok?'ok':''}`}>{check.text}</p>}<div className="settings-note">Codexモードでは、このプロジェクトのタスク・メモと会話をモデルへ送信します。CLIはMacで動きますが、通常のモデル推論にはネットワーク接続が必要です。認証情報はCodexが管理します。</div><button className="btn small" type="button" disabled={working} onClick={()=>{setModal(null);setBackupOpen(true);}}>バックアップ設定・JSONインポート</button><p className="data-path">保存先：{data.dataPath}</p><button className="btn primary modal-submit" disabled={busy||working} onClick={async()=>{setWorking(true);try{await api.saveSettings(settings);await load(data.projectId);setModal(null);setNotice({type:'success',text:'設定を保存しました。'});}catch(error){showError(error);}finally{setWorking(false);}}}>設定を保存</button></>}</section></div>}
 {laterOpen&&<SlackLater visible={!slackOpen&&!slackDraft} Icon={Icon} onClose={()=>setLaterOpen(false)} onOpen={()=>setSlackOpen(true)} onTask={(item,consultFirst,sample)=>setSlackDraft({item,consultFirst,sample})}/>}
 {slackDraft&&<SlackTaskDraft {...slackDraft} projectId={data.projectId} projectName={project?.name} lanes={lanes} mode={mode} Icon={Icon} onClose={()=>setSlackDraft(null)} onAdded={id=>{setSlackDraft(null);setSecretary(null);setSelectedId(id);setOpenTaskId(id);setNotice({type:'success',text:slackDraft.sample?'Laterのサンプルからタスクを追加しました。':'Slack Laterからタスクを追加しました。'});load(data.projectId).catch(showError);}}/>}
 {slackOpen&&<SlackPanel Icon={Icon} onClose={()=>setSlackOpen(false)}/>}
 {openTaskId&&<TaskDetail ref={taskDetailRef} key={openTaskId} projectId={data.projectId} taskId={openTaskId} epics={epics} Icon={Icon} onClose={()=>setOpenTaskId(null)} onNavigate={openTask} onChanged={()=>load(dataRef.current?.projectId)}/>}
 {backupOpen&&<BackupPanel Icon={Icon} onClose={()=>setBackupOpen(false)} onImported={async id=>{setSecretary(null);setSelectedId(null);setOpenTaskId(null);setQuery('');setFilter('all');setEpicFilter(null);await load(id);}}/>}
 {modal==='lanes'&&<LaneManager data={data} working={working} onClose={()=>setModal(null)} onSave={saveLanes}/>}
 </div>;
}
createRoot(document.getElementById('root')).render(<App/>);

'use strict';
const {text,fields}=require('./validation.cjs');
const {DEFAULT_LANES,normalizeLanes}=require('./lanes.cjs');
const MAX_BYTES=20*1024*1024,MAX_TASKS=10000;
function object(v,label){if(!v||typeof v!=='object'||Array.isArray(v))throw new Error(`${label}の形式が不正です。`);return v;}
function key(v,label){return text(v,label,200);}
function timestamp(v){if(v==null)return null;if(typeof v!=='string'||!Number.isFinite(Date.parse(v)))throw new Error('作成日時・更新日時の形式が不正です。');return new Date(v).toISOString();}
function prepareImport(value){
 object(value,'JSON');
 let entries;
 if(value.format==='maruta-todo-backup'){
  if(value.version!==1||!Array.isArray(value.projects)||!value.projects.length||value.projects.length>100)throw new Error('対応していないバックアップ形式です。');
  entries=value.projects;
 }else if(value.project&&Array.isArray(value.tasks))entries=[value];
 else throw new Error('Maruta TODOから書き出したJSONを選択してください。');
 let total=0;
 const projects=entries.map(entry=>{
  object(entry,'プロジェクト');const project=object(entry.project,'プロジェクト');
  const name=text(project.name,'プロジェクト名',60);
  if(!Array.isArray(entry.tasks)||(total+=entry.tasks.length)>MAX_TASKS)throw new Error('インポートは合計10,000タスクまでです。');
  const sourceLanes=entry.lanes??DEFAULT_LANES;
  if(!Array.isArray(sourceLanes))throw new Error('レーンの形式が不正です。');
  const lanes=sourceLanes.map((row,i)=>{object(row,'レーン');return {id:key(row.id,'レーンID'),name:row.name,color:row.color,is_done:row.is_done,position:i};});
  normalizeLanes(lanes,lanes);
  const statuses=lanes.map(l=>l.id),fallback=lanes.find(l=>!l.is_done).id;
  const seen=new Map();
  const tasks=entry.tasks.map(raw=>{
   object(raw,'タスク');const id=key(raw.id,'タスクID');if(seen.has(id))throw new Error('タスクIDが重複しています。');
   const parentId=raw.parent_id==null?null:key(raw.parent_id,'親タスクID');
   const data=fields({title:raw.title,epic:raw.epic??'',notes:raw.notes??'',dueDate:raw.due_date??null,estimateMinutes:raw.estimate_minutes??null,priority:raw.priority??'normal',...(!parentId?{status:raw.status??fallback}:{})},{statusIds:statuses});
   if(parentId){
    if(raw.subtask_done!=null&&raw.subtask_done!==0&&raw.subtask_done!==1)throw new Error('サブタスクの完了状態が不正です。');
    data.subtask_done=raw.subtask_done??0;
   }
   if(raw.deleted!=null&&raw.deleted!==0&&raw.deleted!==1)throw new Error('アーカイブ状態が不正です。');
   const task={id,parentId,data,deleted:raw.deleted??0,createdAt:timestamp(raw.created_at),updatedAt:timestamp(raw.updated_at)};seen.set(id,task);return task;
  });
  // Validate and topologically order without recursive traversal or quadratic scans.
  const children=new Map(),ordered=[],queue=[];
  for(const task of tasks){if(!task.parentId)queue.push(task);else {const parent=seen.get(task.parentId);if(!parent)throw new Error('親タスクが見つかりません。');if(parent.deleted&&!task.deleted)throw new Error('アーカイブ済みの親に未アーカイブの子タスクがあります。');if(!children.has(task.parentId))children.set(task.parentId,[]);children.get(task.parentId).push(task);}}
  for(let i=0;i<queue.length;i++){const task=queue[i];ordered.push(task);queue.push(...(children.get(task.id)??[]));}
  if(ordered.length!==tasks.length)throw new Error('サブタスクの親子関係が循環しています。');
  return {name,color:typeof project.color==='string'&&/^#[a-f0-9]{6}$/i.test(project.color)?project.color:'#46735f',lanes,tasks,ordered};
 });
 return {projects,summary:{projects:projects.length,tasks:total,archived:projects.reduce((n,p)=>n+p.tasks.filter(t=>t.deleted).length,0),names:projects.map(p=>p.name)}};
}
module.exports={prepareImport,MAX_BYTES};

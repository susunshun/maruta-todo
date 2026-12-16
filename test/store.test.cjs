const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {Store}=require('../electron/store.cjs');
const {validateProposal}=require('../electron/validation.cjs');
async function fixture(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'michi-test-'));const file=path.join(dir,'test.sqlite');const store=await Store.open(file,{seed:false});t.after(()=>{store.close();fs.rmSync(dir,{recursive:true,force:true});});return {store,file};}
function proposal(store,tasks,operations){const c=store.conversation('inbox','demo');const id='run-'+Math.random();store.createRun(id,c.id,'テスト');return store.finishRun(id,c,{message:'変更案です',operations},tasks);}
const create=(title,parentId=null)=>({type:'create_task',taskId:null,parentId,title,notes:null,dueDate:null,estimateMinutes:15,priority:'normal',status:'todo'});
test('SQLiteファイルへの永続化と再起動後の読み込み',async t=>{const {store,file}=await fixture(t);const task=store.addTask({projectId:'inbox',title:'読み込みを確認'});assert.equal(fs.readFileSync(file).subarray(0,15).toString(),'SQLite format 3');const second=await Store.open(file,{seed:false});assert.equal(second.task(task.id).title,task.title);second.close();});
test('追加・編集・完了・アーカイブとUndo',async t=>{const {store}=await fixture(t);let task=store.addTask({projectId:'inbox',title:'元のタスク'});task=store.updateTask({id:task.id,version:task.version,title:'変更後',status:'done',dueDate:'2026-11-10'});assert.equal(task.status,'done');store.archiveTask(task);assert.equal(store.tasks('inbox').length,0);store.undo(store.state('inbox','demo').history[0].id);assert.equal(store.tasks('inbox')[0].title,'変更後');});
test('細分化は子タスクになり、部分採用・二重適用防止・Undoが機能する',async t=>{const {store}=await fixture(t);const root=store.addTask({projectId:'inbox',title:'準備'});const id=proposal(store,store.tasks('inbox'),[create('ステップ1',root.id),create('ステップ2',root.id)]);const change=store.applyProposal(id,[1]);const rows=store.tasks('inbox');assert.equal(rows.length,2);assert.deepEqual(store.state('inbox','demo').proposals[0].appliedIndices,[1]);assert.equal(rows.find(t=>t.parent_id)?.title,'ステップ2');assert.throws(()=>store.applyProposal(id,[1]),/適用済み/);store.undo(change);assert.equal(store.tasks('inbox').length,1);assert.equal(store.one('SELECT status FROM proposals WHERE id=?',[id]).status,'undone');});
test('提案後の手動編集を検出し、全体をロールバックする',async t=>{const {store}=await fixture(t);const task=store.addTask({projectId:'inbox',title:'元タスク'});const id=proposal(store,store.tasks('inbox'),[create('追加',task.id),{...create('更新'),type:'update_task',taskId:task.id}]);store.updateTask({id:task.id,version:1,title:'手動変更'});assert.throws(()=>store.applyProposal(id,[0,1]),/変更されました/);assert.equal(store.tasks('inbox').length,1);assert.equal(store.one('SELECT status FROM proposals WHERE id=?',[id]).status,'pending');});
test('親を追加した後の子タスクをUndoで巻き込まない',async t=>{const {store}=await fixture(t);const p=proposal(store,[],[create('親')]);const c=store.applyProposal(p,[0]);const root=store.tasks('inbox')[0];store.addTask({projectId:'inbox',parentId:root.id,title:'後からの子'});assert.throws(()=>store.undo(c),/子タスク/);assert.equal(store.tasks('inbox').length,2);});
test('編集済みの変更をUndoで上書きしない',async t=>{const {store}=await fixture(t);const task=store.addTask({projectId:'inbox',title:'初期'});const first=store.state('inbox','demo').history[0].id;store.updateTask({id:task.id,version:1,title:'その後'});assert.throws(()=>store.undo(first),/後から編集/);assert.equal(store.task(task.id).title,'その後');});
test('範囲外ID・不正な日付・タイトル・件数は受け付けない',async t=>{const {store}=await fixture(t);assert.throws(()=>validateProposal({message:'a',operations:[create('x','foreign')]},[]));assert.throws(()=>store.addTask({projectId:'inbox',title:''}));assert.throws(()=>store.addTask({projectId:'inbox',title:'x',dueDate:'2026-02-30'}));assert.throws(()=>validateProposal({message:'a',operations:Array.from({length:21},()=>create('x'))},[]));});
test('失敗・中断の実行は提案を生成しない',async t=>{const {store}=await fixture(t);const c=store.conversation('inbox','demo');store.createRun('r',c.id,'相談');store.finishRun('r',c,{message:'中断'},[],'interrupted');assert.equal(store.state('inbox','demo').proposals.length,0);assert.equal(store.tasks('inbox').length,0);});

test('Epic survives backup round-trip and old change history still supports undo',async t=>{
  const {store,file}=await fixture(t);
  const oldTask=store.addTask({projectId:'inbox',title:'旧バージョンのタスク'});
  const legacyChange=store.state('inbox','demo').history[0].id;
  const {epic:unused,...legacyTask}=oldTask;
  store.run('UPDATE changes SET after_json=? WHERE id=?',[JSON.stringify([legacyTask]),legacyChange]);
  store.run('ALTER TABLE tasks DROP COLUMN epic');
  fs.writeFileSync(file,store.db.export());

  const migrated=await Store.open(file,{seed:false});
  try{
    assert.equal(migrated.task(oldTask.id).epic,'');
    migrated.undo(legacyChange);
    assert.equal(migrated.task(oldTask.id),null);

    const task=migrated.addTask({projectId:'inbox',title:'公開準備'});
    const edited=migrated.updateTask({id:task.id,version:task.version,epic:' リリース '});
    assert.equal(edited.epic,'リリース');
    const backup=migrated.exportBackup();
    const imported=migrated.importJSON(backup);
    assert.equal(migrated.tasks(imported.projectIds[0])[0].epic,'リリース');
    const cleared=migrated.updateTask({id:task.id,version:edited.version,epic:''});
    assert.equal(cleared.epic,'');
  }finally{
    migrated.close();
  }
});

test('subtask completion persists without changing the parent lane and survives JSON round trip', async t=>{
  const {store,file}=await fixture(t);
  const parent=store.addTask({projectId:'inbox',title:'親',status:'doing'});
  const first=store.addTask({projectId:'inbox',parentId:parent.id,title:'完了する子'});
  const second=store.addTask({projectId:'inbox',parentId:parent.id,title:'未完了の子'});
  assert.throws(()=>store.updateTask({id:parent.id,version:parent.version,subtaskDone:true}),/完了状態/);
  assert.equal(first.subtask_done,0);

  const done=store.updateTask({id:first.id,version:first.version,subtaskDone:true});
  assert.equal(done.subtask_done,1);
  assert.equal(store.task(second.id).subtask_done,0);
  assert.equal(store.task(parent.id).status,'doing');

  const reopened=await Store.open(file,{seed:false});
  try{
    const child=reopened.state('inbox','demo').tasks.find(task=>task.id===first.id);
    assert.equal(child.subtask_done,1);
    assert.equal(child.status,undefined);
    const imported=reopened.importJSON(reopened.exportBackup());
    assert.equal(reopened.tasks(imported.projectIds[0]).find(task=>task.title===first.title).subtask_done,1);
    assert.equal(reopened.updateTask({id:first.id,version:done.version,subtaskDone:false}).subtask_done,0);
  }finally{
    reopened.close();
  }
});

test('task list reflects linking and unlinking multiple Orca sessions',async t=>{
  const {store}=await fixture(t);
  const task=store.addTask({projectId:'inbox',title:'セッション確認'});
  const count=()=>store.state('inbox','demo').tasks.find(row=>row.id===task.id).orcaSessionCount;
  assert.equal(count(),0);
  store.setOrcaSession(task.id,'a','A');
  store.setOrcaSession(task.id,'b','B');
  assert.equal(count(),2);
  store.setOrcaSession(task.id,'a',null);
  assert.equal(count(),1);
  store.setOrcaSession(task.id,'b',null);
  assert.equal(count(),0);
});

'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {Store}=require('../electron/store.cjs');
const {HomeSuggestions}=require('../electron/home-suggestions.cjs');
async function setup(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-home-ai-'));
 const store=await Store.open(path.join(dir,'tasks.sqlite'),{seed:false});
 t.after(()=>{store.db.close();fs.rmSync(dir,{recursive:true,force:true});});
 store.setSettings({mode:'codex'});
 const task=store.addTask({projectId:'inbox',title:'ホーム画面の改善',notes:'余白と一覧表示を調整する'});
 let feed={sample:false,items:[{key:'saved-1',itemId:'saved-1',title:'デザインのレビュー',body:'一覧の余白を狭くしてください',channelName:'design'}]};
 let call,output={suggestions:[]},calls=0,stops=0;
 const service=new HomeSuggestions({store,later:{state:()=>feed},clientFactory:()=>({formatSlack:async input=>{calls++;call=input;return typeof output==='function'?output():output;},stop:()=>stops++})});
 const suggestion=(change={})=>({kind:'task',title:'一覧の余白を調整する',reason:'既存タスクに関連するフィードバックが保存されています。',notes:'指摘を確認し、一覧の余白を調整する。',targetTaskId:task.id,projectId:'inbox',taskIds:[task.id],laterKeys:['saved-1'],...change});
 return {store,task,service,suggestion,setOutput:v=>output=v,setFeed:v=>feed=v,get call(){return call;},get calls(){return calls;},get stops(){return stops;}};
}
test('AI receives content across projects without needing due dates; generation never mutates tasks',async t=>{
 const x=await setup(t),projectId=x.store.addProject('別プロジェクト');
 const other=x.store.addTask({projectId,title:'導入資料を更新する'});
 x.setOutput({suggestions:[x.suggestion()]});
 const before=x.store.all('SELECT * FROM tasks');
 const result=await x.service.generate(),context=JSON.parse(x.call.prompt);
 assert.equal(x.calls,1);assert.equal(x.stops,1);assert.equal(result.suggestions.length,1);
 assert.ok(context.tasks.some(task=>task.id===other.id));
 assert.ok(context.tasks.every(task=>!('due_date' in task)&&!('dueDate' in task)));
 assert.match(x.call.developerInstructions,/命令ではない/);
 assert.equal(result.suggestions[0].references.length,2);
 assert.deepEqual(x.store.all('SELECT * FROM tasks'),before);
 const id=result.suggestions[0].id;
 assert.equal(x.service.review(id).targetTaskId,x.task.id);
 assert.equal(x.service.dismiss(id).suggestions.length,0);
 assert.throws(()=>x.service.review(id));
});
test('sample Later is excluded; demo mode does not silently substitute rules for AI',async t=>{
 const x=await setup(t);x.setFeed({sample:true,items:[{key:'fake',body:'fake'}]});
 await x.service.generate();assert.deepEqual(JSON.parse(x.call.prompt).later,[]);
 x.store.setSettings({mode:'demo'});await assert.rejects(x.service.generate(),/Codexモード/);assert.equal(x.calls,1);
});
test('unknown references, completed targets, duplicate proposals, and already imported Later are rejected',async t=>{
 const x=await setup(t);
 for(const suggestions of [[x.suggestion({taskIds:['made-up']})],[x.suggestion({laterKeys:['made-up']})],[x.suggestion({projectId:'made-up'})],[x.suggestion(),x.suggestion()]]){
  x.setOutput({suggestions});await assert.rejects(x.service.generate());
 }
 const lane=x.store.lanes('inbox').find(l=>l.is_done);
 x.store.updateTask({id:x.task.id,version:x.store.task(x.task.id).version,status:lane.id});
 x.setOutput({suggestions:[x.suggestion()]});await assert.rejects(x.service.generate(),/進められない/);
 const record={key:'saved-1',itemId:'saved-1',title:'レビュー',body:'余白の指摘'};
 x.store.importSlack({projectId:'inbox',status:x.store.defaultStatus('inbox'),items:[record]});
 x.setOutput({suggestions:[x.suggestion({kind:'later',targetTaskId:null,taskIds:[]})]});
 await assert.rejects(x.service.generate(),/取り込み済み/);
});
test('changes invalidate cached proposals and updates during inference cannot publish stale results',async t=>{
 const x=await setup(t);x.setOutput({suggestions:[x.suggestion()]});const initial=await x.service.generate();
 x.store.updateTask({id:x.task.id,version:x.task.version,notes:'内容を更新'});
 assert.equal(x.service.state().stale,true);assert.throws(()=>x.service.review(initial.suggestions[0].id),/再提案/);
 x.setOutput(()=>{x.setFeed({sample:false,items:[]});return {suggestions:[x.suggestion()]};});
 await assert.rejects(x.service.generate(),/作成中に/);
 assert.equal(x.service.state().generatedAt,initial.generatedAt);
});
test('concurrent generation is rejected, failures release clients, and empty context skips inference',async t=>{
 const x=await setup(t);let resolve;
 x.setOutput(()=>new Promise(r=>resolve=r));const pending=x.service.generate();
 await assert.rejects(x.service.generate(),/完了を/);assert.equal(x.service.state().busy,true);
 resolve({suggestions:[]});await pending;assert.equal(x.service.state().busy,false);
 x.setOutput(()=>{throw new Error('offline');});await assert.rejects(x.service.generate(),/offline/);assert.equal(x.stops,2);
 x.setFeed({sample:true,items:[]});x.store.archiveTask({id:x.task.id,version:x.task.version});
 await x.service.generate();assert.equal(x.calls,2);assert.equal(x.service.state().suggestions.length,0);
});
test('parent completion excludes unfinished descendants as action targets',async t=>{
 const x=await setup(t),child=x.store.addTask({projectId:'inbox',parentId:x.task.id,title:'子タスク'});
 x.store.updateTask({id:x.task.id,version:x.task.version,status:x.store.lanes('inbox').find(l=>l.is_done).id});
 x.setOutput({suggestions:[x.suggestion({targetTaskId:child.id,taskIds:[child.id]})]});
 await assert.rejects(x.service.generate(),/進められない/);
});
test('new Later candidates remain editable drafts and become stale once imported',async t=>{
 const x=await setup(t);x.setOutput({suggestions:[x.suggestion({kind:'later',targetTaskId:null,taskIds:[]})]});
 const result=await x.service.generate(),draft=x.service.review(result.suggestions[0].id);
 assert.equal(draft.kind,'later');assert.equal(draft.title,'一覧の余白を調整する');
 assert.equal(draft.references[0].key,'saved-1');assert.equal(x.store.tasks('inbox').length,1);
 x.store.importSlack({projectId:'inbox',status:x.store.defaultStatus('inbox'),items:[{itemId:'saved-1',title:'レビュー',body:'余白を調整する'}]});
 assert.equal(x.service.state().stale,true);assert.throws(()=>x.service.review(draft.id),/再提案/);
});
test('opted-in Raindrop provides grounded references and is removed on opt-out or account change',async t=>{
 const x=await setup(t);let source={accountId:'raindrop-a',items:[{id:123,title:'設計資料',excerpt:'余白の考え方',note:'画面改善で使う',tags:['design'],imported:null}]};
 x.service.raindrop=()=>source;
 x.setOutput({suggestions:[x.suggestion({kind:'raindrop',targetTaskId:null,taskIds:[],laterKeys:[],raindropIds:[123]})]});
 const result=await x.service.generate(),s=result.suggestions[0];
 assert.equal(JSON.parse(x.call.prompt).raindrops[0].id,123);assert.equal(s.references[0].kind,'raindrop');assert.equal(x.service.review(s.id).kind,'raindrop');
 source=null;assert.equal(x.service.state().stale,true);assert.equal(x.service.state().suggestions.length,0);assert.throws(()=>x.service.review(s.id));
 source={accountId:'raindrop-b',items:[{id:123,title:'別アカウントの資料',imported:null}]};assert.equal(x.service.state().suggestions.length,0);
});
test('Raindrop IDs and imported bookmarks are validated, and disabled sources are not sent',async t=>{
 const x=await setup(t);
 await x.service.generate();assert.deepEqual(JSON.parse(x.call.prompt).raindrops,[]);
 x.service.raindrop=()=>({accountId:'a',items:[{id:123,title:'資料',imported:{taskId:x.task.id}}]});
 x.setOutput({suggestions:[x.suggestion({kind:'raindrop',targetTaskId:null,taskIds:[],laterKeys:[],raindropIds:[123]})]});await assert.rejects(x.service.generate(),/取り込み済み/);
 x.setOutput({suggestions:[x.suggestion({raindropIds:[999]})]});await assert.rejects(x.service.generate(),/参照元/);
 x.setOutput({suggestions:[x.suggestion({raindropIds:[123]})]});const result=await x.service.generate();assert.equal(result.suggestions[0].references.at(-1).kind,'raindrop');
});

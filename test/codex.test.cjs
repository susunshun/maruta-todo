const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {CodexClient}=require('../electron/codex.cjs');
const {Store}=require('../electron/store.cjs');
const {ChatService}=require('../electron/chat.cjs');
const fs=require('node:fs'),os=require('node:os');
function client(t){const c=new CodexClient({env:process.env,executable:process.execPath,cwd:__dirname,argsPrefix:[path.join(__dirname,'fake-codex.cjs')]});t.after(()=>c.stop());return c;}
test('JSON-RPC初期化・認証確認・ストリーム・会話再開',async t=>{const c=client(t);const check=await c.check();assert.equal(check.authenticated,true);let id;const events=[];const options={onThread:thread=>{id=thread;},onEvent:e=>events.push(e),prompt:'hello'};assert.equal((await c.run(options)).message,'接続できました');assert.equal(id,'thread-test');assert(events.some(e=>e.type==='partial'));c.stop();assert.equal((await c.run({...options,threadId:id})).operations.length,0);});
test('失敗したturnを成功した結果として返さない',async t=>{const c=client(t);await assert.rejects(c.run({prompt:'fail',onThread:()=>{},onEvent:()=>{}}),/失敗/);});
test('実行中の相談を中断できる',async t=>{const c=client(t),controller=new AbortController();const run=c.run({prompt:'hang',onThread:()=>{},onEvent:()=>{},signal:controller.signal});setTimeout(()=>controller.abort(),150);await assert.rejects(run,/中断/);});
test('チャットの提案は明示的に適用するまでタスクを書き換えない',async t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'michi-chat-'));const store=await Store.open(path.join(dir,'test.sqlite'));let resolve;const done=new Promise(r=>resolve=r);const chat=new ChatService(store,dir,e=>{if(e.type==='idle')resolve();});t.after(()=>{chat.stop();store.close();fs.rmSync(dir,{recursive:true,force:true});});const root=store.tasks('inbox')[0],count=store.tasks('inbox').length;chat.start({projectId:'inbox',taskId:root.id,text:'小さく分けて'});assert.throws(()=>chat.start({projectId:'inbox',text:'同時送信'}),/実行中/);await done;assert.equal(store.tasks('inbox').length,count);const p=store.state('inbox','demo').proposals[0];store.applyProposal(p.id,[0,1,2]);assert.equal(store.tasks('inbox').length,count+3);});

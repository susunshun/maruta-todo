'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Store}=require('../electron/store.cjs');
const {ReadingList}=require('../electron/reading-list.cjs');
const {ArticleSummaries}=require('../electron/article-summaries.cjs');
const secure={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(Buffer.from(s).toString('base64')),decryptString:b=>Buffer.from(b.toString(),'base64').toString()};
const body='社内の架空の作業手順です。依頼内容を確認し、担当者と対象範囲を決めてから、作業結果を記録してください。';
async function fixture(t){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-reading-'));const store=await Store.open(path.join(directory,'tasks.sqlite'),{seed:false});store.setSettings({mode:'codex'});
 const list=new ReadingList(directory,{safeStorage:secure,store});let calls=0,reads=0,prompts=[];
 const summaries=new ArticleSummaries({workspace:list,store,directory,safeStorage:secure,filename:'reading-summaries.enc',readArticle:async()=>{reads++;return {text:body.repeat(8),partial:false};},clientFactory:()=>({formatSlack:async input=>{calls++;const value=JSON.parse(input.prompt);prompts.push(value);return {summaries:value.articles.map(a=>({id:a.id,summary:'依頼内容と担当者を確認し、作業結果を記録します。'}))};},stop:()=>{}})});
 t.after(()=>{summaries.cancel();store.db.close();fs.rmSync(directory,{recursive:true,force:true});});
 return {directory,store,list,summaries,get calls(){return calls;},get reads(){return reads;},get prompts(){return prompts;}};
}
test('URL-only and pasted-body entries persist independently from Raindrop and are encrypted',async t=>{
 const x=await fixture(t);assert.equal(x.list.state().autoSummaryEnabled,false);
 const first=x.list.save({url:'https://intranet.example.com/docs/123'}),second=x.list.save({title:'社内手順',body,tags:['手順','社内','手順']});
 assert.equal(first.title,'intranet.example.com');assert.equal(first.body,'');assert.deepEqual(second.tags,['手順','社内']);assert.equal(x.calls,0);assert.equal(x.reads,0);
 assert(!fs.readFileSync(x.list.file).includes(body));assert.equal(fs.statSync(x.list.file).mode&0o777,0o600);
 const reopened=new ReadingList(x.directory,{safeStorage:secure,store:x.store});assert.equal(reopened.detail(second.id).body,body);assert.equal(reopened.state().items.length,2);assert(!fs.existsSync(path.join(x.directory,'raindrop-summaries.enc')));
});
test('reading state, tags, search, archive and restore work without losing pasted content',async t=>{
 const x=await fixture(t),one=x.list.save({title:'導入手順',body,tags:['手順']}),two=x.list.save({title:'議事録',body:'予定を共有します。',tags:['会議']});
 x.list.mark({id:one.id,version:one.version,status:'reading'});assert.equal(x.list.state().counts.reading,1);
 assert.deepEqual(x.list.list({status:'reading',tag:'手順',search:'担当者'}).items.map(i=>i.id),[one.id]);assert(!('body' in x.list.state().items[0]));
 const current=x.list.detail(one.id);x.list.mark({id:one.id,version:current.version,archived:true});assert.equal(x.list.state().items.length,0);
 assert.equal(x.list.list({status:'archived'}).items[0].id,one.id);assert.equal(x.list.detail(one.id).body,body);
 x.list.mark({id:one.id,version:x.list.detail(one.id).version,archived:false});assert.equal(x.list.list({status:'all'}).items.length,2);assert.equal(x.list.detail(two.id).status,'unread');
});
test('validation and stale versions cannot overwrite entries; corrupt encrypted files are never replaced',async t=>{
 const x=await fixture(t);
 for(const input of [{title:'空'}, {url:'javascript:alert(1)'}, {url:'https://user:secret@example.com/'}, {body,tags:Array(21).fill('a')}, {body,status:'missing'}])assert.throws(()=>x.list.save(input));
 const item=x.list.save({body});x.list.save({...item,body:body+'追記'});assert.throws(()=>x.list.save({...item,body:'古い変更'}),/更新/);assert.equal(x.list.detail(item.id).body,body+'追記');
 fs.writeFileSync(x.list.file,'damaged encrypted file');const locked=new ReadingList(x.directory,{safeStorage:secure,store:x.store});assert(locked.state().error);assert.throws(()=>locked.save({body}),/読み取れません/);assert.equal(fs.readFileSync(x.list.file,'utf8'),'damaged encrypted file');
});
test('pasted internal text is summarized without any URL fetch, using a separate encrypted summary cache',async t=>{
 const x=await fixture(t),item=x.list.save({title:'社内文書',url:'http://10.0.0.1/confidential',body});
 x.summaries.generate([item.id]);await x.summaries.worker;
 const summary=x.summaries.state().items[0];assert.equal(summary.status,'ready');assert.equal(summary.basis,'provided');assert.equal(x.reads,0);assert.equal(x.calls,1);assert.equal(x.prompts[0].articles[0].text,body);assert.equal(x.prompts[0].articles[0].source,'provided');
 assert(fs.existsSync(path.join(x.directory,'reading-summaries.enc')));assert(!fs.existsSync(path.join(x.directory,'raindrop-summaries.enc')));
 const restored=new ArticleSummaries({...x.summaries,workspace:x.list,store:x.store,directory:x.directory,safeStorage:secure,filename:'reading-summaries.enc',clientFactory:()=>assert.fail('Cached summary was regenerated')});assert.equal(restored.state().items[0].basis,'provided');
});
test('status changes reuse summaries, while body edits beyond the preview invalidate them',async t=>{
 const x=await fixture(t),item=x.list.save({title:'長い文書',body:body.repeat(120)});
 x.summaries.generate([item.id]);await x.summaries.worker;const before=x.summaries.state().items[0].summary;
 x.list.mark({id:item.id,version:item.version,status:'read'});assert.equal(x.summaries.state().items[0].status,'ready');assert.equal(x.summaries.state().items[0].summary,before);
 const latest=x.list.detail(item.id);x.list.save({...latest,body:latest.body+'末尾の変更'});assert.equal(x.summaries.state().items[0].status,'idle');
});
test('automatic summarization is opt-in, mode-aware and excludes archives; errors do not trigger retries',async t=>{
 const x=await fixture(t),item=x.list.save({body});x.summaries.generateTop();assert.equal(x.calls,0);
 x.list.setAutoSummary(true);x.summaries.generateTop();await x.summaries.worker;assert.equal(x.calls,1);x.summaries.generateTop();assert.equal(x.calls,1);
 const archived=x.list.save({body:body+'アーカイブ用'});x.list.mark({id:archived.id,version:archived.version,archived:true});x.list.list({status:'archived'});x.summaries.generateTop();assert.equal(x.calls,1);assert.throws(()=>x.summaries.generate([archived.id]),/アーカイブ/);
 x.store.setSettings({mode:'demo'});x.list.list({status:'unread'});x.list.save({body:body+'新しい文書'});x.summaries.generateTop();assert.equal(x.calls,1);
 assert.equal(new ReadingList(x.directory,{safeStorage:secure,store:x.store}).autoSummary,true);
});
test('URL-only entries use the existing public reader; pasted text is explicitly partial above 20000 characters',async t=>{
 const x=await fixture(t),url=x.list.save({url:'https://example.com/doc'}),pasted=x.list.save({title:'長文',body:body.repeat(500)});
 x.summaries.generate([url.id,pasted.id]);await x.summaries.worker;assert.equal(x.reads,1);
 assert.equal(x.prompts[0].articles.find(a=>a.id===pasted.id).text.length,20000);assert.equal(x.summaries.state().items.find(a=>a.id===pasted.id).partial,true);
});
test('task imports retain the reference, deduplicate across projects and support undo',async t=>{
 const x=await fixture(t),item=x.list.save({title:'手順書',body,url:'https://intranet.example.com/runbook'}),projectId=x.store.addProject('別の作業');
 const one=x.list.importTask({id:item.id,projectId:'inbox',notes:''}),two=x.list.importTask({id:item.id,projectId});assert(one.added);assert(!two.added);assert.equal(one.taskId,two.taskId);assert.equal(two.projectId,'inbox');
 assert.match(x.store.task(one.taskId).notes,/Reading List #1/);assert.match(x.store.task(one.taskId).notes,/intranet.example.com/);assert(!x.store.task(one.taskId).notes.includes(body));
 x.store.undo(x.store.all('SELECT id FROM changes ORDER BY rowid DESC')[0].id);assert.equal(x.list.detail(item.id).imported,null);assert.equal(x.store.tasks('inbox').length,0);assert(x.list.importTask({id:item.id,projectId:'inbox'}).added);
});
test('registration queues a summary even with auto-summary off and the new entry hidden by filters',async t=>{
 const x=await fixture(t);x.list.list({status:'read',tag:'別のタグ',search:'一致しない'});
 const item=x.list.saveAndSummarize({body},x.summaries);
 assert.equal(x.list.state().autoSummaryEnabled,false);assert.equal(x.list.state().items.length,0);
 await x.summaries.worker;
 assert.equal(x.calls,1);assert.equal(x.reads,0);assert.equal(x.summaries.state().items.find(s=>s.id===item.id).status,'ready');
 x.list.saveAndSummarize({...item,body:body+'追記'},x.summaries);
 assert.equal(x.calls,1);assert.equal(x.summaries.state().items.find(s=>s.id===item.id).status,'idle');
});
test('registration in demo mode stores content without starting inference',async t=>{
 const x=await fixture(t);x.store.setSettings({mode:'demo'});
 const item=x.list.saveAndSummarize({body},x.summaries);
 assert.equal(x.calls,0);assert.equal(x.list.detail(item.id).body,body);assert(!x.summaries.worker);
});
test('a failed automatic summary preserves registration and can be retried',async t=>{
 const x=await fixture(t);x.summaries.clientFactory=()=>({formatSlack:async()=>{throw new Error('一時的な失敗');},stop(){}});
 const item=x.list.saveAndSummarize({body},x.summaries);await x.summaries.worker;
 assert.equal(x.list.detail(item.id).body,body);assert.equal(x.summaries.state().items[0].status,'error');
 x.summaries.clientFactory=()=>({formatSlack:async()=>({summaries:[{id:item.id,summary:'再試行した要約です。'}]}),stop(){}});
 x.summaries.generate([item.id]);await x.summaries.worker;assert.equal(x.summaries.state().items[0].status,'ready');
});

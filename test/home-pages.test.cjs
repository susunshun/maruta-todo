'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {HomePages}=require('../electron/home-pages.cjs');
const skill={name:'internal-news',path:'/fixture/SKILL.md',pluginId:null};
function setup(data={}){
 const calls=[];
 const store={settings:()=>data,setSettings:patch=>Object.assign(data,patch)};
 const client={listSkills:async()=>[skill],runStructuredTurn:async request=>{
  calls.push(request);return {status:'ok',items:[{field0:'申請',field1:'金曜日までに申請してください。',field2:'金曜日'}]};
 },stop(){}};
 return {pages:new HomePages(store,()=>client),client,calls};
}
test('skill list uses selected skill, specified columns, AI summary and custom instructions',async()=>{
 const {pages,calls,client}=setup();
 const [page]=await pages.save({skill,format:'期限',instruction:'今週のみ'});
 const result=await pages.check(page.id);
 assert.deepEqual(result.items,[{title:'申請',sourceUrl:null,summary:'金曜日までに申請してください。',details:[{label:'期限',value:'金曜日'}]}]);
 assert.deepEqual(calls[0].skill,skill);assert.equal(JSON.parse(calls[0].prompt).instruction,'今週のみ');
 await pages.check(page.id);assert.equal(calls.length,1);
 client.runStructuredTurn=async()=>({status:'unavailable',items:[]});
 const failed=await pages.check(page.id,true);assert.ok(failed.error);assert.deepEqual(failed.items,result.items);
 client.runStructuredTurn=async()=>({status:'ok',items:[]});assert.deepEqual((await pages.check(page.id,true)).items,[]);
});
test('legacy registration awaits a selected skill and survives until edited',async()=>{
 const old={id:'old',name:'Portal',url:'https://portal.example.org',instruction:'今週',revision:'r1'};
 const {pages,calls}=setup({homePages:[old]});
 assert.deepEqual(pages.pages(),[old]);assert.ok((await pages.check(old.id)).error);assert.equal(calls.length,0);
 await assert.rejects(pages.save({...old,skill:{path:'/not-registered'}}));
 const [updated]=await pages.save({...old,skill});assert.equal(updated.id,old.id);assert.equal(updated.format,'タイトル\nAI要約');
 assert.deepEqual(pages.remove(old.id),[]);
});

test('diagnostic log records the failure stage and reported category with returned content, survives restart',async t=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-skills-log-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const {pages:existing,client}=setup();
 const store=existing.store;
 const make=()=>new HomePages(store,()=>client,{version:'test',logDir:dir});
 const pages=make(),[page]=await pages.save({skill,instruction:'private-instruction'});
 client.runStructuredTurn=async()=>{
  client.trace('codex.tool.command.complete',{exitCode:17,reason:'permission'});
  return {status:'unavailable',failureKind:'authentication',items:[],private:'confidential-content'};
 };
 await pages.check(page.id);
 const log=make().diagnosticLog(page.id);
 assert.match(log,/internal-news/);assert.match(log,/skill.discovery/);
 assert.match(log,/"exitCode":17/);assert.match(log,/reported-unavailable.authentication/);
 assert.match(log,/取得結果（Codex応答）/);assert.match(log,/confidential-content/);
 assert.doesNotMatch(log,/private-instruction|SKILL\.md/);
 client.runStructuredTurn=async()=>({status:'ok',items:null});
 await pages.check(page.id,true);assert.match(pages.diagnosticLog(page.id),/"itemsArray":false/);
 client.runStructuredTurn=async()=>({status:'ok',items:[{field0:'提出期限',field1:'金曜までに提出'}]});
 await pages.check(page.id,true);assert.match(make().diagnosticLog(page.id),/金曜までに提出/);
 client.runStructuredTurn=async()=>{throw Object.assign(Error('invalid JSON'),{skillResponseText:'broken-json-fixture'});};
 await pages.check(page.id,true);assert.match(make().diagnosticLog(page.id),/broken-json-fixture/);
 pages.remove(page.id);assert.equal(fs.readdirSync(dir).length,0);
});

test('an unresolved tool permission error cannot replace earlier entries with an empty success',async()=>{
 const {pages,client}=setup(),[page]=await pages.save({skill,format:'期限'});
 const previous=await pages.check(page.id);
 client.lastPermissionCode='EPERM';
 client.runStructuredTurn=async()=>({status:'ok',failureKind:null,items:[]});
 const failed=await pages.check(page.id,true);
 assert.match(failed.error,/権限/);assert.deepEqual(failed.items,previous.items);
 assert.match(pages.diagnosticLog(page.id),/skill.empty-after-permission-error/);
});

test('article links use verified web URLs and keep unlinked entries readable',async()=>{
 const {pages,client}=setup(),[page]=await pages.save({skill});
 client.runStructuredTurn=async({outputSchema})=>{
  assert.ok(outputSchema.properties.items.items.required.includes('sourceUrl'));
  return {status:'ok',items:['https://portal.example/news/1','file:///tmp/item',null].map(sourceUrl=>({field0:'記事',field1:'要約',sourceUrl}))};
 };
 const result=await pages.check(page.id);
 assert.deepEqual(result.items.map(item=>item.sourceUrl),['https://portal.example/news/1',null,null]);
});

test('approval preference is stored per list and can be turned off',async()=>{
 const {pages,calls}=setup();
 const [first]=await pages.save({skill,format:'期限',autoApprove:true});
 const [,second]=await pages.save({skill,format:'期限'});
 await pages.check(first.id);await pages.check(second.id);
 await pages.save({...first,autoApprove:false});await pages.check(first.id);
 assert.deepEqual(calls.map(c=>c.autoApprove),[true,false,false]);
});

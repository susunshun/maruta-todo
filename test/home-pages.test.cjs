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
 assert.deepEqual(result.items,[{title:'申請',summary:'金曜日までに申請してください。',details:[{label:'期限',value:'金曜日'}]}]);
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

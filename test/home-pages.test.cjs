'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {HomePages}=require('../electron/home-pages.cjs');
function setup(read,respond){
 const data={},calls=[];
 const store={settings:()=>data,setSettings:patch=>Object.assign(data,patch)};
 const create=useMcp=>({formatSlack:run,fetchGoogle:run,stop(){}});
 function run(request){calls.push(request);return respond(request);}
 const pages=new HomePages(store,create,read);
 const add=()=>pages.save({name:'社内ポータル',url:'https://portal.example.org',instruction:'今週の締切'})[0];
 return {pages,add,calls,store};
}
test('checks the configured page, caches matches and keeps the last successful result after a failure',async()=>{
 let fail=false;
 const {pages,add,calls}=setup(async()=>({text:'申請締切 金曜日'}),async()=>{if(fail)throw Error('offline');return {status:'ok',items:['金曜日に申請']};});
 const page=add();assert.equal((await pages.check(page.id)).items[0],'金曜日に申請');
 assert.equal(JSON.parse(calls[0].prompt).instruction,page.instruction);
 await pages.check(page.id);assert.equal(calls.length,1);
 fail=true;const state=await pages.check(page.id,true);assert.match(state.error,/offline/);assert.ok(state.updatedAt);assert.equal(state.items.length,1);
});
test('checks restricted pages with MCP, distinguishes empty and unavailable and resets results on edit',async()=>{
 let status='ok';
 const {pages,add,calls}=setup(async()=>{throw Error('private')},async()=>({status,items:[]}));
 const page=add();assert.equal((await pages.check(page.id)).error,null);assert.match(calls[0].developerInstructions,/MCP/);
 pages.save({...page,instruction:'別の条件'});status='unavailable';
 const state=await pages.check(page.id);assert.ok(state.error);assert.equal(state.updatedAt,null);
 assert.deepEqual(pages.remove(page.id),[]);await assert.rejects(pages.check(page.id));
 assert.throws(()=>pages.save({url:'file:///tmp/test',instruction:'test'}));
});

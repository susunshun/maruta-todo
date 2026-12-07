'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {CodexClient}=require('../electron/codex.cjs');

test('lists visible model IDs across pages and keeps custom-model transport independent',async()=>{
 const client=new CodexClient();client.start=async()=>{};
 client.request=async(method,{cursor})=>{
  assert.equal(method,'model/list');
  return cursor?{data:[{model:'second'}]}:{data:[{model:'first',displayName:'First'},{model:'private',hidden:true}],nextCursor:'more'};
 };
 assert.deepEqual(await client.listModels(),[{id:'first',label:'First'},{id:'second',label:'second'}]);
});

test('MCP reads and public-page extraction start threads with the selected model or CLI default',async()=>{
 for(const mcpMode of [true,false])for(const defaultModel of ['custom-model',undefined]){
  const client=new CodexClient({mcpMode,defaultModel});
  client.start=async()=>{};client.runTurn=async()=>({});
  client.request=async(method,params)=>{
   assert.equal(method,'thread/start');
   assert.equal(params.model,defaultModel);
   assert.equal(Object.hasOwn(params,'model'),Boolean(defaultModel));
   return {thread:{id:'example'}};
  };
  await (mcpMode?client.fetchGoogle({}):client.formatSlack({}));
 }
});

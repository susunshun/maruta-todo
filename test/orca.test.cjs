'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {sessionId}=require('../electron/orca.cjs');
test('Orca chat and terminal identifiers round-trip, with or without the clipboard prefix',()=>{
  for(const id of ['61010473-69b6-48e9-8496-0f0d7618e3e1','codex_e4ed59ee_0358_4a97_be08_e5c752f3610b']){
    assert.equal(sessionId(id),id);
    assert.equal(sessionId(' orca_session_id:'+id+' '),id);
  }
  for(const value of [null,'','--help','id with spaces'])assert.throws(()=>sessionId(value));
});

const {openLocation}=require('../electron/orca.cjs');
const chat={kind:'chat',worktreeId:'repo::/work',paneKey:'tab:leaf'};
function mockOrca(places,terminals=[]){
  const calls=[];
  return {calls,request:async args=>{
    calls.push(args);
    if(args[0]==='agent')return {orcaSessionId:'session',places};
    if(args[1]==='list')return {terminals};
    return {};
  }};
}
test('chat opens its current worktree by ID',async()=>{
  const {request,calls}=mockOrca([chat]);
  assert.equal((await openLocation('session',null,request)).opened,'chat');
  assert.deepEqual(calls,[['open'],['agent','show','orca_session_id:session'],['worktree','activate','--worktree','id:repo::/work']]);
});
test('multiple locations require selection and stale choices never switch panes',async()=>{
  const term={...chat,kind:'terminal',paneKey:'b:leaf'};
  const {request,calls}=mockOrca([chat,term],[{...term,tabId:'a',leafId:'leaf',handle:'other'},{...term,tabId:'b',leafId:'leaf',handle:'wanted'}]);
  const {places,opened}=await openLocation('session',null,request);
  assert.equal(opened,undefined);
  assert.equal(calls.length,2);
  await openLocation('session',places[1].key,request);
  assert.deepEqual(calls.at(-1),['terminal','switch','--terminal','wanted']);
  await assert.rejects(openLocation('session',places[1].key,mockOrca([chat]).request),/変わりました/);
  await assert.rejects(openLocation('session',null,mockOrca([term]).request),/現在開いていません/);
  assert.deepEqual((await openLocation('session',null,mockOrca([]).request)).places,[]);
});

const {launch,summary}=require('../electron/orca.cjs');
test('progress reflects the current turn without attributing an older reply to it',async()=>{
  const data=await summary('example',async()=>({orcaSessionId:'example',state:'working',entries:[
    {kind:'message',role:'assistant',text:'previous summary'},{kind:'message',role:'user',text:'new request'},{kind:'tool',name:'read file'}
  ]}));
  assert.deepEqual(data,{state:'working',turns:[{request:'',reports:['previous summary'],activity:''},{request:'new request',reports:[],activity:'read file'}]});
});
test('launch passes saved task context to the selected worktree and returns the Orca ID',async()=>{
  const calls=[];
  async function request(args){
    calls.push(args);
    if(args[0]==='worktree')return {worktrees:[{id:'repo::/test',displayName:'test',path:'/test'}]};
    if(args[0]==='agent')return {launch:{outcome:{kind:'structured',sessionId:'new-chat'}}};
    return {};
  }
  const task={title:'task title',notes:'task memo'};
  assert.equal(await launch(task,'repo::/test',request),'new-chat');
  assert.deepEqual(calls.at(-1).slice(0,-1),['agent','launch','--agent','codex','--surface','chat','--worktree','id:repo::/test','--prompt']);
  assert.match(calls.at(-1).at(-1),/task title\s+task memo/);
  await assert.rejects(launch(task,'missing',request),/選び直し|選び直して/);
});

test('overview uses previous turns, shares unchanged generation, and refreshes when work changes',async()=>{
  const {createOverviewReader}=require('../electron/orca-overview.cjs');
  const turns=[{request:' investigate',reports:['fixed A'],activity:''},{request:'now check B',reports:[],activity:''}];
  let calls=0;
  const read=createOverviewReader({readHistory:async()=>({state:'working',turns}),settings:()=>({mode:'codex'}),
    clientFactory:()=>({formatSlack:async({prompt})=>{calls++;assert.deepEqual(JSON.parse(prompt).turns,turns);return {overview:'Aを修正し、Bを確認中。'};},stop(){}})});
  const [a,b]=await Promise.all([read('one'),read('one')]);
  assert.deepEqual(a,b);assert.equal(a.source,'codex');assert.equal(calls,1);
  turns[1].reports.push('B verified');
  await read('one');assert.equal(calls,2);
});
test('overview retains prior progress locally if Codex is unavailable',async()=>{
  const {createOverviewReader}=require('../electron/orca-overview.cjs');
  const read=createOverviewReader({readHistory:async()=>({state:'working',turns:[
    {request:'fix A',reports:['fixed A'],activity:''},{request:'check B',reports:[],activity:'inspect'}]}),
    settings:()=>({mode:'codex'}),clientFactory:()=>{throw Error('offline');}});
  const result=await read('one');
  assert.equal(result.unavailable,true);assert.deepEqual(result.lines,['これまでの報告：fixed A','現在の依頼：check B','直近の操作：inspect']);
});

test('new worktree launches a linked chat in the explicitly selected repository',async()=>{
  const mutations=[];
  const request=async args=>{
    if(args[0]==='open')return {};
    if(args[1]==='list')return {worktrees:[{id:'repo::/main',repoId:'repo',path:'/main'}]};
    mutations.push(args);
    return {worktree:{id:'repo::/fix'},launch:{outcome:{kind:'structured',sessionId:'created-chat'}}};
  };
  const task={title:'タスク',notes:'作業メモ'};
  assert.equal(await launch(task,{repoKey:'repo',name:' fix '},request),'created-chat');
  assert.deepEqual(mutations[0].slice(0,-1),['worktree','create','--repo','id:repo','--name','fix','--no-parent','--agent','codex','--surface','chat','--prompt']);
  assert.match(mutations[0].at(-1),/タスク\s+作業メモ/);
  await assert.rejects(launch(task,{repoKey:'missing',name:'fix'},request),/リポジトリ/);
  await assert.rejects(launch(task,{repoKey:'repo',name:' '},request),/ワークツリー名/);
  assert.equal(mutations.length,1);
});

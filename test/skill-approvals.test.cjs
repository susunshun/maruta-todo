'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {CodexClient}=require('../electron/codex.cjs');
const {commandFailureKind,permissionCode,OperationDiagnostics}=require('../electron/slack-diagnostics.cjs');
const skill={name:'fixture',path:'/tmp/fixture/SKILL.md'};
const cmd='item/commandExecution/requestApproval',perm='item/permissions/requestApproval';
function fixture(options={skillFetch:true},session={},signal,autoApprove=false){
 const c=new CodexClient(options),sent=[],calls=[];let started;
 c.start=async()=>{};
 c.request=async(method,p)=>{
  calls.push([method,p]);
  if(method==='thread/start')return {thread:{id:'T'},...session};
  if(method==='turn/start')return new Promise(resolve=>{started=()=>resolve({turn:{id:'U'}});});
 };
 c.send=m=>sent.push(m);
 const done=c.runStructuredTurn({skill,signal,autoApprove,prompt:'read',outputSchema:{}});done.catch(()=>{});
 const request=(method,id,params={})=>c.receive({method,id,params:{threadId:'T',turnId:'U',itemId:'i',command:'orca tab list',...params}});
 const finish=()=>c.receive({method:'turn/completed',params:{threadId:'T',turn:{id:'U',status:'interrupted'}}});
 return {c,sent,calls,done,request,finish,start:async()=>{started();await tick();}};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('skill-only policy, early requests, scoped permission and one-time command decisions',async()=>{
 const f=fixture();await tick();
 assert.equal(f.calls[0][1].approvalPolicy,'on-request');assert.equal(f.calls[0][1].sandbox,'read-only');
 assert.equal(f.calls[0][1].config['features.request_permissions_tool'],true);
 const a=f.c.active.approvals;
 f.request(cmd,8,{turnId:'old'});f.request(cmd,9);f.request(perm,10,{permissions:{network:{enabled:true},fileSystem:null}});
 assert.deepEqual(a.views(),[]);await f.start();
 assert.equal(f.sent[0].id,8);assert.equal(f.sent[0].result.decision,'decline');
 const [command,permission]=a.views();assert.equal(command.skill,'fixture');
 assert.equal(a.answer('other-client-key',true),false);
 assert.equal(a.answer(command.key,true),true);assert.equal(a.answer(command.key,true),false);
 a.answer(permission.key,true);
 assert.deepEqual(f.sent.slice(1),[{id:9,result:{decision:'accept'}},{id:10,result:{permissions:{network:{enabled:true}},scope:'turn'}}]);
 f.request('item/fileChange/requestApproval',11);assert.equal(f.sent.at(-1).result.decision,'decline');
 f.finish();await assert.rejects(f.done);
 for(const options of [{},{slackFetch:true},{mcpMode:true}]){
  const other=fixture(options);await tick();assert.equal(other.calls[0][1].approvalPolicy,'never');
  other.request(cmd,9);assert.deepEqual(other.sent,[{id:9,result:{decision:'decline'}}]);
  await other.start();other.finish();await assert.rejects(other.done);
 }
});
test('resolved, denied, expired or disconnected requests cannot be answered again',async()=>{
 for(const mode of ['resolved','denied','expired','disconnected','unsupported']){
  const f=fixture();await tick();const a=f.c.active.approvals;
  if(mode==='expired')a.waitBudget=1;
  await f.start();
  f.request(perm,1,{permissions:{fileSystem:{read:['/tmp/example']}}});
  const key=a.views()[0].key;
  if(mode==='resolved'){
   f.c.receive({method:'serverRequest/resolved',params:{threadId:'T',requestId:1}});
   assert.deepEqual(f.sent,[]);f.finish();
  }else if(mode==='denied'){
   a.answer(key,false);assert.deepEqual(f.sent,[{id:1,result:{permissions:{},scope:'turn'}}]);
  }else if(mode==='unsupported'){
   f.request(cmd,2,{availableDecisions:['acceptForSession','cancel']});assert.deepEqual(f.sent.at(-1),{id:2,result:{decision:'cancel'}});
  }else if(mode==='disconnected')f.c.stop();
  await assert.rejects(f.done);assert.equal(a.answer(key,true),false);
 }
});
test('managed constraints stop before turn start',async()=>{
 const f=fixture({skillFetch:true},{approvalPolicy:'never'});
 await assert.rejects(f.done,/管理設定/);assert.equal(f.calls.length,1);
});
test('permission codes survive diagnostic filtering without raw tool output',async()=>{
 const d=new OperationDiagnostics('test');
 await d.run('skill.check',async trace=>{
  for(const output of ['{"error":{"code":"runtime_access_denied","message":"private"}}','private: Operation not permitted']){
   assert.equal(commandFailureKind(output),'permission');trace('command',{code:permissionCode(output),operation:'orca.tab.list',output});
  }
 });
 assert.match(d.read(),/runtime_access_denied/);assert.match(d.read(),/EPERM/);assert.doesNotMatch(d.read(),/private/);
});

test('closing or cancelling a view invalidates a pending decision',async()=>{
 const controller=new AbortController();
 const f=fixture({skillFetch:true},{},controller.signal);
 await tick();await f.start();f.request(cmd,17);
 const approvals=f.c.active.approvals,[view]=approvals.views();
 controller.abort();
 await assert.rejects(f.done,/中断/);
 assert.equal(approvals.answer(view.key,true),false);assert.deepEqual(f.sent,[]);
});

test('an early request resolved before turn/start returns is never displayed',async()=>{
 const f=fixture();await tick();f.request(cmd,12);
 f.c.receive({method:'serverRequest/resolved',params:{threadId:'T',requestId:12}});
 await f.start();assert.deepEqual(f.c.active.approvals.views(),[]);assert.deepEqual(f.sent,[]);
 f.finish();await assert.rejects(f.done);
});

test('automatic skill approvals reply once, only to supported requests in the current turn',async()=>{
 const f=fixture({skillFetch:true},{},undefined,true);
 await tick();f.request(cmd,1,{turnId:'stale'});f.request(cmd,2);await f.start();
 f.request(cmd,2);f.request(perm,3,{permissions:{network:{enabled:true}}});
 f.request('item/fileChange/requestApproval',4);
 assert.deepEqual(f.sent,[
  {id:1,result:{decision:'decline'}},{id:2,result:{decision:'accept'}},
  {id:3,result:{permissions:{network:{enabled:true}},scope:'turn'}},{id:4,result:{decision:'decline'}}
 ]);
 assert.deepEqual(f.c.active.approvals.views(),[]);
 f.finish();await assert.rejects(f.done);
});

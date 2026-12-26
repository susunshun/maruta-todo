'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {OrcaSessionList}=require('../electron/orca-session-list.cjs');

test('session overview deduplicates local agents, retains task links, and never starts a secretary or reads mail',async()=>{
  const calls=[];
  const service=new OrcaSessionList({all:()=>[
    {sessionId:'one',id:'todo',title:'Related Todo',projectId:'inbox'},
    {sessionId:'sleeping',id:'other',title:'Sleeping Todo',projectId:'inbox'}
  ]},async args=>{
    calls.push(args);
    if(args[0]==='bot')return {bots:[]};
    assert.deepEqual(args,['agent','list']);
    return {agents:[
      {kind:'chat',orcaSessionId:'one',title:'Old',updatedAt:1,state:'done'},
      {kind:'chat',orcaSessionId:'one',title:'Latest',updatedAt:4,state:'working',lastAssistantMessage:'テストは通りました。'},
      {kind:'terminal',orcaSessionId:'two',title:'Question',updatedAt:3,state:'done',lastAssistantMessage:'確認相手は誰ですか？ token=private-value'},
      {kind:'chat',orcaSessionId:'remote',hostId:'remote',updatedAt:5},
      {kind:'other',orcaSessionId:'other',updatedAt:6}
    ]};
  });
  const [rows,same]=await Promise.all([service.read(),service.read()]);
  assert.equal(rows,same);
  assert.equal(calls.length,4);
  assert.deepEqual(rows.map(row=>row.id),['one','two','sleeping']);
  assert.equal(rows[0].title,'Latest');
  assert.equal(rows[0].action,null);
  assert.equal(rows[0].todos[0].id,'todo');
  assert.equal(rows[1].action.type,'answer');
  assert.doesNotMatch(rows[1].report,/private-value/);
  assert.equal(rows[2].state,'unknown');
  assert.equal(rows[2].todos[0].id,'other');
});

test('complete previews preserve new result identity and reject another session history',async()=>{
  let version=1,reads=0;
  const preview='作業記録。'.repeat(50);
  const service=new OrcaSessionList({all:()=>[]},async args=>{
    if(args[0]==='bot')return {bots:[]};
    if(args[1]==='list')return {agents:[{kind:'chat',orcaSessionId:'one',state:'done',updatedAt:version,lastAssistantMessage:preview}]};
    reads++;
    return {orcaSessionId:version===3?'wrong':'one',entries:[{kind:'message',role:'assistant',text:preview+'\n結果：成果物を保存しました。'}]};
  });
  const first=(await service.read())[0];
  assert.equal(first.action.type,'result');
  assert.match(first.report,/成果物/);
  assert.equal((await service.read())[0].action.resultKey,first.action.resultKey);
  assert.equal(reads,1);
  version=2;
  assert.notEqual((await service.read())[0].action.resultKey,first.action.resultKey);
  version=3;
  assert.equal((await service.read())[0].action,null);
});

test('a failed list refresh remains retryable',async()=>{
  let fails=true;
  const service=new OrcaSessionList({all:()=>[]},async()=>{if(fails)throw Error('offline');return {agents:[]};});
  await assert.rejects(service.read(),/offline/);
  fails=false;
  assert.deepEqual(await service.read(),[]);
});

test('preview hydration progresses past already cached sessions',async()=>{
  const read=[];
  const service=new OrcaSessionList({all:()=>[]},async args=>{
    const preview='進捗。'.repeat(80);
    if(args[0]==='bot')return {bots:[]};
    if(args[1]==='list')return {agents:Array.from({length:8},(_,i)=>({kind:'chat',orcaSessionId:'s'+i,state:'done',updatedAt:i,lastAssistantMessage:preview}))};
    const id=args[2].replace('orca_session_id:','');
    read.push(id);
    return {orcaSessionId:id,entries:[{kind:'message',role:'assistant',text:preview+' 結果：保存しました。'}]};
  });
  await service.read();
  assert.equal(read.length,6);
  await service.read();
  assert.equal(new Set(read).size,8);
});

test('bot membership uses chat IDs, paused state overrides runtime, and temporary discovery errors preserve identity',async()=>{
  let unavailable=false,paused=true;
  const service=new OrcaSessionList({all:()=>[]},async args=>{
    if(args[0]==='bot'&&args[1]==='list')return {bots:[{id:'bot-id',name:'Bot',paused}]};
    if(args[0]==='bot'){
      if(unavailable)throw Error('temporarily offline');
      return {chats:[{id:'chat:orca_session_id:actual'},{id:'closed',closed:true}]};
    }
    return {agents:[
      {kind:'chat',orcaSessionId:'actual',title:'Renamed chat',state:'working'},
      {kind:'chat',orcaSessionId:'ordinary',title:'Bot',workspace:'Bot',state:'done'},
      {kind:'chat',orcaSessionId:'closed',state:'done'}
    ]};
  });
  let rows=await service.read();
  assert.equal(rows.find(row=>row.id==='actual').bot.name,'Bot');
  assert.equal(rows.find(row=>row.id==='actual').state,'paused');
  assert.equal(rows.find(row=>row.id==='ordinary').bot,null);
  assert.equal(rows.find(row=>row.id==='closed').bot,null);
  unavailable=true;paused=false;
  rows=await service.read();
  assert.equal(rows.find(row=>row.id==='actual').bot.name,'Bot');
  assert.equal(rows.find(row=>row.id==='actual').state,'working');
});

test('official worktree metadata resolves selector forms and keeps equal names distinct',async()=>{
  const service=new OrcaSessionList({all:()=>[]},async args=>{
    if(args[0]==='bot')return {bots:[]};
    if(args[0]==='worktree')return {worktrees:[
      {id:'repo::/work/one',identity:{key:'wt2:local:one'},displayName:'main',path:'/work/one'},
      {id:'repo::/work/two',identity:{key:'wt2:local:two'},displayName:'main',path:'/work/two'}
    ]};
    return {agents:[
      {kind:'chat',orcaSessionId:'a',worktreeId:'repo::/work/one',workspace:'Old name'},
      {kind:'terminal',orcaSessionId:'b',worktreeId:'id:repo::/work/one',workspace:'Different old name'},
      {kind:'chat',orcaSessionId:'c',worktreeId:'repo::/work/two',workspace:'main'}
    ]};
  });
  const rows=await service.read();
  assert.equal(rows[0].worktreeKey,rows[1].worktreeKey);
  assert.notEqual(rows[0].worktreeKey,rows[2].worktreeKey);
  assert(rows.every(row=>row.workspace==='main'));
  assert.equal(rows[0].worktreePath,'/work/one');
  assert.equal(rows[2].worktreePath,'/work/two');
});

test('project display names come from durable project identity, including same-name different projects',async()=>{
  const service=new OrcaSessionList({all:()=>[]},async args=>{
    if(args[0]==='bot')return {bots:[]};
    if(args[0]==='project')return {projects:[
      {id:'project-a',displayName:'My project',sourceRepoIds:['repo-a']},
      {id:'project-b',displayName:'My project',sourceRepoIds:['repo-b']}
    ]};
    if(args[0]==='worktree')return {worktrees:[
      {id:'repo-a::/one',projectId:'project-a',displayName:'main'},
      {id:'repo-b::/two',repoId:'repo-b',displayName:'main'}
    ]};
    return {agents:[
      {kind:'chat',orcaSessionId:'a',worktreeId:'repo-a::/one',repo:'Old name'},
      {kind:'chat',orcaSessionId:'b',worktreeId:'repo-b::/two',repo:'Old name'}
    ]};
  });
  const rows=await service.read();
  assert(rows.every(row=>row.orcaProjectName==='My project'));
  assert.equal(rows[0].orcaProjectId,'project-a');
  assert.equal(rows[1].orcaProjectId,'project-b');
});

test('Bot home and exact delegated process membership preserve real projects and reject name/workspace guesses',async()=>{
  const service=new OrcaSessionList({all:()=>[]},async args=>{
    if(args[0]==='bot'&&args[1]==='list')return {bots:[{id:'bot-id',name:'丸太くん',paused:true}]};
    if(args[0]==='bot'&&args[1]==='chats')return {chats:[{id:'chat:orca_session_id:home',home:true}]};
    if(args[0]==='bot')return {items:[{dispatchId:'dispatch'},{dispatchId:'mismatch'},{dispatchId:'remote',server:'remote'}]};
    if(args[0]==='orchestration')return {dispatch:{processIncarnation:'structured:'+(args[3]==='dispatch'?'worker':'other'),hostScope:{hostId:'local'}},worker:{worktreeId:'repo::/work'}};
    if(args[0]==='worktree')return {worktrees:[{id:'repo::/work',projectId:'project',displayName:'main'}]};
    if(args[0]==='project')return {projects:[{id:'project',displayName:'Maruta TODO'}]};
    return {agents:[
      {kind:'chat',orcaSessionId:'home',repo:'-',workspace:'丸太くん',state:'done'},
      {kind:'chat',orcaSessionId:'worker',worktreeId:'repo::/work',state:'working'},
      {kind:'chat',orcaSessionId:'ordinary',title:'丸太くん',workspace:'丸太くん',repo:'-',state:'done'},
      {kind:'chat',orcaSessionId:'other',worktreeId:'repo::/different',state:'done'}
    ]};
  });
  const rows=await service.read(),row=id=>rows.find(r=>r.id===id);
  assert.equal(row('home').bot.role,'home');
  assert.equal(row('home').orcaProjectName,'');
  assert.equal(row('worker').bot.name,'丸太くん');
  assert.equal(row('worker').bot.role,'work');
  assert.equal(row('worker').state,'working'); // pausing a Bot does not pause its active worker
  assert.equal(row('worker').orcaProjectName,'Maruta TODO');
  assert.equal(row('ordinary').bot,null);
  assert.equal(row('other').bot,null);
});

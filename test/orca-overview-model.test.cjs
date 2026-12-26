'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {groupStates,groupByWorktree}=require('../src/orca-overview-model.cjs');

test('collapsed groups show every runtime state with counts, keeping completed separate from idle and unread state',()=>{
  const statuses=groupStates(['done','idle','working','waiting','blocked','failed','paused','unexpected'].map(state=>({state})));
  assert.deepEqual(statuses,[
    {state:'failed',label:'失敗',count:1},
    {state:'blocked',label:'ブロック中',count:1},
    {state:'waiting',label:'入力待ち',count:1},
    {state:'working',label:'作業中',count:1},
    {state:'done',label:'完了',count:1},
    {state:'paused',label:'一時停止',count:1},
    {state:'idle',label:'待機中',count:1},
    {state:'unknown',label:'状態不明',count:1}
  ]);
  assert.deepEqual(groupStates([]),[]);
});

test('worktree view groups sessions by official identity, not their names or selector form',()=>{
  const rows=groupByWorktree([
    {id:'a',worktreeKey:'wt-one',worktreeId:'repo::/one',workspace:'main',worktreePath:'/one',state:'working'},
    {id:'b',worktreeKey:'wt-one',worktreeId:'id:repo::/one',workspace:'Renamed session workspace',state:'done'},
    {id:'c',worktreeKey:'wt-two',worktreeId:'repo::/two',workspace:'main',worktreePath:'/two',state:'blocked'}
  ]);
  assert.equal(rows.length,2);
  assert.deepEqual(rows[0].sessions.map(session=>session.id),['a','b']);
  assert.deepEqual(rows[1].sessions.map(session=>session.id),['c']);
  assert.equal(rows[0].disambiguation,'/one');
  assert.equal(rows[1].disambiguation,'/two');
  assert.deepEqual(groupStates(rows[0].sessions).map(status=>[status.state,status.count]),[['working',1],['done',1]]);
});

test('fallback groups equal IDs, preserves same-name distinct IDs, and never combines unknown worktrees',()=>{
  const rows=groupByWorktree([
    {id:'a',worktreeId:'repo::/one',workspace:'main'},
    {id:'b',worktreeId:'id:repo::/one',workspace:'main'},
    {id:'c',worktreeId:'other::/one',workspace:'main'},
    {id:'d',workspace:'Unknown'},
    {id:'e',workspace:'Unknown'}
  ]);
  assert.equal(rows.length,4);
  assert.deepEqual(rows[0].sessions.map(session=>session.id),['a','b']);
  assert.notEqual(rows[0].key,rows[1].key);
  assert.notEqual(rows[2].key,rows[3].key);
});

test('project name is prominent while worktree identity and same-name project paths stay separate',()=>{
  const rows=groupByWorktree([
    {id:'a',worktreeId:'repo::/one/main',workspace:'main',orcaProjectId:'p-one',orcaProjectName:'Project'},
    {id:'b',worktreeId:'repo::/one/feature',workspace:'feature',orcaProjectId:'p-one',orcaProjectName:'Project'},
    {id:'c',worktreeId:'other::/two/main',workspace:'main',orcaProjectId:'p-two',orcaProjectName:'Project'}
  ]);
  assert.equal(rows.length,3);
  assert(rows.every(row=>row.projectName==='Project'));
  assert.equal(rows[0].name,'main');
  assert.equal(rows[1].name,'feature');
  assert.notEqual(rows[0].projectId,rows[2].projectId);
  assert.equal(rows[0].disambiguation,'/one/main');
  assert.equal(rows[2].disambiguation,'/two/main');
});

test('Bot project fallback is explicit while ordinary unknown and delegated real project remain distinct',()=>{
  const groups=groupByWorktree([
    {id:'home',worktreeId:'folder:bot',repo:'-',workspace:'丸太くん',bot:{name:'丸太くん'}},
    {id:'normal',worktreeId:'folder:other',repo:'-',workspace:'丸太くん'},
    {id:'worker',worktreeId:'repo::/work',orcaProjectName:'Maruta TODO',bot:{name:'丸太くん'}}
  ]);
  assert.deepEqual(groups.map(g=>g.projectName),['Bot','プロジェクト不明','Maruta TODO']);
});

test('read acknowledgements do not change working/completed categories',()=>{
  const rows=[{state:'working',reply:{unread:false}},{state:'done',reply:{unread:true}},{state:'done',reply:{unread:false}}];
  const before=groupStates(rows);
  for(const row of rows)row.reply.unread=!row.reply.unread;
  assert.deepEqual(groupStates(rows),before);
  assert.deepEqual(before,[{state:'working',label:'作業中',count:1},{state:'done',label:'完了',count:2}]);
});

'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {SessionReceipts,replyRevision,latestReply}=require('../electron/session-receipts.cjs');
const history=(text,context='依頼')=>({entries:[{kind:'message',role:'user',text:context},{kind:'tool',name:'shell'},{kind:'message',role:'assistant',text}]});
test('receipt identity ignores activity and tools, keeps context, rejects stale or unfinished histories',()=>{
  const h=history('完了 🎉');h.entries.push({kind:'message',role:'user',text:'次の依頼'});
  assert.deepEqual(latestReply(h,'完了'),{text:'完了 🎉',context:'依頼'});
  assert.equal(replyRevision('chat:orca_session_id:id','完了 🎉','依頼'),replyRevision('id','完了 🎉','依頼'));
  assert.notEqual(replyRevision('id','完了 🎉','依頼'),replyRevision('id','完了 🎉','別の依頼'));
  assert.equal(latestReply(h,'古い返信'),null);assert.equal(latestReply({...h,state:'working'}),null);
});
test('independent immutable receipts survive restarts, reverse completion order and concurrent writers',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-receipts-')),a=new SessionReceipts(dir),b=new SessionReceipts(dir);
  try{
    const first=replyRevision('one','A'),next=replyRevision('one','B');
    assert.equal(a.has('one',first),false);a.acknowledge('one',first);assert.equal(b.has('one',first),true);
    assert.equal(b.has('one',next),false);b.acknowledge('one',next);a.acknowledge('one',first);
    assert.equal(new SessionReceipts(dir).has('one',next),true);assert.equal(a.has('other',next),false);
    const legacy='a'.repeat(64);a.importLegacy('two',legacy,first);b.importLegacy('two',legacy,next);
    assert.equal(a.has('two',first),true);assert.equal(a.has('two',next),false);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('overview normal and Bot replies share receipt state, new replies stay unread after a late old acknowledgement',async()=>{
  const {OrcaSessionList}=require('../electron/orca-session-list.cjs');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-shared-')),pets=new SessionReceipts(dir);
  let timestamp=100,body='結果：保存しました。',context='最初の依頼';
  const service=new OrcaSessionList({all:()=>[]},async args=>{
    if(args[0]==='bot'&&args[1]==='list')return {bots:[{id:'b',name:'Bot'}]};
    if(args[0]==='bot')return args[1]==='chats'?{chats:[{id:'chat:orca_session_id:bot'}]}:{items:[]};
    if(args[0]==='project'||args[0]==='worktree')return {};
    if(args[1]==='read')return {orcaSessionId:args[2].replace('orca_session_id:',''),...history(body,context)};
    return {agents:['normal','bot'].map(id=>({kind:'chat',orcaSessionId:id,state:'done',updatedAt:timestamp,lastAssistantMessage:body}))};
  },new SessionReceipts(dir));
  try{
    let rows=await service.read();const old=rows.find(r=>r.id==='normal').reply.revision;
    assert(rows.every(r=>r.reply.unread));service.markRead('normal',old);
    rows=await service.read();assert.equal(rows.find(r=>r.id==='normal').reply.unread,false);assert.equal(rows.find(r=>r.id==='bot').reply.unread,true);
    pets.acknowledge('bot',rows.find(r=>r.id==='bot').reply.revision);assert((await service.read()).every(r=>!r.reply.unread));
    timestamp++;assert((await service.read()).every(r=>!r.reply.unread)); // Metadata only.
    context='次の依頼';timestamp++;rows=await service.read();assert(rows.every(r=>r.reply.unread));
    service.markRead('normal',rows.find(r=>r.id==='normal').reply.revision);service.markRead('normal',old);
    assert.equal((await service.read()).find(r=>r.id==='normal').reply.unread,false);
    await assert.rejects(async()=>service.markRead('normal','f'.repeat(64)),/再取得/);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('independent processes can acknowledge different replies without losing either record',async()=>{
  const execFile=require('node:util').promisify(require('node:child_process').execFile);
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-parallel-receipts-'));
  try{
    const modulePath=path.resolve('electron/session-receipts.cjs');
    await Promise.all(['first','second'].map(body=>execFile(process.execPath,['-e',`const {SessionReceipts,replyRevision}=require(process.argv[1]);new SessionReceipts(process.argv[2]).acknowledge('same',replyRevision('same',process.argv[3]));`,modulePath,dir,body],{env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}})));
    const store=new SessionReceipts(dir);assert(store.has('same',replyRevision('same','first')));assert(store.has('same',replyRevision('same','second')));
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('storage failure does not turn a visible unread reply into a read reply',async()=>{
  const {OrcaSessionList}=require('../electron/orca-session-list.cjs');
  const service=new OrcaSessionList({all:()=>[]},async args=>{
    if(args[0]==='bot')return {bots:[]};if(args[0]==='worktree'||args[0]==='project')return {};
    if(args[1]==='read')return {orcaSessionId:'one',...history('結果：保存')};
    return {agents:[{kind:'chat',orcaSessionId:'one',state:'done',updatedAt:1,lastAssistantMessage:'結果：保存'}]};
  },{has:()=>false,acknowledge:()=>{throw Error('write failed');}});
  const row=(await service.read())[0];assert.throws(()=>service.markRead(row.id,row.reply.revision),/write failed/);assert((await service.read())[0].reply.unread);
});

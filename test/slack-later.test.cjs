'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {SlackLaterFeed}=require('../electron/slack-later.cjs');

function setup(t,fetch,onChange=()=>{},options){
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-later-'));
  const file=path.join(directory,'slack-later.json');
  const feed=new SlackLaterFeed(file,fetch,onChange,options);
  t.after(()=>{feed.stop();fs.rmSync(directory,{recursive:true,force:true});});
  return {feed,file};
}
const item={key:'item1',title:'Test Later',body:'Fixture'};
const result={items:[item],hasMore:false,page:1,skipped:0};

test('samples can be reloaded without invoking Slack or creating an import result',async t=>{
  const {feed,file}=setup(t,()=>assert.fail('Slack was called'));
  assert.equal(feed.state().items.length,3);
  const state=await feed.refresh();
  assert.equal(state.sample,true);
  assert.ok(state.updatedAt);
  assert.equal(await feed.latest(),null);
  assert.equal(fs.existsSync(file),false);
});

test('real snapshots and refresh source survive failure and restart',async t=>{
  const source={method:'command',input:{executable:'/fixture',args:[]}};
  let fail=false;
  const {feed,file}=setup(t,async current=>{
    assert.deepEqual(current,source);
    if(fail)throw new Error('offline');
    return result;
  });
  await feed.refresh(source);
  const successful=feed.state();
  assert.equal(successful.sample,false);
  assert.equal(successful.enabled,true);
  assert.equal(fs.statSync(file).mode&0o777,0o600);
  fail=true;
  await assert.rejects(feed.refresh(),/offline/);
  assert.deepEqual(feed.state().items,[item]);
  assert.equal(feed.state().updatedAt,successful.updatedAt);
  feed.setEnabled(false);
  const restored=new SlackLaterFeed(file,async current=>{assert.deepEqual(current,source);return result;},()=>{});
  assert.equal(restored.state().enabled,false);
  assert.deepEqual(restored.state().items,[item]);
  await restored.refresh();
  assert.equal(restored.state().enabled,false);
});

test('scheduled refresh pauses during import selection and never overlaps',async t=>{
  let calls=0,complete,notify;
  const scheduled=new Promise(resolve=>{notify=resolve;});
  const {feed}=setup(t,()=>{
    if(++calls===1)return result;
    notify();
    return new Promise(resolve=>{complete=resolve;});
  },()=>{},{intervalMs:5});
  await feed.refresh({method:'mcp'});
  feed.pause(true);
  feed.start();
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(calls,1);
  feed.pause(false);
  await scheduled;
  assert.equal(feed.state().busy,true);
  await assert.rejects(feed.refresh(),/取得中/);
  feed.stop();
  complete(result);
  await feed.latest();
  assert.equal(calls,2);
  assert.equal(feed.state().busy,false);
});

test('MCP pages append to the visible list, and disconnect stops refreshing',async t=>{
  const {feed}=setup(t,async (_source,page)=>({
    ...result,page,hasMore:page===1,items:[{...item,key:'page'+page}]
  }));
  const source={method:'mcp'};
  await feed.refresh(source);
  await feed.loadMore();
  assert.deepEqual(feed.state().items.map(entry=>entry.key),['page1','page2']);
  feed.disconnectMcp();
  assert.equal(feed.state().enabled,false);
  assert.equal(feed.state().configured,false);
  assert.equal(feed.state().items.length,2);
});

test('persisted entries can be selected before refresh',async t=>{
  const {feed,file}=setup(t,async()=>result);
  await feed.refresh({method:'command'});
  const restored=new SlackLaterFeed(file,()=>assert.fail('unexpected fetch'),()=>{});
  assert.deepEqual(restored.item(item.key),item);
  assert.throws(()=>restored.item('unknown'),/選び直し/);
});

test('a follow-up consultation sends the source and the current draft and can leave the draft unchanged',async()=>{
  const {suggestSlackTask}=require('../electron/slack-task-draft.cjs');
  const input={item,title:'編集済み',notes:'下書き',question:'完了条件は？',history:[{role:'user',message:'資料を確認したい'}],mode:'codex'};
  const response=await suggestSlackTask({...input,client:{formatSlack({prompt}){
    const payload=JSON.parse(prompt);
    assert.equal(payload.source.body,item.body);
    assert.deepEqual(payload.draft,{title:input.title,notes:input.notes});
    assert.deepEqual(payload.recentHistory,input.history);
    return {message:'対象範囲を教えてください。',title:null,notes:null};
  }}});
  assert.deepEqual(response,{message:'対象範囲を教えてください。',title:null,notes:null});
});

test('a sample can be consulted on and added without contacting Slack',async t=>{
  const {Store}=require('../electron/store.cjs');
  const {suggestSlackTask}=require('../electron/slack-task-draft.cjs');
  const {feed,file}=setup(t,()=>assert.fail('Slack was called'));
  const store=await Store.open(path.join(path.dirname(file),'sample.sqlite'),{seed:false});
  t.after(()=>store.close());
  const sample=feed.item(feed.state().items[0].key);
  const answer=await suggestSlackTask({
    item:sample,title:sample.title,notes:sample.body,question:'進め方を提案してください。',mode:'demo'
  });
  assert.equal(store.tasks('inbox').length,0);
  const result=store.importSlack({
    projectId:'inbox',status:'todo',items:[sample],draft:{title:answer.title,notes:answer.notes}
  });
  const task=store.task(result.taskIds[0]);
  assert.equal(task.title,sample.title);
  assert.match(task.notes,/完了条件を決める/);
  assert.equal(store.slackImportRecord(sample),null);
  assert.equal(feed.state().sample,true);
});

test('refresh replaces a legacy unknown channel and retains the new name on partial updates',async t=>{
  const source={method:'mcp'};
  const row={...item,key:'item:saved-1',itemId:'saved-1'};
  const {file}=setup(t,()=>result);
  fs.writeFileSync(file,JSON.stringify({source,snapshot:{items:[{...row,channelName:'不明'}]}}));
  let channelName='design';
  const feed=new SlackLaterFeed(file,async()=>({...result,items:[{...row,channelName}]}),()=>{});
  assert.equal(feed.state().items[0].channelName,null);
  await feed.refresh();
  channelName=null;
  await feed.refresh();
  assert.equal(feed.state().items[0].channelName,'design');
  assert.equal(JSON.parse(fs.readFileSync(file)).snapshot.items[0].channelName,'design');
});

test('home switch gates the Later timer across manual refreshes and preserves the individual preference',async t=>{
 let calls=0;
 const {feed}=setup(t,async()=>{calls++;return result;},()=>{},{intervalMs:60000,homeAutoRefresh:false});
 await feed.refresh({method:'command'});feed.start();
 assert.equal(feed.state().enabled,true);assert.equal(feed.timer,undefined);
 await feed.refresh();assert.equal(calls,2);assert.equal(feed.timer,undefined);
 feed.setHomeAutoRefresh(true);assert.ok(feed.timer);
 feed.setHomeAutoRefresh(false);assert.equal(feed.state().homeAutoRefresh,false);
 feed.setEnabled(false);feed.setHomeAutoRefresh(true);
 assert.equal(feed.state().enabled,false);
});

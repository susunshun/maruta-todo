'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {Store} = require('../electron/store.cjs');
const {enqueue, drain} = require('../electron/task-inbox.cjs');

function callMcp(dataDir, messages) {
  const server = spawnSync(process.execPath, [path.resolve(__dirname, '../electron/maruta-mcp.cjs')], {
    env: {...process.env, MICHI_DATA_DIR: dataDir},
    input: messages.map(message => JSON.stringify({jsonrpc: '2.0', ...message})).join('\n') + '\n',
    encoding: 'utf8', timeout: 5000
  });
  assert.equal(server.status, 0, server.stderr);
  return server.stdout.trim().split('\n').map(JSON.parse);
}

test('MCP queues while the store is closed and imports each request once after startup', async t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maruta-inbox-'));
  t.after(() => fs.rmSync(dataDir, {recursive: true, force: true}));
  const messages = [
    {id: 1, method: 'initialize', params: {protocolVersion: '2025-11-25'}},
    {id: 2, method: 'tools/list'},
    {id: 3, method: 'tools/call', params: {name: 'add_task', arguments: {title: '公開手順を確認', notes: '手順書を読む', epic: 'リリース', lane: 'DOING'}}},
    {id: 4, method: 'tools/call', params: {name: 'add_task', arguments: {title: ' '}}}
  ];
  const [init, list, call, invalid] = callMcp(dataDir, messages);
  assert.equal(init.result.protocolVersion, '2025-11-25');
  assert.equal(list.result.tools[0].name, 'add_task');
  assert.equal(invalid.result.isError, true);
  const accepted = JSON.parse(call.result.content[0].text);
  assert.equal(accepted.status, 'queued');
  const dbPath = path.join(dataDir, 'michi.sqlite');
  assert.equal(fs.existsSync(dbPath), false);
  const pending = path.join(dataDir, 'codex-inbox', accepted.requestId + '.json');
  const copy = fs.readFileSync(pending);
  // Earlier versions queued title-only requests without an Epic field.
  const legacyPending = path.join(path.dirname(pending), '00000000-0000-4000-8000-000000000001.json');
  fs.writeFileSync(legacyPending, JSON.stringify({title: 'タイトルだけのタスク'}));
  const reports = [];
  let store = await Store.open(dbPath, {seed: false});
  drain(dataDir, store, report => reports.push(report));
  const withEpic = reports.find(report => report.task?.title === '公開手順を確認').task;
  assert.equal(withEpic.status, 'doing');
  assert.equal(withEpic.epic, 'リリース');
  const withoutEpic = reports.find(report => report.task?.title === 'タイトルだけのタスク').task;
  assert.equal(withoutEpic.status, 'todo');
  assert.equal(withoutEpic.epic, '');
  assert.equal(fs.existsSync(legacyPending), false);
  store.close();

  fs.writeFileSync(pending, copy);
  enqueue(dataDir, {title: '誤った宛先', project: '存在しない'});
  store = await Store.open(dbPath, {seed: false});
  t.after(() => store.close());
  drain(dataDir, store, report => reports.push(report));
  assert.deepEqual(new Set(store.tasks('inbox').map(task => task.title)), new Set(['公開手順を確認', 'タイトルだけのタスク']));
  assert.equal(store.tasks('inbox').length, 2);
  assert.match(reports.at(-1).error, /プロジェクト/);
  assert.equal(fs.existsSync(pending), false);
  assert.equal(fs.readdirSync(path.dirname(pending)).filter(name => name.endsWith('.failed')).length, 1);
});

test('MCP add_task keeps new subtasks under their parent and rejects invalid destinations', async t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maruta-subtask-'));
  const store = await Store.open(path.join(dataDir, 'michi.sqlite'), {seed: false});
  t.after(() => {store.close();fs.rmSync(dataDir, {recursive: true, force: true});});
  const projectId = store.addProject('配布');
  const parent = store.addTask({projectId, title:'親', status:'done'});
  const archived = store.addTask({projectId, title:'アーカイブする親'});
  const requests = [
    {title:'確認する', parentId:parent.id, notes:'公開前に確認'},
    {title:'レーン指定', parentId:parent.id, lane:'TODO'},
    {title:'親が不明', parentId:'missing'},
    {title:'別プロジェクト', parentId:parent.id, project:'inbox'},
    {title:'親がアーカイブ済み', parentId:archived.id},
  ];
  const [catalog, queued, invalid] = callMcp(dataDir, [
    {id:1, method:'tools/list'},
    ...requests.map((args, index) => ({
      id:index+2, method:'tools/call', params:{name:'add_task', arguments:args}
    }))
  ]);
  const addTask = catalog.result.tools.find(tool => tool.name==='add_task');
  assert.equal(addTask.inputSchema.properties.parentId.type, 'string');
  assert.equal(invalid.result.isError, true);
  assert.match(invalid.result.content[0].text, /サブタスクにレーン/);
  const receipt = JSON.parse(queued.result.content[0].text);
  assert.equal(receipt.status, 'queued');
  assert.equal(receipt.parentId, parent.id);
  assert.deepEqual(store.tasks(projectId).map(task => task.id), [parent.id,archived.id]);
  store.archiveTask(archived);
  const inbox = path.join(dataDir, 'codex-inbox');
  const file = path.join(inbox, receipt.requestId+'.json');
  const saved = fs.readFileSync(file);
  const reports = [];
  drain(dataDir, store, report => reports.push(report));
  const [child] = store.tasks(projectId).filter(task => task.parent_id===parent.id);
  assert.ok(child);
  assert.equal(child.title, '確認する');
  assert.equal(child.notes, '公開前に確認');
  assert.equal(child.subtask_done, 0);
  assert.equal(store.task(parent.id).status, 'done');
  assert.equal(store.tasks('inbox').length, 0);
  const errors = reports.filter(report => report.error).map(report => report.error);
  assert.equal(errors.filter(message => message.includes('親タスクが見つかりません')).length, 2);
  assert.equal(errors.filter(message => message.includes('プロジェクトと一致しません')).length, 1);
  assert.equal(fs.readdirSync(inbox).filter(name => name.endsWith('.failed')).length, 3);
  fs.writeFileSync(file, saved);
  drain(dataDir, store, () => assert.fail('Duplicate queue receipt'));
  assert.equal(store.tasks(projectId).length, 2);
});

test('MCP status updates use the project lanes, child completion and atomic receipts', async t => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-status-'));
  const store=await Store.open(path.join(dir,'michi.sqlite'),{seed:false});
  t.after(()=>{store.close();fs.rmSync(dir,{recursive:true,force:true});});
  const parent=store.addTask({projectId:'inbox',title:'親'});
  const child=store.addTask({projectId:'inbox',parentId:parent.id,title:'子'});
  const {waitForUpdate}=require('../electron/task-inbox.cjs');
  async function update(taskId,args){
    const receipt=enqueue(dir,{taskId,...args},'update_status');
    drain(dir,store,()=>{});
    return waitForUpdate(dir,receipt);
  }
  assert.equal((await update(parent.id,{status:'DOING'})).status,'applied');
  assert.equal(store.task(parent.id).status,'doing');
  assert.equal((await update(parent.id,{done:true})).status,'applied');
  assert.equal(store.task(parent.id).status,'done');
  const version=store.task(parent.id).version;
  await update(parent.id,{done:true});
  assert.equal(store.task(parent.id).version,version);
  await update(child.id,{done:true});
  assert.equal(store.task(child.id).subtask_done,1);
  await update(child.id,{done:false});
  assert.equal(store.task(child.id).subtask_done,0);
  await assert.rejects(update(child.id,{status:'doing'}),/サブタスク/);
  await assert.rejects(update(parent.id,{status:'missing'}),/レーン/);
  await assert.rejects(update(parent.id,{done:false,version:1}),/更新/);
  await assert.rejects(update('missing',{done:true}),/見つかりません/);
});

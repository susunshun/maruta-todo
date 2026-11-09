'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {Store} = require('../electron/store.cjs');
const {enqueue, drain} = require('../electron/task-inbox.cjs');

test('MCP queues while the store is closed and imports each request once after startup', async t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maruta-inbox-'));
  t.after(() => fs.rmSync(dataDir, {recursive: true, force: true}));
  const messages = [
    {id: 1, method: 'initialize', params: {protocolVersion: '2025-11-25'}},
    {id: 2, method: 'tools/list'},
    {id: 3, method: 'tools/call', params: {name: 'add_task', arguments: {title: '公開手順を確認', notes: '手順書を読む', epic: 'リリース', lane: 'DOING'}}},
    {id: 4, method: 'tools/call', params: {name: 'add_task', arguments: {title: ' '}}}
  ];
  const server = spawnSync(process.execPath, [path.resolve(__dirname, '../electron/maruta-mcp.cjs')], {
    env: {...process.env, MICHI_DATA_DIR: dataDir},
    input: messages.map(message => JSON.stringify({jsonrpc: '2.0', ...message})).join('\n') + '\n',
    encoding: 'utf8', timeout: 5000
  });
  assert.equal(server.status, 0, server.stderr);
  const [init, list, call, invalid] = server.stdout.trim().split('\n').map(JSON.parse);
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

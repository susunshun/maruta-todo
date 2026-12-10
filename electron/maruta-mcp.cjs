'use strict';
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const {resolveDataDir} = require('./data-path.cjs');
const {enqueue,waitForUpdate} = require('./task-inbox.cjs');
const {version} = require('../package.json');

const isPackaged = process.argv.includes('--packaged');
const dataDir = resolveDataDir({
  isPackaged,
  root: isPackaged ? path.resolve(path.dirname(process.execPath), '../../..') : path.resolve(__dirname, '..'),
  appData: path.join(os.homedir(), 'Library', 'Application Support'),
  override: process.env.MICHI_DATA_DIR
});
const tool = {
  name: 'add_task',
  description: 'Queue a task for Maruta TODO on this Mac. Set parentId to an existing Maruta Todo ID to add a subtask in the same project. The app imports the queued addition.',
  inputSchema: {
    type: 'object', required: ['title'], additionalProperties: false,
    properties: {
      title: {type: 'string', maxLength: 300},
      notes: {type: 'string', maxLength: 10000},
      epic: {type: 'string', maxLength: 80},
      parentId: {type: 'string', minLength: 1, maxLength: 100, description: 'Existing parent Todo ID when adding a subtask.'},
      project: {type: 'string', description: 'Existing project name or ID. Defaults to the parent project for subtasks, or the first project for top-level tasks.'},
      lane: {type: 'string', description: 'Top-level tasks only. Defaults to the first unfinished lane.'}
    }
  },
  annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false}
};
const updateTool = {
  name:'update_task_status',
  description:'Update a Maruta task by ID. Supply exactly one of done or status (project lane ID or name). Subtasks support done only. Optionally require a known version. Applied means saved by the running app, queued means awaiting import.',
  inputSchema:{type:'object',required:['taskId'],additionalProperties:false,oneOf:[{required:['done']},{required:['status']}],
    properties:{taskId:{type:'string'},done:{type:'boolean'},status:{type:'string'},version:{type:'integer',minimum:1}}},
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}
};
const supportedVersions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

function reply(id, payload) {
  process.stdout.write(JSON.stringify({jsonrpc: '2.0', id, ...payload}) + '\n');
}

async function dispatch({id, method, params}) {
  if (id === undefined) return;
  switch (method) {
    case 'initialize':
      reply(id, {result: {
        protocolVersion: supportedVersions.includes(params?.protocolVersion) ? params.protocolVersion : supportedVersions[0],
        capabilities: {tools: {}}, serverInfo: {name: 'maruta-todo', version}
      }});
      break;
    case 'ping':
      reply(id, {result: {}});
      break;
    case 'tools/list':
      reply(id, {result: {tools: [tool,updateTool]}});
      break;
    case 'tools/call':
      if (![tool.name,updateTool.name].includes(params?.name)) {
        reply(id, {error: {code: -32602, message: 'Unknown tool'}});
        break;
      }
      try {
        const update=params.name===updateTool.name;
        const receipt=enqueue(dataDir,params.arguments,update?'update_status':'add');
        const result=update?await waitForUpdate(dataDir,receipt):receipt;
        reply(id, {result: {content: [{
          type: 'text',
          text: JSON.stringify({...result, message: update?(result.status==='applied'?'Marutaで更新しました。':'受付済みです。アプリでの反映はまだ確認できません。'):'追加依頼をこのMacに保存しました。Maruta TODOの起動中または次回起動時に取り込まれます。'})
        }]}});
      } catch (error) {
        const message = error.code ? '依頼をこのMacに保存できませんでした。' : error.message;
        reply(id, {result: {isError: true, content: [{type: 'text', text: message}]}});
      }
      break;
    default:
      reply(id, {error: {code: -32601, message: 'Method not found'}});
  }
}

readline.createInterface({input: process.stdin, crlfDelay: Infinity}).on('line', line => {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    reply(null, {error: {code: -32700, message: 'Parse error'}});
    return;
  }
  if (!request || request.jsonrpc !== '2.0' || typeof request.method !== 'string') {
    reply(request?.id ?? null, {error: {code: -32600, message: 'Invalid request'}});
    return;
  }
  dispatch(request);
});

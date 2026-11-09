'use strict';
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const {resolveDataDir} = require('./data-path.cjs');
const {enqueue} = require('./task-inbox.cjs');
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
  description: 'Queue a task for Maruta TODO on this Mac when the user asks to add it. It appears in the app once imported. Omit the project and lane unless specified by the user.',
  inputSchema: {
    type: 'object', required: ['title'], additionalProperties: false,
    properties: {
      title: {type: 'string', maxLength: 300},
      notes: {type: 'string', maxLength: 10000},
      epic: {type: 'string', maxLength: 80},
      project: {type: 'string', description: 'Existing project name or ID. Defaults to the first project.'},
      lane: {type: 'string', description: 'Existing lane name or ID. Defaults to the first unfinished lane.'}
    }
  },
  annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false}
};
const supportedVersions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

function reply(id, payload) {
  process.stdout.write(JSON.stringify({jsonrpc: '2.0', id, ...payload}) + '\n');
}

function dispatch({id, method, params}) {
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
      reply(id, {result: {tools: [tool]}});
      break;
    case 'tools/call':
      if (params?.name !== tool.name) {
        reply(id, {error: {code: -32602, message: 'Unknown tool'}});
        break;
      }
      try {
        const result = enqueue(dataDir, params.arguments);
        reply(id, {result: {content: [{
          type: 'text',
          text: JSON.stringify({...result, message: '追加依頼をこのMacに保存しました。Maruta TODOの起動中または次回起動時に取り込まれます。'})
        }]}});
      } catch (error) {
        const message = error.code ? '追加依頼をこのMacに保存できませんでした。' : error.message;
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

'use strict';
const fail = message => { throw new Error(message); };
function text(value, name, max = 300, empty = false) {
  if (typeof value !== 'string' || value.length > max || (!empty && !value.trim())) fail(`${name}を確認してください。`);
  return value.trim();
}
function date(value) {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value + 'T00:00:00Z')) || new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) !== value) fail('期限は有効な日付を指定してください。');
  return value;
}
const DEFAULT_STATUS_IDS=['todo','doing','pending','waiting','done'];
function fields(input, {partial = false, statusIds = DEFAULT_STATUS_IDS} = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('タスクの形式が不正です。');
  const result = {};
  if (!partial || input.title != null) result.title = text(input.title, 'タイトル', 300);
  if (Object.hasOwn(input, 'epic')) result.epic = text(input.epic, 'Epic', 80, true);
  if (input.notes != null) result.notes = text(input.notes, 'メモ', 10000, true);
  if (Object.hasOwn(input, 'dueDate')) result.due_date = date(input.dueDate);
  if (Object.hasOwn(input, 'estimateMinutes')) {
    const n = input.estimateMinutes;
    if (n !== null && (!Number.isInteger(n) || n < 1 || n > 10080)) fail('見積時間は1〜10080分です。');
    result.estimate_minutes = n;
  }
  if (input.priority != null) {
    if (!['low', 'normal', 'high'].includes(input.priority)) fail('優先度が不正です。');
    result.priority = input.priority;
  }
  if (input.status != null) {
    if (!statusIds.includes(input.status)) fail('ステータスのレーンが見つかりません。現在のレーンを確認してください。');
    result.status = input.status;
  }
  return result;
}
const nullable = type => ({type: [type, 'null']});
const responseSchema = {
  type: 'object', additionalProperties: false,
  required: ['message', 'operations'], properties: {
    message: {type: 'string'},
    operations: {type: 'array', maxItems: 20, items: {
      type: 'object', additionalProperties: false,
      required: ['type','taskId','parentId','title','notes','dueDate','estimateMinutes','priority','status'],
      properties: {
        type: {type: 'string', enum: ['create_task','update_task']}, taskId: nullable('string'), parentId: nullable('string'),
        title: nullable('string'), notes: nullable('string'), dueDate: nullable('string'), estimateMinutes: nullable('integer'),
        priority: {type:['string','null'],enum:['low','normal','high',null]}, status:{type:['string','null'],enum:[...DEFAULT_STATUS_IDS,null]}
      }
    }}
  }
};
function validateProposal(value, snapshot, statusIds = DEFAULT_STATUS_IDS, {scopeTaskId=null} = {}) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.operations) || value.operations.length > 20) fail('AIの変更案の形式を確認できませんでした。もう一度相談してください。');
  text(value.message, 'AIの回答', 16000);
  const ids = new Set(snapshot.map(t => t.id));
  if(scopeTaskId&&!ids.has(scopeTaskId))fail('相談対象のタスクが不正です。');
  return value.operations.map(op => {
    if (!op || !['create_task','update_task'].includes(op.type)) fail('対応していない操作が含まれています。');
    if (op.type === 'create_task') {
      if (op.taskId != null || (op.parentId != null && !ids.has(op.parentId))) fail('追加先のタスクが不正です。');
      const parentId=op.parentId??scopeTaskId??null;const data={...op};if(parentId)delete data.status;
      return {type: op.type,parentId,fields:fields(data,{statusIds})};
    }
    if (!ids.has(op.taskId) || op.parentId != null) fail('更新対象が相談の範囲外です。');
    const data = {...op};
    // AIのnullは「指定なし」。手動編集での期限クリアとは区別する。
    for (const key of Object.keys(data)) if (data[key] === null) delete data[key];
    const target=snapshot.find(t=>t.id===op.taskId);
    if(target?.parent_id)delete data.status;
    const changes = fields(data, {partial: true,statusIds});
    if (!Object.keys(changes).length) fail(target?.parent_id?'サブタスクにステータスは不要です。内容を変更する提案を依頼してください。':'空の更新が含まれています。');
    return {type: op.type, taskId: op.taskId, fields: changes};
  });
}
function responseSchemaFor(statusIds=DEFAULT_STATUS_IDS) {
  const schema=JSON.parse(JSON.stringify(responseSchema));
  schema.properties.operations.items.properties.status.enum=[...statusIds,null];
  return schema;
}
module.exports = {text, fields, validateProposal, responseSchema, responseSchemaFor};

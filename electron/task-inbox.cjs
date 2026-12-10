'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {fields, text} = require('./validation.cjs');

function validate(input) {
  const {title, notes, epic = ''} = fields(input);
  const parentId = input.parentId === undefined ? undefined : text(input.parentId, '親タスクID', 100);
  if (parentId && input.lane !== undefined) throw new Error('サブタスクにレーンは指定できません。');
  return {
    title, notes, epic, parentId,
    project: input.project === undefined ? undefined : text(input.project, 'プロジェクト', 100),
    lane: input.lane === undefined ? undefined : text(input.lane, 'レーン', 100)
  };
}

function validateUpdate(input) {
  if (!input || Object.keys(input).some(k=>!['taskId','done','status','version'].includes(k)) ||
      Object.hasOwn(input,'done')===Object.hasOwn(input,'status')) throw new Error('done または status のどちらかを指定してください。');
  const taskId=text(input.taskId,'Todo ID',100);
  if ('done' in input && typeof input.done!=='boolean') throw new Error('done は真偽値で指定してください。');
  if ('version' in input && (!Number.isSafeInteger(input.version)||input.version<1)) throw new Error('バージョンが不正です。');
  return {...input,taskId,...('status' in input?{status:text(input.status,'レーン',100)}:{})};
}

function enqueue(dataDir, input, operation='add') {
  const args = operation==='update_status'?validateUpdate(input):validate(input);
  // Older versions ignore parentId on plain add requests. An envelope makes them reject these additions.
  const task = operation==='update_status'?{operation,arguments:args}:
    args.parentId?{operation:'add_subtask',arguments:args}:args;
  const inbox = path.join(dataDir, 'codex-inbox');
  fs.mkdirSync(inbox, {recursive: true, mode: 0o700});
  const requestId = randomUUID();
  const temporary = path.join(inbox, requestId + '.tmp');
  try {
    fs.writeFileSync(temporary, JSON.stringify(task), {flag: 'wx', mode: 0o600});
    fs.renameSync(temporary, path.join(inbox, requestId + '.json'));
  } finally {
    fs.rmSync(temporary, {force: true});
  }
  const target = operation==='update_status'?{taskId:args.taskId}:{title:args.title,parentId:args.parentId};
  return {requestId, ...target, status: 'queued'};
}

function destination(store, input) {
  if (input.parentId) {
    const parent = store.task(input.parentId);
    if (!parent || parent.deleted) throw new Error('親タスクが見つかりません。');
    if (input.project && !store.one('SELECT id FROM projects WHERE id=? AND (id=? OR name=?)',
      [parent.project_id, input.project, input.project])) {
      throw new Error('指定されたプロジェクトが親タスクのプロジェクトと一致しません。');
    }
    return {projectId:parent.project_id};
  }
  const projects = store.all('SELECT id,name FROM projects ORDER BY rowid');
  const matches = input.project ? projects.filter(p => p.name === input.project || p.id === input.project) : projects.slice(0, 1);
  if (matches.length !== 1) throw new Error('追加先のプロジェクトを特定できません。');
  const projectId = matches[0].id;
  const lanes = store.lanes(projectId);
  const matchingLanes = input.lane ? lanes.filter(l => l.name === input.lane || l.id === input.lane) : lanes.filter(l => !l.is_done).slice(0, 1);
  if (matchingLanes.length !== 1) throw new Error('追加先のレーンを特定できません。');
  return {projectId, status: matchingLanes[0].id};
}

function statusPatch(store, args) {
  const input=validateUpdate(args);
  const task=store.task(input.taskId);
  if (!task || task.deleted) throw new Error('タスクが見つかりません。');
  if (input.version!==undefined && input.version!==task.version) throw new Error('別の操作で更新されています。最新の内容を確認してください。');
  const patch={id:task.id,version:task.version};
  if (task.parent_id) {
    if ('status' in input) throw new Error('サブタスクはレーンを持ちません。done を指定してください。');
    return {...patch,subtaskDone:input.done};
  }
  const lanes=store.lanes(task.project_id);
  const current=lanes.find(l=>l.id===task.status);
  if ('status' in input) {
    const matches=lanes.filter(l=>l.id===input.status || l.name===input.status);
    if (matches.length!==1) throw new Error('移動先のレーンを特定できません。');
    return {...patch,status:matches[0].id};
  }
  const lane=current && Boolean(current.is_done)===input.done?current:lanes.find(l=>Boolean(l.is_done)===input.done);
  if (!lane) throw new Error('指定した完了状態のレーンがありません。');
  return {...patch,status:lane.id};
}

async function waitForUpdate(dataDir, receipt) {
  const file=path.join(dataDir,'codex-inbox',receipt.requestId+'.json');
  for (let i=0;i<25;i++) {
    if (fs.existsSync(file+'.failed')) {
      const failure=JSON.parse(fs.readFileSync(file+'.failed','utf8'));
      throw new Error(failure.error || 'アプリが更新依頼を受け付けませんでした。');
    }
    if (!fs.existsSync(file) && !fs.existsSync(file+'.failed')) {
      // File removal alone is not proof of an update. The app commits this receipt with the change.
      const SQL=await require('sql.js')();
      const db=new SQL.Database(fs.readFileSync(path.join(dataDir,'michi.sqlite')));
      try {
        const [match]=db.exec('SELECT 1 FROM codex_task_receipts WHERE request_id=?',[receipt.requestId]);
        if (!match?.values.length) throw new Error('更新の反映を確認できません。Todoの状態を確認してください。');
        return {...receipt,status:'applied'};
      } finally {db.close();}
    }
    await new Promise(resolve=>setTimeout(resolve,200));
  }
  return receipt;
}

function drain(dataDir, store, report) {
  const inbox = path.join(dataDir, 'codex-inbox');
  if (!fs.existsSync(inbox)) return;
  const entries=fs.readdirSync(inbox,{withFileTypes:true})
    .filter(entry=>entry.isFile() && /^[a-f0-9-]{36}\.json$/.test(entry.name))
    .map(entry=>({name:entry.name,queuedAt:fs.statSync(path.join(inbox,entry.name)).mtimeMs}))
    .sort((a,b)=>a.queuedAt-b.queuedAt);
  for (const entry of entries) {
    const file = path.join(inbox, entry.name);
    const requestId = entry.name.slice(0, -5);
    if (store.one('SELECT request_id FROM codex_task_receipts WHERE request_id=?', [requestId])) {
      fs.unlinkSync(file);
      continue;
    }
    let input, body, update=false;
    try {
      if (fs.statSync(file).size > 65536) throw new Error('追加依頼のサイズが上限を超えています。');
      body=JSON.parse(fs.readFileSync(file,'utf8'));
      update=body.operation==='update_status';
      if (update) {
        input=statusPatch(store,body.arguments);
      } else {
        const task=validate(body.operation==='add_subtask'?body.arguments:body);
        if (body.operation==='add_subtask' && !task.parentId) throw new Error('親タスクIDを指定してください。');
        input={...task,...destination(store,task)};
      }
    } catch (error) {
      // Preserve rejected requests for inspection. I/O failures are retried.
      if (error.code) throw error;
      if (update) {
        fs.writeFileSync(file+'.error.tmp',JSON.stringify({...body,error:error.message}),{mode:0o600});
        fs.renameSync(file+'.error.tmp',file+'.failed');
        fs.unlinkSync(file);
      } else fs.renameSync(file, file + '.failed');
      report({error: error.message, requestId});
      continue;
    }
    const task = update ? store.updateTask(input,requestId) : store.addTask(input, requestId);
    fs.unlinkSync(file);
    report({task,operation:update?'update_status':'add'});
  }
}

module.exports = {enqueue, drain, waitForUpdate};

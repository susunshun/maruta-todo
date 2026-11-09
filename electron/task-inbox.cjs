'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {fields, text} = require('./validation.cjs');

function validate(input) {
  const {title, notes, epic = ''} = fields(input);
  return {
    title, notes, epic,
    project: input.project === undefined ? undefined : text(input.project, 'プロジェクト', 100),
    lane: input.lane === undefined ? undefined : text(input.lane, 'レーン', 100)
  };
}

function enqueue(dataDir, input) {
  const task = validate(input);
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
  return {requestId, title: task.title, status: 'queued'};
}

function destination(store, input) {
  const projects = store.all('SELECT id,name FROM projects ORDER BY rowid');
  const matches = input.project ? projects.filter(p => p.name === input.project || p.id === input.project) : projects.slice(0, 1);
  if (matches.length !== 1) throw new Error('追加先のプロジェクトを特定できません。');
  const projectId = matches[0].id;
  const lanes = store.lanes(projectId);
  const matchingLanes = input.lane ? lanes.filter(l => l.name === input.lane || l.id === input.lane) : lanes.filter(l => !l.is_done).slice(0, 1);
  if (matchingLanes.length !== 1) throw new Error('追加先のレーンを特定できません。');
  return {projectId, status: matchingLanes[0].id};
}

function drain(dataDir, store, report) {
  const inbox = path.join(dataDir, 'codex-inbox');
  const entries = fs.readdirSync(inbox, {withFileTypes: true, throwIfNoEntry: false}) ?? [];
  for (const entry of entries) {
    if (!entry.isFile() || !/^[a-f0-9-]{36}\.json$/.test(entry.name)) continue;
    const file = path.join(inbox, entry.name);
    const requestId = entry.name.slice(0, -5);
    if (store.one('SELECT request_id FROM codex_task_receipts WHERE request_id=?', [requestId])) {
      fs.unlinkSync(file);
      continue;
    }
    let input;
    try {
      if (fs.statSync(file).size > 65536) throw new Error('追加依頼のサイズが上限を超えています。');
      const task = validate(JSON.parse(fs.readFileSync(file, 'utf8')));
      input = {...task, ...destination(store, task)};
    } catch (error) {
      // Preserve rejected requests for inspection. I/O failures are retried.
      if (error.code) throw error;
      fs.renameSync(file, file + '.failed');
      report({error: error.message, requestId});
      continue;
    }
    const task = store.addTask(input, requestId);
    fs.unlinkSync(file);
    report({task});
  }
}

module.exports = {enqueue, drain};

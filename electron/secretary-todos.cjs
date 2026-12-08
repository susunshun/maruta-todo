'use strict';
const fs = require('node:fs');
const initSqlJs = require('sql.js');
const {redact} = require('./secretary.cjs');

const pageSize = 50;
const source = `FROM tasks t JOIN projects p ON p.id=t.project_id
  LEFT JOIN lanes l ON l.project_id=t.project_id AND l.id=t.status`;
const done = 'CASE WHEN t.parent_id IS NULL THEN COALESCE(l.is_done,0) ELSE t.subtask_done END';
const columns = `t.id,t.version,t.title,p.id AS projectId,p.name AS project,t.parent_id AS parentId,
  CASE WHEN t.parent_id IS NULL THEN l.name END AS lane,${done} AS done,
  t.due_date AS dueDate,t.priority,t.epic`;

async function readTodos(databasePath, args) {
  const [command='projects', ...rest] = args;
  // Read the atomically persisted SQLite snapshot. Store.open runs migrations and writes the DB.
  const SQL = await initSqlJs();
  const db = new SQL.Database(fs.readFileSync(databasePath));
  function select(sql, params=[]) {
    const stmt = db.prepare(sql,params);
    try {
      const rows=[];
      while (stmt.step()) {
        const row=stmt.getAsObject();
        for (const key of Object.keys(row)) if (typeof row[key]==='string') row[key]=redact(row[key]);
        rows.push(row);
      }
      return rows;
    } finally {stmt.free();}
  }
  try {
    db.run('PRAGMA query_only=ON');
    if (command==='projects' && !rest.length)
      return select(`SELECT p.id,p.name,count(t.id) AS total,
        count(CASE WHEN t.id IS NOT NULL AND ${done}=0 THEN 1 END) AS unfinished
        FROM projects p LEFT JOIN tasks t ON t.project_id=p.id AND t.deleted=0
        LEFT JOIN lanes l ON l.project_id=t.project_id AND l.id=t.status GROUP BY p.id ORDER BY p.rowid`);
    if (command==='get' && rest.length===1) {
      const [task]=select(`SELECT ${columns},t.notes,t.estimate_minutes AS estimateMinutes,t.updated_at AS updatedAt
        ${source} WHERE t.deleted=0 AND t.id=?`,rest);
      if (!task) throw new Error('該当するTodoがありません。');
      return task;
    }
    if (command!=='list') throw new Error('projects / list / get を指定してください。');
    const where=['t.deleted=0'], params=[];
    let offset=0;
    for (let i=0;i<rest.length;i+=2) {
      const key=rest[i], value=rest[i+1];
      if (!value) throw new Error('検索条件の値がありません。');
      if (key==='--project') {where.push('(p.id=? OR p.name=?)');params.push(value,value);}
      else if (key==='--search') {where.push("(instr(lower(t.title || ' ' || t.notes || ' ' || t.epic),lower(?))>0)");params.push(value);}
      else if (key==='--status' && ['open','done'].includes(value)) {where.push(done+'=?');params.push(Number(value==='done'));}
      else if (key==='--due-through' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {where.push('t.due_date IS NOT NULL AND t.due_date<=?');params.push(value);}
      else if (key==='--offset' && /^\d{1,9}$/.test(value)) offset=Number(value);
      else throw new Error('検索条件を確認してください。');
    }
    const from=source+' WHERE '+where.join(' AND ');
    const [{total}]=select('SELECT count(*) AS total '+from,params);
    const tasks=select('SELECT '+columns+' '+from+' ORDER BY t.due_date IS NULL,t.due_date,t.rowid LIMIT ? OFFSET ?',[...params,pageSize,offset]);
    return {total,tasks,nextOffset:offset+tasks.length<total?offset+tasks.length:null};
  } finally {db.close();}
}

if (require.main===module) {
  readTodos(process.argv[2],process.argv.slice(3)).then(result=>console.log(JSON.stringify(result))).catch(error=>{
    console.error(error.code==='ENOENT'?'Marutaのデータベースが見つかりません。':error.message);process.exitCode=1;
  });
}
module.exports={readTodos};

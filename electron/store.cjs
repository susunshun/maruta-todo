'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const initSqlJs = require('sql.js');
const {text, fields, validateProposal} = require('./validation.cjs');
const {DEFAULT_LANES,normalizeLanes}=require('./lanes.cjs');
const {sourceKey,safePermalink,safeItemId,itemBodyReference}=require('./slack.cjs');
const {prepareImport}=require('./import-json.cjs');
const now = () => new Date().toISOString();
function slackNotes(body,suffix){
  return body.length+suffix.length>10000?body.slice(0,10000-suffix.length-30)+'\n（長いため本文を一部省略）'+suffix:body+suffix;
}
class Store {
  static async open(file, {seed = true} = {}) {
    const SQL = await initSqlJs({locateFile: name => path.join(path.dirname(require.resolve('sql.js')), name)});
    fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700});
    const bytes = fs.existsSync(file) ? fs.readFileSync(file) : undefined;
    const store = new Store(SQL, file, bytes);
    store.db.run(`PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),parent_id TEXT REFERENCES tasks(id),title TEXT NOT NULL,notes TEXT NOT NULL DEFAULT '',due_date TEXT,estimate_minutes INTEGER,priority TEXT NOT NULL DEFAULT 'normal',status TEXT NOT NULL DEFAULT 'todo',version INTEGER NOT NULL DEFAULT 1,deleted INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS secretary_requests(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,version INTEGER NOT NULL,payload TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS secretary_by_task ON secretary_requests(task_id);
      CREATE TABLE IF NOT EXISTS task_refinements(task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS orca_sessions(task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,session_id TEXT NOT NULL,title TEXT NOT NULL,PRIMARY KEY(task_id,session_id));
      CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS conversations(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,mode TEXT NOT NULL,thread_id TEXT,scope_task_id TEXT NOT NULL DEFAULT '',UNIQUE(project_id,mode,scope_task_id));
      CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY,conversation_id TEXT NOT NULL,role TEXT NOT NULL,body TEXT NOT NULL,created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS proposals(id TEXT PRIMARY KEY,conversation_id TEXT NOT NULL,project_id TEXT NOT NULL,message TEXT NOT NULL,operations TEXT NOT NULL,snapshot TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS changes(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,label TEXT NOT NULL,before_json TEXT NOT NULL,after_json TEXT NOT NULL,proposal_id TEXT,undone INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,conversation_id TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL);`);
    store.db.run('CREATE TABLE IF NOT EXISTS google_items(account_id TEXT NOT NULL,source_key TEXT NOT NULL,state TEXT NOT NULL DEFAULT \'new\',task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,PRIMARY KEY(account_id,source_key))');
    store.db.run('CREATE TABLE IF NOT EXISTS raindrop_imports(account_id TEXT NOT NULL,bookmark_id INTEGER NOT NULL,task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,PRIMARY KEY(account_id,bookmark_id))');
    store.db.run('CREATE TABLE IF NOT EXISTS reading_imports(reading_id INTEGER PRIMARY KEY,task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE)');
    if(!store.all('PRAGMA table_info(google_items)').some(c=>c.name==='snapshot'))store.db.run('ALTER TABLE google_items ADD COLUMN snapshot TEXT');
    store.db.run('CREATE TABLE IF NOT EXISTS codex_task_receipts(request_id TEXT PRIMARY KEY)');
    if(!store.all('PRAGMA table_info(tasks)').some(row=>row.name==='epic'))store.db.run("ALTER TABLE tasks ADD COLUMN epic TEXT NOT NULL DEFAULT ''");
    if(!store.all('PRAGMA table_info(tasks)').some(row=>row.name==='subtask_done'))store.db.run('ALTER TABLE tasks ADD COLUMN subtask_done INTEGER NOT NULL DEFAULT 0 CHECK(subtask_done IN (0,1))');
    if(bytes&&!store.one("SELECT name FROM sqlite_master WHERE type='table' AND name='slack_imports'")&&!fs.existsSync(file+'.before-slack-0.6.0.sqlite'))fs.writeFileSync(file+'.before-slack-0.6.0.sqlite',bytes,{mode:0o600});
    store.db.run('CREATE TABLE IF NOT EXISTS slack_imports(team_id TEXT NOT NULL,channel_id TEXT NOT NULL,message_ts TEXT NOT NULL,task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,permalink TEXT NOT NULL,imported_at TEXT NOT NULL,PRIMARY KEY(team_id,channel_id,message_ts))');
    store.db.run('CREATE TABLE IF NOT EXISTS slack_item_imports(item_id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE)');
    if(!store.all('PRAGMA table_info(conversations)').some(row=>row.name==='scope_task_id')){
      if(bytes&&!fs.existsSync(file+'.before-task-chat-0.3.0.sqlite'))fs.writeFileSync(file+'.before-task-chat-0.3.0.sqlite',bytes,{mode:0o600});
      store.db.run("BEGIN; CREATE TABLE conversations_v3(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,mode TEXT NOT NULL,thread_id TEXT,scope_task_id TEXT NOT NULL DEFAULT '',UNIQUE(project_id,mode,scope_task_id)); INSERT INTO conversations_v3(id,project_id,mode,thread_id) SELECT id,project_id,mode,thread_id FROM conversations; DROP TABLE conversations; ALTER TABLE conversations_v3 RENAME TO conversations; COMMIT;");
    }
    if (!store.all('PRAGMA table_info(proposals)').some(row=>row.name==='applied_indices')) store.db.run("ALTER TABLE proposals ADD COLUMN applied_indices TEXT NOT NULL DEFAULT '[]'");
    if (!store.all('PRAGMA table_info(proposals)').some(row=>row.name==='message_id')) store.db.run("ALTER TABLE proposals ADD COLUMN message_id TEXT");
    const migratingLanes=!store.one("SELECT name FROM sqlite_master WHERE type='table' AND name='lanes'");
    if(migratingLanes&&bytes&&!fs.existsSync(file+'.before-lanes-0.2.0.sqlite'))fs.writeFileSync(file+'.before-lanes-0.2.0.sqlite',bytes,{mode:0o600});
    store.db.run('CREATE TABLE IF NOT EXISTS lanes(project_id TEXT NOT NULL REFERENCES projects(id),id TEXT NOT NULL,name TEXT NOT NULL,color TEXT NOT NULL,is_done INTEGER NOT NULL,position INTEGER NOT NULL,PRIMARY KEY(project_id,id))');
    if(!store.all('PRAGMA table_info(projects)').some(row=>row.name==='lane_version'))store.db.run('ALTER TABLE projects ADD COLUMN lane_version INTEGER NOT NULL DEFAULT 1');
    for(const project of store.all('SELECT id FROM projects'))store.ensureLanes(project.id);
    if(!store.all('PRAGMA table_info(proposals)').some(row=>row.name==='lane_version'))store.db.run('ALTER TABLE proposals ADD COLUMN lane_version INTEGER');
    if(!store.one("SELECT name FROM sqlite_master WHERE type='table' AND name='task_positions'")&&bytes&&!fs.existsSync(file+'.before-order-0.7.4.sqlite'))fs.writeFileSync(file+'.before-order-0.7.4.sqlite',bytes,{mode:0o600});
    store.db.run('CREATE TABLE IF NOT EXISTS task_positions(task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,position INTEGER NOT NULL); INSERT OR IGNORE INTO task_positions(task_id,position) SELECT id,ROW_NUMBER() OVER(ORDER BY created_at,rowid) FROM tasks');
    store.db.run("UPDATE runs SET status='interrupted' WHERE status='running'");
    if (!store.one('SELECT id FROM projects LIMIT 1')) {
      store.db.run('INSERT INTO projects(id,name,color) VALUES(?,?,?)', ['inbox','マイタスク','#46735f']);
      store.ensureLanes('inbox');
      if (seed) {
        store.insertTask('inbox', {title:'週末の引っ越し準備',notes:'平日は1日30分ずつ進めたい。AIに相談して、小さく分けてみましょう。',priority:'high'});
        store.insertTask('inbox', {title:'読みたい本をリストアップ',notes:'気になっている本を3冊選ぶ。',priority:'normal'});
        store.insertTask('inbox', {title:'来週の予定を見直す',estimate_minutes:15});
      }
    }
    store.repairSlackAliases();
    store.flush(); return store;
  }
  constructor(SQL, file, bytes) {this.SQL=SQL;this.file=file;this.db=new SQL.Database(bytes);this.saved=bytes;}
  all(sql, args = []) {const s=this.db.prepare(sql);try{s.bind(args);const rows=[];while(s.step())rows.push(s.getAsObject());return rows;}finally{s.free();}}
  one(sql,args=[]) {return this.all(sql,args)[0] ?? null;}
  run(sql,args=[]) {this.db.run(sql,args);}
  flush() {const bytes=this.db.export();const tmp=this.file+'.tmp';fs.writeFileSync(tmp,bytes,{mode:0o600});fs.renameSync(tmp,this.file);this.saved=bytes;this.db.run('PRAGMA foreign_keys=ON');}
  transaction(fn) {this.db.run('BEGIN IMMEDIATE');try{const value=fn();this.db.run('COMMIT');this.flush();return value;}catch(error){try{this.db.run('ROLLBACK');}catch{}if(this.saved){this.db.close();this.db=new this.SQL.Database(this.saved);this.db.run('PRAGMA foreign_keys=ON');}throw error;}}
  insertTask(projectId, data, parentId=null) {
    const id=randomUUID(), time=now();
    this.run('INSERT INTO tasks(id,project_id,parent_id,title,notes,due_date,estimate_minutes,priority,status,created_at,updated_at,epic,subtask_done) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [id,projectId,parentId,data.title,data.notes??'',data.due_date??null,data.estimate_minutes??null,data.priority??'normal',(parentId?this.defaultStatus(projectId):data.status??this.defaultStatus(projectId)),time,time,data.epic??'',parentId?data.subtask_done??0:0]);
    this.run('INSERT INTO task_positions(task_id,position) VALUES(?,(SELECT COALESCE(MAX(position),0)+1 FROM task_positions))',[id]);
    return this.task(id);
  }
  orcaSessions(taskId) {
    return this.all('SELECT session_id AS id,title FROM orca_sessions WHERE task_id=? ORDER BY rowid',[taskId]);
  }
  setOrcaSession(taskId,id,title) {
    const task=this.task(taskId);
    if(!task||task.deleted)throw new Error('タスクが見つかりません。');
    return this.transaction(()=>{
      if(title===null)this.run('DELETE FROM orca_sessions WHERE task_id=? AND session_id=?',[taskId,id]);
      else this.run('INSERT INTO orca_sessions VALUES(?,?,?) ON CONFLICT(task_id,session_id) DO UPDATE SET title=excluded.title',[taskId,id,title]);
      return this.orcaSessions(taskId);
    });
  }
  task(id) {return this.one('SELECT * FROM tasks WHERE id=?',[id]);}
  tasks(projectId) {return this.all('SELECT t.* FROM tasks t LEFT JOIN task_positions p ON p.task_id=t.id WHERE t.project_id=? AND t.deleted=0 ORDER BY COALESCE(p.position,t.rowid),t.created_at,t.rowid',[projectId]);}
  project(id) {if(!this.one('SELECT id FROM projects WHERE id=?',[id]))throw new Error('プロジェクトが見つかりません。');}
  change(projectId,label,before,after,proposalId=null) {const id=randomUUID();this.run('INSERT INTO changes VALUES(?,?,?,?,?,?,0,?)',[id,projectId,label,JSON.stringify(before),JSON.stringify(after),proposalId,now()]);return id;}
  addTask(input, requestId=null) {
    this.project(input.projectId);if(input.parentId&&input.status!=null)throw new Error('サブタスクにステータスは設定できません。'); const data=fields(input,{statusIds:this.statusIds(input.projectId)});
    if(input.parentId){const parent=this.task(input.parentId);if(!parent||parent.deleted||parent.project_id!==input.projectId)throw new Error('親タスクが見つかりません。');}
    return this.transaction(()=>{
      const task=this.insertTask(input.projectId,data,input.parentId??null);
      if(requestId)this.run('INSERT INTO codex_task_receipts VALUES(?)',[requestId]);
      this.change(input.projectId,requestId?'Codex CLIからタスクを追加':'タスクを追加',[],[task]);
      return task;
    });
  }
  originalSlackNotes(taskId) {
    return this.one(`SELECT json_extract(j.value,'$.notes') AS notes FROM changes c,json_each(c.after_json) j
      WHERE c.label LIKE 'Slackから%件を追加' AND json_extract(j.value,'$.id')=? LIMIT 1`,[taskId])?.notes;
  }
  repairSlackAliases() {
    // Older imports could append unrelated permalinks to one task on a duplicate item_id.
    const conflicts=this.all('SELECT task_id FROM slack_imports GROUP BY task_id HAVING COUNT(DISTINCT permalink)>1');
    for(const {task_id} of conflicts){
      const original=safePermalink(this.originalSlackNotes(task_id)?.match(/\n\nSlack: (https:\/\/[^\s]+)\nチャンネル:[^]*$/)?.[1]);
      const links=this.all('SELECT permalink FROM slack_imports WHERE task_id=?',[task_id]);
      if(!original||!links.some(row=>row.permalink===original))continue;
      for(const {permalink} of links){
        if(safePermalink(permalink)&&new URL(permalink).pathname!==new URL(original).pathname)
          this.run('DELETE FROM slack_imports WHERE task_id=? AND permalink=?',[task_id,permalink]);
      }
    }
  }
  slackItemReference(item) {
    if(safeItemId(item.itemId))return itemBodyReference(item.itemId,item.body);
    return /^@local:[a-f0-9-]{36}$/.test(item.key??'')?item.key:null;
  }
  slackImportRecord(item) {
    const select='SELECT t.id AS task_id,t.project_id,t.deleted,p.name AS project_name FROM tasks t JOIN projects p ON p.id=t.project_id';
    const permalink=safePermalink(item.permalink);
    if(permalink){
      const linked=this.one(select+' JOIN slack_imports s ON s.task_id=t.id WHERE s.permalink=?',[permalink]);
      if(linked)return linked;
    }
    const reference=this.slackItemReference(item);
    if(!reference)return null;
    // A weaker reference must never override a different Slack permalink.
    const byReference=select+` JOIN slack_item_imports s ON s.task_id=t.id WHERE s.item_id=?
      AND (? IS NULL OR NOT EXISTS (SELECT 1 FROM slack_imports l WHERE l.task_id=t.id))`;
    const found=this.one(byReference,[reference,permalink]);
    if(found||!item.itemId)return found;
    // Older releases stored the bare item_id. Confirm the original post via its saved notes.
    const legacy=this.one(byReference,[item.itemId,permalink]);
    if(!legacy)return null;
    const notes=this.originalSlackNotes(legacy.task_id)??this.task(legacy.task_id)?.notes;
    const marker=notes?.lastIndexOf('\n\nSlack: ');
    const suffix=marker>=0?notes.slice(marker):'\n\nSlack item_id: '+item.itemId;
    return notes===slackNotes(item.body.trim(),suffix)?legacy:null;
  }

  slackCandidates(items) {
    return items.map(item=>{
      const imported=this.slackImportRecord(item);
      return {...item,imported:imported?{taskId:imported.task_id,projectId:imported.project_id,projectName:imported.project_name,archived:Boolean(imported.deleted)}:null};
    });
  }
  importSlack({projectId,status,items,draft}) {
    this.project(projectId);if(!this.statusIds(projectId).includes(status))throw new Error('追加先のレーンを選び直してください。');
    if(!Array.isArray(items)||!items.length||items.length>100)throw new Error('追加するメッセージを1〜100件選んでください。');
    if(draft&&items.length!==1)throw new Error('編集できるSlackタスクは1件ずつです。');
    const seen=new Set(),validated=[];
    for(const item of items){
      const permalink=safePermalink(item.permalink),itemId=safeItemId(item.itemId);
      if(item.permalink!=null&&!permalink)throw new Error('Slackのリンクが不正です。');
      if(permalink)sourceKey(item.teamId,item.channelId,item.ts);
      const key=permalink??this.slackItemReference({...item,itemId})??'@local:'+randomUUID();
      if(seen.has(key))continue;
      seen.add(key);
      const title=text(draft?.title??item.title,'タスク名',300);
      const body=draft?text(draft.notes,'メモ',9500,true):text(item.body,'メッセージ',40000);
      const reference=permalink?'Slack: '+permalink:itemId?'Slack item_id: '+itemId:'';
      const details=permalink?'\nチャンネル: '+String(item.channelName??item.channelId).slice(0,100)+' / 投稿者: '+String(item.author??'不明').slice(0,100)+'\n投稿日時: '+new Date(Number(item.ts)*1000).toISOString():'';
      const suffix=reference?'\n\n'+reference+details:'';
      const notes=slackNotes(body,suffix);
      validated.push({...item,key,title,notes,permalink,itemId});
    }
    return this.transaction(()=>{
      const tasks=[],skipped=[];
      for(const item of validated){
        const old=this.slackImportRecord(item);
        const task=old?null:this.insertTask(projectId,{title:item.title,notes:item.notes,status});
        const taskId=old?.task_id??task.id;
        const reference=this.slackItemReference(item);
        if(reference)this.run('INSERT OR IGNORE INTO slack_item_imports VALUES(?,?)',[reference,taskId]);
        if(item.permalink)this.run('INSERT OR IGNORE INTO slack_imports VALUES(?,?,?,?,?,?)',[item.teamId,item.channelId,item.ts,taskId,item.permalink,now()]);
        if(task)tasks.push(task);else skipped.push(taskId);
      }
      const changeId=tasks.length?this.change(projectId,'Slackから'+tasks.length+'件を追加',[],tasks):null;
      return {added:tasks.length,skipped:skipped.length,taskIds:tasks.map(t=>t.id),changeId};
    });
  }
  googleItemState(account,key) {
    const row=this.one('SELECT g.state,t.id AS taskId,t.project_id AS projectId,t.deleted FROM google_items g LEFT JOIN tasks t ON t.id=g.task_id WHERE account_id=? AND source_key=?',[account??'',key]);
    return {localState:row?.state??'new',imported:row?.taskId?{taskId:row.taskId,projectId:row.projectId,archived:Boolean(row.deleted)}:null};
  }
  markGoogleItem(account,key,state,item=null) {
    if(!account||!['new','later','done'].includes(state)||typeof key!=='string'||key.length>500)throw new Error('確認状況を選び直してください。');
    const snapshot=item?JSON.stringify(Object.fromEntries(['key','service','resource','title','sender','spaceName','spaceLabel','time','summary','url'].filter(k=>item[k]!==undefined).map(k=>[k,item[k]]))):null;
    this.transaction(()=>this.run('INSERT INTO google_items(account_id,source_key,state,snapshot) VALUES(?,?,?,?) ON CONFLICT(account_id,source_key) DO UPDATE SET state=excluded.state,snapshot=COALESCE(excluded.snapshot,google_items.snapshot)',[account,key,state,snapshot]));
  }
  googleSavedItems(account) {
    return this.all("SELECT snapshot FROM google_items WHERE account_id=? AND state IN ('later','done') AND snapshot IS NOT NULL",[account??'']).flatMap(row=>{try{return [JSON.parse(row.snapshot)];}catch{return [];}});
  }
  importGoogle({account,key,projectId,title,dueDate,item}) {
    item={...item,key};
    this.project(projectId);title=text(title??item.title,'タスク名',300);
    if(!account||typeof key!=='string'||!['gmail','calendar','chat'].includes(item.service))throw new Error('Googleの項目を選び直してください。');
    const reference='\n\n'+({gmail:'Gmail',calendar:'Google Calendar',chat:'Google Chat'}[item.service])+': '+(item.url??'')+'\n'+String(item.sender??'');
    const notes=String(item.body??item.summary??'').slice(0,10000-reference.length)+reference;
    return this.transaction(()=>{
      const old=this.googleItemState(account,key).imported;
      if(old)return {...old,added:false};
      const status=this.lanes(projectId).find(l=>!l.is_done)?.id;
      const task=this.insertTask(projectId,fields({title,notes,status,...(dueDate===undefined?{}:{dueDate})},{statusIds:this.statusIds(projectId)}));
      this.run('INSERT INTO google_items(account_id,source_key,state,task_id) VALUES(?,?,?,?) ON CONFLICT(account_id,source_key) DO UPDATE SET task_id=excluded.task_id,state=excluded.state',[account,key,'done',task.id]);
      this.run('UPDATE google_items SET snapshot=? WHERE account_id=? AND source_key=?',[JSON.stringify(Object.fromEntries(['key','service','resource','title','sender','spaceName','spaceLabel','time','summary','url'].filter(k=>item[k]!==undefined).map(k=>[k,item[k]]))),account,key]);
      this.change(projectId,'Googleの連絡からタスクを追加',[],[task]);
      return {taskId:task.id,projectId,added:true,archived:false};
    });
  }
  raindropImportRecord(account,id){
    const row=this.one('SELECT t.id AS taskId,t.project_id AS projectId,t.deleted FROM raindrop_imports r JOIN tasks t ON t.id=r.task_id WHERE r.account_id=? AND r.bookmark_id=?',[account,id]);
    return row?{taskId:row.taskId,projectId:row.projectId,archived:Boolean(row.deleted)}:null;
  }
  importRaindrop({account,item,projectId,title,notes}){
    this.project(projectId);
    if(!account||!Number.isSafeInteger(item?.id)||item.id<=0)throw new Error('Raindropの項目を選び直してください。');
    const {safeLink}=require('./note-links.cjs'),url=safeLink(item.url);
    if(!url||url.length>4000||new URL(url).username||new URL(url).password)throw new Error('このブックマークには有効なリンクがありません。');
    title=text(title??item.title,'タスク名',300);
    const reference='\n\nRaindrop: '+url+'\nコレクション: '+String(item.collectionName??'').slice(0,200)+'\nタグ: '+(item.tags??[]).slice(0,30).map(t=>String(t).slice(0,100)).join(', ');
    const body=text(notes??[item.excerpt,item.note].filter(Boolean).join('\n\n'),'メモ',9000,true);
    return this.transaction(()=>{
      const old=this.raindropImportRecord(account,item.id);if(old)return {...old,added:false};
      const task=this.insertTask(projectId,{title,notes:body.slice(0,10000-reference.length)+reference});
      this.run('INSERT INTO raindrop_imports VALUES(?,?,?)',[account,item.id,task.id]);
      this.change(projectId,'Raindropからタスクを追加',[],[task]);
      return {taskId:task.id,projectId,archived:false,added:true};
    });
  }
  readingImportRecord(id){
    const row=this.one('SELECT t.id AS taskId,t.project_id AS projectId,t.deleted FROM reading_imports r JOIN tasks t ON t.id=r.task_id WHERE r.reading_id=?',[id]);
    return row?{taskId:row.taskId,projectId:row.projectId,archived:Boolean(row.deleted)}:null;
  }
  importReading({item,projectId,title,notes}){
    this.project(projectId);if(!Number.isSafeInteger(item?.id)||item.id<1)throw new Error('Reading Listの項目を選び直してください。');
    title=text(title??item.title,'タスク名',300);
    const body=text(notes??String(item.body??'').slice(0,9000),'メモ',9000,true);
    const reference='\n\nReading List #'+item.id+': '+String(item.title).slice(0,300)+(item.url?'\n'+item.url:'');
    return this.transaction(()=>{
      const old=this.readingImportRecord(item.id);if(old)return {...old,added:false};
      const task=this.insertTask(projectId,{title,notes:body.slice(0,10000-reference.length)+reference});
      this.run('INSERT INTO reading_imports VALUES(?,?)',[item.id,task.id]);
      this.change(projectId,'Reading Listからタスクを追加',[],[task]);
      return {taskId:task.id,projectId,archived:false,added:true};
    });
  }
  updateTask(input, requestId=null) {
    const old=this.task(input.id);if(!old||old.deleted)throw new Error('タスクが見つかりません。');
    if(old.version!==input.version)throw new Error('別の操作で更新されています。最新の内容を確認してください。');
    if(old.parent_id&&input.status!=null)throw new Error('サブタスクにステータスは設定できません。');
    const data=fields(input,{partial:true,statusIds:this.statusIds(old.project_id)});
    if(Object.hasOwn(input,'subtaskDone')){
      if(!old.parent_id||typeof input.subtaskDone!=='boolean')throw new Error('サブタスクの完了状態を確認してください。');
      data.subtask_done=Number(input.subtaskDone);
    }
    return this.transaction(()=>{
      if(requestId){
        this.run('INSERT INTO codex_task_receipts VALUES(?)',[requestId]);
        if(Object.entries(data).every(([key,value])=>old[key]===value))return old;
      }
      this.updateRow(old.id,data);
      const after=this.task(old.id);
      this.change(old.project_id,'タスクを編集',[old],[after]);
      return after;
    });
  }
  moveTask({id,version,status,beforeId=null}) {
    const old=this.task(id);if(!old||old.deleted||old.parent_id)throw new Error('移動する親タスクが見つかりません。');
    if(old.version!==version)throw new Error('別の操作で更新されています。最新の内容を確認してください。');
    if(!this.statusIds(old.project_id).includes(status))throw new Error('移動先のレーンが見つかりません。');
    const rows=this.tasks(old.project_id).filter(t=>!t.parent_id&&t.status===status&&t.id!==id);
    const index=beforeId===null?rows.length:rows.findIndex(t=>t.id===beforeId);
    if(index<0)throw new Error('挿入先のタスクが変更されました。最新の内容を確認してください。');
    rows.splice(index,0,old);
    return this.transaction(()=>{
      if(old.status!==status){this.updateRow(id,{status});this.change(old.project_id,'タスクを移動',[old],[this.task(id)]);}
      rows.forEach((t,i)=>this.run('INSERT OR REPLACE INTO task_positions(task_id,position) VALUES(?,?)',[t.id,i+1]));
      return this.task(id);
    });
  }
  updateRow(id, data) {const keys=Object.keys(data);if(!keys.length)return;this.run(`UPDATE tasks SET ${keys.map(k=>`${k}=?`).join(',')},version=version+1,updated_at=? WHERE id=?`,[...keys.map(k=>data[k]),now(),id]);}
  archiveTask(input) {
    const root=this.task(input.id);if(!root||root.deleted||root.version!==input.version)throw new Error('タスクが更新されています。再度確認してください。');
    const rows=this.tasks(root.project_id),ids=new Set([root.id]);let changed=true;
    while(changed){changed=false;for(const t of rows)if(ids.has(t.parent_id)&&!ids.has(t.id)){ids.add(t.id);changed=true;}}
    const before=rows.filter(t=>ids.has(t.id));
    return this.transaction(()=>{for(const t of before)this.updateRow(t.id,{deleted:1});this.change(root.project_id,'タスクをアーカイブ',before,before.map(t=>this.task(t.id)));});
  }
  addProject(name) {name=text(name,'プロジェクト名',60);return this.transaction(()=>{const id=randomUUID();this.run('INSERT INTO projects(id,name,color) VALUES(?,?,?)',[id,name,'#b18059']);this.ensureLanes(id);return id;});}
  ensureLanes(projectId) {
    if(!this.lanes(projectId).length){
      DEFAULT_LANES.forEach((lane,i)=>this.run('INSERT INTO lanes VALUES(?,?,?,?,?,?)',[projectId,lane.id,lane.name,lane.color,lane.is_done,i]));
      for(const row of this.all('SELECT DISTINCT status FROM tasks WHERE project_id=? AND parent_id IS NULL',[projectId]))if(!this.statusIds(projectId).includes(row.status))this.run('INSERT INTO lanes VALUES(?,?,?,?,?,?)',[projectId,row.status,row.status.slice(0,32),'slate',0,this.lanes(projectId).length]);
    }
  }
  lanes(projectId){return this.all('SELECT id,name,color,is_done,position FROM lanes WHERE project_id=? ORDER BY position',[projectId]);}
  statusIds(projectId){return this.lanes(projectId).map(l=>l.id);}
  defaultStatus(projectId){return this.lanes(projectId).find(l=>!l.is_done)?.id??'todo';}
  saveLanes({projectId,version,lanes:rows,moves={}}) {
    this.project(projectId);
    if(this.one('SELECT lane_version FROM projects WHERE id=?',[projectId]).lane_version!==version)throw new Error('レーンが他の操作で更新されています。設定を開き直してください。');
    const {lanes,idMap,removed}=normalizeLanes(rows,this.lanes(projectId));
    const valid=new Set(lanes.map(l=>l.id));
    const mappings=removed.map(lane=>{
      const count=this.one('SELECT COUNT(*) AS count FROM tasks WHERE project_id=? AND parent_id IS NULL AND status=?',[projectId,lane.id]).count;
      const target=idMap.get(moves[lane.id]);
      if(count&&!valid.has(target))throw new Error(`「${lane.name}」のタスクの移動先を選んでください。`);
      return {id:lane.id,target,count};
    });
    return this.transaction(()=>{
      for(const lane of lanes)this.run('INSERT OR REPLACE INTO lanes VALUES(?,?,?,?,?,?)',[projectId,lane.id,lane.name,lane.color,lane.is_done,lane.position]);
      for(const mapping of mappings){
        if(mapping.count)this.run('UPDATE tasks SET status=?,version=version+1,updated_at=? WHERE project_id=? AND parent_id IS NULL AND status=?',[mapping.target,now(),projectId,mapping.id]);
        this.run('DELETE FROM lanes WHERE project_id=? AND id=?',[projectId,mapping.id]);
      }
      this.run('UPDATE projects SET lane_version=lane_version+1 WHERE id=?',[projectId]);
      return this.lanes(projectId);
    });
  }
  settings() {return Object.fromEntries(this.all('SELECT * FROM settings').map(row=>[row.key,JSON.parse(row.value)]));}
  setSettings(data) {return this.transaction(()=>{for(const [key,value]of Object.entries(data))this.run('INSERT OR REPLACE INTO settings VALUES(?,?)',[key,JSON.stringify(value)]);return this.settings();});}
  scopeTasks(projectId,taskId=null) {
    this.project(projectId);const rows=this.tasks(projectId);
    if(!taskId)return rows;
    if(typeof taskId!=='string'||!rows.some(t=>t.id===taskId))throw new Error('相談対象のタスクが見つかりません。');
    const ids=new Set([taskId]);let changed=true;
    while(changed){changed=false;for(const t of rows)if(ids.has(t.parent_id)&&!ids.has(t.id)){ids.add(t.id);changed=true;}}
    return rows.filter(t=>ids.has(t.id));
  }
  parentContext(projectId,taskId) {
    if(!taskId)return [];
    const rows=new Map(this.tasks(projectId).map(t=>[t.id,t]));let current=rows.get(taskId);const result=[],seen=new Set([taskId]);
    while(current?.parent_id&&result.length<32){current=rows.get(current.parent_id);if(!current||seen.has(current.id))break;seen.add(current.id);result.unshift({id:current.id,title:current.title,notes:current.notes});}
    return result;
  }
  conversation(projectId,mode,scopeTaskId=null) {
    this.project(projectId);if(scopeTaskId)this.scopeTasks(projectId,scopeTaskId);
    const scope=scopeTaskId??'';
    if(typeof scope!=='string')throw new Error('相談の範囲が不正です。');
    let row=this.one('SELECT * FROM conversations WHERE project_id=? AND mode=? AND scope_task_id=?',[projectId,mode,scope]);
    if(!row){const id=randomUUID();this.transaction(()=>this.run('INSERT INTO conversations(id,project_id,mode,thread_id,scope_task_id) VALUES(?,?,?,NULL,?)',[id,projectId,mode,scope]));row=this.one('SELECT * FROM conversations WHERE id=?',[id]);}
    return row;
  }
  setThread(id,threadId) {this.transaction(()=>this.run('UPDATE conversations SET thread_id=? WHERE id=?',[threadId,id]));}
  resetThread(projectId,mode,scopeTaskId=null) {const c=this.conversation(projectId,mode,scopeTaskId);this.setThread(c.id,null);return c.id;}
  message(conversationId,role,body) {const id=randomUUID();this.run('INSERT INTO messages VALUES(?,?,?,?,?)',[id,conversationId,role,body,now()]);return id;}
  createRun(id,conversationId,userText) {this.transaction(()=>{this.message(conversationId,'user',userText);this.run('INSERT INTO runs VALUES(?,?,?,?)',[id,conversationId,'running',now()]);});}
  finishRun(id,conversation,output,snapshot,status='completed',laneVersion=null) {
    return this.transaction(()=>{this.run('UPDATE runs SET status=? WHERE id=?',[status,id]);if(status!=='completed'){this.message(conversation.id,'error',output.message);return null;}
      if(conversation.scope_task_id)this.scopeTasks(conversation.project_id,conversation.scope_task_id);
      const currentLaneVersion=this.one('SELECT lane_version FROM projects WHERE id=?',[conversation.project_id]).lane_version;
      if(laneVersion!==null&&laneVersion!==currentLaneVersion)throw new Error('相談中にレーン設定が変更されました。最新の設定でもう一度相談してください。');
      const ops=validateProposal(output,snapshot,this.statusIds(conversation.project_id),{scopeTaskId:conversation.scope_task_id||null});for(const op of ops)if(op.type==='create_task'&&!op.parentId&&!op.fields.status)op.fields.status=this.defaultStatus(conversation.project_id);const messageId=this.message(conversation.id,'assistant',output.message);
      if(!ops.length)return null;const proposalId=randomUUID();
      this.run('INSERT INTO proposals(id,conversation_id,project_id,message,operations,snapshot,status,created_at,message_id,lane_version) VALUES(?,?,?,?,?,?,?,?,?,?)',[proposalId,conversation.id,conversation.project_id,output.message,JSON.stringify(ops),JSON.stringify(snapshot),'pending',now(),messageId,currentLaneVersion]);return proposalId;
    });
  }
  withoutSubtaskStatus(op,validate=true) {
    const isSubtask=op.type==='create_task'?Boolean(op.parentId):Boolean(this.task(op.taskId)?.parent_id);
    if(!isSubtask)return op;
    const fields={...op.fields};delete fields.status;
    if(validate&&op.type==='update_task'&&!Object.keys(fields).length)throw new Error('この変更案はサブタスクの旧ステータスです。見送るか、もう一度相談してください。');
    return {...op,fields};
  }
  applyProposal(id,indices) {
    const p=this.one('SELECT * FROM proposals WHERE id=?',[id]);if(!p||p.status!=='pending')throw new Error('この提案は適用済みか、取り消されています。');
    if(p.lane_version!==null&&p.lane_version!==this.one('SELECT lane_version FROM projects WHERE id=?',[p.project_id]).lane_version)throw new Error('レーン設定が変更されています。最新の設定でもう一度相談してください。');
    const scope=this.one('SELECT scope_task_id FROM conversations WHERE id=?',[p.conversation_id])?.scope_task_id;
    if(scope)this.scopeTasks(p.project_id,scope);
    const ops=JSON.parse(p.operations).map(op=>this.withoutSubtaskStatus(op)),snapshot=JSON.parse(p.snapshot);
    if(!Array.isArray(indices)||!indices.length||new Set(indices).size!==indices.length||indices.some(i=>!Number.isInteger(i)||!ops[i]))throw new Error('反映する操作を選んでください。');
    return this.transaction(()=>{
      const before=[],after=[],seen=new Set();
      for(const i of indices){const status=ops[i].fields.status;if(status&&!this.statusIds(p.project_id).includes(status))throw new Error('提案のレーンが変更または削除されています。もう一度相談してください。');}
      for(const i of indices){const op=ops[i];const target=op.taskId??op.parentId;
        if(target){const expected=snapshot.find(t=>t.id===target),current=this.task(target);if(!expected||!current||current.deleted||current.project_id!==p.project_id||current.version!==expected.version)throw new Error('相談後にタスクが変更されました。最新の内容でもう一度相談してください。');}
      }
      for(const i of indices){const op=ops[i];if(op.type==='create_task'){after.push(this.insertTask(p.project_id,op.fields,op.parentId));}
        else {if(!seen.has(op.taskId)){before.push(this.task(op.taskId));seen.add(op.taskId);}this.updateRow(op.taskId,op.fields);}}
      for(const id of seen)after.push(this.task(id));
      this.run("UPDATE proposals SET status='applied',applied_indices=? WHERE id=?",[JSON.stringify(indices),p.id]);
      this.message(p.conversation_id,'system',`${indices.length}件の変更をタスクに反映しました。`);
      return this.change(p.project_id,`AIの変更案 ${indices.length}件を反映`,before,after,p.id);
    });
  }
  dismissProposal(id) {return this.transaction(()=>{this.run("UPDATE proposals SET status='dismissed' WHERE id=? AND status='pending'",[id]);});}
  undo(id) {
    const c=this.one('SELECT * FROM changes WHERE id=?',[id]);if(!c||c.undone)throw new Error('この操作はすでに元に戻されています。');
    const before=JSON.parse(c.before_json),after=JSON.parse(c.after_json),oldIds=new Set(before.map(t=>t.id));
    return this.transaction(()=>{
      for(const expected of after){const current=this.task(expected.id);if(!current||current.version!==expected.version||JSON.stringify(current)!==JSON.stringify({...expected,epic:expected.epic??'',subtask_done:expected.subtask_done??0}))throw new Error('後から編集されています。その変更を先に元に戻してください。');}
      const inserted=after.filter(t=>!oldIds.has(t.id));const insertedIds=new Set(inserted.map(t=>t.id));
      for(const t of inserted){const children=this.all('SELECT id FROM tasks WHERE parent_id=?',[t.id]);if(children.some(child=>!insertedIds.has(child.id)))throw new Error('追加後に子タスクが作られています。先に子タスクを整理してください。');}
      for(const t of inserted.reverse())this.run('DELETE FROM tasks WHERE id=?',[t.id]);
      for(const t of before){if(!t.parent_id&&!this.statusIds(c.project_id).includes(t.status))throw new Error('元のレーンが削除されているため、この変更は元に戻せません。');}
      for(const t of before){const keys=Object.keys(t).filter(k=>k!=='id');this.run(`UPDATE tasks SET ${keys.map(k=>`${k}=?`).join(',')} WHERE id=?`,[...keys.map(k=>t[k]),t.id]);}
      this.run('UPDATE changes SET undone=1 WHERE id=?',[id]);if(c.proposal_id)this.run("UPDATE proposals SET status='undone' WHERE id=?",[c.proposal_id]);
    });
  }
  state(projectId,mode,scopeTaskId=null) {
    const projects=this.all('SELECT * FROM projects ORDER BY rowid');projectId=projectId??projects[0].id;const c=this.conversation(projectId,mode,scopeTaskId);
    const counts=this.all('SELECT o.task_id,COUNT(*) AS count FROM orca_sessions o JOIN tasks t ON t.id=o.task_id WHERE t.project_id=? AND t.deleted=0 GROUP BY o.task_id',[projectId]);
    const sessionCounts=new Map(counts.map(row=>[row.task_id,row.count]));
    const tasks=this.tasks(projectId).map(task=>{
      task.orcaSessionCount=sessionCounts.get(task.id)??0;
      if(task.parent_id)delete task.status;
      return task;
    });
    return {projects,projectId,scopeTaskId:scopeTaskId??null,parentContext:this.parentContext(projectId,scopeTaskId),lanes:this.lanes(projectId),laneVersion:projects.find(p=>p.id===projectId).lane_version,laneUsage:Object.fromEntries(this.all('SELECT status,COUNT(*) AS count FROM tasks WHERE project_id=? AND parent_id IS NULL GROUP BY status',[projectId]).map(row=>[row.status,row.count])),tasks,settings:{mode:'demo',model:'',...this.settings()},conversationId:c.id,
      messages:this.all('SELECT * FROM messages WHERE conversation_id=? ORDER BY rowid',[c.id]),
      proposals:this.all('SELECT * FROM proposals WHERE conversation_id=? ORDER BY rowid DESC LIMIT 12',[c.id]).map(p=>({...p,operations:JSON.parse(p.operations).map(op=>this.withoutSubtaskStatus(op,false)),appliedIndices:JSON.parse(p.applied_indices??'[]'),snapshot:undefined})),
      history:this.all('SELECT id,label,undone,created_at FROM changes WHERE project_id=? ORDER BY rowid DESC LIMIT 8',[projectId])};
  }
  exportProject(projectId){
    this.project(projectId);
    const tasks=this.all('SELECT t.* FROM tasks t LEFT JOIN task_positions p ON p.task_id=t.id WHERE t.project_id=? ORDER BY COALESCE(p.position,t.rowid),t.created_at,t.rowid',[projectId]).map(t=>{if(t.parent_id)delete t.status;return t;});
    return {project:this.one('SELECT * FROM projects WHERE id=?',[projectId]),lanes:this.lanes(projectId),tasks};
  }
  exportBackup(exportedAt=new Date().toISOString()){
    return {format:'maruta-todo-backup',version:1,exportedAt,projects:this.all('SELECT id FROM projects ORDER BY rowid').map(p=>this.exportProject(p.id))};
  }
  importJSON(value){
    const plan=prepareImport(value);
    return this.transaction(()=>{
      const ids=[],names=new Set(this.all('SELECT name FROM projects').map(p=>p.name));
      for(const p of plan.projects){
        const id=randomUUID(),laneMap=new Map(p.lanes.map(l=>[l.id,randomUUID()])),taskMap=new Map();
        let name=p.name.slice(0,48)+'（インポート）',n=2;
        while(names.has(name))name=p.name.slice(0,43)+'（インポート '+n+++'）';names.add(name);
        this.run('INSERT INTO projects(id,name,color) VALUES(?,?,?)',[id,name,p.color]);ids.push(id);
        p.lanes.forEach((l,i)=>this.run('INSERT INTO lanes VALUES(?,?,?,?,?,?)',[id,laneMap.get(l.id),l.name,l.color,l.is_done,i]));
        for(const t of p.ordered){
          const task=this.insertTask(id,{...t.data,...t.parentId?{}:{status:laneMap.get(t.data.status)}},t.parentId?taskMap.get(t.parentId):null);taskMap.set(t.id,task.id);
          this.run('UPDATE tasks SET deleted=?,created_at=?,updated_at=? WHERE id=?',[t.deleted,t.createdAt??task.created_at,t.updatedAt??task.updated_at,task.id]);
        }
        p.tasks.forEach((t,i)=>this.run('UPDATE task_positions SET position=? WHERE task_id=?',[i+1,taskMap.get(t.id)]));
      }
      return {...plan.summary,projectIds:ids};
    });
  }
  close(){this.db.close();}
}
module.exports={Store};

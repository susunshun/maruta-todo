'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {Store}=require('../electron/store.cjs');
const {SlackClient,SlackVault,SlackService,normalizeMessage,safePermalink}=require('../electron/slack.cjs');
const token='xoxp-test-only-not-a-real-token';
const identity={teamId:'TTEST',userId:'UTEST',teamName:'テストのチーム',userName:'test-user'};
const message=(n=1)=>({text:`資料の確認 ${n}\n<https://example.com|資料> &amp; 次の作業`,user:'UAUTHOR',ts:`179380000${n}.000001`,permalink:`https://example.slack.com/archives/CTEST/p179380000${n}000001`,channel:{id:'CTEST',name:'project'}});
function response(body,status=200,headers={}){return {ok:status>=200&&status<300,status,headers:{get:name=>headers[name.toLowerCase()]??null},json:async()=>body};}
function backend(){const calls=[];let fail=null;const fetchImpl=async(url,options)=>{calls.push({url,options});if(fail)return fail(url,options);if(url.endsWith('/auth.test'))return response({ok:true,team_id:identity.teamId,user_id:identity.userId,team:identity.teamName,user:identity.userName});const page=Number(new URLSearchParams(options.body).get('page'));return response({ok:true,messages:{matches:page===1?[message(1),message(1)]:[message(2)],pagination:{page_count:2,total_count:3}}});};return {calls,fetchImpl,set fail(fn){fail=fn;}};}
function vault(){let data=null;return {read:async()=>data,write:async value=>{data=value;},remove:()=>{data=null;},get data(){return data;}};}
async function fixture(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-slack-'));const file=path.join(dir,'test.sqlite');const store=await Store.open(file,{seed:false});t.after(()=>{store.close();fs.rmSync(dir,{recursive:true,force:true});});return {store,file,dir};}
test('Slack requests only official auth and fixed saved search; token stays in Authorization',async()=>{const b=backend(),client=new SlackClient(token,{fetchImpl:b.fetchImpl});assert.deepEqual(await client.identify(),identity);await client.saved(2);const call=b.calls[1],params=new URLSearchParams(call.options.body);assert.equal(call.url,'https://slack.com/api/search.messages');assert.equal(params.get('query'),'is:saved');assert.equal(params.get('page'),'2');assert.equal(params.get('count'),'50');assert.equal(call.options.headers.Authorization,`Bearer ${token}`);assert.equal(call.options.redirect,'error');assert.ok(!call.options.body.includes(token));await assert.rejects(client.call('stars.remove'),/許可/);await assert.rejects(client.saved(101),/ページ/);assert.throws(()=>new SlackClient('xoxb-bot'),/User OAuth/);});
test('API errors and network exceptions never expose a token; missing scope is actionable',async()=>{for(const error of ['invalid_auth','missing_scope','not_allowed_token_type','unknown-'+token]){const c=new SlackClient(token,{fetchImpl:async()=>response({ok:false,error})});await assert.rejects(c.saved(),e=>!e.message.includes(token)&&(error!=='missing_scope'||e.message.includes('search:read')));}const c=new SlackClient(token,{fetchImpl:async()=>{throw new Error('network '+token);}});await assert.rejects(c.saved(),e=>e.message.includes('接続')&&!e.message.includes(token));});
test('429 uses Retry-After and stops requests until cooldown expires',async()=>{let now=0,count=0;const c=new SlackClient(token,{clock:()=>now,fetchImpl:async()=>{count++;return response({},429,{'retry-after':'30'});}});await assert.rejects(c.saved(),/30秒/);await assert.rejects(c.saved(),/30秒/);assert.equal(count,1);now=30001;await assert.rejects(c.saved(),/30秒/);assert.equal(count,2);});
test('source normalization preserves message metadata without enabling arbitrary external links',()=>{const item=normalizeMessage(message(),identity);assert.ok(item.body.includes('資料 (https://example.com) &'));assert.equal(item.key,`TTEST:CTEST:${message().ts}`);assert.equal(safePermalink('https://evil.test/archives/CTEST/p123'),null);assert.equal(safePermalink('https://example.slack.com.evil.test/archives/CTEST/p123'),null);assert.equal(safePermalink('javascript:alert(1)'),null);assert.equal(normalizeMessage({...message(),ts:'9999999999999999.1'},identity),null);assert.equal(normalizeMessage({...message(),permalink:'https://example.com'},identity),null);});
test('import is atomic, duplicate safe across projects and archival, and survives reopening',async t=>{const {store,file}=await fixture(t),item=normalizeMessage(message(),identity);const first=store.importSlack({projectId:'inbox',status:'doing',items:[item,item]});assert.equal(first.added,1);const task=store.task(first.taskIds[0]);assert.equal(task.status,'doing');assert.equal(task.parent_id,null);assert.ok(task.notes.includes(item.permalink));assert.ok(task.notes.includes('投稿日時'));assert.equal(store.slackCandidates([item])[0].imported.taskId,task.id);const project=store.addProject('別のプロジェクト');assert.equal(store.importSlack({projectId:project,status:'todo',items:[item]}).added,0);store.archiveTask({id:task.id,version:task.version});assert.equal(store.slackCandidates([item])[0].imported.archived,true);assert.equal(store.importSlack({projectId:'inbox',status:'todo',items:[item]}).skipped,1);const reopened=await Store.open(file,{seed:false});assert.equal(reopened.slackCandidates([item])[0].imported.taskId,task.id);reopened.close();const rows=store.all('SELECT * FROM tasks').length;assert.throws(()=>store.importSlack({projectId:'inbox',status:'missing',items:[normalizeMessage(message(2),identity)]}),/レーン/);assert.equal(store.all('SELECT * FROM tasks').length,rows);});
test('Undo removes the import relation together with the inserted task, allowing intentional reimport',async t=>{const {store}=await fixture(t),item=normalizeMessage(message(),identity);const result=store.importSlack({projectId:'inbox',status:'todo',items:[item]});store.undo(result.changeId);assert.equal(store.task(result.taskIds[0]),null);assert.equal(store.slackCandidates([item])[0].imported,null);assert.equal(store.importSlack({projectId:'inbox',status:'todo',items:[item]}).added,1);});
test('invalid items cannot cause a partial batch import; oversized messages retain the source URL',async t=>{const {store}=await fixture(t),item=normalizeMessage(message(),identity);assert.throws(()=>store.importSlack({projectId:'inbox',status:'todo',items:[item,{...item,ts:message(2).ts,permalink:'https://evil.test'}]}),/リンク/);assert.equal(store.tasks('inbox').length,0);const result=store.importSlack({projectId:'inbox',status:'todo',items:[{...item,body:'あ'.repeat(40000)}]});const notes=store.task(result.taskIds[0]).notes;assert.ok(notes.length<=10000);assert.ok(notes.includes('一部省略'));assert.ok(notes.includes(item.permalink));});
test('service paginates, imports host cached messages only, and serializes double submission',async t=>{const {store}=await fixture(t),b=backend(),v=vault(),service=new SlackService(store,v,{fetchImpl:b.fetchImpl});assert.equal((await service.status()).configured,false);const page=await service.connect(token);assert.equal(page.hasMore,true);assert.equal(page.items.length,1);assert.equal(page.identity.teamName,identity.teamName);assert.ok(!JSON.stringify(page).includes(token));const key=page.items[0].key;const [a,c]=await Promise.all([service.import({projectId:'inbox',status:'todo',keys:[key]}),service.import({projectId:'inbox',status:'todo',keys:[key]})]);assert.equal(a.added+c.added,1);assert.equal(c.items[0].imported.taskId,a.taskIds[0]);await assert.rejects(service.import({projectId:'inbox',status:'todo',keys:['forged']}),/選び直し/);const next=await service.list(2);assert.equal(next.hasMore,false);assert.equal(next.items.length,1);await service.disconnect();assert.equal(v.data,null);assert.equal((await service.status()).configured,false);assert.throws(()=>service.messageLink(key),/再取得/);assert.equal(store.tasks('inbox').length,1);});
test('failed account replacement does not overwrite the working account or persisted credentials',async t=>{const {store}=await fixture(t),b=backend(),v=vault(),service=new SlackService(store,v,{fetchImpl:b.fetchImpl});await service.connect(token);b.fail=()=>response({ok:false,error:'missing_scope'});await assert.rejects(service.connect('xoxp-other-fake'),/search:read/);assert.equal(v.data.token,token);assert.equal((await service.status()).identity.teamId,identity.teamId);const restarted=new SlackService(store,v,{fetchImpl:b.fetchImpl});assert.equal((await restarted.status()).configured,true);});
test('encrypted credential file is separate from SQLite and refuses plaintext fallback',async t=>{const {store,dir}=await fixture(t),file=path.join(dir,'slack-credentials.enc');const fakeStorage={isAsyncEncryptionAvailable:async()=>true,encryptStringAsync:async s=>Buffer.from(s).map(b=>b^0xaa),decryptStringAsync:async b=>({result:Buffer.from(b).map(v=>v^0xaa).toString()})};const v=new SlackVault(file,fakeStorage);await v.write({token,identity});assert.ok(!fs.readFileSync(file).includes(token));assert.equal((await v.read()).token,token);assert.equal(fs.statSync(file).mode&0o777,0o600);assert.ok(!fs.readFileSync(store.file).includes(token));assert.ok(!JSON.stringify(store.state('inbox','demo')).includes(token));const locked=new SlackVault(path.join(dir,'locked.enc'),{...fakeStorage,isAsyncEncryptionAvailable:async()=>false});await assert.rejects(locked.write({token,identity}),/Keychain/);assert.equal(fs.existsSync(locked.file),false);v.remove();assert.equal(await v.read(),null);});
test('adding Slack schema preserves all old task, conversation and settings rows and backs up old DB',async t=>{const {store,dir}=await fixture(t);store.addTask({projectId:'inbox',title:'既存のタスク'});store.setSettings({mode:'codex'});const beforeTasks=store.all('SELECT * FROM tasks'),beforeSettings=store.settings();store.db.run('DROP TABLE slack_imports');const file=path.join(dir,'old.sqlite');fs.writeFileSync(file,store.db.export());const bytes=fs.readFileSync(file);const migrated=await Store.open(file,{seed:false});assert.deepEqual(migrated.all('SELECT * FROM tasks'),beforeTasks);assert.deepEqual(migrated.settings(),beforeSettings);assert.ok(fs.readFileSync(file+'.before-slack-0.6.0.sqlite').equals(bytes));migrated.close();});

test('an edited Slack draft keeps its source and blocks reimport of the same post',async t=>{
 const {store}=await fixture(t);
 const item=normalizeMessage(message(),identity);
 const input={projectId:'inbox',status:'doing',items:[item],draft:{title:'資料をレビューする',notes:'差分を確認する'}};
 assert.throws(()=>store.importSlack({...input,draft:{title:'',notes:''}}),/タスク名/);
 assert.equal(store.tasks('inbox').length,0);
 const result=store.importSlack(input);
 const task=store.task(result.taskIds[0]);
 assert.equal(task.title,input.draft.title);
 assert.equal(task.status,'doing');
 assert.ok(task.notes.startsWith(input.draft.notes+'\n\n'));
 assert.ok(task.notes.includes(item.permalink));
 assert.equal(store.slackCandidates([item])[0].imported.taskId,task.id);
 assert.equal(store.importSlack({...input,draft:undefined}).added,0);
});

test('Later items that reuse an item_id are independently addable even after a refresh',async t=>{
 const {store}=await fixture(t);
 for(const linked of [true,false]){
  const items=[1,2].map(n=>normalizeMessage({...message(n),item_id:'shared-'+linked,permalink:linked?message(n).permalink:null},identity));
  const add=selected=>store.importSlack({projectId:'inbox',status:'todo',items:selected});
  const first=add([items[0]]);
  assert.equal(store.slackCandidates(items)[1].imported,null);
  const second=add([items[1],items[0]]);
  assert.equal(second.added,1);assert.equal(second.skipped,1);
  assert.deepEqual(store.slackCandidates(items.toReversed()).map(i=>i.imported.taskId),[...second.taskIds,...first.taskIds]);
 }
});

test('legacy bare IDs match the original source after a task edit; conflicting saved permalinks are repaired on open',async t=>{
 const {store,file}=await fixture(t);
 const add=items=>store.importSlack({projectId:'inbox',status:'todo',items});
 const nolink=normalizeMessage({...message(),permalink:null,item_id:'old'},identity);
 const [old]=add([nolink]).taskIds;
 store.run('UPDATE slack_item_imports SET item_id=? WHERE task_id=?',['old',old]);
 store.updateTask({id:old,version:store.task(old).version,notes:'編集したメモ'});
 assert.equal(store.slackImportRecord(nolink).task_id,old);
 assert.equal(store.slackImportRecord({...nolink,body:'別の投稿'}),null);
 const [a,b]=[1,2].map(n=>normalizeMessage({...message(n),item_id:'reused'},identity));
 const [taskId]=add([a]).taskIds;
 store.run('INSERT INTO slack_imports VALUES(?,?,?,?,?,?)',[b.teamId,b.channelId,b.ts,taskId,b.permalink,new Date().toISOString()]);
 store.flush();
 const reopened=await Store.open(file);t.after(()=>reopened.close());
 assert.equal(reopened.slackImportRecord(a).task_id,taskId);
 assert.equal(reopened.slackImportRecord(b),null);
 assert.equal(reopened.importSlack({projectId:'inbox',status:'todo',items:[b]}).added,1);
});

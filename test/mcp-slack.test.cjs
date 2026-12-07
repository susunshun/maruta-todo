'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Store}=require('../electron/store.cjs');
const {CodexClient}=require('../electron/codex.cjs');
const {CodexMcpBridge,readableTool,displayServers}=require('../electron/codex-mcp.cjs');
const {McpSlackService,normalizeReply,parseReply,shapeOf,validateConfig,validateArgs,templateFor,materialize}=require('../electron/slack-mcp.cjs');
const tool={name:'search_messages',annotations:{readOnlyHint:true},inputSchema:{type:'object',required:['query'],properties:{query:{type:'string'},page:{type:'integer'},limit:{type:'integer'},cursor:{type:'string'}},additionalProperties:false}};
const wireItem=(n=1)=>({text:`検証用メッセージ ${n}`,permalink:`https://sample.slack.com/archives/CDEMO/p179380000${n}000001`,channel:{id:'CDEMO',name:'demo'},ts:`179380000${n}.000001`,user:'UDEMO'});
function settings(cwd,extra={}){return {server:'sample',tool:tool.name,cwd,mode:'search',arguments:JSON.stringify({query:'is:saved',page:'{{page}}',limit:50}),mapping:{},pagination:'page',savedConfirmed:true,...extra};}
async function fixture(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-mcp-')),store=await Store.open(path.join(dir,'tasks.sqlite'),{seed:false});t.after(()=>{store.close();fs.rmSync(dir,{recursive:true,force:true});});const calls=[];const bridge={cwd:dir,discover:async cwd=>{calls.push(['discover',cwd]);return [{name:'sample',tools:[tool]}];},tool:(s,n)=>{assert.equal(s,'sample');assert.equal(n,tool.name);return tool;},call:async(s,n,args)=>{calls.push(['call',s,n,args]);return {content:[{type:'text',text:JSON.stringify({messages:{matches:[wireItem(args.page??1)],pagination:{page:args.page??1,page_count:2,total_count:2}}})}]};},stop:()=>calls.push(['stop'])};const file=path.join(dir,'slack-mcp.json'),service=new McpSlackService(store,bridge,file,dir);return {dir,store,calls,bridge,file,service};}
test('only read/search tools are offered; explicit write and destructive tools cannot be selected',()=>{assert.ok(readableTool(tool));assert.ok(readableTool({name:'slack_search'}));assert.ok(!readableTool({name:'slack_post_message',annotations:{readOnlyHint:true}}));assert.ok(!readableTool({name:'list_then_delete',annotations:{readOnlyHint:true}}));assert.ok(!readableTool({...tool,annotations:{readOnlyHint:false}}));assert.ok(!readableTool({...tool,annotations:{destructiveHint:true}}));const list=displayServers([{name:'sample',httpOrigin:'https://private.example',tools:{a:tool,b:{name:'post_message'}}}]);assert.equal(list[0].tools.length,1);assert.ok(!JSON.stringify(list).includes('private.example'));});
test('argument templates support numeric pages and optional cursor without accepting credentials or prototype keys',()=>{const template={query:'is:saved',page:'{{page}}',cursor:'{{cursor}}'};const args=materialize(template,2,null);assert.equal(args.page,2);assert.ok(!Object.hasOwn(args,'cursor'));assert.equal(materialize(template,3,'opaque').cursor,'opaque');assert.throws(()=>materialize({token:'secret'},1),/認証/);assert.throws(()=>materialize(JSON.parse('{"__proto__":{"a":1}}'),1),/認証/);assert.equal({}.a,undefined);});
test('saved confirmation and search filter are required; dedicated saved tools can have no query',()=>{assert.throws(()=>validateConfig({...settings('/tmp'),savedConfirmed:false},'/tmp'),/確認/);assert.throws(()=>validateConfig(settings('/tmp',{arguments:'{"query":"general"}'}),'/tmp'),/is:saved/);assert.throws(()=>validateConfig(settings('/tmp',{arguments:'invalid'}),'/tmp'),/JSON/);assert.equal(validateConfig(settings('/tmp',{mode:'saved',arguments:'{}'}),'/tmp').mode,'saved');assert.throws(()=>validateConfig(settings('/tmp',{mapping:{items:'constructor.secret'}}),'/tmp'),/読み取り/);});
test('schema validation catches required and typed fields; templates do not request credentials',()=>{const template=templateFor(tool.inputSchema);assert.equal(template.query,'is:saved');assert.equal(template.page,'{{page}}');validateArgs(materialize(template,1,null),tool.inputSchema);assert.throws(()=>validateArgs({query:'is:saved',page:'1'},tool.inputSchema),/型/);assert.throws(()=>validateArgs({},tool.inputSchema),/query/);assert.throws(()=>validateArgs({query:'is:saved',unknown:1},tool.inputSchema),/引数/);assert.ok(!Object.hasOwn(templateFor({properties:{access_token:{type:'string'}},required:['access_token']}),'access_token'));});
test('tool replies decode structured JSON or JSON in text blocks; unstructured text and tool errors are explicit',()=>{const a={items:[wireItem()]};assert.deepEqual(parseReply({structuredContent:a}),a);assert.deepEqual(parseReply({content:[{type:'text',text:'```json\n'+JSON.stringify(a)+'\n```'}]}),a);assert.throws(()=>parseReply({isError:true,content:[]}),/エラー/);assert.throws(()=>parseReply({content:[{type:'text',text:'some prose'}]}),/JSON/);});
test('automatic result mapping derives stable IDs from Slack links and preserves real IDs if available',()=>{const a=normalizeReply({messages:{matches:[wireItem()]}}).items[0];const b=normalizeReply([{text:wireItem().text,url:wireItem().permalink}]).items[0];assert.equal(a.ts,b.ts);assert.equal(a.channelId,b.channelId);assert.equal(a.teamId,b.teamId);assert.equal(normalizeReply([{...wireItem(),team_id:'TACTUAL'}]).items[0].teamId,'TACTUAL');assert.equal(normalizeReply([{...wireItem(),team_id:'TACTUAL'}]).items[0].permalink,a.permalink);});
test('custom paths support nested results and cursors; wrong formats do not silently become empty saved results',()=>{const root={payload:{rows:[{record:{body:'本文',link:wireItem().permalink}}],after:'next'}};const result=normalizeReply(root,{items:'payload.rows',body:'record.body',url:'record.link',cursor:'payload.after'});assert.equal(result.items[0].body,'本文');assert.equal(result.nextCursor,'next');assert.throws(()=>normalizeReply({unknown:[]}),/配列/);assert.equal(normalizeReply({items:[{text:'no url'}]}).items[0].body,'no url');assert.equal(normalizeReply({items:[]}).items.length,0);assert.equal(normalizeReply({items:[{text:'x',url:'https://evil.test'}]}).items[0].permalink,null);});
test('diagnostics expose key/type shape without company values',()=>{const shape=shapeOf({items:[{text:'CONFIDENTIAL_VALUE',permalink:wireItem().permalink}]});assert.ok(shape.includes('items.0.text : string'));assert.ok(!shape.join().includes('CONFIDENTIAL_VALUE'));assert.ok(!shape.join().includes('sample.slack.com'));});
test('configuration and discovery do not fetch messages; private selections stay outside AI settings',async t=>{const {service,calls,store,file,dir}=await fixture(t);assert.equal((await service.status()).configured,false);await service.discover(dir);assert.equal(calls.filter(c=>c[0]==='call').length,0);await service.configure(settings(dir));assert.equal(calls.filter(c=>c[0]==='call').length,0);assert.ok(fs.existsSync(file));assert.equal(fs.statSync(file).mode&0o777,0o600);assert.ok(!JSON.stringify(store.settings()).includes('search_messages'));const restored=new McpSlackService(store,service.bridge,file,dir);assert.equal((await restored.status()).config.server,'sample');});
test('selected tool is called with fixed saved arguments; pages and double import are controlled by host cache',async t=>{const {service,calls,store,dir}=await fixture(t);await service.configure(settings(dir));await assert.rejects(service.list(2),/最初/);const page1=await service.list(1);assert.equal(page1.items.length,1);assert.equal(page1.hasMore,true);assert.equal(calls.find(c=>c[0]==='call')[3].query,'is:saved');const [a,b]=await Promise.all([service.import({projectId:'inbox',status:'todo',keys:[page1.items[0].key]}),service.import({projectId:'inbox',status:'todo',keys:[page1.items[0].key]})]);assert.equal(a.added+b.added,1);const page2=await service.list(2);assert.equal(page2.hasMore,false);assert.equal(page2.items[0].ts,wireItem(2).ts);await assert.rejects(service.import({projectId:'inbox',status:'todo',keys:['unfetched']}),/取得し直し/);await service.disconnect();assert.equal(store.tasks('inbox').length,1);assert.equal((await service.status()).configured,false);assert.throws(()=>service.messageLink(page1.items[0].key),/取得し直し/);});
test('cursor paging refuses repeated cursors and is not invented for a nonpaginated tool',async t=>{const {service,bridge,dir}=await fixture(t);bridge.call=async()=>({structuredContent:{items:[wireItem()],next_cursor:'next'}});await service.configure(settings(dir,{arguments:'{"query":"is:saved","cursor":"{{cursor}}"}',pagination:'cursor'}));assert.equal((await service.list(1)).hasMore,true);assert.equal((await service.list(2)).hasMore,false);await service.configure(settings(dir,{arguments:'{"query":"is:saved"}',pagination:'none'}));assert.equal((await service.list(1)).hasMore,false);});
test('failed result parsing retains only local shape diagnostics and cannot replace fetched data with forged rows',async t=>{const {service,bridge,dir}=await fixture(t);await service.configure(settings(dir));bridge.call=async()=>({structuredContent:{different:[{private_text:'SECRET'}]}});await assert.rejects(service.list(),/配列/);const diagnostic=await service.inspect();assert.ok(!JSON.stringify(diagnostic).includes('SECRET'));assert.ok(diagnostic.shape.some(s=>s.includes('private_text')));});
test('API and MCP imports of the same Slack permalink deduplicate even if one lacks the team ID',async t=>{const {service,store,dir}=await fixture(t);await service.configure(settings(dir));const p=await service.list();const item=p.items[0];const direct={...item,key:'unused',teamId:'TACTUAL'};assert.equal(store.importSlack({projectId:'inbox',status:'todo',items:[direct]}).added,1);assert.equal((await service.import({projectId:'inbox',status:'doing',keys:[item.key]})).added,0);assert.ok(store.slackCandidates([item])[0].imported);});
test('bridge uses an ephemeral thread, never a model turn, and omits endpoint URLs from its UI catalog',async t=>{const events=[];const fake={start:async()=>{},stop:()=>{},request:async(method,params)=>{events.push([method,params]);if(method==='thread/start')return {thread:{id:'ephemeral-test'}};if(method==='mcpServerStatus/list')return {data:[{name:'sample',authStatus:'oAuth',runtimeStatus:'connected',httpOrigin:'https://internal.example',tools:{[tool.name]:tool,post:{name:'post_message'}}}],nextCursor:null};if(method==='mcpServer/tool/call')return {structuredContent:{items:[wireItem()]},content:[]};throw new Error('unexpected');}};const bridge=new CodexMcpBridge({getExecutable:()=>process.execPath,defaultCwd:os.tmpdir(),clientFactory:options=>{assert.equal(options.mcpMode,true);return fake;}});t.after(()=>bridge.stop());const catalog=await bridge.discover();assert.equal(catalog[0].tools.length,1);assert.ok(!JSON.stringify(catalog).includes('internal.example'));await bridge.call('sample',tool.name,{query:'is:saved'});assert.equal(events[0][1].ephemeral,true);assert.ok(!events.some(([m])=>m==='turn/start'));await assert.rejects(bridge.call('sample','post_message',{}),/読み取り/);});
test('MCP client enables experimental protocol without disabling configured MCP; model run is unavailable',async t=>{const client=new CodexClient({env:process.env,executable:process.execPath,cwd:__dirname,argsPrefix:[path.join(__dirname,'fake-codex.cjs')],mcpMode:true});t.after(()=>client.stop());await client.start();assert.ok(!client.proc.spawnargs.includes('mcp_servers={}'));await assert.rejects(client.run({}),/AI推論/);});

test('MCP discovery retries without optional detail after invalid params and keeps the thread',async()=>{
 const requests=[];
 const fake={
  start:async()=>{},
  stop:()=>{},
  request:async(method,params)=>{
   if(method==='thread/start')return {thread:{id:'fixture-thread'}};
   requests.push(params);
   if(params.detail)throw Object.assign(new Error('unsupported detail'),{code:-32602});
   return {data:[],nextCursor:params.cursor?null:'second-page'};
  }
 };
 const bridge=new CodexMcpBridge({getExecutable:()=>process.execPath,defaultCwd:os.tmpdir(),clientFactory:()=>fake});
 assert.deepEqual(await bridge.discover(),[]);
 assert.equal(requests.length,3);
 assert.ok(requests.every(p=>p.threadId==='fixture-thread'));
 assert.equal(requests[1].detail,undefined);
 assert.equal(requests[2].cursor,'second-page');
});

test('MCP discovery reports timeout without exposing RPC error details',async()=>{
 const fake={
  start:async()=>{},
  stop:()=>{},
  request:async method=>{
   if(method==='thread/start')return {thread:{id:'fixture-thread'}};
   throw Object.assign(new Error('https://private.example/token'),{code:'CODEX_TIMEOUT'});
  }
 };
 const bridge=new CodexMcpBridge({getExecutable:()=>process.execPath,defaultCwd:os.tmpdir(),clientFactory:()=>fake});
 await assert.rejects(bridge.discover(),error=>/タイムアウト/.test(error.message)&&!error.message.includes('private.example'));
});

test('instruction-based fetch requests the app schema and only imports selected Slack results',async t=>{
 const {fetchSlackWithInstructions}=require('../electron/slack-instructions.cjs');
 const {service,store,dir}=await fixture(t);
 let stopped=false;
 const result=await service.fetchCandidates(()=>fetchSlackWithInstructions(
  {prompt:'既存の読み取り用コマンドで取得'},
  {defaultCwd:dir,executable:process.execPath,createClient:options=>{
   assert.equal(options.slackFetch,true);
   assert.equal(options.cwd,dir);
   return {
    fetchSlack:async request=>{
     assert.equal(request.prompt,'既存の読み取り用コマンドで取得');
     assert.deepEqual(request.outputSchema.properties.items.items.required,['text','permalink','item_id','channel_name']);
     return {status:'ok',items:[{...wireItem(),channel_name:'design'},{text:'invalid',permalink:'https://example.test'}]};
    },
    stop:()=>{stopped=true;}
   };
  }}
 ));
 assert.ok(stopped);
 assert.equal(result.items[0].channelName,'design');
 assert.equal(result.skipped,0);
 assert.equal(result.items.length,2);
 assert.equal(result.items[1].permalink,null);
 assert.equal(store.tasks('inbox').length,0);
 const input={projectId:'inbox',status:'todo',keys:[result.items[0].key]};
 assert.equal((await service.import(input)).added,1);
 assert.equal((await service.import(input)).added,0);
});

test('Slack instruction turn uses an ephemeral read-only thread and the supplied output schema',async t=>{
 const client=new CodexClient({env:process.env,executable:process.execPath,cwd:__dirname,argsPrefix:[path.join(__dirname,'fake-codex.cjs')],slackFetch:true});
 t.after(()=>client.stop());
 const request=client.request.bind(client);
 const requests=[];
 client.request=(method,params,...rest)=>{requests.push({method,params});return request(method,params,...rest);};
 const outputSchema={type:'object'};
 await client.fetchSlack({prompt:'test',developerInstructions:'fixture',outputSchema});
 assert.ok(client.proc.spawnargs.includes('features.shell_tool=true'));
 assert.ok(!client.proc.spawnargs.includes('mcp_servers={}'));
 const thread=requests.find(r=>r.method==='thread/start').params;
 assert.equal(thread.sandbox,'read-only');
 assert.equal(thread.approvalPolicy,'never');
 assert.equal(thread.ephemeral,true);
 assert.deepEqual(requests.find(r=>r.method==='turn/start').params.outputSchema,outputSchema);
});

test('direct Slack command sends 17 results in an unfamiliar format to Codex and verifies source links',async t=>{
 const {fetchSlackWithCommand}=require('../electron/slack-instructions.cjs');
 const {dir,service,store}=await fixture(t);
 const message=wireItem();
 const script='if(process.argv[1]!==process.env.FIXTURE_ARG||process.cwd()!==process.env.FIXTURE_CWD) process.exit(7); process.stdout.write(process.env.FIXTURE_JSON);';
 const literal='text; $(not-a-command)';
 const messages=Array.from({length:17},(_,i)=>wireItem(i+1));
 const payload=JSON.stringify({payload:{entries:messages}});
 const options={
  defaultCwd:dir,
  codexExecutable:process.execPath,
  resolveEnvironment:async()=>({env:{...process.env,FIXTURE_ARG:literal,FIXTURE_CWD:fs.realpathSync(dir),FIXTURE_JSON:payload}}),
  createClient:clientOptions=>{
   assert.equal(clientOptions.executable,process.execPath);
   assert.equal(clientOptions.slackFetch,undefined);
   return {
    formatSlack:async request=>{
     assert.equal(JSON.parse(request.prompt).stdout,payload);
     assert.deepEqual(request.outputSchema.properties.items.items.required,['text','permalink','item_id','channel_name']);
     return {status:'ok',items:[...messages,wireItem(999)]};
    },
    stop:()=>{}
   };
  }
 };
 const result=await service.fetchCandidates(()=>fetchSlackWithCommand({
  executable:process.execPath,args:JSON.stringify(['-e',script,'--',literal])
 },options),'command');
 assert.equal(result.transport,'command');
 assert.equal(result.items.length,17);
 assert.equal(result.skipped,1);
 assert.equal(result.items[0].permalink,message.permalink);
 assert.equal(store.tasks('inbox').length,0);
 await assert.rejects(fetchSlackWithCommand({executable:process.execPath,args:'["-e","console.error(12345);process.exit(9)"]'},options),error=>/終了コード 9/.test(error.message)&&!error.message.includes('12345'));
 const excessiveOutput=()=>fetchSlackWithCommand({
  executable:process.execPath,args:JSON.stringify(['-e','console.log(JSON.stringify(Array(51).fill(JSON.parse(process.argv[1]))))',JSON.stringify(message)])
 },options);
 await assert.rejects(excessiveOutput(),/51件/);
});

test('Slack diagnostic log identifies a failed command without exposing stdout, stderr or arguments',async t=>{
 const { SlackDiagnostics }=require('../electron/slack-diagnostics.cjs');
 const { fetchSlackWithCommand }=require('../electron/slack-instructions.cjs');
 const {dir}=await fixture(t);
 const log=new SlackDiagnostics('test');
 const privateText='private-fixture-text';
 const input={
  executable:process.execPath,
  args:JSON.stringify(['-e','console.log(process.argv[1]);console.error(process.argv[1]);process.exit(9)',privateText])
 };
 await assert.rejects(log.run('command.fetch',trace=>fetchSlackWithCommand(input,{
  defaultCwd:dir,resolveEnvironment:async()=>({env:process.env,source:'process'}),trace
 })),/終了コード 9/);
 const output=log.read();
 assert.match(output,/command\.exec\.failure .*"code":9/);
 assert.match(output,/"stdoutBytes":\d+/);
 assert.match(output,/"stderrBytes":\d+/);
 assert.ok(!output.includes(privateText));
 assert.ok(!output.includes(process.execPath));
});

test('17 Slack items with only item_id can be imported once each and undone',async t=>{
 const {fetchSlackWithCommand}=require('../electron/slack-instructions.cjs');
 const {service,store,dir}=await fixture(t);
 const entries=Array.from({length:17},(_,i)=>({text:'Message '+(i+1),item_id:'saved-'+(i+1),permalink:null}));
 const stdout=entries.map(item=>`item_id: ${item.item_id}\ntext: ${item.text}`).join('\n');
 const result=await service.fetchCandidates(()=>fetchSlackWithCommand({
  executable:process.execPath,args:JSON.stringify(['-e','process.stdout.write(process.argv[1])',stdout])
 },{
  defaultCwd:dir,
  resolveEnvironment:async()=>({env:process.env,source:'process'}),
  createClient:()=>({
   formatSlack:async()=>({status:'ok',items:[...entries,{text:'invented',item_id:'saved-18',permalink:null}]}),
   stop:()=>{}
  })
 }),'command');
 assert.equal(result.items.length,17);
 assert.equal(result.skipped,1);
 assert.equal(result.items[0].permalink,null);
 const input={projectId:'inbox',status:'todo',keys:result.items.map(item=>item.key)};
 const imported=await service.import(input);
 assert.equal(imported.added,17);
 assert.match(store.tasks('inbox')[0].notes,/Slack item_id: saved-1\b/);
 assert.equal((await service.import(input)).added,0);
 store.undo(imported.changeId);
 assert.equal((await service.import(input)).added,17);
});

test('structured command JSON displays all 17 rows including repeated IDs',async t=>{
 const {fetchSlackWithCommand}=require('../electron/slack-instructions.cjs');
 const {service,dir}=await fixture(t);
 const entries=Array.from({length:17},(_,i)=>({text:'Message '+(i+1),channel:{name:'#design'},item_id:'saved-'+(i+1),permalink:null}));
 const fetch=rows=>service.fetchCandidates(()=>fetchSlackWithCommand({
  executable:process.execPath,
  args:JSON.stringify(['-e','process.stdout.write(process.argv[1])',JSON.stringify({status:'ok',items:rows})])
 },{
  defaultCwd:dir,
  resolveEnvironment:async()=>({env:process.env,source:'process'}),
  createClient:()=>{assert.fail('Valid structured JSON should not go through model formatting');}
 }),'command');
 const result=await fetch(entries);
 assert.equal(result.items[0].channelName,'design');
 assert.equal(result.sourceCount,17);
 assert.equal(result.items.length,17);
 assert.deepEqual(result.items.map(item=>item.itemId),entries.map(item=>item.item_id));
 assert.equal(result.skipped,0);
 const duplicate=await fetch([...entries.slice(0,12),...entries.slice(0,5)]);
 assert.equal(duplicate.sourceCount,17);
 assert.equal(duplicate.items.length,17);
 assert.equal(new Set(duplicate.items.map(item=>item.key)).size,17);
});

test('body-only command rows are all displayed and individually importable',async t=>{
 const {fetchSlackWithCommand}=require('../electron/slack-instructions.cjs');
 const {service,store,dir}=await fixture(t);
 const items=['同じ本文','同じ本文',{text:'本文のみ',permalink:'https://example.test'}];
 const result=await service.fetchCandidates(()=>fetchSlackWithCommand({
  executable:process.execPath,
  args:JSON.stringify(['-e','process.stdout.write(process.argv[1])',JSON.stringify({items})])
 },{
  defaultCwd:dir,resolveEnvironment:async()=>({env:process.env,source:'process'}),
  createClient:()=>assert.fail('Body-only JSON should be read directly')
 }),'command');
 assert.equal(result.items.length,3);
 assert.ok(result.items.every(item=>item.permalink===null));
 const input={projectId:'inbox',status:'todo',keys:result.items.map(item=>item.key)};
 const imported=await service.import(input);
 assert.equal(imported.added,3);
 assert.deepEqual(store.tasks('inbox').map(task=>task.notes),['同じ本文','同じ本文','本文のみ']);
 assert.equal((await service.import(input)).added,0);
 store.undo(imported.changeId);
 assert.equal((await service.import(input)).added,3);
});

test('reply permalinks identify distinct posts even if the source repeats the parent timestamp',()=>{
 const rows=[wireItem(1),wireItem(2)].map(row=>({...row,item_id:'shared',ts:wireItem(1).ts}));
 const {items}=normalizeReply(rows);
 assert.equal(items[1].ts,wireItem(2).ts);assert.notEqual(items[0].key,items[1].key);
});

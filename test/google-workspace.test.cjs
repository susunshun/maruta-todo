'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Store}=require('../electron/store.cjs');
const {GoogleAuth,SCOPES,SPACE_SCOPE,clientFromJSON}=require('../electron/google-auth.cjs');
const {GoogleWorkspace,dayBounds,messageBody,htmlText}=require('../electron/google-workspace.cjs');
const clock=()=>new Date('2026-12-04T10:40:00+09:00').getTime();
const client={installed:{client_id:'test.apps.googleusercontent.com',client_secret:'test-client-secret'}};
const secure={isEncryptionAvailable:()=>true,encryptString:value=>Buffer.from(value).map(v=>v^0xa5),decryptString:bytes=>Buffer.from(bytes).map(v=>v^0xa5).toString()};
function directory(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-google-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
async function fixture(t){const dir=directory(t),store=await Store.open(path.join(dir,'db.sqlite'),{seed:false});t.after(()=>store.close());return {dir,store};}
const authSession={...clientFromJSON(client),refreshToken:'refresh-secret',accessToken:'access-secret',expiresAt:clock()+3600000,account:{id:'account-1',email:'me@example.com'},services:['gmail','calendar','chat']};
const json=value=>new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});
test('Google OAuth requires a desktop client and OS encryption; secret fields never enter status',t=>{
 assert.throws(()=>clientFromJSON({web:client.installed}),/デスクトップ/);const dir=directory(t);const blocked=new GoogleAuth(dir,{safeStorage:{isEncryptionAvailable:()=>false}});assert.throws(()=>blocked.configure(client),/キーチェーン/);assert(!fs.existsSync(blocked.file));
 const auth=new GoogleAuth(dir,{safeStorage:secure,clock});auth.configure(client);auth.save(authSession);const persisted=fs.readFileSync(auth.file);assert(!persisted.includes('refresh-secret'));assert(!JSON.stringify(auth.status()).includes('secret'));assert.equal(fs.statSync(auth.file).mode&0o777,0o600);const restored=new GoogleAuth(dir,{safeStorage:secure,clock});assert.equal(restored.status().account.email,'me@example.com');
});
test('OAuth uses loopback+state+PKCE, accepts granted read scopes only and persists refresh credentials',async t=>{
 const dir=directory(t);let authURL,tokenFields;const auth=new GoogleAuth(dir,{safeStorage:secure,clock,timeoutMs:2000,fetch:async(url,options)=>{if(url.endsWith('/token')){tokenFields=Object.fromEntries(options.body);return json({access_token:'new-access',refresh_token:'new-refresh',expires_in:3600,scope:'openid email '+SCOPES.gmail});}return json({sub:'user',email:'me@example.com'});},openExternal:async value=>{authURL=new URL(value);const callback=new URL(authURL.searchParams.get('redirect_uri'));assert.equal(callback.hostname,'127.0.0.1');const bad=new URL(callback);bad.search=new URLSearchParams({state:'wrong',code:'ignored'});assert.equal((await fetch(bad)).status,400);callback.search=new URLSearchParams({state:authURL.searchParams.get('state'),code:'good-code'});await fetch(callback);}});
 auth.configure(client);const status=await auth.connect(['gmail','calendar']);assert.equal(authURL.searchParams.get('code_challenge_method'),'S256');assert.equal(require('node:crypto').createHash('sha256').update(tokenFields.code_verifier).digest('base64url'),authURL.searchParams.get('code_challenge'));assert.equal(tokenFields.code,'good-code');assert.equal(status.account.id,'user');assert.deepEqual(status.services,['gmail']);assert(!JSON.stringify(status).includes('new-refresh'));
});
test('OAuth cancellation and timeout leave no token behind',async t=>{
 const dir=directory(t);let url;const auth=new GoogleAuth(dir,{safeStorage:secure,timeoutMs:30,openExternal:async value=>{url=value;}});auth.configure(client);await assert.rejects(auth.connect(['gmail']),/待機時間/);assert(!auth.status().connected);assert(!auth.pending);const second=auth.connect(['gmail']);await new Promise(r=>setTimeout(r,5));auth.cancel();await assert.rejects(second,/キャンセル/);assert(!auth.status().connected);
});
test('expired-token refresh is shared by concurrent readers and logout removes account/token',async t=>{
 const dir=directory(t);let calls=0;const auth=new GoogleAuth(dir,{safeStorage:secure,clock,fetch:async()=>{calls++;await new Promise(r=>setTimeout(r,5));return json({access_token:'fresh-token',expires_in:3600});}});auth.save({...authSession,expiresAt:0});const tokens=await Promise.all([auth.accessToken(),auth.accessToken(),auth.accessToken()]);assert.deepEqual(tokens,['fresh-token','fresh-token','fresh-token']);assert.equal(calls,1);await auth.disconnect();assert(!auth.status().connected);assert(!auth.status().account);assert(!fs.readFileSync(auth.file).includes('fresh-token'));
});
test('Gmail body decodes text/plain, safely converts HTML-only mail, and lists attachment names',()=>{
 const enc=v=>Buffer.from(v).toString('base64url');const result=messageBody({parts:[{mimeType:'text/html',body:{data:enc('<p>ignored html</p>')}},{mimeType:'text/plain',body:{data:enc('日本語\nmail')}},{filename:'a.pdf',body:{data:enc('binary')}}]});assert.equal(result.body,'日本語\nmail');assert.deepEqual(result.attachments,['a.pdf']);assert.equal(messageBody({mimeType:'text/html',body:{data:enc('<style>bad</style><script>bad()</script><p>A &amp; B</p><p>次</p>')}}).body,'A & B\n次');assert.equal(htmlText('&#x1F333; &lt;safe&gt;'),'🌳 <safe>');
});
test('Google task imports are atomic, account-aware, deduplicated and reversible',async t=>{
 const {store}=await fixture(t),item={service:'gmail',title:'確認依頼',body:'確認してください',sender:'Sender',url:'https://mail.google.com/mail/#all/thread'};store.markGoogleItem('a','gmail:1','later');assert.equal(store.googleItemState('a','gmail:1').localState,'later');assert.equal(store.googleItemState('b','gmail:1').localState,'new');
 const one=store.importGoogle({account:'a',key:'gmail:1',projectId:'inbox',item,title:'資料を確認',dueDate:'2026-12-04'});const two=store.importGoogle({account:'a',key:'gmail:1',projectId:'inbox',item});assert.equal(one.taskId,two.taskId);assert(!two.added);assert.equal(store.tasks('inbox').length,1);assert.equal(store.task(one.taskId).due_date,'2026-12-04');assert.match(store.task(one.taskId).notes,/https:\/\/mail.google.com/);assert.equal(store.googleItemState('a','gmail:1').localState,'done');
 store.undo(store.all('select id from changes order by rowid desc')[0].id);assert.equal(store.tasks('inbox').length,0);assert.equal(store.googleItemState('a','gmail:1').imported,null);assert(store.importGoogle({account:'a',key:'gmail:1',projectId:'inbox',item}).added);
 const before=store.tasks('inbox').length;assert.throws(()=>store.importGoogle({account:'a',key:'gmail:2',projectId:'missing',item}));assert.equal(store.tasks('inbox').length,before);
});
test('read failures are isolated by service, prior results retain their timestamp, and spaces are explicit',async t=>{
 const {store}=await fixture(t);let failMail=false;const auth={status:()=>({connected:true,account:{id:'a',email:'me@example.com'},services:['gmail','calendar','chat']}),request:async value=>{const url=new URL(value);if(url.hostname==='gmail.googleapis.com'){if(failMail)throw new Error('offline');if(url.pathname.endsWith('/messages'))return {messages:[{id:'m'}],nextPageToken:'more'};return {id:'m',threadId:'t',internalDate:String(clock()),payload:{headers:[{name:'Subject',value:'確認'},{name:'From',value:'田中'}]},snippet:'A &amp; B'};}if(url.hostname==='chat.googleapis.com')return {spaces:[{name:'spaces/abc',displayName:'開発',spaceUri:'https://chat.google.com/room/abc'}]};return {items:[{id:'e',summary:'定例',start:{dateTime:'2026-12-04T14:00:00+09:00'},end:{dateTime:'2026-12-04T15:00:00+09:00'},description:'<p>予定</p>',htmlLink:'https://calendar.google.com/event'}]};}};
 const feed=new GoogleWorkspace(auth,store,{clock});const one=await feed.refresh();assert.equal(one.feeds.gmail.items[0].summary,'A & B');assert(one.feeds.gmail.hasMore);assert(one.feeds.chat.needsSpaces);assert.equal(one.feeds.calendar.items[0].body,'予定');assert(!one.busy);failMail=true;const two=await feed.refresh();assert.equal(two.feeds.gmail.error,'offline');assert.equal(two.feeds.gmail.updatedAt,one.feeds.gmail.updatedAt);assert.equal(two.feeds.calendar.error,null);assert.throws(()=>feed.setSpaces(['spaces/unknown']));assert.throws(()=>feed.setSpaces(Array(11).fill('spaces/abc')));feed.setSpaces(['spaces/abc']);assert.deepEqual(feed.state().selectedSpaces,['spaces/abc']);
});
test('disconnect while a refresh is in flight cannot repopulate data',async t=>{
 const {store}=await fixture(t);let release;const wait=new Promise(r=>release=r);const auth={status:()=>({connected:true,services:['calendar'],account:{id:'a'}}),request:async()=>{await wait;return {items:[{id:'e',summary:'Old data',start:{date:'2026-12-04'},end:{date:'2026-12-05'}}]};}};const feed=new GoogleWorkspace(auth,store,{clock});const pending=feed.refresh();feed.reset();release();await pending;assert.deepEqual(feed.state().feeds,{});
});
test('Chat fetches selected spaces with bounds and represents partial space failures honestly',async t=>{
 const {store}=await fixture(t);store.setSettings({'googleSpaces:a':['spaces/ok','spaces/bad']});const auth={status:()=>({connected:true,services:['chat'],account:{id:'a'}}),request:async value=>{const url=new URL(value);if(url.pathname==='/v1/spaces')return {spaces:[{name:'spaces/ok',displayName:'OK'},{name:'spaces/bad',displayName:'Bad'}]};assert.equal(url.searchParams.get('pageSize'),'20');assert.match(url.searchParams.get('filter'),/createTime >/);if(url.pathname.includes('/bad/'))throw new Error('denied');return {messages:[{name:'spaces/ok/messages/1',text:'確認してください',createTime:'2026-12-04T01:00:00Z'}],nextPageToken:'more'};}};const feed=new GoogleWorkspace(auth,store,{clock});const result=await feed.refresh();assert.equal(result.feeds.chat.items.length,1);assert(result.feeds.chat.warning);assert(result.feeds.chat.hasMore);assert.match(result.feeds.chat.coverage,/未読状態は取得しません/);
});
test('day boundaries use the local day and cover exactly the next midnight',()=>{const bounds=dayBounds(clock);assert.equal(new Date(bounds.start).getHours(),0);assert.equal(new Date(bounds.end).getHours(),0);assert.equal(new Date(bounds.end).getDate(),new Date(bounds.start).getDate()+1);});
test('auth errors are redacted and expired credentials require reconnect',async t=>{
 const dir=directory(t);const auth=new GoogleAuth(dir,{safeStorage:secure,clock,fetch:async()=>new Response(JSON.stringify({error:'invalid_grant',error_description:'do not expose private details'}),{status:400})});auth.save({...authSession,expiresAt:0});await assert.rejects(auth.accessToken(),error=>{assert(error.reauth);assert.match(error.message,/再接続/);assert(!error.message.includes('private'));return true;});
});
test('settings and Google import references survive restart without saving credentials in the DB',async t=>{
 const {dir,store}=await fixture(t);store.markGoogleItem('a','chat:spaces/1/messages/2','later');store.setSettings({'googleSpaces:a':['spaces/1']});const item={service:'chat',title:'確認',body:'本文',url:'https://chat.google.com/room/1'};store.importGoogle({account:'a',key:'chat:spaces/1/messages/2',projectId:'inbox',title:'タスク',item});const reopened=await Store.open(path.join(dir,'db.sqlite'),{seed:false});t.after(()=>reopened.close());assert(reopened.googleItemState('a','chat:spaces/1/messages/2').imported);assert.deepEqual(reopened.settings()['googleSpaces:a'],['spaces/1']);assert(!Buffer.from(reopened.saved).includes('refresh-secret'));
});
test('ungranted services are not requested and invalid task dates cannot create partial imports',async t=>{
 const {store}=await fixture(t);const urls=[];const auth={status:()=>({connected:true,services:['calendar'],account:{id:'a'}}),request:async url=>{urls.push(url);return {items:[]};}};const service=new GoogleWorkspace(auth,store,{clock});await service.refresh();assert.equal(urls.length,1);assert.match(urls[0],/calendar\/v3/);assert.throws(()=>store.importGoogle({account:'a',key:'gmail:bad',projectId:'inbox',dueDate:'2026-02-31',item:{service:'gmail',title:'失敗',body:'本文'}}),/日付/);assert.equal(store.tasks('inbox').length,0);assert.equal(store.googleItemState('a','gmail:bad').imported,null);
});
test('deferred references survive leaving the API page and restart, while raw mail bodies are not retained',async t=>{
 const {dir,store}=await fixture(t);const item={key:'gmail:keep',service:'gmail',resource:'keep',title:'あとで確認',sender:'A',time:new Date(clock()).toISOString(),summary:'短い要約',url:'https://mail.google.com/',body:'private full body'};
 store.markGoogleItem('a',item.key,'later',item);const reopened=await Store.open(path.join(dir,'db.sqlite'),{seed:false});t.after(()=>reopened.close());assert.equal(reopened.googleSavedItems('a')[0].summary,'短い要約');assert(!JSON.stringify(reopened.googleSavedItems('a')).includes('private full body'));
 const auth={status:()=>({connected:true,services:['gmail'],account:{id:'a',email:'a@example.com'}}),request:async url=>url.includes('format=full')?{payload:{mimeType:'text/plain',body:{data:Buffer.from('再取得した本文').toString('base64url')}}}:{messages:[]}};const service=new GoogleWorkspace(auth,reopened,{clock});const feed=await service.refresh();assert.equal(feed.feeds.gmail.items.length,1);assert(feed.feeds.gmail.items[0].savedLocally);assert.equal(feed.feeds.gmail.items[0].localState,'later');assert.equal((await service.detail(item.key)).body,'再取得した本文');assert.equal(reopened.googleSavedItems('b').length,0);
});
test('Japanese MIME-encoded message headers are decoded for display',()=>{
 const {decodeHeader}=require('../electron/google-workspace.cjs');assert.equal(decodeHeader('=?UTF-8?B?'+Buffer.from('資料の確認').toString('base64')+'?='),'資料の確認');assert.equal(decodeHeader('=?UTF-8?Q?A_=26_B?='),'A & B');assert.equal(decodeHeader('Plain subject'),'Plain subject');
});
test('shared application client supports Google login without a per-user JSON and is retained on logout',async t=>{
 const dir=directory(t);const shared=clientFromJSON(client);let launched;const auth=new GoogleAuth(dir,{safeStorage:secure,client:shared,timeoutMs:20,openExternal:async url=>{launched=url;}});assert(auth.status().configured);assert(auth.status().managed);assert(!auth.status().connected);assert.throws(()=>auth.configure(client),/共通設定/);await assert.rejects(auth.connect(['gmail']),/待機時間/);assert.equal(new URL(launched).searchParams.get('client_id'),shared.clientId);await auth.disconnect();assert(auth.status().configured);assert(auth.status().managed);assert(!auth.status().connected);
});
test('shared-client changes invalidate old client tokens, but rotation within the same client preserves the session',t=>{
 const dir=directory(t),old=new GoogleAuth(dir,{safeStorage:secure,clock});old.save(authSession);const rotated=new GoogleAuth(dir,{safeStorage:secure,clock,client:{clientId:authSession.clientId,clientSecret:'rotated'}});assert(rotated.status().connected);assert.equal(rotated.session.clientSecret,'rotated');const changed=new GoogleAuth(dir,{safeStorage:secure,clock,client:{clientId:'other.apps.googleusercontent.com',clientSecret:'different'}});assert(changed.status().configured);assert(!changed.status().connected);assert(!changed.status().account);
});
test('publisher client loader supports a packaged file or explicit build path without exposing its values in errors',t=>{
 const {loadGoogleClient}=require('../electron/google-client.cjs');const dir=directory(t);assert.equal(loadGoogleClient({directory:dir,env:{}}),null);const file=path.join(dir,'google-oauth-client.json');fs.writeFileSync(file,JSON.stringify(client));assert.deepEqual(loadGoogleClient({directory:dir,env:{}}),clientFromJSON(client));assert.deepEqual(loadGoogleClient({directory:'unused',env:{MARUTA_GOOGLE_OAUTH_CLIENT_FILE:file}}),clientFromJSON(client));fs.writeFileSync(file,'not json; sensitive-secret');assert.throws(()=>loadGoogleClient({directory:dir,env:{}}),error=>{assert(!error.message.includes('sensitive-secret'));return true;});assert.throws(()=>loadGoogleClient({directory:dir,env:{MARUTA_GOOGLE_OAUTH_CLIENT_FILE:path.join(dir,'missing')}}));
});
test('a first-time Chat account gets an actionable error without leaking the API response',async t=>{
 const dir=directory(t);const auth=new GoogleAuth(dir,{safeStorage:secure,fetch:async()=>new Response(JSON.stringify({error:{message:'Google Chat is turned off. To use Chat API, turn on Google Chat.'}}),{status:400})});await assert.rejects(auth.json('https://chat.googleapis.com/v1/spaces'),/Google Chatを一度開いて/);
});

test('enterprise MCP feeds and Gmail details work without Google OAuth',async t=>{
 const {GoogleMcp}=require('../electron/google-mcp.cjs');
 const {store}=await fixture(t);
 let expectedHomePrompt;
 let failCalendar=false,wrongMailbox=false;
 const mcp=new GoogleMcp(()=>({async fetchGoogle({prompt,outputSchema}){
  const account='reader@example.org';
  if(!outputSchema.properties.items)return {status:'ok',account:wrongMailbox?'other@example.org':account,id:'m1',body:'Mail body',attachments:[]};
  const gmail=prompt.includes('in:inbox is:unread');
  assert.equal(prompt.includes(expectedHomePrompt),gmail);
  if(!gmail){assert.ok(prompt.includes(dayBounds(clock,2).end));if(failCalendar)return {status:'unavailable'};}
  const item=gmail?{id:'m1',title:'Mail',time:'2026-12-04T01:00:00Z',summary:'Preview',homeAction:'レビューを依頼されています。'}:{id:'e1',title:'Event',time:'2026-12-05',end:'2026-12-06',allDay:true};
  return {status:'ok',account,items:[item],hasMore:false};
 },stop(){}}));
 const feed=new GoogleWorkspace({status:()=>({connected:false,services:[]})},store,{clock,mcp});
 expectedHomePrompt=feed.setMcpInstructions({gmail:'',calendar:'',home:'レビューを優先'}).prompts.home;
 assert.match(expectedHomePrompt,/レビューを優先/);
 assert.deepEqual(feed.state().services,['gmail','calendar']);
 let state=await feed.refresh();
 assert.equal(state.feeds.gmail.items[0].homeAction,'レビューを依頼されています。');
 assert.equal(state.feeds.calendar.items[0].allDay,true);
 assert.equal((await feed.detail('gmail:m1')).body,'Mail body');
 assert.equal(feed.mark('gmail:m1','later').feeds.gmail.items[0].localState,'later');
 failCalendar=true;state=await feed.refresh();
 assert.ok(state.feeds.calendar.error);
 assert.equal(state.feeds.gmail.error,null);
 wrongMailbox=true;await assert.rejects(feed.detail('gmail:m1'),/対象のメール/);
});

test('refreshing one home section only fetches and timestamps its service',async t=>{
 const {store}=await fixture(t),calls=[];
 const workspace=new GoogleWorkspace(null,store,{clock,mcp:{list:async service=>{
  calls.push(service);return {items:[],account:'test@example.org'};
 }}});
 const first=await workspace.refresh('gmail');
 assert.ok(first.feeds.gmail.updatedAt);assert.equal(first.feeds.calendar,undefined);
 await Promise.all([workspace.refresh('calendar'),workspace.refresh('calendar')]);
 assert.deepEqual(calls,['gmail','calendar']);assert.equal(workspace.state().busy,false);
});

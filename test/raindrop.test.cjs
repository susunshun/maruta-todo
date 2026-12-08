'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {RaindropAuth,loadRaindropClient,validateClient}=require('../electron/raindrop-auth.cjs');
const {RaindropWorkspace,normalizeBookmark}=require('../electron/raindrop-workspace.cjs');
const {Store}=require('../electron/store.cjs');
const secure={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(Buffer.from(s).toString('base64')),decryptString:b=>Buffer.from(b.toString(),'base64').toString()};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status});
function directory(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-raindrop-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
async function port(){const server=http.createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const value=server.address().port;await new Promise(r=>server.close(r));return value;}
const raw={_id:123,title:'参考資料',link:'https://example.com/article',excerpt:'ホーム画面の設計資料',note:'レビューで使う',tags:['design'],collection:{$id:10},created:'2026-12-04T01:00:00Z'};
async function workspace(t,request){
 const dir=directory(t),store=await Store.open(path.join(dir,'test.sqlite'),{seed:false});t.after(()=>store.db.close());
 let connected=true,account='a';
 const auth={status:()=>({connected,account:connected?{id:account}:null}),request:request??(async resource=>resource==='/collections'?{items:[{_id:10,title:'設計'}]}:resource==='/collections/childrens'?{items:[{_id:11,title:'子',parent:{$id:10}}]}:resource==='/tags/0'?{items:[{_id:'design'}]}:resource==='/raindrop/123'?{item:raw}:{items:[raw]})};
 return {store,feed:new RaindropWorkspace(auth,store),disconnect:()=>connected=false,setAccount:id=>account=id};
}
test('publisher OAuth config is validated, optional, and never exposed through status',t=>{
 const dir=directory(t);assert.equal(loadRaindropClient({directory:dir,env:{}}),null);
 const client={clientId:'publisher',clientSecret:'private-secret',redirectUri:'http://127.0.0.1:47835/raindrop/callback'};
 fs.writeFileSync(path.join(dir,'raindrop-oauth-client.json'),JSON.stringify(client));assert.deepEqual(loadRaindropClient({directory:dir,env:{}}),client);
 assert.throws(()=>validateClient({...client,redirectUri:'https://evil.test/callback'}));
 const auth=new RaindropAuth(dir,{client,safeStorage:secure});assert(!JSON.stringify(auth.status()).includes('private-secret'));
 assert.throws(()=>new RaindropAuth(dir,{client,safeStorage:{isEncryptionAvailable:()=>false}}).connect(),/キーチェーン/);
});
test('real OAuth protocol validates state, exchanges code, encrypts and restores credentials',async t=>{
 const dir=directory(t),client={clientId:'publisher',clientSecret:'secret',redirectUri:`http://127.0.0.1:${await port()}/raindrop/callback`};let exchanged=false;
 const auth=new RaindropAuth(dir,{client,safeStorage:secure,fetch:async(url,options)=>{
  if(url.endsWith('/access_token')){const body=JSON.parse(options.body);assert.equal(body.client_secret,'secret');assert.equal(body.code,'auth-code');assert.equal(body.redirect_uri,client.redirectUri);exchanged=true;return json({access_token:'access-private',refresh_token:'refresh-private',expires_in:3600});}
  assert.equal(options.headers.Authorization,'Bearer access-private');return json({user:{_id:42,email:'a@example.com',fullName:'User'}});
 },openExternal:async value=>{
  const url=new URL(value),callback=new URL(client.redirectUri);assert.equal(url.searchParams.get('response_type'),'code');
  callback.search=new URLSearchParams({code:'auth-code',state:'wrong'});assert.equal((await fetch(callback)).status,400);assert.equal(exchanged,false);
  callback.searchParams.set('state',url.searchParams.get('state'));assert.equal((await fetch(callback)).status,200);
 }});t.after(()=>auth.cancel());
 await auth.connect();assert.equal(auth.status().connected,true);assert.equal(auth.status().account.id,'42');assert.equal(auth.status().connecting,false);
 const saved=fs.readFileSync(auth.file);assert(!saved.includes('access-private'));assert(!JSON.stringify(auth.status()).includes('refresh-private'));
 const restored=new RaindropAuth(dir,{client,safeStorage:secure});assert(restored.status().connected);restored.disconnect();assert(!fs.existsSync(auth.file));assert(!restored.status().account);
});
test('OAuth cancellation and timeout cannot leave an authorized session',async t=>{
 const client={clientId:'publisher',clientSecret:'secret',redirectUri:`http://127.0.0.1:${await port()}/raindrop/callback`};
 const auth=new RaindropAuth(directory(t),{client,safeStorage:secure,timeoutMs:30,openExternal:async()=>{}});
 await assert.rejects(auth.connect(),/待機時間/);assert(!auth.status().connected);
 auth.timeoutMs=1000;const pending=auth.connect();auth.cancel();await assert.rejects(pending,/キャンセル/);assert(!auth.status().connected);
});
test('refresh is shared, read endpoints are restricted, and logout during refresh cannot restore tokens',async t=>{
 const auth=new RaindropAuth(directory(t),{client:{clientId:'c',clientSecret:'s'},safeStorage:secure});
 auth.save({clientId:'c',refreshToken:'old',accessToken:'expired',expiresAt:0,account:{id:'a'}});let calls=0,release;
 auth.fetch=async()=>{calls++;await new Promise(r=>release=r);return json({access_token:'new',refresh_token:'rotated',expires_in:3600});};
 const one=auth.accessToken(),two=auth.accessToken();release();assert.deepEqual(await Promise.all([one,two]),['new','new']);assert.equal(calls,1);
 for(const resource of ['https://evil.test/','/raindrops/0/../../user','/user','/raindrops/-99'])await assert.rejects(auth.request(resource),/許可/);
 const refresh=auth.accessToken(true);auth.disconnect();release();await assert.rejects(refresh,/変更/);assert(!auth.status().connected);
});
test('workspace lists root and nested collections, tags, search and correct zero-based pagination',async t=>{
 const seen=[],x=await workspace(t,async resource=>{
  seen.push(resource);if(resource==='/collections')return {items:[{_id:10,title:'設計'}]};if(resource==='/collections/childrens')return {items:[{_id:11,title:'子',parent:{$id:10}}]};if(resource==='/tags/0')return {items:[{_id:'design'}]};
  const url=new URL(resource,'https://fixture.test');return {items:url.searchParams.get('page')==='0'?Array.from({length:50},(_,i)=>({...raw,_id:100+i})):[]};
 });
 const initial=await x.feed.initialize();assert.equal(initial.collections.length,2);assert.equal(initial.tags[0],'design');assert(initial.hasMore);
 await x.feed.list({collectionId:10,tag:'design',search:'UI'});let url=new URL(seen.at(-1),'https://fixture.test');assert.equal(url.searchParams.get('search'),'UI #"design"');assert.equal(url.searchParams.get('nested'),'true');assert.equal(url.searchParams.get('perpage'),'50');
 await x.feed.list(undefined,true);url=new URL(seen.at(-1),'https://fixture.test');assert.equal(url.searchParams.get('page'),'1');assert.equal(x.feed.state().items.length,50);assert(!x.feed.state().hasMore);
 await assert.rejects(x.feed.list({collectionId:999}),/一覧から/);
});
test('detail and task import are account-aware, deduplicated, editable and undoable',async t=>{
 const x=await workspace(t);await x.feed.initialize();const item=await x.feed.detail(123);assert.equal(item.collectionName,'設計');
 const input={id:123,projectId:'inbox',title:'設計資料を確認する',notes:'チェックポイントを整理する'};
 const one=x.feed.importTask(input),two=x.feed.importTask(input);assert(one.added);assert(!two.added);assert.equal(one.taskId,two.taskId);
 assert.match(x.store.task(one.taskId).notes,/https:\/\/example.com\/article/);assert.equal(x.store.task(one.taskId).due_date,null);assert.equal(x.feed.state().items[0].imported.taskId,one.taskId);
 x.store.undo(x.store.all('SELECT id FROM changes ORDER BY rowid DESC')[0].id);assert.equal(x.store.tasks('inbox').length,0);assert.equal(x.feed.state().items[0].imported,null);
 x.feed.importTask(input);x.setAccount('b');assert.equal(x.feed.state().items[0].imported,null);assert(x.feed.importTask(input).added);
 assert.throws(()=>x.feed.importTask({...input,id:999}),/一覧を更新/);
});
test('failed refresh retains prior data and disconnect discards in-flight responses',async t=>{
 let fail=false,release;const x=await workspace(t,async resource=>{
  if(!resource.startsWith('/raindrops/'))return {items:[]};
  if(fail)throw new Error('offline');if(release===null)await new Promise(r=>release=r);return {items:[raw]};
 });
 await x.feed.initialize();const updated=x.feed.state().updatedAt;fail=true;await assert.rejects(x.feed.list(),/offline/);assert.equal(x.feed.state().updatedAt,updated);assert.equal(x.feed.state().items.length,1);
 fail=false;release=null;const pending=x.feed.list();x.feed.reset();x.disconnect();release();await pending;assert.equal(x.feed.state().items.length,0);assert.equal(x.feed.state().busy,false);
});
test('bookmarks enter AI context only after explicit opt-in and are cleared by disconnect',async t=>{
 const x=await workspace(t);await x.feed.initialize();assert.equal(x.feed.aiContext(),null);x.feed.setAI(true);assert.equal(x.feed.aiContext().items[0].id,123);x.feed.setAI(false);assert.equal(x.feed.aiContext(),null);
 x.feed.setAI(true);x.feed.reset();x.disconnect();assert.equal(x.feed.aiContext(),null);
});
test('bookmark metadata stays plain text and only safe original links can be opened',()=>{
 assert.equal(normalizeBookmark({...raw,link:'javascript:alert(1)'}).url,null);
 assert.equal(normalizeBookmark({...raw,link:'https://user:pass@example.com/'}).url,null);
 assert.equal(normalizeBookmark({...raw,title:'<script>alert(1)</script>'}).title,'<script>alert(1)</script>');
 assert.equal(normalizeBookmark({_id:'123'}),null);
});

test('personal token is validated before replacing a session and survives restart without OAuth configuration',async t=>{
 const dir=directory(t);
 const token='example-personal-token';
 const auth=new RaindropAuth(dir,{safeStorage:secure,fetch:async(url,{headers})=>{
  assert.equal(url,'https://api.raindrop.io/rest/v1/user');
  return headers.Authorization==='Bearer '+token?json({user:{_id:42,fullName:'Test'}}):json({},401);
 }});
 await auth.connectPersonal(token);
 const saved=fs.readFileSync(auth.file);
 assert(!saved.includes(token));
 assert(!JSON.stringify(auth.status()).includes(token));
 await assert.rejects(auth.connectPersonal('invalid'),/再接続/);
 assert.deepEqual(fs.readFileSync(auth.file),saved);
 const restored=new RaindropAuth(dir,{safeStorage:secure});
 assert.equal(restored.status().account.id,'42');
 assert.equal(await restored.accessToken(),token);
 restored.disconnect();
 assert.equal(restored.status().connected,false);
});

test('personal token connection reports a proxy error without exposing credentials',async t=>{
 const auth=new RaindropAuth(directory(t),{safeStorage:secure,fetch:async()=>{
  throw new Error('net::ERR_PROXY_CONNECTION_FAILED private-request-detail');
 }});
 await assert.rejects(auth.connectPersonal('example-personal-token'),error=>
  error.message.includes('プロキシ')&&error.message.includes('ERR_PROXY_CONNECTION_FAILED')&&
  !error.message.includes('private-request-detail')&&!error.message.includes('example-personal-token'));
 assert.equal(auth.status().connected,false);
});

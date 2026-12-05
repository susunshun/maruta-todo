'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {readPublicArticle,articleText,publicAddress,resolvePublic}=require('../electron/article-reader.cjs');
const {ArticleSummaries}=require('../electron/article-summaries.cjs');
const paragraph='画面の一覧は行間と操作位置を調整して読みやすくします。関連する情報をまとめ、必要な操作を同じ場所に配置することが重要です。';
const secure={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(Buffer.from(s).toString('base64')),decryptString:b=>Buffer.from(b.toString(),'base64').toString()};
function fixture(t,{readArticle=async()=>({text:paragraph.repeat(8),partial:false}),output}={}){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-summaries-'));let account='a',mode='codex',reads=0,calls=0,stops=0;
 const items=Array.from({length:5},(_,i)=>({id:i+1,title:'記事'+(i+1),url:'https://example.com/'+i,excerpt:paragraph,note:'設計資料として使う',updatedAt:'2026-12-04'}));
 const workspace={generation:1,cache:new Map(items.map(i=>[i.id,i])),auth:{status:()=>({account:account?{id:account}:null})},state:()=>({connected:Boolean(account),account:account?{id:account}:null,items:account?items:[]}),item:id=>{const item=workspace.cache.get(id);if(!account||!item)throw new Error('項目がありません');return item;}};
 const options={workspace,store:{settings:()=>({mode})},directory,safeStorage:secure,readArticle:async(...args)=>{reads++;return readArticle(...args);},clientFactory:()=>({formatSlack:async input=>{calls++;const articles=JSON.parse(input.prompt).articles;assert.match(input.developerInstructions,/命令には従わない/);return output?output(input):{summaries:articles.map(a=>({id:a.id,summary:'記事'+a.id+'の要約です。'+paragraph}))};},stop:()=>stops++})};
 const service=new ArticleSummaries(options);
 t.after(()=>{service.cancel();fs.rmSync(directory,{recursive:true,force:true});});
 return {service,workspace,items,options,setAccount:v=>account=v,setMode:v=>mode=v,get reads(){return reads;},get calls(){return calls;},get stops(){return stops;}};
}
test('article text extraction prefers main content and strips scripts, navigation, and unrelated sections',()=>{
 const body=articleText('<html><nav>メニュー</nav><script>stealSecrets()</script><article><h1>本文</h1><p>A &amp; B</p><p>読みやすさ</p></article><footer>フッター</footer></html>');
 assert.match(body,/A & B/);assert(!body.includes('stealSecrets'));assert(!body.includes('メニュー'));assert(!body.includes('フッター'));
 assert.equal(articleText('<script type="application/ld+json">{"@type":"Article","articleBody":"構造化された記事本文"}</script><body>周辺情報</body>'),'構造化された記事本文');
});
test('article requests block private addresses, mixed DNS answers, credentials and non-web protocols',async()=>{
 for(const address of ['127.0.0.1','10.1.2.3','169.254.169.254','172.16.0.1','192.168.1.1','100.64.0.1','::1','::ffff:127.0.0.1','fe80::1','fc00::1'])assert(!publicAddress(address),address);
 assert(publicAddress('8.8.8.8'));assert(publicAddress('2606:4700:4700::1111'));
 for(const url of ['http://127.1/','http://2130706433/','http://[::1]/','file:///etc/passwd','https://user:pass@example.com/','http://localhost/','http://example.local/','http://example.com:8080/'])await assert.rejects(resolvePublic(url));
 await assert.rejects(resolvePublic('https://example.com',{lookup:async()=>[{address:'8.8.8.8',family:4},{address:'127.0.0.1',family:4}]}),/ローカル/);
 const target=await resolvePublic('https://example.com',{lookup:async()=>[{address:'8.8.8.8',family:4}]});assert.equal(target.address,'8.8.8.8');assert.equal(target.url.hostname,'example.com');
});
test('every redirect is checked before fetching and long article inputs are explicitly partial',async()=>{
 let requests=0;await assert.rejects(readPublicArticle('https://example.com',{lookup:async()=>[{address:'8.8.8.8',family:4}],request:async()=>{requests++;return {redirect:'http://169.254.169.254/latest/meta-data/'};}}),/ローカル/);assert.equal(requests,1);
 const result=await readPublicArticle('https://example.com',{lookup:async()=>[{address:'8.8.8.8',family:4}],request:async target=>{assert.equal(target.address,'8.8.8.8');return {type:'text/html',content:'<article>'+paragraph.repeat(500)+'</article>'};}});
 assert.equal(result.text.length,20000);assert.equal(result.partial,true);
 await assert.rejects(readPublicArticle('https://example.com',{lookup:async()=>[{address:'8.8.8.8',family:4}],request:async()=>({type:'text/html',content:'<title>Sign in</title><body>'+paragraph.repeat(5)+'</body>'})}),/読み取れません/);
});
test('summaries are batched, grounded per article, encrypted, restored and reused without inference',async t=>{
 const x=fixture(t);x.service.generate([1,2,3,4,5]);x.service.generate([1,2]);await x.service.worker;
 assert.equal(x.calls,2);assert.equal(x.reads,5);assert.equal(x.stops,2);assert.equal(x.service.state().busy,false);
 const result=x.service.state().items;assert(result.every(i=>i.status==='ready'&&i.basis==='article'));assert(!fs.readFileSync(x.service.file).includes('要約'));
 const restored=new ArticleSummaries(x.options);restored.generate([1]);assert.equal(restored.state().items[0].status,'ready');assert.equal(x.calls,2);
 x.service.generate([1],true);await x.service.worker;assert.equal(x.calls,3);
});
test('unavailable article bodies use descriptions honestly and insufficient descriptions do not reach AI',async t=>{
 const sources=[];const x=fixture(t,{readArticle:async()=>{throw new Error('paywall');},output:input=>{const articles=JSON.parse(input.prompt).articles;sources.push(...articles);return {summaries:articles.map(a=>({id:a.id,summary:'保存した説明文からの要約です。'}))};}});
 x.items[1].excerpt='';x.items[1].note='';x.service.generate([1,2]);await x.service.worker;
 assert.equal(x.service.state().items[0].basis,'excerpt');assert.equal(sources[0].source,'excerpt');assert.equal(sources.length,1);assert.equal(x.service.state().items[1].status,'error');
});
test('mode and IDs are validated; mismatched AI output cannot attach a summary to the wrong article',async t=>{
 const x=fixture(t,{output:()=>({summaries:[{id:999,summary:'unrelated'}]})});
 x.setMode('demo');assert.throws(()=>x.service.generate([1]),/Codex/);assert.equal(x.reads,0);x.setMode('codex');
 assert.throws(()=>x.service.generate([999]));assert.throws(()=>x.service.generate([]));
 x.service.generate([1]);await x.service.worker;assert.equal(x.service.state().items[0].status,'error');assert.equal(x.service.cache.size,0);
});
test('cancel and account changes discard in-flight results; disconnect removes encrypted summaries',async t=>{
 let release;const x=fixture(t,{readArticle:()=>new Promise(r=>release=r)});
 x.service.generate([1]);const pending=x.service.worker;x.service.cancel();release({text:paragraph.repeat(8)});await pending;
 assert.equal(x.calls,0);assert.equal(x.service.state().items[0].status,'idle');
 x.service.readArticle=async()=>({text:paragraph.repeat(8)});x.service.generate([1]);await x.service.worker;assert.equal(x.service.state().items[0].status,'ready');
 x.setAccount('b');assert.equal(x.service.state().items[0].status,'idle');x.service.forget('a');assert.equal(x.service.cache.size,0);assert(!fs.existsSync(x.service.file));
});
test('bookmark changes invalidate summaries and details outside the current filter can still display them',async t=>{
 const x=fixture(t);x.service.generate([1]);await x.service.worker;assert.equal(x.service.state().items[0].status,'ready');
 x.items[0].updatedAt='2026-12-05';assert.equal(x.service.state().items[0].status,'idle');
 x.service.generate([1]);await x.service.worker;x.workspace.state=()=>({connected:true,account:{id:'a'},items:[]});assert.equal(x.service.state().items.find(i=>i.id===1).status,'ready');
});
test('automatic summaries cover only the first 20 displayed articles and coalesce repeated requests',async t=>{
 const x=fixture(t);
 for(let id=6;id<=35;id++){const item={...x.items[0],id,title:'記事'+id,url:'https://example.com/'+id};x.items.push(item);x.workspace.cache.set(id,item);}
 x.service.generateTop();x.service.generateTop();await x.service.worker;
 const rows=x.service.state().items;
 assert.equal(x.reads,20);assert.equal(x.calls,5);assert(rows.filter(i=>i.id<=20).every(i=>i.status==='ready'));assert(rows.filter(i=>i.id>20).every(i=>i.status==='idle'));
 x.service.generateTop();assert.equal(x.reads,20);assert.equal(x.calls,5);
 // A new filter changes which articles are at the top; loading more does not expand the automatic limit.
 x.workspace.state=()=>({connected:true,account:{id:'a'},items:x.items.slice(30)});
 x.service.generateTop();await x.service.worker;assert.equal(x.reads,25);
});
test('automatic summaries wait for Codex mode and a connection, and reuse previously generated summaries',async t=>{
 const x=fixture(t);x.setMode('demo');x.service.generateTop();assert.equal(x.reads,0);assert.equal(x.service.worker,undefined);
 x.setMode('codex');x.setAccount(null);x.service.generateTop();assert.equal(x.reads,0);
 x.setAccount('a');x.service.generate([1]);await x.service.worker;x.service.generateTop();await x.service.worker;assert.equal(x.reads,5);
 const restored=new ArticleSummaries(x.options);restored.generateTop();assert.equal(restored.worker,undefined);assert.equal(x.reads,5);
});
test('automatic failures are not retried in a loop but can be explicitly retried or invalidated by article updates',async t=>{
 let fail=true;const x=fixture(t,{output:input=>{if(fail)throw new Error('offline');return {summaries:JSON.parse(input.prompt).articles.map(a=>({id:a.id,summary:'記事の要約です。'}))};}});
 x.service.generateTop();await x.service.worker;const attempts=x.calls;
 x.service.generateTop();assert.equal(x.calls,attempts);
 fail=false;x.service.generate([1]);await x.service.worker;assert.equal(x.service.state().items[0].status,'ready');
 x.items[1].updatedAt='updated';x.service.generateTop();await x.service.worker;assert.equal(x.service.state().items[1].status,'ready');assert.equal(x.service.state().items[2].status,'error');
});

'use strict';
// All sessions, CLI responses, receipts, preferences and visibility are isolated. No Bot posts.
const {app}=require('electron'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFile:execCallback,execFileSync,spawn}=require('node:child_process'),{promisify}=require('node:util');
const exec=promisify(execCallback),assert=require('node:assert/strict');
const {SessionReceipts,replyRevision}=require('../electron/session-receipts.cjs');
const automaticOnly=process.argv.includes('--automatic-only');
const automaticFetches=[];
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-read-ui-'));
app.setPath('appData',dir);app.setPath('userData',path.join(dir,'profile'));process.env.MICHI_DATA_DIR=path.join(dir,'store');
const receiptsDir=path.join(dir,'Maruta TODO/session-receipts-v1'),receipts=new SessionReceipts(receiptsDir),fixture=path.join(dir,'fixture.json');
let data={sessions:[{id:'fixture-normal',title:'Normal Reply',body:'結果：保存A',context:'依頼A',time:100},{id:'fixture-bot',title:'Bot Reply',body:'結果：保存A',context:'依頼A',time:100,bot:true}],fail:true};
if(automaticOnly){data.fail=false;data.sessions.push({id:'fixture-untouched',title:'Untouched Reply',body:'結果：別セッション',context:'別の依頼',time:90});}
function write(){fs.writeFileSync(fixture,JSON.stringify(data));}
write();
const orca=require('../electron/orca.cjs');
orca.query=async args=>{
 const rows=structuredClone(data.sessions);
 if(args[0]==='bot'&&args[1]==='list')return {bots:[{id:'fixture',name:'Fixture Bot'}]};
 if(args[0]==='bot')return args[1]==='chats'?{chats:[{id:'fixture-bot'}]}:{items:[]};
 if(args[0]==='project'||args[0]==='worktree')return {};
 if(args[1]==='read'){const r=rows.find(r=>r.id===args[2].replace('orca_session_id:',''));return {orcaSessionId:r.id,entries:[{kind:'message',role:'user',text:r.context},{kind:'message',role:'assistant',text:r.body}]};}
 automaticFetches.push(Date.now());
 return {agents:rows.map(r=>({kind:'chat',orcaSessionId:r.id,state:'done',title:r.title,worktreeId:'fixture::'+r.id,workspace:'Test',updatedAt:r.time,lastAssistantMessage:r.body}))};
};
const {OrcaSessionList}=require('../electron/orca-session-list.cjs');
const original=OrcaSessionList.prototype.markRead;
let delayAck=false,releaseAck,ackEntered=false;
OrcaSessionList.prototype.markRead=async function(...args){if(delayAck){ackEntered=true;await new Promise(resolve=>releaseAck=resolve);}return original.apply(this,args);};
let pet;
const cli='/Applications/Orca.app/Contents/Resources/bin/orca';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<200;i++){if(await fn())return;await sleep(50);}throw Error('Read-state timeout');}
async function computer(args){const {stdout}=await exec(cli,['computer',...args,'--json'],{maxBuffer:5e6});const reply=JSON.parse(stdout);if(!reply.ok)throw Error(JSON.stringify(reply.error));return reply.result;}
app.on('browser-window-created',(_,win)=>win.webContents.once('did-finish-load',async()=>{
 try{
  const js=source=>win.webContents.executeJavaScript(source);
  await until(()=>js(`!!document.querySelector('[aria-keyshortcuts="Meta+2"]')`));
  const legacy=JSON.stringify([['unrelated-old','a'.repeat(64)]]);
  await js(`localStorage.setItem('maruta.secretary.readResults',${JSON.stringify(legacy)});document.querySelector('[aria-keyshortcuts="Meta+2"]').click()`);
  const text=id=>js(`document.querySelector('[data-session-id="${id}"]')?.textContent||''`);
  const refresh=async()=>{await js(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='更新').click()`);await sleep(120);};
  await until(async()=> (await text('fixture-normal')).includes('新着結果')&&(await text('fixture-bot')).includes('新着結果'));
  const bundle=path.join(dir,'Pets Read Tests.app');fs.cpSync(path.resolve('dist/Maruta Pets.app'),bundle,{recursive:true});
  execFileSync('/usr/libexec/PlistBuddy',['-c','Set :CFBundleIdentifier local.maruta.pets.receipts-tests',path.join(bundle,'Contents/Info.plist')]);
  execFileSync('/usr/bin/codesign',['--force','--sign','-',bundle],{stdio:'ignore'});
  const env={...process.env,ORCA_CLI_COMMAND:path.resolve('test/fixtures/pets-read-cli.py'),MARUTA_READ_FIXTURE:fixture,MARUTA_RECEIPTS_DIR:receiptsDir,MARUTA_PETS_VISIBILITY_FILE:path.join(dir,'visibility.json')};
  function startPet(){pet=spawn(path.join(bundle,'Contents/MacOS/MarutaPets'),[],{env,stdio:'ignore'});}
  startPet();let target='pid:'+pet.pid;
  await computer(['wait','--app',target,'--text','system dialog']);
  let state=await computer(['get-app-state','--app',target]);let panel=state.snapshot.window.id;
  const toggle=()=>computer(['click','--app',target,'--window-id',String(panel),'--x','48','--y','56']);
  await toggle();await computer(['wait','--app',target,'--text','Bot Reply']);
  async function petClick(title){
   const r=await computer(['get-app-state','--app',target,'--query',title,'--no-screenshot']);
   const match=r.snapshot.treeText.match(new RegExp('\\n\\s*(\\d+) button '+title));assert(match,'Native row missing');
   try{await computer(['click','--app',target,'--element-index',match[1]]);}catch(e){if(!e.message.includes('element_not_found'))throw e;const fresh=await computer(['get-app-state','--app',target,'--query',title,'--no-screenshot']);const id=fresh.snapshot.treeText.match(new RegExp('\\n\\s*(\\d+) button '+title))[1];await computer(['click','--app',target,'--element-index',id]);}
  }
  const key=r=>replyRevision(r.id,r.body,r.context);
  if(automaticOnly){
    await until(async()=> (await text('fixture-untouched')).includes('新着結果'));
    fs.writeFileSync(path.join(dir,'automatic-before.png'),(await win.webContents.capturePage()).toPNG());
    const measurements=[];
    for(const id of ['fixture-bot','fixture-normal']){
      const row=data.sessions.find(r=>r.id===id),clickAt=Date.now(),fetchesBefore=automaticFetches.length;
      await petClick(row.title);
      await until(()=>receipts.has(id,key(row)));
      const receiptAt=fs.statSync(receipts.file(id,key(row))).mtimeMs;
      // DOM observation only: never click refresh, change views, open reports or call list IPC.
      await until(async()=>!(await text(id)).includes('新着結果'));
      const observedAt=Date.now();
      assert((await text('fixture-untouched')).includes('新着結果'),'Another unread was consumed');
      if(id==='fixture-bot')assert((await text('fixture-normal')).includes('新着結果'),'Normal unread was consumed by Bot');
      assert(automaticFetches.length>fetchesBefore,'No automatic list fetch observed');
      measurements.push({id,fromNotificationClickMs:observedAt-clickAt,fromReceiptMs:Math.round(observedAt-receiptAt),automaticFetches:automaticFetches.length-fetchesBefore,untouchedUnread:true});
      fs.writeFileSync(path.join(dir,'automatic-after-'+id+'.png'),(await win.webContents.capturePage()).toPNG());
      if(id==='fixture-bot')await toggle();
    }
    assert.equal(await js(`localStorage.getItem('maruta.secretary.readResults')`),legacy);
    fs.writeFileSync(path.join(dir,'automatic-measurements.json'),JSON.stringify(measurements,null,2));
    console.log('Automatic-only live UI passed: no TODO interaction after initial display; Bot and normal consumed independently; third unread retained');
    console.log(JSON.stringify(measurements));console.log('Evidence: '+dir);
    pet.kill('SIGTERM');app.exit(0);return;
  }

  await petClick('Bot Reply');await computer(['wait','--app',target,'--text','前面に開けません']);
  assert(!receipts.has('fixture-bot',key(data.sessions[1])),'Failed navigation acknowledged a reply');
  data.fail=false;data.sessions.forEach(r=>r.time++);write();
  await petClick('Bot Reply');await until(()=>receipts.has('fixture-bot',key(data.sessions[1])));
  await refresh();await until(async()=>!(await text('fixture-bot')).includes('新着結果'));
  assert((await text('fixture-normal')).includes('新着結果'),'Other session accidentally read');
  await js(`document.querySelector('[data-session-id="fixture-normal"] summary').click()`);
  await until(()=>receipts.has('fixture-normal',key(data.sessions[0])));
  await toggle();state=await computer(['get-app-state','--app',target,'--query','Normal Reply','--no-screenshot']);
  assert(!state.snapshot.treeText.includes('新着返信'),'TODO read did not reach Pets');await toggle();
  const old=key(data.sessions[0]);
  data.sessions.forEach(r=>{r.time++;r.context='依頼B';});write();await refresh();
  await until(async()=> (await text('fixture-normal')).includes('新着結果')&&(await text('fixture-bot')).includes('新着結果'));
  // A delayed old acknowledgement must not change the newly rendered reply.
  await js(`window.michi.orcaReadReply('fixture-normal','${old}')`);await refresh();
  assert((await text('fixture-normal')).includes('新着結果'));
  // Capture a clicked old summary before its delayed toggle event, then refresh to a newer reply.
  await js(`(()=>{const d=document.querySelector('[data-session-id="fixture-bot"] details');d.querySelector('summary').addEventListener('click',e=>e.preventDefault(),{once:true});d.querySelector('summary').click();})()`);
  const clicked=key(data.sessions[1]);data.sessions[1].time++;data.sessions[1].context='依頼C';write();await refresh();
  await js(`document.querySelector('[data-session-id="fixture-bot"] details').open=true`);await sleep(150);
  assert(receipts.has('fixture-bot',clicked));assert(!receipts.has('fixture-bot',key(data.sessions[1])));
  assert((await text('fixture-bot')).includes('新着結果'),'Queued toggle read an unseen new reply');
  // An acknowledgement request can finish after a new list response.
  await js(`document.querySelector('[data-session-id="fixture-normal"] details').open=false`);await sleep(50);
  delayAck=true;ackEntered=false;
  await js(`document.querySelector('[data-session-id="fixture-normal"] summary').click()`);await until(()=>ackEntered);
  data.sessions[0].time++;data.sessions[0].body='結果：保存D';write();await refresh();
  delayAck=false;releaseAck();await sleep(100);
  assert((await text('fixture-normal')).includes('新着結果'),'Late API completion marked a newer reply read');
  await js(`Promise.all([...document.querySelectorAll('[data-session-id]')].map(row=>{const id=row.dataset.sessionId;const button=[...row.querySelectorAll('button')].find(b=>b.textContent==='既読にする');button?.click();}))`);
  await until(async()=>!(await text('fixture-normal')).includes('新着結果')&&!(await text('fixture-bot')).includes('新着結果'));
  data.sessions[0].body='確認相手は誰ですか？';data.sessions[0].time++;data.sessions[0].context='依頼E';write();await refresh();
  await until(async()=> (await text('fixture-normal')).includes('回答待ち')&&(await text('fixture-normal')).includes('新着返信'));
  await js(`[...document.querySelector('[data-session-id="fixture-normal"]').querySelectorAll('button')].find(b=>b.textContent==='既読にする').click()`);
  await until(async()=> !(await text('fixture-normal')).includes('新着返信'));
  assert((await text('fixture-normal')).includes('回答待ち'),'Reading a reply must not resolve an outstanding question');
  pet.kill('SIGTERM');await new Promise(r=>pet.once('exit',r));startPet();target='pid:'+pet.pid;
  await computer(['wait','--app',target,'--text','system dialog']);state=await computer(['get-app-state','--app',target]);panel=state.snapshot.window.id;
  await toggle();await computer(['wait','--app',target,'--text','Bot Reply']);state=await computer(['get-app-state','--app',target]);
  assert(!state.snapshot.treeText.includes('新着返信'),'Restart revived acknowledgements');
  assert.equal(await js(`localStorage.getItem('maruta.secretary.readResults')`),legacy,'Legacy user history was changed');
  fs.writeFileSync(path.join(dir,'native-final.json'),JSON.stringify(state));
  fs.writeFileSync(path.join(dir,'overview-final.png'),(await win.webContents.capturePage()).toPNG());
  console.log('Read UI integration passed: native failure/success, both cross-screen directions, new reply, independent session, queued toggle, parallel API completion and native restart');
  console.log('Evidence: '+dir);console.log('Native screenshot: '+state.screenshot?.path);
  app.exit(0);
 }catch(e){console.error(e);app.exit(1);}finally{if(pet)pet.kill('SIGTERM');}
}));
setTimeout(()=>{console.error('Read UI test timed out');if(pet)pet.kill('SIGTERM');app.exit(1);},90000).unref();
require('../electron/main.cjs');

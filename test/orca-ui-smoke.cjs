// Run with Electron after building. All data and CLI responses are isolated fixtures.
'use strict';
const {app,dialog}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-orca-ui-'));
app.setPath('appData',dir);app.setPath('userData',path.join(dir,'profile'));
app.commandLine.appendSwitch('use-mock-keychain');
process.env.MICHI_DATA_DIR=path.join(dir,'store');
const orca=require('../electron/orca.cjs');
let opened=0,reads=0;
orca.query=async args=>{
  if(args[0]==='bot'&&args[1]==='list')return {bots:[{id:'bot-id',name:'丸太くん',paused:true}]};
  if(args[0]==='bot'&&args[1]==='chats')return {chats:[{id:'bot-chat',closed:false}]};
  if(args[0]==='project')return {projects:[{id:'project-one',displayName:'Maruta TODO',sourceRepoIds:['repo']},{id:'project-two',displayName:'Maruta TODO',sourceRepoIds:['other-repo']}]};
  if(args[0]==='worktree')return {worktrees:[
    {id:'repo::work',identity:{key:'wt-work'},projectId:'project-one',repoId:'repo',displayName:'main',path:'/repo/Work'},
    {id:'repo::other-work',identity:{key:'wt-other-work'},projectId:'project-two',repoId:'other-repo',displayName:'main',path:'/repo/Other-Work'},
    {id:'repo::other',identity:{key:'wt-feature'},projectId:'project-one',repoId:'repo',displayName:'feature',path:'/repo/Feature'}
  ]};
  assert.deepEqual(args,['agent','list']);
  reads++;
  return {agents:[
    {kind:'chat',orcaSessionId:'separate',title:'別ワークツリーのセッション',workspace:'Work',worktreeId:'repo::other-work',state:'done',updatedAt:0.5},
    {kind:'chat',orcaSessionId:'bot-chat',title:'Botチャット',workspace:'丸太くん',worktreeId:'folder:bot',state:'working',updatedAt:4},
    {kind:'chat',orcaSessionId:'working',title:'作業しているセッション',workspace:'Work',worktreeId:'repo::work',state:'working',updatedAt:3},
    {kind:'chat',orcaSessionId:'result',title:'結果のセッション',workspace:'旧Work',worktreeId:'id:repo::work',state:'done',updatedAt:2,lastAssistantMessage:'結果：成果物を保存しました。'},
    {kind:'terminal',orcaSessionId:'question',title:'質問のセッション',workspace:'Other',worktreeId:'repo::other',state:'waiting',updatedAt:1,lastAssistantMessage:'確認相手は誰ですか？'}
  ]};
};
orca.openLocation=async id=>{assert.equal(id,'result');opened++;return {places:[]};};
orca.locate=async()=>[];
orca.sessions=async()=>[];
orca.summary=async()=>({state:'done',turns:[]});
dialog.showSaveDialog=async()=>({filePath:path.join(dir,'shared.json'),canceled:false});
app.on('browser-window-created',(_,win)=>win.webContents.once('did-finish-load',async()=>{
  try{
    win.setContentSize(1240,910);
    await win.webContents.executeJavaScript(`(async()=>{
      const wait=async fn=>{for(let i=0;i<200;i++){const value=fn();if(value)return value;await new Promise(r=>setTimeout(r,50));}throw Error('UI timeout');};
      const button=(root,label)=>[...root.querySelectorAll('button')].find(b=>b.textContent.trim()===label);
      await wait(()=>document.querySelector('[aria-keyshortcuts="Meta+2"]'));
      if(document.body.textContent.includes('秘書に相談'))throw Error('Obsolete consultation entry');
      for(const name of ['secretaryConnect','secretaryTalk','secretaryCreate','secretaryOperate','secretarySessions']){
        if(name in window.michi)throw Error('Obsolete IPC exposed: '+name);
      }
      const task=await window.michi.addTask({projectId:'inbox',title:'関連Todo'});
      await window.michi.orcaLink(task.id,'result');
      document.querySelector('[aria-keyshortcuts="Meta+3"]').click();
      await wait(()=>document.querySelector('[data-task-id="'+task.id+'"]'));
      localStorage.setItem('maruta.secretary.expanded','[]');
      localStorage.setItem('maruta.secretary.collapsedWorktrees','["wt-work"]');
      document.querySelector('[aria-keyshortcuts="Meta+2"]').click();
      const panel=await wait(()=>document.querySelector('.orca-overview-session-panel'));
      await wait(()=>panel.querySelectorAll('.orca-overview-session').length===5);
      if(panel.querySelectorAll('.orca-overview-worktree').length!==4)throw Error('Worktree groups missing');
      const group=key=>[...panel.querySelectorAll('.orca-overview-worktree')].find(row=>row.dataset.worktreeKey===key);
      const botGroup=group('worktree:folder:bot'),workGroup=group('wt-work'),otherGroup=group('wt-feature');
      const visibleSessions=()=>[...panel.querySelectorAll('.orca-overview-session')].every(row=>row.getClientRects().length>0);
      if(panel.querySelector('details.orca-overview-worktree')||!visibleSessions())throw Error('Group still collapses sessions');
      if(workGroup.querySelector('.orca-overview-worktree-header strong').textContent!=='Maruta TODO'||!workGroup.querySelector('.orca-overview-worktree-label').textContent.includes('main'))throw Error('Project name is not primary');
      button(panel,'更新').click();
      await new Promise(r=>setTimeout(r,100));
      if(!visibleSessions())throw Error('Refresh hid sessions');
      await new Promise(r=>setTimeout(r,5200));
      if(!visibleSessions())throw Error('Automatic refresh hid sessions');
      if(!botGroup.querySelector(':scope > header [aria-label=Bot]')||!botGroup.querySelector(':scope > header [data-state=paused]'))throw Error('Bot identity or paused status missing');
      if(!workGroup.querySelector(':scope > header [aria-label=ワークツリー]')||!workGroup.querySelector(':scope > header [data-state=working]')||!workGroup.querySelector(':scope > header [data-state=idle]'))throw Error('Mixed group statuses missing');
      if(!otherGroup.querySelector(':scope > header [data-state=waiting]')?.textContent.includes('入力待ち 1件'))throw Error('Collapsed group status missing');
      const sameNameGroups=[...panel.querySelectorAll('.orca-overview-worktree')].filter(row=>row.querySelector('.orca-overview-worktree-header strong').textContent==='Maruta TODO'&&row.querySelector('.orca-overview-worktree-label').textContent.includes('main'));
      if(sameNameGroups.length!==2)throw Error('Same-name worktrees were merged');
      if(workGroup.querySelectorAll('.orca-overview-session').length!==2||!workGroup.textContent.includes('結果のセッション')||workGroup.textContent.includes('別ワークツリーのセッション'))throw Error('Worktree membership incorrect');
      if(!sameNameGroups.some(row=>row.querySelector('.orca-overview-worktree-path')?.textContent==='/repo/Work')||!sameNameGroups.some(row=>row.querySelector('.orca-overview-worktree-path')?.textContent==='/repo/Other-Work'))throw Error('Same-name paths missing');
      if(panel.querySelector('textarea')||document.querySelector('.secretary'))throw Error('Consultation remains');
      button(panel,'セッション別').click();
      await wait(()=>!panel.querySelector('.orca-overview-worktree'));
      const botCard=[...panel.querySelectorAll('.orca-overview-session')].find(row=>row.textContent.includes('Botチャット'));
      if(!botCard.querySelector('summary [aria-label=Bot]')||!botCard.querySelector('summary [data-state=paused]'))throw Error('Bot session identity/status missing');
      const normalCard=[...panel.querySelectorAll('.orca-overview-session')].find(row=>row.textContent.includes('作業しているセッション'));
      if(!normalCard.querySelector('summary [aria-label=セッション]'))throw Error('Normal session icon missing');
      const result=[...panel.querySelectorAll('.orca-overview-session')].find(c=>c.textContent.includes('結果のセッション'));
      if(!result.textContent.includes('新着結果')||!result.textContent.includes('main'))throw Error('Result or workspace missing');
      result.open=true;result.dispatchEvent(new Event('toggle'));
      await wait(()=>result.textContent.includes('結果あり')&&!result.textContent.includes('新着結果'));
      button(result,'Orcaで開く').click();
      await wait(()=>result.textContent.includes('現在開いている作業場所はありません'));
      button(result,'Todo　関連Todo').click();
      await wait(()=>document.querySelector('.task-detail'));
      await wait(()=>document.querySelector('.task-detail .detail-overview-scroll'));
      document.querySelector('.task-detail [aria-label="タスク詳細を閉じる"]').click();
      await wait(()=>!document.querySelector('.task-detail'));
      // Change pages and verify the display preference and result acknowledgement survive.
      document.querySelector('[aria-keyshortcuts="Meta+1"]').click();
      await wait(()=>!document.querySelector('main.orca-overview'));
      document.querySelector('[aria-keyshortcuts="Meta+2"]').click();
      const restored=await wait(()=>document.querySelector('.orca-overview-session-panel > .orca-overview-session'));
      await wait(()=>document.querySelector('.orca-overview-session-panel').textContent.includes('結果あり'));
      document.querySelector('[aria-keyshortcuts="Meta+3"]').click();
      await wait(()=>document.querySelector('[aria-label="JSONで書き出す"]'));
      if(!await window.michi.export('inbox'))throw Error('Share export failed');
      document.querySelector('[aria-keyshortcuts="Meta+2"]').click();
      await wait(()=>document.querySelectorAll('.orca-overview-session').length===5);
      button(document.querySelector('.orca-overview-session-panel'),'ワークツリー別').click();
      await wait(()=>document.querySelectorAll('.orca-overview-worktree').length===4);
      const work=[...document.querySelectorAll('.orca-overview-worktree')].find(row=>row.dataset.worktreeKey==='wt-work');
      if(work.tagName!=='SECTION'||work.querySelectorAll('.orca-overview-session').length!==2)throw Error('Group visibility lost after navigation');
    })()`);
    assert.equal(opened,1);
    assert(reads>=3,'Manual and automatic refreshes must run');
    const shared=JSON.parse(fs.readFileSync(path.join(dir,'shared.json'),'utf8'));
    assert(shared.tasks.some(t=>t.title==='関連Todo'));
    fs.writeFileSync(path.join(dir,'orca-overview.png'),(await win.webContents.capturePage()).toPNG());
    console.log('Screenshot: '+path.join(dir,'orca-overview.png'));
    console.log('Orca UI smoke passed: consultation removed, session views/read state/Todo links/open/share preserved');
    app.exit(0);
  }catch(error){console.error(error);app.exit(1);}
}));
setTimeout(()=>{console.error('Orca UI smoke timeout');app.exit(1);},30000).unref();
require('../electron/main.cjs');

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
  if(args[0]==='agent'&&args[1]==='read')return {orcaSessionId:args[2].replace('orca_session_id:',''),entries:[{kind:'message',role:'user',text:'依頼'},{kind:'message',role:'assistant',text:args[2].endsWith('result')?'結果：成果物を保存しました。':'確認相手は誰ですか？'}]};
  if(args[0]==='bot'&&args[1]==='list')return {bots:[{id:'bot-id',name:'丸太くん',paused:true}]};
  if(args[0]==='bot'&&args[1]==='work')return {items:[{dispatchId:'worker-dispatch'}]};
  if(args[0]==='orchestration')return {dispatch:{processIncarnation:'structured:working',hostScope:{hostId:'local'}},worker:{worktreeId:'repo::work'}};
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
    {kind:'chat',orcaSessionId:'bot-chat',title:'Botチャット',repo:'-',workspace:'丸太くん',worktreeId:'folder:bot',state:'working',updatedAt:4},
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
      const table=panel.querySelector('.orca-compact-table');
      if(!table||JSON.stringify([...table.querySelectorAll('thead th')].map(th=>th.textContent))!==JSON.stringify(['更新','プロジェクト','ワークツリー','状態','セッション']))throw Error('Update-first table columns missing');
      const widths=[...table.querySelectorAll('th')].map(e=>e.getBoundingClientRect().width);
      for(const [index,width] of [[0,36],[3,72]])if(Math.abs(widths[index]-width)>0.1)throw Error('Update/state columns must remain compact');
      if(widths[4]<300)throw Error('Session column minimum lost');
      for(const name of table.querySelectorAll('.orca-table-project,.orca-table-worktree')){const n=name.getBoundingClientRect(),cell=name.closest('td').getBoundingClientRect();if(n.right>cell.right-5||n.left<cell.left)throw Error('Name does not fit its column');if(getComputedStyle(name).whiteSpace!=='nowrap')throw Error('Name can wrap');}
      for(const row of table.querySelectorAll('tr[data-session-id]')){
        const cells=row.children;
        if(!cells[0].classList.contains('orca-table-update')||!cells[1].querySelector('.orca-table-project')||!cells[2].querySelector('.orca-table-worktree')||!cells[3].querySelector('.orca-table-status')||!cells[4].querySelector('.orca-table-session'))throw Error('Row cells do not match header order');
      }
      if(table.querySelector('[rowspan]')||table.querySelectorAll('tbody').length!==4||table.querySelectorAll('tr[data-session-id]').length!==5)throw Error('Incorrect table grouping or merged cells');
      if(panel.querySelector('.orca-overview-worktree'))throw Error('Nested project frames remain');
      const group=key=>[...table.querySelectorAll('tbody')].find(row=>row.dataset.worktreeKey===key);
      const workGroup=group('wt-work'),botGroup=group('worktree:folder:bot'),otherGroup=group('wt-other-work');
      const visibleSessions=()=>[...table.querySelectorAll('tr[data-session-id]')].every(row=>row.getClientRects().length>0);
      if(!visibleSessions())throw Error('Sessions hidden by old collapsed state');
      if(workGroup.querySelectorAll('tr').length!==2||!workGroup.textContent.includes('結果のセッション')||workGroup.textContent.includes('別ワークツリーのセッション'))throw Error('Worktree membership incorrect');
      if(workGroup.querySelectorAll('.orca-table-project strong').length!==2||[...workGroup.querySelectorAll('.orca-table-project strong')].some(e=>e.textContent!=='Maruta TODO'))throw Error('Project is not shown on each row');
      if(!workGroup.querySelector('.orca-table-path')?.textContent.includes('/repo/Work')||!otherGroup.querySelector('.orca-table-path')?.textContent.includes('/repo/Other-Work'))throw Error('Same-name worktree paths missing');
      if(!botGroup.querySelector('.orca-table-project [aria-label=Bot]')||!botGroup.querySelector('.orca-table-status [data-state=paused]')||!otherGroup.querySelector('.orca-table-project [aria-label=ワークツリー]'))throw Error('Bot identity or runtime status missing');
      if(botGroup.querySelector('.orca-table-project strong').textContent!=='Bot'||!botGroup.querySelector('.orca-table-worktree').textContent.includes('丸太くん'))throw Error('Bot home project fallback/name missing');
      if(!workGroup.querySelector('[data-session-id=working] .orca-table-bot-owner')?.textContent.includes('丸太くん')||workGroup.querySelector('[data-session-id=result] .orca-table-bot-owner'))throw Error('Exact worker Bot membership missing or leaked to ordinary row');
      if(!table.querySelector('.orca-table-status [data-state=working]')||!table.querySelector('.orca-table-status [data-state=waiting]'))throw Error('Status column missing');
      button(panel,'更新').click();await new Promise(r=>setTimeout(r,100));
      if(!visibleSessions())throw Error('Manual refresh hid sessions');
      await new Promise(r=>setTimeout(r,5200));
      if(!visibleSessions())throw Error('Automatic refresh hid sessions');
      const resultRow=table.querySelector('[data-session-id=result]'),tableResult=resultRow.querySelector('details');
      if(!resultRow.textContent.includes('新着結果'))throw Error('Table result state missing');
      tableResult.open=true;tableResult.dispatchEvent(new Event('toggle'));
      await wait(()=>resultRow.textContent.includes('結果あり')&&!resultRow.textContent.includes('新着結果'));
      button(tableResult,'Orcaで開く').click();
      await wait(()=>tableResult.textContent.includes('現在開いている作業場所はありません'));
      button(tableResult,'Todo　関連Todo').click();
      await wait(()=>document.querySelector('.task-detail .detail-overview-scroll'));
      document.querySelector('.task-detail [aria-label="タスク詳細を閉じる"]').click();
      await wait(()=>!document.querySelector('.task-detail'));
      if(panel.querySelector('textarea')||document.querySelector('.secretary'))throw Error('Consultation remains');
      button(panel,'セッション別').click();
      await wait(()=>!panel.querySelector('.orca-compact-table'));
      const botCard=[...panel.querySelectorAll('.orca-overview-session')].find(row=>row.textContent.includes('Botチャット'));
      if(!botCard.querySelector('summary [aria-label=Bot]')||!botCard.querySelector('summary [data-state=paused]'))throw Error('Bot session identity/status missing');
      const normalCard=[...panel.querySelectorAll('.orca-overview-session')].find(row=>row.textContent.includes('作業しているセッション'));
      if(!normalCard.querySelector('summary [aria-label=Bot]'))throw Error('Normal session icon missing');
      const result=[...panel.querySelectorAll('.orca-overview-session')].find(c=>c.textContent.includes('結果のセッション'));
      if(!result.textContent.includes('結果あり')||result.textContent.includes('新着結果')||!result.textContent.includes('main'))throw Error('Read state lost when switching views');
      if(!result.querySelector('summary [aria-label=セッション]'))throw Error('Ordinary session misclassified as Bot');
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
      await wait(()=>document.querySelectorAll('.orca-compact-table tbody').length===4);
      if(document.querySelectorAll('.orca-compact-table tr[data-session-id]').length!==5)throw Error('Table visibility lost after navigation');
    })()`);
    assert.equal(opened,1);
    assert(reads>=3,'Manual and automatic refreshes must run');
    const shared=JSON.parse(fs.readFileSync(path.join(dir,'shared.json'),'utf8'));
    assert(shared.tasks.some(t=>t.title==='関連Todo'));
    fs.writeFileSync(path.join(dir,'orca-overview.png'),(await win.webContents.capturePage()).toPNG());
    console.log('Screenshot: '+path.join(dir,'orca-overview.png'));
    win.setMinimumSize(600,650);win.setContentSize(760,910);
    await win.webContents.executeJavaScript(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
    await win.webContents.executeJavaScript(`(()=>{const wrap=document.querySelector('.orca-table-wrap');if(wrap.scrollWidth<=wrap.clientWidth)throw Error('Narrow table must scroll without compressing its columns');if(document.documentElement.scrollWidth>innerWidth)throw Error('Table overflow escaped to page');for(const badge of wrap.querySelectorAll('.orca-table-status .orca-overview-state')){const b=badge.getBoundingClientRect(),c=badge.closest('td').getBoundingClientRect();if(b.left<c.left||b.right>c.right)throw Error('Status label escaped its narrow column');}for(const icon of wrap.querySelectorAll('.orca-overview-kind-icon svg'))if(icon.getBoundingClientRect().width<11)throw Error('Bot icon compressed');wrap.scrollLeft=wrap.scrollWidth;})()`);
    await win.webContents.executeJavaScript(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
    fs.writeFileSync(path.join(dir,'orca-overview-narrow.png'),(await win.webContents.capturePage()).toPNG());
    console.log('Narrow screenshot: '+path.join(dir,'orca-overview-narrow.png'));

    console.log('Orca UI smoke passed: consultation removed, session views/read state/Todo links/open/share preserved');
    app.exit(0);
  }catch(error){console.error(error);app.exit(1);}
}));
setTimeout(()=>{console.error('Orca UI smoke timeout');app.exit(1);},30000).unref();
require('../electron/main.cjs');

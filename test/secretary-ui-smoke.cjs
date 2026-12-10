// Run with the Electron binary after building. All application data and Orca mail stay in this fixture.
'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const assert = require('node:assert/strict');
const {app} = require('electron');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maruta-secretary-ui-'));
app.setPath('appData', dir);
app.setPath('userData', path.join(dir, 'profile'));
app.commandLine.appendSwitch('use-mock-keychain');
process.env.MICHI_DATA_DIR = path.join(dir, 'store');
process.env.ORCA_CLI_COMMAND = path.join(dir, 'fixture-orca');
const receiptFile = path.join(dir, 'receipt.json');
process.env.SECRETARY_TEST_RECEIPT = receiptFile;
const topicHistoryFile=receiptFile+'.topics';
const orcaMail=(sender,subject,body)=>({kind:'message',role:'user',text:`──── From: ${sender}\nSubject: ${subject}\n${body}`});
const secretaryReply=text=>({kind:'message',role:'assistant',text});
const tableMessage = process.env.MARUTA_TEST_CHAT_SAMPLE
  ? fs.readFileSync(process.env.MARUTA_TEST_CHAT_SAMPLE,'utf8')
  : '**未完了のTodo**\n\n| タスク | 優先度 |\n|---|---|\n| 動作確認 | 高 |\n| 手順を書く | 通常 |\n| 結果を確認 | 通常 |';
const sample = tableMessage+'\n\n- **確認項目** [参照](https://example.org/) と `TODO`\n\n```text\n確認用コード\n```';
fs.writeFileSync(
  process.env.ORCA_CLI_COMMAND,
  `#!/usr/bin/env node
const fs=require('node:fs'),args=process.argv.slice(2),file=process.env.SECRETARY_TEST_RECEIPT;
const target={updatedAt:1000,orcaSessionId:'ui-1',worktreeId:'workspace-1',workspace:'UI検証',repo:'maruta-todo',title:'検証用',state:'done',kind:'chat',agent:'codex'};
const existing={...target,title:'既存のターミナル',orcaSessionId:'existing-ui',kind:'terminal',agent:'claude',updatedAt:1500,lastAssistantMessage:'作業ログを確認しました。'};
const reviewBody='進捗を共有します。'+'説明を追記しました。'.repeat(40)+'\\n対応：レビュー待ち：初稿のレイアウトを確認してください。';
let result;
switch(args.slice(0,2).join(' ')){
 case 'repo list':result={repos:[{id:'smoke-repo',path:require('path').join(process.env.MICHI_DATA_DIR,'Maruta Secretary')}]};break;
 case 'worktree list':result={worktrees:[{id:'smoke-work',repoId:'smoke-repo',branch:'maruta-secretary'}]};break;
 case 'agent launch':result={outcome:{kind:'structured',sessionId:'secretary-ui'}};break;
 case 'terminal create':result={terminal:{worktreeId:'smoke-work',paneKey:'t:l',handle:'term_fixture'}};break;
 case 'agent list':result={agents:[target,{...target,title:'別の担当',orcaSessionId:'worker-ui',worktreeId:'workspace-2',workspace:'初回体験',repo:'maruta-guide',state:'working',updatedAt:fs.existsSync(file+'.newer')?Date.parse('2026-12-10T04:00:00Z'):2000},existing,
  {...target,title:'別タスクの結果報告',orcaSessionId:'result-ui'},
  {...target,title:'公開作業',orcaSessionId:'approval-ui',lastAssistantMessage:'対応：承認待ち：配布版を公開してよいか判断してください。'},
  {...target,title:'画面の初稿',orcaSessionId:'review-ui',lastAssistantMessage:reviewBody.slice(0,200)},
  {...target,title:'接続作業',orcaSessionId:'blocked-ui',state:'blocked',lastAssistantMessage:'エラーを解消するには、再ログインしてください。'},
  {...target,title:'別ホストのセッション',orcaSessionId:'remote-ui',hostId:'remote'},
  {...target,title:'秘書自身のセッション',orcaSessionId:'secretary-ui'}]};break;
 case 'orchestration inbox':result={messages:[
   {id:'msg-delegation',from_handle:'orca_session_id:secretary-ui',to_handle:'orca_session_id:ui-1',created_at:'2026-12-10T01:00:00Z'},
   {id:'msg-question',thread_id:'msg-delegation',from_handle:'orca_session_id:ui-1',to_handle:'orca_session_id:secretary-ui',created_at:'2026-12-10T02:00:00Z',type:'question',body:'確認相手は誰ですか？'},
   {id:'msg-result-delegation',from_handle:'orca_session_id:secretary-ui',to_handle:'orca_session_id:result-ui',created_at:'2026-12-10T01:10:00Z'},
   {id:fs.existsSync(file+'.newer')?'msg-new-result':'msg-result',thread_id:'msg-result-delegation',from_handle:'orca_session_id:result-ui',to_handle:'orca_session_id:secretary-ui',created_at:'2026-12-10T01:30:00Z',type:'status',body:fs.existsSync(file+'.newer')?'結果：修正版を保存しました。':'結果：成果物を保存しました。'},
   {id:'unrelated',from_handle:'orca_session_id:existing-ui',to_handle:'orca_session_id:secretary-ui',created_at:'2026-12-10T03:00:00Z',body:'関係のない報告'},
 ]};break;
 case 'agent show':if(args[2]==='orca_session_id:existing-ui'){result={orcaSessionId:'existing-ui',places:[existing]};break;}if(args[2]==='orca_session_id:secretary-ui'){result={orcaSessionId:'secretary-ui',places:[{kind:'chat',worktreeId:'smoke-work',state:'done'}]};break;}result={orcaSessionId:'ui-1',places:[target]};break;
 case 'orchestration send':if(args.includes('orca_session_id:secretary-ui')){fs.writeFileSync(file+'.chat',JSON.stringify(args));if(args[args.indexOf('--body')+1].includes('[Maruta 返信先 Orca: existing-ui]'))fs.writeFileSync(file+'.existing-chat',JSON.stringify(args));result={messageId:'chat-msg'};break;}fs.writeFileSync(file,JSON.stringify(args),{flag:'wx'});result={messageId:'receipt-ui'};break;
 case 'agent read':if(args[2]==='orca_session_id:review-ui'){result={orcaSessionId:'review-ui',entries:[{kind:'message',role:'assistant',text:reviewBody}]};break;}
 if(args[2]==='orca_session_id:secretary-ui'&&fs.existsSync(file+'.topics')){
   result={orcaSessionId:'secretary-ui',state:'done',entries:JSON.parse(fs.readFileSync(file+'.topics','utf8'))};break;
 }
 {if(args[2]==='orca_session_id:secretary-ui'){const entries=[];if(fs.existsSync(file+'.chat')){const a=JSON.parse(fs.readFileSync(file+'.chat'));entries.push({kind:'message',role:'user',text:'──── From: fixture\\nSubject: '+a[a.indexOf('--subject')+1]+'\\n'+a[a.indexOf('--body')+1]},{kind:'message',role:'assistant',text:${JSON.stringify(sample+"\n[Maruta Orca セッション: worker-ui]")}});}result={orcaSessionId:'secretary-ui',state:'done',entries};break;}const mail=JSON.parse(fs.readFileSync(file));result={orcaSessionId:'ui-1',entries:[{kind:'message',role:'user',text:mail[mail.indexOf('--body')+1]},{kind:'message',role:'assistant',text:'結果：議事録を整理しました。\\n成果物：notes.md'}]};break;}
 default:process.exit(2);
}
console.log(JSON.stringify({ok:true,result}));
`,
  {mode: 0o700}
);
app.on('browser-window-created', (_event, win) => {
  win.webContents.once('did-finish-load', async () => {
    try {
      const pages = ['main.google-home','main.secretary','main.main-panel'];
      async function verifyPage(number) {
        const page = pages[number-1];
        for (let attempt=0; attempt<100; attempt++) {
          const matches = await win.webContents.executeJavaScript(`Boolean(document.querySelector('${page}') &&
            document.querySelectorAll('.sidebar [aria-current=page]').length===1 &&
            document.querySelector('.sidebar button.active[aria-current=page][aria-keyshortcuts="Meta+${number}"]'))`);
          if (matches) return;
          await new Promise(resolve=>setTimeout(resolve,50));
        }
        throw Error('Sidebar selection or page mismatch for '+number);
      }
      await verifyPage(1);
      for (const number of [2,3,1]) {
        await win.webContents.executeJavaScript(`document.querySelector('.sidebar [aria-keyshortcuts="Meta+${number}"]').click()`);
        await verifyPage(number);
      }
      win.focus();
      for (const number of [2,3,1]) {
        for (const type of ['keyDown','keyUp']) {
          win.webContents.sendInputEvent({type,keyCode:String(number),modifiers:['meta']});
        }
        await verifyPage(number);
      }
      await win.webContents.executeJavaScript(`(async()=>{
       const wait=async(fn)=>{for(let i=0;i<200;i++){const value=fn();if(value)return value;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('UI timeout: '+(document.querySelector('[role=alert]')?.textContent||document.body.innerText.slice(-300)));};
       const button=name=>wait(()=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===name&&!b.matches(':disabled')));
       const click=async name=>(await button(name)).click();
       const select=(el,value)=>{el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));};
       await click('秘書に相談');
       const chat=await wait(()=>document.querySelector('textarea[aria-label="秘書へのメッセージ"]'));
       if(!document.querySelector('main.secretary') || document.querySelector('[aria-modal=true]') || !document.querySelector('.sidebar [aria-current=page]')?.textContent.includes('秘書に相談'))throw Error('Secretary must be the active main page');
       const panel=await wait(()=>document.querySelector('.secretary-session-panel'));
       if(!chat.closest('.secretary-consultation'))throw Error('Expected chat and Orca sessions on the same page');
       if((await button('ワークツリー別')).getAttribute('aria-pressed')!=='true')throw Error('Expected worktree view by default');
       const updateText=(field,value)=>{
         Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,value);
         field.dispatchEvent(new Event('input',{bubbles:true}));
       };
       const sessions=await wait(()=>panel.querySelectorAll('.secretary-session').length===7&&[...panel.querySelectorAll('.secretary-session')]);
       const findSession=title=>[...document.querySelectorAll('.secretary-session')].find(card=>card.querySelector('summary strong').textContent===title);
       const label=card=>card?.querySelector('.secretary-state')?.textContent;
       if(!sessions[0].textContent.includes('検証用')||label(sessions[0])!=='回答待ち'||
          label(sessions[1])!=='新着結果'||
          !sessions[2].textContent.includes('既存のターミナル')||!sessions[2].textContent.includes('作業ログを確認しました')||
          sessions[2].querySelector('.secretary-runtime-state')?.textContent!=='待機中'||label(sessions[2])||
          panel.textContent.includes('関係のない報告')||panel.textContent.includes('秘書自身のセッション')||
          panel.textContent.includes('別ホストのセッション'))throw Error('Session visibility, attribution or update order mismatch');
       const [latestWorktree,activeWorktree]=[...panel.querySelectorAll('.secretary-worktree')];
       if(!latestWorktree.open||activeWorktree.open||latestWorktree.querySelectorAll('.secretary-session').length!==6||
          !latestWorktree.querySelector('summary').textContent.includes('要対応 4件')||
          !activeWorktree.querySelector('summary').textContent.includes('作業中 1件'))
         throw Error('Incorrect worktree groups or activity counts: '+JSON.stringify([latestWorktree,activeWorktree].map(group=>[group.open,group.querySelector('summary').textContent,group.querySelectorAll('.secretary-session').length])));
       for(const [title,badge,reason] of [
          ['検証用','回答待ち','確認相手は誰ですか？'],
          ['公開作業','承認待ち','配布版を公開してよいか判断してください。'],
          ['画面の初稿','レビュー待ち','初稿のレイアウトを確認してください。'],
          ['接続作業','対応が必要','エラーを解消するには、再ログインしてください。'],
       ]){
          const card=findSession(title);
          if(label(card)!==badge||card.querySelector('.secretary-next-summary')?.textContent!==reason)throw Error('Incorrect action for '+title);
       }
       sessions[1].querySelector('summary').click();
       await wait(()=>label(sessions[1])==='結果あり');
       activeWorktree.querySelector('summary').click();
       await wait(()=>activeWorktree.open);
       const activeBadge=activeWorktree.querySelector('.secretary-session .secretary-working');
       const expectedAnimation=matchMedia('(prefers-reduced-motion: reduce)').matches?'none':'secretary-working-pulse';
       if(getComputedStyle(activeBadge,'::before').animationName!==expectedAnimation||
          latestWorktree.querySelector('.secretary-working'))throw Error('Working animation used for the wrong state');
       activeWorktree.querySelector('summary').click();
       await wait(()=>!activeWorktree.open);
       updateText(chat,${JSON.stringify(sample)});
       const draft=chat.value;
       await click('セッション別');
       const flat=await wait(()=>{
         const cards=[...panel.querySelectorAll(':scope > .secretary-session')];
         return cards.length===7&&cards;
       });
       const actualOrder=flat.map(card=>card.querySelector('summary strong').textContent);
       if(actualOrder.slice(0,4).join(',')!=='検証用,別タスクの結果報告,別の担当,既存のターミナル'||
          panel.querySelector('.secretary-worktree')||
          (await button('セッション別')).getAttribute('aria-pressed')!=='true'||
          (await button('ワークツリー別')).getAttribute('aria-pressed')!=='false')throw Error('Flat session ordering or selected view mismatch: '+actualOrder);
       for(const [index,card] of flat.entries()){
         const workspace=card.querySelector('summary .secretary-session-workspace');
         if(workspace?.textContent!==(index===2?'初回体験':'UI検証')||!workspace.getClientRects().length)
           throw Error('Worktree name missing in the collapsed session row');
       }
       if(label(flat[0])!=='回答待ち'||label(flat[1])!=='結果あり'||label(flat[2])!=='作業中'||
          document.querySelector('.secretary-consultation textarea')!==chat||chat.value!==draft)throw Error('Session or chat state changed when switching views');
       await click('送信');
       async function verifyMarkdown() {
         for (const role of ['user','assistant']) {
           const bubble=await wait(()=>document.querySelector('.secretary-message.'+role+' .chat-markdown table')?.closest('.chat-markdown'));
           const rows=[...bubble.querySelector('table').rows];
           if (rows.length!==4 || rows[0].cells[0].textContent!=='タスク' || rows[0].cells[1].textContent!=='優先度' ||
               !rows.every(row=>row.cells.length===2) || rows[0].cells[1].getBoundingClientRect().left!==rows[1].cells[1].getBoundingClientRect().left ||
               !bubble.querySelector('li strong') || !bubble.querySelector('li a[href="https://example.org/"]') ||
               bubble.querySelector('li code')?.textContent!=='TODO' || bubble.querySelector('pre code')?.textContent!=='確認用コード' ||
               bubble.textContent.includes('[Maruta 読み取り機能]')) throw Error('Markdown rendering mismatch: '+role);
         }
       }
       await verifyMarkdown();
       await click('今日のホーム');
       await wait(()=>document.querySelector('main.google-home'));
       await click('秘書に相談');
       await verifyMarkdown();
       await wait(()=>label(findSession('別タスクの結果報告'))==='結果あり');
       if((await button('セッション別')).getAttribute('aria-pressed')!=='true'||
          !document.querySelector('.secretary-session-panel > .secretary-session'))throw Error('Session view did not persist across page navigation');
       await click('ワークツリー別');
       await wait(()=>document.querySelectorAll('.secretary-worktree').length===2);
       const otherProject=await window.michi.addProject('別プロジェクト');
       const other=await window.michi.addTask({projectId:otherProject,title:'別プロジェクトの関連Todo'});
       await window.michi.orcaLink(other.id,'ui-1');
       await window.michi.secretaryCreate(otherProject,other.id,'別プロジェクトの依頼','quick');
       await click('今日のホーム');
       await wait(()=>document.querySelector('main.google-home'));
       await click('秘書に相談');
       const composer=await wait(()=>document.querySelector('.secretary-consultation textarea'));
       const existingCard=await wait(()=>[...document.querySelectorAll('.secretary-session')].find(card=>card.querySelector('summary strong').textContent==='既存のターミナル'));
       const initialGroup=existingCard.closest('.secretary-worktree');
       await wait(()=>initialGroup.open);
       initialGroup.querySelector('summary').click();
       await wait(()=>!initialGroup.open);
       initialGroup.querySelector('summary').click();
       await wait(()=>initialGroup.open);
       existingCard.querySelector('summary').click();
       (await wait(()=>[...existingCard.querySelectorAll('button')].find(b=>b.textContent==='このセッションについて相談'))).click();
       updateText(composer,'このセッションの状況を教えて。');
       await click('送信');
       await wait(()=>document.querySelector('.secretary-message.user small')?.textContent.includes('既存のターミナル'));
       const first=await wait(()=>document.querySelector('.secretary-session-panel .secretary-session'));
       first.querySelector('summary').click();
       await click('このセッションに回答');
       if(!document.querySelector('.secretary-reply-target')?.textContent.includes('検証用'))throw Error('Reply target missing');
       updateText(composer,'確認相手は田中さんです。');
       await click('送信');
       await wait(()=>document.querySelector('.secretary-message.user small')?.textContent.includes('検証用'));
       updateText(composer,'まだ送らない自由相談の下書き');
       await click('依頼・送信履歴');
       const request=await wait(()=>[...document.querySelectorAll('.secretary-requests button')]
         .find(item=>item.textContent.includes('別プロジェクトの依頼')));
       request.click();
       await wait(()=>document.querySelector('.secretary-linked-sessions button')?.textContent.includes('検証用'));
       (await wait(()=>[...document.querySelectorAll('.secretary-resource')].find(item=>item.textContent.includes('別プロジェクトの関連Todo')))).click();
       await wait(()=>document.querySelector('.task-detail input[aria-label="詳細のタスク名"]')?.value===other.title);
       document.querySelector('.task-detail [aria-label="タスク詳細を閉じる"]').click();
       await wait(()=>!document.querySelector('.task-detail'));
       (await wait(()=>document.querySelector('.secretary-new-request:not(:disabled)'))).click();
       const field=await wait(()=>document.querySelector('.secretary-detail form textarea:not(:disabled)'));
       updateText(field,'先週の議事録から未解決事項を整理');
       if(document.querySelector('.secretary-consultation textarea')!==composer ||
          composer.value!=='まだ送らない自由相談の下書き')throw Error('Consultation draft lost when changing request');
       await click('依頼を作成して洗練');
       await click('Orcaの宛先を選ぶ');
       const target=await wait(()=>[...document.querySelectorAll('.secretary select')].find(el=>el.options[1]?.textContent.includes('UI検証')));
       select(target,target.options[1].value);
       await click('送信内容を確認');
       await button('この宛先に第1版を送信することを承認');
     })()`);
      fs.writeFileSync(receiptFile+'.newer','updated');
      assert.equal(fs.existsSync(receiptFile), false);
      await win.webContents.executeJavaScript(`(async()=>{
       const click=async label=>{for(let i=0;i<200;i++){const b=[...document.querySelectorAll('.secretary button')].find(b=>b.textContent.trim()===label&&!b.matches(':disabled'));if(b){b.click();return;}await new Promise(r=>setTimeout(r,50));}throw Error(label+' not available');};
       await click('この宛先に第1版を送信することを承認');await click('進捗を再取得');await click('成果を確認済みにする');
       if(!document.querySelector('.secretary-resource')?.textContent.includes('先週の議事録'))throw Error('Related Todo missing');
       if(!document.querySelector('.secretary-linked-sessions button')?.textContent.includes('検証用'))throw Error('Assigned Orca session missing');
       if(document.querySelector('.secretary-consultation textarea').value!=='まだ送らない自由相談の下書き')throw Error('Consultation draft changed during request actions');
       await click('秘書チャットに戻る');
       if(document.querySelector('main.secretary').hidden)throw Error('Chat was not restored');
       for(let i=0;i<150;i++){
         const first=document.querySelector('.secretary-session-panel .secretary-session');
         if(first?.textContent.includes('別の担当'))break;
         if(i===149)throw Error('Session did not move to the top after the automatic refresh');
         await new Promise(r=>setTimeout(r,50));
       }
       const groups=[...document.querySelectorAll('.secretary-worktree')];
       if(groups[0].open||!groups[1].open)throw Error('Worktree expansion changed after automatic reorder');
       const updatedReport=[...groups[1].querySelectorAll('.secretary-session')].find(card=>card.querySelector('summary strong').textContent==='別タスクの結果報告');
       if(updatedReport.querySelector('.secretary-state')?.textContent!=='新着結果'||!updatedReport.textContent.includes('修正版を保存しました。'))throw Error('A new result did not reset read state');
       await click('戻る');
     })()`);
      await win.webContents.executeJavaScript(`(async()=>{
        const wait=async fn=>{for(let i=0;i<150;i++){const el=fn();if(el)return el;await new Promise(r=>setTimeout(r,40));}throw Error('Page navigation timed out');};
        const click=async selector=>(await wait(()=>document.querySelector(selector))).click();
        await wait(()=>document.querySelector('.google-home'));
        await click('.sidebar .projects button[aria-keyshortcuts="Meta+3"]');
        await wait(()=>document.querySelector('main .breadcrumb')?.textContent==='マイタスク');
        await click('[data-task-id] button');
        await wait(()=>document.querySelector('.task-detail .task-refinement'));
        if([...document.querySelectorAll('.task-detail button')].some(b=>b.textContent.includes('秘書に相談')))throw Error('Obsolete secretary button');
        await click('.sidebar [aria-keyshortcuts="Meta+2"]');
        await wait(()=>document.querySelector('main.secretary'));
        if(document.querySelector('.task-detail'))throw Error('Task panel overlaps secretary');
        [...document.querySelectorAll('.secretary-header button')].find(b=>b.textContent==='戻る').click();
        await wait(()=>document.querySelector('.task-detail'));
      })()`);
      const chatMail=JSON.parse(fs.readFileSync(receiptFile+'.chat','utf8'));
      const body=chatMail[chatMail.indexOf('--body')+1];
      assert.ok(body.endsWith('[Maruta 返信先 Orca: ui-1]\n確認相手は田中さんです。'));
      const existingMail=JSON.parse(fs.readFileSync(receiptFile+'.existing-chat','utf8'));
      assert.ok(existingMail[existingMail.indexOf('--body')+1].endsWith('[Maruta 返信先 Orca: existing-ui]\nこのセッションの状況を教えて。'));
      const sent = fs.readFileSync(receiptFile, 'utf8');
      assert.ok(sent.includes('先週の議事録') && !sent.includes('まだ送らない自由相談の下書き'));
      win.webContents.debugger.attach('1.3');
      try{
        await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{
          features:[{name:'prefers-reduced-motion',value:'reduce'}]
        });
        const reduced=await win.webContents.executeJavaScript(`(async()=>{
          document.querySelector('.sidebar [aria-keyshortcuts="Meta+2"]').click();
          for(let i=0;i<150;i++){
            const badge=document.querySelector('.secretary-worktree>summary .secretary-working');
            if(badge)return badge.textContent.includes('作業中')&&getComputedStyle(badge,'::before').animationName==='none';
            await new Promise(r=>setTimeout(r,50));
          }
          return false;
        })()`);
        assert.equal(reduced,true,'Reduced motion keeps working label without animation');
      }finally{win.webContents.debugger.detach();}
      const worker='orca_session_id:same-worker';
      const history=[
        orcaMail('Maruta','[Maruta Chat minutes]','今週の議事録を整理してください。'),
        secretaryReply('[Maruta Topic minutes | 議事録の整理]\n担当に依頼しました。'),
        orcaMail('Maruta','[Maruta Chat metrics]','週次指標の集計もお願いします。'),
        secretaryReply('[Maruta Topic metrics | 週次指標の集計]\n同じ担当に集計を依頼しました。'),
        orcaMail('Maruta','[Maruta Chat schedule]','明日の会議は何時ですか？'),
        secretaryReply('[Maruta Topic schedule | 明日の会議]\n明日の会議は10時からです。'),
      ];
      const reportChecks=[
        ['議事録の配布先はどなたですか？','議事録の整理'],
        ['週次指標は集計済みで、数値を照合しています。','週次指標の集計'],
        ['議事録を整理し、共有用ファイルを保存しました。','議事録の整理'],
      ];
      const writeTopicHistory=entries=>{
        fs.writeFileSync(topicHistoryFile+'.tmp',JSON.stringify(entries));
        fs.renameSync(topicHistoryFile+'.tmp',topicHistoryFile);
      };
      async function verifyTopics(expected){
        return win.webContents.executeJavaScript(`(async()=>{
          const expected=${JSON.stringify(expected)};
          for(let i=0;i<150;i++){
            const replies=[...document.querySelectorAll('.secretary-message.assistant')];
            const matches=expected.map(([body,topic])=>{
              const row=replies.find(reply=>reply.querySelector('.chat-markdown')?.textContent===body);
              const heading=row?.querySelector('.secretary-message-topic');
              return heading?.textContent===topic&&heading.getClientRects().length&&heading.nextElementSibling.matches('.chat-markdown');
            });
            if(matches.every(Boolean)&&!document.querySelector('.secretary-feed').textContent.includes('[Maruta Topic '))return true;
            await new Promise(resolve=>setTimeout(resolve,50));
          }
          return false;
        })()`);
      }
      writeTopicHistory(history);
      assert.ok(await verifyTopics([['明日の会議は10時からです。','明日の会議']]),'Current topic is visible before the reports arrive');
      writeTopicHistory([...history,
        orcaMail(worker,'Re: [Maruta Topic minutes | 議事録の整理]','配布先を確認してください。'),
        secretaryReply(reportChecks[0][0]),
        orcaMail(worker,'進捗 [Maruta Topic metrics | 週次指標の集計]','照合を進めています。'),
        secretaryReply('[Maruta Topic metrics | 週次指標の集計]\n'+reportChecks[1][0]),
        orcaMail(worker,'worker_done','[Maruta Topic minutes | 議事録の整理]\n成果物を保存しました。'),
        secretaryReply(reportChecks[2][0]),
      ]);
      assert.ok(await verifyTopics(reportChecks),'Late reports retain their originating topics');
      await win.webContents.executeJavaScript('document.querySelector(\'.sidebar [aria-keyshortcuts="Meta+1"]\').click()');
      await verifyPage(1);
      await win.webContents.executeJavaScript('document.querySelector(\'.sidebar [aria-keyshortcuts="Meta+2"]\').click()');
      await verifyPage(2);
      assert.ok(await verifyTopics(reportChecks),'Report topics survive reopening the conversation');
      if(process.env.MARUTA_SECRETARY_SCREENSHOT){
        fs.writeFileSync(process.env.MARUTA_SECRETARY_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
      }
      console.log('Secretary UI: late question, progress and result topics retained after reopening; session views, scoped replies, Markdown, approval and dispatch passed');
      app.exit(0);
    } catch (e) {
      console.error(e);
      app.exit(1);
    }
  });
});
app.on('quit', () => fs.rmSync(dir, {force: true, recursive: true}));
require('../electron/main.cjs');

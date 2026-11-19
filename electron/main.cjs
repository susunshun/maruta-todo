'use strict';
const {safeLink}=require('./note-links.cjs');
const {drain}=require('./task-inbox.cjs');
const {safePermalink}=require('./slack.cjs');
const {SlackLaterFeed}=require('./slack-later.cjs');
const {SlackDiagnostics}=require('./slack-diagnostics.cjs');
const {fetchSlackWithInstructions,fetchSlackWithCommand}=require('./slack-instructions.cjs');
const {app,BrowserWindow,ipcMain,dialog,session,shell,powerMonitor}=require('electron');
const {BackupService}=require('./backups.cjs');
const {JsonImportService}=require('./json-import-service.cjs');
const path=require('node:path');
const fs=require('node:fs');
const {fileURLToPath}=require('node:url');
const {Store}=require('./store.cjs');
const {ChatService}=require('./chat.cjs');
const {suggestSlackTask}=require('./slack-task-draft.cjs');
const {CodexClient,discoverCodex}=require('./codex.cjs');
const {text}=require('./validation.cjs');
const {CodexMcpBridge}=require('./codex-mcp.cjs');
const {McpSlackService,templateFor}=require('./slack-mcp.cjs');
const {resolveDataDir}=require('./data-path.cjs');
app.setName('Maruta TODO');
// 新規インストールはユーザーのApplication Support、既存DBは元の場所を継続使用する。
const root=app.isPackaged?path.resolve(path.dirname(app.getPath('exe')),'../../..'):path.resolve(__dirname,'..');
const dataDir=resolveDataDir({isPackaged:app.isPackaged,root,appData:app.getPath('appData'),override:process.env.MICHI_DATA_DIR});
app.setPath('userData',path.join(dataDir,'electron'));
let window,store,chat,slack,slackLater,backups,importer,inboxTimer,quitting=false;
const html=path.resolve(__dirname,'../dist/index.html');
function trusted(event){try{return event.senderFrame===window?.webContents.mainFrame&&fileURLToPath(event.senderFrame.url)===html;}catch{return false;}}
function handle(name,fn){ipcMain.handle(`michi:${name}`,async(event,...args)=>{if(!trusted(event))throw new Error('許可されていない画面からの操作です。');try{return {ok:true,value:await fn(...args)};}catch(error){return {ok:false,error:String(error.message).slice(0,1000)};}});}
function state(projectId,scopeTaskId=null){const mode=store.settings().mode??'demo';return {...store.state(projectId,mode,scopeTaskId),running:chat.active?{id:chat.active.id,projectId:chat.active.projectId,scopeTaskId:chat.active.scopeTaskId}:null,codexPath:store.settings().codexPath||discoverCodex(),dataPath:store.file};}
function createWindow(){
  window=new BrowserWindow({width:1440,height:940,minWidth:1080,minHeight:720,title:'Maruta TODO',backgroundColor:'#f7f8f4',titleBarStyle:'hiddenInset',trafficLightPosition:{x:20,y:20},webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.webContents.on('will-navigate',event=>event.preventDefault());
  window.webContents.on('did-start-loading',()=>slackLater?.pause(false));
  window.loadFile(html);
}
if(!app.requestSingleInstanceLock()){app.quit();}else{
  app.on('second-instance',()=>{if(window){if(window.isMinimized())window.restore();window.show();window.focus();}});
  app.whenReady().then(async()=>{
    fs.mkdirSync(dataDir,{recursive:true,mode:0o700});
    const cwd=path.join(dataDir,'codex-workspace');fs.mkdirSync(cwd,{recursive:true,mode:0o700});
    store=await Store.open(path.join(dataDir,'michi.sqlite'));
    slack=new McpSlackService(store,new CodexMcpBridge({getExecutable:()=>store.settings().codexPath||discoverCodex(),defaultCwd:cwd}),path.join(dataDir,'slack-mcp.json'),cwd);
    chat=new ChatService(store,cwd,event=>{if(window&&!window.isDestroyed())window.webContents.send('michi:event',event);});
    session.defaultSession.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
    const slackDiagnostics=new SlackDiagnostics(app.getVersion());
    handle('openExternal',value=>{const url=safeLink(value);if(!url)throw new Error('リンクを開けません。');return shell.openExternal(url);});
    handle('slackDiagnosticLog',()=>slackDiagnostics.read());
    handle('slackStatus',()=>slack.status());
    handle('slackConnect',async input=>{
      const result=await slackDiagnostics.run('mcp.configure',trace=>slack.configure(input,trace));
      slackLater.liveResult=null;
      return result;
    });
    const fetchLater=({method,input},page)=>{
      if(method==='mcp')return slackDiagnostics.run('mcp.list',trace=>slack.list(page,trace));
      const executable=store.settings().codexPath||discoverCodex();
      const model=store.settings().model||undefined;
      if(method==='instructions')return slackDiagnostics.run('codex.fetch',trace=>
        slack.fetchCandidates(()=>fetchSlackWithInstructions(input,{defaultCwd:cwd,executable,model,trace}))
      );
      return slackDiagnostics.run('command.fetch',trace=>
        slack.fetchCandidates(()=>fetchSlackWithCommand(input,{defaultCwd:cwd,codexExecutable:executable,model,trace}),'command')
      );
    };
    const laterView=snapshot=>snapshot.sample?snapshot:{...snapshot,items:store.slackCandidates(snapshot.items)};
    let draftClient=null;
    slackLater=new SlackLaterFeed(path.join(dataDir,'slack-later.json'),fetchLater,snapshot=>{
      if(window&&!window.isDestroyed())window.webContents.send('michi:slack-later',laterView(snapshot));
    });
    handle('slackLaterState',()=>laterView(slackLater.state()));
    handle('slackLaterReload',async()=>{await slackLater.refresh();return laterView(slackLater.state());});
    handle('slackLaterSetEnabled',enabled=>laterView(slackLater.setEnabled(enabled)));
    handle('slackLaterImport',({key,projectId,status,draft})=>{
      const result=store.importSlack({projectId,status,items:[slackLater.item(key)],draft});
      slackLater.publish();
      return result;
    });
    handle('slackOpenMessage',key=>{
      const permalink=safePermalink(slackLater.item(key).permalink);
      if(!permalink)throw new Error('この投稿にはSlackの元リンクがありません。');
      return shell.openExternal(permalink);
    });
    handle('slackLaterSuggest',async ({key,title,notes,question,history})=>{
      if(draftClient)throw new Error('相談を実行中です。完了をお待ちください。');
      const item=slackLater.item(key),settings=store.settings();
      if(store.slackImportRecord(item))throw new Error('この項目は取り込み済みです。');
      const client=settings.mode==='codex'?new CodexClient({cwd,executable:settings.codexPath||discoverCodex()}):null;
      draftClient=client;
      try{return await suggestSlackTask({item,title,notes,question,history,mode:settings.mode,client,model:settings.model||undefined});}
      finally{client?.stop();draftClient=null;}
    });
    app.once('before-quit',()=>draftClient?.stop());
    handle('slackLaterPause',paused=>slackLater.pause(paused===true));
    handle('slackLaterSettings',()=>slackLater.source);
    handle('slackLaterMore',async()=>{
      await slackLater.loadMore();
      return laterView(slackLater.state());
    });
    handle('slackFetchWithInstructions',input=>slackLater.refresh({method:'instructions',input}));
    handle('slackFetchWithCommand',input=>slackLater.refresh({method:'command',input}));
    handle('slackMcpDiscover',folder=>slackDiagnostics.run('mcp.discover',trace=>slack.discover(folder,trace)));
    handle('slackMcpInspect',()=>slack.inspect());
    handle('slackMcpTemplate',schema=>templateFor(schema));
    handle('slackMcpChooseFolder',async()=>{const result=await dialog.showOpenDialog(window,{title:'Codex CLIで利用しているフォルダを選択',properties:['openDirectory','showHiddenFiles']});return result.canceled?null:result.filePaths[0];});
    handle('slackDisconnect',async()=>{const result=await slack.disconnect();slackLater.liveResult=null;slackLater.disconnectMcp();return result;});
    handle('slackList',()=>slackLater.refresh({method:'mcp'}));

    handle('state',projectId=>state(projectId));
    handle('taskState',(projectId,taskId)=>{if(typeof taskId!=='string'||!taskId)throw new Error('タスクを指定してください。');return state(projectId,taskId);});
    handle('addTask',data=>store.addTask(data));
    handle('updateTask',data=>store.updateTask(data));
    handle('moveTask',data=>store.moveTask(data));
    handle('archiveTask',data=>store.archiveTask(data));
    handle('addProject',name=>store.addProject(name));
    handle('saveLanes',data=>store.saveLanes(data));
    handle('send',data=>chat.start(data));
    handle('cancel',id=>chat.cancel(id));
    handle('applyProposal',(id,indices)=>store.applyProposal(id,indices));
    handle('dismissProposal',id=>store.dismissProposal(id));
    handle('undo',id=>{const result=store.undo(id);slackLater.publish();return result;});
    handle('checkCodex',()=>chat.check());
    handle('resetConversation',(projectId,taskId=null)=>{if(chat.active)throw new Error('相談が終わってから会話を再接続してください。');return store.resetThread(projectId,store.settings().mode??'demo',taskId);});
    handle('saveSettings',data=>{if(chat.active)throw new Error('相談が終わってから設定を変更してください。');if(!data||!['demo','codex'].includes(data.mode))throw new Error('モードが不正です。');const model=text(data.model??'','モデル',120,true);chat.client?.stop();chat.client=null;return store.setSettings({mode:data.mode,model});});
    handle('chooseCodex',async()=>{if(chat.active)throw new Error('相談が終わってから設定してください。');const result=await dialog.showOpenDialog(window,{title:'Codex CLIの実行ファイルを選択',defaultPath:discoverCodex()||undefined,properties:['openFile','showHiddenFiles']});if(result.canceled)return null;const selected=result.filePaths[0];fs.accessSync(selected,fs.constants.X_OK);chat.client?.stop();chat.client=null;store.setSettings({codexPath:selected});return selected;});
    handle('export',async projectId=>{const value=store.exportProject(projectId);const result=await dialog.showSaveDialog(window,{title:'TODOを書き出す（アーカイブを含む）',defaultPath:'maruta-tasks.json',filters:[{name:'JSON',extensions:['json']}]});if(result.canceled)return false;fs.writeFileSync(result.filePath,JSON.stringify({exportedAt:new Date().toISOString(),...value},null,2),{mode:0o600});return true;});
    backups=new BackupService(store,dataDir,{onError:message=>{if(window&&!window.isDestroyed())window.webContents.send('michi:event',{type:'backup-failed',text:message});}});
    handle('backupStatus',()=>backups.status());
    handle('backupChooseFolder',async()=>{const r=await dialog.showOpenDialog(window,{title:'バックアップの保存先を選択',defaultPath:backups.status().directory,properties:['openDirectory','createDirectory']});return r.canceled?null:r.filePaths[0];});
    handle('backupConfigure',input=>backups.configure(input));
    handle('backupNow',()=>backups.runNow());
    importer=new JsonImportService(store,dataDir);
    handle('importPreview',async()=>{
      if(chat.active)throw new Error('AI相談が終わってからインポートしてください。');importer.clear();
      const r=await dialog.showOpenDialog(window,{title:'Maruta TODOのJSONを選択',filters:[{name:'JSON',extensions:['json']}],properties:['openFile']});return r.canceled?null:importer.preview(r.filePaths[0]);
    });
    handle('importConfirm',token=>{if(chat.active)throw new Error('AI相談が終わってからインポートしてください。');return importer.confirm(token);});
    createWindow();
    inboxTimer=setInterval(()=>{
      try{
        drain(dataDir,store,result=>{
          if(window&&!window.isDestroyed())window.webContents.send('michi:event',{type:'codex-inbox',...result});
        });
      }catch(error){console.error('Codex inbox:',error.message);}
    },2000);
    backups.start();slackLater.start();powerMonitor.on('resume',()=>backups.tick());app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)createWindow();});
  }).catch(error=>{dialog.showErrorBox('Maruta TODOを起動できませんでした',error.message);app.quit();});
  app.on('window-all-closed',()=>app.quit());
  app.on('before-quit',()=>{if(!quitting){quitting=true;clearInterval(inboxTimer);backups?.stop();slackLater?.stop();chat?.stop();slack?.stop();}});
}

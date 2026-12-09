'use strict';
const {GoogleWorkspace}=require('./google-workspace.cjs');
const {RaindropAuth,loadRaindropClient}=require('./raindrop-auth.cjs');
const {RaindropWorkspace}=require('./raindrop-workspace.cjs');
const {Secretary,outgoing}=require('./secretary.cjs');
const {TaskRefinement}=require('./task-refinement.cjs');
const {ArticleSummaries}=require('./article-summaries.cjs');
const {ReadingList}=require('./reading-list.cjs');
const orca=require('./orca.cjs');
const {createOverviewReader}=require('./orca-overview.cjs');
const execFileAsync=require('node:util').promisify(require('node:child_process').execFile);
const {safeLink}=require('./note-links.cjs');
const {drain}=require('./task-inbox.cjs');
const {safePermalink}=require('./slack.cjs');
const {SlackLaterFeed}=require('./slack-later.cjs');
const {SlackDiagnostics}=require('./slack-diagnostics.cjs');
const {fetchSlackWithInstructions,fetchSlackWithCommand}=require('./slack-instructions.cjs');
const {app,BrowserWindow,ipcMain,dialog,net,session,shell,clipboard,powerMonitor,safeStorage}=require('electron');
const {BackupService}=require('./backups.cjs');
const {JsonImportService}=require('./json-import-service.cjs');
const path=require('node:path');
const fs=require('node:fs');
const {fileURLToPath}=require('node:url');
const {Store}=require('./store.cjs');
const {ChatService}=require('./chat.cjs');
const {suggestSlackTask}=require('./slack-task-draft.cjs');
const {HomeSuggestions}=require('./home-suggestions.cjs');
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
let homePages,window,store,chat,slack,slackLater,backups,importer,inboxTimer,googleWorkspace,quitting=false;
const html=path.resolve(__dirname,'../dist/index.html');
function trusted(event){try{return event.senderFrame===window?.webContents.mainFrame&&fileURLToPath(event.senderFrame.url)===html;}catch{return false;}}
function handle(name,fn){ipcMain.handle(`michi:${name}`,async(event,...args)=>{if(!trusted(event))throw new Error('許可されていない画面からの操作です。');try{return {ok:true,value:await fn(...args)};}catch(error){return {ok:false,error:String(error.message).slice(0,1000)};}});}
function state(projectId,scopeTaskId=null){const mode=store.settings().mode??'demo';return {...store.state(projectId,mode,scopeTaskId),running:chat.active?{id:chat.active.id,projectId:chat.active.projectId,scopeTaskId:chat.active.scopeTaskId}:null,codexPath:store.settings().codexPath||discoverCodex(),dataPath:store.file};}
function createWindow(){
  window=new BrowserWindow({width:1440,height:940,minWidth:1080,minHeight:720,title:'Maruta TODO',backgroundColor:'#eaf0fb',titleBarStyle:'hiddenInset',trafficLightPosition:{x:20,y:20},webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.webContents.on('will-navigate',event=>event.preventDefault());
  window.webContents.on('did-start-loading',()=>slackLater?.pause(false));
  for(const event of ['did-start-loading','render-process-gone','destroyed'])window.webContents.on(event,()=>homePages?.cancelAll());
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
    const petBundle=path.join(path.dirname(html),'Maruta Pets.app');
    const petStatusFile=path.join(app.getPath('appData'),'Maruta Pets','visibility.json');
    async function petsVisible(){
      try{
        const status=JSON.parse(await fs.promises.readFile(petStatusFile,'utf8'));
        if(status.bundle!==petBundle||!status.visible||!Number.isInteger(status.pid)||status.pid<=0)return false;
        process.kill(status.pid,0);
        return true;
      }catch{return false;}
    }
    handle('petsVisible',petsVisible);
    handle('setPetsVisible',async visible=>{
      if(typeof visible!=='boolean'||process.platform!=='darwin')throw new Error('Petsの表示を変更できません。');
      if(visible){
        const error=await shell.openPath(petBundle);
        if(error)throw new Error('Maruta Petsを起動できませんでした。'+error);
      }else{
        await execFileAsync(path.join(petBundle,'Contents/MacOS/MarutaPets'),['--hide']);
      }
      for(let attempt=0;attempt<50;attempt++){
        if(await petsVisible()===visible)return visible;
        await new Promise(resolve=>setTimeout(resolve,100));
      }
      throw new Error('Petsの表示状態を確認できませんでした。');
    });
    handle('revealSecretaryFile',value=>{
      if(typeof value!=='string'||!path.isAbsolute(value)||value.startsWith('//')||!fs.existsSync(value))
        throw new Error('ファイルが見つかりません。');
      shell.showItemInFolder(value);
    });
    handle('openExternal',value=>{const url=safeLink(value);if(!url)throw new Error('リンクを開けません。');return shell.openExternal(url);});
    const {GoogleMcp}=require('./google-mcp.cjs');
    const createWorkspaceClient=(mcpMode,skillFetch=false)=>new CodexClient({cwd:store.settings().googleMcpFolder||cwd,executable:store.settings().codexPath||discoverCodex(),mcpMode,skillFetch,defaultModel:store.settings().model||undefined});
    const mcp=new GoogleMcp(()=>createWorkspaceClient(true));
    const {HomePages}=require('./home-pages.cjs');
    homePages=new HomePages(store,()=>createWorkspaceClient(true,true),{version:app.getVersion(),logDir:path.join(dataDir,'skill-logs')});
    handle('homeSkills',()=>homePages.skills());
    handle('homePages',()=>homePages.pages());
    handle('homePageSave',input=>homePages.save(input));
    handle('homePageRemove',id=>homePages.remove(id));
    handle('homePageCopyLog',id=>{const value=homePages.diagnosticLog(id);clipboard.writeText(value);return value;});
    handle('homePageLog',id=>homePages.diagnosticLog(id));
    handle('skillApprovals',revision=>homePages.approvals(revision));
    handle('skillAnswer',(...args)=>homePages.answer(...args));
    handle('skillCancel',revision=>homePages.cancel(revision));
    handle('homePageCheck',(id,force)=>force==='cached'?homePages.cache.get(id)??null:homePages.check(id,force===true));
    googleWorkspace=new GoogleWorkspace(null,store,{mcp});
    handle('googleState',()=>googleWorkspace.state());
    handle('googleMcpSetInstructions',input=>googleWorkspace.setMcpInstructions(input));
    handle('googleMcpChooseFolder',async()=>{
      const result=await dialog.showOpenDialog(window,{title:'社内MCPを利用するCodexの作業フォルダ',properties:['openDirectory']});
      if(result.canceled)return googleWorkspace.state();
      store.setSettings({googleMcpFolder:result.filePaths[0]});
      googleWorkspace.reset();
      return googleWorkspace.refresh();
    });
    handle('googleRefresh',service=>googleWorkspace.refresh(service));
    handle('googleDetail',key=>googleWorkspace.detail(key));
    handle('googleMark',(key,value)=>googleWorkspace.mark(key,value));
    handle('googleImportTask',input=>googleWorkspace.importTask(input));
    let raindropClient=null,raindropClientError='';
    try{raindropClient=loadRaindropClient();}catch(e){raindropClientError=e.message;}
    const raindropAuth=new RaindropAuth(dataDir,{safeStorage,fetch:(url,options)=>net.fetch(url,{...options,credentials:'omit'}),client:raindropClient,openExternal:url=>shell.openExternal(url)});
    if(raindropClientError)raindropAuth.loadError=raindropClientError;
    const raindropWorkspace=new RaindropWorkspace(raindropAuth,store);
    const articleSummaries=new ArticleSummaries({workspace:raindropWorkspace,store,directory:dataDir,safeStorage,clientFactory:()=>new CodexClient({cwd,executable:store.settings().codexPath||discoverCodex()}),onChange:state=>{if(window&&!window.isDestroyed())window.webContents.send('michi:raindrop-summary',state);}});
    handle('raindropState',()=>raindropWorkspace.state());
    handle('raindropConnect',async(token)=>{articleSummaries.cancel();const old=raindropAuth.status().account?.id;if(token===undefined)await raindropAuth.connect();else await raindropAuth.connectPersonal(token);if(old&&old!==raindropAuth.status().account?.id)articleSummaries.forget(old);raindropWorkspace.reset();return raindropWorkspace.initialize();});
    handle('raindropCancelConnect',()=>{raindropAuth.cancel();return true;});
    handle('raindropDisconnect',()=>{articleSummaries.forget(raindropAuth.status().account?.id);raindropWorkspace.reset();raindropAuth.disconnect();return raindropWorkspace.state();});
    handle('raindropRefresh',()=>raindropWorkspace.initialize());
    handle('raindropList',input=>raindropWorkspace.list(input));
    handle('raindropMore',()=>raindropWorkspace.list(undefined,true));
    handle('raindropDetail',id=>raindropWorkspace.detail(id));
    handle('raindropImportTask',input=>raindropWorkspace.importTask(input));
    handle('raindropSetAI',enabled=>raindropWorkspace.setAI(enabled));
    handle('raindropSummaryState',()=>articleSummaries.state());
    handle('raindropSummarize',(ids,force)=>articleSummaries.generate(ids,force));
    handle('raindropSummarizeTop',()=>articleSummaries.generateTop());
    handle('raindropSummaryCancel',()=>articleSummaries.cancel());
    app.once('before-quit',()=>articleSummaries.cancel());
    app.once('before-quit',()=>raindropAuth.cancel());
    const readingList=new ReadingList(dataDir,{safeStorage,store});
    const readingSummaries=new ArticleSummaries({workspace:readingList,store,directory:dataDir,safeStorage,filename:'reading-summaries.enc',clientFactory:()=>new CodexClient({cwd,executable:store.settings().codexPath||discoverCodex()}),onChange:state=>{if(window&&!window.isDestroyed())window.webContents.send('michi:reading-summary',state);}});
    handle('readingState',()=>readingList.state());
    handle('readingList',input=>readingList.list(input));
    handle('readingDetail',id=>readingList.detail(id));
    handle('readingSave',input=>readingList.saveAndSummarize(input,readingSummaries));
    handle('readingMark',input=>readingList.mark(input));
    handle('readingSetAuto',enabled=>{const state=readingList.setAutoSummary(enabled);if(!enabled)readingSummaries.cancel();return state;});
    handle('readingImportTask',input=>readingList.importTask(input));
    handle('readingSummaryState',()=>readingSummaries.state());
    handle('readingSummarize',(ids,force)=>readingSummaries.generate(ids,force));
    handle('readingSummarizeTop',()=>readingSummaries.generateTop());
    handle('readingSummaryCancel',()=>readingSummaries.cancel());
    app.once('before-quit',()=>readingSummaries.cancel());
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
    },{homeAutoRefresh:store.settings().homeAutoRefresh!==false});
    handle('setHomeAutoRefresh',enabled=>{
      if(typeof enabled!=='boolean')throw new Error('自動更新の設定値が不正です。');
      store.setSettings({homeAutoRefresh:enabled});
      slackLater.setHomeAutoRefresh(enabled);
      return laterView(slackLater.state());
    });
    handle('slackLaterState',()=>laterView(slackLater.state()));
    const homeSuggestions=new HomeSuggestions({store,later:slackLater,raindrop:()=>raindropWorkspace.aiContext(),clientFactory:()=>new CodexClient({cwd,executable:store.settings().codexPath||discoverCodex()})});
    handle('homeSuggestionsState',()=>homeSuggestions.state());
    handle('homeSuggestionsGenerate',()=>homeSuggestions.generate());
    handle('homeSuggestionsDismiss',id=>homeSuggestions.dismiss(id));
    handle('homeSuggestionReview',id=>homeSuggestions.review(id));
    app.once('before-quit',()=>homeSuggestions.stop());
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
    const refinements=new TaskRefinement(store,(skillCwd)=>new CodexClient({cwd:skillCwd??cwd,executable:store.settings().codexPath||discoverCodex()}));
    const conversation=new (require('./secretary-conversation.cjs').SecretaryConversation)(dataDir);
    const secretarySessions=new (require('./secretary-sessions.cjs').SecretarySessions)(conversation,store);
    handle('secretarySessions',()=>secretarySessions.read());
    handle('secretaryConnect',()=>conversation.connect());
    handle('secretaryRead',()=>conversation.read());
    handle('secretaryAcknowledge',tag=>conversation.acknowledge(tag));
    handle('secretaryTalk',(message,replyTo)=>conversation.send(message,replyTo));
    const secretary=new Secretary(store,refinements,safeStorage);
    handle('secretaryList',(project,task)=>secretary.list(project,task));
    handle('secretaryCreate',(project,task,message,mode)=>secretary.create(project,task,message,mode));
    handle('secretaryOperate',(id,version,action,opts)=>secretary.operate(id,version,action,opts));
    handle('secretaryIntent',(...args)=>secretary.intent(...args));
    handle('secretaryTargets',()=>secretary.orca.list());
    handle('secretaryPreview',(id,version)=>{
      const r=secretary.get(id);
      if(r.version!==version||r.state!=='ready')throw new Error('送信する版を再確認してください。');
      return outgoing(r,r.revisions.at(-1)).body;
    });
    handle('refinementCopy',markdown=>{text(markdown,'依頼書',80000);clipboard.writeText(markdown);});
    handle('refinementLoad',id=>refinements.load(id));
    handle('refinementGenerate',(id,mode,answers,phase,draft,level)=>refinements.generate(id,mode,answers,phase,true,draft,null,{level}));
    handle('refinementSave',(...args)=>refinements.save(...args));
    handle('refinementCancel',id=>refinements.cancel(id));
    app.once('before-quit',()=>{for(const id of refinements.jobs.keys())refinements.cancel(id);});
    handle('taskState',(projectId,taskId)=>{if(typeof taskId!=='string'||!taskId)throw new Error('タスクを指定してください。');return state(projectId,taskId);});
    const launchingTasks=new Set();
    handle('orcaWorkspaces',()=>orca.workspaces());
    handle('orcaSummary',createOverviewReader({
      readHistory:orca.summary,settings:()=>store.settings(),
      clientFactory:()=>new CodexClient({cwd,executable:store.settings().codexPath||discoverCodex()})
    }));
    handle('orcaLaunch',async(taskId,target)=>{
      const task=store.task(taskId);
      if(!task||task.deleted)throw new Error('タスクが見つかりません。');
      if(launchingTasks.has(taskId))throw new Error('このTodoのセッションを開始中です。');
      launchingTasks.add(taskId);
      try{
        const id=await orca.launch(task,target);
        try{return store.setOrcaSession(taskId,id,task.title);}
        catch{throw new Error('セッションは開始済みです。紐付け用ID: orca_session_id:'+id);}
      }finally{launchingTasks.delete(taskId);}
    });
    handle('orcaList',orca.sessions);
    handle('orcaLinks',taskId=>store.orcaSessions(taskId));
    handle('orcaLocate',id=>orca.locate(id));
    handle('orcaOpen',async(id,key)=>{
      const result=await orca.openLocation(id,key);
      if(result.opened)await execFileAsync('/usr/bin/open',['-b','com.stablyai.orca']);
      return result;
    });
    handle('orcaLink',async(taskId,value)=>{
      const id=orca.sessionId(value);
      const places=await orca.locate(id);
      return store.setOrcaSession(taskId,id,places[0]?.title||id);
    });
    handle('orcaUnlink',(taskId,id)=>store.setOrcaSession(taskId,orca.sessionId(id),null));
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
    handle('codexModels',async()=>{
      const client=new CodexClient({cwd,executable:store.settings().codexPath||discoverCodex()});
      try{return await client.listModels();}finally{client.stop();}
    });
    handle('checkCodex',()=>chat.check());
    handle('resetConversation',(projectId,taskId=null)=>{if(chat.active)throw new Error('相談が終わってから会話を再接続してください。');return store.resetThread(projectId,store.settings().mode??'demo',taskId);});
    handle('saveSettings',data=>{if(chat.active)throw new Error('相談が終わってから設定を変更してください。');if(!data||!['demo','codex'].includes(data.mode))throw new Error('モードが不正です。');const model=text(data.model??'','モデル',120,true);chat.client?.stop();chat.client=null;if(data.mode!=='codex'){articleSummaries.cancel();readingSummaries.cancel();}return store.setSettings({mode:data.mode,model});});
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
    if (process.platform === 'darwin' && app.isPackaged) {
      if (require('../package.json').sparkleUpdates) require('./app-updates.cjs').installAppUpdates();
    }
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

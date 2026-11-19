'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const names=['openExternal','slackLaterImport','slackOpenMessage','slackLaterSuggest','slackLaterState','slackLaterReload','slackLaterSetEnabled','slackLaterPause','slackLaterSettings','slackLaterMore','slackStatus','slackDiagnosticLog','slackConnect','slackDisconnect','slackList','slackMcpDiscover','slackFetchWithInstructions','slackFetchWithCommand','slackMcpInspect','slackMcpTemplate','slackMcpChooseFolder','state','taskState','saveLanes','addTask','updateTask','moveTask','archiveTask','addProject','send','cancel','applyProposal','dismissProposal','undo','checkCodex','resetConversation','saveSettings','chooseCodex','export','backupStatus','backupChooseFolder','backupConfigure','backupNow','importPreview','importConfirm'];
const api={};
for(const name of names)api[name]=async(...args)=>{const result=await ipcRenderer.invoke(`michi:${name}`,...args);if(!result.ok)throw new Error(result.error);return result.value;};
api.onEvent=callback=>{const handler=(_event,payload)=>callback(payload);ipcRenderer.on('michi:event',handler);return()=>ipcRenderer.removeListener('michi:event',handler);};
api.onSlackLater=callback=>{const handler=(_event,payload)=>callback(payload);ipcRenderer.on('michi:slack-later',handler);return()=>ipcRenderer.removeListener('michi:slack-later',handler);};
contextBridge.exposeInMainWorld('michi',Object.freeze(api));

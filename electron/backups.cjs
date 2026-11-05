'use strict';
const fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const HOURS=[1,6,12,24,168];
function atomic(file,data){const temp=file+'.'+randomUUID()+'.tmp';try{fs.writeFileSync(temp,data,{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}finally{try{fs.unlinkSync(temp);}catch{}}}
function writeSnapshot(store,directory,{reason='manual',clock=Date.now}={}){
 if(typeof directory!=='string'||!path.isAbsolute(directory))throw new Error('バックアップ先のフォルダを選択してください。');
 fs.mkdirSync(directory,{recursive:true,mode:0o700});
 const date=new Date(clock()).toISOString(),name=`maruta-${reason}-${date.replace(/[:.]/g,'-')}-${randomUUID().slice(0,8)}`;
 const json=path.join(directory,name+'.json'),sqlite=path.join(directory,name+'.sqlite');
 // Use the last atomically committed bytes. sql.js db.export() can reset PRAGMAs;
 // exporting the live DB here would disable foreign-key enforcement.
 // JSON is the importable task snapshot; SQLite is the complete committed DB.
 // Publish JSON last, so its appearance means both files were successfully written.
 try{atomic(sqlite,Buffer.from(store.saved));atomic(json,JSON.stringify(store.exportBackup(date),null,2));}
 catch(error){for(const file of [json,sqlite]){try{fs.unlinkSync(file);}catch{}}throw error;}
 return {exportedAt:date,json,sqlite};
}
class BackupService{
 constructor(store,dataDir,{clock=Date.now,snapshot=writeSnapshot,onError=()=>{}}={}){
  this.store=store;this.file=path.join(dataDir,'backup-settings.json');this.clock=clock;this.snapshot=snapshot;this.onError=onError;this.timer=null;
  this.config={enabled:false,intervalHours:24,directory:path.join(dataDir,'backups'),lastSuccessAt:null,lastError:'',lastFiles:null};
  try{if(fs.existsSync(this.file)){const saved=JSON.parse(fs.readFileSync(this.file,'utf8'));this.validate(saved);this.config={...this.config,...saved};if(saved.lastSuccessAt&&!Number.isFinite(Date.parse(saved.lastSuccessAt)))this.config.lastSuccessAt=null;}}
  catch{this.config.lastError='バックアップ設定を読み取れませんでした。保存先と間隔を設定し直してください。';}
 }
 validate(input){if(!input||typeof input.enabled!=='boolean'||!HOURS.includes(input.intervalHours)||typeof input.directory!=='string'||!path.isAbsolute(input.directory)||input.directory.includes('\0'))throw new Error('バックアップの有効・間隔・保存先を確認してください。');}
 status(){return {...this.config,nextDueAt:this.config.enabled?new Date((Date.parse(this.config.lastSuccessAt)||0)+this.config.intervalHours*3600000).toISOString():null};}
 persist(config){atomic(this.file,JSON.stringify(config,null,2));this.config=config;}
 configure(input){
  this.validate(input);const next={...this.config,enabled:input.enabled,intervalHours:input.intervalHours,directory:input.directory,lastError:''};
  if(next.enabled){const result=this.snapshot(this.store,next.directory,{reason:'auto',clock:this.clock});next.lastSuccessAt=result.exportedAt;next.lastFiles=result;}
  this.persist(next);return this.status();
 }
 runNow(){
  try{const result=this.snapshot(this.store,this.config.directory,{reason:'manual',clock:this.clock});this.persist({...this.config,lastSuccessAt:result.exportedAt,lastFiles:result,lastError:''});return this.status();}
  catch(error){this.failure();throw new Error('バックアップを保存できませんでした。保存先の空き容量と書き込み権限を確認してください。');}
 }
 failure(){const message='バックアップを保存できませんでした。保存先の空き容量と書き込み権限を確認してください。';const changed=this.config.lastError!==message;this.config={...this.config,lastError:message};try{this.persist(this.config);}catch{}if(changed)this.onError(message);}
 tick(){if(!this.config.enabled||this.clock()-(Date.parse(this.config.lastSuccessAt)||0)<this.config.intervalHours*3600000)return;try{const result=this.snapshot(this.store,this.config.directory,{reason:'auto',clock:this.clock});this.persist({...this.config,lastSuccessAt:result.exportedAt,lastFiles:result,lastError:''});}catch{this.failure();}}
 start(){this.stop();this.tick();this.timer=setInterval(()=>this.tick(),60000);this.timer.unref?.();}
 stop(){if(this.timer)clearInterval(this.timer);this.timer=null;}
}
module.exports={BackupService,writeSnapshot,HOURS};

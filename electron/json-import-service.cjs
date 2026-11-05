'use strict';
const fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {prepareImport,MAX_BYTES}=require('./import-json.cjs');
const {writeSnapshot}=require('./backups.cjs');
class JsonImportService{
 constructor(store,dataDir,{snapshot=writeSnapshot}={}){this.store=store;this.dataDir=dataDir;this.snapshot=snapshot;this.pending=null;}
 clear(){this.pending=null;}
 preview(file){
  this.clear();if(fs.statSync(file).size>MAX_BYTES)throw new Error('JSONファイルは20MBまでです。');
  const bytes=fs.readFileSync(file);if(bytes.length>MAX_BYTES)throw new Error('JSONファイルは20MBまでです。');let value;
  try{value=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));}catch{throw new Error('JSONを読み取れません。Maruta TODOから書き出したファイルを選択してください。');}
  const plan=prepareImport(value),token=randomUUID();this.pending={token,value};return {token,fileName:path.basename(file),...plan.summary};
 }
 confirm(token){
  if(!this.pending||this.pending.token!==token)throw new Error('もう一度JSONファイルを選択してください。');
  // Snapshot failure must stop the import before any task is added.
  this.snapshot(this.store,path.join(this.dataDir,'backups'),{reason:'before-import'});
  const result=this.store.importJSON(this.pending.value);this.clear();return result;
 }
}
module.exports={JsonImportService};

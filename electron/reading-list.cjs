'use strict';
const fs=require('node:fs'),path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const {text}=require('./validation.cjs');
const {safeLink}=require('./note-links.cjs');
const STATES=['unread','reading','read'];
function contentHash(item){return createHash('sha256').update(JSON.stringify([item.title,item.url,item.body])).digest('hex');}
function validateInput(input){
 if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('保存する内容を確認してください。');
 const body=text(input.body??'','本文',100000,true),rawURL=text(input.url??'','URL',4000,true),url=rawURL?safeLink(rawURL):null;
 if(rawURL&&(!url||new URL(url).username||new URL(url).password))throw new Error('URLはhttpまたはhttpsで入力してください。');
 if(!body&&!url)throw new Error('URLまたは本文を入力してください。');
 const title=text(input.title??'','タイトル',300,true)||body.split('\n').find(line=>line.trim())?.trim().slice(0,300)||new URL(url).hostname;
 if(!Array.isArray(input.tags??[])||(input.tags??[]).length>20)throw new Error('タグは20件まで入力できます。');
 const tags=[...new Set((input.tags??[]).map(t=>text(t,'タグ',80)).filter(Boolean))];
 const status=input.status??'unread';if(!STATES.includes(status))throw new Error('読む状態を選択してください。');
 return {title,url,body,tags,status};
}
class ReadingList{
 constructor(directory,{safeStorage,store,clock=()=>new Date().toISOString()}={}){
  this.file=path.join(directory,'reading-list.enc');this.safeStorage=safeStorage;this.store=store;this.clock=clock;this.records=[];this.nextId=1;this.autoSummary=false;this.query={status:'unread',tag:'',search:''};this.generation=1;this.cache=new Map();
  this.auth={status:()=>({connected:!this.loadError,account:{id:'reading-list'}})};
  try{
   if(fs.existsSync(this.file)){
    this.available();const saved=JSON.parse(safeStorage.decryptString(fs.readFileSync(this.file)));
    if(saved.version!==1||!Array.isArray(saved.items)||saved.items.length>500)throw new Error();
    const seen=new Set();this.records=saved.items.map(item=>{
     if(!Number.isSafeInteger(item.id)||item.id<1||seen.has(item.id)||!Number.isSafeInteger(item.version)||item.version<1)throw new Error();seen.add(item.id);
     return {...validateInput(item),id:item.id,version:item.version,archived:Boolean(item.archived),createdAt:String(item.createdAt),updatedAt:String(item.updatedAt),sourceRevision:contentHash(item)};
    });
    this.nextId=Math.max(0,...this.records.map(i=>i.id))+1;this.autoSummary=saved.autoSummary===true;
   }
  }catch{this.records=[];this.loadError='Reading Listを読み取れません。macOSのキーチェーンを利用できる状態でアプリを再起動してください。';}
  this.reindex();
 }
 available(){if(!this.safeStorage?.isEncryptionAvailable())throw new Error('macOSのキーチェーンを利用できないため、Reading Listを保存できません。');}
 reindex(){this.cache=new Map(this.records.map(i=>[i.id,{id:i.id,title:i.title,url:i.url,excerpt:i.body.slice(0,5000),note:'',sourceText:i.body,sourceRevision:i.sourceRevision,updatedAt:i.sourceRevision,archived:i.archived}]));}
 persist(records=this.records,autoSummary=this.autoSummary){
  if(this.loadError)throw new Error(this.loadError);this.available();
  const tmp=this.file+'.'+randomUUID()+'.tmp';
  try{fs.writeFileSync(tmp,this.safeStorage.encryptString(JSON.stringify({version:1,autoSummary,items:records})),{mode:0o600,flag:'wx'});fs.renameSync(tmp,this.file);}finally{fs.rmSync(tmp,{force:true});}
  this.records=records;this.autoSummary=autoSummary;this.reindex();
 }
 record(id){if(this.loadError)throw new Error(this.loadError);const item=this.records.find(i=>i.id===id);if(!item)throw new Error('Reading Listの項目が見つかりません。');return item;}
 item(id){this.record(id);return this.cache.get(id);}
 detail(id){const item=this.record(id);return {...item,imported:this.store.readingImportRecord(id)};}
 state(){
  const {status,tag,search}=this.query,needle=search.toLocaleLowerCase();
  const selected=this.records.filter(i=>(status==='archived'?i.archived:!i.archived&&(status==='all'||i.status===status))&&(!tag||i.tags.includes(tag))&&(!needle||[i.title,i.url,i.body,...i.tags].join('\n').toLocaleLowerCase().includes(needle))).sort((a,b)=>b.id-a.id);
  const counts=Object.fromEntries([...STATES,'all','archived'].map(s=>[s,this.records.filter(i=>s==='archived'?i.archived:!i.archived&&(s==='all'||i.status===s)).length]));
  return {connected:!this.loadError,account:{id:'reading-list'},error:this.loadError??null,autoSummary:this.autoSummary&&status!=='archived',autoSummaryEnabled:this.autoSummary,query:this.query,counts,tags:[...new Set(this.records.filter(i=>!i.archived).flatMap(i=>i.tags))].sort(),items:selected.map(i=>({id:i.id,title:i.title,url:i.url,tags:i.tags,status:i.status,archived:i.archived,version:i.version,createdAt:i.createdAt,updatedAt:i.sourceRevision,excerpt:i.body.slice(0,500),bodyLength:i.body.length,imported:this.store.readingImportRecord(i.id)}))};
 }
 list(input={}){
  const status=input.status??'unread';if(![...STATES,'all','archived'].includes(status))throw new Error('表示する状態を選択してください。');
  this.query={status,tag:text(input.tag??'','タグ',80,true),search:text(input.search??'','検索',300,true)};return this.state();
 }
 save(input){
  const fields=validateInput(input),old=input.id==null?null:this.record(input.id);
  if(old&&old.version!==input.version)throw new Error('別の操作で更新されています。一覧から開き直してください。');
  if(!old&&this.records.length>=500)throw new Error('Reading Listは500件まで保存できます。');
  const stamp=this.clock(),id=old?.id??this.nextId;
  if(!Number.isSafeInteger(id))throw new Error('新しい項目を作成できませんでした。');
  const item={...fields,id,archived:old?.archived??false,createdAt:old?.createdAt??stamp,updatedAt:stamp,version:(old?.version??0)+1,sourceRevision:contentHash(fields)};
  this.persist(old?this.records.map(i=>i.id===id?item:i):[...this.records,item]);if(!old)this.nextId++;
  return this.detail(id);
 }
 saveAndSummarize(input,summaries){
  const item=this.save(input);
  if(input.id==null&&this.store.settings().mode==='codex'){
   try{summaries.generate([item.id]);}catch(e){return {...item,summaryError:e.message};}
  }
  return item;
 }
 mark({id,version,status,archived}={}){
  const old=this.record(id);if(old.version!==version)throw new Error('別の操作で更新されています。一覧を更新してください。');
  if(status!==undefined&&!STATES.includes(status)||archived!==undefined&&typeof archived!=='boolean')throw new Error('状態を確認してください。');
  this.persist(this.records.map(i=>i.id===id?{...i,...(status?{status}:{}),...(archived===undefined?{}:{archived}),version:i.version+1,updatedAt:this.clock()}:i));
  return this.state();
 }
 setAutoSummary(enabled){if(typeof enabled!=='boolean')throw new Error('自動要約の設定を確認してください。');this.persist(this.records,enabled);return this.state();}
 importTask({id,projectId,title,notes}={}){const item=this.record(id);if(item.archived)throw new Error('先にアーカイブから戻してください。');return this.store.importReading({item,projectId,title,notes});}
}
module.exports={ReadingList,validateInput,contentHash};

'use strict';
const {text}=require('./validation.cjs');
const {safeLink}=require('./note-links.cjs');
const clip=(v,n)=>String(v??'').slice(0,n);
function normalizeBookmark(raw,collections=[]){
 if(!Number.isSafeInteger(raw?._id)||raw._id<=0)return null;
 let url=safeLink(raw.link);if(url){const u=new URL(url);if(u.username||u.password||url.length>4000)url=null;}
 const collectionId=raw.collection?.$id;
 return {id:raw._id,key:'raindrop:'+raw._id,title:clip(raw.title||url||'（タイトルなし）',300),url,domain:url?new URL(url).hostname:'',excerpt:clip(raw.excerpt,5000),note:clip(raw.note,5000),tags:Array.isArray(raw.tags)?raw.tags.filter(t=>typeof t==='string').slice(0,30).map(t=>clip(t,100)):[],collectionId,collectionName:collectionId===-1?'未分類':collections.find(c=>c.id===collectionId)?.title??'コレクション',time:clip(raw.created,100),updatedAt:clip(raw.lastUpdate,100),type:clip(raw.type,50)};
}
class RaindropWorkspace{
 constructor(auth,store){this.auth=auth;this.store=store;this.reset();}
 reset(){this.generation=(this.generation??0)+1;this.requestId=(this.requestId??0)+1;this.items=[];this.cache=new Map();this.collections=[];this.tags=[];this.query={collectionId:0,search:'',tag:''};this.page=-1;this.hasMore=false;this.busy=false;this.error=null;this.warning=null;this.updatedAt=null;}
 state(){const auth=this.auth.status(),account=auth.account?.id;return {...auth,error:this.error||auth.error,busy:this.busy,items:this.items.map(i=>({...i,imported:this.store.raindropImportRecord(account,i.id)})),collections:this.collections,tags:this.tags,query:this.query,hasMore:this.hasMore,updatedAt:this.updatedAt,warning:this.warning,aiEnabled:account?this.store.settings()['raindropAI:'+account]===true:false};}
 async initialize(){
  if(!this.auth.status().connected)return this.state();
  const generation=this.generation;
  const results=await Promise.allSettled([this.auth.request('/collections'),this.auth.request('/collections/childrens'),this.auth.request('/tags/0')]);
  if(generation!==this.generation)return this.state();
  this.collections=[...new Map(results.slice(0,2).flatMap(r=>r.status==='fulfilled'&&Array.isArray(r.value.items)?r.value.items:[]).filter(c=>Number.isSafeInteger(c._id)&&c._id>0).map(c=>[c._id,{id:c._id,title:clip(c.title,200),parentId:c.parent?.$id??null}])).values()];
  this.tags=(results[2].status==='fulfilled'&&Array.isArray(results[2].value.items)?results[2].value.items:[]).filter(t=>typeof t._id==='string').slice(0,1000).map(t=>clip(t._id,100));
  this.warning=results.some(r=>r.status==='rejected')?'コレクションまたはタグを取得できませんでした。更新して再試行してください。':null;
  return this.list();
 }
 validateQuery(input={}){
  const collectionId=input.collectionId??0;
  if(!Number.isSafeInteger(collectionId)||![0,-1,...this.collections.map(c=>c.id)].includes(collectionId))throw new Error('コレクションを一覧から選択してください。');
  return {collectionId,search:text(input.search??'','検索',300,true),tag:text(input.tag??'','タグ',100,true)};
 }
 async list(input=this.query,more=false){
  if(!this.auth.status().connected)throw new Error('Raindropに接続してください。');
  const query=this.validateQuery(input);
  if(more&&(!this.hasMore||JSON.stringify(query)!==JSON.stringify(this.query)))throw new Error('一覧を更新してから続きを取得してください。');
  const page=more?this.page+1:0;if(page>=10)throw new Error('500件まで表示できます。検索条件を絞ってください。');
  const generation=this.generation,requestId=++this.requestId;
  this.busy=true;this.error=null;
  try{
   const search=[query.search,query.tag?'#'+JSON.stringify(query.tag):''].filter(Boolean).join(' ');
   const params=new URLSearchParams({perpage:'50',page:String(page),sort:'-created',nested:'true',...(search?{search}:{})});
   const result=await this.auth.request('/raindrops/'+query.collectionId+'?'+params);
   if(!Array.isArray(result.items))throw new Error('Raindropのブックマークを読み取れませんでした。');
   if(generation!==this.generation||requestId!==this.requestId)return this.state();
   const next=result.items.slice(0,50).map(i=>normalizeBookmark(i,this.collections)).filter(Boolean);
   this.items=[...new Map([...(more?this.items:[]),...next].map(i=>[i.id,i])).values()];
   for(const item of next){this.cache.delete(item.id);this.cache.set(item.id,item);}while(this.cache.size>500)this.cache.delete(this.cache.keys().next().value);
   this.hasMore=result.items.length===50&&page<9;this.page=page;this.query=query;this.updatedAt=new Date().toISOString();
  }catch(e){if(generation===this.generation&&requestId===this.requestId)this.error=e.message;throw e;}
  finally{if(generation===this.generation&&requestId===this.requestId)this.busy=false;}
  return this.state();
 }
 item(id){const item=this.cache.get(id);if(!this.auth.status().connected||!item)throw new Error('Raindropの一覧を更新して選び直してください。');return {...item,imported:this.store.raindropImportRecord(this.auth.status().account.id,id)};}
 async detail(id){
  this.item(id);const generation=this.generation,result=await this.auth.request('/raindrop/'+id);
  if(generation!==this.generation)throw new Error('Raindropの接続が変更されました。');
  const item=normalizeBookmark(result.item,this.collections);if(item?.id!==id)throw new Error('ブックマークを取得できませんでした。');
  this.cache.set(id,item);this.items=this.items.map(i=>i.id===id?item:i);return this.item(id);
 }
 importTask({id,projectId,title,notes}={}){const item=this.item(id);return this.store.importRaindrop({account:this.auth.status().account.id,item,projectId,title,notes});}
 setAI(enabled){if(typeof enabled!=='boolean'||!this.auth.status().connected)throw new Error('Raindropへの接続を確認してください。');this.store.setSettings({['raindropAI:'+this.auth.status().account.id]:enabled});return this.state();}
 aiContext(){const state=this.state();return state.connected&&state.aiEnabled?{accountId:state.account.id,items:[...this.cache.values()].reverse().slice(0,40).map(i=>({...i,imported:this.store.raindropImportRecord(state.account.id,i.id)})),updatedAt:state.updatedAt}:null;}
}
module.exports={RaindropWorkspace,normalizeBookmark};

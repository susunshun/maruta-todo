'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const PAGE_SIZE=50;
const ID=/^[A-Z0-9]{2,40}$/;
function tokenValue(value){if(typeof value!=='string'||value.length>1000||! /^(?:xoxp-|xoxe\.xoxp-)[A-Za-z0-9._-]+$/.test(value.trim()))throw new Error('search:read権限を持つUser OAuth Token（xoxp-…）を入力してください。Bot Tokenは使用できません。');return value.trim();}
function sourceKey(team,channel,ts){if(!ID.test(team)||!ID.test(channel)||(!/^\d{9,16}\.\d{1,10}$/.test(ts)||!Number.isFinite(new Date(Number(ts)*1000).getTime())))throw new Error('Slackメッセージの識別情報が不正です。');return `${team}:${channel}:${ts}`;}
function safePermalink(value){try{const u=new URL(value);if(u.protocol==='https:'&&u.hostname.endsWith('.slack.com')&&!u.username&&!u.password&&!u.port&&/^\/archives\/[A-Z0-9]+\/p\d+$/.test(u.pathname)){u.search='';u.hash='';return u.href;}}catch{}return null;}
function readable(value){return String(value??'').replace(/<@([A-Z0-9]+)>/g,'@$1').replace(/<#[A-Z0-9]+\|([^>]+)>/g,'#$1').replace(/<!(here|channel|everyone)>/g,'@$1').replace(/<(https?:\/\/[^>|]+)(?:\|([^>]+))?>/g,(_m,url,label)=>label?`${label} (${url})`:url).replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');}
function safeItemId(value){
 return typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:+/=|-]{0,199}$/.test(value)?value:null;
}
function itemBodyReference(itemId,body){
 return '@later:'+createHash('sha256').update(JSON.stringify([itemId,body])).digest('hex');
}
function channelNameOf(row){
 const values=[row?.channel_name,row?.channelName,row?.channel?.name,row?.channel,row?.message?.channel?.name,row?.message?.channel_name,row?.message?.channel];
 for(const value of values){
  if(typeof value!=='string')continue;
  const name=value.trim().replace(/^#+/,'').trim();
  if(name && !/^(不明|unknown)$/i.test(name) && !/^[CDG][A-Z0-9]{7,}$/.test(name) && name!==row.channelId)return name.slice(0,100);
 }
 return null;
}
function normalizeMessage(match,identity,{allowBodyOnly=false}={}){
 try{
  const channel=match.channel?.id,ts=match.ts;
  const permalink=safePermalink(match.permalink),itemId=safeItemId(match.item_id);
  if((!permalink&&!itemId&&!allowBodyOnly)||typeof match.text!=='string'||!match.text.trim())return null;
  const messageKey=permalink?sourceKey(identity.teamId,channel,ts):null;
  const body=readable(match.text).slice(0,40000);
  const key=messageKey??(itemId?itemBodyReference(itemId,body):'@local:'+randomUUID());
  return {
   key,teamId:identity.teamId,channelId:channel,ts,permalink,...(itemId?{itemId}:{}),
   body,title:(body.split('\n').find(s=>s.trim())??'Slackからのタスク').trim().slice(0,300),
   channelName:channelNameOf(match),
   author:String(match.user??match.username??'不明').slice(0,100)
  };
 }catch{return null;}
}
const ERROR_MESSAGES={invalid_auth:'Slackの認証に失敗しました。トークンを設定し直してください。',token_revoked:'Slackのトークンが無効になっています。再接続してください。',token_expired:'Slackのトークンの有効期限が切れています。新しいトークンで再接続してください。',account_inactive:'Slackのアカウントまたはアプリが無効になっています。',missing_scope:'User Token Scopesにsearch:readを追加し、Slackアプリを再インストールして新しいUser OAuth Tokenを設定してください。',not_allowed_token_type:'ユーザー本人のUser OAuth Tokenを使用してください。Bot Tokenは使えません。',access_denied:'Slackまたはワークスペースの設定によりアクセスが拒否されました。',team_access_not_granted:'このワークスペースへのアクセスが許可されていません。'};
class SlackClient{
 constructor(token,{fetchImpl=globalThis.fetch,clock=Date.now}={}){this.token=tokenValue(token);this.fetch=fetchImpl;this.clock=clock;this.retryAt=0;}
 async call(method,params={}){if(!['auth.test','search.messages'].includes(method))throw new Error('許可されていないSlack操作です。');if(this.retryAt>this.clock())throw new Error(`Slackの取得制限中です。${Math.ceil((this.retryAt-this.clock())/1000)}秒後に再試行してください。`);
  let response;try{response=await this.fetch(`https://slack.com/api/${method}`,{method:'POST',headers:{Authorization:`Bearer ${this.token}`,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params).toString(),redirect:'error',signal:AbortSignal.timeout(15000)});}catch{throw new Error('Slackに接続できませんでした。ネットワーク接続を確認して再試行してください。');}
  if(response.status===429){const seconds=Math.min(3600,Math.max(1,Number(response.headers.get('retry-after'))||60));this.retryAt=this.clock()+seconds*1000;throw new Error(`Slackの取得制限に達しました。${seconds}秒後に再試行してください。`);}
  if(!response.ok)throw new Error('Slackのサーバーでエラーが発生しました。しばらく待って再試行してください。');
  let result;try{result=await response.json();}catch{throw new Error('Slackからの応答を読み取れませんでした。');}
  if(!result?.ok){if(result?.error==='ratelimited'){this.retryAt=this.clock()+60000;throw new Error('Slackの取得制限に達しました。60秒後に再試行してください。');}throw new Error(ERROR_MESSAGES[result?.error]??'Slackのリクエストを処理できませんでした。接続設定と権限を確認してください。');}return result;
 }
 async identify(){const r=await this.call('auth.test');if(!ID.test(r.team_id)||!ID.test(r.user_id)||r.bot_id)throw new Error('ユーザー本人のSlackアカウントで接続してください。');return {teamId:r.team_id,userId:r.user_id,teamName:String(r.team??r.team_id).slice(0,100),userName:String(r.user??r.user_id).slice(0,100)};}
 async saved(page=1){if(!Number.isInteger(page)||page<1||page>100)throw new Error('取得するページが不正です。');return this.call('search.messages',{query:'is:saved',count:String(PAGE_SIZE),page:String(page),sort:'timestamp',sort_dir:'desc',highlight:'false'});}
}
class SlackVault{
 constructor(file,safeStorage){this.file=file;this.storage=safeStorage;}
 async available(){if(!await this.storage.isAsyncEncryptionAvailable())throw new Error('MacのKeychainを利用できません。Keychainを利用できる状態にして再試行してください。');}
 async read(){if(!fs.existsSync(this.file))return null;await this.available();try{const {result}=await this.storage.decryptStringAsync(fs.readFileSync(this.file));const value=JSON.parse(result);tokenValue(value.token);if(!ID.test(value.identity?.teamId)||!ID.test(value.identity?.userId))throw new Error();return value;}catch{throw new Error('保存されたSlackの接続情報を読み取れません。このMacの接続を解除して設定し直してください。');}}
 async write(value){await this.available();let bytes;try{bytes=await this.storage.encryptStringAsync(JSON.stringify(value));}catch{throw new Error('Slackの接続情報を暗号化できませんでした。');}fs.mkdirSync(path.dirname(this.file),{recursive:true,mode:0o700});const tmp=this.file+'.'+randomUUID()+'.tmp';try{fs.writeFileSync(tmp,bytes,{mode:0o600});fs.renameSync(tmp,this.file);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}}
 remove(){if(fs.existsSync(this.file))fs.unlinkSync(this.file);}
}
class SlackService{
 constructor(store,vault,options={}){this.store=store;this.vault=vault;this.options=options;this.client=null;this.identity=null;this.cache=new Map();this.queue=Promise.resolve();}
 exclusive(fn){const result=this.queue.then(fn);this.queue=result.catch(()=>{});return result;}
 async load(){if(!this.client){const saved=await this.vault.read();if(saved){this.client=new SlackClient(saved.token,this.options);this.identity=saved.identity;}}return this.identity;}
 status(){return this.exclusive(async()=>({configured:Boolean(await this.load()),identity:this.identity}));}
 connect(token){return this.exclusive(async()=>{const client=new SlackClient(token,this.options),identity=await client.identify(),result=await client.saved(1);await this.vault.write({version:1,token:client.token,identity});this.client=client;this.identity=identity;this.cache.clear();return this.page(result,1);});}
 disconnect(){return this.exclusive(async()=>{this.vault.remove();this.client=null;this.identity=null;this.cache.clear();return {configured:false,identity:null};});}
 page(result,page){const matches=result.messages?.matches;if(!Array.isArray(matches))throw new Error('Slackの検索結果を読み取れませんでした。');const items=[];let skipped=0;for(const match of matches.slice(0,100)){const item=normalizeMessage(match,this.identity);if(item){this.cache.set(item.key,item);items.push(item);}else skipped++;}const pages=Number(result.messages.pagination?.page_count??result.messages.paging?.pages??1);const total=Number(result.messages.pagination?.total_count??result.messages.paging?.total??result.messages.total??items.length);return {configured:true,identity:this.identity,items:this.store.slackCandidates([...new Map(items.map(item=>[item.key,item])).values()]),page,hasMore:matches.length>0&&page<Math.min(100,Number.isFinite(pages)?pages:1),total:Number.isFinite(total)?total:items.length,skipped};}
 list(page=1){return this.exclusive(async()=>{if(!await this.load())throw new Error('Slackとの接続を設定してください。');const result=await this.client.saved(page);if(page===1)this.cache.clear();return this.page(result,page);});}
 import({projectId,status,keys}={}){return this.exclusive(async()=>{if(!this.identity)throw new Error('Slackの一覧を再取得してください。');if(!Array.isArray(keys)||!keys.length||keys.length>100||keys.some(k=>typeof k!=='string'))throw new Error('追加するメッセージを1〜100件選んでください。');const items=[...new Set(keys)].map(key=>{const item=this.cache.get(key);if(!item||item.teamId!==this.identity.teamId)throw new Error('一覧を再取得してメッセージを選び直してください。');return item;});const result=this.store.importSlack({projectId,status,items});return {...result,items:this.store.slackCandidates(items)};});}
 messageLink(key){const item=this.cache.get(key);if(!item)throw new Error('Slackの一覧を再取得してください。');return safePermalink(item.permalink);}
}
module.exports={SlackClient,SlackVault,SlackService,sourceKey,safePermalink,safeItemId,itemBodyReference,channelNameOf,normalizeMessage};

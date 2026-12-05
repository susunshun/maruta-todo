'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {randomBytes,createHash,randomUUID}=require('node:crypto');
const SCOPES={gmail:'https://www.googleapis.com/auth/gmail.readonly',calendar:'https://www.googleapis.com/auth/calendar.events.readonly',chat:'https://www.googleapis.com/auth/chat.messages.readonly'};
const SPACE_SCOPE='https://www.googleapis.com/auth/chat.spaces.readonly';
function clientFromJSON(value){
 const c=value?.installed;
 if(!c||typeof c.client_id!=='string'||!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(c.client_id)||typeof c.client_secret!=='string'||!c.client_secret)throw new Error('Google Cloudで作成した「デスクトップアプリ」のOAuthクライアントJSONを選択してください。');
 return {clientId:c.client_id,clientSecret:c.client_secret};
}
class GoogleAuth{
 constructor(directory,{safeStorage,openExternal,fetch:request=globalThis.fetch,clock=Date.now,timeoutMs=180000,client=null}={}){
  this.file=path.join(directory,'google-credentials.enc');this.safeStorage=safeStorage;this.openExternal=openExternal;this.fetch=request;this.clock=clock;this.timeoutMs=timeoutMs;this.session=null;this.loadError='';this.managedClient=client;
  if(fs.existsSync(this.file)){try{this.available();this.session=JSON.parse(safeStorage.decryptString(fs.readFileSync(this.file)));}catch{this.loadError='Googleの接続情報を読み取れません。macOSのキーチェーンを利用できる状態で、Googleでログインし直してください。';}}
  if(client)this.session=this.session?.clientId===client.clientId?{...this.session,...client}:{...client,services:['gmail','calendar','chat']};
 }
 available(){if(!this.safeStorage?.isEncryptionAvailable())throw new Error('macOSのキーチェーンを利用できないため、Googleの接続情報を保存できません。');}
 save(session){this.available();const temp=this.file+'.'+randomUUID()+'.tmp';try{fs.writeFileSync(temp,this.safeStorage.encryptString(JSON.stringify(session)),{mode:0o600,flag:'wx'});fs.renameSync(temp,this.file);this.session=session;this.loadError='';}finally{fs.rmSync(temp,{force:true});}}
 status(){return {configured:Boolean(this.session?.clientId),managed:Boolean(this.managedClient),connected:Boolean(this.session?.refreshToken),account:this.session?.account??null,services:this.session?.services??['gmail','calendar','chat'],error:this.loadError};}
 configure(json){if(this.managedClient)throw new Error('このアプリのGoogleログイン設定は管理者が共通設定しています。');if(this.pending)throw new Error('ログインを完了またはキャンセルしてから設定してください。');this.save({...clientFromJSON(json),services:['gmail','calendar','chat']});return this.status();}
 async json(url,options={}){
  let response;try{response=await this.fetch(url,{...options,signal:options.signal??AbortSignal.timeout(25000),redirect:'error'});}catch{throw new Error('Googleに接続できません。ネットワークを確認してください。');}
  let data;try{data=await response.json();}catch{throw new Error('Googleからの応答を読み取れませんでした。');}
  if(!response.ok){const chatDisabled=/Google Chat is turned off/i.test(String(data.error?.message??''));const error=new Error(chatDisabled?'このGoogleアカウントではGoogle Chatが無効です。Google Chatを一度開いてから更新してください。':response.status===401||data.error==='invalid_grant'?'Googleに再接続してください。':response.status===403?'Googleへのアクセスが許可されていません。APIの有効化、許可した権限、組織の設定を確認してください。':response.status===429?'Googleへのアクセスが混み合っています。少し待って更新してください。':'Googleからデータを取得できませんでした。再度お試しください。');error.status=response.status;error.reauth=data.error==='invalid_grant'||response.status===401;throw error;}
  return data;
 }
 tokenRequest(fields){return this.json('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)});}
 connect(services=['gmail','calendar','chat']){
  if(this.pending)return this.pending;
  if(!this.session?.clientId)throw new Error('このアプリにはGoogleログイン設定がありません。アプリ管理者に設定を依頼してください。');
  this.available();
  if(!Array.isArray(services)||!services.length||services.some(s=>!SCOPES[s]))throw new Error('連携するサービスを選択してください。');
  const client=this.session,generation=this.generation=(this.generation??0)+1;
  const pending=this.authorize(client,[...new Set(services)],generation).finally(()=>{if(this.pending===pending)this.pending=null;});this.pending=pending;return pending;
 }
 async authorize(client,services,generation){
  const verifier=randomBytes(32).toString('base64url'),state=randomBytes(32).toString('base64url');
  let accept,reject,timer;
  const callback=new Promise((resolve,fail)=>{accept=resolve;reject=fail;});callback.catch(()=>{});
  const server=http.createServer((req,res)=>{
   const url=new URL(req.url,'http://127.0.0.1');
   res.setHeader('Content-Type','text/plain; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
   if(req.method!=='GET'||url.pathname!=='/oauth2callback'){res.writeHead(404);res.end('Not found');return;}
   if(url.searchParams.get('state')!==state){res.writeHead(400);res.end('認証を確認できません。Maruta TODOから接続し直してください。');return;}
   if(url.searchParams.has('error')){res.end('Googleへの接続はキャンセルされました。Maruta TODOへ戻ってください。');reject(new Error('Googleへの接続はキャンセルされました。'));return;}
   const code=url.searchParams.get('code');if(!code){res.writeHead(400);res.end('認証コードがありません。');return;}
   res.end('Googleからの認証を受け取りました。Maruta TODOへ戻って接続結果を確認してください。');accept(code);
  });
  this.cancelLogin=()=>{reject(new Error('Googleへの接続をキャンセルしました。'));server.close();};
  try{
   await new Promise((resolve,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',resolve);});
   const redirect=`http://127.0.0.1:${server.address().port}/oauth2callback`;
   const scopes=['openid','email',...services.map(s=>SCOPES[s]),...(services.includes('chat')?[SPACE_SCOPE]:[])];
   const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');url.search=new URLSearchParams({client_id:client.clientId,redirect_uri:redirect,response_type:'code',scope:scopes.join(' '),access_type:'offline',prompt:'consent',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}).toString();
   timer=setTimeout(()=>reject(new Error('Googleログインの待機時間が過ぎました。もう一度接続してください。')),this.timeoutMs);
   await this.openExternal(url.href);const code=await callback;
   const tokens=await this.tokenRequest({client_id:client.clientId,client_secret:client.clientSecret,code,code_verifier:verifier,redirect_uri:redirect,grant_type:'authorization_code'});
   if(!tokens.access_token||!tokens.refresh_token)throw new Error('Googleのオフラインアクセスを許可して接続し直してください。');
   const profile=await this.json('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+tokens.access_token}});
   if(!profile.sub||!profile.email)throw new Error('Googleアカウントを確認できませんでした。');
   if(generation!==this.generation)throw new Error('Googleへの接続はキャンセルされました。');
   const granted=String(tokens.scope??scopes.join(' ')).split(' '),enabled=services.filter(s=>granted.includes(SCOPES[s])&&(s!=='chat'||granted.includes(SPACE_SCOPE)));
   if(!enabled.length)throw new Error('連携するサービスの閲覧権限を許可してください。');
   this.save({...client,services:enabled,accessToken:tokens.access_token,refreshToken:tokens.refresh_token,expiresAt:this.clock()+Number(tokens.expires_in??3600)*1000,account:{id:profile.sub,email:profile.email}});
   return this.status();
  }finally{clearTimeout(timer);server.close();this.cancelLogin=null;}
 }
 cancel(){this.generation=(this.generation??0)+1;this.cancelLogin?.();}
 async accessToken(force=false){
  if(!this.session?.refreshToken)throw new Error('Googleに接続してください。');
  if(!force&&this.session.accessToken&&this.session.expiresAt>this.clock()+60000)return this.session.accessToken;
  if(this.refreshing)return this.refreshing;
  const current=this.session;
  const pending=(async()=>{const tokens=await this.tokenRequest({client_id:current.clientId,client_secret:current.clientSecret,refresh_token:current.refreshToken,grant_type:'refresh_token'});if(this.session!==current)throw new Error('Googleの接続が変更されました。');if(!tokens.access_token)throw new Error('Googleに再接続してください。');this.save({...current,accessToken:tokens.access_token,refreshToken:tokens.refresh_token??current.refreshToken,expiresAt:this.clock()+Number(tokens.expires_in??3600)*1000});return tokens.access_token;})().finally(()=>{if(this.refreshing===pending)this.refreshing=null;});this.refreshing=pending;return pending;
 }
 async request(url,options={}){let token=await this.accessToken();try{return await this.json(url,{...options,headers:{...options.headers,Authorization:'Bearer '+token}});}catch(error){if(error.status!==401)throw error;token=await this.accessToken(true);return this.json(url,{...options,headers:{...options.headers,Authorization:'Bearer '+token}});}}
 async disconnect(){this.cancel();const token=this.session?.refreshToken;const client=this.session;this.session=null;fs.rmSync(this.file,{force:true});this.loadError='';if(token){try{await this.fetch('https://oauth2.googleapis.com/revoke',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token}),signal:AbortSignal.timeout(10000),redirect:'error'});}catch{}}if(client?.clientId)this.save({clientId:client.clientId,clientSecret:client.clientSecret,services:client.services});return this.status();}
}
module.exports={GoogleAuth,SCOPES,SPACE_SCOPE,clientFromJSON};

'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {randomBytes,randomUUID}=require('node:crypto');
function validateClient(value){
 const redirect=new URL(value?.redirectUri??'http://127.0.0.1:47835/raindrop/callback');
 if(typeof value?.clientId!=='string'||!value.clientId||value.clientId.length>300||typeof value?.clientSecret!=='string'||!value.clientSecret||value.clientSecret.length>500||redirect.protocol!=='http:'||redirect.hostname!=='127.0.0.1'||!redirect.port||redirect.pathname!=='/raindrop/callback'||redirect.search||redirect.hash||redirect.username||redirect.password)throw new Error('アプリ側のRaindropログイン設定を確認してください。');
 return {clientId:value.clientId,clientSecret:value.clientSecret,redirectUri:redirect.href};
}
function loadRaindropClient({directory=__dirname,env=process.env}={}){
 const file=env.MARUTA_RAINDROP_OAUTH_CLIENT_FILE||path.join(directory,'raindrop-oauth-client.json');
 if(!fs.existsSync(file)&&!env.MARUTA_RAINDROP_OAUTH_CLIENT_FILE)return null;
 try{if(fs.statSync(file).size>10000)throw new Error();return validateClient(JSON.parse(fs.readFileSync(file,'utf8')));}catch{throw new Error('アプリ側のRaindropログイン設定を読み取れません。');}
}
function connectionError(error,signal){
 const code=String(error?.message??'').match(/\bnet::(ERR_[A-Z0-9_]+)\b/)?.[1];
 let detail='ネットワークを確認してください。';
 if(signal.aborted||code?.includes('TIMED_OUT'))detail='応答がタイムアウトしました。';
 else if(code?.includes('CERT_')||code?.includes('SSL_'))detail='安全な接続を確立できません。証明書の設定を確認してください。';
 else if(code?.includes('PROXY')||code?.includes('TUNNEL'))detail='Mac のプロキシ設定を確認してください。';
 else if(code==='ERR_NAME_NOT_RESOLVED')detail='Raindrop のホスト名を解決できません。DNS 設定を確認してください。';
 return new Error('Raindropに接続できません。'+detail+(code?' ('+code+')':''));
}
class RaindropAuth{
 constructor(directory,{safeStorage,openExternal,client=null,fetch:request=globalThis.fetch,clock=Date.now,timeoutMs=180000}={}){
  this.file=path.join(directory,'raindrop-credentials.enc');this.safeStorage=safeStorage;this.openExternal=openExternal;this.client=client;this.fetch=request;this.clock=clock;this.timeoutMs=timeoutMs;this.generation=0;
  try{if(fs.existsSync(this.file)){this.available();const session=JSON.parse(safeStorage.decryptString(fs.readFileSync(this.file)));if(session.account?.id && (session.kind==='personal' ? Boolean(session.accessToken) : client&&session.clientId===client.clientId&&session.refreshToken))this.session=session;
   else if(session.refreshToken)this.loadError='接続方法が変わりました。Raindrop の個人用 Test token を入力してください。';}}catch{this.loadError='Raindropの接続情報を読み取れません。再接続してください。';}
 }
 available(){if(!this.safeStorage?.isEncryptionAvailable())throw new Error('macOSのキーチェーンを利用できる状態で接続してください。');}
 status(){return {configured:Boolean(this.client),connected:Boolean(this.session?.account),account:this.session?.account??null,connecting:Boolean(this.pending),error:this.loadError??''};}
 save(session){this.available();const temp=this.file+'.'+randomUUID()+'.tmp';try{fs.writeFileSync(temp,this.safeStorage.encryptString(JSON.stringify(session)),{mode:0o600,flag:'wx'});fs.renameSync(temp,this.file);this.session=session;this.loadError='';}finally{fs.rmSync(temp,{force:true});}}
 async json(url,options={}){
  const signal=options.signal??AbortSignal.timeout(25000);
  let response;try{response=await this.fetch(url,{...options,redirect:'error',signal});}catch(error){throw connectionError(error,signal);}
  if(Number(response.headers?.get('content-length'))>4000000)throw new Error('Raindropの応答が大きすぎます。検索条件を絞ってください。');
  let data;try{const raw=await response.text();if(raw.length>4000000)throw new Error();data=JSON.parse(raw);}catch{throw new Error('Raindropの応答を読み取れませんでした。');}
  if(!response.ok||data.result===false||data.error){const reauth=response.status===401||['invalid_grant','invalid_refresh_token','bad_refresh_token'].includes(data.error);const error=new Error(reauth?'Raindropに再接続してください。':response.status===429?'Raindropの取得制限中です。しばらく待って更新してください。':response.status===403?'Raindropへのアクセスが許可されていません。再接続してください。':'Raindropからデータを取得できませんでした。');error.status=response.status;error.reauth=reauth;throw error;}
  return data;
 }
 tokenRequest(fields){return this.json('https://api.raindrop.io/v1/oauth/access_token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({client_id:this.client.clientId,client_secret:this.client.clientSecret,...fields})});}
 async connectPersonal(value){
  const token=typeof value==='string'?value.trim():'';
  if(!/^[!-~]{1,4096}$/.test(token))throw new Error('Raindrop の Test token を確認してください。');
  this.available();this.cancel();
  const generation=this.generation;
  const profile=await this.json('https://api.raindrop.io/rest/v1/user',{headers:{Authorization:'Bearer '+token}});
  if(!Number.isSafeInteger(profile.user?._id)||profile.user._id<=0)throw new Error('Raindropアカウントを確認できませんでした。');
  if(generation!==this.generation)throw new Error('Raindropへの接続はキャンセルされました。');
  this.save({kind:'personal',accessToken:token,account:{id:String(profile.user._id),name:String(profile.user.fullName??'Raindrop').slice(0,200),email:String(profile.user.email??'').slice(0,300)}});
  return this.status();
 }
 connect(){
  if(this.pending)return this.pending;
  if(!this.client)throw new Error('このビルドにはRaindropの共通ログイン設定がありません。');
  this.available();const generation=++this.generation;
  const pending=this.authorize(generation).finally(()=>{if(this.pending===pending)this.pending=null;});this.pending=pending;return pending;
 }
 async authorize(generation){
  const state=randomBytes(32).toString('base64url'),redirect=new URL(this.client.redirectUri);
  let accept,reject,timer,received=false;
  const callback=new Promise((resolve,fail)=>{accept=resolve;reject=fail;});callback.catch(()=>{});
  const server=http.createServer((req,res)=>{
   res.setHeader('Content-Type','text/plain; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
   const url=new URL(req.url,'http://127.0.0.1');
   if(req.method!=='GET'||url.pathname!==redirect.pathname){res.writeHead(404);res.end('Not found');return;}
   if(received||url.searchParams.get('state')!==state){res.writeHead(400);res.end('認証を確認できません。Maruta TODOから接続し直してください。');return;}
   if(url.searchParams.has('error')){received=true;res.end('接続はキャンセルされました。Maruta TODOに戻ってください。');reject(new Error('Raindropへの接続はキャンセルされました。'));return;}
   const code=url.searchParams.get('code');if(!code||code.length>2000){res.writeHead(400);res.end('認証コードがありません。');return;}
   received=true;res.end('認証を受け取りました。Maruta TODOに戻って接続結果を確認してください。');accept(code);
  });
  this.cancelLogin=()=>{reject(new Error('Raindropへの接続をキャンセルしました。'));server.close();};
  try{
   await Promise.race([new Promise((resolve,fail)=>{server.once('error',()=>fail(new Error('認証の待受ポートを使用できません。他のMaruta TODOのログインを終了して再接続してください。')));server.listen(Number(redirect.port),'127.0.0.1',resolve);}),callback]);
   if(generation!==this.generation)throw new Error('Raindropへの接続はキャンセルされました。');
   timer=setTimeout(()=>reject(new Error('Raindropログインの待機時間が過ぎました。再接続してください。')),this.timeoutMs);
   const url=new URL('https://raindrop.io/oauth/authorize');url.search=new URLSearchParams({client_id:this.client.clientId,redirect_uri:redirect.href,response_type:'code',state}).toString();
   await this.openExternal(url.href);const code=await callback;
   const tokens=await this.tokenRequest({grant_type:'authorization_code',code,redirect_uri:redirect.href});
   if(!tokens.access_token||!tokens.refresh_token)throw new Error('Raindropの認証情報を取得できませんでした。');
   const profile=await this.json('https://api.raindrop.io/rest/v1/user',{headers:{Authorization:'Bearer '+tokens.access_token}});
   if(!Number.isSafeInteger(profile.user?._id)||profile.user._id<=0)throw new Error('Raindropアカウントを確認できませんでした。');
   if(generation!==this.generation)throw new Error('Raindropへの接続はキャンセルされました。');
   this.save({clientId:this.client.clientId,accessToken:tokens.access_token,refreshToken:tokens.refresh_token,expiresAt:this.clock()+Math.max(60,Number(tokens.expires_in)||1209600)*1000,account:{id:String(profile.user._id),name:String(profile.user.fullName??'Raindrop').slice(0,200),email:String(profile.user.email??'').slice(0,300)}});
   return this.status();
  }finally{clearTimeout(timer);server.close();this.cancelLogin=null;}
 }
 cancel(){++this.generation;this.cancelLogin?.();}
 async accessToken(force=false){
  const current=this.session;if(current?.kind==='personal')return current.accessToken;
  if(!current?.refreshToken)throw new Error('Raindropに接続してください。');
  if(!force&&current.accessToken&&current.expiresAt>this.clock()+60000)return current.accessToken;
  if(this.refreshing)return this.refreshing;
  const pending=(async()=>{const tokens=await this.tokenRequest({grant_type:'refresh_token',refresh_token:current.refreshToken});if(this.session!==current)throw new Error('Raindropの接続が変更されました。');if(!tokens.access_token)throw new Error('Raindropに再接続してください。');this.save({...current,accessToken:tokens.access_token,refreshToken:tokens.refresh_token??current.refreshToken,expiresAt:this.clock()+Math.max(60,Number(tokens.expires_in)||1209600)*1000});return tokens.access_token;})().finally(()=>{if(this.refreshing===pending)this.refreshing=null;});this.refreshing=pending;return pending;
 }
 async request(resource){
  // Only read endpoints are exposed; caller-provided URLs can never receive credentials.
  if(typeof resource!=='string'||!/^\/(?:collections(?:\/childrens)?|tags\/(?:0|-1|\d+)|raindrops\/(?:0|-1|\d+)|raindrop\/\d+)(?:\?[^#]*)?$/.test(resource))throw new Error('許可されていないRaindrop操作です。');
  const url='https://api.raindrop.io/rest/v1'+resource;
  let token=await this.accessToken();try{return await this.json(url,{headers:{Authorization:'Bearer '+token}});}catch(e){if(e.status!==401||this.session?.kind==='personal')throw e;token=await this.accessToken(true);return this.json(url,{headers:{Authorization:'Bearer '+token}});}
 }
 disconnect(){this.cancel();this.session=null;this.loadError='';fs.rmSync(this.file,{force:true});return this.status();}
}
module.exports={RaindropAuth,loadRaindropClient,validateClient};

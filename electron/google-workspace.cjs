'use strict';
const {safeLink}=require('./note-links.cjs');
const {promptPreview}=require('./google-mcp.cjs');
const DAY=86400000;
const clip=(value,size=1000)=>String(value??'').slice(0,size);
function apiURL(base,params){const url=new URL(base);url.search=new URLSearchParams(params).toString();return url.href;}
function dayBounds(clock=Date.now,days=1){const start=new Date(clock());start.setHours(0,0,0,0);const end=new Date(start);end.setDate(end.getDate()+days);return {start:start.toISOString(),end:end.toISOString(),date:[start.getFullYear(),String(start.getMonth()+1).padStart(2,'0'),String(start.getDate()).padStart(2,'0')].join('-')};}
function decodeEntities(text){return String(text??'').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(_,v)=>{const fixed={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};if(v[0]!=='#')return fixed[v.toLowerCase()];const n=v[1].toLowerCase()==='x'?parseInt(v.slice(2),16):parseInt(v.slice(1),10);return n>0&&n<=0x10ffff?String.fromCodePoint(n):'';});}
function htmlText(html){return decodeEntities(clip(html,200000).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'').replace(/<\s*(br\b[^>]*|\/(?:p|div|li|tr|h[1-6])\s*)>/gi,'\n').replace(/<[^>]*>/g,'')).replace(/\n{3,}/g,'\n\n').trim();}
function decodeHeader(value){return value.replace(/\?=\s+(?==\?)/g,'?=').replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi,(raw,charset,encoding,data)=>{try{const bytes=encoding.toLowerCase()==='b'?Buffer.from(data,'base64'):Buffer.from(data.replace(/_/g,' ').replace(/=([0-9a-f]{2})/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16))),'latin1');return new TextDecoder(charset).decode(bytes);}catch{return raw;}});}
function messageBody(payload){
 const plain=[],html=[],attachments=[];
 function visit(part,depth){if(!part||depth>20)return;if(part.filename){attachments.push(clip(part.filename,300));return;}if(part.body?.data){const bytes=Buffer.from(clip(part.body.data,300000),'base64url');const type=part.headers?.find(h=>h.name?.toLowerCase()==='content-type')?.value??'';const charset=/charset=["']?([^\s;"']+)/i.exec(type)?.[1]??'utf-8';let text;try{text=new TextDecoder(charset).decode(bytes);}catch{text=bytes.toString('utf8');}if(part.mimeType==='text/plain')plain.push(text);else if(part.mimeType==='text/html')html.push(text);}for(const child of part.parts??[])visit(child,depth+1);}
 visit(payload,0);return {body:clip(plain.length?plain.join('\n'):htmlText(html.join('\n')),100000),attachments};
}
function chatItem(message,space){return {key:'chat:'+message.name,service:'chat',resource:message.name,title:clip((message.text??message.formattedText??'添付・カード付きメッセージ').split('\n')[0],300),sender:clip(message.sender?.displayName??space.displayName??'Google Chat',200),spaceName:space.name,spaceLabel:clip(space.displayName??'ダイレクトメッセージ',200),time:message.createTime??null,summary:clip(message.text??message.formattedText??'本文のないメッセージです。元のChatで確認してください。',700),body:clip(message.text??message.formattedText??'',40000),url:safeLink(space.spaceUri)||'https://chat.google.com/'};}
class GoogleWorkspace{
 constructor(auth,store,{clock=Date.now,mcp=null}={}){this.mcp=mcp;this.auth=auth;this.store=store;this.clock=clock;this.reset();}
 reset(){this.generation=(this.generation??0)+1;this.feeds={};this.spaces=[];this.spacePage=null;this.pending=new Map();}
 state(){
  const auth=this.auth?.status()??{services:[],connected:false},account=auth.account?.id,selected=this.store.settings()['googleSpaces:'+account]??[];
  const services=this.services(auth);
  return {...auth,services,mcpEnabled:Boolean(this.mcp),prompts:promptPreview(dayBounds(this.clock,2),this.store.settings().googleMcpInstructions??{}),mcpInstructions:this.store.settings().googleMcpInstructions??{},mcpFolder:this.store.settings().googleMcpFolder??null,busy:this.pending.size>0,today:dayBounds(this.clock).date,selectedSpaces:selected,spaces:this.spaces,nextSpacePage:this.spacePage,
   feeds:Object.fromEntries(Object.entries(this.feeds).map(([service,value])=>{
    const owner=this.owner(service);
    const saved=owner?this.store.googleSavedItems(owner):[];
    const live=value.items??[],keys=new Set(live.map(i=>i.key));
    const retained=service==='calendar'?[]:saved.filter(i=>i.service===service&&!keys.has(i.key)).map(item=>({...item,savedLocally:true}));
    return [service,{...value,items:[...live,...retained].map(item=>({...item,...this.store.googleItemState(owner,item.key)}))}];
   }))};
 }
 setMcpInstructions(input){
  const instructions={};
  for(const service of ['gmail','calendar','home']){
   const value=input?.[service]??(service==='home'?this.store.settings().googleMcpInstructions?.home??'':undefined);
   if(typeof value!=='string'||value.length>2000)throw new Error('各サービスの追加指示は2000文字以内で入力してください。');
   instructions[service]=value.trim();
  }
  this.store.setSettings({googleMcpInstructions:instructions});
  this.generation++;
  this.pending=new Map();
  return this.state();
 }
 services(auth){return this.mcp?['gmail','calendar',...(auth.connected&&auth.services.includes('chat')?['chat']:[])]:auth.services;}
 owner(service){
  if(this.mcp&&service!=='chat'){
   const email=this.feeds[service]?.account;
   return email?(this.store.settings()['googleMcpOwner:'+email]??'mcp:'+email):null;
  }
  return this.auth?.status().account?.id;
 }
 async listSpaces(more=false){if(!this.auth?.status().services.includes('chat'))return this.state();const generation=this.generation,account=this.auth?.status().account?.id;if(!account)throw new Error('Googleに接続してください。');const data=await this.auth.request(apiURL('https://chat.googleapis.com/v1/spaces',{pageSize:100,...(more&&this.spacePage?{pageToken:this.spacePage}:{})}));if(generation!==this.generation)return this.state();const next=(data.spaces??[]).filter(s=>/^spaces\/[\w-]+$/.test(s.name));this.spaces=[...new Map([...(more?this.spaces:[]),...next].map(s=>[s.name,{name:s.name,displayName:clip(s.displayName??(s.spaceType==='DIRECT_MESSAGE'?'ダイレクトメッセージ':'グループチャット'),200),spaceUri:safeLink(s.spaceUri)}])).values()];this.spacePage=data.nextPageToken??null;return this.state();}
 setSpaces(names){if(!Array.isArray(names)||names.length>10||names.some(name=>!this.spaces.some(s=>s.name===name)))throw new Error('確認するChatスペースを一覧から10件以内で選んでください。');const account=this.auth?.status().account?.id;if(!account)throw new Error('Googleに接続してください。');this.generation++;this.pending=new Map();this.store.setSettings({['googleSpaces:'+account]:[...new Set(names)]});delete this.feeds.chat;return this.state();}
 async gmail(){const data=await this.auth.request(apiURL('https://gmail.googleapis.com/gmail/v1/users/me/messages',{q:'in:inbox is:unread',maxResults:20}));const account=this.auth?.status().account;
  const items=await Promise.all((data.messages??[]).map(async m=>{const value=await this.auth.request(apiURL('https://gmail.googleapis.com/gmail/v1/users/me/messages/'+encodeURIComponent(m.id),{format:'metadata'}));const header=name=>decodeHeader(clip(value.payload?.headers?.find(h=>h.name.toLowerCase()===name)?.value,500));return {key:'gmail:'+value.id,service:'gmail',resource:value.id,title:clip(header('subject')||'（件名なし）',300),sender:header('from'),time:new Date(Number(value.internalDate)||this.clock()).toISOString(),summary:decodeEntities(clip(value.snippet,700)),url:`https://mail.google.com/mail/?authuser=${encodeURIComponent(account.email)}#all/${encodeURIComponent(value.threadId??value.id)}`};}));
  return {items,hasMore:Boolean(data.nextPageToken),coverage:'受信トレイの未読メール・最新20件'};
 }
 async calendar(){const bounds=dayBounds(this.clock,2);const data=await this.auth.request(apiURL('https://www.googleapis.com/calendar/v3/calendars/primary/events',{timeMin:bounds.start,timeMax:bounds.end,singleEvents:true,orderBy:'startTime',maxResults:100}));return {items:(data.items??[]).filter(e=>e.status!=='cancelled').map(e=>({key:'calendar:'+e.id,service:'calendar',resource:e.id,title:clip(e.summary||'（タイトルなし）',300),sender:clip(e.organizer?.displayName??e.organizer?.email??'メインカレンダー',200),time:e.start?.dateTime??e.start?.date,end:e.end?.dateTime??e.end?.date,allDay:Boolean(e.start?.date),summary:clip(e.location??'',700),body:htmlText(e.description??''),location:clip(e.location,1000),url:safeLink(e.htmlLink),meetingUrl:safeLink(e.hangoutLink)})),hasMore:Boolean(data.nextPageToken),date:bounds.date,coverage:'メインカレンダー・今日と明日の予定（最大100件）'};}
 async chat(){if(!this.spaces.length)await this.listSpaces();const names=this.state().selectedSpaces;if(!names.length)return {items:[],coverage:'設定から確認するスペースを選択してください。',needsSpaces:true};
  const results=await Promise.allSettled(names.map(async name=>{const space=this.spaces.find(s=>s.name===name)??{name,displayName:name};const data=await this.auth.request(apiURL(`https://chat.googleapis.com/v1/${name}/messages`,{pageSize:20,orderBy:'createTime desc',filter:`createTime > "${new Date(this.clock()-7*DAY).toISOString()}"`}));return {items:(data.messages??[]).filter(m=>!m.deleteTime).map(m=>chatItem(m,space)),hasMore:Boolean(data.nextPageToken)};}));
  const success=results.filter(r=>r.status==='fulfilled').map(r=>r.value),failed=results.filter(r=>r.status==='rejected');if(!success.length)throw failed[0].reason;
  return {items:success.flatMap(r=>r.items).sort((a,b)=>Date.parse(b.time)-Date.parse(a.time)),hasMore:success.some(r=>r.hasMore),coverage:`選択した${names.length}スペース・直近7日・各20件（未読状態は取得しません）`,...(failed.length?{warning:`${failed.length}スペースを取得できませんでした。設定とアクセス権を確認してください。`}:{})};
 }
 async refresh(target){
  const auth=this.auth?.status()??{services:[],connected:false};
  if(!auth.connected&&!this.mcp)return this.state();
  const services=this.services(auth).filter(service=>target==null||service===target);
  await Promise.all(services.map(service=>{
   if(this.pending.has(service))return this.pending.get(service);
   const pending=this.refreshService(service,this.generation,auth).finally(()=>{
    if(this.pending.get(service)===pending)this.pending.delete(service);
   });
   this.pending.set(service,pending);
   return pending;
  }));
  return this.state();
 }
 async refreshService(service,generation,auth){
   try{
    const useMcp=this.mcp&&service!=='chat';
    const hints=this.store.settings().googleMcpInstructions??{};
    const value=useMcp?await this.mcp.list(service,dayBounds(this.clock,2),hints[service],hints.home):await this[service]();
    if(generation!==this.generation)return;
    if(useMcp){
     // Reuse this mailbox's existing local marks and task links across the transport change.
     const key='googleMcpOwner:'+value.account;
     if(!this.store.settings()[key]){
      const sameAccount=auth.account?.email?.toLowerCase()===value.account;
      this.store.setSettings({[key]:sameAccount?auth.account.id:'mcp:'+value.account});
     }
    }
    this.feeds[service]={...value,updatedAt:new Date(this.clock()).toISOString(),error:null};
   }catch(error){
    if(generation===this.generation)this.feeds[service]={...this.feeds[service],error:error.message,reauth:Boolean(error.reauth)};
   }

 }
 item(key){const item=Object.values(this.state().feeds).flatMap(f=>f.items??[]).find(item=>item.key===key);if(!item)throw new Error('一覧を更新して、項目を選択し直してください。');return item;}
 async detail(key){const generation=this.generation,item=this.item(key),account=this.owner(item.service);let detail=item;if(this.mcp&&item.service==='gmail'){detail={...item,...await this.mcp.detail(this.feeds.gmail.account,item.resource,this.store.settings().googleMcpInstructions?.gmail)};}else if(item.service==='gmail'){const m=await this.auth.request(apiURL('https://gmail.googleapis.com/gmail/v1/users/me/messages/'+encodeURIComponent(item.resource),{format:'full'}));detail={...item,...messageBody(m.payload)};}else if(item.service==='chat'){const space=this.spaces.find(s=>s.name===item.spaceName)??{name:item.spaceName,displayName:item.spaceLabel};const m=await this.auth.request('https://chat.googleapis.com/v1/'+item.resource);detail={...item,...chatItem(m,space)};}if(generation!==this.generation||this.owner(item.service)!==account)throw new Error('Googleの接続が変更されました。');return {...detail,...this.store.googleItemState(account,key)};}
 mark(key,value){const item=this.item(key);this.store.markGoogleItem(this.owner(item.service),key,value,item);return this.state();}
 async importTask({key,projectId,title,dueDate}){const account=this.owner(this.item(key).service);if(!account)throw new Error('Googleに接続してください。');const item=await this.detail(key);if(this.owner(item.service)!==account)throw new Error('Googleの接続が変更されました。');return this.store.importGoogle({account,key,projectId,title,dueDate,item});}
}
module.exports={GoogleWorkspace,dayBounds,messageBody,htmlText,decodeEntities,decodeHeader,chatItem};

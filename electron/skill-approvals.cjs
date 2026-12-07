'use strict';
const {randomUUID}=require('node:crypto');
const commandMethod='item/commandExecution/requestApproval';
const permissionMethod='item/permissions/requestApproval';
const approvalMethods=new Set([commandMethod,permissionMethod]);

// One instance owns a single turn on a single App Server connection.
class SkillApprovals {
 constructor(client,active,autoApprove=false){
  this.autoApprove=autoApprove;
  this.client=client;this.active=active;this.requests=new Map();this.seen=new Set();this.sequence=0;this.itemRequests=new Map();
  this.waitBudget=300000;this.waitSince=null;this.timer=null;
 }
 result(request,allow){
  if(request.method===commandMethod){
   const choices=request.params?.availableDecisions;
   const deny=choices&&!choices.includes('decline')&&choices.includes('cancel')?'cancel':'decline';
   return {decision:allow?'accept':deny};
  }
  const {network,fileSystem}=request.params?.permissions??{};
  return {permissions:allow?{...(network&&{network}),...(fileSystem&&{fileSystem})}:{},scope:'turn'};
 }
 request(message){
  const {id,params={}}=message;
  if(this.seen.has(id))return;
  this.seen.add(id);
  if(!params.turnId||params.threadId!==this.active.threadId||
    (this.active.turnId&&params.turnId!==this.active.turnId)){
   this.client.send({id,result:this.result(message,false)});return;
  }
  const request={...message,key:randomUUID(),sequence:++this.sequence};
  this.requests.set(id,request);this.itemRequests.set(params.itemId,request.sequence);
  this.client.trace('skill.approval.request',{request:request.sequence});
  if(this.active.turnId)this.activate();
 }
 activate(){
  for(const [id,r] of this.requests){
   if(r.params.turnId!==this.active.turnId){
    this.client.send({id,result:this.result(r,false)});this.requests.delete(id);continue;
   }
   const p=r.params;
   if(r.method===commandMethod&&((p.kind&&p.kind!=='command')||
      (!p.command&&!p.networkApprovalContext)||(p.availableDecisions&&!p.availableDecisions.includes('accept')))){
    this.finish(r,false,'unsupported');return;
   }
   if(r.method===permissionMethod&&!p.permissions?.network&&!p.permissions?.fileSystem){
    this.finish(r,false,'unsupported');return;
   }
   if(this.autoApprove)this.finish(r,true,'auto-allowed');
  }
  if(this.requests.size&&this.waitSince===null){
   this.active.pauseClock();this.waitSince=Date.now();
   this.timer=setTimeout(()=>this.finish(this.requests.values().next().value,false,'expired'),this.waitBudget);
  }
 }
 views(){
  return [...this.requests.values()].filter(r=>r.params.turnId===this.active.turnId).map(r=>{
   const p=r.params;
   return {key:r.key,skill:this.active.skill.name,operation:p.command??(r.method===commandMethod?'ネットワーク接続':'追加権限'),reason:p.reason||'理由の指定なし',
    scope:JSON.stringify({...(p.cwd&&{作業場所:p.cwd}),...(p.environmentId&&{環境:p.environmentId}),...(p.networkApprovalContext&&{接続先:p.networkApprovalContext}),
     アクセス:p.permissions??p.additionalPermissions??'このコマンドをサンドボックスの制限外で1回実行'},null,2)};
  });
 }
 answer(key,allow){
  const r=[...this.requests.values()].find(r=>r.key===key&&r.params.turnId===this.active.turnId);
  if(!r||typeof allow!=='boolean')return false;
  this.finish(r,allow,allow?'allowed':'denied');return true;
 }
 finish(r,allow,state){
  this.requests.delete(r.id);
  this.client.trace('skill.approval.'+state,{request:r.sequence});
  this.client.send({id:r.id,result:this.result(r,allow)});
  if(!allow){
   const messages={denied:'操作が拒否されたため、スキルの取得を停止しました。',unsupported:'今回のみ許可できる承認形式に対応していないため、取得を停止しました。',expired:'承認待ちが期限切れになりました。再度更新してください。'};
   this.client.stop(new Error(messages[state]));return;
  }
  this.resumeIfReady();
 }
 resolved(id){
  const r=this.requests.get(id);if(!r)return;
  this.requests.delete(id);this.client.trace('skill.approval.resolved',{request:r.sequence});this.resumeIfReady();
 }
 resumeIfReady(){
  if(this.requests.size||this.waitSince===null)return;
  clearTimeout(this.timer);this.waitBudget=Math.max(0,this.waitBudget-(Date.now()-this.waitSince));
  this.waitSince=null;this.active.resumeClock();
 }
 close(){
  clearTimeout(this.timer);
  for(const r of this.requests.values())this.client.trace('skill.approval.cancelled',{request:r.sequence});
  this.requests.clear();
 }
}
module.exports={SkillApprovals,approvalMethods};

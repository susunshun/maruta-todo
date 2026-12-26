'use strict';
const fs=require('node:fs'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto');
const digest=text=>createHash('sha256').update(text).digest('hex');
const canonicalId=id=>id.replace(/^chat:/,'').replace(/^orca_session_id:/,'');
function replyRevision(id,text,context=''){
  return digest('maruta-reply-v1\n'+canonicalId(id)+'\n'+Buffer.from(context).toString('base64')+'\n'+Buffer.from(text).toString('base64'));
}
function latestReply(history,preview=''){
  if(history.state==='working')return null;
  const entries=history.entries||[];
  const index=entries.findLastIndex(e=>e.kind==='message'&&e.role==='assistant'&&e.text);
  if(index<0)return null;
  const text=entries[index].text;
  if(preview&&!text.startsWith(preview))return null; // A delayed history must not acknowledge another reply.
  const context=entries.slice(0,index).findLast(e=>e.kind==='message'&&e.role==='user')?.text||'';
  return {text,context};
}
class SessionReceipts {
  constructor(directory){this.directory=directory;}
  file(id,revision){
    if(typeof id!=='string'||!id||!/[a-f0-9]{64}/.test(revision)||revision.length!==64)throw Error('返信の識別情報が不正です。');
    return path.join(this.directory,digest(canonicalId(id)),revision+'.json');
  }
  has(id,revision){
    try{const value=JSON.parse(fs.readFileSync(this.file(id,revision),'utf8'));return value.version===1&&value.revision===revision;}catch{return false;}
  }
  importLegacy(id,legacy,revision){
    if(!/^[a-f0-9]{64}$/.test(legacy))return;
    const marker=path.join(path.dirname(this.file(id,revision)),'legacy-'+legacy+'.json');
    fs.mkdirSync(path.dirname(marker),{recursive:true,mode:0o700});
    const temporary=marker+'.'+randomUUID()+'.tmp';
    try{
      fs.writeFileSync(temporary,JSON.stringify({version:1,revision}),{mode:0o600,flag:'wx'});
      try{fs.linkSync(temporary,marker);}catch(error){if(error.code!=='EEXIST')throw error;}
    }finally{try{fs.unlinkSync(temporary);}catch{}}
    if(JSON.parse(fs.readFileSync(marker,'utf8')).revision===revision)this.acknowledge(id,revision);
  }
  acknowledge(id,revision){
    const file=this.file(id,revision);fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
    const temporary=file+'.'+process.pid+'.'+randomUUID()+'.tmp';
    try{fs.writeFileSync(temporary,JSON.stringify({version:1,revision}),{mode:0o600,flag:'wx'});fs.renameSync(temporary,file);}
    finally{try{fs.unlinkSync(temporary);}catch{}}
  }
}
module.exports={SessionReceipts,replyRevision,latestReply,canonicalId};

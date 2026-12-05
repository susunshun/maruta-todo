'use strict';
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const run=promisify(execFile);
const executable=process.env.ORCA_CLI_COMMAND || '/Applications/Orca.app/Contents/Resources/bin/orca';
function sessionId(value){
  const id=typeof value==='string'?value.trim().replace(/^orca_session_id:/,''):'';
  if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(id))throw new Error('Orcaの「Copy Orca Session ID」で取得したIDを入力してください。');
  return id;
}
async function query(args){
  try{
    const {stdout}=await run(executable,[...args,'--environment','local','--json'],{timeout:10000,maxBuffer:16*1024*1024});
    const reply=JSON.parse(stdout);
    if(reply.ok)return reply.result;
  }catch(error){
    if(error.code==='ENOENT')throw new Error('Orca CLIが見つかりません。Orcaのインストール先を確認してください。');
  }
  throw new Error('Orcaに照会できませんでした。ローカルのOrcaが起動しているか、セッションIDが正しいか確認してください。');
}
function place(row){
  return {title:row.title||'無題のセッション',workspace:row.workspace||'',repo:row.repo||'',state:row.state||''};
}
async function sessions(){
  const result=await query(['agent','list']);
  return result.agents.filter(row=>row.agent==='codex'&&row.orcaSessionId)
    .sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0))
    .map(row=>({...place(row),id:sessionId(row.orcaSessionId)}));
}
async function locate(value){
  const id=sessionId(value);
  const result=await query(['agent','show','orca_session_id:'+id]);
  if(sessionId(result.orcaSessionId)!==id)throw new Error('Orcaの応答のセッションIDが一致しません。');
  return result.places.map(place);
}
module.exports={sessionId,sessions,locate};

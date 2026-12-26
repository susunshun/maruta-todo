'use strict';
const {createHash}=require('node:crypto');
const {query}=require('./orca.cjs');
const {classifySessionReport}=require('./orca-attention.cjs');
const {redact}=require('./redact.cjs');

class OrcaSessionList {
  constructor(store,request=query){this.store=store;this.request=request;this.fullReports=new Map();}
  read(){
    if(!this.pending)this.pending=this.collect().finally(()=>{this.pending=null;});
    return this.pending;
  }
  async collect(){
    const {agents}=await this.request(['agent','list']);
    const byId=new Map();
    for(const row of agents){
      if((row.hostId&&row.hostId!=='local')||!['chat','terminal'].includes(row.kind)||!row.orcaSessionId)continue;
      const previous=byId.get(row.orcaSessionId);
      if(!previous||(row.updatedAt||0)>(previous.updatedAt||0))byId.set(row.orcaSessionId,row);
    }
    const links=this.store.all(`SELECT o.session_id AS sessionId,o.title AS linkedTitle,t.id,t.title,t.project_id AS projectId,p.name AS projectName
      FROM orca_sessions o JOIN tasks t ON t.id=o.task_id JOIN projects p ON p.id=t.project_id
      WHERE t.deleted=0 ORDER BY p.name,t.title`);
    // Linked sessions remain visible even when Orca hides a sleeping or closed session.
    for(const {sessionId,linkedTitle} of links)if(!byId.has(sessionId))byId.set(sessionId,{title:linkedTitle||sessionId});
    for(const id of this.fullReports.keys())if(!byId.has(id))this.fullReports.delete(id);
    await Promise.all([...byId].filter(([id,a])=>{
      if(a.state==='working'||!(a.lastAssistantMessage?.length>=200))return false;
      const cached=this.fullReports.get(id);
      return cached?.version!==JSON.stringify([a.updatedAt,a.lastAssistantMessage])||Boolean(cached.retryAt&&Date.now()>=cached.retryAt);
    }).sort(([,a],[,b])=>(b.updatedAt||0)-(a.updatedAt||0))
      .slice(0,6).map(async([id,a])=>{
        const version=JSON.stringify([a.updatedAt,a.lastAssistantMessage]);
        const cached=this.fullReports.get(id);
        if(cached?.version===version&&(!cached.retryAt||Date.now()<cached.retryAt))return;
        let body=a.lastAssistantMessage,retryAt;
        try{
          const history=await this.request(['agent','read','orca_session_id:'+id,'--limit','12']);
          const latest=history.entries.findLast(e=>e.kind==='message'&&e.role==='assistant');
          if(history.orcaSessionId===id&&latest?.text?.startsWith(body))body=latest.text;
          else retryAt=Date.now()+30000;
        }catch{retryAt=Date.now()+30000;}
        this.fullReports.set(id,{version,body,retryAt});
      }));
    return [...byId].map(([id,a])=>{
      const cached=this.fullReports.get(id);
      const body=(cached?.version===JSON.stringify([a.updatedAt,a.lastAssistantMessage])?cached.body:a.lastAssistantMessage)||'';
      const action=a.state==='working'?null:classifySessionReport(body,{blocked:a.state==='blocked',failed:a.state==='failed'});
      if(action?.type==='result')action.resultKey=createHash('sha256').update(JSON.stringify([a.updatedAt,a.lastAssistantMessage])).digest('hex');
      return {id,title:a.title||id,workspace:a.workspace||'',worktreeId:a.worktreeId||'',repo:a.repo||'',
        state:a.state||'unknown',updatedAt:a.updatedAt||0,action,report:redact(body).slice(0,700),artifact:'',
        todos:links.filter(link=>link.sessionId===id).map(({sessionId,linkedTitle,...todo})=>todo)};
    }).sort((a,b)=>b.updatedAt-a.updatedAt||a.id.localeCompare(b.id));
  }
}
module.exports={OrcaSessionList};

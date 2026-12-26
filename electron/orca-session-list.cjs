'use strict';
const {createHash}=require('node:crypto');
const {query}=require('./orca.cjs');
const {classifySessionReport}=require('./orca-attention.cjs');
const {redact}=require('./redact.cjs');
const displayName=value=>typeof value==='string'&&!['-','—'].includes(value.trim())?value.trim():'';
const worktreeId=value=>typeof value==='string'?value.replace(/^id:/,'').normalize('NFC'):'';

class OrcaSessionList {
  constructor(store,request=query){this.store=store;this.request=request;this.fullReports=new Map();this.botsBySession=new Map();this.worktreesById=new Map();this.projectsById=new Map();}
  read(){
    if(!this.pending)this.pending=this.collect().finally(()=>{this.pending=null;});
    return this.pending;
  }
  async identifyWorktrees(){
    let worktrees;
    try{({worktrees}=await this.request(['worktree','list','--limit','10000']));}catch{return this.worktreesById;}
    if(!Array.isArray(worktrees))return this.worktreesById;
    this.worktreesById=new Map(worktrees.filter(row=>!row.hostId||row.hostId==='local')
      .map(row=>[worktreeId(row.id),row]));
    return this.worktreesById;
  }
  async identifyProjects(){
    let projects;
    try{({projects}=await this.request(['project','list']));}catch{return this.projectsById;}
    if(!Array.isArray(projects))return this.projectsById;
    const next=new Map();
    for(const project of projects){
      next.set(project.id,project);
      for(const repo of project.sourceRepoIds||[])next.set('source:'+repo,project);
    }
    this.projectsById=next;
    return next;
  }
  async identifyBots(){
    // Names are editable: use official chat membership and exact Dispatch process/workspace identities.
    let bots;
    try{({bots}=await this.request(['bot','list']));}catch{return this.botsBySession;}
    if(!Array.isArray(bots))return this.botsBySession;
    const previous=this.botsBySession,next=new Map();
    await Promise.all(bots.map(async bot=>{
      const identity={id:bot.id,name:bot.name,paused:bot.paused===true};
      try{
        const {chats}=await this.request(['bot','chats','--bot',bot.name]);
        for(const chat of chats){
          if(chat.closed)continue;
          const id=chat.id.replace(/^chat:/,'').replace(/^orca_session_id:/,'');
          next.set(id,{...identity,role:chat.home?'home':'chat'});
        }
      }catch{
        // A temporarily unavailable bot must not lose its identity on every refresh.
        for(const [id,known] of previous)if(known.id===bot.id&&known.role!=='work')next.set(id,{...known,...identity});
      }
      try{
        const {items}=await this.request(['bot','work','list','--bot',bot.name]);
        await Promise.all((items||[]).filter(item=>item.dispatchId&&(!item.server||item.server==='local')).map(async item=>{
          try{
            const detail=await this.request(['orchestration','worker-show','--dispatch',item.dispatchId,'--full']);
            const incarnation=detail.dispatch?.processIncarnation;
            const workspace=detail.worker?.worktreeId;
            if(typeof incarnation!=='string'||!incarnation.startsWith('structured:')||!workspace||
                detail.dispatch?.hostScope?.hostId!=='local')return;
            const id=incarnation.slice('structured:'.length);
            if(id&&!next.has(id))next.set(id,{...identity,role:'work',dispatchId:item.dispatchId,worktreeId:workspace});
          }catch{}
        }));
      }catch{
        for(const [id,known] of previous)if(known.id===bot.id&&known.role==='work'&&!next.has(id))next.set(id,{...known,...identity});
      }
    }));
    this.botsBySession=next;
    return next;
  }
  async collect(){
    const [{agents},botsBySession,worktreesById,projectsById]=await Promise.all([
      this.request(['agent','list']),this.identifyBots(),this.identifyWorktrees(),this.identifyProjects()
    ]);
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
      const worktree=worktreesById.get(worktreeId(a.worktreeId));
      const repoId=worktree?.repoId||worktreeId(a.worktreeId).split('::')[0];
      const project=projectsById.get(worktree?.projectId)||projectsById.get('source:'+repoId);
      const membership=botsBySession.get(id);
      const bot=membership&&(!membership.worktreeId||worktreeId(membership.worktreeId)===worktreeId(a.worktreeId))?membership:null;
      const state=bot?.paused&&bot.role!=='work'?'paused':a.state||'unknown';
      const cached=this.fullReports.get(id);
      const body=(cached?.version===JSON.stringify([a.updatedAt,a.lastAssistantMessage])?cached.body:a.lastAssistantMessage)||'';
      const action=state==='working'?null:classifySessionReport(body,{blocked:state==='blocked',failed:state==='failed'});
      if(action?.type==='result')action.resultKey=createHash('sha256').update(JSON.stringify([a.updatedAt,a.lastAssistantMessage])).digest('hex');
      return {id,title:a.title||id,workspace:worktree?.displayName||a.workspace||'',worktreeId:a.worktreeId||'',repo:a.repo||'',
        worktreeKey:worktree?.identity?.key||'',worktreePath:worktree?.path||'',
        orcaProjectId:project?.id||worktree?.projectId||'',orcaProjectName:displayName(project?.displayName)||displayName(a.repo)||'',
        state,bot,updatedAt:a.updatedAt||0,action,report:redact(body).slice(0,700),artifact:'',
        todos:links.filter(link=>link.sessionId===id).map(({sessionId,linkedTitle,...todo})=>todo)};
    }).sort((a,b)=>b.updatedAt-a.updatedAt||a.id.localeCompare(b.id));
  }
}
module.exports={OrcaSessionList};

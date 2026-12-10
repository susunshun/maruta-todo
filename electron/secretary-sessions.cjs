'use strict';
const {createHash}=require('node:crypto');
const {classifySessionReport}=require('./secretary-attention.cjs');
const {query} = require('./orca.cjs');
const {redact} = require('./secretary.cjs');
const {readTopicHeader} = require('./secretary-topics.cjs');

const sessionPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const prefix = 'orca_session_id:';
const marker = /(?:^|\n)\[Maruta Orca セッション: ([A-Za-z0-9][A-Za-z0-9_-]{0,199})\][ \t]*(?=\r?\n|$)/g;

function sessionFromHandle(value) {
  const id = typeof value === 'string' && value.startsWith(prefix) && value.slice(prefix.length);
  return id && sessionPattern.test(id) ? id : null;
}

function isLocalSession(place) {
  return (!place.hostId || place.hostId==='local') && ['chat','terminal'].includes(place.kind);
}

function time(value) {
  return (typeof value === 'number' ? value : Date.parse(value)) || 0;
}

function messageMetadata(body) {
  const sessions = [];
  const text = body.replace(marker, (_,id) => {sessions.push(id);return '';}).trimEnd();
  return {text:sessions.length?text:body,sessions};
}

function statusFromMail(mail) {
  const {body}=readTopicHeader(typeof mail.body==='string'?mail.body:'');
  let payload = mail.payload;
  if (typeof payload === 'string') {
    try {payload = JSON.parse(payload);} catch {payload = null;}
  }
  const field = label => {
    const re = new RegExp('^(?:[-*] +)?(?:\\*\\*)?'+label+'[：:](?:\\*\\*)? *(.+)$','m');
    return body.match(re)?.[1]?.trim() || '';
  };
  const question = mail.type === 'question' ? body : field('質問');
  const result = field('結果');
  const success = mail.type === 'worker_done' && payload?.outcome === 'succeeded';
  const failed = mail.type === 'worker_done' && payload?.outcome === 'failed';
  return {
    report:redact((result || body).trim()).slice(0,600),
    body,
    id:mail.id,
    question:redact(question).slice(0,600),
    result:success,
    failed,
    artifact:redact(typeof payload?.reportPath==='string'?payload.reportPath:field('成果物')).slice(0,500),
  };
}

class SecretarySessions {
  constructor(conversation,store,request=query) {
    this.conversation=conversation;
    this.store=store;
    this.request=request;
    this.fullReports=new Map();
  }

  async read() {
    if (this.refreshing) return this.refreshing;
    this.refreshing=this.collect().finally(()=>{this.refreshing=null;});
    return this.refreshing;
  }

  async completePreviews(agents, visible, reports) {
    for(const id of this.fullReports.keys()){
      if(!visible.has(id))this.fullReports.delete(id);
    }
    const pending=[];
    for(const id of visible){
      const agent=agents.get(id);
      const preview=agent?.lastAssistantMessage;
      if(typeof preview!=='string'||preview.length<200||agent.state==='working'||reports.has(id))continue;
      const version=JSON.stringify([agent.updatedAt,preview]);
      const cached=this.fullReports.get(id);
      if(cached?.version===version && (!cached.retryAt||Date.now()<cached.retryAt))continue;
      pending.push({id,version,preview});
    }
    await Promise.all(pending.slice(0,6).map(async ({id,version,preview})=>{
      let text=preview,retryAt;
      try {
        const history=await this.request(['agent','read',prefix+id,'--limit','12']);
        const latest=history.entries.findLast(e=>e.kind==='message'&&e.role==='assistant');
        if(history.orcaSessionId===id && latest?.text?.startsWith(preview))text=latest.text;
        else retryAt=Date.now()+30000;
      } catch {retryAt=Date.now()+30000;}
      this.fullReports.set(id,{version,text,retryAt});
    }));
  }

  async collect() {
    const secretary=this.conversation.state.id;
    const me = secretary ? prefix+secretary : null;
    const [{agents},{messages}]=await Promise.all([
      this.request(['agent','list']),
      // The agent list can still be used if mailbox reports are temporarily unavailable.
      me ? this.request(['orchestration','inbox','--limit','200','--full']).catch(()=>({messages:[]})) : {messages:[]}
    ]);
    const local = agents.filter(a=>isLocalSession(a) && typeof a.orcaSessionId==='string' && sessionPattern.test(a.orcaSessionId));
    const byId = new Map();
    for(const agent of local){
      const id=agent.orcaSessionId;
      if(!byId.has(id) || time(agent.updatedAt)>time(byId.get(id).updatedAt))byId.set(id,agent);
    }
    const paneToSession = new Map(local.filter(a=>a.paneKey).map(a=>[a.paneKey,a.orcaSessionId]));
    const known = new Map(Object.entries(this.conversation.state.trackedSessions || {}));
    const mailSessions = new Map();
    const reports = new Map();
    const secretaryRuns = new Set();
    const outgoing=messages.filter(mail=>mail.from_handle===me);
    const terminalSessions=new Map();
    if(outgoing.some(mail=>mail.to_handle?.startsWith('term_'))) {
      try {
        const {terminals}=await this.request(['terminal','list','--limit','10000']);
        for(const terminal of terminals){
          if(terminal.orphaned || terminal.executionHostId && terminal.executionHostId!=='local') continue;
          const id=paneToSession.get(terminal.tabId+':'+terminal.leafId);
          if(id)terminalSessions.set(terminal.handle,id);
        }
      } catch {} // Chat sessions and already known sessions are still available.
    }
    for (const mail of outgoing) {
      if(mail.run_id)secretaryRuns.add(mail.run_id);
      const id = sessionFromHandle(mail.to_handle) || terminalSessions.get(mail.to_handle);
      if (!id || id===secretary) continue;
      mailSessions.set(mail.id,id);
      known.set(id,Math.max(known.get(id)||0,time(mail.created_at)));
    }
    for (const mail of messages) {
      const parent = mailSessions.get(mail.thread_id);
      const structuredId=mail.sender_pane_key?.match(/^structured-agent-session-([A-Za-z0-9_-]+):/)?.[1];
      const sender = sessionFromHandle(mail.from_handle) || paneToSession.get(mail.sender_pane_key) || structuredId;
      const runRecipient=typeof mail.run_id==='string' && mail.to_handle==='run:'+mail.run_id;
      const workerEvent=structuredId===sender && ['worker_done','question'].includes(mail.type);
      const toSecretary=mail.to_handle===me || runRecipient && (secretaryRuns.has(mail.run_id)||workerEvent);
      if(!sender || parent!==sender && !(known.has(sender)&&toSecretary))continue;
      if(time(mail.created_at)<(reports.get(sender)?.updatedAt||0))continue;
      reports.set(sender,{...statusFromMail(mail),updatedAt:time(mail.created_at)});
    }
    this.conversation.trackSessions([...known]);
    // Orca may omit sleeping/closed workers from agent list while agent show still knows them.
    const missing = [...known].filter(([id])=>!byId.has(id)).sort((a,b)=>b[1]-a[1]).slice(0,15);
    for (let i=0;i<missing.length;i+=5) {
      await Promise.all(missing.slice(i,i+5).map(async ([id])=>{
        try {
          const result=await this.request(['agent','show',prefix+id]);
          if (result.orcaSessionId!==id) return;
          const place=result.places.find(isLocalSession);
          if(place)byId.set(id,place);
        } catch {} // Keep known sessions visible if Orca cannot reopen them.
      }));
    }
    const visible = new Set([...byId.keys(),...known.keys()]);
    visible.delete(secretary);
    const todosBySession = new Map();
    const links = this.store.all(`SELECT o.session_id AS sessionId,t.id,t.title,t.project_id AS projectId,p.name AS projectName
      FROM orca_sessions o JOIN tasks t ON t.id=o.task_id JOIN projects p ON p.id=t.project_id
      WHERE t.deleted=0 ORDER BY p.name,t.title`);
    for(const {sessionId,...todo} of links){
      if(!visible.has(sessionId))continue;
      if(!todosBySession.has(sessionId))todosBySession.set(sessionId,[]);
      todosBySession.get(sessionId).push(todo);
    }
    const currentReports = new Map([...reports].filter(([id,mail])=>mail.updatedAt>=(known.get(id)||0)-999));
    await this.completePreviews(byId,visible,currentReports);
    return [...visible].map(id=>{
      const agent=byId.get(id);
      const mail=currentReports.get(id);
      const updatedAt=Math.max(time(agent?.updatedAt),reports.get(id)?.updatedAt||0,known.get(id)||0);
      const preview=agent?.lastAssistantMessage||'';
      const cached=this.fullReports.get(id);
      const body=mail?.body || (cached?.version===JSON.stringify([agent?.updatedAt,preview])?cached.text:preview);
      const state=agent?.state || (mail?'done':'unknown');
      const action=state==='working'?null:classifySessionReport(body,{
        question:mail?.question,blocked:state==='blocked',failed:mail?.failed||state==='failed',result:mail?.result
      });
      if(action?.type==='result'){
        action.resultKey=createHash('sha256').update(JSON.stringify(mail?.id??[agent?.updatedAt,preview])).digest('hex');
      }
      return {
        id,title:agent?.title||id,workspace:agent?.workspace||'',
        worktreeId:agent?.worktreeId||'',repo:agent?.repo||'',state,action,updatedAt,
        todos:todosBySession.get(id)||[],
        report:mail?.report || redact(body).slice(0,700),
        artifact:mail?.artifact||'',
      };
    }).sort((a,b)=>b.updatedAt-a.updatedAt || a.id.localeCompare(b.id));
  }
}

module.exports={SecretarySessions,messageMetadata,sessionPattern,isLocalSession};

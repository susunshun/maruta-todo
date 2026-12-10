'use strict';
const {query} = require('./orca.cjs');
const {redact} = require('./secretary.cjs');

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
  const body = typeof mail.body==='string'?mail.body:'';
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
    question:redact(question).slice(0,600),
    result:success || (!!result && !/^(なし|不明|未完了|作業中)[。！]?$/.test(result)),
    failed,
    artifact:redact(typeof payload?.reportPath==='string'?payload.reportPath:field('成果物')).slice(0,500),
  };
}

class SecretarySessions {
  constructor(conversation,store,request=query) {
    this.conversation=conversation;
    this.store=store;
    this.request=request;
  }

  async read() {
    if (this.refreshing) return this.refreshing;
    this.refreshing=this.collect().finally(()=>{this.refreshing=null;});
    return this.refreshing;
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
    return [...visible].map(id=>{
      const agent=byId.get(id);
      const lastSent=known.get(id)||0;
      const mail=reports.get(id);
      const currentReport=mail && mail.updatedAt>=lastSent-999;
      const todos=todosBySession.get(id)||[];
      const state=agent?.state==='working'?'working':
        currentReport&&mail.question?'question':
        currentReport&&mail.failed?'failed':
        currentReport&&mail.result?'completed':agent?.state || 'unknown';
      return {
        id,title:agent?.title||id,workspace:agent?.workspace||'',state,todos,
        updatedAt:Math.max(time(agent?.updatedAt),mail?.updatedAt||0,lastSent),
        report:currentReport&&mail.report || redact(agent?.lastAssistantMessage || '').slice(0,500),
        question:currentReport?mail.question:'',
        artifact:currentReport?mail.artifact:'',
      };
    }).sort((a,b)=>b.updatedAt-a.updatedAt || a.id.localeCompare(b.id));
  }
}

module.exports={SecretarySessions,messageMetadata,sessionPattern,isLocalSession};

'use strict';
const stateLabels={failed:'失敗',blocked:'ブロック中',waiting:'入力待ち',working:'作業中',paused:'一時停止',idle:'待機中',unknown:'状態不明'};
function runtimeState(state){return state==='done'?'idle':Object.hasOwn(stateLabels,state)?state:'unknown';}
function groupStates(sessions){
  const counts=new Map();
  for(const session of sessions){
    const state=runtimeState(session.state);
    counts.set(state,(counts.get(state)||0)+1);
  }
  return Object.keys(stateLabels).filter(state=>counts.has(state)).map(state=>({state,label:stateLabels[state],count:counts.get(state)}));
}
function projectName(session){return session.orcaProjectName||(session.repo&&!['-','—'].includes(session.repo)?session.repo:'')||(session.bot?'Bot':'プロジェクト不明');}
function groupByWorktree(sessions){
  const groups=new Map();
  for(const session of sessions){
    const id=session.worktreeId?.replace(/^id:/,'').normalize('NFC');
    // Official identity is stable across aliases; never use editable display names as identity.
    const key=session.worktreeKey||(id?'worktree:'+id:'session:'+session.id);
    if(!groups.has(key))groups.set(key,{key,name:session.workspace||'ワークツリー不明',repo:session.repo,
      projectName:projectName(session),projectId:session.orcaProjectId||'',
      path:session.worktreePath||(id?.includes('::')?id.slice(id.indexOf('::')+2):''),sessions:[]});
    groups.get(key).sessions.push(session);
  }
  const rows=[...groups.values()];
  const names=new Map();
  const label=row=>JSON.stringify([row.projectName,row.name]);
  for(const row of rows)names.set(label(row),(names.get(label(row))||0)+1);
  for(const row of rows)row.disambiguation=names.get(label(row))>1?(row.path||row.repo||'所属を確認できません'):'';
  return rows;
}
module.exports={stateLabels,runtimeState,groupStates,groupByWorktree,projectName};

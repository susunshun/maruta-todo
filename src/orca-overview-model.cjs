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
module.exports={stateLabels,runtimeState,groupStates};

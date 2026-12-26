'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {groupStates}=require('../src/orca-overview-model.cjs');

test('collapsed groups show every runtime state with counts, merging done and idle without hiding attention',()=>{
  const statuses=groupStates(['done','idle','working','waiting','blocked','failed','paused','unexpected'].map(state=>({state})));
  assert.deepEqual(statuses,[
    {state:'failed',label:'失敗',count:1},
    {state:'blocked',label:'ブロック中',count:1},
    {state:'waiting',label:'入力待ち',count:1},
    {state:'working',label:'作業中',count:1},
    {state:'paused',label:'一時停止',count:1},
    {state:'idle',label:'待機中',count:2},
    {state:'unknown',label:'状態不明',count:1}
  ]);
  assert.deepEqual(groupStates([]),[]);
});

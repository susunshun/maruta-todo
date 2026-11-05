'use strict';
const {randomUUID}=require('node:crypto');
const {text}=require('./validation.cjs');
const COLORS=['sage','blue','amber','purple','rose','slate','teal','orange'];
const DEFAULT_LANES=[
  {id:'todo',name:'TODO',color:'slate',is_done:0},
  {id:'doing',name:'DOING',color:'blue',is_done:0},
  {id:'pending',name:'PENDING',color:'amber',is_done:0},
  {id:'waiting',name:'WAITING',color:'purple',is_done:0},
  {id:'done',name:'DONE',color:'sage',is_done:1}
];
function normalizeLanes(rows,existing) {
  if(!Array.isArray(rows)||rows.length<2||rows.length>12)throw new Error('レーンは2〜12個で設定してください。');
  const known=new Set(existing.map(l=>l.id)),seen=new Set(),names=new Set(),idMap=new Map();
  const lanes=rows.map((row,position)=>{
    if(!row||typeof row.id!=='string'||seen.has(row.id))throw new Error('レーンのIDが不正または重複しています。');
    seen.add(row.id);let id=row.id;
    if(!known.has(id)){if(!/^new:[\w-]{1,80}$/.test(id))throw new Error('不明なレーンが含まれています。画面を更新してください。');id=randomUUID();}
    idMap.set(row.id,id);
    const name=text(row.name,'レーン名',32),key=name.normalize('NFKC').toLowerCase();
    if(names.has(key))throw new Error('レーン名が重複しています。別の名前にしてください。');names.add(key);
    if(!COLORS.includes(row.color))throw new Error('レーンの色を選択してください。');
    if(row.is_done!==0&&row.is_done!==1)throw new Error('完了レーンの指定が不正です。');
    return {id,name,color:row.color,is_done:row.is_done,position};
  });
  if(lanes.filter(l=>l.is_done).length!==1)throw new Error('完了として集計するレーンを1つ選んでください。');
  return {lanes,idMap,removed:existing.filter(l=>!seen.has(l.id))};
}
module.exports={COLORS,DEFAULT_LANES,normalizeLanes};

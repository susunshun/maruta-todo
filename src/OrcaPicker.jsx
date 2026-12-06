import React,{useMemo,useState} from 'react';

const pageSize=8;
const normalize=value=>String(value??'').normalize('NFKC').toLowerCase();
const states={working:'作業中',waiting:'待機中',done:'完了',blocked:'入力待ち'};
export default function OrcaPicker({items,mode,selected,onSelect,disabled}){
  const session=mode==='session';
  const noun=session?'セッション':'ワークツリー';
  const [query,setQuery]=useState(''),[repo,setRepo]=useState(''),[tree,setTree]=useState(''),[page,setPage]=useState(0);
  const groups=useMemo(()=>{
    const groups=new Map();
    for(const item of items){
      const key=item.repoKey||item.repo;
      if(key)groups.set(key,item.repo||key);
    }
    return [...groups].sort((a,b)=>a[1].localeCompare(b[1],'ja'));
  },[items]);
  const trees=useMemo(()=>{
    if(!session||!repo)return [];
    const options=new Map();
    for(const item of items){
      if((item.repoKey||item.repo)===repo&&item.worktreeId)options.set(item.worktreeId,item.workspace||item.worktreeId);
    }
    return [...options].sort((a,b)=>a[1].localeCompare(b[1],'ja'));
  },[items,session,repo]);
  const matches=useMemo(()=>{
    const words=normalize(query).trim().split(/\s+/).filter(Boolean);
    return items.filter(item=>{
      if(repo&&(item.repoKey||item.repo)!==repo)return false;
      if(tree&&item.worktreeId!==tree)return false;
      const text=normalize([item.name,item.title,item.workspace,item.repo,item.branch,item.path,item.worktreeId,item.id,states[item.state]].join(' '));
      return words.every(word=>text.includes(word));
    });
  },[items,repo,tree,query]);
  const offset=page*pageSize;
  function filter(setter,value){setter(value);setPage(0);onSelect('');}
  return <fieldset className="orca-picker" disabled={disabled}>
    <legend>{session?'紐付けるセッション':'開始先のワークツリー'}</legend>
    <label>リポジトリ<select aria-label="リポジトリ" value={repo} onChange={e=>{setTree('');filter(setRepo,e.target.value);}}>
      <option value="">すべてのリポジトリ</option>
      {groups.map(([key,label])=><option key={key} value={key}>{label}</option>)}
    </select></label>
    {trees.length>0&&<label>ワークツリー<select aria-label="ワークツリー" value={tree} onChange={e=>filter(setTree,e.target.value)}>
      <option value="">すべてのワークツリー</option>
      {trees.map(([key,label])=><option key={key} value={key}>{label}</option>)}
    </select></label>}
    <input type="search" aria-label={noun+'を検索'} value={query} placeholder={session?'会話名・ワークツリー名・IDで検索':'名前・ブランチ・パスで検索'}
      onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}} onChange={e=>filter(setQuery,e.target.value)}/>
    <small role="status">{matches.length?matches.length+'件中 '+(offset+1)+'–'+Math.min(offset+pageSize,matches.length)+'件':items.length?'条件に一致する候補はありません。':'候補はありません。'}</small>
    <div className="orca-results">{matches.slice(offset,offset+pageSize).map((item,i)=>
      <label key={item.id+'-'+i}><input type="radio" name={'orca-'+mode} checked={selected===item.id} onChange={()=>onSelect(item.id)}/>
        <span><strong>{item.title||item.name}</strong><small>{session?[item.repo,item.workspace,states[item.state],item.id.slice(0,8)].filter(Boolean).join(' · '):item.path}</small></span>
      </label>)}</div>
    {matches.length>pageSize&&<div className="orca-pages">
      <button type="button" className="text-btn" disabled={!page} onClick={()=>{setPage(page-1);onSelect('');}}>前の8件</button>
      <button type="button" className="text-btn" disabled={offset+pageSize>=matches.length} onClick={()=>{setPage(page+1);onSelect('');}}>次の8件</button>
    </div>}
  </fieldset>;
}

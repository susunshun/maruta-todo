import OrcaPicker from './OrcaPicker.jsx';
import React,{useEffect,useState} from 'react';

const api=window.michi;
const states={working:'作業中',waiting:'待機中',done:'完了',blocked:'入力待ち'};
function location(place){
  return [place.repo,place.workspace].filter(Boolean).join(' / ');
}
function SessionSummary({id}){
  const [data,setData]=useState(null),[error,setError]=useState('');
  useEffect(()=>{
    let active=true,timer;
    async function refresh(){
      try{
        const result=await api.orcaSummary(id);
        if(active){setData(result);setError('');}
      }catch(e){if(active)setError(e.message);}
      if(active)timer=setTimeout(refresh,30000);
    }
    refresh();
    return ()=>{active=false;clearTimeout(timer);};
  },[id]);
  return <div className="orca-summary">
    <strong>作業概況{data&&' · '+(states[data.state]||data.state||'状態不明')}</strong>
    {data?.lines.map((line,i)=><p key={i}>{line}</p>)}
    {data&&!data.lines.length&&<p>表示できる作業履歴はまだありません。</p>}
    {data?.unavailable&&<small>AI要約を取得できなかったため、会話履歴の抜粋を表示しています。</small>}
    {error?<small>{data?'更新できませんでした。前回の内容を表示しています。':error}</small>:!data&&<small>作業履歴を確認中…</small>}
  </div>;
}
export default function OrcaSessions({taskId,saveTask,onLinksChanged}){
  const [links,setLinks]=useState([]),[options,setOptions]=useState(null);
  const [workspaces,setWorkspaces]=useState(null),[workspace,setWorkspace]=useState('');
  const [createTree,setCreateTree]=useState(false),[treeName,setTreeName]=useState('');
  const repositories=[...new Map((workspaces||[]).filter(w=>w.repoKey).map(w=>[w.repoKey,w.repo])).entries()];
  async function chooseDestination(create){
    setOptions(null);setWorkspaces(null);setWorkspace('');setTreeName('');setCreateTree(create);
    setWorkspaces(await api.orcaWorkspaces());
  }
  const [selectedId,setSelectedId]=useState(null),[live,setLive]=useState(new Map());
  const link=links.find(item=>item.id===selectedId)??links[0];
  useEffect(()=>{
    if(!links.length)return;
    let active=true,timer;
    async function refreshList(){
      try{
        const rows=await api.orcaList();
        if(active)setLive(new Map(rows.slice().reverse().map(row=>[row.id,row])));
      }catch{if(active)setLive(new Map());}
      if(active)timer=setTimeout(refreshList,30000);
    }
    refreshList();
    return ()=>{active=false;clearTimeout(timer);};
  },[links]);
  const [value,setValue]=useState(''),[busy,setBusy]=useState(false);
  const [places,setPlaces]=useState({}),[error,setError]=useState('');
  useEffect(()=>{
    let current=true;
    api.orcaLinks(taskId).then(result=>{if(current)setLinks(result);})
      .catch(e=>{if(current)setError(e.message);});
    return ()=>{current=false;};
  },[taskId]);
  async function perform(action){
    setBusy(true);setError('');
    try{await action();}catch(e){setError(e.message);}finally{setBusy(false);}
  }
  async function open(id,key){
    const result=await api.orcaOpen(id,key);
    setPlaces(prev=>({...prev,[id]:result.places}));
  }
  async function attach(id){
    setLinks(await api.orcaLink(taskId,id));
    setSelectedId(id.trim().replace(/^orca_session_id:/,''));
    setOptions(null);setValue('');await onLinksChanged();
  }
  return <section className="subtasks-section orca-sessions">
    <div className="subtasks-heading"><h2>Orca 作業セッション <span>{links.length}件</span></h2>
      <div className="action-tools"><button disabled={busy} onClick={()=>perform(()=>chooseDestination(false))}>新規セッション</button>
      <button disabled={busy} onClick={()=>perform(()=>chooseDestination(true))}>新規ワークツリー</button>
      <button className="text-btn" disabled={busy} onClick={()=>perform(async()=>{
        setWorkspaces(null);setValue('');setOptions([]);setOptions(await api.orcaList());
      })}>セッションを選ぶ</button></div></div>
    {workspaces!==null&&<form onSubmit={e=>{e.preventDefault();perform(async()=>{
      if(!await saveTask())throw new Error('Todoの編集内容を保存してから開始してください。');
      const next=await api.orcaLaunch(taskId,createTree?{repoKey:workspace,name:treeName.trim()}:workspace);
      setSelectedId(next.find(item=>!links.some(old=>old.id===item.id))?.id??selectedId);
      setLinks(next);setWorkspaces(null);await onLinksChanged();
    });}}>
      {createTree?<fieldset className="orca-picker" disabled={busy}>
        <legend>新規ワークツリーの作成</legend>
        <label>作成先のリポジトリ<select value={workspace} onChange={e=>setWorkspace(e.target.value)}>
          <option value="">{repositories.length?'リポジトリを選択':'作成先の候補がありません'}</option>
          {repositories.map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </select></label>
        <label>ワークツリー名<input required maxLength={120} placeholder="例：fix-home-layout" value={treeName} onChange={e=>setTreeName(e.target.value)}/></label>
      </fieldset>:<OrcaPicker mode="workspace" items={workspaces} selected={workspace} onSelect={setWorkspace} disabled={busy}/>}
      <small>空のCodexセッションを作成し、このタスクに紐付けます。</small>
      <div><button className="btn primary small" disabled={busy||!workspace||(createTree&&!treeName.trim())}>{createTree?'作成して紐付ける':'開始して紐付ける'}</button>
      <button type="button" className="text-btn" disabled={busy} onClick={()=>setWorkspaces(null)}>閉じる</button></div>
    </form>}
    {options!==null&&<form onSubmit={e=>{e.preventDefault();perform(()=>attach(value));}}>
      <OrcaPicker mode="session" items={options} selected={value} onSelect={setValue} disabled={busy}/>
      <input aria-label="OrcaセッションID" placeholder="OrcaセッションIDを貼り付け" value={value} onChange={e=>setValue(e.target.value)}/>
      <div><button type="submit" className="btn primary small" disabled={busy||!value.trim()}>紐付ける</button>
        <button type="button" className="text-btn" disabled={busy} onClick={()=>{setOptions(null);setValue('');setError('');}}>閉じる</button></div>
    </form>}
    {link?<div className="orca-inspector">
      <nav className="orca-linked-list" aria-label="紐付けたセッション">
        {links.map(item=>{
          const row=live.get(item.id);
          return <button key={item.id} type="button" aria-pressed={item.id===link.id}
            onClick={()=>{setSelectedId(item.id);setError('');}}>
            <strong>{row?.title||item.title}</strong>
            <small><span data-state={row?.state}>{states[row?.state]||row?.state||'状態不明'}</span>{row?.workspace&&' · '+row.workspace}</small>
          </button>;
        })}
      </nav>
      <article className="orca-selected-session" key={link.id} aria-label="選択中のセッション">
      {live.get(link.id)?.workspace&&<small className="orca-workspace">{location(live.get(link.id))}</small>}
      <h3>{live.get(link.id)?.title||link.title}</h3>
      <SessionSummary id={link.id}/>
      <div className="action-tools orca-detail-actions"><button disabled={busy} onClick={()=>perform(()=>open(link.id))}>Orcaで開く</button>
      <button className="text-btn" disabled={busy} onClick={()=>perform(async()=>{
        setPlaces(prev=>({...prev,[link.id]:undefined}));
        const result=await api.orcaLocate(link.id);
        setPlaces(prev=>({...prev,[link.id]:result}));
      })}>作業場所を確認</button>
      </div>
      <details className="orca-link-details"><summary>紐付け情報</summary>
      <small>orca_session_id:{link.id}</small>
      <button className="text-btn" disabled={busy} onClick={()=>perform(async()=>{
        setLinks(await api.orcaUnlink(taskId,link.id));await onLinksChanged();
        setPlaces(prev=>({...prev,[link.id]:undefined}));
      })}>紐付けを解除</button></details>
      {places[link.id]&&<div role="status">{places[link.id].length===0?'現在開いている作業場所はありません。':places[link.id].map(p=><p key={p.key}>{location(p)} · {p.title} {states[p.state]||p.state}
        <button className="text-btn" disabled={busy} onClick={()=>perform(()=>open(link.id,p.key))}>
          {p.kind==='terminal'?'ターミナルを開く':'ワークツリーを開く'}
        </button></p>)}</div>}
    </article></div>:<p className="orca-empty">このタスクに紐付いたセッションはありません。</p>}
    {busy&&<small role="status">処理中…</small>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}

import React,{useEffect,useState} from 'react';

const api=window.michi;
const states={working:'作業中',waiting:'待機中',done:'完了',blocked:'入力待ち'};
function location(place){
  return [place.repo,place.workspace].filter(Boolean).join(' / ');
}
export default function OrcaSessions({taskId}){
  const [links,setLinks]=useState([]),[options,setOptions]=useState(null);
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
  async function attach(id){
    setLinks(await api.orcaLink(taskId,id));
    setOptions(null);setValue('');
  }
  return <section className="subtasks-section orca-sessions">
    <div className="subtasks-heading"><h2>Orca 作業セッション</h2>
      <button className="text-btn" disabled={busy} onClick={()=>perform(async()=>{
        setOptions([]);setOptions(await api.orcaList());
      })}>セッションを選ぶ</button></div>
    {options!==null&&<form onSubmit={e=>{e.preventDefault();perform(()=>attach(value));}}>
      {options.length>0&&<select aria-label="OrcaのCodexセッション" value={options.some(o=>o.id===value)?value:''} onChange={e=>setValue(e.target.value)}>
        <option value="">Codexセッションを選択</option>
        {options.map((o,i)=><option key={o.id+i} value={o.id}>{o.title} · {location(o)} · {o.id.slice(0,8)}</option>)}
      </select>}
      <input aria-label="OrcaセッションID" placeholder="OrcaセッションIDを貼り付け" value={value} onChange={e=>setValue(e.target.value)}/>
      <div><button type="submit" className="btn primary small" disabled={busy||!value.trim()}>紐付ける</button>
        <button type="button" className="text-btn" disabled={busy} onClick={()=>{setOptions(null);setValue('');setError('');}}>閉じる</button></div>
    </form>}
    {links.map(link=><article key={link.id}>
      <strong>{link.title}</strong><small>orca_session_id:{link.id}</small>
      <div><button className="text-btn" disabled={busy} onClick={()=>perform(async()=>{
        setPlaces(prev=>({...prev,[link.id]:undefined}));
        const result=await api.orcaLocate(link.id);
        setPlaces(prev=>({...prev,[link.id]:result}));
      })}>作業場所を確認</button>
      <button className="text-btn" disabled={busy} onClick={()=>perform(async()=>{
        setLinks(await api.orcaUnlink(taskId,link.id));
        setPlaces(prev=>({...prev,[link.id]:undefined}));
      })}>紐付けを解除</button></div>
      {places[link.id]&&<div role="status">{places[link.id].length===0?'現在開いている作業場所はありません。':places[link.id].map((p,i)=><p key={i}>{location(p)} · {p.title} {states[p.state]||p.state}</p>)}</div>}
    </article>)}
    {busy&&<small role="status">処理中…</small>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}

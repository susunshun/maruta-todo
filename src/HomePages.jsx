import React,{useEffect,useState} from 'react';
const api=window.michi;
const blank={name:'',url:'',instruction:''};

function PageResult({page,onEdit,onError}){
 const [result,setResult]=useState(null),[busy,setBusy]=useState(true),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
  let active=true,pending=false;
  async function check(force){
   if(pending)return;
   pending=true;setBusy(true);
   try{const value=await api.homePageCheck(page.id,force);if(active)setResult(value);}
   catch(error){if(active)setResult(old=>({...old,error:error.message}));}
   finally{pending=false;if(active)setBusy(false);}
  }
  function onVisible(){if(document.visibilityState==='visible')void check(false);}
  void check(refresh>0);
  const timer=setInterval(onVisible,15*60*1000);
  document.addEventListener('visibilitychange',onVisible);
  return()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);};
 },[page.id,refresh]);
 return <article className="portal-result">
  <header><button className="text-btn" title={page.url} onClick={()=>api.openExternal(page.url).catch(onError)}>{page.name} ↗</button>
   <div className="action-tools"><button disabled={busy} onClick={()=>setRefresh(n=>n+1)}>{busy?'確認中…':'更新'}</button><button onClick={()=>onEdit(page)}>編集</button></div></header>
  {result?.error&&<p className="google-error" role="alert">{result.error}</p>}
  {result?.items?.length>0&&<ul>{result.items.map((item,i)=><li key={i}>{item}</li>)}</ul>}
  {result&&!result.error&&!result.items.length&&<p className="google-read-note">確認した範囲に該当する情報はありません。</p>}
  {result?.updatedAt&&<small>取得 {new Date(result.updatedAt).toLocaleString('ja-JP')}{result.partial?'（ページの一部を確認）':''}</small>}
 </article>;
}

export default function HomePages(){
 const [pages,setPages]=useState([]),[draft,setDraft]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let active=true;api.homePages().then(value=>{if(active)setPages(value);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[]);
 function edit(page){setError('');setDraft({...page});}
 async function apply(remove=false){
  setError('');setBusy(true);
  try{setPages(await (remove?api.homePageRemove(draft.id):api.homePageSave(draft)));setDraft(null);}
  catch(e){setError(e.message);}finally{setBusy(false);}
 }
 return <section className="portal-pages" aria-label="チェックするページ">
  <div className="google-feed-heading"><h2>チェックするページ</h2><div><button disabled={Boolean(draft)} onClick={()=>edit(blank)}>ページを追加</button></div></div>
  {error&&<p className="google-error" role="alert">{error}</p>}
  {draft&&<form className="slack-instructions portal-form" onSubmit={e=>{e.preventDefault();void apply();}}>
   <label htmlFor="portal-name">表示名（任意）</label><input id="portal-name" value={draft.name} maxLength={100} placeholder="社内ポータル" onChange={e=>setDraft({...draft,name:e.target.value})}/>
   <label htmlFor="portal-url">ページURL</label><input id="portal-url" required type="url" value={draft.url} placeholder="https://" onChange={e=>setDraft({...draft,url:e.target.value})}/>
   <label htmlFor="portal-instruction">確認したい内容</label><textarea id="portal-instruction" required rows={3} maxLength={2000} value={draft.instruction} placeholder="今週中に申請が必要なお知らせを、締切と一緒に表示して" onChange={e=>setDraft({...draft,instruction:e.target.value})}/>
   <div className="action-tools"><button disabled={busy} type="submit">保存して確認</button><button disabled={busy} type="button" onClick={()=>setDraft(null)}>キャンセル</button>{draft.id&&<button type="button" disabled={busy} onClick={()=>apply(true)}>登録を解除</button>}</div>
  </form>}
  {pages.map(page=><PageResult key={page.revision} page={page} onEdit={edit} onError={e=>setError(e.message)}/>)}
 </section>;
}

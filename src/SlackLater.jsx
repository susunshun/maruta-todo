import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {SlackIcon} from './SlackPanel.jsx';

const api=window.michi;

export default function SlackLater({visible,Icon,onClose,onOpen,onTask}){
 const [feed,setFeed]=useState(null);
 const [error,setError]=useState('');
 const [pending,setPending]=useState(false);
 const dialog=useRef(null);
 const pointerOnBackdrop=useRef(false);
 useLayoutEffect(()=>{
  if(!visible)return;
  const panel=dialog.current;
  panel.showModal();
  return ()=>panel.close();
 },[visible]);
 useEffect(()=>{
  let active=true;
  const unsubscribe=api.onSlackLater(next=>{if(active)setFeed(next);});
  api.slackLaterState().then(next=>{if(active)setFeed(current=>current??next);})
   .catch(e=>{if(active)setError(e.message);});
  return ()=>{active=false;unsubscribe();};
 },[]);
 async function change(action){
  setError('');
  setPending(true);
  try{setFeed(await action());}catch(e){setError(e.message);}
  finally{setPending(false);}
 }
 const disabled=pending||feed?.busy;
 return <dialog ref={dialog} className="slack-later-drawer" aria-labelledby="slack-later-heading"
  onCancel={e=>{e.preventDefault();onClose();}}
  onPointerDown={e=>{pointerOnBackdrop.current=e.target===e.currentTarget;}}
  onClick={e=>{if(pointerOnBackdrop.current&&e.target===e.currentTarget)onClose();pointerOnBackdrop.current=false;}}>
 <section className="slack-later">
  <header className="slack-later-header">
   <div className="slack-later-heading">
    <span className="slack-later-brand"><SlackIcon size={23}/></span>
    <div><h2 id="slack-later-heading">Slack Later</h2><p>保存した投稿から、次のタスクを作成</p></div>
    <button type="button" className="icon-btn" aria-label="Later一覧を閉じる" onClick={onClose}><Icon name="close"/></button>
   </div>
   <div className="slack-later-actions">
    <button type="button" className="btn small" disabled={!feed||disabled||(!feed.configured&&!feed.sample)} onClick={()=>change(()=>api.slackLaterReload())}>
     <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 8a7 7 0 0 1 11-2l3 6M4 12l3 6a7 7 0 0 0 11-2"/></svg>
     {feed?.busy?'取得中…':'リロード'}
    </button>
    {feed?.configured&&<label><input type="checkbox" checked={feed.enabled} disabled={disabled} onChange={e=>{const enabled=e.target.checked;change(()=>api.slackLaterSetEnabled(enabled));}}/>自動更新</label>}
   </div>
  </header>
  <div className="slack-later-content">
   <div className="slack-later-list-heading">
    <h3>保存済みの投稿</h3>
    {feed&&<span className="slack-later-count">{feed.items.length}件</span>}
   </div>
   <p className="slack-later-status" role="status">
    {feed?.sample?'サンプルデータ':feed?.busy?'Slackから取得中…':feed?.updatedAt?`最終更新 ${new Date(feed.updatedAt).toLocaleString('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}`:feed?'取得結果':'読み込み中…'}
    {feed?.enabled&&` · ${feed.intervalMs/60000}分ごとに更新`}
   </p>
   {(error||feed?.error)&&<p className="slack-later-error" role="alert">{error||feed.error}</p>}
   {feed?.items.length>0&&<ul className="slack-later-items" aria-label="Laterの取得結果">
    {feed.items.map(item=>{
     const preview=item.body.trim().startsWith(item.title)?item.body.trim().slice(item.title.length).trim():item.body;
     return <li key={item.key}>
      <h4>{item.title}</h4>
      {preview&&<p className="slack-later-preview">{preview}</p>}
      {item.permalink&&<button type="button" className="slack-later-more" onClick={()=>api.slackOpenMessage(item.key).catch(e=>setError(e.message))}>Slackで開く ↗</button>}
      {item.imported?<span className="slack-later-imported"><Icon name="check" size={14}/>取り込み済み</span>:<div className="slack-later-item-actions">
       <button type="button" className="btn small soft" disabled={disabled} aria-label={`「${item.title}」についてAIに相談`} onClick={()=>onTask(item,true,feed.sample)}><Icon name="spark" size={14}/>AIに相談</button>
       <button type="button" className="btn small primary" disabled={disabled} aria-label={`「${item.title}」をタスクに追加`} onClick={()=>onTask(item,false,feed.sample)}><Icon name="plus" size={14}/>追加</button>
      </div>}
     </li>;
    })}
   </ul>}
   {feed&&!feed.items.length&&<p className="slack-later-empty">Laterに保存された投稿はありません。</p>}
  </div>
  <footer className="slack-later-footer">
   <button type="button" className="btn small" onClick={onOpen}><Icon name="settings" size={15}/>Slack連携設定</button>
   {feed?.hasMore&&<button type="button" className="slack-later-more" disabled={disabled} onClick={()=>change(()=>api.slackLaterMore())}>続きを表示<Icon name="arrow" size={14}/></button>}
  </footer>
 </section>
 </dialog>;
}

import React,{useEffect,useRef,useState} from 'react';
import {useEscapeClose} from './use-escape.jsx';
import ArticleSummary from './ArticleSummary.jsx';
const api=window.michi;
function BookmarkDetail({id,proposal,data,Icon,onClose,onImported,onChanged,summary,onSummarize,onAISettings}){
 const ref=useEscapeClose(onClose),[item,setItem]=useState(null),[title,setTitle]=useState(proposal?.title??''),[notes,setNotes]=useState(proposal?.notes??''),[projectId,setProjectId]=useState(proposal?.projectId??data.projectId),[working,setWorking]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let active=true;api.raindropDetail(id).then(value=>{if(!active)return;setItem(value);if(!proposal){setTitle(value.title);setNotes([value.excerpt,value.note].filter(Boolean).join('\n\n').slice(0,9000));}}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[id]);
 async function add(e){e.preventDefault();setWorking(true);setError('');try{const result=await api.raindropImportTask({id,projectId,title,notes});await onChanged();onClose();await onImported(result);}catch(e){setError(e.message);}finally{setWorking(false);}}
 return <section ref={ref} className="google-detail" role="dialog" aria-modal="false" aria-label="Raindropのブックマークの詳細"><header><span>Raindrop / ブックマーク</span><button className="icon-btn" aria-label="Raindropの詳細を閉じる" onClick={onClose}><Icon name="close" size={18}/></button></header><div className="google-detail-body">{error&&<p className="google-error" role="alert">{error}</p>}{!item&&!error&&<p className="google-read-note">取得中…</p>}{item&&<><h2>{item.title}</h2><p className="google-source-byline">{item.collectionName} · {item.domain}</p><div className="raindrop-tags">{item.tags.map(tag=><span key={tag}>#{tag}</span>)}</div><ArticleSummary id={id} title={item.title} summary={summary} onSummarize={onSummarize} mode={data.settings.mode} onAISettings={onAISettings}/><div className="google-source-body">{[item.excerpt,item.note].filter(Boolean).join('\n\n')||'メモはありません。'}</div>{item.url&&<button className="text-btn" onClick={()=>api.openExternal(item.url).catch(e=>setError(e.message))}>元のページを開く ↗</button>}{proposal&&<p className="raindrop-proposal-reason">AIの提案理由：{proposal.reason}</p>}{item.imported?<div className="google-linked-note">このブックマークはタスク化済みです。<button className="text-btn" disabled={item.imported.archived} onClick={()=>onImported(item.imported)}>{item.imported.archived?'タスクはアーカイブ済み':'タスクを開く ›'}</button></div>:<form className="google-import-form" onSubmit={add}><h3>タスクに追加</h3><label>タスク名<input required maxLength={300} value={title} onChange={e=>setTitle(e.target.value)}/></label><label>メモ<textarea rows={5} maxLength={9000} value={notes} onChange={e=>setNotes(e.target.value)}/></label><label>追加先<select value={projectId} onChange={e=>setProjectId(e.target.value)}>{data.projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><button className="btn primary small" disabled={working||!title.trim()}>{working?'追加中…':'タスクに追加'}</button></form>}</>}</div></section>;
}
export default function RaindropPanel({data,Icon,onImported,onBeforeSource,onChanged,request,onAISettings}){
 const [summaryState,setSummaryState]=useState({items:[]});
 const [feed,setFeed]=useState(null),[search,setSearch]=useState(''),[collectionId,setCollectionId]=useState(0),[tag,setTag]=useState(''),[pending,setPending]=useState(''),[error,setError]=useState(''),[detail,setDetail]=useState(null);
 const tokenInput=useRef(null),[editingToken,setEditingToken]=useState(false);
 const alive=useRef(true),lock=useRef(false);
 function accept(value){if(!alive.current)return;setFeed(value);onChanged();api.raindropSummaryState().then(state=>{if(alive.current)setSummaryState(state);}).catch(()=>{});}
 useEffect(()=>{let active=true;const off=api.onRaindropSummary(value=>{if(active)setSummaryState(value);});api.raindropSummaryState().then(value=>{if(active)setSummaryState(value);}).catch(()=>{});return()=>{active=false;off();};},[]);
 async function summarize(ids,force=false){if(data.settings.mode!=='codex'){onAISettings();return;}try{const state=await api.raindropSummarize(ids,force);if(alive.current)setSummaryState(state);}catch(e){if(alive.current)setError(e.message);throw e;}}
 async function cancelSummary(){try{setSummaryState(await api.raindropSummaryCancel());}catch(e){setError(e.message);}}
 useEffect(()=>{alive.current=true;api.raindropState().then(value=>{if(!alive.current)return;setFeed(value);setSearch(value.query.search);setTag(value.query.tag);setCollectionId(value.query.collectionId);if(value.connected&&!value.updatedAt)void action('refresh',()=>api.raindropRefresh());}).catch(e=>{if(alive.current)setError(e.message);});return()=>{alive.current=false;};},[]);
 useEffect(()=>{
  if(data.settings.mode!=='codex'||!feed?.connected)return;
  let active=true;
  api.raindropSummarizeTop().then(value=>{if(active&&alive.current)setSummaryState(value);}).catch(e=>{if(active&&alive.current)setError(e.message);});
  return()=>{active=false;};
 },[feed,data.settings.mode]);
 useEffect(()=>{if(request)setDetail(request);},[request]);
 async function action(kind,fn){if(lock.current)return;lock.current=true;setPending(kind);setError('');try{accept(await fn());}catch(e){if(alive.current){setError(e.message);try{accept(await api.raindropState());}catch{}}}finally{lock.current=false;if(alive.current)setPending('');}}
 async function open(id){if(!onBeforeSource||await onBeforeSource())setDetail({id});}
 function query(e){e.preventDefault();action('search',()=>api.raindropList({search,collectionId,tag}));}
 const disabled=Boolean(pending)||feed?.busy;
 const summaries=new Map((summaryState.accountId===feed?.account?.id?summaryState.items:[]).map(value=>[value.id,value]));
 const missing=(feed?.items??[]).filter(i=>summaries.get(i.id)?.status!=='ready').slice(0,50).map(i=>i.id);
 return <section className="raindrop-panel" aria-label="Raindropのブックマーク"><div className="google-feed-heading"><h2>Raindrop <span>{feed?.connected?feed.items.length:''}</span></h2>{feed?.connected&&<div><button disabled={disabled||summaryState.busy||!missing.length} title={data.settings.mode!=='codex'?'Codexモードで利用できます':'未生成の記事を最大50件要約'} onClick={()=>summarize(missing).catch(()=>{})}>{summaryState.busy?'要約中…':'表示中の内容を要約'}</button>{summaryState.busy&&<button aria-label="要約の生成を中断" onClick={cancelSummary}>中断</button>}<button disabled={disabled} onClick={()=>action('refresh',()=>api.raindropRefresh())}>更新</button><button disabled={disabled} onClick={()=>feed.configured?action('connect',()=>api.raindropConnect()):setEditingToken(true)}>再接続</button><button disabled={disabled} onClick={()=>action('disconnect',async()=>{setDetail(null);return api.raindropDisconnect();})}>接続を解除</button></div>}</div>
 {(error||feed?.error)&&<p className="google-error" role="alert">{error||feed.error}</p>}
 {feed&&!feed.configured&&(!feed.connected||editingToken)&&<form className="raindrop-connect" onSubmit={e=>{
   e.preventDefault();
   const token=tokenInput.current.value;
   tokenInput.current.value='';
   action('connect',async()=>{const result=await api.raindropConnect(token);setEditingToken(false);return result;});
 }}>
   <p>Raindrop のアプリ管理画面で自分の Test token を取得し、この Mac に登録してください。</p>
   <button type="button" className="text-btn" onClick={()=>api.openExternal('https://app.raindrop.io/settings/integrations').catch(e=>setError(e.message))}>Raindrop の設定を開く ↗</button>
   <label>Test token <input ref={tokenInput} type="password" autoComplete="off" spellCheck={false} required maxLength={4096} disabled={disabled}/></label>
   <button className="btn primary small" disabled={disabled}>{pending==='connect'?'確認中…':'Raindropに接続'}</button>
   {editingToken&&<button type="button" disabled={disabled} onClick={()=>setEditingToken(false)}>キャンセル</button>}
 </form>}
 {!feed?<p className="google-read-note">読み込み中…</p>:!feed.connected?(feed.configured&&<div className="raindrop-connect"><button className="btn primary small" disabled={disabled} onClick={()=>action('connect',()=>api.raindropConnect())}>Raindropに接続</button>{pending==='connect'&&<button className="text-btn" onClick={()=>api.raindropCancelConnect().catch(e=>setError(e.message))}>キャンセル</button>}</div>):<>
 <div className="raindrop-account"><span>{feed.account.email||feed.account.name}</span><label><input type="checkbox" checked={feed.aiEnabled} disabled={disabled} onChange={e=>{const value=e.target.checked;action('ai',()=>api.raindropSetAI(value));}}/>AI提案の参考に含める</label></div>
 <form className="raindrop-filters" onSubmit={query}><select aria-label="Raindropのコレクション" value={collectionId} disabled={disabled} onChange={e=>setCollectionId(Number(e.target.value))}><option value={0}>すべて</option><option value={-1}>未分類</option>{feed.collections.map(c=><option key={c.id} value={c.id}>{c.parentId?'↳ ':''}{c.title}</option>)}</select><select aria-label="Raindropのタグ" value={tag} disabled={disabled} onChange={e=>setTag(e.target.value)}><option value="">すべてのタグ</option>{feed.tags.map(t=><option key={t} value={t}>{t}</option>)}</select><input aria-label="Raindropを検索" placeholder="検索" maxLength={300} value={search} onChange={e=>setSearch(e.target.value)}/><button className="btn small" disabled={disabled}>検索</button></form>
 {data.settings.mode!=='codex'&&<p className="raindrop-summary-setup">AI要約を使うにはCodexモードへの切り替えが必要です。<button className="text-btn" onClick={onAISettings}>設定を開く</button></p>}
 <p className="raindrop-summary-help">{data.settings.mode==='codex'?'先頭20件を自動で要約します。':''}要約時に記事本文を取得し、Codexへ送信します。取得できない場合は説明文・メモを使用します。</p>{summaryState.saveError&&<p className="google-error" role="alert">{summaryState.saveError}</p>}
 {feed.warning&&<p className="google-service-error">{feed.warning}</p>}
 <p className="google-read-note">{feed.updatedAt?'取得 '+new Date(feed.updatedAt).toLocaleString('ja-JP'):'未取得'}{pending?' · 取得中…':''}</p>
 {feed.items.map(item=>{const summary=summaries.get(item.id);return <article className="google-feed-item raindrop-row" key={item.id}><div className="google-item-actions"><button className={`google-row-action ${item.imported?'linked':''}`} title={item.imported?'作成したタスクを見る':'タスクに追加'} aria-label={item.imported?'作成したタスクを見る':'ブックマークからタスクを作成'} disabled={item.imported?.archived} onClick={()=>item.imported?onImported(item.imported):open(item.id)}><Icon name={item.imported?'check':'plus'} size={14}/></button><button className="google-row-action" title="元のページを開く" aria-label="元のページを開く" disabled={!item.url} onClick={()=>api.openExternal(item.url).catch(e=>setError(e.message))}><Icon name="arrow" size={13}/></button></div><button className="google-row-content" onClick={()=>open(item.id)}><span className="google-row-sender" title={item.collectionName}>{item.collectionName}</span><span className="google-row-message raindrop-article-copy"><strong>{item.title}</strong><span className="raindrop-row-summary">{item.excerpt||item.note||'説明文はありません。'}</span></span><span className="raindrop-row-domain">{item.domain}</span></button><ArticleSummary id={item.id} title={item.title} summary={summary} onSummarize={summarize} mode={data.settings.mode} onAISettings={onAISettings}/></article>;})}

 {!pending&&!feed.items.length&&<div className="google-empty">ブックマークはありません。</div>}
 {feed.hasMore&&<button className="text-btn home-later-more" disabled={disabled} onClick={()=>action('more',()=>api.raindropMore())}>続きを取得</button>}
 </>}
 {detail&&<BookmarkDetail key={detail.id+':'+(detail.proposal?.id??'')} id={detail.id} proposal={detail.proposal} onAISettings={onAISettings} summary={summaries.get(detail.id)} onSummarize={summarize} data={data} Icon={Icon} onClose={()=>setDetail(null)} onImported={onImported} onChanged={async()=>accept(await api.raindropState())}/>}
 </section>;
}

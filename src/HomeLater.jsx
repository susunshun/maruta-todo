import React from 'react';
import {SlackIcon} from './SlackPanel.jsx';
import {useEscapeClose} from './use-escape.jsx';
const api=window.michi;
export function SlackPostLink({item,onError}){
 if(!item.permalink)return null;
 return <a className="slack-post-link" href={item.permalink} aria-label={item.title+'の元投稿をSlackで開く'} onClick={e=>{
  e.preventDefault();
  api.slackOpenMessage(item.key).catch(onError);
 }}>Slack ↗</a>;
}
export function HomeLater({feed,Icon,onSource,onTask,onImported,onSettings,onReload,onMore,onError}){
 return <section className="home-later" aria-label="Slack Laterの保存した投稿"><div className="google-feed-heading"><h2><SlackIcon size={17}/> Slack Later <span>{feed?.items.length??0}</span></h2><div><button disabled={feed?.busy} onClick={onReload}><Icon name="back" size={12}/>{feed?.busy?'取得中…':'更新'}</button><button onClick={onSettings}><Icon name="settings" size={12}/>接続設定</button></div></div>
 <p className="google-read-note">{!feed?'読み込み中…':feed.sample?'サンプルデータ · Slack設定からLaterを接続できます。':`保存した投稿${feed.updatedAt?' · 取得 '+new Date(feed.updatedAt).toLocaleString('ja-JP'):''}`}{feed?.enabled?' · 自動更新中':''}</p>
 {feed?.error&&<p className="google-error" role="alert">{feed.error}</p>}
 {feed?.items.length>0&&<div className="home-later-posts" role="region" aria-label="保存した投稿一覧" tabIndex={0}>
  {feed.items.map(item=><article className="google-feed-item home-later-row" key={item.key}><div className="google-item-actions">{item.imported?<button className="google-row-action linked" title={item.imported.archived?'タスクはアーカイブ済み':'作成したタスクを見る'} aria-label={item.imported.archived?'タスクはアーカイブ済み':'作成したタスクを見る'} disabled={item.imported.archived} onClick={()=>onImported(item.imported)}><Icon name="check" size={13}/></button>:<button className="google-row-action" title="タスクに追加" aria-label="タスクに追加" onClick={()=>onTask(item,false,feed.sample)}><Icon name="plus" size={14}/></button>}</div><button className="google-row-content" onClick={()=>onSource(item)}><span className="google-row-sender" title={item.channelName||'Later'}>{item.channelName?'# '+item.channelName:'Later'}</span><span className="google-row-message"><strong>{item.title}</strong><span className="google-row-preview">— {item.body?.replace(item.title,'').trim()}</span></span><time>{item.ts?new Date(Number(item.ts)*1000).toLocaleDateString('ja-JP',{month:'numeric',day:'numeric'}):''}</time></button><SlackPostLink item={item} onError={onError}/></article>)}
 </div>}
 {feed&&!feed.items.length&&<div className="google-empty"><Icon name="leaf" size={28}/><p>保存した投稿はありません。</p></div>}
 {feed?.hasMore&&<button className="text-btn home-later-more" disabled={feed.busy} onClick={onMore}>続きを取得</button>}
 </section>;
}
export function HomeLaterDetail({item,sample,Icon,onClose,onTask,onImported,onError}){
 const ref=useEscapeClose(onClose);
 return <section ref={ref} className="google-detail" role="dialog" aria-modal="false" aria-label="Laterの投稿の詳細"><header><span>Slack Later / 保存した投稿{sample?'（サンプル）':''}</span><button className="icon-btn" aria-label="Laterの詳細を閉じる" onClick={onClose}><Icon name="close" size={18}/></button></header><div className="google-detail-body"><SlackIcon size={25}/><h2>{item.title}</h2><p className="google-source-byline">{item.channelName&&'# '+item.channelName} {item.author}</p><div className="google-source-body">{item.body}</div>{item.permalink&&<button className="text-btn" onClick={()=>api.slackOpenMessage(item.key).catch(onError)}>Slackの元投稿を開く ↗</button>}{item.imported?<div className="google-linked-note">この投稿はタスク化済みです。<button className="btn small" disabled={item.imported.archived} onClick={()=>onImported(item.imported)}>{item.imported.archived?'タスクはアーカイブ済み':'タスクを開く'}</button></div>:<div className="google-detail-actions"><button className="btn small primary" onClick={()=>onTask(item,false,sample)}>タスクに追加</button><button className="btn small" onClick={()=>onTask(item,true,sample)}>AIに相談</button></div>}</div></section>;
}

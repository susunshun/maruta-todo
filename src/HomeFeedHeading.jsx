import React from 'react';

export default function HomeFeedHeading({children,Icon,updatedAt,dateLabel='最終取得',busy,disabled,onRefresh,onSettings,note}){
 return <>
  <div className="google-feed-heading home-feed-heading"><h2>{children}</h2>
   <div><button disabled={busy||disabled} onClick={onRefresh}><Icon name="back" size={12}/>{busy?'更新中…':'更新'}</button>
    <button onClick={onSettings}><Icon name="settings" size={12}/>接続設定</button></div>
  </div>
  <p className="google-read-note">{dateLabel}：{updatedAt?new Date(updatedAt).toLocaleString('ja-JP'):'—'}{note&&' · '+note}</p>
 </>;
}

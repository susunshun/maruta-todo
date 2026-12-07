import React,{useCallback,useEffect,useRef,useState} from 'react';
import HomeFeedHeading from './HomeFeedHeading.jsx';
import {defaultFields,displayFields,failureKinds} from '../electron/skill-list-format.cjs';
const api=window.michi;
const blank={name:'',skill:null,autoApprove:false,format:'',instruction:''};

function ResponseGuide({format=''}){
 const extras=displayFields(format).slice(defaultFields.length);
 const row={field0:'経費申請の締切変更',field1:'今月の申請期限が25日に変更されました。',sourceUrl:'https://example.com/news/42'};
 extras.forEach((label,i)=>{row['field'+(i+2)]=label+'の値';});
 return <details className="skill-response-guide">
  <summary>スキルを用意する方へ：取得手順と返却するJSON</summary>
  <p>スキルには、情報源を開く方法、対象記事の探し方、本文と個別ページのURLを取得する手順を書いてください。ログインが必要な場合は、Codexから閲覧できるアカウントや接続先を用意します。</p>
  <p>Maruta TODOは選んだスキル、今日の日付、チェック条件、表示項目とJSON SchemaをCodexに渡します。最終応答はそのSchemaに合わせ、記事1件をitemsの1要素にします。</p>
  <pre aria-label="成功時のJSON例">{JSON.stringify({status:'ok',failureKind:null,items:[row]},null,2)}</pre>
  <p>field0はタイトル、field1は本文に基づく日本語の要約です。sourceUrlには取得元で確認した記事のURLを入れ、不明ならnullにします。追加項目は入力順にfield2以降に対応し、不明な値は空文字にします。</p>
  <p>確認できた記事が0件なら、statusはok、failureKindはnull、itemsは空配列です。取得自体に失敗した場合は次の形式で原因を返します。</p>
  <pre aria-label="取得失敗時のJSON例">{JSON.stringify({status:'unavailable',failureKind:'permission',items:[]},null,2)}</pre>
  <p>failureKindの候補：{failureKinds.join('、')}</p>
 </details>;
}

function SkillLog({id}){
 const [open,setOpen]=useState(false),[log,setLog]=useState(''),[notice,setNotice]=useState('');
 useEffect(()=>{
  if(!open)return;
  let active=true;
  async function read(){
   try{const value=await api.homePageLog(id);if(active)setLog(value);}
   catch{if(active)setNotice('診断ログを読み取れませんでした。');}
  }
  void read();
  return()=>{active=false;};
 },[id,open]);
 async function copy(){
  try{const value=await api.homePageCopyLog(id);setLog(value);setNotice('コピーしました。');}
  catch{setNotice('表示されたログを選択してコピーしてください。');}
 }
 return <details className="slack-output-format" onToggle={e=>{setOpen(e.currentTarget.open);setNotice('');}}>
  <summary>診断ログ</summary>
  {open&&<><p>コピーするログには、スキルの取得結果も含まれます。</p><pre className="slack-diagnostic-log">{log||'読み込み中…'}</pre>
   <button className="btn small" disabled={!log} onClick={copy}>診断ログをコピー</button>
   {notice&&<p role="status">{notice}</p>}</>}
 </details>;
}

function ApprovalRequests({revision}){
 const [requests,setRequests]=useState([]),[error,setError]=useState('');
 useEffect(()=>{
  let active=true,timer;
  async function read(){
   try{const value=await api.skillApprovals(revision);if(active)setRequests(value);}
   catch(e){if(active)setError(e.message);}
   finally{if(active)timer=setTimeout(read,400);}
  }
  void read();
  return()=>{active=false;clearTimeout(timer);};
 },[revision]);
 async function answer(key,allow){
  try{await api.skillAnswer(revision,key,allow);setRequests(list=>list.filter(r=>r.key!==key));}
  catch(e){setError(e.message);}
 }
 return <>{requests.map(r=><section key={r.key} className="slack-instructions" aria-label="スキル実行の承認">
  <strong>{r.skill} の承認要求</strong><p>{r.reason}</p>
  <small>操作内容</small><pre className="slack-diagnostic-log">{r.operation}</pre>
  <small>アクセス範囲</small><pre className="slack-diagnostic-log">{r.scope}</pre>
  <div className="action-tools"><button onClick={()=>answer(r.key,true)}>今回許可</button><button onClick={()=>answer(r.key,false)}>拒否</button></div>
 </section>)}{error&&<p role="alert">{error}</p>}</>;
}

function PageResult({page,Icon,onSettings,autoRefresh,checkOnMount}){
 const [linkError,setLinkError]=useState('');
 async function openSource(event,url){
  event.preventDefault();setLinkError('');
  try{await api.openExternal(url);}catch(error){setLinkError(error.message);}
 }
 const [result,setResult]=useState(null),[busy,setBusy]=useState(false);
 const alive=useRef(false),pending=useRef(false),savedOnMount=useRef(checkOnMount);
 const hasSkill=Boolean(page.skill);
 const check=useCallback(async force=>{
  if(pending.current||!hasSkill)return;
  pending.current=true;setBusy(true);
  try{const value=await api.homePageCheck(page.id,force);if(alive.current)setResult(value);}
  catch(error){if(alive.current)setResult(old=>({...old,error:error.message}));}
  finally{pending.current=false;if(alive.current)setBusy(false);}
 },[page.id,hasSkill]);
 useEffect(()=>{
  alive.current=true;
  if(savedOnMount.current)void check(true);
  else if(page.skill)api.homePageCheck(page.id,'cached').then(value=>{
   if(alive.current&&value)setResult(old=>old??value);
  }).catch(()=>{});
  return()=>{alive.current=false;if(pending.current)void api.skillCancel(page.revision).catch(()=>{});};
 },[page.revision,check]);
 useEffect(()=>{
  if(!autoRefresh||!page.skill)return;
  function onVisible(){if(document.visibilityState==='visible')void check(false);}
  onVisible();
  const timer=setInterval(onVisible,15*60*1000);
  document.addEventListener('visibilitychange',onVisible);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);};
 },[autoRefresh,check]);
 return <section className="portal-result" aria-label={page.name}>
  <HomeFeedHeading Icon={Icon} updatedAt={result?.updatedAt} busy={page.skill&&busy} disabled={!page.skill} onRefresh={()=>check(true)} onSettings={onSettings}>{page.name} {result?.items&&<span>{result.items.length}</span>}</HomeFeedHeading>
  {page.skill&&busy&&<button className="text-btn" onClick={()=>api.skillCancel(page.revision).catch(error=>setResult(old=>({...old,error:error.message})))}>取得を中断</button>}
  {page.skill&&busy&&<ApprovalRequests revision={page.revision}/>}
  {!page.skill&&<p className="google-read-note">更新チェック設定から取得スキルを選んでください。</p>}
  {!busy&&result?.error&&<><p className="google-error" role="alert">{result.error}</p><SkillLog id={page.id}/></>}
  {linkError&&<p className="google-error" role="alert">{linkError}</p>}
  {result?.items?.length>0&&<ul className="skill-articles" aria-label={page.name+'の取得結果'} tabIndex={0}>
   {result.items.map((item,i)=><li key={i}>
    <div className="google-row-message skill-article-title"><strong>{item.sourceUrl?<a href={item.sourceUrl} onClick={e=>openSource(e,item.sourceUrl)}>{item.title}<span aria-hidden="true"> ↗</span></a>:item.title}</strong></div>
    <p className="google-row-preview skill-article-summary">{item.summary}</p>
    {item.details.length>0&&<dl>{item.details.map(({label,value})=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
   </li>)}
  </ul>}
  {result&&!result.error&&!result.items.length&&<p className="google-read-note">確認した範囲に該当する情報はありません。</p>}
 </section>;
}

export default function HomePages({autoRefresh,settingsOpen,openSettings,closeSettings,Icon}){
 const dialog=useRef(null);
 useEffect(()=>{
  if(!settingsOpen)return;
  const panel=dialog.current;panel.showModal();
  return()=>panel.close();
 },[settingsOpen]);
 const [pages,setPages]=useState([]),[draft,setDraft]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let active=true;api.homePages().then(value=>{if(active)setPages(value);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[]);
 const [savedRevision,setSavedRevision]=useState(null);
 const [skills,setSkills]=useState([]),[loading,setLoading]=useState(false);
 async function loadSkills(){
  setLoading(true);setError('');
  try{setSkills(await api.homeSkills());}catch(e){setSkills([]);setError(e.message);}finally{setLoading(false);}
 }
 function edit(page){
  setDraft({...blank,...page,format:displayFields(page.format??'').slice(defaultFields.length).join('\n'),instruction:page.url&&!page.skill?[page.instruction,page.url].filter(Boolean).join('\n'):page.instruction});
  void loadSkills();
 }
 async function apply(remove=false){
  setError('');setBusy(true);
  try{
   const next=await (remove?api.homePageRemove(draft.id):api.homePageSave(draft));
   const saved=remove?null:next.find(page=>!pages.some(old=>old.revision===page.revision));
   setSavedRevision(saved?.revision);setPages(next);setDraft(null);closeSettings();
  }
  catch(e){setError(e.message);}finally{setBusy(false);}
 }
 function close(){if(!busy){setDraft(null);closeSettings();}}
 return <>
  {error&&!settingsOpen&&<p className="google-error" role="alert">{error}</p>}
  {pages.map(page=><PageResult key={page.revision} page={page} Icon={Icon} autoRefresh={autoRefresh} checkOnMount={savedRevision===page.revision} onSettings={()=>{edit(page);openSettings();}}/>)}
  {settingsOpen&&<dialog ref={dialog} className="modal skill-settings" aria-labelledby="skill-settings-title" onCancel={e=>{e.preventDefault();close();}}>
   <header className="modal-title"><h2 id="skill-settings-title">更新チェック設定</h2><button className="icon-btn" disabled={busy} aria-label="更新チェック設定を閉じる" onClick={close}><Icon name="close"/></button></header>
   {error&&<p className="google-error" role="alert">{error}</p>}
   {!draft&&<><p className="skill-help">社内のお知らせや新着記事を定期的に読み取り、タイトルと要約をホームに表示します。チェックごとに情報を取得するスキルと、取り上げる記事の条件を指定できます。自動更新がオンの間は、ホームを表示中に約15分ごとに更新します。</p><div className="action-tools"><button onClick={()=>edit(blank)}>更新チェックを追加</button></div>
    {pages.map(page=><div className="skill-setting-row" key={page.id}><strong>{page.name}</strong><button className="text-btn" onClick={()=>edit(page)}>編集</button></div>)}<ResponseGuide/></>}
  {draft&&<form className="slack-instructions portal-form" onSubmit={e=>{e.preventDefault();void apply();}}>
   <label htmlFor="portal-name">ホームでの表示名（任意）</label><input id="portal-name" value={draft.name} maxLength={100} placeholder="社内のお知らせ" onChange={e=>setDraft({...draft,name:e.target.value})}/>
   <label htmlFor="portal-skill">情報源を読み取るスキル</label>
   <select id="portal-skill" aria-describedby="portal-skill-help" required disabled={loading||busy} value={skills.find(s=>s.path===draft.skill?.path)?.path??''} onChange={e=>setDraft({...draft,autoApprove:false,skill:skills.find(s=>s.path===e.target.value)})}>
    <option value="">{loading?'読み込み中…':'スキルを選択'}</option>{skills.map(skill=><option key={skill.path} value={skill.path}>{skill.name} · {skill.pluginId||skill.path}</option>)}
   </select>
   <small id="portal-skill-help">Codexの作業フォルダで利用できるスキルから、対象のサイトや社内ツールの記事本文を読めるものを選びます。</small>
   {!loading&&!skills.length&&<p className="google-read-note">利用できるスキルがありません。Codexで取得用スキルを有効にしてから、一覧を再取得してください。</p>}
   {!loading&&!skills.length&&<button type="button" className="text-btn" onClick={loadSkills}>利用できるスキルを再取得</button>}
   <label htmlFor="portal-instruction">チェック条件（任意）</label>
   <textarea id="portal-instruction" rows={3} maxLength={2000} value={draft.instruction} placeholder="社内ポータルの必読欄から、直近7日間に公開された記事を新しい順に最大10件。対応が必要な場合は、要約に対象者と期限を含めてください。" onChange={e=>setDraft({...draft,instruction:e.target.value})}/>
   <small>対象の欄・期間・件数・優先したい内容を指定できます。空欄ならスキル標準の取得手順を使います。</small>
   <label htmlFor="portal-format">ホームに追加する表示項目（任意）</label>
   <textarea id="portal-format" rows={2} maxLength={800} value={draft.format} placeholder={'公開日\n対応期限'} onChange={e=>setDraft({...draft,format:e.target.value})}/>
   <small>タイトルと本文のAI要約は毎回表示します。ほかに確認したい項目を1行ずつ入力してください。記事のURLが取得できれば、タイトルから元ページを開けます。</small>
   <label htmlFor="portal-approval">実行時の追加権限</label>
   <select id="portal-approval" value={draft.autoApprove?'auto':'manual'} onChange={e=>setDraft({...draft,autoApprove:e.target.value==='auto'})}>
    <option value="manual">毎回確認する</option><option value="auto">自動許可</option>
   </select>
   {draft.autoApprove&&<small>自動更新時も、このスキルが要求するコマンド実行とファイル・ネットワークへの追加アクセスを確認なしで許可します。</small>}
   <ResponseGuide format={draft.format}/>
   <div className="action-tools"><button disabled={busy||loading||!skills.some(s=>s.path===draft.skill?.path)} type="submit">保存して確認</button><button disabled={busy} type="button" onClick={()=>setDraft(null)}>キャンセル</button>{draft.id&&<button type="button" disabled={busy} onClick={()=>apply(true)}>登録を解除</button>}</div>
  </form>}
  </dialog>}
 </>;
}

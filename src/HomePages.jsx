import React,{useEffect,useState} from 'react';
const api=window.michi;
const blank={name:'',skill:null,autoApprove:false,format:'タイトル\nAI要約',instruction:''};

function SkillLog({id,busy}){
 const [open,setOpen]=useState(false),[log,setLog]=useState(''),[notice,setNotice]=useState('');
 useEffect(()=>{
  if(!open)return;
  let active=true;
  async function read(){
   try{const value=await api.homePageLog(id);if(active)setLog(value);}
   catch{if(active)setNotice('診断ログを読み取れませんでした。');}
  }
  void read();
  const timer=busy?setInterval(read,1000):null;
  return()=>{active=false;clearInterval(timer);};
 },[id,open,busy]);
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

function PageResult({page,onEdit}){
 const [linkError,setLinkError]=useState('');
 async function openSource(event,url){
  event.preventDefault();setLinkError('');
  try{await api.openExternal(url);}catch(error){setLinkError(error.message);}
 }
 const [result,setResult]=useState(null),[busy,setBusy]=useState(true),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
  if(!page.skill)return;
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
  return()=>{active=false;if(pending)void api.skillCancel(page.revision).catch(()=>{});clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);};
 },[page.id,page.skill?.path,refresh]);
 return <article className="portal-result">
  <header><strong>{page.name}</strong>
   <div className="action-tools">{page.skill&&<button disabled={busy} onClick={()=>setRefresh(n=>n+1)}>{busy?'取得中…':'更新'}</button>}<button onClick={()=>onEdit(page)}>編集</button></div></header>
  {page.skill&&busy&&<button className="text-btn" onClick={()=>api.skillCancel(page.revision).catch(error=>setResult(old=>({...old,error:error.message})))}>取得を中断</button>}
  {page.skill&&busy&&<ApprovalRequests revision={page.revision}/>}
  {!page.skill&&<p className="google-read-note">編集から取得スキルを選んでください。</p>}
  {result?.error&&<p className="google-error" role="alert">{result.error}</p>}
  {linkError&&<p className="google-error" role="alert">{linkError}</p>}
  {result?.items?.length>0&&<ul className="skill-articles" aria-label={page.name+'の取得結果'} tabIndex={0}>
   {result.items.map((item,i)=><li key={i}>
    <h3>{item.sourceUrl?<a href={item.sourceUrl} onClick={e=>openSource(e,item.sourceUrl)}>{item.title}<span aria-hidden="true"> ↗</span></a>:item.title}</h3>
    <p className="skill-article-summary">{item.summary}</p>
    {item.details.length>0&&<dl>{item.details.map(({label,value})=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
   </li>)}
  </ul>}
  {result&&!result.error&&!result.items.length&&<p className="google-read-note">確認した範囲に該当する情報はありません。</p>}
  {result?.updatedAt&&<small>取得 {new Date(result.updatedAt).toLocaleString('ja-JP')}</small>}
  <SkillLog id={page.id} busy={Boolean(page.skill&&busy)}/>
 </article>;
}

export default function HomePages(){
 const [pages,setPages]=useState([]),[draft,setDraft]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let active=true;api.homePages().then(value=>{if(active)setPages(value);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[]);
 const [skills,setSkills]=useState([]),[loading,setLoading]=useState(false);
 async function loadSkills(){
  setLoading(true);setError('');
  try{setSkills(await api.homeSkills());}catch(e){setSkills([]);setError(e.message);}finally{setLoading(false);}
 }
 function edit(page){
  setDraft({...blank,...page,instruction:page.url&&!page.skill?[page.instruction,page.url].filter(Boolean).join('\n'):page.instruction});
  void loadSkills();
 }
 async function apply(remove=false){
  setError('');setBusy(true);
  try{setPages(await (remove?api.homePageRemove(draft.id):api.homePageSave(draft)));setDraft(null);}
  catch(e){setError(e.message);}finally{setBusy(false);}
 }
 return <section className="portal-pages" aria-label="スキルリスト">
  <div className="google-feed-heading"><h2>スキルリスト</h2><div><button disabled={Boolean(draft)} onClick={()=>edit(blank)}>リストを追加</button></div></div>
  {error&&<p className="google-error" role="alert">{error}</p>}
  {draft&&<form className="slack-instructions portal-form" onSubmit={e=>{e.preventDefault();void apply();}}>
   <label htmlFor="portal-name">表示名（任意）</label><input id="portal-name" value={draft.name} maxLength={100} placeholder="社内のお知らせ" onChange={e=>setDraft({...draft,name:e.target.value})}/>
   <label htmlFor="portal-skill">取得スキル</label>
   <select id="portal-skill" required disabled={loading||busy} value={skills.find(s=>s.path===draft.skill?.path)?.path??''} onChange={e=>setDraft({...draft,autoApprove:false,skill:skills.find(s=>s.path===e.target.value)})}>
    <option value="">{loading?'読み込み中…':'スキルを選択'}</option>{skills.map(skill=><option key={skill.path} value={skill.path}>{skill.name} · {skill.pluginId||skill.path}</option>)}
   </select>
   {!loading&&!skills.length&&<button type="button" className="text-btn" onClick={loadSkills}>利用できるスキルを再取得</button>}
   <label htmlFor="portal-approval">実行時の追加権限</label>
   <select id="portal-approval" value={draft.autoApprove?'auto':'manual'} onChange={e=>setDraft({...draft,autoApprove:e.target.value==='auto'})}>
    <option value="manual">毎回確認する</option><option value="auto">自動許可</option>
   </select>
   {draft.autoApprove&&<small>自動更新時も、このスキルが要求するコマンド実行とファイル・ネットワークへの追加アクセスを確認なしで許可します。</small>}
   <label htmlFor="portal-format">レスポンス形式（表示項目を1行ずつ指定）</label><textarea id="portal-format" rows={3} maxLength={800} value={draft.format} onChange={e=>setDraft({...draft,format:e.target.value})}/>
   <small>タイトルとAI要約は各項目に表示します。期限や担当者などの項目を追加できます。</small>
   <label htmlFor="portal-instruction">追加指示（任意）</label><textarea id="portal-instruction" rows={3} maxLength={2000} value={draft.instruction} placeholder="今週中に対応が必要なお知らせを優先して" onChange={e=>setDraft({...draft,instruction:e.target.value})}/>
   <div className="action-tools"><button disabled={busy||loading||!skills.some(s=>s.path===draft.skill?.path)} type="submit">保存して確認</button><button disabled={busy} type="button" onClick={()=>setDraft(null)}>キャンセル</button>{draft.id&&<button type="button" disabled={busy} onClick={()=>apply(true)}>登録を解除</button>}</div>
  </form>}
  {pages.map(page=><PageResult key={page.revision} page={page} onEdit={edit}/>)}
 </section>;
}

import React, {useState, useEffect, useRef} from 'react';

function RelatedWork({request, task, onOpenTask, revision}) {
  const [links,setLinks]=useState(null);
  const [places,setPlaces]=useState(null);
  const [readError,setReadError]=useState('');
  const [openError,setOpenError]=useState('');
  const [opening,setOpening]=useState(false);
  const {taskId,target,projectId,projectName,taskTitle}=request;
  useEffect(()=>{
    let live=true;
    api.orcaLinks(taskId).then(rows=>{if(live){setLinks(rows);setReadError('');}})
      .catch(e=>{if(live)setReadError(e.message);});
    return ()=>{live=false;};
  },[taskId,revision]);
  const sessions=new Map((links??[]).map(link=>[link.id,link]));
  for (const dispatch of request.dispatches) sessions.set(dispatch.target.id,dispatch.target);
  if(target)sessions.set(target.id,target);
  async function openSession(id,key){
    if(opening)return;
    setOpening(true);setOpenError('');
    try {
      const result=await api.orcaOpen(id,key);
      setPlaces(result.places?{id,rows:result.places}:null);
    } catch(e){setOpenError(e.message);}
    finally{setOpening(false);}
  }
  return <div className="secretary-related">
    <h3>関連情報</h3>
    <div className="secretary-related-grid">
      <button type="button" className="secretary-resource" onClick={()=>onOpenTask(taskId,projectId)}>
        <small>Maruta Todo</small><strong>{task?.title || taskTitle}</strong><small>{projectName}</small>
      </button>
      <div className="secretary-linked-sessions">
        {[...sessions.values()].map(session=><button type="button" className="secretary-resource"
          key={session.id} disabled={opening} onClick={()=>openSession(session.id)}>
          <small>Orca セッション <span aria-hidden="true">↗</span></small>
          <strong>{session.title || session.id}</strong>{session.workspace&&<small>{session.workspace}</small>}
        </button>)}
        {!sessions.size&&!readError&&<p className="muted">{links?'Orcaセッションの紐付けはありません。':'関連セッションを確認中…'}</p>}
      </div>
    </div>
    {places&&<div className="secretary-actions" aria-label="Orcaの作業場所">
      {places.rows.length===0&&<p>現在開いている作業場所はありません。</p>}
      {places.rows.map(place=><button type="button" className="btn small" key={place.key}
        disabled={opening} onClick={()=>openSession(places.id,place.key)}>{[place.workspace,place.title].filter(Boolean).join(' / ')}</button>)}
    </div>}
    {(readError||openError)&&<p role="alert" className="secretary-error">{[readError,openError].filter(Boolean).join(' ')}</p>}
  </div>;
}

const api = window.michi;
const states = {
  draft: '下書き',
  dispatching: '送信中',
  ready: '承認待ち',
  awaiting_clarification: '確認事項あり',
  dispatched: '送信済み・結果待ち',
  running: '作業中',
  unknown: '送信結果不明',
  awaiting_worker_input: '担当者から質問',
  result_ready: '成果の確認待ち',
  reviewed: '成果を確認済み'
};
const stamp = (value) => new Date(value).toLocaleString('ja-JP');
const targetKey = (t) => JSON.stringify([t.workspaceId, t.id, t.kind]);

const needsAttention = (row) => ['ready','awaiting_clarification','awaiting_worker_input','result_ready','unknown'].includes(row.state);
const titleOf = (row) => row.original.split('\n')[0].slice(0,100);
export default function Secretary({project, taskId, tasks, onChanged, onBack, onOpenTask, relatedRevision}) {
  const [rows, setRows] = useState([]),
    [selected, select] = useState(''),
    [mode, setMode] = useState('auto'),
    [draft, setDraft] = useState(''),
    [markdown, setMarkdown] = useState('');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [targets, setTargets] = useState([]),
    [target, setTarget] = useState(''),
    [preview, setPreview] = useState(null);
  const [linkedTask, linkTask] = useState(taskId || ''),
    [ready, setReady] = useState(false);
  const lock = useRef(false),
    inputRef = useRef(null),
    formScroll = useRef(null);
  const r = rows.find((row) => row.id === selected),
    rev = r?.revisions.at(-1),
    question = r?.questions[0],
    obs = r?.observation;
  const destination = targets.find((t) => targetKey(t) === target);
  const memory = 'maruta.secretary.inbox.' + (taskId || '');
  const inbox = [...rows].sort((a,b) => Number(needsAttention(b)) - Number(needsAttention(a)));
  const pending = inbox.filter(needsAttention).length;
  async function openRelatedTask(id, projectId) {
    try { await onOpenTask(id, projectId); }
    catch(e){setError(e.message);}
  }
  function choose(row) {
    select(row?.id || '');
    setMode(row?.mode || 'auto');
    setMarkdown(row?.revisions.at(-1)?.markdown || '');
    setTarget(row?.target ? targetKey(row.target) : '');
    setTargets([]);
    setPreview(null);
    setDraft('');
    if (!row) linkTask(taskId || '');
    if (formScroll.current) formScroll.current.scrollTop=0;
    setError('');
    localStorage.setItem(memory, row?.id || '');
  }
  useEffect(() => {
    let live = true;
    api
      .secretaryList(null, taskId)
      .then((list) => {
        if (!live) return;
        setRows(list);
        const saved = localStorage.getItem(memory);
        const first = list.find(needsAttention) ?? list[0];
        choose(list.find((row) => row.id === saved) || (saved === '' ? null : first));
        setReady(true);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [taskId]);
  function accept(row, context = r) {
    const {projectId, projectName, taskTitle} = context ?? {};
    setRows((old) => [{...row, projectId, projectName, taskTitle}, ...old.filter((item) => item.id !== row.id)]);
    select(row.id);
    localStorage.setItem(memory, row.id);
    setMode(row.mode);
    setMarkdown(row.revisions.at(-1)?.markdown || '');
    setPreview(null);
    return row;
  }
  async function run(fn) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e.message);
      try {
        setRows(await api.secretaryList(null, taskId));
      } catch {}
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function op(action, opts = {}, row = r) {
    const updated = accept(await api.secretaryOperate(row.id, row.version, action, opts), row);
    if (action === 'dispatch' && updated.dispatches.at(-1)?.error) setError(updated.dispatches.at(-1).error);
    return updated;
  }
  async function submit() {
    if (!draft.trim()) return;
    if (!r) {
      const created = await api.secretaryCreate(project.id, linkedTask || null, draft, mode);
      const row = {...created, projectId:project.id, projectName:project.name,
        taskTitle:tasks.find(t=>t.id===linkedTask)?.title || titleOf(created)};
      accept(row, row);
      // A retry after refinement fails should continue with the saved request.
      setDraft('');
      await onChanged();
      await op('refine', {mode}, row);
    } else {
      const intent = await api.secretaryIntent(r.projectId, r.taskId, r.id, draft, true);
      if (intent.id && intent.id !== r.id) throw new Error('対象の依頼を選び直してください。');
      if (intent.action === 'create' || intent.action === 'choose')
        throw new Error('別件の依頼は「新しい依頼」から作成してください。');
      if (intent.action === 'refresh') await op('refresh', {message: draft});
      else if (intent.action === 'finish') await op('refine', {mode, finish: true});
      else if (intent.action === 'answer' && r.questions.length)
        await op('refine', {mode, answer: draft});
      else if (intent.action === 'follow') await op('follow', {markdown: draft});
      else await op('refine', {mode, message: draft === r.original ? undefined : draft});
    }
    setDraft('');
  }
  async function destinations() {
    setPreview(null);
    const list = await api.secretaryTargets();
    const same = rev?.kind !== '引き継ぎ案' && r.target && list.find((t) => targetKey(t) === targetKey(r.target));
    const links = await api.orcaLinks(r.taskId);
    const related = list.filter(
      (t) =>
        links.some((l) => l.id === t.id) ||
        rows.some(
          (other) => other.taskId === r.taskId && other.target && targetKey(other.target) === targetKey(t)
        )
    );
    const knownWorkspaces = new Set(rows.map((other) => other.target?.workspaceId).filter(Boolean));
    setTargets(
      [...list].sort(
        (a, b) => Number(knownWorkspaces.has(b.workspaceId)) - Number(knownWorkspaces.has(a.workspaceId))
      )
    );
    setTarget(same ? targetKey(same) : related.length === 1 ? targetKey(related[0]) : '');
    if (!list.length) setError('稼働中のローカルセッションがありません。Orcaでセッションを開いてください。');
  }
  return (
    <main className="main-panel secretary" aria-label="秘書エージェント">
      <header className="main-header secretary-header">
        <h1>依頼・送信履歴</h1>
        <button className="text-btn" onClick={onBack} disabled={busy}>秘書チャットに戻る</button>
      </header>
      <div className="secretary-workspace secretary-archive">
        <aside className="secretary-inbox" aria-label="依頼の受信箱">
          <div className="secretary-pane-header">
            <h2>依頼の受信箱</h2>
            {pending>0&&<span className="secretary-state attention">要確認 {pending}件</span>}
          </div>
          <button type="button" className="btn small secretary-new-request" disabled={busy||!ready}
            aria-pressed={!r} onClick={()=>{choose(null);inputRef.current?.focus();}}>＋ 新しい依頼</button>
          {inbox.length===0&&ready&&<p className="muted">依頼はまだありません。</p>}
          <ul className="secretary-requests">
            {inbox.map(row=><li key={row.id}><button type="button" disabled={busy||!ready} aria-pressed={row.id===selected}
              onClick={()=>{if(row.id!==selected)choose(row);}}>
              <span className={'secretary-state'+(needsAttention(row)?' attention':'')}>{states[row.state]}</span>
              <strong>{titleOf(row)}</strong><small>{row.projectName}</small>
            </button></li>)}
          </ul>
        </aside>
        <div className="secretary-detail" ref={formScroll} role="region" aria-label="依頼の詳細">
          <div className="secretary-pane-header">
            <h2>{r?titleOf(r):'新しい依頼'}</h2>
            {r&&<span className={'secretary-state'+(needsAttention(r)?' attention':'')}>{states[r.state]}</span>}
          </div>
          {!ready&&!error&&<p role="status">依頼を読み込んでいます…</p>}
          <fieldset disabled={busy || !ready}>
          {!r && !taskId && (
            <label>
              紐付けるTodo
              <select value={linkedTask} onChange={(e) => linkTask(e.target.value)}>
                <option value="">{project.name}に新規Todoを作成</option>
                {tasks.map((t) => (
                  <option value={t.id} key={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          {r?.level && (
            <p className="muted">
              {r.level.toUpperCase()} · {r.reason}
            </p>
          )}
          {question && (
            <div className="secretary-question">
              <h3>あなたへの確認</h3><strong>{question.question}</strong>
              <p>{question.reason}</p>
              {question.options.map((o, i) => (
                <button key={o} className="btn small" onClick={() => setDraft(o)}>
                  {i === 0 ? '推奨 · ' : ''}
                  {o}
                </button>
              ))}
              <button
                className="text-btn"
                disabled={r.questions.some((q) => q.required)}
                onClick={() => run(() => op('refine', {mode, finish: true}))}
              >
                未決事項を残して聞き取りを終了
              </button>
            </div>
          )}
          {obs?.question&&(
            <div className="secretary-question">
              <h3>担当者からの確認</h3><p>{obs.question}</p>
            </div>
          )}
          {obs && (
            <section>
              <h3>担当者の報告</h3>
              <p>
                {stamp(obs.observedAt)} · Orca {obs.rawState}
              </p>
              <p>
                {obs.summary || 'この依頼への報告はまだ確認できません。'}{' '}
                {obs.activity && '直近の操作：' + obs.activity}
              </p>
              {obs.artifacts.map((a, i) => (
                <p key={i}>成果物（所在未確認） {a}</p>
              ))}
              {obs.report && (
                <details>
                  <summary>取得した報告の抜粋</summary>
                  <pre>{obs.report}</pre>
                </details>
              )}
            </section>
          )}
          {r&&<RelatedWork key={r.id} request={r} task={tasks.find(t=>t.id===r.taskId)}
            onOpenTask={openRelatedTask} revision={relatedRevision}/>}
          {r&&(
              <details>
                <summary>対話・操作履歴（{r.history.length}）</summary>
                <ol className="secretary-history">
                  {r.history.map((h, i) => (
                    <li key={i}>
                      <small>
                        {stamp(h.at)} · {h.role}
                      </small>
                      <div>{h.body}</div>
                    </li>
                  ))}
                </ol>
              </details>
          )}
          {r?.dispatches.length > 0 && (
            <div className="secretary-actions">
              <button className="btn" onClick={() => run(() => op('refresh'))}>
                進捗を再取得
              </button>
              {(r.state === 'result_ready' || (r.state === 'dispatched' && obs?.report && !obs.question)) && (
                <button className="btn" onClick={() => run(() => op('review'))}>
                  成果を確認済みにする
                </button>
              )}
              {r.state === 'unknown' && r.inspection && (
                <>
                  <button className="btn" onClick={() => run(() => op('resolve', {decision: 'received'}))}>
                    Orcaで受領を確認した
                  </button>
                  <button className="btn" onClick={() => run(() => op('resolve', {decision: 'missing'}))}>
                    未受領を確認し再承認へ
                  </button>
                </>
              )}
            </div>
          )}
          {r?<details><summary>洗練モード</summary>
          <label>
            洗練モード
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              {['auto', 'quick', 'smart', 'deep'].map((m) => (
                <option value={m} key={m}>
                  {m[0].toUpperCase() + m.slice(1)}
                </option>
              ))}
            </select>
          </label>
          </details>:(          <label>
            洗練モード
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              {['auto', 'quick', 'smart', 'deep'].map((m) => (
                <option value={m} key={m}>
                  {m[0].toUpperCase() + m.slice(1)}
                </option>
              ))}
            </select>
          </label>
)}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(submit);
            }}
          >
            <label>
              {question || obs?.question ? 'この依頼の確認事項に回答' : r ? 'この依頼へのメッセージ' : '依頼内容'}
              <textarea
                ref={inputRef}
                rows="3"
                maxLength={question ? 2000 : 10000}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  r
                    ? '例：進捗を確認したい／前の案を具体的にして'
                    : '例：先週の議事録から未解決事項を整理して'
                }
              />
            </label>
            <button className="btn primary" disabled={!draft.trim()}>
              {' '}
              {r ? 'この依頼に返信' : '依頼を作成して洗練'}{' '}
            </button>
          </form>
          {r && r.state !== 'unknown' && (
            <button className="text-btn" onClick={() => run(() => op('refine', {mode}))}>
              {rev ? '選択したモードで再洗練' : 'Briefを生成'}
            </button>
          )}
          {rev && (
            <section>
              <h3>Agent Work Brief · 第{rev.number}版</h3>
              <textarea
                aria-label="Briefの編集"
                rows="8"
                value={markdown}
                onChange={(e) => {
                  setMarkdown(e.target.value);
                  setPreview(null);
                }}
                maxLength={80000}
              />
              <div className="secretary-actions">
                <button
                  className="btn"
                  disabled={!markdown.trim() || markdown === rev.markdown || r.state === 'unknown'}
                  onClick={() => run(() => op('edit', {markdown}))}
                >
                  編集を新版に保存
                </button>
                {r.state === 'ready' && rev.target && (
                  <button className="btn" disabled={markdown !== rev.markdown} onClick={() => run(() => op('handoff'))}>
                    別の宛先への引き継ぎ案を作成
                  </button>
                )}
                {r.state === 'ready' && (
                  <button
                    className="btn"
                    disabled={markdown !== rev.markdown}
                    onClick={() => run(destinations)}
                  >
                    Orcaの宛先を選ぶ
                  </button>
                )}
              </div>
              <details>
                <summary>保存した版と送信記録</summary>
                {r.revisions.map((v) => (
                  <details key={v.number}>
                    <summary>
                      第{v.number}版 · {v.kind} · {stamp(v.at)}
                    </summary>
                    <pre>{v.markdown}</pre>
                    {r.dispatches
                      .filter((d) => d.number === v.number)
                      .map((d, i) => (
                        <p key={i}>
                          {d.target.workspace} / {d.target.id} · {d.state} ·{' '}
                          {d.receipt || d.error || '受領番号なし'}
                        </p>
                      ))}
                  </details>
                ))}
              </details>
              {r.snapshots?.length > 0 && (
                <details>
                  <summary>取得した報告と成果物の履歴</summary>
                  {r.snapshots.map((s, i) => (
                    <details key={i}>
                      <summary>
                        {stamp(s.observedAt)} · {s.rawState}
                      </summary>
                      <small>
                        {s.sessionId} · {s.marker}
                      </small>
                      <pre>{s.report || '関連報告なし'}</pre>
                      {s.artifacts.map((a, j) => (
                        <p key={j}>所在未確認 · {a}</p>
                      ))}
                    </details>
                  ))}
                </details>
              )}
            </section>
          )}
          {targets.length > 0 && r?.state === 'ready' && markdown === rev?.markdown && (
            <section>
              <label>
                送信先
                <select
                  value={target}
                  onChange={(e) => {
                    setTarget(e.target.value);
                    setPreview(null);
                  }}
                >
                  <option value="">Workspace / Sessionを選択</option>
                  {targets.map((t) => (
                    <option key={targetKey(t)} value={targetKey(t)}>
                      {t.workspace} / {t.title} · {t.agent} · {t.state} · {t.id}
                    </option>
                  ))}
                </select>
              </label>
              {destination && (
                <>
                  <p>
                    {destination.workspaceId} / {destination.id}
                  </p>
                  <button
                    className="btn"
                    onClick={() => run(async () => setPreview(await api.secretaryPreview(r.id, r.version)))}
                  >
                    送信内容を確認
                  </button>
                </>
              )}
              {preview && destination && (
                <div>
                  <pre>{preview}</pre>
                  <button
                    className="btn primary"
                    onClick={() => run(() => op('dispatch', {number: rev.number, target: destination}))}
                  >
                    この宛先に第{rev.number}版を送信することを承認
                  </button>
                </div>
              )}
            </section>
          )}
        </fieldset>
        {busy && <p role="status">処理中…</p>}
        {error && (
          <p role="alert" className="secretary-error">
            {error}
          </p>
        )}
        </div>
      </div>
    </main>
  );
}

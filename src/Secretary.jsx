import React, {useState, useEffect, useRef} from 'react';
import SecretaryConversation from './SecretaryConversation.jsx';

const api = window.michi;
const states = {
  draft: '下書き',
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

export default function Secretary({project, taskId, tasks, settings, onChanged, onBack}) {
  const [manage,setManage]=useState(false);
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
  const [choosing, setChoosing] = useState(false);
  const confirmed = useRef(false),
    keepInput = useRef(false),
    lock = useRef(false);
  const r = rows.find((row) => row.id === selected),
    rev = r?.revisions.at(-1),
    question = r?.questions[0],
    obs = r?.observation;
  const destination = targets.find((t) => targetKey(t) === target);
  const memory = 'maruta.secretary.active.' + project.id + '.' + (taskId || '');
  function choose(row) {
    confirmed.current = !!row && keepInput.current;
    setChoosing(false);
    select(row?.id || '');
    setMode(row?.mode || 'auto');
    setMarkdown(row?.revisions.at(-1)?.markdown || '');
    setTarget(row?.target ? targetKey(row.target) : '');
    setTargets([]);
    setPreview(null);
    if (!keepInput.current) setDraft('');
    keepInput.current = false;
    setError('');
    localStorage.setItem(memory, row?.id || '');
  }
  useEffect(() => {
    let live = true;
    api
      .secretaryList(project.id, taskId)
      .then((list) => {
        if (!live) return;
        setRows(list);
        const saved = localStorage.getItem(memory);
        choose(list.find((row) => row.id === saved) || (saved === null ? list[0] : null));
        setReady(true);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [project.id, taskId]);
  function accept(row) {
    setRows((old) => [row, ...old.filter((item) => item.id !== row.id)]);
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
        setRows(await api.secretaryList(project.id, taskId));
      } catch {}
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function op(action, opts = {}, row = r) {
    const updated = accept(await api.secretaryOperate(row.id, row.version, action, opts));
    if (action === 'dispatch' && updated.dispatches.at(-1)?.error) setError(updated.dispatches.at(-1).error);
    return updated;
  }
  async function submit() {
    if (!draft.trim()) return;
    const intent = await api.secretaryIntent(project.id, taskId, selected, draft, confirmed.current);
    if (intent.action === 'choose') {
      keepInput.current = true;
      setChoosing(true);
      throw new Error('「相談する依頼」で進捗を確認したい対象を選択してください。');
    }
    if (intent.action === 'create') {
      const row = accept(await api.secretaryCreate(project.id, linkedTask || null, draft, mode));
      await onChanged();
      await op('refine', {mode}, row);
    } else {
      const row = rows.find((x) => x.id === intent.id);
      if (!row) throw new Error('対象の依頼を選び直してください。');
      if (row.id !== selected) {
        setTargets([]);
        setTarget('');
      }
      if (intent.action === 'refresh') await op('refresh', {message: draft}, row);
      else if (intent.action === 'finish') await op('refine', {mode, finish: true}, row);
      else if (intent.action === 'answer' && row.questions.length)
        await op('refine', {mode, answer: draft}, row);
      else if (intent.action === 'follow') await op('follow', {markdown: draft}, row);
      else await op('refine', {mode, message: draft === row.original ? undefined : draft}, row);
    }
    confirmed.current = false;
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
          <div>
            <h1>秘書エージェント</h1>
            <small>
              {manage ? project.name+' · '+(settings.mode === 'demo'?'依頼洗練デモ':'Codex') : 'Orca · 専用セッション'}
            </small>
          </div>
          <div className="secretary-actions">
            <button className="btn small" disabled={busy} onClick={()=>setManage(value=>!value)}>{manage?'秘書との会話に戻る':'依頼・送信履歴を開く'}</button>
            <button className="text-btn" onClick={onBack} disabled={busy}>戻る</button>
          </div>
        </header>
        {!manage&&<SecretaryConversation onRequest={message=>{choose(null);setDraft(message);setManage(true);}}/>}
        {manage&&<fieldset disabled={busy || !ready}>
          <label>
            相談する依頼
            <select value={selected} onChange={(e) => choose(rows.find((x) => x.id === e.target.value))}>
              <option value="">新しい依頼</option>
              {rows.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.original.slice(0, 70)} · {states[x.state]} · {x.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
          {choosing && rows.length > 0 && (
            <div className="secretary-actions">
              {rows.map((x) => (
                <button className="btn small" key={x.id} onClick={() => choose(x)}>
                  {x.original.slice(0, 35)} · {x.id.slice(0, 8)}
                </button>
              ))}
            </div>
          )}
          {!r && !taskId && (
            <label>
              紐付けるTodo
              <select value={linkedTask} onChange={(e) => linkTask(e.target.value)}>
                <option value="">新規Todoを作成</option>
                {tasks.map((t) => (
                  <option value={t.id} key={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(r || taskId) && (
            <p className="muted">Todo · {tasks.find((t) => t.id === (r?.taskId || taskId))?.title}</p>
          )}
          {r && (
            <>
              <h3>{r.original.slice(0, 100)}</h3>
              <p>
                {states[r.state]} {r.target && ' · ' + r.target.workspace + ' / ' + r.target.title}
              </p>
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
            </>
          )}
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
          {r?.level && (
            <p className="muted">
              {r.level.toUpperCase()} · {r.reason}
            </p>
          )}
          {question && (
            <div className="secretary-question">
              <strong>{question.question}</strong>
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
              {obs.question && (
                <p>
                  <b>確認事項</b> {obs.question}
                </p>
              )}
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
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(submit);
            }}
          >
            <label>
              {question ? '確認事項への回答' : '秘書に相談'}
              <textarea
                rows="3"
                maxLength={question ? 2000 : 10000}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  r
                    ? 'さっきの件どうなった？／前の案を具体的にして'
                    : '例：先週の議事録から未解決事項を整理して'
                }
              />
            </label>
            <button className="btn primary" disabled={!draft.trim()}>
              {' '}
              {r ? '秘書に伝える' : '依頼を作成して洗練'}{' '}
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
        </fieldset>}
        {busy && <p role="status">処理中…</p>}
        {error && (
          <p role="alert" className="secretary-error">
            {error}
          </p>
        )}
    </main>
  );
}

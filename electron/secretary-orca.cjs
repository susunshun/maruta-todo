'use strict';
const {sessionId, query} = require('./orca.cjs');

// Only accept requests at rest. An unrecognized state requires a new observation.
function secretaryOrca(request = query) {
  async function list() {
    const {agents} = await request(['agent', 'list']);
    return agents
      .filter(
        (a) =>
          a.orcaSessionId &&
          a.worktreeId &&
          ['chat', 'terminal'].includes(a.kind) &&
          (!a.hostId || a.hostId === 'local')
      )
      .map((a) => ({
        id: sessionId(a.orcaSessionId),
        workspaceId: a.worktreeId,
        workspace: a.workspace,
        title: a.title,
        agent: a.agent,
        kind: a.kind,
        state: a.state || 'unknown'
      }));
  }
  async function place(target) {
    const id = sessionId(target.id);
    const result = await request(['agent', 'show', 'orca_session_id:' + id]);
    const places = result.places?.filter(
      (p) =>
        p.worktreeId === target.workspaceId && p.kind === target.kind && (!p.hostId || p.hostId === 'local')
    );
    if (result.orcaSessionId !== id || result.places.length !== 1 || places.length !== 1)
      throw new Error('送信先が移動または終了しました。セッション一覧から選び直してください。');
    return places[0];
  }
  async function address(target) {
    const p = await place(target);
    if (!['idle', 'done'].includes(p.state))
      throw new Error(
        '作業中、停止中または状態不明のため待機しています。Orcaを確認してから再度承認してください。'
      );
    if (p.kind === 'chat') return 'orca_session_id:' + target.id;
    const {terminals} = await request([
      'terminal',
      'list',
      '--worktree',
      'id:' + p.worktreeId,
      '--limit',
      '10000'
    ]);
    const live = terminals.filter(
      (t) =>
        !t.orphaned &&
        t.worktreeId === p.worktreeId &&
        t.tabId + ':' + t.leafId === p.paneKey &&
        /^term_[\w-]+$/.test(t.handle)
    );
    if (live.length !== 1) throw new Error('対象のターミナルが開かれていません。');
    return live[0].handle;
  }
  async function send(to, subject, body, from) {
    const result = await request(['orchestration', 'send', ...(from ? ['--from', from] : []), '--to', to, '--subject', subject, '--body', body]);
    const receipt = result.messageId ?? result.message?.id;
    if (typeof receipt !== 'string' || !receipt.trim()) throw new Error('受領番号を確認できません。');
    return receipt;
  }
  async function observe(target, marker) {
    const p = await place(target);
    const history = await request(['agent', 'read', 'orca_session_id:' + target.id, '--limit', '100']);
    if (history.orcaSessionId !== target.id) throw new Error('取得した履歴の宛先が一致しません。');
    let matched = false,
      report = '',
      activity = '';
    for (const e of history.entries) {
      if (e.kind === 'message' && e.role === 'user') {
        matched = String(e.text).includes(marker);
        continue;
      }
      if (e.kind === 'message' && e.role === 'assistant' && (matched || String(e.text).startsWith(marker))) {
        report = String(e.text).slice(-4000);
        activity = '';
      }
      if (matched && e.kind === 'tool') activity = String(e.name || '').slice(0, 120);
    }
    const lines = report.split('\n').map(line => line.trim().replace(/^(?:[-*] |#{1,6} )/, '').replace(/\*\*/g, ''));
    const field = name => lines.flatMap(line => {
      const separator = line.search(/[:：]/);
      return separator > 0 && line.slice(0, separator).trim() === name
        ? [line.slice(separator + 1).trim()].filter(Boolean) : [];
    });
    const meaningful = (values) =>
      values.filter(
        (value) =>
          !/^(?:なし|ありません|特になし|未定|未確認|不明|未完了|作業中|保留|なしです)[。.!！]?$/i.test(value)
      );
    const question =
      meaningful(field('質問')).at(-1) ||
      report.split('\n').findLast((line) => /[？?]$/.test(line.trim())) ||
      '';
    const result = meaningful(field('結果')).at(-1) || '';
    return {
      observedAt: new Date().toISOString(),
      rawState: p.state || 'unknown',
      activity,
      report,
      question,
      result,
      artifacts: meaningful(field('成果物')).slice(0, 10),
      summary: result || question || report.slice(0, 300),
      matched
    };
  }
  return {list, address, send, observe};
}
module.exports = {secretaryOrca};

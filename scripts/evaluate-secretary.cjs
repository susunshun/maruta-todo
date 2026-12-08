'use strict';
// Opt-in evaluation using synthetic tasks and the same read-only Codex client as the application.
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const {Store} = require('../electron/store.cjs');
const {TaskRefinement} = require('../electron/task-refinement.cjs');
const {Secretary} = require('../electron/secretary.cjs');
const {CodexClient, discoverCodex} = require('../electron/codex.cjs');
const scenarios = [
  [
    '議事録整理',
    '先週の議事録から未解決事項を整理',
    '会議メモ：研修は金曜に実施。教材担当は未定。招待は送付済み。',
    'smart'
  ],
  [
    '課題分析',
    '問い合わせの滞留原因を分析したい',
    '月曜の未処理は12件、金曜は20件。金曜のうち7件は担当未定。受付件数の記録はまだない。',
    'smart'
  ],
  [
    'プロセス改善',
    'プランニングが長い。改善したい',
    '直近3回は90、85、95分。目標60分。品質の指標は未決。',
    'smart'
  ],
  [
    'プロジェクト計画',
    '新しい研修の試行計画を立てたい',
    '試行は4週間後。教材作成はレビュー後に確定。講師候補は2人。',
    'smart'
  ],
  [
    '戦略策定',
    '組織横断のナレッジ共有戦略を検討したい',
    '営業と開発で同じ質問が繰り返される。共通の検索基盤はない。外部共有は禁止。',
    'deep'
  ]
];
async function main() {
  const dest = process.argv[2];
  if (!dest) throw Error('結果を保存する新しいJSONファイルのパスを指定してください。');
  // Exclusive create avoids overwriting a previous evaluation.
  const fd = fs.openSync(dest, 'wx', 0o600);
  fs.closeSync(fd);
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'maruta-eval-'));
  const store = await Store.open(path.join(cwd, 'sample.sqlite'), {seed: false});
  const clientFactory = () => new CodexClient({executable: discoverCodex(), cwd});
  const storage = {
    encryptString: (s) => Buffer.from(s),
    decryptString: (b) => b.toString(),
    isEncryptionAvailable: () => true
  };
  const secretary = new Secretary(store, new TaskRefinement(store, clientFactory), storage);
  store.setSettings({mode: 'codex'});
  const results = [];
  try {
    for (const [name, title, notes, mode] of scenarios) {
      const task = store.addTask({projectId: 'inbox', title, notes});
      for (const variant of ['original', 'quick', mode]) {
        const start = Date.now();
        let brief = title + '\n' + notes,
          questions = [];
        if (variant !== 'original') {
          const draft = secretary.create('inbox', task.id, title, variant);
          const row = await secretary.operate(draft.id, draft.version, 'refine');
          brief = row.revisions.at(-1).markdown;
          questions = row.questions.map((q) => q.question);
        }
        const prepared = Date.now(),
          client = clientFactory();
        try {
          const output = await client.runStructuredTurn({
            developerInstructions:
              '架空の業務依頼に対し、実際に使う短い成果物の初稿を日本語で作成する。根拠は入力に限定し、不明点を明記する。外部操作は行わない。',
            prompt: brief,
            outputSchema: {
              type: 'object',
              additionalProperties: false,
              required: ['deliverable'],
              properties: {deliverable: {type: 'string'}}
            }
          });
          results.push({
            name,
            variant,
            brief,
            questions,
            deliverable: output.deliverable,
            prepareMs: prepared - start,
            totalMs: Date.now() - start
          });
          fs.writeFileSync(dest, JSON.stringify(results, null, 2));
          console.log(name, variant, results.at(-1).totalMs + 'ms');
        } finally {
          client.stop();
        }
      }
    }
  } finally {
    store.close();
    fs.rmSync(cwd, {recursive: true, force: true});
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});

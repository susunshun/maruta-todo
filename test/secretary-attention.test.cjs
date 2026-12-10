'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {classifySessionReport}=require('../electron/secretary-attention.cjs');

test('explicit action takes precedence over completed work in the same report',()=>{
  const body='実装が完了しました。\n- **対応：承認待ち：公開を承認してください。**';
  assert.deepEqual(classifySessionReport(body,{result:true}),{
    type:'approval',summary:'公開を承認してください。'
  });
});

test('unstructured reports indicate the next action when the wording is explicit',()=>{
  const examples=[
    ['確認相手は誰ですか？','answer'],
    ['本番にデプロイしてもよいですか？','approval'],
    ['添付のスクリーンショットをご確認お願いします。','review'],
    ['再ログインしてください。','unblock'],
    ['テストはすべて通りました。','result'],
  ];
  for(const [body,type] of examples)assert.deepEqual(classifySessionReport(body),{type,summary:body});
});

test('progress, optional offers, examples and empty question fields do not ask for attention',()=>{
  const body=['作業ログを確認しました。',
    '必要であれば、成果物をレビューしてください。',
    '「承認をお願いします」と表示するようにしました。',
    '> 対応：回答待ち：確認相手は誰ですか？',
    '```text','対応：レビュー待ち：成果物を確認してください。','```'
  ].join('\n');
  assert.equal(classifySessionReport(body,{question:'なし。'}),null);
  assert.deepEqual(classifySessionReport('テストは通りました。',{question:'なし。',result:true}),{
    type:'result',summary:'テストは通りました。'
  });
});

test('Orca question, blocked and failure events provide a fallback',()=>{
  assert.equal(classifySessionReport('対象のファイルを指定願います。',{question:'対象のファイルを指定願います。'}).type,'answer');
  assert.equal(classifySessionReport('',{blocked:true}).type,'unblock');
  assert.equal(classifySessionReport('',{failed:true}).type,'unblock');
});

test('an explicit result line works for an existing session without mail metadata',()=>{
  assert.deepEqual(classifySessionReport('結果：議事録を整理しました。'),{
    type:'result',summary:'議事録を整理しました。'
  });
  assert.equal(classifySessionReport('結果：検証中です。'),null);
});

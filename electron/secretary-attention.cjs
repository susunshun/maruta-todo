'use strict';
const {redact}=require('./secretary.cjs');

const explicit={
  '回答待ち':'answer','承認待ち':'approval','レビュー待ち':'review','対応が必要':'unblock'
};
const actionRules=[
  {type:'unblock', match:/(?:再ログイン|再認証|権限の付与|権限を付与|アクセス権|接続を復旧|環境変数を設定).{0,34}(?:してください|お願いします|必要です|する必要があります|いただけますか)|(?:please|you need to) (?:log in|sign in|reauthenticate|grant access|set the environment variable)/i},
  {type:'approval', match:/(?:承認|許可|決裁)(?:を)?(?:してください|お願いします|いただけますか|いただければ|していただけますか|が必要です|が必要になります)|(?:公開|配信|送信|反映|リリース|実行|デプロイ|マージ).{0,16}(?:して(?:も)?(?:よい|いい|よろしい)ですか|して大丈夫ですか|進めて(?:よい|よろしい)ですか)|(?:please approve|needs? your approval|may i (?:publish|send|deploy|merge))/i},
  {type:'review', match:/(?:初稿|成果物|スクリーンショット|差分|プレビュー|公開前|試作品|案[ABＡＢ]|報告書).{0,45}(?:レビュー|(?:ご)?確認|チェック)(?:を)?(?:してください|お願いします|をお願いします|いただけますか|いただけると)|(?:レビュー|動作確認)(?:を)?(?:してください|お願いします|いただけますか)|please (?:review|check|verify) (?:the|this) (?:draft|changes|deliverable|preview|report|screenshot)/i},
];
const answer=/(?:教えて|回答を|どちらか選んで|選択して|指定して|決めて)(?:ください|もらえますか|いただけますか)|(?:どちら|どれ|誰|いつ|どこ|何).{0,40}(?:ですか|しますか)[？?。]?$|(?:please (?:tell me|choose|specify)|which .+ should i)/i;
const finished=/(?:テスト|検証|ビルド).{0,20}(?:通りました|通過しました|成功しました)|(?:実装|調査|移行|修正|更新|公開|処理|作業).{0,16}(?:完了しました|完了です)|(?:成果物|初稿|報告書).{0,20}(?:作成しました|保存しました|まとめました)|(?:tests? passed|(?:implementation|build|deployment) (?:is complete|succeeded))/i;
const optional=/^(?:必要(?:なら|であれば)|よろしければ|希望(?:があれば|される場合)|もし必要|お時間があれば|if (?:needed|you (?:want|would like)))/i;
const noResult=/^(?:なし|不明|未完了|作業中|進行中|検証中|保留中)(?:です)?[。.!！]?$/;

function reportLines(body) {
  return body.replace(/^[ \t]*(?:```|~~~)[^\n]*\n[\s\S]*?^[ \t]*(?:```|~~~)[^\n]*$/gm,'')
    .split(/\r?\n/g)
    .filter(line=>!/^\s*>/.test(line))
    .map(line=>line.replace(/^\s*[-*+]\s+/,'').replace(/\*\*|__|`/g,'').trim())
    .filter(Boolean);
}

function short(text) {
  const line=redact(text).replace(/\s+/g,' ').trim();
  return line.length>120?line.slice(0,119)+'…':line;
}

function classifySessionReport(body,{question='',blocked=false,failed=false,result=false}={}) {
  const lines=reportLines(body);
  for(const line of lines){
    const marked=line.match(/^対応\s*[：:]\s*(回答待ち|承認待ち|レビュー待ち|対応が必要)\s*[：:]\s*(\S.*)$/);
    if(marked)return {type:explicit[marked[1]],summary:short(marked[2])};
  }
  const candidates=lines.flatMap(line=>line.split(/(?<=[。！？!?])\s*/u)).filter(line=>!optional.test(line));
  for(const {type,match} of actionRules){
    const evidence=candidates.find(line=>match.test(line.replace(/「[^」]*」|『[^』]*』/g,' ')));
    if(evidence)return {type,summary:short(evidence)};
  }
  if(question.trim()&&!/^(?:特に)?(?:なし|ありません|無し|不要|none|n\/a)[。.!！]?$/.test(question.trim().toLowerCase())){
    return {type:'answer',summary:short(question)};
  }
  if(blocked)return {type:'unblock',summary:'Orcaで入力や操作が必要です。'};
  if(failed)return {type:'unblock',summary:short(candidates.find(line=>line.includes('失敗'))||'担当の失敗報告を確認してください。')};
  const evidence=candidates.find(line=>answer.test(line.replace(/「[^」]*」|『[^』]*』/g,' ')));
  if(evidence)return {type:'answer',summary:short(evidence)};
  const reported=lines.map(line=>line.match(/^結果\s*[：:]\s*(\S.*)$/)?.[1]).find(text=>text&&!noResult.test(text));
  const outcome=candidates.find(line=>finished.test(line));
  if(result||reported||outcome)return {type:'result',summary:short(reported||outcome||candidates[0]||'担当から結果報告が届きました。')};
  return null;
}

module.exports={classifySessionReport};

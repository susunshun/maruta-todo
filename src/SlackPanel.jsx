import {useEscapeClose} from './use-escape.jsx';
import React,{useState,useEffect,useRef} from 'react';
import McpSetup from './McpSetup.jsx';
const api=window.michi;
const slackOutputPrompt = `結果は次の構造のJSONだけで返してください。コマンドの場合はJSONを標準出力に出してください。

{
  "status": "ok",
  "items": [
    {
      "text": "Slackメッセージの本文",
      "channel_name": "投稿元のチャンネル名",
      "permalink": null,
      "item_id": "元のレスポンスに含まれる投稿のID"
    }
  ]
}

itemsは最大50件です。textには本文を入れます。channel_nameには取得元のチャンネル名を入れ、不明ならnullにしてください。permalinkには実際のSlackの元リンク、item_idには実際の投稿IDを入れてください。両方とも省略できます。取得元にない項目はnullにしてください。
該当なしは {"status":"ok","items":[]}、取得できなかった場合は {"status":"unavailable","items":[]} を返してください。`;

export function SlackIcon({size=18}){return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 2a2 2 0 0 1 2 2v6H9a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" fill="currentColor" opacity=".72"/><circle cx="3" cy="8" r="2" fill="currentColor" opacity=".72"/><path d="M22 9a2 2 0 0 1-2 2h-6V9a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2Z" fill="currentColor" opacity="1"/><circle cx="16" cy="3" r="2" fill="currentColor" opacity="1"/><path d="M15 22a2 2 0 0 1-2-2v-6h2a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2Z" fill="currentColor" opacity=".6"/><circle cx="21" cy="16" r="2" fill="currentColor" opacity=".6"/><path d="M2 15a2 2 0 0 1 2-2h6v2a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z" fill="currentColor" opacity=".86"/><circle cx="8" cy="21" r="2" fill="currentColor" opacity=".86"/></svg>;}
export default function SlackPanel({Icon,onClose}){
 const [connection,setConnection]=useState(null),[busy,setBusy]=useState('load');
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[manage,setManage]=useState(false);
 useEffect(()=>{
  api.slackLaterPause(true).catch(()=>{});
  return ()=>{api.slackLaterPause(false).catch(()=>{});};
 },[]);
 const [diagnosticsOpen,setDiagnosticsOpen]=useState(false);
 const [diagnostics,setDiagnostics]=useState('');
 useEffect(()=>{
  if(!diagnosticsOpen)return;
  let active=true;
  async function refreshLog(){
   try{
    const log=await api.slackDiagnosticLog();
    if(active)setDiagnostics(log);
   }catch{
    if(active)setDiagnostics('診断ログを読み取れませんでした。');
   }
  }
  refreshLog();
  const timer=setInterval(refreshLog,1000);
  return ()=>{active=false;clearInterval(timer);};
 },[diagnosticsOpen]);
 const [method,setMethod]=useState('instructions');
 const [prompt,setPrompt]=useState('');
 const [cwd,setCwd]=useState('');
 const [executable,setExecutable]=useState('');
 const [commandArgs,setCommandArgs]=useState('[]');
 const alive=useRef(true),backdrop=useRef(false),request=useRef(false);
 function report(result){
  const skipped=result.skipped?`（読み取れなかった項目 ${result.skipped}件）`:'';
  const source=Number.isInteger(result.sourceCount)?`コマンド出力 ${result.sourceCount}件、`:'';
  setNotice(`取得確認完了。 ${source}取得 ${result.items.length}件${skipped}。Laterパネルで一覧を確認できます。`);
 }
 useEffect(()=>{
  alive.current=true;
  Promise.all([api.slackStatus(),api.slackLaterSettings()]).then(([connection,source])=>{
   if(!alive.current)return;
   setConnection(connection);
   if(!source)return;
   setMethod(source.method==='mcp'?'direct':source.method);
   setPrompt(source.input?.prompt??'');
   setCwd(source.input?.cwd??'');
   setExecutable(source.input?.executable??'');
   setCommandArgs(source.input?.args??'[]');
  }).catch(e=>{if(alive.current)setError(e.message);}).finally(()=>{if(alive.current)setBusy('');});
  return ()=>{alive.current=false;};
 },[]);
 async function perform(kind,fn){if(request.current||busy)return;request.current=true;setBusy(kind);setError('');setNotice('');try{await fn();}catch(e){if(alive.current)setError(e.message);}finally{request.current=false;if(alive.current)setBusy('');}}
 function selectMethod(next){
  setMethod(next);
  setError('');
  setNotice('');
 }
 async function fetchWithInstructions(){
  await perform('instructions',async()=>{
   const result=await api.slackFetchWithInstructions({prompt,cwd:cwd||connection?.config?.cwd});
   if(alive.current)report(result);
  });
 }
 async function fetchWithCommand(){
  await perform('command',async()=>{
   const result=await api.slackFetchWithCommand({executable,args:commandArgs,cwd:cwd||connection?.config?.cwd});
   if(alive.current)report(result);
  });
 }
 async function chooseInstructionFolder(){
  await perform('folder',async()=>{
   const selectedFolder=await api.slackMcpChooseFolder();
   if(alive.current&&selectedFolder)setCwd(selectedFolder);
  });
 }
 async function refresh(){
  await perform('load',async()=>{const result=await api.slackList();if(alive.current)report(result);});
 }
 async function connect(config){
  await perform('connect',async()=>{
   const result=await api.slackConnect(config);
   if(!alive.current)return;
   setConnection(result);
   setManage(false);
   try{
    const fetched=await api.slackList();
    if(alive.current)report(fetched);
   }catch(e){if(alive.current)setManage(true);throw e;}
  });
 }
 async function disconnect(){
  await perform('disconnect',async()=>{
   const result=await api.slackDisconnect();
   if(!alive.current)return;
   setConnection(result);
   setManage(false);
   setNotice('このアプリのMCP選択を解除しました。');
  });
 }
 const direct=method==='direct';
 const command=method==='command';
 const configured=direct&&connection?.configured;
 const escapeRef=useEscapeClose(onClose,!busy);
 return <div className="modal-backdrop" onPointerDown={e=>{backdrop.current=e.target===e.currentTarget;}} onClick={e=>{if(backdrop.current&&e.target===e.currentTarget&&!busy)onClose();backdrop.current=false;}}><section ref={escapeRef} className="slack-panel" role="dialog" aria-modal="true" aria-labelledby="slack-settings-title"><header className="slack-panel-head"><div className="slack-panel-heading"><SlackIcon size={27}/><div><h2 id="slack-settings-title">Slack連携設定</h2><p>Slack Laterの取得方法を設定します。</p></div></div><button className="icon-btn" aria-label="Slack連携設定を閉じる" disabled={Boolean(busy)} onClick={onClose}><Icon name="close" size={19}/></button></header><div className="slack-panel-scroll"><div className="slack-fetch-methods" aria-label="Slackの取得方法">
 <button className="btn small" aria-pressed={method==='instructions'} disabled={Boolean(busy)} onClick={()=>selectMethod('instructions')}>Codexに指示</button>
 <button className="btn small" aria-pressed={direct} disabled={Boolean(busy)} onClick={()=>selectMethod('direct')}>MCPを直接指定</button>
 <button className="btn small" aria-pressed={command} disabled={Boolean(busy)} onClick={()=>selectMethod('command')}>コマンドを直接実行</button>
 </div>
 <details className="slack-output-format" onToggle={e=>setDiagnosticsOpen(e.currentTarget.open)}>
  <summary>Slack連携の診断ログ</summary>
  <p>直近250行をアプリ終了まで表示します。実行段階・終了コード・出力サイズ・件数を記録します。</p>
  <pre className="slack-diagnostic-log">{diagnostics||'ログを読み込んでいます…'}</pre>
  <button className="btn small" type="button" disabled={!diagnostics} onClick={async()=>{
   try{
    await navigator.clipboard.writeText(await api.slackDiagnosticLog());
    setNotice('診断ログをコピーしました。');
   }catch{
    setError('コピーできませんでした。表示されたログを選択してコピーしてください。');
   }
  }}>診断ログをコピー</button>
 </details>
 <details className="slack-output-format">
  <summary>CLIに指定するJSON形式</summary>
  <p>Codex CLIへの指示や、取得コマンドの出力形式に使えます。</p>
  <pre>{slackOutputPrompt}</pre>
  <button className="btn small" type="button" onClick={async()=>{
   try{
    await navigator.clipboard.writeText(slackOutputPrompt);
    setNotice('CLI向けの指示文をコピーしました。');
   }catch{
    setError('コピーできませんでした。表示された指示文を選択してコピーしてください。');
   }
  }}>CLI向けの指示文をコピー</button>
 </details>
 {method==='instructions'&&<section className="slack-instructions">
  <label htmlFor="slack-fetch-prompt">Codexへの取得指示</label>
  <textarea id="slack-fetch-prompt" rows={4} maxLength={4000} value={prompt} disabled={Boolean(busy)} onChange={e=>setPrompt(e.target.value)} placeholder="例：設定済みのSlack MCPで、Laterに保存したメッセージを最大20件取得して。"/>
  <p>読み取りに使うMCPやローカルコマンド、条件を指定できます。本文とSlackの元リンクを含む結果形式はアプリが指定します。</p>
  <div className="mcp-context">
   <span>Codex CLIの作業フォルダ<code>{cwd||connection?.config?.cwd||connection?.defaultCwd||'アプリの作業フォルダ'}</code></span>
   <button className="btn small" disabled={Boolean(busy)} onClick={chooseInstructionFolder}>フォルダを選択</button>
  </div>
  <p>Codexが取得した本文を処理します。取得に成功した方法と入力は、このMacに保存され、定期更新に使用されます。読み取り専用の接続とコマンドを使い、認証情報は入力欄に記載しないでください。</p>
  <button className="btn primary small" disabled={Boolean(busy)||!prompt.trim()} onClick={fetchWithInstructions}>指示で取得を確認</button>
 </section>}
{command&&<section className="slack-instructions">
  <label htmlFor="slack-command-executable">実行ファイルの絶対パス</label>
  <input id="slack-command-executable" type="text" value={executable} disabled={Boolean(busy)} onChange={e=>setExecutable(e.target.value)} placeholder="/opt/homebrew/bin/slack-fetch"/>
  <label htmlFor="slack-command-args">引数（JSON配列）</label>
  <textarea id="slack-command-args" rows={2} maxLength={8000} value={commandArgs} disabled={Boolean(busy)} onChange={e=>setCommandArgs(e.target.value)} placeholder={'["--limit","20"]'}/>
  <div className="mcp-context">
   <span>コマンドの作業フォルダ<code>{cwd||connection?.config?.cwd||connection?.defaultCwd||'アプリの作業フォルダ'}</code></span>
   <button className="btn small" disabled={Boolean(busy)} onClick={chooseInstructionFolder}>フォルダを選択</button>
  </div>
  <p>指定したコマンドを、このMacのユーザー権限で実行します。ターミナルで確認済みの読み取り用コマンドを指定してください。</p>
  <p>本文を含むJSONは、そのまま読み込みます。ほかの形式はCodexで整形します。認証情報やログは標準出力に含めないでください。</p>
  <button className="btn primary small" disabled={Boolean(busy)||!executable.trim()} onClick={fetchWithCommand}>コマンドで取得を確認</button>
 </section>}
 {configured&&<div className="slack-connection">
  <span><strong>{connection.identity.teamName}</strong><small>{connection.identity.userName} から保存済みを取得</small></span>
  <button className="text-btn" disabled={Boolean(busy)} onClick={()=>setManage(!manage)}>{manage?'接続設定を閉じる':'接続設定'}</button>
  <button className="btn small" disabled={Boolean(busy)} onClick={refresh}>取得を確認</button>
 </div>}
 {direct&&((!configured&&!busy)||manage)&&<McpSetup saved={connection?.config} defaultCwd={connection?.defaultCwd} busy={Boolean(busy)} onConnect={connect}/>}
 {direct&&(configured||error)&&<div className="slack-disconnect" hidden={configured&&!manage}><button className="text-btn danger" disabled={Boolean(busy)} onClick={disconnect}>このアプリのMCP選択を解除</button></div>}
 {error&&<div className="slack-error" role="alert">{error}</div>}
 {notice&&<div className="slack-notice" role="status">{notice}</div>}
 {busy&&<p className="slack-loading" role="status">{busy==='command'?'取得コマンドを実行しています…':busy==='instructions'?'CodexがSlackを取得しています…':busy==='disconnect'?'接続を解除しています…':'Slackの連携を確認しています…'}</p>}
 </div></section></div>;
}

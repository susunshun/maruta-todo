'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {errorFields}=require('./slack-diagnostics.cjs');
const {CodexClient,discoverCodex}=require('./codex.cjs');
const READ_NAME=/(?:search|saved|bookmark|list|get|read|fetch|検索|一覧|取得)/i;
const WRITE_NAME=/(?:^|[_./-])(?:send|post|create|delete|remove|update|edit|complete|archive|add|write|execute|run|set|mark|save|react|join|leave|pin|unpin)(?:$|[_./-])/i;
function readableTool(tool){return tool&&tool.annotations?.readOnlyHint!==false&&tool.annotations?.destructiveHint!==true&&!WRITE_NAME.test(tool.name.replace(/([a-z0-9])([A-Z])/g,'$1_$2'))&&(tool.annotations?.readOnlyHint===true||READ_NAME.test(tool.name));}
function displayServers(rows){return rows.map(s=>({name:s.name,title:String(s.serverInfo?.title??s.serverInfo?.name??s.name).slice(0,200),authStatus:s.authStatus??'unknown',runtimeStatus:s.runtimeStatus??null,discoveryFailed:Boolean(s.toolsError),tools:Object.values(s.tools??{}).filter(t=>readableTool(t)).map(t=>({name:t.name,title:String(t.title??t.name).slice(0,200),description:String(t.description??'').slice(0,2000),readOnly:t.annotations?.readOnlyHint===true,inputSchema:t.inputSchema})).sort((a,b)=>a.name.localeCompare(b.name))}));}
class CodexMcpBridge{
 constructor({getExecutable=()=>discoverCodex(),defaultCwd,clientFactory=opts=>new CodexClient(opts)}={}){this.getExecutable=getExecutable;this.defaultCwd=defaultCwd;this.factory=clientFactory;this.client=null;this.context=null;this.threadId=null;this.catalog=[];}
 async open(cwd=this.defaultCwd,trace=()=>{}){trace('mcp.connection.validate');if(typeof cwd!=='string'||!path.isAbsolute(cwd)||!fs.existsSync(cwd)||!fs.statSync(cwd).isDirectory())throw new Error('Codex CLIで利用しているフォルダを選択してください。');const executable=this.getExecutable();if(!this.client||this.context!==JSON.stringify([executable,cwd])){this.stop();this.context=JSON.stringify([executable,cwd]);this.cwd=cwd;this.client=this.factory({executable,cwd,mcpMode:true,trace});}this.client.trace=trace;try{await this.client.start();if(!this.threadId){const result=await this.client.request('thread/start',{cwd,ephemeral:true,approvalPolicy:'never',sandbox:'read-only',config:{'features.shell_tool':false,web_search:'disabled'}},45000);this.threadId=result.thread.id;}}catch(error){trace('mcp.connection.failure',errorFields(error));this.stop();throw new Error('CodexのMCP接続を開始できません。CLIの設定・認証とバージョンを確認してください。');}}
 async discover(cwd,{serverName,trace=()=>{}}={}){
  await this.open(cwd,trace);
  this.catalog=[];
  const rows=[];
  const cursors=new Set();
  let cursor=null;
  let useDetail=true;
  try{
   for(let page=0;page<100;page++){
    const params={threadId:this.threadId,limit:20};
    if(serverName)params.serverName=serverName;
    if(cursor)params.cursor=cursor;
    let result;
    try{
     result=await this.client.request('mcpServerStatus/list',useDetail?{...params,detail:'toolsAndAuthOnly'}:params,60000);
    }catch(error){
     if(!useDetail||error.code!==-32602)throw error;
     // Older servers may reject the optional inventory detail parameter.
     trace('mcp.discovery.retry-without-detail');
     useDetail=false;
     result=await this.client.request('mcpServerStatus/list',params,60000);
    }
    if(!Array.isArray(result?.data))throw Object.assign(new Error(),{code:'CODEX_MCP_FORMAT'});
    trace('mcp.discovery.page', { page: page+1, servers: result.data.length, hasMore: Boolean(result.nextCursor) });
    rows.push(...result.data);
    if(!result.nextCursor){
     const servers=displayServers(rows);
     trace('mcp.discovery.result', {
      servers: servers.length,
      readTools: servers.reduce((sum, server)=>sum+server.tools.length,0),
      discoveryFailures: servers.filter(server=>server.discoveryFailed).length,
      loginRequired: servers.filter(server=>server.authStatus==='notLoggedIn'||server.runtimeStatus==='authenticationRequired').length
     });
     this.catalog=rows;
     return servers;
    }
    cursor=result.nextCursor;
    if(typeof cursor!=='string'||cursors.has(cursor))break;
    cursors.add(cursor);
   }
  }catch(error){
   const guidance={
    '-32601':'このCodex CLIはMCP一覧APIに対応していません。アプリの設定でCLIのバージョンを確認してください。',
    '-32602':'Codex CLIがMCP一覧の要求を受け付けませんでした。アプリとCLIのバージョンを確認してください。',
    CODEX_MCP_FORMAT:'Codex CLIからMCP一覧の形式を読み取れませんでした。CLIのバージョンを確認してください。',
    CODEX_TIMEOUT:'MCP一覧の取得が60秒でタイムアウトしました。ターミナルのCodexで /mcp を開き、接続状態を確認してください。',
    CODEX_RESPONSE_TOO_LARGE:'MCP一覧の応答が大きすぎます。Codexで有効になっているMCPとツールの数を確認してください。',
    CODEX_EXIT:'MCP一覧の取得中にCodex CLIとの接続が終了しました。アプリの設定で接続を確認してください。'
   };
   throw new Error('MCP一覧を取得できません。'+(Object.hasOwn(guidance,error.code)?guidance[error.code]:'ターミナルのCodexで /mcp を開き、接続・認証状態を確認してください。'));
  }
  throw new Error('MCP一覧のページ送りを完了できませんでした。再検出してください。');
 }
 tool(server,name){const s=this.catalog.find(s=>s.name===server),t=Object.values(s?.tools??{}).find(t=>t.name===name);if(!t||!readableTool(t))throw new Error('読み取り用ツールが見つかりません。MCPを再検出して選び直してください。');if(['notLoggedIn'].includes(s.authStatus)||['failed','authenticationRequired','disabled','cancelled'].includes(s.runtimeStatus))throw new Error('このMCPは未接続です。Codex CLIで認証・接続してから再検出してください。');return t;}
 async call(server,tool,args,trace=()=>{}){this.tool(server,tool);try{const result=await this.client.request('mcpServer/tool/call',{threadId:this.threadId,server,tool,arguments:args},60000);if(result.isError)throw Object.assign(new Error(),{code:'MCP_TOOL_ERROR'});return result;}catch(error){trace('mcp.tool.failure',errorFields(error));throw new Error('MCPで取得できませんでした。検索条件・権限・CLIでの認証を確認してください。承認や再ログインはCLI側で行ってください。');}}
 stop(){this.client?.stop();this.client=null;this.context=null;this.threadId=null;this.catalog=[];}
}
module.exports={CodexMcpBridge,readableTool,displayServers};

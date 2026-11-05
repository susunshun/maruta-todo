// Local-only MCP fixture: no credentials and no network calls.
const readline=require('node:readline');
const send=value=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...value})+'\n');
readline.createInterface({input:process.stdin}).on('line',line=>{let m;try{m=JSON.parse(line);}catch{return;}if(m.id==null)return;let result;
if(m.method==='initialize')result={protocolVersion:m.params.protocolVersion,capabilities:{tools:{listChanged:false}},serverInfo:{name:'Maruta fixture',version:'1.0'}};
else if(m.method==='ping')result={};
else if(m.method==='tools/list')result={tools:[{name:'search_saved_messages',description:'Search saved messages. Local fixture only.',annotations:{readOnlyHint:true,destructiveHint:false},inputSchema:{type:'object',required:['query'],properties:{query:{type:'string'}}}}]};
else if(m.method==='tools/call'&&m.params.name==='search_saved_messages'){if(m.params.arguments.query!=='is:saved')result={isError:true,content:[{type:'text',text:'Expected saved filter'}]};else result={content:[{type:'text',text:JSON.stringify({items:[{text:'MCP接続テスト',permalink:'https://sample.slack.com/archives/CDEMO/p1793800001000001'}]})}]};}
else {send({id:m.id,error:{code:-32601,message:'Unsupported'}});return;}
send({id:m.id,result});});

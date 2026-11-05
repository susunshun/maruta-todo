const readline=require('node:readline');
if(process.env.MARUTA_FAKE_EXTERNAL==='1'&&process.env.OPENAI_CODEX_API_KEY!=='synthetic-only'){console.error('fake provider key missing');process.exit(1);}
if(process.argv.includes('--version')){console.log('fake-codex 1.0');process.exit();}
const send=value=>process.stdout.write(JSON.stringify(value)+'\n');
readline.createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(!m.id)return;
 if(m.method==='initialize')return send({id:m.id,result:{userAgent:'test'}});
 if(m.method==='account/read')return send({id:m.id,result:process.env.MARUTA_FAKE_EXTERNAL==='1'?{account:null,requiresOpenaiAuth:false}:{account:{type:'chatgpt'},requiresOpenaiAuth:true}});
 if(m.method==='thread/start'||m.method==='thread/resume')return send({id:m.id,result:{thread:{id:'thread-test'}}});
 if(m.method==='turn/start'){
   send({id:m.id,result:{turn:{id:'turn-test',status:'inProgress'}}});
   if(m.params.input[0].text==='hang')return;
   const status=m.params.input[0].text==='fail'?'failed':'completed';const output=JSON.stringify({message:'接続できました',operations:[]});
   send({method:'item/agentMessage/delta',params:{threadId:'thread-test',turnId:'turn-test',delta:output}});
   send({method:'item/completed',params:{threadId:'thread-test',turnId:'turn-test',item:{id:'message-test',type:'agentMessage',phase:'final_answer',text:output}}});
   send({method:'turn/completed',params:{threadId:'thread-test',turn:{id:'turn-test',status}}});return;
 }
 if(m.method==='turn/interrupt'){send({id:m.id,result:{}});send({method:'turn/completed',params:{threadId:'thread-test',turn:{id:'turn-test',status:'interrupted'}}});}
});

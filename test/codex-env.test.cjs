const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {resolveCodexEnvironment,authStatus,codexErrorMessage}=require('../electron/codex-env.cjs');
const {CodexClient}=require('../electron/codex.cjs');
test('GUI startup imports login shell exports without leaking startup chatter',async()=>{
 const base={SHELL:'/bin/zsh',PATH:'/usr/bin',HOME:'/fake-user'};
 const result=await resolveCodexEnvironment({base,platform:'darwin',home:'/fake-user',execute:async(file,args,opts)=>{
  assert.equal(file,'/bin/zsh');assert.equal(args[0],'-ilc');assert.equal(opts.timeout,8000);
  const marker=args[1].match(/MARUTA_ENV_[a-f0-9]+/)[0];
  return {stdout:`startup output\n${marker}\0OPENAI_CODEX_API_KEY=synthetic-only=123\0PATH=/tool/bin:/usr/bin\0CODEX_HOME=/fake-config\0${marker}\0logout output`};
 }});
 assert.equal(result.source,'login-shell');assert.equal(result.env.OPENAI_CODEX_API_KEY,'synthetic-only=123');assert.equal(result.env.CODEX_HOME,'/fake-config');assert.equal(result.env.PATH,'/tool/bin:/usr/bin');assert.equal(base.OPENAI_CODEX_API_KEY,undefined);
});
test('shell timeouts, malformed output and unsupported shells fall back without error output',async()=>{
 for(const execute of [async()=>{throw new Error('synthetic secret in shell error');},async()=>({stdout:'bad data'})]){
  const r=await resolveCodexEnvironment({platform:'darwin',base:{SHELL:'/bin/zsh',UNCHANGED:'yes'},execute});assert.deepEqual(r,{source:'fallback',env:{SHELL:'/bin/zsh',UNCHANGED:'yes'}});
 }
 assert.equal((await resolveCodexEnvironment({platform:'darwin',base:{SHELL:'relative/zsh'}})).source,'fallback');
 assert.equal((await resolveCodexEnvironment({platform:'linux',base:{A:'b'},execute:()=>{throw Error('must not run');}})).source,'process');
});
test('external provider without OpenAI account is unknown, not logged out or authenticated',()=>{
 assert.equal(authStatus({account:null,requiresOpenaiAuth:false}).authenticated,null);
 assert.equal(authStatus({account:null}).authenticated,null);
 assert.equal(authStatus({account:null,requiresOpenaiAuth:true}).authenticated,false);
 assert.equal(authStatus({account:{type:'chatgpt'}}).authenticated,true);
});
test('missing provider environment variable gets actionable guidance, including CLI typo',()=>{
 for(const name of ['environment','enviroment'])assert.match(codexErrorMessage(`Missing ${name} variable: \`OPENAI_CODEX_API_KEY\``),/OPENAI_CODEX_API_KEY.*export/s);
 assert.equal(codexErrorMessage('other error'),'other error');
});
test('app-server and --version use same resolved environment; check sends no keys over IPC',async t=>{
 const c=new CodexClient({executable:process.execPath,cwd:__dirname,argsPrefix:[path.join(__dirname,'fake-codex.cjs')],environmentResolver:async()=>({source:'login-shell',env:{...process.env,MARUTA_FAKE_EXTERNAL:'1',OPENAI_CODEX_API_KEY:'synthetic-only'}})});
 t.after(()=>c.stop());
 const check=await c.check();assert.equal(check.authenticated,null);assert.equal(check.environmentSource,'login-shell');assert.ok(!JSON.stringify(check).includes('synthetic-only'));
 assert.equal((await c.run({prompt:'hello',onThread:()=>{},onEvent:()=>{}})).message,'接続できました');
});
test('real zsh startup reads synthetic .zshrc exports without using personal shell configuration',{skip:process.platform!=='darwin'},async()=>{
 const fs=require('node:fs'),os=require('node:os');const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-shell-env-'));
 try{
  fs.writeFileSync(path.join(dir,'.zshrc'),"export OPENAI_CODEX_API_KEY='synthetic-only'\nexport MARUTA_FAKE_EXTERNAL=1\nprint 'synthetic startup notice'\n");
  const result=await resolveCodexEnvironment({base:{SHELL:'/bin/zsh',HOME:dir,ZDOTDIR:dir,PATH:'/usr/bin:/bin'},home:dir});
  assert.equal(result.source,'login-shell');assert.equal(result.env.OPENAI_CODEX_API_KEY,'synthetic-only');assert.equal(result.env.MARUTA_FAKE_EXTERNAL,'1');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

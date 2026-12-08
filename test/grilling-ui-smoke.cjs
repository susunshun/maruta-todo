// Run with Electron after building. --live checks a real Codex turn on an isolated example.
const {app}=require('electron');
const {CodexClient}=require('../electron/codex.cjs');
const {skill}=require('../electron/grilling.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-grilling-'));
app.setPath('appData',dir);app.setPath('userData',path.join(dir,'profile'));
app.commandLine.appendSwitch('use-mock-keychain');
process.env.MICHI_DATA_DIR=path.join(dir,'store');
const live=process.argv.includes('--live');
let turns=0,clear=false;
if(live){
  const request=CodexClient.prototype.request;
  CodexClient.prototype.request=function(method,params,...rest){
    if(method==='turn/start'){
      assert(params.input.some(item=>item.type==='skill'&&item.name===skill.name&&item.path===skill.path));
      turns++;
    }
    return request.call(this,method,params,...rest);
  };
}else{
  CodexClient.prototype.runStructuredTurn=async function(options){
    assert.deepEqual(options.skill,skill);turns++;
    const {answers,phase}=JSON.parse(options.prompt);
    return {scores:{goalAmbiguity:1,deliverableAmbiguity:1,analysisComplexity:1,dependencies:0,impactRisk:0},
      strategic:false,decisionReason:'判断の確認',taskTypes:['資料作成'],assumptions:[],markdown:'依頼文',
      questions:phase==='finish'||clear?[]:[{question:'判断 '+(answers.length+1),reason:'成果物を決めるため',options:['推奨案']}]};
  };
}
app.on('browser-window-created',(_,win)=>win.webContents.once('did-finish-load',async()=>{
  try{
    win.setContentSize(1240,910);win.focus();
    const js=code=>win.webContents.executeJavaScript(code);
    await js(`window.waitFor=async function(fn){for(let i=0;i<1800;i++){const result=fn();if(result)return result;await new Promise(r=>setTimeout(r,100));}throw Error('UI timeout: '+document.querySelector('.task-refinement [role=status]')?.textContent);};
      window.pushButton=async label=>(await waitFor(()=>[...document.querySelectorAll('.task-refinement button')].find(b=>b.textContent===label&&!b.disabled))).click();
      (async()=>{await waitFor(()=>document.querySelector('[aria-keyshortcuts="Meta+3"]'));
      const task=await window.michi.addTask(${JSON.stringify(live?{projectId:'inbox',title:'会議日程の告知文を作る',notes:'明日10時開始の定例会議を全員に知らせる。日本語で50字の案内文を1案、日時のみ記載。追記・判断事項はない。'}:{projectId:'inbox',title:'初回利用ガイドを見直す',notes:'初めて使う人が、最初のタスクを登録するまでの手順を整理する。'})});
      document.querySelector('[aria-keyshortcuts="Meta+3"]').click();
      (await waitFor(()=>document.querySelector('[data-task-id="'+task.id+'"] button'))).click();
      (await waitFor(()=>document.querySelector('.task-refinement .refine-start:not(:disabled)')));})()`);
    async function key(keyCode){
      win.webContents.sendInputEvent({type:'keyDown',keyCode});
      if(keyCode==='Enter'||keyCode==='Space')win.webContents.sendInputEvent({type:'char',keyCode:keyCode==='Enter'?'\r':' '});
      win.webContents.sendInputEvent({type:'keyUp',keyCode});
      await js('new Promise(resolve=>requestAnimationFrame(resolve))');
    }
    await js("document.querySelector('.task-refinement summary').focus()");
    await key('Enter');assert.equal(await js("document.querySelector('.task-refinement').open"),false);
    await key('Space');assert.equal(await js("document.querySelector('.task-refinement').open"),true);
    await key('Tab');assert.equal(await js('document.activeElement.value'),'auto');
    await key('Right');await key('Right');
    assert.equal(await js("document.querySelector('.refine-levels :checked').value"),'smart');
    await key('Tab');assert.equal(await js('document.activeElement.textContent'),'refineする');
    if(process.env.MARUTA_DETAIL_SCREENSHOT){
      await js(`(async()=>{document.activeElement.blur();
        await Promise.all(document.querySelector('.task-detail').getAnimations().map(animation=>animation.finished));
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));})()`);
      fs.writeFileSync(process.env.MARUTA_DETAIL_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
    }
    for(const [mode,limit] of (live?[['quick',1]]:[['quick',1],['smart',3],['deep',6],['auto',3],['smart',0]])){
      clear=limit===0;
      await js(`(async()=>{(await waitFor(()=>document.querySelector('.refine-levels input[value="${mode}"]:not(:disabled)'))).click();
      (await waitFor(()=>document.querySelector('.task-refinement .refine-start:not(:disabled)'))).focus();})()`);
      await key('Enter');
      const count=await js(`(async()=>{let count=0;
        while(true){
          const state=await waitFor(()=>{const root=document.querySelector('.task-refinement');
            if(root.querySelector('.refine-levels input:disabled'))return false;
            if(root.querySelector('fieldset legend')?.textContent==='次に確認したいこと')return 'question';
            if(root.querySelector('h3')?.textContent.includes('Agent Work Brief'))return 'finished';
            const err=root.querySelector('[role=status]');if(err)throw Error(err.textContent);return false;});
          if(state==='finished')return count;
          if(++count>${limit})throw Error('exceeded limit');
          await pushButton('この質問をスキップ');
        }})()`);
      if(!live)assert.equal(count,limit);
      console.log(mode+' questions='+count+' limit='+limit);
    }
    assert(turns>0);console.log('grilling skill inputs verified: '+turns);app.exit(0);
  }catch(e){console.error(e);app.exit(1);}
}));
app.on('quit',()=>fs.rmSync(dir,{recursive:true,force:true}));
require('../electron/main.cjs');

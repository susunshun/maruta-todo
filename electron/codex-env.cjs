'use strict';
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {randomUUID}=require('node:crypto');
const path=require('node:path');
const os=require('node:os');
const exec=promisify(execFile);
// Finder-launched apps do not inherit interactive shell exports. Keep these
// values in Main memory only: never log, persist, or send them over IPC.
async function resolveCodexEnvironment({base=process.env,platform=process.platform,home=os.homedir(),execute=exec}={}){
 if(platform!=='darwin')return {env:{...base},source:'process'};
 const shell=base.SHELL||'/bin/zsh';
 if(!path.isAbsolute(shell)||!['zsh','bash','sh','fish'].includes(path.basename(shell)))return {env:{...base},source:'fallback'};
 const marker='MARUTA_ENV_'+randomUUID().replaceAll('-','');
 try{
  const {stdout}=await execute(shell,['-ilc',`printf '${marker}\\0'; /usr/bin/env -0; printf '${marker}\\0'`],{cwd:home,env:{...base},encoding:'utf8',timeout:8000,maxBuffer:2*1024*1024,killSignal:'SIGKILL'});
  const start=stdout.indexOf(marker+'\0'),end=stdout.indexOf(marker+'\0',start+marker.length+1);
  if(start<0||end<0)throw new Error('No environment frame');
  const env={...base};
  for(const entry of stdout.slice(start+marker.length+1,end).split('\0')){
   const split=entry.indexOf('=');if(split<1)continue;
   const key=entry.slice(0,split);if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key))continue;
   Object.defineProperty(env,key,{value:entry.slice(split+1),writable:true,enumerable:true,configurable:true});
  }
  return {env,source:'login-shell'};
 }catch{return {env:{...base},source:'fallback'};}
}
function authStatus(result){
 if(result.account)return {authenticated:true,message:'CLIの認証情報を確認しました。モデルへの接続はAI相談で確認できます。'};
 if(result.requiresOpenaiAuth===true)return {authenticated:false,message:'OpenAI認証が必要です。普段使うターミナルで codex login を実行してください。'};
 return {authenticated:null,message:'CLIに接続しました。外部プロバイダー等の認証は、この確認では判定できません。AI相談で動作を確認してください。'};
}
function codexErrorMessage(message){
 const s=String(message??'');
 const match=s.match(/Missing environ?ment variable:\s*[`'"]?([A-Za-z_][A-Za-z0-9_]*)/i);
 return match?`Codexの設定で必要な環境変数 ${match[1]} が見つかりません。普段Codexが動くターミナルのシェル起動設定でexportされているか確認し、このアプリを終了して開き直してください。ターミナル内だけで設定した変数や独自の起動ラッパーは自動では引き継げません。`:s;
}
module.exports={resolveCodexEnvironment,authStatus,codexErrorMessage};

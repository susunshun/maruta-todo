'use strict';
const http=require('node:http'),https=require('node:https'),dns=require('node:dns').promises,net=require('node:net');
const {htmlText}=require('./google-workspace.cjs');
const MAX_BYTES=2000000,MAX_TEXT=20000;
function publicAddress(address){
 const family=net.isIP(address);
 if(family===4){const [a,b]=address.split('.').map(Number);return !(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===168||b===0||b===2)||a===100&&b>=64&&b<=127||a===198&&(b===18||b===19||b===51)||a===203&&b===0);}
 if(family===6){const value=address.toLowerCase();return /^[23][0-9a-f]{3}:/.test(value)&&!value.startsWith('2001:db8:')&&!value.startsWith('2001:0:')&&!value.startsWith('2001:2:')&&!value.startsWith('2001:10:')&&!value.startsWith('2002:');}
 return false;
}
async function resolvePublic(value,{lookup=dns.lookup,signal}={}){
 let url;try{url=new URL(value);}catch{throw new Error('記事のURLを確認してください。');}
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.port&&url.port!=='80'&&url.port!=='443')throw new Error('この記事のURLは取得できません。');
 const host=url.hostname.replace(/^\[|\]$/g,'');
 if(/(?:^|\.)(?:localhost|local|internal|test|invalid)$|\.home\.arpa$/i.test(host))throw new Error('ローカルネットワークの記事は取得できません。');
 signal?.throwIfAborted();
 const records=net.isIP(host)?[{address:host,family:net.isIP(host)}]:await new Promise((resolve,reject)=>{
  const abort=()=>reject(new Error('記事の取得を中断しました。'));
  signal?.addEventListener('abort',abort,{once:true});
  lookup(host,{all:true,verbatim:true}).then(resolve,reject).finally(()=>signal?.removeEventListener('abort',abort));
 });
 if(!records.length||records.some(r=>!publicAddress(r.address)))throw new Error('ローカルネットワークの記事は取得できません。');
 signal?.throwIfAborted();return {url,address:records[0].address,family:records[0].family};
}
function requestPublic({url,address,family},signal){
 return new Promise((resolve,reject)=>{
  // Pin the checked address; never send Raindrop credentials, browser cookies, or referrers.
  const request=(url.protocol==='https:'?https:http).request(url,{method:'GET',signal,autoSelectFamily:false,family,lookup:(_host,_options,done)=>done(null,address,family),headers:{'User-Agent':'Maruta-TODO/1.0 (article summary)','Accept':'text/html,application/xhtml+xml,text/plain;q=0.8','Accept-Encoding':'identity'}},response=>{
   const status=response.statusCode??0;
   if([301,302,303,307,308].includes(status)){response.destroy();if(!response.headers.location){reject(new Error('記事の転送先を取得できません。'));return;}resolve({redirect:response.headers.location});return;}
   if(status<200||status>=300){response.destroy();reject(new Error('記事の本文を取得できませんでした。'));return;}
   const type=String(response.headers['content-type']??'');
   if(!/^(?:text\/(?:html|plain)|application\/xhtml\+xml)(?:;|$)/i.test(type)||Number(response.headers['content-length'])>MAX_BYTES||response.headers['content-encoding']&&response.headers['content-encoding']!=='identity'){response.destroy();reject(new Error('この形式の記事本文は取得できません。'));return;}
   let size=0;const chunks=[];
   response.on('data',chunk=>{size+=chunk.length;if(size>MAX_BYTES){response.destroy(new Error('記事のサイズが上限を超えました。'));return;}chunks.push(chunk);});
   response.on('error',reject);
   response.on('end',()=>{const bytes=Buffer.concat(chunks);const charset=/charset=["']?([^\s;"']+)/i.exec(type)?.[1]??/charset\s*=\s*["']?([\w-]+)/i.exec(bytes.subarray(0,2000).toString())?.[1]??'utf-8';let content;try{content=new TextDecoder(charset).decode(bytes);}catch{content=bytes.toString('utf8');}resolve({content,type});});
  });
  request.setTimeout(12000,()=>request.destroy(new Error('記事の取得がタイムアウトしました。')));request.on('error',reject);request.end();
 });
}
function articleText(html){
 const structured=[];
 function visit(value,depth=0){if(!value||depth>6)return;if(Array.isArray(value)){for(const item of value.slice(0,100))visit(item,depth+1);return;}if(typeof value==='object'){if(typeof value.articleBody==='string')structured.push(value.articleBody);visit(value['@graph'],depth+1);}}
 for(const match of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)){try{visit(JSON.parse(match[1]));}catch{}}
 let content=structured.sort((a,b)=>b.length-a.length)[0];
 if(!content){
  const cleaned=html.replace(/<!--[\s\S]*?-->/g,'').replace(/<(script|style|nav|footer|header|aside|form|svg|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
  const articles=[...cleaned.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article\s*>/gi)].map(m=>m[1]);
  content=articles.sort((a,b)=>b.length-a.length)[0]||/<main\b[^>]*>([\s\S]*?)<\/main\s*>/i.exec(cleaned)?.[1]||/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i.exec(cleaned)?.[1]||cleaned;
 }
 return htmlText(content).replace(/[\t ]+/g,' ').replace(/\n\s*\n\s*\n/g,'\n\n').trim();
}
async function readPublicArticle(value,{signal,lookup=dns.lookup,request=requestPublic,wholePage=false}={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
 const abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)controller.abort();
 try{
  let current=value;
  for(let redirects=0;redirects<=4;redirects++){
   const target=await resolvePublic(current,{lookup,signal:controller.signal});const result=await request(target,controller.signal);
   if(result.redirect){current=new URL(result.redirect,target.url).href;continue;}
   const body=result.type?.startsWith('text/plain')?result.content.trim():wholePage?htmlText(result.content.replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi,'')):articleText(result.content);
   const title=/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(result.content)?.[1]??'';
   if((wholePage?!body:body.length<250)||body.length<2000&&/just a moment|access denied|sign in|ログイン|attention required|verify.*human/i.test(title))throw new Error('記事の本文を読み取れませんでした。');
   return {text:body.slice(0,MAX_TEXT),partial:body.length>MAX_TEXT||result.content.length>200000,url:target.url.href};
  }
  throw new Error('記事の転送回数が上限を超えました。');
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
module.exports={readPublicArticle,articleText,publicAddress,resolvePublic};

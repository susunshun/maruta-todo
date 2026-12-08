'use strict';
function safeLink(value){
 if(typeof value!=='string'||!/^https?:\/\//i.test(value))return null;
 try{const url=new URL(value);return url.hostname?url.href:null;}catch{return null;}
}
function linkParts(text,{preserveHref=false}={}){
 const parts=[];
 const pattern=/\[((?:\\.|[^\]\\])*)\]\((https?:\/\/[^\s]*)\)|https?:\/\/[^\s<>「」『』【】。 、]+/gi;
 let end=0;
 for(const match of text.matchAll(pattern)){
  let raw=match[0],label=match[1],url=match[2];
  if(url===undefined){raw=raw.replace(/[.,!?;:、。！？]+$/u,'');while(raw.endsWith(')')&&(raw.match(/\)/g)||[]).length>(raw.match(/\(/g)||[]).length)raw=raw.slice(0,-1);url=raw;label=raw;}
  const href=safeLink(url);
  if(!href)continue;
  if(match.index>end)parts.push({text:text.slice(end,match.index)});
  parts.push({text:label.replace(/\\([\\\[\]])/g,'$1'),href:preserveHref?url:href});end=match.index+raw.length;
 }
 if(end<text.length)parts.push({text:text.slice(end)});
 return parts;
}
// Parse in an inert document; never insert clipboard HTML into the live DOM.
function htmlToNotes(html,Parser=globalThis.DOMParser){
 const doc=new Parser().parseFromString(html,'text/html');
 let hasLink=false;
 const blocks=new Set(['P','DIV','LI','H1','H2','H3','H4','H5','H6','BLOCKQUOTE','TR','PRE']);
 function walk(node){
  if(node.nodeType===3)return node.textContent;
  if(node.nodeType!==1)return '';
  if(['SCRIPT','STYLE','NOSCRIPT','IFRAME','OBJECT','TEMPLATE'].includes(node.tagName))return '';
  if(node.tagName==='BR')return '\n';
  const content=Array.from(node.childNodes,walk).join('');
  if(node.tagName==='A'){
   const href=safeLink(node.getAttribute('href'));
   if(href){hasLink=true;return `[${(content.trim()||href).replace(/\n/g,' ').replace(/[\\\[\]]/g,'\\$&')}](${href.replace(/\(/g,'%28').replace(/\)/g,'%29')})`;}
  }
  return blocks.has(node.tagName)?content+'\n':content;
 }
 const text=Array.from(doc.body.childNodes,walk).join('').replace(/\n{3,}/g,'\n\n').replace(/\n+$/,'');
 return hasLink?text:null;
}
module.exports={safeLink,linkParts,htmlToNotes};

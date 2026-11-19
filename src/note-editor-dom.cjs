const {linkParts,safeLink}=require('../electron/note-links.cjs');
const escapeLabel=text=>text.replace(/[\\\[\]]/g,'\\$&');
function readNotes(root){
 function read(node){
  if(node.nodeType===3)return node.data;
  if(node.nodeType!==1)return '';
  if(node.tagName==='BR')return node.dataset.tail==='true'?'':'\n';
  const text=Array.from(node.childNodes,read).join('');
  const href=node.tagName==='A'&&safeLink(node.getAttribute('href'));
  if(node.dataset?.autoLink==='true')return text;
  if(href)return safeLink(text)===href?text:`[${escapeLabel(text)}](${href.replace(/\(/g,'%28').replace(/\)/g,'%29')})`;
  return text;
 }
 return Array.from(root.childNodes,read).join('');
}
function notesFragment(doc,value){
 const fragment=doc.createDocumentFragment();
 for(const part of linkParts(value)){
  if(!part.href){fragment.append(doc.createTextNode(part.text));continue;}
  const link=doc.createElement('a');link.href=part.href;link.textContent=part.text;if(safeLink(part.text)===part.href)link.dataset.autoLink='true';fragment.append(link);
 }
 if(value.endsWith('\n')){const tail=doc.createElement('br');tail.dataset.tail='true';fragment.append(tail);}
 return fragment;
}
function renderNotes(root,value){
 const doc=root.ownerDocument,selection=doc.getSelection();
 let offsets=null;
 if(selection?.rangeCount&&root.contains(selection.anchorNode)&&root.contains(selection.focusNode)){
  const offset=(node,pos)=>{const range=doc.createRange();range.selectNodeContents(root);range.setEnd(node,pos);return range.toString().length;};
  offsets=[offset(selection.anchorNode,selection.anchorOffset),offset(selection.focusNode,selection.focusOffset)];
 }
 const next=doc.createElement('div');next.append(notesFragment(doc,value));
 if(next.innerHTML===root.innerHTML)return;
 root.replaceChildren(...next.childNodes);
 if(offsets){
  const point=offset=>{const walker=doc.createTreeWalker(root,4);let node,last;while((node=walker.nextNode())){last=node;if(offset<=node.length)return [node,offset];offset-=node.length;}return last?[last,last.length]:[root,0];};
  selection.setBaseAndExtent(...point(offsets[0]),...point(offsets[1]));
 }
}
module.exports={readNotes,notesFragment,renderNotes};

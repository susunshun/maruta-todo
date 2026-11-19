import React,{useLayoutEffect,useRef} from 'react';
import {htmlToNotes,safeLink} from '../electron/note-links.cjs';
import {readNotes,notesFragment,renderNotes} from './note-editor-dom.cjs';
export default function NoteEditor({value,onChange,onError}){
 const input=useRef(null),composing=useRef(false),lastValue=useRef(null);
 useLayoutEffect(()=>{
  if(value!==lastValue.current&&!composing.current){renderNotes(input.current,value);lastValue.current=value;}
 },[value]);
 function update(){
  if(composing.current)return;
  const field=input.current,notes=readNotes(field);
  if(notes.length>10000){renderNotes(field,lastValue.current??value);onError(new Error('メモは10,000文字以内で入力してください。'));return;}
  renderNotes(field,notes);
  lastValue.current=readNotes(field);
  onChange(lastValue.current);
 }
 function insert(notes){
  const field=input.current,selection=window.getSelection();
  if(!selection?.rangeCount||!field.contains(selection.anchorNode))return;
  const holder=document.createElement('div');holder.append(notesFragment(document,notes));
  // Native insertion keeps the browser's paste and undo handling.
  document.execCommand('insertHTML',false,holder.innerHTML);
  update();
 }
 function paste(event){
  event.preventDefault();
  const html=event.clipboardData.getData('text/html');
  insert((html?htmlToNotes(html):null)??event.clipboardData.getData('text/plain'));
 }
 return <div className="detail-notes"><label id="detail-notes-label">メモ</label><div ref={input} className="detail-notes-input" role="textbox" aria-label="詳細のメモ" aria-multiline="true" contentEditable suppressContentEditableWarning data-placeholder="目的、完了条件、気になっていること…" onInput={update} onPaste={paste} onDrop={e=>e.preventDefault()} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;update();}} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();const selection=window.getSelection();if(selection?.rangeCount){const range=selection.getRangeAt(0);range.deleteContents();const newline=document.createTextNode('\n');range.insertNode(newline);range.setStartAfter(newline);range.collapse(true);selection.removeAllRanges();selection.addRange(range);update();}}}} onClick={e=>{const link=e.target.closest('a');if(!link)return;const href=safeLink(link.getAttribute('href'));e.preventDefault();if(href)window.michi.openExternal(href).catch(onError);}}/></div>;
}

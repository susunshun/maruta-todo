import {useEffect,useRef} from 'react';
// Only the frontmost dialog responds, even when another modal remains behind it.
export function useEscapeClose(onClose,enabled=true){
 const ref=useRef(null),callback=useRef(onClose);callback.current=onClose;
 useEffect(()=>{const key=e=>{if(e.key!=='Escape'||e.isComposing||e.defaultPrevented||!enabled)return;const dialogs=document.querySelectorAll('[role="dialog"][aria-modal="true"]');if(dialogs[dialogs.length-1]!==ref.current)return;e.preventDefault();e.stopPropagation();callback.current();};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[enabled]);
 return ref;
}

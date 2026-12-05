import {useEffect,useRef} from 'react';
// Modal dialogs take priority over non-modal panels; only the frontmost responds.
export function useEscapeClose(onClose,enabled=true){
 const ref=useRef(null),callback=useRef(onClose);callback.current=onClose;
 useEffect(()=>{const key=e=>{if(e.key!=='Escape'||e.isComposing||e.defaultPrevented||!enabled)return;const modals=document.querySelectorAll('[role="dialog"][aria-modal="true"]');const dialogs=modals.length?modals:document.querySelectorAll('[role="dialog"]');if(dialogs[dialogs.length-1]!==ref.current)return;e.preventDefault();e.stopPropagation();callback.current();};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[enabled]);
 return ref;
}

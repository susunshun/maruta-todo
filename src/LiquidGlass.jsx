import React,{useEffect} from 'react';

// Adapted from Aether CSS v0.1.5, Ice Ripple, original distortion strength 65.
// https://aethercss.lovable.app/ — frequency .025, two octaves, seed 92, noise blur 2.
// The CSS applies this filter to a dedicated backdrop pseudo-element, never to text.
export default function LiquidGlass(){
 return <svg className="glass-optics" aria-hidden="true" focusable="false" width="0" height="0"><defs><filter id="maruta-aether-distortion" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
 <feTurbulence type="fractalNoise" baseFrequency="0.025 0.025" numOctaves="2" seed="92" result="noise"/>
 <feGaussianBlur in="noise" stdDeviation="2" result="blurred"/>
 <feDisplacementMap in="SourceGraphic" in2="blurred" scale="65" xChannelSelector="R" yChannelSelector="G"/>
 </filter></defs></svg>;
}
const interactive='.sidebar .home-app-launchers .icon-btn,.view-switch button,.header-tools .btn,.home-suggest-generate,.orca-linked-list button[aria-pressed="true"]';
export function useGlassLighting(){
 useEffect(()=>{
  const preferences=['(prefers-reduced-motion: reduce)','(prefers-reduced-transparency: reduce)','(prefers-contrast: more)'].map(query=>window.matchMedia(query));
  const root=document.documentElement;let target=null,rect=null,frame=0,point=null;
  const blocked=()=>preferences.some(query=>query.matches);
  function clear(){cancelAnimationFrame(frame);frame=0;if(target){target.style.removeProperty('--glass-x');target.style.removeProperty('--glass-y');target.removeAttribute('data-glass-lit');}target=null;rect=null;}
  function configure(){clear();root.classList.toggle('glass-lens-supported',!blocked()&&/Chrome|Chromium|Electron/.test(navigator.userAgent)&&CSS.supports('backdrop-filter','blur(1px)')&&CSS.supports('filter','url("#maruta-aether-distortion")'));}
  function paint(){frame=0;if(!target?.isConnected||!point||blocked()){clear();return;}if(!rect)rect=target.getBoundingClientRect();if(!rect.width||!rect.height)return;const x=Math.max(0,Math.min(100,(point.x-rect.left)/rect.width*100)),y=Math.max(0,Math.min(100,(point.y-rect.top)/rect.height*100));target.style.setProperty('--glass-x',x.toFixed(1)+'%');target.style.setProperty('--glass-y',y.toFixed(1)+'%');target.setAttribute('data-glass-lit','');}
  function move(event){if(event.pointerType==='touch'||blocked())return;const next=event.target instanceof Element?event.target.closest(interactive):null;if(next?.disabled){clear();return;}if(next!==target){clear();target=next;}if(!target)return;point={x:event.clientX,y:event.clientY};if(!frame)frame=requestAnimationFrame(paint);}
  function invalidate(){rect=null;}
  function visibility(){if(document.hidden)clear();}
  configure();document.addEventListener('pointermove',move,{passive:true});document.addEventListener('pointerleave',clear);document.addEventListener('scroll',invalidate,{passive:true,capture:true});document.addEventListener('visibilitychange',visibility);window.addEventListener('resize',invalidate);window.addEventListener('blur',clear);preferences.forEach(query=>query.addEventListener('change',configure));
  return()=>{clear();root.classList.remove('glass-lens-supported');document.removeEventListener('pointermove',move);document.removeEventListener('pointerleave',clear);document.removeEventListener('scroll',invalidate,true);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('resize',invalidate);window.removeEventListener('blur',clear);preferences.forEach(query=>query.removeEventListener('change',configure));};
 },[]);
}

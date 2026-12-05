import React from 'react';
// Google glyphs: Simple Icons 13.21.0 (CC0), using each product's recognizable silhouette.
// Raindrop cloud redrawn as vectors from the product mark on raindrop.io.
const chatPath='M1.637 0C.733 0 0 .733 0 1.637v16.5c0 .904.733 1.636 1.637 1.636h3.955v3.323c0 .804.97 1.207 1.539.638l3.963-3.96h11.27c.903 0 1.636-.733 1.636-1.637V5.592L18.408 0Zm3.955 5.592h12.816v8.59H8.455l-2.863 2.863Z';
export default function ServiceIcon({service,size=20}){
 const shared={width:size,height:size,viewBox:'0 0 24 24','aria-hidden':true,focusable:'false',className:'service-logo'};
 if(service==='gmail')return <svg {...shared}><path fill="#4285f4" d="M0 6h4.5v15H2a2 2 0 0 1-2-2Z"/><path fill="#34a853" d="M19.5 6H24v13a2 2 0 0 1-2 2h-2.5Z"/><path fill="#ea4335" d="M4.5 4.5 12 10l7.5-5.5v6.2L12 16.2l-7.5-5.5Z"/><path fill="#c5221f" d="M0 6a2.5 2.5 0 0 1 4-2l.5.5v6.2L0 7.4Z"/><path fill="#fbbc04" d="M19.5 4.5 20 4a2.5 2.5 0 0 1 4 2v1.4l-4.5 3.3Z"/></svg>;
 if(service==='calendar')return <svg {...shared}><rect x="1" y="1" width="22" height="22" rx="4.5" fill="#3286f4"/><text x="12" y="16.8" textAnchor="middle" fontSize="13" fontWeight="700" fill="white">31</text></svg>;
 if(service==='raindrop')return <svg {...shared} fill="currentColor"><path opacity=".72" d="M4 10a8 8 0 0 1 16 0v6H4Z"/><path opacity=".78" d="M12 22H6a6 6 0 0 1 0-12c3 0 5 2 6 5l3 7Z"/><path d="M12 22h6a6 6 0 0 0 0-12c-3 0-5 2-6 5l-3 7Z"/></svg>;
 if(service==='reading')return <svg {...shared} fill="currentColor"><path opacity=".78" fillRule="evenodd" d="M2 3.5C5.6 2.5 8.4 3 11 5v16c-2.6-2-5.4-2.5-9-1.5V3.5Zm2.2 4.3v1.5c1.7-.1 3.2.2 4.6.9V8.7c-1.4-.7-2.9-1-4.6-.9Zm0 4v1.5c1.7-.1 3.2.2 4.6.9v-1.5c-1.4-.7-2.9-1-4.6-.9Z"/><path fillRule="evenodd" d="M13 5c2.6-2 5.4-2.5 9-1.5v16c-3.6-1-6.4-.5-9 1.5V5Zm4.6-.4V11l1.4-1 1.4 1V4.4c-.9-.1-1.8 0-2.8.2Zm-2.4 8.1v1.5c1.4-.7 2.9-1 4.6-.9v-1.5c-1.7-.1-3.2.2-4.6.9Z"/></svg>;
 return <svg {...shared} fill="currentColor"><path d={chatPath}/></svg>;
}

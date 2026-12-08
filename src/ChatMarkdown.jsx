import React,{memo,useState} from 'react';
import {marked} from 'marked';
import {safeLink} from '../electron/note-links.cjs';

function ChatLink({href,children}) {
  const [error,setError]=useState('');
  const url=safeLink(href);
  const local=href.startsWith('/') && !href.startsWith('//');
  if (!url && !local) return children;
  async function activate(event) {
    event.preventDefault();
    try {
      if (url) await window.michi.openExternal(url);
      else await window.michi.revealSecretaryFile(href);
      setError('');
    } catch (e) {setError(e.message);}
  }
  return <>{url?<a href={url} onClick={activate}>{children}</a>:
    <button type="button" className="artifact-link" title={href+' をFinderで表示'} onClick={activate}>{children}</button>}
    {error&&<span role="alert">{error}</span>}</>;
}

function render(tokens) {
  return tokens.map((t,i)=>{
    switch(t.type) {
      case 'space': return null;
      case 'br': return <br key={i}/>;
      case 'hr': return <hr key={i}/>;
      case 'codespan': return <code key={i}>{t.text}</code>;
      case 'code': return <pre key={i}><code>{t.text}</code></pre>;
      case 'link': return <ChatLink key={i} href={t.href}>{render(t.tokens)}</ChatLink>;
      case 'list': {
        const List=t.ordered?'ol':'ul';
        return <List key={i} start={t.ordered?t.start:undefined}>{t.items.map((item,index)=>
          <li key={index}>{item.task&&(item.checked?'☑ ':'☐ ')}{render(item.tokens)}</li>)}</List>;
      }
      case 'table': {
        const cells=(row,Tag)=>row.map((cell,index)=><Tag key={index} align={t.align[index]}>{render(cell.tokens)}</Tag>);
        return <div className="chat-table" key={i}><table><thead><tr>{cells(t.header,'th')}</tr></thead>
          <tbody>{t.rows.map((row,index)=><tr key={index}>{cells(row,'td')}</tr>)}</tbody></table></div>;
      }
      case 'heading': case 'paragraph': case 'blockquote': case 'strong': case 'em': case 'del': {
        const Tag=t.type==='heading'?'h'+t.depth:t.type==='paragraph'?'p':t.type;
        return <Tag key={i}>{render(t.tokens)}</Tag>;
      }
      default: return t.tokens?<React.Fragment key={i}>{render(t.tokens)}</React.Fragment>:t.text??t.raw;
    }
  });
}

export default memo(function ChatMarkdown({body}) {
  return <div className="chat-markdown">{render(marked.lexer(body,{gfm:true,breaks:true}))}</div>;
});

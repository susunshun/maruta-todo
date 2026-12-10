'use strict';

const topicTag=/\[Maruta Topic ([\w-]{1,100}) \| ([^\]\r\n]+)\]/;
const topicHeader=new RegExp('^'+topicTag.source+'[ \\t]*(?:\\r?\\n|$)');

function shortTopic(value) {
  const title=value.trim().split(/\r?\n/,1)[0].replace(/^[#>*\s-]+|\*\*|`/g,'').trim();
  const characters=Array.from(title);
  return characters.length>32?characters.slice(0,31).join('')+'…':title||'秘書との会話';
}

function namedTopic(match) {
  return match?{id:match[1],title:shortTopic(match[2])}:null;
}

function readTopicHeader(body) {
  const text=body.trimStart();
  const match=text.match(topicHeader);
  return {topic:namedTopic(match),body:match?text.slice(match[0].length).replace(/^(?:[ \t]*\r?\n)+/,''):body};
}

function topicInSubject(subject) {
  return namedTopic(subject?.match(topicTag));
}

module.exports={shortTopic,readTopicHeader,topicInSubject};

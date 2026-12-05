'use strict';
function dateKey(date){return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');}
function agendaDays(now=new Date()){
 return [0,1].map(offset=>{const start=new Date(now);start.setHours(0,0,0,0);start.setDate(start.getDate()+offset);const end=new Date(start);end.setDate(end.getDate()+1);return {key:dateKey(start),label:offset?'明日':'今日',start,end};});
}
function eventDate(value){if(!value)return null;const date=new Date(/^\d{4}-\d{2}-\d{2}$/.test(value)?value+'T00:00:00':value);return Number.isFinite(date.getTime())?date:null;}
function eventsOnDay(events,day){return events.filter(event=>{const start=eventDate(event.time);if(!start)return false;let end=eventDate(event.end);if(!end){end=new Date(start);if(event.allDay)end.setDate(end.getDate()+1);else end.setTime(end.getTime()+1);}return start<day.end&&end>day.start;}).sort((a,b)=>Number(Boolean(b.allDay))-Number(Boolean(a.allDay))||eventDate(a.time)-eventDate(b.time));}
function eventRange(event){if(event.allDay)return '終日';const start=eventDate(event.time),end=eventDate(event.end);if(!start)return '';const time=date=>date.toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'});if(!end)return time(start);const format=date=>`${date.getMonth()+1}/${date.getDate()} ${time(date)}`;return dateKey(start)===dateKey(end)?`${time(start)} – ${time(end)}`:`${format(start)} – ${format(end)}`;}
module.exports={dateKey,agendaDays,eventDate,eventsOnDay,eventRange};

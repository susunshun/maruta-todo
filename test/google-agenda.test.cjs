const {test}=require('node:test'),assert=require('node:assert/strict');
const {agendaDays,dateKey,eventsOnDay,eventRange}=require('../src/google-home-model.cjs');
const {dayBounds,GoogleWorkspace}=require('../electron/google-workspace.cjs');
test('calendar API requests today through the end of tomorrow',async()=>{
 const now=new Date(2026,11,4,10,40),days=agendaDays(now);let requested;
 const auth={request:async url=>{requested=new URL(url);return {items:[]};}};
 const feed=new GoogleWorkspace(auth,{}, {clock:()=>now.getTime()});const result=await feed.calendar();
 assert.equal(requested.searchParams.get('timeMin'),days[0].start.toISOString());assert.equal(requested.searchParams.get('timeMax'),days[1].end.toISOString());assert.equal(result.date,days[0].key);assert.match(result.coverage,/明日/);
 assert.equal(dayBounds(()=>now.getTime(),2).end,days[1].end.toISOString());
});
test('all-day and overnight events appear on each covered day, excluding the end boundary',()=>{
 const days=agendaDays(new Date(2026,11,4,10));
 const events=[{key:'today',time:'2026-12-04T10:00:00',end:'2026-12-04T11:00:00'},{key:'tomorrow',time:'2026-12-05T10:00:00',end:'2026-12-05T11:00:00'},{key:'overnight',time:'2026-12-04T23:00:00',end:'2026-12-05T01:00:00'},{key:'all-day',time:'2026-12-04',end:'2026-12-05',allDay:true},{key:'two-day',time:'2026-12-04',end:'2026-12-06',allDay:true},{key:'ending',time:'2026-12-03T23:00:00',end:'2026-12-04T00:00:00'},{key:'future',time:'2026-12-06T00:00:00',end:'2026-12-06T01:00:00'}];
 assert.deepEqual(eventsOnDay(events,days[0]).map(e=>e.key),['all-day','two-day','today','overnight']);
 assert.deepEqual(eventsOnDay(events,days[1]).map(e=>e.key),['two-day','overnight','tomorrow']);
 assert.match(eventRange(events[2]),/12\/4.*23:00.*12\/5.*01:00/);assert.equal(eventRange(events[3]),'終日');
});
test('tomorrow follows local calendar days across month/year and DST changes',()=>{
 assert.equal(agendaDays(new Date(2026,11,31,23))[1].key,'2027-01-01');
 const previous=process.env.TZ;try{process.env.TZ='America/New_York';const now=new Date(2026,2,7,12),days=agendaDays(now);assert.equal(dateKey(days[1].start),'2026-03-08');assert.equal((days[1].end-days[1].start)/3600000,23);const allDay={time:'2026-03-08',end:'2026-03-09',allDay:true};assert.equal(eventsOnDay([allDay],days[1]).length,1);}finally{if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous;}
});

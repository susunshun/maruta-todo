const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHoldDrag}=require('../src/hold-drag.cjs');
function setup(){let timer,latest;const g=createHoldDrag({onChange:v=>latest=v,setTimer:fn=>(timer=fn,1),clearTimer:()=>timer=null});return {g,hold:()=>{const fn=timer;timer=null;fn?.();},get latest(){return latest;}};}
test('short press opens; release clears pending hold',()=>{const t=setup();t.g.start({id:'a'},10,20);assert.equal(t.g.release().phase,'pressing');t.hold();assert.equal(t.latest,null);});
test('holding arms drag and follows the pointer without opening',()=>{const t=setup();t.g.start({id:'a',version:2},10,20);t.hold();assert.equal(t.latest.phase,'dragging');t.g.move(200,50);const r=t.g.release();assert.equal(r.phase,'dragging');assert.equal(r.x,200);assert.equal(r.task.version,2);assert.equal(t.latest,null);});
test('moving before the hold threshold cancels both open and drag',()=>{const t=setup();t.g.start({id:'a'},10,20);t.g.move(50,20);t.hold();assert.equal(t.g.release().phase,'cancelled');});
test('Escape, pointer cancel and unmount can cancel an active or pending drag',()=>{const t=setup();t.g.start({id:'a'},10,20);t.hold();t.g.cancel();assert.equal(t.g.release(),null);t.g.start({id:'b'},0,0);t.g.cancel();t.hold();assert.equal(t.latest,null);});
test('the default hold threshold is exactly 150 ms',()=>{let now=0,pending,latest;const g=createHoldDrag({onChange:v=>latest=v,setTimer:(fn,delay)=>(pending={fn,at:now+delay},1),clearTimer:()=>pending=null});g.start({id:'a'},20,30);now=149;if(pending?.at<=now)pending.fn();assert.notEqual(latest?.phase,'dragging');now=150;if(pending?.at<=now)pending.fn();assert.equal(latest.phase,'dragging');g.cancel();});

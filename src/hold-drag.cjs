// Shared pointer state machine; no DOM access, so timing and cancellation can be tested.
function createHoldDrag({onChange,setTimer=setTimeout,clearTimer=clearTimeout,delay=150}){
 let current=null,timer=null;
 const clear=()=>{if(timer!==null)clearTimer(timer);timer=null;};
 const emit=()=>onChange(current?{...current}:null);
 function cancel(){clear();current=null;emit();}
 return {
  start(task,x,y){cancel();current={task,x,y,startX:x,startY:y,phase:'pressing'};timer=setTimer(()=>{timer=null;if(current?.phase==='pressing'){current.phase='dragging';emit();}},delay);},
  move(x,y){if(!current)return;current.x=x;current.y=y;if(current.phase==='pressing'&&Math.hypot(x-current.startX,y-current.startY)>8){clear();current.phase='cancelled';}emit();},
  release(){clear();const result=current?{...current}:null;current=null;emit();return result;},
  cancel
 };
}
module.exports={createHoldDrag};

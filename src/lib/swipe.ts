import { useEffect, useRef } from "react";

// Which way a finger movement should page: 1 = next, -1 = previous, 0 = not a swipe.
export function swipeStep(dx:number,dy:number,ms:number):-1|0|1{
  if(ms>600||Math.abs(dx)<70||Math.abs(dx)<Math.abs(dy)*1.8)return 0;
  return dx<0?1:-1;
}

// Touches that already mean something else: typing, charts, the bar itself, anything that scrolls sideways.
function taken(target:Element|null){
  if(target?.closest("input,textarea,select,.bottom-nav,.recharts-wrapper"))return true;
  for(let el=target;el&&el!==document.body;el=el.parentElement){
    if(el.scrollWidth>el.clientWidth+4&&/auto|scroll/.test(getComputedStyle(el).overflowX))return true;
  }
  return false;
}

export function useSwipe(onStep:(step:-1|1)=>void){
  const handler=useRef(onStep);
  handler.current=onStep;
  useEffect(()=>{
    let start:{x:number;y:number;at:number}|null=null;
    const down=(e:TouchEvent)=>{
      start=null;
      const t=e.touches[0];
      // the screen edges belong to the phone's own back gesture
      if(e.touches.length!==1||window.innerWidth>760||t.clientX<24||t.clientX>window.innerWidth-24)return;
      if(document.querySelector(".backdrop,.sheet-backdrop,.picker-backdrop,.success-backdrop")||taken(e.target as Element))return;
      start={x:t.clientX,y:t.clientY,at:e.timeStamp};
    };
    const up=(e:TouchEvent)=>{
      if(!start)return;
      const t=e.changedTouches[0];
      const step=swipeStep(t.clientX-start.x,t.clientY-start.y,e.timeStamp-start.at);
      start=null;
      if(step)handler.current(step);
    };
    const cancel=()=>{start=null;};
    document.addEventListener("touchstart",down,{passive:true});
    document.addEventListener("touchend",up,{passive:true});
    document.addEventListener("touchcancel",cancel,{passive:true});
    return ()=>{document.removeEventListener("touchstart",down);document.removeEventListener("touchend",up);document.removeEventListener("touchcancel",cancel);};
  },[]);
}

// One in-flight request per QR dialog; stale/hidden responses never confirm entry.
function watchTicket({read,onValue,onError=()=>{},onStop=()=>{},isActive=()=>true,isVisible=()=>true,interval=1200,setTimer=setTimeout,clearTimer=clearTimeout}) {
  let stopped=false,paused=false,busy=false,timer=null,failures=0,again=false;
  const clear=()=>{if(timer!==null)clearTimer(timer);timer=null;};
  function stop(){if(stopped)return;stopped=true;clear();onStop();}
  function pause(){paused=true;clear();}
  async function tick(){
    if(stopped||paused||busy)return;
    if(!isActive()){stop();return;}
    if(!isVisible())return;
    busy=true;again=false;
    try {
      const value=await read();
      if(stopped||paused||!isVisible())return;
      if(!isActive()){stop();return;}
      failures=0;
      if(onValue(value)===false)stop();
    } catch(error) {
      if(!stopped&&!paused&&isVisible()&&isActive()){failures++;onError(error);}
    } finally {
      busy=false;
      if(!stopped&&!paused&&isVisible())timer=setTimer(tick,again?0:Math.min(15000,interval*2**Math.min(failures,4)));
    }
  }
  function refresh(){if(stopped)return;paused=false;clear();if(busy){again=true;return;}void tick();}
  return {start:refresh,refresh,pause,stop};
}
module.exports={watchTicket};

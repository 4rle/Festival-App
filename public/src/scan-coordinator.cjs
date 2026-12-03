// Serialize reception operations and keep results attached to their original desk.
function createScanCoordinator({context, pending, execute, success, failure, refresh, refreshFailure, now=Date.now}) {
  let chain=Promise.resolve();
  const inFlight=new Map(), recent=new Map();
  return function enqueue(qr) {
    qr=String(qr || '').trim(); if(!qr)return Promise.resolve();
    const snapshot=context(), key=JSON.stringify([snapshot,qr]);
    if(inFlight.has(key))return inFlight.get(key);
    if(now()-(recent.get(key) ?? -Infinity)<2500)return Promise.resolve();
    const current=()=>context()===snapshot;
    const task=chain.then(async()=>{
      if(!current())return;
      pending(snapshot);
      try {
        const value=await execute(qr,snapshot);
        if(current())success(value,snapshot);
      } catch(error) {if(current())failure(error,snapshot);return;}
      // A failed refresh must never turn a committed entry/exit into an error.
      if(current())try{await refresh();}catch(error){if(current())refreshFailure(error);}
    }).finally(()=>{inFlight.delete(key);recent.set(key,now());if(recent.size>100)recent.delete(recent.keys().next().value);});
    inFlight.set(key,task);chain=task.catch(()=>{});return task;
  };
}
function createFrameLatch(missingLimit=3) {
  let held='',missing=0;
  return {read(code){if(!code){if(++missing>=missingLimit)held='';return false;}missing=0;if(code===held)return false;held=code;return true;},reset(){held='';missing=0;}};
}
module.exports={createScanCoordinator,createFrameLatch};

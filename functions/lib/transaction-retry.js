'use strict';
// Only retry a transaction explicitly aborted by the SDK's contention limit.
// Validation, authorization and uncertain network outcomes are not retried here.
async function retryContention(run,{wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),random=Math.random,attempts=5}={}){
  for(let attempt=0;attempt<attempts;attempt++){
    try{return await run();}
    catch(error){
      const code=String(error.code||error.message||'');
      if(!/^(?:database\/)?(?:maxretry|max[_-]?retries)$/i.test(code)||attempt===attempts-1)throw error;
      await wait(Math.round((60+random()*160)*2**attempt));
    }
  }
}
module.exports={retryContention};

'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {retryContention}=require('../lib/transaction-retry');
test('競合上限で中断されたトランザクションだけ間隔を空けて再試行する',async()=>{
  let calls=0;const waits=[];
  const result=await retryContention(async()=>{if(++calls<3)throw Error('maxretry');return {committed:true};},{wait:async ms=>waits.push(ms),random:()=>0});
  assert.equal(result.committed,true);assert.equal(calls,3);assert.deepEqual(waits,[60,120]);
});
test('競合が続いても試行回数を制限し、権限・検証・不確定な通信エラーは再試行しない',async()=>{
  for(const error of [Object.assign(Error('denied'),{code:'permission-denied'}),Error('validation'),Object.assign(Error('offline'),{code:'unavailable'})]){
    let calls=0;await assert.rejects(retryContention(async()=>{calls++;throw error;},{wait:async()=>{}}),e=>e===error);assert.equal(calls,1);
  }
  let calls=0;await assert.rejects(retryContention(async()=>{calls++;throw Error('maxretry');},{wait:async()=>{},random:()=>0}),/maxretry/);assert.equal(calls,5);
});

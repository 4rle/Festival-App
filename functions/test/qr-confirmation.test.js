'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),D=require('../lib/domain');
const {watchTicket}=require('../../public/src/ticket-watch.cjs');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function clock(){
  let id=0;const jobs=new Map();
  return {jobs,setTimer:(fn,delay)=>{const key=++id;jobs.set(key,{fn,delay});return key;},clearTimer:key=>jobs.delete(key),run:()=>{const [key,job]=jobs.entries().next().value;jobs.delete(key);return job.fn();}};
}
test('旧設定が自己入退場ONでも常に無効になり、呼出し中・入場中も本人の自己操作を拒否する',()=>{
  const raw={...D.defaultOps(),visitorButtons:true,projects:{A:D.normalizeProjectOps({capacity:1})}};
  assert.equal(D.normalizeOps(raw).visitorButtons,false);
  const rt={},t=D.newTicket(rt,'A',raw.projects.A,'guest','digital',1,100,'live','secret');
  D.Q.fillAvailableCallSlots(rt.queues.A,raw.projects.A,101);
  const guest={uid:'guest',kind:'visitor'},staff={uid:'staff',kind:'staff'};
  assert.throws(()=>D.transition(rt,'A',t.id,'enter',raw,guest,102),/係員/);
  D.transition(rt,'A',t.id,'enter',raw,staff,103,{requireCalled:true});
  assert.throws(()=>D.transition(rt,'A',t.id,'exit',raw,guest,104),/係員/);
  assert.equal(D.transition(rt,'A',t.id,'exit',raw,staff,105).ticket.status,'completed');
});
test('本人による未入場の取消と係員による紙券の操作は引き続き可能',()=>{
  const ops={...D.defaultOps(),projects:{A:D.normalizeProjectOps({capacity:2})}},rt={};
  const digital=D.newTicket(rt,'A',ops.projects.A,'guest','digital',1,100,'live','secret');
  assert.equal(D.transition(rt,'A',digital.id,'cancel',ops,{uid:'guest',kind:'visitor'},101).ticket.status,'cancelled');
  const paper=D.newTicket(rt,'A',ops.projects.A,'','paper',1,102,'live','paper');
  D.Q.fillAvailableCallSlots(rt.queues.A,ops.projects.A,102);
  assert.equal(D.transition(rt,'A',paper.id,'enter',ops,{uid:'staff',kind:'staff'},103).ticket.status,'inside');
});
test('QRを開いたまま状態を確認し、成功時は次の読取りを止める',async()=>{
  const c=clock(),values=[];let state='called',reads=0;
  const watch=watchTicket({...c,read:async()=>{reads++;return state;},onValue:value=>{values.push(value);return value!=='inside';}});
  watch.start();await flush();assert.deepEqual(values,['called']);assert.equal([...c.jobs.values()][0].delay,1200);
  state='inside';await c.run();assert.deepEqual(values,['called','inside']);assert.equal(c.jobs.size,0);assert.equal(reads,2);
});
test('閉じたQRの遅い応答から成功表示を出さず、リスナーを一度だけ片付ける',async()=>{
  const c=clock(),values=[];let resolve,cleaned=0;
  const watch=watchTicket({...c,read:()=>new Promise(r=>resolve=r),onValue:v=>values.push(v),onStop:()=>cleaned++});
  watch.start();watch.stop();watch.stop();resolve('inside');await flush();
  assert.equal(cleaned,1);assert.equal(values.length,0);assert.equal(c.jobs.size,0);
});
test('画面非表示中は停止し、復帰しても状態確認のリクエストを重複させない',async()=>{
  const c=clock();let resolve,reads=0,visible=true;
  const values=[];
  const watch=watchTicket({...c,read:()=>{reads++;return new Promise(r=>resolve=r);},onValue:v=>values.push(v),isVisible:()=>visible});
  watch.start();watch.refresh();assert.equal(reads,1);
  visible=false;watch.pause();resolve('inside');await flush();assert.deepEqual(values,[]);assert.equal(c.jobs.size,0);
  visible=true;watch.refresh();assert.equal(reads,2);resolve('called');await flush();assert.deepEqual(values,['called']);watch.stop();
});
test('通信エラーを入場成功と扱わず、待ち時間を増やして再確認する',async()=>{
  const c=clock();let failed=true,errors=0;const values=[];
  const watch=watchTicket({...c,read:async()=>{if(failed)throw Error('offline');return 'inside';},onError:()=>errors++,onValue:v=>{values.push(v);return false;}});
  watch.start();await flush();assert.equal(errors,1);assert.deepEqual(values,[]);assert.equal([...c.jobs.values()][0].delay,2400);
  failed=false;await c.run();assert.deepEqual(values,['inside']);assert.equal(c.jobs.size,0);
});

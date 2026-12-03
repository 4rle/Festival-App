"use strict";
const test = require('node:test'), assert = require('node:assert/strict');
const {visitorSnapshot, readVisitorTimeline} = require('../lib/visitor-timeline');
const {visitorForecast} = require('../../public/src/visitor-forecast.cjs');
const now = Date.UTC(2026,9,29,4), M=60000;
const config={unit:'groups',capacity:2,durationMinutes:10,minEntryIntervalMinutes:1};
const effective={running:true,periodStart:123};
const own={id:'MY-ID',projectId:'A',owner:'guest',kind:'digital',unit:'groups',people:3,status:'waiting',issuedAtMs:now-100,queueOrder:40,qrSecret:'own-private-secret'};
const make=(id,status,order,extra={})=>({id,projectId:'A',owner:'other-private-owner',qrSecret:'other-private-qr',people:8,issuedAtMs:now-100000,status,queueOrder:order,...extra});
function queue(){return {periodStart:123,lastEntryAtMs:now-2*M,tickets:{
  in:make('PRIVATE-IN','inside',100,{enteredAtMs:now-5*M}),
  call:make('PRIVATE-CALL','called',90,{calledAtMs:now-M}),
  first:make('PRIVATE-FIRST','waiting',10),
  held:make('PRIVATE-HELD','held',20),
  own:{...own},later:make('PRIVATE-LATER','waiting',50),
  old:make('PRIVATE-OLD','completed',0),
}};}
test('本人までの列だけ匿名化し、ID・所有者・QR・他人の発券時刻を返さない',()=>{
  const q=queue(),before=JSON.stringify(q),data=visitorSnapshot(q,own,config,now,effective);
  assert.deepEqual(data.ahead.map(t=>t.status),['inside','called','waiting']);
  assert.equal(data.ticket.id,'MY-ID');
  assert.equal(JSON.stringify(q),before);
  const json=JSON.stringify(data);
  for(const secret of ['PRIVATE-','private-owner','private-qr','own-private-secret','predictedEntryAtMs','queueOrder'])assert(!json.includes(secret),secret);
  assert(data.ahead.every(t=>!('id'in t)&&!('issuedAtMs'in t)&&!('people'in t)));
});
test('客側で定員・残り滞在・呼出し予約・最小入場間隔から時刻を計算する',()=>{
  const data=visitorSnapshot(queue(),own,config,now,effective),forecast=visitorForecast(data);
  // 先頭は5分後、本人は予約済みの枠が空く10分後。
  assert.equal(forecast.self.entryAt,now+10*M);
  assert.equal(forecast.self.exitAt,now+20*M);
  assert.equal(forecast.waitingAhead,1);
  assert.equal(forecast.servingAhead,2);
  assert(forecast.rows.filter(t=>!t.own).every(t=>t.id===null));
  assert.equal(forecast.self.id,'MY-ID');
});
test('人数方式と過剰収容では早い退場で新しい枠を作らない',()=>{
  const me={...own,unit:'people'},q={tickets:{own:me,
    a:make('A','inside',1,{enteredAtMs:now-3*M}),b:make('B','inside',2,{enteredAtMs:now-5*M})}};
  const result=visitorForecast(visitorSnapshot(q,me,{...config,unit:'people',capacity:1},now,effective));
  assert.equal(result.self.entryAt,now+7*M);
});
test('保留・前期間の残券・取消・退場済みには未来の予想を作らない',()=>{
  for(const status of ['held','completed','cancelled']){
    const me={...own,status},q={...queue(),tickets:{own:me}};
    const result=visitorForecast(visitorSnapshot(q,me,config,now,effective));
    assert.equal(result.self.entryAt,null);assert.equal(result.self.exitAt,null);
  }
  const snapshot=visitorSnapshot({...queue(),periodStart:100},own,config,now,effective);
  assert.equal(snapshot.carry,true);assert.deepEqual(snapshot.ahead,[]);
  assert.equal(visitorForecast(snapshot).self.entryAt,null);
});
test('入場済みは実際の入場時刻を使い、予定超過でも退場したことにはしない',()=>{
  const me={...own,status:'inside',enteredAtMs:now-20*M},data=visitorSnapshot({tickets:{own:me}},me,config,now,effective);
  const forecast=visitorForecast(data);
  assert.equal(forecast.self.entryAt,now-20*M);assert.equal(forecast.overdue,true);
  assert.equal(data.ticket.status,'inside');
});
test('匿名の内部キーが実際の整理券番号に衝突しない',()=>{
  const me={...own,id:'anonymous-0'},q={tickets:{first:make('BEFORE','waiting',1),own:me}};
  const forecast=visitorForecast(visitorSnapshot(q,me,{...config,capacity:1},now,effective));
  assert.equal(forecast.self.entryAt,now+10*M);
});
test('他人・別企画の券は列を読む前に拒否し、停止中はデータを読まない',async()=>{
  for(const ticket of [{...own,owner:'other'},{...own,projectId:'B'}]){
    const reads=[];
    await assert.rejects(readVisitorTimeline({get:async p=>{reads.push(p);return ticket;},path:'env',projectId:'A',ticketId:own.id,uid:'guest',config,effective}),/自分/);
    assert.deepEqual(reads,['env/runtime/queues/A/tickets/MY-ID']);
  }
  let reads=0;
  const result=await readVisitorTimeline({get:async()=>{reads++;},path:'env',projectId:'A',ticketId:own.id,uid:'guest',config,effective:{running:false}});
  assert.equal(reads,0);assert.equal(result.ticket,null);
});
test('取得中の退場を履歴へ追跡し、履歴の自己所有も再確認する',async()=>{
  const completed={...own,status:'completed',completedAtMs:now},reads=[];
  const result=await readVisitorTimeline({get:async p=>{reads.push(p);return p.endsWith('/tickets/MY-ID')?own:p.endsWith('/queues/A')?{}:completed;},path:'env',projectId:'A',ticketId:own.id,uid:'guest',config,effective,now:()=>now});
  assert.equal(result.ticket.status,'completed');assert.deepEqual(result.ahead,[]);
  assert(reads.includes('env/history/MY-ID'));
  await assert.rejects(readVisitorTimeline({get:async p=>p.endsWith('/tickets/MY-ID')?own:p.endsWith('/queues/A')?{}:{...completed,owner:'other'},path:'env',projectId:'A',ticketId:own.id,uid:'guest',config,effective}),/自分/);
});

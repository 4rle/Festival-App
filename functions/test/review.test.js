const test=require('node:test'),assert=require('node:assert/strict');
const {firstDay,resolveTicket,receptionLabel}=require('../../public/src/review.cjs');
test('today, next day, final day and explicit selection',()=>{
 const days=['2026-12-04','2026-12-05'];
 for(const [date,want] of [['03',0],['05',1],['06',1]])assert.equal(firstDay(days,null,'2026-12-'+date),days[want]);
 assert.equal(firstDay(days,days[0],days[1]),days[0]);
});
test('paper ID preserves canonical spelling, underscores, hyphens and test namespace',()=>{
 const ids=['art','QR_DEMO','A','X-A'];
 for(const [value,test,want] of [['ART-0001',false,'art-0001'],['ｑｒ＿ＤＥＭＯ-０００１',false,'QR_DEMO-0001'],['test-x-a-0001',true,'TEST-X-A-0001']])
   assert.equal(resolveTicket(value,ids,test).number,want);
 assert.ok(resolveTicket('Art-0001',['art','ART'],false).ambiguous);
});
test('reception messages distinguish closed and paper-only while preserving existing tickets',()=>{
 const op={},data={effective:{running:true},settings:{projects:{A:op}},status:{A:{}}};
 assert.equal(receptionLabel(data,'A'),'新規受付停止');
 op.paperOpen=true;assert.equal(receptionLabel(data,'A'),'紙券のみ');
 op.digitalOpen=true;assert.equal(receptionLabel(data,'A'),'');
 data.status.A.carry=true;assert.equal(receptionLabel(data,'A'),'受付調整中');
});

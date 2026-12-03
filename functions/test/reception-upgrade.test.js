'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const D=require('../lib/domain');
const {parseCSV,importPins}=require('../../public/src/map-import.cjs');
const content=()=>({projects:{A:{name:'お化け屋敷'}},map:{floors:[{id:'floor-1',name:'1F',width:6352,height:4492}],pins:[]}});
const q=()=>({tickets:{one:{id:'one',status:'called',queueOrder:10},two:{id:'two',status:'waiting',queueOrder:20},three:{id:'three',status:'waiting',queueOrder:30}}});
test('手動呼び出しは枠を増やさず対象を入れ替え、元の呼び出しを待機に戻す',()=>{
  const queue=q();const result=D.callSelected(queue,{capacity:1},['three'],100);
  assert.deepEqual(result.calledIds,['three']);assert.deepEqual(result.displacedIds,['one']);
  assert.equal(queue.tickets.one.status,'waiting');
  assert.equal(D.Q.availableCallSlots(queue,{capacity:1}),0);
});
test('手動呼び出しは入場中の枠を使わず、過剰選択や無効な券では状態を変えない',()=>{
  const queue=q();queue.tickets.inside={id:'inside',status:'inside'};
  const before=JSON.stringify(queue);
  assert.throws(()=>D.callSelected(queue,{capacity:2},['two','three'],100),/1枠/);
  assert.throws(()=>D.callSelected(queue,{capacity:2},['inside'],100),/未入場/);
  assert.equal(JSON.stringify(queue),before);
});
test('手動呼び出しで他の予約をできるだけ残し、空き枠は先頭から自動補充する',()=>{
  const queue=q();
  const result=D.callSelected(queue,{capacity:2},['three'],100);
  assert.deepEqual(result.calledIds,['one','three']);
  D.transition({queues:{A:queue}},'A','one','enter',{...D.defaultOps(),projects:{A:{capacity:2}}},{kind:'staff'},101,{requireCalled:true});
  assert.equal(D.Q.fillAvailableCallSlots(queue,{capacity:2},101).length,0);
  D.transition({queues:{A:queue}},'A','one','exit',{...D.defaultOps(),projects:{A:{capacity:2}}},{kind:'staff'},102);
  assert.deepEqual(D.Q.fillAvailableCallSlots(queue,{capacity:2},102),['two']);
});
test('QRと通常入場は例外権限がONでも未呼び出しを拒否する',()=>{
  const ops={...D.defaultOps(),projects:{A:D.normalizeProjectOps({capacity:1})}},rt={};
  const ticket=D.newTicket(rt,'A',ops.projects.A,'','digital',1,100,'live','secret');
  for(const status of ['waiting','held']){
    ticket.status=status;
    assert.throws(()=>D.transition(rt,'A',ticket.id,'enter',ops,{kind:'staff'},101,{requireCalled:true}),/まだ呼び出し中ではありません/);
  }
  ticket.status='waiting';D.Q.fillAvailableCallSlots(rt.queues.A,ops.projects.A,102);
  assert.equal(D.transition(rt,'A',ticket.id,'enter',ops,{kind:'staff'},103,{requireCalled:true}).ticket.status,'inside');
});
test('CSVのBOM・引用符内改行・カンマ・二重引用符を維持する',()=>{
  const rows=parseCSV('\uFEFFid,title,floor,lat,lng,description\r\nA,"お化け,屋敷",１Ｆ,"2,246","3,176","説明\n""注意"""\r\n');
  const result=importPins(rows,content());
  assert.deepEqual(result.errors,[]);assert.equal(result.pins[0].x,.5);assert.equal(result.pins[0].y,.5);
  assert.equal(result.pins[0].name,'お化け,屋敷');assert.equal(result.pins[0].description,'説明\n"注意"');
});
test('左下原点の旧座標と左上原点のピクセル・相対座標を変換する',()=>{
  const c=content();
  assert.equal(importPins([['id','floor','lat','lng'],['pin','1F',0,6352]],c).pins[0].y,1);
  assert.deepEqual(importPins([['id','floorId','x','y'],['pin','floor-1',.25,.75]],c,'normalized').pins.map(p=>[p.x,p.y]),[[.25,.75]]);
  assert.deepEqual(importPins([['id','x','y'],['pin',3176,1123]],c,'pixels').pins.map(p=>[p.x,p.y]),[[.5,.25]]);
});
test('旧データの階番号は本館1Fに対応し、複数棟で曖昧ならフロアIDを要求する',()=>{
  const c=content();c.map.floors[0].name='本館 1F';
  const rows=[['id','floor','lat','lng'],['p','１',0,0]];
  assert.equal(importPins(rows,c).pins[0].floorId,'floor-1');
  c.map.floors.push({id:'annex-1',name:'別館 1F',width:1200,height:800});
  assert.match(importPins(rows,c).errors[0],/階が見つからないか複数/);
});
test('取り込みは重複ID・不正座標・存在しない階や企画・危険URLを行番号で報告する',()=>{
  const rows=[['id','floor','lat','lng','projectId','img1'],['pin','1F',0,0,'A',''],['pin','1F',0,0,'A',''],['other','2F',0,0,'A',''],['bad','1F','',0,'A',''],['outside','1F',6000,0,'A',''],['project','1F',0,0,'missing',''],['url','1F',0,0,'A','javascript:alert(1)']];
  const parsed=importPins(rows,content());assert.equal(parsed.errors.length,6);assert.equal(parsed.pins.length,1);
  assert.match(parsed.errors[0],/^3行目/);
});
test('案内の保存で整理券デザインと地図の説明・写真を保持し不正な画像を拒否する',()=>{
  const c=content();c.projects.A.ticketDesign={color:'#7446a7',template:'wash',artwork:'data:image/png;base64,aA=='};
  c.map.pins=[{id:'p',floorId:'floor-1',projectId:'A',x:.5,y:.25,description:'詳細',organizer:'実行委員',genre:'体験',color:'#7446a7',images:['https://example.test/photo.png']}];
  const normalized=D.normalizeContent(c);
  assert.deepEqual(normalized.projects.A.ticketDesign,c.projects.A.ticketDesign);
  assert.equal(normalized.map.pins[0].description,'詳細');assert.deepEqual(normalized.map.pins[0].images,c.map.pins[0].images);
  c.projects.A.ticketDesign.artwork='data:image/svg+xml,<svg onload="alert(1)">';assert.throws(()=>D.normalizeContent(c));
});

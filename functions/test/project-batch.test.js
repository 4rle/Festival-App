const test=require('node:test'), assert=require('node:assert/strict');
const D=require('../lib/domain'), M=require('../lib/management');
const lib=import('../../public/src/project-batch.mjs');
const projects={P10:{name:'展示',category:'展示',queueEnabled:false},P2:{name:'ゲーム',category:'体験',queueEnabled:true}};
const ops={...D.defaultOps(),projects:{P2:D.normalizeProjectOps({capacity:7})},projectTags:{P2:['午前']}};
test('分類・タグ・検索と自然なID順を組み合わせる',async()=>{
  const {rows}=await lib;
  assert.deepEqual(rows(projects,ops,{sort:'id'}).map(r=>r.id),['P2','P10']);
  assert.deepEqual(rows(projects,ops,{sort:'id',reverse:true}).map(r=>r.id),['P10','P2']);
  assert.deepEqual(rows(projects,ops,{category:'体験',tag:'午前',search:'Ｐ２ ゲーム'}).map(r=>r.id),['P2']);
  assert.deepEqual(rows(projects,ops,{state:'unset'}).map(r=>r.id),['P10']);
});
test('複数編集は指定項目だけ変更し、元の設定を保持する',async()=>{
  const {planBatch}=await lib;
  const r=planBatch(['P10','P2'],projects,ops,{}, {firstOrder:'0',addTags:'確認、確認',acceptPaper:'off',queueEnabled:'on'},[]);
  assert.equal(r.updated.P2.order,1);assert.equal(r.ops.projects.P2.capacity,7);
  assert.equal(r.ops.projects.P10.receptionEnabled,false);
  assert.equal(r.ops.projects.P2.acceptPaper,false);assert.equal(ops.projects.P2.acceptPaper,true);
  assert.deepEqual(r.ops.projectTags.P2,['午前','確認']);
  assert.deepEqual(ops.projectTags.P2,['午前']);
  const f={control:{version:1,meta:{publication:'published'},ops},draft:{version:1,content:{projects}},envs:{live:{runtime:{}}}};
  M.applyChanges(f,{version:1,controlVersion:1,ops:r.ops,content:{projects:r.updated},requestId:'batch',confirmed:true},'manager',Date.now());
  assert.deepEqual(f.control.ops.projectTags.P2,['午前','確認']);
  assert.equal(f.published.content.projects.P2.order,1);
  assert.equal(f.published.content.projects.P2.projectTags,undefined);
});
test('空変更・単位固定・入力範囲・タグの矛盾を拒否',async()=>{
  const {planBatch}=await lib;
  for(const d of [{},{unit:'people'},{capacity:'0'},{addTags:'同じ',removeTags:'同じ'},{periodMode:'replace'}])
    assert.throws(()=>planBatch(['P2'],projects,ops,{P2:{unitLocked:'groups'}},d,[]));
  assert.throws(()=>D.normalizeOps({...ops,projectTags:{P2:['あ'.repeat(31)]}}));
});
test('受付時間の置換と全体設定への復帰、タグ解除、ゼロ分指定',async()=>{
  const {planBatch}=await lib;
  const times=[{start:'2026-01-01T01:00:00Z',end:'2026-01-01T02:00:00Z'}];
  const r=planBatch(['P2'],projects,ops,{}, {periodMode:'replace',removeTags:'午前',manualWaitMinutes:'0'},times);
  assert.deepEqual(r.ops.projects.P2.receptionPeriods,times);
  assert.equal(r.ops.projectTags.P2,undefined);
  assert.equal(r.ops.projects.P2.manualWaitMinutes,0);
  const next=planBatch(['P2'],projects,r.ops,{}, {periodMode:'inherit'},[]);
  assert.deepEqual(next.ops.projects.P2.receptionPeriods,[]);
});

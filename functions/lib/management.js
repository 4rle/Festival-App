"use strict";
const D = require('./domain');

function activeTests(control, now) {
  return Object.entries(control.tests || {}).filter(([,t]) =>
    !t.ended && t.startedAt <= now && t.expiresAt > now &&
    (!t.idleMinutes || now <= t.lastActivity + t.idleMinutes * 60000)
  ).sort((a,b) => b[1].startedAt - a[1].startedAt);
}
function draftOf(festival, env) {
  if (env === 'live') return festival.draft || {version:0,content:D.blankContent()};
  return festival.envs?.[env]?.draft || festival.envs?.[env]?.content || {version:0,content:D.blankContent()};
}
function validFallback(hash, value) {return value && D.hash(value) === hash ? value : null;}
function receptionCredential(control, env, pid, {candidate, existing, fallback, rotate=false, confirmed=false, now}) {
  if (rotate && !confirmed) D.fail('再発行の確認が必要です','failed-precondition');
  const hash = control.receptionSecrets?.[env]?.[pid];
  let secret = validFallback(hash,control.receptionPlain?.[env]?.[pid]) || validFallback(hash,fallback);
  if (!rotate && hash && !secret) {
    if (!existing) return {needsExisting:true,changed:false};
    if (!validFallback(hash,existing)) D.fail('掲示済みの受付QRと一致しません。QRは変更していません');
    secret = existing;
  }
  if (rotate || !hash) secret = candidate;
  const changed = control.receptionPlain?.[env]?.[pid] !== secret || hash !== D.hash(secret);
  if (changed) {
    control.receptionSecrets ??= {}; control.receptionSecrets[env] ??= {};
    control.receptionPlain ??= {}; control.receptionPlain[env] ??= {};
    control.receptionSecrets[env][pid] = D.hash(secret);
    control.receptionPlain[env][pid] = secret;
  }
  return {secret,changed,created:!hash,rotated:rotate,createdAt:now};
}
function staffCredential(control, env, pid, {candidate, candidateVersion, existing, fallback, rotate=false, confirmed=false, now}) {
  if (rotate && !confirmed) D.fail('再発行の確認が必要です','failed-precondition');
  const previous = control.staffCodes?.[env]?.[pid];
  let code = validFallback(previous?.hash,previous?.code) || validFallback(previous?.hash,fallback);
  if (!rotate && previous && !code) {
    if (!existing) return {needsExisting:true,changed:false};
    if (!validFallback(previous.hash,existing)) D.fail('登録済みの係員パスワードと一致しません。パスワードは変更していません');
    code = existing;
  }
  if (rotate || !previous) code = candidate;
  const changed = previous?.code !== code || previous?.hash !== D.hash(code);
  if (changed) {
    control.staffCodes ??= {}; control.staffCodes[env] ??= {};
    control.staffCodes[env][pid] = {
      hash:D.hash(code),code,
      version:rotate || !previous ? candidateVersion : previous.version,
      createdAt:rotate || !previous ? now : previous.createdAt,
    };
  }
  return {code,changed,created:!previous,rotated:rotate};
}
function accessOf(control, env, saved={}) {
  const codes={},receptionSecrets={};
  for (const pid of Object.keys(control.tests?.[env]?.ops?.projects || {})) {
    const staff = control.staffCodes?.[env]?.[pid];
    const code=validFallback(staff?.hash,staff?.code) || validFallback(staff?.hash,saved.codes?.[pid]);
    const hash=control.receptionSecrets?.[env]?.[pid];
    const secret=validFallback(hash,control.receptionPlain?.[env]?.[pid]) || validFallback(hash,saved.receptionSecrets?.[pid]);
    if(code)codes[pid]=code;
    if(secret)receptionSecrets[pid]=secret;
  }
  return {invite:saved.invite || '',codes,receptionSecrets};
}
function promotionOps(liveOps,testOps,content) {
  const ops=D.clone(liveOps);
  for(const [pid,p]of Object.entries(content.projects || {}))if(p.queueEnabled && !ops.projects[pid]) {
    if(!testOps.projects?.[pid])D.fail(`${p.name}の受付条件がありません`);
    ops.projects[pid]={...D.clone(testOps.projects[pid]),receptionEnabled:false,receptionPeriods:[]};
  }
  return ops;
}
function applyChanges(festival, d, uid, now) {
  const c=festival.control, env=d.env || 'live';
  if (!c) D.fail('文化祭が見つかりません','not-found');
  if (d.confirmed !== true) D.fail('変更内容を確認してから反映してください','failed-precondition');
  const requestKey=D.hash(uid+':'+D.id(d.requestId,'操作ID'));
  const payloadHash=D.hash(JSON.stringify({env,content:d.content,ops:d.ops,meta:d.meta,resume:d.resume===true}));
  const previous=festival.managementRequests?.[requestKey];
  if(previous) {
    if(previous.hash!==payloadHash)D.fail('同じ操作IDで異なる内容は反映できません','already-exists');
    return {...previous.result,reused:true};
  }
  if(d.controlVersion!==c.version)D.fail('設定が更新されています。再読込みして変更を確認してください','aborted');
  if(env!=='live' && !activeTests(c,now).some(([id])=>id===env))D.fail('このテストは終了しています','failed-precondition');
  const current=draftOf(festival,env);
  if(d.version!==(current.version || 0))D.fail('案内が更新されています。再読込みして変更を確認してください','aborted');
  const content=D.normalizeContent(d.content);
  if(Buffer.byteLength(JSON.stringify(content))>5*1024*1024)D.fail('案内は5MiB以内です');
  const ops=D.normalizeOps(d.ops || (env==='live'?c.ops:c.tests[env].ops));
  for (const id of Object.keys(ops.projectTags || {})) {
    if (!Object.hasOwn(content.projects,id)) delete ops.projectTags[id];
  }
  const queues=festival.envs?.[env]?.runtime?.queues || {};
  for(const [pid,q]of Object.entries(queues)) {
    if(q.unitLocked && ops.projects[pid]?.unit!==q.unitLocked)D.fail(`${pid}は発行済みのため受付方式を変更・削除できません`);
    if(D.Q.ticketsOf(q).some(t=>D.Q.ACTIVE_STATUSES.has(t.status)) && !content.projects[pid])D.fail('有効な整理券が残る企画は削除できません');
  }
  for(const [pid,p]of Object.entries(content.projects))if(p.queueEnabled&&!ops.projects[pid])D.fail(`${p.name}の受付方式・定員も設定してください`);
  let meta;
  if(d.meta) {
    const name=D.text(d.meta.name,100);
    if(!name)D.fail('文化祭名を入力してください');
    const dates=D.list(d.meta.dates);
    if(dates.some(x=>!/^\d{4}-\d{2}-\d{2}$/.test(x)))D.fail('開催日を確認してください');
    meta={name,dates};
  }
  const activeDoc=env==='live'?festival.published:festival.envs?.[env]?.content;
  const version=Math.max(current.version || 0,activeDoc?.version || 0)+1;
  const doc={version,content,updatedAt:now,updatedBy:uid};
  if(env==='live') {
    festival.draft=doc;
    festival.published={...doc,publishedAt:now,sourceVersion:version};
    c.ops=ops;
    if(meta)Object.assign(c.meta,meta);
    // Editing a paused/ended festival does not silently restart its operation.
    if(c.meta.publication==='draft' || d.resume===true)c.meta.publication='published';
    c.meta.publishedOnce=true;
  } else {
    festival.envs ??= {}; festival.envs[env] ??= {};
    festival.envs[env].draft=doc;
    festival.envs[env].content={...doc,sourceVersion:version};
    c.tests[env].ops=ops;
    if(meta)c.tests[env].meta=meta;
  }
  c.version=(c.version || 0)+1;c.updatedAt=now;c.updatedBy=uid;
  const result={version,controlVersion:c.version,env,reused:false};
  festival.managementRequests ??= {};
  festival.managementRequests[requestKey]={hash:payloadHash,at:now,result};
  const recent=Object.entries(festival.managementRequests).sort((a,b)=>b[1].at-a[1].at);
  for(const [key]of recent.slice(100))delete festival.managementRequests[key];
  return result;
}
module.exports={activeTests,draftOf,receptionCredential,staffCredential,accessOf,promotionOps,applyChanges};

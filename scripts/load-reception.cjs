'use strict';
// Local demo emulators only. Never sends load through the phone tunnel or to Firebase production.
process.env.FUNCTIONS_EMULATOR='true';
process.env.FIREBASE_DATABASE_EMULATOR_HOST='127.0.0.1:9000';
process.env.FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099';
process.env.FIREBASE_CONFIG=JSON.stringify({projectId:'demo-nisui-local',databaseURL:'https://demo-nisui-local.firebaseio.com'});
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {createRequire}=require('node:module'),{randomUUID}=require('node:crypto');
const appRoot=path.resolve(__dirname,'..'),req=createRequire(path.join(appRoot,'functions/package.json'));
const run=require('../functions/index.js').festivalApi.run,D=require('../functions/lib/domain');
const db=req('firebase-admin/database').getDatabase(),authAdmin=req('firebase-admin/auth').getAuth();
const local=require('./local-api.cjs');
const args=Object.fromEntries(process.argv.slice(2).map(a=>a.replace(/^--/,'').split('=')));
const levels=(args.users||'10,50,100').split(',').map(Number);
assert.ok(levels.every(n=>Number.isInteger(n)&&n>=2&&n<=300),'users must be 2..300');
const output=path.resolve(args.output||'load-results.json');
const stamp=Date.now().toString(36),fixtureUid='load_'+stamp,schoolId='load-'+stamp;
const owner={uid:fixtureUid,token:{email:'testOwner@example.com',email_verified:true,firebase:{sign_in_provider:'password'}}};
let festivalId;const users=[];
const report={version:'4.5.0',startedAt:new Date().toISOString(),scope:'local HTTP callable API; virtual users, not open browser/WebSocket connections',host:{node:process.version,cpu:os.cpus()[0]?.model,cores:os.cpus().length,memoryGB:Math.round(os.totalmem()/1024**3)},stages:[]};
const manage=(action,data={})=>run({auth:owner,data:{action,...(festivalId?{festivalId}:{}),...data}});
async function parallel(items,limit,fn){let index=0;const result=new Array(items.length);await Promise.all(Array.from({length:Math.min(items.length,limit)},async()=>{while(index<items.length){const i=index++;result[i]=await fn(items[i],i);}}));return result;}
const percentile=(values,p)=>values.length?[...values].sort((a,b)=>a-b)[Math.min(values.length-1,Math.ceil(values.length*p)-1)]:0;
async function phase(stage,name,tasks){
  const begin=performance.now(),times=[],errors=[],attemptErrors=[];
  const results=await Promise.all(tasks.map(async(fn,index)=>{
    const start=performance.now();
    for(let attempt=0;attempt<3;attempt++){
      try{const value=await fn();times.push(performance.now()-start);return value;}
      catch(error){
        attemptErrors.push({index,attempt:attempt+1,code:error.code||'error',message:error.message});
        if(attempt<2&&['ABORTED','UNAVAILABLE','INTERNAL'].includes(error.code)){await new Promise(r=>setTimeout(r,100*(attempt+1)));continue;}
        errors.push({index,code:error.code||'error',message:error.message});return null;
      }
    }
  }));
  const entry={name,requests:tasks.length,elapsedMs:Math.round(performance.now()-begin),p50Ms:Math.round(percentile(times,.5)),p95Ms:Math.round(percentile(times,.95)),maxMs:Math.round(Math.max(0,...times)),retryCount:attemptErrors.length-errors.length,firstAttemptFailures:attemptErrors.filter(e=>e.attempt===1).length,errors};
  stage.phases.push(entry);console.log(JSON.stringify({users:stage.users,...entry}));
  assert.equal(errors.length,0,name+' failed');return results;
}
async function main(){
  const config=JSON.parse(fs.readFileSync(path.join(appRoot,'.firebaserc'),'utf8'));
  assert.equal(config.projects.default,'demo-nisui-local');
  const hub=await (await fetch('http://127.0.0.1:4400/emulators')).json();
  for(const name of ['auth','database','functions'])assert.ok(hub[name],name+' emulator required');
  await manage('createSchool',{slug:schoolId,name:'同時受付検証用'});
  festivalId=(await manage('createFestival',{schoolId,year:'2026',name:'同時受付検証用'})).id;
  const monitor=await manage('monitor');
  const content=D.blankContent();content.projects.A={name:'同時受付A',visible:true,queueEnabled:true};
  await manage('saveDraft',{content,version:monitor.draft.version});
  const ops=D.defaultOps();ops.receptionEnabled=true;ops.projects.A=D.normalizeProjectOps({capacity:5});
  await manage('saveOps',{ops,version:monitor.version,reason:'独立したローカル負荷検証'});
  for(const count of levels){
    const quick=await manage('quickTest');const env=quick.env;
    const stage={users:count,phases:[],assertions:[]};report.stages.push(stage);
    console.log('SETUP '+count+' virtual users');
    const accounts=await parallel(Array.from({length:count+2}),10,async()=>{const user=await local.anonymous();users.push(user.localId);return user;});
    await parallel(accounts,20,u=>local.api(u.idToken,'joinTest',{festivalId,env,invite:quick.invite}));
    const guests=accounts.slice(0,count),staff=accounts.slice(count);
    for(const u of staff)await local.api(u.idToken,'staffLogin',{festivalId,env,projectId:'A',code:quick.codes.A});
    const payloads=guests.map(()=>({festivalId,env,projectId:'A',people:1,receptionSecret:quick.receptionSecrets.A,requestId:randomUUID()}));
    const tickets=(await phase(stage,'simultaneous-issue',guests.map((u,i)=>()=>local.api(u.idToken,'issueDigital',payloads[i])))).map(r=>r.ticket);
    assert.equal(new Set(tickets.map(t=>t.id)).size,count);
    const queuePath=`v4/festivals/${festivalId}/envs/${env}/runtime/queues/A`;
    const readQueue=async()=> (await db.ref(queuePath).get()).val();
    let queue=await readQueue();
    assert.equal(D.Q.ticketsOf(queue).length,count);assert.equal(D.Q.countStatuses(queue).called,Math.min(count,5));
    stage.assertions.push('No duplicate ticket numbers; reservations stay within 5 slots');
    const index=tickets.findIndex(t=>queue.tickets[t.id].status==='called'),first=tickets[index],firstUser=guests[index];
    const qr='FEST1:'+Buffer.from(JSON.stringify({f:festivalId,e:env,p:'A',t:first.id,s:first.qrSecret})).toString('base64url');
    const desk=(i,action,data={})=>local.api(staff[i%staff.length].idToken,action,{festivalId,env,projectId:'A',...data});
    const duplicate=await phase(stage,'same-qr-two-desks',Array.from({length:20},(_,i)=>()=>desk(i,'scan',{qr,direction:'enter',requestId:randomUUID()})));
    assert.equal(duplicate.filter(r=>r.changed).length,1);
    queue=await readQueue();assert.equal(D.Q.countStatuses(queue).inside,1);assert.equal(queue.tickets[first.id].entries.length,1);
    const notificationStart=performance.now();
    assert.equal((await local.api(firstUser.idToken,'ticketStatus',{festivalId,env,projectId:'A',ticketId:first.id})).ticket.status,'inside');
    stage.confirmationReadMs=Math.round(performance.now()-notificationStart);
    for(const operation of ['enter','exit'])await assert.rejects(local.api(firstUser.idToken,'ownAction',{festivalId,env,projectId:'A',ticketId:first.id,operation,requestId:randomUUID()}),/係員/);
    const activeCalled=D.Q.ticketsOf(queue).filter(t=>t.status==='called');
    await phase(stage,'different-tickets-two-desks',activeCalled.map((t,i)=>()=>desk(i,'ticketAction',{ticketId:t.id,operation:'enter',requestId:randomUUID()})));
    queue=await readQueue();assert.equal(D.Q.countStatuses(queue).inside,Math.min(count,5));
    const inside=D.Q.ticketsOf(queue).filter(t=>t.status==='inside');
    await phase(stage,'simultaneous-exit',inside.map((t,i)=>()=>desk(i,'ticketAction',{ticketId:t.id,operation:'exit',requestId:randomUUID()})));
    queue=await readQueue();assert.equal(D.Q.countStatuses(queue).inside,0);assert.equal(D.Q.countStatuses(queue).called,Math.min(5,count-inside.length));
    const statusTasks=guests.map((u,i)=>()=>local.api(u.idToken,'ticketStatus',{festivalId,env,projectId:'A',ticketId:tickets[i].id}));
    await phase(stage,'ticket-status-read',statusTasks);
    await phase(stage,'visitor-public-read',guests.map(u=>()=>local.api(u.idToken,'public',{festivalId,env})));
    const repeated=await phase(stage,'same-issue-request-retry',Array.from({length:10},()=>()=>local.api(firstUser.idToken,'issueDigital',payloads[index])));
    assert.ok(repeated.every(r=>r.ticket.id===first.id));
    const history=(await db.ref(`v4/festivals/${festivalId}/envs/${env}/history`).get()).val()||{};
    queue=await readQueue();assert.equal(Object.keys(history).length+D.Q.ticketsOf(queue).length,count);assert.equal(queue.nextTicketNumber,count);
    const status=(await desk(0,'queue')).status;assert.equal(status.inside,0);assert.equal(status.overCapacityBy,0);
    stage.assertions.push('20 concurrent scans enter once','Staff-only admission; self entry/exit rejected','Concurrent exits refill calls without overcapacity','Archived and active tickets total matches issuance','Repeated request IDs do not issue additional tickets');
    stage.passed=true;await manage('endTest',{env});console.log('STAGE_PASS '+count);
  }
  report.passed=true;
}
main().catch(error=>{report.passed=false;report.failure=error.message;console.error(error);process.exitCode=1;}).finally(async()=>{
  try{
    if(festivalId){const changes={};for(const prefix of ['festivals','catalog','activity'])changes[`v4/${prefix}/${festivalId}`]=null;changes[`v4/userFestivals/${fixtureUid}/${festivalId}`]=null;changes[`v4/schools/${schoolId}`]=null;changes[`v4/routes/${schoolId}`]=null;await db.ref().update(changes);}
    await parallel(users,10,uid=>authAdmin.deleteUser(uid));report.fixturesRemoved=true;
  }catch(error){report.cleanupError=error.message;process.exitCode=1;}
  report.finishedAt=new Date().toISOString();fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(report,null,2));console.log('REPORT '+output);
  await req('firebase-admin/app').deleteApp(req('firebase-admin/app').getApp());
});

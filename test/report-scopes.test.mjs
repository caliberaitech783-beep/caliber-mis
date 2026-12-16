// Stage 2 of "every report ready at 4 a.m." (owner, 3 Dec 2026): OT & Multiple Duties, the attendance register, Attendance
// Shift-wise and the HR feed are built for the login's own sites, so the 4 a.m. run warms them for every site list in use.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createReportScopes,scopeId,warmTasks,runWarm,SCOPES_KEY} from '../server/services/report-scopes.mjs';

const HOUR=3600000,DAY=24*HOUR;
const quiet={error(){},warn(){},info(){},log(){}};
// app_settings as the SQL of report-scopes.mjs uses it: a note merges one scope into the object, a prune drops old ones.
function fakeSettings(){
 const db={value:null,queries:[]};
 db.pool={query:async(sql,params=[])=>{
  db.queries.push(sql);
  if(/CREATE TABLE IF NOT EXISTS app_settings/.test(sql))return {rows:[]};
  if(/INSERT INTO app_settings/.test(sql)){assert.equal(params[0],SCOPES_KEY);db.value={...db.value,[params[1]]:JSON.parse(params[2])};return {rows:[]};}
  if(/SELECT setting_value FROM app_settings/.test(sql))return {rows:db.value?[{setting_value:structuredClone(db.value)}]:[]};
  if(/UPDATE app_settings SET setting_value/.test(sql)){const before=Date.parse(params[1]);db.value=Object.fromEntries(Object.entries(db.value||{}).filter(([,e])=>Date.parse(e.seenAt)>=before));return {rows:[],rowCount:1};}
  throw new Error('Unexpected SQL: '+sql);
 }};
 return db;
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('a scope is noted at most once an hour per server; every site and each site list are scopes of their own',async()=>{
 const db=fakeSettings();let now=Date.parse('2026-12-20T05:00:00Z');
 const scopes=createReportScopes({pool:db.pool,now:()=>now,log:quiet});
 assert.equal(scopes.note(['sasti ob']),true);assert.equal(scopes.note(null),true);
 assert.equal(scopes.note(['sasti ob']),false,'the same scope within the hour is not written again');
 assert.equal(scopes.note(['gauri pauni','sasti ob']),true);
 await settle();await settle();
 assert.deepEqual(Object.keys(db.value).sort(),[scopeId(['gauri pauni','sasti ob']),scopeId(['sasti ob']),'*'].sort());
 assert.deepEqual(db.value[scopeId(['sasti ob'])],{sites:['sasti ob'],seenAt:'2026-12-20T05:00:00.000Z'});
 now+=HOUR;assert.equal(scopes.note(['sasti ob']),true,'an hour later it is written again');
 await settle();await settle();
 assert.equal(db.value[scopeId(['sasti ob'])].seenAt,'2026-12-20T06:00:00.000Z');
 assert.equal(scopes.note('every site'),false,'only a list of names or null is a scope');
});

test('a note that cannot be written is tried again on the next read, and never fails the read',async()=>{
 let fail=true;const written=[];
 const pool={query:async(sql,params)=>{if(/INSERT/.test(sql)){if(fail)throw new Error('connection lost');written.push(params[1]);}return {rows:[]};}};
 const scopes=createReportScopes({pool,now:()=>0,log:quiet});
 assert.equal(scopes.note(null),true);await settle();await settle();
 fail=false;assert.equal(scopes.note(null),true,'the failed note is not counted as made');await settle();await settle();
 assert.deepEqual(written,['*']);
});

test('the scopes seen in the last 14 days are listed, every site first, then the most recent; the prune drops the rest',async()=>{
 const db=fakeSettings(),now=Date.parse('2026-12-20T05:00:00Z');
 db.value={'*':{sites:null,seenAt:new Date(now-10*DAY).toISOString()},[scopeId(['a'])]:{sites:['a'],seenAt:new Date(now-HOUR).toISOString()},
  [scopeId(['b'])]:{sites:['b'],seenAt:new Date(now-15*DAY).toISOString()},[scopeId(['c'])]:{sites:['c'],seenAt:new Date(now-2*DAY).toISOString()},bad:{sites:'x',seenAt:new Date(now).toISOString()}};
 const scopes=createReportScopes({pool:db.pool,now:()=>now,log:quiet});
 assert.deepEqual((await scopes.list()).map(s=>s.sites),[null,['a'],['c']]);
 assert.deepEqual((await scopes.list({sinceMs:DAY})).map(s=>s.sites),[['a']],'the day-time warm takes the last day only');
 await scopes.prune();
 // A line that is not a scope is never listed; the prune goes by the time seen only.
 assert.deepEqual(Object.keys(db.value).sort(),['*',scopeId(['a']),scopeId(['c']),'bad'].sort(),'a scope not seen for 14 days drops out');
});

test('the nightly warms the dashboard dates of every scope, then the month for the register, then the HR feed of every site',()=>{
 const scopes=[{sites:null},{sites:['sasti ob']}];
 assert.deepEqual(warmTasks('2026-12-20',scopes),[
  {family:'ot',sites:null,from:'2026-12-09',to:'2026-12-19'},{family:'shift-wise',sites:null,from:'2026-12-09',to:'2026-12-19'},{family:'register',sites:null,from:'2026-12-09',to:'2026-12-19'},
  {family:'ot',sites:['sasti ob'],from:'2026-12-09',to:'2026-12-19'},{family:'shift-wise',sites:['sasti ob'],from:'2026-12-09',to:'2026-12-19'},{family:'register',sites:['sasti ob'],from:'2026-12-09',to:'2026-12-19'},
  {family:'register-month',sites:null,from:'2026-12-01',to:'2026-12-19'},{family:'register-month',sites:['sasti ob'],from:'2026-12-01',to:'2026-12-19'},
  {family:'hr-feed',sites:null,from:'2026-12-01',to:'2026-12-19'}]);
 // On the 1st the month is the whole previous month (its 1st to yesterday).
 assert.deepEqual(warmTasks('2027-01-01',[{sites:null}]).filter(t=>t.family==='register-month'||t.family==='hr-feed').map(t=>[t.family,t.from,t.to]),
  [['register-month','2026-12-01','2026-12-31'],['hr-feed','2026-12-01','2026-12-31']]);
 // Never before 1 November 2026; a month read that is the same as the dashboard's is not made twice.
 assert.deepEqual(warmTasks('2026-11-05',[{sites:null}]).map(t=>[t.family,t.from,t.to]),
  [['ot','2026-11-01','2026-11-04'],['shift-wise','2026-11-01','2026-11-04'],['register','2026-11-01','2026-11-04'],['hr-feed','2026-11-01','2026-11-04']]);
 assert.deepEqual(warmTasks('2026-11-01',[{sites:null}]),[],'nothing before the first day of records');
 // The day-time warm: the dashboard dates only.
 assert.deepEqual(warmTasks('2026-12-20',[{sites:null}],{month:false}).map(t=>t.family),['ot','shift-wise','register']);
});

test('a failed warm is counted and the rest goes on; the warm stops when told to, or while people wait',async()=>{
 const tasks=warmTasks('2026-12-20',[{sites:null},{sites:['sasti ob']}]),done=[];
 const reads={ot:async t=>{done.push('ot '+(t.sites?'site':'all'));if(!t.sites)throw Object.assign(new Error('too large'),{status:400});},
  shiftWise:async t=>{done.push('shift-wise '+(t.sites?'site':'all'));},register:async t=>{done.push((t.from==='2026-12-01'?'month ':'register ')+(t.sites?'site':'all'));},
  hrFeed:async()=>{done.push('hr-feed');}};
 const all=await runWarm(tasks,reads,{log:quiet});
 assert.equal(all.stopped,false);assert.equal(done.length,9,'every task ran after the failure');
 assert.deepEqual(Object.fromEntries(Object.entries(all.counts).map(([family,c])=>[family,[c.done,c.failed]])),{ot:[1,1],'shift-wise':[2,0],register:[2,0],'register-month':[2,0],'hr-feed':[1,0]});
 done.length=0;let n=0;
 const cut=await runWarm(tasks,reads,{shouldStop:()=>++n>2,log:quiet});
 assert.equal(cut.stopped,true);assert.deepEqual(done,['ot all','shift-wise all']);
 done.length=0;
 const waiting=await runWarm(tasks,reads,{busy:()=>true,log:quiet});
 assert.equal(waiting.stopped,true);assert.deepEqual(done,[]);
});

// Release #1746 (16 Dec 2026): two servers making app_settings at once, PostgreSQL 16 told the second "type already exists"
// (42710). That was taken as a failure and the second server's note was dropped. Each "already exists" answer of a race
// now asks the CREATE once more, and the note is written.
test('a server that loses the race to make the table still notes its scope, whatever "already exists" it is told',async()=>{
 for(const code of ['42P07','42710','23505']){
  const db=fakeSettings(),plain=db.pool.query;let raced=false;
  db.pool.query=async(sql,params)=>{if(!raced&&/CREATE TABLE/.test(sql)){raced=true;throw Object.assign(new Error('already exists'),{code});}return plain(sql,params);};
  const warned=[];const scopes=createReportScopes({pool:db.pool,log:{warn:(...m)=>warned.push(m)}});
  assert.equal(scopes.note(['sasti ob']),true);
  for(let i=0;i<5;i++)await settle();
  assert.deepEqual(Object.keys(db.value||{}),[scopeId(['sasti ob'])],code+': the note is written');
  assert.deepEqual(warned,[],code+': nothing is warned');
  assert.equal(db.queries.filter(sql=>/CREATE TABLE/.test(sql)).length,1,code+': the CREATE is asked again once (the first threw before it was counted)');
 }
 // Any other fault of the CREATE is still a failure: no note, and the next read tries the table again.
 const db=fakeSettings(),plain=db.pool.query;let fail=true;
 db.pool.query=async(sql,params)=>{if(fail&&/CREATE TABLE/.test(sql))throw Object.assign(new Error('permission denied'),{code:'42501'});return plain(sql,params);};
 const scopes=createReportScopes({pool:db.pool,log:quiet});
 scopes.note(['sasti ob']);for(let i=0;i<5;i++)await settle();
 assert.equal(db.value,null,'a real fault writes no note');
 fail=false;assert.equal(scopes.note(['sasti ob']),true,'the note is tried again by the next read');
 for(let i=0;i<5;i++)await settle();
 assert.deepEqual(Object.keys(db.value),[scopeId(['sasti ob'])]);
});

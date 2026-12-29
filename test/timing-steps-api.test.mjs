// POST /api/reports/timing/steps (3 Dec 2026): Trip Timing & Gap and Loading (Chart) ask the server for the open steps.
// The server holds one reading of the dates per site access, kept while nothing in it changed, so a press reads nothing;
// a card saved after the reading changes its marks and the next press reads again ("Show at once").
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {registerTimingSteps} from '../server/routes/timing-steps-api.mjs';
import {createTimingRunner} from '../server/services/timing-steps-engine.mjs';
import {readingMarks} from '../server/services/logbook-pieces.mjs';
import {createReportLane} from '../server/services/report-lane.mjs';
import {VLB_TRIP_HANDOVER_SCHEMA} from '../server/rules/vlb-trip-handover-schema.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {EVERY} from '../shared/trip-timing-steps.mjs';
import {restoreView} from '../shared/timing-view-pack.mjs';
import {reading,SITES,DATES,approvedStopsFor} from './helpers/report-steps-reading.mjs';
import {tripEntries} from '../shared/trip-timing-report.mjs';
import {normalise} from '../src/operations-report-model.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';

const {rows,assets}=reading();

// The cards of the dates by site-day, as the server stores them.
const byDay=new Map();
for(const row of rows){const key=row.data.location+'|'+row.data.bookDate;if(!byDay.has(key))byDay.set(key,{key,site:row.data.location,date:row.data.bookDate,rows:[]});byDay.get(key).rows.push(row);}
const dayList=(from,to)=>[...byDay.values()].filter(d=>d.date>=from&&d.date<=to).map(({key,site,date})=>({key,site,date,fingerprint:'f1'}));
const dayRows=days=>({days:days.map(d=>({key:d.key,date:d.date,fingerprint:d.fingerprint,rows:byDay.get(d.key).rows})),stats:{stored:days.length,built:0}});

async function setup(t,{scope={sites:null},pulse=null,approvedRules}={}){
 let reads=0,pulseReads=0,markCount=0,marks={pieces:['Sasti OC|2026-11-28|1'],edges:[],batches:[],fleet:[],masters:'m1'};
 const app=express();app.use(express.json());
 const steps=registerTimingSteps(app,{protect:[(req,res,next)=>{req.logBookScope=scope;req.session={login:req.get('x-login')||'tester'};next();}],
  runner:createTimingRunner({useWorker:false}),
  readMarks:async()=>{markCount++;return marks;},
  // The site-days as the server lists them: every mine, so the test shows the route keeps to the caller's sites itself.
  readDayList:async(req,{from,to})=>{reads++;await new Promise(r=>setTimeout(r,20));
   return {days:dayList(from,to),partners:[],assets,shifts:[],batches:[],fleet:[],stats:{listMs:20}};},
  readDays:async(req,{days})=>dayRows(days),
  ...(approvedRules?{approvedRules}:{}),
  readBreakdowns:async()=>{pulseReads++;return pulse||{pulseBreakdowns:null,pulseBreakdownsError:'Pulse did not answer in time.'};}});
 app.use((err,req,res,next)=>res.status(500).json({error:err.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
 const url=`http://127.0.0.1:${server.address().port}/api/reports/timing/steps`;
 const post=async(body={},login='')=>{
  const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json',...(login?{'x-login':login}:{})},body:JSON.stringify({id:'timing',from:DATES[0],to:DATES[2],filters:{},state:{},...body})});
  return {status:r.status,body:await r.json()};
 };
 return {post,prime:steps.prime,reads:()=>reads,markReads:()=>markCount,pulseReads:()=>pulseReads,change:next=>{marks={...marks,...next};}};
}

test('the first press reads the dates once; every later press, of either report and any step, reads nothing',async t=>{
 const {post,reads}=await setup(t);
 const one=await post({options:true,state:{mode:'load-unload'}});
 assert.equal(one.status,200,JSON.stringify(one.body));
 assert.equal(reads(),1);
 assert.equal(one.body.stats.held,false);
 assert.deepEqual(one.body.view.sites.rows.map(r=>r.site).sort(),[...SITES].sort());
 assert.ok(one.body.options.site.length===3&&one.body.options.loading.some(([v])=>v==='EX1'));
 assert.ok(one.body.totals.logbooks>0&&one.body.totals.trips>0);
 assert.equal(one.body.range,DATES[0]+'|'+DATES[2]);
 const two=await post({state:{mode:'load-unload',site:EVERY}});
 assert.equal(two.body.view.level,2);
 assert.equal(two.body.options,undefined,'the filter choices come only when asked');
 assert.equal(two.body.stats.held,true);
 assert.equal(two.body.stats.readySince,one.body.stats.readySince);
 const largest=await post({state:{mode:'load-unload',site:EVERY,slot:{key:EVERY},category:{key:EVERY},item:{group:'driver',key:EVERY}}});
 assert.equal(largest.body.view.level,5,'All sites → All dates → All categories → All delays still answers');
 const loading=await post({id:'loading',state:{mode:'idle',site:EVERY}});
 assert.equal(loading.status,200);assert.equal(loading.body.view.level,2);
 const list=await post({id:'loading',state:{mode:'rows'},rows:true});
 assert.ok(list.body.rows.rows.length>0&&list.body.rows.columns.includes('Equipment'));assert.equal(list.body.view,null);
 assert.equal(reads(),1,'one reading served both reports and every step');
});

test('a card saved after the reading changes the marks: opening the report reads again (Show at once); so does Refresh',async t=>{
 const {post,reads,change}=await setup(t);
 const open={options:true};
 await post(open);await post({state:{site:EVERY}});
 assert.equal(reads(),1);
 change({pieces:['Sasti OC|2026-11-28|2']});
 assert.equal((await post(open)).body.stats.held,false);
 assert.equal(reads(),2);
 change({edges:['Sasti OC|2026-12-01|1']});await post(open);assert.equal(reads(),3,'a handover card on the next day');
 change({masters:'m2'});await post(open);assert.equal(reads(),4,'a master changed');
 await post({fresh:true});assert.equal(reads(),5,'Refresh');
 await post(open);assert.equal(reads(),5);
});

// 6 Dec 2026: on live a press on "281" of Step 1 took 52 s, because a card had been saved after the report opened and
// the press read all the dates again before it opened Step 2.
test('a card saved while the report is open: a step under the ones on screen opens from the reading on screen, reading nothing',async t=>{
 const {post,reads,change,markReads}=await setup(t);
 const one=await post({options:true,state:{mode:'load-unload'}});
 assert.equal(reads(),1);
 change({pieces:['Sasti OC|2026-11-28|2']});
 const marksBefore=markReads();
 const site=one.body.view.sites.rows[0];
 const two=await post({state:{mode:'load-unload',site:site.key,band:'b3'}});
 assert.equal(two.status,200,JSON.stringify(two.body));
 assert.equal(two.body.view.level,2);
 assert.equal(two.body.stats.held,true);
 assert.equal(two.body.stats.readySince,one.body.stats.readySince,'the reading Step 1 came from');
 assert.deepEqual(restoreView(two.body.view).sites.rows.find(r=>r.key===site.key),site,'Step 1 still reads the same under Step 2');
 assert.equal(reads(),1,'no date was read again');
 assert.equal(markReads(),marksBefore,'the marks were not read either');
 const rows=await post({state:{mode:'rows'},rows:true});
 assert.equal(rows.body.stats.held,true);assert.equal(reads(),1);
 // Opening the report again (or new dates, new filters) shows the saved card.
 assert.equal((await post({options:true,state:{mode:'load-unload'}})).body.stats.held,false);
 assert.equal(reads(),2);
 // Dates with no reading held: their first step press reads.
 const other=await post({from:DATES[0],to:DATES[1],state:{mode:'load-unload',site:EVERY}});
 assert.equal(other.body.stats.held,false);assert.equal(reads(),3);
});

test('the 4 a.m. run reads the all-mines reading, so the first press of the day is held',async t=>{
 const {post,prime,reads}=await setup(t);
 assert.equal((await prime({from:DATES[0],to:DATES[2]})).held,false);
 assert.equal(reads(),1);
 const first=await post({options:true,state:{mode:'load-unload'}});
 assert.equal(first.body.stats.held,true,'nothing read when the first person opens it');
 assert.equal(reads(),1);
 assert.equal((await prime({from:DATES[0],to:DATES[2]})).held,true);
 assert.equal(reads(),1);
});

test('people opening the same dates at once share one reading',async t=>{
 const {post,reads}=await setup(t);
 const answers=await Promise.all([post(),post({id:'loading'},'other'),post({state:{site:EVERY}})]);
 assert.deepEqual(answers.map(a=>a.status),[200,200,200]);
 assert.equal(reads(),1);
});

test('a site login gets only its mine: lines, totals and filter choices',async t=>{
 const {post}=await setup(t,{scope:{sites:['sasti ob']}});
 const one=await post({options:true,state:{mode:'load-unload'}});
 assert.deepEqual(one.body.view.sites.rows.map(r=>r.site),[SITES[0]]);
 assert.deepEqual(one.body.options.site.map(([v])=>v),[SITES[0]]);
 assert.equal(one.body.totals.logbooks,rows.filter(r=>r.data.location===SITES[0]).length);
 const overlaps=await post({state:{mode:'overlaps',site:EVERY,slot:{key:EVERY}}});
 const listed=restoreView(overlaps.body.view).listed;
 assert.ok(listed.length>0&&listed.every(p=>p.site===SITES[0]));
 const loading=await post({id:'loading',state:{mode:'idle'}});
 assert.deepEqual(loading.body.view.sites.rows.map(r=>r.site),[SITES[0]]);
});

// The route with the real report lane, each request naming its own sites (x-sites), as on live: the review of 3 Dec 2026
// found that a site's next press failed ("could not be kept") once three other sites had opened within 15 seconds.
async function laneSetup(t,{runner=createTimingRunner({useWorker:false})}={}){
 const count={lists:0,days:0};
 const app=express();app.use(express.json());
 registerTimingSteps(app,{protect:[(req,res,next)=>{const sites=req.get('x-sites');req.logBookScope={sites:sites?sites.split(','):null};req.session={login:req.get('x-login')||'tester'};next();}],
  lane:createReportLane({slots:3}),runner,
  readMarks:async({scope})=>({pieces:[JSON.stringify(scope.sites)],edges:[],batches:[],fleet:[],masters:'m1'}),
  readDayList:async(req,{from,to})=>{count.lists++;return {days:dayList(from,to),partners:[],assets,shifts:[],batches:[],fleet:[],stats:{}};},
  readDays:async(req,{days})=>{count.days+=days.length;return dayRows(days);}});
 app.use((err,req,res,next)=>res.status(500).json({error:err.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
 const url=`http://127.0.0.1:${server.address().port}/api/reports/timing/steps`;
 const post=async(sites,body={})=>{
  const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json',...(sites?{'x-sites':sites}:{})},body:JSON.stringify({id:'timing',from:DATES[0],to:DATES[2],filters:{},state:{mode:'load-unload'},...body})});
  return {status:r.status,body:await r.json()};
 };
 return {post,count};
}

test('four site logins opening within seconds: every press is answered, the first site\'s next one too',async t=>{
 const {post,count}=await laneSetup(t);
 const scopes=['sasti ob','jayant ob','nigahi ob','sasti ob,jayant ob'];
 for(const sites of scopes){const one=await post(sites);assert.equal(one.status,200,sites+': '+JSON.stringify(one.body));}
 assert.equal(count.days,dayList(DATES[0],DATES[2]).length,'each site-day read once, whichever login asked first');
 const again=await post(scopes[0],{state:{mode:'load-unload',site:EVERY}});
 assert.equal(again.status,200,JSON.stringify(again.body));
 assert.deepEqual(again.body.view.sites.rows.map(r=>r.site),[SITES[0]]);
 // The same again after the lane's 15 seconds have passed would read again; within them it must not fail either.
 for(const sites of scopes)assert.equal((await post(sites,{state:{mode:'load-unload',site:EVERY}})).status,200,sites);
});

test('bad dates and reports without these steps are refused',async t=>{
 const {post,reads}=await setup(t);
 for(const body of [{id:'daily'},{from:'2026-10-31'},{to:'2026-11-27'},{from:''},{from:'2026-11-31'},{from:'2026-11-01',to:'2027-11-05'}])
  assert.equal((await post(body)).status,400,JSON.stringify(body));
 assert.equal(reads(),0);
});

test('Loading reads Pulse once per person when the report opens and carries what Pulse said; Trip Timing reads it only for the approved view',async t=>{
 const {post,pulseReads}=await setup(t);
 const one=await post({id:'loading',options:true});
 assert.equal(one.body.pulseBreakdownsError,'Pulse did not answer in time.');
 assert.equal(pulseReads(),1);
 assert.equal((await post({id:'loading',state:{site:EVERY}})).body.pulseBreakdownsError,'Pulse did not answer in time.');
 assert.equal(pulseReads(),1,'a press keeps what this person read');
 await post({id:'loading',state:{site:EVERY}},'someone else');assert.equal(pulseReads(),2,'each person reads Pulse apart');
 await post({id:'loading',options:true});assert.equal(pulseReads(),3,'opening again reads Pulse again');
 await post({id:'loading',fresh:true});assert.equal(pulseReads(),4,'Refresh reads Pulse again');
 // 29 Dec 2026: the approved view of Trip Timing takes a vehicle's own breakdown out, from what this person already read.
 assert.equal((await post({id:'timing'})).body.pulseBreakdownsError,'Pulse did not answer in time.');
 assert.equal(pulseReads(),4,'Trip Timing keeps what this person read');
 assert.equal((await post({id:'timing',view:'standard'})).body.pulseBreakdownsError,'','the Standard view reads no breakdowns');
 assert.equal(pulseReads(),4);
});

test('a breakdown read from Pulse now is drawn in the loading steps',async t=>{
 const pulse={pulseBreakdowns:[{ref:'BD-P1',site:SITES[0],siteKey:'sasti oc',door:'EX1',equipment:'SAMPLE EXCAVATOR',reg:'',chassis:'CH01',start:'2026-11-28T03:00:00.000Z',end:'2026-11-28T04:00:00.000Z',status:'Restored',reason:'Hose'}],pulseBreakdownsError:''};
 const plain=await (await setup(t)).post({id:'loading',options:true,state:{mode:'bd'}});
 const read=await (await setup(t,{pulse})).post({id:'loading',options:true,state:{mode:'bd'}});
 assert.equal(read.body.pulseBreakdownsError,'');
 assert.notDeepEqual(read.body.view.sites.total,plain.body.view.sites.total,'the Pulse breakdown changes the BD hours');
});

// One approved stop for a fixture site, date and shift (the rule shape of shared/trip-exception-rules.mjs).
const oneStop=()=>approvedStopsFor(tripEntries(normalise(rows),{assets})).filter(r=>r.site===canonicalSiteName(SITES[0])&&r.date===DATES[0]).slice(0,1);
const DELAY={mode:'load-unload',site:EVERY};

test('body rules are ignored and the approved rules are applied; the standard view applies none',async t=>{
 const stop=oneStop();
 assert.equal(stop.length,1);
 const {post}=await setup(t,{approvedRules:async()=>stop});
 const plain=await post({state:DELAY});
 const sent=await post({state:DELAY,rules:[{kind:'stop',from:'00:00',to:'23:59'}]});
 assert.equal(sent.status,200,JSON.stringify(sent.body));
 assert.deepEqual(sent.body.view,plain.body.view,'what the browser sends changes nothing');
 assert.deepEqual(sent.body.exceptions,stop);
 const standard=await post({state:DELAY,view:'standard'});
 assert.deepEqual(standard.body.exceptions,[]);
 assert.notDeepEqual(standard.body.view,plain.body.view,'the approved stop changes the counts');
 const bare=await setup(t);
 assert.deepEqual((await bare.post({state:DELAY})).body.view,standard.body.view,'no approved rules gives the standard counts');
 assert.deepEqual((await bare.post({state:DELAY})).body.exceptions,[]);
});

test('approved rules are asked for the press\'s own dates and the caller\'s own scope',async t=>{
 const asked=[];
 for(const scope of [{sites:['majri ob']},{sites:null}]){
  const {post}=await setup(t,{scope,approvedRules:async args=>{asked.push(args);return [];}});
  assert.equal((await post({state:DELAY})).status,200);
 }
 assert.deepEqual(asked.map(a=>[a.from,a.to,a.scope]),[[DATES[0],DATES[2],{sites:['majri ob']}],[DATES[0],DATES[2],{sites:null}]]);
 const {post}=await setup(t,{approvedRules:async args=>{asked.push(args);return [];}});
 asked.length=0;
 await post({id:'loading',state:{mode:'idle'}});await post({state:DELAY,view:'standard'});
 assert.equal(asked.length,0,'Loading and the standard view ask for none');
});

test('a new approval changes the next press without reading the dates again',async t=>{
 const stop=oneStop();let current=[];
 const {post,reads}=await setup(t,{approvedRules:async()=>current});
 const before=await post({state:DELAY});
 assert.equal(before.body.exceptions.length,0);
 current=stop;
 const after=await post({state:DELAY});
 assert.equal(after.body.exceptions.length,1);
 assert.notDeepEqual(after.body.view,before.body.view);
 assert.equal(after.body.stats.held,true);
 assert.equal(reads(),1);
});

test('a site MIS login with the Reports page may ask for the steps; without it, not',()=>{
 const session=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages,misMobileAccess:[]}});
 const req={path:'/api/reports/timing/steps',method:'POST'};
 assert.equal(misRequestAllowed(session(['Reports']),req),true);
 assert.equal(misRequestAllowed(session(['Dashboard','Vehicle Log Book']),req),false);
});

// The marks a held reading is kept by, from the database.
async function marksDb(t){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_no TEXT,book_type TEXT NOT NULL,book_date DATE NOT NULL,site TEXT NOT NULL,asset_id BIGINT NOT NULL DEFAULT 1,
   data JSONB NOT NULL,deleted_at TIMESTAMPTZ,revision INTEGER NOT NULL DEFAULT 1,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
  CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE mis_vlb_batches(id TEXT PRIMARY KEY,site TEXT,book_date DATE,shift TEXT,stage TEXT,closed_at TIMESTAMPTZ,deleted_at TIMESTAMPTZ,archived_at TIMESTAMPTZ);
  CREATE TABLE mis_vlb_batch_fleet(batch_id TEXT,asset_id BIGINT,door TEXT,equipment_name TEXT DEFAULT '',equipment_group TEXT DEFAULT '',logbook_id BIGINT);`+VLB_TRIP_HANDOVER_SCHEMA);
 const card=async(site,date,trips,type='vehicle')=>(await db.query('INSERT INTO mis_log_books(book_no,book_type,book_date,site,data) VALUES($1,$2,$3,$4,$5::jsonb) RETURNING id',
  ['B',type,date,site,JSON.stringify({bookDate:date,location:site,door:'V1',trips})])).rows[0].id;
 const plain=[{loadingTime:'06:00',unloadingTime:'06:30'}],handover=[{loadingTime:'',unloadingTime:'06:10'},{loadingTime:'06:20',unloadingTime:'06:40'}];
 const ids={
  inRange:await card('Sasti OC','2026-11-29',plain),jayant:await card('Jayant OC','2026-11-29',plain),
  before:await card('Sasti OC','2026-11-27',handover),after:await card('Sasti OC','2026-12-01',handover),later:await card('Sasti OC','2026-12-02',handover)};
 for(const [id,name,data] of [[2,'Shift Master',{site:'Sasti OC',shiftName:'Shift A'}],[1,'Equipment master',{door:'EX1',currentLocation:'Sasti OC'}]])
  await db.query('INSERT INTO master_records(id,master_name,record_data) VALUES($1,$2,$3::jsonb)',[id,name,JSON.stringify(data)]);
 await db.query("INSERT INTO mis_vlb_batches(id,site,book_date,shift,stage) VALUES('b1','Sasti OC','2026-11-29','S1','entry'),('b2','Jayant OC','2026-11-29','S1','entry')");
 await db.query("INSERT INTO mis_vlb_batch_fleet(batch_id,asset_id,door) VALUES('b1',7,'EX7')");
 const bump=id=>db.query('UPDATE mis_log_books SET revision=revision+1,updated_at=NOW() WHERE id=$1',[id]);
 const marks=(scope={sites:null})=>readingMarks(db,{from:'2026-11-28',to:'2026-11-30',scope});
 return {db,ids,bump,card,marks,plain};
}

test('the marks change with a card in the dates, a handover card the day either side, a master, a batch or the fleet',async t=>{
 const {db,ids,bump,card,marks,plain}=await marksDb(t);
 const m0=await marks();
 assert.deepEqual(Object.keys(m0).sort(),['batches','edges','fleet','masters','pieces']);
 assert.equal(m0.pieces.length,2);assert.equal(m0.edges.length,2,'the handover cards of 27 Nov and 1 Dec');
 assert.deepEqual(m0.pieces,[...m0.pieces].sort());
 const same=async(why)=>assert.deepEqual(await marks(),m0,why);
 await bump(ids.later);await same('a handover card two days after the dates');
 await card('Sasti OC','2026-12-01',plain);await same('a card with no handover trip the day after');
 await card('Sasti OC','2026-11-25',plain,'equipment');await same('a card before the dates');
 await bump(ids.inRange);
 const m1=await marks();assert.notDeepEqual(m1.pieces,m0.pieces);assert.deepEqual(m1.edges,m0.edges);
 await bump(ids.after);
 const m2=await marks();assert.notDeepEqual(m2.edges,m1.edges);assert.deepEqual(m2.pieces,m1.pieces);
 await bump(ids.before);assert.notDeepEqual((await marks()).edges,m2.edges);
 const m3=await marks();
 await db.query("UPDATE master_records SET record_data=record_data||'{\"group\":\"EXCAVATOR\"}' WHERE id=1");
 const m4=await marks();assert.notEqual(m4.masters,m3.masters);
 await db.query("UPDATE mis_vlb_batches SET closed_at=NOW() WHERE id='b1'");
 const m5=await marks();assert.notDeepEqual(m5.batches,m4.batches);
 await db.query("UPDATE mis_vlb_batch_fleet SET logbook_id=$1",[ids.inRange]);
 assert.notDeepEqual((await marks()).fleet,m5.fleet);
});

test('a site login\'s marks see only its mines, and do not depend on the order rows were written',async t=>{
 const {db,ids,bump,marks}=await marksDb(t);
 const scope={sites:['jayant ob']},j0=await marks(scope);
 assert.deepEqual(j0.pieces.map(p=>p.split('|')[0]),['Jayant OC']);
 assert.deepEqual(j0.edges,[]);
 await bump(ids.inRange);await bump(ids.after);
 await db.query("UPDATE mis_vlb_batches SET closed_at=NOW() WHERE id='b1'");
 assert.deepEqual(await marks(scope),j0,'changes at Sasti leave a Jayant login\'s reading held');
 // The same masters written in the other order give the same mark.
 const before=(await marks()).masters;
 const saved=(await db.query('SELECT id,master_name,record_data FROM master_records ORDER BY id DESC')).rows;
 await db.query('DELETE FROM master_records');
 for(const r of saved)await db.query('INSERT INTO master_records(id,master_name,record_data) VALUES($1,$2,$3::jsonb)',[r.id,r.master_name,JSON.stringify(r.record_data)]);
 assert.equal((await marks()).masters,before);
});

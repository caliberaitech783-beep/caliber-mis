// POST /api/reports/manpower/ot-steps (Stage 2b of "every report ready at 4 a.m.", 4 Dec 2026): OT & Multiple Duties asks
// the server for the steps on screen. The reading is planned from the kept date pieces (readOtWeeks in
// server/routes/manpower-report-api.mjs), joined once on the OT step thread and answered press by press
// (server/routes/ot-steps-api.mjs). The steps must be those of one build of every saved card (spec §8.9).
import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {buildManpowerReport,manpowerFilters} from '../server/rules/manpower-report.mjs';
import {registerManpowerReports} from '../server/routes/manpower-report-api.mjs';
import {registerOtSteps,otWarmReads} from '../server/routes/ot-steps-api.mjs';
import {createOtStepsRunner} from '../server/services/ot-steps-engine.mjs';
import {createTextCache} from '../server/services/attendance-answer-cache.mjs';
import {createReportLane} from '../server/services/report-lane.mjs';
import {linkVlbTripHandovers} from '../shared/vlb-trip-handover.mjs';
import {siteAllowed} from '../shared/log-book-access.mjs';
import {otStepsAnswer,linkedDuties,noOtPick,noOsPick,EVERY} from '../shared/ot-steps.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

const J=value=>JSON.stringify(value);
// The fixture of the OT read tests in test/manpower-report.test.mjs.
const site='Sasti OC',date='2026-11-10';
const shifts=[['A','05:00','13:00'],['B','13:00','21:00'],['C','21:00','05:00']].map(([shiftCode,startTime,endTime],i)=>({id:String(31+i),site,shiftCode,shiftName:'Shift '+shiftCode,startTime,endTime,status:'Active'}));
const employees=[{id:'21',caliberId:'101',caliberCode:'CMLL101',name:'Driver One'},{id:'22',caliberId:'102',caliberCode:'CMLL102',name:'Driver One'}];
const assets=Array.from({length:10},(_,i)=>({id:String(i+1),door:'V'+(i+1),site,category:'Vehicle',group:'Tipper',make:'Volvo',model:'FMX'}));
function card(id=1,shift=1,patch={}){
 const data={bookDate:date,location:site,assetId:1,employeeId:21,caliberId:'101',employeeName:'Driver One',shiftId:30+shift,shiftName:'Shift '+['A','B','C'][shift-1],bookShiftCode:'S'+shift,masterShiftStart:shifts[shift-1].startTime,door:'V1',openingHmr:100,closingHmr:108,openingKmr:1000,closingKmr:1100,totalTrips:5,trips:[],...patch};
 return {id,book_no:'CARD-'+id,book_type:'vehicle',book_date:data.bookDate,site:data.location,asset_id:data.assetId,data,batches:[{id:'b'+shift,name:'BATCH-S'+shift,closed_at:'2026-11-11'}]};
}
const on=(id,day,shift,patch={})=>card(id,shift,{bookDate:day,...patch});
const lockedBatches=(open=[])=>Array.from({length:17},(_,i)=>'2026-11-'+String(i+1).padStart(2,'0')).flatMap(day=>[site,'Jayant OC'].flatMap(name=>['S1','S2','S3'].map(shift=>{
 const k=[name,day,shift].join('|');return {id:k,name:'BATCH '+k,site:name,report_date:day,shift,stage:open.includes(k)?'vlb_open':'closed',closed_at:open.includes(k)?null:day+'T23:00:00Z'};})));
const signatureRows=(cards,[from,to,sites])=>{const out=new Map();for(const c of cards){if(c.book_date<from||c.book_date>to||sites&&!sites.includes(c.site))continue;const k=c.site+'|'+c.book_date,row=out.get(k)||{site:c.site,date:c.book_date,n:0,ids:0,revs:0};row.n++;row.ids+=Number(c.id);row.revs+=Number(c.revision||1);out.set(k,row);}return [...out.values()].map(r=>({...r,ids:String(r.ids),revs:String(r.revs)}));};
const pick=(c,fields)=>({...c,data:Object.fromEntries(Object.entries(c.data).filter(([k])=>fields.includes(k)))});
// The database as the OT read asks it (the queries of apiHarness in test/manpower-report.test.mjs). `cards` is read live.
function database(cards,batches){
 const calls=[];
 return {calls,release(){},async query(sql,args){
  calls.push({sql,args});
  const sites=Array.isArray(args?.[2])?args[2]:null,mine=cards.filter(c=>!sites||sites.includes(c.site));
  if(sql.startsWith('SELECT DISTINCT site'))return {rows:[{site},{site:'Jayant OC'}]};
  if(sql.includes('GROUP BY site,book_date'))return {rows:signatureRows(cards,args)};
  // ORDER BY book_date, id, as the read asks.
  if(sql.includes('AS cards_json'))return {rows:[{card_count:mine.length,cards_json:J(mine.filter(c=>c.book_date>=args[0]&&c.book_date<=args[1]).sort((a,b)=>a.book_date<b.book_date?-1:a.book_date>b.book_date?1:a.id-b.id).map(c=>pick(c,args[3])))}]};
  if(sql.startsWith("SELECT json_build_object('assets'"))return {rows:[{masters:J({assets,employees,shifts})}]};
  if(sql.startsWith('SELECT id,record_data FROM master_records'))return {rows:shifts.map(record_data=>({id:record_data.id,record_data}))};
  if(sql.includes('FROM mis_vlb_batches'))return {rows:batches};
  return {rows:[]};
 }};
}
const range={from:'2026-11-01',to:'2026-11-16'},batches=lockedBatches([site+'|2026-11-08|S1']);
// The cards of the month test (an OT case across the week edge, into an open shift), a card at Jayant, and the same
// driver at Jayant and Sasti on 7 Nov (two sites, one date).
const monthCards=()=>[on(1,'2026-11-02',1),on(2,'2026-11-07',3),on(3,'2026-11-08',1),on(4,'2026-11-10',2),on(5,'2026-11-16',1,{employeeId:22,caliberId:'102'}),
 on(6,'2026-11-12',2,{location:'Jayant OC'}),on(7,'2026-11-07',1,{location:'Jayant OC',assetId:2,door:'V2'})];
// One build of every saved card of the caller's sites, cut to them as otAnswerOf cuts the joined answer. The joined answer
// lists the Manpower Data Review notes date by date (as the screen had them before 2b); one build lists them in card
// order, so they are settled by date here, as test/ot-day-pieces.test.mjs settles them.
function oneBuild(cards,scope={sites:null}){
 const one=buildManpowerReport({records:linkVlbTripHandovers(cards.filter(c=>siteAllowed(scope,c.site))),assets,employees,shifts,filters:manpowerFilters(range),batches:batches.filter(b=>siteAllowed(scope,b.site))});
 return {...one,exceptions:[...one.exceptions].sort((a,b)=>a.date.localeCompare(b.date)),
  otSites:one.otSites.filter(s=>siteAllowed(scope,s.site)),attendanceSites:one.attendanceSites.filter(s=>siteAllowed(scope,s.site)),attendanceShifts:one.attendanceShifts.filter(s=>siteAllowed(scope,s.siteKey))};
}
// What a press must answer: the steps of `report`, as JSON.
const expected=(report,body)=>JSON.parse(J(otStepsAnswer(report,{...body,site:body.filters?.site||''})));
const stepsOf=result=>{const {range:_range,stats:_stats,generatedAt:_at,notes:_notes,options:_options,...steps}=result;return steps;};
function response(){
 const parts=[],headers={},listeners={};let status=200,json;
 const res={headersSent:false,get:k=>headers[k],set(k,v){headers[k]=v;return res;},type(t){headers['Content-Type']=t;return res;},status(s){status=s;return res;},json(v){json=v;res.headersSent=true;return res;},
  on(e,f){(listeners[e]||=[]).push(f);return res;},off(e,f){listeners[e]=(listeners[e]||[]).filter(g=>g!==f);return res;},
  write(piece){parts.push(Buffer.from(piece));res.headersSent=true;return true;},end(){}};
 return {res,read:()=>({status,headers,result:json!==undefined?json:JSON.parse(Buffer.concat(parts).toString('utf8'))})};
}
async function call(handler,body,scope={sites:null}){const {res,read}=response();await handler({body,logBookScope:scope,session:{login:'test'}},res,error=>{throw error;});return read();}
function register(options){
 const routes={};
 const api=registerOtSteps({post(path,...steps){routes[path]=steps.at(-1);}},{protect:[],ensure:async()=>{},readResolutions:async()=>[],noteScope:()=>{},runner:createOtStepsRunner({useWorker:false}),...options});
 return Object.assign(routes['/api/reports/manpower/ot-steps'],{api});
}
function harness({scope={sites:null},cards=monthCards(),lane,resolutions=[],runner=createOtStepsRunner({useWorker:false})}={}){
 const client=database(cards,batches),noted=[],resolutionReads=[];
 const reports=registerManpowerReports({get(){}},{pool:{connect:async()=>client},protect:[],ensureBooks:async()=>{},withHandovers:async(_,rows)=>rows,today:()=>'2026-11-30',answerCache:createTextCache(),keep:false,...(lane?{lane}:{})});
 const handler=register({readReading:reports.otReading,readResolutions:async input=>{resolutionReads.push(input);return resolutions;},noteScope:sites=>noted.push(sites),runner});
 return {client,noted,resolutionReads,api:handler.api,press:body=>call(handler,body,scope),plans:()=>client.calls.filter(c=>c.sql.startsWith('BEGIN')).length,engine:()=>runner.run('stats'),joins:async()=>(await runner.run('stats')).joins};
}
const press=(extra={})=>({...range,filters:{},mode:'dates',logBook:'',pick:noOtPick,...extra});

test('the steps of a month are the steps of one build of every saved card',async()=>{
 const cards=monthCards(),one=oneBuild(cards),h=harness({cards:[...cards].reverse()});
 assert.ok(one.ot.length>0&&one.otSites.length===2,'OT cases, two sites');
 const base=one.otDuties.find(d=>d.date==='2026-11-07'&&d.siteKey==='sasti ob');
 const presses=[
  {pick:noOtPick,exceptions:true,options:true},
  {pick:{...noOtPick,siteKey:'sasti ob'},dayFile:true},
  {pick:{...noOtPick,siteKey:EVERY,scope:true},linked:base.id,exceptions:true},
  {logBook:'VLB',pick:{...noOtPick,siteKey:'sasti ob',date:'2026-11-07',shift:'S3'},dayFile:true},
  {mode:'shift',pick:noOsPick},
  {mode:'shift',pick:{...noOsPick,siteKey:'sasti ob',shift:'S1'}},
  {mode:'shift',pick:{...noOsPick,siteKey:EVERY},exceptions:true}];
 for(const extra of presses){
  const body=press(extra),r=await h.press(body);
  assert.equal(r.status,200,J(r.result));
  assert.deepEqual(stepsOf(r.result),expected(one,body),J(extra));
  assert.deepEqual(r.result.notes,one.notes);assert.equal(r.result.range,range.from+'|'+range.to);
  if(extra.options)assert.deepEqual(r.result.options.sites,one.options.sites);else assert.equal(r.result.options,undefined);
 }
 assert.equal(await h.joins(),1,'one join answers every press');
});

test('a one-site login gets only its site in sites, rows, exceptions, Dhruv lines and linked duties',async()=>{
 const scope={sites:['sasti ob']},cards=monthCards(),all=oneBuild(cards),one=oneBuild(cards,scope),h=harness({scope,cards});
 const base=all.otDuties.find(d=>d.date==='2026-11-07'&&d.siteKey==='sasti ob');
 assert.ok(linkedDuties(base,all.otDuties).some(d=>d.siteKey==='jayant ob'),'for every site the duty links a Jayant duty');
 for(const extra of [{pick:{...noOtPick,siteKey:EVERY,scope:true},exceptions:true,dayFile:true,linked:base.id},{pick:noOtPick,options:true},{mode:'shift',pick:{...noOsPick,siteKey:EVERY},exceptions:true}]){
  const body=press(extra),r=await h.press(body);
  assert.equal(r.status,200,J(r.result));
  assert.deepEqual(r.result.sites.map(s=>s.siteKey),['sasti ob']);
  assert.doesNotMatch(J(r.result),/jayant/i,'nothing of Jayant');
  assert.deepEqual(stepsOf(r.result),expected(one,body));
 }
 assert.equal((await h.press(press({filters:{site:'Jayant OC'}}))).status,403,'another site is refused');
});

test('a repeat press within 15 s plans once; Refresh plans again; an unchanged key joins nothing again',async()=>{
 let time=Date.parse('2026-11-30T10:00:00Z');
 const h=harness({lane:createReportLane({now:()=>time})});
 const first=await h.press(press());
 assert.equal(h.plans(),1);assert.equal(first.result.stats.held,false);assert.equal(first.result.stats.worker,false);assert.ok(first.result.stats.readySince);
 time+=5000;
 const step=await h.press(press({mode:'shift',pick:noOsPick}));
 assert.equal(h.plans(),1,'a step press within 15 s reads nothing');assert.equal(step.result.stats.held,true);
 await h.press(press({fresh:true}));assert.equal(h.plans(),2,'Refresh plans again');
 time+=20000;await h.press(press());assert.equal(h.plans(),3,'after 15 s the plan is read again');
 assert.equal(await h.joins(),1,'nothing changed: the reading was joined once');
});

test('a changed card gives a new reading key at the next plan, and the presses after a Refresh show it',async()=>{
 let time=Date.parse('2026-11-30T10:00:00Z');
 const cards=monthCards(),h=harness({cards,lane:createReportLane({now:()=>time})}),body=press({pick:{...noOtPick,siteKey:'sasti ob'}});
 const before=await h.press(body);
 cards[2]={...cards[2],revision:2,data:{...cards[2].data,employeeId:22,caliberId:'102'}};
 time+=1000;
 assert.deepEqual(stepsOf((await h.press(body)).result),stepsOf(before.result),'within 15 s the plan read before answers');
 const moved=oneBuild(cards),fresh=await h.press({...body,fresh:true});
 assert.equal(await h.joins(),2,'a new key: joined again');
 assert.deepEqual(stepsOf(fresh.result),expected(moved,body));assert.notDeepEqual(stepsOf(fresh.result),stepsOf(before.result),'the edit shows');
 time+=1000;
 const next=press({mode:'shift',pick:noOsPick});
 assert.deepEqual(stepsOf((await h.press(next)).result),expected(moved,next),'the press after Refresh uses the plan Refresh read');
 assert.equal(await h.joins(),2);
});

test('Date by shift reads the valid resolutions of the dates for the caller; Shift-wise reads none',async()=>{
 const cards=monthCards(),one=oneBuild(cards),duty=one.otDuties.find(d=>d.flag==='review')||one.otDuties[0];
 const valid={dutyKey:duty.id,date:duty.date,valid:true,outcome:'separate-duties-verified',reason:'checked the papers',evidence:'photos',by:'mis',at:'2026-11-20T10:00:00.000Z'};
 const h=harness({cards,resolutions:[valid,{dutyKey:J(['E9','sasti ob','2026-11-02','S1']),date:'2026-11-02',valid:false}]});
 const body=press({pick:{...noOtPick,siteKey:'sasti ob'},dayFile:true});
 const r=await h.press(body);
 assert.deepEqual(h.resolutionReads,[{from:range.from,to:range.to,scope:{sites:null}}]);
 assert.deepEqual(stepsOf(r.result),expected(one,{...body,resolved:[[valid.dutyKey,valid]]}),'only the valid ones count');
 await h.press(press({mode:'shift',pick:noOsPick}));
 assert.equal(h.resolutionReads.length,1,'Shift-wise reads none');
});

test('bad dates, mode or log book answer 400; a reading that cannot be kept answers 503',async()=>{
 const h=harness();
 for(const bad of [{from:'2026-10-31'},{from:'bad'},{to:'2026-12-05'},{to:'2026-10-30'},{mode:'week'},{logBook:'XLB'},{filters:{site:['Sasti OC']}},{pick:'x'}])
  assert.equal((await h.press(press(bad))).status,400,J(bad));
 assert.equal(h.plans(),0,'nothing read');assert.deepEqual(h.noted,[],'nothing noted');
 const filters=manpowerFilters(range);
 const lost=register({readReading:async()=>({key:'k',slot:'s',seq:1,days:[{date:range.from}],filters,scope:{sites:null}})});
 const kept=await call(lost,press());
 assert.equal(kept.status,503);assert.match(kept.result.error,/Press Refresh/);
 const stopped=register({readReading:async()=>({key:'k',slot:'s',seq:1,days:[],filters,scope:{sites:null}}),runner:{run:async()=>{throw Object.assign(new Error('The report thread stopped. Press Refresh.'),{status:503});}}});
 assert.equal((await call(stopped,press())).status,503);
});

// Review of Stage 2b (5 Dec 2026): the screen read OT with site '' and narrowed the sites on screen, so a driver's duty at
// another site still made his two-site case and showed in Step 3, Step 6, the review dialog and Dhruv-2.
test('a site chosen on the OT tab narrows the steps, not the reading: a two-site case keeps its other site',async()=>{
 const cards=monthCards(),all=oneBuild(cards),h=harness({cards});
 const presses=[
  {filters:{site:'Sasti OC'},pick:{...noOtPick,siteKey:'sasti ob'},dayFile:true,exceptions:true,options:true},
  {filters:{site:'Sasti OC'},pick:{...noOtPick,siteKey:'sasti ob',date:'2026-11-07',shift:'S3'}},
  {filters:{site:'Sasti OC'},mode:'shift',pick:{...noOsPick,siteKey:'sasti ob'},exceptions:true}];
 for(const extra of presses){
  const body=press(extra),r=await h.press(body);
  assert.equal(r.status,200,J(r.result));
  assert.deepEqual(stepsOf(r.result),expected(all,body),J(extra));
 }
 const narrowed=press(presses[0]);
 assert.notDeepEqual(expected(all,narrowed),expected(oneBuild(cards,{sites:['sasti ob']}),narrowed),'the Jayant duties change the Sasti steps');
 await h.press(press());
 assert.equal(await h.joins(),1,'one site and every site share one reading');
});

// Review of Stage 2b: each date's key holds the cards of the day on either side, so a card saved today gives a new
// reading. The screen used to keep the answer it downloaded until Refresh; a step press now stays on the reading of
// its open (the press that asked the filter choices) instead of joining the dates again.
test('a step press stays on the reading of its open; the next open and Refresh show the cards saved since',async()=>{
 let time=Date.parse('2026-11-30T10:00:00Z');
 const cards=monthCards(),h=harness({cards,lane:createReportLane({now:()=>time})});
 const open=press({options:true}),step=press({pick:{...noOtPick,siteKey:'sasti ob'}}),before=oneBuild(cards);
 await h.press(open);
 cards[2]={...cards[2],revision:2,data:{...cards[2].data,employeeId:22,caliberId:'102'}};
 const moved=oneBuild(cards);
 assert.notDeepEqual(expected(moved,step),expected(before,step),'the edit changes the step');
 time+=20000;
 const stayed=await h.press(step);
 assert.equal(h.plans(),2,'the plan is read again');assert.equal(stayed.result.stats.held,true,'the step is answered from a held reading');
 assert.deepEqual(stepsOf(stayed.result),expected(before,step),'the reading of the open');
 assert.equal(await h.joins(),1,'nothing is joined again');
 time+=1000;
 const reopened=await h.press(open);
 assert.equal(await h.joins(),2,'the next open joins the cards saved since');
 assert.deepEqual(stepsOf(reopened.result),expected(moved,open));
 assert.deepEqual(stepsOf((await h.press(step)).result),expected(moved,step),'and the steps after it show them');
 cards[3]={...cards[3],revision:2,data:{...cards[3].data,employeeId:22,caliberId:'102'}};
 const refreshed=await h.press({...step,fresh:true});
 assert.equal(await h.joins(),3,'Refresh joins the cards saved since');
 assert.deepEqual(stepsOf(refreshed.result),expected(oneBuild(cards),step));
 const one=harness({cards,scope:{sites:['sasti ob']},lane:createReportLane({now:()=>time})});
 assert.equal((await one.press(step)).result.stats.held,false,'another site list never stays on this reading');
});

test('the press notes the site list for the 4 a.m. warm',async()=>{
 const all=harness(),one=harness({scope:{sites:['sasti ob']}});
 await all.press(press());await one.press(press());
 assert.deepEqual(all.noted,[null]);assert.deepEqual(one.noted,[['sasti ob']]);
});

// Stage 2b, Task 5: the 4 a.m. run (report-prebuild.mjs, the warm of report-scopes.mjs) joins the all-sites reading of
// the dashboard's dates on the step thread after it has built that reading's pieces, so the first press of the morning
// is answered from a held reading.
test('the 4 a.m. warm primes the all-sites OT reading, so the first press is held',async()=>{
 const h=harness(),warmed=[];
 const reads=otWarmReads({ot:async input=>{warmed.push(input);return {dates:16,built:16};},register:async()=>'register'},h.api);
 assert.deepEqual(await reads.ot({...range,sites:null}),{dates:16,built:16},'the warm counts the pieces read');
 assert.deepEqual(warmed,[{...range,sites:null}]);
 assert.equal(await reads.register({...range,sites:null}),'register','the other reads are passed on');
 const engine=await h.engine();
 assert.equal(engine.joins,1,'the reading is joined at 4 a.m.');assert.equal(engine.answers,0,'and nothing is answered');
 assert.deepEqual(h.noted,[],'the warm notes no site list');
 const first=await h.press(press());
 assert.equal(first.status,200,J(first.result));assert.equal(first.result.stats.held,true,'the first press of the morning is held');
 assert.equal(await h.joins(),1,'and joins nothing again');
 const books=fs.readFileSync(new URL('../server/routes/log-book.mjs',import.meta.url),'utf8');
 assert.match(books,/warmReads:otWarmReads\(manpowerReports\.warm,otSteps\)/,'the 4 a.m. run warms through otWarmReads');
});

test('a site list warm primes nothing',async()=>{
 let primed=0;
 const reads=otWarmReads({ot:async()=>({dates:16,built:0})},{prime:async()=>{primed+=1;}});
 assert.deepEqual(await reads.ot({...range,sites:['sasti ob']}),{dates:16,built:0});
 assert.equal(primed,0);
 await reads.ot({...range,sites:null});
 assert.equal(primed,1,'the all-sites warm primes');
});

test('a prime that fails is logged and the OT warm still counts as read',async()=>{
 const warned=[];
 const reads=otWarmReads({ot:async()=>({dates:16,built:0})},{prime:async()=>{throw new Error('The report thread stopped.');}},{log:{warn:(...args)=>warned.push(args.join(' '))}});
 assert.deepEqual(await reads.ot({...range,sites:null}),{dates:16,built:0});
 assert.equal(warned.length,1);assert.match(warned[0],/OT step reading was not primed: The report thread stopped\./);
});

test('health shows the OT step reading',async()=>{
 const h=harness();
 assert.deepEqual(h.api.stats(),{held:0,worker:false,waiting:0,loads:0,lastLoadMs:0,failures:0});
 await h.press(press());
 const after=h.api.stats();
 assert.equal(after.held,1);assert.equal(after.loads,1);assert.equal(after.failures,0);assert.equal(after.worker,false);assert.equal(after.waiting,0);
 assert.ok(Number.isFinite(after.lastLoadMs)&&after.lastLoadMs>=0);
 await h.press(press({mode:'shift',pick:noOsPick}));
 assert.equal(h.api.stats().loads,1,'a held press loads nothing');
 await h.api.prime(range);
 assert.equal(h.api.stats().loads,2,'a prime is a load');assert.equal(h.api.stats().held,1,'of the reading already held');
 const filters=manpowerFilters(range);
 const stopped=register({readReading:async()=>({key:'k',slot:'s',seq:1,days:[],filters,scope:{sites:null}}),
  runner:{run:async op=>{if(op==='respond')return {missing:true};throw Object.assign(new Error('The report thread stopped. Press Refresh.'),{status:503});},status:()=>({worker:true,failures:3,outOfMemory:false,waiting:2})}});
 assert.equal((await call(stopped,press())).status,503);
 assert.deepEqual(stopped.api.stats(),{held:0,worker:true,waiting:2,loads:0,lastLoadMs:0,failures:1});
 const server=fs.readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(server,/const otStepsStats=\(\)=>\{try\{return logBooks\.otSteps\.stats\(\);\}catch\{return null;\}\};/);
 assert.match(server,/performance:\{[^\n]*prebuild:prebuildStats\(\),otSteps:otStepsStats\(\)/);
 const books=fs.readFileSync(new URL('../server/routes/log-book.mjs',import.meta.url),'utf8');
 assert.match(books,/timingSteps,otSteps,reportPrebuild:reportPrebuildRun\}/,'the log books hand the OT steps to the health page');
});

test('misRequestAllowed lets a Reports login POST /api/reports/manpower/ot-steps and refuses one without Reports',()=>{
 const req={path:'/api/reports/manpower/ot-steps',method:'POST'};
 const login=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages,misMobileAccess:[]}});
 assert.equal(misRequestAllowed(login(['Reports']),req),true);
 assert.equal(misRequestAllowed(login(['Vehicle Log Book']),req),false);
});

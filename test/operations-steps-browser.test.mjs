// Owner, 6 Dec 2026: "do the same old way for loading chart also and all the connected report, i left ashamed in front of
// a investor, when the drill down failed to open." The step reports of Operations (Daily Operations Summary, the four
// log book registers, Breakdown, Meter exceptions, Missing / Duplicate, Vehicle-wise trips, Shift comparison, Fleet
// utilisation, Site / Work order, Trends, Scan Review) asked the server at every press. Up to a month of dates they now
// download the reading of the dates once when the report opens and work every step out in the browser, with the same
// arithmetic the server answered with (src/saved-report-steps-answer.mjs), so no press waits for the server. Dates
// longer than a month still ask the server for each step (shared/browser-steps.mjs: the build's limit, not his ruling).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import express from 'express';
import React from 'react';
import {transformWithOxc} from 'vite';
import {PGlite} from '@electric-sql/pglite';
import {registerOperationsSteps} from '../server/routes/operations-steps-api.mjs';
import {OPERATIONS_DAY_STORE_SCHEMA,operationsDayRecords,operationsDayStoreSweep} from '../server/services/operations-day-store.mjs';
import {createStepsEngine,createStepsRunner} from '../server/services/operations-steps-engine.mjs';
import * as operations from '../src/operations-report-model.mjs';
import {STEP_REPORTS,EVERY,hasReportSteps} from '../src/saved-report-steps-model.mjs';
import {stepReport,stepAnswer,stepOpening} from '../src/saved-report-steps-answer.mjs';
import {BROWSER_STEP_DAYS,stepsInBrowser,rangeDayCount} from '../shared/browser-steps.mjs';
import * as loadClock from '../src/report-load-clock.mjs';
import * as filterOptions from '../shared/report-filter-options.mjs';
import {encodeDateRange,parseDateRange} from '../src/date-range-filter.mjs';
import {shiftDisplayName} from '../shared/shift-master.mjs';
import {siteAllowed} from '../shared/log-book-access.mjs';

const SITE='Sasti OC',OTHER='Majri OB',D10='2026-11-10',D11='2026-11-11';
const assets=[{id:'1',door:'V101',site:SITE,group:'TIPPER'},{id:'2',door:'V102',site:SITE,group:'TIPPER'},{id:'3',door:'EX7',site:SITE,group:'EXCAVATOR'},{id:'4',door:'V9',site:OTHER,group:'WATER TANKER'},
 {id:'5',door:'LMV3',site:SITE,group:'LMV'},{id:'6',door:'RIG1',site:SITE,group:'DRILL'}];
const shifts=[{id:'11',site:SITE,name:'Shift A',shiftCode:'A'},{id:'12',site:SITE,name:'Shift B',shiftCode:'B'},{id:'13',site:SITE,name:'Shift C',shiftCode:'C'},{id:'21',site:OTHER,name:'Shift A',shiftCode:'A'}];
const scanCards=[{id:9,status:'pending',scanned_date:D10,card_shift:'I',draft:{bookDate:D10,location:SITE,door:'V101'}},{id:10,status:'posted',scanned_date:D11,card_shift:'II',draft:{bookDate:D11,location:SITE,door:'V102'}}];
const card=(type,date,asset,site,shift,extra={})=>({bookDate:date,location:site,shiftId:shift.id,shiftName:shift.name,assetId:asset.id,door:asset.door,caliberId:'C'+asset.id,employeeName:'SAMPLE '+asset.id,employeeId:'E'+asset.id,
 workOrderContract:'WO-1',openingKmr:100,closingKmr:140,openingHmr:10,closingHmr:16,shiftHours:8,breakdownHours:0,hoursSource:{big:'x'.repeat(50)},
 trips:type==='vehicle'?[{tripCount:2,loadingTime:'06:00',unloadingTime:'06:40'},{tripCount:1,loadingTime:'07:00'}]:[{tripCount:3}],...extra});

// The server with the step routes over a small database: VLB, ELB, LMV and DLB cards of two dates at two sites.
async function setup(t,{scope={sites:null},lane}={}){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_no TEXT,book_type TEXT NOT NULL,book_date DATE NOT NULL,site TEXT NOT NULL,asset_id BIGINT NOT NULL,
   data JSONB NOT NULL,deleted_at TIMESTAMPTZ,revision INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE mis_vlb_batches(id BIGSERIAL PRIMARY KEY,name TEXT,site TEXT,book_date DATE,shift TEXT,stage TEXT,closed_at TIMESTAMPTZ,closure_revision INTEGER NOT NULL DEFAULT 0,deleted_at TIMESTAMPTZ,archived_at TIMESTAMPTZ);
  CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);`+OPERATIONS_DAY_STORE_SCHEMA);
 let n=0;
 const add=async(type,date,asset,site,shift,extra)=>{n++;await db.query('INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data) VALUES($1,$2,$3,$4,$5,$6::jsonb)',['B'+n,type,date,site,Number(asset.id),JSON.stringify(card(type,date,asset,site,shift,extra))]);};
 await add('vehicle',D10,assets[0],SITE,shifts[0]);await add('vehicle',D10,assets[1],SITE,shifts[0],{closingHmr:40});await add('equipment',D10,assets[2],SITE,shifts[1],{breakdownHours:2});
 await add('vehicle',D11,assets[0],SITE,shifts[0],{openingHmr:20});await add('vehicle',D10,assets[3],OTHER,shifts[3]);await add('vehicle',D11,assets[1],SITE,shifts[2],{workOrderContract:'WO-2'});
 // The same vehicle twice in one shift (Missing / Duplicate), an LMV card and a drill card.
 await add('vehicle',D11,assets[0],SITE,shifts[0],{openingKmr:140,closingKmr:150});
 await add('lmv',D10,assets[4],SITE,shifts[0],{openingKmr:10,closingKmr:60});
 await add('dlb',D10,assets[5],SITE,shifts[0],{rigNo:'RIG1',operatorName:'DRILLER',machineOpening:5,machineClosing:11,machineRunning:6,jobs:[],breakdowns:[]});
 for(const shift of ['S1','S2','S3'])await db.query('INSERT INTO mis_vlb_batches(site,book_date,shift,closed_at,closure_revision) VALUES($1,$2,$3,NOW(),1)',[SITE,D10,shift]);
 let masterReads=0,scanReads=0;
 const query=(sql,params)=>db.query(sql,params),pool={connect:async()=>({query,release(){}}),query};
 const app=express();
 const runner=registerOperationsSteps(app,{pool:{query},...(lane?{lane}:{}),protect:[(req,res,next)=>{req.logBookScope=scope;next();}],
  readMasters:async s=>{masterReads++;return {assets:assets.filter(a=>s.sites===null||s.sites.includes(a.site.toLowerCase().replace(' oc',' ob'))),shifts};},
  readScanCards:async()=>{scanReads++;return {cards:scanCards,scanConnected:true};}});
 t.after(()=>runner.close());
 app.use((err,req,res,next)=>res.status(500).json({error:err.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
 const origin=`http://127.0.0.1:${server.address().port}`;
 const get=async(path,params)=>{const r=await fetch(origin+path+'?'+new URLSearchParams({from:D10,to:D11,...params}));return {status:r.status,body:await r.json()};};
 return {pool,runner,origin,step:params=>get('/api/reports/operations/steps',params),reading:params=>get('/api/reports/operations/steps-reading',params),masterReads:()=>masterReads,scanReads:()=>scanReads};
}
// The reading as the browser holds it, from what it downloaded.
const held=body=>({all:operations.normalise(body.records),assets:body.assets||[],shifts:body.shifts||[],cards:body.cards||[],scanConnected:body.scanConnected??null});
const plain=value=>JSON.parse(JSON.stringify(value));
const FILTERS={from:D10,to:D11,site:'',shift:'',asset:'',employee:'',workOrder:'',loading:''};
// One press worked out in the browser, in the shape the server's answer has.
const here=(reading,id,open,filters=FILTERS,monthly=false)=>plain(stepAnswer(reading,stepReport(reading,id,filters,monthly),{id,filters,open:stepOpening(open),options:true}));

test('a report works its steps out in the browser for up to a month of dates; longer dates ask the server',()=>{
 assert.equal(BROWSER_STEP_DAYS,31);
 assert.equal(rangeDayCount('2026-12-01','2026-12-31'),31);
 assert.equal(stepsInBrowser('2026-12-01','2026-12-01'),true);
 assert.equal(stepsInBrowser('2026-12-01','2026-12-31'),true,'a whole month');
 assert.equal(stepsInBrowser('2026-11-30','2026-12-31'),false,'32 days');
 assert.equal(stepsInBrowser('2026-11-01','2027-10-31'),false);
 assert.equal(stepsInBrowser('2026-12-02','2026-12-01'),false,'a To before the From');
 assert.equal(stepsInBrowser('',''),false);assert.equal(stepsInBrowser('x','2026-12-01'),false);
});

test('every press of every step report worked out in the browser is the server’s answer for that press',async t=>{
 const {step,reading}=await setup(t);
 const plainReading=held((await reading({})).body),withCards=held((await reading({cards:'1'})).body);
 let compared=0;
 for(const id of STEP_REPORTS){
  const mine=id==='scans'?withCards:plainReading;
  const same=async(open,params,label,filters=FILTERS,monthly=false)=>{
   const server=await step({id,options:'1',...params});
   assert.equal(server.status,200,id+' '+label+': '+JSON.stringify(server.body));
   const browser=here(mine,id,open,filters,monthly);
   for(const part of ['levels','totals','note','scanConnected','options'])assert.deepEqual(browser[part],server.body[part],id+' · '+label+' · '+part);
   compared++;
   return server.body;
  };
  const first=await same({},{},'Step 1');
  // All sites, a box of one site's date and shift, every category.
  await same({site:EVERY,slot:null,category:null},{openSite:EVERY},'Step 2 of all sites');
  await same({site:EVERY,slot:{key:D10+'|Shift A',siteKey:'sasti ob'},category:{key:EVERY}},{openSite:EVERY,slot:D10+'|Shift A',slotSite:'sasti ob',category:EVERY},'Step 4 of one site inside all sites');
  // A filter narrows the same reading; so does the monthly grouping of Trends.
  await same({},{site:OTHER},'site filter',{...FILTERS,site:OTHER});
  await same({},{shift:'Shift A',asset:'1'},'shift and vehicle filters',{...FILTERS,shift:'Shift A',asset:'1'});
  if(id==='trends')await same({site:EVERY,slot:null,category:null},{openSite:EVERY,monthly:'1'},'monthly',FILTERS,true);
  if(!first.levels.sites.rows.length)continue;
  // Down one site: Step 2, Step 3, Step 4.
  const site=first.levels.sites.rows[0].key;
  const second=await same({site,slot:null,category:null},{openSite:site},'Step 2');
  const line=second.levels.slots.rows[0],slot=line.date+'|'+line.shift;
  const third=await same({site,slot:{key:slot,siteKey:''},category:null},{openSite:site,slot},'Step 3');
  const category=third.levels.categories.rows[0].key;
  const fourth=await same({site,slot:{key:slot,siteKey:''},category:{key:category,label:'x'}},{openSite:site,slot,category},'Step 4');
  assert.ok(fourth.levels.table,id+': Step 4 has its table');
 }
 assert.ok(compared>=14*5,'every step report was compared ('+compared+' presses)');
 // The reports with cards in this database do open down to their table.
 for(const id of ['daily','vehicle','equipment','lmv','dlb','vehicle-trips','shift','utilisation','site','trends','scans'])assert.ok(here(id==='scans'?withCards:plainReading,id,{}).levels.sites.rows.length>0,id+' has site lines');
});

test('the reading for the browser: the step records of the dates in the reading’s order, the masters, and the scanned cards only when asked',async t=>{
 const {reading,pool,masterReads,scanReads}=await setup(t);
 const r=await reading({});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.deepEqual(r.body.records,plain((await operationsDayRecords(pool,{from:D10,to:D11})).records),'the step records, VLB first, each kind by date and id');
 assert.equal(r.body.records.length,9);
 assert.deepEqual(r.body.records.map(x=>x.book_type),['vehicle','vehicle','vehicle','vehicle','vehicle','vehicle','equipment','lmv','dlb']);
 assert.ok(r.body.records.every(x=>!('trips' in x.data)&&!('hoursSource' in x.data)&&typeof x.data.completedTrips==='number'),'cut to what the step reports read, with the trip count worked out');
 assert.deepEqual(r.body.assets,assets);assert.deepEqual(r.body.shifts,shifts);
 assert.deepEqual(r.body.cards,[],'no scanned card unless the Scan Review report asks');assert.equal(r.body.scanConnected,null);assert.equal(scanReads(),0);
 assert.equal(r.body.range,D10+'|'+D11);assert.equal(r.body.withCards,false);
 assert.equal(r.body.stats.records,9);assert.equal(r.body.stats.worker,true,'parsed, cut and written off the main thread');
 const scans=await reading({cards:'1'});
 assert.deepEqual(scans.body.cards,scanCards);assert.equal(scans.body.scanConnected,true);assert.equal(scans.body.withCards,true);assert.equal(scanReads(),1);
 assert.deepEqual(scans.body.records,r.body.records);
 assert.equal(masterReads(),2);
});

test('the reading uses the stored closed days and gives the same records',async t=>{
 const {reading,pool}=await setup(t);
 const live=(await reading({})).body;
 assert.equal(live.stats.stored,0);
 const sweep=operationsDayStoreSweep({pool,now:()=>Date.parse('2026-11-16T10:00:00Z'),log:{error(){}}});
 assert.equal((await sweep.runOnce()).saved,1,'Sasti 10 Nov is locked');
 const stored=(await reading({})).body;
 assert.equal(stored.stats.stored,1);
 assert.deepEqual(stored.records,live.records,'stored and live days together are the same reading');
});

test('the reading keeps to the caller’s sites and refuses dates the browser does not keep',async t=>{
 const {reading}=await setup(t,{scope:{sites:['sasti ob']}});
 const r=await reading({cards:'1'});
 assert.equal(r.status,200);
 assert.equal(r.body.records.length,8);
 assert.ok(r.body.records.every(x=>siteAllowed({sites:['sasti ob']},x.data.location)),'no card of another site');
 assert.ok(!r.body.assets.some(a=>a.site===OTHER));
 const refused=await reading({from:'2026-11-01',to:'2026-12-02'});
 assert.equal(refused.status,400);assert.equal(refused.body.error,'This reading is given for at most 31 days.');
 assert.equal((await reading({from:'2026-11-01',to:'2026-12-01'})).status,200,'31 days are given');
 for(const bad of [{from:'2026-10-31'},{to:'2026-11-09'},{from:'2026-11-31'},{from:'x'}])assert.equal((await reading(bad)).status,400,JSON.stringify(bad));
});

test('people asking for the same dates and sites share one read of the reading; Refresh reads again',async t=>{
 const asked=[];
 const lane={run:(key,compute,options={})=>{asked.push({key,options});return compute();}};
 const {reading}=await setup(t,{lane});
 await reading({});await reading({cards:'1'});await reading({fresh:'1'});
 assert.deepEqual(asked.map(a=>a.options),[{},{},{refresh:true}],'Refresh neither takes a kept reading nor joins one being read');
 assert.equal(asked[0].key,asked[2].key,'the same dates, sites and kind are one read');
 assert.notEqual(asked[0].key,asked[1].key,'the reading with scanned cards is a reading of its own');
 assert.equal(asked[0].key,'operations-steps-reading'+JSON.stringify([D10,D11,null,false]));
});

test('the bytes of the reading are written in the step thread and handed over; without a thread they are written here',async t=>{
 const records=Array.from({length:40},(_,i)=>({id:i+1,book_no:'B'+i,book_type:i%4?'vehicle':'equipment',data:{bookDate:D10,location:i%5?SITE:OTHER,shiftName:'Shift A',assetId:String(i),door:'V'+i,completedTrips:2}}));
 const input={texts:{storedTexts:[JSON.stringify(records)],liveRows:[]},scope:{sites:['sasti ob']},cards:scanCards};
 const runner=createStepsRunner();t.after(()=>runner.close());
 // The worker never keeps a process alive (it is unref'd), so this test keeps the loop running while it waits for it.
 const keep=setInterval(()=>{},20);t.after(()=>clearInterval(keep));
 const made=await runner.run('download',input),local=createStepsEngine().download(input);
 assert.notEqual(made.thread,0,'written by the worker');
 assert.ok(made.body instanceof Uint8Array);
 assert.equal(made.count,32);assert.equal(local.count,32);
 const body=JSON.parse(Buffer.from(made.body).toString('utf8'));
 assert.deepEqual(body,JSON.parse(Buffer.from(local.body).toString('utf8')),'the same bytes either way');
 assert.equal(body.records.length,32);assert.ok(body.records.every(r=>r.data.location===SITE),'cut to the caller’s sites before it is written');
 assert.deepEqual(body.cards,scanCards);
 const worker=readFileSync(new URL('../server/services/operations-steps-worker.mjs',import.meta.url),'utf8');
 assert.ok(worker.includes('parentPort.postMessage({id,result},result?.body instanceof Uint8Array?[result.body.buffer]:[]);'),'handed to the main thread, not copied');
 const noThread=createStepsRunner({useWorker:false});
 assert.equal((await noThread.run('download',input)).thread,0);
 // The engine keeps nothing for a download: no reading is held for presses that will never come.
 const engine=createStepsEngine();engine.download(input);assert.equal(engine.held(),0);
});

// ── The screen ────────────────────────────────────────────────────────────────────────────────────────────────────
const ReportSection=()=>null,SavedReportSteps=()=>null,DayLogbookView=()=>null,TripTimingReport=()=>null,LoadingMachineReport=()=>null,ShiftChartReport=()=>null,PerformanceMarksReport=()=>null,ShiftEdgeReport=()=>null;
const CLOSED_STEPS={site:'',slot:null,category:null};
const nodes=(tree,type)=>{const found=[];const visit=node=>{if(Array.isArray(node))return node.forEach(visit);if(!React.isValidElement(node))return;if(node.type===type)found.push(node);visit(node.props.children);};visit(tree);return found;};
const source=readFileSync(new URL('../src/operations-reports.jsx',import.meta.url),'utf8');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// The Operations screen with its effects run as React runs them (when what they depend on changed), over a fetch that
// keeps every address asked. `answers(url)` gives the JSON of each answer.
async function screen(initial,answers){
 const {code}=await transformWithOxc(source.replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export function','function'),'operations-reports.jsx',{jsx:{runtime:'classic'}});
 const slots=[...initial],refs=[],ran=[],cleanups=[],asked=[];let cursor=0,refAt=0,effectAt=0;
 const useState=init=>{const i=cursor++;if(!(i in slots))slots[i]=typeof init==='function'?init():init;return [slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];};
 const useRef=init=>{const i=refAt++;if(!refs[i])refs[i]={current:init};return refs[i];};
 const useEffect=(effect,deps)=>{const i=effectAt++,before=ran[i];if(before&&deps&&before.length===deps.length&&deps.every((value,k)=>Object.is(value,before[k])))return;ran[i]=deps||null;cleanups[i]?.();cleanups[i]=effect()||null;};
 const fetchImpl=(url,{headers}={})=>{asked.push(String(url));assert.equal(headers.Authorization,'Bearer test');const body=answers(String(url));return Promise.resolve({ok:true,status:200,json:async()=>body});};
 const environment={exportDayLogbooks:request=>request,...operations,...loadClock,...filterOptions,SmartSelect:'select',TripTimingReport,LoadingMachineReport,ShiftChartReport,PerformanceMarksReport,ShiftEdgeReport,SavedReportSteps,DayLogbookView,CLOSED_STEPS,hasReportSteps,stepReport,stepAnswer,stepOpening,stepsInBrowser,React,
  useTimingSteps:()=>({view:null,answered:null,current:false,busy:false,error:'',options:null,totals:null,rows:null,stats:null,startedAt:0,loadMs:0}),servedLoadText:()=>'',stepKind:()=>'',canAskTripException:()=>false,
  encodeDateRange,parseDateRange,monthStartDate:date=>date.slice(0,8)+'01',shiftDisplayName,useCallback:fn=>fn,useRef,useEffect,useMemo:fn=>fn(),useState,fetch:fetchImpl};
 const render=new Function(...Object.keys(environment),code+';return SavedOperationReports')(...Object.values(environment));
 const view=(props={})=>{cursor=0;refAt=0;effectAt=0;return render({session:{token:'test'},reportId:'daily',ReportSection,...props});};
 view.slots=slots;view.asked=asked;
 return view;
}
// The fixture as the reading route sends it.
const stepRecord=(id,type,date,asset,site,shift,extra={})=>({id,book_no:'B'+id,book_type:type,data:{bookDate:date,location:site,shiftId:shift.id,shiftName:shift.name,assetId:asset.id,door:asset.door,employeeName:'SAMPLE '+asset.id,employeeId:'E'+asset.id,
 workOrderContract:'WO-1',openingKmr:100,closingKmr:140,openingHmr:10,closingHmr:16,shiftHours:8,breakdownHours:0,completedTrips:3,...extra}});
const RECORDS=[stepRecord(1,'vehicle',D10,assets[0],SITE,shifts[0]),stepRecord(2,'vehicle',D10,assets[1],SITE,shifts[0]),stepRecord(4,'vehicle',D11,assets[0],SITE,shifts[0]),stepRecord(5,'vehicle',D10,assets[3],OTHER,shifts[3]),stepRecord(3,'equipment',D10,assets[2],SITE,shifts[1]),stepRecord(6,'dlb',D10,assets[5],SITE,shifts[0]),stepRecord(7,'lmv',D10,assets[4],SITE,shifts[0])];
const READING={range:D10+'|'+D11,withCards:false,assets,shifts,scanConnected:null,stats:{records:RECORDS.length},records:RECORDS,cards:[]};
const READING_CARDS={...READING,withCards:true,scanConnected:true,cards:scanCards};
const SERVER_STEP={id:'daily',totals:{logbooks:0,assets:0,trips:0,reportRows:0},note:'',scanConnected:null,options:{site:[],shift:[],asset:[],employee:[],workOrder:[]},levels:{sites:{rows:[],total:null},slots:null,categories:null,table:null,siteLabel:''}};
const answers=url=>url.startsWith('/api/reports/operations/steps-reading?')?(url.includes('cards=1')?READING_CARDS:READING):SERVER_STEP;
const drawn=tree=>nodes(tree,SavedReportSteps)[0];
const expected=(id,open,filters=FILTERS,reading=READING)=>stepAnswer(held(reading),stepReport(held(reading),id,filters,false),{id,filters,open:stepOpening(open)});

for(const reportId of ['vehicle','equipment','lmv','dlb'])test(reportId+' View all categories opens the selected day below Step 2 and closes when a shift is selected',async()=>{
 const view=await screen([{...FILTERS}],answers);
 view({reportId});await wait(150);
 let tree=view({reportId}),steps=drawn(tree);
 const site=steps.props.levels.sites.rows[0].key;
 steps.props.onOpen({site,slot:null,category:null});
 steps=drawn(view({reportId}));
 const line=steps.props.levels.slots.rows[0];
 if(reportId!=='equipment')assert.deepEqual(steps.props.onExportDay(line),{id:reportId,date:line.date,site:line.site,token:'test'});
 steps.props.onViewDay(line);
 tree=view({reportId});
 const full=nodes(tree,DayLogbookView)[0];assert.ok(full);
 assert.equal(full.props.reportId,reportId);assert.equal(full.props.date,line.date);assert.equal(full.props.site,line.site);assert.equal(full.props.token,'test');
 assert.equal(drawn(tree).props.open.slot,null,'skip the shift/category drill-down');
 full.props.onClose();assert.equal(nodes(view({reportId}),DayLogbookView).length,0);
 drawn(view({reportId})).props.onViewDay(line);
 drawn(view({reportId})).props.onOpen({site,slot:{key:line.date+'|'+line.shift,siteKey:''},category:null});
 assert.equal(nodes(view({reportId}),DayLogbookView).length,0);
});

test('a step report downloads its reading once, and no press, filter or other step report asks the server again',async()=>{
 const view=await screen([{...FILTERS}],answers);
 assert.equal(drawn(view()),undefined,'nothing to draw until the reading has come');
 assert.deepEqual(view.asked,['/api/reports/operations/steps-reading?from=2026-11-10&to=2026-11-11'],'one download when the report opens');
 assert.equal(view.slots[3],true,'the loading clock runs');
 await wait(150);
 let steps=drawn(view());
 assert.ok(steps,'the steps are drawn from the reading');
 assert.deepEqual(steps.props.levels,expected('daily',CLOSED_STEPS).levels);
 assert.deepEqual(steps.props.levels.sites.rows.map(r=>r.key).sort(),['majri ob','sasti ob']);
 assert.equal(steps.props.dataReady,true);assert.equal(steps.props.busy,false);
 // Step 2, Step 3 and Step 4, as the steps component presses them.
 const press=open=>{drawn(view()).props.onOpen(open);const tree=view();return drawn(tree);};
 let open={site:'sasti ob',slot:null,category:null};
 steps=press(open);assert.deepEqual(steps.props.levels,expected('daily',open).levels);assert.ok(steps.props.levels.slots.rows.length>0);assert.deepEqual(steps.props.answered,open);
 open={...open,slot:{key:D10+'|Shift A',siteKey:'',date:D10,shift:'Shift A'}};
 steps=press(open);assert.deepEqual(steps.props.levels,expected('daily',open).levels);assert.ok(steps.props.levels.categories.rows.length>0);
 open={...open,category:{key:EVERY,label:'All categories'}};
 steps=press(open);assert.deepEqual(steps.props.levels,expected('daily',open).levels);assert.ok(steps.props.levels.table.rows.length>0,'Step 4 has its lines');
 assert.equal(steps.props.dataReady,true,'every step is ready for print as soon as it is pressed');
 // A filter narrows the same reading; its choices come from the reading too.
 const tree=view(),site=nodes(tree,'select').find(n=>nodes(n,'option').some(o=>o.props.value==='Majri OC'));
 assert.ok(site,'the Site choices come from the reading');
 site.props.onChange({target:{value:'Majri OC'}});
 steps=drawn(view());assert.deepEqual(steps.props.levels.sites.rows.map(r=>r.key),['majri ob']);
 site.props.onChange({target:{value:''}});
 // Another step report uses the reading already downloaded, and starts at its Step 1.
 steps=drawn(view({reportId:'vehicle'}));
 assert.deepEqual(steps.props.levels,expected('vehicle',CLOSED_STEPS).levels);assert.deepEqual(steps.props.open,CLOSED_STEPS);
 steps=drawn(view({reportId:'utilisation'}));assert.deepEqual(steps.props.levels,expected('utilisation',CLOSED_STEPS).levels);
 assert.equal(view.asked.length,1,'still the one download: '+view.asked.slice(1).join(', '));
 assert.ok(!view.asked.some(url=>url.startsWith('/api/reports/operations/steps?')),'no press asked the server for a step');
});

test('Scan Review downloads its reading with the scanned cards; Refresh reads again on the server too',async()=>{
 const view=await screen([{...FILTERS}],answers);
 view({reportId:'scans'});
 assert.deepEqual(view.asked,['/api/reports/operations/steps-reading?from=2026-11-10&to=2026-11-11&cards=1']);
 await wait(150);
 let steps=drawn(view({reportId:'scans'}));
 assert.deepEqual(steps.props.levels,expected('scans',CLOSED_STEPS,FILTERS,READING_CARDS).levels);
 assert.ok(steps.props.levels.sites.rows.length>0,'the scanned cards are counted');
 // A reading without the scanned cards is never drawn as Scan Review, nor the other way round: each waits for its own.
 assert.equal(drawn(view({reportId:'daily'})),undefined,'Daily waits for its own reading');
 assert.equal(view.asked.length,2);assert.equal(view.asked[1],'/api/reports/operations/steps-reading?from=2026-11-10&to=2026-11-11');
 await wait(150);
 assert.ok(drawn(view({reportId:'daily'})));
 // Refresh: the reading is read again, on the server too.
 nodes(view({reportId:'daily'}),'button').find(n=>n.props.children==='Refresh').props.onClick();
 view({reportId:'daily'});
 assert.equal(view.asked.length,3);assert.equal(view.asked[2],'/api/reports/operations/steps-reading?from=2026-11-10&to=2026-11-11&fresh=1');
 await wait(150);
 assert.equal(drawn(view({reportId:'daily'})).props.dataReady,true);
});

test('other dates read the reading again, and the steps on screen wait, not ready, until it has come',async()=>{
 const view=await screen([{...FILTERS}],answers);
 view();await wait(150);
 const steps=drawn(view());
 steps.props.recordDateFilter.onChange(encodeDateRange(D10,D10));
 const waiting=drawn(view());
 assert.ok(waiting,'the steps stay on screen');assert.equal(waiting.props.dataReady,false,'not ready for print until the reading of the new dates has come');
 assert.deepEqual(view.asked.slice(1),['/api/reports/operations/steps-reading?from=2026-11-10&to=2026-11-10']);
 await wait(150);
 assert.equal(drawn(view()).props.dataReady,true);
});

test('dates longer than a month ask the server for each step and download no reading',async()=>{
 const long={...FILTERS,from:'2026-11-01',to:'2026-12-05'};
 const view=await screen([long],answers);
 view();
 assert.equal(view.asked.length,1);
 assert.match(view.asked[0],/^\/api\/reports\/operations\/steps\?id=daily&from=2026-11-01&to=2026-12-05&options=1/);
 await wait(20);
 let steps=drawn(view());
 assert.equal(steps.props.levels,view.slots[8].result.levels,'the steps draw the server’s answer');
 steps.props.onOpen({site:'sasti ob',slot:null,category:null});
 view();
 assert.equal(view.asked.length,2,'a press asks the server');assert.match(view.asked[1],/openSite=sasti\+ob/);
 assert.ok(!view.asked.some(url=>url.includes('steps-reading')),'no reading is downloaded for dates the browser does not keep');
 // Back within a month: the reading is downloaded and the server is asked no more.
 await wait(20);
 drawn(view()).props.recordDateFilter.onChange(encodeDateRange('2026-11-10','2026-11-11'));
 view();
 assert.equal(view.asked.at(-1),'/api/reports/operations/steps-reading?from=2026-11-10&to=2026-11-11');
 await wait(150);
 const count=view.asked.length;
 drawn(view()).props.onOpen({site:'sasti ob',slot:null,category:null});view();
 assert.equal(view.asked.length,count,'pressing asks nothing again');
});

test('the screen says so in its source: the reading address, the limit and the loading clock',()=>{
 assert.ok(source.includes("import {stepReport,stepAnswer,stepOpening} from './saved-report-steps-answer.mjs';"));
 assert.ok(source.includes("import {stepsInBrowser} from '../shared/browser-steps.mjs';"));
 assert.ok(source.includes('const here=hasReportSteps(id)&&stepsInBrowser(filters.from,filters.to);'));
 assert.ok(source.includes("?'/api/reports/operations/steps-reading?'+new URLSearchParams({from,to,...(parts===STEP_PARTS_CARDS?{cards:'1'}:{}),...(fresh?{fresh:'1'}:{})})"));
 assert.ok(source.includes('{here&&busy&&<LoadClock reading={loadReading} days={days} parts={parts}/>}'),'the loading clock runs while the reading is downloaded');
 assert.ok(source.includes('{stepped&&!here&&step.busy&&!step.current&&<StepClock startedAt={step.startedAt}/>}'),'the server clock only when the server is asked');
 assert.ok(source.includes('{!stepped&&!served&&data&&!isStepParts(data.readParts)&&valid&&!error&&<>'),'a step reading is never drawn by a report without steps');
 // The server engine answers with the same arithmetic, so the two can never give different lines.
 const engine=readFileSync(new URL('../server/services/operations-steps-engine.mjs',import.meta.url),'utf8');
 assert.ok(engine.includes("import {stepReport,stepAnswer} from '../../src/saved-report-steps-answer.mjs';"));
 assert.ok(engine.includes('built=stepReport(reading,id,filters,monthly);'));
 assert.ok(engine.includes('return {...stepAnswer(reading,reportOf(reading,id,filters,monthly),{id,filters,open,options}),stats:reading.stats,thread:threadId};'));
});

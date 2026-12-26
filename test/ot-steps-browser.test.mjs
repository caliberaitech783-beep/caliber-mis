// OT & Multiple Duties works its steps out in the browser again (owner, 6 Dec 2026: "do the same old way for loading chart
// also and all the connected report", after a drill-down did not open in front of a visitor): the screen
// (src/manpower-reports.jsx) downloads the OT reading of its dates once (view=ot&parts=steps) and every press is answered
// from it by src/ot-steps-browser.mjs, with the step model the server's step thread answers with (shared/ot-steps.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {transformWithOxc} from 'vite';
import {otAnswerHere,readOtResolutions} from '../src/ot-steps-browser.mjs';
import {otStepsStub} from './helpers/ot-steps-stub.mjs';
import {createOtStepsEngine} from '../server/services/ot-steps-engine.mjs';
import {OT_STEP_FIELDS,noOtPick,noOsPick} from '../shared/ot-steps.mjs';
import {SortableHeader,sortRowsBlanksLast} from './helpers/sortable-table-stub.mjs';
import {TableSmartPrint} from './helpers/smart-print-stub.mjs';
import {compactLogBookLabel} from '../shared/log-book-labels.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import * as filterOptions from '../shared/report-filter-options.mjs';
import * as otUnits from '../src/ot-duty-units.mjs';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const filters={from:'2026-11-01',to:'2026-11-02',site:'',shift:'',batch:'',employee:'',asset:''};
const duty=(key,date,shift,flag,site='Jayant OC',siteKey='jayant ob',book='VLB')=>({id:key+date+shift,date,shift,site,siteKey,employeeKey:key,employeeId:key,caliberCode:'C'+key,employeeName:'Driver '+key,category:'Volvo Driver',equipment:book==='ELB'?'Excavators':'Volvo Tippers',doors:'V'+key,makeModel:'Volvo FMX',logBooks:[book],logBook:book,flag,flagLabel:flag,others:'',hours:8,trips:5,books:'CARD-'+key+'-'+date+'-'+shift,batches:'B'});
// E1: red, Shift A + Shift B on 01-11. E3: a REVIEW duty on 02-11 Shift A, and a normal Shift C the night before.
// O1: an operator on an ELB, orange (Shift A + Shift C). S1 at Sasti OC.
const otDuties=[duty('E1','2026-11-01','S1','red'),duty('E1','2026-11-01','S2','red'),duty('E3','2026-11-01','S3','normal'),duty('E3','2026-11-02','S1','review'),
 duty('O1','2026-11-02','S1','orange','Jayant OC','jayant ob','ELB'),duty('O1','2026-11-02','S3','orange','Jayant OC','jayant ob','ELB'),duty('S1','2026-11-01','S1','normal','Sasti OC','sasti ob')];
const event=(id,key,severity,shifts,book='VLB')=>({id,employeeKey:key,siteKey:'jayant ob',site:'Jayant OC',severity,reason:severity.toUpperCase(),logBook:book,logBooks:[book],shifts,combinedHours:16,books:'CARD'});
// The whole OT answer of the dates, with the lists the steps never read.
const whole={filters:{from:'2026-11-01',to:'2026-11-02'},generatedAt:'2026-11-28T10:00:00.000Z',
 ot:[event('c1','E1','red','2026-11-01 S1; 2026-11-01 S2'),event('c2','E3','review','2026-11-02 S1'),event('c3','O1','orange','2026-11-02 S1; 2026-11-02 S3','ELB')],otDuties,
 otSites:[{site:'Jayant OC',siteKey:'jayant ob'},{site:'Sasti OC',siteKey:'sasti ob'}],attendanceSites:[{site:'Jayant OC',siteKey:'jayant ob'}],
 attendanceEquipment:[{id:'ae1'}],attendanceShifts:[{siteKey:'jayant ob',date:'2026-11-01',shift:'S1'}],hrChanges:[{id:'h1'}],
 exceptions:[{id:'x',date:'2026-11-01',site:'Sasti OC',siteKey:'sasti ob',shift:'S1',logBook:'VLB',reason:'Equipment master match is missing.'}],notes:['How the OT is counted.'],
 options:{sites:['Jayant OC','Sasti OC'],shifts:['S1','S2','S3'],assets:[],employees:[],batches:[]}};
// What the browser downloads: only what the steps read (view=ot&parts=steps), as it arrives (JSON).
const payload=JSON.parse(JSON.stringify(Object.fromEntries(OT_STEP_FIELDS.filter(field=>field in whole).map(field=>[field,whole[field]]))));
const resolution={dutyKey:'E32026-11-02S1',date:'2026-11-02',valid:true,outcome:'separate-duties-verified',reason:'Checked the papers.',evidence:'Roster',by:'mis',at:'2026-11-03T05:00:00.000Z'};

test('the reading a browser downloads holds what the steps read and none of the attendance lists',()=>{
 assert.deepEqual(Object.keys(payload),['filters','otDuties','ot','otSites','attendanceSites','exceptions','notes','options','generatedAt']);
 for(const gone of ['attendanceEquipment','attendanceShifts','hrChanges'])assert.ok(!(gone in payload),gone+' is not downloaded');
});

test('a press worked out in the browser is the answer the server step thread gives for the same press',()=>{
 const engine=createOtStepsEngine({join:()=>whole});
 const days=[{date:'2026-11-01',json:'{}'},{date:'2026-11-02',json:'{}'}];
 const resolved=[[resolution.dutyKey,resolution]];
 const open={...noOtPick,siteKey:'jayant ob'};
 const presses=[
  {mode:'dates',pick:{...noOtPick}},
  {mode:'dates',pick:open},
  {mode:'dates',pick:{...open,filter:'Volvo Tippers'}},
  {mode:'dates',pick:{...open,scope:true,date:'2026-11-02',shift:'S1',equipment:'*'},resolved},
  {mode:'dates',pick:{...open,scope:true,date:'2026-11-01',shift:'S1',equipment:'Volvo Tippers',flag:'red'}},
  {mode:'dates',pick:{...noOtPick,siteKey:'*',scope:true}},
  {mode:'dates',logBook:'ELB',pick:open},
  {mode:'dates',logBook:'VLB',pick:{...open,scope:true,date:'2026-11-01',shift:'',equipment:'*'}},
  {mode:'dates',site:'Sasti OC',pick:{...noOtPick}},
  {mode:'dates',pick:open,exceptions:true},
  {mode:'dates',pick:open,dayFile:true,resolved},
  {mode:'dates',pick:open,linked:'E32026-11-02S1'},
  {mode:'dates',pick:open,linked:'nobody'},
  {mode:'shift',pick:{...noOsPick}},
  {mode:'shift',pick:{...noOsPick,siteKey:'jayant ob'}},
  {mode:'shift',pick:{...noOsPick,siteKey:'jayant ob',shift:'S1',flag:'red'}},
  {mode:'shift',pick:{...noOsPick,siteKey:'jayant ob',shift:'S1',flag:'red',equipment:'Volvo Tippers',driver:'E1|jayant ob'}},
  {mode:'shift',logBook:'ELB',pick:{...noOsPick,siteKey:'*',shift:'S3'}},
  {mode:'shift',site:'Jayant OC',pick:{...noOsPick},exceptions:true}];
 let compared=0;
 for(const press of presses){
  const {site='',logBook='',resolved:done,...rest}=press;
  const served=engine.loadAnswer({key:'k',slot:'s',seq:1,days,filters:whole.filters,scope:{sites:null},
   press:{...rest,from:'2026-11-01',to:'2026-11-02',site,logBook,...(done&&press.mode==='dates'?{resolved:done}:{})}});
  const here=otAnswerHere(payload,{filters:{...filters,site},logBook,resolved:done||[],...rest});
  assert.deepEqual(JSON.parse(JSON.stringify(here)),JSON.parse(new TextDecoder().decode(served.body)),JSON.stringify(press));
  compared++;
 }
 assert.equal(compared,presses.length);
 // The presses are not all the same answer: a site opens its date table, a resolved REVIEW row carries its resolution.
 const step2=otAnswerHere(payload,{filters,mode:'dates',pick:open});
 assert.equal(step2.view.siteKey,'jayant ob');
 const drivers=otAnswerHere(payload,{filters,mode:'dates',pick:{...open,scope:true,date:'2026-11-02',shift:'S1',equipment:'*'},resolved});
 assert.ok(JSON.stringify(drivers).includes('Checked the papers.'),'the resolution is on its row');
 assert.deepEqual(otAnswerHere(payload,{filters,mode:'dates',pick:open,linked:'E32026-11-02S1'}).linked.map(r=>r.id),['E32026-11-01S3','E32026-11-02S1']);
 assert.equal(otAnswerHere(payload,{filters:{...filters,site:'Sasti OC'},mode:'dates',pick:noOtPick,exceptions:true}).exceptions.length,1);
 assert.deepEqual([step2.generatedAt,step2.notes],['2026-11-28T10:00:00.000Z',['How the OT is counted.']]);
});

test('the resolved REVIEW rows are read apart: only the valid ones, by duty',async()=>{
 const calls=[];
 const fetchImpl=async(url,init)=>{calls.push([String(url),init.headers.Authorization]);return {ok:true,json:async()=>({resolutions:[resolution,{...resolution,dutyKey:'changed',valid:false}]})};};
 assert.deepEqual(await readOtResolutions({from:'2026-11-01',to:'2026-11-02',token:'T',fetchImpl}),[[resolution.dutyKey,resolution]]);
 assert.deepEqual(calls,[['/api/reports/ot-review/resolutions?from=2026-11-01&to=2026-11-02','Bearer T']]);
 // A read that is refused marks no row; the steps are still drawn.
 assert.deepEqual(await readOtResolutions({from:'2026-11-01',to:'2026-11-02',token:'T',fetchImpl:async()=>({ok:false,json:async()=>({error:'no'})})}),[]);
});

// The screen, rendered without React (as test/ot-shift-drivers.test.mjs does), with the hook stood in by its own arithmetic.
const ReportSection=()=>null,OtReviewDialog=()=>null;
const nodes=(tree,type)=>{const found=[];const visit=node=>{if(Array.isArray(node))return node.forEach(visit);if(!React.isValidElement(node))return;if(node.type===type)found.push(node);visit(node.props.children);};visit(tree);return found;};
const source=readFileSync(new URL('../src/manpower-reports.jsx',import.meta.url),'utf8');
// effects: run each effect when its dependencies change, as React does; otherwise no effect runs.
async function screen(initial,{effects=false,...extra}={}){
 const {code}=await transformWithOxc(source.replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export function','function'),'manpower-reports.jsx',{jsx:{runtime:'classic'}});
 const slots=[...initial],ran=[],refs=[];let cursor=0,effectAt=0,refAt=0;
 const useEffect=(effect,deps)=>{const i=effectAt++,before=ran[i];if(before&&deps&&before.length===deps.length&&deps.every((value,k)=>Object.is(value,before[k])))return;ran[i]=deps||null;effect();};
 const environment={...filterOptions,...otUnits,TableSmartPrint,ActionsTable:({exportTitle,printTitle,recordDateFilter,preserveColumnOrder,showRowNumbers,...rest})=>React.createElement('table',rest),SortableHeader,sortRowsBlanksLast,StepBackButton:()=>null,OtherSiteDuties:()=>null,compactLogBookLabel,canonicalSiteName,OPERATIONAL_START:'2026-11-01',monthStartDate:d=>d.slice(0,8)+'01',React,
  OtReviewDialog,useRef:effects?initial=>refs[refAt++]||={current:initial}:()=>({current:null}),useEffect:effects?useEffect:()=>{},useMemo:fn=>fn(),useState:init=>{const i=cursor++;if(!(i in slots))slots[i]=typeof init==='function'?init():init;return [slots[i],value=>slots[i]=typeof value==='function'?value(slots[i]):value];},...extra};
 const render=new Function(...Object.keys(environment),code+';return ManpowerReports')(...Object.values(environment));
 const view=(props={})=>{cursor=0;effectAt=0;refAt=0;return render({session:{token:'test'},reportId:'ot',onSelect:()=>{},ReportSection,...props});};
 view.slots=slots;
 return view;
}
const blank={key:'',data:null,error:''},closed={siteKey:'',filter:'',scope:false,date:'',shift:'',equipment:'',flag:''};
// State slots: filters, data, error, busy, refresh, options, autoHide, filtersOpen, logBook, tally, driverOpen, pick, otPick,
// mpPick, rcPick, pfPick, mpCards, stepSorts, the OT sub-tab and its Shift-wise steps.
const DATA=1,OT_PICK=12;
const slotsFor=({otPick=closed,logBook='',otMode='',data=null}={})=>[filters,data,'',false,0,{},false,false,logBook,blank,'',undefined,otPick,undefined,undefined,undefined,undefined,{},otMode];
// The hook's arithmetic on the reading the test holds; every call of the hook is written down.
const recorder=(answer=otStepsStub(()=>payload))=>{const asked=[];const hook=args=>{asked.push(args);return answer(args);};hook.asked=asked;hook.asks=answer.asks;return hook;};
const section=(tree,category)=>nodes(tree,ReportSection).find(n=>n.props.category===category)?.props;
const categories=tree=>nodes(tree,ReportSection).map(n=>n.props.category);
const otQuery=new URLSearchParams({...filters,site:'',view:'ot',parts:'steps'}).toString();

test('the OT tab reads its reading once, and no press asks the server again',async()=>{
 const fetched=[];
 // The hook as it is: it answers from the reading the screen hands it.
 const asked=[],useOtSteps=args=>{asked.push(args);return otStepsStub(()=>args.reading)(args);};
 const fetch=url=>{fetched.push(String(url));return Promise.resolve({ok:true,json:async()=>payload});};
 const view=await screen(slotsFor(),{effects:true,fetch,useOtSteps});
 view();
 assert.deepEqual(fetched,['/api/reports/manpower?'+otQuery],'one read: the OT answer of the dates with only what the steps read, for every site');
 assert.equal(asked.at(-1).reading,null,'no step before the reading has come');
 assert.deepEqual(categories(view()),[]);
 assert.ok(nodes(view(),'p').some(n=>n.props.role==='status'),'it says it is loading');
 await tick();await tick();
 // The reading has come: every step from here is worked out from it.
 assert.deepEqual(categories(view()),['manpower-ot-sites'],'Step 1');
 const last=asked.at(-1);
 assert.equal(last.reading,payload,'the hook is handed the reading itself');
 assert.deepEqual([last.enabled,last.mode,last.logBook,last.token,last.filters.from,last.filters.to],[true,'dates','','test','2026-11-01','2026-11-02']);
 view.slots[OT_PICK]={...closed,siteKey:'jayant ob'};
 assert.deepEqual(categories(view()),['manpower-ot-sites','manpower-ot-dates'],'Step 2 opens under Step 1');
 view.slots[OT_PICK]={...closed,siteKey:'jayant ob',scope:true,date:'2026-11-01',shift:'S1',equipment:'*'};
 assert.ok(categories(view()).includes('manpower-ot-drivers'),'down to the drivers');
 view.slots[18]='shift';
 assert.ok(categories(view()).length>0,'Shift-wise OT drivers, from the same reading');
 assert.deepEqual(fetched.filter(url=>url.startsWith('/api/reports/manpower?')),['/api/reports/manpower?'+otQuery],'no press read the report again');
 assert.deepEqual(fetched.filter(url=>url.includes('ot-steps')),[],'no press asked the server for a step');
 // The month and year counts of the site opened are read beside the steps, as before (its columns say Checking… until
 // they come); no step waits for them.
 assert.deepEqual(fetched.filter(url=>!url.startsWith('/api/reports/manpower?')),['/api/reports/manpower/ot-drivers?site=jayant+ob&to=2026-11-02']);
 // Refresh reads the reading again, and on the server too (fresh=1): the lane's kept answer may be from before a card was saved.
 view.slots[4]=1;view();
 assert.deepEqual(fetched.filter(url=>url.startsWith('/api/reports/manpower?')),['/api/reports/manpower?'+otQuery,'/api/reports/manpower?'+otQuery+'&fresh=1']);
 // Other dates after a Refresh are an ordinary read again: only the read Refresh itself starts asks fresh.
 view.slots[0]={...filters,to:'2026-11-03'};view();
 assert.equal(fetched.filter(url=>url.startsWith('/api/reports/manpower?')).at(-1),'/api/reports/manpower?'+new URLSearchParams({...filters,to:'2026-11-03',site:'',view:'ot',parts:'steps'}).toString());
 view.slots[0]=filters;
 // Every other tab leaves the OT steps off.
 const other=await screen([filters,null,'',false,0,{}],{fetch:()=>new Promise(()=>{}),useOtSteps});
 other({reportId:'attendance'});
 assert.deepEqual([asked.at(-1).enabled,asked.at(-1).reading],[false,null]);
});

test('a reading of other dates or filters is never handed to the steps',async()=>{
 const useOtSteps=recorder();
 const stale=await screen(slotsFor({data:{query:new URLSearchParams({...filters,from:'2026-11-05',to:'2026-11-06',site:'',view:'ot',parts:'steps'}).toString(),payload}}),{useOtSteps});
 stale();
 assert.equal(useOtSteps.asked.at(-1).reading,null);
 const current=await screen(slotsFor({data:{query:otQuery,payload}}),{useOtSteps});
 current();
 assert.equal(useOtSteps.asked.at(-1).reading,payload);
 // The Site selection narrows the steps and reads nothing again: the reading is of every site of the login.
 const site=await screen([{...filters,site:'Sasti OC'},{query:otQuery,payload},'',false,0,{}],{useOtSteps});
 site();
 assert.equal(useOtSteps.asked.at(-1).reading,payload);
});

test('an answer worked out for another sub-tab or log book is not drawn as this one',async()=>{
 const stub=otStepsStub(()=>payload);
 const other=args=>({...stub({...args,mode:'dates',logBook:'VLB'}),busy:true});
 const shift=await screen(slotsFor({otMode:'shift'}),{useOtSteps:other});
 assert.deepEqual(categories(shift()),[],'a Date by shift answer: Shift-wise shows none of it');
 const dates=await screen(slotsFor({logBook:''}),{useOtSteps:other});
 const books=nodes(dates(),'div').find(n=>n.props['aria-label']==='Log book');
 assert.deepEqual(nodes(books,'button').filter(n=>n.props['aria-pressed']).map(n=>n.props.children),['VLB'],'the log book shown is the one the steps were worked out for');
 assert.match(section(dates(),'manpower-ot-sites').title,/ · VLB$/);
});

test('the Dhruv files take the lines of Step 2 from the reading',async()=>{
 const useOtSteps=recorder(),files=[];
 const view=await screen(slotsFor({otPick:{...closed,siteKey:'jayant ob'}}),{useOtSteps,fetch:()=>{throw new Error('no server read');},downloadOtDayFile:file=>{files.push(file);return {name:'x.xlsx'};}});
 const dhruv=section(view(),'manpower-ot-dates').extraExports;
 assert.deepEqual(dhruv.map(d=>d.label),['Dhruv-1','Dhruv-2']);
 assert.deepEqual(await dhruv[1].run(),{name:'x.xlsx'});
 const ask=useOtSteps.asks[0];
 assert.deepEqual([ask.mode,ask.logBook,ask.dayFile,ask.pick.siteKey,ask.pick.filter],['dates','',true,'jayant ob','']);
 assert.deepEqual(files.map(f=>[f.mode,f.lines.map(r=>r.id),f.dates,f.siteLabel,f.allSites,f.from,f.to]),
  [['dhruv-2',otDuties.filter(r=>r.siteKey==='jayant ob').map(r=>r.id),['2026-11-01','2026-11-02'],'Jayant OC',false,'2026-11-01','2026-11-02']]);
});

test('the review dialog opens with the linked duties of its row, and a resolution reads the resolutions again',async()=>{
 const useOtSteps=recorder();
 const view=await screen(slotsFor({otPick:{...closed,siteKey:'jayant ob',scope:true,date:'2026-11-02',shift:'S1',equipment:'*'}}),{useOtSteps,fetch:()=>{throw new Error('no server read');}});
 const drivers=section(view(),'manpower-ot-drivers'),row=drivers.rows.find(r=>r.flag==='review');
 assert.equal(nodes(view(),OtReviewDialog).length,0);
 drivers.columns.find(c=>c.key==='resolve').render(row).props.onClick();
 assert.deepEqual([useOtSteps.asks[0].linked,useOtSteps.asks[0].mode],[row.id,'dates']);
 await tick();
 const dialog=nodes(view(),OtReviewDialog)[0];
 assert.equal(dialog.props.row.id,row.id);
 assert.deepEqual(dialog.props.lines.map(r=>r.id),['E32026-11-01S3','E32026-11-02S1'],'the same driver a day either side');
 const before=useOtSteps.asked.at(-1).again;
 dialog.props.onResolved();
 view();
 assert.equal(useOtSteps.asked.at(-1).again,before+1,'the resolutions are read again, so the row carries its resolution');
});

test('the list for the MIS team is worked out when it is opened',async()=>{
 const useOtSteps=recorder();
 const view=await screen(slotsFor(),{useOtSteps});
 const line=()=>nodes(view(),'details').find(n=>n.props.className==='mp-notes mp-review');
 assert.equal(nodes(line(),'summary')[0].props.children.join(''),'1 saved card needs correction (list for the MIS team)','the count comes with every answer');
 assert.equal(nodes(line(),ReportSection).length,0,'the list is not worked out until asked');
 assert.equal(useOtSteps.asked.at(-1).exceptions,false);
 line().props.onToggle({currentTarget:{open:true}});
 assert.deepEqual(nodes(line(),ReportSection).map(n=>[n.props.category,n.props.rows.map(r=>r.id)]),[['manpower-review',['x']]]);
 assert.equal(useOtSteps.asked.at(-1).exceptions,true);
});

test('the screen uses the browser steps, and the hook answers as the screen draws',()=>{
 assert.match(source,/import \{useOtSteps\} from '\.\/ot-steps-browser\.mjs';/);
 assert.doesNotMatch(source,/ot-steps-client|askOtSteps|otStepsBody/,'no press of the screen asks the server for a step');
 assert.match(source,/reportId==='ot'\?\{\.\.\.filters,site:'',view:'ot',parts:'steps'\}/,'the reading: every site of the login, only what the steps read');
 assert.match(source,/if\(!valid\|\|sheetCheck\)\{setBusy\(false\)/,'the OT tab reads its reading with the page');
 assert.match(source,/const fresh=otTab&&lastRefresh\.current!=null&&lastRefresh\.current!==refresh;lastRefresh\.current=refresh;/,'only the read Refresh starts, and only on the OT tab');
 assert.match(source,/fetch\(source\+\(fresh\?'&fresh=1':''\),/);
 const route=readFileSync(new URL('../server/routes/manpower-report-api.mjs',import.meta.url),'utf8');
 assert.match(route,/const forSteps=req\.query\.parts==='steps',fresh=forSteps&&req\.query\.fresh==='1';/,'fresh is taken only with parts=steps');
 assert.match(route,/readOtWeeks\(fresh\?\{query,logBookScope:req\.logBookScope\}:req,filters,timing,\{forSteps,fresh\}\)/,'the lane key leaves fresh out');
 assert.match(route,/\},reading\|\|forSteps\|\|otherSite\?\{refresh:fresh\}:\{\}\);/,'a fresh read takes neither the kept answer nor a read already running');
 const hook=readFileSync(new URL('../src/ot-steps-browser.mjs',import.meta.url),'utf8');
 assert.match(hook,/busy:false,error:''/,'never busy: nothing is waited for');
 assert.doesNotMatch(hook,/ot-steps'|method:'POST'/,'the hook posts nothing');
});

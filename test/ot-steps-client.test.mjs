// OT & Multiple Duties asks the server for the steps on screen (Stage 2b of "every report ready at 4 a.m.", 4 Dec 2026):
// src/ot-steps-client.mjs, and the screen (src/manpower-reports.jsx) that no longer downloads the whole OT answer of the
// dates (about 143 MB on live for a month of every site).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {transformWithOxc} from 'vite';
import {otStepsBody,askOtSteps,createOtAsker,otFiltersKey} from '../src/ot-steps-client.mjs';
import {otStepsStub,otAskStub} from './helpers/ot-steps-stub.mjs';
import {SortableHeader,sortRowsBlanksLast} from './helpers/sortable-table-stub.mjs';
import {TableSmartPrint} from './helpers/smart-print-stub.mjs';
import {compactLogBookLabel} from '../shared/log-book-labels.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import * as filterOptions from '../shared/report-filter-options.mjs';
import * as otUnits from '../src/ot-duty-units.mjs';

const F={from:'2026-11-01',to:'2026-11-30',site:'Jayant OC',shift:'S1',batch:'',employee:'',asset:'V12'};

// A fetch whose answers the test hands out one by one.
function fakeFetch(){
 const calls=[];
 const fetchImpl=(url,init)=>new Promise((resolve,reject)=>{
  const call={url,init,body:JSON.parse(init.body),aborted:false,
   answer:(status,body)=>resolve({ok:status<400,status,json:async()=>body}),fail:reject};
  init.signal?.addEventListener('abort',()=>{call.aborted=true;reject(Object.assign(new Error('aborted'),{name:'AbortError'}));});
  calls.push(call);
 });
 return {calls,fetchImpl};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('the body carries the dates, filters, mode, log book and pick, and asks options once per filters',async()=>{
 assert.deepEqual(otStepsBody({filters:F,mode:'shift',logBook:'VLB',pick:{siteKey:'jayant ob',shift:'S1'}}),
  {from:'2026-11-01',to:'2026-11-30',filters:{site:'Jayant OC',shift:'S1',batch:'',employee:'',asset:'V12'},mode:'shift',logBook:'VLB',pick:{siteKey:'jayant ob',shift:'S1'}});
 const extras=otStepsBody({filters:F,mode:'dates',options:true,fresh:true,exceptions:true,dayFile:true,linked:'E12026-11-02S1'});
 assert.deepEqual([extras.mode,extras.logBook,extras.pick,extras.options,extras.fresh,extras.exceptions,extras.dayFile,extras.linked],['dates','',{},true,true,true,true,'E12026-11-02S1'],'each extra only when asked');
 assert.equal(otStepsBody({filters:F,mode:'what'}).mode,'dates','Date by shift unless Shift-wise is asked');
 const {calls,fetchImpl}=fakeFetch();
 const asked=askOtSteps({mode:'dates'},{token:'T',fetchImpl});
 await tick();
 assert.deepEqual([calls[0].url,calls[0].init.method,calls[0].init.headers.Authorization],['/api/reports/manpower/ot-steps','POST','Bearer T']);
 calls[0].answer(200,{view:{mode:'dates'}});
 assert.deepEqual(await asked,{view:{mode:'dates'}});
 const refused=askOtSteps({},{token:'T',fetchImpl});
 await tick();calls[1].answer(503,{error:'The report reading could not be kept. Press Refresh.'});
 await assert.rejects(refused,/Press Refresh/,'the server’s words reach the screen');
 // The filter choices are asked by the first press of the dates and filters, and again after Refresh.
 let clock=0;
 const asker=createOtAsker({ask:(b,o)=>askOtSteps(b,{...o,fetchImpl}),now:()=>clock});
 const at=async(i,press,answer={view:{},options:{sites:['Jayant OC']}},took=0)=>{const kept=asker.press({token:'T',...press});await tick();clock+=took;calls[i].answer(200,answer);return kept;};
 assert.equal(await at(2,{filters:F,mode:'dates',pick:{},reload:0},undefined,7),true);
 assert.deepEqual([calls[2].body.options,calls[2].body.fresh],[true,undefined],'the first press asks the filter choices');
 assert.equal(asker.state.loadMs,7,'the time of opening the report');
 await at(3,{filters:F,mode:'dates',pick:{siteKey:'jayant ob'},reload:0},{view:{}},2);
 assert.equal(calls[3].body.options,undefined,'a step of the same filters does not ask again');
 assert.deepEqual([asker.state.options,asker.state.loadMs],[{sites:['Jayant OC']},7],'the choices and the opening time stay');
 const half={...F,to:'2026-11-15'};
 await at(4,{filters:half,mode:'dates',pick:{},reload:0});
 assert.equal(calls[4].body.options,true,'new dates ask again');
 await at(5,{filters:half,mode:'dates',pick:{},reload:1});
 assert.deepEqual([calls[5].body.fresh,calls[5].body.options],[true,true],'Refresh reads the dates again and asks the choices');
 await at(6,{filters:half,mode:'shift',pick:{},reload:1},{view:{}});
 assert.deepEqual([calls[6].body.fresh,calls[6].body.options],[undefined,undefined],'once answered, neither is asked again');
 // A press that asked the choices and was stopped leaves them to the next press.
 const stopped=asker.press({token:'T',filters:F,mode:'dates',pick:{},reload:1});await tick();
 const next=asker.press({token:'T',filters:F,mode:'dates',pick:{siteKey:'jayant ob'},reload:1});await tick();
 assert.equal(calls[7].aborted,true);assert.equal(calls[8].body.options,true);
 calls[8].answer(200,{view:{},options:{}});
 assert.deepEqual([await stopped,await next],[false,true]);
});

// Review of Stage 2b (5 Dec 2026): a step press stays on the reading of its open (the press that asks the choices); a
// person who leaves the OT tab and comes back opens it again, so the cards saved meanwhile show, as before.
test('leaving the OT tab and coming back opens the reading again',async()=>{
 const {calls,fetchImpl}=fakeFetch();
 const asker=createOtAsker({ask:(b,o)=>askOtSteps(b,{...o,fetchImpl})});
 const at=async(i,press)=>{const kept=asker.press({token:'T',filters:F,mode:'dates',reload:0,...press});await tick();calls[i].answer(200,{view:{},options:{}});return kept;};
 await at(0,{pick:{}});
 await at(1,{pick:{siteKey:'jayant ob'}});
 assert.deepEqual([calls[0].body.options,calls[1].body.options],[true,undefined]);
 asker.forget();
 await at(2,{pick:{siteKey:'jayant ob'}});
 assert.equal(calls[2].body.options,true,'the press after coming back opens the reading again');
 await at(3,{pick:{}});
 assert.equal(calls[3].body.options,undefined);
 const hook=readFileSync(new URL('../src/ot-steps-client.mjs',import.meta.url),'utf8');
 assert.match(hook,/if\(!enabled\)\{asker\.current\.forget\(\);return undefined;\}/,'the hook forgets the open when the OT tab is left');
});

test('a newer press aborts the older; the older answer is never kept',async()=>{
 // The server may answer a press that was stopped: its answer still arrives, in either order.
 const pending=[];
 const ask=(body,{signal})=>new Promise((resolve,reject)=>pending.push({body,signal,resolve,reject}));
 const asker=createOtAsker({ask});
 const older=asker.press({token:'T',filters:F,mode:'dates',logBook:'',pick:{siteKey:'jayant ob'},reload:0});
 assert.equal(asker.state.busy,true);
 const newer=asker.press({token:'T',filters:F,mode:'dates',logBook:'VLB',pick:{siteKey:'sasti ob'},exceptions:true,reload:0});
 assert.equal(pending[0].signal.aborted,true,'the older press is stopped');
 assert.equal(pending[1].body.exceptions,true);
 pending[1].resolve({view:{siteKey:'sasti ob'},exceptions:[{id:'x'}]});
 assert.equal(await newer,true);
 pending[0].resolve({view:{siteKey:'jayant ob'}});
 assert.equal(await older,false);
 assert.deepEqual(asker.state.answer.view,{siteKey:'sasti ob'},'the older answer arrived later and was not kept');
 assert.deepEqual(asker.state.answered,{mode:'dates',logBook:'VLB',pick:{siteKey:'sasti ob'},exceptions:true},'the press the answer is for');
 assert.equal(asker.state.answeredFilters,otFiltersKey(F));
 assert.deepEqual(asker.state.answer.exceptions,[{id:'x'}]);
 // An older press that fails says nothing; the newest that fails says why and keeps the last answer.
 const a=asker.press({token:'T',filters:F,mode:'shift',pick:{siteKey:'a'},reload:0});
 const b=asker.press({token:'T',filters:F,mode:'shift',pick:{siteKey:'b'},reload:0});
 pending[2].reject(new Error('old'));
 assert.equal(await a,false);assert.equal(asker.state.error,'');
 pending[3].reject(new Error('The report reading could not be kept. Press Refresh.'));
 assert.equal(await b,false);
 assert.deepEqual([asker.state.busy,asker.state.error,asker.state.answer.view],[false,'The report reading could not be kept. Press Refresh.',{siteKey:'sasti ob'}]);
 // An answer that comes before a newer press keeps its place; stop() stops the press on its way.
 const c=asker.press({token:'T',filters:F,mode:'dates',pick:{},reload:0});
 asker.stop();
 assert.deepEqual([pending[4].signal.aborted,asker.state.busy],[true,false]);
 pending[4].resolve({view:{late:true}});
 assert.equal(await c,false);assert.deepEqual(asker.state.answer.view,{siteKey:'sasti ob'});
});

// The screen, rendered without React (as test/ot-shift-drivers.test.mjs does), with the hook stood in by a stub.
const ReportSection=()=>null,OtReviewDialog=()=>null;
const nodes=(tree,type)=>{const found=[];const visit=node=>{if(Array.isArray(node))return node.forEach(visit);if(!React.isValidElement(node))return;if(node.type===type)found.push(node);visit(node.props.children);};visit(tree);return found;};
async function screen(initial,extra={}){
 const source=readFileSync(new URL('../src/manpower-reports.jsx',import.meta.url),'utf8');
 const {code}=await transformWithOxc(source.replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export function','function'),'manpower-reports.jsx',{jsx:{runtime:'classic'}});
 const slots=[...initial];let cursor=0;
 const environment={...filterOptions,...otUnits,TableSmartPrint,ActionsTable:({exportTitle,printTitle,recordDateFilter,preserveColumnOrder,showRowNumbers,...rest})=>React.createElement('table',rest),SortableHeader,sortRowsBlanksLast,StepBackButton:()=>null,compactLogBookLabel,canonicalSiteName,OPERATIONAL_START:'2026-11-01',monthStartDate:d=>d.slice(0,8)+'01',React,
  OtReviewDialog,otStepsBody,useRef:()=>({current:null}),useEffect:()=>{},useMemo:fn=>fn(),useState:init=>{const i=cursor++;if(!(i in slots))slots[i]=typeof init==='function'?init():init;return [slots[i],value=>slots[i]=typeof value==='function'?value(slots[i]):value];},...extra};
 const render=new Function(...Object.keys(environment),code+';return ManpowerReports')(...Object.values(environment));
 return (props={})=>{cursor=0;return render({session:{token:'test'},reportId:'ot',onSelect:()=>{},ReportSection,...props});};
}
const filters={from:'2026-11-01',to:'2026-11-02',site:'',shift:'',batch:'',employee:'',asset:''};
const duty=(key,date,shift,flag,site='Jayant OC',siteKey='jayant ob')=>({id:key+date+shift,date,shift,site,siteKey,employeeKey:key,employeeId:key,caliberCode:'C'+key,employeeName:'Driver '+key,category:'Volvo Driver',equipment:'Volvo Tippers',doors:'V'+key,makeModel:'Volvo FMX',logBooks:['VLB'],logBook:'VLB',flag,flagLabel:flag,others:'',hours:8,trips:5,books:'CARD-'+key+'-'+date+'-'+shift,batches:'B'});
// E1: red, Shift A + Shift B on 01-11. E3: a REVIEW duty on 02-11 Shift A, and a normal Shift C the night before. S1 at Sasti OC.
const otDuties=[duty('E1','2026-11-01','S1','red'),duty('E1','2026-11-01','S2','red'),duty('E3','2026-11-01','S3','normal'),duty('E3','2026-11-02','S1','review'),duty('S1','2026-11-01','S1','normal','Sasti OC','sasti ob')];
const event=(id,key,severity,shifts)=>({id,employeeKey:key,siteKey:'jayant ob',site:'Jayant OC',severity,reason:severity.toUpperCase(),logBook:'VLB',logBooks:['VLB'],shifts,combinedHours:16,books:'CARD'});
const payload={generatedAt:'2026-11-28T10:00:00Z',ot:[event('c1','E1','red','2026-11-01 S1; 2026-11-01 S2'),event('c2','E3','review','2026-11-02 S1')],otDuties,
 otSites:[{site:'Jayant OC',siteKey:'jayant ob'},{site:'Sasti OC',siteKey:'sasti ob'}],
 exceptions:[{id:'x',date:'2026-11-01',site:'Sasti OC',siteKey:'sasti ob',shift:'S1',logBook:'VLB',reason:'Equipment master match is missing.'}],notes:['How the OT is counted.'],options:{}};
const blank={key:'',data:null,error:''},closed={siteKey:'',filter:'',scope:false,date:'',shift:'',equipment:'',flag:''};
// State slots: filters, data, error, busy, refresh, options, autoHide, filtersOpen, logBook, tally, driverOpen, pick, otPick,
// mpPick, rcPick, pfPick, mpCards, stepSorts, the OT sub-tab and its Shift-wise steps.
const slotsFor=({otPick=closed,logBook='',otMode=''}={})=>[filters,null,'',false,0,{},false,false,logBook,blank,'',undefined,otPick,undefined,undefined,undefined,undefined,{},otMode];
const recorder=(answer=otStepsStub(()=>payload))=>{const asked=[];const hook=args=>{asked.push(args);return answer(args);};hook.asked=asked;return hook;};
const section=(tree,category)=>nodes(tree,ReportSection).find(n=>n.props.category===category)?.props;
const categories=tree=>nodes(tree,ReportSection).map(n=>n.props.category);

test('the OT tab asks for no whole answer',async()=>{
 // Effects run as the screen draws, and every fetch is written down.
 const fetched=[],useOtSteps=recorder();
 const fetch=url=>{fetched.push(String(url));return new Promise(()=>{});};
 const view=await screen(slotsFor(),{fetch,useOtSteps,useEffect:effect=>{effect();}});
 view();
 assert.deepEqual(fetched.filter(url=>url.startsWith('/api/reports/manpower?')),[],'no /api/reports/manpower?…view=ot read');
 const last=useOtSteps.asked.at(-1);
 assert.deepEqual([last.enabled,last.mode,last.logBook,last.token,last.filters.from,last.filters.to],[true,'dates','','test','2026-11-01','2026-11-02']);
 assert.deepEqual(categories(view()),['manpower-ot-sites'],'Step 1 is drawn from the answer');
 // Every other tab leaves the OT asks off.
 const other=await screen([filters,null,'',false,0,{}],{fetch,useOtSteps});
 other({reportId:'attendance'});
 assert.equal(useOtSteps.asked.at(-1).enabled,false);
});

test('a sub-tab switch shows no step of the other sub-tab while its answer is on its way; a log book shows the steps it was answered for',async()=>{
 const stub=otStepsStub(()=>payload);
 const waiting=args=>({...stub({...args,mode:'dates',logBook:'VLB'}),busy:true});
 const shift=await screen(slotsFor({otMode:'shift'}),{useOtSteps:waiting});
 assert.deepEqual(categories(shift()),[],'Date by shift answered: Shift-wise shows none of it');
 assert.ok(nodes(shift(),'p').some(n=>n.props.role==='status'),'it says it is loading');
 const dates=await screen(slotsFor({logBook:''}),{useOtSteps:waiting});
 const books=nodes(dates(),'div').find(n=>n.props['aria-label']==='Log book');
 assert.deepEqual(nodes(books,'button').filter(n=>n.props['aria-pressed']).map(n=>n.props.children),['VLB'],'the steps on screen are the VLB ones until the new answer comes');
 assert.match(section(dates(),'manpower-ot-sites').title,/ · VLB$/);
});

test('the Dhruv files ask the server for the lines of Step 2',async()=>{
 const askOtSteps=otAskStub(()=>payload),files=[];
 const view=await screen(slotsFor({otPick:{...closed,siteKey:'jayant ob'}}),{useOtSteps:recorder(),askOtSteps,downloadOtDayFile:file=>{files.push(file);return {name:'x.xlsx'};}});
 const dhruv=section(view(),'manpower-ot-dates').extraExports;
 assert.deepEqual(dhruv.map(d=>d.label),['Dhruv-1','Dhruv-2']);
 assert.deepEqual(await dhruv[1].run(),{name:'x.xlsx'});
 const body=askOtSteps.asked[0];
 assert.deepEqual([body.mode,body.logBook,body.dayFile,body.pick.siteKey,body.pick.filter],['dates','',true,'jayant ob','']);
 assert.deepEqual(files.map(f=>[f.mode,f.lines.map(r=>r.id),f.dates,f.siteLabel,f.allSites,f.from,f.to]),
  [['dhruv-2',otDuties.filter(r=>r.siteKey==='jayant ob').map(r=>r.id),['2026-11-01','2026-11-02'],'Jayant OC',false,'2026-11-01','2026-11-02']]);
});

test('the review dialog opens once the linked duties of its row have come, and a resolution asks the steps again',async()=>{
 const askOtSteps=otAskStub(()=>payload),useOtSteps=recorder();
 const view=await screen(slotsFor({otPick:{...closed,siteKey:'jayant ob',scope:true,date:'2026-11-02',shift:'S1',equipment:'*'}}),{useOtSteps,askOtSteps});
 const drivers=section(view(),'manpower-ot-drivers'),row=drivers.rows.find(r=>r.flag==='review');
 assert.equal(nodes(view(),OtReviewDialog).length,0);
 drivers.columns.find(c=>c.key==='resolve').render(row).props.onClick();
 assert.equal(nodes(view(),OtReviewDialog).length,0,'not before its linked duties have come');
 assert.ok(nodes(view(),'p').some(n=>n.props.role==='status'&&/linked duties/.test([].concat(n.props.children).join(''))));
 assert.deepEqual([askOtSteps.asked[0].linked,askOtSteps.asked[0].mode],[row.id,'dates']);
 await tick();
 const dialog=nodes(view(),OtReviewDialog)[0];
 assert.equal(dialog.props.row.id,row.id);
 assert.deepEqual(dialog.props.lines.map(r=>r.id),['E32026-11-01S3','E32026-11-02S1'],'the same driver a day either side');
 const before=useOtSteps.asked.at(-1).again;
 dialog.props.onResolved();
 view();
 assert.equal(useOtSteps.asked.at(-1).again,before+1,'the steps are asked again, with the resolution');
});

test('the list for the MIS team is asked when it is opened',async()=>{
 const useOtSteps=recorder();
 const view=await screen(slotsFor(),{useOtSteps});
 const line=()=>nodes(view(),'details').find(n=>n.props.className==='mp-notes mp-review');
 assert.equal(nodes(line(),'summary')[0].props.children.join(''),'1 saved card needs correction (list for the MIS team)','the count comes with every answer');
 assert.equal(nodes(line(),ReportSection).length,0,'the list is not sent until asked');
 assert.equal(useOtSteps.asked.at(-1).exceptions,false);
 line().props.onToggle({currentTarget:{open:true}});
 assert.deepEqual(nodes(line(),ReportSection).map(n=>[n.props.category,n.props.rows.map(r=>r.id)]),[['manpower-review',['x']]]);
 assert.equal(useOtSteps.asked.at(-1).exceptions,true);
});

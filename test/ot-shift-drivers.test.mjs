// Owner, 28 Nov 2026, on OT & Multiple Duties Step 2 (Jayant OC): "plz add one sub tab report where in if i select a shift in a
// mine, i get all the red, orange and brown shift wise driver and give drill down till end." The sub-tab Shift-wise OT drivers:
// Step 1 sites, Step 2 one mine shift by shift, Step 3 the drivers of a shift with every colour on one line, Step 4 one driver's
// OT dates, Step 5 the case of a date, Step 6 every shift of that case with its saved cards.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {transformWithOxc} from 'vite';
import {SortableHeader,sortRowsBlanksLast} from './helpers/sortable-table-stub.mjs';
import {TableSmartPrint} from './helpers/smart-print-stub.mjs';
import {compactLogBookLabel} from '../shared/log-book-labels.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import * as filterOptions from '../shared/report-filter-options.mjs';
// OT & Multiple Duties counts duty rows, people and REVIEW rows apart (owner, 1 Dec 2026, E3).
import * as otUnits from '../src/ot-duty-units.mjs';
// Since 4 Dec 2026 the screen asks the server for the steps on screen; the stub answers from the data slot's reading.
import {otStepsStub} from './helpers/ot-steps-stub.mjs';

const ReportSection=()=>null;
const nodes=(tree,type)=>{const found=[];const visit=node=>{if(Array.isArray(node))return node.forEach(visit);if(!React.isValidElement(node))return;if(node.type===type)found.push(node);visit(node.props.children);};visit(tree);return found;};
async function component(initial){
 const source=readFileSync(new URL('../src/manpower-reports.jsx',import.meta.url),'utf8');
 const {code}=await transformWithOxc(source.replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export function','function'),'manpower-reports.jsx',{jsx:{runtime:'classic'}});
 const slots=[...initial];let cursor=0;
 const environment={...filterOptions,...otUnits,TableSmartPrint,ActionsTable:({exportTitle,printTitle,recordDateFilter,preserveColumnOrder,showRowNumbers,...rest})=>React.createElement("table",rest),SortableHeader,sortRowsBlanksLast,StepBackButton:()=>null,OtherSiteDuties:()=>null,compactLogBookLabel,canonicalSiteName,OPERATIONAL_START:'2026-11-01',monthStartDate:d=>d.slice(0,8)+'01',React,useOtSteps:otStepsStub(()=>slots[1]?.payload),
  useRef:()=>({current:null}),useEffect:()=>{},useMemo:fn=>fn(),useState:init=>{const i=cursor++;if(!(i in slots))slots[i]=typeof init==='function'?init():init;return [slots[i],value=>slots[i]=typeof value==='function'?value(slots[i]):value];}};
 const render=new Function(...Object.keys(environment),code+';return ManpowerReports')(...Object.values(environment));
 return ()=>{cursor=0;return render({session:{token:'test'},reportId:'ot',onSelect:()=>{},ReportSection});};
}

const filters={from:'2026-11-01',to:'2026-11-02',site:'',shift:'',batch:'',employee:'',asset:''};
const query=new URLSearchParams({...filters,site:'',view:'ot'}).toString();
const duty=(key,date,shift,flag,equipment='Volvo Tippers',name='Driver '+key)=>({id:key+date+shift,date,shift,site:'Jayant OC',siteKey:'jayant ob',employeeKey:key,employeeId:key,caliberCode:'C'+key,employeeName:name,category:'Volvo Driver',equipment,doors:'V'+key,makeModel:'Volvo FMX',logBooks:['VLB'],logBook:'VLB',flag,flagLabel:flag==='normal'?'Normal duty':flag.toUpperCase()+' — fixture',others:'',hours:8,trips:5,books:'CARD-'+key+'-'+date+'-'+shift,batches:'B-'+date+'-'+shift});
// E1: red on 01-11 (Shift A + Shift B) and orange on 02-11 (Shift A + Shift C). E2: red on 01-11 (Shift B + Shift C), an Excavator.
// E3: brown in Shift A on 02-11. N1: a normal Shift A duty on both dates.
const otDuties=[duty('E1','2026-11-01','S1','red'),duty('E1','2026-11-01','S2','red'),duty('E1','2026-11-02','S1','orange'),duty('E1','2026-11-02','S3','orange'),
 duty('E2','2026-11-01','S2','red','Excavator'),duty('E2','2026-11-01','S3','red','Excavator'),duty('E3','2026-11-02','S1','review'),duty('N1','2026-11-01','S1','normal'),duty('N1','2026-11-02','S1','normal')];
const event=(id,key,severity,shifts)=>({id,employeeKey:key,siteKey:'jayant ob',site:'Jayant OC',severity,reason:severity.toUpperCase()+' — fixture',logBook:'VLB',logBooks:['VLB'],shifts,combinedHours:16,books:'CARD'});
const ot=[event('c1','E1','red','2026-11-01 S1; 2026-11-01 S2'),event('c2','E1','orange','2026-11-02 S1; 2026-11-02 S3'),event('c3','E2','red','2026-11-01 S2; 2026-11-01 S3'),event('c4','E3','review','2026-11-02 S1')];
const payload={generatedAt:'2026-11-28T10:00:00Z',ot,otDuties,otSites:[{site:'Jayant OC',siteKey:'jayant ob'},{site:'Sasti OC',siteKey:'sasti ob'}],exceptions:[],notes:[],totals:{}};
const blank={key:'',data:null,error:''};
// State slots: filters, data, error, busy, refresh, options, autoHide, filtersOpen, logBook, tally, driverOpen, pick, otPick,
// mpPick, rcPick, pfPick, mpCards, stepSorts, then the sub-tab and its steps.
const mount=(osPick,{tally=blank,driverOpen=''}={})=>component([filters,{query,payload},'',false,0,{},false,false,'',tally,driverOpen,undefined,undefined,undefined,undefined,undefined,undefined,{},'shift',{siteKey:'',shift:'',flag:'',equipment:'',driver:'',duty:'',...osPick}]);
const section=(tree,category)=>nodes(tree,ReportSection).find(n=>n.props.category===category)?.props;
const categories=tree=>nodes(tree,ReportSection).map(n=>n.props.category);
const press=(view,label)=>{const button=nodes(view(),'button').find(n=>n.props['aria-label']===label);assert.ok(button,'no button '+label);button.props.onClick();};

test('the OT tab offers the Date by shift and Shift-wise OT drivers sub-tabs',async()=>{
 const view=await component([filters,{query,payload},'',false,0,{}]);
 const tabs=nodes(view(),'div').find(n=>n.props['aria-label']==='OT sub-tab');
 assert.deepEqual(nodes(tabs,'button').map(n=>[n.props.children,n.props['aria-pressed']]),[['Date by shift',true],['Shift-wise OT drivers',false]]);
 assert.deepEqual(categories(view()),['manpower-ot-sites'],'Date by shift stays the first sub-tab');
 nodes(tabs,'button')[1].props.onClick();
 assert.deepEqual(categories(view()),['manpower-ot-shift-sites']);
});

test('a mine, then a shift: every red, orange and brown driver of that shift, then his dates, the case and its cards',async()=>{
 const view=await mount({});
 const sites=section(view(),'manpower-ot-shift-sites');
 assert.equal(sites.title,'Step 1 · All sites · shift-wise OT drivers · 01-11-26 to 02-11-26 · VLB, ELB, LMV and DLB');
 assert.deepEqual(sites.rows.map(r=>[r.site,r.drivers,r.red,r.orange,r.review,r.ot,r.duties]),[['Jayant OC',3,2,1,1,7,9],['Sasti OC',0,0,0,0,0,0],['All sites',3,2,1,1,7,9]],'drivers are counted once; E1 is in Red and in Orange');
 press(view,'2 Red drivers · Jayant OC');
 const shifts=section(view(),'manpower-ot-shift-shifts');
 assert.equal(shifts.title,'Step 2 · Jayant OC · shift by shift · 01-11-26 to 02-11-26');
 assert.deepEqual(shifts.rows.map(r=>[r.shift,r.drivers,r.red,r.orange,r.review,r.ot,r.duties]),[['Shift A',2,1,1,1,3,5],['Shift B',2,2,0,0,2,2],['Shift C',2,1,1,0,2,2],['All shifts',3,2,1,1,7,9]],'every shift is a line, then All shifts');
 // Shift A: E1 (red and orange) and E3 (brown); the normal driver is not listed.
 press(view,'2 drivers with OT · Shift A');
 const drivers=()=>section(view(),'manpower-ot-shift-drivers');
 assert.equal(drivers().title,'Step 3 · Jayant OC · Shift A · 01-11-26 to 02-11-26 · All colours · drivers');
 assert.deepEqual(drivers().rows.map(r=>[r.employeeId,r.red,r.orange,r.review,r.ot,r.duties,r.dates]),[['E1',1,1,0,2,2,'01-11-26, 02-11-26'],['E3',0,0,1,1,1,'02-11-26']],'all his colours on his own line');
 assert.ok(!drivers().columns.some(c=>['site','shifts'].includes(c.key)),'one site and one shift: neither is a column');
 assert.equal(drivers().rowClassName(drivers().rows[0]),'mp-duty-red');
 // A colour in Step 2 lists only the drivers with that colour, still with every colour on the line.
 press(view,'1 Orange drivers · Shift A');
 assert.match(drivers().title,/ · Orange only · drivers$/);assert.deepEqual(drivers().rows.map(r=>[r.employeeId,r.red,r.orange]),[['E1',1,1]]);
 // Step 4: his OT dates in that shift; Step 5: the case of one date; Step 6: every shift of it with its cards.
 drivers().columns.find(c=>c.key==='employeeName').render(drivers().rows[0]).props.onClick();
 const days=()=>section(view(),'manpower-ot-shift-days');
 assert.equal(days().title,'Step 4 · Driver E1 · Jayant OC · Shift A · 01-11-26 to 02-11-26 · OT duties');
 assert.deepEqual(days().rows.map(r=>[r.date,r.flag]),[['2026-11-01','red'],['2026-11-02','orange']],'every OT date of the driver in the shift, whatever colour was pressed');
 const date=days().columns.find(c=>c.key==='date');
 assert.equal(date.value(days().rows[1]),'02-11-26');
 const open=date.render(days().rows[1]);assert.equal(open.props['aria-label'],'Case of 02-11-26 · Shift A');open.props.onClick();
 assert.deepEqual(categories(view()).slice(-2),['manpower-ot-shift-case','manpower-ot-shift-cards']);
 assert.deepEqual(section(view(),'manpower-ot-shift-case').rows.map(r=>r.id),['c2']);
 const cards=section(view(),'manpower-ot-shift-cards');
 assert.equal(cards.title,'Step 6 · Driver E1 · 02-11-26 · Shift A · shifts worked and saved cards');
 assert.deepEqual(cards.rows.map(r=>[r.shift,r.books,r.batches]),[['S1','CARD-E1-2026-11-02-S1','B-2026-11-02-S1'],['S3','CARD-E1-2026-11-02-S3','B-2026-11-02-S3']],'the shifts worked together, each with its card and batch');
 assert.deepEqual(cards.columns.filter(c=>['date','shift'].includes(c.key)).map(c=>c.value(cards.rows[1])),['02-11-26','Shift C']);
});

test('All shifts, the category strip and the log book narrow the drivers',async()=>{
 const every=await mount({siteKey:'jayant ob',shift:'*'});
 const list=view=>section(view(),'manpower-ot-shift-drivers');
 assert.deepEqual(list(every).rows.map(r=>[r.employeeId,r.ot,r.shifts]),[['E1',4,'Shift A, Shift B, Shift C'],['E2',2,'Shift B, Shift C'],['E3',1,'Shift A']]);
 assert.ok(list(every).columns.some(c=>c.key==='shifts'),'All shifts: the shifts return as a column');
 const strip=nodes(every(),'div').find(n=>n.props['aria-label']==='Driver equipment category');
 assert.deepEqual(nodes(strip,'button').map(n=>n.props['aria-label']),['All categories · 3 drivers','Volvo Tippers · 2 drivers','Excavator · 1 driver']);
 press(every,'Excavator · 1 driver');assert.deepEqual(list(every).rows.map(r=>r.employeeId),['E2']);
 const lmv=await component([filters,{query,payload},'',false,0,{},false,false,'LMV',blank,'',undefined,undefined,undefined,undefined,undefined,undefined,{},'shift',{siteKey:'jayant ob',shift:'S1',flag:'',equipment:'',driver:'',duty:''}]);
 assert.deepEqual(list(lmv).rows,[],'no LMV duty in the fixture');
});

test('Step 4 counts and history read the driver’s site; nothing shows as zero before it loads',async()=>{
 const pick={siteKey:'*',shift:'S1',driver:'E1|jayant ob'};
 const waiting=await mount(pick);
 assert.equal(section(waiting(),'manpower-ot-shift-drivers').rows.find(r=>r.employeeId==='E1').otYearRed,'Checking…','the counts are read for the opened driver’s site');
 const yearData={year:'2026',month:'2026-11',yearFrom:'2026-11-01',yearTo:'2026-11-02',drivers:[{employeeKey:'E1',siteKey:'jayant ob',month:{red:3,orange:1,review:0,total:4},year:{red:9,orange:2,review:0,total:11},events:[],duties:{'2026-11':20}}]};
 const loaded=await mount(pick,{tally:{key:'jayant ob|2026-11|0',data:yearData,error:''},driverOpen:'E1|jayant ob'});
 const row=section(loaded(),'manpower-ot-shift-drivers').rows.find(r=>r.employeeId==='E1');
 assert.deepEqual([row.otMonthRed,row.otMonthOrange,row.otYearRed,row.otYearOrange],[3,1,9,2]);
 assert.equal(section(loaded(),'manpower-ot-shift-drivers').rows.find(r=>r.employeeId==='E3').otYearRed,0,'a driver of the same site with no OT this year');
 assert.ok(categories(loaded()).includes('manpower-ot-driver-history'),'Show history opens the month-wise history');
});

// Two sites (owner, 28 Nov 2026): Y1 worked Shift A at Jayant OC and Shift B at Sasti OC, dark yellow at both. Yellow is not OT:
// his line lists the colour, but Drivers with OT and OT duties leave him out, and the case lists the other site's shift too.
test('a two-site driver is dark yellow, listed with his colour but never counted as OT',async()=>{
 const sasti={...duty('Y1','2026-11-01','S2','yellow'),id:'Y1-sasti',site:'Sasti OC',siteKey:'sasti ob',books:'CARD-Y1-SASTI'};
 const yellowDuties=[...otDuties,{...duty('Y1','2026-11-01','S1','yellow'),id:'Y1-jayant'},sasti];
 const two=(siteKey,site)=>({...event('y@'+siteKey,'Y1','yellow','2026-11-01 S1; 2026-11-01 S2'),siteKey,site,twoSites:true,dutyKeys:['Y1-jayant','Y1-sasti']});
 const withYellow={...payload,otDuties:yellowDuties,ot:[...ot,two('jayant ob','Jayant OC'),two('sasti ob','Sasti OC')]};
 const open=osPick=>component([filters,{query,payload:withYellow},'',false,0,{},false,false,'',blank,'',undefined,undefined,undefined,undefined,undefined,undefined,{},'shift',{siteKey:'',shift:'',flag:'',equipment:'',driver:'',duty:'',...osPick}]);
 const sites=section((await open({}))(),'manpower-ot-shift-sites');
 assert.deepEqual(sites.rows.map(r=>[r.site,r.drivers,r.yellow,r.ot]),[['Jayant OC',3,1,7],['Sasti OC',0,1,0],['All sites',3,2,7]],'Y1 adds to Dark yellow, not to Drivers with OT or OT duties');
 assert.ok(sites.columns.some(c=>c.key==='yellow'&&c.label==='Dark yellow drivers')&&sites.columns.some(c=>c.key==='lightyellow'));
 const shift=await open({siteKey:'jayant ob',shift:'S1'});
 const y1=section(shift(),'manpower-ot-shift-drivers').rows.find(r=>r.employeeId==='Y1');
 assert.deepEqual([y1.yellow,y1.ot,y1.flag],[1,0,'yellow']);
 const opened=await open({siteKey:'jayant ob',shift:'S1',driver:'Y1|jayant ob',duty:'Y1-jayant'});
 assert.deepEqual(section(opened(),'manpower-ot-shift-case').rows.map(r=>r.id),['y@jayant ob'],'the case of his own site');
 const cards=section(opened(),'manpower-ot-shift-cards');
 assert.deepEqual(cards.rows.map(r=>[r.site,r.shift]),[['Jayant OC','S1'],['Sasti OC','S2']],'the other site’s shift is listed with its card');
 assert.ok(cards.columns.some(c=>c.key==='site'),'two sites: the site returns as a column');
});

// Step 3 doors (Vinod, Jayant OC, 28 Nov 2026): every OT of the driver as one pair, the normal (first) shift with its door in
// blue and the OT shift with its door in red, one below the other, also in Smart Print (the column's value).
test('Step 3 shows the normal shift and the OT shift of every case, each with its door',async()=>{
 const view=await mount({siteKey:'jayant ob',shift:'*'});
 const list=section(view(),'manpower-ot-shift-drivers');
 const normal=list.columns.find(c=>c.key==='normalShift'),otShift=list.columns.find(c=>c.key==='otShift');
 assert.equal(normal.label,'Normal shift · Door No.');assert.equal(otShift.label,'OT shift · Door No.');
 const e1=list.rows.find(r=>r.employeeId==='E1'),e2=list.rows.find(r=>r.employeeId==='E2');
 assert.equal(normal.value(e1),'01-11 · Shift A · VE1; 02-11 · Shift A · VE1','two OT of one driver: both, in date order');
 assert.equal(otShift.value(e1),'01-11 · Shift B · VE1; 02-11 · Shift C · VE1');
 assert.equal(normal.value(e2),'01-11 · Shift B · VE2');assert.equal(otShift.value(e2),'01-11 · Shift C · VE2');
 const cell=otShift.render(e1);
 assert.equal(cell.props.className,'mp-pair mp-pair-ot');assert.equal(cell.props.children.length,2,'one line per OT');
 assert.equal(normal.render(e1).props.className,'mp-pair mp-pair-normal');
 const brown=list.rows.find(r=>r.employeeId==='E3');
 assert.equal(normal.value(brown),'02-11 · Shift A · VE3');assert.equal(otShift.value(brown),'—','a one-shift case has no OT shift to show');
});

// Owner, 28 Nov 2026 (live, Jayant OC): Step 4 showed 26-11 before 02-11 and Step 6 Shift B before Shift A. A report table
// with an HMR hours column opens sorted by those hours, longest first; the step tables keep the order the step gives.
test('the step tables open in the order given, not sorted by HMR hours',async()=>{
 const {defaultDurationSort}=await import('../src/duration-sort.mjs');
 const view=await mount({siteKey:'jayant ob',shift:'S1',driver:'E1|jayant ob',duty:'E12026-11-02S1'});
 const days=section(view(),'manpower-ot-shift-days'),cards=section(view(),'manpower-ot-shift-cards');
 assert.deepEqual(days.rows.map(r=>r.date),['2026-11-01','2026-11-02'],'Step 4: date by date');
 assert.deepEqual(cards.rows.map(r=>r.shift),['S1','S3'],'Step 6: the shifts in the order worked');
 for(const [name,table] of [['Step 4',days],['Step 6',cards]]){
  assert.deepEqual(defaultDurationSort(table.columns),{key:'',direction:'asc'},name+' opens unsorted');
  assert.equal(table.columns.find(c=>c.key==='hours').duration,false,name);
  assert.equal(table.columns.find(c=>c.key==='date').sortValue(table.rows[1]),'2026-11-02',name+': the Duty date heading sorts by the real date');
 }
 // Date by shift Step 4 says "OT duties first": it keeps that order too.
 const dates=await component([filters,{query,payload},'',false,0,{},false,false,'',blank,'',undefined,{siteKey:'jayant ob',filter:'',scope:true,date:'',shift:'',equipment:'*',flag:''}]);
 const drivers=section(dates(),'manpower-ot-drivers');
 assert.deepEqual(defaultDurationSort(drivers.columns),{key:'',direction:'asc'});
 assert.equal(drivers.rows[0].flag,'red');assert.equal(drivers.rows.at(-1).flag,'normal');
});

// Owner, 1 Dec 2026 (E3): Date by shift keeps duty rows, people and REVIEW rows apart; Day and Night are words, not D and N;
// a shared dummy ID is not a person; Step 4 says what each colour means for pay.
// Owner, 1 Dec 2026 (cutoff): these duties are dated 1 November, so people are counted as the report always counted them
// (each employee key, the shared dummy ID included); the new rule (a dummy ID is not a person) starts 1 December 2026,
// Shift A (test/ot-duty-units.test.mjs).
test('Date by shift: duty rows, people and REVIEW rows are separate figures, and Day / Night are named',async()=>{
 const units=[duty('CMPL101','2026-11-01','S1','red'),duty('101','2026-11-01','S2','red'),duty('8856','2026-11-01','D','normal'),duty('CMLL8856','2026-11-01','N','normal'),
  {...duty('CMPL102','2026-11-01','D','review'),others:'Also worked S1, N'}];
 const data={...payload,otDuties:units,ot:[]};
 const open=async otPick=>component([filters,{query,payload:data},'',false,0,{},false,false,'',blank,'',undefined,{siteKey:'jayant ob',filter:'',scope:false,date:'',shift:'',equipment:'',flag:'',...otPick}]);
 const dates=section((await open({}))(),'manpower-ot-dates');
 assert.deepEqual(dates.rows.map(r=>[r.date,r.duties,r.people,r.ot,r.review]),[['01-11-26',5,5,3,1],['02-11-26',0,0,0,0],['All dates',5,5,3,1]],'a November date keeps the earlier people count');
 const labels=dates.columns.map(c=>c.label);
 for(const label of ['Duty rows (whole date)','People (distinct Employee IDs)','OT duties (red, orange, brown)','of them REVIEW (brown, not confirmed OT)','Day duties','Night duties'])assert.ok(labels.includes(label),label);
 assert.ok(!labels.some(label=>/^(D|N) /.test(label)),'no bare D or N in a heading');
 const step=await open({scope:true,equipment:'*'});
 assert.deepEqual(section(step(),'manpower-ot-categories').rows.map(r=>[r.equipment,r.people,r.duties]),[['Volvo Tippers',5,5],['All categories',5,5]]);
 const drivers=section(step(),'manpower-ot-drivers'),value=(key,r)=>drivers.columns.find(c=>c.key===key).value(r);
 const review=drivers.rows.find(r=>r.flag==='review');
 assert.deepEqual([value('shift',review),value('others',review),value('payStatus',review),value('books',review)],['Day','Also worked Shift A, Night','REVIEW · outside confirmed OT · not payable until resolved','CARD-CMPL102-2026-11-01-D']);
 assert.equal(value('payStatus',drivers.rows.find(r=>r.flag==='red')),'OT pattern on the cards · not a payroll approval');
 assert.match(drivers.description,/^5 duty rows · 5 people · 2 red · 1 REVIEW \(brown, not confirmed OT\)/);
});

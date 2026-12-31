import {needsTripDecision} from '../shared/batch-trip-exceptions.mjs';
import {lmvExcludedFromBatch} from '../shared/duty-shift.mjs';
import {columnSortRequest,columnFilterRequest,sortLevels,tableColumnValues} from '../src/sort-rows.mjs';
import {SortableHeader,sortRows,sortRowsBlanksLast,nextSort} from './helpers/sortable-table-stub.mjs';
import {TableSmartPrint} from './helpers/smart-print-stub.mjs';
import {ActionsTable} from './helpers/actions-table-stub.mjs';
import {isJayantSite} from '../shared/site-shift-hours.mjs';
import {manualEntryShiftIssue} from '../shared/duty-shift.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {meterCorrectionReport} from '../shared/scan-meter-history.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {displaySiteName} from '../shared/region-scope.mjs';
import {activeWorkOrders,bookShiftCode,systemBookDate} from '../shared/trip-card-rules.mjs';
import {employeeAtLocation} from '../shared/log-book-access.mjs';
import {vlbRecordSource,vlbRecordEntryType,vlbRecordTrips} from '../shared/vlb-batch-format.mjs';
import {matchesSmartSearch} from '../shared/smart-search.mjs';
import {splitEquipmentOperatorHmr} from '../shared/surface-miner-hmr.mjs';
import {RELIEF_CARD_HINT,secondOperatorOf} from '../shared/one-elb-card-per-person.mjs';
import {defaultDurationSort} from '../src/duration-sort.mjs';
import {newRulesApplyOn} from '../shared/duty-date-rules.mjs';
const SmartSearchReport=()=>null;
const fleetReport=tree=>nodes(tree,n=>n.type===SmartSearchReport&&String(n.props.title).startsWith('Equipment ELB'))[0].props;
const cells=(report,row)=>report.columns.map(column=>String(column.value(row)??''));

async function compile(file,scope,names){
 scope={needsTripDecision,BatchTripDialog:()=>null,lmvExcludedFromBatch,StepBackButton:()=>null,TableSmartPrint,ActionsTable,SortableHeader,sortRows,sortRowsBlanksLast,nextSort,WaitingScans:()=>null,ShiftCardOrder:()=>null,BatchHrGate:()=>null,SmartSearchReport,...(file==='vlb-create-batch.jsx'?{DlbSavedCardsReport:({batch})=>React.createElement('div',null,'Saved DLB entries ('+(batch.dlbRecords||[]).length+') '+(batch.dlbRecords||[]).map(row=>row.book_no).join(' ')),DlbCardDetails:()=>null,DrillLogBook:()=>null}:{}),...scope};
 scope={activeWorkOrders,WorkOrderJobSelect:()=>null,PreviousReadings:()=>null,usePreviousReadings:()=>({loading:false,error:'',cards:[],previous:{},key:''}),useOpeningFromPrevious:()=>{},useGapReasons:()=>({reasons:[],other:'Other',limit:{hours:10,km:50}}),...scope};
 scope={isJayantSite,newRulesApplyOn,manualEntryShiftIssue,employeeAtLocation,matchesSmartSearch,splitEquipmentOperatorHmr,RELIEF_CARD_HINT,secondOperatorOf,...scope};
 const source=readFileSync(new URL('../src/'+file,import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export function','function').replaceAll('export const','const');
 const {code}=await transformWithOxc(source,file,{jsx:{runtime:'classic'}});
 return new Function(...Object.keys(scope),code+';return {'+names.join(',')+'}')(...Object.values(scope));
}
// Shift and Shift Hrs are mandatory on the ELB Manual machine entry (owner, 24 Nov 2026).
const chooseShift=(tree,shift='batch',hours=8)=>{nodes(tree,n=>n.props['aria-label']==='Manual ELB Shift')[0].props.onChange({target:{value:shift}});nodes(tree,n=>n.props['aria-label']==='Manual ELB Shift Hrs')[0].props.onChange({target:{value:String(hours)}});};
const nodes=(tree,predicate)=>{const found=[];const visit=node=>{if(Array.isArray(node))return node.forEach(visit);if(!React.isValidElement(node))return;if(predicate(node))found.push(node);visit(node.props.children)};visit(tree);return found};
const button=(tree,label)=>nodes(tree,n=>n.type==='button'&&renderToStaticMarkup(n).includes(label))[0];
const hooks=()=>{const slots=[];let cursor=0;const useState=initial=>{const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],value=>slots[i]=typeof value==='function'?value(slots[i]):value]};return {slots,useState,useRef:value=>useState(()=>({current:value}))[0],reset:()=>{cursor=0}}};
const statuses={working:{label:'Working',allowsTrips:true,needsOperator:true,needsHours:true},working_partial_breakdown:{label:'Working, partial breakdown',allowsTrips:true,needsOperator:true,needsBreakdown:'partial'},breakdown:{label:'Breakdown',allowsTrips:false,needsBreakdown:'full'},maintenance:{label:'Maintenance',allowsTrips:false},no_operator:{label:'No operator',allowsTrips:false},not_in_use:{label:'Not in use',allowsTrips:false}};
const fleet=[
 {assetId:'19',door:'VPC-019',equipmentName:'Excavator',trips:42,sourceCards:5,saved_at:null,skipped:false,draft:null},
 {assetId:'7',door:'D-07',equipmentName:'Dozer',trips:0,sourceCards:0,saved_at:'2026-11-01T03:00:00Z',shift_status:'maintenance',book_no:'ELB-1',draft:null},
 {assetId:'8',door:'G-08',equipmentName:'Grader',trips:0,sourceCards:0,saved_at:null,skipped:false,draft:null},
];

test('ELB has Working and Breakdown details tabs and fetches Pulse for each machine before saving',async()=>{
 const h=hooks(),calls=[];let lastDeps,cleanup;
 const useEffect=(fn,deps)=>{if(!lastDeps||deps.some((v,i)=>v!==lastDeps[i])){cleanup?.();lastDeps=deps;cleanup=fn();}};
 const pulse={shiftHours:8,breakdownHours:1.5,breakdowns:[{reference:'BD-1',description:'Hydraulic leak',start:'2026-11-02T03:30:00Z',end:'2026-11-02T05:00:00Z',status:'Restored',hours:1.5}],fetchedAt:'2026-11-02T08:00:00Z'};
 const fetch=async(url,request)=>{calls.push({url,method:request.method,body:request.body?JSON.parse(request.body):null});return {ok:true,json:async()=>request.method==='GET'?(url.includes('/19/')?pulse:{...pulse,breakdownHours:0,breakdowns:[]}):{fleet:[{...fleet[0],saved_at:'now'},fleet[1],fleet[2]]}}};
 const {VlbFleetStepper,fleetHours,fleetIdleHours,focusNextElbField,firstUnsavedIndex,fleetDraftFields}=await compile('vlb-fleet-stepper.jsx',{React,SmartSelect:'select',useState:h.useState,useRef:h.useRef,useEffect,fetch,crypto:{randomUUID:()=>'key'}},['VlbFleetStepper','fleetHours','fleetIdleHours','focusNextElbField','firstUnsavedIndex','fleetDraftFields']);
 assert.equal(fleetHours('100','106.5'),6.5);assert.equal(firstUnsavedIndex(fleet),0);assert.equal(fleetDraftFields(fleet[2]).shiftStatus,'working');
 assert.equal(fleetIdleHours(8,1),7);assert.equal(fleetIdleHours(8,null),null);
 const focusCalls=[];const fields=[{focus:()=>focusCalls.push('operator')},{focus:()=>focusCalls.push('opening')},{focus:()=>focusCalls.push('closing')},{focus:()=>focusCalls.push('remark')}];let prevented=false;
 focusNextElbField({key:'Enter',shiftKey:false,isComposing:false,target:fields[2],currentTarget:{querySelectorAll:()=>fields},preventDefault:()=>{prevented=true}});assert.equal(prevented,true);assert.deepEqual(focusCalls,['remark']);
 assert.equal(fleetDraftFields({...fleet[1],logbook:{shiftStatus:'maintenance',openingHmr:120,closingHmr:120}}).openingHmr,'120');
 const batch={id:'batch1',name:'B01',site:'Jayant OC',report_date:'2026-11-02',shift:'S1',fleet,statuses};
 const render=()=>{h.reset();return VlbFleetStepper({session:{token:'t'},batch,options:{employees:[{id:'5',name:'Ramesh',caliberId:'C5',site:'Jayant OC'},{id:'6',name:'Other site employee',caliberId:'C6',site:'Sasti OC'}]},onChanged(){},onDismiss(){}})};
 let tree=render();assert.equal(button(tree,'Next').props.disabled,true,'waits for Pulse instead of treating pending data as zero');
 await new Promise(setImmediate);tree=render();let html=renderToStaticMarkup(tree);
 assert.match(calls[0].url,/\/breakdowns\?manualShift=$/,'Jayant uses the batch Shift Master duration for the Pulse lookup');
 assert.deepEqual(nodes(tree,n=>n.props.role==='tab').map(n=>n.props.children),['Working',['Breakdown details',' (1)'],'Previous ELB entries',['Previous readings','']]);
 assert.equal(nodes(tree,n=>n.props['aria-label']==='Shift status').length,0,'the six status selectors are removed');
 assert.match(html,/Caliber ID/);assert.match(html,/Select Caliber ID/);assert.match(html,/C5 · Ramesh/);assert.doesNotMatch(html,/C6|Other site employee/);
 assert.match(html,/1.500/);assert.match(html,/Hydraulic leak/);assert.match(html,/BD-1/);
 assert.equal(nodes(tree,n=>n.type==='input'&&n.props['aria-label']==='Breakdown Hrs').length,0,'Pulse total is read only');
 const tabs=nodes(tree,n=>n.props.role==='tab');tabs[1].props.onClick();tree=render();assert.equal(nodes(tree,n=>n.props.id==='elb-breakdown-panel')[0].props.hidden,false);
 tabs[0].props.onClick();tree=render();
 const inputs=nodes(tree,n=>n.type==='input');inputs.filter(n=>n.props.step==='0.01')[0].props.onChange({target:{value:'1200'}});inputs.filter(n=>n.props.step==='0.01')[1].props.onChange({target:{value:'1206.5'}});nodes(tree,n=>n.type==='select'&&n.props['data-elb-entry']==='operator')[0].props.onChange({target:{value:'5'}});
 tree=render();let htmlAfterHours=renderToStaticMarkup(tree);assert.match(htmlAfterHours,/Idle hours<\/span><input[^>]*readOnly=""[^>]*value="0"/);assert.doesNotMatch(htmlAfterHours,/Status reason/);assert.equal((htmlAfterHours.match(/<span>Remark/g)||[]).length,1);
 const closing=nodes(tree,n=>n.props['data-elb-entry']==='closing-hmr')[0];
 closing.props.onChange({target:{value:'1207'}});
 tree=render();
 assert.match(renderToStaticMarkup(tree),/Working HMR and Pulse breakdown hours exceed the shift hours/);
 assert.equal(nodes(tree,n=>n.props['aria-describedby']==='elb-hours-conflict')[0].props.value,'');
 closing.props.onChange({target:{value:'1206.5'}});
 tree=render();
 assert.doesNotMatch(renderToStaticMarkup(tree),/id="elb-hours-conflict"/);
 await button(tree,'Next').props.onClick();assert.equal(calls.filter(c=>c.method==='POST').length,0,'no save before Shift and Shift Hrs are picked');
 tree=render();assert.match(renderToStaticMarkup(tree),/Shift is mandatory/);chooseShift(tree);tree=render();
 await button(tree,'Next').props.onClick();const save=calls.find(c=>c.method==='POST');assert.equal(save.body.entryMode,'working-only');assert.equal(save.body.openingHmr,'1200');assert.equal(save.body.employeeId,'5');assert.equal(save.body.idleHours,'0');
 tree=render();assert.match(renderToStaticMarkup(tree),/G-08/);assert.equal(button(tree,'Next').props.disabled,true,'the previous equipment total is not reused');
 await new Promise(setImmediate);tree=render();assert.match(renderToStaticMarkup(tree),/No breakdown found/);assert.ok(calls.some(c=>c.url.startsWith('/api/vlb-batches/batch1/fleet/8/breakdowns?manualShift=')));
 cleanup?.();
});

// One person, one ELB card (owner, 4 Dec 2026: "One card per person"): a new ELB offers no second operator and points to
// the relief card; an old card that holds one still shows it, marked as an old entry.
test('a new ELB offers no second operator and points to Add relief card',async()=>{
 const h=hooks();
 const {VlbFleetStepper}=await compile('vlb-fleet-stepper.jsx',{React,SmartSelect:'select',useState:h.useState,useEffect:()=>{}},['VlbFleetStepper']);
 const batch={id:'batch1',site:'Sasti OC',fleet:[fleet[0]],canEditSavedFleet:true};
 const tree=VlbFleetStepper({session:{token:'t'},batch,options:{employees:[{id:8,name:'RUDAL KUMAR',caliberId:'CMPL6770'}]},embedded:true});
 const html=renderToStaticMarkup(tree);
 assert.equal(nodes(tree,node=>node.props['data-elb-entry']==='second-operator').length,0);
 assert.doesNotMatch(html,/Second operator \(optional\)/);
 assert.match(html,/Two operators in this shift\?/);
});

test('Excavator ELB shows the saved operator split and its combined HMR',async()=>{
 const h=hooks();
 const {VlbFleetStepper}=await compile('vlb-fleet-stepper.jsx',{React,SmartSelect:'select',useState:h.useState,useEffect:()=>{}},['VlbFleetStepper']);
 const machine={...fleet[0],saved_at:'now',logbook:{
  employeeId:7,openingHmr:100,closingHmr:108,operatorSplit:{secondOperatorId:8,secondOperatorName:'Operator B',handoverHmr:104},
 }};
 const batch={id:'batch1',site:'Sasti OC',fleet:[machine],canEditSavedFleet:true};
 const tree=VlbFleetStepper({session:{token:'t'},batch,options:{employees:[{id:8,name:'Operator B'},{id:9,name:'Operator C'}]},embedded:true});
 const html=renderToStaticMarkup(tree);
 assert.match(html,/Second operator \(old entry\)/);
 const choices=nodes(tree,node=>node.props['data-elb-entry']==='second-operator')[0].props.children.flat().map(option=>option.props.value);
 assert.deepEqual(choices,['','8'],"only Single operator or the card's own second operator, never another person");
 assert.equal(nodes(tree,node=>node.props['data-elb-entry']==='handover-hmr')[0].props.value,'104');
 assert.match(html,/First operator 4.00 h · Second operator 4.00 h · Combined HMR 8.00 h/);
});

test('Dudhicau West PL82 opens in a stable editor outside the machine table',async()=>{
 const h=hooks();
 const {VlbFleetStepper}=await compile('vlb-fleet-stepper.jsx',{React,SmartSelect:'select',useState:h.useState,useEffect:()=>{},fetch:async()=>({ok:true,json:async()=>({})}),crypto:{randomUUID:()=>'key'}},['VlbFleetStepper']);
 const machines=fleet.map(item=>item.door==='G-08'?{...item,door:'PL82',equipmentName:'Wheel Loader'}:item);
 const batch={id:'batch1',site:'Dudhicau West',report_date:'2026-11-02',shift:'S1',fleet:machines,statuses};
 const render=()=>{h.reset();return VlbFleetStepper({session:{token:'t'},batch,options:{employees:[]},embedded:true})};
 let tree=render(),html=renderToStaticMarkup(tree);
 assert.match(html,/<\/table><\/div><\/section><section class="vlb-fleet-machine-editor"/);
 button(tree,'Enter ELB').props.onClick();tree=render();html=renderToStaticMarkup(tree);
 assert.match(html,/aria-selected="true"><td>PL82/);
 assert.match(html,/<\/table><\/div><\/section><section class="vlb-fleet-machine-editor"[\s\S]*?id="vlb-fleet-stepper-title">PL82/);
 const search=nodes(tree,node=>node.type==='input'&&node.props.type==='search')[0];
 search.props.onChange({target:{value:'No matching equipment'}});
 assert.match(renderToStaticMarkup(render()),/id="vlb-fleet-stepper-title">PL82/);
});

test('switching machines ignores late Pulse responses and failed lookups show retry instead of zero',async()=>{
 const h=hooks(),pending=[];let lastDeps,cleanup;
 const useEffect=(fn,deps)=>{if(!lastDeps||deps.some((v,i)=>v!==lastDeps[i])){cleanup?.();lastDeps=deps;cleanup=fn();}};
 const fetch=(url,request)=>request.method==='GET'?new Promise(resolve=>pending.push({url,resolve})):Promise.resolve({ok:true,json:async()=>({})});
 const {VlbFleetStepper}=await compile('vlb-fleet-stepper.jsx',{React,SmartSelect:'select',useState:h.useState,useEffect,fetch,crypto:{randomUUID:()=>'key'}},['VlbFleetStepper']);
 const batch={id:'batch1',site:'Jayant OC',report_date:'2026-11-02',shift:'S1',fleet,statuses};
 const render=()=>{h.reset();return VlbFleetStepper({session:{token:'t'},batch,options:{employees:[]}})};
 let tree=render();await button(tree,'Skip').props.onClick();tree=render();assert.equal(pending.length,2);
 pending[0].resolve({ok:true,json:async()=>({breakdownHours:7,breakdowns:[],fetchedAt:'2026-11-02'})});await new Promise(setImmediate);tree=render();assert.doesNotMatch(renderToStaticMarkup(tree),/7\.000/);assert.equal(button(tree,'Next').props.disabled,true);
 pending[1].resolve({ok:false,status:503,json:async()=>({error:'Pulse offline'})});await new Promise(setImmediate);tree=render();assert.match(renderToStaticMarkup(tree),/Pulse offline/);assert.equal(button(tree,'Next').props.disabled,true);
 button(tree,'Retry Pulse').props.onClick();tree=render();pending[2].resolve({ok:true,json:async()=>({breakdownHours:0,breakdowns:[],fetchedAt:'2026-11-02'})});await new Promise(setImmediate);tree=render();assert.match(renderToStaticMarkup(tree),/No breakdown found/);assert.equal(button(tree,'Next').props.disabled,false);cleanup?.();
});

test('holds panel lists held assets with the express transfer button and walks through OTP verification',async()=>{
 const h=hooks();const calls=[];
 const fetch=async(url,request)=>{calls.push({url,body:JSON.parse(request.body)});return url.endsWith('/verify')?{ok:true,json:async()=>({transfer:{id:'t1',transferNo:'VT-7',status:'Completed'},completed:true})}:{ok:true,json:async()=>({transfer:{id:'t1',transferNo:'VT-7',source:'NIGAHI',destination:'JAYANT OC',status:'Awaiting source approval'},otp:{id:'otp1',expiresAt:new Date(Date.now()+600000).toISOString(),sentTo:['pm1','pm2'],channels:['telegram']}})}};
 const {VlbBatchHolds,NewEquipmentRequest,otpCountdown,holdRoles}=await compile('vlb-batch-holds.jsx',{React,useState:h.useState,useEffect:()=>{},fetch,displaySiteName},['VlbBatchHolds','NewEquipmentRequest','otpCountdown','holdRoles']);
 assert.equal(otpCountdown('2026-11-01T10:10:00Z',Date.parse('2026-11-01T10:00:30Z')),'9:30 left');assert.equal(otpCountdown('2026-11-01T10:00:00Z',Date.parse('2026-11-01T10:00:30Z')),'expired');
 assert.equal(holdRoles(['vlb_loader','elb_door']),'VLB loading machine, ELB machine');
 let changes=0;const batch={id:'batch1',site:'Jayant OC',holds:[{assetId:'19',label:'VPC-019',assetSite:'Nigahi',roles:['vlb_loader'],cards:[1,2],cardCount:2,trips:17}]};
 const render=()=>{h.reset();return VlbBatchHolds({session:{token:'t'},batch,onChanged:()=>changes++})};
 let tree=render();let html=renderToStaticMarkup(tree);
 assert.match(html,/Awaiting transfer/);assert.match(html,/VPC-019/);assert.match(html,/Nigahi/i);assert.match(html,/VLB loading machine/);
 const row=nodes(tree,n=>n.type==='tr')[1];assert.match(renderToStaticMarkup(row),/<td>2<\/td><td>17<\/td>/);
 const express=button(tree,'Express transfer (OTP)');assert.ok(express);await express.props.onClick();
 assert.deepEqual(calls[0],{url:'/api/vehicle-transfers/express',body:{batchId:'batch1',assetId:'19'}});
 tree=render();html=renderToStaticMarkup(tree);assert.match(html,/Transfer VT-7 · OTP sent to 2 PMs via Telegram · (10:00|9:5\d) left/);assert.equal(button(tree,'Express transfer (OTP)'),undefined);
 assert.equal(button(tree,'Verify').props.disabled,true);nodes(tree,n=>n.type==='input')[0].props.onChange({target:{value:'482913'}});tree=render();
 await button(tree,'Verify').props.onClick();assert.deepEqual(calls[1],{url:'/api/vehicle-transfers/express/otp1/verify',body:{otp:'482913'}});assert.equal(changes,1);
 tree=render();assert.match(renderToStaticMarkup(tree),/Transfer VT-7 completed/);
 assert.equal(VlbBatchHolds({session:{token:'t'},batch:{...batch,holds:[]}}),null,'no panel without holds');
 // The holds endpoints may not be deployed yet; the error text must show instead of breaking the page.
 const missing=async()=>({ok:false,status:404,json:async()=>{throw Error('not json')}});
 const {VlbBatchHolds:Missing}=await compile('vlb-batch-holds.jsx',{React,useState:h.useState,useEffect:()=>{},fetch:missing,displaySiteName},['VlbBatchHolds']);
 h.slots.length=0;const renderMissing=()=>{h.reset();return Missing({session:{token:'t'},batch})};
 tree=renderMissing();await button(tree,'Express transfer (OTP)').props.onClick();tree=renderMissing();assert.match(renderToStaticMarkup(tree),/not available on this server yet \(HTTP 404\)/);
 // New equipment request: door plus registration or chassis, site fixed to the batch, then OTP.
 h.slots.length=0;const equipmentCalls=[];
 const equipmentFetch=async(url,request)=>{equipmentCalls.push({url,body:JSON.parse(request.body)});return url.endsWith('/verify')?{ok:true,json:async()=>({equipment:{id:'99',door:'V-212'}})}:{ok:true,json:async()=>({request:{id:'req1',expiresAt:new Date(Date.now()+600000).toISOString(),sentTo:['pm1'],channels:['telegram']}})}};
 const {NewEquipmentRequest:Equipment}=await compile('vlb-batch-holds.jsx',{React,useState:h.useState,useEffect:()=>{},fetch:equipmentFetch,displaySiteName},['NewEquipmentRequest']);
 let created=0;const renderEquipment=()=>{h.reset();return Equipment({session:{token:'t'},batch,onCreated:()=>created++,onDismiss(){}})};
 tree=renderEquipment();html=renderToStaticMarkup(tree);assert.match(html,/Create new equipment/);assert.match(html,/<option>Vehicle<\/option><option selected="">Equipment<\/option>/);
 await button(tree,'Send OTP request').props.onClick();assert.equal(equipmentCalls.length,0);tree=renderEquipment();assert.match(renderToStaticMarkup(tree),/Enter the door number and either the registration or the chassis number/);
 const field=(tree,label)=>nodes(tree,n=>n.type==='label'&&renderToStaticMarkup(n).includes('<span>'+label))[0].props.children[1];
 field(tree,'Door number').props.onChange({target:{value:'V-212'}});tree=renderEquipment();field(tree,'Chassis').props.onChange({target:{value:'MC2XYZ'}});tree=renderEquipment();
 await button(tree,'Send OTP request').props.onClick();assert.equal(equipmentCalls[0].url,'/api/equipment/express');assert.equal(equipmentCalls[0].body.batchId,'batch1');assert.deepEqual({door:equipmentCalls[0].body.draft.door,chassis:equipmentCalls[0].body.draft.chassis,site:equipmentCalls[0].body.draft.site},{door:'V-212',chassis:'MC2XYZ',site:'Jayant OC'});
 tree=renderEquipment();assert.match(renderToStaticMarkup(tree),/OTP sent to 1 PM via Telegram/);nodes(tree,n=>n.props['aria-label']==='New equipment OTP')[0].props.onChange({target:{value:'517204'}});tree=renderEquipment();
 await button(tree,'Verify').props.onClick();assert.deepEqual(equipmentCalls[1],{url:'/api/equipment/express/req1/verify',body:{otp:'517204'}});assert.equal(created,1);
 tree=renderEquipment();assert.match(renderToStaticMarkup(tree),/V-212 has been created in the Equipment master/);
});

test('create batch shows the stage indicator and Close batch only for two-stage batches',async()=>{
 const h=hooks();const calls=[];let elbEntry=null,equipmentElb=null,lmvManual=null,lmvScan=null,dlbEntry=null;
 const fetch=async(url,request)=>{calls.push({url,method:request.method,body:request.body?JSON.parse(request.body):null});return {ok:true,json:async()=>({id:'batch1',twoStage:true,stage:'elb_open',records:[]})}};
 const Stepper=()=>null,Holds=()=>null,Equipment=()=>null;
 const {VlbCreateBatch,stageLabel}=await compile('vlb-create-batch.jsx',{React,SmartSelect:'select',useState:h.useState,useRef:h.useRef,useEffect:()=>{},fetch,canonicalSiteName,displaySiteName,bookShiftCode,systemBookDate,vlbRecordSource,vlbRecordEntryType,VlbBatchCardDetails:()=>null,VlbBatchReport:()=>null,VlbBatchGovernance:()=>null,VlbReopenDialog:()=>null,VlbFleetStepper:Stepper,VlbBatchHolds:Holds,NewEquipmentRequest:Equipment,window:{prompt:()=>'Correct VLB card V07'}},['VlbCreateBatch','stageLabel']);
 assert.equal(stageLabel('vlb_open'),'VLB open');assert.equal(stageLabel('elb_open'),'ELB open');assert.equal(stageLabel('closed'),'ELB locked · Batch closed');assert.equal(stageLabel(undefined,{closed_at:'2026-11-01'}),'ELB locked · Batch closed');
 const options={sites:['Jayant OC'],shifts:[{site:'Jayant OC',name:'Shift A',shiftCode:'I'}]},selection={site:'Jayant OC',date:'2026-11-01',shift:'S1'};
 const base={id:'batch1',name:'CMLL/JAYANT OC/1ST-NOV-26/S1/B01',site:'Jayant OC',report_date:'2026-11-01',shift:'S1',records:[],created_by:'alice'};
 const render=()=>{h.reset();return VlbCreateBatch({session:{token:'t'},onExit(){},onManual(){},onScan(){},onLmvManual:batch=>{lmvManual=batch},onLmvScan:batch=>{lmvScan=batch},onDlbEntry:batch=>{dlbEntry=batch},onElbEntry:batch=>{elbEntry=batch},onEquipmentElb:batch=>{equipmentElb=batch}})};
 render();h.slots[0]=options;h.slots[1]=selection;h.slots[8]=false;h.slots[13]=true;h.slots[14]={login:'alice',mis:true};
 // Legacy payload: no stage indicator, Save & lock batch everywhere, no two-stage components rendered.
 h.slots[3]=[{...base,created_by:'alice'}];h.slots[4]=base;h.slots[5]=base;
 let tree=render();let html=renderToStaticMarkup(tree);
 assert.doesNotMatch(html,/vlb-stage-steps/);assert.doesNotMatch(html,/Close batch/);assert.doesNotMatch(html,/Lock VLB/);assert.doesNotMatch(html,/OPEN · Jayant OC/);
 assert.ok(button(tree,'Save &amp; lock batch'));assert.equal(nodes(tree,n=>[Stepper,Holds,Equipment].includes(n.type)).length,0);
 assert.match(renderToStaticMarkup(nodes(tree,n=>n.type==='tr')[1]),/<td>OPEN<\/td>/);
 // Two-stage VLB stage: Lock VLB with blockers, ELB disabled hint, list shows VLB open.
 const vlbStage={...base,twoStage:true,stage:'vlb_open',canLockVlb:false,lockBlockers:['Awaiting transfer: VPC-019 from NIGAHI (2 cards, 17 trips).'],holds:[],fleet:[]};
 h.slots[3]=[{...base,stage:'vlb_open'}];h.slots[5]=vlbStage;h.slots[4]={...base,stage:'vlb_open'};h.slots[22]=true;
 tree=render();html=renderToStaticMarkup(tree);
 assert.match(html,/<ol class="vlb-stage-steps"[^>]*><li aria-current="step" class="current">1 VLB open<\/li><li>2 LMV open<\/li><li>3 DLB open<\/li><li>4 ELB open<\/li><li>5 ELB locked · Batch closed<\/li><\/ol>/);
 assert.equal(button(tree,'Lock VLB').props.disabled,true);assert.match(html,/Lock VLB is blocked: Awaiting transfer: VPC-019 from NIGAHI/);assert.equal(button(tree,'Add LMV manually'),undefined);assert.equal(button(tree,'Scan or upload LMV PDF'),undefined);
 assert.equal(button(tree,'Save &amp; lock batch'),undefined);assert.equal(button(tree,'Close batch'),undefined);assert.match(renderToStaticMarkup(nodes(tree,n=>n.type==='tr')[1]),/<td>VLB open<\/td>/);assert.ok(button(nodes(tree,n=>n.type==='tr')[1],'Open batch'));
 assert.equal(nodes(tree,n=>n.type===Holds).length,1);assert.equal(nodes(tree,n=>n.type===Equipment).length,0);
 button(tree,'Create new equipment').props.onClick();tree=render();assert.equal(nodes(tree,n=>n.type===Equipment).length,1);assert.equal(nodes(tree,n=>n.type===Equipment)[0].props.batch,vlbStage);
 button(tree,'Hide new equipment form').props.onClick();
 h.slots[5]={...vlbStage,canLockVlb:true,lockBlockers:[]};tree=render();assert.equal(button(tree,'Lock VLB').props.disabled,false);await button(tree,'Lock VLB').props.onClick();assert.equal(calls.at(-1).url,'/api/vlb-batches/batch1/lock-vlb');assert.equal(calls.at(-1).method,'POST');
 const lmvStage={...base,twoStage:true,stage:'lmv_open',canLockLmv:true,lmvRecords:[
  {id:1,data:{}},{id:2,data:{scanCardId:'scan',scanEntrySource:'scan'}},{id:3,data:{scanCardId:'pdf',scanEntrySource:'upload'}},
 ]};
 h.slots[5]=lmvStage;
 tree=render();html=renderToStaticMarkup(tree);
 assert.match(html,/<li aria-current="step" class="current">2 LMV open<\/li>/);
 for(const label of ['Manual (1)','Scan (1)','PDF (1)'])assert.ok(button(tree,label));
 button(tree,'Add LMV manually').props.onClick();assert.equal(lmvManual,lmvStage);
 button(tree,'Scan or upload LMV PDF').props.onClick();assert.equal(lmvScan,lmvStage);
 assert.equal(button(tree,'DLB entry · Lock LMV first').props.disabled,true);
 await button(tree,'Lock LMV').props.onClick();
 assert.equal(calls.at(-1).url,'/api/vlb-batches/batch1/lock-lmv');
 h.slots[5]={...base,twoStage:true,stage:'dlb_open',canLockDlb:true,dlbRecords:[{id:71,book_no:'CAL/DLB/01-11-26/001',data:{rigNo:'LDM21-20086',operatorName:'BHAGAVAT',shiftName:'Shift A',compressorRunning:2.1,machineRunning:4.1}}]};tree=render();
 html=renderToStaticMarkup(tree);assert.match(html,/Saved DLB entries \(1\)/);assert.match(html,/CAL\/DLB\/01-11-26\/001/);
 button(tree,'Add Drill Log Book entry').props.onClick();assert.equal(dlbEntry.id,'batch1');
 assert.equal(button(tree,'ELB entry · Lock DLB first').props.disabled,true);
 await button(tree,'Lock DLB').props.onClick();assert.equal(calls.at(-1).url,'/api/vlb-batches/batch1/lock-dlb');
 h.slots[5]={...lmvStage,stageWait:'Lock LMV in Batch 001 first.',canLockLmv:false};tree=render();
 assert.match(renderToStaticMarkup(tree),/2 LMV waiting/);
 assert.equal(button(tree,'Add LMV manually'),undefined);
 // ELB stage: the batch remains visible, while entry moves to ELB Manual instead of opening a second stepper here.
 const elbStage={...base,twoStage:true,stage:'elb_open',canEnterFleet:true,canClose:false,canUnlockVlb:true,dlbRecords:[{id:71,book_no:'CAL/DLB/01-11-26/001',data:{rigNo:'LDM21-20086',operatorName:'BHAGAVAT',shiftName:'Shift A',compressorRunning:2.1,machineRunning:4.1}}],closeBlockers:['Machines without a saved ELB: VPC-019 loaded 42 trips, no ELB saved.'],holds:[],statuses,fleetProgress:{total:3,saved:1,remaining:1,optionalUnsaved:1,skipped:0,drafts:0,loaders:1},fleet:[{assetId:'19',door:'VPC-019',equipmentName:'Excavator',trips:42,saved_at:null,draft:null},{assetId:'7',door:'D-07',equipmentName:'Dozer',trips:0,saved_at:'2026-11-01T03:00:00Z',shift_status:'maintenance',book_no:'ELB-1',logbook:{employeeName:'Ramesh',caliberId:'C5',openingHmr:120,closingHmr:124,totalWorkingHmr:4,breakdownHours:1,idleHours:3,availabilityHours:4,jobCardNo:'JC-9',remark:'Service',bookDate:'2026-11-01',location:'Jayant OC',shiftName:'Shift A'}}]};
 h.slots[3]=[{...base,stage:'elb_open',created_by:'bob'}];h.slots[4]={...base,stage:'elb_open',canClose:false};h.slots[5]=elbStage;
 tree=render();html=renderToStaticMarkup(tree);
 assert.match(html,/<li>1 VLB open<\/li><li>2 LMV open<\/li><li>3 DLB open<\/li><li aria-current="step" class="current">4 ELB open<\/li>/);
 assert.match(html,/Saved DLB entries \(1\)/);assert.match(html,/CAL\/DLB\/01-11-26\/001/);
 assert.equal(button(tree,'Continue ELB entries'),undefined);assert.equal(button(tree,'Start ELB entries'),undefined);
 assert.match(html,/ELBs saved: 1 · Required remaining: 1 · 1 optional with no saved ELB · 1 loading machine/);assert.doesNotMatch(html,/1 draft/);
 // The fleet list is the shared report table (Smart Search, a filter and sort menu on every heading), as on VLB.
 const fleetList=fleetReport(tree);
 assert.equal(fleetList.searchLabel,'Smart Search Equipment ELB');
 assert.deepEqual(cells(fleetList,fleetList.rows[0]).slice(0,6),['VPC-019','Excavator','42','Not saved','—','—']);
 assert.deepEqual(cells(fleetList,fleetList.rows[1]).slice(0,4),['D-07','Dozer','0','Maintenance']);
 assert.deepEqual(fleetList.columns.map(column=>column.label).slice(4,14),['Operator','Caliber ID','Opening HMR','Closing HMR','Working HMR','BD hours','Idle hours','Availability hours','Job card','Remarks']);
 assert.doesNotMatch(html,/Close &amp; lock ELB is blocked: Machines without a saved ELB/);
 const closeButtons=nodes(tree,n=>n.type==='button'&&React.Children.toArray(n.props.children).join('')==='Close & lock ELB');assert.ok(closeButtons.length>=2,'detail panel and open batch notice both show Close & lock ELB');assert.ok(closeButtons.every(n=>n.props.disabled));assert.match(html,/The batch owner or an MIS administrator can close and lock this ELB/);
 assert.equal(button(tree,'Save &amp; lock batch'),undefined);assert.equal(button(tree,'Lock VLB'),undefined);
 assert.match(renderToStaticMarkup(nodes(tree,n=>n.type==='tr')[1]),/<td>ELB open<\/td>/);
 button(tree,'Process Equipment ELB').props.onClick();assert.equal(equipmentElb,elbStage);
 for(const label of ['Open ELB manual / scan','Create new equipment','Manual','Scan','Upload'])assert.equal(button(tree,label),undefined,label+' is hidden during ELB');
 button(tree,'Hide Equipment ELB').props.onClick();tree=render();
 assert.equal(button(tree,'Process Equipment ELB'),undefined);
 assert.equal(nodes(tree,n=>n.props.id==='vlb-equipment-elb-details')[0].props.hidden,true);
 assert.equal(button(tree,'Show Equipment ELB').props['aria-expanded'],false);
 assert.ok(button(tree,'Unlock VLB'));assert.ok(button(tree,'Close &amp; lock ELB'));
 button(tree,'Show Equipment ELB').props.onClick();tree=render();
 assert.ok(button(tree,'Process Equipment ELB'));assert.equal(nodes(tree,n=>n.props.id==='vlb-equipment-elb-details')[0].props.hidden,false);
 assert.equal(nodes(tree,n=>n.type===Stepper).length,0,'the separate batch-page entry flow is removed');
 await button(tree,'Unlock VLB').props.onClick();assert.equal(calls.at(-1).url,'/api/vlb-batches/batch1/unlock-vlb');assert.deepEqual(calls.at(-1).body,{reason:'Correct VLB card V07'});
 h.slots[14]={login:'admin',admin:true};h.slots[3]=[{...base,stage:'elb_open',created_by:'bob',canClose:true}];
 h.slots[5]={...elbStage,canClose:true,closeBlockers:[],fleetProgress:{...elbStage.fleetProgress,saved:2,remaining:0}};tree=render();assert.equal(button(tree,'Close batch').props.disabled,false);assert.match(renderToStaticMarkup(tree),/ELBs saved: 2 · Required remaining: 0 · 1 optional with no saved ELB/);await nodes(tree,n=>n.type==='button'&&React.Children.toArray(n.props.children).join('')==='Close & lock ELB'&&!n.props.disabled)[0].props.onClick();assert.equal(calls.at(-1).url,'/api/vlb-batches/batch1/close');
 const january={...elbStage,canClose:true,closeBlockers:[],report_date:'2027-01-01'};
 h.slots[3]=[january];h.slots[4]=january;h.slots[5]=january;
 const popup=()=>nodes(render(),n=>n.props.onConfirm&&n.props.plan)[0];
 assert.equal(popup(),undefined);
 const buttons=nodes(render(),n=>n.type==='button'&&n.props.children==='Close batch');
 assert.equal(buttons.length,3,'notice, list and ELB panel');
 for(const close of buttons){
  await close.props.onClick();
  assert.equal(calls.at(-1).url,'/api/vlb-batches/batch1/close-preview');
  popup().props.onCancel();assert.equal(popup(),undefined);
 }
 await buttons[0].props.onClick();
 await popup().props.onConfirm({answer:'no',stamp:'checked'});
 assert.equal(calls.at(-1).url,'/api/vlb-batches/batch1/close');
 assert.deepEqual(calls.at(-1).body.tripDecision,{answer:'no',stamp:'checked'});
 h.slots[5]={...elbStage,stage:'closed',closed_at:'2026-11-03T12:00:00Z'};tree=render();assert.match(renderToStaticMarkup(tree),/Saved DLB entries \(1\)/);
 const source=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');assert.ok(source.includes("onElbEntry={batch=>{rememberVlbEntryBatch(session,batch);selectMenu('Equipment Log Book Options')}}"),'main.jsx routes ELB entry choices from the batch');assert.ok(source.includes("onEquipmentElb={batch=>{rememberVlbEntryBatch(session,batch);selectMenu('Equipment Log Book')}}"),'main.jsx routes equipment processing directly to the contextual ELB report');
});

test('site batches and the Equipment ELB fleet sort by a heading, numbers by value and "—" last',async()=>{
 const h=hooks();
 const {VlbCreateBatch}=await compile('vlb-create-batch.jsx',{React,SmartSelect:'select',useState:h.useState,useRef:h.useRef,useEffect:()=>{},fetch:async()=>({ok:true,json:async()=>({})}),canonicalSiteName,displaySiteName,bookShiftCode,systemBookDate,vlbRecordSource,vlbRecordEntryType,VlbBatchCardDetails:()=>null,VlbBatchReport:()=>null,VlbBatchGovernance:()=>null,VlbReopenDialog:()=>null,VlbBatchHolds:()=>null,NewEquipmentRequest:()=>null,window:{}},['VlbCreateBatch']);
 const base={site:'Jayant OC',report_date:'2026-11-01',shift:'S1',records:[],created_by:'alice',twoStage:true,stage:'elb_open'};
 const machine=(assetId,door,trips,openingHmr,saved=true)=>({assetId,door,equipmentName:'Excavator',trips,saved_at:saved?'2026-11-01T03:00:00Z':null,shift_status:'working',book_no:'ELB-'+assetId,logbook:saved?{openingHmr,closingHmr:openingHmr+5}:{}});
 const viewed={...base,id:'b1',name:'B01',holds:[],statuses,fleet:[machine('1','V-9',42,120),machine('2','V-10',7,99),machine('3','V-11',100,1005),machine('4','V-12',3,null,false)]};
 const render=()=>{h.reset();return VlbCreateBatch({session:{token:'t'},onExit(){},onManual(){},onScan(){}})};
 render();h.slots[0]={sites:['Jayant OC'],shifts:[{site:'Jayant OC',name:'Shift A',shiftCode:'I'}]};h.slots[1]={site:'Jayant OC',date:'2026-11-01',shift:'S1'};h.slots[8]=false;h.slots[13]=true;h.slots[14]={login:'alice',mis:true};h.slots[22]=true;
 h.slots[3]=[{...base,id:'a',name:'B01',entry_count:'9'},{...base,id:'b',name:'B02',entry_count:'120'},{...base,id:'c',name:'B03',entry_count:'40'}];h.slots[5]=viewed;
 let tree=render();
 // Sorted the way the shared report table sorts a blanksLast column: by sortValue, "—" at the bottom both ways.
 const fleetList=fleetReport(tree),doors=rows=>rows.map(row=>row.door);
 const order=(key,direction)=>{const column=fleetList.columns.find(item=>item.key===key);return doors(sortRowsBlanksLast(fleetList.rows,{key,direction},row=>column.sortValue(row)));};
 assert.deepEqual(doors(fleetList.rows),['V-9','V-10','V-11','V-12'],'fleet keeps its order until a heading is used');
 assert.deepEqual(defaultDurationSort(fleetList.columns),{key:'',direction:'asc'},'BD hours does not sort the fleet when it opens');
 assert.ok(fleetList.columns.every(column=>column.blanksLast),'"—" stays at the bottom in every column');
 assert.deepEqual(order('trips','asc'),['V-12','V-10','V-9','V-11'],'trips sort as numbers');
 assert.deepEqual(order('openingHmr','asc'),['V-10','V-9','V-11','V-12'],'opening HMR as numbers, unsaved "—" last');
 assert.deepEqual(order('openingHmr','desc'),['V-11','V-9','V-10','V-12'],'high to low keeps "—" last');
 assert.deepEqual(order('door','asc'),['V-9','V-10','V-11','V-12'],'door numbers compare naturally');
 // Site batches: Cards sorts by value; the action column has no sort button.
 const siteTable=tree=>nodes(tree,n=>n.type==='div'&&n.props.id==='vlb-batch-site-panel')[0];
 const batchNames=tree=>nodes(siteTable(tree),n=>n.type==='tr').slice(1).map(row=>renderToStaticMarkup(row).match(/<td>(B0\d)<\/td>/)[1]);
 assert.deepEqual(nodes(siteTable(tree),n=>n.props?.sortKey).map(n=>n.props.label),['Batch ID','Cards','VLB','LMV','DLB','ELB','Status']);
 assert.deepEqual(batchNames(tree),['B01','B02','B03']);
 nodes(siteTable(tree),n=>n.props?.sortKey==='cards')[0].props.onSort('cards');tree=render();
 assert.deepEqual(batchNames(tree),['B01','B03','B02'],'9, 40, 120 by value');
 nodes(siteTable(tree),n=>n.props?.sortKey==='cards')[0].props.onSort('cards');tree=render();
 assert.deepEqual(batchNames(tree),['B02','B03','B01']);
});

test('ELB fleet table shows a serial number column before Door',()=>{
 // The shared report table numbers its rows itself (Sr. No. before the first column), so the old CSS counter is gone.
 const main=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');
 assert.ok(main.includes('rowAction, rowEditor, serialColumn = true, stepLook = false'),'report tables number their rows');
 const section=main.slice(main.indexOf('function ReportSection('),main.indexOf('function ReportSection(')+6000);
 assert.ok(!section.includes('serialColumn'),'ReportSection keeps the Sr. No. column');
 assert.ok(!readFileSync(new URL('../src/log-book-readability.css',import.meta.url),'utf8').includes('vlb-fleet-table'));
});

test('batch report adds the machine-wise shift report with totals only when the server supplies it',async()=>{
 const h=hooks();const ReportSection=()=>null;
 const {VlbBatchReport,MachineReport}=await compile('vlb-batch-report.jsx',{React,useState:h.useState,vlbRecordEntryType,vlbRecordSource,vlbRecordTrips,displaySiteName,meterCorrectionReport},['VlbBatchReport','MachineReport']);
 const records=[{id:1,book_no:'VLB-1',data:{door:'V07'}}];
 const batch={id:'b',name:'B01',site:'Jayant OC',report_date:'2026-11-01',shift:'S1',records};
 h.reset();let tree=VlbBatchReport({batch,ReportSection});assert.equal(nodes(tree,n=>n.type===ReportSection).length,1,'legacy batches include the report section');
 const machineReport={loaders:[{assetId:'19',door:'VPC-019',equipmentName:'Excavator',status:'working',statusLabel:'Working',trips:42,sourceCards:5,operator:'Ramesh',openingHmr:1200,closingHmr:1206.5,hours:6.5,tripsPerHour:6.46,breakdownHours:0,bookNo:'ELB-2'}],others:[{assetId:'7',door:'D-07',equipmentName:'Dozer',status:'maintenance',statusLabel:'Maintenance',trips:0,hours:0,remark:'Service due'}],totals:{machines:2,trips:42,hours:6.5,working:1,down:1,idle:0}};
 h.reset();tree=VlbBatchReport({batch:{...batch,machineReport,statuses},ReportSection});
 assert.equal(nodes(tree,n=>n.type===ReportSection).length,1);const machine=nodes(tree,n=>n.type===MachineReport)[0];assert.equal(machine.props.report,machineReport);
 const html=renderToStaticMarkup(tree);
 assert.match(html,/Machine-wise shift report/);
 assert.match(html,/<td>VPC-019<\/td><td>Excavator<\/td><td>42<\/td><td>5<\/td><td>Ramesh<\/td><td>1200<\/td><td>1206.5<\/td><td>6.5<\/td><td>6.46<\/td><td>0<\/td><td>Working<\/td><td>ELB-2<\/td>/);
 assert.match(html,/Other equipment/);assert.match(html,/<td>D-07<\/td><td>Dozer<\/td><td colSpan="5">Maintenance<\/td><td>0<\/td>/);assert.match(html,/Service due/);
 assert.match(html,/Totals · 2 machines<\/th><th>42<\/th>/);assert.match(html,/Fleet summary: 2 machines · 1 working · 1 down · 0 idle/);
});

test('View report keeps the unbatched action beside stages and shows entry options only while VLB is open',async()=>{
 const h=hooks(),calls=[];
 const batch={id:'selected-batch',name:'Jayant batch',site:'Jayant OC',report_date:'2026-11-03',shift:'S1',records:[{data:{}},{data:{scanCardId:'scan',scanEntrySource:'scan'}},{data:{scanCardId:'upload',scanEntrySource:'upload'}}],twoStage:true,stage:'vlb_open',closed_at:null};
 const browser={location:{href:'https://example.test/?page=vlb-create-batch'},history:{replaceState(_state,_unused,path){browser.location.href=new URL(path,browser.location.href).href}}};
 const fetch=async url=>{calls.push(url);return {ok:true,json:async()=>batch}};
 const Report=()=>null;
 const {VlbCreateBatch}=await compile('vlb-create-batch.jsx',{React,SmartSelect:'select',useState:h.useState,useRef:h.useRef,useEffect:()=>{},fetch,canonicalSiteName,displaySiteName,bookShiftCode,systemBookDate,vlbRecordSource,vlbRecordEntryType,VlbBatchCardDetails:()=>null,VlbBatchReport:Report,VlbBatchGovernance:()=>null,VlbReopenDialog:()=>null,VlbFleetStepper:()=>null,VlbBatchHolds:()=>null,NewEquipmentRequest:()=>null,window:browser},['VlbCreateBatch']);
 const entered=[];
 const render=()=>{h.reset();return VlbCreateBatch({session:{token:'test'},onExit(){},onManual:value=>entered.push(['manual',value.id]),onScan:value=>{entered.push(['scan',value.id]);browser.location.href='https://example.test/?page=trip-scan'}})};
 render();h.slots[0]={sites:['Jayant OC'],shifts:[]};h.slots[3]=[batch];h.slots[8]=false;h.slots[13]=true;h.slots[14]={login:'alice',mis:true};
 let tree=render();assert.equal(nodes(tree,n=>n.props['aria-label']==='Batch entry options').length,0);
 await button(tree,'View report').props.onClick();tree=render();
 assert.deepEqual(calls,['/api/vlb-batches/selected-batch']);
 for(const selected of [batch,{...batch,stage:'elb_open'},{...batch,stage:'closed',closed_at:'2026-11-03T12:00:00Z'}]){
  h.slots[5]=selected;tree=render();
  const entryOptions=nodes(tree,n=>n.props['aria-label']==='Batch entry options');
  assert.equal(entryOptions.length,selected.stage==='vlb_open'?1:0);
  for(const label of ['Manual','Scan','PDF'])assert.equal(Boolean(button(tree,label)),selected.stage==='vlb_open');
  if(selected.stage==='vlb_open'){
   assert.match(renderToStaticMarkup(entryOptions[0]),/Manual \(1\).*Scan \(1\).*PDF \(1\)/);
   button(tree,'Scan').props.onClick();tree=render();assert.equal(nodes(tree,n=>n.type===Report)[0].props.entryType,'scan');
   button(tree,'Scan').props.onClick();tree=render();assert.equal(nodes(tree,n=>n.type===Report)[0].props.entryType,'');
  }
  const toolbar=nodes(tree,n=>n.props.className==='vlb-batch-stage-toolbar')[0];
  assert.ok(toolbar);assert.ok(button(toolbar,'Show unbatched entries'));
  assert.equal(React.Children.toArray(toolbar.props.children)[0].props.stage,selected.stage);
  assert.doesNotMatch(renderToStaticMarkup(tree),/OPEN · Jayant OC · 2026-11-03 · S1/);
 }
 assert.deepEqual(entered,[]);
});

test('saved ELB buttons stay disabled after saving and unsaved machines remain selectable',async()=>{
 const h=hooks();
 const fetch=async()=>({ok:true,json:async()=>({fleet:[{...fleet[0],saved_at:'now'},fleet[1],fleet[2]]})});
 const {VlbFleetStepper}=await compile('vlb-fleet-stepper.jsx',{React,SmartSelect:'select',useState:h.useState,useEffect:()=>{},fetch,crypto:{randomUUID:()=>'key'}},['VlbFleetStepper']);
 const render=()=>{h.reset();return VlbFleetStepper({session:{token:'t'},batch:{id:'batch1',fleet,statuses},options:{employees:[]},embedded:true})};
 let tree=render();
 assert.equal(button(tree,'Saved').props.disabled,true);
 assert.equal(button(tree,'Enter ELB').props.disabled,false);
 button(tree,'Saved').props.onClick();tree=render();
 assert.match(renderToStaticMarkup(nodes(tree,n=>n.type==='tr'&&n.props['aria-selected']===true)[0]),/VPC-019/,'saved rows cannot be selected even through the handler');
 h.slots[9]={key:['batch1','19','','','','',8].join(':'),loading:false,data:{breakdownHours:0,breakdowns:[]},error:''};tree=render();
 chooseShift(tree);tree=render();
 await button(tree,'Next').props.onClick();tree=render();
 const savedButtons=nodes(tree,n=>n.type==='button'&&n.props.children==='Saved');
 assert.equal(savedButtons.length,2);
 assert.ok(savedButtons.every(n=>n.props.disabled));
 assert.match(renderToStaticMarkup(nodes(tree,n=>n.type==='tr'&&n.props['aria-selected']===true)[0]),/G-08/,'save advances to the next unsaved machine');
});


test('admins can open saved ELBs, edit prefilled values and save the current revision',async()=>{
 const h=hooks(),calls=[];
 const savedFleet=fleet.map(item=>item.assetId==='7'?{...item,logbook_revision:4,logbook:{openingHmr:100,closingHmr:104,statusReason:'Original'}}:item);
 const fetch=async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return {ok:true,json:async()=>({fleet:savedFleet})}};
 const {VlbFleetStepper}=await compile('vlb-fleet-stepper.jsx',{React,SmartSelect:'select',useState:h.useState,useEffect:()=>{},fetch,crypto:{randomUUID:()=>'key'}},['VlbFleetStepper']);
 const render=()=>{h.reset();return VlbFleetStepper({session:{token:'t'},batch:{id:'batch1',fleet:savedFleet,statuses,canEditSavedFleet:true},options:{employees:[]},embedded:true})};
 let tree=render();assert.equal(button(tree,'Edit').props.disabled,false);button(tree,'Edit').props.onClick();tree=render();
 const remark=nodes(tree,n=>n.type==='input'&&n.props.value==='Original')[0];assert.ok(remark,'saved data pre-fills the editor');remark.props.onChange({target:{value:'Corrected'}});
 h.slots[9]={key:['batch1','7','','','','',8].join(':'),loading:false,data:{breakdownHours:0,breakdowns:[]},error:''};tree=render();
 assert.equal(button(tree,'Skip').props.disabled,true);
 chooseShift(tree);tree=render();
 await button(tree,'Save changes').props.onClick();
 assert.equal(calls[0].url,'/api/vlb-batches/batch1/fleet/7');assert.equal(calls[0].body.revision,4);assert.equal(calls[0].body.statusReason,'Corrected');
});

test('ELB machine controls share filtered and sorted rows with print and export, and select the correct machine',async()=>{
 const h=hooks();
 const ExportMenu=()=>null;
 const {VlbFleetStepper}=await compile('vlb-fleet-stepper.jsx',{React,SmartSelect:'select',useState:h.useState,useEffect:()=>{}},['VlbFleetStepper']);
 const batch={id:'batch1',name:'B10',fleet,statuses};
 const render=()=>{h.reset();return VlbFleetStepper({session:{token:'t'},batch,embedded:true,ExportMenu})};
 const change=(control,value)=>control.props.onChange({target:{value}});
 const list=tree=>nodes(tree,node=>node.props.className?.split(' ').includes('vlb-fleet-machine-list'))[0];
 const rowKeys=tree=>nodes(list(tree),node=>node.type==='tr'&&node.key!=null).map(node=>node.key);
 const search=tree=>nodes(list(tree),node=>node.type==='input'&&node.props.type==='search')[0];
 const select=(tree,index)=>nodes(list(tree),node=>node.type==='select')[index];
 let tree=render();
 change(select(tree,1),'trips:asc');tree=render();
 assert.deepEqual(rowKeys(tree),['7','8','19']);
 change(select(tree,0),'Not saved');tree=render();
 assert.deepEqual(rowKeys(tree),['8','19']);
 const menus=nodes(tree,node=>node.type===ExportMenu);
 assert.equal(menus.length,1,'one Smart Print menu with PDF, Excel and Smart Print');
 assert.equal(menus[0].props.printOnly,undefined);
 for(const menu of menus){
  assert.deepEqual(menu.props.rows.map(item=>item.assetId),['8','19']);
  assert.match(menu.props.title,/B10/);
 }
 button(list(tree),'Enter ELB').props.onClick();tree=render();
 assert.equal(nodes(list(tree),node=>node.props['aria-selected']===true)[0].key,'8');
 change(search(tree),'vpc019 excavator');tree=render();
 assert.deepEqual(rowKeys(tree),['19']);
 change(search(tree),'no matching machine');tree=render();
 assert.match(renderToStaticMarkup(list(tree)),/No machines match/);
 assert.equal(nodes(tree,node=>node.type===ExportMenu).length,0);
 button(list(tree),'Reset view').props.onClick();
 assert.deepEqual(rowKeys(render()),['19','7','8']);
});

test('machine report headers toggle numeric sorting and keep missing values last within equipment groups',async()=>{
 const h=hooks();
 const {MachineReport}=await compile('vlb-batch-report.jsx',{React,useState:h.useState,vlbRecordSource},['MachineReport']);
 const report={loaders:[{assetId:'a',door:'V10',trips:10},{assetId:'b',door:'V2',trips:2},{assetId:'c',door:'V3',trips:null}],others:[{assetId:'d',door:'D10'},{assetId:'e',door:'D2'}],totals:{trips:12}};
 const render=()=>{h.reset();return MachineReport({report})};
 const doors=tree=>nodes(tree,n=>n.type==='tr'&&n.key!=null).map(n=>React.Children.toArray(n.props.children)[0].props.children);
 const headings=tree=>nodes(tree,n=>n.type===SortableHeader);
 const sortBy=(tree,key)=>headings(tree).find(n=>n.props.sortKey===key).props.onSort(key);
 let tree=render();assert.equal(headings(tree).length,12);
 sortBy(tree,'trips');tree=render();assert.deepEqual(doors(tree),['V2','V10','V3','D10','D2']);assert.deepEqual(headings(tree)[0].props.sort,{key:'trips',direction:'asc'});
 sortBy(tree,'trips');tree=render();assert.deepEqual(doors(tree),['V10','V2','V3','D10','D2']);
 sortBy(tree,'door');tree=render();assert.deepEqual(doors(tree),['V2','V3','V10','D2','D10']);assert.equal(report.loaders[0].door,'V10');assert.match(renderToStaticMarkup(tree),/Totals · 5 machines/);
});

test('a batch owner can start an additional ELB card from the same machine row',async()=>{
 const h=hooks(),calls=[];
 const savedFleet=fleet.map(item=>item.assetId==='7'?{...item,logbook_revision:4,logbook:{employeeId:'1',openingHmr:100,closingHmr:104,shiftHours:8}}:item);
 const fetch=async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return {ok:true,json:async()=>({fleet:savedFleet})}};
 const {VlbFleetStepper}=await compile('vlb-fleet-stepper.jsx',{React,SmartSelect:'select',useState:h.useState,useEffect:()=>{},fetch,crypto:{randomUUID:()=>'relief-key'}},['VlbFleetStepper']);
 const render=()=>{h.reset();return VlbFleetStepper({session:{token:'t'},batch:{id:'batch1',stage:'elb_open',fleet:savedFleet,statuses,canEnterFleet:true},options:{employees:[]},embedded:true})};
 button(render(),'Add relief card').props.onClick();
 h.slots[9]={key:['batch1','7','','','','',8].join(':'),loading:false,data:{breakdownHours:0,breakdowns:[],shiftHours:8},error:''};
 const tree=render();
 assert.ok(nodes(tree,n=>n.type==='input'&&n.props.value==='104').length,'the prior closing HMR pre-fills the opening HMR');
 await button(tree,'Save relief card').props.onClick();
 assert.equal(calls[0].url,'/api/vlb-batches/batch1/fleet/7');
 assert.equal(calls[0].body.additionalCard,true);
 assert.equal(calls[0].body.employeeId,'');
 assert.equal(calls[0].body.revision,undefined);
 assert.equal(calls[0].body.requestKey,'relief-key');
});

// Owner, 2 Dec 2026: Day / Night is for LMV only. From duty date 1 Dec the ELB Manual machine entry offers the batch
// shift alone (already chosen, Shift Hrs is still picked); a card saved as Day keeps Day (test/day-night-lmv-only.test.mjs).
test('ELB Manual machine entry offers Day / Night only before 1 December, or on a card saved with it',async()=>{
 const shiftList=async(report_date,machine=fleet[0])=>{
  const h=hooks();
  const {VlbFleetStepper}=await compile('vlb-fleet-stepper.jsx',{React,SmartSelect:'select',useState:h.useState,useEffect:()=>{}},['VlbFleetStepper']);
  const tree=VlbFleetStepper({session:{token:'t'},batch:{id:'batch1',site:'Sasti OC',shift:'S1',report_date,fleet:[machine]},options:{employees:[]},embedded:true});
  const select=nodes(tree,n=>n.props['aria-label']==='Manual ELB Shift')[0];
  return {options:nodes(select,n=>n.type==='option').map(n=>n.props.value),value:select.props.value,hours:nodes(tree,n=>n.props['aria-label']==='Manual ELB Shift Hrs')[0].props.value};
 };
 assert.deepEqual(await shiftList('2026-11-30'),{options:['','batch','day','night'],value:'',hours:''});
 assert.deepEqual(await shiftList('2026-12-01'),{options:['','batch'],value:'batch',hours:8},'the only choices, the batch shift and 8 Hrs, are already made (strict shift rule, 3 Dec 2026)');
 assert.deepEqual(await shiftList('2026-12-01',{...fleet[0],saved_at:'2026-12-01T03:00:00Z',logbook:{manualShift:'day',shiftHours:12}}),{options:['','batch','day'],value:'day',hours:12});
});

test('Jayant OC displays its server-provided Shift Master duration without an editable 8/12 restriction',async()=>{
 for(const [site,shift,expected,disabled] of [['Jayant OC','S2',[8],true],['jayant ob','S2',[8],true],['Jayant OC','S1',[8],true],['Sasti OC','S2',['',8,12],false]]){
  const h=hooks();
  const {VlbFleetStepper}=await compile('vlb-fleet-stepper.jsx',{React,SmartSelect:'select',useState:h.useState,useEffect:()=>{}},['VlbFleetStepper']);
  const tree=VlbFleetStepper({session:{token:'t'},batch:{id:'batch1',site,shift,fleet:[{...fleet[0],logbook:{shiftHours:8}}]},options:{employees:[]},embedded:true});
  const select=nodes(tree,n=>n.props['aria-label']==='Manual ELB Shift Hrs')[0];
  assert.deepEqual(nodes(select,n=>n.type==='option').map(n=>n.props.value),expected);
  assert.equal(select.props.value,8);
  assert.equal(select.props.disabled,disabled);
 }
});

test('Site batches use the shared report table when the page has it: filters on every heading, actions kept',async()=>{
 const h=hooks(),ReportSection=()=>null;let viewed=null;
 const {VlbCreateBatch}=await compile('vlb-create-batch.jsx',{React,SmartSelect:'select',useState:h.useState,useRef:h.useRef,useEffect:()=>{},fetch:async()=>({ok:true,json:async()=>({})}),canonicalSiteName,displaySiteName,bookShiftCode,systemBookDate,vlbRecordSource,vlbRecordEntryType,VlbBatchCardDetails:()=>null,VlbBatchReport:()=>null,VlbBatchGovernance:()=>null,VlbReopenDialog:()=>null,VlbBatchHolds:()=>null,NewEquipmentRequest:()=>null,window:{}},['VlbCreateBatch']);
 const base={site:'Jayant OC',report_date:'2026-11-01',shift:'S1',records:[],created_by:'alice',twoStage:true,stage:'vlb_open'};
 const render=()=>{h.reset();return VlbCreateBatch({session:{token:'t'},ReportSection,onExit(){},onManual(){},onScan(){}})};
 render();h.slots[0]={sites:['Jayant OC'],shifts:[{site:'Jayant OC',name:'Shift A',shiftCode:'I'}]};h.slots[8]=false;h.slots[13]=true;h.slots[14]={login:'alice',mis:true};h.slots[22]=true;
 h.slots[3]=[{...base,id:'a',name:'B01',entry_count:'9'},{...base,id:'b',name:'B02',entry_count:'120'},{...base,id:'c',name:'B03',entry_count:'40'}];
 const list=nodes(render(),n=>n.type===ReportSection&&n.props.category==='vlb-site-batches')[0].props;
 assert.equal(list.showSearch,false,'the Search batches box stays the one search');
 assert.deepEqual(list.columns.map(column=>column.label),['Batch ID','Cards','VLB','LMV','DLB','ELB','Status','Action']);
 assert.deepEqual(list.rows.map(b=>b.name),['B01','B02','B03']);
 const cards=list.columns.find(column=>column.key==='cards');
 assert.deepEqual(sortRowsBlanksLast(list.rows,{key:'cards',direction:'asc'},b=>cards.sortValue(b)).map(b=>b.name),['B01','B03','B02'],'9, 40, 120 by value');
 const actions=list.columns.at(-1).render(list.rows[0]);
 assert.ok(nodes(actions,n=>n.type==='button'&&React.Children.toArray(n.props.children).join('')==='View report').length,'View report stays on every row');
 assert.equal(nodes(render(),n=>n.type==='div'&&n.props.id==='vlb-batch-site-panel')[0]&&nodes(nodes(render(),n=>n.type==='div'&&n.props.id==='vlb-batch-site-panel')[0],n=>n.type==='table').length,0,'no second, hand-drawn table');
});

test('machine report heading menus sort and filter without changing equipment groups or source rows',async()=>{
 const h=hooks();
 const {MachineReport}=await compile('vlb-batch-report.jsx',{React,useState:h.useState,vlbRecordSource},['MachineReport']);
 const report={loaders:[{assetId:'a',door:'V10',trips:10},{assetId:'b',door:'V2',trips:2},{assetId:'c',door:'V3',trips:null}],others:[{assetId:'d',door:'D10'},{assetId:'e',door:'D2'}],totals:{trips:12}};
 const render=()=>{h.reset();return MachineReport({report})};
 const doors=tree=>nodes(tree,n=>n.type==='tr'&&n.key!=null).map(n=>React.Children.toArray(n.props.children)[0].props.children);
 const heading=(tree,key)=>nodes(tree,n=>n.type===SortableHeader&&n.props.sortKey===key)[0];
 const sortBy=(tree,key,direction)=>{const header=heading(tree,key);header.props.onSort(columnSortRequest(header.props.sort,key,direction));};
 let tree=render();assert.equal(nodes(tree,n=>n.type===SortableHeader).length,12);
 sortBy(tree,'trips','asc');tree=render();assert.deepEqual(doors(tree),['V2','V10','V3','D10','D2']);assert.equal(sortLevels(heading(tree,'trips').props.sort)[0].direction,'asc');
 sortBy(tree,'trips','desc');tree=render();assert.deepEqual(doors(tree),['V10','V2','V3','D10','D2']);
 sortBy(tree,'door','asc');tree=render();assert.deepEqual(doors(tree),['V2','V3','V10','D2','D10']);
 let header=heading(tree,'trips');assert.deepEqual(tableColumnValues(header.props.sort,'trips'),['','2','10']);header.props.onSort(columnFilterRequest(header.props.sort,'trips','2'));
 tree=render();assert.deepEqual(doors(tree),['V2']);assert.match(renderToStaticMarkup(tree),/Totals · 5 machines/);
 header=heading(tree,'trips');header.props.onSort(columnFilterRequest(header.props.sort,'trips',''));tree=render();assert.deepEqual(doors(tree),['V2','V3','V10','D2','D10']);assert.equal(report.loaders[0].door,'V10');
});


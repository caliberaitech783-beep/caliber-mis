import {needsTripDecision} from '../shared/batch-trip-exceptions.mjs';
import {lmvExcludedFromBatch} from '../shared/duty-shift.mjs';
import {cardOperatorsLabel} from '../shared/one-elb-card-per-person.mjs';
import {SortableHeader,sortRowsBlanksLast} from './helpers/sortable-table-stub.mjs';
import {TableSmartPrint} from './helpers/smart-print-stub.mjs';
import {ActionsTable} from './helpers/actions-table-stub.mjs';
import {sortRows} from '../src/sort-rows.mjs';
import {matchesSmartSearch} from '../shared/smart-search.mjs';
import {meterCorrectionReport} from '../shared/scan-meter-history.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {displaySiteName} from '../shared/region-scope.mjs';
import {withLmvEntrySite} from '../src/vlb-entry-context.mjs';
import {activeWorkOrders,bookShiftCode,systemBookDate} from '../shared/trip-card-rules.mjs';
import {vlbRecordSource,vlbRecordEntryType,vlbRecordTrips} from '../shared/vlb-batch-format.mjs';
import {requestedMisPage,misPageUrl} from '../src/mis-navigation.mjs';
import {misPageAllowed,misRequestAllowed} from '../shared/mis-application-access.mjs';
import {formatDisplayDateTime} from '../shared/date-time-format.mjs';

async function compile(file,scope,names){
 scope={needsTripDecision,BatchTripDialog:()=>null,lmvExcludedFromBatch,StepBackButton:()=>null,TableSmartPrint,ActionsTable,SortableHeader,sortRowsBlanksLast,WaitingScans:()=>null,ShiftCardOrder:()=>null,BatchHrGate:()=>null,SmartSearchReport:()=>null,...(file==='vlb-create-batch.jsx'?{DlbSavedCardsReport:()=>null,DlbCardDetails:()=>null,DrillLogBook:()=>null}:{}),...scope};
 scope={activeWorkOrders,WorkOrderJobSelect:()=>null,...scope};
 const source=readFileSync(new URL('../src/'+file,import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export function','function').replaceAll('export const','const');
 const {code}=await transformWithOxc(source,file,{jsx:{runtime:'classic'}});
 return new Function(...Object.keys(scope),code+';return {'+names.join(',')+'}')(...Object.values(scope));
}
const nodes=(tree,predicate)=>{const found=[];const visit=node=>{if(Array.isArray(node))return node.forEach(visit);if(!React.isValidElement(node))return;if(predicate(node))found.push(node);visit(node.props.children)};visit(tree);return found};
test('VLB and ELB show three entry options and both permissions can open the shared operational batch',async()=>{
 const icon=()=>null,{LogBookModeChoice}=await compile('log-book-mode-choice.jsx',{React,BookOpen:icon,Keyboard:icon,ScanLine:icon,Layers:icon},['LogBookModeChoice']);
 const cards=nodes(LogBookModeChoice({kind:'vehicle'}),n=>n.type==='button');assert.equal(cards.length,3);assert.doesNotMatch(renderToStaticMarkup(LogBookModeChoice({kind:'vehicle'})),/Create Batch/);
 const main=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');assert.ok(main.includes("{label:'Create Batch',page:'Create VLB Batch'},{label:'Vehicle Log Book (VLB)'"));assert.ok(main.includes("activePages:['Vehicle Log Book','Trip Card Bulk Scan','Saved VLB']"));
 assert.equal(nodes(LogBookModeChoice({kind:'equipment'}),n=>n.type==='button').length,3);
 assert.equal(requestedMisPage('?page=vlb-create-batch'),'Create VLB Batch');
 assert.equal(misPageUrl('https://mis.example/?page=trip-scan&batch=old','Create VLB Batch'),'/?page=vlb-create-batch');
 const session={permissions:{separateMisCredentials:true,misDesktopAccess:['Vehicle Log Book']}};
 assert.ok(misPageAllowed(session,'Create VLB Batch','desktop'));
 for(const [path,method] of [['/api/vlb-batches','GET'],['/api/vlb-batches/preview','GET'],['/api/vlb-batches','POST'],['/api/vlb-batches/id/close','POST']])assert.ok(misRequestAllowed(session,{path,method}));
 const elbSession={...session,permissions:{...session.permissions,misDesktopAccess:['Equipment Log Book']}};
 assert.equal(misPageAllowed(elbSession,'Create VLB Batch','desktop'),true);
 assert.equal(misRequestAllowed(elbSession,{path:'/api/vlb-batches',method:'GET'}),true);
 assert.equal(misRequestAllowed(elbSession,{path:'/api/vlb-batches/00000000-0000-4000-8000-000000000001/fleet/7',method:'POST'}),true);
 assert.equal(misRequestAllowed(elbSession,{path:'/api/vlb-batches/00000000-0000-4000-8000-000000000001/close',method:'POST'}),true);
 assert.equal(misRequestAllowed(elbSession,{path:'/api/vlb-batches/00000000-0000-4000-8000-000000000001/close-preview',method:'POST'}),true);
 assert.equal(misRequestAllowed(elbSession,{path:'/api/vlb-batches',method:'POST'}),false,'ELB-only access cannot create or lock the VLB stage');
});

test('LMV Manual and Scan preselect the account site in the batch picker',async()=>{
 for(const entryMode of ['manual','scan']){
  const slots=[],effects=[];
  let cursor=0;
  const useState=initial=>{
   const index=cursor++;
   if(!(index in slots))slots[index]=typeof initial==='function'?initial():initial;
   return [slots[index],value=>slots[index]=typeof value==='function'?value(slots[index]):value];
  };
  const {VlbCreateBatch}=await compile('vlb-create-batch.jsx',{
   React,useState,useRef:value=>useState(()=>({current:value}))[0],useEffect:effect=>effects.push(effect),
   canonicalSiteName,displaySiteName,withLmvEntrySite,bookShiftCode,systemBookDate,
   fetch:async url=>{
    assert.equal(url,'/api/log-books/options?view=batch-picker'+(entryMode==='scan'?'&scan=1':''));
    return {ok:true,json:async()=>({accountLocation:'Sasti OC',sites:['Jayant OC'],shifts:[]})};
   }
  },['VlbCreateBatch']);
  const render=()=>{cursor=0;effects.length=0;return VlbCreateBatch({session:{login:'operator',token:'test'},entryMode,entryKind:'lmv'})};
  render();
  const cleanup=effects.find(effect=>String(effect).includes('/api/log-books/options'))();
  await new Promise(resolve=>setImmediate(resolve));
  const [select]=nodes(render(),node=>node.type==='select');
  assert.equal(select.props.value,'Sasti OC');
  assert.ok(nodes(select,node=>node.type==='option').some(option=>option.props.children==='Sasti OC'));
  cleanup();
 }
});

test('dedicated PM navigation permits only review routes without granting VLB editing permissions',()=>{
 const pm={role:'super',permissions:{separateMisCredentials:true,adminLevel:'Manager',managerRoles:['Project Manager'],misDesktopAccess:[]}};
 assert.equal(requestedMisPage('?page=vlb-batch-approvals'),'Batch reopening approvals');
 assert.equal(misPageAllowed(pm,'Batch reopening approvals'),true);
 assert.equal(misRequestAllowed(pm,{path:'/api/vlb-batches/approvals',method:'GET'}),true);
 const path='/api/vlb-batches/00000000-0000-4000-8000-000000000001';
 assert.equal(misRequestAllowed(pm,{path:path+'/reopen-decision',method:'POST'}),true);
 for(const route of ['/api/vlb-batches',path+'/reopen-request',path+'/reopen',path+'/close'])assert.equal(misRequestAllowed(pm,{path:route,method:'POST'}),false);
 const production={...pm,permissions:{...pm.permissions,managerRoles:['Production Manager']}};
 assert.equal(misPageAllowed(production,'Batch reopening approvals'),false);
 assert.equal(misRequestAllowed(production,{path:path+'/reopen-decision',method:'POST'}),false);
});

test('Create and Close Batch controls follow saved membership and open batch state',async()=>{
 const slots=[];let cursor=0;const calls=[];
 const useState=initial=>{const index=cursor++;if(!(index in slots))slots[index]=typeof initial==='function'?initial():initial;return [slots[index],value=>slots[index]=typeof value==='function'?value(slots[index]):value]};
 const records=[{id:1,book_no:'VLB-1',data:{door:'V07'}},{id:2,book_no:'VLB-2',data:{door:'V12',scanCardId:'saved-scan'}}],batch={id:'batch1',name:'CMLL/SASTI OC/30TH -OCT-26/S1/B01',records,site:'Sasti OC',report_date:'2026-10-30',shift:'S1'};
 const fetch=async(url,request)=>{calls.push({url,request});return {ok:true,headers:new Headers(),json:async()=>({...batch,closed_at:'2026-10-30T10:00:00Z',closure_revision:1})}};
 const {VlbCreateBatch,availableShifts}=await compile('vlb-create-batch.jsx',{React,SmartSelect:"select",useState,useRef:value=>useState(()=>({current:value}))[0],useEffect:()=>{},fetch,canonicalSiteName,displaySiteName,bookShiftCode,systemBookDate,vlbRecordSource,vlbRecordEntryType,VlbBatchCardDetails:()=>null,VlbBatchReport:()=>null,VlbBatchGovernance:()=>null,VlbReopenDialog:()=>null},['VlbCreateBatch','availableShifts']);
 const options={sites:['Sasti OC'],shifts:[{site:'Sasti OB',name:'Shift A',shiftCode:'I'},{site:'Sasti OC',name:'Shift B',shiftCode:'II'},{site:'Jayant OC',name:'Shift C',shiftCode:'III'},{site:'Sasti OC',name:'Night',status:'inactive'}]};
 const selection={site:'Sasti OC',date:'2026-10-30',shift:'S1'};assert.deepEqual(availableShifts(options,selection).map(s=>s.code),['S1','S2']);
 const render=()=>{cursor=0;return VlbCreateBatch({session:{token:'test'},onExit(){}})};
 render();slots[0]=options;slots[1]=selection;slots[2]={records,name:batch.name};slots[8]=false;slots[13]=true;
 const button=(tree,label)=>nodes(tree,n=>n.type==='button'&&renderToStaticMarkup(n).includes(label))[0];
 let tree=render();assert.doesNotMatch(renderToStaticMarkup(tree),/All matching saved entries|2 cards · 1 Manual \+ 1 Scan/);assert.equal(button(tree,'Create Batch').props.disabled,false);
 await button(tree,'Create Batch').props.onClick();tree=render();assert.equal(button(tree,'Create Batch').props.disabled,false);assert.equal(button(tree,'Save &amp; lock batch'),undefined);assert.doesNotMatch(renderToStaticMarkup(tree),/CLOSED ·/);assert.ok(button(tree,'Show unbatched entries'));
 const sent=JSON.parse(calls[0].request.body);assert.deepEqual({site:sent.site,date:sent.date,shift:sent.shift},selection);assert.ok(sent.requestKey);assert.equal(sent.records,undefined,'server selects all entries');
 slots[4]={...batch,amendment_by:'alice'};slots[5]=slots[4];tree=render();await button(tree,'Save &amp; lock batch').props.onClick();tree=render();assert.equal(button(tree,'Save &amp; lock batch'),undefined);assert.doesNotMatch(renderToStaticMarkup(tree),/CLOSED ·/);assert.ok(button(tree,'Show unbatched entries'));assert.equal(button(tree,'Create Batch').props.disabled,false);
 slots[2]={records:[],name:batch.name};tree=render();assert.equal(button(tree,'Create Batch').props.disabled,false,'new batch can start empty');assert.doesNotMatch(renderToStaticMarkup(tree),/Create Batch · 0 cards/);
 slots[14]={login:'admin',mis:true,admin:true};slots[2]={records,name:batch.name,siteOpenBatch:{...batch,id:'site-open',name:'Existing open site batch'}};tree=render();assert.equal(button(tree,'Create Batch').props.disabled,true,'admin is also blocked while the selected site has an open batch');assert.doesNotMatch(renderToStaticMarkup(tree),/Close it before creating another batch for this site, regardless of date or shift/);
 slots[2]={records,name:batch.name,existingBatch:batch};assert.equal(button(render(),'Create Batch').props.disabled,true);assert.equal(button(render(),'Open existing batch'),undefined);assert.doesNotMatch(renderToStaticMarkup(render()),/Existing batch:|Batch ID preview:|A batch already exists for this site/);
 slots[3]=[{...batch,created_by:'alice'},{...batch,id:'other',name:'Other open batch',created_by:'bob'},{...batch,id:'closed',name:'Locked batch',created_by:'alice',closed_at:'2026-10-30T10:00:00Z'}];slots[14]={login:'alice',mis:true};slots[4]={...batch,created_by:'alice'};
 tree=render();let html=renderToStaticMarkup(tree);assert.ok(html.indexOf('vlb-batch-setup')<html.indexOf('Open batch:'));assert.doesNotMatch(html,/All matching saved entries/);
 const tab=label=>nodes(tree,n=>n.props.role==='tab'&&n.props.children===label)[0];assert.equal(tab('Open').props['aria-selected'],true);assert.doesNotMatch(html,/Locked batch/);
 tab('Closed').props.onClick();tree=render();assert.equal(nodes(tree,n=>n.props.role==='tab'&&n.props.children==='Closed')[0].props['aria-selected'],true);
 assert.match(renderToStaticMarkup(tree),/Locked batch/);assert.doesNotMatch(renderToStaticMarkup(tree),/Other open batch/);
 slots[0]={...options,sites:['Sasti OC','Sasti OB','Jayant OC','Majri OC']};
 slots[3].push({...batch,id:'jayant-open',name:'Jayant active batch',site:'Jayant OC'},
  {...batch,id:'jayant-closed',name:'Jayant archive batch',site:'Jayant OC',closed_at:'2026-10-30T10:00:00Z'});
 tree=render();
 const batchNames=()=>nodes(nodes(tree,n=>n.props.id==='vlb-batch-site-panel')[0],n=>n.type==='tr')
  .slice(1).map(row=>row.props.children[0]?.props.children);
 const choose=label=>{tab(label).props.onClick();tree=render()};
 assert.equal(nodes(tree,n=>n.props.role==='tab'&&n.props.children==='Sasti OC').length,1,'site aliases share one tab');
 assert.ok(tab('Majri OC'),'a site can be selected even with no current batches');
 choose('Jayant OC');assert.deepEqual(batchNames(),['Jayant archive batch']);
 choose('Open');choose('Sasti OC');assert.deepEqual(batchNames(),[batch.name,'Other open batch']);
 choose('Edit');choose('Jayant OC');assert.deepEqual(batchNames(),['Jayant active batch','Jayant archive batch']);
 const search=nodes(tree,n=>n.props['aria-label']==='Search VLB batches')[0];
 search.props.onChange({target:{value:'archive'}});tree=render();assert.deepEqual(batchNames(),['Jayant archive batch']);
 search.props.onChange({target:{value:''}});tree=render();
 choose('Closed');assert.equal(tab('Jayant OC').props['aria-selected'],true);
 choose('All sites');assert.deepEqual(batchNames(),['Locked batch','Jayant archive batch']);
 choose('Edit');choose('All sites');
 choose('Closed');
 nodes(tree,n=>n.props.role==='tab'&&n.props.children==='Open')[0].props.onClick();tree=render();
 const rows=nodes(tree,n=>n.type==='tr');const ownerRow=rows.find(n=>renderToStaticMarkup(n).includes('CMLL/SASTI'));const otherRow=rows.find(n=>renderToStaticMarkup(n).includes('Other open batch'));assert.equal(button(ownerRow,'Save &amp; lock batch').props.disabled,false);assert.equal(button(otherRow,'Save &amp; lock batch').props.disabled,true);
 await button(ownerRow,'Save &amp; lock batch').props.onClick();assert.ok(calls.at(-1).url.endsWith('/batch1/close'));
 tree=render();nodes(tree,n=>n.props.role==='tab'&&n.props.children==='Edit')[0].props.onClick();tree=render();assert.ok(button(tree,'Edit batch'));assert.equal(button(tree,'Request PM approval'),undefined);const reopen=button(tree,'Reopen batch');assert.ok(reopen);await reopen.props.onClick();assert.equal(slots[15],true,'a locked batch opens the reopen dialog');assert.equal(calls.at(-1).request.method,'GET','the row button only opens the dialog');assert.doesNotMatch(renderToStaticMarkup(render()),/VLB trial|PM approval/);

});

test('reopen popup reopens a saved batch directly without PM approval',async()=>{
 const slots=[];let cursor=0;const calls=[];let changes=0,dismissed=0;
 const useState=initial=>{const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],value=>slots[i]=typeof value==='function'?value(slots[i]):value]};
 const fetch=async(url,request)=>{calls.push({url,body:JSON.parse(request.body)});return {ok:true,json:async()=>({id:'batch',records:[]})}};
 // AttendanceUnlock draws nothing for a day that is not locked (test/attendance-approval.test.mjs covers the locked day).
 const {VlbReopenDialog}=await compile('vlb-reopen-dialog.jsx',{React,SmartSelect:"select",useState,useRef:value=>useState(()=>({current:value}))[0],useEffect:()=>{},fetch,displaySiteName,formatDisplayDateTime,AttendanceUnlock:()=>null},['VlbReopenDialog']);
 const batch={id:'batch',name:'B01',site:'Sasti OC',closed_at:'2026-10-30',closure_revision:1,canRequestReopen:true,canReopen:true,requests:[]};
 const render=()=>{cursor=0;return VlbReopenDialog({session:{token:'test'},batch,onChanged:async()=>{changes++},onDismiss:()=>dismissed++})};
 const button=(tree,label)=>nodes(tree,n=>n.type==='button'&&renderToStaticMarkup(n).includes(label))[0];
 const tree=render(),html=renderToStaticMarkup(tree);assert.match(html,/Reopen saved batch/);assert.doesNotMatch(html,/PM approval|Project Manager|otp/i);assert.equal(nodes(tree,n=>n.type==='textarea').length,0,'no reason or request needed');
 await button(tree,'Reopen batch').props.onClick();assert.equal(calls.length,1);assert.equal(calls[0].url,'/api/vlb-batches/batch/reopen');assert.equal(changes,1);assert.equal(dismissed,1);
});

test('PM approval screen requires a rejection reason and sends the selected request and review remark',async()=>{
 const slots=[];let cursor=0;const calls=[];let changes=0;
 const useState=initial=>{const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],value=>slots[i]=typeof value==='function'?value(slots[i]):value]};
 const fetch=async(url,request)=>{calls.push({url,body:JSON.parse(request.body)});return {ok:true,json:async()=>({})}};
 const {ApprovalRequest}=await compile('vlb-batch-approvals.jsx',{React,SmartSelect:"select",useState,useRef:()=>({current:0}),useEffect:()=>{},fetch,displaySiteName,batchDateTime:()=>'-'},['ApprovalRequest']);
 let request={id:'request2',batch_id:'batch',name:'B01',site:'Sasti OC',requested_by:'alice',reason:'Extra cards',status:'pending',current_revision:1,closure_revision:1,canDecide:true};
 const render=()=>{cursor=0;return ApprovalRequest({request,session:{token:'test'},onChanged:async()=>changes++})};
 const button=(tree,label)=>nodes(tree,n=>n.type==='button'&&renderToStaticMarkup(n).includes(label))[0];
 await button(render(),'Reject request').props.onClick();assert.equal(calls.length,0);assert.match(renderToStaticMarkup(render()),/Enter a rejection reason/);
 nodes(render(),n=>n.type==='textarea')[0].props.onChange({target:{value:'Please verify the meter readings'}});await button(render(),'Reject request').props.onClick();assert.deepEqual(calls[0].body,{requestId:'request2',decision:'reject',note:'Please verify the meter readings'});assert.equal(changes,1);
 await button(render(),'Approve reopening').props.onClick();assert.equal(calls[1].body.decision,'approve');
 request={...request,canDecide:false,status:'approved',decision_note:'Checked against original scan',decided_by:'pm'};assert.equal(button(render(),'Approve reopening'),undefined);assert.match(renderToStaticMarkup(render()),/Checked against original scan/);
});

test('opened batch search and shared export controls use only its saved snapshots',async()=>{
 const slots=[];let cursor=0;
 const useState=initial=>{const index=cursor++;if(!(index in slots))slots[index]=typeof initial==='function'?initial():initial;return [slots[index],value=>slots[index]=typeof value==='function'?value(slots[index]):value]};
 const ReportSection=()=>null;
 const {VlbBatchReport,vlbBatchColumns}=await compile('vlb-batch-report.jsx',{React,useState,vlbRecordEntryType,vlbRecordSource,vlbRecordTrips,displaySiteName,meterCorrectionReport,cardOperatorsLabel},['VlbBatchReport','vlbBatchColumns']);
 const records=[{id:1,book_no:'VLB_M/29TH-OCT26/S1/001',data:{door:'V07',totalTrips:2,totalWorkingHmr:0}},{id:2,book_no:'VLB_S/29TH-OCT26/S1/001',data:{door:'V12',scanCardId:'scan',scanEntrySource:'scan',totalTrips:3}},{id:3,book_no:'VLB_S/29TH-OCT26/S1/002',data:{door:'V14',scanCardId:'upload',scanEntrySource:'upload',trips:[{tripCount:4}]}}];
 const batch={id:'saved',name:'CMLL/SASTI OC/29TH -OCT-26/S1/B01',site:'Sasti OC',report_date:'2026-10-29',shift:'S1',records};
 const render=()=>{cursor=0;const tree=VlbBatchReport({batch,ReportSection});return {tree,report:nodes(tree,n=>n.type===ReportSection)[0]}};
 let rendered=render(),report=rendered.report;assert.equal(report.props.rows,records);assert.equal(report.props.exportLabel,undefined,'the menu keeps its one name, Smart Print');assert.equal(report.props.smartPrintAction,true);assert.match(renderToStaticMarkup(rendered.tree),/Total Cards: 3.*Total Trips: 9/);assert.deepEqual(records.map(vlbRecordEntryType),['manual','scan','upload']);
 cursor=0;const scanned=VlbBatchReport({batch,ReportSection,entryType:'scan'});const scannedReport=nodes(scanned,n=>n.type===ReportSection)[0];assert.deepEqual(scannedReport.props.rows,[records[1]]);assert.match(renderToStaticMarkup(scanned),/Total Cards: 1.*Total Trips: 3/);
 assert.equal(vlbBatchColumns.find(c=>c.key==='hours').value(records[0]),0);
 assert.equal(vlbBatchColumns.find(c=>c.key==='source').value(records[1]),'VLB Scan');
 const search=nodes(report.props.headingControl,n=>n.type==='input')[0];assert.equal(search.props['aria-label'],'Smart Search opened batch');search.props.onChange({target:{value:'V12'}});({report}=render());assert.equal(report.props.query,'V12');assert.equal(report.props.rows.length,3,'search must not alter batch membership');
 // Exercise the shared section: its Generate menu must receive the same
 // filtered rows and column choices that the report table supplies for print.
 const main=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');
 const source=main.slice(main.indexOf('function ReportSection('),main.indexOf('// The step a request waited'));
 const {code}=await transformWithOxc(source,'report-section.jsx',{jsx:{runtime:'classic'}});
 const ExportMenu=()=>null,ReportTable=()=>null,FileBarChart=()=>null;
 // useStepTableHeads (column headings of a step, 19 Nov 2026) only measures the drawn page: a ref that does nothing here.
 const shared=new Function('React','useState','ExportMenu','ReportTable','FileBarChart','VehicleHistoryScroll','useStepTableHeads','reportTotalLine',code+';return ReportSection')(React,useState,ExportMenu,ReportTable,FileBarChart,()=>null,()=>undefined,given=>given||(()=>false));
 slots.length=0;cursor=0;let tree=shared(report.props);
 const table=nodes(tree,n=>n.type===ReportTable)[0];assert.equal(table.props.smartPrintAction,true);assert.equal(table.props.query,'V12');
 table.props.onExportViewChange({sourceRows:records,columns:[vlbBatchColumns[0]],rows:[records[1]]});
 cursor=0;tree=shared(report.props);const menu=nodes(tree,n=>n.type===ExportMenu)[0];assert.deepEqual(menu.props.rows,[records[1]]);assert.deepEqual(menu.props.columns,[vlbBatchColumns[0]]);assert.equal(menu.props.label,'Smart Print');
});

test('Create Batch edits VLB and ELB from the selected row and respects their lock stages',async()=>{
 const slots=[];
 let cursor=0;
 const useState=initial=>{
  const index=cursor++;
  if(!(index in slots))slots[index]=typeof initial==='function'?initial():initial;
  return [slots[index],value=>slots[index]=typeof value==='function'?value(slots[index]):value];
 };
 const stub=()=>null,Report=()=>null,ElbReport=()=>null,Editor=()=>null;
 const deletions=[];let approve=false;
 const {VlbCreateBatch}=await compile('vlb-create-batch.jsx',{
  React,useState,useRef:value=>useState(()=>({current:value}))[0],useEffect:stub,SmartSelect:'select',
  canonicalSiteName,displaySiteName,bookShiftCode,systemBookDate,vlbRecordSource,vlbRecordEntryType,
  VlbBatchCardDetails:stub,VlbBatchReport:Report,ElbSavedCardsReport:ElbReport,VlbBatchGovernance:stub,VlbBatchHolds:stub,LogBookForm:Editor,window:{confirm:()=>approve},
  fetch:async(url,request)=>{deletions.push([url,request.method,JSON.parse(request.body)]);return {ok:true,json:async()=>({deleted:true})}}
 },['VlbCreateBatch']);
 const vehicle={id:1,book_no:'VLB-1',revision:2,data:{openingKmr:10}};
 const equipment={id:1,book_no:'ELB-1',revision:3,data:{openingHmr:20}};
 const batch={id:'b1',name:'Batch 1',twoStage:true,stage:'vlb_open',canEditSavedFleet:true,records:[vehicle],elbRecords:[equipment]};
 const render=()=>{cursor=0;return VlbCreateBatch({session:{token:'test'}})};
 const report=tree=>nodes(tree,node=>node.type===Report)[0].props;
 const elbReport=tree=>nodes(tree,node=>node.type===ElbReport)[0]?.props;
 const button=(tree,label)=>nodes(tree,node=>node.type==='button'&&node.props['aria-label']===label)[0];
 render();
 slots[5]=batch;slots[8]=false;slots[14]={login:'admin',admin:true};
 assert.ok(button(report(render()).rowAction(vehicle),'Edit VLB-1'));
 report(render()).renderField(vehicle,'Opening KMR',10).props.onClick();
 let editor=nodes(report(render()).rowEditor(vehicle,8),node=>node.type===Editor)[0];
 assert.equal(editor.props.initialRecord,vehicle);
 assert.equal(editor.props.focusField,'Opening KMR');
 editor.props.onExit();
 assert.equal(report(render()).rowEditor(vehicle,8),false);

 const deleteVlb=button(report(render()).rowAction(vehicle),'Delete VLB-1');
 await deleteVlb.props.onClick();
 assert.equal(deletions.length,0);
 approve=true;
 await deleteVlb.props.onClick();
 assert.deepEqual(deletions,[['/api/log-books/vehicle/1','DELETE',{revision:2}]]);

 slots[5]={...batch,stage:'elb_open'};
 assert.match(renderToStaticMarkup(report(render()).rowAction(vehicle)),/Locked/);
 assert.equal(elbReport(render()).batch.elbRecords[0],equipment,'saved ELB cards use the shared report table');
 elbReport(render()).renderField(equipment,'Opening HMR',20).props.onClick();
 editor=nodes(elbReport(render()).rowEditor(equipment,8),node=>node.type===Editor)[0];
 assert.equal(editor.props.kind,'equipment');
 assert.equal(editor.props.initialRecord,equipment);
 assert.equal(editor.props.focusField,'Opening HMR');
 editor.props.onSaved();
 assert.equal(elbReport(render()).rowEditor(equipment,8),false);
 assert.equal(slots[9],2,'saving refreshes batch details');
 await button(elbReport(render()).rowAction(equipment),'Delete ELB-1').props.onClick();
 assert.deepEqual(deletions[1],['/api/log-books/equipment/1','DELETE',{revision:3}]);

 // An open batch never stops a user (owner, 19 Nov 2026): another user edits a
 // batch reopened for someone else, and LMV cards get Edit while the LMV stage is open.
 slots[5]={...batch,amendment_by:'alice'};slots[14]={login:'bob',mis:true};
 assert.ok(button(report(render()).rowAction(vehicle),'Edit VLB-1'),'another MIS user edits a reopened batch');
 assert.ok(button(report(render()).rowAction(vehicle),'Delete VLB-1'));
 const lmv={id:7,book_no:'LMV-7',revision:1,data:{openingKmr:5}};
 slots[5]={...batch,stage:'lmv_open',lmvRecords:[lmv]};
 assert.ok(button(report(render()).rowAction(lmv),'Edit LMV-7'));
 await button(report(render()).rowAction(lmv),'Delete LMV-7').props.onClick();
 assert.deepEqual(deletions[2],['/api/log-books/lmv/7','DELETE',{revision:1}],'LMV deletion uses confirmation without OTP');
 report(render()).renderField(lmv,'Opening KMR',5).props.onClick();
 editor=nodes(report(render()).rowEditor(lmv,8),node=>node.type===Editor)[0];
 assert.equal(editor.props.kind,'lmv');
 assert.equal(editor.props.initialRecord,lmv);
 editor.props.onExit();
 slots[14]={login:'pm',pm:true};
 assert.ok(button(report(render()).rowAction(lmv),'Edit LMV-7'),'every login that may use batches gets Edit on an open stage');
 slots[14]={login:'admin',admin:true};

 slots[5]={...batch,stage:'closed',closed_at:'closed',lmvRecords:[lmv]};
 const closedReports=nodes(render(),node=>node.type===Report);
 assert.equal(closedReports.length,2,'closed batch shows separate VLB and LMV reports');
 assert.equal(closedReports.find(node=>node.props.bookLabel==='LMV').props.batch.records[0],lmv);
 assert.equal(button(elbReport(render()).rowAction(equipment),'Edit ELB-1'),undefined);
 assert.equal(button(elbReport(render()).rowAction(equipment),'Delete ELB-1'),undefined);
 assert.match(renderToStaticMarkup(elbReport(render()).rowAction(equipment)),/Locked/);
 assert.match(renderToStaticMarkup(report(render()).rowAction(vehicle)),/Locked/);
});

test('Saved ELB cards get the VLB Smart Search, and sort by any heading with numbers by value and empty job cards last',async()=>{
 const slots=[];let cursor=0;
 const useState=initial=>{const index=cursor++;if(!(index in slots))slots[index]=typeof initial==='function'?initial():initial;return [slots[index],value=>slots[index]=typeof value==='function'?value(slots[index]):value]};
 const ReportSection=()=>null;
 const {ElbSavedCardsReport,elbSavedCardColumns}=await compile('vlb-batch-report.jsx',{React,useState,vlbRecordEntryType,vlbRecordSource,vlbRecordTrips,displaySiteName,meterCorrectionReport,cardOperatorsLabel},['ElbSavedCardsReport','elbSavedCardColumns']);
 const card=(id,book,door,operator,opening,closing,jobCardNo)=>({id,book_no:book,data:{door,employeeName:operator,openingHmr:opening,closingHmr:closing,jobCardNo}});
 const elbRecords=[
  card(1,'CAL/ELB/18-11-26/103','LPC5 - 21031','RAJ KUMAR RAM','17222.8','17227.8',''),
  card(2,'CAL/ELB/18-11-26/104','TPC11 - 00653','NIRAJ SINGH','29794.9','29802.2','JC-9'),
  card(3,'CAL/ELB/18-11-26/105','TPC93-50219','RAJIV LOCHAN PATEL','7255.3','7261.9','JC-10'),
 ];
 const batch={id:'b1',name:'Batch 1',site:'Sasti OC',report_date:'2026-11-18',shift:'A',elbRecords};
 const viewed=[];
 const render=()=>{cursor=0;return ElbSavedCardsReport({batch,ReportSection,onView:record=>viewed.push(record.id),rowAction:record=>'action '+record.id,renderField:(record,field,value)=>field+'='+value})};
 let report=render();
 assert.equal(report.type,ReportSection);
 assert.equal(report.props.rows,elbRecords);
 assert.equal(report.props.smartPrintAction,true);
 assert.equal(report.props.showSearch,false,'one search box, as on VLB');
 assert.equal(report.props.rowAction(elbRecords[0]),'action 1');
 assert.deepEqual(report.props.columns.map(column=>column.label),['Book number','Equipment / Door','Operator','Opening HMR','Closing HMR','Job card','Details']);
 assert.equal(report.props.columns[3].render(elbRecords[1]),'Opening HMR=29794.9','HMR cells still open the inline editor');
 assert.equal(report.props.columns[5].render(elbRecords[1]),'Job Card no.=JC-9');
 report.props.columns[6].render(elbRecords[2]).props.onClick();assert.deepEqual(viewed,[3]);
 const search=nodes(report.props.headingControl,node=>node.type==='input')[0];
 assert.equal(search.props['aria-label'],'Smart Search saved ELB cards');
 search.props.onChange({target:{value:'tpc11'}});report=render();
 assert.equal(report.props.query,'tpc11');
 assert.deepEqual(elbRecords.filter(row=>matchesSmartSearch(report.props.query,row)).map(row=>row.id),[2],'the report table keeps only matching cards');
 assert.deepEqual(elbRecords.filter(row=>matchesSmartSearch('rajiv',row)).map(row=>row.id),[3]);
 report.props.onResetSearch();assert.equal(render().props.query,'');

 // Sorted the way the shared report table sorts: sortValue first, blanksLast columns keep empty lines at the bottom.
 const main=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');
 assert.ok(main.includes('?.blanksLast ? sortRowsBlanksLast(filteredRows, sort, sortValueOf) : sortedByValue'),'the report table keeps blank job cards last');
 const books=(key,direction)=>{const column=elbSavedCardColumns.find(item=>item.key===key),value=row=>column.sortValue?.(row)??column.value(row),sort={key,direction};
  return (column.blanksLast?sortRowsBlanksLast(elbRecords,sort,value):sortRows(elbRecords,sort,value)).map(row=>row.book_no.slice(-3))};
 assert.deepEqual(books('openingHmr','asc'),['105','103','104'],'HMR sorts as numbers, not text');
 assert.deepEqual(books('openingHmr','desc'),['104','103','105']);
 assert.deepEqual(books('jobCard','asc'),['104','105','103'],'JC-9 before JC-10, empty job card last');
 assert.deepEqual(books('jobCard','desc'),['105','104','103'],'empty job card stays last in descending order too');
 assert.deepEqual(books('operator','asc'),['104','103','105']);
});

test('Saved DLB cards use the shared smart report with complete HMR, drill and breakdown details',async()=>{
 const ReportSection=()=>null;
 const {DlbSavedCardsReport,dlbSavedCardColumns}=await compile('vlb-batch-report.jsx',{React,useState:initial=>[initial,()=>{}],vlbRecordEntryType,vlbRecordSource,vlbRecordTrips,displaySiteName,meterCorrectionReport,cardOperatorsLabel},['DlbSavedCardsReport','dlbSavedCardColumns']);
 const record={id:7,book_no:'CAL/DLB/24-11-26/005',data:{rigNo:'LDM12',operatorName:'VEERBHAN SINGH',caliberId:'CMPL1',shiftName:'Shift B',drillCardNo:'DC-1',compressorOpening:10,compressorClosing:12,compressorRunning:2,machineOpening:20,machineClosing:23,machineRunning:3,jobs:[{jobType:'Clay Area',holes:4,holeLength:6,totalMetrage:24,holesPerHour:2,metersPerHour:12}],breakdowns:[{detail:'Hose',startTime:'10:00',endTime:'10:30',actionTaken:'Replaced'}]}};
 const report=DlbSavedCardsReport({batch:{name:'B01',site:'Jayant OC',report_date:'2026-11-24',shift:'S2',dlbRecords:[record]},ReportSection,onView:()=>{},rowAction:()=>null,rowEditor:()=>null}).props;
 assert.equal(report.title,'Saved DLB cards · B01');assert.equal(report.smartPrintAction,true);assert.equal(report.rows[0],record);assert.ok(report.headingControl);
 const labels=dlbSavedCardColumns.map(column=>column.label);for(const label of ['Compressor opening HMR','Compressor closing HMR','Compressor running HMR','Machine opening HMR','Machine closing HMR','Machine running HMR','Clay Area holes','Hard Bench total metrage','Coal meter/hr','Breakdown details'])assert.ok(labels.includes(label),label);
 assert.equal(dlbSavedCardColumns.find(column=>column.label==='Machine opening HMR').value(record),20);
});

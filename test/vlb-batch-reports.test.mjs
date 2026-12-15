import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {transformWithOxc} from 'vite';
import * as steps from '../src/batch-report-steps.mjs';
import {OPERATIONAL_START} from '../shared/operational-start.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {displaySiteName} from '../shared/region-scope.mjs';

const compile=async(file,strip=source=>source)=>(await transformWithOxc(strip(readFileSync(new URL('../src/'+file,import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'')),file,{jsx:{runtime:'classic'}})).code;
const gridCode=await compile('date-shift-grid.jsx',source=>source.replace(/^export /gm,''));
const grid=new Function('React','canonicalSiteName','displaySiteName',gridCode+';return {DateShiftGrid,dateShiftGrid,dateLine};')(React,canonicalSiteName,displaySiteName);
const code=await compile('vlb-batch-reports.jsx',source=>source.replace('export default function','function').replaceAll('export const ','const '));
const nodes=(tree,type)=>{const rows=[];const visit=node=>{if(Array.isArray(node))return node.forEach(visit);if(!React.isValidElement(node))return;if(node.type===type)rows.push(node);visit(node.props.children)};visit(tree);return rows};
const text=tree=>{const out=[];const visit=node=>{if(Array.isArray(node))return node.forEach(visit);if(typeof node==='string'||typeof node==='number')return out.push(String(node));if(React.isValidElement(node))visit(node.props.children)};visit(tree);return out.join('')};

// The pages open on the last 31 days, so the batches of the test are dated from today backwards.
const today=steps.batchReportDates().to,daysAgo=n=>new Date(Date.parse(today+'T00:00:00Z')-n*86400000).toISOString().slice(0,10);
const cards=[{id:7,book_no:'VLB-7',data:{door:'T-01',employeeName:'Ram',completedTrips:4}},{id:8,book_no:'VLB-8',data:{door:'T-02',employeeName:'Shyam',completedTrips:6,scanCardId:'card'}},{id:9,book_no:'VLB-9',data:{door:'T 01',employeeName:'Mohan',completedTrips:1}}];

function harness(batches,{denied=''}={}){
 const slots=[],effects=[],calls=[];let cursor=0,effectCursor=0,pending=[];
 const ScanBatchReports=()=>null,VlbBatchReport=()=>null,MachineReport=()=>null,VlbBatchCardDetails=()=>null,ReportSection=()=>null;
 const scope={React,...steps,...grid,OPERATIONAL_START,ScanBatchReports,VlbBatchReport,MachineReport,VlbBatchCardDetails,crypto:{randomUUID:()=>'view-key'},
  useState:initial=>{const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],value=>slots[i]=typeof value==='function'?value(slots[i]):value]},
  useMemo:fn=>fn(),
  useEffect:(fn,deps)=>{const i=effectCursor++,prior=effects[i];if(!prior||deps.some((v,n)=>v!==prior.deps[n]))pending.push(()=>{prior?.cleanup?.();effects[i]={deps,cleanup:fn()}})},
  fetch:async(url,options)=>{calls.push({url,options});if(denied)return {ok:false,json:async()=>({error:denied})};
   const id=url.split('?')[0].split('/').at(-1),body=url==='/api/vlb-batches'?{batches}:{...batches.find(b=>b.id===id),records:id==='b-empty'?[]:cards,zeroTripEntries:[{id:'z1',employeeName:'Idle driver'}],machineReport:id==='b-done'?{loaders:[],others:[]}:null};
   return {ok:true,json:async()=>body}}};
 const components=new Function(...Object.keys(scope),code+';return {VlbBatchReports,vlbBatchStatus,zeroTripColumns}')(...Object.values(scope));
 const render=()=>{cursor=0;effectCursor=0;pending=[];return components.VlbBatchReports({session:{token:'test'},ReportSection})};
 const flush=async()=>{for(let i=0;i<4;i++){render();for(const effect of pending)effect();await new Promise(r=>setImmediate(r));}return render()};
 const step=(tree,n)=>nodes(tree,ReportSection).find(node=>String(node.props.title).startsWith('Step '+n+' · '));
 // The boxes of the date by shift table, as the page draws them: one button per shift batch.
 const boxes=tree=>{const table=nodes(tree,grid.DateShiftGrid)[0].props;return table.grid.lines.flatMap(line=>table.grid.shifts.flatMap(shift=>line.cells[shift]?nodes(table.renderCell(line.cells[shift],line.label+' · '+table.shiftLabel(shift)),'button'):[]))};
 return {...components,render,flush,calls,step,boxes,ScanBatchReports,VlbBatchReport,MachineReport,VlbBatchCardDetails,ReportSection,DateShiftGrid:grid.DateShiftGrid};
}
const batches=[
 {id:'b-empty',name:'Sasti OC today Shift B',site:'Sasti OC',report_date:today,shift:'S2',entry_count:0,stage:'vlb_open'},
 {id:'b-done',name:'Sasti OC today Shift A',site:'Sasti OC',report_date:today,shift:'S1',entry_count:3,stage:'elb_open'},
 {id:'b-closed',name:'Gouri yesterday Shift A',site:'Gouri',report_date:daysAgo(1),shift:'S1',entry_count:5,closed_at:'2026-11-08T12:00:00Z'},
 {id:'b-old',name:'Gouri long ago Shift A',site:'Gouri',report_date:daysAgo(45),shift:'S1',entry_count:9,closed_at:'2026-10-20T12:00:00Z'},
];

test('VLB Reports opens on Step 1, one line per site, and reads no batch until one is opened',async()=>{
 const app=harness(batches),tree=await app.flush();
 const sites=app.step(tree,1);
 assert.match(sites.props.title,/^Step 1 · All sites · \d\d-\d\d-\d\d to \d\d-\d\d-\d\d$/);
 assert.deepEqual(sites.props.rows.map(r=>[r.site,r.batches,r.cards,r.empty]),[['Gouri',1,5,0],['Sasti OC',2,3,1],['All sites',3,8,1]],'only the batches of the last 31 days are counted');
 assert.equal(sites.props.isTotalRow(sites.props.rows.at(-1)),true);assert.equal(sites.props.showSearch,false);
 assert.equal(app.step(tree,2),undefined);assert.equal(nodes(tree,app.VlbBatchReport).length,0);
 assert.deepEqual(app.calls.map(call=>call.url),['/api/vlb-batches'],'Step 1 is counted from the batch list alone');
 assert.equal(app.vlbBatchStatus(batches[2]),'Batch closed');assert.equal(app.vlbBatchStatus(batches[0]),'VLB open');assert.equal(app.vlbBatchStatus(batches[1]),'VLB locked · ELB open');
 assert.ok(app.calls.every(call=>!call.options.method&&call.options.headers.Authorization==='Bearer test'),'the report only reads, always with the session token');
});

test('a site opens Step 2, a box opens Step 3, a vehicle opens Step 4 and a card opens Step 5',async()=>{
 const app=harness(batches);let tree=await app.flush();
 const sasti=app.step(tree,1).props.rows.find(r=>r.site==='Sasti OC');
 app.step(tree,1).props.onRowClick(sasti);tree=app.render();
 assert.equal(app.step(tree,1).props.rowClassName(sasti),'report-row-picked','the site pressed is outlined, and Step 1 stays on screen');
 const shifts=app.step(tree,2);
 assert.match(shifts.props.title,/^Step 2 · Sasti OC · date by shift · /);
 assert.deepEqual(shifts.props.rows.map(r=>r.id).sort(),['b-done','b-empty']);
 const table=nodes(tree,app.DateShiftGrid)[0].props;
 assert.deepEqual(table.grid.shifts.map(table.shiftLabel),['Shift A','Shift B']);assert.equal(table.grid.lines.length,1);assert.deepEqual(table.grid.all,{batchCount:2,cards:3});
 const boxes=app.boxes(tree);
 assert.deepEqual(boxes.map(b=>[b.props.className,b.props['aria-pressed'],text(b)]),[['brs-stage brs-stage-elb_open',false,'3 VLB · ELB open'],['brs-stage brs-stage-vlb_open',false,'0 VLB · VLB open']]);
 assert.deepEqual(app.calls.map(call=>call.url),['/api/vlb-batches'],'Step 2 asks the server nothing');
 boxes[0].props.onClick();tree=await app.flush();
 assert.deepEqual(app.calls.map(call=>call.url),['/api/vlb-batches','/api/vlb-batches/b-done?view=report']);
 assert.equal(app.boxes(tree)[0].props['aria-pressed'],true);
 const vehicles=app.step(tree,3);
 assert.equal(vehicles.props.title,'Step 3 · Sasti OC today Shift A · vehicles');
 assert.deepEqual(vehicles.props.rows.map(r=>[r.door,r.cards,r.trips,r.drivers]),[['T-01',2,5,'Ram, Mohan'],['T-02',1,6,'Shyam'],['All vehicles',3,11,'3 drivers']]);
 assert.match(vehicles.props.description,/Sasti OC · .* · Shift A · VLB locked · ELB open · 3 VLB cards on 2 vehicles/);
 assert.equal(nodes(tree,app.VlbBatchReport).length,0,'Step 4 waits for a vehicle');
 assert.equal(nodes(tree,app.MachineReport).length,1,'the machine-wise report of the batch stays on the page');
 assert.deepEqual(nodes(tree,app.ReportSection).find(n=>String(n.props.title).startsWith('Present — 0 trips')).props.rows.map(r=>r.employeeName),['Idle driver']);
 vehicles.props.onRowClick(vehicles.props.rows[0]);tree=app.render();
 let report=nodes(tree,app.VlbBatchReport)[0];
 assert.equal(report.props.title,'Step 4 · Sasti OC today Shift A · T-01 · VLB cards');
 assert.deepEqual(report.props.batch.records.map(r=>r.id),[7,9],'only the cards of the vehicle pressed');
 assert.match(report.props.description,/^2 VLB cards · /);
 vehicles.props.onRowClick(vehicles.props.rows.at(-1));tree=app.render();report=nodes(tree,app.VlbBatchReport)[0];
 assert.equal(report.props.title,'Step 4 · Sasti OC today Shift A · All vehicles · VLB cards');assert.equal(report.props.batch.records.length,3);
 assert.equal(typeof report.props.onRowClick,'function');
 report.props.onRowClick({id:8});tree=app.render();
 const details=nodes(tree,app.VlbBatchCardDetails)[0];
 assert.equal(details.props.step,5);assert.equal(details.props.record.id,8);assert.equal(details.props.kind,'vehicle');assert.equal(details.props.canEdit,false);
 assert.equal(details.props.batch.records.length,3,'the card view keeps the whole batch');
 for(const n of [1,2,3])assert.ok(app.step(tree,n),'Step '+n+' is still on screen');
 details.props.onClose();tree=app.render();assert.equal(nodes(tree,app.VlbBatchCardDetails).length,0);assert.equal(nodes(tree,app.VlbBatchReport).length,1,'closing the card keeps Step 4');
});

test('pressing another line closes the steps under it, and All sites shows every site date by shift',async()=>{
 const app=harness(batches);let tree=await app.flush();
 const rows=app.step(tree,1).props.rows;
 app.step(tree,1).props.onRowClick(rows.find(r=>r.site==='Sasti OC'));tree=app.render();
 app.boxes(tree)[0].props.onClick();tree=await app.flush();
 app.step(tree,3).props.onRowClick(app.step(tree,3).props.rows[0]);tree=app.render();
 assert.equal(nodes(tree,app.VlbBatchReport).length,1);
 app.step(tree,1).props.onRowClick(rows.at(-1));tree=await app.flush();
 assert.match(app.step(tree,2).props.title,/^Step 2 · All sites · date by shift · /);
 assert.equal(app.step(tree,3),undefined);assert.equal(nodes(tree,app.VlbBatchReport).length,0);
 const table=nodes(tree,app.DateShiftGrid)[0].props;
 assert.equal(table.label,'Site · date');
 assert.deepEqual(table.grid.lines.map(l=>l.label),['Sasti OC','Gouri'],'the newest date first');
 assert.deepEqual(app.step(tree,2).props.columns.map(c=>c.label),['Site','Date','Shift','Batch','Stage now','VLB cards']);
 // An empty batch says so in Step 3.
 app.boxes(tree).find(b=>text(b).startsWith('0 VLB')).props.onClick();tree=await app.flush();
 assert.deepEqual(app.step(tree,3).props.rows,[]);assert.equal(app.step(tree,3).props.emptyMessage,'No VLB card has been saved in this batch yet.');
});

test('the dates are chosen on the page: no batch is read again, and the steps under Step 2 close',async()=>{
 const app=harness(batches);let tree=await app.flush();
 const from=nodes(tree,'input').find(n=>n.props.type==='date');
 assert.equal(from.props.min,OPERATIONAL_START);assert.equal(from.props.value,steps.batchReportDates().from);
 from.props.onChange({target:{value:daysAgo(60)<OPERATIONAL_START?OPERATIONAL_START:daysAgo(60)}});tree=await app.flush();
 if(daysAgo(45)>=OPERATIONAL_START)assert.equal(app.step(tree,1).props.rows.find(r=>r.site==='Gouri').batches,2,'the older batch is counted once its date is inside');
 nodes(tree,'input').filter(n=>n.props.type==='date')[1].props.onChange({target:{value:''}});tree=await app.flush();
 assert.equal(app.step(tree,1),undefined);assert.match(text(tree),/Choose From and To on or after 01-11-26/);
 assert.deepEqual(app.calls.map(call=>call.url),['/api/vlb-batches'],'changing the dates asks the server nothing');
});

test('a login of one site opens on its own site, and a refresh keeps the open steps',async()=>{
 const app=harness(batches.filter(b=>b.site==='Sasti OC'));let tree=await app.flush();
 assert.match(app.step(tree,2).props.title,/^Step 2 · Sasti OC · /,'nothing to choose in Step 1');
 app.boxes(tree)[0].props.onClick();tree=await app.flush();
 nodes(tree,'button').find(n=>n.props.children==='Refresh reports').props.onClick();
 tree=app.render();assert.ok(app.step(tree,3),'the batch stays on screen while it is read again');
 tree=await app.flush();assert.ok(app.step(tree,3));
 assert.deepEqual(app.calls.map(call=>call.url),['/api/vlb-batches','/api/vlb-batches/b-done?view=report','/api/vlb-batches','/api/vlb-batches/b-done?view=report']);
});

test('scan / upload batches stay one click away and are the fallback for scan-only logins',async()=>{
 const app=harness(batches);let tree=await app.flush();
 nodes(tree,'button').find(n=>n.props.children==='Scan / upload batches').props.onClick();tree=app.render();
 assert.equal(nodes(tree,app.ScanBatchReports)[0].props.kind,'vehicle');assert.equal(nodes(tree,app.ReportSection).length,0);
 const denied=harness([],{denied:'Only authorized MIS users and site Project Managers can use VLB batches.'}),fallback=await denied.flush();
 assert.equal(nodes(fallback,denied.ScanBatchReports).length,1);assert.match(text(fallback),/Shift batch reports are not available for this login/);
 const empty=harness([]);assert.match(text(await empty.flush()),/No shift batches yet/);
});

test('the Reports menu opens the shift batch page for VLB Reports',()=>{
 const main=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');
 assert.match(main,/renderedActive==='VLB Reports' \? \(<VlbBatchReports /);
 assert.doesNotMatch(main,/ReportGuide|report-guide/,'report operating manuals were switched off on 13 November 2026; no tab shows a manual bar');
 assert.match(main,/const VlbBatchReports=createLazyFeature\(\(\)=>import\("\.\/vlb-batch-reports\.jsx"\)/);
});

test('clicking a report row opens that card, while controls and text selection inside the row do not',()=>{
 const main=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');
 const plainRowClick=new Function('window','return '+main.match(/const plainRowClick = (.*);/)[1]);
 const click=(inControl,selected='')=>plainRowClick({getSelection:()=>({toString:()=>selected})})({target:{closest:()=>inControl?{}:null}});
 assert.equal(click(false),true);assert.equal(click(true),false,'buttons and fields keep their own click');assert.equal(click(false,'VLB_S/1ST'),false,'selecting text to copy does not open the card');
 assert.match(main,/onClick=\{onRowClick \? \(event\) => \{ if \(plainRowClick\(event\)\) onRowClick\(row\); \}/);
 const shared=readFileSync(new URL('../src/vlb-batch-report.jsx',import.meta.url),'utf8'),elbPage=readFileSync(new URL('../src/elb-batch-reports.jsx',import.meta.url),'utf8');
 assert.match(shared,/onRowClick=\{onRowClick\}/);assert.match(elbPage,/onRowClick=\{openCard\}/);
 // The shared card table draws as a step only when a page asks for it: the batch page keeps its own heading and totals.
 assert.match(shared,/title=\{title\|\|'Batch report · '\+batch\.name\}/);assert.match(shared,/if\(title\|\|!batch\.machineReport\)return section;/);
});

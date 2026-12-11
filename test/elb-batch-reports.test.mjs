import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {transformWithOxc} from 'vite';
import * as steps from '../src/batch-report-steps.mjs';
import {OPERATIONAL_START} from '../shared/operational-start.mjs';
import {secondOperatorFields,cardOperatorsLabel} from '../shared/one-elb-card-per-person.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {displaySiteName} from '../shared/region-scope.mjs';

const compile=async(file,strip=source=>source)=>(await transformWithOxc(strip(readFileSync(new URL('../src/'+file,import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'')),file,{jsx:{runtime:'classic'}})).code;
const gridCode=await compile('date-shift-grid.jsx',source=>source.replace(/^export /gm,''));
const grid=new Function('React','canonicalSiteName','displaySiteName',gridCode+';return {DateShiftGrid,dateShiftGrid,dateLine};')(React,canonicalSiteName,displaySiteName);
const code=await compile('elb-batch-reports.jsx',source=>source.replace('export default function','function').replaceAll('export const ','const ').replaceAll('export function ','function '));
const nodes=(tree,type)=>{const rows=[];const visit=node=>{if(Array.isArray(node))return node.forEach(visit);if(!React.isValidElement(node))return;if(node.type===type)rows.push(node);visit(node.props.children)};visit(tree);return rows};
const text=tree=>{const out=[];const visit=node=>{if(Array.isArray(node))return node.forEach(visit);if(typeof node==='string'||typeof node==='number')return out.push(String(node));if(React.isValidElement(node))visit(node.props.children)};visit(tree);return out.join('')};

const today=steps.batchReportDates().to;
const opened={fleet:[{assetId:'7',door:'D-07',equipmentName:'Dozer',equipmentGroup:'Dozer',trips:5},{assetId:'9',door:'EX-09',equipmentName:'PC1250',equipmentGroup:'Excavator',trips:40}],fleetProgress:{total:2,remaining:1},statuses:{working:{label:'Working'}},records:[{id:1},{id:2}],canEditSavedFleet:true,
 elbRecords:[{id:3,book_no:'ELB-3',asset_id:7,created_by:'alice',data:{employeeName:'Ramesh',caliberId:'C5',shiftStatus:'working',openingHmr:100,closingHmr:104,totalWorkingHmr:4,breakdownHours:1,idleHours:3,availabilityHours:4,jobCardNo:'JC-9',remark:'Service'}}]};

function harness(batches){
 const slots=[],effects=[],calls=[];let cursor=0,effectCursor=0,pending=[];
 const VlbBatchCardDetails=()=>null,ReportSection=()=>null;
 const scope={React,...steps,...grid,OPERATIONAL_START,cardOperatorsLabel,VlbBatchCardDetails,crypto:{randomUUID:()=>'view-key'},
  useState:initial=>{const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],value=>slots[i]=typeof value==='function'?value(slots[i]):value]},
  useMemo:fn=>fn(),
  useEffect:(fn,deps)=>{const i=effectCursor++,prior=effects[i];if(!prior||deps.some((v,n)=>v!==prior.deps[n]))pending.push(()=>{prior?.cleanup?.();effects[i]={deps,cleanup:fn()}})},
  fetch:async(url,options)=>{calls.push({url,options});const id=url.split('/').at(-1);return {ok:true,json:async()=>url==='/api/vlb-batches'?{batches}:{...batches.find(b=>b.id===id),...opened}}}};
 const components=new Function(...Object.keys(scope),code+';return {ElbBatchReports,elbBatchRows,elbBatchStatus,ELB_BATCH_COLUMNS}')(...Object.values(scope));
 const render=()=>{cursor=0;effectCursor=0;pending=[];return components.ElbBatchReports({session:{token:'test'},ReportSection})};
 const flush=async()=>{for(let i=0;i<4;i++){render();for(const effect of pending)effect();await new Promise(r=>setImmediate(r));}return render()};
 const step=(tree,n)=>nodes(tree,ReportSection).find(node=>String(node.props.title).startsWith('Step '+n+' · '));
 const boxes=tree=>{const table=nodes(tree,grid.DateShiftGrid)[0].props;return table.grid.lines.flatMap(line=>table.grid.shifts.flatMap(shift=>line.cells[shift]?nodes(table.renderCell(line.cells[shift],line.label),'button'):[]))};
 return {...components,render,flush,calls,step,boxes,VlbBatchCardDetails,ReportSection};
}
const batches=[
 {id:'e-1',name:'Majri OC today Shift A',site:'Majri OC',report_date:today,shift:'S1',entry_count:2,elb_entry_count:1,stage:'elb_open'},
 {id:'e-2',name:'Sasti OC today Shift A',site:'Sasti OC',report_date:today,shift:'S1',entry_count:4,elb_entry_count:0,stage:'vlb_open'},
];

test('ELB report uses operational batch links and includes the complete saved front-page data',()=>{
 const {elbBatchRows,elbBatchStatus,ELB_BATCH_COLUMNS}=harness([]);
 const batch={closed_at:'2026-11-03',fleet:[{assetId:'7',door:'D-07',equipmentName:'Dozer',trips:5}],elbRecords:[{id:3,book_no:'ELB-3',asset_id:7,created_by:'alice',data:{employeeName:'Ramesh',caliberId:'C5',openingHmr:100,closingHmr:104,totalWorkingHmr:4,breakdownHours:1,idleHours:3,availabilityHours:4,jobCardNo:'JC-9',remark:'Service'}}]};
 assert.equal(elbBatchStatus(batch),'ELB locked · Batch closed');
 const row=elbBatchRows(batch)[0];assert.equal(row.door,'D-07');assert.equal(row.assetId,'7');assert.equal(row.tripCount,5);assert.equal(row.operator,'Ramesh');assert.equal(row.jobCardNo,'JC-9');assert.equal(row.entrySource,'Manual');
 for(const label of ['VLB trips','Operator','Caliber ID','Opening HMR','Closing HMR','Working HMR','BD hours','Idle hours','Availability hours','Job card','Remarks','Entry source','Saved by'])assert.ok(ELB_BATCH_COLUMNS.some(column=>column.label===label),label);
 const main=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');assert.match(main,/renderedActive==='ELB Reports'.*ElbBatchReports/);assert.doesNotMatch(main,/renderedActive==='Saved ELB'/);
});

test('ELB Reports opens step by step: sites, date by shift, machines, ELB entries, the ELB',async()=>{
 const app=harness(batches);let tree=await app.flush();
 const sites=app.step(tree,1);
 assert.match(sites.props.title,/^Step 1 · All sites · /);
 assert.deepEqual(sites.props.rows.map(r=>[r.site,r.batches,r.cards,r.empty]),[['Majri OC',1,1,0],['Sasti OC',1,0,1],['All sites',2,1,1]],'the count is the ELB entries of each batch');
 assert.equal(sites.props.columns[2].label,'ELB entries');assert.equal(sites.props.columns[3].label,'Batches with no ELB');
 assert.deepEqual(app.calls.map(call=>call.url),['/api/vlb-batches']);
 sites.props.onRowClick(sites.props.rows[0]);tree=app.render();
 assert.match(app.step(tree,2).props.title,/^Step 2 · Majri OC · date by shift · /);
 const box=app.boxes(tree)[0];assert.equal(text(box),'1 ELB · ELB open');assert.equal(box.props.className,'brs-stage brs-stage-elb_open');
 box.props.onClick();tree=await app.flush();
 assert.deepEqual(app.calls.map(call=>call.url),['/api/vlb-batches','/api/vlb-batches/e-1']);
 const machines=app.step(tree,3);
 assert.equal(machines.props.title,'Step 3 · Majri OC today Shift A · machines');
 assert.deepEqual(machines.props.rows.map(r=>[r.door,r.group,r.vlbTrips,r.entries,r.status,r.operators]),[['D-07','Dozer',5,1,'Working','Ramesh'],['EX-09','Excavator',40,0,'No ELB yet','—'],['All machines','',45,1,'1 machine with no ELB yet','']]);
 assert.match(machines.props.description,/1 ELB entries · VLB cards: 2 · Machines: 2 · ELB remaining: 1/);
 assert.equal(app.step(tree,4),undefined,'Step 4 waits for a machine');
 machines.props.onRowClick(machines.props.rows[1]);tree=app.render();
 let entries=app.step(tree,4);
 assert.equal(entries.props.title,'Step 4 · Majri OC today Shift A · EX-09 · ELB entries');assert.deepEqual(entries.props.rows,[]);assert.equal(entries.props.emptyMessage,'No ELB has been saved for this machine yet.');
 machines.props.onRowClick(machines.props.rows[0]);tree=app.render();entries=app.step(tree,4);
 assert.equal(entries.props.title,'Step 4 · Majri OC today Shift A · D-07 · ELB entries');assert.deepEqual(entries.props.rows.map(r=>r.bookNo),['ELB-3']);
 assert.ok(!entries.props.columns.some(c=>c.key==='serial'),'the step counts its own lines');assert.equal(entries.props.columns.at(-1).label,'Details');
 assert.equal(entries.props.columns.find(c=>c.key==='shiftStatus').value(entries.props.rows[0]),'Working','the status reads by its name, as in Step 3');
 assert.match(entries.props.description,/Majri OC · \d\d-\d\d-\d\d · Shift A · ELB open/,'the date reads DD-MM-YY');
 machines.props.onRowClick(machines.props.rows.at(-1));tree=app.render();
 assert.equal(app.step(tree,4).props.title,'Step 4 · Majri OC today Shift A · All machines · ELB entries');assert.equal(app.step(tree,4).props.rows.length,1);
 app.step(tree,4).props.onRowClick({id:3});tree=app.render();
 const details=nodes(tree,app.VlbBatchCardDetails)[0];
 assert.equal(details.props.step,5);assert.equal(details.props.kind,'equipment');assert.equal(details.props.record.id,3);assert.equal(details.props.canEdit,true,'an open ELB stage keeps its Edit');
 for(const n of [1,2,3,4])assert.ok(app.step(tree,n),'Step '+n+' is still on screen');
 // Another site closes everything under Step 2.
 app.step(tree,1).props.onRowClick(app.step(tree,1).props.rows[1]);tree=await app.flush();
 assert.match(app.step(tree,2).props.title,/^Step 2 · Sasti OC · /);assert.equal(app.step(tree,3),undefined);assert.equal(nodes(tree,app.VlbBatchCardDetails).length,0);
});

// One person, one ELB card (owner, 4 Dec 2026): Step 4's Operator column names an old card's second operator too.
test('an old ELB with a second operator shows both names in the Operator column',()=>{
 const {elbBatchRows}=harness(batches);
 const rows=elbBatchRows({fleet:[],elbRecords:[{id:3,book_no:'CAL/ELB/06-11-26/034',asset_id:7,data:{employeeName:'MONU KUMAR',operatorSplit:{secondOperatorId:8,secondOperatorName:'RUDAL KUMAR'}}}]});
 assert.equal(rows[0].operator,'MONU KUMAR + RUDAL KUMAR (second operator)');
 assert.equal(elbBatchRows({fleet:[],elbRecords:[{id:4,asset_id:7,data:{employeeName:'MONU KUMAR'}}]})[0].operator,'MONU KUMAR');
});

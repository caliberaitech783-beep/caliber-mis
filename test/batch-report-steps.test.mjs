import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {EVERY,REPORT_DAYS,batchReportDates,datesValid,stepPeriod,inDates,siteKeyOf,shiftName,batchWhere,batchStageKey,batchStageLabel,siteLines,siteColumns,shiftRows,shiftColumns,newestFirst,doorKeyOf,vehicleLines,vehicleColumns,recordsOfVehicle,machineLines,machineColumns} from '../src/batch-report-steps.mjs';

// VLB Reports and ELB Reports open step by step (owner, 3 Dec 2026). These are the counts of every step; the two pages
// draw them (test/vlb-batch-reports.test.mjs, test/elb-batch-reports.test.mjs).
const batches=[
 {id:'1',name:'CMLL/MAJRI OC/2ND -DEC-26/S1/B01',site:'Majri OC',report_date:'2026-12-02',shift:'S1',entry_count:4,elb_entry_count:2,stage:'elb_open'},
 {id:'2',name:'CMLL/MAJRI OC/3RD -DEC-26/S2/B01',site:'Majri OC',report_date:'2026-12-03',shift:'S2',entry_count:0,elb_entry_count:0,stage:'vlb_open'},
 {id:'3',name:'CMLL/SASTI OC/1ST -DEC-26/S3/B01',site:'Sasti OC',report_date:'2026-12-01',shift:'S3',entry_count:9,elb_entry_count:5,stage:'closed',closed_at:'2026-12-02T03:00:00Z'},
 {id:'4',name:'CMLL/SASTI OC/20TH -OCT-26/S1/B01',site:'Sasti OC',report_date:'2026-10-20',shift:'S1',entry_count:7,elb_entry_count:1,closed_at:'2026-10-21T03:00:00Z'},
];

test('the pages open on the last 31 days, never before the first operational date',()=>{
 assert.equal(REPORT_DAYS,31);
 assert.deepEqual(batchReportDates('2026-12-03'),{from:'2026-11-03',to:'2026-12-03'});
 assert.deepEqual(batchReportDates('2026-11-10'),{from:'2026-11-01',to:'2026-11-10'});
 assert.equal(datesValid({from:'2026-11-03',to:'2026-12-03'}),true);
 assert.equal(datesValid({from:'2026-12-03',to:'2026-12-01'}),false,'To before From');
 assert.equal(datesValid({from:'2026-10-01',to:'2026-12-01'}),false,'before 01-11-26');
 assert.equal(datesValid({from:'',to:'2026-12-01'}),false);
 assert.equal(stepPeriod({from:'2026-11-03',to:'2026-12-03'}),'03-11-26 to 03-12-26');
 assert.equal(stepPeriod({from:'2026-12-03',to:'2026-12-03'}),'03-12-26');
 assert.deepEqual(inDates(batches,{from:'2026-12-01',to:'2026-12-02'}).map(b=>b.id),['1','3']);
});

test('a batch has one stage, and a site one name',()=>{
 assert.equal(batchStageKey({stage:'elb_open'}),'elb_open');
 assert.equal(batchStageKey({stage:'lmv_open'}),'lmv_open');
 assert.equal(batchStageKey({stage:'open'}),'vlb_open','two-stage batches off: an open batch is VLB open');
 assert.equal(batchStageKey({stage:'elb_open',closed_at:'x'}),'closed');
 assert.equal(batchStageKey({stage:'closed'}),'closed');
 assert.equal(batchStageLabel({stage:'dlb_open'}),'DLB open');assert.equal(batchStageLabel({closed_at:'x'}),'Closed');
 assert.equal(siteKeyOf('Majri OC'),siteKeyOf('MAJRI OC '),'one site whatever the spelling');
 assert.equal(shiftName('S1'),'Shift A');assert.equal(batchWhere({site:'Majri OC',report_date:'2026-12-02',shift:'S1'}),'Majri OC · 02-12-26 · Shift A');assert.equal(shiftName('N'),'Shift Night');assert.equal(shiftName(''),'No shift');
});

test('Step 1: one line per site with its batches, cards and stages, then the line of all sites',()=>{
 const vlb=siteLines(inDates(batches,{from:'2026-11-03',to:'2026-12-03'}),'entry_count');
 assert.deepEqual(vlb.rows.map(r=>[r.site,r.batches,r.cards,r.empty,r.vlbOpen,r.inWork,r.closed,r.latest]),[['Majri OC',2,4,1,1,1,0,'2026-12-03'],['Sasti OC',1,9,0,0,0,1,'2026-12-01']]);
 assert.deepEqual([vlb.total.site,vlb.total.total,vlb.total.batches,vlb.total.cards,vlb.total.empty],['All sites',true,3,13,1]);
 const elb=siteLines(batches,'elb_entry_count');
 assert.deepEqual(elb.rows.map(r=>[r.site,r.batches,r.cards,r.empty]),[['Majri OC',2,2,1],['Sasti OC',2,6,0]]);
 assert.deepEqual(siteColumns('VLB cards','Batches with no VLB card').map(c=>c.label),['Site','Shift batches','VLB cards','Batches with no VLB card','VLB open','VLB locked, batch open','Batch closed','Latest batch date']);
 const latest=siteColumns('VLB cards','x').at(-1);assert.equal(latest.value(vlb.rows[0]),'03-12-26');assert.equal(latest.sortValue(vlb.rows[0]),'2026-12-03');
 assert.deepEqual(siteLines([],'entry_count').rows,[]);
});

test('Step 2: the shift batches of the site opened, or of every site, newest date first',()=>{
 const majri=shiftRows(batches,siteKeyOf('Majri OC'),'entry_count');
 assert.deepEqual(majri.map(r=>[r.id,r.date,r.shiftLabel,r.cards,r.batchCount,r.stageKey,r.stageLabel]),[['1','2026-12-02','Shift A',4,1,'elb_open','ELB open'],['2','2026-12-03','Shift B',0,1,'vlb_open','VLB open']]);
 assert.equal(shiftRows(batches,EVERY,'elb_entry_count').length,4);
 assert.ok(newestFirst('2026-12-03')<newestFirst('2026-12-02'),'3 December sorts above 2 December');
 assert.deepEqual(shiftColumns(false,'VLB cards').map(c=>c.label),['Date','Shift','Batch','Stage now','VLB cards']);
 assert.deepEqual(shiftColumns(true,'ELB entries').map(c=>c.label),['Site','Date','Shift','Batch','Stage now','ELB entries']);
 assert.deepEqual(shiftColumns(true,'VLB cards').map(c=>c.value(majri[0])),['Majri OC','02-12-26','Shift A','CMLL/MAJRI OC/2ND -DEC-26/S1/B01','ELB open',4]);
});

const records=[
 {id:1,data:{door:'T-01',employeeName:'Ram',completedTrips:5,totalRunningKmr:'40.5',totalWorkingHmr:6}},
 {id:2,data:{door:'t 01',employeeName:'Shyam',totalTrips:3,scanCardId:'card-2',totalRunningKmr:10.25}},
 {id:3,data:{door:'T-02',employeeName:'Ram',trips:[{tripCount:2},{tripCount:1}]}},
 {id:4,data:{employeeName:'Mohan'}},
];
test('Step 3 of VLB Reports: one line per vehicle, however its door was typed, then All vehicles',()=>{
 const {rows,total}=vehicleLines(records);
 assert.deepEqual(rows.map(r=>[r.door,r.cards,r.trips,r.drivers,r.km,r.hours,r.scan,r.manual]),[['No vehicle',1,0,'Mohan',0,0,0,1],['T-01',2,8,'Ram, Shyam',50.75,6,1,1],['T-02',1,3,'Ram',0,0,0,1]]);
 assert.deepEqual([total.door,total.total,total.cards,total.trips,total.drivers,total.km],['All vehicles',true,4,11,'3 drivers',50.75]);
 assert.equal(doorKeyOf('T-01'),doorKeyOf(' t 01 '));
 assert.deepEqual(recordsOfVehicle(records,doorKeyOf('T-01')).map(r=>r.id),[1,2]);
 assert.deepEqual(recordsOfVehicle(records,EVERY).map(r=>r.id),[1,2,3,4]);
 assert.deepEqual(recordsOfVehicle(records,doorKeyOf('')).map(r=>r.id),[4],'a card with no door has its own line');
 assert.deepEqual(vehicleColumns.map(c=>c.label),['Vehicle','VLB cards','Trips','Driver','Total KMR','Total HMR','Scan / upload cards','Manual cards']);
 assert.deepEqual(vehicleLines().rows,[]);
});

test('Step 3 of ELB Reports: every machine of the fleet list, with or without an ELB, and any machine an ELB was saved for',()=>{
 const batch={statuses:{working:{label:'Working'},breakdown:{label:'Breakdown'}},fleet:[{assetId:'7',door:'EX-07',equipmentName:'PC1250',equipmentGroup:'Excavator',trips:55},{assetId:'8',door:'DZ-01',equipmentName:'D155',equipmentGroup:'Dozer',trips:0}]};
 const entries=[
  {id:3,assetId:'7',door:'EX-07',operator:'Ramesh',shiftStatus:'working',workingHmr:6.5,breakdownHours:1,idleHours:0.5},
  {id:5,assetId:'7',door:'EX-07',operator:'Suresh',shiftStatus:'breakdown',workingHmr:1,breakdownHours:0.25},
  {id:4,assetId:'',door:'WT-9',equipment:'Water tanker',operator:'Anil',tripCount:0},
 ];
 const {rows,total}=machineLines(batch,entries);
 assert.deepEqual(rows.map(r=>[r.door,r.equipment,r.group,r.vlbTrips,r.entries,r.status,r.operators,r.working,r.breakdown,r.idle,r.entryIds]),[
  ['DZ-01','D155','Dozer',0,0,'No ELB yet','—',0,0,0,[]],
  ['EX-07','PC1250','Excavator',55,2,'Working, Breakdown','Ramesh, Suresh',7.5,1.25,0.5,[3,5]],
  ['WT-9','Water tanker','',0,1,'—','Anil',0,0,0,[4]],
 ]);
 assert.deepEqual([total.door,total.machineKey,total.equipment,total.entries,total.vlbTrips,total.working,total.status,total.entryIds],['All machines',EVERY,'3 machines',3,55,7.5,'1 machine with no ELB yet',[3,5,4]]);
 assert.deepEqual(machineColumns.map(c=>c.label),['Equipment / Door','Equipment name','Category','VLB trips','ELB entries','Status','Operator','Working HMR','BD hours','Idle hours']);
 const noFleet=machineLines({},[{id:1,door:'EX-01',equipment:'Excavator',operator:'A'}]);
 assert.deepEqual(noFleet.rows.map(r=>[r.door,r.entries,r.vlbTrips]),[['EX-01',1,null]],'a batch with no fleet list still lists the machines of its ELB entries');
 assert.equal(machineColumns[3].value(noFleet.rows[0]),'—');
 assert.equal(noFleet.total.status,'Every machine has its ELB');assert.equal(machineLines({},[]).total.status,'—');
});

test('both pages draw the same five steps and ask the server nothing new',()=>{
 const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
 for(const [file,third,fourth] of [['vlb-batch-reports.jsx','vehicles','VLB cards'],['elb-batch-reports.jsx','machines','ELB entries']]){
  const page=read(file);
  assert.match(page,/title=\{'Step 1 · All sites · '\+period\}/,file);
  assert.match(page,/title=\{'Step 2 · '\+siteLabel\+' · date by shift · '\+period\}/,file);
  assert.ok(page.includes("title={'Step 3 · '+batch.name+' · "+third+"'}"),file+' Step 3');
  assert.ok(page.includes("' · "+fourth+"'}"),file+' Step 4');
  assert.match(page,/<VlbBatchCardDetails key=\{selectedCard\.viewKey\} step=\{5\}/,file+': the card is Step 5');
  assert.deepEqual([...page.matchAll(/read\('([^']+)'/g)].map(m=>m[1]),['/api/vlb-batches','/api/vlb-batches/'],file+' reads the batch list and the opened batch, nothing else');
  assert.doesNotMatch(page,/SmartSelect|Find batch/,file+': the steps took the place of the batch drop-down');
 }
 const card=read('vlb-batch-card-details.jsx');
 assert.match(card,/data-step-no=\{step\|\|undefined\}/);assert.match(card,/\{step>1&&<StepHeadingBack step=\{step\}\/>\}/);
 assert.match(card,/label=\{step\?'Close this '\+label\+' card':'Back to batch report'\}/,'other screens keep Back to batch report');
});

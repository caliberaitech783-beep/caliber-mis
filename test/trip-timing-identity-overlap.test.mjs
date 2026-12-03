// Owner's brief of 1 Dec 2026: R4 (a shared dummy ID never joins different people) and R5 (the overlap count agrees with
// the filtered list) in the Trip Timing report.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tripEntries,summarise,overlapPairs,summariseOverlaps,driverKeyOf,OUTSIDE_FILTER} from '../shared/trip-timing-report.mjs';
import {driverIdentityKey,isPersonKey,distinctPeople,personIdOf} from '../shared/driver-identity.mjs';
import {normalise} from '../src/operations-report-model.mjs';

const B={shiftName:'Shift B',cardShift:'II',masterShiftStart:'13:00:00',bookDate:'2026-12-01'};
const trip=(equipmentName,loadingTime,unloadingTime)=>({equipmentName,loadingTime,unloadingTime,tripCount:1});
const card=(id,{caliberId,driver,door,assetId,trips})=>({id,book_no:'VLB_'+id,book_type:'vehicle',data:{location:'Jayant OC',assetId,door,employeeId:id,employeeName:driver,caliberId,shiftId:1,timeMode:'with',shiftHours:8,trips,...B}});
const rowsOf=cards=>tripEntries(normalise(cards));

test('R4: TEMP A and TEMP B under one shared dummy ID on two vehicles stay two people with no same-driver overlap',()=>{
 for(const id of ['8856','CMLL8856','CMPL8856',' cmpl-8856 ']){
  const rows=rowsOf([card(201,{caliberId:id,driver:'TEMP A',door:'V1',assetId:901,trips:[trip('EX1','14:00','14:20')]}),
   card(202,{caliberId:id,driver:'TEMP B',door:'V2',assetId:902,trips:[trip('EX1','14:05','14:25')]})]);
  assert.notEqual(rows[0].driverKey,rows[1].driverKey,id);
  const total=summarise(rows,'load-unload','site').total;
  assert.equal(total.driverCount,2,id);
  assert.equal(overlapPairs(rows).length,0,id+': no same-driver overlap across different vehicles');
  assert.equal(total.overlapping,0,id);
  assert.equal(summarise(rows,'load-unload','driver').rows.length,2,id);
 }
});

test('R4: the three spellings of a dummy ID are one ID, but the name (or the card when unnamed) keeps people apart',()=>{
 assert.equal(driverKeyOf('8856','TEMP A','','2026-12-01'),driverKeyOf('CMLL8856','temp  a','','2026-12-01'));
 assert.equal(driverKeyOf('CMPL8856','TEMP A','','2026-12-01'),driverKeyOf('CMLL8856','TEMP A','','2026-12-01'));
 assert.notEqual(driverKeyOf('8856','TEMP A','','2026-12-01'),driverKeyOf('8856','TEMP B','','2026-12-01'));
 assert.notEqual(driverKeyOf('8856','','301','2026-12-01'),driverKeyOf('8856','','302','2026-12-01'),'two unnamed temporary drivers are never merged');
 assert.notEqual(driverKeyOf('','','301','2026-12-01'),driverKeyOf('','','302','2026-12-01'),'no ID and no name: the card stands alone');
 for(const id of ['8856','CMLL8856','CMPL8856',''])assert.equal(isPersonKey(driverKeyOf(id,'TEMP A','1','2026-12-01')),false,id);
 assert.equal(isPersonKey(driverKeyOf('10001','MEHTA','','2026-12-01')),true);
 // Two unnamed cards under the dummy ID at one site are two drivers.
 const rows=rowsOf([card(203,{caliberId:'8856',driver:'',door:'V1',assetId:901,trips:[trip('EX1','14:00','14:20')]}),card(204,{caliberId:'8856',driver:'',door:'V2',assetId:902,trips:[trip('EX1','15:00','15:20')]})]);
 assert.equal(summarise(rows,'load-unload','site').total.driverCount,2);
});

test('R4: a real employee written CMPL10001, CMLL10001 or 10001 with spelling variants counts once',()=>{
 const rows=rowsOf([card(211,{caliberId:'CMPL10001',driver:'MEHATA',door:'V1',assetId:901,trips:[trip('EX1','14:00','14:20')]}),
  card(212,{caliberId:'CMLL10001',driver:'MEHTA',door:'V2',assetId:902,trips:[trip('EX1','16:00','16:20')]}),
  card(213,{caliberId:'10001',driver:'MEHTA ',door:'V3',assetId:903,trips:[trip('EX1','18:00','18:20')]})]);
 assert.equal(summarise(rows,'load-unload','site').total.driverCount,1);
 assert.equal(new Set(rows.map(r=>r.driverKey)).size,1);
 // The same employee on two vehicles at once is still a same-driver overlap.
 const twice=rowsOf([card(214,{caliberId:'CMPL10001',driver:'MEHATA',door:'V1',assetId:901,trips:[trip('EX1','14:00','14:20')]}),card(215,{caliberId:'10001',driver:'MEHTA',door:'V2',assetId:902,trips:[trip('EX1','14:10','14:30')]})]);
 assert.deepEqual(overlapPairs(twice).map(p=>p.match),['driver']);
});

test('R4: the same vehicle under the shared ID is still an overlap, by vehicle',()=>{
 const rows=rowsOf([card(221,{caliberId:'8856',driver:'TEMP A',door:'V1',assetId:901,trips:[trip('EX1','14:00','14:20')]}),card(222,{caliberId:'CMLL8856',driver:'TEMP A',door:'V1',assetId:901,trips:[trip('EX1','14:10','14:30')]})]);
 assert.deepEqual(overlapPairs(rows).map(p=>[p.match,p.minutes]),[['vehicle',10]]);
});

test('R4: distinct people count Employee ID numbers only; dummy IDs are not people',()=>{
 const rows=[{employeeId:'CMPL10001'},{employeeId:'10001'},{caliberCode:'CMLL10001'},{employeeId:'CMPL10002'},{employeeId:'8856'},{employeeId:'CMLL8856'},{employeeId:''},{employeeId:'UNKNOWN'}];
 assert.equal(distinctPeople(rows),3,'10001 (three spellings), 10002 and the unresolved UNKNOWN; no dummy, no blank');
 assert.equal(personIdOf('CMPL8856','CMLL8856'),'');assert.equal(personIdOf('','CMLL10001'),'CMLL10001');
 assert.equal(driverIdentityKey('CMPL10001','A'),driverIdentityKey('CMLL10001','B'));
});

// L1 and L2 are loading machines; the two cards share the vehicle, so their trips overlap.
const pair=({machine1='L1',machine2='L2',caliber1='CMPL20001',caliber2='CMPL20002',door2='V1',asset2=901}={})=>rowsOf([
 card(301,{caliberId:caliber1,driver:'DRIVER ONE',door:'V1',assetId:901,trips:[trip(machine1,'14:00','14:20')]}),
 card(302,{caliberId:caliber2,driver:'DRIVER TWO',door:door2,assetId:asset2,trips:[trip(machine2,'14:10','14:30')]})]);

test('R5: an L1 / L2 pair with L1 chosen is one pair, both sides shown, the L2 side marked as context',()=>{
 const rows=pair(),matches=e=>e.machine==='L1';
 const pairs=overlapPairs(rows,{matches});
 assert.equal(pairs.length,1);
 assert.deepEqual([pairs[0].first.machine,pairs[0].firstInFilter,pairs[0].second.machine,pairs[0].secondInFilter],['L1',true,'L2',false]);
 const total=summariseOverlaps(pairs,'site').total;
 assert.deepEqual([total.pairs,total.rows,total.context],[1,1,1]);
 // The delay views count from the same pair set: the L1 row overlaps, in one pair.
 const visible=rows.filter(matches),counts=summarise(visible,'load-unload','site').total;
 assert.deepEqual([counts.overlapping,counts.overlapPairs],[1,pairs.length]);
 // Before R5 the list dropped the pair whose other trip was filtered out, while the count kept it.
 assert.equal(overlapPairs(visible).length,0,'the old way: the pair has no partner among the filtered trips');
 assert.equal(OUTSIDE_FILTER,'outside the filter (context)');
});

test('R5: a machine neither trip used gives no pair; both trips on it give one pair',()=>{
 assert.equal(overlapPairs(pair(),{matches:e=>e.machine==='L9'}).length,0);
 assert.equal(summarise(pair().filter(e=>e.machine==='L9'),'load-unload','site').total.overlapPairs,0);
 const both=pair({machine2:'L1'}),pairs=overlapPairs(both,{matches:e=>e.machine==='L1'});
 assert.equal(pairs.length,1);
 assert.deepEqual([pairs[0].firstInFilter,pairs[0].secondInFilter],[true,true]);
 const total=summariseOverlaps(pairs,'site').total;assert.deepEqual([total.pairs,total.rows,total.context],[1,2,0]);
 const counts=summarise(both,'load-unload','site').total;assert.deepEqual([counts.overlapping,counts.overlapPairs],[2,1],'two rows, one pair');
});

test('R5: a pair matched by both the driver and the vehicle is still one pair',()=>{
 const rows=pair({caliber2:'CMPL20001'}),pairs=overlapPairs(rows,{matches:e=>e.machine==='L1'});
 assert.deepEqual(pairs.map(p=>p.match),['both']);
 assert.equal(summarise(rows,'load-unload','site').total.overlapPairs,1);
});

test('R5: the screen finds pairs among all trips, filters them as pairs, and names the trip outside the filter in the list and its exports',()=>{
 const view=fs.readFileSync(new URL('../src/trip-timing-report.jsx',import.meta.url),'utf8');
 // Since 3 Dec 2026 the steps are worked out in shared/trip-timing-steps.mjs, the same on the screen and the server.
 const steps=fs.readFileSync(new URL('../shared/trip-timing-steps.mjs',import.meta.url),'utf8');
 assert.match(view,/<OverlapSteps entries=\{entries\} loading=\{loading\}/,'all trips, with the loading machine as the filter');
 assert.match(view,/overlapPairs\(entries,\{matches:overlapMatcher\(loading\)\}\)/);
 assert.match(steps,/export const overlapMatcher=loading=>loading\?e=>e\.machine===loading:null;/);
 assert.match(steps,/const all=pairs\|\|overlapPairs\(entries,\{matches:overlapMatcher\(loading\)\}\);/);
 // The column value is what Smart Print, PDF and Excel write, so they carry the same words as the screen.
 assert.match(view,/const tripText=\(e,inside\)=>tripOf\(e\)\+\(inside===false\?' · '\+OUTSIDE_FILTER:''\)/);
 assert.match(view,/column\('trip'\+n,'Driver and trip '\+n,p=>driverOf\(pick\(p\)\)\+' · '\+tripText\(pick\(p\),inside\(p\)\)/);
 assert.match(view,/in \$\{t\.overlapPairs\} overlapping pair/,'the delay views say rows and pairs apart');
 assert.match(view,/column\('pairs','Overlapping pairs'\),column\('rows',filtered\?'Trip rows in these pairs · in the filter':'Trip rows in these pairs'\)/);
});

test('R5: a pair across 12 at night is counted once, under the trip that starts first',()=>{
 const C={shiftName:'Shift C',cardShift:'III',masterShiftStart:'21:00:00'};
 const night=(id,trips,extra)=>({id,book_no:'VLB_'+id,book_type:'vehicle',data:{location:'Jayant OC',assetId:950,door:'V50',employeeId:id,employeeName:'DRIVER '+id,caliberId:'CMPL3000'+id,shiftId:3,timeMode:'with',shiftHours:8,trips,...C,...extra}});
 const rows=rowsOf([night(401,[trip('L1','23:50','00:10')],{bookDate:'2026-12-01'}),night(402,[trip('L2','00:00','00:20')],{bookDate:'2026-12-01'})]);
 const pairs=overlapPairs(rows,{matches:e=>e.machine==='L1'||e.machine==='L2'});
 assert.equal(pairs.length,1);
 const slots=summariseOverlaps(pairs,'shift');
 assert.deepEqual([slots.rows.length,slots.total.pairs],[1,1]);
 assert.equal(summarise(rows,'load-unload','site').total.overlapPairs,1);
});

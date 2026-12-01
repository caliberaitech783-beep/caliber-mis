// Owner, 1 Dec 2026: the report changes of this group (R4 dummy ID, R5 overlap pairs, E3 people) apply from 1 December
// 2026, Shift A onward, by duty date. Earlier duties keep their earlier calculation, so November figures do not change,
// and a report covering both months judges each row by its own date.
import test from 'node:test';
import assert from 'node:assert/strict';
import {tripEntries,summarise,overlapPairs,driverKeyOf} from '../shared/trip-timing-report.mjs';
import {earlierDriverKey} from '../shared/driver-identity.mjs';
import {isDummyEmployeeId,cardHasDummyEmployee} from '../shared/dummy-employee-ids.mjs';
import {otPeople} from '../src/ot-duty-units.mjs';
import {normalise} from '../src/operations-report-model.mjs';

const trip=(equipmentName,loadingTime,unloadingTime)=>({equipmentName,loadingTime,unloadingTime,tripCount:1});
const card=(id,bookDate,{caliberId,driver,door,assetId,trips},shift={shiftName:'Shift B',cardShift:'II',masterShiftStart:'13:00:00'})=>({id,book_no:'VLB_'+id,book_type:'vehicle',
 data:{location:'Jayant OC',assetId,door,employeeId:id,employeeName:driver,caliberId,shiftId:1,timeMode:'with',shiftHours:8,trips,bookDate,...shift}});
const rowsOf=cards=>tripEntries(normalise(cards));
// TEMP A and TEMP B under the bare shared number 8856, on two vehicles at the same time.
const temps=date=>rowsOf([card(201,date,{caliberId:'8856',driver:'TEMP A',door:'V1',assetId:901,trips:[trip('EX1','14:00','14:20')]}),
 card(202,date,{caliberId:'8856',driver:'TEMP B',door:'V2',assetId:902,trips:[trip('EX1','14:05','14:25')]})]);

test('R4 in Trip Timing: a November card keeps the earlier driver key; a 1 December card uses the new one',()=>{
 assert.equal(driverKeyOf('8856','TEMP A','201','2026-11-30'),earlierDriverKey('8856','TEMP A'));
 assert.equal(driverKeyOf('8856','TEMP A','201','2026-11-30'),driverKeyOf('8856','TEMP B','202','2026-11-30'),'as before: bare 8856 was read as one person');
 assert.notEqual(driverKeyOf('8856','TEMP A','201','2026-12-01'),driverKeyOf('8856','TEMP B','202','2026-12-01'));
 const november=temps('2026-11-30'),december=temps('2026-12-01');
 assert.equal(summarise(november,'load-unload','site').total.driverCount,1,'November driver count unchanged');
 assert.ok(november.every(e=>e.overlaps?.some(o=>o.by.includes('driver'))),'November keeps its earlier same-driver overlap');
 assert.equal(summarise(december,'load-unload','site').total.driverCount,2);
 assert.ok(december.every(e=>!e.overlaps?.length),'December: no same-driver overlap from a shared ID');
 assert.equal(driverKeyOf('CMPL10001','MEHTA','1','2026-11-30'),driverKeyOf('10001','MEHATA','2','2026-12-01'),'a real employee is one person in both months');
});

test('R5: a pair of two November trips keeps the earlier list rule; a December pair is listed with its context',()=>{
 const pairOn=date=>rowsOf([card(301,date,{caliberId:'CMPL20001',driver:'DRIVER ONE',door:'V1',assetId:901,trips:[trip('L1','14:00','14:20')]}),
  card(302,date,{caliberId:'CMPL20002',driver:'DRIVER TWO',door:'V1',assetId:901,trips:[trip('L2','14:10','14:30')]})]);
 const matches=e=>e.machine==='L1';
 const november=pairOn('2026-11-30'),december=pairOn('2026-12-01');
 assert.equal(overlapPairs(november,{matches}).length,0,'November: as before, a pair is listed only when both trips are in the filter');
 assert.equal(overlapPairs(december,{matches}).length,1);
 assert.equal(overlapPairs(november).length,1,'with no filter the November pair is listed as before');
 assert.equal(summarise(november.filter(matches),'load-unload','site').total.overlapPairs,0);
 assert.equal(summarise(december.filter(matches),'load-unload','site').total.overlapPairs,1);
});

test('OT: a bare dummy number counts as the dummy ID only on December duties; November duties and people as before',()=>{
 assert.equal(isDummyEmployeeId('8856',{date:'2026-11-30'}),false);
 assert.equal(isDummyEmployeeId('8856',{date:'2026-12-01'}),true);
 assert.equal(isDummyEmployeeId('CMLL8856',{date:'2026-11-30'}),true,'CMLL / CMPL spellings were already the dummy ID');
 assert.equal(cardHasDummyEmployee({caliberId:'8856',bookDate:'2026-11-30'}),false);
 const row=(employeeKey,employeeId,date)=>({employeeKey,employeeId,caliberCode:'',employeeName:'X',date});
 const november=[row('CMPL101','CMPL101','2026-11-30'),row('101','101','2026-11-30'),row('8856','8856','2026-11-30'),row('CMLL8856','CMLL8856','2026-11-30')];
 assert.equal(otPeople(november),4,'November: each employee key, as the report always counted');
 const december=november.map(r=>({...r,date:'2026-12-01'}));
 assert.equal(otPeople(december),1,'December: CMPL101 and 101 are one person, dummy IDs are nobody');
 assert.equal(otPeople([...november,...december]),5,'a report over both months counts each row by its own date');
});

test('30 November Shift C past midnight is a November duty',()=>{
 const shiftC={shiftName:'Shift C',cardShift:'III',masterShiftStart:'21:00:00'};
 const night=rowsOf([card(401,'2026-11-30',{caliberId:'8856',driver:'TEMP A',door:'V1',assetId:901,trips:[trip('EX1','00:10','00:30')]},shiftC),
  card(402,'2026-11-30',{caliberId:'8856',driver:'TEMP B',door:'V2',assetId:902,trips:[trip('EX1','00:15','00:35')]},shiftC)]);
 assert.equal(summarise(night,'load-unload','site').total.driverCount,1,'its 30 November book date keeps the earlier rule after midnight');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {tripEntries,summarise,groupKey} from '../shared/trip-timing-report.mjs';
import {placeOfEntry,hourClock,hourlyModel,entriesAt,placeButtons,slotButtons,slotRows,matchesBand,equipmentRows,equipmentKey,hourlyTrips,hourText,OUTSIDE,UNVERIFIED} from '../shared/trip-timing-hourly.mjs';
import {normalise} from '../src/operations-report-model.mjs';

// Made-up cards. Shift I runs 05:00 to 13:00 and Shift III 21:00 to 05:00 (8 hours each) unless a start is saved.
const trip=(equipmentName,loadingTime,unloadingTime,tripCount=1)=>({equipmentName,loadingTime,unloadingTime,tripCount});
let next=100;
const card=(shiftName,door,trips,extra={})=>{const id=next++;return {id,book_no:'VLB_H'+id,book_type:'vehicle',data:{bookDate:'2026-12-01',location:'Site A',assetId:door?id:'',door,employeeId:id,employeeName:'SAMPLE DRIVER '+id,caliberId:'CMPL8'+id,shiftName,shiftHours:8,timeMode:'with',trips,...extra}};};
const records=normalise([
 // Shift I (05:00): Hour 1, Hour 2 at its first minute, the brief's 06:55 → 07:13 trip, a 31-minute trip, an early and a late load.
 card('Shift I','V101',[trip('EX-01','05:10','05:20'),trip('EX-01','06:00','06:15'),trip('EX-01','06:55','07:13'),trip('EX-02','07:20','07:51')]),
 card('Shift I','V102',[trip('EX-02','04:30','04:45'),trip('EX-02','05:59','06:29'),trip('EX-02','13:30','13:40')]),
 // A row with three trips on one line (not judged) loaded in Hour 3, and a row with no loading time.
 card('Shift I','V103',[trip('EX-01','07:05','07:50',3),trip('EX-01','','08:30')]),
 // A card with no vehicle saved and no door.
 card('Shift I','',[trip('','08:10','08:30')]),
 // Shift III (21:00): Hour 2, and a trip after 12 at night written on the 12-hour clock.
 card('Shift III','V201',[trip('EX-09','22:10','22:40'),trip('EX-09','1:30','1:50')]),
 // A Day card with no saved start: its rows cannot be placed in an hour.
 card('Day','V301',[trip('EX-05','09:00','09:20')],{shiftHours:12}),
 // A 6-hour shift that starts at 06:30, so its hours are 06:30–07:30 and so on, and it has no Hour 7.
 card('Shift II','V401',[trip('EX-07','06:30','06:40'),trip('EX-07','11:50','12:10')],{masterShiftStart:'06:30:00',shiftHours:6})
]);
const entries=tripEntries(records);
const at=(door,loading)=>entries.find(e=>e.door===door&&e.loadingTime===loading);
const slotOf=shift=>groupKey('shift',entries.find(e=>e.shift===shift));

test('a trip is placed in the hour of its loading time, counted from the shift start',()=>{
 assert.deepEqual(placeOfEntry(at('V101','05:10')),{place:'h1',hour:1,minute:10});
 assert.equal(placeOfEntry(at('V101','06:00')).place,'h2','the start of an hour belongs to it');
 assert.equal(placeOfEntry(at('V102','05:59')).place,'h1','the end of an hour belongs to the next one');
 const brief=at('V101','06:55');
 assert.equal(placeOfEntry(brief).place,'h2');assert.equal(brief['load-unload'].minutes,18);assert.equal(brief['load-unload'].band,'b1','18 minutes is a 15–20 min trip');
 assert.equal(placeOfEntry(at('V201','22:10')).place,'h2','a 21:00 shift is compared at its own Hour 2');
 assert.equal(placeOfEntry(at('V201','01:30')).place,'h5','1:30 on a Shift C card is 01:30 after midnight, Hour 5');
 assert.equal(placeOfEntry(at('V401','06:30')).place,'h1','a saved 06:30 start makes 06:30 the first minute of Hour 1');
});

test('early, late and unplaceable rows stay in view in their own groups',()=>{
 assert.equal(placeOfEntry(at('V102','04:30')).place,OUTSIDE);
 assert.equal(placeOfEntry(at('V102','13:30')).place,OUTSIDE);
 assert.equal(placeOfEntry(at('V301','09:00')).place,UNVERIFIED,'a Day card with no saved start');
 assert.equal(placeOfEntry(entries.find(e=>e.door==='V103'&&!e.loadingTime)).place,UNVERIFIED,'no loading time');
});

test('clock ranges follow each shift, end a short final hour at the shift end and name the next day',()=>{
 assert.equal(hourClock({start:300,hours:8},2).label,'06:00–07:00');
 assert.equal(hourClock({start:1260,hours:8},2).label,'22:00–23:00');
 assert.equal(hourClock({start:1260,hours:8},3).label,'23:00–00:00');
 assert.equal(hourClock({start:1260,hours:8},4).label,'00:00–01:00 (next day)');
 assert.equal(hourClock({start:390,hours:7.5},8).label,'13:30–14:00','a shorter final hour ends with the shift');
 assert.equal(hourClock({start:300,hours:8},9),null);
});

test('every hour and both groups add up to the shift totals of Step 2',()=>{
 const slots=[slotOf('Shift I'),slotOf('Shift III')].filter(Boolean);
 assert.equal(slots.length,2);
 const model=hourlyModel(entries,slots),buttons=placeButtons(model);
 const step2=summarise(entries.filter(e=>slots.includes(groupKey('shift',e))),'load-unload','shift').total;
 const parts=buttons.filter(b=>b.key);
 assert.equal(parts.reduce((n,b)=>n+b.count,0),step2.timed,'timed trips');
 assert.equal(parts.reduce((n,b)=>n+b.rows,0),model.entries.length,'every trip row once');
 assert.equal(buttons[0].count,step2.timed,'All hours is the shift total');
 assert.ok(buttons.some(b=>b.key===OUTSIDE)&&buttons.some(b=>b.key===UNVERIFIED));
 const hour3=entriesAt(model,'h3');
 assert.ok(hour3.some(e=>!e['load-unload'].band&&e['load-unload'].combined===3),'a row with several trips stays in its hour, not judged');
 const rows=slotRows(model,'h2');
 assert.deepEqual(rows.rows.map(r=>[r.label,r.clock,r.timed]),[['01-12-26 · Shift I','06:00–07:00',2],['01-12-26 · Shift III','22:00–23:00',1]]);
 assert.equal(rows.total.timed,3);
 assert.deepEqual(slotButtons(model,'h2').map(b=>b.count),[3,2,1]);
});

test('a shift shorter than the hour chosen shows a dash',()=>{
 const model=hourlyModel(entries,[slotOf('Shift I'),slotOf('Shift II')]);
 assert.equal(model.hours,8);
 const seventh=slotRows(model,'h7').rows.find(r=>r.shift==='Shift II');
 assert.equal(seventh.beyond,true);assert.equal(seventh.clock,'—');
 assert.equal(slotRows(model,'h6').rows.find(r=>r.shift==='Shift II').clock,'11:30–12:30');
});

test('band filters keep the report limits: 15 is within, 15–30 is over 15 through 30, 30+ is over 30',()=>{
 const e=band=>({'load-unload':{band}});
 assert.deepEqual(['ok','b1','b2','b3',null].map(b=>matchesBand(e(b),'b12')),[false,true,true,false,false]);
 assert.deepEqual(['ok','b1',null].map(b=>matchesBand(e(b),'')),[true,true,false],'All timed trips leaves out the rows not judged');
 assert.equal(matchesBand(e(null),'notJudged'),true);
 assert.equal(at('V101','06:00')['load-unload'].band,'ok','exactly 15 minutes is within 15');
 assert.equal(at('V102','05:59')['load-unload'].band,'b2','30 minutes is 20–30');
 assert.equal(at('V101','07:20')['load-unload'].band,'b3','31 minutes is 30+');
});

test('vehicles and loading machines each add up to the timed trips, and a count opens the same rows',()=>{
 const model=hourlyModel(entries,[slotOf('Shift I')]),list=entriesAt(model);
 for(const by of ['vehicle','machine']){
  const {rows,total}=equipmentRows(list,by);
  assert.equal(rows.reduce((n,r)=>n+r.timed,0),total.timed);
  assert.equal(total.timed,summarise(list,'load-unload','site').total.timed);
  for(const r of rows){const behind=hourlyTrips(list.filter(e=>equipmentKey(by,e)===r.key),'b3');assert.equal(behind.length,r.b3);}
 }
 assert.ok(equipmentRows(list,'vehicle').rows.some(r=>r.label==='Vehicle not identified'));
 const red=hourlyTrips(list,'b3');
 assert.deepEqual(red.map(e=>[e.door,e.machine,e.loadingTime,e.unloadingTime,hourText(e)]),[['V101','EX-02','07:20','07:51','Hour 3']]);
 assert.deepEqual(hourlyTrips(list,'').map(e=>e.loadingTime).slice(0,3),['04:30','05:10','05:59'],'in the order of the shift');
});

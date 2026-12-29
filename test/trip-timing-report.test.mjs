import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {minutesBetween,bandOf,tripEntries,summarise,delayedEntries,entryRemark,BANDS,withExceptionTime,EXCEPTION_LABEL,
 exceptionsTouching,exceptionStopText,exceptionStopWhere,forgetOldExceptionTimes} from '../shared/trip-timing-report.mjs';
import * as report from '../shared/trip-timing-report.mjs';
import {normalise} from '../src/operations-report-model.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';

const trip=(equipmentName,loadingTime,unloadingTime,tripCount=1)=>({equipmentName,loadingTime,unloadingTime,tripCount});
const book=(id,site,driver,door,trips,extra={})=>({id,book_no:'VLB_S'+id,book_type:'vehicle',data:{bookDate:'2026-12-14',location:site,assetId:id,door,employeeId:id,employeeName:driver,caliberId:'CMPL9000'+id,shiftId:1,shiftName:'Shift I',shiftHours:8,timeMode:'with',trips,...extra}});
const records=normalise([
 // Driver 1: trips of 8, 17, 25 and 40 minutes; gaps of 7, 10 and 31 minutes.
 book(1,'Site A','SAMPLE DRIVER 01','V9001',[trip('EX1','06:00','06:08'),trip('EX1','06:15','06:32'),trip('EX2','06:42','07:07'),trip('EX2','07:38','08:18')]),
 // Driver 2: one trip across midnight, one row without an unloading time, one row after it.
 book(2,'Site A','SAMPLE DRIVER 02','V9002',[trip('EX1','23:55','00:07'),trip('EX1','00:12',''),trip('EX1','00:40','00:46')]),
 // Driver 3 at another site: saved without times.
 book(3,'Site B','SAMPLE DRIVER 03','V9003',[trip('EX9','',''),trip('EX9','','')],{timeMode:'without'}),
 // An Equipment Log Book has no trips and is ignored.
 {id:4,book_no:'ELB4',book_type:'equipment',data:{bookDate:'2026-12-14',location:'Site A',assetId:4,door:'TPC901',employeeName:'SAMPLE DRIVER 04',trips:[]}}
]);
const entries=tripEntries(records);

test('minutes run forward through midnight and the bands follow the owner\'s limits',()=>{
 assert.equal(minutesBetween('23:55','00:07'),12);assert.equal(minutesBetween('06:00:30','06:10:00'),9.5);assert.equal(minutesBetween('06:00',''),null);assert.equal(minutesBetween('25:00','06:00'),null);
 assert.deepEqual([15,15.5,20,20.5,30,30.5].map(bandOf),['ok','b1','b1','b2','b2','b3']);
 assert.equal(bandOf(null),null);assert.equal(bandOf(721),null,'longer than a shift is a wrong time, not a delay');
 assert.deepEqual(BANDS.map(b=>b.label),['15 to 20 min','20 to 30 min','30+ min']);
});

test('one entry per trip row of vehicle log books only',()=>{
 assert.equal(entries.length,9);assert.ok(entries.every(e=>e.book.startsWith('VLB_S')));
 assert.deepEqual(entries.slice(0,4).map(e=>e['load-unload'].minutes),[8,17,25,40]);
 assert.deepEqual(entries.slice(0,4).map(e=>e['unload-load'].minutes),[null,7,10,31]);
 assert.equal(entries[0]['unload-load'].counted,false,'the first trip of a card has no gap');
});

test('loading to unloading: counts per driver add up to the site line',()=>{
 const sites=summarise(entries,'load-unload','site'),a=sites.rows.find(r=>r.site==='Site A');
 assert.deepEqual([a.timed,a.ok,a.b1,a.b2,a.b3,a.over,a.notJudged,a.longest,a.driversLate],[6,3,1,1,1,3,1,40,1]);
 assert.equal(a.percent,50);
 const b=sites.rows.find(r=>r.site==='Site B');assert.deepEqual([b.timed,b.over,b.notJudged,b.percent,b.longest],[0,0,2,null,null]);
 assert.equal(sites.total.timed+sites.total.notJudged,9,'timed + not judged = all trip rows');
 const drivers=summarise(entries.filter(e=>e.site==='Site A'),'load-unload','driver');
 assert.deepEqual(drivers.rows.map(r=>[r.driver,r.over]),[['SAMPLE DRIVER 01',3],['SAMPLE DRIVER 02',0]],'worst first');
 for(const key of ['timed','ok','b1','b2','b3','over','notJudged'])assert.equal(drivers.rows.reduce((s,r)=>s+r[key],0),a[key],key);
});

test('unloading to next loading: first rows are left out and a missing time is not a delay',()=>{
 const drivers=summarise(entries.filter(e=>e.site==='Site A'),'unload-load','driver'),[one,two]=drivers.rows;
 assert.deepEqual([one.timed,one.ok,one.b1,one.b2,one.b3,one.notJudged],[3,2,0,0,1,0]);
 // Driver 2: 00:07 to 00:12 is 5 minutes; the next gap has no unloading time above it.
 assert.deepEqual([two.timed,two.ok,two.over,two.notJudged],[1,1,0,1]);
 const machines=summarise(entries.filter(e=>e.site==='Site A'),'unload-load','machine');
 assert.deepEqual(machines.rows.map(r=>[r.machine,r.over,r.vehicleCount]),[['EX2',1,1],['EX1',0,2]]);
});

test('delayed list is newest first, keeps one band when asked, and explains rows that are not judged',()=>{
 const one=entries.filter(e=>e.driver==='SAMPLE DRIVER 01');
 assert.deepEqual(delayedEntries(one,'load-unload').map(e=>e['load-unload'].minutes),[40,25,17]);
 assert.deepEqual(delayedEntries(one,'load-unload','b2').map(e=>e.sr),[3]);
 assert.deepEqual(delayedEntries(one,'unload-load').map(e=>[e.previousUnloadingTime,e.loadingTime,e['unload-load'].minutes]),[['07:07','07:38',31]]);
 assert.match(entryRemark(entries[0]),/First trip of the card/);assert.match(entryRemark(entries[5]),/not written/);assert.equal(entryRemark(entries[1]),'');
});

test('one site written in several spellings on the cards is counted as one site',()=>{
 const one=[trip('EX1','06:00','06:18')];
 const mixed=tripEntries(normalise([book(11,'majri ob','SAMPLE DRIVER 11','V9011',one),book(12,'majri ob','SAMPLE DRIVER 12','V9012',one),book(13,'Majri OB','SAMPLE DRIVER 13','V9013',one),
  book(14,'Dudhicua East OB','SAMPLE DRIVER 14','V9014',one),book(15,'Dudhichua East OB','SAMPLE DRIVER 15','V9015',one),book(16,'Dudhichua East OB','SAMPLE DRIVER 16','V9016',one),book(17,'sasti ob','SAMPLE DRIVER 17','V9017',one)]));
 const sites=summarise(mixed,'load-unload','site');
 assert.deepEqual(sites.rows.map(r=>[r.site,r.timed,r.driversLate]),[['Dudhichua East OC',3,3],['Majri OC',3,3],['Sasti OC',1,1]]);
});

test('a site opens date by date and shift by shift, and a driver line carries his delays from both views',()=>{
 const day=(id,date,shiftName,driver,trips)=>book(id,'Site A',driver,'V90'+id,trips,{bookDate:date,shiftName,caliberId:'CMPL9'+driver.slice(-2)});
 const set=tripEntries(normalise([
  day(21,'2026-12-14','Shift 1','SAMPLE DRIVER 21',[trip('EX1','06:00','06:18'),trip('EX1','06:40','07:05'),trip('EX1','07:10','07:50')]),
  day(22,'2026-12-14','Shift 2','SAMPLE DRIVER 21',[trip('EX1','14:00','14:08')]),
  day(23,'2026-12-15','Shift 1','SAMPLE DRIVER 23',[trip('EX1','06:00','06:10'),trip('EX1','06:15','06:22')])]));
 const shifts=summarise(set,'load-unload','shift');
 assert.deepEqual(shifts.rows.map(r=>[r.date,r.shift,r.timed,r.b1,r.b2,r.b3,r.driversLate]),[['2026-12-15','Shift 1',2,0,0,0,0],['2026-12-14','Shift 1',3,1,1,1,1],['2026-12-14','Shift 2',1,0,0,0,0]],'newest date first, then shift');
 assert.equal(shifts.total.over,3);
 const key=shifts.rows[1].key,drivers=summarise(set.filter(e=>JSON.stringify([e.date,e.shift])===key),'load-unload','driver');
 // One line for the driver: a trip in each band, and his one long gap (06:18 to 06:40) from the other view.
 assert.deepEqual(drivers.rows.map(r=>[r.driver,r.b1,r.b2,r.b3,r.over,r.otherOver]),[['SAMPLE DRIVER 21',1,1,1,3,1]]);
 assert.equal(summarise(set,'unload-load','driver').rows.find(r=>r.driver==='SAMPLE DRIVER 21').otherOver,3);
});

test('the shared screen shows the delay views on the Trip Timing tab only',()=>{
 const screen=fs.readFileSync(new URL('../src/operations-reports.jsx',import.meta.url),'utf8');
 assert.ok(screen.includes("id==='timing'?<TripTimingReport records={selected} assets={data.assets} pulseBreakdowns={data.pulseBreakdowns??null} approvedRules={data.tripExceptions||NO_TRIP_EXCEPTIONS} canAskException={canAskTripException(session,misView())} loading={filters.loading}"));
 // Owner, 6 Dec 2026 ("Do this way"): the browser works Trip Timing's steps out again, so every press is instant.
 // The same evening Loading (Chart) followed: no report is asked from the server step by step.
 assert.ok(screen.includes("const SERVED_STEPS=new Set();"),'Trip Timing is not asked from the server step by step');
 const view=fs.readFileSync(new URL('../src/trip-timing-report.jsx',import.meta.url),'utf8');
 for(const text of ['All trip rows','Step 1 · ','Step 2 · ','Step 3 · ',' · by equipment category','Step 4 · ','Step 5 · ','Step 6 · Trip card ',' · date by shift · ','<DateShiftGrid grid={shiftGrid}'])assert.ok(view.includes(text),text);
 // Owner, 16 Nov 2026: the equipment category sits between the date by shift table and the drivers.
 assert.ok(view.indexOf(' · by equipment category')<view.indexOf("'Step 4 · '+m.label+' · '+where+' · '+GROUPS[group]"),'equipment category comes before the drivers');
});

test('equipment category: the vehicle\'s group in the Equipment master, by saved vehicle or by door at the site',()=>{
 const assets=[{id:'51',door:'V9051',site:'Site A',kind:'vehicle',group:'TIPPER'},{id:'52',door:'V9052',site:'Site A',kind:'vehicle',group:'water tanker'},
  // The same door at another site, and a loading machine with the door of a vehicle: neither is the vehicle of a card at Site A.
  {id:'53',door:'V9053',site:'Site B',kind:'vehicle',group:'SERVICE VAN'},{id:'54',door:'V9054',site:'Site A',kind:'equipment',group:'EXCAVATOR'}];
 const one=[trip('EX1','06:00','06:30')];
 const set=tripEntries(normalise([book(51,'Site A','SAMPLE DRIVER 51','V9051',one),book(55,'Site A','SAMPLE DRIVER 55','V-9052',one,{assetId:''}),
  book(56,'Site A','SAMPLE DRIVER 56','V9053',one,{assetId:''}),book(57,'Site A','SAMPLE DRIVER 57','V9054',one,{assetId:''})]),{assets});
 assert.deepEqual(set.map(e=>e.category),['Tipper','Water Tanker','Group missing in master','Group missing in master']);
 const categories=summarise(set,'load-unload','category');
 assert.deepEqual(categories.rows.map(r=>[r.category,r.timed,r.over,r.vehicleCount]),[['Group missing in master',2,2,2],['Tipper',1,1,1],['Water Tanker',1,1,1]]);
 assert.equal(categories.total.category,'ALL CATEGORIES');assert.equal(categories.total.timed,4);
 assert.ok(tripEntries(records).every(e=>e.category==='Group missing in master'),'without the master every trip is still counted');
});

// Exception time: the owner's example. Shift 05:00 to 13:00, blasting from 06:00 to 07:00.
const blast=(id,site,shiftName,driver,trips)=>book(id,site,driver,'V91'+id,trips,{shiftName,caliberId:'CMPL91'+id});
const blastEntries=tripEntries(normalise([
 // 05:50 to 06:45 is 55 min as written, 45 inside the blast: counts 10. 06:50 to 07:30 is 40, 10 inside: counts 30.
 // 08:00 to 08:40 is outside the blast and stays 40. 09:00 to 09:10 was never a delay.
 blast(31,'Site A','Shift A','SAMPLE DRIVER 31',[trip('EX1','05:50','06:45'),trip('EX1','06:50','07:30'),trip('EX1','08:00','08:40'),trip('EX1','09:00','09:10')]),
 // A short trip wholly inside the blast was never a delay, so no exception is given to it.
 blast(32,'Site A','Shift A','SAMPLE DRIVER 32',[trip('EX1','06:10','06:20')]),
 // The same clock times in another shift and at another site. A 12-hour Day card with no saved start keeps its
 // times as written (an 8-hour Shift B card would read 05:50 as 17:50 on its own clock).
 blast(33,'Site A','Shift Day','SAMPLE DRIVER 33',[trip('EX1','05:50','06:45')]),
 blast(34,'Site B','Shift A','SAMPLE DRIVER 34',[trip('EX1','05:50','06:45')])]));
const loadMinutes=list=>list.map(e=>[e['load-unload'].minutes,e['load-unload'].band]);

// Approved exception time (4 Dec 2026): a rule is {kind, site (canonical), shift 'I'|'II'|'III', date or since/until, from, to, reason, approverName}.
const SITE_A=canonicalSiteName('Site A'),SITE_B=canonicalSiteName('Site B');
const stop=(extra={})=>({kind:'stop',site:SITE_A,siteLabel:'Site A',shift:'I',date:'2026-12-14',from:'06:00',to:'07:00',reason:'Blasting',note:'',approverName:'Dhruv',...extra});
const breakfast=(extra={})=>({kind:'breakfast',site:SITE_A,siteLabel:'Site A',shift:'I',since:'2026-12-14',until:'',from:'06:00',to:'07:00',reason:'Breakfast',note:'',approverName:'Dhruv',...extra});
const given=rules=>withExceptionTime(blastEntries,rules).filter(e=>e['load-unload'].excepted>0).map(e=>e.driver+' '+e.sr);

test('approved stop: minutes inside are not counted, only at its site, date and shift',()=>{
 const shiftB=tripEntries(normalise([blast(35,'Site A','Shift B','SAMPLE DRIVER 35',[trip('EX1','05:50','06:45')])]));
 const all=[...blastEntries,...shiftB],viewed=withExceptionTime(all,[stop()]);
 assert.deepEqual(blastEntries.map(e=>e.shiftCode),['I','I','I','I','I','Day','I'],'the card shift code is carried to every entry');
 assert.deepEqual(loadMinutes(viewed.slice(0,5)),[[10,'ok'],[30,'b2'],[40,'b3'],[10,'ok'],[0,'ok']]);
 assert.deepEqual(viewed.slice(0,5).map(e=>[e['load-unload'].rawMinutes,e['load-unload'].rawBand,e['load-unload'].excepted]),[[55,'b3',45],[40,'b3',10],[40,'b3',0],[10,'ok',0],[10,'ok',10]]);
 // The gap 06:45 to 06:50 lies inside the stop as well; 07:30 to 08:00 does not.
 assert.deepEqual(viewed.slice(1,3).map(e=>[e['unload-load'].minutes,e['unload-load'].band]),[[0,'ok'],[30,'b2']]);
 assert.equal(viewed[6],all[6],'Site B is untouched');assert.equal(viewed[7],all[7],'Shift B is untouched');assert.equal(viewed[2],all[2],'a trip no stop touches is the same entry');
 assert.deepEqual(loadMinutes(blastEntries.slice(0,2)),[[55,'b3'],[40,'b3']],'the standard entries are left as they are');
 assert.deepEqual(viewed[0]['load-unload'].stops,[{reason:'Blasting',note:'',from:'06:00',to:'07:00',approverName:'Dhruv',kind:'stop',minutes:45}]);
 assert.match(entryRemark(viewed[0]),/Blasting 06:00–07:00 \(approved by Dhruv\): 45 of 55 min not counted \(loading to unloading\)/);
 assert.match(entryRemark(viewed[1]),/Blasting 06:00–07:00 \(approved by Dhruv\): 10 of 40 min not counted \(loading to unloading\) · .*Blasting 06:00–07:00 \(approved by Dhruv\): 5 of 5 min not counted \(gap before this loading\)/);
 assert.equal(entryRemark(blastEntries[1]),'');
 assert.deepEqual(given([stop({site:SITE_B})]),['SAMPLE DRIVER 34 1'],'another site');
 assert.deepEqual(given([stop({date:'2026-12-15'})]),[],'another date');
 assert.deepEqual(given([stop({shift:'II'})]),['SAMPLE DRIVER 33 1'],'only the Day card takes the rule of a shift that is not its own');
 const personal=summarise(viewed.slice(0,7),'load-unload','site').total;
 assert.deepEqual([personal.timed,personal.over,personal.given],[7,3,3],'same trips timed; three moved to a lower band; Site B (not excepted) still counts its 30+ trip');
 assert.deepEqual(delayedEntries(viewed,'load-unload','given').map(e=>[e.driver,e.sr]),[['SAMPLE DRIVER 33',1],['SAMPLE DRIVER 31',2],['SAMPLE DRIVER 31',1]]);
});

test('breakfast applies from its from date until the next version',()=>{
 assert.deepEqual(given([breakfast()]),['SAMPLE DRIVER 31 1','SAMPLE DRIVER 31 2','SAMPLE DRIVER 32 1','SAMPLE DRIVER 33 1'],'since the card date');
 assert.equal(given([breakfast({since:'2026-12-01'})]).length,4,'a later card is inside an older version');
 assert.deepEqual(given([breakfast({since:'2026-12-15'})]),[],'not before its from date');
 assert.deepEqual(given([breakfast({until:'2026-12-14'})]),[],'the next version takes over on its own from date');
 assert.equal(given([breakfast({until:'2026-12-15'})]).length,4,'still in force the day before the next version');
 assert.match(entryRemark(withExceptionTime(blastEntries,[breakfast()])[0]),/Breakfast 06:00–07:00 \(fixed\): 45 of 55 min not counted \(loading to unloading\)/);
});

test('shift C after midnight belongs to the date the shift started',()=>{
 const cards=tripEntries(normalise([
  book(61,'Site A','SAMPLE DRIVER 61','V9161',[trip('EX1','00:50','01:20')],{shiftName:'Shift C',bookDate:'2026-12-03',caliberId:'CMPL9161'}),
  // The same Shift C trip on the next date, on the same clock: only its date keeps the rule of 3 Dec from taking minutes.
  book(62,'Site A','SAMPLE DRIVER 62','V9162',[trip('EX1','00:50','01:20')],{shiftName:'Shift C',bookDate:'2026-12-04',caliberId:'CMPL9162'})]));
 assert.deepEqual(cards.map(e=>e.shiftCode),['III','III']);
 const viewed=withExceptionTime(cards,[stop({shift:'III',date:'2026-12-03',from:'01:00',to:'01:30'})]);
 assert.deepEqual([viewed[0]['load-unload'].rawMinutes,viewed[0]['load-unload'].excepted,viewed[0]['load-unload'].minutes],[30,20,10]);
 assert.equal(viewed[1],cards[1],'the 4 Dec Shift C trip loses nothing');
 assert.equal(viewed[1]['load-unload'].excepted,0);
 // Proof the zero means something: a rule for the 4 Dec card's own date and shift does take 20 from it.
 assert.equal(withExceptionTime(cards,[stop({shift:'III',date:'2026-12-04',from:'01:00',to:'01:30'})])[1]['load-unload'].excepted,20);
});

test('overlapping stops count once, and a Day or Night card takes every shift\'s stops of its date',()=>{
 const twice=tripEntries(normalise([blast(42,'Site A','Shift A','SAMPLE DRIVER 42',[trip('EX1','06:10','07:20'),trip('EX1','07:25','08:05')])]));
 // 06:10 to 07:20 under 06:00 to 07:00 and 06:30 to 07:30: the half hour the two share is taken out once.
 const both=withExceptionTime(twice,[stop(),stop({from:'06:30',to:'07:30'})]);
 assert.deepEqual(both.map(e=>[e['load-unload'].excepted,e['load-unload'].minutes]),[[70,0],[5,35]]);
 assert.deepEqual(both[0]['load-unload'].stops.map(s=>[s.from,s.minutes]),[['06:00',50],['06:30',20]],'minutes are shared out so they add up to what was taken');
 const day=tripEntries(normalise([blast(43,'Site A','Shift Day','SAMPLE DRIVER 43',[trip('EX1','12:50','13:40')]),
  blast(44,'Site A','Shift Night','SAMPLE DRIVER 44',[trip('EX1','12:50','13:40')]),
  book(45,'Site A','SAMPLE DRIVER 45','V9145',[trip('EX1','12:50','13:40')],{shiftName:'Shift Day',bookDate:'2026-12-15',caliberId:'CMPL9145'}),
  book(46,'Site B','SAMPLE DRIVER 46','V9146',[trip('EX1','12:50','13:40')],{shiftName:'Shift Day',caliberId:'CMPL9146'})]));
 assert.deepEqual(day.map(e=>e.shiftCode),['Day','Night','Day','Day']);
 const viewed=withExceptionTime(day,[stop({shift:'II',from:'13:00',to:'13:30'})]);
 assert.deepEqual(viewed.slice(0,2).map(e=>[e['load-unload'].excepted,e['load-unload'].minutes]),[[30,20],[30,20]]);
 assert.equal(viewed[2],day[2],'a Day card of another date');assert.equal(viewed[3],day[3],'a Day card of another site');
});

test('a time longer than a shift stays not judged, and rules with bad times or no site, date or shift change nothing',()=>{
 const night=tripEntries(normalise([blast(41,'Site A','Shift C','SAMPLE DRIVER 41',[trip('EX1','23:50','00:40'),trip('EX1','00:45','01:00'),trip('EX1','05:00','04:30')])]));
 const c=extra=>stop({shift:'III',...extra});
 for(const period of [{from:'23:30',to:'00:30'},{from:'23:50',to:'00:30'}])assert.deepEqual(loadMinutes(withExceptionTime(night,[c(period)])).slice(0,2),[[10,'ok'],[15,'ok']],period.from);
 assert.deepEqual(loadMinutes(withExceptionTime(night,[c({from:'00:00',to:'01:00'})])).slice(0,2),[[10,'ok'],[0,'ok']]);
 const long=withExceptionTime(night,[c({from:'05:00',to:'13:00'})])[2]['load-unload'];
 assert.deepEqual([long.band,long.minutes,long.excepted],[null,1410,0],'a time longer than a shift is a wrong clock time and stays not judged');
 for(const bad of [c({from:'bad'}),c({to:''}),c({from:'06:00',to:'06:00'}),{from:'23:30',to:'00:30'},c({site:''}),c({shift:''}),stop({shift:'III',date:'',since:''}),null,'x'])assert.equal(withExceptionTime(night,[bad]),night,JSON.stringify(bad));
});

test('standard entries are untouched: no rules give back the same array',()=>{
 assert.equal(withExceptionTime(blastEntries,[]),blastEntries);
 assert.equal(withExceptionTime(blastEntries,undefined),blastEntries);
});

test('the personal exception box is gone from the shared report: no browser periods, no storage, one label',()=>{
 for(const name of ['exceptionPeriodProblem','cleanExceptionRules','addExceptionRule','exceptionRulesFor','exceptionSiteKey','exceptionStorageKey','readExceptionView','storeExceptionView','EXCEPTION_MAX_MINUTES','EXCEPTION_MAX_RULES'])
  assert.equal(name in report,false,name+' was a PR 210 browser helper');
 assert.equal(EXCEPTION_LABEL,'Approved exception');
});

test('the panel lists the approved stops that touch the open step, by site, then by date and shift',()=>{
 const B=canonicalSiteName('Majri'),dec3=JSON.stringify(['2026-12-03','Shift B']);
 const blasting=stop({site:B,siteLabel:'Majri',shift:'II',date:'2026-12-03',from:'13:10',to:'13:40',approvedAt:'2026-12-03T07:30:00.000Z'});
 const morning=breakfast({site:B,siteLabel:'Majri',shift:'I',since:'2026-12-01',from:'09:00',to:'09:30',approverName:'Mohit'});
 const other=stop({site:SITE_A,siteLabel:'Site A',shift:'II',date:'2026-12-03'});
 const rules=[blasting,morning,other];
 assert.deepEqual(exceptionsTouching(rules,{}),rules,'nothing open: every approved stop');
 assert.deepEqual(exceptionsTouching(rules,{site:'Majri'}),[blasting,morning],'one site');
 assert.deepEqual(exceptionsTouching(rules,{site:'Majri',slot:{key:'*',label:'All dates and shifts'}}),[blasting,morning],'All dates and shifts is the whole site');
 assert.deepEqual(exceptionsTouching(rules,{site:'Majri',slot:{key:dec3,label:'03-12-26 · Shift B'}}),[blasting],'Shift B of 3 Dec: not the Shift A breakfast');
 assert.deepEqual(exceptionsTouching(rules,{site:'Majri',slot:{key:JSON.stringify(['2026-12-03','Shift A']),label:'x'}}),[morning],'the Shift A breakfast runs from 1 Dec');
 assert.deepEqual(exceptionsTouching([{...morning,until:'2026-12-03'}],{site:'Majri',slot:{key:JSON.stringify(['2026-12-03','Shift A']),label:'x'}}),[],'the next version takes over on its own date');
 assert.deepEqual(exceptionsTouching(rules,{site:'Majri',slot:{key:JSON.stringify(['2026-12-02','Shift B']),label:'x'}}),[],'no stop that day');
 assert.deepEqual(exceptionsTouching(null,{site:'Majri'}),[]);
 assert.match(exceptionStopText(blasting),/^Blasting 13:10–13:40 · approved by Dhruv$/);
 assert.match(exceptionStopText(morning),/^Breakfast 09:00–09:30 · approved by Mohit$/);
 assert.equal(exceptionStopWhere(blasting),'Majri · 03-12-26 · Shift B · approved 03-12-26 13:00','IST approval time');
 assert.equal(exceptionStopWhere(morning),'Majri · from 01-12-26 · Shift A');
});

test('the old browser-only exception boxes are forgotten, for every login on the device, and nothing else is touched',()=>{
 const kept=new Map([['caliber:trip-timing-exception:v1:dhruv','{"on":true}'],['caliber:trip-timing-exception:v1:other','{}'],['caliber:table-layout:x','keep'],['plain','keep']]);
 const storage={get length(){return kept.size;},key:i=>[...kept.keys()][i]??null,getItem:k=>kept.has(k)?kept.get(k):null,setItem:(k,v)=>kept.set(k,String(v)),removeItem:k=>kept.delete(k)};
 assert.equal(forgetOldExceptionTimes(storage),2);
 assert.deepEqual([...kept.keys()],['caliber:table-layout:x','plain']);
 assert.equal(forgetOldExceptionTimes(storage),0);
 assert.equal(forgetOldExceptionTimes(null),0);
 assert.equal(forgetOldExceptionTimes({get length(){throw new Error('blocked');}}),0,'a blocked storage is not an error');
});

test('the screen opens with approved exceptions, offers Standard view, and keeps nothing in the browser',()=>{
 const view=fs.readFileSync(new URL('../src/trip-timing-report.jsx',import.meta.url),'utf8');
 for(const text of ['With approved exceptions','Standard view · as written','Ask for an exception time','?page=trip-exception-time','No approved exception time yet for these dates.','In exception time (min)','Counted (min)','Band without exception','{exceptionPanel}'])assert.ok(view.includes(text),text);
 assert.match(view,/useState\('approved'\)/,'it opens with the approved exceptions');
 assert.match(view,/onState\(\{state:/);assert.match(view,/view\}\);\},/,'the view goes to the server with what is open');
 assert.match(view,/withExceptionTime\(withBreakdownTime\(rawEntries,pulseBreakdowns,\{assets\}\),approvedRules\)/,'the tests\' local path takes the approved rules as a prop');
 assert.match(view,/forgetOldExceptionTimes\(localStorage\)/,'the PR 210 key is removed on load');
 for(const gone of ['Add exception time','Personalised view','localStorage.setItem','storeExceptionView','readExceptionView','exceptionStorageKey','addExceptionRule','Remove exception time'])assert.equal(view.includes(gone),false,gone+' must be gone');
 const css=fs.readFileSync(new URL('../src/trip-timing-report.css',import.meta.url),'utf8');
 for(const name of ['.tt-exception','.tt-exception-list','.tt-view','.tt-given'])assert.ok(css.includes(name),name);
 for(const gone of ['.tt-exception-form','.tt-exception-problem'])assert.equal(css.includes(gone),false,gone+' belonged to the personal form');
});

// Owner, 16 Nov 2026: the minutes of each colour are written above it in Step 2, and Step 2 stays in view while it scrolls.
test('Step 2 writes the minutes of each colour above it and keeps every colour in its own place',async()=>{
 const React=(await import('react')).default,{renderToStaticMarkup}=await import('react-dom/server'),{transformWithOxc}=await import('vite');
 const source=fs.readFileSync(new URL('../src/date-shift-grid.jsx',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'');
 const {code}=await transformWithOxc(source,'date-shift-grid.jsx',{jsx:{runtime:'classic'}});
 const {DateShiftGrid,dateShiftGrid}=new Function('React',code+';return {DateShiftGrid,dateShiftGrid};')(React);
 const view=fs.readFileSync(new URL('../src/trip-timing-report.jsx',import.meta.url),'utf8');
 const bandRange=new Function('return '+view.match(/export const bandRange=(b=>[^;]+);/)[1])();
 assert.deepEqual(BANDS.map(bandRange),['15–20 min','20–30 min','30+ min']);
 const boxes=BANDS.map(b=>({key:b.key,label:b.label,range:bandRange(b),className:'tt-band tt-'+b.key}));
 const rows=[{key:'d1-A',date:'2026-11-01',shift:'A',timed:1224,b1:191,b2:36,b3:0},{key:'d2-A',date:'2026-11-02',shift:'A',timed:1208,b1:220,b2:44,b3:7}];
 const grid=dateShiftGrid(rows,{sumKeys:['timed','b1','b2','b3']});
 const html=renderToStaticMarkup(React.createElement(DateShiftGrid,{grid,count:r=>r.timed,countLabel:'Trips timed',boxes,onOpen:()=>{},onOpenAll:()=>{}}));
 const head=html.slice(html.indexOf('<thead'),html.indexOf('</thead>'));
 assert.match(head,/Trips timed<\/small><span class="dsg-box dsg-range tt-band tt-b1"[^>]*>15–20 min<\/span><span[^>]*>20–30 min<\/span><span[^>]*>30\+ min<\/span>/);
 assert.match(html,/class="report-filter-table dsg-table dsg-ranged"/);
 const first=html.slice(html.indexOf('<tbody'),html.indexOf('</tr>',html.indexOf('<tbody')));
 assert.match(first,/>36<small aria-hidden="true">20–30 min<\/small><\/button><span class="dsg-box dsg-box-gap" aria-hidden="true"><\/span>/,'the minutes are inside the box, and with no red on 01-11 an empty place keeps the columns under their minutes');
 const css0=fs.readFileSync(new URL('../src/trip-timing-report.css',import.meta.url),'utf8');
 assert.match(css0,/\.tt-b1\{background:#2f6fd0;[^}]*color:#fff\}/);assert.match(css0,/\.tt-b2\{background:#d46a00;[^}]*color:#fff\}/);assert.match(css0,/\.tt-b3\{background:#c92c2c;[^}]*color:#fff\}/);
 assert.match(first,/title="15 to 20 min"[^>]*>191</,'pointing at a colour also says its minutes');
 const plain=renderToStaticMarkup(React.createElement(DateShiftGrid,{grid,count:r=>r.timed,countLabel:'Trips timed',boxes:boxes.map(({range,...b})=>b),onOpen:()=>{}}));
 assert.ok(!plain.includes('dsg-box-gap')&&plain.includes('Trips timed · colours'),'reports without ranges draw as before');
 assert.match(view,/range:b\.key===EXCEPTION_KEY\?'Exception':bandRange\(b\)/);
 assert.match(view,/<div className="tt-report" ref=\{step2InView\}>/);
 assert.equal(view.split('localStorage').length-1,1,'the only touch of browser storage is the one clean-up');
 const css=fs.readFileSync(new URL('../src/trip-timing-report.css',import.meta.url),'utf8');
 assert.match(css,/\[data-category="operations-timing-shifts"\]>\.reports-section-heading\{position:sticky;top:var\(--tt-stick,0px\)/);
 assert.match(css,/\.dsg\[data-tt-fits\] thead th\{position:sticky;top:calc\(var\(--tt-stick,0px\) \+ var\(--tt-head,0px\)\)/);
});

test('over All sites a driver who worked at two sites is one line per site, with a Site column',async()=>{
 const {groupKey}=await import('../shared/trip-timing-report.mjs');
 const entries=tripEntries(records),first=entries[0];
 const moved=[...entries,...entries.filter(e=>e.driverKey===first.driverKey).map(e=>({...e,site:'Site Z',id:e.id+'-z'}))];
 const together=summarise(moved,'load-unload','driver'),apart=summarise(moved,'load-unload','driver',true);
 assert.equal(apart.rows.length,together.rows.length+1);
 const lines=apart.rows.filter(r=>r.driver===first.driver);
 assert.deepEqual(lines.map(r=>r.site).sort(),[first.site,'Site Z'].sort());
 // Opening a line keeps only that site's trips.
 const zLine=lines.find(r=>r.site==='Site Z');
 assert.ok(moved.filter(e=>groupKey('driver',e,true)===zLine.key).every(e=>e.site==='Site Z'));
 assert.equal(apart.total.timed,together.total.timed);
 const screen=fs.readFileSync(new URL('../src/trip-timing-report.jsx',import.meta.url),'utf8');
 assert.match(screen,/return \[\.\.\.\(manySites&&group!=='site'\?\[column\('site','Site'\)\]:\[\]\),\.\.\.identity\[group\]/);
 assert.match(screen,/column\('shift','Shift'\),\.\.\.\(manySites\?\[column\('site','Site'\)\]:\[\]\),column\('book','Book no\.'\)/);
 // Since 3 Dec 2026 the steps are worked out in shared/trip-timing-steps.mjs.
 assert.match(fs.readFileSync(new URL('../shared/trip-timing-steps.mjs',import.meta.url),'utf8'),/categoryEntries\.filter\(e=>groupKey\(item\.group,e,manySites\)===item\.key\)/);
});

test('a trip whose unloading comes after the next trip\'s loading is a misread time, not a 30+ delay',()=>{
 // Gauri Pauni 20-11-26 Shift C card 157 as first saved: the scan read unloading "10:07" and "10:39" as 16:07 and 16:39,
 // and the Shift C clock made them 04:07 and 04:39, so trips of 20 and 18 minutes showed as 380 and 378 minutes.
 const card=book(51,'Site A','SAMPLE DRIVER 51','V9051',[trip('V151','21:47','04:07'),trip('V20','22:21','04:39'),trip('T145','22:56','23:17'),trip('V151','23:34','23:56')],
  {shiftName:'Shift C',cardShift:'III',masterShiftStart:'21:00:00'});
 const rows=tripEntries(normalise([card]));
 assert.deepEqual(rows.map(e=>[e['load-unload'].minutes,e['load-unload'].band,Boolean(e['load-unload'].outOfOrder)]),
  [[380,null,true],[378,null,true],[21,'b2',false],[22,'b2',false]]);
 assert.match(entryRemark(rows[0]),/Unloading 04:07 is after the next trip's loading 22:21: .*check the card, not judged/);
 const line=summarise(rows,'load-unload','site').total;
 assert.deepEqual([line.timed,line.b3,line.notJudged,line.longest],[2,0,2,22],'counted as not judged, never as 30+');
 assert.equal(delayedEntries(rows,'load-unload','b3').length,0);
 // A long trip with no trip after it, or one that ends before the next loading, is still judged.
 const fine=tripEntries(normalise([book(52,'Site A','SAMPLE DRIVER 52','V9052',[trip('EX1','06:00','06:50'),trip('EX1','06:55','07:10'),trip('EX1','07:20','08:05')])]));
 assert.deepEqual(fine.map(e=>e['load-unload'].band),['b3','ok','b3']);
 // The same loading time on the next row, and an unloading-only row below, do not mark it.
 const edge=tripEntries(normalise([book(53,'Site A','SAMPLE DRIVER 53','V9053',[trip('EX1','06:00','06:40'),trip('EX1','06:40','06:55'),trip('EX1','','07:30')])]));
 assert.deepEqual(edge.map(e=>Boolean(e['load-unload'].outOfOrder)),[false,false,false]);
});

test('a loading time before the trip above unloaded is a misread time, also on the last row of a card',()=>{
 // Jayant 07-11-26 Shift B (12:00 to 21:00), Form A 2464: the paper says trip 11 ran 7:21 to 7:45 pm and trip 12 8:11 to
 // 8:23 pm. The saved loading time of trip 12 was 11:18, inside the hour before the shift, so 11:18 am to 8:23 pm counted
 // as one 545-minute trip. Trip 12 is the last row, so the check against the next row never saw it.
 const jayant={shiftName:'Shift B',cardShift:'II',masterShiftStart:'12:00:00',shiftHours:9};
 const saved=tripEntries(normalise([book(61,'Site A','SAMPLE DRIVER 61','V9061',[trip('EX1','7:21','7:45'),trip('EX1','11:18','08:23')],jayant)]));
 assert.deepEqual(saved.map(e=>[e.loadingTime,e.unloadingTime,e['load-unload'].minutes,e['load-unload'].band,Boolean(e['load-unload'].loadsEarly)]),
  [['19:21','19:45',24,'b2',false],['11:18','20:23',545,null,true]],'trip 11 stays judged, trip 12 is not judged');
 assert.match(entryRemark(saved[1]),/Loading 11:18 is before the trip above unloaded at 19:45: .*check the card, not judged/);
 assert.match(entryRemark(saved[1]),/Gap not judged: this loading is before the trip above unloaded/);
 const line=summarise(saved,'load-unload','site').total;
 assert.deepEqual([line.timed,line.b3,line.notJudged,line.longest],[1,0,1,24],'545 is never counted as a 30+ delay or the longest trip');
 // Corrected to the paper: 12 minutes, within 15, and nothing is marked.
 const corrected=tripEntries(normalise([book(62,'Site A','SAMPLE DRIVER 62','V9062',[trip('EX1','7:21','7:45'),trip('EX1','8:11','8:23')],jayant)]));
 assert.deepEqual(corrected.map(e=>[e['load-unload'].minutes,e['load-unload'].band,Boolean(e['load-unload'].loadsEarly)]),[[24,'b2',false],[12,'ok',false]]);
 assert.deepEqual([corrected[1]['unload-load'].minutes,corrected[1]['unload-load'].band],[26,'b2']);
 // Through 12 at night on Shift C, and a loading at the very minute the trip above unloaded, are in order.
 const night=tripEntries(normalise([book(63,'Site A','SAMPLE DRIVER 63','V9063',[trip('EX1','23:40','23:55'),trip('EX1','23:55','00:10'),trip('EX1','12:20','12:30')],
  {shiftName:'Shift C',cardShift:'III',masterShiftStart:'21:00:00'})]));
 assert.deepEqual(night.map(e=>[e['load-unload'].minutes,e['load-unload'].band,Boolean(e['load-unload'].loadsEarly)]),[[15,'ok',false],[15,'ok',false],[10,'ok',false]]);
 // One wrong time marks one row: when the next-row check already marks the row above, this row stays judged.
 const overlap=tripEntries(normalise([book(64,'Site A','SAMPLE DRIVER 64','V9064',[trip('EX1','14:00','14:20'),trip('EX1','14:15','14:30')],{shiftName:'Shift B',cardShift:'II',masterShiftStart:'13:00:00'})]));
 assert.deepEqual(overlap.map(e=>[Boolean(e['load-unload'].outOfOrder),Boolean(e['load-unload'].loadsEarly),e['load-unload'].band]),[[true,false,null],[false,false,'ok']]);
 // A row above with a time outside the shift says nothing about this row.
 const outside=tripEntries(normalise([book(65,'Site A','SAMPLE DRIVER 65','V9065',[trip('EX1','14:00','11:30'),trip('EX1','14:30','14:40')],{shiftName:'Shift B',cardShift:'II',masterShiftStart:'13:00:00'})]));
 assert.deepEqual(outside.map(e=>[Boolean(e['load-unload'].loadsEarly),e['load-unload'].band]),[[false,null],[false,'ok']]);
});

test('a row with several trips on one line is a span, never one trip in a delay band',()=>{
 // Dudhichua East 07-11-26 Shift C: a manual card wrote 19 trips on one line, 21:21 to 04:49 (448 minutes in all).
 const rows=tripEntries(normalise([book(71,'Site A','SAMPLE DRIVER 71','V9071',[trip('EX1','21:00','21:12'),trip('EX1','21:21','04:49',19),trip('EX1','04:55','05:00')],
  {shiftName:'Shift C',cardShift:'III',masterShiftStart:'21:00:00'})]));
 const span=rows[1]['load-unload'];
 assert.deepEqual([span.minutes,span.band,span.combined],[448,null,19],'shown as 448 minutes in all, not judged');
 assert.match(entryRemark(rows[1]),/19 trips written on one line \(21:21 to 04:49, 448 min in all\): the time of each trip is not known, not judged/);
 const line=summarise(rows,'load-unload','site').total;
 assert.deepEqual([line.timed,line.over,line.b3,line.longest,line.notJudged,line.combined,line.combinedTrips],[2,0,0,12,1,1,19]);
 assert.equal(line.percent,0,'not in the percentage');
 assert.equal(delayedEntries(rows,'load-unload').length,0);
 // The gaps before and after the span are real gaps.
 assert.deepEqual(rows.map(e=>e['unload-load'].minutes),[null,9,6]);assert.deepEqual(rows.slice(1).map(e=>e['unload-load'].band),['ok','ok']);
 assert.equal(summarise(rows,'unload-load','site').total.combined,0);
});

test('a gap is judged on its own two times, not on a wrong unloading time of the same row',()=>{
 // Shift A 05:00 to 13:00: unloading above 06:10, this loading 06:40; this row's unloading "03:30" fits the shift neither way.
 const rows=tripEntries(normalise([book(81,'Site A','SAMPLE DRIVER 81','V9081',[trip('EX1','05:50','06:10'),trip('EX1','06:40','03:30')],{masterShiftStart:'05:00:00'})]));
 assert.deepEqual([rows[1]['load-unload'].band,rows[1]['load-unload'].outside],[null,true]);
 assert.deepEqual([rows[1]['unload-load'].minutes,rows[1]['unload-load'].band],[30,'b2']);
 // A loading time outside the shift still leaves the gap before it not judged.
 const early=tripEntries(normalise([book(82,'Site A','SAMPLE DRIVER 82','V9082',[trip('EX1','05:50','06:10'),trip('EX1','15:40','06:50')],{masterShiftStart:'05:00:00'})]));
 assert.deepEqual([early[1]['unload-load'].band,Boolean(early[1]['unload-load'].outside)],[null,true]);
});

test('a driver is counted once by the number of the Employee ID, whatever the spelling of the name',async()=>{
 const {driverKeyOf}=await import('../shared/trip-timing-report.mjs');
 assert.equal(driverKeyOf('CMPL10001','MEHATA'),driverKeyOf('CMPL10001','MEHTA'));
 assert.equal(driverKeyOf('CMPL10001','MEHTA'),driverKeyOf('10001','MEHTA'));
 assert.equal(driverKeyOf('cmll10001 ','MEHTA'),driverKeyOf('CMPL10001','MEHTA'));
 assert.notEqual(driverKeyOf('CMPL10001','RAM'),driverKeyOf('CMPL10002','RAM'),'two people with one name stay two');
 assert.notEqual(driverKeyOf('CMLL8856','ABC ONE'),driverKeyOf('CMLL8856','ABC TWO'),'a shared dummy ID keeps the name');
 assert.notEqual(driverKeyOf('','RAM'),driverKeyOf('','SHYAM'));
 const card=(id,caliberId,driver,minutes)=>book(id,'Site A',driver,'V9'+id,[trip('EX1','06:00','06:'+minutes)],{caliberId});
 const rows=tripEntries(normalise([card(91,'CMPL10001','MEHATA','30'),card(92,'CMPL10001','MEHTA','40'),card(93,'10001','MEHTA ','10'),card(94,'CMPL10002','MEHTA','50')]));
 assert.equal(rows.length,4,'no trip row is added or dropped');
 const site=summarise(rows,'load-unload','site').total;
 assert.deepEqual([site.driverCount,site.driversLate],[2,2]);
 const drivers=summarise(rows,'load-unload','driver');
 assert.deepEqual(drivers.rows.map(r=>[r.caliberId,r.timed,r.over]),[['CMPL10001',3,2],['CMPL10002',1,1]]);
});

test('two cards that put one driver or one vehicle on two trips at once are a pair, and nothing is dropped',async()=>{
 const {overlapPairs,summariseOverlaps}=await import('../shared/trip-timing-report.mjs');
 const B={shiftName:'Shift B',cardShift:'II',masterShiftStart:'13:00:00',bookDate:'2026-11-01'},C={shiftName:'Shift C',cardShift:'III',masterShiftStart:'21:00:00',bookDate:'2026-11-01'};
 const at=(id,trips,extra)=>book(id,'Gauri Pauni OC',`SAMPLE DRIVER ${id}`,'V649',trips,{assetId:2386,caliberId:'CMPL20780',...extra});
 // Gauri Pauni 01-11-26: the same driver and vehicle, the same trip 21:36 to 21:58, on a Shift B card and a Shift C card.
 const rows=tripEntries(normalise([at(101,[trip('EX1','8:50','9:10'),trip('EX1','21:36','21:58')],B),at(102,[trip('EX1','21:36','21:58'),trip('EX1','22:10','22:30')],C)]));
 const pairs=overlapPairs(rows);
 assert.equal(pairs.length,1,'matched by driver and by vehicle, still one pair');
 assert.deepEqual([pairs[0].minutes,pairs[0].match,pairs[0].first.id,pairs[0].second.id,pairs[0].shift],[22,'both','101-1','102-0','Shift B']);
 assert.deepEqual(rows.map(e=>e['load-unload'].band),['b1','b2','b2','b1'],'both trips stay judged');
 assert.match(entryRemark(rows[1]),/Overlaps 22 min with VLB_S102 trip 1 \(01-11-26 · Shift C, 21:36 to 21:58\), same driver and vehicle: check both papers/);
 assert.equal(summarise(rows,'load-unload','site').total.overlapping,2);
 const site=summariseOverlaps(pairs,'site').total;
 assert.deepEqual([site.pairs,site.rows,site.both,site.driver,site.vehicle,site.longest],[1,2,1,0,0,22]);
 // Shift C after 12 at night is the next day. 23:55 to 00:10 is a 15-minute trip. The 02-11 Shift C trip at 00:20 to 00:40
 // (3 Nov) does not meet the 01-11 Shift C trip at 00:30 to 00:50 (2 Nov) only because the clock reads alike, while the
 // 01-11 Shift C trip at 04:50 to 05:05 (2 Nov) does meet the 02-11 Shift A trip at 04:55 to 05:10.
 const A2={shiftName:'Shift A',cardShift:'I',masterShiftStart:'05:00:00',bookDate:'2026-11-02'};
 const night=tripEntries(normalise([
  book(111,'Site N','SAMPLE DRIVER 111','V700',[trip('EX1','23:55','00:10'),trip('EX1','12:20','12:40')],{assetId:700,caliberId:'CMPL40001',...C,bookDate:'2026-11-02'}),
  book(113,'Site N','SAMPLE DRIVER 113','V700',[trip('EX1','00:30','00:50'),trip('EX1','04:50','05:05')],{assetId:700,caliberId:'CMPL40003',...C}),
  book(112,'Site N','SAMPLE DRIVER 112','V700',[trip('EX1','04:55','05:10')],{assetId:700,caliberId:'CMPL40002',...A2})]));
 assert.deepEqual(night.map(e=>[e['load-unload'].minutes,e['load-unload'].band]),[[15,'ok'],[20,'b1'],[20,'b1'],[15,'ok'],[15,'ok']]);
 assert.deepEqual(overlapPairs(night).map(p=>[p.first.id,p.second.id,p.minutes,p.match,p.date]),[['113-1','112-0',10,'vehicle','2026-11-01']],'across two dates, by the clock of each card');
 // A trip ending at the minute the other starts is not an overlap; one minute more is.
 const touch=(start)=>tripEntries(normalise([book(121,'Site T','SAMPLE DRIVER 121','V701',[trip('EX1','14:00','14:20')],{assetId:701,caliberId:'CMPL40011',...B}),
  book(122,'Site T','SAMPLE DRIVER 122','V701',[trip('EX1',start,'14:35')],{assetId:701,caliberId:'CMPL40012',...B})]));
 assert.equal(overlapPairs(touch('14:20')).length,0);
 assert.deepEqual(overlapPairs(touch('14:19')).map(p=>[p.minutes,p.match]),[[1,'vehicle']]);
 // The same driver on two vehicles at once; a dummy ID or no ID is never matched by driver.
 const driver=(caliberId)=>tripEntries(normalise([book(131,'Site D',"SAMPLE DRIVER",'V702',[trip('EX1','14:00','14:20')],{assetId:702,caliberId,...B}),
  book(132,'Site D','SAMPLE DRIVER','V703',[trip('EX1','14:10','14:25')],{assetId:703,caliberId,...B})]));
 assert.deepEqual(overlapPairs(driver('CMPL50001')).map(p=>[p.minutes,p.match]),[[10,'driver']]);
 assert.equal(overlapPairs(driver('CMLL8856')).length,0,'shared dummy ID');assert.equal(overlapPairs(driver('')).length,0,'no ID');
 // A trip not judged (misread time) takes no part: the Jayant 545-minute trip would cover the other card's correct trips.
 const misread=tripEntries(normalise([book(141,'Site J','SAMPLE DRIVER 141','V704',[trip('EX1','7:21','7:45'),trip('EX1','11:18','08:23')],{assetId:704,caliberId:'CMPL60001',shiftName:'Shift B',cardShift:'II',masterShiftStart:'12:00:00',shiftHours:9}),
  book(142,'Site J','SAMPLE DRIVER 142','V704',[trip('EX1','14:00','14:15')],{assetId:704,caliberId:'CMPL60002',shiftName:'Shift B',cardShift:'II',masterShiftStart:'12:00:00',shiftHours:9})]));
 assert.equal(overlapPairs(misread).length,0);
 // Filtered to one card, the pair has no partner and is not listed.
 assert.equal(overlapPairs(rows.filter(e=>e.recordId==='101')).length,0);
});

test('the note of an approved stop reaches the trip remark and the panel line; two stops join with " + " (M4)',()=>{
 const rules=[stop({reason:'Other',note:'pump check',from:'06:00',to:'06:20'}),stop({reason:'Blasting',note:'',from:'06:20',to:'06:40'}),stop({reason:'Strike',note:'gate closed',from:'06:40',to:'06:45'})];
 const viewed=withExceptionTime(blastEntries,rules);
 const remark=entryRemark(viewed[0]);
 assert.match(remark,/Other \(pump check\) 06:00–06:20 \(approved by Dhruv\): \d+ of 55 min not counted \(loading to unloading\) \+ Blasting 06:20–06:40 \(approved by Dhruv\): .* \+ Strike \(gate closed\) 06:40–06:45 \(approved by Dhruv\)/);
 assert.ok(!/Blasting \(/.test(remark),'no empty brackets without a note');
 assert.equal(exceptionStopText(rules[0]),'Other (pump check) 06:00–06:20 · approved by Dhruv');
 assert.equal(exceptionStopText(rules[1]),'Blasting 06:20–06:40 · approved by Dhruv');
 assert.equal(exceptionStopText(rules[2]),'Strike (gate closed) 06:40–06:45 · approved by Dhruv');
 assert.equal(exceptionStopText(breakfast({note:'ignored'})),'Breakfast 06:00–07:00 · approved by Dhruv');
});

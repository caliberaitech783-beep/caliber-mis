// A tipper's own breakdown in Pulse is not a trip gap (29 Dec 2026). The case is V-807 of Dudhichua East OB, 28-12-26
// Shift B, trip card 404: trip 4 unloaded 3:06 PM, breakdown in Pulse 4:01:23 PM to 5:14:31 PM, trip 5 loaded 5:51 PM.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {tripEntries,withBreakdownTime,withExceptionTime,entryRemark,summarise} from '../shared/trip-timing-report.mjs';
import {tipperBreakdowns,breakdownInside,gapBreakdownMinutes} from '../shared/tipper-breakdown.mjs';
import {machineShifts} from '../shared/loading-machine-report.mjs';
import {edgeLines} from '../shared/shift-edge-report.mjs';
import {performers} from '../shared/performance-marks-report.mjs';

const card=(id,door,trips,more={})=>({id,kind:'vehicle',book:'VLB/'+id,bookDate:'2026-12-28',location:'Dudhichua East OB',shiftName:'SHIFT B',cardShift:'II',masterShiftStart:'13:00',shiftHours:8,door,assetId:'',
 employeeName:'Driver '+id,caliberId:'CMLL'+(1000+id),timeMode:'with',tripsTotal:trips.length,trips:trips.map(([l,u])=>({loadingTime:l,unloadingTime:u,tripCount:1,completedTrips:1,equipmentName:'Vpc 132'})),...more});
// Times as the driver wrote them: on a Shift B card "03:06" is read as 15:06.
const V807=card(1,'V-807',[['01:45','01:53'],['02:11','02:21'],['02:36','02:45'],['02:55','03:06'],['05:51','06:00'],['06:14','06:22'],['06:36','06:45']]);
const PULSE=[{site:'Dudhichua East OC',door:'V-807',equipment:'',reg:'',chassis:'',start:'2026-12-28T10:31:23.000Z',end:'2026-12-28T11:44:31.000Z',ref:'REQ-1798453941171',reason:'Wgm work'}];
const gapOf=entries=>entries.find(e=>e.recordId==='1'&&e.loadingTime==='17:51')['unload-load'];

test('V-807: the 165-minute gap holds 73 minutes of breakdown; 92 are judged',()=>{
 const raw=tripEntries([V807]),gap=gapOf(raw);
 assert.equal(gap.minutes,165);assert.equal(gap.band,'b3');
 const out=withBreakdownTime(raw,PULSE),net=gapOf(out);
 assert.equal(net.rawMinutes,165,'the times as written stay');
 assert.equal(net.bd,73.1);assert.equal(net.minutes,91.9);
 assert.deepEqual(net.bdStops,[{ref:'REQ-1798453941171',reason:'Wgm work',from:'16:01',to:'17:14',minutes:73.1}]);
 assert.match(entryRemark(out.find(e=>e.loadingTime==='17:51')),/Breakdown in Pulse REQ-1798453941171 16:01–17:14: 73\.1 of 165 min not counted \(gap before this loading\)/);
 // Every other trip and gap of the card is the same object as before.
 assert.equal(out.filter((e,i)=>e!==raw[i]).length,1);
 assert.equal(gapOf(raw).minutes,165,'the entries handed in are not changed');
});

test('a gap wholly inside a breakdown is no delay, and the summary follows',()=>{
 const long=[{...PULSE[0],start:'2026-12-28T09:40:00.000Z',end:'2026-12-28T12:15:00.000Z'}];
 const out=withBreakdownTime(tripEntries([V807]),long),net=gapOf(out);
 assert.equal(net.minutes,10);assert.equal(net.band,'ok');
 assert.equal(summarise(tripEntries([V807]),'unload-load','door').total.b3,1);
 assert.equal(summarise(out,'unload-load','door').total.b3,0);
});

test('no list, another vehicle and another site change nothing',()=>{
 const raw=tripEntries([V807]);
 assert.equal(withBreakdownTime(raw,null),raw);assert.equal(withBreakdownTime(raw,[]),raw);
 for(const other of [{...PULSE[0],door:'V-808'},{...PULSE[0],site:'Jayant OC'},{...PULSE[0],door:'-'}])
  assert.ok(withBreakdownTime(raw,[other]).every((e,i)=>e===raw[i]),JSON.stringify(other));
 // The saved vehicle is matched by chassis when both sides have one: the same door on another chassis is another vehicle.
 const assets=[{id:'9',door:'V-807',name:'VOLVO',chassis:'YV2XG30G9T8901064',site:'Dudhichua East OB'}],own=tripEntries([{...V807,assetId:'9'}],{assets});
 assert.ok(withBreakdownTime(own,[{...PULSE[0],chassis:'YV2XG30G9T8909999'}],{assets}).every((e,i)=>e===own[i]));
 assert.equal(gapOf(withBreakdownTime(own,[{...PULSE[0],door:'',chassis:'YV2XG30G9T8901064'}],{assets})).bd,73.1);
});

test('a minute in a breakdown and in an approved stop is taken out once',()=>{
 const rules=[{kind:'stop',site:'dudhichua east ob',shift:'II',date:'2026-12-28',from:'15:30',to:'16:30',reason:'Blasting',approverName:'Dhruv'}];
 const both=gapOf(withExceptionTime(withBreakdownTime(tripEntries([V807]),PULSE),rules));
 // Blasting 15:30 to 16:30 is 60 minutes of the gap; 28.6 of them are already breakdown (from 16:01:23).
 assert.equal(both.bd,73.1);assert.equal(both.excepted,31.4);assert.equal(both.minutes,60.5);
 const only=gapOf(withExceptionTime(tripEntries([V807]),rules));
 assert.equal(only.excepted,60);assert.equal(only.minutes,105,'without a breakdown the exception works as before');
});

test('an open breakdown counts up to now, and two requests that overlap count once',()=>{
 const now=Date.parse('2026-12-28T11:00:00.000Z'),find=tipperBreakdowns([{...PULSE[0],end:null},{...PULSE[0],ref:'REQ-2',start:'2026-12-28T10:40:00.000Z',end:'2026-12-28T10:50:00.000Z'}],{now});
 const spans=find({site:'Dudhichua East OB',door:'V-807'});
 assert.equal(spans.length,1);assert.equal(spans[0].ref,'REQ-1798453941171, REQ-2');
 assert.equal(breakdownInside(spans,Date.parse('2026-12-28T10:00:00.000Z'),Date.parse('2026-12-28T12:00:00.000Z')).minutes,28.6);
});

test('on the trip card the gap stays 165 and the breakdown minutes are shown beside it',()=>{
 const own=[{reference:'REQ-1798453941171',start:'2026-12-28T10:31:23.000Z',end:'2026-12-28T11:44:31.000Z'}];
 assert.equal(gapBreakdownMinutes(V807,4,own),73.1);
 assert.equal(gapBreakdownMinutes(V807,3,own),0);assert.equal(gapBreakdownMinutes(V807,0,own),0);
 assert.equal(gapBreakdownMinutes(V807,4,[]),0);assert.equal(gapBreakdownMinutes({...V807,timeMode:'without'},4,own),0);
 const form=readFileSync(new URL('../src/log-book-form.jsx',import.meta.url),'utf8');
 assert.match(form,/gapBreakdownMinutes\(\{\.\.\.form,masterShiftStart:/);assert.match(form,/BD \{display\(gapBd\(index\)\)\} · net /);
});

const FLEET=[V807,
 card(2,'V-801',[['01:40','01:50'],['02:05','02:15'],['02:30','02:40'],['03:00','03:10'],['03:25','03:35'],['03:50','04:00'],['04:15','04:25'],['04:40','04:50'],['05:05','05:15'],['05:30','05:40'],['05:56','06:05']]),
 card(3,'V-802',[['01:50','02:00'],['02:17','02:27'],['02:42','02:52'],['03:12','03:22'],['03:37','03:47'],['04:02','04:12'],['04:27','04:37'],['04:52','05:02'],['05:17','05:27'],['05:42','05:52'],['06:07','06:17']])];
const keptWaiting=entry=>entry.stopList.flatMap(s=>s.delayed.filter(d=>d.door==='V-807'&&d.loadedAt==='17:51').map(d=>s.to.clock));

test('loading charts: a tipper in the workshop is not a tipper the machine kept waiting',()=>{
 const [before]=machineShifts(FLEET,{pulseBreakdowns:[]}),[after]=machineShifts(FLEET,{pulseBreakdowns:PULSE});
 const loading=after.lines.find(l=>l.to.door==='V-807'&&l.to.clock==='17:51').to;
 assert.equal(loading.waited,165);assert.equal(loading.tipperBd,73.1);
 assert.equal(before.lines.find(l=>l.to.door==='V-807'&&l.to.clock==='17:51').to.tipperBd,undefined);
 // The machine's idle stops that ended while V-807 was in breakdown (16:01 to 17:14) no longer name it.
 const was=keptWaiting(before),now=keptWaiting(after);
 for(const clock of ['16:15','16:27','16:40','16:52','17:05'])assert.ok(was.includes(clock)&&!now.includes(clock),clock);
 for(const clock of ['15:37','15:50','17:30','17:42','17:51'])assert.ok(now.includes(clock),clock+' is outside the breakdown and stays');
 // The machine's own figures (its gaps, idle minutes and bands) are the same.
 for(const key of ['loadings','gaps','stops','idleMinutes','longest','ok','b1','b2','b3','b4'])assert.equal(after[key],before[key],key);
});

test('Shift Loss: the machine was short of tippers, not at fault, while the tipper due was in breakdown',()=>{
 const line=pulse=>edgeLines(machineShifts(FLEET,{pulseBreakdowns:pulse}),{records:FLEET})[0];
 const before=line([]),after=line(PULSE);
 assert.equal(Math.round((before.idleDue-after.idleDue)*10)/10,73.1);
 assert.equal(Math.round((after.idleShort-before.idleShort)*10)/10,73.1);
 assert.equal(Math.round((after.idleDue+after.idleShort)*10)/10,Math.round((before.idleDue+before.idleShort)*10)/10,'the minutes of the shift still add up');
 assert.deepEqual(edgeLines(machineShifts(FLEET,{pulseBreakdowns:null}),{records:FLEET})[0].idleDue,before.idleDue,'no Pulse read: as before');
});

test('Performers, the Telegram figures and the long-date route take the breakdown out the same way',()=>{
 const slow=pulse=>performers(FLEET,{pulseBreakdowns:pulse,from:'2026-12-28',to:'2026-12-28'});
 assert.ok(slow(PULSE),'Performers still builds with a tipper breakdown');
 const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
 assert.match(read('shared/performance-marks-report.mjs'),/withExceptionTime\(withBreakdownTime\(tripEntries\(list,\{assets\}\),pulseBreakdowns,\{assets,now\}\),rules\)/);
 assert.match(read('server/rules/shift-report-figures.mjs'),/withExceptionTime\(withBreakdownTime\(tripEntries\(normalise\(rows\),\{assets\}\),breakdowns,\{assets\}\),rules\|\|\[\]\)/);
 assert.match(read('server/services/shift-report-summary.mjs'),/input\.breakdowns=readBreakdowns\?/);
 assert.match(read('server.mjs'),/createShiftReporter\(\{pool,readBreakdowns:\(\)=>logBooks\.readBreakdownRows\('system'\)/);
 assert.match(read('server/routes/timing-steps-api.mjs'),/id==='loading'\|\|id==='timing'&&view==='approved'\?await pulseFor/);
 assert.match(read('server/services/timing-steps-engine.mjs'),/withBreakdownTime\(raw\.entries,pulse\.pulseBreakdowns/);
});

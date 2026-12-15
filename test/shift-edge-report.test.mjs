// Shift Start & End Loss (owner, 15 Dec 2026; dashboard Sr 12): late start, early start and early stop of every loading
// machine against the timing of its shift, and the rankings by operator, machine and shift. Every door, name and site is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import {machineShifts} from '../shared/loading-machine-report.mjs';
import {normalise} from '../src/operations-report-model.mjs';
import {edgeLines,rankEdgeShift,edgeTotals,edgeSites,edgeSlots,edgeRanking,tripIndex,toneOf,EDGE_ALLOWANCE,RETURN_ALLOWANCE} from '../shared/shift-edge-report.mjs';

const hm=m=>{const n=((m%1440)+1440)%1440;return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');};
const at=clock=>Number(clock.slice(0,2))*60+Number(clock.slice(3));
const every=(from,to,step)=>{const out=[];for(let m=at(from);m<=at(to);m+=step)out.push(hm(m));return out;};
const SHIFTS={A:{shiftId:1,shiftName:'Shift I',shiftHours:8,masterShiftStart:'05:00',bookShiftCode:'S1'},C:{shiftId:3,shiftName:'Shift III',shiftHours:8,masterShiftStart:'21:00',bookShiftCode:'S3'},
 early:{shiftId:1,shiftName:'Shift I',shiftHours:8,masterShiftStart:'04:00',bookShiftCode:'S1'}};
// A tipper card: every loading at `machine`, unloaded `haul` minutes later.
const vlb=(id,machine,times,{haul=10,site='Site A',date='2026-12-04',shift='A'}={})=>({id,book_no:'VLB_S'+id,book_type:'vehicle',data:{bookDate:date,location:site,assetId:id,door:'V'+id,employeeName:'SAMPLE DRIVER '+id,caliberId:'CMPL9'+id,timeMode:'with',
 trips:times.map(t=>({equipmentName:machine,loadingTime:t,unloadingTime:hm(at(t)+haul),tripCount:1})),...SHIFTS[shift]}});
const elb=(id,assetId,door,{site='Site A',date='2026-12-04',shift='A',...extra}={})=>({id,book_no:'ELB'+id,book_type:'equipment',data:{bookDate:date,location:site,assetId,door,assetName:'SAMPLE EXCAVATOR',employeeName:'SAMPLE OPERATOR '+door,caliberId:'CMPL7'+assetId,
 openingHmr:100,closingHmr:107,breakdownHours:0,trips:[],...SHIFTS[shift],...extra}});
const assets=[['101','EX1','Site A'],['102','EX2','Site A'],['103','EX3','Site A'],['104','EX4','Site A'],['105','EX5','Site A'],['106','EX6','Site A'],['201','EX7','Site B']].map(([id,door,site])=>({id,door,site,kind:'equipment',group:'Excavator',name:'SAMPLE EXCAVATOR'}));
const raw=[
 // EX1, 05:00 to 13:00: two tippers on a 30-minute round (10 out, 20 back). First loading 05:25, last 12:33.
 vlb(1,'EX1',every('05:25','12:25',30)),vlb(2,'EX1',every('05:33','12:33',30)),elb(11,101,'EX1'),
 // EX2: first loading 04:43, before the shift; three tippers on a 12-minute round (4 out, 8 back), last loading 12:28.
 vlb(3,'EX2',every('04:43','12:19',12),{haul:4}),vlb(4,'EX2',every('04:47','12:23',12),{haul:4}),vlb(5,'EX2',every('04:52','12:28',12),{haul:4}),elb(12,102,'EX2'),
 // EX3: on time at both ends, last loading 12:58.
 vlb(6,'EX3',every('05:02','12:58',14),{haul:5}),elb(13,103,'EX3'),
 // EX4 in breakdown for the whole shift; EX5 loaded, but no loading has a time.
 elb(14,104,'EX4',{openingHmr:0,closingHmr:0,breakdownHours:8,shiftStatus:'breakdown'}),
 {...vlb(7,'EX5',['05:10']),data:{...vlb(7,'EX5',['05:10']).data,timeMode:'without'}},elb(15,105,'EX5'),
 // EX6: last loading 12:15, then in breakdown in Pulse from 12:20 to 12:55.
 vlb(8,'EX6',every('05:03','12:15',12),{haul:4}),elb(16,106,'EX6'),
 // Site B works 04:00 to 12:00: first loading 04:15, last 11:30.
 vlb(9,'EX7',every('04:15','11:30',15),{haul:5,site:'Site B',shift:'early'}),elb(17,201,'EX7',{site:'Site B',shift:'early'}),
 // EX1 again in the night shift of the same date, 21:00 to 05:00: first loading 21:10, last 04:40.
 vlb(10,'EX1',every('21:10','23:55',15).concat(every('00:10','04:40',15)),{haul:5,shift:'C'}),elb(18,101,'EX1',{shift:'C',employeeName:'SAMPLE OPERATOR NIGHT',caliberId:'CMPL7999'}),
];
const records=normalise(raw);
const pulseBreakdowns=[{site:'Site A',door:'EX6',equipment:'EX6',reg:'',chassis:'',ref:'BD-1',reason:'Hose',status:'Restored',start:'2026-12-04T12:20:00+05:30',end:'2026-12-04T12:55:00+05:30'}];
const entries=machineShifts(records,{assets,pulseBreakdowns});
const lines=edgeLines(entries,{records});
const of=(door,shift='Shift I',site='Site A')=>lines.find(l=>l.door===door&&l.shift===shift&&l.site===site);

test('late start and early stop are read against the shift timing of the cards',()=>{
 const ex1=of('EX1');
 assert.deepEqual([ex1.shiftFrom,ex1.shiftTo,ex1.firstLoading,ex1.lastLoading],['05:00','13:00','05:25','12:33']);
 assert.deepEqual([ex1.judged,ex1.earlyStart,ex1.lateStart,ex1.earlyStop,ex1.lost],[true,0,25,27,52]);
 const ex3=of('EX3');
 assert.deepEqual([ex3.lateStart,ex3.earlyStop,ex3.lost],[2,2,4]);
});
test('a 04:00 to 12:00 shift is judged against 04:00 and 12:00, and a night shift through midnight',()=>{
 const ex7=of('EX7','Shift I','Site B');
 assert.deepEqual([ex7.shiftFrom,ex7.shiftTo,ex7.lateStart,ex7.earlyStop,ex7.lost],['04:00','12:00',15,30,45]);
 const night=of('EX1','Shift III');
 assert.deepEqual([night.shiftFrom,night.shiftTo,night.firstLoading,night.lastLoading,night.lateStart,night.earlyStop],['21:00','05:00','21:10','04:40',10,20]);
});
test('an early start is shown and takes nothing off the early stop',()=>{
 const ex2=of('EX2');
 assert.deepEqual([ex2.firstLoading,ex2.earlyStart,ex2.lateStart,ex2.earlyStop,ex2.lost],['04:43',17,0,32,32]);
});
test('breakdown in Pulse is taken out of the early stop',()=>{
 const ex6=of('EX6');
 assert.deepEqual([ex6.lastLoading,ex6.earlyStop,ex6.bdOut],['12:15',10,35]);
});
test('approved exception time is taken out, and a minute in both breakdown and exception is taken out once',()=>{
 const rules=[{kind:'stop',site:'Site A',shift:'I',date:'2026-12-04',from:'05:00',to:'05:20',reason:'Briefing'},{kind:'stop',site:'Site A',shift:'I',date:'2026-12-04',from:'12:50',to:'13:00',reason:'Blasting'}];
 const withRules=edgeLines(entries,{records,rules}),pick=door=>withRules.find(l=>l.door===door&&l.shift==='Shift I'&&l.site==='Site A');
 assert.deepEqual([pick('EX1').lateStart,pick('EX1').earlyStop,pick('EX1').exceptionOut],[5,17,30]);
 // EX6: breakdown 12:20 to 12:55 and the stop 12:50 to 13:00 share 12:50 to 12:55, so 5 minutes of the stop are left;
 // its first loading at 05:03 is inside the briefing (3 minutes).
 assert.deepEqual([pick('EX6').lateStart,pick('EX6').earlyStop,pick('EX6').bdOut,pick('EX6').exceptionOut],[0,5,35,8]);
 // Site B and the night shift have no rule of their own.
 assert.equal(withRules.find(l=>l.door==='EX7').lost,45);
});
test('the early stop is split at the tipper due back first',()=>{
 // EX2: its last loading is 12:28. Tipper V3 was loaded at 12:19, unloaded at 12:23 and is due 8 (usual return) + 5 minutes later, at 12:36.
 const ex2=of('EX2');
 assert.equal(RETURN_ALLOWANCE,5);
 assert.deepEqual([ex2.usualReturn,ex2.dueClock,ex2.dueDoor,ex2.noTipper,ex2.counted,ex2.splitKnown],[8,'12:36','V3',8,24,true]);
 // EX1: its two tippers are on a 30-minute round; neither could be back before 13:00, so the whole early stop is no tipper due.
 const ex1=of('EX1');
 assert.deepEqual([ex1.usualReturn,ex1.noTipper,ex1.counted,ex1.dueClock],[20,27,25,'']);
 for(const l of lines.filter(l=>l.judged))assert.ok(l.noTipper<=l.earlyStop&&round(l.counted+l.noTipper)===l.lost,l.door);
});
const round=n=>Math.round(n*10)/10;
test('a tipper that was loaded again is not the one due back',()=>{
 const index=tripIndex(records);
 assert.deepEqual(index.get('5-0'),{haul:4,later:true});
 assert.deepEqual(index.get('5-'+(every('04:52','12:28',12).length-1)),{haul:4,later:false});
});
test('a machine in BD, one with no timed loading and one with no shift timing are not judged',()=>{
 assert.deepEqual([of('EX4').judged,of('EX4').reason,of('EX4').lost],[false,'Breakdown',null]);
 assert.deepEqual([of('EX5').judged,of('EX5').reason],[false,'No loading with a time']);
 const dayCard={id:90,book_no:'VLB_S90',book_type:'vehicle',data:{bookDate:'2026-12-04',location:'Site C',assetId:90,door:'V90',employeeName:'X',timeMode:'with',shiftName:'Day',shiftHours:12,trips:[{equipmentName:'EX9',loadingTime:'09:00',unloadingTime:'09:10',tripCount:1},{equipmentName:'EX9',loadingTime:'09:30',unloadingTime:'09:40',tripCount:1}]}};
 const [line]=edgeLines(machineShifts(normalise([dayCard]),{assets:[]}),{records:normalise([dayCard])});
 assert.deepEqual([line.judged,line.reason],[false,'Shift timing not known']);
});
test('lost trips are the lost minutes at the rate between the first and last loading',()=>{
 const ex1=of('EX1');
 // 30 trips between 05:25 and 12:33 (428 minutes).
 assert.equal(ex1.trips,30);assert.equal(ex1.tripsPerHour,round(30/(428/60)));assert.equal(ex1.lostTrips,round(52*(30/(428/60))/60));
});
test('the machines of a shift are ranked worst first on the counted minutes; the not judged come last',()=>{
 const shift=rankEdgeShift(lines.filter(l=>l.site==='Site A'&&l.shift==='Shift I'));
 assert.deepEqual(shift.map(l=>[l.rank,l.door,l.counted]),[[1,'EX1',25],[2,'EX2',24],[3,'EX6',of('EX6').counted],[4,'EX3',of('EX3').counted],[null,'EX4',null],[null,'EX5',null]]);
});
test('totals, sites and shifts',()=>{
 const t=edgeTotals(lines.filter(l=>l.site==='Site A'&&l.shift==='Shift I'));
 assert.deepEqual([t.machineShifts,t.judged,t.notJudged,t.lateStart,t.earlyStop,t.lost,t.lateAbove,t.stopAbove,t.onTime],[6,4,2,30,71,101,1,2,2]);
 assert.equal(EDGE_ALLOWANCE,10);assert.deepEqual([0,10,10.1].map(toneOf),['green','orange','red']);
 const sites=edgeSites(lines);
 assert.deepEqual(sites.rows.map(r=>[r.site,r.judged]),[['Site A',5],['Site B',1]]);
 assert.equal(sites.total.lost,round(lines.filter(l=>l.judged).reduce((s,l)=>s+l.lost,0)));
 assert.deepEqual(edgeSlots(lines.filter(l=>l.site==='Site A')).map(r=>[r.date,r.shift,r.judged]),[['2026-12-04','Shift I',4],['2026-12-04','Shift III',1]]);
});
test('rankings over the dates: by operator, by machine and by shift, the worst average on top',()=>{
 const siteA=lines.filter(l=>l.site==='Site A');
 const operators=edgeRanking(siteA,'operator');
 assert.deepEqual(operators.rows.filter(r=>r.rank).map(r=>[r.rank,r.label,r.caliberId,r.judged,r.avgCounted]),
  [[1,'SAMPLE OPERATOR EX1','CMPL7101',1,25],[2,'SAMPLE OPERATOR EX2','CMPL7102',1,24],[3,'SAMPLE OPERATOR NIGHT','CMPL7999',1,10],[4,'SAMPLE OPERATOR EX6','CMPL7106',1,of('EX6').counted],[5,'SAMPLE OPERATOR EX3','CMPL7103',1,of('EX3').counted]]);
 assert.equal(operators.rows.find(r=>r.label==='SAMPLE OPERATOR EX4').rank,null,'an operator with no judged shift has no rank');
 const machines=edgeRanking(siteA,'machine');
 // EX1 worked two shifts: 25 counted minutes by day and 10 by night (its one night tipper could not be back before 05:00).
 const ex1=machines.rows.find(r=>r.label==='EX1');
 assert.deepEqual(machines.rows.filter(r=>r.rank).map(r=>r.label),['EX2','EX1','EX6','EX3']);
 assert.deepEqual([ex1.rank,ex1.judged,ex1.lost,ex1.noTipper,ex1.counted,ex1.avgCounted],[2,2,82,47,35,17.5]);
 assert.deepEqual(ex1.worst,{date:'2026-12-04',shift:'Shift I',door:'EX1',counted:25});
 const shifts=edgeRanking(siteA,'shift');
 assert.deepEqual(shifts.rows.map(r=>[r.rank,r.label,r.judged]),[[1,'Shift I',4],[2,'Shift III',1]]);
});
test('a second operator on the machine shares the shift; a machine shift with no ELB names nobody',()=>{
 const shared=normalise([vlb(1,'EX1',every('05:25','12:25',30)),elb(11,101,'EX1',{operatorSplit:{mode:'shared',secondOperatorId:'55',secondOperatorCaliberId:'CMPL7555',secondOperatorName:'SAMPLE RELIEF'}}),vlb(6,'EX3',every('05:02','12:58',14),{haul:5})]);
 const made=edgeLines(machineShifts(shared,{assets}),{records:shared}),ranking=edgeRanking(made,'operator');
 assert.deepEqual(ranking.rows.map(r=>r.label).sort(),['SAMPLE OPERATOR EX1','SAMPLE RELIEF']);
 assert.equal(ranking.unnamed,1,'EX3 ran with no ELB card');
});

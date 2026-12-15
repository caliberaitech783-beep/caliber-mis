// Shift Loss & Tipper Match (owner, 15 Dec 2026; dashboard Sr 12): where the whole shift of every loading machine went (late
// start, early stop, idle stops split at the tipper due, breakdown, exception), its tipper match, and the rankings by
// operator, machine and shift. Every door, name and site is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import {machineShifts} from '../shared/loading-machine-report.mjs';
import {normalise} from '../src/operations-report-model.mjs';
import {edgeLines,rankEdgeShift,edgeTotals,edgeSites,edgeSlots,edgeRanking,moveSuggestions,matchTone,matchVerdict,fastestQuarter,tripIndex,toneOf,EDGE_ALLOWANCE,RETURN_ALLOWANCE,MIN_MATCH_LOADINGS} from '../shared/shift-edge-report.mjs';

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
test('the machines of a shift are ranked worst first on the minutes not loading; the not judged come last',()=>{
 const shift=rankEdgeShift(lines.filter(l=>l.site==='Site A'&&l.shift==='Shift I'));
 // EX1 and EX3 loaded a tipper only every 8 to 22 minutes, so their whole shift is late start, early stop or idle; EX1 has the more machine-side minutes.
 assert.deepEqual(shift.map(l=>[l.rank,l.door,l.avoidable]),[[1,'EX1',480],[2,'EX3',480],[3,'EX6',445],[4,'EX2',32],[null,'EX4',null],[null,'EX5',null]]);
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
 // Operators are ranked on the machine-side minutes: late start, early stop with a tipper due, idle with a tipper due.
 assert.deepEqual(operators.rows.filter(r=>r.rank).map(r=>[r.rank,r.label,r.caliberId,r.judged,r.avgOperator]),
  [[1,'SAMPLE OPERATOR EX1','CMPL7101',1,25],[2,'SAMPLE OPERATOR EX2','CMPL7102',1,24],[3,'SAMPLE OPERATOR NIGHT','CMPL7999',1,10],[4,'SAMPLE OPERATOR EX6','CMPL7106',1,8],[5,'SAMPLE OPERATOR EX3','CMPL7103',1,2]]);
 assert.equal(operators.rows.find(r=>r.label==='SAMPLE OPERATOR EX4').rank,null,'an operator with no judged shift has no rank');
 const machines=edgeRanking(siteA,'machine');
 // EX1 worked two shifts: 25 counted minutes by day and 10 by night (its one night tipper could not be back before 05:00).
 const ex1=machines.rows.find(r=>r.label==='EX1');
 assert.deepEqual(machines.rows.filter(r=>r.rank).map(r=>[r.label,r.avgAvoidable]),[['EX1',480],['EX3',480],['EX6',445],['EX2',32]]);
 assert.deepEqual([ex1.rank,ex1.judged,ex1.lost,ex1.noTipper,ex1.counted,ex1.avgCounted,ex1.avgOperator],[1,2,82,47,35,17.5,17.5]);
 assert.deepEqual(ex1.worst,{date:'2026-12-04',shift:'Shift I',door:'EX1',avoidable:480});
 const shifts=edgeRanking(siteA,'shift');
 // By night EX1 loaded one tipper every 15 minutes: its whole shift is not loading (480), against 359.3 a machine by day.
 assert.deepEqual(shifts.rows.map(r=>[r.rank,r.label,r.judged,r.avgAvoidable]),[[1,'Shift III',1,480],[2,'Shift I',4,359.3]]);
});
test('a second operator on the machine shares the shift; a machine shift with no ELB names nobody',()=>{
 const shared=normalise([vlb(1,'EX1',every('05:25','12:25',30)),elb(11,101,'EX1',{operatorSplit:{mode:'shared',secondOperatorId:'55',secondOperatorCaliberId:'CMPL7555',secondOperatorName:'SAMPLE RELIEF'}}),vlb(6,'EX3',every('05:02','12:58',14),{haul:5})]);
 const made=edgeLines(machineShifts(shared,{assets}),{records:shared}),ranking=edgeRanking(made,'operator');
 assert.deepEqual(ranking.rows.map(r=>r.label).sort(),['SAMPLE OPERATOR EX1','SAMPLE RELIEF']);
 assert.equal(ranking.unnamed,1,'EX3 ran with no ELB card');
});

// ---- The whole shift and the tipper match ----
// Tippers in turn at one machine, one loading every `step` minutes from `from`; after loading number `after` the machine
// stands `stand` minutes and the tippers wait their turn. Each is unloaded `haul` minutes after its loading.
function turns(machine,ids,{from='05:00',to='12:58',step=4,haul=4,after=Infinity,stand=0,site='Site M',shift='A'}={}){
 const rows=ids.map(()=>[]);
 for(let k=0;;k++){const t=at(from)+k*step+(k>after?stand:0);if(t>at(to))break;rows[k%ids.length].push(hm(t));}
 return ids.map((id,i)=>vlb(id,machine,rows[i],{haul,site,shift}));
}
const siteM=normalise([
 // M1: three tippers on a 12-minute round (4 out, 8 back). After the loading at 08:56 it stands till 09:30.
 ...turns('M1',[21,22,23],{after:59,stand:30}),
 // M2: the same round; after the loading at 06:56 it stands till 07:40, in breakdown in Pulse from 07:00 to 07:35.
 ...turns('M2',[24,25,26],{after:29,stand:40}),
 // Site N: three machines stand together from 09:56 to 10:24.
 ...['N1','N2','N3'].flatMap((m,i)=>turns(m,[31+i*3,32+i*3,33+i*3],{after:74,stand:24,site:'Site N'})),
]);
const bdM=[{site:'Site M',door:'M2',equipment:'M2',reg:'',chassis:'',ref:'BD-2',reason:'Track',status:'Restored',start:'2026-12-04T07:00:00+05:30',end:'2026-12-04T07:35:00+05:30'}];
const linesM=edgeLines(machineShifts(siteM,{assets:[],pulseBreakdowns:bdM}),{records:siteM}),m=door=>linesM.find(l=>l.door===door);
const BUCKETS=['loading','lateStart','earlyStop','idleShort','idleDue','idleUnknown','idleCommon','bd','exception'];

test('every minute of the shift is in exactly one line',()=>{
 for(const l of [...lines,...linesM].filter(l=>l.judged)){
  assert.ok(Math.abs(BUCKETS.reduce((s,k)=>s+l[k],0)-l.shiftMinutes)<0.5,l.site+' '+l.door+' '+l.shift);
  assert.equal(round(l.noTipper+l.stopDue),l.earlyStop,l.door);
  assert.equal(l.segments.reduce((s,g)=>s+g.minutes,0),l.shiftMinutes,'the bar is as long as the shift');
 }
 assert.equal(of('EX4').loading,null,'a machine not judged has no account');
});
test('an idle stop is split at the tipper due first: short of tippers before it, machine-side after it',()=>{
 const m1=m('M1');
 // The tipper loaded at 09:30 had unloaded at 08:52: due 8 (usual return) + 5 minutes later, at 09:05.
 assert.deepEqual([m1.usualReturn,m1.idleStops,m1.idleShort,m1.idleDue,m1.idleUnknown,m1.idleCommon],[8,1,9,25,0,0]);
 const stop=m1.stops.find(s=>s.kind==='Idle stop');
 assert.deepEqual([stop.fromClock,stop.toClock,stop.minutes,stop.short,stop.due,stop.dueClock,stop.dueDoor,stop.door],['08:56','09:30',34,9,25,'09:05','V21','V21']);
 // Its last loading is 12:58 and no tipper could be back before 13:00.
 assert.deepEqual([m1.lateStart,m1.earlyStop,m1.noTipper,m1.stopDue,m1.loading],[0,2,2,0,444]);
 assert.deepEqual([m1.operatorMin,m1.supplyMin,m1.avoidable],[25,11,36]);
 assert.deepEqual(m1.segments.map(g=>[g.kind,g.fromClock,g.toClock]),[['load','05:00','08:56'],['short','08:56','09:05'],['due','09:05','09:30'],['load','09:30','12:58'],['stopno','12:58','13:00']]);
});
test('a gap between loadings of up to 5 minutes is loading; a stop with no tipper time to go by is not put on either side',()=>{
 // EX1: its second tipper was first loaded at 05:33, 8 minutes after the first; nothing says when it reached the machine.
 assert.equal(of('EX1').idleUnknown,8);assert.equal(of('EX2').idleStops,0);assert.equal(of('EX2').loading,448);
});
test('breakdown is taken out of an idle stop, and the tippers that waited through it are not queue',()=>{
 const m2=m('M2');
 // 06:56 to 07:40 is 44 minutes, 35 of them breakdown. The tipper was due at 07:05: 4 idle minutes before it, 5 after.
 assert.deepEqual([m2.bd,m2.idleStops,m2.idleShort,m2.idleDue],[35,1,4,5]);
 assert.deepEqual([m2.queue,m2.bdWait],[12,78]);
 assert.deepEqual(m2.tippers.map(t=>[t.door,t.queue,t.bdWait]),[['V26',8,22],['V25',4,26],['V24',0,30]]);
});
test('tipper queue: the wait above usual return + allowance while the machine went on loading others',()=>{
 // After 09:30 M1 loaded V21, then V22 at 09:34 and V23 at 09:38: they had been due since 09:09 and 09:13, but only the
 // minutes after the machine began to load again are queue.
 assert.deepEqual([m('M1').queue,m('M1').bdWait],[12,0]);
 assert.deepEqual(m('M1').tippers.map(t=>[t.door,t.queue]),[['V23',8],['V22',4],['V21',0]]);
});
test('a stop in which most machines of the shift stood together is a common stop, on neither side',()=>{
 for(const door of ['N1','N2','N3']){const l=linesM.find(x=>x.door===door);assert.deepEqual([l.idleStops,l.idleCommon,l.idleShort,l.idleDue,l.operatorMin],[1,28,0,0,0],door);}
 assert.ok(linesM.find(x=>x.door==='N1').segments.some(g=>g.kind==='common'&&g.fromClock==='09:56'&&g.toClock==='10:24'));
 assert.equal(m('M1').idleCommon,0,'two machines are not most machines');
});
test('match factor = tippers attached × loading interval ÷ tipper cycle',()=>{
 const m1=m('M1');
 assert.deepEqual([m1.tipperCount,m1.attached,m1.interval,m1.haul,m1.cycle,m1.matchFactor,m1.needed,m1.verdict,m1.matchReason],[3,3,4,4,12,0.98,3,'Matched','']);
 assert.deepEqual(m1.tippers.map(t=>[t.here,t.all]),[[38,38],[38,38],[37,37]].sort(),'every timed loading of its three tippers was at M1');
 // EX1 loads two tippers on a 30-minute round; it has no gap of its own up to 5 minutes, so the loading interval of its shift (4) is used.
 const ex1=of('EX1');
 assert.deepEqual([ex1.attached,ex1.interval,ex1.cycle,ex1.matchFactor,ex1.needed,ex1.verdict],[2,4,30,0.26,8,'Too few tippers']);
 assert.deepEqual([0.84,0.85,0.95,1.1,1.11,1.26,null].map(matchTone),['red','orange','green','green','orange','red','none']);
 assert.deepEqual([0.94,1,1.11,null].map(matchVerdict),['Too few tippers','Matched','Too many tippers','']);
});
test('no match factor with fewer than 10 timed loadings, with no loading interval or while the VLB is open',()=>{
 assert.equal(MIN_MATCH_LOADINGS,10);
 const few=normalise([vlb(41,'P1',every('05:00','05:32',4),{site:'Site P'})]),[line]=edgeLines(machineShifts(few,{assets:[]}),{records:few});
 assert.deepEqual([line.judged,line.matchFactor,line.verdict,line.matchReason],[true,null,'','Fewer than 10 timed loadings']);
 assert.deepEqual([of('EX7','Shift I','Site B').matchFactor,of('EX7','Shift I','Site B').matchReason],[null,'Loading interval not known']);
 const [open]=edgeLines(machineShifts(siteM,{assets:[]}).filter(e=>e.door==='M1').map(e=>({...e,stage:'vlb_open'})),{records:siteM});
 assert.deepEqual([open.matchFactor,open.matchReason],[null,'VLB still open']);
});
test('a tipper move is suggested from too many to too few only when it brings both nearer to 1',()=>{
 const line=(door,attached,matchFactor)=>({judged:true,door,attached,interval:3,cycle:27,matchFactor});
 assert.deepEqual(moveSuggestions([line('A',8,0.89),line('B',11,1.22),line('C',9,1)]),[{from:'B',to:'A',fromBefore:1.22,toBefore:0.89,fromAfter:1.11,toAfter:1}]);
 assert.deepEqual(moveSuggestions([line('A',8,0.89),line('C',9,1)]),[],'nobody has a tipper to spare');
 assert.deepEqual(moveSuggestions([line('A',8.9,0.99),line('B',9.6,1.07)]),[],'both are matched');
 assert.deepEqual(moveSuggestions(linesM.filter(l=>l.site==='Site M')),[]);
});
test('totals add up the account and count the tipper matches',()=>{
 const t=edgeTotals(linesM.filter(l=>l.site==='Site M'));
 assert.deepEqual([t.judged,t.shiftMinutes,t.idleShort,t.idleDue,t.bd,t.operatorMin,t.supplyMin,t.queue,t.bdWait,t.few,t.matched,t.many,t.noMatch],[2,960,13,30,35,30,m('M1').supplyMin+m('M2').supplyMin,24,78,0,2,0,0]);
 assert.equal(t.avgMatch,Math.round((m('M1').matchFactor+m('M2').matchFactor)/2*100)/100);
 const a=edgeTotals(lines.filter(l=>l.site==='Site A'&&l.shift==='Shift I'));
 assert.deepEqual([a.few,a.matched,a.many,a.noMatch],[3,1,0,0]);
});

// Owner, 16 Dec 2026: "Use the fastest quarter of returns for the match factor".
test('the tipper cycle of the match factor takes the fastest quarter of the returns, so queueing tippers do not hide themselves',()=>{
 assert.deepEqual([[8,8,8,16,16,16,16,16],[20,12,9,30],[7],[]].map(fastestQuarter),[8,9,7,null]);
 // Q1: three tippers on a 12-minute round (4 out, 8 back) till 08:00; then a fourth joins and each waits its turn, so the
 // round is 16 minutes and the tippers come back 12 minutes after unloading: 4 of them in the queue.
 const early=k=>every(hm(at('05:00')+k*4),'07:59',12),late=k=>every(hm(at('08:00')+k*4),'12:58',16);
 const cards=normalise([...[0,1,2].map(k=>vlb(51+k,'Q1',[...early(k),...late(k)],{haul:4,site:'Site Q'})),vlb(54,'Q1',late(3),{haul:4,site:'Site Q'})]);
 const [q1]=edgeLines(machineShifts(cards,{assets:[]}),{records:cards});
 // The middle return is 12 (most trips queued); a quarter of the returns took 8, which is the run without a queue.
 assert.deepEqual([q1.usualReturn,q1.quickReturn,q1.interval,q1.haul,q1.cycle,q1.needed],[12,8,4,4,12,3]);
 assert.deepEqual([q1.tipperCount,q1.attached,q1.matchFactor,q1.verdict],[4,3.5,1.18,'Too many tippers']);
 // With the middle return the cycle would be 16 and the same machine would read 0.89, "too few tippers".
 // A tipper is still due at the usual return + 5, and the queue is still measured against it.
 assert.equal(q1.queue,0);
 for(const l of [...lines,...linesM].filter(l=>l.judged&&l.cycle!==null)){assert.ok(l.quickReturn<=l.usualReturn,l.door);assert.equal(l.cycle,round(l.haul+l.quickReturn),l.door);}
});

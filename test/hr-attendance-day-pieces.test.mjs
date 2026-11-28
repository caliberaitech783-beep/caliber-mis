// Owner, 28 Nov 2026: "Yes, build it" (neighbouring days of the HR feed share built work instead of building it again).
//
// A build of several dates is cut into one piece per date (server/rules/attendance-read.mjs, sliceAttendanceDay), and the
// answer of the dates asked is put together from pieces that were built at different times, with different neighbours.
// That is only right if a date's piece is the same whichever dates it was built with. These tests say so with made-up
// cards that hold every pattern the rules look across dates for: two and three shifts on one date, Shift C followed by
// the next day's Shift A, the same person at two sites, zero-trip entries, days marked absent by HR Pulse, open
// (unlocked) days and repeated scans. (The HR feed is built without the two-site OT cases, so a person at two sites is
// here only to show that it changes nothing.)
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildAttendanceWeek,trimAttendanceWeek,attendanceAnswer,sliceAttendanceDay,attendanceDaysJson} from '../server/rules/attendance-read.mjs';
import {manpowerFilters,lockedSiteDays,nextReportDate} from '../server/rules/manpower-report.mjs';

const SITES=['Sasti OC','Jayant OC','Majri OC'];
const day=n=>'2026-11-'+String(n).padStart(2,'0');
const FIRST=2,LAST=16;
const shifts=SITES.flatMap((site,s)=>[['A','05:00','13:00'],['B','13:00','21:00'],['C','21:00','05:00']].map(([shiftCode,startTime,endTime],i)=>({id:String(100+s*3+i),site,shiftCode,shiftName:'Shift '+shiftCode,startTime,endTime,status:'Active'})));
const employees=Array.from({length:14},(_,i)=>({id:String(21+i),caliberId:'CMPL'+(101+i),caliberCode:'CMLL'+(101+i),name:'Driver '+String.fromCharCode(65+i)}));
const assets=SITES.flatMap((site,s)=>Array.from({length:5},(_,i)=>({id:String(s*10+i+1),door:'V'+(s*10+i+1),site,category:'Vehicle',group:i%2?'Tipper':'Dozer',make:'Volvo',model:'FMX'})));

// A fixed pseudo-random sequence, so a failure can be repeated.
function world(seed){
 let state=seed;const rnd=n=>{state=(state*1103515245+12345)%2147483648;return state%n;};
 const cards=[],entries=[],batches=[];let id=0;
 for(let n=FIRST;n<=LAST;n++)for(const [s,site] of SITES.entries()){
  // About one site-day in nine is left open: nothing of it may be counted.
  const open=rnd(9)===0;
  for(const [i,code] of ['S1','S2','S3'].entries()){
   batches.push({id:'b'+n+s+code,name:'B-'+n+'-'+s+'-'+code,site,report_date:day(n),shift:code,closed_at:open&&i===2?null:'2026-11-20T00:00:00Z',stage:'closed',closure_revision:1});
   for(let k=0,count=2+rnd(3);k<count;k++){
    const person=rnd(employees.length),asset=s*10+1+rnd(5),scan=rnd(6)===0?'scan'+(id+1):undefined;
    const data={bookDate:day(n),location:site,assetId:asset,employeeId:21+person,caliberId:'CMPL'+(101+person),employeeName:'Driver '+String.fromCharCode(65+person),shiftId:100+s*3+i,shiftName:'Shift '+'ABC'[i],bookShiftCode:code,masterShiftStart:['05:00','13:00','21:00'][i],door:'V'+asset,openingHmr:100,closingHmr:100+2+rnd(7),openingKmr:1000,closingKmr:1000+rnd(90),totalTrips:rnd(8),trips:[],...(scan?{scanCardId:scan}:{})};
    cards.push({id:++id,book_no:'CARD-'+id,book_type:rnd(5)===0?'equipment':'vehicle',book_date:day(n),site,asset_id:asset,data,batches:[]});
    // Now and then the same scan is saved a second time on the same date.
    if(scan&&rnd(3)===0)cards.push({...cards.at(-1),id:++id,book_no:'CARD-'+id});
   }
  }
  if(rnd(3)===0)entries.push({date:day(n),site:site.toLowerCase().replace(' oc',' ob'),shift:'S'+(1+rnd(3)),employee_id:21+rnd(employees.length),asset_id:null,reason:'Machine breakdown',remarks:''});
 }
 const hrChanges=Array.from({length:6},(_,i)=>{const c=cards[rnd(cards.length)];return {id:'c'+i,siteKey:c.site.toLowerCase().replace(' oc',' ob'),date:c.book_date,shift:c.data.bookShiftCode,person:String(c.data.caliberId).replace(/\D/g,''),by:'Meena (HR)',reason:'Card filled for the wrong day',at:'2026-11-27T06:00:00.000Z'};});
 return {cards,entries,batches,hrChanges,rnd};
}
const scope={sites:null},masters={assets,employees,shifts};
const between=(list,from,to,field='date')=>list.filter(row=>row[field]>=from&&row[field]<=to);
// One build of the dates from … to, as the read makes it: cards and changes with a day on either side, entries of the dates.
function build(w,from,to){
 const filters=manpowerFilters({from,to});
 return trimAttendanceWeek(buildAttendanceWeek({cards:between(w.cards,filters.contextFrom,filters.contextTo,'book_date'),masters,attendance:between(w.entries,from,to),batches:w.batches,filters,hr:true,scope,hrChanges:between(w.hrChanges,filters.contextFrom,filters.contextTo)}));
}
const answerOf=(w,parts,from,to,extra={})=>attendanceAnswer({parts,filters:manpowerFilters({from,to}),hr:true,scope,locked:[...lockedSiteDays(shifts,w.batches)],generatedAt:'now',...extra});
// The two orders the pieces change, made the same on both sides: the review notes date by date (within a date as they
// are), and OT cases of one person on the same dates at two sites.
const datesOf=event=>[...new Set(event.schedule.split('; ').map(s=>s.slice(0,10)))].join();
const sameCase=(a,b)=>a.employeeId===b.employeeId&&datesOf(a)===datesOf(b);
const tiesInOrder=list=>{const out=[...list];for(let i=0;i<out.length;){let j=i+1;while(j<out.length&&sameCase(out[i],out[j]))j++;out.splice(i,j-i,...out.slice(i,j).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))));i=j;}return out;};
const byDate=answer=>answer.exceptions?{...answer,exceptions:[...answer.exceptions].sort((a,b)=>a.date.localeCompare(b.date)),ot:tiesInOrder(answer.ot)}:answer;
const dates=(from,to)=>{const out=[];for(let x=from;x<=to;x=nextReportDate(x))out.push(x);return out;};

test('the fixture holds what the rules look across dates and sites for',()=>{
 const w=world(11),whole=build(w,day(FIRST+1),day(LAST-1)),flags=new Set(whole.otDuties.map(d=>d.flag));
 for(const flag of ['red','orange','normal'])assert.ok(flags.has(flag),flag+' duties');
 assert.ok(whole.ot.some(e=>e.dutyDates.length>1),'an OT case over two dates');
 const sitesOf=new Map();for(const d of whole.otDuties)sitesOf.set(d.employeeKey+'|'+d.date,new Set([...(sitesOf.get(d.employeeKey+'|'+d.date)||[]),d.siteKey]));
 assert.ok([...sitesOf.values()].some(set=>set.size>1),'a person at two sites on one date');
 assert.ok(whole.attendanceEquipment.some(r=>/0 trips/.test(r.status||'')),'a zero-trip presence');
 assert.ok(whole.hrChanges.length>0,'a day HR Pulse marked absent');
 assert.ok(whole.exceptions.some(e=>/repeated scan/i.test(e.reason)),'a repeated scan');
 assert.ok(whole.attendanceShifts.some(s=>s.state!=='closed'),'an open shift');
});

test('a date\'s piece is the same whichever dates it was built with',()=>{
 for(const seed of [3,11,29]){
  const w=world(seed);
  for(let n=FIRST+1;n<=LAST-1;n++){
   const alone=sliceAttendanceDay(build(w,day(n),day(n)),day(n));
   // As the last date, the first date and a middle date of a wider build, and inside a whole week.
   for(const [from,to] of [[n-2,n],[n,n+2],[n-1,n+1],[n-3,n+3]]){
    if(from<FIRST+1||to>LAST-1)continue;
    assert.deepEqual(sliceAttendanceDay(build(w,day(from),day(to)),day(n)),alone,`seed ${seed}: ${day(n)} out of ${day(from)} to ${day(to)}`);
   }
  }
 }
});

test('the answer put together from pieces is the answer of one build of the dates asked',()=>{
 let checked=0;
 for(const seed of [3,11,29]){
  const w=world(seed),pieces=new Map();
  // Pieces as the reads leave them: built three dates at a time from changing starts, so neighbouring dates come from
  // different builds.
  for(let from=FIRST+1+seed%3;from+2<=LAST-1;from+=3){const report=build(w,day(from),day(from+2));for(const x of dates(day(from),day(from+2)))pieces.set(x,sliceAttendanceDay(report,x));}
  const have=x=>pieces.get(x)||sliceAttendanceDay(build(w,x,x),x);
  for(let n=FIRST+2;n<=LAST-2;n++)for(const span of [0,1,2,6]){
   const from=day(n-(span?1:0)),to=day(Math.min(LAST-1,n-(span?1:0)+span));
   const parts=dates(from,to).map(x=>({window:{from:x,to:x},report:have(x)})),one=[{window:{from,to},report:build(w,from,to)}];
   for(const extra of [{},{site:'Sasti'},{site:'Jayant OB'},{only:'days'}]){
    assert.deepEqual(byDate(answerOf(w,parts,from,to,extra)),byDate(answerOf(w,one,from,to,extra)),`seed ${seed}: ${from} to ${to} ${JSON.stringify(extra)}`);
    checked++;
   }
  }
 }
 assert.ok(checked>300);
});

test('within a date the review notes keep their order, which is what HR Pulse reads',()=>{
 const w=world(11),from=day(5),to=day(9),one=answerOf(w,[{window:{from,to},report:build(w,from,to)}],from,to);
 const pieced=answerOf(w,dates(from,to).map(x=>({window:{from:x,to:x},report:sliceAttendanceDay(build(w,x,x),x)})),from,to);
 assert.ok(one.exceptions.length>3);
 for(const x of dates(from,to))assert.deepEqual(pieced.exceptions.filter(e=>e.date===x),one.exceptions.filter(e=>e.date===x),x);
 // Every other list is in the same order as one build gives it.
 for(const key of ['otDuties','attendanceEquipment','attendanceShifts','hrChanges','performance','details','days','pendingDays'])assert.deepEqual(pieced[key],one[key],key);
 // The OT cases are the same cases; only one person's cases of the same dates at two sites may change places.
 assert.deepEqual(tiesInOrder(pieced.ot),tiesInOrder(one.ot));assert.ok(one.ot.length>3);
});

test('the worker hands each date of a build back as its own text',()=>{
 const w=world(3),from=day(6),to=day(8),filters=manpowerFilters({from,to});
 const texts=attendanceDaysJson({cards:between(w.cards,filters.contextFrom,filters.contextTo,'book_date'),masters,attendance:between(w.entries,from,to),batches:w.batches,filters,hr:true,scope,hrChanges:between(w.hrChanges,filters.contextFrom,filters.contextTo),days:dates(from,to)});
 assert.deepEqual(Object.keys(texts),dates(from,to));
 for(const x of dates(from,to))assert.deepEqual(JSON.parse(texts[x]),JSON.parse(JSON.stringify(sliceAttendanceDay(build(w,from,to),x))),x);
});

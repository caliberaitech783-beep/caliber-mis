// Owner, 29 Nov 2026: "Yes, build it" (OT & Multiple Duties kept by date instead of by week).
//
// A build of several dates is cut into one piece per date (server/rules/manpower-week.mjs, sliceOtDay), and the answer of
// the dates asked is joined from pieces that were built at different times, with different neighbours. That is only right
// if a date's piece is the same whichever dates it was built with. These tests say so with made-up cards that hold what
// the OT rules look across dates and sites for: two and three shifts on one date, Shift C followed by the next day's
// Shift A, the same person at two sites on one date (the OT view counts those; the HR feed does not), VLB, ELB and LMV
// cards, cards with and without a batch, zero-trip entries, days marked absent by HR Pulse, open batches, repeated scans.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildManpowerWeek,sliceOtDay,otDaysJson,otDaysPacked,otAnswerJson,otAnswerOf} from '../server/rules/manpower-week.mjs';
import {createOtStepsRunner} from '../server/services/ot-steps-engine.mjs';
import {otStepsAnswer,noOtPick,OT_STEP_FIELDS} from '../shared/ot-steps.mjs';
import {manpowerFilters,joinOtReports,nextReportDate} from '../server/rules/manpower-report.mjs';
import {unpackJson} from '../server/rules/packed-json.mjs';
import {REPORT_BUILDS} from '../server/services/report-builds.mjs';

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
  const open=rnd(9)===0;
  for(const [i,code] of ['S1','S2','S3'].entries()){
   const batch={id:'b'+n+s+code,name:'B-'+n+'-'+s+'-'+code,site,report_date:day(n),shift:code,closed_at:open&&i===2?null:'2026-11-20T00:00:00Z',stage:'closed',closure_revision:1};
   batches.push(batch);
   for(let k=0,count=2+rnd(3);k<count;k++){
    const person=rnd(employees.length),asset=s*10+1+rnd(5),scan=rnd(6)===0?'scan'+(id+1):undefined,kind=rnd(7)===0?'lmv':rnd(5)===0?'equipment':'vehicle';
    const data={bookDate:day(n),location:site,assetId:asset,employeeId:21+person,caliberId:'CMPL'+(101+person),employeeName:'Driver '+String.fromCharCode(65+person),shiftId:100+s*3+i,shiftName:'Shift '+'ABC'[i],bookShiftCode:code,masterShiftStart:['05:00','13:00','21:00'][i],door:'V'+asset,openingHmr:100,closingHmr:100+2+rnd(7),
     openingKmr:1000,closingKmr:1040,totalTrips:3,trips:[{tripCount:3,loadingTime:'06:10',unloadingTime:'06:40'}],...(scan?{scanCardId:scan}:{})};
    // About one card in eight sits in no batch.
    cards.push({id:++id,book_no:'CARD-'+id,book_type:kind,book_date:day(n),site,asset_id:asset,data,batches:rnd(8)===0?[]:[{id:batch.id,name:batch.name}]});
    // Now and then the same scan is saved a second time on the same date.
    if(scan&&rnd(3)===0)cards.push({...cards.at(-1),id:++id,book_no:'CARD-'+id});
   }
  }
  if(rnd(3)===0)entries.push({date:day(n),site:site.toLowerCase().replace(' oc',' ob'),shift:'S'+(1+rnd(3)),employee_id:21+rnd(employees.length),asset_id:null,reason:'Machine breakdown',remarks:''});
 }
 const hrChanges=Array.from({length:6},(_,i)=>{const c=cards[rnd(cards.length)];return {id:'c'+i,siteKey:c.site.toLowerCase().replace(' oc',' ob'),date:c.book_date,shift:c.data.bookShiftCode,person:String(c.data.caliberId).replace(/\D/g,''),by:'Meena (HR)',reason:'Card filled for the wrong day',at:'2026-11-27T06:00:00.000Z'};});
 return {cards,entries,batches,hrChanges,rnd};
}
const masters={assets,employees,shifts},VIEW={site:'',shift:'',batch:'',employee:'',asset:'',view:'ot'};

test('OT report builds omit only LMV cards selected by the deleted-batch read',()=>{
 const date='2026-12-02',site='Dudhichua OC';
 const card=(number,index,location=site)=>({id:index+1,book_no:`CAL/LMV/02-12-26/${number}`,book_type:'lmv',book_date:date,site:location,asset_id:1,
  data:{bookDate:date,location,assetId:1,employeeId:21+index,caliberId:'CMPL'+(101+index),door:'V1',shiftName:'Day',openingKmr:100,closingKmr:140,trips:[{tripCount:1}]},batches:[]});
 const hidden=['012','013','014','015','017','019','036','037'].map((number,index)=>card(number,index));
 const controls=[card('018',8),card('012',9,'Jayant OC')];
 const input={masters,view:'ot',attendance:[],batches:[],filters:manpowerFilters({from:date,to:date}),now:Date.parse(date)};
 const dutyCount=report=>report.otDuties.length;
 assert.equal(dutyCount(buildManpowerWeek({...input,rows:[...hidden,...controls]})),10);
 assert.equal(dutyCount(buildManpowerWeek({...input,rows:[...hidden,...controls],hiddenLmvIds:hidden.map(row=>String(row.id))})),2);
});
const between=(list,from,to,field='date')=>list.filter(row=>row[field]>=from&&row[field]<=to);
// What the read hands one build of the dates from … to: cards, batches and changes with a day on either side, entries of the dates.
function input(w,from,to,pick={}){
 const filters=manpowerFilters({...VIEW,...pick,from,to});
 return {rows:between(w.cards,filters.contextFrom,filters.contextTo,'book_date'),masters,attendance:between(w.entries,from,to),batches:between(w.batches,filters.contextFrom,filters.contextTo,'report_date'),filters,hrChanges:between(w.hrChanges,filters.contextFrom,filters.contextTo)};
}
const build=(w,from,to,pick)=>buildManpowerWeek({...input(w,from,to,pick),view:'ot',dayOptions:true});
const dates=(from,to)=>{const out=[];for(let x=from;x<=to;x=nextReportDate(x))out.push(x);return out;};
const J=value=>JSON.stringify(value);
// The answer one build of the dates gives, as the read gave it when it joined whole builds.
const oneBuild=(w,from,to,pick)=>{const filters=manpowerFilters({...VIEW,...pick,from,to});return JSON.parse(J({...joinOtReports([{window:{from,to},report:build(w,from,to,pick)}],filters),generatedAt:'now'}));};
// The two orders the pieces change, made the same on both sides: the review notes date by date (within a date as they
// are), and OT cases of one person on the same dates.
const datesOf=event=>event.dates;
const sameCase=(a,b)=>a.employeeId===b.employeeId&&datesOf(a)===datesOf(b);
const tiesInOrder=list=>{const out=[...list];for(let i=0;i<out.length;){let j=i+1;while(j<out.length&&sameCase(out[i],out[j]))j++;out.splice(i,j-i,...out.slice(i,j).sort((a,b)=>J(a).localeCompare(J(b))));i=j;}return out;};
const sorted=list=>[...list].map(J).sort();
const settled=answer=>({...answer,exceptions:[...answer.exceptions].sort((a,b)=>a.date.localeCompare(b.date)),ot:tiesInOrder(answer.ot),
 options:{...answer.options,assets:sorted(answer.options.assets),employees:sorted(answer.options.employees),batches:sorted(answer.options.batches)}});

test('the fixture holds what the OT rules look across dates and sites for',()=>{
 const w=world(7),report=build(w,day(FIRST+1),day(LAST-1));
 assert.ok(report.ot.length>20&&report.otDuties.length>100,'OT cases and duties');
 assert.ok(report.ot.some(e=>new Set(e.dutyDates).size>1),'a case over two dates');
 assert.ok(report.ot.some(e=>/two sites|Two sites|sites/i.test(e.reason+' '+e.remarks)),'a two-site case (the OT view counts them)');
 assert.ok(report.otDuties.some(d=>d.logBooks.includes('LMV')||d.logBook==='LMV'),'an LMV duty');
 assert.ok(report.exceptions.length>10&&report.hrChanges.length>0&&report.attendanceEquipment.length>0);
 assert.ok(report.options.batches.length>20&&report.options.assets.length>5&&report.options.employees.length>5);
 assert.ok(w.cards.some(c=>!c.batches.length)&&w.entries.length>3&&w.batches.some(b=>!b.closed_at));
});

test('a date cut out of a build is the same whichever dates it was built with',()=>{
 for(const seed of [1,2,3,5,7]){
  const w=world(seed);
  for(const n of [4,7,10,13]){
   const date=day(n),alone=J(sliceOtDay(build(w,date,date),date));
   for(const [from,to] of [[n-1,n+1],[n,n+3],[n-2,n],[FIRST+1,LAST-1]])
    assert.equal(J(sliceOtDay(build(w,day(from),day(to)),date)),alone,'seed '+seed+', '+date+' cut out of '+day(from)+' to '+day(to));
  }
 }
});

test('answers joined from date pieces equal one build of the dates asked',()=>{
 let checked=0;
 for(const seed of [1,2,3,5,7,11,13,17]){
  const w=world(seed);
  for(const [from,to] of [[5,5],[5,6],[5,7],[4,10],[8,14],[3,15]]){
   // Each date is cut out of a build with other neighbours than the date before it, as kept pieces of different opens are.
   const pieces=dates(day(from),day(to)).map((date,i)=>{
    const a=nextReportDate(date,-(i%3)),b=nextReportDate(date,2-(i%3)),lo=a<day(FIRST+1)?day(FIRST+1):a,hi=b>day(LAST-1)?day(LAST-1):b;
    return {date,json:J(sliceOtDay(build(w,lo,hi),date))};
   });
   const filters=manpowerFilters({...VIEW,from:day(from),to:day(to)});
   const joined=JSON.parse(otAnswerJson({days:pieces,filters,scope:{sites:null},generatedAt:'now'})),one=oneBuild(w,day(from),day(to));
   const label='seed '+seed+', '+day(from)+' to '+day(to);
   // Line for line and in the same order:
   for(const field of ['otDuties','attendanceEquipment','attendanceShifts','hrChanges','otSites','attendanceSites','notes','filters'])assert.deepEqual(joined[field],one[field],label+': '+field);
   assert.deepEqual(joined.options.sites,one.options.sites,label+': sites');assert.deepEqual(joined.options.shifts,one.options.shifts,label+': shifts');
   // The same lines, the two lists in their settled order, and the filter lists value for value:
   assert.deepEqual(settled(joined),settled(one),label);
   assert.deepEqual(Object.keys(joined).sort(),Object.keys(one).sort(),label+': the same fields');
   checked++;
  }
 }
 assert.equal(checked,48);
});

test('the same holds with a filter chosen (a site, a shift, a driver, a machine, a batch)',()=>{
 const w=world(5),some=build(w,day(4),day(10));
 const picks=[{site:'Jayant OC'},{shift:'S2'},{employee:some.options.employees[2].value},{asset:some.options.assets[3].value},{batch:some.options.batches[10].value}];
 for(const pick of picks){
  const filters=manpowerFilters({...VIEW,...pick,from:day(4),to:day(10)});
  const pieces=dates(day(4),day(10)).map((date,i)=>({date,json:J(sliceOtDay(build(w,date,nextReportDate(date,i%2),pick),date))}));
  const joined=JSON.parse(otAnswerJson({days:pieces,filters,scope:{sites:null},generatedAt:'now'}));
  assert.deepEqual(settled(joined),settled(oneBuild(w,day(4),day(10),pick)),J(pick));
  assert.deepEqual(joined.otDuties,oneBuild(w,day(4),day(10),pick).otDuties,J(pick)+': duties in order');
 }
});

test('the worker hands the dates over packed, and the answer keeps to the login\'s sites',()=>{
 assert.equal(REPORT_BUILDS['manpower-ot-days'],otDaysPacked);assert.equal(REPORT_BUILDS['manpower-ot-week'],undefined,'the week build is gone');
 const w=world(3),days=dates(day(6),day(8)),given={...input(w,day(6),day(8)),days};
 const {rows,masters:m,...rest}=given,asText={...rest,rowsJson:J(rows),mastersJson:J(m),days};
 const texts=otDaysJson(asText),packed=otDaysPacked(asText);
 assert.deepEqual(Object.keys(packed),days);
 for(const date of days){
  assert.ok(packed[date] instanceof Uint8Array);assert.equal(unpackJson(packed[date]),texts[date]);
  assert.equal(texts[date],J(sliceOtDay(build(w,day(6),day(8)),date)),'the same piece as a build with objects');
  assert.ok(packed[date].length<texts[date].length/3,'packed '+packed[date].length+' of '+texts[date].length);
 }
 const filters=manpowerFilters({...VIEW,from:day(6),to:day(8)});
 const all=JSON.parse(otAnswerJson({days:days.map(date=>({date,json:packed[date]})),filters,scope:{sites:null},generatedAt:'now'}));
 assert.deepEqual(settled(all),settled(oneBuild(w,day(6),day(8))),'from packed pieces');
 const one=JSON.parse(otAnswerJson({days:days.map(date=>({date,json:packed[date]})),filters,scope:{sites:['sasti ob']},generatedAt:'now'}));
 assert.deepEqual(one.otSites.map(s=>s.site),['Sasti OC']);assert.deepEqual(one.attendanceSites.map(s=>s.site),['Sasti OC']);
 assert.ok(one.attendanceShifts.length>0&&one.attendanceShifts.every(s=>s.siteKey==='sasti ob'));
});

// Stage 2b (4 Dec 2026): the OT step thread joins the same pieces with otAnswerOf and answers each press with the steps
// of the joined answer (server/services/ot-steps-engine.mjs).
test('the OT step worker joins real pieces as this thread does and answers the steps of the answer that was sent',async t=>{
 const w=world(3),days=dates(day(6),day(8)),{rows,masters:m,...rest}=input(w,day(6),day(8));
 const packed=otDaysPacked({...rest,rowsJson:J(rows),mastersJson:J(m),days}),pieces=days.map(date=>({date,json:packed[date]}));
 const filters=manpowerFilters({...VIEW,from:day(6),to:day(8)});
 const whole=JSON.parse(otAnswerJson({days:pieces,filters,scope:{sites:null},generatedAt:'now'}));
 assert.deepEqual(otAnswerOf({days:pieces,filters,scope:{sites:null},generatedAt:'now'}),whole,'the object is the answer that was sent');
 const press={key:'k',mode:'dates',from:day(6),to:day(8),site:'',logBook:'',pick:{...noOtPick,siteKey:whole.otSites[0].siteKey},exceptions:true,dayFile:true};
 // 6 Dec 2026 (owner: the old way): the OT screen downloads the joined answer cut to what the steps read (fields) and
 // works every step out in the browser. The cut answer holds those fields as the whole one does, and gives the same steps.
 const cut=JSON.parse(otAnswerJson({days:pieces,filters,scope:{sites:null},generatedAt:'now',fields:OT_STEP_FIELDS}));
 assert.deepEqual(Object.keys(cut),OT_STEP_FIELDS.filter(field=>field in whole),'only what the steps read');
 for(const field of Object.keys(cut))assert.deepEqual(cut[field],whole[field],field);
 assert.ok(Object.keys(whole).some(field=>!OT_STEP_FIELDS.includes(field)),'the whole answer holds lists the steps never read');
 assert.deepEqual(otStepsAnswer(cut,press),otStepsAnswer(whole,press),'the steps of the cut answer are the steps of the whole one');
 const job={key:'k',slot:'s',seq:1,days:pieces,filters,scope:{sites:null},press};
 const worker=createOtStepsRunner(),here=createOtStepsRunner({useWorker:false});t.after(()=>worker.close());
 const body=got=>{const {generatedAt,...answer}=JSON.parse(new TextDecoder().decode(got.body));return answer;};
 const remote=body(await worker.run('loadAnswer',job)),local=body(await here.run('loadAnswer',job));
 assert.equal(worker.status().worker,true,'answered by the worker');
 assert.deepEqual(remote,local,'the worker answers as this thread does');
 const {mode,sites,view,exceptionCount,exceptions,dayFile}=otStepsAnswer(whole,press);
 assert.ok(view.dateRows.length>0&&exceptions.length>0&&dayFile.lines.length>0,'steps with lines in them');
 assert.deepEqual(remote,JSON.parse(J({mode,sites,view,exceptionCount,exceptions,dayFile,notes:whole.notes})),'the steps of the answer that was sent');
});

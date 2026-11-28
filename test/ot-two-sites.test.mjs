import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildManpowerReport,isOtFlag,otDriverTally} from '../server/rules/manpower-report.mjs';
import {attendanceAnswer} from '../server/rules/attendance-read.mjs';
import {strongest} from '../src/attendance-register-model.mjs';

// Two sites (owner, 28 Nov 2026): dark yellow is back-to-back duties at two different sites, light yellow Shift A and Shift C
// of one day at two sites. Shown in OT & Multiple Duties at both sites; not OT for HR and never sent to HR Pulse.
const X='Sasti OC',Y='Jayant OC',date='2026-11-10',next='2026-11-11';
// The sites run different Shift Master times, so a two-site case is judged by the shift code alone.
const times={[X]:[['A','05:00','13:00'],['B','13:00','21:00'],['C','21:00','05:00']],[Y]:[['A','06:00','14:00'],['B','14:00','22:00'],['C','22:00','06:00']]};
let shiftId=30;
const shifts=Object.entries(times).flatMap(([site,list])=>list.map(([shiftCode,startTime,endTime])=>({id:String(++shiftId),site,shiftCode,shiftName:'Shift '+shiftCode,startTime,endTime,status:'Active'})));
const shiftOf=(site,n)=>shifts.find(s=>s.site===site&&s.shiftCode===['A','B','C'][n-1]);
const employees=[{id:'21',caliberId:'101',caliberCode:'CMLL101',name:'Driver One'},{id:'23',caliberId:'12238',caliberCode:'CMLL12238',name:'ABC'}];
const assets=[{id:'1',door:'V1',site:X,category:'Vehicle',group:'Tipper',make:'Volvo',model:'FMX'},{id:'2',door:'J1',site:Y,category:'Vehicle',group:'Tipper',make:'Tata',model:'Prima'}];
let cardId=0;
function card(site,n,{day=date,person={employeeId:21,caliberId:'101',employeeName:'Driver One'}}={}){
 const s=shiftOf(site,n),asset=site===X?assets[0]:assets[1];
 const data={bookDate:day,location:site,assetId:Number(asset.id),...person,shiftId:Number(s.id),shiftName:s.shiftName,bookShiftCode:'S'+n,masterShiftStart:s.startTime,door:asset.door,openingHmr:100,closingHmr:107,openingKmr:1000,closingKmr:1100,totalTrips:5,trips:[]};
 const id=++cardId;
 return {id,book_no:'CARD-'+id,book_type:'vehicle',book_date:day,site,asset_id:asset.id,data,batches:[{id:'b'+id,name:'BATCH-'+id,closed_at:'2026-11-12'}]};
}
const build=(records,{from=date,to=date,site,...extra}={})=>buildManpowerReport({records,assets,employees,shifts,filters:{from,to,...(site?{site}:{})},parts:'ot',...extra});
const flags=r=>Object.fromEntries(r.otDuties.map(d=>[d.site+' '+d.date.slice(8)+' '+d.shift,d.flag]));
const cases=r=>r.ot.map(e=>[e.severity,e.site]).sort((a,b)=>a.join().localeCompare(b.join()));

test('Shift A at one site and Shift B at another: both duties dark yellow, one case at each site',()=>{
 const r=build([card(X,1),card(Y,2)]);
 assert.deepEqual(flags(r),{[X+' 10 S1']:'yellow',[Y+' 10 S2']:'yellow'});
 assert.deepEqual(cases(r),[['yellow',Y],['yellow',X]]);
 const [atX,atY]=[r.ot.find(e=>e.site===X),r.ot.find(e=>e.site===Y)];
 assert.equal(atX.siteKey,'sasti ob');assert.equal(atY.siteKey,'jayant ob');
 assert.notEqual(atX.id,atY.id,'each site has its own case id');
 assert.match(atX.id,/@sasti ob$/);assert.match(atY.id,/@jayant ob$/);
 assert.match(atX.reason,/^DARK YELLOW — Back-to-back at two sites \(Jayant OC\); not OT for HR$/);
 assert.match(atY.reason,/\(Sasti OC\)/,'the reason names the other site from each side');
 assert.equal(atX.twoSites,true);assert.equal(atX.dutyKeys.length,2);
 assert.match(r.otDuties.find(d=>d.site===X).others,/S2 at Jayant OC/);
 assert.deepEqual(r.otSites.map(s=>[s.site,s.yellow,s.red]),[[Y,1,0],[X,1,0]]);
});

test('Shift B then Shift C at two sites is dark yellow; Shift A and Shift C at two sites is light yellow',()=>{
 assert.deepEqual(flags(build([card(X,2),card(Y,3)])),{[X+' 10 S2']:'yellow',[Y+' 10 S3']:'yellow'});
 const light=build([card(X,1),card(Y,3)]);
 assert.deepEqual(flags(light),{[X+' 10 S1']:'lightyellow',[Y+' 10 S3']:'lightyellow'});
 assert.deepEqual(cases(light),[['lightyellow',Y],['lightyellow',X]]);
 assert.match(light.ot[0].reason,/^LIGHT YELLOW — Shift A and Shift C at two sites/);
});

test('Shift C at one site, then the next day’s Shift A at another, is dark yellow',()=>{
 const r=build([card(X,3),card(Y,1,{day:next})],{to:next});
 assert.deepEqual(flags(r),{[X+' 10 S3']:'yellow',[Y+' 11 S1']:'yellow'});
 assert.deepEqual(r.ot.map(e=>[e.startDate,e.startShift]),[[date,'S3'],[date,'S3']],'the case sits on the date and shift of its first duty');
});

// With PR 597 (owner, 28 Nov 2026) only the later shift of a same-site case is OT: Shift A + B at one site makes Shift B red
// and Shift A a normal, linked duty. The two-site case leaves both as they are.
test('all three shifts of a day over two sites: red stays red at its own site, the other duty is dark yellow',()=>{
 const r=build([card(X,1),card(X,2),card(Y,3)]);
 assert.deepEqual(flags(r),{[X+' 10 S1']:'normal',[X+' 10 S2']:'red',[Y+' 10 S3']:'yellow'});
 assert.match(r.otDuties.find(d=>d.site===X&&d.shift==='S1').flagLabel,/^Normal duty · first shift of RED case/);
 assert.match(r.otDuties.find(d=>d.site===Y).others,/S1 at Sasti OC, S2 at Sasti OC/,'the yellow duty names both shifts at the other site');
 assert.equal(r.ot.find(e=>e.severity==='yellow').otShifts,'','a two-site case has no OT shift');
 assert.deepEqual(cases(r),[['red',X],['yellow',Y],['yellow',X]]);
 assert.match(r.ot.find(e=>e.severity==='yellow'&&e.site===Y).reason,/All three shifts at two sites/);
});

test('orange at its own site stays orange next to a two-site case',()=>{
 const r=build([card(X,1),card(X,3),card(Y,3)]);
 assert.deepEqual(flags(r),{[X+' 10 S1']:'normal',[X+' 10 S3']:'orange',[Y+' 10 S3']:'lightyellow'},'Shift A stays the normal first shift of the orange case');
});

test('same-site cases are unchanged and a lone duty at each site is not a case',()=>{
 const same=build([card(X,1),card(X,2)]);
 assert.deepEqual(cases(same),[['red',X]]);assert.ok(!same.ot[0].id.includes('@'));assert.equal(same.ot[0].reason,'RED — Back-to-back OT');
 // The same shift at two sites, or two shifts a day apart, is no pattern: no colour, no case.
 assert.deepEqual(cases(build([card(X,1),card(Y,1)])),[]);
 assert.deepEqual(flags(build([card(X,1),card(Y,1,{day:next})],{to:next})),{[X+' 10 S1']:'normal',[Y+' 11 S1']:'normal'});
});

test('dummy driver IDs never form a two-site case',()=>{
 const dummy={employeeId:23,caliberId:'CMLL12238',employeeName:'ABC'};
 const r=build([card(X,1,{person:dummy}),card(Y,2,{person:dummy})]);
 assert.deepEqual(r.ot,[]);
});

test('a site picked in Site shows only that site’s case',()=>{
 const r=build([card(X,1),card(Y,2)],{site:X});
 assert.deepEqual(cases(r),[['yellow',X]]);
});

test('yellow is not OT: not in the OT flags, not in a driver’s OT total',()=>{
 assert.equal(isOtFlag('yellow'),false);assert.equal(isOtFlag('lightyellow'),false);assert.equal(isOtFlag('red'),true);assert.equal(isOtFlag('review'),true);
 const event=(id,severity)=>({id,severity,reason:severity,employeeKey:'E',siteKey:'sasti ob',dutyDates:[date],dates:date,shifts:'',logBook:'VLB',equipment:'',combinedHours:null,books:''});
 const [driver]=otDriverTally([event('a','red'),event('b','yellow'),event('c','lightyellow')],{yearFrom:'2026-11-01',yearTo:'2026-12-31',monthFrom:'2026-11-01',monthTo:'2026-11-30'});
 assert.deepEqual(driver.month,{red:1,orange:0,yellow:1,lightyellow:1,review:0,total:1});
});

test('the HR feed is unchanged: no yellow flag, no yellow case, the same lines as before',()=>{
 for(const records of [[card(X,1),card(Y,2)],[card(X,1),card(Y,3)],[card(X,3),card(Y,1,{day:next})]]){
  const hr=build(records,{to:next,parts:'hr-attendance'});
  assert.equal(hr.otDuties.length,2);
  assert.ok(hr.otDuties.every(d=>d.flag==='normal'&&d.flagLabel==='Normal duty'),'no duty is coloured for HR Pulse');
  assert.deepEqual(hr.ot,[]);
 }
 // With a same-site red case beside it, HR receives that red case only, as before.
 const withRed=build([card(X,1),card(X,2),card(Y,3)],{parts:'hr-attendance'});
 assert.deepEqual(withRed.ot.map(e=>e.severity),['red']);
 assert.deepEqual(flags(withRed),{[X+' 10 S1']:'normal',[X+' 10 S2']:'red',[Y+' 10 S3']:'normal'});
 // And should a yellow case ever reach the HR answer, it is not sent as OT.
 const week=build([card(X,1),card(Y,2)],{parts:'attendance'});
 assert.equal(week.ot.length,2);
 const answer=attendanceAnswer({parts:[{window:{from:date,to:date},report:week}],filters:{from:date,to:date},hr:true,scope:{sites:null},locked:[]});
 assert.deepEqual(answer.ot,[]);
});

test('the attendance register ranks the yellows after orange and before brown',()=>{
 assert.equal(strongest(['yellow','orange']),'orange');assert.equal(strongest(['review','lightyellow']),'lightyellow');
 assert.equal(strongest(['lightyellow','yellow']),'yellow');assert.equal(strongest(['zero','lightyellow']),'lightyellow');
});

test('the screens carry Dark yellow and Light yellow, and never count yellow as OT',()=>{
 const screen=readFileSync(new URL('../src/manpower-reports.jsx',import.meta.url),'utf8');
 assert.match(screen,/\['yellow','Dark yellow'/);assert.match(screen,/\['lightyellow','Light yellow'/);
 assert.match(screen,/const FLAG_ORDER=\{red:0,orange:1,yellow:2,lightyellow:3,review:4/);
 const css=readFileSync(new URL('../src/manpower-reports.css',import.meta.url),'utf8');
 for(const id of ['yellow','lightyellow'])for(const rule of ['.mp-flag-'+id+'{','tr.mp-duty-'+id+'>td{','tr.mp-ot-'+id+' td:first-child'])assert.ok(css.includes(rule),rule);
 const register=readFileSync(new URL('../src/attendance-register.css',import.meta.url),'utf8');
 assert.ok(register.includes('.ar-flag-yellow')&&register.includes('.ar-flag-lightyellow'));
});

// Trip Card OT vs Final Roster (owner, 9 Dec 2026: "i need the report -- in differance between final attendence roaster
// and trip card OT which is not given and marked as differance"; trip card OT is "every duty"). shared/ot-roster-difference.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {otRosterDifference,judgeDay,dutyCode,OT_DIFF_REASONS} from '../shared/ot-roster-difference.mjs';
import {buildRoster} from '../shared/final-roster.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {operationReports} from '../src/operations-report-model.mjs';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const november=Array.from({length:30},(_,i)=>'2026-11-'+String(i+1).padStart(2,'0'));
const duty=(number,date,shift,extra={})=>({caliberCode:'CMPL'+number,employeeName:'P'+number,date,shift,site:'Majri OC',siteKey:'majri ob',logBooks:['VLB'],logBook:'VLB',trips:5,hours:8,doors:'V1',books:'B1',...extra});
const people=['1','2','3','4','5','6'].map(n=>({number:n,name:'P'+n,designation:'Tipper Driver'}));
const duties=[
 // 1: P1+2, both worked: the roster gives the OT, no difference.
 duty('1','2026-11-02','S1'),duty('1','2026-11-02','S2'),
 // 2: P1+2, Shift B with 0 trips: 1 OT day not given.
 duty('2','2026-11-02','S1'),duty('2','2026-11-02','S2',{trips:0}),
 // 3: PD+1 with no Shift Master times: the same work.
 duty('3','2026-11-02','D',{hours:12}),duty('3','2026-11-02','S1'),
 // 4: P1+2+3, HR lowered the OT from 2 to 1.
 duty('4','2026-11-03','S1'),duty('4','2026-11-03','S2'),duty('4','2026-11-03','S3'),
 // 5: P1+2 on a day the Directors have not locked.
 duty('5','2026-11-29','S1'),duty('5','2026-11-29','S2'),
 // 6: P1+2 of an ELB operator, both with 0 hours: present once, no OT.
 duty('6','2026-11-04','S1',{logBooks:['ELB'],logBook:'ELB',hours:0,trips:0}),duty('6','2026-11-04','S2',{logBooks:['ELB'],logBook:'ELB',hours:0,trips:0}),
];
const locked=new Set(november.filter(d=>d!=='2026-11-29'));
const roster=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-09',locked,people,duties,otEdits:[{number:'4',date:'2026-11-03',ot:1,reason:'Shift C was standby only',name:'Site HR'}]});

test('trip card OT counts every duty after the first; only the dates that differ are listed, with their reasons',()=>{
 const out=otRosterDifference({roster,duties});
 const by=n=>out.lines.filter(l=>l.number===n);
 assert.equal(by('1').length,0,'both shifts worked: the roster gives the OT');
 assert.equal(by('2')[0].employeeId,'CMPL2','the ID as written on the card');
 assert.deepEqual(by('2').map(l=>[l.code,l.cardOt,l.givenOt,l.difference,l.reasons.map(r=>r.code)]),[['P1+2',1,0,1,['no-work']]]);
 assert.match(by('2')[0].reasons[0].detail,/Shift B VLB: 0 trips/);
 assert.deepEqual(by('3').map(l=>[l.code,l.difference,l.reasons.map(r=>r.code)]),[['PD+1',1,['same-work']]]);
 assert.deepEqual(by('4').map(l=>[l.cardOt,l.givenOt,l.reasons.map(r=>[r.code,r.days])]),[[2,1,[['hr-edit',1]]]]);
 assert.match(by('4')[0].reasons[0].detail,/OT 2 made 1 · by Site HR · Shift C was standby only/);
 assert.deepEqual(by('5').map(l=>[l.mark,l.reasons.map(r=>r.code)]),[['?',['not-locked']]]);
 assert.deepEqual(by('6').map(l=>[l.cardOt,l.givenOt,l.reasons.map(r=>[r.code,r.days])]),[[1,0,[['no-work',1]]]],'the first duty is the day itself');
 // The reasons of every date add up to its difference, and the site's reasons to the site's difference.
 for(const l of out.lines)assert.equal(l.reasons.reduce((s,r)=>s+r.days,0),l.difference,l.id);
 assert.equal(Object.values(out.summary.byReason).reduce((s,v)=>s+v,0),out.summary.difference);
 assert.deepEqual([out.summary.twoOrMore,out.summary.cardOt,out.summary.givenOt,out.summary.difference,out.summary.people],[6,7,2,5,5]);
});

test('a person not on the roster, other staff, a locked roster read after the cards changed',()=>{
 const two=[duty('9','2026-11-05','S1'),duty('9','2026-11-05','S2')];
 assert.deepEqual(otRosterDifference({roster:{days:november,people:[]},duties:two}).lines.map(l=>l.reasons.map(r=>r.code)),[['not-on-roster']]);
 const staff={days:november,people:[{number:'9',name:'P9',designation:'Volvo Driver Trainer',category:'staff',days:{'2026-11-05':{mark:'P',ot:0}}}]};
 assert.deepEqual(otRosterDifference({roster:staff,duties:two}).lines.map(l=>l.reasons.map(r=>r.code)),[['staff']]);
 // Locked with 1 OT day; the second card was deleted since: the roster gives more than the cards now.
 const snap={days:november,people:[{number:'9',name:'P9',designation:'Tipper Driver',category:'driver',days:{'2026-11-05':{mark:'P',ot:1}}}]};
 const lines=otRosterDifference({roster:snap,duties:[two[0]],locked:true}).lines;
 assert.deepEqual(lines.map(l=>[l.cardOt,l.givenOt,l.difference,l.reasons.map(r=>[r.code,r.days])]),[[0,1,-1,[['changed',-1]]]]);
 // Locked with 0 OT; both cards now worked: the cards give more, read in after a re-run.
 const zero={...snap,people:[{...snap.people[0],days:{'2026-11-05':{mark:'P',ot:0}}}]};
 assert.deepEqual(otRosterDifference({roster:zero,duties:two,locked:true}).lines.map(l=>l.reasons.map(r=>r.code)),[['changed']]);
 assert.match(judgeDay({duties:two,person:zero.people[0],day:{mark:'P',ot:0},locked:true}).reasons[0].detail,/re-run/);
});

test('a day made Absent with the OTP is its own reason',()=>{
 const two=[duty('9','2026-11-05','S1'),duty('9','2026-11-05','S2')];
 const person={number:'9',category:'driver',days:{}};
 const judged=judgeDay({duties:two,person,day:{mark:'A',ot:0,corrected:{from:'P',to:'A',by:'Mohit Chadda',reason:'Not on site that day'}}});
 assert.deepEqual(judged.reasons.map(r=>[r.code,r.days]),[['absent',1]]);
 assert.match(judged.reasons[0].detail,/Made Absent · by Mohit Chadda · Not on site that day/);
});

test('the register code puts Day first, then Shift A, B, C, then Night',()=>{
 assert.equal(dutyCode([{shift:'S2'},{shift:'S1'}]),'P1+2');
 assert.equal(dutyCode([{shift:'S1'},{shift:'D'}]),'PD+1');
 assert.equal(dutyCode([{shift:'N'},{shift:'S3'}]),'P3+N');
 assert.equal(OT_DIFF_REASONS.length,8);
});

test('Reports › Manpower & OT has the report; the route reads the roster and the same duties, for a login with Reports',()=>{
 assert.ok(operationReports.some(r=>r.id==='ot-roster-diff'&&r.group==='Manpower & OT'));
 const route=read('../server/routes/final-roster.mjs');
 assert.match(route,/app\.get\('\/api\/reports\/manpower\/ot-roster-difference',\.\.\.protect,wrap\(async\(req,res\)=>\{res\.json\(await roster\.otDifference\(\{site:mine\(req,req\.query\.site\)/);
 assert.match(route,/const roster=locked\?row\.snapshot:await liveRoster\(at\)/,'the roster as locked for salary, else live');
 assert.match(route,/const \{day,to,entries,scope,started,here\}=await dutyScope\(\{siteKey,range\}\)/,'the roster and the report read the duties by one rule');
 const reports={permissions:{separateMisCredentials:true,misDesktopAccess:['Reports'],misAccess:['Reports']}};
 const none={permissions:{separateMisCredentials:true,misDesktopAccess:['Employee master'],misAccess:['Employee master']}};
 assert.equal(misRequestAllowed(reports,{method:'GET',path:'/api/reports/manpower/ot-roster-difference'}),true);
 assert.equal(misRequestAllowed(none,{method:'GET',path:'/api/reports/manpower/ot-roster-difference'}),false);
 const screen=read('../src/manpower-reports.jsx');
 assert.match(screen,/otRoster\?<OtRosterDifference session=\{session\} ReportSection=\{ReportSection\}\/>/);
});

test('Payroll Dashboard Sr 4 shows the same report, for the sites whose salary the login may see',async()=>{
 const {PAYROLL_PANELS}=await import('../shared/payroll-dashboard.mjs');
 assert.deepEqual(PAYROLL_PANELS.find(p=>p.sr===4),{sr:4,name:'Trip card OT vs Final Roster'});
 const {createPayrollDashboard}=await import('../server/routes/payroll-dashboard.mjs');
 const asked=[];
 const dashboard=createPayrollDashboard({pool:{query:async()=>({rows:[]})},approval:{},salary:{rolesFor:async()=>site=>({view:site==='Majri OC'})},
  roster:{otDifference:async q=>{asked.push(q);return {site:q.site,lines:[]};}}});
 assert.deepEqual((await dashboard.otSites({user:{login:'hr'}})).sites,['Majri OC']);
 assert.deepEqual(await dashboard.otDifference({site:'Majri OB',month:'2026-11',user:{login:'hr'}}),{site:'Majri OC',lines:[]});
 await assert.rejects(dashboard.otDifference({site:'Sasti OC',month:'2026-11',user:{login:'hr'}}),e=>e.status===403);
 await assert.rejects(dashboard.otDifference({site:'Majri OC',month:'2026-10',user:{login:'hr'}}),e=>e.status===400);
 assert.equal(asked.length,1,'a refused site reads nothing');
 const anyone={permissions:{separateMisCredentials:true,misDesktopAccess:['Employee master'],misAccess:['Employee master']}};
 for(const path of ['/api/payroll-dashboard/ot-difference','/api/payroll-dashboard/ot-difference/sites']){
  assert.equal(misRequestAllowed(anyone,{method:'GET',path}),true,path);
  assert.equal(misRequestAllowed(anyone,{method:'POST',path}),false,path);
 }
 const screen=read('../src/payroll-dashboard.jsx');
 assert.match(screen,/const PANEL_VIEWS=\{1:SalaryStatus,2:TrackerPanel,3:ExceptionsPanel,4:OtDifferencePanel\}/);
 assert.match(screen,/api="\/api\/payroll-dashboard\/ot-difference"/);
});

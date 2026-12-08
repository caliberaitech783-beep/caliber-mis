// Owner, 7 Dec 2026, on HR Pulse's Biometric Exception Master: "make PH not applicabel for exception users.....no extra for
// worked or not worked, it should show PH in roaster"; for Site Staff "Pay nothing". Made-up people.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoster,salaryLines,exceptionOn,exceptionHoliday,dayShown,noPhDays} from '../shared/final-roster.mjs';
import {salaryLine} from '../shared/salary-calc.mjs';
import {personDays} from '../shared/payroll-steps.mjs';

const env={FINAL_ROSTER_PRESENT_UNTIL:'off',FINAL_ROSTER_CLOSE_ON:'off'};
const days=[];for(let d=1;d<=30;d++)days.push('2026-11-'+String(d).padStart(2,'0'));
// Pulse-II reads an exception day as HR Pulse's "present, no punch needed" (presentByHr).
const present=number=>date=>({caliberCode:'CMPL'+number,date,presentByHr:true});
const punch=number=>date=>({caliberCode:'CMPL'+number,date,inTime:'08:00',outTime:'17:00'});
// 8001 on the list, punched on the PH (9 Nov); 8002 on the list, absent on 8, 9 and 10 Nov; 8003 not on the list, worked the PH.
const roster=(exceptions=[{number:'8001',from:'2026-11-01',to:''},{number:'8002',from:'2026-11-01',to:'2026-11-30'}])=>buildRoster({site:'Sasti OC',month:'2026-11',today:'2026-12-06',env,exceptions,
 people:[{number:'8001',name:'Worked',designation:'Clerk'},{number:'8002',name:'Away',designation:'Clerk'},{number:'8003',name:'Other',designation:'Clerk'}],
 punches:[...days.slice(0,26).map(d=>d==='2026-11-09'?punch('8001')(d):present('8001')(d)),
  ...days.slice(0,26).filter(d=>!['2026-11-08','2026-11-09','2026-11-10'].includes(d)).map(present('8002')),
  ...days.slice(0,26).map(punch('8003'))],
 holidays:[{date:'2026-11-09',name:'Holiday',scope:'*'}]});
const of=(r,number)=>r.people.find(p=>p.number===number);

test('on the Exception Master the PH shows PH and is one day, worked or not; nobody else changes',()=>{
 const r=roster(),worked=of(r,'8001'),away=of(r,'8002'),other=of(r,'8003');
 for(const p of [worked,away]){
  const day=p.days['2026-11-09'];
  assert.deepEqual([day.mark,day.show,day.exceptionPh,dayShown(day)],['PH-P','PH',true,'PH'],p.name);
  assert.match(day.note,/Biometric Exception Master, PH not applicable/);
  assert.equal(p.phWorkedDays,0,'never the PH worked (PH-W) extra');
 }
 assert.deepEqual([worked.payableDays,worked.phDays,worked.totalDays],[26,1,26],'25 days + the PH: 26, not 27');
 assert.equal(away.days['2026-11-08'].mark,'A');
 assert.deepEqual([away.payableDays,away.phDays],[24,1],'absent on both sides: the PH is still one day');
 assert.deepEqual([other.days['2026-11-09'].mark,other.phWorkedDays,other.days['2026-11-09'].show],['PH-W',1,undefined]);
 assert.equal(personDays(worked,'2026-11').find(d=>d.date==='2026-11-09').mark,'PH');
});

test('salary: one day for HPC / Non-HPC, nothing for Site Staff; no PH-W ex-gratia',()=>{
 const line=salaryLines(roster()).find(l=>l.number==='8001');
 const hpc=salaryLine({master:{scheme:'HPC',skill:'A'},roster:line,month:'2026-11'});
 assert.deepEqual([hpc.phWorkedDays,hpc.phPaidDays],[0,1]);
 const site=salaryLine({master:{scheme:'SITE',fixedSalary:26000},roster:line,month:'2026-11'});
 assert.deepEqual([site.phWorkedDays,site.phPaidDays,site.phDays],[0,0,0]);
});

test('the dates of the entry decide; leave and other marks are untouched; the No-PH list still shows A',()=>{
 assert.equal(exceptionOn([{number:'8001',from:'2026-11-10',to:''}],'8001','2026-11-09'),false);
 assert.equal(exceptionOn([{number:'8001',from:'2026-11-01',to:'2026-11-08'}],'8001','2026-11-09'),false);
 assert.equal(exceptionOn([{number:'8001',from:'2026-11-01',to:''}],'8001','2026-11-09'),true);
 assert.equal(of(roster([]),'8001').days['2026-11-09'].mark,'PH-W','not on the list: as before');
 for(const mark of ['L','LWP','A','P'])assert.equal(exceptionHoliday({mark},{name:'Holiday'}).mark,mark);
 const noPh=noPhDays({d:exceptionHoliday({mark:'PH'},{name:'Holiday'})}).d;
 assert.deepEqual([noPh.mark,dayShown(noPh)],['A','A']);
});

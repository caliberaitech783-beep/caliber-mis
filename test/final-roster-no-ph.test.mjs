// Owner, 6 Dec 2026, on 20 people of Sasti OB (PH on 9 Nov): "I need this users PH not to be calculate. if any of this user
// does not comes, it should treat as absent and if user works on ph day it should treat as present single day wage", then
// "make the roster show A instead of PH for them". The No-PH list (shared/pay-lists.mjs) now reaches the roster.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildRoster,noPhDays,salaryLines} from '../shared/final-roster.mjs';
import {salaryLine} from '../shared/salary-calc.mjs';

const env={FINAL_ROSTER_PRESENT_UNTIL:'off',FINAL_ROSTER_CLOSE_ON:'off'};
const days=[];for(let d=1;d<=30;d++)days.push('2026-11-'+String(d).padStart(2,'0'));
const punch=number=>date=>({caliberCode:'CMPL'+number,date,inTime:'08:00',outTime:'17:00'});
// 7001 works on the PH; 7002 is absent on it but present the day before and after (PH-P for anybody else);
// 7003 the same, not on the list.
const roster=noPh=>buildRoster({site:'Sasti OC',month:'2026-11',today:'2026-12-06',env,noPh,
 people:[{number:'7001',name:'Worked',designation:'Clerk'},{number:'7002',name:'Absent',designation:'Clerk'},{number:'7003',name:'Other',designation:'Clerk'}],
 punches:[...days.slice(0,26).map(punch('7001')),...days.slice(0,26).filter(d=>d!=='2026-11-09').map(punch('7002')),...days.slice(0,26).filter(d=>d!=='2026-11-09').map(punch('7003'))],
 holidays:[{date:'2026-11-09',name:'Holiday',scope:'*'}]});
const of=(r,number)=>r.people.find(p=>p.number===number);

// Owner, 8 Dec 2026, on CMPL12587 of Dudhichua East OC (on the list, P on 8 and 10 Nov, A on the PH of 9 Nov): a PH not
// worked is paid when present the day before or after, as a normal salary day; absent on both sides it is A.
test('on the No-PH list: PH not worked but present around it is PH-P, a working day; PH worked is P, one day',()=>{
 const r=roster(new Set(['7001','7002']));
 const worked=of(r,'7001'),absent=of(r,'7002'),other=of(r,'7003');
 assert.equal(worked.days['2026-11-09'].mark,'P');assert.equal(worked.days['2026-11-09'].phMark,'PH-W');assert.equal(worked.noPh,true);
 assert.deepEqual([worked.payableDays,worked.workingDays,worked.phDays,worked.totalDays,worked.phWorkedDays],[26,26,0,26,0]);
 assert.equal(absent.days['2026-11-09'].mark,'PH-P');assert.match(absent.days['2026-11-09'].note,/No-PH list: paid as a normal salary day/);
 assert.deepEqual([absent.payableDays,absent.workingDays,absent.phDays,absent.totalDays],[26,26,0,26]);
 assert.equal(other.days['2026-11-09'].mark,'PH-P','not on the list: unchanged');assert.equal(other.noPh,undefined);
 assert.deepEqual([other.payableDays,other.workingDays,other.phDays],[26,25,1]);
 assert.deepEqual([r.summary.workingDays,r.summary.phDays],[77,1],'the site totals add the lines up');
});

test('on the No-PH list: absent the day before and after the PH, the PH is A',()=>{
 const r=buildRoster({site:'Dudhichua East OC',month:'2026-11',today:'2026-12-08',env,noPh:new Set(['12587']),
  people:[{number:'12587',name:'Away',designation:'Production Manager'}],
  punches:days.slice(0,26).filter(d=>!['2026-11-08','2026-11-09','2026-11-10'].includes(d)).map(punch('12587')),
  holidays:[{date:'2026-11-09',name:'Holiday',scope:'*'}]});
 const away=r.people[0];
 assert.deepEqual([away.days['2026-11-08'].mark,away.days['2026-11-09'].mark,away.days['2026-11-10'].mark],['A','A','A']);
 assert.equal(away.payableDays,23);
});

test('salary: the PH-P of a No-PH list person is a normal salary day, never ex-gratia',()=>{
 const master={scheme:'FIX',fixedSalary:30000};
 const lines=salaryLines(roster(new Set(['7001','7002'])));
 const listed=salaryLine({master,roster:lines.find(l=>l.number==='7002'),month:'2026-11',noPh:true});
 assert.deepEqual([listed.payableDays,listed.phPaidDays,listed.phNotPaid,listed.exGratia,listed.earning],[26,0,0,0,26000]);
 const usual=salaryLine({master,roster:salaryLines(roster(new Set())).find(l=>l.number==='7002'),month:'2026-11'});
 assert.deepEqual([usual.payableDays,usual.phPaidDays,usual.exGratia,usual.earning],[25,1,1000,25000],'not on the list: the PH-P is ex-gratia, as before');
 const worked=salaryLine({master,roster:lines.find(l=>l.number==='7001'),month:'2026-11',noPh:true});
 assert.deepEqual([worked.payableDays,worked.exGratia,worked.earning],[26,0,26000],'PH worked: one day, no ex-gratia');
});

test('a holiday inside paid leave keeps its PL; other marks are untouched',()=>{
 const out=noPhDays({a:{mark:'L',holidayInLeave:true},b:{mark:'PH'},c:{mark:'P'},d:{mark:'OD'}});
 assert.deepEqual(Object.values(out).map(d=>d.mark),['L','PH','P','OD'],'a PH still open stays PH until the days around it are decided');
 assert.equal(out.c.noPh,undefined);
});

test('the server gives the roster the site\'s No-PH list',()=>{
 assert.match(readFileSync(new URL('../server.mjs',import.meta.url),'utf8'),/createFinalRoster\(\{pool,noPhFor:site=>payLists\.forSite\(site\)/);
 assert.match(readFileSync(new URL('../server/routes/final-roster.mjs',import.meta.url),'utf8'),/joinings:hr\.joinings,noPh\}\)/);
});

// Owner, 8 Dec 2026, No-PH list only: the PH is paid only when physically present (P, HD, PH worked or OD) on the day
// before or after; paid leave on one side is A ("he not present physically"); paid leave on both sides is a PL day from the
// balance, A with no balance. Everyone not on the list keeps paid leave as presence (3 Dec 2026).
test('No-PH list: paid leave around the PH is not presence; PL on both sides is PL from the balance',()=>{
 const off=['2026-11-08','2026-11-09','2026-11-10'];
 const L=(id,from,to)=>({id,number:'12587',from,to,reason:'PL',source:'hr',paid:'Yes',asWorking:true});
 const run=({leaves=[],balance=15,work=[],listed=true,odStaff=[]})=>{
  const p=buildRoster({site:'Dudhichua East OC',month:'2026-11',today:'2026-12-08',env,noPh:new Set(listed?['12587']:[]),odStaff,
   people:[{number:'12587',name:'Test',designation:'Production Manager'}],
   punches:days.slice(0,26).filter(d=>!off.includes(d)||work.includes(d)).map(punch('12587')),
   holidays:[{date:'2026-11-09',name:'Holiday',scope:'*'}],leaves,
   plBalances:new Map(balance==null?[]:[['12587',{allocated:balance,type:'PL'}]])}).people[0];
  return [...off.map(d=>p.days[d].mark),p.payableDays];
 };
 assert.deepEqual(run({work:['2026-11-08']}),['P','PH-P','A',25],'P before: paid');
 assert.deepEqual(run({leaves:[L(1,'2026-11-08','2026-11-08')]}),['L','A','A',24],'PL before, absent after: A');
 assert.deepEqual(run({leaves:[L(1,'2026-11-08','2026-11-08')],work:['2026-11-10']}),['L','PH-P','P',26],'PL before, P after: paid');
 assert.deepEqual(run({leaves:[L(1,'2026-11-08','2026-11-08'),L(2,'2026-11-10','2026-11-10')]}),['L','L','L',26],'PL both sides: PL from the balance');
 assert.deepEqual(run({leaves:[L(1,'2026-11-08','2026-11-08'),L(2,'2026-11-10','2026-11-10')],balance:null}),['A','A','A',23],'no balance: A');
 assert.deepEqual(run({leaves:[L(1,'2026-11-08','2026-11-10')]}),['L','L','L',26],'one PL over the PH: PL (5 Dec 2026)');
 assert.deepEqual(run({odStaff:[{number:'12587',from:'2026-11-08',to:'2026-11-08'}]}),['OD','PH-P','A',25],'OD is presence');
 assert.deepEqual(run({leaves:[L(1,'2026-11-08','2026-11-08')],listed:false}),['L','PH-P','A',25],'not on the list: paid leave still counts');
});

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

test('on the No-PH list: the PH not worked is A, the PH worked is P (one day, no PH day)',()=>{
 const r=roster(new Set(['7001','7002']));
 const worked=of(r,'7001'),absent=of(r,'7002'),other=of(r,'7003');
 assert.equal(worked.days['2026-11-09'].mark,'P');assert.equal(worked.days['2026-11-09'].phMark,'PH-W');assert.equal(worked.noPh,true);
 assert.deepEqual([worked.payableDays,worked.workingDays,worked.phDays,worked.totalDays,worked.phWorkedDays],[26,26,0,26,0]);
 assert.equal(absent.days['2026-11-09'].mark,'A');assert.equal(absent.days['2026-11-09'].phMark,'PH-P');assert.match(absent.days['2026-11-09'].note,/No-PH list/);
 assert.deepEqual([absent.payableDays,absent.workingDays,absent.phDays,absent.totalDays],[25,25,0,25]);
 assert.equal(other.days['2026-11-09'].mark,'PH-P','not on the list: unchanged');assert.equal(other.noPh,undefined);
 assert.deepEqual([other.payableDays,other.phDays],[26,1]);
});

test('salary pays the same as before for them: the roster now shows it',()=>{
 const master={scheme:'HPC',skill:'A'};
 const before=salaryLines(roster(new Set())),after=salaryLines(roster(new Set(['7001','7002'])));
 for(const number of ['7001','7002']){
  const was=salaryLine({master,roster:before.find(l=>l.number===number),month:'2026-11',noPh:true});
  const now=salaryLine({master,roster:after.find(l=>l.number===number),month:'2026-11',noPh:true});
  assert.deepEqual([now.earning,now.exGratia,now.toPay],[was.earning,was.exGratia,was.toPay],number);
 }
});

test('a holiday inside paid leave keeps its PL; other marks are untouched',()=>{
 const out=noPhDays({a:{mark:'L',holidayInLeave:true},b:{mark:'PH'},c:{mark:'P'},d:{mark:'OD'}});
 assert.deepEqual(Object.values(out).map(d=>d.mark),['L','A','P','OD']);
 assert.equal(out.c.noPh,undefined);
});

test('the server gives the roster the site\'s No-PH list',()=>{
 assert.match(readFileSync(new URL('../server.mjs',import.meta.url),'utf8'),/createFinalRoster\(\{pool,noPhFor:site=>payLists\.forSite\(site\)/);
 assert.match(readFileSync(new URL('../server/routes/final-roster.mjs',import.meta.url),'utf8'),/joinings:hr\.joinings,noPh[,}]/);
});

// OT days edited by HR on the Final Attendance Roster (owner, 6 Dec 2026: "OT kam karna hai ... mujhe edit karne ka option
// dijeye"; Final Roster date-wise, "HR seedha bina otp lakin ise mahine ke liye"). shared/roster-ot-edit.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {otEditMonth,otEditRefusal,editedOtDay,cardOtOf,OT_EDIT_MONTH_DEFAULT} from '../shared/roster-ot-edit.mjs';
import {buildRoster,salaryLines} from '../shared/final-roster.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const duty=(date,shift)=>({caliberCode:'CMPL8812',employeeName:'Ramesh Yadav',date,shift,site:'Majri OC',siteKey:'majri ob',logBooks:['VLB'],logBook:'VLB',trips:5,hours:8});
const november=Array.from({length:30},(_,i)=>'2026-11-'+String(i+1).padStart(2,'0'));
const roster=(otEdits=[])=>buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-06',locked:new Set(november),otEdits,
 people:[{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator'}],
 duties:[duty('2026-11-02','S1'),duty('2026-11-02','S2'),duty('2026-11-03','S1'),duty('2026-11-03','S2'),duty('2026-11-03','S3')]});

test('only one month is open for OT edits: November 2026 by default, moved or closed by the Azure setting',()=>{
 assert.equal(OT_EDIT_MONTH_DEFAULT,'2026-11');
 assert.equal(otEditMonth({}),'2026-11');
 assert.equal(otEditMonth({FINAL_ROSTER_OT_EDIT_MONTH:'2026-12'}),'2026-12');
 assert.equal(otEditMonth({FINAL_ROSTER_OT_EDIT_MONTH:'off'}),'');
});

test('OT can only be lowered, with a reason, on a driver\'s day of the open month',()=>{
 const day={mark:'P',ot:2};
 const ok={date:'2026-11-03',editMonth:'2026-11',category:'driver',day,reason:'Second shift was standby only'};
 assert.equal(otEditRefusal({...ok,ot:1}),'');
 assert.equal(otEditRefusal({...ok,ot:0}),'');
 assert.equal(otEditRefusal({...ok,ot:2}),'','back to the cards\' figure takes the edit back');
 assert.match(otEditRefusal({...ok,ot:3}),/only be lowered/);
 assert.match(otEditRefusal({...ok,ot:1,reason:'short'}),/reason/);
 assert.match(otEditRefusal({...ok,ot:0,date:'2026-12-03'}),/only for November 2026/);
 assert.match(otEditRefusal({...ok,ot:0,editMonth:''}),/cannot be edited now/);
 assert.match(otEditRefusal({...ok,ot:0,category:'staff'}),/driver/);
 assert.match(otEditRefusal({...ok,day:{mark:'P',ot:0},ot:0}),/no OT/);
});

test('the edit lowers the day, keeps the cards\' figure, and never raises it',()=>{
 const edited=editedOtDay({mark:'P',ot:2,note:'3 shifts'},{ot:1,reason:'Standby',name:'Site HR'});
 assert.deepEqual([edited.ot,edited.cardOt,cardOtOf(edited)],[1,2,2]);
 assert.match(edited.note,/OT 2 made 1 by Site HR: Standby/);
 assert.equal(editedOtDay({mark:'P',ot:1},{ot:1}).ot,1,'the same figure changes nothing');
 assert.equal(editedOtDay({mark:'P',ot:1},{ot:2}).ot,1,'never above the cards');
});

test('the roster and the salary read the edited OT',()=>{
 const before=roster().people[0];
 assert.equal(before.otDays,3,'2 Nov A + B = 1, 3 Nov A + B + C = 2');
 const after=roster([{number:'8812',date:'2026-11-03',ot:0,reason:'B and C were standby',name:'Office HR'}]);
 const [ramesh]=after.people;
 assert.equal(ramesh.otDays,1);
 assert.equal(ramesh.days['2026-11-03'].ot,0);
 assert.equal(ramesh.days['2026-11-03'].cardOt,2);
 assert.equal(ramesh.days['2026-11-03'].mark,'P','the day stays present');
 assert.equal(after.summary.otDays,1);
 assert.equal(salaryLines(after)[0].otDays,1);
});

test('the route, its access line, the re-run and the screen are wired',()=>{
 const route=read('../server/routes/final-roster.mjs');
 assert.match(route,/app\.post\('\/api\/final-roster\/ot-edit'/);
 assert.match(route,/CREATE TABLE IF NOT EXISTS mis_roster_ot_edits/);
 assert.match(route,/otEdits=await liveOtEdits/);
 assert.match(route,/SELECT 'o',NULL FROM mis_roster_ot_edits/,'counted among the fixes waiting for the re-run');
 assert.match(route,/seen\('o'/,'a re-run notices an OT edit made while it worked');
 assert.match(route,/kind:'ot'/);
 const pages=['Employee master'],login={permissions:{separateMisCredentials:true,misDesktopAccess:pages,misAccess:pages}};
 assert.equal(misRequestAllowed(login,{method:'POST',path:'/api/final-roster/ot-edit'}),true);
 assert.equal(misRequestAllowed(login,{method:'GET',path:'/api/final-roster/ot-edit'}),false);
 const screen=read('../src/final-roster.jsx');
 assert.match(screen,/function EditOt/);
 assert.match(screen,/\/api\/final-roster\/ot-edit/);
});

// Salary Tracker (owner, 2 Dec 2026): "keep a track on the November salary site wise ... upon clicking the site, it should
// show where it is standing right now. Is the user working? Are they facing any issues?" One line per site across his
// payroll Sr 1 to 13, read only, from what the payroll screens already keep. The rule is shared/salary-tracker.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {TRACKER_STEPS,CHAIN,daysFacts,siteSteps,siteLine,defaultTrackerMonth} from '../shared/salary-tracker.mjs';

const DAYS20=Array.from({length:20},(_,index)=>`2026-11-${String(index+1).padStart(2,'0')}`);
const ROLES={siteHr:['site.hr'],officeHr:['office.hr'],rhr:['rhr.wcl'],director:['director.one'],finance:['finance.wcl']};
const NOBODY={siteHr:[],officeHr:[],rhr:[],director:[],finance:[]};
const dayRows=(dates,level,status,updatedAt='2026-11-29T10:00:00.000Z')=>dates.map(date=>({date,level,status,updatedAt}));
const LOCKED_DAYS=daysFacts(dayRows(DAYS20,5,'locked'),DAYS20);
const LOCK_AT='2026-12-01T17:54:00.000Z';
const FINAL={by:'office.hr',name:'Office HR',at:'2026-11-30T10:00:00.000Z'};
const LOCKED_ROSTER={roster1:FINAL,roster2:FINAL,lockedAt:LOCK_AT,lockedBy:'Office HR',trail:[{action:'locked',by:'office.hr',name:'Office HR',at:LOCK_AT}]};
const facts=(over={})=>({site:'Majri OC',month:'2026-11',monthEnded:true,days:LOCKED_DAYS,
 roster:{roster1:null,roster2:null,lockedAt:null,lockedBy:'',trail:[]},sheets:[],
 holds:{onHold:0,byRhr:0,byDirector:0,bySystem:0,amount:0,released:0},
 bank:{files:[],waitingMain:{count:0,amount:0},waitingRelease:{count:0,amount:0}},
 adjustments:0,lastTrailAt:null,roles:ROLES,...over});
const sheet=(over={})=>({calcNo:'SC-0002',scheme:'HPC',schemeLabel:'HPC',status:'saved',savedBy:'Office HR',savedAt:'2026-12-01T17:55:00.000Z',rosterLockedAt:LOCK_AT,
 employees:707,toPay:14879936,sentBack:null,rhr:null,director:null,...over});
const stateOf=(steps,sr)=>steps.find(step=>step.sr===sr).state;
const stepOf=(steps,sr)=>steps.find(step=>step.sr===sr);

test('the thirteen Sr Nos carry the owner\'s titles and the page each is done on',()=>{
 assert.deepEqual(TRACKER_STEPS.map(step=>step.sr),[1,2,3,4,5,6,7,8,9,10,11,12,13]);
 assert.equal(TRACKER_STEPS[0].title,'Trip card attendance (drivers and operators)');
 assert.equal(TRACKER_STEPS[6].title,'Office HR calculates and saves');
 assert.equal(TRACKER_STEPS[11].title,'RHR releases held salaries only with a Director\'s OTP');
 assert.equal(TRACKER_STEPS[12].title,'Finance pays released hold salaries in a separate bank file');
 assert.deepEqual(TRACKER_STEPS.map(step=>step.page),['attendance-approval','final-attendance-roster','final-attendance-roster',...Array(10).fill('salary-processing')]);
 assert.deepEqual(CHAIN,[1,2,3,5,7,9,10,11,12,13],'Sr 4 sums up 9 and 10, Sr 6 is optional and Sr 8 follows Sr 7');
});

test('an empty site: nothing saved and nobody named stands at Sr 1, stopped',()=>{
 const empty=facts({days:daysFacts([],DAYS20),roles:NOBODY}),steps=siteSteps(empty),line=siteLine(empty);
 assert.equal(steps.length,13);
 assert.equal(stateOf(steps,1),'stop');
 assert.match(stepOf(steps,1).stops.join(' '),/No Site HR is named for this site/);
 assert.match(stepOf(steps,1).text,/0 of 20 days locked by the Directors/);
 assert.equal(stateOf(steps,2),'work','Roster 2 runs beside Roster 1');
 assert.equal(stateOf(steps,6),'optional');
 for(const sr of [3,4,5,7,8,9,10,11,12,13])assert.equal(stateOf(steps,sr),'none','Sr '+sr);
 assert.equal(line.standsAt.sr,1);
 assert.equal(line.steps.length,13);
 assert.equal(line.waitingWith,'Site (cards and batches) 20 days');
 assert.deepEqual(line.turn,['siteHr']);
 assert.equal(line.lastMovementAt,null);
 assert.match(line.stops.join(' '),/No Site HR is named/);
});

test('days: a date kept under two spellings counts once, at the higher level',()=>{
 const rows=[...dayRows(DAYS20.slice(0,17),1,'waiting'),...dayRows(DAYS20.slice(17),4,'waiting','2026-11-30T08:00:00.000Z'),
  {date:'2026-11-01',level:5,status:'locked',updatedAt:'2026-11-28T08:00:00.000Z'},{date:'2026-11-25',level:5,status:'locked',updatedAt:'2026-12-01T08:00:00.000Z'}];
 const days=daysFacts(rows,DAYS20);
 assert.deepEqual([days.total,days.locked,days.waiting[1],days.waiting[4],days.notStarted],[20,1,16,3,0]);
 assert.equal(days.lastAt,'2026-11-30T08:00:00.000Z','a date outside the roster\'s days is not counted');
 assert.equal(days.byDate.length,20);
 assert.deepEqual(days.byDate[0],{date:'2026-11-01',level:5,status:'locked'});
 const waiting=facts({days:daysFacts([...dayRows(DAYS20.slice(0,17),1,'waiting'),...dayRows(DAYS20.slice(17),4,'waiting')],DAYS20)});
 assert.equal(siteLine(waiting).waitingWith,'Site HR 17 days · Directors 3 days');
 assert.deepEqual(siteLine(waiting).turn,['siteHr','director']);
 assert.equal(stateOf(siteSteps(waiting),1),'work');
 assert.match(stepOf(siteSteps(waiting),1).text,/0 of 20 days locked by the Directors/);
 const mixed=daysFacts([...dayRows(DAYS20.slice(0,2),1,'sent_back'),...dayRows(DAYS20.slice(2,3),1,'unlocked'),...dayRows(DAYS20.slice(3,5),1,'not_ready')],DAYS20);
 assert.deepEqual([mixed.sentBack,mixed.unlocked,mixed.notReady,mixed.notStarted],[2,1,2,15]);
 assert.equal(siteLine(facts({days:mixed})).waitingWith,'Site (cards and batches) 20 days');
 const noDirector=facts({days:daysFacts(dayRows(DAYS20,4,'waiting'),DAYS20),roles:{...ROLES,director:[]}});
 assert.equal(stateOf(siteSteps(noDirector),1),'stop');
 assert.match(stepOf(siteSteps(noDirector),1).stops.join(' '),/No Directors is named|No Director is named/);
});

test('rosters and lock: Sr 1 to 3',()=>{
 const allLocked=facts();
 assert.equal(stateOf(siteSteps(allLocked),1),'work');
 assert.match(stepOf(siteSteps(allLocked),1).text,/All 20 days are locked\. Roster 1 is to be marked final by HR\./);
 assert.equal(siteLine(allLocked).waitingWith,'HR (mark Roster 1 final)');
 assert.deepEqual(siteLine(allLocked).turn,['officeHr']);
 assert.match(stepOf(siteSteps(facts({monthEnded:false})),1).text,/month has not ended/);

 const roster1=facts({roster:{roster1:FINAL,roster2:null,lockedAt:null,lockedBy:'',trail:[]}});
 assert.equal(stateOf(siteSteps(roster1),1),'done');
 assert.deepEqual([stepOf(siteSteps(roster1),1).by,stepOf(siteSteps(roster1),1).at],['Office HR',FINAL.at]);
 assert.deepEqual([siteLine(roster1).standsAt.sr,siteLine(roster1).waitingWith],[2,'HR (mark Roster 2 final)']);
 assert.equal(stateOf(siteSteps(roster1),3),'none');

 const both=facts({roster:{roster1:FINAL,roster2:FINAL,lockedAt:null,lockedBy:'',trail:[]}});
 assert.equal(stateOf(siteSteps(both),3),'work');
 assert.deepEqual([siteLine(both).standsAt.sr,siteLine(both).waitingWith],[3,'HR (Lock for salary)']);

 const locked=facts({roster:LOCKED_ROSTER});
 assert.deepEqual([1,2,3].map(sr=>stateOf(siteSteps(locked),sr)),['done','done','done']);
 assert.deepEqual([stateOf(siteSteps(locked),5),stateOf(siteSteps(locked),7)],['work','work']);
 assert.deepEqual([siteLine(locked).standsAt.sr,siteLine(locked).waitingWith],[5,'Office HR (salary master)']);

 const unlocked=facts({roster:{roster1:null,roster2:null,lockedAt:null,lockedBy:'',trail:[{action:'locked',by:'a',name:'A',at:LOCK_AT},{action:'unlocked',by:'a',name:'A',at:'2026-12-02T07:44:00.000Z',reason:'mis match attendence'}]}});
 assert.match(stepOf(siteSteps(unlocked),3).text,/Unlocked 1 time, last on 02-12-2026 .*mis match attendence/);
});

test('Sr 5: the salary master of a locked site, when it has been read',()=>{
 const missing=facts({roster:LOCKED_ROSTER,master:{payable:1041,noDetails:538,noBank:3}}),step=stepOf(siteSteps(missing),5);
 assert.equal(step.state,'stop');
 assert.match(step.stops.join(' '),/538 people with payable days have no usable salary master line/);
 const ready=stepOf(siteSteps(facts({roster:LOCKED_ROSTER,master:{payable:1041,noDetails:0,noBank:3}})),5);
 assert.equal(ready.state,'done');
 assert.match(ready.text,/1,041 people with payable days are on the salary master/);
 assert.match(ready.text,/3 without bank details/);
 assert.equal(stateOf(siteSteps(facts({master:{payable:0,noDetails:0,noBank:0}})),5),'none','nothing is read from a roster that is not locked');
 assert.equal(stepOf(siteSteps(facts()),6).text,'None entered (optional)');
 assert.equal(stepOf(siteSteps(facts({adjustments:4})),6).text,'4 entries for the month');
});

test('out-of-date sheet: saved before the roster was unlocked',()=>{
 const unlocked=facts({sheets:[sheet()]}),steps=siteSteps(unlocked);
 assert.equal(stateOf(steps,7),'stop');
 assert.match(stepOf(steps,7).stops.join(' '),/SC-0002 was saved before the roster was unlocked\. Office HR saves it again after the lock\./);
 assert.equal(stateOf(steps,9),'none','a sheet that must be saved again is not with RHR');
 assert.equal(siteLine(unlocked).standsAt.sr,1);
 const relocked=facts({roster:{...LOCKED_ROSTER,lockedAt:'2026-12-02T08:00:00.000Z'},sheets:[sheet()]});
 assert.equal(stateOf(siteSteps(relocked),7),'stop');
 assert.match(stepOf(siteSteps(relocked),7).stops.join(' '),/SC-0002 .* Office HR saves it again/);
 assert.deepEqual([siteLine(relocked).standsAt.sr,siteLine(relocked).waitingWith],[7,'Office HR']);
 const approved=facts({sheets:[sheet({status:'approved'})]});
 assert.notEqual(stateOf(siteSteps(approved),7),'stop','an approved sheet is opened again by a Director, not saved again');
});

test('sheets: each scheme has its own sheet and its own stage',()=>{
 const two=facts({roster:LOCKED_ROSTER,sheets:[sheet(),sheet({calcNo:'SC-0003',scheme:'FIX',schemeLabel:'Non-HPC',status:'rhr_passed',employees:334,toPay:3802948})]}),steps=siteSteps(two);
 assert.deepEqual([5,7,8].map(sr=>stateOf(steps,sr)),['done','done','done']);
 assert.match(stepOf(steps,7).text,/SC-0002 HPC · 707 employees · ₹1,48,79,936/);
 assert.match(stepOf(steps,7).text,/SC-0003 Non-HPC · 334 employees · ₹38,02,948/);
 assert.equal(stateOf(steps,9),'work');
 assert.match(stepOf(steps,9).text,/With RHR: SC-0002/);
 assert.equal(stateOf(steps,10),'work','the other sheet already waits for the Director');
 assert.equal(stateOf(steps,4),'work');
 assert.deepEqual([siteLine(two).standsAt.sr,siteLine(two).waitingWith],[9,'RHR · Directors']);
 assert.deepEqual(siteLine(two).turn,['rhr','director']);

 const one=facts({roster:LOCKED_ROSTER,sheets:[sheet()]});
 assert.equal(stateOf(siteSteps(one),7),'done','a site with one scheme saved is not told a scheme is missing');
 assert.deepEqual([stateOf(siteSteps(one),10),siteLine(one).waitingWith],['none','RHR']);

 const legacy=facts({roster:LOCKED_ROSTER,sheets:[sheet({calcNo:'SC-0001',scheme:'ALL',schemeLabel:'HPC and Non-HPC',status:'approved'})]});
 assert.deepEqual([4,9,10,11,12,13].map(sr=>stateOf(siteSteps(legacy),sr)),['done','done','done','done','done','done']);
 assert.equal(siteLine(legacy).standsAt,null);
 assert.equal(siteLine(legacy).waitingWith,'Nothing waits');
});

test('returned: a sheet sent back is Office HR\'s turn again',()=>{
 const back=facts({roster:LOCKED_ROSTER,sheets:[sheet({status:'returned',sentBack:{by:'RHR One',role:'RHR',at:'2026-12-02T05:00:00.000Z',remark:'check OT days of tipper drivers'}})]}),steps=siteSteps(back);
 assert.equal(stateOf(steps,7),'work');
 assert.match(stepOf(steps,7).text,/SC-0002 sent back to Office HR by RHR One: “check OT days of tipper drivers”/);
 assert.equal(stateOf(steps,9),'none');
 assert.deepEqual([siteLine(back).standsAt.sr,siteLine(back).waitingWith],[7,'Office HR']);
});

test('bank and holds: Sr 11 to 13',()=>{
 const approved={roster:LOCKED_ROSTER,sheets:[sheet({status:'approved'})]};
 const noFinance=facts({...approved,roles:{...ROLES,finance:[]},bank:{files:[],waitingMain:{count:2,amount:57360},waitingRelease:{count:0,amount:0}}});
 assert.equal(stateOf(siteSteps(noFinance),11),'stop');
 assert.match(stepOf(siteSteps(noFinance),11).stops.join(' '),/No Finance login is named for this site/);
 assert.deepEqual([siteLine(noFinance).standsAt.sr,siteLine(noFinance).waitingWith],[11,'Finance']);
 const waiting=facts({...approved,bank:{files:[],waitingMain:{count:2,amount:57360},waitingRelease:{count:0,amount:0}}});
 assert.equal(stateOf(siteSteps(waiting),11),'work');
 assert.match(stepOf(siteSteps(waiting),11).text,/2 salaries wait for the bank file · ₹57,360/);

 const file={fileNo:'BF-0001',kind:'main',calcNo:'SC-0002',employees:705,total:14800000,exportedBy:'Finance WCL',exportedAt:'2026-12-03T06:00:00.000Z'};
 const held=facts({...approved,bank:{files:[file],waitingMain:{count:0,amount:0},waitingRelease:{count:0,amount:0}},holds:{onHold:3,byRhr:1,byDirector:0,bySystem:2,amount:68000,released:0}});
 assert.equal(stateOf(siteSteps(held),11),'done');
 assert.match(stepOf(siteSteps(held),11).text,/BF-0001/);
 assert.equal(stateOf(siteSteps(held),12),'work');
 assert.match(stepOf(siteSteps(held),12).text,/3 salaries on hold · ₹68,000/);
 assert.equal(stateOf(siteSteps(held),13),'none');
 assert.deepEqual([siteLine(held).standsAt.sr,siteLine(held).waitingWith],[12,'RHR and Directors (release with OTP)']);
 assert.deepEqual(siteLine(held).turn,['rhr','director']);

 const released=facts({...approved,bank:{files:[file],waitingMain:{count:0,amount:0},waitingRelease:{count:1,amount:22780}},holds:{onHold:0,byRhr:0,byDirector:0,bySystem:0,amount:0,released:1}});
 assert.deepEqual([stateOf(siteSteps(released),12),stateOf(siteSteps(released),13)],['done','work']);
 assert.deepEqual([siteLine(released).standsAt.sr,siteLine(released).waitingWith],[13,'Finance']);

 const clear=facts({...approved,bank:{files:[file,{...file,fileNo:'RF-0001',kind:'release'}],waitingMain:{count:0,amount:0},waitingRelease:{count:0,amount:0}}});
 assert.equal(siteLine(clear).standsAt,null);
 assert.equal(siteLine(clear).waitingWith,'Nothing waits');
 assert.deepEqual(siteLine(clear).steps.filter(step=>step.state!=='done').map(step=>step.sr),[6],'only the optional Sr is not a tick');
});

test('last movement is the newest thing that happened on the month of the site',()=>{
 assert.equal(siteLine(facts()).lastMovementAt,'2026-11-29T10:00:00.000Z','the days');
 assert.equal(siteLine(facts({roster:LOCKED_ROSTER})).lastMovementAt,LOCK_AT,'the roster trail');
 assert.equal(siteLine(facts({roster:LOCKED_ROSTER,sheets:[sheet()]})).lastMovementAt,'2026-12-01T17:55:00.000Z','a save');
 assert.equal(siteLine(facts({roster:LOCKED_ROSTER,sheets:[sheet()],lastTrailAt:'2026-12-02T03:00:00.000Z'})).lastMovementAt,'2026-12-02T03:00:00.000Z','the salary trail');
});

test('the month the tracker opens on is the month before today, from November 2026',()=>{
 assert.equal(defaultTrackerMonth('2026-12-02'),'2026-11');
 assert.equal(defaultTrackerMonth('2026-11-15'),'2026-11');
 assert.equal(defaultTrackerMonth('2027-01-05'),'2026-12');
 assert.equal(defaultTrackerMonth('2027-03-31'),'2027-02');
});

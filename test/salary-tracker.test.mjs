// Salary Tracker (owner, 2 Dec 2026): "keep a track on the November salary site wise ... upon clicking the site, it should
// show where it is standing right now. Is the user working? Are they facing any issues?" One line per site across his
// payroll Sr 1 to 13, read only, from what the payroll screens already keep. The rule is shared/salary-tracker.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {monthLabel} from '../shared/final-roster.mjs';
import {TRACKER_STEPS,STATE_LABEL,trackerStamp,CHAIN,daysFacts,siteSteps,siteLine,defaultTrackerMonth,SIGNED_IN_MINUTES,PROBLEM_DAYS,PAYROLL_PATHS,siteRoles,trackerSites,peopleRows,problemSite,requestWords,siteProblems,
 trailWords,idleWords,dayBox} from '../shared/salary-tracker.mjs';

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

// The salary master of a locked site as Salary Processing judges it: [working, incomplete, without bank] per scheme, the
// people with payable days and no scheme, and HR Pulse's warning while its details are still being read.
const WARMING='HR Pulse\'s salary details are being read. Until they arrive the salary master is counted as it is saved.';
const master=(hpc=[0,0,0],fix=[0,0,0],noScheme=0,hrWarning='')=>({schemes:{HPC:{working:hpc[0],incomplete:hpc[1],noBank:hpc[2]},FIX:{working:fix[0],incomplete:fix[1],noBank:fix[2]}},noScheme,hrWarning});
const BANK_FILE={fileNo:'BF-0001',kind:'main',calcNo:'SC-0002',employees:705,total:14800000,exportedBy:'Finance WCL',exportedAt:'2026-12-03T06:00:00.000Z'};
const PAID={roster:LOCKED_ROSTER,sheets:[sheet({status:'approved',rhr:{by:'RHR West',at:'2026-12-02T04:00:00.000Z'},director:{by:'Director One',at:'2026-12-02T09:00:00.000Z'}})],
 bank:{files:[BANK_FILE],waitingMain:{count:0,amount:0},waitingRelease:{count:0,amount:0}}};

test('Sr 5: the salary master of a locked site is judged scheme by scheme, as Salary Processing saves',()=>{
 const ready=stepOf(siteSteps(facts({roster:LOCKED_ROSTER,master:master([707,0,3],[334,0,0])})),5);
 assert.deepEqual([ready.state,ready.stops],['done',[]]);
 assert.equal(ready.text,'1,041 people have payable days in the locked roster: HPC 707, Non-HPC 334. 3 without bank details (their salary goes on hold at approval).');

 // Non-HPC has people whose line cannot be used and no sheet: Salary Processing refuses its save, so that is a stop.
 const blocked=facts({roster:LOCKED_ROSTER,master:master([707,0,3],[334,12,0])}),step=stepOf(siteSteps(blocked),5);
 assert.equal(step.state,'stop');
 assert.deepEqual(step.stops,['Non-HPC: 12 people with payable days have no usable salary master line. Office HR completes the salary master before Non-HPC can be saved.']);
 assert.deepEqual([siteLine(blocked).standsAt.sr,siteLine(blocked).waitingWith,siteLine(blocked).turn],[5,'Office HR (salary master)',['officeHr']]);
 // The other scheme is not held up by it: HPC can be calculated and saved.
 assert.deepEqual([stateOf(siteSteps(blocked),7),stepOf(siteSteps(blocked),7).text],['work','Office HR calculates the salary and saves it.']);

 const one=stepOf(siteSteps(facts({roster:LOCKED_ROSTER,master:master([1,1,0])})),5);
 assert.equal(one.text,'1 person has payable days in the locked roster: HPC 1, Non-HPC 0.');
 assert.deepEqual(one.stops,['HPC: 1 person with payable days has no usable salary master line. Office HR completes the salary master before HPC can be saved.']);
 assert.equal(stepOf(siteSteps(facts({roster:LOCKED_ROSTER,master:master()})),5).text,'Nobody has payable days in the locked roster.');

 // A scheme that already has its sheet was saved with every one of its people on the master: a line broken later stops nothing.
 const later=facts({roster:LOCKED_ROSTER,sheets:[sheet()],master:master([707,4,0])});
 assert.deepEqual([stateOf(siteSteps(later),5),stepOf(siteSteps(later),5).stops],['done',[]]);

 assert.equal(stateOf(siteSteps(facts({master:master([5,5,0])})),5),'none','nothing is read from a roster that is not locked');
 assert.equal(stateOf(siteSteps(facts({roster:LOCKED_ROSTER,sheets:[sheet()]})),5),'done','a caller that did not read the master: a saved sheet tells it');
 assert.equal(stepOf(siteSteps(facts()),6).text,'None entered (optional)');
 assert.equal(stepOf(siteSteps(facts({adjustments:4})),6).text,'4 entries for the month');
});

test('a scheme with people to pay and no sheet keeps the site with Office HR: it is never told as complete',()=>{
 // HPC is saved, approved and paid; Non-HPC has 334 people with payable days and was never saved.
 const half=facts({...PAID,master:master([707,0,3],[334,0,0])}),steps=siteSteps(half),line=siteLine(half);
 assert.equal(stateOf(steps,7),'work');
 assert.equal(stepOf(steps,7).text,'SC-0002 HPC · 707 employees · ₹1,48,79,936. Not saved yet: Non-HPC (334 people with payable days).');
 assert.deepEqual([line.standsAt.sr,line.waitingWith,line.turn],[7,'Office HR',['officeHr']]);
 assert.deepEqual([4,8,9,10].map(sr=>stateOf(steps,sr)),['work','none','work','work'],'the approvals are not complete while a scheme is still to come');
 assert.equal(stepOf(steps,9).text,'RHR has passed SC-0002. Not saved yet: Non-HPC.');
 assert.equal(stepOf(steps,10).text,'Approved for payment: SC-0002. Not saved yet: Non-HPC.');
 assert.equal(stepOf(steps,4).text,'SC-0002 approved. Not saved yet: Non-HPC.');
 // The same site when Non-HPC has nobody to pay is complete, and so is a month paid from one calculation of both schemes.
 assert.equal(siteLine(facts({...PAID,master:master([707,0,3])})).standsAt,null);
 const both=facts({...PAID,sheets:[sheet({status:'approved',scheme:'ALL',schemeLabel:'HPC + Non-HPC'})],master:master([707,0,0],[334,0,0])});
 assert.equal(siteLine(both).standsAt,null);
 assert.equal(stateOf(siteSteps(both),7),'done');
});

test('one scheme stopped on the salary master does not hide the other scheme\'s sheet with RHR or the Director',()=>{
 const mixed=facts({roster:LOCKED_ROSTER,sheets:[sheet()],master:master([707,0,3],[334,12,0])}),steps=siteSteps(mixed),line=siteLine(mixed);
 assert.deepEqual([5,7,9,10].map(sr=>stateOf(steps,sr)),['stop','work','work','none']);
 assert.equal(stepOf(steps,9).text,'With RHR: SC-0002.');
 assert.deepEqual([line.standsAt.sr,line.standsAt.state,line.waitingWith,line.turn],[5,'stop','Office HR (salary master) · RHR',['officeHr','rhr']]);
 const passed=facts({roster:LOCKED_ROSTER,sheets:[sheet({status:'rhr_passed'})],master:master([707,0,3],[334,0,0])});
 assert.deepEqual([siteLine(passed).standsAt.sr,siteLine(passed).waitingWith,siteLine(passed).turn],[7,'Office HR · Directors',['officeHr','director']]);
 assert.equal(stepOf(siteSteps(passed),9).text,'RHR has passed SC-0002. Not saved yet: Non-HPC.');
 // A sheet to be saved again is not with RHR, whatever else moves.
 const back=facts({roster:LOCKED_ROSTER,sheets:[sheet({status:'returned',sentBack:{by:'RHR One',role:'RHR',at:'2026-12-02T05:00:00.000Z',remark:'check'}}),sheet({calcNo:'SC-0003',scheme:'FIX',schemeLabel:'Non-HPC',status:'rhr_passed'})]});
 assert.deepEqual([7,9,10].map(sr=>stateOf(siteSteps(back),sr)),['work','work','work']);
 assert.equal(stepOf(siteSteps(back),9).text,'RHR has passed SC-0003. To be saved again: SC-0002.');
 assert.deepEqual([siteLine(back).standsAt.sr,siteLine(back).waitingWith],[7,'Office HR · Directors']);
});

test('people with payable days and no scheme are told at every stage; they stop nothing but their own salary',()=>{
 const note='9 people with payable days have no scheme (HPC or Non-HPC) in the salary master. No salary is calculated for them until Office HR chooses one.';
 const some=facts({...PAID,master:master([707,0,0],[0,0,0],9)}),steps=siteSteps(some),line=siteLine(some);
 assert.deepEqual([stateOf(steps,5),stepOf(steps,5).stops],['done',[note]]);
 assert.equal(stepOf(steps,5).text,'716 people have payable days in the locked roster: HPC 707, Non-HPC 0, no scheme 9.');
 assert.deepEqual([line.standsAt,line.stops],[null,[note]],'everybody on a sheet is paid, and the nine are still told');
 // Nobody has a scheme: no scheme can be saved at all, and that is a stop.
 const none=facts({roster:LOCKED_ROSTER,master:master([0,0,0],[0,0,0],1)});
 assert.deepEqual([stateOf(siteSteps(none),5),siteLine(none).standsAt.sr],['stop',5]);
 assert.deepEqual(stepOf(siteSteps(none),5).stops,['1 person with payable days has no scheme (HPC or Non-HPC) in the salary master. No salary is calculated for them until Office HR chooses one.']);
});

test('while HR Pulse\'s details are still being read, nothing is called stopped or complete on a count they may change',()=>{
 const warming=facts({roster:LOCKED_ROSTER,master:master([700,7,0],[334,12,0],3,WARMING)}),step=stepOf(siteSteps(warming),5);
 assert.deepEqual([step.state,step.stops],['work',[]]);
 assert.equal(step.text,'1,037 people have payable days in the locked roster: HPC 700, Non-HPC 334, no scheme 3. '+WARMING);
 assert.equal(siteLine(warming).standsAt.sr,5);
 const paid=facts({...PAID,master:master([707,0,0],[0,0,0],2,WARMING)});
 assert.deepEqual([siteLine(paid).standsAt.sr,siteLine(paid).stops],[5,[]]);
 // With every person on a saved line there is nothing HR Pulse could change.
 assert.equal(stateOf(siteSteps(facts({roster:LOCKED_ROSTER,master:master([707,0,0],[334,0,0],0,WARMING)})),5),'done');
});

test('a day opened again after the rosters were marked final: the lock is refused, and Sr 3 says who holds the day',()=>{
 const rows=[...dayRows(DAYS20.slice(0,17),5,'locked'),...dayRows(DAYS20.slice(17,18),1,'unlocked'),...dayRows(DAYS20.slice(18),4,'waiting')];
 const reopened=facts({days:daysFacts(rows,DAYS20),roster:{roster1:FINAL,roster2:FINAL,lockedAt:null,lockedBy:'',trail:[]}}),steps=siteSteps(reopened),line=siteLine(reopened);
 assert.equal(stateOf(steps,3),'stop');
 assert.equal(stepOf(steps,3).text,'Both rosters are final.');
 assert.deepEqual(stepOf(steps,3).stops,['3 days are not locked by the Directors (opened again after the rosters were marked final). Lock for salary is refused until every day is locked again.']);
 assert.deepEqual([line.standsAt.sr,line.standsAt.state,line.waitingWith,line.turn],[3,'stop','Site (cards and batches) 1 day · Directors 2 days',['siteHr','director']]);
 const oneDay=facts({days:daysFacts([...dayRows(DAYS20.slice(0,19),5,'locked'),...dayRows(DAYS20.slice(19),1,'unlocked')],DAYS20),roster:{roster1:FINAL,roster2:FINAL,lockedAt:null,lockedBy:'',trail:[]}});
 assert.match(stepOf(siteSteps(oneDay),3).stops[0],/^1 day is not locked by the Directors /);
 // Locked for salary already: a snapshot is what payroll reads, so nothing is stopped.
 assert.equal(stateOf(siteSteps(facts({days:daysFacts(rows,DAYS20),roster:LOCKED_ROSTER})),3),'done');
});

test('a rupee figure is told only where it adds up more than one person\'s pay',()=>{
 const approved={roster:LOCKED_ROSTER,sheets:[sheet({status:'approved',employees:1,toPay:22780})]};
 const one=facts({...approved,bank:{files:[{...BANK_FILE,kind:'release',fileNo:'RF-0001',employees:1,total:22780}],waitingMain:{count:1,amount:22780},waitingRelease:{count:1,amount:22780}},
  holds:{onHold:1,byRhr:1,byDirector:0,bySystem:0,amount:22780,released:0}}),steps=siteSteps(one);
 assert.equal(stepOf(steps,7).text,'SC-0002 HPC · 1 employee');
 assert.equal(stepOf(steps,11).text,'1 salary waits for the bank file.');
 assert.equal(stepOf(steps,12).text,'1 salary on hold (1 by RHR). RHR releases each with a Director\'s OTP.');
 assert.equal(stepOf(steps,13).text,'1 salary waits for the bank file. Exported: RF-0001 · 1 salary.');
 assert.ok(!JSON.stringify(steps).includes('22,780'),'one person\'s pay is nowhere in the answer');
 const two=siteSteps(facts({...approved,sheets:[sheet({status:'approved',employees:2,toPay:57360})],bank:{files:[],waitingMain:{count:2,amount:57360},waitingRelease:{count:0,amount:0}},
  holds:{onHold:2,byRhr:2,byDirector:0,bySystem:0,amount:45560,released:0}}));
 assert.match(stepOf(two,7).text,/2 employees · ₹57,360/);
 assert.match(stepOf(two,11).text,/^2 salaries wait for the bank file · ₹57,360\./);
 assert.match(stepOf(two,12).text,/^2 salaries on hold · ₹45,560 \(2 by RHR\)\./);
});

test('out-of-date sheet: saved before the roster was unlocked',()=>{
 const unlocked=facts({sheets:[sheet()]}),steps=siteSteps(unlocked);
 assert.equal(stateOf(steps,7),'stop');
 // The words of Sr 1 of the Payroll Dashboard for the same sheet ("out of date, to be saved again"): one page, one wording.
 assert.deepEqual(stepOf(steps,7).stops,['SC-0002 is out of date, to be saved again by Office HR after the lock: it was saved before the roster was unlocked.']);
 assert.equal(stateOf(steps,9),'none','a sheet that must be saved again is not with RHR');
 assert.equal(siteLine(unlocked).standsAt.sr,1);
 const relocked=facts({roster:{...LOCKED_ROSTER,lockedAt:'2026-12-02T08:00:00.000Z'},sheets:[sheet()]});
 assert.equal(stateOf(siteSteps(relocked),7),'stop');
 assert.deepEqual(stepOf(siteSteps(relocked),7).stops,['SC-0002 is out of date, to be saved again by Office HR: it was saved before the roster was unlocked and locked again.']);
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

// ---- People, problems and who may see the tracker ----
const APPROVERS=[{level:1,scope:'Majri OC',login:'Site.HR'},{level:2,scope:'WCL',login:'office.hr'},{level:3,scope:'WCL',login:'rhr.wcl'},{level:4,scope:'*',login:'mohitchadda'},
 {level:4,scope:'NCL',login:'director.ncl'},{level:2,scope:'Jayant OC',login:'office.ncl'}];
const FINANCE=[{level:5,scope:'WCL',login:'finance.wcl'}];

test('roles: the people of a site, the named RHR and Directors counted once, Finance by its own list',()=>{
 const roles=siteRoles({approvers:APPROVERS,finance:FINANCE,site:'Majri OC'});
 assert.deepEqual(roles.siteHr,['site.hr']);
 assert.deepEqual(roles.officeHr,['office.hr']);
 assert.deepEqual(roles.rhr,['rhr.wcl','vinodpinjarkar','viratsingh','rohitkarade']);
 assert.deepEqual(roles.director,['mohitchadda','manishchadda','rahulchadda'],'a Level 4 approver who is also named is one Director');
 assert.deepEqual(roles.finance,['finance.wcl']);
 assert.deepEqual(roles.approval,{siteHr:['site.hr'],officeHr:['office.hr'],rhr:['rhr.wcl'],director:['mohitchadda']},'the levels of Attendance Approval alone');
 const jayant=siteRoles({approvers:APPROVERS,finance:FINANCE,site:'Jayant OC'});
 assert.deepEqual([jayant.siteHr,jayant.officeHr,jayant.finance],[[],['office.ncl'],[]]);
 assert.deepEqual(jayant.approval.director,['mohitchadda','director.ncl']);
});

test('Sr 1 looks at the approvers of the attendance levels, not at the named salary Directors',()=>{
 const roles=siteRoles({approvers:[{level:1,scope:'Majri OC',login:'site.hr'}],finance:[],site:'Majri OC'});
 assert.ok(roles.director.length>0,'the named Directors are Directors of the salary sheet everywhere');
 const stuck=facts({days:daysFacts(dayRows(DAYS20,4,'waiting'),DAYS20),roles}),step=stepOf(siteSteps(stuck),1);
 assert.equal(step.state,'stop');
 assert.match(step.stops.join(' '),/No Director is named for this site on Masters › Attendance Approval \(Trip Cards\); 20 days wait there\./);
 const fine=facts({days:daysFacts(dayRows(DAYS20,1,'waiting'),DAYS20),roles});
 assert.equal(stateOf(siteSteps(fine),1),'work');
});

test('who may see: administrators, Directors and RHR, each for their own sites',()=>{
 const SITES=['Sasti OC','Majri OC','Jayant OC'],see=(login,administrator=false)=>trackerSites({sites:SITES,approvers:APPROVERS,login,administrator});
 assert.deepEqual(see('someone',true),SITES);
 assert.deepEqual(see('rhr.wcl'),['Sasti OC','Majri OC']);
 assert.deepEqual(see('director.ncl'),['Jayant OC']);
 assert.deepEqual(see('MohitChadda'),SITES,'a named Director');
 assert.deepEqual(see('viratsingh'),SITES,'a named RHR');
 assert.deepEqual(see('office.hr'),[],'Level 2 does not see the tracker');
 assert.deepEqual(see('site.hr'),[]);
 assert.deepEqual(see(''),[]);
});

test('people: one line per login, whose turn it is, signed in now, last payroll action and problems',()=>{
 const roles={siteHr:['site.hr'],officeHr:['office.hr','both'],rhr:['both'],director:['mohitchadda'],finance:[],approval:{siteHr:['site.hr'],officeHr:[],rhr:[],director:[]}};
 const rows=peopleRows({roles,turn:['officeHr'],names:new Map([['site.hr','Site HR One'],['office.hr','Anoop Paul'],['both','Zed Both'],['admin.one','Admin One']]),
  sessions:new Map([['office.hr',{lastSeenAt:'2026-12-02T10:00:00.000Z',signedIn:true}],['site.hr',{lastSeenAt:'2026-12-01T10:00:00.000Z',signedIn:false}]]),
  actions:[{login:'office.hr',what:'Marked Roster 1 final',at:'2026-11-30T10:00:00.000Z'},{login:'Office.HR',what:'Salary calculation saved for approval',at:'2026-12-01T17:55:00.000Z'},
   {login:'admin.one',what:'Locked the roster for salary',at:'2026-12-01T17:54:00.000Z'},{login:'',what:'Batch reopened',at:'2026-12-02T00:00:00.000Z'}],
  problems:[{id:1,login:'office.hr'},{id:2,login:'office.hr'},{id:3,login:'site.hr'},{id:4,login:'stranger'}]});
 assert.deepEqual(rows.map(row=>row.login),['site.hr','office.hr','both','mohitchadda','admin.one','stranger'],'Site HR, Office HR, RHR, Directors, Finance, then others who acted here');
 assert.deepEqual(rows.map(row=>row.roles),[['Site HR'],['Office HR'],['Office HR','RHR'],['Director'],['Other login'],['Other login']]);
 assert.deepEqual(rows.map(row=>row.turn),[false,true,true,false,false,false]);
 assert.deepEqual(rows.map(row=>row.name),['Site HR One','Anoop Paul','Zed Both','mohitchadda','Admin One','stranger']);
 assert.deepEqual(rows[1].lastAction,{what:'Salary calculation saved for approval',at:'2026-12-01T17:55:00.000Z'});
 assert.equal(rows[0].lastAction,null);
 assert.deepEqual([rows[1].signedIn,rows[1].lastSeenAt],[true,'2026-12-02T10:00:00.000Z']);
 assert.deepEqual([rows[0].signedIn,rows[0].lastSeenAt],[false,'2026-12-01T10:00:00.000Z']);
 assert.deepEqual([rows[3].signedIn,rows[3].lastSeenAt],[false,null]);
 assert.deepEqual(rows.map(row=>row.problems),[1,2,0,0,0,1]);
 assert.deepEqual([SIGNED_IN_MINUTES,PROBLEM_DAYS],[15,7]);
});

test('problems: the refused and failed payroll actions of a site, with the message the person saw',()=>{
 const named=site=>[{field:'site',before:'',after:site},{field:'month',before:'',after:'2026-11'}];
 const EVENTS=[
  {id:11,at:'2026-12-02T05:00:00.000Z',login:'Office.HR',name:'Anoop Paul',method:'POST',path:'/api/salary/save',reason:'538 people with payable days have no salary master line.',status:409,changedFields:named('Majri OC')},
  {id:12,at:'2026-12-02T06:00:00.000Z',login:'office.hr',name:'',method:'GET',path:'/api/salary/calculate',reason:'HTTP 504',status:504,changedFields:[]},
  {id:13,at:'2026-12-02T07:00:00.000Z',login:'office.hr',name:'Anoop Paul',method:'POST',path:'/api/final-roster/lock',reason:'Roster 2 is not final.',status:409,changedFields:named('Sasti OC')},
  {id:14,at:'2026-12-02T08:00:00.000Z',login:'',name:'',method:'POST',path:'/api/salary/save',reason:'Sign in again.',status:401,changedFields:named('Majri OC')},
  {id:15,at:'2026-12-02T09:00:00.000Z',login:'admin.one',name:'Admin One',method:'POST',path:'/api/salary/save',reason:'The roster is not locked.',status:409,changedFields:named('Majri OC')},
  {id:16,at:'2026-12-02T09:30:00.000Z',login:'stranger',name:'Stranger',method:'GET',path:'/api/salary/review',reason:'Not given to your login.',status:403,changedFields:[]},
 ];
 const rows=siteProblems(EVENTS,{site:'Majri OC',logins:['office.hr','site.hr'],names:new Map([['office.hr','Anoop Paul']])});
 assert.deepEqual(rows.map(row=>row.id),[15,12,11],'newest first; another site, no actor, and an outsider naming no site are left out');
 assert.deepEqual(rows[2],{id:11,at:'2026-12-02T05:00:00.000Z',login:'office.hr',name:'Anoop Paul',what:'Save the salary calculation',status:409,
  message:'538 people with payable days have no salary master line.',siteNamed:true});
 assert.deepEqual([rows[1].what,rows[1].message,rows[1].siteNamed,rows[1].name],['Calculate the salary','HTTP 504',false,'Anoop Paul']);
 assert.deepEqual([rows[0].login,rows[0].name,rows[0].siteNamed],['admin.one','Admin One',true],'whoever was refused on this site is told');
 assert.equal(problemSite(EVENTS[0]),'Majri OC');
 assert.equal(problemSite(EVENTS[1]),'');
 assert.equal(problemSite({changedFields:'not a list'}),'');
 assert.deepEqual(siteProblems(null,{site:'Majri OC',logins:[]}),[]);
});

test('plain words for a payroll request and for a trail entry',()=>{
 assert.equal(requestWords('POST','/api/salary/save'),'Save the salary calculation');
 assert.equal(requestWords('post','/api/final-roster/lock/'),'Lock the roster for salary');
 assert.equal(requestWords('POST','/api/attendance-approval/act'),'Approve or send back a day');
 assert.equal(requestWords('DELETE','/api/final-roster/holidays/14'),'Ask for the OTP to remove a public holiday');
 assert.equal(requestWords('GET','/api/salary/something-new'),'GET /api/salary/something-new');
 assert.equal(trailWords('approved','salary'),'Approved by the Director');
 assert.equal(trailWords('approved','day'),'Approved a day');
 assert.equal(trailWords('unlocked','roster'),'Unlocked the roster with a Director\'s OTP');
 assert.equal(trailWords('roster1-final','roster'),'Marked Roster 1 final');
 assert.equal(trailWords('never-heard-of','salary'),'never-heard-of');
 assert.deepEqual(PAYROLL_PATHS,['/api/attendance-approval','/api/final-roster','/api/salary']);
});

// ---- The screen ----
const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');

test('the screen opens as ?page=salary-tracker, like the other payroll pages HR Pulse links to',()=>{
 const main=source('src/main.jsx'),nav=source('src/mis-navigation.mjs');
 assert.ok(main.includes('const SalaryTracker=createLazyFeature(()=>import("./salary-tracker.jsx"),undefined,{loadingLabel:"Loading Salary Tracker…"});'));
 assert.ok(main.includes("if(name==='Salary Tracker')return Boolean(session?.token);"));
 assert.ok(main.includes("renderedActive==='Salary Tracker' ? (<SalaryTracker session={session} ReportSection={ReportSection}/>)"));
 assert.ok(nav.includes("'salary-tracker':'Salary Tracker'"));
 assert.match(source('AGENTS.md'),/^# Salary Tracker$/m);
});

test('the screen only reads, and is drawn in the report steps',()=>{
 const page=source('src/salary-tracker.jsx'),css=source('src/salary-tracker.css');
 assert.match(page,/export default function SalaryTracker\(\{session,ReportSection,fetcher=fetch,embedded=false,month:pageMonth='',active=true\}\)/);
 assert.doesNotMatch(page,/method\s*:/,'the tracker sends no request that changes anything');
 assert.match(page,/\/api\/salary\/tracker\?month=/);
 assert.match(page,/\/api\/salary\/tracker\/site\?site=/);
 for(const title of ['`Step 1 · Sites · ','`Step 2 · ${site} · Where it stands','`Step 2 · ${site} · People','`Step 2 · ${site} · Problems faced','`Step 3 · '])assert.ok(page.includes(title),title);
 assert.equal(page.split("'report-row-picked'").length>=3,true,'the pressed site and the pressed person stay marked');
 assert.match(page,/Signed in now/);
 assert.doesNotMatch(page,/is working|working now/i,'a signed-in browser is not called working');
 assert.match(page,/href=\{'\/\?page='\+/,'each Sr links to the screen where the work is done');
 for(const state of ['done','work','stop','none','optional'])assert.ok(css.includes('.st-box.st-'+state),state);
 assert.doesNotMatch(css,/overflow-x\s*:\s*(auto|scroll)/,'Step 1 fits the screen; it does not scroll sideways');
 assert.match(page,/import \{[^}]*\bidleWords\b[^}]*\bdayBox\b[^}]*\} from '\.\.\/shared\/salary-tracker\.mjs'/,'the screen draws with the tested rule, it keeps no rule of its own');
});

test('idle time is told in days and hours, up to the moment the tracker was read',()=>{
 assert.equal(idleWords('2026-12-01T00:00:00.000Z','2026-12-03T05:30:00.000Z'),'idle 2 d 5 h');
 assert.equal(idleWords('2026-12-02T00:00:00.000Z','2026-12-02T05:10:00.000Z'),'idle 5 h');
 assert.equal(idleWords('2026-12-02T00:00:00.000Z','2026-12-02T00:20:30.000Z'),'idle 20 min');
 assert.equal(idleWords(null,'2026-12-02T00:20:30.000Z'),'');
 assert.equal(idleWords('2026-12-03T00:00:00.000Z','2026-12-02T00:00:00.000Z'),'','a movement after the read is not idle time');
});

test('a day of the month is coloured by who holds it',()=>{
 assert.deepEqual(dayBox({date:'2026-11-01',level:5,status:'locked'}),{state:'done',words:'Locked by the Directors'});
 assert.deepEqual(dayBox({date:'2026-11-02',level:3,status:'waiting'}),{state:'work',words:'Waits with RHR'});
 assert.deepEqual(dayBox({date:'2026-11-02',level:4,status:'waiting'}),{state:'work',words:'Waits with Directors'});
 assert.deepEqual(dayBox({date:'2026-11-03',level:1,status:'sent_back'}),{state:'stop',words:'Sent back to the site'});
 assert.deepEqual(dayBox({date:'2026-11-04',level:1,status:'unlocked'}),{state:'work',words:'Opened again with a Director\'s OTP, for a correction at the site'});
 assert.deepEqual(dayBox({date:'2026-11-05',level:1,status:'not_ready'}),{state:'none',words:'A batch of the day is still open at the site'});
 assert.deepEqual(dayBox({date:'2026-11-06',level:0,status:'none'}),{state:'none',words:'No batch of trip cards yet'});
 assert.deepEqual(dayBox(null),{state:'none',words:'No batch of trip cards yet'});
});

// Draws the real screen with a stand-in table. state: the values of its useState calls, in order
// (month, list, detail, site, person, busy, reading, error). runEffects: also run its effect, to see what it asks for.
async function drawTracker(props,state=[],{runEffects=false}={}){
 const file=source('src/salary-tracker.jsx').replace(/^import .*;\r?\n/gm,'').replace(/^export default function/gm,'function').replace(/^export /gm,'');
 const {code}=await transformWithOxc(file,'salary-tracker.jsx',{jsx:{runtime:'classic'}});
 const ReportSection=({title,rows,columns,emptyMessage})=>React.createElement('section',{'data-title':title},React.createElement('h2',null,title),
  React.createElement('table',null,React.createElement('tbody',null,rows.length?rows.map((row,i)=>React.createElement('tr',{key:i},columns.map(column=>React.createElement('td',{key:column.key},column.render?column.render(row):String(column.value(row)??''))))):React.createElement('tr',null,React.createElement('td',null,emptyMessage)))));
 let slot=0;const useState=initial=>{const value=state[slot++]??(typeof initial==='function'?initial():initial);return [value,()=>{}];};
 const env={React,useMemo:fn=>fn(),useState,useRef:value=>({current:value}),useEffect:fn=>{if(runEffects)fn();},TRACKER_STEPS,STATE_LABEL,defaultTrackerMonth,trackerStamp,idleWords,dayBox,monthLabel};
 const Tracker=new Function(...Object.keys(env),code+';return SalaryTracker;')(...Object.values(env));
 slot=0;return renderToStaticMarkup(React.createElement(Tracker,{session:{token:'t-1'},ReportSection,...props}));
}
const OVERVIEW={month:'2026-11',monthLabel:'November 2026',range:{from:'2026-11-01',to:'2026-11-30',closesOn:''},readAt:'2026-12-02T13:30:00.000Z',steps:TRACKER_STEPS,
 sites:[{...siteLine({site:'Majri OC',days:daysFacts([],DAYS20),roles:ROLES}),region:'WCL',signedIn:1,signedInNames:['Office HR'],people:5,problems24h:2}]};

test('on its own page the tracker has its heading and its month picker',async()=>{
 const html=await drawTracker({},['2026-11',OVERVIEW]);
 assert.match(html,/^<section class="caliber-recheck attendance-masters salary-tracker">/);
 assert.match(html,/<h1>Salary Tracker<\/h1>/);
 assert.match(html,/<input type="month"[^>]*value="2026-11"/);
 assert.match(html,/Step 1 · Sites · November 2026/);
 assert.match(html,/Majri OC/);
 assert.match(html,/Read at 02-12-2026 19:00/);
});

test('what is still to be put right is counted on the site line, also when every step is done',async()=>{
 const base=OVERVIEW.sites[0],note='1 person with payable days has no scheme (HPC or Non-HPC) in the salary master.';
 const html=await drawTracker({},['2026-11',{...OVERVIEW,sites:[{...base,standsAt:{sr:7,title:'Salary calculation',state:'work'},waitingWith:'Office HR',stops:[note]},
  {...base,site:'Sasti OC',standsAt:null,waitingWith:'Nothing waits',stops:[note,'A second thing.']}]}]);
 assert.match(html,/Office HR<span class="cr-sub st-stop-text" title="1 person[^"]*">1 to fix<\/span>/);
 assert.match(html,/Every step is done · 2 to fix/,'a site with every step done is not called complete while something is to be put right');
 assert.doesNotMatch(html,/\d stops?</,'a note under a finished step is not called a stop');
 const clean=await drawTracker({},['2026-11',{...OVERVIEW,sites:[{...base,standsAt:null,waitingWith:'Nothing waits',stops:[]}]}]);
 assert.match(clean,/Every step is complete/);
 assert.doesNotMatch(clean,/to fix/);
});

test('inside the Payroll Dashboard it has no heading or month picker of its own and follows the page\'s month',async()=>{
 const asked=[],fetcher=(url,options)=>{asked.push({url,options});return Promise.resolve({ok:true,json:async()=>({})});};
 const html=await drawTracker({embedded:true,month:'2026-12',fetcher},['2026-11',null],{runEffects:true});
 assert.match(html,/^<section class="salary-tracker st-embedded">/,'the page it sits in is the frame: no second page padding inside it');
 assert.doesNotMatch(html,/<h1/,'the page it sits in has the heading');
 assert.doesNotMatch(html,/type="month"/,'the page it sits in chooses the month');
 assert.match(html,/Step 1 · Sites · December 2026/,'the month of the page, not its own');
 assert.match(html,/Refresh/);
 assert.deepEqual(asked.map(one=>one.url),['/api/salary/tracker?month=2026-12'],'it reads the month of the page, through the page\'s fetcher');
 assert.deepEqual(asked[0].options,{cache:'no-store',headers:{Authorization:'Bearer t-1'}});
 const quiet=[];
 await drawTracker({embedded:true,month:'2026-12',active:false,fetcher:url=>{quiet.push(url);return Promise.resolve({ok:true,json:async()=>({})});}},['2026-11',null],{runEffects:true});
 assert.deepEqual(quiet,[],'while another Sr No of the page is on screen it reads nothing');
 const own=await drawTracker({embedded:true},['2026-11',OVERVIEW]);
 assert.doesNotMatch(own,/<h1/);
 assert.match(own,/<input type="month"[^>]*value="2026-11"/,'embedded with no month given, it keeps its own month picker');
});

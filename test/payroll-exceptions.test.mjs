// Payroll Dashboard: the history of a day in words and Sr 3 · Exceptions, site-wise (owner, 3 Dec 2026: "give me drill
// down option till the end and give me all the details step wise and also give me a note serial no wise where are we
// making some exceptions"; asked which exceptions, he chose both).
//   - a day that went straight has no exception;
//   - one reopening or one send-back is one line, with the site's correction inside it;
//   - a site's own batch work before Site HR's approval is never an exception;
//   - the columns of Sr 3 add up to "All".
import test from 'node:test';
import assert from 'node:assert/strict';
import {EXCEPTION_GROUPS,EXCEPTION_KINDS,NAME_NOT_KEPT,dayTrailLines,dayExceptions,doneDifferently,lockedBy,countedWords,monthExceptions,exceptionCounts,exceptionTotal,groupOfKind} from '../shared/payroll-exceptions.mjs';
import {dayBoxes,PAYROLL_PANELS} from '../shared/payroll-dashboard.mjs';

const at=(day,hour,minute=0)=>new Date(Date.UTC(2026,10,day,hour,minute)-330*60000).toISOString();
const approved=(level,day,hour,name='NAME '+level)=>({level,action:'approved',by:'login'+level,name,at:at(day,hour),source:'Telegram'});
const straight=[approved(1,28,10),approved(2,28,12),approved(3,29,9),approved(4,29,18,'DIRECTOR ONE')];
const unlocked={level:5,action:'unlocked',by:'office.hr',name:'OFFICE HR',at:at(29,14,30),source:'OTP from a Director',reason:'wrong driver on a card',approvedBy:['director.one']};
const reopened={level:1,action:'batch_reopened',at:at(29,14,40)},changed={level:1,action:'batches_changed',at:at(29,15,10)};

test('Sr 3 is the third Sr No, and every kind sits in exactly one column',()=>{
 assert.deepEqual(PAYROLL_PANELS.map(panel=>[panel.sr,panel.name]),[[1,'Salary status, site-wise'],[2,'Salary Tracker'],[3,'Exceptions, site-wise'],[4,'Trip card OT vs Final Roster']]);
 const kinds=EXCEPTION_GROUPS.flatMap(group=>group.kinds).sort((a,b)=>a-b);
 assert.deepEqual(kinds,Array.from({length:15},(_,i)=>i+1));
 assert.deepEqual(Object.keys(EXCEPTION_KINDS).map(Number),kinds);
 assert.deepEqual(EXCEPTION_GROUPS.map(group=>group.label),['No work at site','Reopened by OTP','Sent back or taken back','Batches changed after approval','Locked, not counted','Changed from HR Pulse','Punch and OT decided by HR','Roster taken back or unlocked','Sheets saved again, sent back, reopened','Holds put and taken off']);
 assert.deepEqual([groupOfKind(7),groupOfKind(14),groupOfKind(15),groupOfKind(99)],['punchOt','holds','notCounted','']);
});

test('Step 3 · Approvals says each thing done to a day: level, what, by, when, from where, why',()=>{
 const lines=dayTrailLines([...straight,unlocked,reopened,changed,{level:1,action:'sent_back',by:'site.hr',name:'SITE HR',at:at(30,9),source:'MIS',reason:'two cards missing'},{level:1,action:'taken_back',by:'site.hr',name:'SITE HR',at:at(30,10),source:'MIS'}]);
 assert.deepEqual(lines.slice(0,4).map(line=>[line.level,line.what,line.by,line.from]),[['Site HR','Approved','NAME 1','Telegram'],['Office HR','Approved','NAME 2','Telegram'],['RHR','Approved','NAME 3','Telegram'],['Directors','Approved','DIRECTOR ONE','Telegram']]);
 assert.deepEqual([lines[4].level,lines[4].what,lines[4].by,lines[4].from,lines[4].reason],['Locked day','Reopened with an OTP','OFFICE HR','OTP from a Director','wrong driver on a card']);
 // A batch reopened or changed keeps no name: nothing is guessed.
 assert.deepEqual(lines.slice(5,7).map(line=>[line.what,line.by]),[['Batch reopened or added at the site',NAME_NOT_KEPT],['Batches changed: the day starts again at Site HR',NAME_NOT_KEPT]]);
 assert.deepEqual(lines.slice(7).map(line=>[line.what,line.reason]),[['Sent back','two cards missing'],['Taken back as it is','']]);
 assert.equal(lines[0].at,at(28,10));
 assert.deepEqual(dayTrailLines(null),[]);
 assert.equal(lockedBy(straight),'DIRECTOR ONE');
 assert.equal(lockedBy(straight.slice(0,3)),'');
});

test('a day that went straight is no exception; a reopening is one line with its correction inside',()=>{
 assert.deepEqual(dayExceptions({siteKey:'majri oc',date:'2026-11-08',trail:straight}),[]);
 assert.equal(doneDifferently(straight),'');
 const lines=dayExceptions({siteKey:'majri oc',date:'2026-11-08',trail:[...straight,unlocked,reopened,changed,...straight]});
 assert.equal(lines.length,1);
 assert.deepEqual([lines[0].kind,lines[0].payrollSr,lines[0].by,lines[0].reason,lines[0].at,lines[0].opensDay,lines[0].siteKey,lines[0].date],[2,'1','OFFICE HR','wrong driver on a card',at(29,14,30),true,'majri oc','2026-11-08']);
 assert.equal(lines[0].what,'Day reopened with an OTP from a Director · then the batch was reopened 29-11 14:40 and closed again 29-11 15:10');
 assert.equal(doneDifferently([...straight,unlocked,reopened,changed,...straight]),'Reopened by OTP once');
 // Reopened, and the batch not closed again yet.
 assert.match(dayExceptions({trail:[...straight,unlocked,reopened]})[0].what,/then the batch was reopened 29-11 14:40, not closed again yet$/);
 // Reopened twice: two lines.
 assert.equal(dayExceptions({trail:[...straight,unlocked,reopened,changed,...straight,{...unlocked,at:at(30,11)},...straight]}).length,2);
 assert.equal(doneDifferently([...straight,unlocked,...straight,{...unlocked,at:at(30,11)}]),'Reopened by OTP 2 times');
});

test('"No work at site", a send-back and a taking back are one line each',()=>{
 const noWork=[{level:1,action:'no_work_marked',by:'site.hr',name:'SITE HR',at:at(30,16,40),source:'MIS',reason:'mine closed, heavy rain'},{level:1,action:'approved',by:'site.hr',name:'SITE HR',at:at(30,16,40),source:'MIS'}];
 const lines=dayExceptions({siteKey:'majri oc',date:'2026-11-15',trail:noWork});
 assert.deepEqual(lines.map(line=>[line.kind,line.what,line.by,line.reason]),[[1,'Locked as "No work at site" (no batch)','SITE HR','mine closed, heavy rain']]);
 assert.equal(doneDifferently(noWork),'No work at site');
 const back=[{level:1,action:'sent_back',by:'site.hr',name:'SITE HR',at:at(28,9),source:'Telegram',reason:'two cards missing'},{level:1,action:'batch_reopened',at:at(28,9,30)},{level:1,action:'batches_changed',at:at(28,11)},approved(1,28,12)];
 assert.deepEqual(dayExceptions({trail:back}).map(line=>[line.kind,line.what]),[[3,'Day sent back by Site HR · then the batch was reopened 28-11 09:30 and closed again 28-11 11:00']]);
 const taken=[back[0],{level:1,action:'taken_back',by:'site.hr',name:'SITE HR',at:at(28,10),source:'MIS'}];
 assert.deepEqual(dayExceptions({trail:taken}).map(line=>[line.kind,line.what]),[[3,'Day sent back by Site HR'],[3,'Day taken back as it is']]);
 assert.equal(doneDifferently(taken),'Sent back once · Taken back as it is');
});

test('a site closing one shift and then making the next is ordinary work, never an exception',()=>{
 // Shift A closed, Shift B made and closed, Shift C made and closed: the trail records each, all before any approval.
 const work=[{level:1,action:'batch_reopened',at:at(9,8)},{level:1,action:'batches_changed',at:at(9,16)},{level:1,action:'batch_reopened',at:at(9,17)},{level:1,action:'batches_changed',at:at(10,1)},...straight];
 assert.deepEqual(dayExceptions({trail:work}),[]);
 assert.equal(doneDifferently(work),'');
 assert.equal(dayTrailLines(work).length,8);
 // The same change on a day somebody had already approved, with no OTP and no send-back before it, is one.
 const after=[approved(1,28,10),approved(2,28,12),{level:3,action:'batch_reopened',at:at(28,13)},{level:1,action:'batches_changed',at:at(28,14)}];
 assert.deepEqual(dayExceptions({trail:after}).map(line=>[line.kind,line.by,line.what]),[[4,NAME_NOT_KEPT,'Batches changed after approval, with no OTP and no send-back: the batch was reopened 28-11 13:00 and closed again 28-11 14:00']]);
 assert.equal(doneDifferently(after),'Batches changed after approval');
});

test('"Counted in attendance" follows the register, not the lock',()=>{
 assert.deepEqual(countedWords({batches:3,inRegister:true}),{counted:'yes',label:'Yes'});
 assert.deepEqual(countedWords({batches:1,inRegister:false}),{counted:'no-shifts',label:'No: its shifts do not make the whole day'});
 assert.deepEqual(countedWords({batches:2,open:1,inRegister:false}),{counted:'no-open',label:'No: a batch is open'});
 assert.deepEqual(countedWords({noWork:true,batches:0,inRegister:false}),{counted:'no-work',label:'No work at site'});
 assert.deepEqual(countedWords({batches:3,inRegister:null}),{counted:'',label:''});
 assert.deepEqual(countedWords({batches:0,inRegister:false}),{counted:'',label:''});
});

test('Step 2 · Days: a date says its batches, who locked it and when, whether it is counted, and what was done differently',()=>{
 const key='majri oc',day=(number,more)=>({site:'Majri OC',siteKey:key,date:'2026-11-'+String(number).padStart(2,'0'),level:5,status:'locked',batches:3,open:0,shifts:['Shift C','Shift A','Shift B'],trail:straight,lockedAt:at(29,18),...more});
 const boxes=dayBoxes({month:'2026-11',from:'2026-11-01',until:'2026-11-20',registerDays:new Set([key+'|2026-11-01',key+'|2026-11-08']),noBatch:[{siteKey:key,date:'2026-11-04'}],
  days:[day(1),day(8,{trail:[...straight,unlocked,reopened,changed,...straight]}),day(9,{batches:1,shifts:['Shift A']}),day(15,{batches:0,shifts:[],noWork:{reason:'rain'}}),day(16,{level:1,status:'waiting',lockedAt:null,trail:[]})]});
 const of=number=>boxes[number-1];
 assert.deepEqual([of(1).label,of(1).batches,of(1).shifts,of(1).lockedAt,of(1).lockedBy,of(1).countedLabel,of(1).different,of(1).opens],['Locked',3,['Shift A','Shift B','Shift C'],at(29,18),'DIRECTOR ONE','Yes','',true]);
 assert.deepEqual([of(8).countedLabel,of(8).different],['Yes','Reopened by OTP once']);
 assert.deepEqual([of(9).label,of(9).counted,of(9).countedLabel],['Locked','no-shifts','No: its shifts do not make the whole day']);
 assert.deepEqual([of(15).label,of(15).countedLabel,of(15).batches],['Locked · No work at site','No work at site',0]);
 // A day that waits is not locked by anybody yet.
 assert.deepEqual([of(16).state,of(16).lockedAt,of(16).lockedBy,of(16).opens],['waiting',null,'',true]);
 // Nothing is behind a date with no batch, one not due, or one outside the window.
 assert.deepEqual([of(4).state,of(4).opens,of(5).state,of(5).opens,of(21).state,of(21).opens,of(21).countedLabel],['no_batch',false,'none',false,'outside',false,'']);
 // The register not read: the column stays empty, nothing is guessed.
 assert.equal(dayBoxes({month:'2026-11',from:'2026-11-01',until:'2026-11-20',days:[day(1)]})[0].countedLabel,'');
});

test('Sr 3: every kind of the month becomes one line with who, when and why, oldest first, and the columns add up',()=>{
 const key='majri oc',lines=monthExceptions({
  days:[{siteKey:key,date:'2026-11-08',level:5,status:'locked',lockedAt:at(30,11),trail:[...straight,unlocked,reopened,changed,...straight]},
   {siteKey:key,date:'2026-11-09',level:5,status:'locked',lockedAt:at(29,18),trail:straight},
   {siteKey:key,date:'2026-11-10',level:5,status:'locked',lockedAt:at(29,18),trail:straight},
   {siteKey:key,date:'2026-11-15',level:5,status:'locked',lockedAt:at(29,18),trail:[{level:1,action:'no_work_marked',by:'site.hr',name:'SITE HR',at:at(28,8),reason:'mine closed, heavy rain'},...straight]}],
  noWorkLive:new Set([key+'|2026-11-15']),registerDays:new Set([key+'|2026-11-08',key+'|2026-11-10']),
  hrChanges:[{siteKey:key,date:'2026-11-08',shift:'Shift A',employeeId:'CMPL8812',employeeName:'RAM KUMAR',mark:'present',reason:'card missed at the site',by:'HR ONE',at:at(28,11,2)},
   {siteKey:key,date:'2026-11-09',shift:'Shift B',employeeId:'CMPL1721',employeeName:'SHYAM LAL',mark:'times',reason:'out time wrong',by:'HR ONE',at:at(28,11,5),start:'06:00',end:'14:00'}],
  punches:[{siteKey:key,date:'2026-11-12',employeeNumber:'3040',employeeName:'MOHAN DAS',decision:'HD',reason:'left early, sick',by:'HR TWO',at:at(30,12)}],
  staffOt:[{siteKey:key,employeeNumber:'3040',employeeName:'MOHAN DAS',otDays:2,reason:'two extra shifts',by:'HR TWO',at:at(30,12,30)}],
  rosters:[{siteKey:key,trail:[{action:'roster1-final',by:'a',name:'HR ONE',at:at(30,15)},{action:'roster1-taken-back',by:'a',name:'HR ONE',at:at(30,15,20),reason:'one person missing'},{action:'locked',by:'a',name:'HR ONE',at:at(30,16)},{action:'unlocked',by:'b',name:'OFFICE HR',at:at(30,17),reason:'two people left out'}]}],
  replacedRuns:[{siteKey:key,calcNo:'SC-0002',schemeLabel:'HPC',replacedAt:at(30,18),replacedBy:'office.hr'},{siteKey:key,calcNo:'SC-0003',schemeLabel:'Non-HPC',replacedAt:at(30,18,10),replacedBy:'deleted by office.hr'}],
  salaryTrail:[{siteKey:key,calcNo:'SC-0004',action:'sent-back',by:'RHR ONE',at:at(30,19),remark:'advance not deducted'},{siteKey:key,calcNo:'SC-0004',action:'reopened',by:'DIRECTOR ONE',at:at(30,20),remark:'one salary wrong'},
   {siteKey:key,calcNo:'SC-0004',action:'held',by:'RHR ONE',at:at(30,19,30),employeeNumber:'8812',employeeName:'RAM KUMAR',remark:'left without notice'},{siteKey:key,calcNo:'SC-0004',action:'auto-held',by:'DIRECTOR ONE',at:at(30,21),employeeNumber:'1721',employeeName:'SHYAM LAL',remark:'No bank details'},
   {siteKey:key,calcNo:'SC-0004',action:'hold-removed',by:'RHR ONE',at:at(30,19,40),employeeNumber:'8812',employeeName:'RAM KUMAR',remark:''},{siteKey:key,calcNo:'SC-0004',action:'approved',by:'DIRECTOR ONE',at:at(30,21),remark:''}]});
 assert.deepEqual(lines.map(line=>line.kind),[1,5,5,2,15,6,7,8,9,10,10,11,13,14,12,13]);
 const by=kind=>lines.filter(line=>line.kind===kind);
 assert.deepEqual([by(5)[0].what,by(5)[0].employee,by(5)[0].by,by(5)[0].reason,by(5)[0].date,by(5)[0].opensDay],['Marked present from HR Pulse with OTP (no card) · Shift A','CMPL8812 RAM KUMAR','HR ONE','card missed at the site','2026-11-08',true]);
 assert.equal(by(5)[1].what,'Duty times corrected from HR Pulse with OTP · Shift B · 06:00 to 14:00');
 // A locked date the register leaves out; the "No work at site" date and the counted ones are not such dates.
 assert.deepEqual(by(15).map(line=>[line.date,line.what,line.by,line.opensDay]),[['2026-11-09','Locked by the Directors but not counted in attendance: its shifts do not make the whole day','DIRECTOR ONE',true]]);
 assert.deepEqual([by(6)[0].what,by(6)[0].employee,by(6)[0].payrollSr,by(6)[0].opensDay],['Single punch decided by HR: Half day','3040 MOHAN DAS','2',false]);
 assert.deepEqual([by(7)[0].what,by(7)[0].date],['OT days of other staff entered by HR: 2',null]);
 assert.deepEqual([by(8)[0].what,by(8)[0].reason,by(9)[0].what,by(9)[0].by,by(9)[0].payrollSr],['Roster 1 (drivers and operators): final mark taken back','one person missing','Roster unlocked with a Director\'s OTP','OFFICE HR','3']);
 assert.deepEqual(by(10).map(line=>[line.what,line.by]),[['Salary sheet SC-0002 (HPC) saved again','office.hr'],['Salary sheet SC-0003 (Non-HPC) deleted','office.hr']]);
 assert.deepEqual([by(11)[0].what,by(11)[0].reason,by(12)[0].what],['Sheet sent back · SC-0004','advance not deducted','Approved sheet opened again with a Director\'s OTP · SC-0004']);
 assert.deepEqual(by(13).map(line=>[line.what,line.employee,line.reason]),[['Salary put on hold · SC-0004','8812 RAM KUMAR','left without notice'],['Put on hold by the system at approval: no bank details · SC-0004','1721 SHYAM LAL','No bank details']]);
 // The register not read: no date is called "not counted".
 assert.equal(monthExceptions({days:[{siteKey:key,date:'2026-11-09',level:5,status:'locked',trail:straight}]}).length,0);
 const counts=exceptionCounts(lines);
 assert.deepEqual(counts,{noWork:1,reopened:1,sentBack:0,batches:0,notCounted:1,hrPulse:2,punchOt:2,roster:2,sheets:4,holds:3,all:16});
 assert.equal(Object.entries(counts).filter(([name])=>name!=='all').reduce((total,[,count])=>total+count,0),counts.all);
 const total=exceptionTotal([{counts},{counts}]);
 assert.deepEqual([total.site,total.total,total.counts.all,total.counts.holds],['All 2 sites',true,32,6]);
 // No amount and no bank detail can be in a line: a line has only these names.
 for(const line of lines)assert.deepEqual(Object.keys(line).sort(),['at','by','date','employee','kind','opensDay','payrollSr','reason','siteKey','what']);
});

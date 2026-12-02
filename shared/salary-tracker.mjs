// Salary Tracker (owner, 2 Dec 2026): "keep a track on the November salary site wise ... upon clicking the site, it should
// show where it is standing right now. Is the user working? Are they facing any issues?"
// One rule for the screen and the server: the saved facts of one site and month go in, the state of each payroll Sr 1 to
// 13 comes out, with where the site stands, who it waits with and what stops it. Nothing here reads or writes anything.
// Titles are the owner's (payroll note of 29 Nov 2026).
import {staleRefusal} from './salary-approval.mjs';
import {APPROVAL_LEVELS,LOCKED_LEVEL} from './attendance-approval.mjs';
import {ROSTER_FIRST_MONTH} from './final-roster.mjs';

export const TRACKER_STEPS=Object.freeze([
 {sr:1,title:'Trip card attendance (drivers and operators)',page:'attendance-approval'},
 {sr:2,title:'Biometric attendance (other staff)',page:'final-attendance-roster'},
 {sr:3,title:'Day-wise final roster and closing',page:'final-attendance-roster'},
 {sr:4,title:'Salary sheet passes approvals before payment',page:'salary-processing'},
 {sr:5,title:'Salary from locked attendance',page:'salary-processing'},
 {sr:6,title:'Other income and deductions (optional)',page:'salary-processing'},
 {sr:7,title:'Office HR calculates and saves',page:'salary-processing'},
 {sr:8,title:'Salary sheet, PF report and TDS report',page:'salary-processing'},
 {sr:9,title:'RHR reviews and holds only the exceptions',page:'salary-processing'},
 {sr:10,title:'Director approves and decides every hold',page:'salary-processing'},
 {sr:11,title:'Finance gets only the bank file, matched to approval',page:'salary-processing'},
 {sr:12,title:'RHR releases held salaries only with a Director\'s OTP',page:'salary-processing'},
 {sr:13,title:'Finance pays released hold salaries in a separate bank file',page:'salary-processing'},
].map(step=>Object.freeze(step)));
// The Sr Nos a site walks through one after the other. Sr 4 sums up Sr 9 and 10, Sr 6 is optional, Sr 8 follows Sr 7.
export const CHAIN=Object.freeze([1,2,3,5,7,9,10,11,12,13]);
export const STATE_LABEL=Object.freeze({done:'Done',work:'In hand',stop:'Stopped',none:'Not reached',optional:'Optional'});
export const ROLE_LABEL=Object.freeze({siteHr:'Site HR',officeHr:'Office HR',rhr:'RHR',director:'Directors',finance:'Finance'});
const ROLE_ONE=Object.freeze({siteHr:'Site HR',officeHr:'Office HR',rhr:'RHR',director:'Director'});

const count=n=>Number(n||0).toLocaleString('en-IN');
const rupees=n=>'₹'+Math.round(Number(n||0)).toLocaleString('en-IN');
const many=(n,one,more=one+'s')=>`${count(n)} ${Number(n)===1?one:more}`;
const days=n=>many(n,'day');
const ms=value=>{const time=value?new Date(value).getTime():NaN;return Number.isFinite(time)?time:0;};
const newest=values=>{const top=Math.max(0,...values.map(ms));return top?new Date(top).toISOString():null;};
// India date and time of a saved moment, as the payroll screens write it: 02-12-2026 13:14.
export function trackerStamp(value){
 if(!ms(value))return '';
 const date=new Date(ms(value)+330*60000),two=n=>String(n).padStart(2,'0');
 return `${two(date.getUTCDate())}-${two(date.getUTCMonth()+1)}-${date.getUTCFullYear()} ${two(date.getUTCHours())}:${two(date.getUTCMinutes())}`;
}

// The days of one site: rows are {date,level,status,updatedAt} of the attendance approval, dates are the days the month's
// roster holds. A date kept under two spellings of the site counts once, at the higher level.
export function daysFacts(rows=[],dates=[]){
 const wanted=new Set(dates),best=new Map();
 for(const row of rows||[]){
  const date=String(row?.date||'').slice(0,10);if(!wanted.has(date))continue;
  const level=Number(row.level)||0,held=best.get(date);
  if(!held||level>held.level||(level===held.level&&ms(row.updatedAt)>ms(held.updatedAt)))best.set(date,{date,level,status:String(row.status||''),updatedAt:row.updatedAt||null});
 }
 const facts={total:dates.length,locked:0,waiting:{1:0,2:0,3:0,4:0},notReady:0,sentBack:0,unlocked:0,notStarted:0,lastAt:null,byDate:[]};
 for(const date of dates){
  const row=best.get(date);
  if(!row){facts.notStarted+=1;facts.byDate.push({date,level:0,status:'none'});continue;}
  facts.byDate.push({date,level:row.level,status:row.status});
  if(row.level>=LOCKED_LEVEL)facts.locked+=1;
  else if(row.status==='sent_back')facts.sentBack+=1;
  else if(row.status==='unlocked')facts.unlocked+=1;
  else if(row.status==='not_ready'||row.level<1)facts.notReady+=1;
  else facts.waiting[Math.min(4,row.level)]+=1;
 }
 facts.lastAt=newest([...best.values()].map(row=>row.updatedAt));
 return facts;
}

// Who holds the days that are not locked: the site itself (no batch, a batch still open, a day sent back or opened again:
// all of them are Site HR's to move) and then each approval level.
function dayHolders(day){
 const site=(day?.notStarted||0)+(day?.notReady||0)+(day?.sentBack||0)+(day?.unlocked||0),holders=[];
 if(site)holders.push({key:'siteHr',label:'Site (cards and batches)',days:site});
 for(const level of APPROVAL_LEVELS){const held=day?.waiting?.[level.level]||0;if(held)holders.push({key:level.key,label:level.label,days:held});}
 return holders;
}
const siteParts=day=>[[day.sentBack,'sent back to the site'],[day.unlocked,'opened again by a Director'],[day.notReady,'with a batch still open'],[day.notStarted,'with no batch yet']]
 .filter(([n])=>n).map(([n,words])=>`${count(n)} ${words}`);

const sheetWords=sheet=>`${sheet.calcNo} ${sheet.schemeLabel||sheet.scheme||''}`.trim()+` · ${many(sheet.employees,'employee')} · ${rupees(sheet.toPay)}`;
const names=sheets=>sheets.map(sheet=>sheet.calcNo).join(', ');
const who=entry=>String(entry?.name||entry?.by||'').trim();

// The state of each Sr No for one site and month. facts: see test/salary-tracker.test.mjs for the shape.
export function siteSteps(facts){
 const day=facts.days||daysFacts([],[]),roster=facts.roster||{},roles=facts.roles||{},sheets=facts.sheets||[],holds=facts.holds||{},bank=facts.bank||{};
 const locked=Boolean(roster.lockedAt),out=new Map();
 const put=(sr,state,text,extra={})=>out.set(sr,{...TRACKER_STEPS[sr-1],state,text,stops:extra.stops||[],by:extra.by||'',at:extra.at||null});

 // Sr 1: every day locked by the Directors, then Roster 1 marked final by HR.
 if(roster.roster1||locked)put(1,'done',roster.roster1?'Roster 1 is marked final.':'Locked for salary.',{by:who(roster.roster1)||roster.lockedBy||'',at:roster.roster1?.at||roster.lockedAt});
 else if(!day.total)put(1,'none','No day of this month is in the roster yet.');
 else if(day.locked>=day.total)put(1,'work',`All ${days(day.total)} are locked. `+(facts.monthEnded?'Roster 1 is to be marked final by HR.':'Roster 1 is marked final once the month has ended; the month has not ended yet.'),{at:day.lastAt});
 else{
  const holders=dayHolders(day),stops=[...new Set(holders.filter(holder=>!(roles[holder.key]||[]).length).map(holder=>`No ${ROLE_ONE[holder.key]} is named for this site, and ${days(holder.days)} wait${holder.days===1?'s':''} there.`))];
  const waits=APPROVAL_LEVELS.filter(level=>day.waiting[level.level]).map(level=>`${count(day.waiting[level.level])} with ${level.label}`);
  put(1,stops.length?'stop':'work',[`${count(day.locked)} of ${days(day.total)} locked by the Directors.`,[...siteParts(day),...waits].join(', ')].filter(Boolean).join(' ')+(waits.length||siteParts(day).length?'.':''),{stops,at:day.lastAt});
 }

 // Sr 2: Roster 2 (other staff, machine punches) marked final by HR. It runs beside Sr 1.
 if(roster.roster2||locked)put(2,'done',roster.roster2?'Roster 2 is marked final.':'Locked for salary.',{by:who(roster.roster2)||roster.lockedBy||'',at:roster.roster2?.at||roster.lockedAt});
 else put(2,'work',facts.monthEnded?'Roster 2 (other staff) is to be marked final by HR, once no miss punch is left.':'Roster 2 (other staff) is marked final once the month has ended.');

 // Sr 3: Lock for salary. A Director's OTP unlocks it; every unlock is told.
 const unlocks=(roster.trail||[]).filter(entry=>entry?.action==='unlocked'),lastUnlock=unlocks[unlocks.length-1];
 const unlockWords=unlocks.length?`Unlocked ${many(unlocks.length,'time')}, last on ${trackerStamp(lastUnlock.at)}${who(lastUnlock)?' by '+who(lastUnlock):''}${lastUnlock.reason?`: “${lastUnlock.reason}”`:''}.`:'';
 if(locked)put(3,'done',['Locked for salary.',unlockWords].filter(Boolean).join(' '),{by:roster.lockedBy||'',at:roster.lockedAt});
 else if(roster.roster1&&roster.roster2)put(3,'work',['Both rosters are final. HR presses Lock for salary.',unlockWords].filter(Boolean).join(' '));
 else put(3,'none',[unlockWords,'Locked once Roster 1 and Roster 2 are both final.'].filter(Boolean).join(' '));

 // Sr 7: the saved sheets. A sheet saved before the roster was unlocked has to be saved again; an approved one is opened
 // again by a Director instead, so it is not judged here.
 const open=sheets.filter(sheet=>sheet.status!=='approved');
 const stale=open.filter(sheet=>staleRefusal({calcNo:sheet.calcNo,site:facts.site,month:facts.month,savedLock:sheet.rosterLockedAt,liveLock:roster.lockedAt}));
 const returned=open.filter(sheet=>sheet.status==='returned'&&!stale.includes(sheet));
 const lastSave=[...sheets].sort((a,b)=>ms(b.savedAt)-ms(a.savedAt))[0];
 if(!sheets.length)put(7,locked?'work':'none',locked?'Office HR calculates the salary and saves it.':'Saved once the roster is locked for salary.');
 else if(stale.length)put(7,'stop',sheets.map(sheetWords).join('; '),{by:lastSave?.savedBy||'',at:lastSave?.savedAt,
  stops:stale.map(sheet=>locked?`${sheet.calcNo} was saved before the roster was unlocked and locked again. Office HR saves it again.`:`${sheet.calcNo} was saved before the roster was unlocked. Office HR saves it again after the lock.`)});
 else if(returned.length)put(7,'work',returned.map(sheet=>`${sheet.calcNo} sent back to Office HR${sheet.sentBack?.by?' by '+sheet.sentBack.by:''}${sheet.sentBack?.remark?`: “${sheet.sentBack.remark}”`:''}`).join('; ')+'. Office HR corrects it and saves again.',{by:returned[0].sentBack?.by||'',at:returned[0].sentBack?.at||null});
 else put(7,'done',sheets.map(sheetWords).join('; '),{by:lastSave?.savedBy||'',at:lastSave?.savedAt});
 const saved=out.get(7).state==='done';

 // Sr 5: every person with payable days needs a usable salary master line. The master is read for the pressed site only.
 const master=facts.master;
 if(!locked)put(5,'none','Read once the roster is locked for salary.');
 else if(saved)put(5,'done','The salary is calculated from the locked roster.');
 else if(master&&master.noDetails>0)put(5,'stop',`${count(master.payable)} people have payable days in the locked roster.`,{stops:[`${count(master.noDetails)} people with payable days have no usable salary master line. Office HR fills the salary master before the salary can be saved.`]});
 else if(master)put(5,'done',`${count(master.payable)} people with payable days are on the salary master`+(master.noBank?`, ${count(master.noBank)} without bank details (their salary goes on hold at approval).`:'.'));
 else if(sheets.length)put(5,'done','A salary sheet was saved from the locked roster.');
 else put(5,'work','The roster is locked. Office HR checks the salary master and calculates.');

 put(6,'optional',facts.adjustments?`${many(facts.adjustments,'entry','entries')} for the month`:'None entered (optional)');
 put(8,saved?'done':'none',saved?'The salary sheet, PF report and TDS report can be taken from Salary Processing.':'Ready once the salary is saved.');

 // Sr 9, 10 and 4: each scheme's sheet moves on its own, so one can be with the Director while another is with RHR.
 const withRhr=sheets.filter(sheet=>sheet.status==='saved'),withDirector=sheets.filter(sheet=>sheet.status==='rhr_passed'),approved=sheets.filter(sheet=>sheet.status==='approved');
 const allApproved=sheets.length>0&&approved.length===sheets.length;
 const lastOf=key=>[...sheets].filter(sheet=>sheet[key]?.at).sort((a,b)=>ms(b[key].at)-ms(a[key].at))[0]?.[key]||null;
 if(!saved)put(9,'none','RHR reviews once the salary is saved.');
 else if(withRhr.length)put(9,'work',`With RHR: ${names(withRhr)}.`);
 else put(9,'done','RHR has passed '+(sheets.length===1?'the sheet.':'every sheet.'),{by:lastOf('rhr')?.by||'',at:lastOf('rhr')?.at||null});
 if(!saved)put(10,'none','The Director approves once RHR has passed the sheet.');
 else if(withDirector.length)put(10,'work',`With the Director: ${names(withDirector)}.`);
 else if(allApproved)put(10,'done','Approved for payment: '+names(approved)+'.',{by:lastOf('director')?.by||'',at:lastOf('director')?.at||null});
 else put(10,'none','The Director approves once RHR has passed the sheet.');
 if(!saved)put(4,'none','Approvals start once the salary is saved.');
 else if(allApproved)put(4,'done','Every sheet is approved for payment.',{by:out.get(10).by,at:out.get(10).at});
 else put(4,'work',[withRhr.length&&`${names(withRhr)} with RHR`,withDirector.length&&`${names(withDirector)} with the Director`,approved.length&&`${names(approved)} approved`].filter(Boolean).join(', ')+'.');

 // Sr 11 to 13: the bank file of what is approved, the holds, and the separate file of what was released.
 const files=kind=>(bank.files||[]).filter(file=>file.kind===kind),fileWords=list=>list.map(file=>`${file.fileNo} · ${many(file.employees,'salary','salaries')} · ${rupees(file.total)}`).join('; ');
 const lastFile=list=>[...list].sort((a,b)=>ms(b.exportedAt)-ms(a.exportedAt))[0];
 const noFinance=!(roles.finance||[]).length,financeStop='No Finance login is named for this site. An MIS administrator names one on Salary Processing.';
 const bankStep=(sr,kind,waiting,doneWords)=>{
  const list=files(kind),last=lastFile(list);
  if(waiting?.count>0)return put(sr,noFinance?'stop':'work',[`${many(waiting.count,'salary waits','salaries wait')} for the bank file · ${rupees(waiting.amount)}.`,list.length&&`Exported: ${fileWords(list)}.`].filter(Boolean).join(' '),{stops:noFinance?[financeStop]:[],by:last?.exportedBy||'',at:last?.exportedAt||null});
  return put(sr,'done',list.length?`Exported: ${fileWords(list)}.`:doneWords,{by:last?.exportedBy||'',at:last?.exportedAt||null});
 };
 if(!approved.length){
  put(11,'none','The bank file opens once a Director approves the sheet.');
  put(12,'none','Holds are released after the approval.');
  put(13,'none','Opens once a held salary is released.');
 }else{
  bankStep(11,'main',bank.waitingMain,'No salary waits for the bank file.');
  const holdParts=[[holds.byRhr,'by RHR'],[holds.byDirector,'by a Director'],[holds.bySystem,'with no bank details']].filter(([n])=>n).map(([n,words])=>`${count(n)} ${words}`).join(', ');
  if(holds.onHold>0)put(12,'work',`${many(holds.onHold,'salary','salaries')} on hold · ${rupees(holds.amount)}${holdParts?` (${holdParts})`:''}. RHR releases each with a Director's OTP.`);
  else put(12,'done',holds.released?`${many(holds.released,'held salary','held salaries')} released; none is on hold.`:'No salary is on hold.');
  if(holds.onHold>0&&!(bank.waitingRelease?.count>0))put(13,'none',files('release').length?`Exported: ${fileWords(files('release'))}. The rest follow once released.`:'Opens once a held salary is released.');
  else bankStep(13,'release',bank.waitingRelease,'No released salary waits for a bank file.');
 }
 return TRACKER_STEPS.map(step=>out.get(step.sr));
}

// The line of one site on Step 1: the thirteen boxes, where it stands, who it waits with and what stops it.
export function siteLine(facts){
 const steps=siteSteps(facts),step=sr=>steps[sr-1],day=facts.days||daysFacts([],[]),sheets=facts.sheets||[];
 const at=steps.find(one=>CHAIN.includes(one.sr)&&one.state!=='done')||null;
 let waitingWith='Nothing waits',turn=[];
 if(at?.sr===1){
  const holders=day.total&&day.locked<day.total?dayHolders(day):[];
  if(!day.total)waitingWith='Nothing yet';
  else if(!holders.length){waitingWith='HR (mark Roster 1 final)';turn=['officeHr'];}
  else{waitingWith=holders.map(holder=>`${holder.label} ${days(holder.days)}`).join(' · ');turn=[...new Set(holders.map(holder=>holder.key))];}
 }else if(at?.sr===2){waitingWith='HR (mark Roster 2 final)';turn=['officeHr'];}
 else if(at?.sr===3){waitingWith='HR (Lock for salary)';turn=['officeHr'];}
 else if(at?.sr===5){waitingWith='Office HR (salary master)';turn=['officeHr'];}
 else if(at?.sr===7){waitingWith='Office HR';turn=['officeHr'];}
 else if(at?.sr===9){const director=step(10).state==='work';waitingWith=director?'RHR · Directors':'RHR';turn=director?['rhr','director']:['rhr'];}
 else if(at?.sr===10){waitingWith='Directors';turn=['director'];}
 else if(at?.sr===11||at?.sr===13){waitingWith='Finance';turn=['finance'];}
 else if(at?.sr===12){waitingWith='RHR and Directors (release with OTP)';turn=['rhr','director'];}
 const roster=facts.roster||{};
 const lastMovementAt=newest([day.lastAt,roster.roster1?.at,roster.roster2?.at,roster.lockedAt,...(roster.trail||[]).map(entry=>entry?.at),
  ...sheets.flatMap(sheet=>[sheet.savedAt,sheet.sentBack?.at,sheet.rhr?.at,sheet.director?.at]),...(facts.bank?.files||[]).map(file=>file.exportedAt),facts.lastTrailAt]);
 return {site:facts.site,steps:steps.map(one=>({sr:one.sr,state:one.state})),standsAt:at?{sr:at.sr,title:at.title,state:at.state}:null,waitingWith,turn,
  stops:[...new Set(steps.flatMap(one=>one.stops))],lastMovementAt};
}

// The month the tracker opens on: the month before today's (India date YYYY-MM-DD), never before the first roster month.
export function defaultTrackerMonth(today){
 const [year,month]=String(today||'').slice(0,7).split('-').map(Number);
 if(!year||!month)return ROSTER_FIRST_MONTH;
 const before=month===1?`${year-1}-12`:`${year}-${String(month-1).padStart(2,'0')}`;
 return before<ROSTER_FIRST_MONTH?ROSTER_FIRST_MONTH:before;
}

// Daily mapping of a site's day, Roster 1 and Roster 2 (owner, 12 December 2026).
//
// "abhi ke liye aap lock mat karo....sirf daily maping - trip card match - roster 1, non trip (bio-matric)- match --
// roster 2, lock it, approval through director ya reject it with OTP, undo button - dir otp." Asked, he chose: the match
// is on Pulse-II's own data; "skip director....if any issue than only director otp is required"; OTP on Reject and Undo.
//
// One site, one date, two mappings:
//  Roster 1 · drivers and operators: the day's mark from the trip cards (as the Final Attendance Roster gives it) beside
//   the person's biometric punch. Card and punch = matched. Card and no punch, or punch and no card = an issue.
//  Roster 2 · other staff: the day's mark from the biometric punch. A single punch nobody decided (MP) = an issue.
// A mapping with no issue is locked at once, by the site's own people. With an issue it is locked or rejected only with
// a Director's OTP. A locked mapping is opened again (Undo) only with a Director's OTP.
//
// The lock keeps the mapping as it was (who was matched, who was not) and nothing else: no card, batch, punch,
// attendance approval, roster or pay is changed by it, and no batch waits for it. This file holds the pure rules;
// server/routes/daily-mapping.mjs the tables, the OTP and the routes.

export const DAILY_MAPPING_FROM='2026-12-01';
export const DAILY_REASON_MIN=10;
export const ROSTER_NAME={1:'Roster 1 · Drivers and operators (trip card)',2:'Roster 2 · Other staff (biometric)'};
export const ROSTER_SHORT={1:'Roster 1',2:'Roster 2'};
export const rosterNo=value=>Number(value)===1?1:Number(value)===2?2:0;

import {employeeNumber} from './hr-employee-master.mjs';

const text=value=>String(value??'').trim();
const numberOf=value=>employeeNumber(value)||text(value).replace(/^\D+/,'').replace(/^0+/,'');
const dmy=date=>date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(0,4);
export const mappingDate=dmy;
const WORKED=new Set(['P','HD','PH-W']);
const hasPunch=punch=>Boolean(punch&&(text(punch.inTime)||text(punch.outTime)||punch.presentByHr));
const punchWords=punch=>!punch?'':[text(punch.inTime)&&'In '+text(punch.inTime),text(punch.outTime)&&'Out '+text(punch.outTime)].filter(Boolean).join(', ')||(punch.presentByHr?'Marked present in HR Pulse':'');

// What each line of a mapping is. issue: it stops the lock without a Director's OTP.
export const STATES=Object.freeze({
 match:{label:'Matched',issue:false},
 'card-no-punch':{label:'Trip card, no punch',issue:true},
 'punch-no-card':{label:'Punch, no trip card',issue:true},
 single:{label:'Single punch, not decided',issue:true},
 away:{label:'OD / VTC / leave / holiday',issue:false},
 absent:{label:'Absent',issue:false},
 open:{label:'Not decided yet',issue:true}
});
export const stateLabel=state=>STATES[state]?.label||text(state);
export const isIssue=state=>Boolean(STATES[state]?.issue);

// A driver's or operator's line: the trip card side (mark) beside the punch.
export function roster1State(day,punch){
 const mark=text(day?.mark),punched=hasPunch(punch);
 if(!mark||mark==='?')return 'open';
 if(WORKED.has(mark)&&!day.onDuty)return punched?'match':'card-no-punch';
 if(punched&&mark!=='OD'&&!day.onDuty)return 'punch-no-card';
 return mark==='A'?'absent':'away';
}
// An other-staff line: the punch decides the mark; only an undecided single punch is an issue.
export function roster2State(day){
 const mark=text(day?.mark);
 if(!mark||mark==='?')return 'open';
 if(mark==='MP')return 'single';
 if(WORKED.has(mark)&&!day.onDuty)return 'match';
 return mark==='A'?'absent':'away';
}

// The mapping of one roster for a date. people: the roster's lines with the date's day ({mark,note,inTime,outTime});
// punches: the biometric days of the date; batches: {total,open} of the site and date; biometric / hrLeave: whether HR
// Pulse's punches and leave could be read. → {rows, counts, issues, issueLines, blockers}.
export function mapRoster(roster,{people=[],punches=[],batches={total:0,open:0},biometric=null,hrLeave=null,date='',today=''}={}){
 const no=rosterNo(roster),category=no===1?'driver':'staff';
 const punchOf=new Map(punches.map(p=>[numberOf(p.caliberCode||p.number),p]));
 const rows=people.filter(p=>p.category===category).map(p=>{
  const day=p.day||{},punch=punchOf.get(numberOf(p.number))||(no===2&&(day.inTime||day.outTime)?{inTime:day.inTime,outTime:day.outTime}:null);
  const state=no===1?roster1State(day,punch):roster2State(day);
  return {number:text(p.number),employeeId:text(p.employeeId),name:text(p.name),designation:text(p.designation),mark:text(day.mark),note:text(day.note),
   punch:punchWords(punch),punchSite:text(punch?.site),state};
 }).sort((a,b)=>(isIssue(a.state)===isIssue(b.state)?0:isIssue(a.state)?-1:1)||a.name.localeCompare(b.name)||a.number.localeCompare(b.number,undefined,{numeric:true}));
 const counts={people:rows.length};
 for(const key of Object.keys(STATES))counts[key]=rows.filter(r=>r.state===key).length;
 const issueLines=[];
 if(no===1&&!batches.total)issueLines.push('No batch is made for this date.');
 for(const key of Object.keys(STATES))if(STATES[key].issue&&counts[key])issueLines.push(`${counts[key]} ${counts[key]===1?'person':'people'}: ${STATES[key].label.toLowerCase()}.`);
 const issues=rows.filter(r=>isIssue(r.state)).length+(no===1&&!batches.total?1:0);
 const blockers=[];
 if(date&&today&&date>=today)blockers.push('The day has not ended yet. A day is mapped and locked from the next day.');
 if(no===1&&batches.open)blockers.push(`${batches.open} batch${batches.open===1?'':'es'} of this date ${batches.open===1?'is':'are'} not closed. Close every batch of the date first.`);
 if(biometric?.machineAsked&&!biometric.machineRead)blockers.push('The machine punches could not be read from HR Pulse just now. '+text(biometric.machineError));
 if(no===2&&hrLeave&&hrLeave.read===false)blockers.push('The leave and OD approved in HR Pulse could not be read just now. '+text(hrLeave.error));
 return {roster:no,rows,counts,issues,issueLines,blockers};
}

// What the lock keeps of a line, and what changed since the lock (same person, another mark or state; a person who
// came or left).
export const snapshotRows=rows=>rows.map(r=>({number:r.number,employeeId:r.employeeId,name:r.name,mark:r.mark,state:r.state,punch:r.punch}));
export function changedSince(snapshot=[],rows=[]){
 const before=new Map(snapshot.map(r=>[r.number,r])),now=new Map(rows.map(r=>[r.number,r])),out=[];
 for(const [number,was] of before){
  const is=now.get(number);
  if(!is)out.push({number,employeeId:was.employeeId,name:was.name,was:`${was.mark||'-'} · ${stateLabel(was.state)}`,now:'Not on the roster now'});
  else if(is.mark!==was.mark||is.state!==was.state)out.push({number,employeeId:is.employeeId,name:is.name,was:`${was.mark||'-'} · ${stateLabel(was.state)}`,now:`${is.mark||'-'} · ${stateLabel(is.state)}`});
 }
 for(const [number,is] of now)if(!before.has(number)&&is.state!=='absent')out.push({number,employeeId:is.employeeId,name:is.name,was:'Not on the roster at the lock',now:`${is.mark||'-'} · ${stateLabel(is.state)}`});
 return out;
}

// Where a mapping stands, in words for the lists.
export function statusWords(row){
 if(!row||row.status==='open')return row?.trail?.length?'Opened again (Director OTP)':'Not locked';
 if(row.status==='locked')return row.via==='director-otp'?'Locked (Director OTP)':'Locked';
 if(row.status==='rejected')return 'Rejected (Director OTP)';
 return text(row.status);
}

// The Director's OTP message. action: 'lock' (lock a mapping that has issues), 'reject' (send a mapping back to the
// site) or 'undo' (open a locked mapping again). The OTP does that one thing and nothing else.
export const ACTIONS=Object.freeze({
 lock:{head:'DAILY MAPPING WITH ISSUES: APPROVE THE LOCK',ask:'Give this OTP only if the day may be locked with these issues.',done:'Locked with a Director OTP'},
 reject:{head:'DAILY MAPPING: REJECT',ask:'Give this OTP only if the mapping is rejected and goes back to the site to be corrected.',done:'Rejected with a Director OTP'},
 undo:{head:'DAILY MAPPING: OPEN A LOCKED DAY AGAIN (UNDO)',ask:'Give this OTP only if the locked mapping should be opened again.',done:'Opened again with a Director OTP'}
});
export function dailyOtpText({action,site,date,roster,requestedBy,reason,otp,minutes,counts={},issueLines=[]}){
 const info=ACTIONS[action]||ACTIONS.lock;
 return [`Pulse-II · ${info.head}`,`Site: ${site}`,`Date: ${dmy(date)}`,ROSTER_NAME[rosterNo(roster)],
  `People: ${counts.people||0} · matched ${counts.match||0}`,...issueLines.map(line=>'Issue: '+line),
  `Asked by: ${requestedBy}`,`Reason: ${reason}`,`OTP: ${otp} (valid ${minutes} minutes, use once)`,info.ask].join('\n');
}

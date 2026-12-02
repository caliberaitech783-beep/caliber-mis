// MIS-HR OT Report (owner, 28 Nov 2026): the OT shifts HR pays, worked out from saved duty lines.
// Design: docs/superpowers/specs/2026-11-28-mis-hr-ot-report-design.md. Two tabs read different data and share these rules:
//  Payroll — the Attendance read (locked days only; a day not locked shows ? and adds no OT).
//  Live    — the OT & Multiple Duties read (every saved card, open days too; figures can still change).
//
// A duty is one person, one site, one date, one shift (several machines in one shift are one duty).
// Rules (owner's answers):
//  1. Only red and orange patterns count. Review patterns, dummy IDs and duties HR marked absent add no OT.
//  2. Same day at one site: back to back (A+B, B+C) or all three shifts is red; A and C with a gap is orange.
//  3. Shift C, then the next day's Shift A at the same site, back to back, is red: that Shift A is an OT shift.
//  4. OT replaces normal pay: every shift is paid once. On each date the first shift that is not already OT (rule 3)
//     is the normal shift; the later shifts of a red / orange day are OT. A date whose only shift is OT has no normal shift.
//  5. Hours: HR's corrected duty times where HR set them, else the Shift Master length; none → "hours missing".
//  6. Two sites on one day are never OT here (each site's shift is that site's normal shift).
import {isDummyEmployeeId} from '../shared/dummy-employee-ids.mjs';

const SHIFTS=['S1','S2','S3'];
const nextDate=(date,days=1)=>new Date(Date.parse(date+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
const round=n=>Math.round(n*100)/100;
const clockMinutes=t=>{const m=/^(\d{1,2}):(\d{2})/.exec(String(t||''));return m?Number(m[1])*60+Number(m[2]):null;};
const dummy=d=>[d.employeeId,d.caliberCode].some(value=>isDummyEmployeeId(value,{date:d.date}));
// The day's code as the Attendance register writes it: P1, P1+2, P1+2+3 (shift numbers).
const dayCode=shifts=>'P'+shifts.map(s=>s.replace(/^S/,'')).join('+');
export const isDriver=d=>/driver/i.test(String(d||''));
export const isOperator=d=>/operator/i.test(String(d||''));

// The hours of one duty: HR's corrected times first, then the Shift Master length.
export function dutyHours(duty){
 const hr=duty.hrTimes;
 if(hr){const start=clockMinutes(hr.start),end=clockMinutes(hr.end);if(start!==null&&end!==null){const span=end>start?end-start:end+1440-start;return {hours:round(span/60),source:'HR'};}}
 if(Array.isArray(duty.sched)&&Number.isFinite(duty.sched[0])&&Number.isFinite(duty.sched[1])&&duty.sched[1]>duty.sched[0])return {hours:round((duty.sched[1]-duty.sched[0])/3600000),source:'Shift Master'};
 return {hours:null,source:''};
}
const adjacent=(a,b)=>Array.isArray(a?.sched)&&Array.isArray(b?.sched)&&a.sched[1]===b.sched[0];
// The red / orange pattern of one person's duties at one site on one date (rule 2), or '' when there is none.
export function dayPattern(byShift){
 const s=n=>byShift.get('S'+n);
 if(s(1)&&s(2)&&s(3))return {severity:'red',reason:'RED — All three shifts'};
 if(adjacent(s(1),s(2))||adjacent(s(2),s(3)))return {severity:'red',reason:'RED — Back-to-back OT'};
 if(s(1)&&s(3)&&!s(2)&&Array.isArray(s(1).sched)&&Array.isArray(s(3).sched)&&s(3).sched[0]>s(1).sched[1])return {severity:'orange',reason:'ORANGE — Shift A and Shift C with a shift gap'};
 return null;
}
const OVERNIGHT='RED — Shift C followed by next day’s Shift A';

// duties: duty lines (otDuties) of the read. lockedDays: the locked "siteKey|date" keys (Payroll), or null (Live: every
// day counts). from / to: the selected dates.
// Returns every OT shift, one line per person and site (normal days, OT shifts, hours) and the ? site-days.
export function buildMisHrOt({duties=[],lockedDays=null,from,to}){
 const locked=lockedDays?new Set(lockedDays):null;
 const isLocked=(siteKey,date)=>!locked||locked.has(siteKey+'|'+date);
 const inRange=d=>d.date>=from&&d.date<=to&&d.employeeKey&&d.siteKey;
 const present=duties.filter(d=>inRange(d)&&!d.hrAbsent&&!dummy(d));
 const people=new Map();
 for(const d of present){const key=d.employeeKey+'|'+d.siteKey;if(!people.has(key))people.set(key,[]);people.get(key).push(d);}
 const otShifts=[],persons=[],pendingOvernight=[];
 for(const [key,list] of people){
  const byDate=new Map();
  for(const d of list){if(!byDate.has(d.date))byDate.set(d.date,new Map());const day=byDate.get(d.date);const was=day.get(d.shift);if(!was)day.set(d.shift,d);}
  const first=list[0],dates=[...byDate.keys()].sort();
  const person={id:key,employeeKey:first.employeeKey,siteKey:first.siteKey,site:first.site,employeeId:first.employeeId,caliberCode:first.caliberCode,employeeName:first.employeeName,
   category:first.category&&!/not in Employee master/i.test(first.category)?first.category:'',duties:list.length,normalDays:0,otShifts:0,otHours:0,missingHours:0,red:0,orange:0,days:{},lines:[]};
  for(const date of dates){
   const day=byDate.get(date);let dayLocked=isLocked(first.siteKey,date);
   const shifts=SHIFTS.filter(s=>day.has(s)),other=[...day.keys()].filter(s=>!SHIFTS.includes(s)).sort();
   const ot=new Map();// shift → {severity, reason}
   // A 12 Hrs card under Shift A / B / C from 1 Dec 2026 (twelve; shared/duty-shift.mjs) is read as a Day / Night duty
   // is (owner, 2 Dec 2026): it is no part of the overnight case, and its day beside another shift is brown, no OT.
   const plain=duty=>duty&&!duty.twelve?duty:undefined;
   const a=plain(day.get('S1'));
   // Rule 3: Shift C the day before, back to back. Inside the dates the day before is looked at directly; on the first
   // date the read's own colour tells it (the day before is outside the duty lines).
   // Payroll reads locked days only: when the day before is not locked its cards are not read, so whether a Shift A
   // follows a Shift C cannot be told yet. That person's day waits (?) until the day before is locked too.
   if(a&&locked&&!isLocked(first.siteKey,nextDate(date,-1))){pendingOvernight.push({siteKey:first.siteKey,date,employeeKey:first.employeeKey});dayLocked=false;}
   else if(a){
    const prev=plain(byDate.get(nextDate(date,-1))?.get('S3'));
    const overnight=prev?adjacent(prev,a):date===from&&String(a.flagLabel||'').includes('Shift C followed by next day');
    if(overnight){
     // Rule 10: the day before is not locked yet, so this day waits (?) and adds nothing until both days are locked.
     if(locked&&!isLocked(first.siteKey,nextDate(date,-1))){pendingOvernight.push({siteKey:first.siteKey,date,employeeKey:first.employeeKey});dayLocked=false;}
     else ot.set('S1',{severity:'red',reason:OVERNIGHT});
    }
   }
   // A day that mixes 12-hour Day / Night duties with Shift A / B / C is a brown case (owner, 28 Nov 2026, PR 597): no OT.
   const pattern=other.length||shifts.some(s=>day.get(s).twelve)?null:dayPattern(day);
   if(pattern){
    // Rule 4: the first shift of the date that is not already OT is normal; the rest are OT.
    let normalTaken=false;
    for(const s of shifts){if(ot.has(s))continue;if(!normalTaken){normalTaken=true;continue;}ot.set(s,pattern);}
   }
   const all=[...shifts,...other];
   const normal=all.some(s=>!ot.has(s));
   const severity=[...ot.values()].some(v=>v.severity==='red')?'red':ot.size?'orange':'';
   person.days[date]={code:dayCode(shifts.length?shifts:other),flag:dayLocked?severity:'',pending:!dayLocked,ot:dayLocked?ot.size:0};
   if(!dayLocked)continue;
   if(normal)person.normalDays++;
   for(const s of all){
    const duty=day.get(s),mark=ot.get(s),{hours,source}=dutyHours(duty);
    const line={id:duty.id||key+'|'+date+'|'+s,date,shift:s,doors:duty.doors||'',equipment:duty.equipment||'',batches:duty.batches||'',logBook:duty.logBook||'',ot:Boolean(mark),severity:mark?.severity||'',reason:mark?.reason||'',hours,hoursSource:source,start:duty.hrTimes?.start||'',end:duty.hrTimes?.end||''};
    person.lines.push(line);
    if(!mark)continue;
    person.otShifts++;person[mark.severity]++;
    if(hours===null)person.missingHours++;else person.otHours=round(person.otHours+hours);
    otShifts.push({...line,id:'ot|'+line.id,employeeKey:person.employeeKey,siteKey:person.siteKey,site:person.site,employeeId:person.employeeId,caliberCode:person.caliberCode,employeeName:person.employeeName,category:person.category});
   }
  }
  persons.push(person);
 }
 otShifts.sort((x,y)=>x.date.localeCompare(y.date)||x.site.localeCompare(y.site)||x.shift.localeCompare(y.shift)||x.employeeName.localeCompare(y.employeeName));
 return {otShifts,people:persons,pendingOvernight};
}

// The selected dates, one by one.
export function datesBetween(from,to){const out=[];for(let d=from;d&&d<=to;d=nextDate(d))out.push(d);return out;}

// Step 1: one line per site. sites: [{siteKey,site}] of the read. The ? days are site-days of the dates not locked (Payroll).
export function siteLines({model,sites,lockedDays=null,from,to}){
 const locked=lockedDays?new Set(lockedDays):null,dates=datesBetween(from,to);
 const line=(id,siteKey,site,people,shifts,pendingDays)=>({id,siteKey,site,people:people.filter(p=>p.otShifts>0).length,
  drivers:people.filter(p=>p.otShifts>0&&isDriver(p.category)).length,operators:people.filter(p=>p.otShifts>0&&isOperator(p.category)).length,
  otShifts:shifts.length,otHours:round(shifts.reduce((n,s)=>n+(s.hours||0),0)),missingHours:shifts.filter(s=>s.hours===null).length,
  red:shifts.filter(s=>s.severity==='red').length,orange:shifts.filter(s=>s.severity==='orange').length,pending:pendingDays});
 const rows=sites.map(s=>line(s.siteKey,s.siteKey,s.site,model.people.filter(p=>p.siteKey===s.siteKey),model.otShifts.filter(o=>o.siteKey===s.siteKey),
  locked?dates.filter(d=>!locked.has(s.siteKey+'|'+d)).length:0)).sort((a,b)=>a.site.localeCompare(b.site));
 const total=line('*','*','All sites',model.people,model.otShifts,rows.reduce((n,r)=>n+r.pending,0));
 return {rows,total};
}

// Step 2: the OT shifts of one site (or every site) by date and shift, for DateShiftGrid. shiftCodes: the shifts to show.
export function gridLines({model,siteKey,lockedDays=null,from,to,shiftCodes=SHIFTS,sites=[]}){
 const locked=lockedDays?new Set(lockedDays):null,keys=siteKey&&siteKey!=='*'?[siteKey]:sites.map(s=>s.siteKey);
 const out=[];
 for(const date of datesBetween(from,to))for(const shift of shiftCodes){
  const list=model.otShifts.filter(o=>o.date===date&&o.shift===shift&&keys.includes(o.siteKey));
  const pending=Boolean(locked)&&keys.some(k=>!locked.has(k+'|'+date));
  out.push({date,shift,otShifts:list.length,red:list.filter(o=>o.severity==='red').length,orange:list.filter(o=>o.severity==='orange').length,
   otHours:round(list.reduce((n,o)=>n+(o.hours||0),0)),pending:pending&&keys.every(k=>!locked.has(k+'|'+date))});
 }
 return out;
}

// The summary above Step 1 (Sheet 3 on screen): drivers / operators with OT, the top OT people, zero OT, busiest days.
export function otSummary(model,{top=10}={}){
 const withOt=model.people.filter(p=>p.otShifts>0);
 const byPerson=new Map();
 for(const p of withOt){const was=byPerson.get(p.employeeKey);byPerson.set(p.employeeKey,was?{...was,otShifts:was.otShifts+p.otShifts,otHours:round(was.otHours+p.otHours),site:was.site+', '+p.site}:{...p});}
 const zeroKeys=new Set(model.people.map(p=>p.employeeKey));for(const k of byPerson.keys())zeroKeys.delete(k);
 const zero=model.people.filter(p=>zeroKeys.has(p.employeeKey)).sort((a,b)=>a.site.localeCompare(b.site)||a.employeeName.localeCompare(b.employeeName));
 const byDate=new Map();for(const o of model.otShifts)byDate.set(o.date,(byDate.get(o.date)||0)+1);
 const days=[...byDate].map(([date,count])=>({date,count})).sort((a,b)=>b.count-a.count||a.date.localeCompare(b.date));
 const people=[...byPerson.values()];
 return {zeroPeople:zeroKeys.size,drivers:people.filter(p=>isDriver(p.category)).length,operators:people.filter(p=>isOperator(p.category)).length,people:people.length,
  otShifts:model.otShifts.length,otHours:round(model.otShifts.reduce((n,o)=>n+(o.hours||0),0)),missingHours:model.otShifts.filter(o=>o.hours===null).length,
  top:people.sort((a,b)=>b.otShifts-a.otShifts||b.otHours-a.otHours||a.employeeName.localeCompare(b.employeeName)).slice(0,top),
  zero,days,byDate:[...byDate].map(([date,count])=>({date,count})).sort((a,b)=>a.date.localeCompare(b.date))};
}

// The Excel: Sheet 1 Employee-wise OT summary, Sheet 2 Date-wise OT details, Sheet 3 Driver & Operator summary.
// label: "Payroll · locked days only" or "Live · can still change"; where: sites and dates.
export function otWorkbookSheets({model,summary,label,where,shiftName=s=>s}){
 const head=title=>[[`MIS-HR OT Report · ${label} · ${title}`],[where]];
 const col=labels=>labels.map(l=>({label:l}));
 const people=model.people.filter(p=>p.otShifts>0||p.normalDays>0).sort((a,b)=>a.site.localeCompare(b.site)||b.otShifts-a.otShifts||a.employeeName.localeCompare(b.employeeName));
 const sum=key=>round(people.reduce((n,p)=>n+(p[key]||0),0));
 const sheet1={name:'Employee-wise OT summary',headerRows:[...head('Employee-wise OT summary'),['Pay Normal days at the day rate and OT shifts at the OT rate. A day whose only shift is OT is not a Normal day.']],
  columns:col(['Caliber ID','Employee ID','Name','Designation','Site','Normal days','OT shifts','OT hours','Shifts with hours missing']),
  rows:[...people.map(p=>[p.caliberCode,p.employeeId,p.employeeName,p.category||'—',p.site,p.normalDays,p.otShifts,p.otHours,p.missingHours]),['','','Total','','',sum('normalDays'),sum('otShifts'),sum('otHours'),sum('missingHours')]]};
 const sheet2={name:'Date-wise OT details',headerRows:head('Date-wise OT details'),
  columns:col(['Date','Caliber ID','Employee ID','Name','Designation','Site','Shift','OT hours','Time from','Red / Orange','Reason','Door / equipment','Batch']),
  rows:model.otShifts.map(o=>[o.date,o.caliberCode,o.employeeId,o.employeeName,o.category||'—',o.site,shiftName(o.shift),o.hours===null?'Hours missing':o.hours,o.hoursSource||'—',o.severity==='red'?'Red':'Orange',o.reason,o.doors,o.batches])};
 const blankRow=['','','','',''];
 const sheet3={name:'Driver & Operator summary',headerRows:head('Driver & Operator summary'),
  columns:col(['Item','Value','Name / date','Site','Detail']),
  rows:[['Drivers who did OT',summary.drivers,'','',''],['Operators who did OT',summary.operators,'','',''],['People with OT',summary.people,'','',''],['OT shifts',summary.otShifts,'','',''],['OT hours',summary.otHours,'','',''],['OT shifts with hours missing',summary.missingHours,'','',''],
   blankRow,['Highest OT',  '', '', '', ''],...summary.top.map((p,i)=>[`${i+1}.`,p.otShifts+' OT shifts · '+p.otHours+' h',p.caliberCode+' · '+p.employeeName,p.site,p.category||'—']),
   blankRow,['Zero OT (people)',summary.zeroPeople,'','',''],...summary.zero.map(p=>['',p.duties+(p.duties===1?' duty':' duties'),p.caliberCode+' · '+p.employeeName,p.site,p.category||'—']),
   blankRow,['OT shifts by date','','','',''],...summary.byDate.map(d=>['',d.count,d.date,'',''])]};
 return [sheet1,sheet2,sheet3];
}

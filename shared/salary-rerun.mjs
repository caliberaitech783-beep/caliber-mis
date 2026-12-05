// Re-run salary for the month with one OTP (owner, 5 Dec 2026): the rules of one site's re-run, pure.
// Design: docs/superpowers/specs/2026-12-05-salary-rule-rerun-design.md (stage table, "The rule").
import {CORRECTION_OTP_LOGINS,CORRECTION_OTP_NAME} from './roster-correction.mjs';
import {monthLabel} from './final-roster.mjs';
import {RUN_SCHEME_LABEL} from './salary-calc.mjs';
import {OTP_TTL_MINUTES} from './otp-approval.mjs';
import {formatDisplayDateTime} from './date-time-format.mjs';
import {sanctionStamp} from './sanction-results.mjs';

export const RERUN_REASON_MIN=10;
export const RERUN_PREVIEW_MINUTES=30;
export const RERUN_OTP_LOGINS=CORRECTION_OTP_LOGINS;
// The figures of a person's salary line the re-run compares.
export const RERUN_FIELDS=Object.freeze(['payableDays','otDays','phDays','phWorkedDays','present','holidays','od','paidLeave','absent','gross','mess','deductions','net','exGratia','toPay']);
const text=value=>String(value??'').trim();
const num=value=>typeof value==='number'&&Number.isFinite(value)?value:null;
const differs=(a,b)=>(a===null)!==(b===null)||(a!==null&&Math.abs(a-b)>0.005);

// Who changed between two lists of salary lines, joined by number: changed, added or removed, with each figure that moved.
export function personChanges(oldLines,newLines){
 const key=line=>String(line?.number??''),olds=new Map((oldLines||[]).map(l=>[key(l),l])),news=new Map((newLines||[]).map(l=>[key(l),l]));
 const out=[];
 for(const number of new Set([...olds.keys(),...news.keys()])){
  const was=olds.get(number),now=news.get(number),fields=[];
  for(const field of RERUN_FIELDS){
   const from=num(was?.[field]),to=num(now?.[field]);
   if(from===null&&to===null)continue;
   if(was&&now?differs(from,to):true)fields.push({field,from,to});
  }
  const change=!was?'added':!now?'removed':'changed';
  if(change==='changed'&&!fields.length)continue;
  const line=now||was;
  out.push({number,employeeId:text(line.employeeId),name:text(line.name),change,fields});
 }
 return out.sort((a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base'})||a.number.localeCompare(b.number,undefined,{numeric:true}));
}

// What one scheme's old sheet does: replace (a new sheet), keep (identical lines), none (no sheet saved), stop (cannot be re-run now).
export function schemeAction({run,newLines,problems=0,hrLoansProblem=''}){
 if(!run)return {action:'none',takeBack:false,reason:'No sheet is saved for this scheme; nothing to replace.'};
 if(problems>0)return {action:'stop',takeBack:false,reason:`${problems} employee${problems===1?'':'s'} with payable days ${problems===1?'has':'have'} no usable salary master line.`};
 if(text(hrLoansProblem))return {action:'stop',takeBack:false,reason:`HR Pulse loans could not be read (${text(hrLoansProblem)}).`};
 if(!(newLines||[]).length)return {action:'stop',takeBack:false,reason:'The re-run came out with no salary lines.'};
 if(!personChanges(run.lines,newLines).length)return {action:'keep',takeBack:false,reason:'No figure changes; the sheet keeps its number and stage.'};
 const takeBack=run.status==='approved';
 return {action:'replace',takeBack,reason:takeBack?`The approved sheet ${text(run.calcNo)} is reopened: waiting bank lines are withdrawn and loan recoveries taken back until the Director approves again.`:`The sheet ${text(run.calcNo)} is replaced by a new one for the RHR.`};
}

// One site, first reason that applies wins. schemes: [{scheme,action,takeBack,reason}].
export function siteDecision({locked,refusal='',exported='',combined='',rosterChanged=false,schemes=[]}){
 const out=(action,reason)=>({action,reason,schemes});
 if(!locked)return out('not-locked','The roster of this month is not locked; its roster and preview already show today\'s rules.');
 if(text(exported))return out('skip',`The bank file ${text(exported)} of this month went to the bank. A month paid is not re-run.`);
 if(text(combined))return out('skip',`${text(combined)} holds both schemes (saved before the split). Delete the combined sheet and save HPC and Non-HPC first.`);
 if(text(refusal))return out('skip',text(refusal));
 const stopped=schemes.find(s=>s.action==='stop');
 if(stopped)return out('skip',`${RUN_SCHEME_LABEL[stopped.scheme]||stopped.scheme}: ${stopped.reason}`);
 if(!rosterChanged&&!schemes.some(s=>s.action==='replace'))return out('no-change','No figure of this site changes.');
 return out('rerun','The site is re-run.');
}

// The OTP message to Mohit and Manish. difference: the change in the amount to pay, in rupees.
export function rerunOtpText({month,sites=[],people=0,difference=0,requestedBy,reason,otp,minutes=OTP_TTL_MINUTES}){
 const rupees=Math.round(difference),sign=rupees>0?'+':rupees<0?'-':'';
 return ['Pulse-II Salary Processing','Re-run salary for the month',`${monthLabel(month)} · ${sites.join(', ')}`,`${people} ${people===1?'person changes':'people change'} · to pay ${sign}Rs ${Math.abs(rupees).toLocaleString('en-IN')}`,
  `Asked by: ${text(requestedBy)}`,`Reason: ${text(reason)}`,'',`OTP: ${otp}`,`Valid ${minutes} minutes, single use. Give it only if this re-run should go ahead for the sites above.`].join('\n');
}

// record: {month, sites:[], people, difference, askedBy, sanctionedAt, sanctionedBy}
export const rerunResultFileName=record=>`Salary-re-run-${text(record.month).replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'')}-${sanctionStamp(record.sanctionedAt)}.pdf`;
export function rerunResultCaption(record){
 const sites=record.sites||[],shown=sites.slice(0,6),more=sites.length-shown.length;
 return [`Pulse-II Salary re-run · ${monthLabel(record.month)}`,...shown,...(more>0?[`… and ${more} more`]:[]),`${record.people||0} people changed`,
  `Sanctioned by the OTP of ${record.sanctionedBy||CORRECTION_OTP_NAME} on ${formatDisplayDateTime(record.sanctionedAt)}`,`Asked by ${text(record.askedBy)}`,'For information: the work is done.'].join('\n').slice(0,1024);
}

// What a site's re-run is checked by between the preview and the run (hashed by the server): the old lock time, each live
// run's [scheme, calc no., status], and per scheme the new lines as [number, …RERUN_FIELDS]. Sorted, so order never matters.
// runs: rows of mis_salary_runs; sheets: {scheme: [line]}.
export function rerunSignatureInput({lockedAt,runs=[],sheets={}}){
 const at=lockedAt?new Date(lockedAt).toISOString():null,value=v=>v===undefined?null:v;
 return {oldLockedAt:at,
  runs:(runs||[]).map(r=>[text(r.scheme),text(r.calc_no??r.calcNo),text(r.status)]).sort((a,b)=>a.join('|').localeCompare(b.join('|'))),
  lines:Object.fromEntries(Object.keys(sheets||{}).sort().map(scheme=>[scheme,(sheets[scheme]||[]).map(l=>[String(l?.number??''),...RERUN_FIELDS.map(f=>value(l?.[f]))])
   .sort((a,b)=>a[0].localeCompare(b[0],undefined,{numeric:true}))]))};
}

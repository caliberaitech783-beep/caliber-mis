// Site Sheet vs Trip Card: a mismatch line is changed in Pulse-II with a Director's OTP (owner, 6 Dec 2026).
//   "can i make orange a to p with otp to mohit chadda otp only, and also give the option of selection of multiple
//    orange", then "Give the option to change blue, orange, purple, and red. All can be changed the way I want with
//    Mohit Chadda OTP only, either single or multiple."
// Asked, he chose: Present or Absent is chosen each time; the OTP changes a day directly, also a day frozen or locked by
// attendance approval (it does not climb the four levels again); a roster locked for salary keeps its copy until it is
// locked again; purple made Present is present here and paid once.
// The OTP is the critical OTP of shared/roster-correction.mjs (Mohit Chadda / Manish Chadda, one OTP, 60 minutes): his
// rule of 4 and 5 Dec 2026 for Absent to Present on every path.
// What a change is, by the colour of the line (kind) and what was chosen (to):
//   orange noCard    + P  a Present entry here (no trip card is made, no trips, no OT). The sheet has no shift: Shift A.
//   red    uncounted + P  a Present entry here in the shift of the card that is not counted.
//   purple away      + P  a Present entry here, and the duty at the other site is not counted (its card stays), so the
//                         person is present once that date, here.
//   blue   card      + A  the trip card stays with its trips and hours; only its attendance is not counted.
// Anything else changes nothing and is refused before the OTP is asked (blue is already present; orange, purple and red
// have no counted duty here to make absent). A change is taken back from the list of changes, with the same OTP.
// Every change is a line of mis_hr_attendance_changes (with batch_id), so the register, the Final Attendance Roster, the
// HR feed and Payroll Dashboard › Sr 3 Exceptions read it with no rule of their own.
// Server: createHrAttendanceChange().sheet* in server/routes/hr-attendance-change.mjs. Screen: src/site-sheet-otp-change.jsx.
import {UNKNOWN_SHIFT,kindLabel} from './site-sheet-days.mjs';
import {TRAINING_SHIFT} from './vtc-training.mjs';
import {CORRECTION_OTP_MINUTES} from './roster-correction.mjs';

export const SHEET_CHANGE_MAX=100;
export const SHEET_CHANGE_REASON_MIN=10;
export const SHEET_CHANGE_OTP_LINES=25;
export const SHEET_CHANGE_KINDS=['card','noCard','away','uncounted'];
export const SHEET_CHANGE_SOURCE='Site Sheet vs Trip Card';
const SHIFT_CODE={A:'S1',B:'S2',C:'S3',DAY:'D',NIGHT:'N',S1:'S1',S2:'S2',S3:'S3',D:'D',N:'N'};
const text=value=>String(value??'').trim();
// The shift of a line as attendance keeps it; '' when the line has none (the sheet has dates only).
export const sheetShiftCode=shift=>shift===UNKNOWN_SHIFT?'':SHIFT_CODE[text(shift).toUpperCase()]||'';

// What a ticked line does: {ops:[{where:'here'|'away',mark:'present'|'absent',shift}]} or {error}.
export function sheetLineOps({kind,to,shift}){
 const code=sheetShiftCode(shift);
 if(!SHEET_CHANGE_KINDS.includes(kind)||(to!=='P'&&to!=='A'))return {error:'Choose Make Present or Make Absent.'};
 if(to==='P'){
  if(kind==='card')return {error:'Pulse-II already has this person present on a trip card. Nothing to make Present.'};
  if(kind==='away')return code?{ops:[{where:'away',mark:'absent',shift:code},{where:'here',mark:'present',shift:code}]}:{error:'The shift of the duty at the other site is not known. Correct it on the trip card.'};
  return {ops:[{where:'here',mark:'present',shift:code||TRAINING_SHIFT}]};
 }
 if(kind!=='card')return {error:'Pulse-II counts no duty of this person here on this date. Nothing to make Absent.'};
 return code?{ops:[{where:'here',mark:'absent',shift:code}]}:{error:'The shift of this duty is not known. Save the shift on Caliber ID Re-check first.'};
}
// The ticked lines that Make Present / Make Absent changes, and those it leaves with why.
export function sheetChangePlan(lines,to){
 const change=[],skip=[];
 for(const line of lines||[]){const made=sheetLineOps({kind:line.kind,to,shift:line.shift});if(made.error)skip.push({line,why:made.error});else change.push(line);}
 return {change,skip};
}
// What the server is sent for a line.
export const sheetChangeItem=(line,to)=>({employeeId:text(line.id),name:text(line.pulseName||line.name),date:line.date,shift:line.shift===UNKNOWN_SHIFT?'':text(line.shift),kind:line.kind,to,...(line.kind==='away'?{awaySite:text(line.site)}:{})});

// Tentative loss and profit (owner, 6 Dec 2026: "also show tentative loss with orange in amount if made a to p and vice
// versa for blue if made p to a then what is the profit"). One day at the person's own per-day rate of that month (HPC:
// the wage rate of the skill; Non-HPC and Site Staff: fixed salary ÷ the month's days), as the salary sheet earns a day.
// Tentative: PF, OT, ex-gratia, mess and deductions are not counted, and a month's salary may already be saved.
//   orange / red made Present: one more day is paid: a loss.   blue made Absent: one day less is paid: a profit.
//   purple made Present: nil (the day is paid once, here instead of at the other site).
// rates: {employee number: {month 'YYYY-MM': rupees a day}} from the salary master; a person with no usable line has none.
// Salary figures are personal: the server gives rates only to a login that may see the site's salary.
export const sheetLineSide=kind=>kind==='card'?'profit':kind==='noCard'||kind==='uncounted'?'loss':'nil';
export const sheetLineRate=(line,rates,number)=>{const rate=Number(rates?.[number(line.id)]?.[String(line.date).slice(0,7)]);return rate>0?rate:0;};
// {loss,lossLines,profit,profitLines,unknown}: every orange / red line made Present, every blue line made Absent.
export function sheetChangeMoney(lines,rates,number){
 const sum={loss:0,lossLines:0,profit:0,profitLines:0,unknown:0};
 for(const line of lines||[]){
  const side=sheetLineSide(line.kind);if(side==='nil')continue;
  const rate=sheetLineRate(line,rates,number);
  sum[side+'Lines']++;if(rate)sum[side]+=rate;else sum.unknown++;
 }
 return {...sum,loss:Math.round(sum.loss),profit:Math.round(sum.profit)};
}
export const rupees=amount=>'₹'+Math.round(Number(amount)||0).toLocaleString('en-IN');
export const sheetMoneyWords=money=>[money.lossLines?`Tentative loss ${rupees(money.loss)} (${money.lossLines} made Present)`:'',money.profitLines?`Tentative profit ${rupees(money.profit)} (${money.profitLines} made Absent)`:'',
 money.unknown?`${money.unknown} with no salary line, not counted`:''].filter(Boolean).join(' · ');

const dmy=date=>`${date.slice(8,10)}-${date.slice(5,7)}-${date.slice(0,4)}`;
const WAY={present:'A → P',absent:'P → A',card:'taken back'};
export const sheetChangeWord=mark=>WAY[mark]||text(mark);
// The remarks of a Present entry made here.
export const sheetPresentRemarks=({by,reason,approvedBy=[]})=>(SHEET_CHANGE_SOURCE+(by?' · '+by:'')+(approvedBy.length?' · OTP from '+approvedBy.join(', '):'')+' · '+text(reason)).slice(0,2000);
// One OTP for every line. lines: [{date,employee,mark,kind?,site?}] (what is shown; an "away" line is said once).
export function sheetChangeOtpText({site,requestedBy,reason,otp,lines=[],money=null,minutes=CORRECTION_OTP_MINUTES}){
 const shown=lines.slice(0,SHEET_CHANGE_OTP_LINES),more=lines.length-shown.length,n=lines.length;
 const count=mark=>lines.filter(l=>l.mark===mark).length,parts=[['present','Absent → Present'],['absent','Present → Absent'],['card','taken back']].filter(([mark])=>count(mark)).map(([mark,word])=>`${count(mark)} ${word}`);
 return ['Pulse-II '+SHEET_CHANGE_SOURCE,`Attendance change · ${n} line${n===1?'':'s'} · ${site}`,parts.join(' · '),`Asked by: ${requestedBy}`,'',
  ...shown.map((l,i)=>`${i+1}. ${dmy(l.date)} · ${l.employee} · ${sheetChangeWord(l.mark)}${l.kind?' ('+kindLabel(l.kind)+')':''}${l.site?' · duty at '+l.site+' not counted':''}`),...(more>0?[`… and ${more} more`]:[]),'',
  `Reason: ${reason}`,...(money&&sheetMoneyWords(money)?[sheetMoneyWords(money)+' (one day at the per-day rate; PF and deductions not counted)']:[]),'',`OTP: ${otp}`,
  `Valid ${minutes} minutes, single use. This ONE OTP makes all ${n} change${n===1?'':'s'}, also on days locked by attendance approval. No trip card is made or deleted. Give it only if every line above is right.`].join('\n');
}

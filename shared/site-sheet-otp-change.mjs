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
import {idLabel} from './trial-id.mjs';
import {UNKNOWN_SHIFT,kindLabel} from './site-sheet-days.mjs';
import {TRAINING_SHIFT} from './vtc-training.mjs';
import {CORRECTION_OTP_MINUTES} from './roster-correction.mjs';
import {canonicalSiteName} from './site-location.mjs';
import {employeeNumber} from './hr-employee-master.mjs';
import {lineNumber} from './attendance-sheet-check.mjs';
import {decisionDayChange,decisionLabel,isSheetDecision} from './roster-sheet-decision.mjs';

export const SHEET_CHANGE_MAX=100;
export const SHEET_CHANGE_REASON_MIN=10;
export const SHEET_CHANGE_OTP_LINES=25;
export const SHEET_CHANGE_KINDS=['card','noCard','away','uncounted'];
// A line that is never changed with the OTP, with why. Brown, "sheet VTC, no VTC Training entry" (6 Dec 2026): a Present
// entry is not a VTC Training entry, so the day is put right where VTC Training is saved, or in the sheet.
export const SHEET_NO_CHANGE={vtc:'A VTC day is not changed here: save the VTC Training entry on VLB Manual or ELB Manual > VTC Training, or correct the sheet.'};
export const SHEET_CHANGE_SOURCE='Site Sheet vs Trip Card';
const SHIFT_CODE={A:'S1',B:'S2',C:'S3',DAY:'D',NIGHT:'N',S1:'S1',S2:'S2',S3:'S3',D:'D',N:'N'};
const text=value=>String(value??'').trim();
// The shift of a line as attendance keeps it; '' when the line has none (the sheet has dates only).
export const sheetShiftCode=shift=>shift===UNKNOWN_SHIFT?'':SHIFT_CODE[text(shift).toUpperCase()]||'';

// What a ticked line does: {ops:[{where:'here'|'away',mark:'present'|'absent',shift}]} or {error}.
export function sheetLineOps({kind,to,shift}){
 const code=sheetShiftCode(shift);
 if(SHEET_NO_CHANGE[kind])return {error:SHEET_NO_CHANGE[kind]};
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
// ---- The screen right after the OTP (owner, 6 Dec 2026: "I have given OTP also, but still it is not getting removed") ----
// The change was made in Pulse-II, but reading a month of attendance again takes a minute or more (Majri OC, November:
// about 90 seconds), and until that read ended the screen still showed the changed line under "Compared with Pulse-II
// again". sheetAnswerAfterChange gives the attendance the screen holds (the answer of /attendance-sheet/duties) as it
// stands once the lines sent with the OTP are changed; the server changes all of them or none. So the changed lines leave
// the steps at once:
//   made Present here: a presence line here in the shift of the change, as the register writes a Present entry;
//   made Absent here (blue), or not counted at the other site (purple): the duty lines of that person, date and shift
//   there are gone (the card stays in Pulse-II; only its attendance is not counted).
// It only stands in until the read that is running arrives and takes its place. A change taken back is not worked out
// here (the card's own lines are not on the screen any more): the screen waits for that read.
export function sheetAnswerAfterChange(attendance,{site,lines=[],to}){
 const here=canonicalSiteName(site),at=row=>canonicalSiteName(row?.siteKey||row?.site);
 let duties=[...(attendance?.otDuties||[])],presence=[...(attendance?.attendanceEquipment||[])];
 for(const line of sheetChangePlan(lines,to).change){
  const number=employeeNumber(line.id);if(!number)continue;
  for(const op of sheetLineOps({kind:line.kind,to,shift:line.shift}).ops){
   if(op.mark==='absent'){
    const gone=row=>lineNumber(row)===number&&row.date===line.date&&row.shift===op.shift&&(op.where==='here'?at(row)===here:at(row)!==here);
    duties=duties.filter(row=>!gone(row));presence=presence.filter(row=>!gone(row));
   }else presence.push({date:line.date,shift:op.shift,site,siteKey:here,employeeKey:idLabel('CMLL',number),employeeId:text(line.id),caliberCode:idLabel('CMLL',number),employeeName:text(line.pulseName||line.name),
    equipment:'No equipment assigned',doors:'',makeModel:'',flag:'zero',flagLabel:'BLUE — Present with 0 trips',trips:0,actual:true,logBooks:[],source:'zero-trip',batches:'',machineBook:''});
  }
 }
 return {...attendance,otDuties:duties,attendanceEquipment:presence};
}
// The lines of a request as people read them, from what it does (ops: [{where:'here'|'away',mark,person,date,shift,…}]).
// A purple line is one line: its change here, with its other change (the duty at the other site) beside it. A change at
// the other site whose change here is not in the request is a line of its own (alone).
export function sheetOpLines(ops){
 const list=Array.isArray(ops)?ops:[],same=(a,b)=>String(a.person)===String(b.person)&&a.date===b.date&&a.shift===b.shift;
 const here=list.filter(op=>op.where!=='away'),alone=list.filter(op=>op.where==='away'&&!here.some(h=>same(h,op)));
 return [...here.map(op=>({op,other:list.find(o=>o.where==='away'&&same(o,op))||null,alone:false})),...alone.map(op=>({op,other:null,alone:true}))];
}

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

// ---- After a change: two colours, and what the changes come to (owner, 6 Dec 2026, his second word) ----
//   "once done make the colour dual after changes done like orange/black or purple/black and viceversa ... also make it
//    blue/green colour for making us know what changes have been done"
// Asked where, he chose: only in the list of changes under the steps. Steps 1 to 3 stay as they are: a changed line
// drops out of them because Pulse-II and the sheet then agree.
//   made Present: the line's own colour + black (orange / black, red / black, purple / black)
//   made Absent:  blue + green
//   taken back:   the line's own colour alone again (it is a mismatch again and leaves the list)
// "Red" is the screen's pink line (trip card saved but not counted); the owner calls it red.
// Double duty (moreOt, lessOt; 15 Dec 2026) is teal-blue ("cyan").
export const SHEET_TONE={noCard:'orange',uncounted:'pink',away:'purple',card:'blue',moreOt:'cyan',lessOt:'cyan'};
export const SHEET_TONE_HEX={orange:'#d46a00',pink:'#c2185b',purple:'#6a3fa0',blue:'#1d5fd1',cyan:'#0e7490',black:'#111111',green:'#15803d'};
export const SHEET_TONE_WORD={orange:'Orange',pink:'Red',purple:'Purple',blue:'Blue',cyan:'Teal',black:'black',green:'green'};
const DECIDED_KINDS=['moreOt','lessOt'];
// The colour of the line a change was made from. A change kept before the colour was stored: Present was orange, Absent blue.
export const sheetChangeKind=change=>SHEET_CHANGE_KINDS.includes(change?.kind)||DECIDED_KINDS.includes(change?.kind)?change.kind:change?.mark==='absent'||change?.undo==='absent'?'card':'noCard';
// {kind,from,to,label,back}: the two colours of a change. A purple line's other change (the duty at the other site, not
// counted) carries purple / black too. A decision for the Final Attendance Roster (15 Dec 2026): black for a day made or kept
// present (A → P, P + OT, remove OT), green for → A.
export function sheetChangeTone(change){
 const kind=sheetChangeKind(change),from=SHEET_TONE[kind];
 if(change?.mark==='card')return {kind,from,to:from,label:SHEET_TONE_WORD[from],back:true};
 const to=isSheetDecision(change?.decision)?(change.decision==='A'&&change.where!=='away'?'green':'black'):kind==='card'?'green':'black';
 return {kind,from,to,label:`${SHEET_TONE_WORD[from]} / ${SHEET_TONE_WORD[to]}`,back:false};
}
export const SHEET_TONE_LEGEND=[
 {kind:'noCard',mark:'present',text:'Orange / black: sheet P, no trip card, made Present'},
 {kind:'uncounted',mark:'present',text:'Red / black: trip card saved but not counted, made Present'},
 {kind:'away',mark:'present',text:'Purple / black: trip card at another site, made Present here'},
 {kind:'card',mark:'absent',text:'Blue / green: trip card present, sheet not P, made Absent'},
];
// What a line of the list says it was. where 'away': the purple line's duty at the other site. paired false: the purple
// line's other change no longer stands (taken back alone before both went together, or changed from HR Pulse).
export function sheetDoneWord(change){
 const lone=change?.paired===false;
 if(isSheetDecision(change?.decision)){
  if(change.where==='away')return lone?'Made A at this site (its line at the sheet\'s site no longer stands)':'Made A at this site: made present at the sheet\'s site';
  return decisionLabel(change.decision)+' in the Final Attendance Roster';
 }
 if(change?.where==='away')return lone?'Not counted at this site (its Present entry at the sheet\'s site no longer stands)':'Not counted at this site: made Present at the sheet\'s site';
 if(change?.mark==='present')return sheetChangeKind(change)!=='away'?'A → P':lone?'A → P (the duty at the other site is counted again)':'A → P (trip card at another site, not counted there)';
 return sheetChangeWord(change?.mark);
}
// Which way a change made moves the pay. A purple line made Present is nil while both of its changes stand (the day is
// paid once); when only one of them still stands, the Present entry here is a loss and the duty not counted at the other
// site a profit. 'with': the duty at the other site of a purple line, said with the line made Present.
const doneSide=change=>{
 const kind=sheetChangeKind(change),lone=change?.paired===false;
 if(isSheetDecision(change?.decision)){
  if(change.where==='away')return 'with';
  const days=decisionDayChange(kind,change.decision);
  return days>0?'loss':days<0?'profit':'nil';
 }
 if(change?.where==='away')return lone?'profit':'with';
 if(kind==='away')return lone?'loss':'nil';
 return sheetLineSide(kind);
};
// The rupees of the changes made (owner, 6 Dec 2026: "Yes, show the totals"). Each change carries its own per-day rate,
// which the server gives only to a login that may see the site's salary. Orange and red made Present: a loss. Blue made
// Absent: a profit. Purple made Present: nil, and its other change is not counted again.
export function sheetDoneMoney(changes){
 const sum={loss:0,lossLines:0,profit:0,profitLines:0,nilLines:0,unknown:0};
 for(const change of changes||[]){
  if(change?.mark!=='present'&&change?.mark!=='absent'&&!isSheetDecision(change?.decision))continue;
  const side=doneSide(change);
  if(side==='with')continue;
  if(side==='nil'){sum.nilLines++;continue;}
  const rate=Number(change.rate)>0?Number(change.rate):0,days=isSheetDecision(change?.decision)?Math.abs(decisionDayChange(sheetChangeKind(change),change.decision))||1:1;
  sum[side+'Lines']++;if(rate)sum[side]+=rate*days;else sum.unknown++;
 }
 return {...sum,loss:Math.round(sum.loss),profit:Math.round(sum.profit)};
}
export const sheetDoneMoneyWords=money=>[money.lossLines?`${money.lossLines} made Present, tentative loss ${rupees(money.loss)}`:'',
 money.nilLines?`${money.nilLines} made Present with the trip card at another site, nil`:'',money.profitLines?`${money.profitLines} made Absent, tentative profit ${rupees(money.profit)}`:'',
 money.unknown?`${money.unknown} with no salary line, not counted`:''].filter(Boolean).join(' · ');
// What one change of the list says in the "Tentative amount" column.
export function sheetDoneLineMoney(change){
 const side=doneSide(change);
 if(side==='with')return 'With the line made Present';
 if(side==='nil')return 'Nil: paid once, here or there';
 const rate=Number(change?.rate)>0?Number(change.rate):0,days=isSheetDecision(change?.decision)?Math.abs(decisionDayChange(sheetChangeKind(change),change.decision))||1:1;
 return !rate?'No salary line':side==='loss'?'Loss '+rupees(rate*days):'Profit '+rupees(rate*days);
}
// The remarks of a Present entry made here.
export const sheetPresentRemarks=({by,reason,approvedBy=[]})=>(SHEET_CHANGE_SOURCE+(by?' · '+by:'')+(approvedBy.length?' · OTP from '+approvedBy.join(', '):'')+' · '+text(reason)).slice(0,2000);
// One OTP for every line. lines: [{date,employee,mark,kind?,site?}] (what is shown; an "away" line is said once, with the
// other site: its duty is not counted, or counted again when the line is taken back).
export function sheetChangeOtpText({site,requestedBy,reason,otp,lines=[],money=null,minutes=CORRECTION_OTP_MINUTES}){
 const shown=lines.slice(0,SHEET_CHANGE_OTP_LINES),more=lines.length-shown.length,n=lines.length;
 const count=mark=>lines.filter(l=>l.mark===mark).length,parts=[['present','Absent → Present'],['absent','Present → Absent'],['card','taken back']].filter(([mark])=>count(mark)).map(([mark,word])=>`${count(mark)} ${word}`);
 return ['Pulse-II '+SHEET_CHANGE_SOURCE,`Attendance change · ${n} line${n===1?'':'s'} · ${site}`,parts.join(' · '),`Asked by: ${requestedBy}`,'',
  ...shown.map((l,i)=>`${i+1}. ${dmy(l.date)} · ${l.employee} · ${sheetChangeWord(l.mark)}${l.kind?' ('+kindLabel(l.kind)+')':''}${l.site?' · duty at '+l.site+(l.mark==='card'?' counted again':' not counted'):''}`),...(more>0?[`… and ${more} more`]:[]),'',
  `Reason: ${reason}`,...(money&&sheetMoneyWords(money)?[sheetMoneyWords(money)+' (one day at the per-day rate; PF and deductions not counted)']:[]),'',`OTP: ${otp}`,
  `Valid ${minutes} minutes, single use. This ONE OTP makes all ${n} change${n===1?'':'s'}, also on days locked by attendance approval. No trip card is made or deleted. Give it only if every line above is right.`].join('\n');
}

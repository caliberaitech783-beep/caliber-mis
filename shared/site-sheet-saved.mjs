// Saved checks of Site Sheet vs Trip Card (owner, 5 Dec 2026): what a saved check counts, the verdict said first, the
// "sorted" ticks and the RESULT sheet of the Excel. The routes are server/routes/site-sheet-checks.mjs, the screen
// src/site-sheet-saved.jsx. Why: the Dhoptala check of November 2026 gave an Excel of nine sheets with no line saying
// "no mismatch", and the owner could not tell whether there was one.
import {trialKey} from './trial-id.mjs';
import {dmy,CORRECTION_KINDS} from './attendance-sheet-check.mjs';
import {DAY_KINDS,SHEET_TABS,VTC_SHEET_NAME,sheetDayLines} from './site-sheet-days.mjs';
import {hrWaitingKeys,fixKey} from './site-sheet-fix.mjs';

export const SAVED_BOOKS=SHEET_TABS.map(tab=>tab.key);
// Owner, 6 Dec 2026: a saved check is deleted only with an OTP; Mohit Chadda and Manish Chadda delete from their own
// login without one (his words: "without mohit chadda and manish chadda id should not be allowed without otp").
// Several ticked checks go under one OTP.
export const DELETE_MAX=50;
export const DELETE_OWN_LOGINS=Object.freeze(['mohitchadda','manishchadda']);
// Who gets the Delete OTP. It first went to Mohit Chadda and Manish Chadda, as every critical OTP. Asked the same day
// "Should the Delete OTP also go to Mohit Chadda alone, like Undo?", the owner answered "Mohit alone". That answer is
// about who gets the OTP: the two logins above still delete from their own login. Only this OTP and the Undo OTP are
// his alone; the other critical OTPs keep their list (CORRECTION_OTP_LOGINS in shared/roster-correction.mjs).
export const DELETE_OTP_LOGINS=Object.freeze(['mohitchadda']);
export const DELETE_OTP_NAME='Mohit Chadda';
export const deleteOtpText=({requestedBy,reason,otp,labels=[],minutes=60})=>[
 'Pulse-II MIS · Site Sheet vs Trip Card',
 `OTP to DELETE ${labels.length} saved check${labels.length===1?'':'s'}: ${otp}`,
 `Asked by: ${requestedBy}`,`Reason: ${reason}`,'',
 ...labels.slice(0,20).map((label,index)=>`${index+1}. ${label}`),...(labels.length>20?[`… and ${labels.length-20} more`]:[]),'',
 `Valid ${minutes} minutes. Give it only if these saved checks are to be deleted. They are kept under Show deleted; attendance does not change.`].join('\n');
// The saved list opens site-wise (A to Z), the newest check first inside a site (owner, 6 Dec 2026).
export const siteWise=list=>[...list].sort((a,b)=>String(a.site||'').localeCompare(String(b.site||''),'en',{sensitivity:'base'})||String(b.at||'').localeCompare(String(a.at||''))||Number(b.id)-Number(a.id));
export const DELETE_REASON_MIN=5,SORTED_MAX=20000;
// The counts kept with a saved check, for the list (the lines themselves are worked out again when it is opened).
// vtc (6 Dec 2026): a check saved before it has none, which reads as 0.
export const SAVED_COUNTS=['people','judged','notJudged','mismatches','open','card','noCard','away','uncounted','vtc','other','corrections','cardsOk','cardsAttention','datesCompared','datesPending',
 'cardsPassed','cardsRejected','otherPassed','otherRejected','left','otherWaiting','moreOt','lessOt'];
// The corrections that are one person on one date; every other kind is about the line itself (EMP. ID, name, site, mark).
const DAY_CORRECTIONS=['no-duty','card-not-counted','duty','other-site','vtc-no-entry','double-one','one-double'];

// One mismatch line, named so that the same line is found again after the sheet is compared again: the person, the date,
// the shift of the Pulse-II duty and the way. The row in the sheet is not part of it.
export const lineSortKey=line=>[String(line.id||'').replace(/\s+/g,'').toUpperCase(),line.date,line.shift||'',line.kind].join('|');
export const SORTED_KEY=/^[A-Z0-9._\/-]{1,40}\|\d{4}-\d{2}-\d{2}\|[A-Za-z0-9 ._-]{0,24}\|[A-Za-z]{1,16}$/;

// Owner, 6 Dec 2026: "clicking on that problem, I will write the description, and if required, I will pass. If required,
// I will reject ... it has to show me how many mismatches are left. Once the mismatch are zero, make everything green."
// A trip card that needs attention and an "other correction" (EMP. ID, name, site, mark) are decided on a saved check:
// Pass (accepted as it is, with a description: no longer left) or Reject (not accepted: it stays left until it is
// corrected or passed). A mismatch line of Step 3 keeps its Sorted tick. decisions: {key: {decision, by, at, remark}}.
export const DECISIONS=['pass','reject'],DECISION_REMARK_MIN=5,DECISIONS_MAX=20000;
const idKey=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9._\/-]+/g,'').slice(0,40);
const ISO_DATE=/^\d{4}-\d{2}-\d{2}$/;
// One trip card attendance: the person's number, the date and the shift.
export const cardDecisionKey=card=>['card',trialKey(card.number)||String(card.number||'').replace(/\D+/g,''),card.date,String(card.shift||'').replace(/[^A-Za-z0-9 ._-]+/g,'').slice(0,24)].join('|');
// One other correction: its kind, the row of the saved sheet (the EMP. ID when it is not a line of the sheet), and the
// date for the kinds that are one date.
const DATED_FIXES=['mark','no-column','blank'];
export const fixDecisionKey=fix=>['fix',fix.kind,Number(fix.row)>0?'ROW'+Number(fix.row):idKey(fix.id),DATED_FIXES.includes(fix.kind)&&ISO_DATE.test(String(fix.date))?fix.date:''].join('|');
export const DECISION_KEY=/^(card\|\d{1,12}\|\d{4}-\d{2}-\d{2}\|[A-Za-z0-9 ._-]{0,24}|fix\|[a-z-]{1,24}\|[A-Z0-9._\/-]{0,48}\|(\d{4}-\d{2}-\d{2})?)$/;
// The corrections that are not one person on one date (those are the mismatch lines of Step 3).
export const otherCorrections=result=>(result?.corrections||[]).filter(fix=>!DAY_CORRECTIONS.includes(fix.kind));
export const decisionWords=held=>!held?'':(held.decision==='pass'?'Passed':'Rejected')+(held.by?' by '+held.by:'')+(held.remark?' · '+held.remark:'');

// Owner, 6 Dec 2026: "make sure undo is done with otp to mohit chadda id". A decision is taken off only with the
// OTP of Mohit Chadda (UNDO_OTP_LOGINS below), and a decided
// problem is not decided again without that Undo: otherwise Passed could be turned to Rejected, or Rejected to Passed,
// with no OTP at all.
// Who gets the Undo OTP. Owner, 6 Dec 2026: asked whether it goes to Mohit Chadda alone or to Mohit Chadda and Manish
// Chadda (as every critical OTP since 5 Dec 2026, CORRECTION_OTP_LOGINS), he answered "Mohit Chadda alone". Only this
// OTP: the other critical OTPs keep their list. Its other controls are the critical OTP's (shared/roster-correction.mjs).
export const UNDO_OTP_LOGINS=Object.freeze(['mohitchadda']);
export const UNDO_OTP_NAME='Mohit Chadda';
const SHIFT_WORDS={S1:'Shift A',S2:'Shift B',S3:'Shift C',A:'Shift A',B:'Shift B',C:'Shift C',D:'Day',N:'Night'};
// What a decision key names, in words, from the key and the saved sheet: for the OTP message and the audit line.
export function decisionSubject(key,sheet=null){
 const [what,a='',b='',c='']=String(key||'').split('|'),people=sheet?.people||[];
 const person=found=>found?[found.id,found.name].filter(Boolean).join(' '):'';
 if(what==='card')return ['Trip card that needs attention',person(people.find(p=>p.number&&String(Number(p.number))===String(Number(a))))||'No. '+a,dmy(b),SHIFT_WORDS[c]||c].filter(Boolean).join(' · ');
 const row=/^ROW(\d+)$/.exec(b);
 return ['Other correction: '+(CORRECTION_KINDS[a]||a),row?person(people.find(p=>Number(p.row)===Number(row[1])))||'row '+row[1]+' of the sheet':b,c?dmy(c):''].filter(Boolean).join(' · ');
}
// The OTP message. about: the problem as the screen names it (the name of a person who is not in the sheet is only there).
export const undoOtpText=({site,book,period,checkId,subject,about='',decision,requestedBy,reason='',otp,minutes})=>[
 'Pulse-II Site Sheet vs Trip Card','Undo a decision: '+(decision?.decision==='pass'?'Passed':'Rejected')+' → undecided (counts as left again)',
 [site,book,period,'saved check no. '+checkId].filter(Boolean).join(' · '),subject,...(about?['On screen: '+about]:[]),decisionWords(decision),
 'Asked by: '+requestedBy,...(reason?['Why: '+reason]:[]),'','OTP: '+otp,`Valid ${minutes} minutes, single use. Give it only if this decision should be undone.`].join('\n');

// What a comparison found, for the verdict and the list. view: siteSheetView(); sortedLines: {lineSortKey: tick}.
// The day lines are of the whole sheet in the dates compared, every batch (view.allLines), so a batch chosen on screen
// does not change the verdict of the check.
// fixes: the corrections made from the summary lists (shared/site-sheet-fix.mjs). A name marked "Sheet correct" waits for
// HR Pulse: it is counted apart (otherWaiting) and is not left (owner, 6 Dec 2026).
export function checkCounts(view,sortedLines={},decisions={},fixes={}){
 const {result}=view,lines=view.allLines||sheetDayLines(result),ticked=lines.filter(line=>sortedLines?.[lineSortKey(line)]).length;
 const of=kind=>lines.filter(line=>line.kind===kind).length;
 const other=Object.entries(result.counts||{}).reduce((sum,[kind,n])=>sum+(DAY_CORRECTIONS.includes(kind)?0:Number(n)||0),0);
 const is=(key,what)=>decisions?.[key]?.decision===what;
 const cards=(view.judged||[]).filter(card=>!card.ok).map(cardDecisionKey),fixList=otherCorrections(result).map(fixDecisionKey);
 const cardsAttention=view.summary?.attention||0,cardsPassed=Math.min(cardsAttention,cards.filter(key=>is(key,'pass')).length),otherPassed=Math.min(other,fixList.filter(key=>is(key,'pass')).length);
 const waiting=hrWaitingKeys(result,fixes),otherWaiting=Math.min(other-otherPassed,otherCorrections(result).filter(fix=>Number(fix.row)>0&&waiting.has(fixKey('hr',fix.row))&&!is(fixDecisionKey(fix),'pass')).length);
 return {people:result.totals.people,judged:result.totals.judged,notJudged:result.totals.notJudged||0,mismatches:lines.length,sorted:ticked,open:lines.length-ticked,
  card:of('card'),noCard:of('noCard'),away:of('away'),uncounted:of('uncounted'),vtc:of('vtc'),moreOt:of('moreOt'),lessOt:of('lessOt'),other,corrections:result.totals.corrections,
  cardsOk:view.summary?.ok||0,cardsAttention,datesCompared:result.dates.judged.length,datesPending:result.dates.pending.length,
  cardsPassed,cardsRejected:cards.filter(key=>is(key,'reject')).length,otherPassed,otherRejected:fixList.filter(key=>is(key,'reject')).length,otherWaiting,
  left:lines.length-ticked+other-otherPassed-otherWaiting+cardsAttention-cardsPassed};
}
// A sheet whose NAME column was not read: no name can be compared, and the result must say so, not "Same".
export const namesNotRead=result=>Boolean(result?.rows?.length)&&result.rows.every(row=>!row.name);

const many=(n,one,more=one+'s')=>n+' '+(n===1?one:more);
// The verdict, said first on screen and on the RESULT sheet. tone: ok (nothing differs), done (every mismatch ticked
// sorted, every other correction and trip card passed), bad (something is left), none (no locked date could be compared).
// left: the problems left = open mismatches + other corrections not passed + trip cards not passed (owner, 6 Dec 2026).
export function checkVerdict(counts){
 const found=counts.mismatches+counts.other;
 if(!counts.datesCompared)return {tone:'none',left:0,text:'NOT COMPARED: no date of this sheet is locked in Pulse-II yet.'};
 if(!found&&!counts.cardsAttention)return {tone:'ok',left:0,text:'NO MISMATCH: every compared day of the '+many(counts.judged,'driver or operator','drivers and operators')+' agrees with the trip cards and log books.'};
 const otherPassed=Math.min(counts.other,Number(counts.otherPassed)||0),cardsPassed=Math.min(counts.cardsAttention,Number(counts.cardsPassed)||0);
 const otherWaiting=Math.max(0,Math.min(counts.other-otherPassed,Number(counts.otherWaiting)||0));
 const left=counts.open+counts.other-otherPassed-otherWaiting+counts.cardsAttention-cardsPassed;
 const decided=(passed,rejected)=>[passed?passed+' passed':'',Number(rejected)?rejected+' rejected':''].filter(Boolean).map(words=>', '+words).join('');
 // No day differs but something else was found: the three day figures are left out, so the verdict never reads
 // "MISMATCH: … 0 mismatches · 0 sorted · 0 open" (owner's saved list, 6 Dec 2026). It still begins with MISMATCH: a trip
 // card of a person who is not in the sheet, or another name on an EMP. ID, is a difference between the two.
 const parts=[many(left,'problem')+' left',...(counts.mismatches>0?[many(counts.mismatches,'mismatch','mismatches')+' (one person on one date)',counts.sorted+' sorted',counts.open+' open']:[])];
 if(counts.other)parts.push(many(counts.other,'other correction')+' (EMP. ID, name, site or mark)'+decided(otherPassed,counts.otherRejected)+(otherWaiting?', '+otherWaiting+' waiting in HR Pulse':''));
 if(counts.cardsAttention)parts.push(many(counts.cardsAttention,'trip card needs','trip cards need')+' attention'+decided(cardsPassed,counts.cardsRejected));
 return {tone:left?'bad':'done',left,text:(left?'MISMATCH: ':'ALL SORTED: ')+parts.join(' · ')};
}

export const RESULT_FILLS={ok:'FF9FE0B0',done:'FF9FE0B0',bad:'FFFFC78A',none:'FFD9D9D9'};
// The first sheet of the Excel: the verdict, then every check with its count and the sheet that lists it.
export function resultSheet(view,{sortedLines={},decisions={},fixes={},fileName='',checkedAt=''}={}){
 const {result}=view,counts=checkCounts(view,sortedLines,decisions,fixes),verdict=checkVerdict(counts),lines=view.allLines||sheetDayLines(result);
 const period=result.dates.compared.length?dmy(result.dates.compared[0])+' to '+dmy(result.dates.compared.at(-1)):'no date to compare';
 const title=result.site+' · '+(view.sheetBook||'All log books')+' · Site sheet against trip cards · RESULT · '+period;
 const say=n=>n?'To correct':'OK · none';
 const sheetOf={card:'Trip card, sheet not P',noCard:'Sheet P, no trip card',away:'Sheet P, no trip card',uncounted:'Card not counted',vtc:VTC_SHEET_NAME,moreOt:'Date x shift',lessOt:'Date x shift'};
 const rows=[
  ['PROBLEMS LEFT (open mismatches, and other corrections and trip cards not passed)',String(counts.left),counts.left?'To correct':'OK · none',''],
  // Double duty (15 Dec 2026) is a line only when the check found one, so a sheet with no double duty reads as before.
  ...DAY_KINDS.filter(kind=>!['moreOt','lessOt'].includes(kind.key)||counts[kind.key]>0).map(kind=>[kind.label,String(counts[kind.key]),say(counts[kind.key]),sheetOf[kind.key]]),
  ['Mismatches in all (one person on one date)',String(counts.mismatches),say(counts.mismatches),'Date x shift'],
  ['· ticked sorted on screen',String(counts.sorted),'',''],
  ['· still open',String(counts.open),say(counts.open),''],
  ['Other corrections (EMP. ID, name, site, mark not understood)',String(counts.other),say(counts.other),'Corrections'],
  ...(counts.otherWaiting?[['· names marked "Sheet correct": waiting for HR Pulse (not counted as left)',String(counts.otherWaiting),'','Sheet corrections']]:[]),
  ['Trip cards that need attention',String(counts.cardsAttention),say(counts.cardsAttention),'Needs attention'],
  ['· passed on screen (trip cards and other corrections)',String(counts.cardsPassed+counts.otherPassed),'',''],
  ['· rejected on screen: still to correct',String(counts.cardsRejected+counts.otherRejected),'',''],
  ['Trip cards matched to the sheet',String(counts.cardsOk),'OK','OK cards'],
  ['Employees in the sheet',String(counts.people),'','Attendance check'],
  ['Compared day by day (drivers and operators, or anyone with a duty in Pulse-II)',String(counts.judged),'','Attendance check'],
  ['NOT compared day by day (helpers, mechanics, supervisors, staff: no trip card work)',String(counts.notJudged),counts.notJudged?'Not checked: Pulse-II has no trip card attendance for them':'','Attendance check'],
  ['Dates compared (locked in Pulse-II)',String(counts.datesCompared),'','Summary'],
  ['Dates NOT compared (not locked in Pulse-II yet)',String(counts.datesPending),counts.datesPending?'Not checked: lock the dates and check again':'','Summary'],
  ...(view.sheetBook?[]:[['In Pulse-II Employee Master at this site, not in the sheet',String(result.listedOnly?.length||0),result.listedOnly?.length?'To look at: left, transferred or missed in the sheet?':'','Not in sheet']]),
  ...(namesNotRead(result)?[['Names','0','Not checked: no NAME column of the sheet was read. Head the column NAME and check again.','']]:[]),
 ];
 // The rows that are a mismatch to correct are highlighted.
 const highlightedRows=new Set(rows.map((row,index)=>row[2]==='To correct'?index:-1).filter(index=>index>=0));
 return {name:'RESULT',title,plainSerial:true,fills:RESULT_FILLS,headerFills:{1:verdict.tone},highlightedRows,
  headerRows:[title+(fileName?' · file: '+fileName:'')+(checkedAt?' · checked '+checkedAt:''),verdict.text,
   'Each line below is one check with its count. Click a name under "Open the sheet" to go to the sheet that lists it; every sheet has a line at the top to come back here. '+many(lines.length,'mismatch line')+' in all.'],
  // A name under "Open the sheet" is a link to that sheet (shared/report-xlsx.mjs links); a sheet the workbook does not hold stays plain text.
  links:rows.map((row,index)=>row[3]?{row:index,column:3,sheet:row[3]}:null).filter(Boolean),
  columns:['Check','Count','Result','Open the sheet'].map(label=>({label})),rows};
}

// Saved checks of Site Sheet vs Trip Card (owner, 5 Dec 2026): what a saved check counts, the verdict said first, the
// "sorted" ticks and the RESULT sheet of the Excel. The routes are server/routes/site-sheet-checks.mjs, the screen
// src/site-sheet-saved.jsx. Why: the Dhoptala check of November 2026 gave an Excel of nine sheets with no line saying
// "no mismatch", and the owner could not tell whether there was one.
import {dmy} from './attendance-sheet-check.mjs';
import {DAY_KINDS,SHEET_TABS,VTC_SHEET_NAME,sheetDayLines} from './site-sheet-days.mjs';

export const SAVED_BOOKS=SHEET_TABS.map(tab=>tab.key);
export const DELETE_REASON_MIN=5,SORTED_MAX=20000;
// The counts kept with a saved check, for the list (the lines themselves are worked out again when it is opened).
// vtc (6 Dec 2026): a check saved before it has none, which reads as 0.
export const SAVED_COUNTS=['people','judged','notJudged','mismatches','open','card','noCard','away','uncounted','vtc','other','corrections','cardsOk','cardsAttention','datesCompared','datesPending'];
// The corrections that are one person on one date; every other kind is about the line itself (EMP. ID, name, site, mark).
const DAY_CORRECTIONS=['no-duty','card-not-counted','duty','other-site','vtc-no-entry'];

// One mismatch line, named so that the same line is found again after the sheet is compared again: the person, the date,
// the shift of the Pulse-II duty and the way. The row in the sheet is not part of it.
export const lineSortKey=line=>[String(line.id||'').replace(/\s+/g,'').toUpperCase(),line.date,line.shift||'',line.kind].join('|');
export const SORTED_KEY=/^[A-Z0-9._\/-]{1,40}\|\d{4}-\d{2}-\d{2}\|[A-Za-z0-9 ._-]{0,24}\|[A-Za-z]{1,16}$/;

// What a comparison found, for the verdict and the list. view: siteSheetView(); sortedLines: {lineSortKey: tick}.
// The day lines are of the whole sheet in the dates compared, every batch (view.allLines), so a batch chosen on screen
// does not change the verdict of the check.
export function checkCounts(view,sortedLines={}){
 const {result}=view,lines=view.allLines||sheetDayLines(result),ticked=lines.filter(line=>sortedLines?.[lineSortKey(line)]).length;
 const of=kind=>lines.filter(line=>line.kind===kind).length;
 const other=Object.entries(result.counts||{}).reduce((sum,[kind,n])=>sum+(DAY_CORRECTIONS.includes(kind)?0:Number(n)||0),0);
 return {people:result.totals.people,judged:result.totals.judged,notJudged:result.totals.notJudged||0,mismatches:lines.length,sorted:ticked,open:lines.length-ticked,
  card:of('card'),noCard:of('noCard'),away:of('away'),uncounted:of('uncounted'),vtc:of('vtc'),other,corrections:result.totals.corrections,
  cardsOk:view.summary?.ok||0,cardsAttention:view.summary?.attention||0,datesCompared:result.dates.judged.length,datesPending:result.dates.pending.length};
}
// A sheet whose NAME column was not read: no name can be compared, and the result must say so, not "Same".
export const namesNotRead=result=>Boolean(result?.rows?.length)&&result.rows.every(row=>!row.name);

const many=(n,one,more=one+'s')=>n+' '+(n===1?one:more);
// The verdict, said first on screen and on the RESULT sheet. tone: ok (nothing differs), done (every mismatch ticked
// sorted), bad (something is open), none (no locked date could be compared).
export function checkVerdict(counts){
 const found=counts.mismatches+counts.other;
 if(!counts.datesCompared)return {tone:'none',text:'NOT COMPARED: no date of this sheet is locked in Pulse-II yet.'};
 if(!found&&!counts.cardsAttention)return {tone:'ok',text:'NO MISMATCH: every compared day of the '+many(counts.judged,'driver or operator','drivers and operators')+' agrees with the trip cards and log books.'};
 const rest=[];
 if(counts.other)rest.push(many(counts.other,'other correction')+' (EMP. ID, name, site or mark)');
 if(counts.cardsAttention)rest.push(many(counts.cardsAttention,'trip card needs','trip cards need')+' attention');
 // No day differs, but something else is still to correct (owner's list, 6 Dec 2026, read "MISMATCH: 0 mismatches").
 if(!counts.mismatches)return {tone:'bad',text:'NO ATTENDANCE MISMATCH, but still to correct: '+rest.join(' · ')};
 const parts=[many(counts.mismatches,'mismatch','mismatches')+' (one person on one date)',counts.sorted+' sorted',counts.open+' open',...rest];
 return {tone:counts.open||counts.other||counts.cardsAttention?'bad':'done',text:(counts.open||counts.other||counts.cardsAttention?'MISMATCH: ':'ALL SORTED: ')+parts.join(' · ')};
}

export const RESULT_FILLS={ok:'FF9FE0B0',done:'FF9FE0B0',bad:'FFFFC78A',none:'FFD9D9D9'};
// The first sheet of the Excel: the verdict, then every check with its count and the sheet that lists it.
export function resultSheet(view,{sortedLines={},fileName='',checkedAt=''}={}){
 const {result}=view,counts=checkCounts(view,sortedLines),verdict=checkVerdict(counts),lines=view.allLines||sheetDayLines(result);
 const period=result.dates.compared.length?dmy(result.dates.compared[0])+' to '+dmy(result.dates.compared.at(-1)):'no date to compare';
 const title=result.site+' · '+(view.sheetBook||'All log books')+' · Site sheet against trip cards · RESULT · '+period;
 const say=n=>n?'To correct':'OK · none';
 const sheetOf={card:'Trip card, sheet not P',noCard:'Sheet P, no trip card',away:'Sheet P, no trip card',uncounted:'Card not counted',vtc:VTC_SHEET_NAME};
 const rows=[
  ...DAY_KINDS.map(kind=>[kind.label,String(counts[kind.key]),say(counts[kind.key]),sheetOf[kind.key]]),
  ['Mismatches in all (one person on one date)',String(counts.mismatches),say(counts.mismatches),'Date x shift'],
  ['· ticked sorted on screen',String(counts.sorted),'',''],
  ['· still open',String(counts.open),say(counts.open),''],
  ['Other corrections (EMP. ID, name, site, mark not understood)',String(counts.other),say(counts.other),'Corrections'],
  ['Trip cards that need attention',String(counts.cardsAttention),say(counts.cardsAttention),'Needs attention'],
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

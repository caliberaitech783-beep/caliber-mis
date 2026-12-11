// Day numbers for date headings (owner, 6 Dec 2026, Gauri Pauni's sheet: SL.NO | EMP ID | ID | NAME OF THE EMPLOYEE |
// DESIGNATION | 1 … 30 | MANUAL ATTEND., no month anywhere, and the heading row written again further down). Such a
// sheet was refused and the site had to retype thirty headings. Now the page asks "Month of this sheet" once and the
// days are read as that month; the month is never guessed. Every ID and name here is made up.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {parseAttendanceSheet,checkAttendanceSheet,sheetReadNotes,monthLength,monthWords,DAY_NUMBERS_CODE,DAY_HEADINGS_MIN} from '../shared/attendance-sheet-check.mjs';
import {readAttendanceFile,sheetMonthChoices} from '../src/attendance-sheet-run.mjs';
import {limitSheet} from '../src/site-sheet-run.mjs';
import {storedSheet} from '../server/routes/site-sheet-checks.mjs';
import {sheetFromFile} from '../shared/three-way-attendance.mjs';
import {applySheetFixes} from '../shared/site-sheet-fix.mjs';

const read=name=>fs.readFileSync(new URL(name,import.meta.url),'utf8');
const iso=(n,month='2026-11')=>month+'-'+String(n).padStart(2,'0');
const days=(from,to)=>Array.from({length:to-from+1},(_,i)=>from+i);
// The site's sheet as Gauri Pauni keeps it: the headings on the first row, the days as numbers, a total after them, and
// the headings written again on row 4 (the second page of the register).
const HEAD=['SL.NO','EMP ID','ID','NAME OF THE EMPLOYEE','DESIGNATION',...days(1,30),'MANUAL ATTEND.'];
const line=(sr,id,name,designation,...marks)=>[sr,id,500+sr,name,designation,...marks];
const SHEET=[
 HEAD,
 line(1,'CMPL901001','RAM KUMAR','TIPPER DRIVER','P','P','P','V'),
 line(2,'CMPL901002','SHYAM LAL','TIPPER DRIVER','P','A','V'),
 [...HEAD],
 line(3,'CMPL901003','MD ARIF','PC OPERATOR','P','P1'),
];

test('a sheet of day numbers with no month is not read: the page is told to ask the month',()=>{
 assert.equal(DAY_NUMBERS_CODE,'day-numbers');
 for(const options of [undefined,{},{month:''},{month:'Nov'},{month:'2026-13'},{month:'2026-00'},{month:'26-11'},{month:'11-2026'},{month:null}])
  assert.throws(()=>parseAttendanceSheet(SHEET,options),error=>{
   assert.equal(error.code,DAY_NUMBERS_CODE,JSON.stringify(options));
   assert.deepEqual(error.days,days(1,30),'the day numbers found, for the page');
   assert.match(error.message,/^The date headings of this sheet are only day numbers \(1, 2, 3 …\)\. Choose the month of this sheet, or write each heading as a full date \(01-11-2026\) and upload again\.$/);
   return true;
  });
});

test('with the month chosen the days are read as dates of that month, and the repeated heading row is passed over',()=>{
 const sheet=parseAttendanceSheet(SHEET,{month:'2026-11'});
 assert.equal(sheet.headerRow,1);
 assert.deepEqual(sheet.dates,days(1,30).map(n=>iso(n)));
 assert.deepEqual(sheet.filledDates,[1,2,3,4].map(n=>iso(n)),'only the days with a mark on some line');
 assert.deepEqual(sheet.missingDates,[]);
 assert.deepEqual(sheet.people.map(p=>[p.row,p.sr,p.id,p.number,p.name,p.designation,p.marks.slice(0,5).join('|')]),[
  [2,'1','CMPL901001','901001','RAM KUMAR','TIPPER DRIVER','P|P|P|V|'],
  [3,'2','CMPL901002','901002','SHYAM LAL','TIPPER DRIVER','P|A|V||'],
  [5,'3','CMPL901003','901003','MD ARIF','PC OPERATOR','P|P1|||'],
 ],'EMP ID is the ID column (not the ID column beside it); row 4 is not an employee');
 assert.ok(sheet.people.every(p=>p.marks.length===30),'one mark per date');
 assert.deepEqual(sheet.noId,[]);
 assert.deepEqual(sheet.dayNumbers,{month:'2026-11',skipped:[]});
 assert.deepEqual(sheet.repeatedHeadings,[4]);
 assert.deepEqual(sheetReadNotes(sheet),['day numbers read as November 2026','row 4 repeats the headings: passed over']);
 // The same file read as another month gives that month's dates: the page reads it again, the file is not chosen again.
 const december=parseAttendanceSheet(SHEET,{month:'2026-12'});
 assert.deepEqual([december.dates[0],december.dates.at(-1),december.filledDates.at(-1),december.dayNumbers.month],['2026-12-01','2026-12-30','2026-12-04','2026-12']);
 assert.deepEqual(december.people.map(p=>p.marks),sheet.people.map(p=>p.marks));
});

test('a day the month does not have is not read, and is named when it holds marks',()=>{
 const HEAD31=['SR NO','EMP. ID','NAME','DESIGNATION',...days(1,31),'TOTAL'];
 const person=marks=>[1,'CMPL901001','RAM KUMAR','TIPPER DRIVER',...marks,31];
 const rows=[HEAD31,person(Array(31).fill('P'))];
 const november=parseAttendanceSheet(rows,{month:'2026-11'});
 assert.deepEqual([november.dates.length,november.dates.at(-1),november.people[0].marks.length],[30,'2026-11-30',30]);
 assert.deepEqual(november.dayNumbers,{month:'2026-11',skipped:[31]});
 assert.deepEqual(sheetReadNotes(november),['day numbers read as November 2026','column 31 not read: November 2026 has 30 days']);
 const december=parseAttendanceSheet(rows,{month:'2026-12'});
 assert.deepEqual([december.dates.length,december.dates.at(-1),december.dayNumbers.skipped],[31,'2026-12-31',[]]);
 assert.deepEqual(sheetReadNotes(december),['day numbers read as December 2026']);
 const february=parseAttendanceSheet(rows,{month:'2027-02'});
 assert.deepEqual([february.dates.length,february.dayNumbers.skipped],[28,[29,30,31]]);
 assert.deepEqual(sheetReadNotes(february),['day numbers read as February 2027','columns 29, 30, 31 not read: February 2027 has 28 days']);
 assert.deepEqual(parseAttendanceSheet(rows,{month:'2028-02'}).dayNumbers.skipped,[30,31],'a leap year has the 29th');
 // A 31st column that nobody marked is not a column left out: nothing is said about it.
 const unmarked=parseAttendanceSheet([HEAD31,[1,'CMPL901001','RAM KUMAR','TIPPER DRIVER',...Array(30).fill('P')]],{month:'2026-11'});
 assert.deepEqual([unmarked.dayNumbers.skipped,sheetReadNotes(unmarked)],[[],['day numbers read as November 2026']]);
 assert.deepEqual(['2026-11','2026-12','2027-02','2028-02','2026-13','2026-00','Nov','',null,undefined].map(monthLength),[30,31,28,29,0,0,0,0,0,0]);
 assert.deepEqual(['2026-11','2027-02','2026-13','x',''].map(monthWords),['November 2026','February 2027','','','']);
});

test('only a rising run of at least five day numbers is read as dates; the second block and a sheet of two months are not',()=>{
 assert.equal(DAY_HEADINGS_MIN,5);
 const person=[1,'CMPL901001','RAM KUMAR',...Array(30).fill('P'),30,...Array(30).fill(2)];
 // 1 … 30 again after the totals (the OT hours of the same days): nothing from there on is a date.
 const twice=parseAttendanceSheet([['SL NO','EMP ID','NAME',...days(1,30),'TOTAL',...days(1,30)],person],{month:'2026-11'});
 assert.deepEqual([twice.dates.length,twice.people[0].marks.join('')],[30,'P'.repeat(30)]);
 // 26 … 31, 1 … 25: the sheet covers two months, so no one month is right. Refused, with or without a month, and the
 // month is not asked (no code).
 const wrap=[['SL NO','EMP ID','NAME',...days(26,31),...days(1,25)],[1,'CMPL901001','RAM KUMAR','P']];
 for(const options of [undefined,{month:'2026-11'}])assert.throws(()=>parseAttendanceSheet(wrap,options),error=>{
  assert.equal(error.code,undefined);
  assert.match(error.message,/^The day numbers in the headings of this sheet do not rise from left to right \(31 is followed by 1\): the sheet covers two months, or a heading is mistyped\. Write each heading as a full date \(01-11-2026\) and upload again\.$/);
  return true;
 });
 assert.throws(()=>parseAttendanceSheet([['EMP ID','NAME',1,2,3,5,4,6],[' CMPL901001','RAM','P']],{month:'2026-11'}),/\(5 is followed by 4\)/,'a mistyped heading is named');
 // Fewer than five day numbers are not a row of dates (a serial number, a count, a shift number).
 for(const options of [undefined,{month:'2026-11'}])
  assert.throws(()=>parseAttendanceSheet([['SL NO','EMP ID','NAME',1,2,3,4],[1,'CMPL901001','RAM KUMAR','P']],options),error=>!error.code&&/no EMP\. ID column with a date column/.test(error.message));
 assert.throws(()=>parseAttendanceSheet([['SL NO','EMP ID','NAME',1,2,3,4,5],[1,'CMPL901001','RAM KUMAR','P']]),error=>error.code===DAY_NUMBERS_CODE);
 // 0, 32, 1.5 and "001" are not days of a month.
 assert.throws(()=>parseAttendanceSheet([['EMP ID',0,32,1.5,'001',1,2,3,4],['CMPL901001','P']],{month:'2026-11'}),/no EMP\. ID column with a date column/);
 assert.deepEqual(parseAttendanceSheet([['EMP ID',32,0,1,2,3,4,5],['CMPL901001',null,null,'P','A','P','A','P']],{month:'2026-11'}).dates,[1,2,3,4,5].map(n=>iso(n)));
 // Day numbers typed as text ("01", "2"), a part of the month (16 to 20), and a day left out of the headings.
 const written=parseAttendanceSheet([['EMP ID','NAME','01','02','03','04','05','6','7'],['CMPL901001','RAM KUMAR','P','P','P','P','P','P','A']],{month:'2026-11'});
 assert.deepEqual([written.dates,written.people[0].marks.join('')],[days(1,7).map(n=>iso(n)),'PPPPPPA']);
 const week=parseAttendanceSheet([['EMP ID','NAME',...days(16,20)],['CMPL901001','RAM KUMAR','P','P','A','P','P']],{month:'2026-11'});
 assert.deepEqual([week.dates,week.missingDates,week.dayNumbers.skipped],[days(16,20).map(n=>iso(n)),[],[]]);
 const gap=parseAttendanceSheet([['EMP ID','NAME',1,2,4,5,6],['CMPL901001','RAM KUMAR','P','P','P','P','P']],{month:'2026-11'});
 assert.deepEqual([gap.dates,gap.missingDates],[[1,2,4,5,6].map(n=>iso(n)),[iso(3)]],'the 3rd has no column, as in a sheet of full dates');
 // The headings may sit under title rows, as in a sheet of full dates.
 const titled=parseAttendanceSheet([['GAURI PAUNI OC'],['ATTENDANCE'],[],HEAD,line(1,'CMPL901001','RAM KUMAR','TIPPER DRIVER','P')],{month:'2026-11'});
 assert.deepEqual([titled.headerRow,titled.people[0].row,titled.filledDates],[4,5,[iso(1)]]);
});

test('a sheet with full dates is read as before, whatever month is given; its repeated heading row is passed over too',()=>{
 const day=n=>new Date(Date.UTC(2026,10,n));
 const DATED_HEAD=['SR NO','EMP. ID','NAME','DESIGNATION',day(1),day(2),day(3)];
 const DATED=[DATED_HEAD,[1,'CMPL901001','RAM KUMAR','TIPPER DRIVER','P','A','V'],[...DATED_HEAD],[2,'CMPL901002','SHYAM LAL','TIPPER DRIVER','P','P','P'],['S. No','Employee ID','Name','Designation'],[3,'CMPL901003','MD ARIF','PC OPERATOR','A','A','A']];
 const plain=parseAttendanceSheet(DATED);
 assert.deepEqual(parseAttendanceSheet(DATED,{month:'2026-10'}),plain,'a month is never laid over full dates');
 assert.equal('dayNumbers' in plain,false);
 assert.deepEqual([plain.dates,plain.people.map(p=>p.row),plain.repeatedHeadings],[[1,2,3].map(n=>iso(n)),[2,4,6],[3,5]]);
 assert.deepEqual(sheetReadNotes(plain),['rows 3, 5 repeat the headings: passed over']);
 // Before, such a row was a person whose EMP. ID "could not be read": one false correction per page of the register.
 const result=checkAttendanceSheet({sheet:plain,site:'Sasti OC',people:[],lines:[],lockedDays:[],today:iso(23)});
 assert.deepEqual(result.rows.map(r=>r.id),['CMPL901001','CMPL901002','CMPL901003']);
 assert.equal(result.corrections.some(c=>/^EMP/i.test(c.id)),false);
 // A sheet read the plain way says nothing more, and keeps exactly the fields it had.
 const usual=parseAttendanceSheet(DATED.slice(0,2));
 assert.deepEqual(Object.keys(usual),['people','dates','filledDates','missingDates','noId','headerRow']);
 assert.deepEqual([sheetReadNotes(usual),sheetReadNotes(null),sheetReadNotes({})],[[],[],[]]);
});

test('the file reader asks for the month only when the file has no worksheet of full dates',async()=>{
 const reader=books=>({readSheetNames:async()=>Object.keys(books),default:async(file,{sheet})=>books[sheet]});
 const notes=[['S.No','Total'],[1,1163]];
 const day=n=>new Date(Date.UTC(2026,10,n));
 const DATED=[['SR NO','EMP. ID','NAME',day(1),day(2)],[1,'CMPL901009','FULL DATES','P','A']];
 // No month yet: refused with the code, so the page asks "Month of this sheet".
 await assert.rejects(readAttendanceFile({},reader({Sheet1:notes,NOV:SHEET})),error=>error.code===DAY_NUMBERS_CODE&&/only day numbers/.test(error.message));
 await assert.rejects(readAttendanceFile({},reader({Sheet1:notes,NOV:SHEET}),{month:''}),error=>error.code===DAY_NUMBERS_CODE);
 // The month chosen: the same file is read.
 const numbered=await readAttendanceFile({},reader({Sheet1:notes,NOV:SHEET}),{month:'2026-11'});
 assert.deepEqual([numbered.sheetName,numbered.people.length,numbered.dayNumbers,numbered.filledDates,numbered.repeatedHeadings],['NOV',3,{month:'2026-11',skipped:[]},[1,2,3,4].map(n=>iso(n)),[4]]);
 // A worksheet of full dates is always taken, also when it comes after the day-number worksheet and a month is given.
 for(const options of [undefined,{month:'2026-10'}]){
  const dated=await readAttendanceFile({},reader({NOV:SHEET,DATED}),options);
  assert.deepEqual([dated.sheetName,dated.people[0].id,'dayNumbers' in dated],['DATED','CMPL901009',false]);
 }
 // Two day-number worksheets: the first that reads as the month is taken.
 const second=await readAttendanceFile({},reader({EMPTY:[HEAD],NOV:SHEET}),{month:'2026-11'});
 assert.equal(second.sheetName,'NOV');
 // What stops the read under the month chosen is said as it is, and the month is not asked again.
 await assert.rejects(readAttendanceFile({},reader({EMPTY:[HEAD]}),{month:'2026-11'}),error=>!error.code&&/^No employee line was found under the headings of this sheet\.$/.test(error.message));
 // A sheet of two months is refused with its own reason, never by asking a month.
 const wrap=[['SL NO','EMP ID','NAME',...days(26,31),...days(1,25)],[1,'CMPL901001','RAM KUMAR','P']];
 for(const options of [undefined,{month:'2026-11'}])await assert.rejects(readAttendanceFile({},reader({A:wrap}),options),error=>!error.code&&/do not rise from left to right/.test(error.message));
 await assert.rejects(readAttendanceFile({},reader({Sheet1:notes}),{month:'2026-11'}),error=>!error.code&&/no EMP\. ID column/.test(error.message));
});

test('what goes on from the read is a sheet of full dates: compared, cut to dates and saved like any other',()=>{
 const sheet=parseAttendanceSheet(SHEET,{month:'2026-11'});
 // Saved checks keep IDs, names, designations, marks and the dates in full; how the file was read is not kept.
 const kept=storedSheet({...sheet,sheetName:'NOV'});
 assert.deepEqual(Object.keys(kept).sort(),['dates','filledDates','headerRow','missingDates','noId','people','sheetName']);
 assert.deepEqual([kept.dates.length,kept.dates[0],kept.people.length,kept.people[2].marks.slice(0,2)],[30,'2026-11-01',3,['P','P1']]);
 assert.deepEqual(sheetReadNotes(kept),[],'a saved check opened again is a sheet of full dates');
 // From / To on the screen keep the notes of the read.
 const cut=limitSheet(sheet,'2026-11-02','2026-11-03');
 assert.deepEqual([cut.filledDates,cut.dayNumbers,cut.repeatedHeadings],[[iso(2),iso(3)],sheet.dayNumbers,[4]]);
 // The comparison meets Pulse-II on the dates of the month chosen.
 const master=number=>({number:String(number),found:true,name:'',designation:'',siteLabel:'Sasti OC',atSite:true,working:true,left:false});
 const result=checkAttendanceSheet({sheet,site:'Sasti OC',people:[master(901001),master(901002),master(901003)],today:iso(23),lockedDays:[1,2,3,4].map(n=>'sasti ob|'+iso(n)),
  lines:[1,2,3].map(n=>({date:iso(n),shift:'S1',site:'Sasti OC',siteKey:'sasti ob',caliberCode:'CMLL901001',employeeId:'E1',employeeName:'RAM KUMAR',books:'TC'+n,doors:'V1'}))});
 assert.deepEqual(result.dates.judged,[1,2,3,4].map(n=>iso(n)));
 assert.deepEqual(result.rows[0].cells.map(c=>[c.date,c.mark,c.state]),[[iso(1),'P',''],[iso(2),'P',''],[iso(3),'P',''],[iso(4),'V','vtc']]);
 // Trip Card vs Bio-punch reads the same sheet.
 const mine=sheetFromFile(sheet);
 assert.deepEqual([[...mine.dates],mine.marks.get('901002|'+iso(3))?.kind],[[1,2,3,4].map(n=>iso(n)),'vtc']);
});

test('the months offered run from this month back to the first operating month, and none is chosen for the user',()=>{
 assert.deepEqual(sheetMonthChoices('2026-12-06'),['2026-12','2026-11']);
 assert.deepEqual(sheetMonthChoices('2026-11-15'),['2026-11']);
 assert.deepEqual(sheetMonthChoices('2027-02-01'),['2027-02','2027-01','2026-12','2026-11'],'the year turns');
 assert.deepEqual(sheetMonthChoices('2026-10-31'),[],'before Pulse-II started there is nothing to compare');
 assert.deepEqual(sheetMonthChoices(''),[]);
 assert.equal(sheetMonthChoices('2099-01-01').length,120,'never an endless list');
});

// Draws the real "Month of this sheet" question (src/sheet-month-ask.jsx) with a fixed list of months.
async function monthQuestion(){
 const source=read('../src/sheet-month-ask.jsx').replace(/^import .*;\r?\n/gm,'').replace(/^export default /m,'');
 const {code}=await transformWithOxc(source,'sheet-month-ask.jsx',{jsx:{runtime:'classic'}});
 const env={React,useEffect:React.useEffect,useState:React.useState,monthWords,sheetMonthChoices:()=>['2026-12','2026-11']};
 const SheetMonthAsk=new Function(...Object.keys(env),code+'\n;return SheetMonthAsk;')(...Object.values(env));
 return props=>renderToStaticMarkup(React.createElement(SheetMonthAsk,{fileName:'GOURI POUNI.xlsx',onRead(){},...props}));
}
test('the month question starts on no month, and the button reads only once a month is chosen',async()=>{
 const draw=await monthQuestion();
 const asked=draw({});
 assert.match(asked,/<div class="asc-month" role="group" aria-label="Month of this sheet">/);
 assert.match(asked,/Which month is this sheet\?/);assert.match(asked,/Pulse-II does not guess it/);
 assert.match(asked,/<select><option value="" selected="">Select the month<\/option><option value="2026-12">December 2026<\/option><option value="2026-11">November 2026<\/option><\/select>/,'the newest month first, none chosen');
 assert.match(asked,/<button type="button" class="asc-run" disabled="">Select the month first<\/button>/);
 // A month chosen and read: said, and the button stays off until another month is chosen.
 const done=draw({month:'2026-11',done:true});
 assert.match(done,/<option value="2026-11" selected="">November 2026<\/option>/);
 assert.match(done,/<button type="button" class="asc-run" disabled="">Read as November 2026<\/button>/);
 assert.match(done,/Read as November 2026\. For another month, choose it here and press the button: the file need not be chosen again\./);
 // The read under the month chosen failed (the error is said by the page): the button can be pressed again.
 const again=draw({month:'2026-11',done:false});
 assert.match(again,/<button type="button" class="asc-run">Read the days as November 2026<\/button>/);
 assert.doesNotMatch(again,/need not be chosen again/);
 // While the file is read, or a check runs, nothing can be pressed.
 assert.match(draw({month:'2026-11',busy:true}),/<select disabled="">[\s\S]*<button type="button" class="asc-run" disabled="">Reading the file…<\/button>/);
 assert.match(draw({month:'2026-11',disabled:true}),/<select disabled="">[\s\S]*<button type="button" class="asc-run" disabled="">Read the days as November 2026<\/button>/);
 const source=read('../src/sheet-month-ask.jsx');
 assert.match(source,/const \[chosen,setChosen\]=useState\(month\);/,'the month comes from the page: none until the user chooses');
 assert.match(source,/const months=sheetMonthChoices\(\)/);
 assert.match(source,/onClick=\{\(\)=>onRead\(chosen\)\}/);
});

test('the three pages that take the site sheet ask the month and read the same file again',()=>{
 const pages={site:read('../src/site-sheet-trip-card.jsx'),hr:read('../src/hr-sheet-biometric.jsx'),bio:read('../src/trip-card-biopunch.jsx')};
 for(const [name,page] of Object.entries(pages)){
  assert.match(page,/import SheetMonthAsk from '\.\/sheet-month-ask\.jsx';/,name);
  assert.match(page,/readAttendanceFile\(picked,undefined,\{month\}\)/,name+' reads the file as the month chosen');
  assert.match(page,/const asks=error\.code===DAY_NUMBERS_CODE;/,name+' asks the month instead of showing an error');
  assert.match(page,/error:asks\?'':error\.message,numbered:asks\|\|month\?\{picked,month:asks\?'':month\}:null/,name+' keeps the file for the read under a month');
  assert.match(page,/numbered:read\.dayNumbers\?\{picked,month\}:null/,name+' keeps the question only for a sheet read from day numbers');
  assert.match(page,/\{file\.numbered&&<SheetMonthAsk fileName=\{file\.name\} month=\{file\.numbered\.month\} done=\{Boolean\(sheet\)\} busy=\{file\.busy\} disabled=\{run\.busy\} onRead=\{month=>read(?:File|Sheet)\((?:book,)?file\.numbered\.picked,month\)\}\/>\}/,name);
  assert.match(page,/\{sheetReadNotes\(sheet\)\.map\(note=>' · '\+note\)\.join\(''\)\}/,name+' says how the sheet was read');
 }
 // Site Sheet vs Trip Card: each log book tab keeps its own file and month; the saved list names a file that waits.
 assert.match(pages.site,/const readFile=async\(key,picked,month=''\)=>\{/);
 assert.match(pages.site,/if\(t\.file\.numbered&&!t\.file\.sheet\)return \{tone:'wait',text:'Choose the month of this sheet'\};/);
 assert.match(pages.site,/The dates open once the month of this sheet is chosen in Step 1\./);
 // Trip Card vs Bio-punch runs without a sheet too: with a file that waits for its month, Check waits (or the file is removed).
 assert.match(pages.bio,/const awaitsMonth=Boolean\(file\.numbered&&!sheet\);/);
 assert.match(pages.bio,/disabled=\{!site\|\|run\.busy\|\|Boolean\(problem\)\|\|file\.busy\|\|awaitsMonth\}/);
 assert.match(pages.bio,/is not compared until its month is chosen\. <button[^>]*onClick=\{removeFile\}>Remove the file<\/button>/);
 assert.match(read('../src/attendance-sheet-check.css'),/\.asc-month\{/);
 // The reader is given no month by anything but the user's choice: no page passes a month of its own.
 for(const page of Object.values(pages))assert.doesNotMatch(page,/readAttendanceFile\([^)]*\{month:/);
});

// ---- With "Give the ID" (another change of 6 Dec 2026: a line with no EMP. ID keeps its marks, shared/site-sheet-fix.mjs) --
test('a line with no EMP. ID in a day-number sheet keeps one mark per date of the month, and its designation as written',()=>{
 const rows=[HEAD,line(1,'CMPL901001','RAM KUMAR','TIPPER DRIVER','P','P'),line(2,'','NO ID MAN','Asst. Tipper Driver','P','A','V'),line(3,'CMPL901003','MD ARIF','PC OPERATOR','P')];
 const sheet=parseAttendanceSheet(rows,{month:'2026-11'});
 assert.deepEqual(sheet.noId.map(held=>[held.row,held.name,held.designation,held.marks.length,held.marks.slice(0,4).join('|')]),[[3,'NO ID MAN','Asst. Tipper Driver',30,'P|A|V|']],
  'the designation keeps its letters: an "s" is not a space');
 // 31 day columns read as November: the line holds the 30 days of the month, as every person's line does.
 const wide=parseAttendanceSheet([[...HEAD.slice(0,5),...days(1,31)],line(1,'CMPL901001','RAM KUMAR','TIPPER DRIVER','P'),line(2,'','NO ID MAN','TIPPER DRIVER','P')],{month:'2026-11'});
 assert.deepEqual([wide.dates.length,...wide.noId.map(held=>held.marks.length)],[30,30]);
 // Kept with the saved check and given its ID with the OTP, it is a person of the sheet on the dates of that month.
 const stored=storedSheet(sheet);
 assert.deepEqual(stored.noId.map(held=>[held.row,held.designation,held.marks.length]),[[3,'Asst. Tipper Driver',30]]);
 const given=applySheetFixes(stored,{'id|ROW3':{id:'CMPL901002',name:'NO ID MAN'}});
 assert.deepEqual(given.people.map(p=>[p.row,p.id,p.number,p.designation,p.marks.length]),[[2,'CMPL901001','901001','TIPPER DRIVER',30],[3,'CMPL901002','901002','Asst. Tipper Driver',30],[4,'CMPL901003','901003','PC OPERATOR',30]]);
 assert.deepEqual(given.noId,[]);
 assert.equal(given.dates.length,30);
});

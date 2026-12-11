// Owner, 4 Dec 2026: "give option to make multiple A to P and P to A with single OTP". An Excel sheet, or one date with
// the people ticked, becomes the lines of one request (shared/roster-correction-sheet.mjs). Made-up people.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readCorrectionSheet,peopleToChange,CORRECTION_SHEET_HEADINGS,correctionTemplateSheets} from '../shared/roster-correction-sheet.mjs';
import {CORRECTION_REASONS,CORRECTION_BATCH_MAX} from '../shared/roster-correction.mjs';

const days=[];for(let d=1;d<=30;d++)days.push('2026-11-'+String(d).padStart(2,'0'));
const person=(number,name,marks)=>({number,employeeId:'CMPL'+number,name,days:Object.fromEntries(Object.entries(marks).map(([date,mark])=>[date,{mark}]))});
const people=[person('101','Ram Kumar',{'2026-11-09':'P','2026-11-10':'A','2026-11-11':'HD','2026-11-12':'PH'}),person('102','Sita Devi',{'2026-11-09':'A','2026-11-10':'P'})];
const head=CORRECTION_SHEET_HEADINGS;

test('the sheet: lines by Employee ID and date, the reason by its number, every line checked against the roster',()=>{
 const rows=[['Final Attendance Roster corrections'],head,
  ['CMPL101','09-11-2026','A',1,'Shift in-charge confirmed he was not on duty'],
  ['cmll-102',new Date(Date.UTC(2026,10,9)),'Present','3','Machine was down, register checked'],
  [101,'2026-11-11','absent',CORRECTION_REASONS.A[3],'Recorded on the wrong date by mistake'],
  ['','','','',''],
  ['CMPL999','09-11-2026','A',1,'Somebody not on this roster'],
  ['CMPL101','09/13/2026','A',1,'A date that is not a date at all'],
  ['CMPL101','2026-12-01','A',1,'A date outside this month roster'],
  ['CMPL101','2026-11-12','A',1,'A public holiday is not changed here'],
  ['CMPL101','2026-11-10','A',1,'Already absent on that very day'],
  ['CMPL102','2026-11-10','P',1,'Already present on that very day'],
  ['CMPL102','2026-11-10','A',9,'Reason number that is not in list'],
  ['CMPL102','2026-11-10','A',2,'short'],
  ['CMPL102','2026-11-10','X',2,'Change to is not A and not P'],
  ['CMPL101','09-11-2026','A',2,'The same person and date a second time']];
 const {items,problems,found}=readCorrectionSheet(rows,{people,days});
 assert.equal(found,true);
 assert.deepEqual(items.map(i=>[i.row,i.number,i.date,i.to,i.from]),[[3,'101','2026-11-09','A','P'],[4,'102','2026-11-09','P','A'],[5,'101','2026-11-11','A','HD']]);
 assert.deepEqual([items[0].reason,items[1].reason,items[2].reason],[CORRECTION_REASONS.A[0],CORRECTION_REASONS.P[2],CORRECTION_REASONS.A[3]]);
 assert.equal(items[1].name,'Sita Devi');
 assert.deepEqual(problems.map(p=>p.row),[7,8,9,10,11,12,13,14,15,16]);
 const why=problems.map(p=>p.why).join('|');
 assert.match(why,/Not on this site's roster.*Date not understood.*not a day of this roster.*The day is PH.*already Absent.*already Present.*number 1 to 6.*at least 10 letters.*write A \(Absent\) or P \(Present\).*twice in the file/);
});

test('no heading row: nothing is read; more than the request holds: said',()=>{
 assert.deepEqual(readCorrectionSheet([['a','b'],['CMPL101','2026-11-09']],{people,days}),{items:[],problems:[],found:false});
 const many=[];for(let n=1;n<=CORRECTION_BATCH_MAX+1;n++)many.push(person(String(1000+n),'P'+n,{'2026-11-09':'P'}));
 const rows=[head,...many.map(p=>[p.employeeId,'2026-11-09','A',1,'Verified by the shift in-charge'])];
 const result=readCorrectionSheet(rows,{people:many,days});
 assert.equal(result.items.length,CORRECTION_BATCH_MAX+1);
 assert.match(result.problems.at(-1).why,/at most 100 days/);
});

test('one date, many people: who can be made Absent, and who Present',()=>{
 assert.deepEqual(peopleToChange(people,'2026-11-09','A').map(p=>p.number),['101']);
 assert.deepEqual(peopleToChange(people,'2026-11-09','P').map(p=>p.number),['102']);
 assert.deepEqual(peopleToChange(people,'2026-11-11','A').map(p=>p.number),['101'],'a Half day can be made Absent');
 assert.deepEqual(peopleToChange(people,'2026-11-12','A'),[]);
});

test('the download template has the exact upload columns, a blank entry sheet and a separate labelled example',()=>{
 const sheets=correctionTemplateSheets();
 assert.deepEqual(sheets.map(sheet=>sheet.name),['Corrections','Example - do not upload','Instructions']);
 assert.deepEqual(sheets[0].columns.map(column=>column.label),CORRECTION_SHEET_HEADINGS);
 assert.deepEqual(sheets[0].rows,[]);assert.equal(sheets[0].columns[0].key,'__rowNumber');
 assert.match(sheets[1].headerRows[0][0],/EXAMPLE ONLY.*do not upload/i);
 assert.deepEqual(sheets[1].rows[0],['CMLL20658','09-11-2026','P','3','Biometric punch was not recorded']);
 assert.match(sheets[2].rows.map(row=>row.join(' ')).join('|'),/DD-MM-YYYY.*only A.*1 to 6.*Minimum 10.*one row per Employee ID and date/i);
});

test('the screen: many people under one request, and the list of every change',()=>{
 const page=readFileSync(new URL('../src/final-roster.jsx',import.meta.url),'utf8');
 assert.match(page,/function CorrectMany\(/);assert.match(page,/\/api\/final-roster\/correction\/many/);
 assert.match(page,/function CorrectionAudit\(/);assert.match(page,/\/api\/final-roster\/corrections\?month=/);
 assert.match(page,/Present \/ Absent changes/);
 assert.match(page,/Download Excel Template/);assert.match(page,/Final-Attendance-Correction-Template\.xlsx/);
});

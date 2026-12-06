// A week of the attendance register built for one sheet's own site (owner, 6 Dec 2026: "Site Sheet vs Trip Card builds
// only its own site", then "Yes, build all").
//
// Site Sheet vs Trip Card reads the register cut to one site and the sheet's people (shared/site-sheet-cut.mjs). The cut
// was made from weeks built for every site: a card saved at any site had the whole week of every site built again before
// the check of one site could open (8 to 17 seconds a week on live). The cut cannot simply be made first, because a line
// that it keeps is worked out from more than the cards at the site:
//  - a person's duties at every site decide the colour and the "Also worked ... at <site>" of each of their lines, and a
//    training or OD day is dropped when the person has any duty that day at any site;
//  - a person can stand on another person's card as its second operator;
//  - two cards of one machine in one shift, of different people, make each other's hours invalid when their HMR overlaps;
//  - a card named twice (the same scan, or the same figures) counts once, whichever copy comes first.
// So the build reads every card as before (the person, shift, machine and repeats of each), and then keeps on working
// with only:
//  1. everyone the check can show a line of: the people with a card, a second-operator place or a zero-trip, training
//     or OD entry at the sheet's site, and the people the sheet names (by the number of their line, their Employee ID or
//     the ID saved on a card), wherever they worked;
//  2. every card and entry of those people, at every site, the cards they are second operator on, and every card at the
//     sheet's site;
//  3. for each of those cards, every card of the same machine, date, shift and site (the HMR overlap is judged in that set).
// Each rule may take more than is needed, never less: a person taken is taken with everything they have, so their lines
// come out as in the build of every site; a card taken only by rule 3 gives lines of a person who is not taken, and those
// lines are left out again at the end (they are neither at the site nor of a person of the sheet).
// test/site-sheet-week.test.mjs builds made-up weeks both ways and compares the check's answer line for line.
import {createHash} from 'node:crypto';
import {sheetCutTests} from '../../shared/site-sheet-cut.mjs';
import {employeeNumber} from '../../shared/hr-employee-master.mjs';
import {lineNumber} from '../../shared/attendance-sheet-check.mjs';

// The mark a week built for a sheet carries, so an answer is never put together from a week built for another sheet.
export const sheetWeekMark=sheet=>createHash('sha256').update(JSON.stringify([sheetCutTests(sheet).siteKey,[...(sheet?.numbers||[])].map(String)])).digest('hex').slice(0,24);

// rows: the build's cards after its repeats were taken out (site, employeeKey, employeeId, caliberCode, savedEmployeeId).
// entries: the zero-trip, training and OD entries. secondOf(row) / entryPerson(entry): the person the build counts as the
// card's second operator / for the entry, or nothing. groupOf(row): the build's own key of the cards whose HMR it compares
// ('' for a card it does not compare).
export function sheetWeekScope({sheet,rows,entries,secondOf,entryPerson,groupOf}){
 const tests=sheetCutTests(sheet),{siteKey,numbers}=tests,people=new Set(),seconds=new Map(),entryKeys=new Map();
 const named=(employeeId,caliberCode,saved)=>numbers.size>0&&(numbers.has(lineNumber({employeeId,caliberCode}))||numbers.has(employeeNumber(employeeId))||numbers.has(employeeNumber(saved)));
 const rowNamed=row=>named(row.employeeId,row.caliberCode,row.savedEmployeeId);
 for(const row of rows){
  const here=tests.here(row);
  if(row.employeeKey&&(here||rowNamed(row)))people.add(row.employeeKey);
  const second=secondOf(row);
  if(second?.identityKey){seconds.set(row,second.identityKey);if(here||named(second.employeeId,second.caliberCode))people.add(second.identityKey);}
 }
 for(const entry of entries){
  const person=entryPerson(entry);
  if(!person?.identityKey)continue;
  entryKeys.set(entry,person.identityKey);
  if(tests.here(entry)||named(person.employeeId,person.caliberCode))people.add(person.identityKey);
 }
 const kept=new Set(),groups=new Set();
 for(const row of rows){
  if(!(tests.here(row)||(row.employeeKey&&people.has(row.employeeKey))||people.has(seconds.get(row))||rowNamed(row)))continue;
  kept.add(row);
  const set=groupOf(row);if(set)groups.add(set);
 }
 if(groups.size)for(const row of rows)if(!kept.has(row)){const set=groupOf(row);if(set&&groups.has(set))kept.add(row);}
 return {siteKey,mark:sheetWeekMark(sheet),people,
  row:row=>kept.has(row),
  entry:entry=>people.has(entryKeys.get(entry)),
  // A duty or presence line: at the site, or of a person taken whole.
  line:line=>line.siteKey===siteKey||Boolean(line.employeeKey&&people.has(line.employeeKey)),
  // A review item: exactly the cut's own test, so nothing the check reads is left out and nothing else is carried.
  exception:tests.exception};
}

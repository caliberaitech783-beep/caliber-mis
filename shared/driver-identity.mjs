// One identity rule for every report that counts drivers or people (owner, 1 Dec 2026, R4).
//   - A real Employee ID is one person by its number: CMPL10001, CMLL10001 and 10001 are one person, whatever spelling of
//     the name is written beside it (owner, 29 Nov 2026; personKey in shared/employee-identity.mjs).
//   - A shared dummy ID (shared/dummy-employee-ids.mjs: CMLL8856, CMPL8856 or the bare 8856) stands for many temporary
//     drivers, so it never joins two cards by itself: the key is the dummy ID and the written name, and a card with no
//     name stays a driver of its own (its record id is in the key), so unnamed temporary drivers are never merged.
//   - Any other written ID keeps the ID and the name; a card with neither an ID nor a name stays on its own.
// Only an Employee ID number is a person for joining cards (isPersonKey): a dummy, missing or unresolved ID never makes a
// "same driver" overlap. A dummy ID or a missing ID is never counted among distinct people (personIdOf).
import {personKey} from './employee-identity.mjs';
import {dummyEmployeeId} from './dummy-employee-ids.mjs';
import {newRulesApplyOn} from './duty-date-rules.mjs';

const text=v=>String(v??'').trim();
const nameKey=v=>text(v).toUpperCase().replace(/\s+/g,' ');
const PERSON='["id",';
// personIdOf counts people for duties under the new rules only (shared/duty-date-rules.mjs).
const NEW_RULES_DATE='2026-12-01';

// Owner, 1 Dec 2026 (cutoff): a duty dated before 1 December 2026, Shift A, keeps the earlier key exactly (a person by the
// Employee ID number unless CMLL / CMPL names a dummy ID; anything else by the ID and the written name), so November
// driver counts and overlaps stay as they were.
export function earlierDriverKey(id,name){
 const raw=text(id),person=personKey(raw);
 if(person&&!dummyEmployeeId(raw))return JSON.stringify(['id',person]);
 return JSON.stringify([raw.toUpperCase(),text(name).toUpperCase().replace(/\s+/g,' ')]);
}
export function driverIdentityKey(id,name,recordId='',date=''){
 if(!newRulesApplyOn(date))return earlierDriverKey(id,name);
 const raw=text(id),written=nameKey(name),shared=dummyEmployeeId(raw,{date});
 if(shared)return JSON.stringify(['dummy',shared,written||'card:'+text(recordId)]);
 const person=personKey(raw);
 if(person)return JSON.stringify(['id',person]);
 if(!raw&&!written)return JSON.stringify(['none','card:'+text(recordId)]);
 return JSON.stringify([raw.toUpperCase().replace(/\s+/g,' '),written]);
}
export const isPersonKey=key=>String(key??'').startsWith(PERSON);

// The person a written Employee ID names, the key distinct people are counted by: the Employee ID number (CMLL10001 for
// CMPL10001, CMLL10001 and 10001), else the ID as written without spaces; '' for a dummy ID or no ID at all.
export function personIdOf(...values){
 for(const value of values){
  const raw=text(value);if(!raw)continue;
  if(dummyEmployeeId(raw,{date:NEW_RULES_DATE}))return '';
  return personKey(raw)||raw.toUpperCase().replace(/[\s/-]/g,'');
 }
 return '';
}
// Distinct people among rows: `idsOf(row)` gives the written IDs of the row, first one that names a person wins.
export function distinctPeople(rows,idsOf=row=>[row.employeeId,row.caliberCode]){
 const people=new Set();
 for(const row of rows){const person=personIdOf(...idsOf(row));if(person)people.add(person);}
 return people.size;
}

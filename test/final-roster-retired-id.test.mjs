// Owner, 5 Dec 2026: CMPL15602 "TESTING" / CMLL15602 "TEASTING" (Gauri Pauni) is a test ID, not a person. Remove it
// from the attendance roster. Its saved cards stay for the site to put the real driver on (Caliber re-check).
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoster} from '../shared/final-roster.mjs';

test('the retired test ID CMPL15602 has no line on the roster, whether it is in the master or only on cards',()=>{
 const days=['2026-11-15','2026-11-16'];
 const roster=buildRoster({site:'Gauri Pauni OC (2nd)',month:'2026-11',today:'2026-12-06',
  people:[{number:'15602',name:'TESTING',designation:'PC Operator'},{number:'8812',name:'Real Driver',designation:'Dumper Operator'}],
  duties:days.flatMap(date=>[{employeeId:'CMLL15602',date,bookType:'vehicle',trips:12,workingHours:7},{employeeId:'CMPL8812',date,bookType:'vehicle',trips:4,workingHours:8}]),locked:new Set(days)});
 assert.deepEqual(roster.people.map(p=>p.number),['8812']);
 assert.equal(roster.people[0].counts.P,2,'the real driver keeps his days');
 assert.equal(roster.summary.people,1);
 const cardsOnly=buildRoster({site:'Gauri Pauni OC (2nd)',month:'2026-11',today:'2026-12-06',duties:[{employeeId:'15602',date:'2026-11-15',bookType:'vehicle',trips:12,workingHours:7}],locked:new Set(['2026-11-15'])});
 assert.equal(cardsOnly.people.length,0);
});

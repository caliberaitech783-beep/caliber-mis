// A public holiday not paid shows A, not PH (owner, 6 Dec 2026, on CMPL17456 at Dhoptala OC (2nd): A on 8 and 10 Nov,
// PH on 9 Nov: "don't show PH if not paid, show A"). shared/final-roster.mjs unpaidHolidayAsAbsent.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoster,creditHolidays,unpaidHolidayAsAbsent,lastDayBefore} from '../shared/final-roster.mjs';
import {correctionMark,correctionTarget} from '../shared/roster-correction.mjs';
import {peopleToChange} from '../shared/roster-correction-sheet.mjs';

const nov=Array.from({length:30},(_,i)=>`2026-11-${String(i+1).padStart(2,'0')}`);
const marksOf=map=>Object.fromEntries(Object.entries(map).map(([date,mark])=>[date,{mark,note:'n'}]));
const week=['2026-11-08','2026-11-09','2026-11-10'];
const shown=map=>unpaidHolidayAsAbsent(creditHolidays(marksOf(map),week))['2026-11-09'];

test('Rule 3: absent on both sides, the holiday is shown A and paid 0; it keeps phMark and its name in the note',()=>{
 const day=shown({'2026-11-08':'A','2026-11-09':'PH','2026-11-10':'A'});
 assert.deepEqual([day.mark,day.phMark],['A','PH']);
 assert.match(day.note,/public holiday not paid .*: A/);
 assert.equal(shown({'2026-11-08':'A','2026-11-09':'PH','2026-11-10':'P'}).mark,'PH-P','Rule 2 unchanged');
});

test('a holiday whose day around it is still open stays PH',()=>{
 assert.equal(shown({'2026-11-08':'A','2026-11-09':'PH','2026-11-10':'?'}).mark,'PH','the next day is not locked yet');
 assert.equal(shown({'2026-11-08':'MP','2026-11-09':'PH','2026-11-10':'A'}).mark,'PH','a miss punch may still be made present');
 assert.equal(shown({'2026-11-08':'A','2026-11-09':'PH','2026-11-10':''}).mark,'PH','the next day is still to come');
 assert.equal(unpaidHolidayAsAbsent(creditHolidays(marksOf({'2026-11-09':'PH'}),['2026-11-09']))['2026-11-09'].mark,'A','no day around it in the roster: Rule 3 as before');
});

test('the roster: a driver with no trip card on 8, 9 (PH) and 10 Nov shows A on the 9th; pay is unchanged',()=>{
 const duties=nov.slice(11).map(date=>({employeeId:'CMPL17456',date,shift:'S1',logBook:'VLB'}));
 const roster=buildRoster({site:'Dhoptala OC',month:'2026-11',today:'2026-12-06',people:[{number:'17456',name:'Driver',designation:'Volvo Driver'}],
  duties,locked:new Set(nov),holidays:[{date:'2026-11-09',name:'Govardhan Puja',scope:'Dhoptala OC'}]});
 const driver=roster.people[0];
 assert.deepEqual([driver.days['2026-11-08'].mark,driver.days['2026-11-09'].mark,driver.days['2026-11-10'].mark],['A','A','A']);
 assert.equal(driver.days['2026-11-09'].phMark,'PH');
 assert.match(driver.days['2026-11-09'].note,/Govardhan Puja/);
 assert.deepEqual([driver.counts.PH||0,driver.payableDays,driver.phDays],[0,19,0]);
 assert.equal(roster.summary.holidays,0);
});

test('a holiday shown A is not offered as an Absent to make Present',()=>{
 const day={mark:'A',phMark:'PH'};
 assert.equal(correctionMark(day),'PH');
 assert.equal(correctionTarget(correctionMark(day)),'');
 assert.equal(correctionTarget(correctionMark({mark:'A'})),'P');
 assert.deepEqual(peopleToChange([{number:'1',days:{'2026-11-09':day}},{number:'2',days:{'2026-11-09':{mark:'A'}}}],'2026-11-09','P').map(p=>p.number),['2']);
});

test('the month before: a holiday shown A is passed over like a PH',()=>{
 const roster={days:['2026-11-28','2026-11-29','2026-11-30'],people:[{number:'1',days:{'2026-11-28':{mark:'P'},'2026-11-29':{mark:'A'},'2026-11-30':{mark:'A',phMark:'PH'}}}]};
 assert.deepEqual(lastDayBefore(roster,'2026-12-01').get('1'),{date:'2026-11-29',day:{mark:'A'}});
});

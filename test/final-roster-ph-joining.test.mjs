// Owner, 4 Dec 2026: "IF A PERSON WORKS ON [7]TH NOV AND 8TH NOV IS A HOLIDAY OF DIWALI, THEN HE WILL BE PAID AND IF A
// PERSON WORKS 9TH AND 8TH IS A HOLIDAY, THEN ALSO HE SHOULD GET PH. BUT NOW IF A PERSON JOINS ON 9TH NOV THEN ALSO THE
// SYSTEM IS CONSIDERING PH, WHICH IT SHOULD NOT, SINCE HIS FIRST DAY OF WORKING IS 9TH NOT 8TH. PLZ MAKE A HARD RULE FOR THIS."
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoster,creditHolidays,firstWorkingDay} from '../shared/final-roster.mjs';

const nov=[];for(let d=1;d<=30;d++)nov.push('2026-11-'+String(d).padStart(2,'0'));
const marksOf=list=>Object.fromEntries(Object.entries(list).map(([date,mark])=>[date,{mark,note:'n'}]));
const week=nov.slice(5,10); // 6 to 10 Nov
const env={FINAL_ROSTER_PRESENT_UNTIL:'off',FINAL_ROSTER_CLOSE_ON:'off'};

test('joined on 9 Nov: the 8 Nov holiday is before the first working day and is never paid',()=>{
 const out=creditHolidays(marksOf({'2026-11-06':'A','2026-11-07':'A','2026-11-08':'PH','2026-11-09':'P','2026-11-10':'P'}),week,null,'2026-11-09');
 assert.equal(out['2026-11-08'].mark,'PH');
 assert.match(out['2026-11-08'].note,/before the first working day 2026-11-09 \(joined 2026-11-09, HR Pulse joining form\): not paid/);
});

test('the rule as before: worked 7 Nov or 9 Nov and already employed, the 8 Nov holiday is paid',()=>{
 const day7=creditHolidays(marksOf({'2026-11-06':'A','2026-11-07':'P','2026-11-08':'PH','2026-11-09':'A','2026-11-10':'A'}),week);
 const day9=creditHolidays(marksOf({'2026-11-06':'A','2026-11-07':'A','2026-11-08':'PH','2026-11-09':'P','2026-11-10':'A'}),week,null,'2025-04-01');
 assert.equal(day7['2026-11-08'].mark,'PH-P');
 assert.equal(day9['2026-11-08'].mark,'PH-P','joined long before: present the day after pays the holiday');
 assert.equal(creditHolidays(marksOf({'2026-11-08':'PH','2026-11-09':'P'}),week)['2026-11-08'].mark,'PH-P','no joining date known: as before');
});

test('joined on the holiday itself: the holiday is not before the first working day',()=>{
 assert.equal(creditHolidays(marksOf({'2026-11-08':'PH','2026-11-09':'P'}),week,null,'2026-11-08')['2026-11-08'].mark,'PH-P');
});

test('a day worked before the joining date HR Pulse holds is the first working day (a late joining date never takes a holiday away)',()=>{
 const marks=marksOf({'2026-11-06':'A','2026-11-07':'P','2026-11-08':'PH','2026-11-09':'P','2026-11-10':'P'});
 assert.equal(firstWorkingDay(marks,week,null,'2026-11-20'),'2026-11-07');
 assert.equal(creditHolidays(marks,week,null,'2026-11-20')['2026-11-08'].mark,'PH-P');
 // HR Pulse's own PH, an absence or leave without pay is not a working day.
 assert.equal(firstWorkingDay(marksOf({'2026-11-06':'LWP','2026-11-07':'A','2026-11-08':'PH','2026-11-09':'P'}),week,null,'2026-11-09'),'2026-11-09');
 assert.equal(firstWorkingDay(marksOf({'2026-11-08':'PH','2026-11-09':'P'}),week,null,''),'','no joining date: no first working day, no stop');
});

test('a holiday on the 1st: a day worked at the end of the month before counts, a joining date after it stops the holiday',()=>{
 const dec=['2026-12-01','2026-12-02','2026-12-03'],marks=marksOf({'2026-12-01':'PH','2026-12-02':'P','2026-12-03':'P'});
 assert.equal(creditHolidays(marks,dec,{date:'2026-11-30',day:{mark:'P'}},'2026-12-02')['2026-12-01'].mark,'PH-P','worked 30 Nov: already working');
 assert.equal(creditHolidays(marks,dec,null,'2026-12-02')['2026-12-01'].mark,'PH');
});

test('two holidays in a row before the joining date: neither is paid',()=>{
 const days=['2026-11-07','2026-11-08','2026-11-09','2026-11-10'];
 const out=creditHolidays(marksOf({'2026-11-07':'A','2026-11-08':'PH','2026-11-09':'PH','2026-11-10':'P'}),days,null,'2026-11-10');
 assert.deepEqual([out['2026-11-08'].mark,out['2026-11-09'].mark],['PH','PH']);
});

test('the roster: other staff joined 9 Nov at Majri OC, Diwali 8 Nov: 22 days paid, not 23',()=>{
 const worked=nov.slice(8);
 const roster=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-04',people:[{number:'21365',name:'New joiner',designation:'Clerk'}],
  punches:worked.map(date=>({caliberCode:'CMPL21365',date,inTime:'08:00',outTime:'17:00'})),
  holidays:[{date:'2026-11-08',name:'Diwali',scope:'Majri OC'}],joinings:[{number:'21365',date:'2026-11-09'}],env});
 const person=roster.people[0];
 assert.equal(person.days['2026-11-08'].mark,'PH');
 assert.equal(person.payableDays,22);
 assert.equal(person.joinedOn,'2026-11-09');
 const before=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-04',people:[{number:'21365',name:'Old hand',designation:'Clerk'}],
  punches:worked.map(date=>({caliberCode:'CMPL21365',date,inTime:'08:00',outTime:'17:00'})),
  holidays:[{date:'2026-11-08',name:'Diwali',scope:'Majri OC'}],env}).people[0];
 assert.equal(before.days['2026-11-08'].mark,'PH-P','no joining date sent: the day after pays the holiday, as before');
 assert.equal(before.payableDays,23);
});

test('the roster: a driver joined 9 Nov with trip cards from 9 Nov gets no PH for 8 Nov',()=>{
 const duties=nov.slice(8).map(date=>({employeeId:'CMPL5501',date,shift:'S1',logBook:'VLB'}));
 const roster=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-04',people:[{number:'5501',name:'Driver',designation:'Dumper Operator'}],
  duties,locked:new Set(nov),holidays:[{date:'2026-11-08',name:'Diwali',scope:'Majri OC'}],joinings:[{number:'CMPL5501',date:'2026-11-09'}],env});
 const driver=roster.people[0];
 assert.equal(driver.days['2026-11-08'].mark,'PH');
 assert.equal(driver.days['2026-11-09'].mark,'P');
});

test('several joining dates for one number (a rejoin): the latest is read',()=>{
 const roster=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-04',people:[{number:'21365',name:'Rejoined',designation:'Clerk'}],
  punches:nov.slice(8).map(date=>({caliberCode:'CMPL21365',date,inTime:'08:00',outTime:'17:00'})),
  holidays:[{date:'2026-11-08',name:'Diwali',scope:'Majri OC'}],joinings:[{number:'21365',date:'2026-11-09'},{number:'21365',date:'2019-02-01'}],env});
 assert.equal(roster.people[0].joinedOn,'2026-11-09');
 assert.equal(roster.people[0].days['2026-11-08'].mark,'PH');
});

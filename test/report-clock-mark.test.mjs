// The clock mark (Stage 2 of "every report ready at 4 a.m.", 4 Dec 2026).
// A build of the attendance and OT reads looks at the clock in one place: a shift with no batch is "not due" until its
// Shift Master window ends and "none" (missing) after, and a site with no window turns "none" once its date is before
// today. So a kept piece of yesterday or today may be used again only while, for each of its dates, the same Shift
// Master ends have passed and the date is still (or still not) before today. clockMark says exactly that.
import test from 'node:test';
import assert from 'node:assert/strict';
import {clockMark,buildManpowerReport} from '../server/rules/manpower-report.mjs';
import {buildManpowerWeek} from '../server/rules/manpower-week.mjs';
import {buildAttendanceWeek} from '../server/rules/attendance-read.mjs';

const at=clock=>Date.parse(clock+'+05:30');
const shifts=[
 {id:'31',site:'Sasti OC',shiftCode:'A',shiftName:'Shift A',startTime:'06:00',endTime:'14:00',status:'Active'},
 {id:'32',site:'Sasti OC',shiftCode:'B',shiftName:'Shift B',startTime:'14:00',endTime:'22:00',status:'Active'},
 {id:'33',site:'Sasti OC',shiftCode:'C',shiftName:'Shift C',startTime:'22:00',endTime:'06:00',status:'Active'},
];
const D='2026-12-03';
const mark=now=>JSON.stringify(clockMark(shifts,[D],at(now)));

test('the mark of a date moves exactly when one of its shifts ends',()=>{
 assert.notEqual(mark(D+'T13:59:00'),mark(D+'T14:01:00'),'Shift A ended at 14:00');
 assert.equal(mark(D+'T14:01:00'),mark(D+'T21:59:00'),'nothing ends between 14:00 and 22:00');
 assert.notEqual(mark(D+'T21:59:00'),mark(D+'T22:01:00'),'Shift B ended at 22:00');
 assert.notEqual(mark('2026-12-04T05:59:00'),mark('2026-12-04T06:01:00'),'Shift C of 3 Dec ends at 06:00 on 4 Dec');
});

test('the mark of a date moves at midnight, when the date falls before today',()=>{
 assert.notEqual(mark(D+'T23:59:00'),mark('2026-12-04T00:01:00'));
});

test('two days back the mark no longer moves',()=>{
 assert.equal(mark('2026-12-05T00:01:00'),mark('2026-12-05T23:59:00'));
 assert.equal(mark('2026-12-05T00:01:00'),mark('2026-12-20T10:00:00'));
});

test('one mark per date asked, in the order asked',()=>{
 const marks=clockMark(shifts,[D,'2026-12-02'],at(D+'T15:00:00'));
 assert.equal(marks.length,2);
 assert.equal(marks[0][0],D);assert.equal(marks[1][0],'2026-12-02');
});

test('a time a Shift Master line cannot be read as moves nothing',()=>{
 const odd=[...shifts,{id:'40',site:'Sasti OC',shiftCode:'D',startTime:'',endTime:'25:00'}];
 assert.deepEqual(clockMark(odd,[D],at(D+'T15:00:00')),clockMark(shifts,[D],at(D+'T15:00:00')));
});

// The builds take the clock of the read that keyed them (now), so a piece is built for the same moment as its key.
test('a build given the read time sees the shift as the key does',()=>{
 const states=now=>buildManpowerReport({records:[],assets:[],employees:[],shifts,batches:[],filters:{from:D,to:D,contextFrom:'2026-12-02',contextTo:'2026-12-04'},now}).attendanceShifts.map(s=>s.state);
 assert.deepEqual(states(at(D+'T13:00:00')),['not_due','not_due','not_due']);
 assert.deepEqual(states(at(D+'T15:00:00')),['none','not_due','not_due']);
 const week=now=>buildManpowerWeek({rows:[],masters:{assets:[],employees:[],shifts},attendance:[],batches:[],filters:{from:D,to:D,contextFrom:'2026-12-02',contextTo:'2026-12-04'},view:'equipment',now}).attendanceShifts.map(s=>s.state);
 assert.deepEqual(week(at(D+'T13:00:00')),['not_due','not_due','not_due'],'the Manpower week passes the time on');
 assert.deepEqual(week(at(D+'T15:00:00')),['none','not_due','not_due']);
 const register=now=>buildAttendanceWeek({cards:[],links:{},masters:{assets:[],employees:[],shifts},filters:{from:D,to:D,contextFrom:'2026-12-02',contextTo:'2026-12-04'},now}).attendanceShifts.map(s=>s.state);
 assert.deepEqual(register(at(D+'T13:00:00')),['not_due','not_due','not_due'],'the attendance week passes the time on');
 assert.deepEqual(register(at(D+'T15:00:00')),['none','not_due','not_due']);
});

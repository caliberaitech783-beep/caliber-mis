// Uptime errors 6-10 (owner, 30 Nov 2026), case 6: Dudhichua East 4 Nov Shift A, V865, record 21399, trip 3:
// loading 07:02, unloading 06:17 was saved as a 1395-minute trip. Times that cannot be true stop every save.
import test from 'node:test';
import assert from 'node:assert/strict';
import {tripTimeConflicts,tripRowReversed,shiftWindowOf} from '../shared/shift-clock.mjs';
import {tripOrderIssues} from '../src/scan-field-review.mjs';
import {assertTripTimesInOrder} from '../server/routes/log-book.mjs';

const card=(trips,extra={})=>({cardShift:'I',masterShiftStart:'05:00',shiftHours:8,timeMode:'with',trips:trips.map(([loadingTime,unloadingTime])=>({loadingTime,unloadingTime,tripCount:1})),...extra});

test('a row that unloads before it loads is stopped (record 21399 trip 3)',()=>{
 const draft=card([['06:20','06:40'],['06:45','06:58'],['07:02','06:17'],['07:42','07:58']]);
 const conflicts=tripTimeConflicts(draft);
 assert.deepEqual(conflicts.map(row=>row.key),['trips.2.unloadingTime']);
 assert.match(conflicts[0].message,/Trip 3: unloading 06:17 comes before loading 07:02/);
 assert.match(tripOrderIssues(draft)['trips.2.unloadingTime'],/comes before loading/);
 assert.throws(()=>assertTripTimesInOrder(draft),/Trip 3: unloading 06:17/);
 assert.doesNotThrow(()=>assertTripTimesInOrder(card([['06:20','06:40'],['06:45','06:58'],['07:02','07:17'],['07:42','07:58']])));
});

test('a trip through midnight on a Shift C card stays valid',()=>{
 const window=shiftWindowOf({cardShift:'III',masterShiftStart:'21:00',shiftHours:8});
 assert.equal(tripRowReversed({loadingTime:'23:50',unloadingTime:'00:12'},window),false);
 assert.equal(tripRowReversed({loadingTime:'00:12',unloadingTime:'23:50'},window),true);
 assert.deepEqual(tripTimeConflicts(card([['23:40','23:58'],['23:59','00:20'],['00:30','00:50']],{cardShift:'III',masterShiftStart:'21:00'})),[]);
});

test('a card with no shift window judges a reversed row by length',()=>{
 assert.equal(tripRowReversed({loadingTime:'07:02',unloadingTime:'06:17'},null),true);
 assert.equal(tripRowReversed({loadingTime:'23:50',unloadingTime:'00:12'},null),false);
});

test('a row loading before the row above unloaded is stopped once, on the later row',()=>{
 // Record 7224 trip 15: the trip above ends 04:08, this one loads at 04:03.
 const draft=card([['03:40','04:08'],['04:03','04:25']],{cardShift:'III',masterShiftStart:'21:00'});
 const conflicts=tripTimeConflicts(draft);
 assert.equal(conflicts.length,1);
 assert.ok(/comes after the next trip's loading|comes before trip 1 unloaded/.test(conflicts[0].message));
});

test('rows with one time (shift handover) and cards without times are not judged',()=>{
 assert.deepEqual(tripTimeConflicts(card([['','05:10'],['05:20','05:40'],['12:50','']])),[]);
 assert.deepEqual(tripTimeConflicts({...card([['07:02','06:17']]),timeMode:'without'}),[]);
});

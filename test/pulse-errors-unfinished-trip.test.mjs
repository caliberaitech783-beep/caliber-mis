// Uptime errors 6-10 (owner, 30 Nov 2026), case 9 forward rule: "for the unfinished trip we will not change anything in
// back but I don't want this thing to continue further".
import test from 'node:test';
import assert from 'node:assert/strict';
import {unfinishedTripIssues,openLastTrip,startsWithUnloading} from '../shared/vlb-trip-handover.mjs';
import {assertTripsFinished} from '../server/rules/vlb-unfinished-trip.mjs';
import {METER_NEIGHBOUR_SQL} from '../server/rules/vlb-meter-continuity.mjs';
import {scanFieldIssues} from '../src/scan-field-review.mjs';

const row=(loadingTime,unloadingTime,equipmentName='EX1')=>({equipmentName,loadingTime,unloadingTime,tripCount:1});
const card=(trips,extra={})=>({bookDate:'2026-12-02',cardShift:'I',assetId:118,timeMode:'with',trips,...extra});

test('on one card an unloaded-less trip followed by a new loading is stopped; an open last trip is allowed',()=>{
 const middle=card([row('05:10','05:26'),row('05:40',''),row('06:10','06:30')]);
 const issues=unfinishedTripIssues(middle);
 assert.deepEqual(Object.keys(issues),['trips.1.unloadingTime']);
 assert.match(issues['trips.1.unloadingTime'],/Trip 2 loaded at 05:40 has no unloading time, but trip 3 loads after it/);
 assert.match(scanFieldIssues(middle)['trips.1.unloadingTime'],/cannot stay unfinished/);
 assert.deepEqual(unfinishedTripIssues(card([row('05:10','05:26'),row('12:40','')])),{});
 assert.deepEqual(unfinishedTripIssues(card([row('','05:05',''),row('05:10','05:26')])),{});
 assert.deepEqual(unfinishedTripIssues({...middle,timeMode:'without'}),{});
});

test('open last trip and unloading-first card are recognised',()=>{
 assert.equal(openLastTrip(card([row('05:10','05:26'),row('12:40','')])).index,1);
 assert.equal(openLastTrip(card([row('05:10','05:26')])),null);
 assert.equal(startsWithUnloading(card([row('','05:05',''),row('05:10','05:26')])),true);
 assert.equal(startsWithUnloading(card([row('05:10','05:26')])),false);
});

const client=previous=>{
 const calls=[];
 return {calls,query:async(sql,args)=>{calls.push({sql,args});return {rows:/pg_advisory/.test(sql)?[]:previous};}};
};
const shiftC={cardShift:'III',masterShiftStart:'21:00',shiftHours:8};
const shiftA={masterShiftStart:'05:00',shiftHours:8};
const openPrevious=[{id:9,book_no:'VLB_J/01ST-DEC26/S3/009',data:card([row('03:40','04:00'),row('04:50','')],{bookDate:'2026-12-01',...shiftC})}];

test('the next card must begin with the open trip\'s unloading before any new loading',async()=>{
 const db=client(openPrevious);
 await assert.rejects(assertTripsFinished(db,card([row('05:10','05:26')],shiftA)),/VLB_J\/01ST-DEC26\/S3\/009 \(01-12-26, Shift C\) ends with trip 2 loaded at 04:50 and never unloaded\. This card must begin with that trip's unloading/);
 assert.match(db.calls[0].sql,/pg_advisory_xact_lock/);
 assert.equal(db.calls[1].sql,METER_NEIGHBOUR_SQL);
 assert.deepEqual(db.calls[1].args,[118,'2026-12-02',null]);
 await assert.doesNotReject(assertTripsFinished(client([{...openPrevious[0],data:card([row('03:40','04:00')],{bookDate:'2026-12-01',...shiftC})}]),card([row('05:10','05:26')],shiftA)));
});

// Owner, 1 Dec 2026 (R3): the closing is checked against the open trip itself.
test('an unloading before the open loading cannot close it; a later one closes it and keeps the link',async()=>{
 await assert.rejects(assertTripsFinished(client(openPrevious),card([row('','04:45',''),row('05:10','05:26')],shiftA)),/first unloading, 04:45 on 02-12-26, comes before that loading/);
 const later=card([row('','05:04',''),row('05:10','05:26')],shiftA);
 await assertTripsFinished(client(openPrevious),later);
 assert.deepEqual(later.trips[0].handoverFrom,{logBookId:'9',bookNo:'VLB_J/01ST-DEC26/S3/009',row:2,loadingTime:'04:50',bookDate:'2026-12-01'});
});

test('a genuine handover across midnight closes the trip',async()=>{
 const evening=[{id:5,book_no:'VLB/5',data:card([row('20:30','20:50'),row('20:55','')],{bookDate:'2026-12-01',cardShift:'II',masterShiftStart:'13:00',shiftHours:8})}];
 await assert.doesNotReject(assertTripsFinished(client(evening),card([row('','21:20',''),row('21:30','21:50')],{bookDate:'2026-12-01',...shiftC})));
 const night=[{id:6,book_no:'VLB/6',data:card([row('23:40','23:55'),row('23:58','')],{bookDate:'2026-12-01',...shiftC})}];
 await assert.doesNotReject(assertTripsFinished(client(night),card([row('','05:10',''),row('05:20','05:40')],{bookDate:'2026-12-02',...shiftA})));
});

test('a card without trip times, a fresh complete trip or a different trip count cannot close an open trip',async()=>{
 await assert.rejects(assertTripsFinished(client(openPrevious),{...card([],shiftA),timeMode:'without'}),/A card without trip times cannot close that trip/);
 await assert.rejects(assertTripsFinished(client(openPrevious),card([row('05:01','05:20'),row('05:30','05:50')],shiftA)),/must begin with that trip's unloading/);
 const two=card([{...row('','05:04',''),tripCount:2},row('05:10','05:26')],shiftA);
 await assert.rejects(assertTripsFinished(client(openPrevious),two),/unloads 2 trip\(s\) but 1 trip\(s\) were loaded/);
});

test('an open trip on a November card never holds up a December card',async()=>{
 const november=[{...openPrevious[0],data:{...openPrevious[0].data,bookDate:'2026-11-30'}}];
 await assert.doesNotReject(assertTripsFinished(client(november),card([row('05:10','05:26')],{bookDate:'2026-12-01',...shiftA})));
});

// Owner, 1 Dec 2026 (R8): the rules follow the card's book date, never when it is saved or edited.
test('a November card, uploaded or edited in December, is not held to the rules; a December card is',async()=>{
 const november=client(openPrevious);
 await assert.doesNotReject(assertTripsFinished(november,card([row('05:10',''),row('06:00','06:20')],{bookDate:'2026-11-30',...shiftC})));
 await assert.doesNotReject(assertTripsFinished(november,card([row('05:10',''),row('06:00','06:20')],{bookDate:'2026-11-30'}),{recordId:'77'}));
 assert.equal(november.calls.length,0);
 await assert.rejects(assertTripsFinished(client([]),card([row('05:10',''),row('06:00','06:20')]),{recordId:'78'}),/Trip 1 loaded at 05:10 has no unloading time/);
});

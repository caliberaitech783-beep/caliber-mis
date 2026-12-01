// Pulse errors 6-10 (owner, 30 Nov 2026), case 9 forward rule: "for the unfinished trip we will not change anything in
// back but I don't want this thing to continue further".
import test from 'node:test';
import assert from 'node:assert/strict';
import {unfinishedTripIssues,openLastTrip,startsWithUnloading} from '../shared/vlb-trip-handover.mjs';
import {assertTripsFinished,PREVIOUS_SHIFT_CARD_SQL} from '../server/rules/vlb-unfinished-trip.mjs';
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

const client=(previous,createdAt=new Date().toISOString())=>{
 const calls=[];
 return {calls,query:async(sql,args)=>{calls.push({sql,args});if(/SELECT created_at/.test(sql))return {rows:[{created_at:createdAt}]};return {rows:previous};}};
};
const openPrevious=[{id:9,book_no:'VLB_J/01ST-DEC26/S3/009',data:card([row('03:40','04:00'),row('04:30','')],{bookDate:'2026-12-01',cardShift:'III'})}];

test('the next card must begin with the open trip\'s unloading before any new loading',async()=>{
 const db=client(openPrevious);
 await assert.rejects(assertTripsFinished(db,card([row('05:10','05:26')])),/VLB_J\/01ST-DEC26\/S3\/009 \(01-12-26, Shift C\) ends with trip 2 loaded at 04:30 and never unloaded/);
 assert.equal(db.calls[0].sql,PREVIOUS_SHIFT_CARD_SQL);
 assert.deepEqual(db.calls[0].args,[118,'2026-12-01','III','2026-12-01',null]);
 await assert.doesNotReject(assertTripsFinished(client(openPrevious),card([row('','05:04',''),row('05:10','05:26')])));
 await assert.doesNotReject(assertTripsFinished(client([{...openPrevious[0],data:card([row('03:40','04:00')])}]),card([row('05:10','05:26')])));
});

// Owner, 1 Dec 2026 (R8): the rules follow the card's book date, never when it is saved or edited.
test('a November card, uploaded or edited in December, is not held to the rules; a December card is',async()=>{
 const november=client(openPrevious);
 await assert.doesNotReject(assertTripsFinished(november,card([row('05:10',''),row('06:00','06:20')],{bookDate:'2026-11-30',cardShift:'III'})));
 await assert.doesNotReject(assertTripsFinished(november,card([row('05:10',''),row('06:00','06:20')],{bookDate:'2026-11-30'}),{recordId:'77'}));
 assert.equal(november.calls.length,0);
 await assert.rejects(assertTripsFinished(client([]),card([row('05:10',''),row('06:00','06:20')]),{recordId:'78'}),/Trip 1 loaded at 05:10 has no unloading time/);
});

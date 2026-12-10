// Pulse errors 6-10 (owner, 30 Nov 2026), case 7: Jayant V118, 1 Nov. Shift A 23056 to 23061, Shift B saved as
// 230.61 to 230.68, Shift C 23068 to 23075. A card's meters must join the vehicle's neighbouring cards.
import test from 'node:test';
import assert from 'node:assert/strict';
import {meterNeighbours,meterContinuityIssues,assertMeterContinuity,METER_NEIGHBOUR_SQL} from '../server/rules/vlb-meter-continuity.mjs';

const card=(id,cardShift,openingHmr,closingHmr,openingKmr=1000,closingKmr=1040,bookDate='2026-12-01')=>({id,book_no:'VLB/'+id,data:{bookDate,cardShift,assetId:118,openingHmr,closingHmr,openingKmr,closingKmr}});
const a=card(2132,'I',23056,23061,1000,1040),c=card(7224,'III',23068,23075,1080,1120);

test('the Shift B card read on the wrong scale is stopped against both neighbours',()=>{
 const b=card(6905,'II',230.61,230.68,1040,1080).data;
 const near=meterNeighbours(b,[c,a]);
 assert.equal(near.previous.id,2132);assert.equal(near.next.id,7224);
 const issues=meterContinuityIssues(b,near);
 assert.equal(issues.length,2);
 assert.match(issues[0],/Opening HMR 230\.61 does not continue from closing HMR 23061 on VLB\/2132 \(01-12-26, Shift A\)/);
 assert.match(issues[1],/Closing HMR 230\.68 does not meet opening HMR 23068 on VLB\/7224 \(01-12-26, Shift C\)/);
});

test('the corrected card joins both neighbours',()=>{
 assert.deepEqual(meterContinuityIssues(card(6905,'II',23061,23068,1040,1080).data,meterNeighbours(card(0,'II').data,[a,c])),[]);
});

// Owner, 1 Dec 2026 (R2): HMR must be the same reading; KMR may differ by up to 2 km, inclusive.
test('HMR must match exactly and KMR may differ by up to 2 km',()=>{
 const previous=card(1,'I',19660,19674,5000,5050);
 const at=(openingHmr,openingKmr)=>meterContinuityIssues(card(2,'II',openingHmr,19680,openingKmr,5100).data,{previous,next:null});
 assert.deepEqual(at(19674,5052),[]);
 assert.deepEqual(at('19674.0',5048),[]);
 const hmr=at(19674.01,5050);assert.equal(hmr.length,1);assert.match(hmr[0],/Opening HMR 19674\.01 does not continue from closing HMR 19674 .*a difference of 0\.01 hours\. They must be the same reading/);
 const kmr=at(19674,5052.01);assert.equal(kmr.length,1);assert.match(kmr[0],/a difference of 2\.01 km\. The difference may be up to 2 km/);
 assert.equal(at(19675,5052.8).length,2,'the old screen gaps of 1 hour and 2.8 km hold a December card');
});

test('another card of the same shift is a neighbour by its first trip time; a later sheet of the same card is not',()=>{
 const timed=(id,openingHmr,closingHmr,trip,extra={})=>({id,book_no:'VLB/'+id,data:{bookDate:'2026-12-02',cardShift:'I',masterShiftStart:'05:00',shiftHours:8,assetId:118,timeMode:'with',openingHmr,closingHmr,openingKmr:1,closingKmr:2,trips:[{loadingTime:trip,unloadingTime:'',tripCount:1}],...extra}});
 const first=timed(1,100,104,'05:20',{aFormNo:'11'}),relief=timed(2,104,108,'09:30',{aFormNo:'22'}).data;
 assert.equal(meterNeighbours(relief,[first]).previous.id,1);
 assert.equal(meterNeighbours(first.data,[{id:2,book_no:'VLB/2',data:relief}]).next.id,2);
 assert.equal(meterNeighbours(timed(3,100,104,'09:30',{aFormNo:'11'}).data,[first]).previous,null,'same printed card');
 assert.equal(meterNeighbours({...relief,trips:[]},[first]).previous,null,'no trip time: cannot order inside the shift');
});

test('a duplicate printed card is excluded before marked order can make it a meter neighbour',()=>{
 const original={...card(1,'I',20242,20249,303377.3,303488.8).data,aFormNo:'2283',shiftCardOrder:{position:1}};
 const scan={...original,scanCardNumber:'22-83',shiftCardOrder:{position:2}};
 assert.deepEqual(meterNeighbours(scan,[{id:1,book_no:'saved-2283',data:original}]),{previous:null,next:null});
 const realPrevious=card(2,'III',20236,20242,303255.7,303377.3,'2026-11-30');
 assert.equal(meterNeighbours(scan,[{id:1,book_no:'saved-2283',data:original},realPrevious]).previous.id,2);
});

test('an approved meter fault waives only the meter it names',()=>{
 const previous=card(1,'I',19660,19674,5000,5050);
 const data={...card(2,'II',0,6,0,40).data};
 assert.equal(meterContinuityIssues(data,{previous,next:null}).length,2);
 const hmrOnly={...data,meterFaultApproval:{id:'a1',verifiedAt:'2026-12-02T05:00:00Z',meters:['Hmr']}};
 const issues=meterContinuityIssues(hmrOnly,{previous,next:null},{waived:new Set(['Hmr'])});
 assert.equal(issues.length,1);assert.match(issues[0],/KMR/);
});

test('no neighbour means nothing to check; neighbours come by date and shift, not by save order',()=>{
 assert.deepEqual(meterContinuityIssues(card(1,'I',5,10).data,{previous:null,next:null}),[]);
 const yesterday=card(9,'III',100,108,1,2,'2026-11-30'),today=card(10,'I',108,116,2,3);
 assert.equal(meterNeighbours(today.data,[today.id===10?yesterday:today]).previous.id,9);
 assert.equal(meterNeighbours(yesterday.data,[today]).next.id,10);
 assert.equal(meterNeighbours(card(11,'I',1,2).data,[card(12,'I',1,2)]).previous,null);
});

// Owner, 1 Dec 2026 (R8): December cards are checked whenever they are saved; November cards are not.
test('the save check runs for December book dates and leaves November cards alone',async()=>{
 const calls=[];const client={query:async(sql,args)=>{calls.push({sql,args});return {rows:[a,c]};}};
 await assert.rejects(assertMeterContinuity(client,card(0,'II',230.61,230.68,1040,1080).data),/does not continue from closing HMR 23061/);
 assert.match(calls[0].sql,/pg_advisory_xact_lock/);assert.deepEqual(calls[0].args,[709224300,'vlb-vehicle:118'],'the vehicle is locked first');
 assert.ok(calls.at(-1).sql.endsWith(METER_NEIGHBOUR_SQL.slice(METER_NEIGHBOUR_SQL.indexOf('\n'))));assert.match(calls.at(-1).sql,/permanentlyDeleted/);
 assert.deepEqual(calls.at(-1).args,[118,'2026-12-01',null]);
 calls.length=0;
 await assert.doesNotReject(assertMeterContinuity(client,card(0,'II',230.61,230.68,1040,1080,'2026-11-30').data,{recordId:'6905'}));
 assert.equal(calls.length,0);
});

test('the first December card must continue from the 30 November closing',async()=>{
 const november=card(1,'III',23050,23058,900,950,'2026-11-30');
 const client={query:async()=>({rows:[november]})};
 await assert.rejects(assertMeterContinuity(client,card(0,'I',23061,23068,950,990).data),/Opening HMR 23061 does not continue from closing HMR 23058 on VLB\/1 \(30-11-26, Shift C\)/);
 await assert.doesNotReject(assertMeterContinuity(client,card(0,'I',23058,23065,952,990).data));
});

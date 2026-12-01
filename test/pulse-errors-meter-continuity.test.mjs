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

test('the corrected card joins both neighbours; small differences within tolerance pass',()=>{
 assert.deepEqual(meterContinuityIssues(card(6905,'II',23061,23068,1040,1080).data,meterNeighbours(card(0,'II').data,[a,c])),[]);
 assert.deepEqual(meterContinuityIssues(card(6905,'II',23061.4,23068,1041.5,1080).data,{previous:a,next:c}),[]);
 assert.equal(meterContinuityIssues(card(6905,'II',23061,23068,1043,1080).data,{previous:a,next:c}).length,1);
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
 assert.equal(calls[0].sql,METER_NEIGHBOUR_SQL);
 assert.deepEqual(calls[0].args,[118,'2026-12-01',null]);
 calls.length=0;
 await assert.doesNotReject(assertMeterContinuity(client,card(0,'II',230.61,230.68,1040,1080,'2026-11-30').data,{recordId:'6905'}));
 assert.equal(calls.length,0);
});

test('the first December card must continue from the 30 November closing',async()=>{
 const november=card(1,'III',23050,23058,900,950,'2026-11-30');
 const client={query:async()=>({rows:[november]})};
 await assert.rejects(assertMeterContinuity(client,card(0,'I',23061,23068,950,990).data),/Opening HMR 23061 does not continue from closing HMR 23058 on VLB\/1 \(30-11-26, Shift C\)/);
 await assert.doesNotReject(assertMeterContinuity(client,card(0,'I',23058,23065,951,990).data));
});

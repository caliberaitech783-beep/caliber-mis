// Pulse errors 6-10 (owner, 30 Nov 2026), case 7: Jayant V118, 1 Nov. Shift A 23056 to 23061, Shift B saved as
// 230.61 to 230.68, Shift C 23068 to 23075. A card's meters must join the vehicle's neighbouring cards.
import test from 'node:test';
import assert from 'node:assert/strict';
import {meterNeighbours,meterContinuityIssues,meterContinuityCheck,assertMeterContinuity,METER_NEIGHBOUR_SQL} from '../server/rules/vlb-meter-continuity.mjs';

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
 assert.equal(calls[1].sql,METER_NEIGHBOUR_SQL);
 assert.deepEqual(calls[1].args,[118,'2026-12-01',null]);
 calls.length=0;
 await assert.doesNotReject(assertMeterContinuity(client,card(0,'II',230.61,230.68,1040,1080,'2026-11-30').data,{recordId:'6905'}));
 assert.equal(calls.length,0);
});

// 2 Dec 2026 (option B): a gap against a November card is a warning kept on the card, not a block.
test('the first December card saves with a warning when it does not join the 30 November closing',async()=>{
 const november=card(1,'III',23050,23058,900,950,'2026-11-30');
 const client={query:async()=>({rows:[november]})};
 const data=card(0,'I',23061,23068,950,990).data;
 const warnings=await assertMeterContinuity(client,data);
 assert.equal(warnings.length,1);
 assert.deepEqual({...warnings[0],message:undefined},{meter:'Hmr',side:'previous',bookNo:'VLB/1',bookDate:'2026-11-30',reading:23061,neighbourReading:23058,difference:3,message:undefined});
 assert.match(warnings[0].message,/^Saved with a warning \(November card\): Opening HMR 23061 does not continue from closing HMR 23058 on VLB\/1 \(30-11-26, Shift C\)/);
 assert.doesNotMatch(warnings[0].message,/meter fault approval/);
 assert.deepEqual(data.meterContinuityWarnings,warnings,'the warning is saved on the card');
 const joined={...card(0,'I',23058,23065,952,990).data,meterContinuityWarnings:warnings};
 assert.deepEqual(await assertMeterContinuity(client,joined),[]);
 assert.equal('meterContinuityWarnings' in joined,false,'a re-save that joins clears the old warning');
});

test('Sasti OC MH34BZ6241: the 30 November KMR 396359 no longer blocks the 1 December card',async()=>{
 const november=card(26,'II',0,0,396000,396359,'2026-11-30');
 const client={query:async()=>({rows:[november]})};
 const data=card(0,'Night',0,0,39704,39723.1).data;
 const warnings=await assertMeterContinuity(client,data);
 assert.equal(warnings.length,1);assert.equal(warnings[0].meter,'Kmr');assert.equal(warnings[0].difference,356655);
});

test('a gap between two December cards still blocks, even when a November card is also a neighbour',async()=>{
 const november=card(1,'III',23050,23058,900,950,'2026-11-30'),december=card(3,'II',23070,23080,990,1040,'2026-12-01');
 const client={query:async()=>({rows:[november,december]})};
 await assert.rejects(assertMeterContinuity(client,card(0,'I',23061,23068,950,990).data),/Closing HMR 23068 does not meet opening HMR 23070 on VLB\/3/);
 const near={previous:november,next:december};
 const {issues,warnings}=meterContinuityCheck(card(0,'I',23061,23068,950,990).data,near);
 assert.equal(issues.length,1);assert.equal(warnings.length,1);
 assert.deepEqual(meterContinuityIssues(card(0,'I',23061,23068,950,990).data,near),issues);
});

test('a November card is still not checked and gets no warning field',async()=>{
 const client={query:async()=>{throw new Error('not read');}};
 const data={...card(0,'II',1,2,1,2,'2026-11-30').data,meterContinuityWarnings:[{message:'old'}]};
 assert.deepEqual(await assertMeterContinuity(client,data),[]);
 assert.equal('meterContinuityWarnings' in data,false);
});

// Owner, 1 Dec 2026 (R1, E1, E2): one vehicle or one driver cannot be on two jobs at once, across cards and books.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cardIntervals,crossCardConflicts,assertNoCrossCardOverlap,OVERLAP_CANDIDATES_SQL} from '../server/rules/cross-card-overlap.mjs';

const trip=(loadingTime,unloadingTime)=>({equipmentName:'EX1',loadingTime,unloadingTime,tripCount:1});
const vlb=(extra={})=>({bookDate:'2026-12-02',cardShift:'I',masterShiftStart:'05:00',shiftHours:8,timeMode:'with',assetId:'118',employeeId:'501',caliberId:'CMLL20856',trips:[trip('06:00','06:20'),trip('06:30','06:50')],...extra});
const saved=(id,book_type,data,asset_id=data.assetId)=>({id,book_no:'BOOK/'+id,book_type,asset_id,data});

test('a repeated paper of the same vehicle in another shift entry is refused',()=>{
 const other=saved(88545,'vehicle',vlb({cardShift:'II',masterShiftStart:'05:00',aFormNo:'1724'}));
 const conflicts=crossCardConflicts('vehicle',vlb({aFormNo:'1725'}),[other]);
 assert.equal(conflicts.length,2);
 assert.match(conflicts[0].message,/trip 1 \(06:00 to 06:20\) overlaps VLB BOOK\/88545 trip 1 \(06:00 to 06:20\) .* by 20 min: the same vehicle and driver/);
});

test('the same driver on another vehicle at the same time is refused; touching trips and later duties pass',()=>{
 const elsewhere=saved(2,'vehicle',vlb({assetId:'999',trips:[trip('06:10','06:25')]}));
 assert.match(crossCardConflicts('vehicle',vlb(),[elsewhere])[0].message,/the same driver \/ operator/);
 const touching=saved(3,'vehicle',vlb({assetId:'999',trips:[trip('06:20','06:30')]}));
 assert.deepEqual(crossCardConflicts('vehicle',vlb(),[touching]),[]);
 const shiftC=saved(4,'vehicle',vlb({assetId:'999',cardShift:'III',masterShiftStart:'21:00',trips:[trip('21:30','21:50')]}));
 assert.deepEqual(crossCardConflicts('vehicle',vlb(),[shiftC]),[],'A and C the same day are separate duties');
});

test('Shift C on a VLB card and Night on an LMV card are compared by clock time, across midnight (E1)',()=>{
 const night=saved(5,'lmv',{bookDate:'2026-12-01',cardShift:'Night',masterShiftStart:'20:00',shiftHours:12,timeMode:'with',assetId:'700',employeeId:'501',caliberId:'CMLL20856',trips:[trip('23:50','00:30')]});
 const c=vlb({bookDate:'2026-12-01',cardShift:'III',masterShiftStart:'21:00',trips:[trip('00:10','00:40')]});
 assert.match(crossCardConflicts('vehicle',c,[night])[0].message,/overlaps LMV BOOK\/5 trip 1 \(23:50 to 00:30\) on 01-12-26, Night, by 20 min/);
});

test('an ELB job of the same operator is compared by its written dates and times',()=>{
 const job=saved(6,'equipment',{bookDate:'2026-12-02',assetId:'40',employeeId:'501',caliberId:'CMLL20856',jobDetails:[{startDate:'2026-12-02',startTime:'06:15',endDate:'2026-12-02',endTime:'07:00'}]},'40');
 assert.match(crossCardConflicts('vehicle',vlb(),[job])[0].message,/ELB BOOK\/6 job 1 \(06:15 to 07:00\)/);
});

test('a dummy ID, a missing driver, a later sheet and cards without times prove nothing',()=>{
 const dummy=vlb({caliberId:'8856',employeeId:'77'}),dummyOther=saved(7,'vehicle',vlb({assetId:'999',caliberId:'CMLL8856',employeeId:'77'}));
 assert.deepEqual(crossCardConflicts('vehicle',dummy,[dummyOther]),[]);
 assert.deepEqual(crossCardConflicts('vehicle',vlb({employeeId:''}),[saved(8,'vehicle',vlb({assetId:'999',employeeId:''}))]),[]);
 assert.deepEqual(crossCardConflicts('vehicle',vlb({aFormNo:'11'}),[saved(9,'vehicle',vlb({aFormNo:'11'}))]),[],'a later sheet of the same printed card');
 assert.deepEqual(cardIntervals('vehicle',vlb({timeMode:'without'})),[]);
 assert.deepEqual(cardIntervals('vehicle',vlb({trips:[trip('06:00','')]})),[]);
});

test('the save check locks vehicle then person, reads neighbours a day either side, and skips November cards',async()=>{
 const calls=[];const client={query:async(sql,args)=>{calls.push({sql,args});return {rows:/pg_advisory/.test(sql)?[]:[saved(10,'vehicle',vlb({assetId:'999',trips:[trip('06:05','06:15')]}))]};}};
 await assert.rejects(assertNoCrossCardOverlap(client,'vehicle',vlb()),/same driver/);
 assert.deepEqual(calls.filter(c=>!c.sql.includes('AS present')&&!c.sql.includes('AS ready')).map(c=>c.args),[[709224300,'vlb-vehicle:118'],[709224300,'vlb-vehicle:person:501'],['2026-12-02','118','501',null]]);
 assert.ok(calls.at(-1).sql.endsWith(OVERLAP_CANDIDATES_SQL.slice(OVERLAP_CANDIDATES_SQL.indexOf('\n'))));assert.match(calls.at(-1).sql,/permanentlyDeleted/);
 calls.length=0;
 await assert.doesNotReject(assertNoCrossCardOverlap(client,'vehicle',vlb({bookDate:'2026-11-30'})));
 assert.equal(calls.length,0);
});

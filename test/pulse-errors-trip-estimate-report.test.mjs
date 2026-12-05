// Uptime errors 6-10 (owner, 30 Nov 2026), case 9: Jayant V118, 1 Nov Shift C, record 7224, trip 15. The paper has no
// unloading time; the stored 22-minute estimate was counted as an orange 20-30 minute delay. It is not judged now.
import test from 'node:test';
import assert from 'node:assert/strict';
import {tripEntries,summarise,entryRemark} from '../shared/trip-timing-report.mjs';
import {normalise} from '../src/operations-report-model.mjs';

const estimate={unloadingTime:{value:'04:25',minutes:22,anchorField:'loadingTime',anchorValue:'04:03',dayOffset:0}};
const records=normalise([{id:7224,book_no:'VLB_J7224',book_type:'vehicle',data:{bookDate:'2026-11-01',location:'Jayant OC',assetId:118,door:'V118',employeeId:1,employeeName:'SAMPLE DRIVER',caliberId:'CMPL90001',shiftId:3,shiftName:'Shift C',cardShift:'III',masterShiftStart:'21:00',shiftHours:8,timeMode:'with',
 trips:[{equipmentName:'EX1',loadingTime:'03:20',unloadingTime:'03:32',tripCount:1},{equipmentName:'EX1',loadingTime:'04:03',unloadingTime:'04:25',tripCount:1,timeEstimates:estimate}]}}]);

test('a trip whose unloading is still the stored estimate is not judged and not a delay',()=>{
 const entries=tripEntries(records),last=entries[1];
 assert.equal(last['load-unload'].band,null);
 assert.equal(last['load-unload'].minutes,null);
 assert.deepEqual(last.estimated,['unloading']);
 assert.match(entryRemark(last),/Unloading time not written on the card: the 22-minute estimate is not counted, not judged/);
 const total=summarise(entries,'load-unload','site').total;
 assert.equal(total.b2,0);assert.equal(total.over,0);assert.equal(total.timed,1);assert.equal(total.notJudged,1);assert.equal(total.longest,12);
});

test('a time a person typed over the estimate is judged as usual',()=>{
 const typed=normalise([{id:1,book_no:'B1',book_type:'vehicle',data:{...records[0],bookDate:'2026-11-01',location:'Jayant OC',shiftName:'Shift C',cardShift:'III',masterShiftStart:'21:00',shiftHours:8,timeMode:'with',trips:[{equipmentName:'EX1',loadingTime:'04:03',unloadingTime:'04:30',tripCount:1,timeEstimates:estimate}]}}]);
 const entry=tripEntries(typed)[0];
 assert.equal(entry['load-unload'].minutes,27);assert.equal(entry['load-unload'].band,'b2');assert.equal(entry.estimated,undefined);
});

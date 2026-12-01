import test from 'node:test';
import assert from 'node:assert/strict';
import {buildOperationReport,normalise} from '../src/operations-report-model.mjs';

// Owner's brief "MIS - five errors and prevention rules" (1 Dec 2026), error 4: Missing / Duplicate Logbooks judges
// ELBs with the ELB batch's duplicate rule from 1 December 2026, Shift A (duty date). Machine D30, job card 2527 at
// Jayant OC: two parts of one job (8.2 hours in two segments, the first ending where the next begins) are not a
// duplicate. November keeps the earlier rule.
const elb=(id,bookNo,bookDate,openingHmr,closingHmr,extra={})=>({id,book_no:bookNo,book_type:'equipment',data:{
 bookDate,location:'Jayant OC',assetId:'30',door:'D30',shiftId:'2',shiftName:'Shift B',cardShift:'II',jobCardNo:'2527',
 employeeId:'E7',caliberId:'CMPL7',employeeName:'Operator 7',openingHmr,closingHmr,totalWorkingHmr:Math.round((closingHmr-openingHmr)*1000)/1000,...extra}});
const duplicates=records=>buildOperationReport('missing',normalise(records)).rows.filter(row=>row.includes('Duplicate'));

test('December: two valid hour-meter segments of one ELB job are kept and not flagged',()=>{
 const rows=duplicates([elb(102944,'CAL/ELB/01-12-26/083','2026-12-01',1000,1004.5),elb(102949,'CAL/ELB/01-12-26/084','2026-12-01',1004.5,1008.2)]);
 assert.deepEqual(rows,[]);
});

test('December: overlapping or repeated ELB segments are still flagged for review',()=>{
 const overlapping=duplicates([elb(1,'ELB-1','2026-12-01',1000,1004.5),elb(2,'ELB-2','2026-12-01',1004,1008.2)]);
 assert.equal(overlapping.length,1);assert.match(overlapping[0].at(-1),/ELB-1, ELB-2/);
 assert.equal(duplicates([elb(1,'ELB-1','2026-12-02',1000,1004.5),elb(2,'ELB-2','2026-12-02',1000,1004.5)]).length,1,'the same segment twice');
 assert.equal(duplicates([elb(1,'ELB-1','2026-12-02',1000,1004.5),elb(2,'ELB-2','2026-12-02',1004.5,1008,{jobCardNo:'9999'})]).length,1,'a different job needs review');
});

test('December: of three ELBs only the overlapping pair is listed',()=>{
 const rows=duplicates([elb(1,'ELB-1','2026-12-03',1000,1003),elb(2,'ELB-2','2026-12-03',1003,1005),elb(3,'ELB-3','2026-12-03',1004,1006)]);
 assert.equal(rows.length,1);assert.equal(rows[0].at(-1),'ELB-2, ELB-3');
});

test('November ELBs and every VLB pair keep the earlier rule',()=>{
 // The D30 pair as it was saved on 24 November 2026 stays flagged, as the November report always showed it.
 const november=duplicates([elb(102944,'CAL/ELB/24-11-26/083','2026-11-24',1000,1004.5),elb(102949,'CAL/ELB/24-11-26/084','2026-11-24',1004.5,1008.2)]);
 assert.equal(november.length,1);assert.match(november[0].at(-1),/083, CAL\/ELB\/24-11-26\/084/);
 const vlb=(id,book)=>({id,book_no:book,book_type:'vehicle',data:{bookDate:'2026-12-01',location:'Jayant OC',assetId:'410',door:'V410',shiftId:'2',shiftName:'Shift B',employeeId:'E1',employeeName:'Driver',openingHmr:1,closingHmr:2}});
 assert.equal(duplicates([vlb(1,'VLB-1'),vlb(2,'VLB-2')]).length,1);
});

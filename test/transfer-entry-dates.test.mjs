import test from 'node:test';
import assert from 'node:assert/strict';
import {assetForSiteOnDate} from '../shared/equipment-transfer-history.mjs';
import {entryAssignmentWindows as assignmentWindows,logBookAssignment,transferPeriodLabel} from '../shared/log-book-transfers.mjs';
const asset={id:'1',currentLocation:'Sasti'};
const move={equipmentMasterId:'1',source:'Majari',destination:'Sasti',transferDate:'2026-12-10',status:'Completed'};
test('entry dates include the entire transfer day regardless of time or approvals',()=>{
 for(const timing of [{},{transferTime:'23:59:59'},{transferEffectiveAt:'2026-12-12T18:00:00+05:30'},{sourceApprovedAt:'2026-12-11T10:00:00+05:30',destinationAcceptedAt:'2026-12-12T18:00:00+05:30'}]){
  const windows=assignmentWindows(asset,[{...move,...timing}]);
  for(const date of ['2026-12-01','2026-12-09','2026-12-10'])for(const start of ['00:00','21:00',undefined])assert.equal(logBookAssignment(windows,'Majari',date,start,8),null);
  for(const date of ['2026-12-10','2026-12-11','2027-01-01'])assert.equal(logBookAssignment(windows,'Sasti',date,'00:00',8),null);
  assert.throws(()=>logBookAssignment(windows,'Majari','2026-12-11','00:00',8),/not assigned/);
  assert.throws(()=>logBookAssignment(windows,'Sasti','2026-12-09','21:00',8),/not assigned/);
  assert.equal(transferPeriodLabel({...asset,transferHistory:[{...move,...timing}]},{location:'Majari',bookDate:'2026-12-10',shiftHours:8},{startTime:'21:00'}),'');
 }
});
test('later and return transfers retain inclusive dates without reopening a site between transfers',()=>{
 const windows=assignmentWindows({...asset,currentLocation:'Majari'},[move,{...move,source:'Sasti',destination:'Majari',transferDate:'2026-12-20'}]);
 for(const site of ['Majari','Sasti'])for(const date of ['2026-12-10','2026-12-20'])assert.equal(logBookAssignment(windows,site,date,'21:00',8),null);
 assert.throws(()=>logBookAssignment(windows,'Majari','2026-12-15','06:00',8),/not assigned/);
 assert.throws(()=>logBookAssignment(windows,'Sasti','2026-12-21','06:00',8),/not assigned/);
});

test('a machine the master holds where no transfer brought it back is never hidden everywhere',()=>{
 // VPC82, 11 Dec 2026: 12 Nov Dudhichua to Jayant, 13 Nov back to Dudhichua, master says Jayant.
 const history=[{...move,source:'Dudhichua OC',destination:'Jayant OC',transferDate:'2026-11-12'},{...move,source:'Jayant OC',destination:'Dudhichua OC',transferDate:'2026-11-13'}];
 const machine={...asset,currentLocation:'Jayant OC',transferHistory:history};
 for(const date of ['2026-11-13','2026-12-11'])for(const site of ['Jayant OC','Dudhichua OC']){
  assert.equal(assetForSiteOnDate(machine,site,date).location,site,site+' '+date);
  assert.equal(logBookAssignment(assignmentWindows(machine,history),site,date,'06:00',8),null);
 }
 assert.equal(assetForSiteOnDate(assetForSiteOnDate(machine,'Jayant OC','2026-12-11'),'Jayant OC','2026-12-11').location,'Jayant OC');
 assert.equal(assetForSiteOnDate(machine,'Jayant OC','2026-11-11').location,'Unassigned');
 assert.equal(assetForSiteOnDate(machine,'Sasti OC','2026-12-11').location,'Jayant OC');
 assert.throws(()=>logBookAssignment(assignmentWindows(machine,history),'Sasti OC','2026-12-11','06:00',8),/not assigned/);
});

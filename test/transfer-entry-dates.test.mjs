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

test('two transfers of one date are read as a chain, whatever order they are listed in',()=>{
 // E57, Gauri Pauni, 12 Dec 2026: the card of 3 Dec was refused because Lalpeth to Majri and
 // Majri to Gauri Pauni, both dated 12 Nov, were read the wrong way round.
 const row=(source,destination,transferDate,more={})=>({equipmentMasterId:'1',source,destination,transferDate,status:'Completed',...more});
 const first=row('Majri OC','Lalpeth OC','2026-11-01');
 const back=row('Lalpeth OC','Majri OC','2026-11-12',{destinationAcceptedAt:'2026-11-12T12:06:00.000Z'});
 const on=row('Majri OC','Gauri Pauni OC (2nd)','2026-11-12',{destinationAcceptedAt:'2026-11-14T06:11:00.000Z'});
 const pending=row('Gauri Pauni OC (2nd)','Sasti OC','2026-12-12',{status:'Awaiting destination MIS verification'});
 const machine={id:'1',currentLocation:'Gauri Pauni OC (2nd)'};
 for(const history of [[pending,on,back,first],[on,back,first],[back,on,first],[first,back,on,pending],[first,on,back]]){
  const windows=assignmentWindows(machine,history),held={...machine,transferHistory:history};
  for(const date of ['2026-11-12','2026-11-20','2026-12-03','2026-12-12']){
   assert.equal(logBookAssignment(windows,'Gauri Pauni OC (2nd)',date,'05:00',8),null,date);
   assert.equal(assetForSiteOnDate(held,'Gauri Pauni OC (2nd)',date).location,'Gauri Pauni OC (2nd)',date);
  }
  assert.throws(()=>logBookAssignment(windows,'Majri OC','2026-12-03','05:00',8),/not assigned/);
  assert.throws(()=>logBookAssignment(windows,'Gauri Pauni OC (2nd)','2026-11-11','05:00',8),/not assigned/);
  assert.equal(logBookAssignment(windows,'Lalpeth OC','2026-11-05','05:00',8),null);
  assert.equal(logBookAssignment(windows,'Majri OC','2026-11-12','05:00',8),null);
  assert.notEqual(assetForSiteOnDate(held,'Majri OC','2026-12-03').location,'Majri OC');
 }
 // With a pending transfer the source still closes after its date.
 assert.throws(()=>logBookAssignment(assignmentWindows(machine,[pending,on,back,first]),'Gauri Pauni OC (2nd)','2026-12-13','05:00',8),/not assigned/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {scanEquipmentSnapshot} from '../server/rules/scan-equipment-snapshot.mjs';
import {assetForSiteOnDate} from '../shared/equipment-transfer-history.mjs';
import {validateTripEquipment} from '../shared/trip-equipment-validation.mjs';

test('one entry shares dated equipment and its matching indexes, without sharing across reads',()=>{
 const assets=Array.from({length:3000},(_,i)=>({id:String(i+1),category:'Equipment',door:'LPC'+(i+1),currentLocation:'Sasti OC',transferHistory:[]}));
 assets[0]={...assets[0],currentLocation:'Majri OC',transferHistory:[{equipmentMasterId:'1',source:'Sasti OC',destination:'Majri OC',transferDate:'2026-12-10',status:'Completed'}]};
 const masters={equipment:assets,assets};let projections=0;
 const snapshot=scanEquipmentSnapshot(masters,{project:(...args)=>{projections++;return assetForSiteOnDate(...args);}});
 const first=snapshot.forSite('Sasti OC','2026-12-09');
 const input={location:'Sasti OC',trips:[{equipmentId:'1',equipmentName:'LPC1',equipmentSource:'master-selection',loadingTime:'08:00'}]};
 for(let i=0;i<40;i++){
  const dated=snapshot.forSite('Sasti OC','2026-12-09');
  assert.strictEqual(dated,first);
  assert.deepEqual(validateTripEquipment(input,dated.assets),validateTripEquipment(input,assets.map(a=>assetForSiteOnDate(a,'Sasti OC','2026-12-09'))));
 }
 assert.equal(projections,6000,'a 40-card batch projects the two lists once, not 40 times');
 assert.notStrictEqual(snapshot.forSite('Sasti OC','2026-12-11'),first,'a different date has its own assignment');
 assert.notStrictEqual(snapshot.forSite('Majri OC','2026-12-09'),first,'another site has its own assignment');
 assert.notStrictEqual(scanEquipmentSnapshot(masters).forSite('Sasti OC','2026-12-09'),first,'the next request builds fresh assignments');
 assert.equal(assets[0].currentLocation,'Majri OC','the historical master is unchanged');
});

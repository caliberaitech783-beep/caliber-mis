import test from 'node:test';
import assert from 'node:assert/strict';
import {activeSiteHolds,holdSummary,loaderSiteHolds} from '../server/rules/vlb-two-stage.mjs';
import {validateTripEquipment} from '../shared/trip-equipment-validation.mjs';

// VPC46 at Dudhichua OC, 16 Dec 2026. VLB_S/9TH-DEC26/S1/351 (door V463, 9 Dec Shift A) began with the unloading
// (05:29) of the trip the 8 Dec Shift C card loaded with Vpc 52. That row was written "Vpc 46", which matched Jayant's
// VPC46-80102, and Lock VLB waited for a transfer: "Awaiting transfer: VPC46-80102 from Jayant OC (1 card, 1 trips)".
// Clearing the name left the row linked to VPC46, so the hold stayed.
const assets=[
 {id:2637,category:'Equipment',door:'VPC46-80102',currentLocation:'Jayant OC'},
 {id:2640,category:'Equipment',door:'VPC52',currentLocation:'Dudhichua OB'},
];
const handoverRow={sourceRow:1,tripCount:1,equipmentId:'2637',equipmentName:'Vpc 46',equipmentSite:'Jayant OC',loadingTime:'',unloadingTime:'05:29',handoverFrom:{row:13,bookNo:'VLB_S/8TH-DEC26/S3/328'}};
const loadedHere={sourceRow:2,tripCount:1,equipmentId:'2640',equipmentName:'Vpc 52',equipmentSite:'Dudhichua OB',loadingTime:'05:55',unloadingTime:'06:14'};

test('an unloading-only row of another site\'s machine holds nothing: it loaded nothing on this card',()=>{
 assert.deepEqual(loaderSiteHolds({location:'Dudhichua OB',trips:[handoverRow,loadedHere]}),[]);
});

test('a trip loaded on the card by another site\'s machine still holds the batch',()=>{
 const loadedByJayant={...handoverRow,loadingTime:'05:10'};
 assert.deepEqual(loaderSiteHolds({location:'Dudhichua OB',trips:[loadedByJayant,loadedHere]}),[{role:'vlb_loader',assetId:'2637',assetSite:'Jayant OC',label:'Vpc 46',trips:1}]);
 // A card without trip times has no unloading-only row: every row loaded.
 assert.equal(loaderSiteHolds({location:'Dudhichua OB',trips:[{...handoverRow,unloadingTime:''}]}).length,1);
});

test('the hold stored on card 351 no longer holds the batch, without the card being saved again',()=>{
 // As saved on live: the name cleared, the row still linked to 2637, the hold left with no label.
 const card={id:177441,data:{location:'Dudhichua OB',trips:[{...handoverRow,equipmentName:''},loadedHere],siteHolds:[{role:'vlb_loader',assetId:'2637',assetSite:'Jayant OC',label:'',trips:1}]}};
 assert.deepEqual(activeSiteHolds(card,assets),[]);
 assert.deepEqual(holdSummary([card],assets),[]);
});

test('a stored hold of a machine that still loads on the card keeps holding; a vehicle door hold is untouched',()=>{
 const card={id:1,data:{location:'Dudhichua OB',trips:[{...handoverRow,loadingTime:'05:10'}],siteHolds:[{role:'vlb_loader',assetId:'2637',assetSite:'Jayant OC',label:'Vpc 46',trips:1},{role:'vlb_door',assetId:'9',assetSite:'Jayant OC',label:'V9'}]}};
 assert.deepEqual(activeSiteHolds(card,[...assets,{id:9,category:'Vehicle',door:'V9',currentLocation:'Jayant OC'}]).map(hold=>hold.role),['vlb_loader','vlb_door']);
 // A hold stored for a machine no longer on any row is dropped.
 const gone={id:2,data:{...card.data,trips:[loadedHere],siteHolds:[card.data.siteHolds[0]]}};
 assert.deepEqual(activeSiteHolds(gone,assets),[]);
});

test('clearing or changing the written machine drops the machine the row was linked to',()=>{
 const draft={location:'Dudhichua OB',timeMode:'with',trips:[{...handoverRow,equipmentName:''},loadedHere]};
 const {draft:checked,issues}=validateTripEquipment(draft,assets,{anySite:true});
 assert.deepEqual(issues,{});
 for(const field of ['equipmentId','equipmentSite','equipmentSource'])assert.equal(field in checked.trips[0],false,field);
 assert.equal(checked.trips[0].unloadingTime,'05:29');
 assert.equal(checked.trips[1].equipmentId,'2640');
 assert.deepEqual(loaderSiteHolds(checked),[]);
 // Written as Vpc 52, the row links to the Dudhichua machine.
 const fixed=validateTripEquipment({...draft,trips:[{...handoverRow,equipmentName:'Vpc 52'}]},assets,{anySite:true}).draft;
 assert.equal(fixed.trips[0].equipmentId,'2640');
 assert.equal(fixed.trips[0].equipmentSite,'Dudhichua OB');
 // A loaded row with no machine is still refused.
 const refused=validateTripEquipment({...draft,trips:[{...loadedHere,equipmentName:''}]},assets,{anySite:true});
 assert.ok(refused.issues['trips.0.equipmentName']);
});

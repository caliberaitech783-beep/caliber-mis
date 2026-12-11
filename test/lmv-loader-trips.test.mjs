import test from 'node:test';
import assert from 'node:assert/strict';
import {bookCategoryIssue,isLoadingMachine} from '../shared/equipment-kind.mjs';
import {resolveTripEquipment,validateTripEquipment} from '../shared/trip-equipment-validation.mjs';
import {siteEquipmentOptions,normalizeScanEquipmentRows} from '../shared/scan-machine-rules.mjs';
import {buildFleetList,buildMachineSnapshot} from '../server/rules/vlb-two-stage.mjs';
import {scanEquipmentMasters} from '../server/rules/scan-extraction.mjs';
import {machineCategoryIssues} from '../shared/machine-category-recheck.mjs';

// A loader written in LMV (12 hours) still loads tippers (10 Dec 2026, PL82 at Dudhichua).
const site='Dudhichua OB';
const moved={id:'1',door:'PL82-UP64CT7998',group:'Loader',category:'Equipment',misCategory:'lmv',site};
const pulseLmvLoader={id:'2',door:'PL83',group:'Wheel Loader',category:'LMV',site};
const jeep={id:'3',door:'LMV5',group:'Bolero',category:'LMV',site};
const tipper={id:'4',door:'V616',group:'Tipper',category:'Vehicle',site};
const assets=[moved,pulseLmvLoader,jeep,tipper];

test('only a loader or a machine moved from Equipment loads, out of the LMV book',()=>{
 assert.deepEqual(assets.map(isLoadingMachine),[true,true,false,false]);
 // As the browser holds it: kind from the book, lmv marked.
 assert.equal(isLoadingMachine({...moved,kind:'vehicle',lmv:true}),true);
});

test('the tipper card takes the LMV loader and the batch counts its trips',()=>{
 for(const anySite of [false,true])assert.equal(resolveTripEquipment({equipmentName:'PL82-UP64CT7998'},assets,site,{anySite}).equipmentId,'1');
 assert.deepEqual(validateTripEquipment({location:site,trips:[{equipmentName:'PL83',tripCount:1}]},assets).issues,{});
 assert.ok(resolveTripEquipment({equipmentName:'LMV5'},assets,site).error);
 const {machines,unresolved}=buildMachineSnapshot([{book_no:'B1',data:{location:site,trips:[{equipmentName:'PL82-UP64CT7998',loadingTime:'05:23',unloadingTime:'05:35',tripCount:1}]}}],assets,site);
 assert.deepEqual(unresolved,[]);
 assert.equal(machines[0].assetId,'1');
 assert.equal(machines[0].trips,1);
 // It stays an LMV: no ELB is asked at Close, and an ELB of it is refused.
 assert.deepEqual(buildFleetList(assets,site,machines),[]);
 assert.ok(bookCategoryIssue(moved,'equipment'));
 assert.equal(bookCategoryIssue(moved,'lmv'),'');
});

test('scan reading, the trip dropdown and the category re-check take it too',()=>{
 assert.deepEqual(siteEquipmentOptions(assets,site).map(a=>a.id),['1','2']);
 const rows=masters=>masters.map(({id,...record_data})=>({id,master_name:'Equipment master',record_data}));
 assert.deepEqual(scanEquipmentMasters(rows(assets)).map(a=>a.id),['1','2']);
 const read=normalizeScanEquipmentRows({location:site,machineNotationRuleVersion:1,trips:[{equipmentName:'PL 82',tripCount:1}]},assets);
 assert.match(read.trips[0].equipmentName,/^PL82/);
 const found=machineCategoryIssues({kind:'vehicle',assetId:'4',trips:[{equipmentId:'1'},{equipmentId:'3'}]},new Map(assets.map(a=>[a.id,a])));
 assert.deepEqual(found.map(f=>f.label),['LMV5']);
});

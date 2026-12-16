// Guard (16 Dec 2026, "this issue should not repeat again"): a scanned card must never be refused for its vehicle or a
// loading machine where manual entry takes the same card. It runs the scan's own checks (the door and loader check of
// manualScanIssues, which the screen and the automatic save both run, and the Pulse site check exactly as checkFleet
// builds it) and manual entry's rules over every combination of transfer, master site, Pulse site, card site and card
// date below, and fails on any case where manual takes the card and the scan holds it.
//
// Manual entry is judged as its screen and save judge it together:
//  - vehicle: the transfer windows (entryAssignmentWindows / logBookAssignment) when the machine has any, else the
//    machine's site on the card's date. A vehicle of another site is only a site hold on the server; the screen does
//    not offer it, so it is not counted as taken.
//  - loading machine: the screen's own check (src/log-book-form.jsx), validateTripEquipment on the master placed on
//    the card's date, the card's site only. The server would also take another site's loader as a site hold, but the
//    screen never sends one.
// A new scan check that judges a machine's site or date must pass this test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {manualScanIssues} from '../src/scan-manual-fields.mjs';
import {attachTransferHistory,assetForSiteOnDate,enterableAtSiteOnDate} from '../shared/equipment-transfer-history.mjs';
import {entryAssignmentWindows,logBookAssignment} from '../shared/log-book-transfers.mjs';
import {validateTripEquipment} from '../shared/trip-equipment-validation.mjs';
import {scanFleetForEntryDate} from '../shared/scan-fleet-date.mjs';
import {scanFleetIssues} from '../shared/scan-fleet-assignment.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';

const A='Dudhichua East OC',B='Jayant OB',C='Majri OB',SITES=[A,B,C];
const D='2026-12-10',DATES=['2026-12-05',D,'2026-12-15'];
const same=(x,y)=>canonicalSiteName(x)===canonicalSiteName(y);
const STATUSES=['Completed','Awaiting destination PM acceptance','Awaiting source approval','Rejected'];

// Every history a machine can have: none, one move A→B in each status, and a chain A→B→C.
function histories(door){
 const move=(source,destination,transferDate,status)=>({equipment:door,source,destination,transferDate,status});
 return [[],...STATUSES.map(s=>[move(A,B,D,s)]),[move(A,B,D,'Completed'),move(B,C,'2026-12-12','Completed')]];
}
// The site the Vehicle Master can show: the old site, the new site, or the end of the chain.
const masterSites=history=>history.length>1?[C,B]:[A,B];
// The site Pulse can show for the machine: the master's, or already the last transfer's destination.
const pulseSites=(history,master)=>[...new Set([master,history.at(-1)?.destination||master])];
// The Pulse fleet of a site, as checkFleet reads it: the machines Pulse holds at that site.
const pulseFleet=(assets,site,moved,pulseSite)=>assets.map(a=>({...a,id:'p'+a.id,currentLocation:a.id===moved?pulseSite:a.currentLocation})).filter(a=>same(a.currentLocation,site));
const optionsOf=assets=>({assets:assets.map(a=>({...a,site:a.currentLocation})),employees:[],shifts:[]});

function manualTakesVehicle(asset,site,day){
 const windows=entryAssignmentWindows(asset,asset.transferHistory);
 if(windows.length){try{logBookAssignment(windows,site,day,'05:00',8);return true;}catch{return false;}}
 return same(asset.currentLocation,site)||enterableAtSiteOnDate(asset,asset.transferHistory,site,day);
}

test('a scanned card is never held for its vehicle where manual entry takes it',()=>{
 const other={id:'9',door:'V-100',category:'Vehicle',kind:'vehicle',currentLocation:A};
 let cases=0,taken=0;const wrong=[];
 for(const history of histories('V-746'))for(const master of masterSites(history))for(const pulseSite of pulseSites(history,master)){
  const assets=attachTransferHistory([{id:'746',door:'V-746',category:'Vehicle',kind:'vehicle',currentLocation:master},other],history);
  const vehicle=assets[0];
  for(const site of SITES)for(const day of DATES){
   cases++;
   if(!manualTakesVehicle(vehicle,site,day))continue;
   taken++;
   const draft={doorText:vehicle.door,assetId:vehicle.id,location:site,bookDate:day};
   const door=manualScanIssues(draft,'vehicle',{},optionsOf(assets)).doorText;
   const pulse=scanFleetIssues(scanFleetForEntryDate(pulseFleet(assets,site,'746',pulseSite),assets,draft),draft,{},vehicle.door);
   if(door||pulse.length)wrong.push(`${site} ${day}, master ${master}, Pulse ${pulseSite}, history ${JSON.stringify(history.map(t=>t.source+'>'+t.destination+' '+t.transferDate+' '+t.status))}: ${door||pulse[0].message}`);
  }
 }
 assert.ok(cases>=150&&taken>=40,'the matrix runs ('+cases+' cases, '+taken+' taken by manual)');
 assert.deepEqual(wrong,[],'manual takes these cards, the scan holds them');
});

test('a scanned card is never held for a loading machine where manual entry takes it',()=>{
 let cases=0,taken=0;const wrong=[];
 for(const history of histories('SH12'))for(const master of masterSites(history))for(const pulseSite of pulseSites(history,master)){
  const assets=attachTransferHistory([
   {id:'746',door:'V-746',category:'Vehicle',kind:'vehicle',currentLocation:A},{id:'747',door:'V-747',category:'Vehicle',kind:'vehicle',currentLocation:B},{id:'748',door:'V-748',category:'Vehicle',kind:'vehicle',currentLocation:C},
   {id:'12',door:'SH12',equipmentName:'Shovel SH12',group:'Shovel',category:'Equipment',kind:'equipment',currentLocation:master}],history);
  for(const [site,vehicle] of [[A,assets[0]],[B,assets[1]],[C,assets[2]]])for(const day of DATES){
   cases++;
   const trips=[{loadingTime:'06:10',unloadingTime:'06:40',equipmentName:'SH12',tripCount:1}];
   const draft={doorText:vehicle.door,assetId:vehicle.id,location:site,bookDate:day,machineNotationRuleVersion:1,trips,scanMachineSummary:[{equipmentName:'SH12',tripCount:1}]};
   const dated=assets.map(a=>assetForSiteOnDate(a,site,day));
   if(Object.keys(validateTripEquipment(draft,dated).issues).length)continue;
   taken++;
   const screen=Object.entries(manualScanIssues(draft,'vehicle',{machineNotation:{version:1}},optionsOf(assets))).filter(([key])=>key.startsWith('trips.')||key==='scanMachineSummary');
   const pulse=scanFleetIssues(scanFleetForEntryDate(pulseFleet(assets,site,'12',pulseSite),assets,draft),draft,{},vehicle.door);
   if(screen.length||pulse.length)wrong.push(`${site} ${day}, SH12 master ${master}, Pulse ${pulseSite}, history ${JSON.stringify(history.map(t=>t.source+'>'+t.destination+' '+t.status))}: ${[...screen.map(([,m])=>m),...pulse.map(i=>i.message)].join(' | ')}`);
  }
 }
 assert.ok(cases>=150&&taken>=40,'the matrix runs ('+cases+' cases, '+taken+' taken by manual)');
 assert.deepEqual(wrong,[],'manual takes these loaders, the scan holds the card');
});

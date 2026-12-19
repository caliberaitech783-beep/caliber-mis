import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {manualScanIssues,assetsOnCardDate} from '../src/scan-manual-fields.mjs';
import {attachTransferHistory,assetAtSiteOnDate,enterableAtSiteOnDate} from '../shared/equipment-transfer-history.mjs';
import {scanFleetForEntryDate} from '../shared/scan-fleet-date.mjs';
import {scanFleetIssues,scanFleetSignature,scanFleetReviewNeedsRefresh,HOLD_RECHECK_MS} from '../shared/scan-fleet-assignment.mjs';
import {canAutoSaveScanCard} from '../shared/scan-auto-save.mjs';

const EAST='Dudhichua East OC',JAYANT='Jayant OB';
const DOOR='The door number must uniquely match the linked vehicle in Equipment Master for this site.';
const moved=(transferDate,status='Completed',current=JAYANT)=>attachTransferHistory(
 [{id:'746',door:'V-746',category:'Vehicle',kind:'vehicle',site:current,currentLocation:current},{id:'9',door:'V-100',category:'Vehicle',kind:'vehicle',site:EAST,currentLocation:EAST}],
 [{equipment:'V-746',source:EAST,destination:JAYANT,transferDate,status}]);
const doorIssue=(assets,location,bookDate)=>manualScanIssues({doorText:'V/746',assetId:'746',location,bookDate},'vehicle',{},{assets}).doorText;

// 1. V-746 (DCH East, 08-12-2026, since moved to Jayant): the door check judges the card's date.
test('the door check places a moved vehicle at its site on the card date',()=>{
 const assets=moved('2026-12-12');
 assert.equal(doorIssue(assets,EAST,'2026-12-08'),undefined,'old site, before the transfer');
 assert.equal(doorIssue(assets,EAST,'2026-12-12'),undefined,'old site, on the transfer date');
 assert.equal(doorIssue(assets,EAST,'2026-12-13'),DOOR,'old site, after the transfer: still refused');
 assert.equal(doorIssue(assets,JAYANT,'2026-12-13'),undefined,'new site, after the transfer');
 assert.equal(doorIssue(assets,JAYANT,'2026-12-12'),undefined,'new site, on the transfer date');
});

test('a machine with no transfer history is judged as before',()=>{
 const assets=[{id:'746',door:'V-746',category:'Vehicle',kind:'vehicle',site:JAYANT}];
 assert.equal(doorIssue(assets,EAST,'2026-12-08'),DOOR);
 assert.equal(doorIssue(assets,JAYANT,'2026-12-08'),undefined);
 assert.equal(assetsOnCardDate(assets,EAST,'2026-12-08'),assets,'the same list is handed back untouched');
});

test('a loading machine that has since moved is matched on the card date',()=>{
 const assets=attachTransferHistory([
  {id:'746',door:'V-746',category:'Vehicle',kind:'vehicle',site:EAST},
  {id:'12',door:'SH12',equipmentName:'Shovel SH12',group:'Shovel',category:'Equipment',kind:'equipment',site:JAYANT}],
  [{equipment:'SH12',source:EAST,destination:JAYANT,transferDate:'2026-12-12',status:'Completed'}]);
 const card=bookDate=>manualScanIssues({doorText:'V/746',assetId:'746',location:EAST,bookDate,machineNotationRuleVersion:1,
  trips:[{loadingTime:'06:10',unloadingTime:'06:40',equipmentName:'SH12',tripCount:1}],scanMachineSummary:[{equipmentName:'SH12',tripCount:1}]},'vehicle',{machineNotation:{version:1}},{assets});
 assert.equal(card('2026-12-08')['trips.0.equipmentName'],undefined);
 assert.match(card('2026-12-14')['trips.0.equipmentName']||'',/no equipment master record matches/);
});

test('the dated list is built once per list, site and date',()=>{
 const assets=moved('2026-12-12');
 assert.equal(assetsOnCardDate(assets,EAST,'2026-12-08'),assetsOnCardDate(assets,EAST,'2026-12-08'));
 assert.notEqual(assetsOnCardDate(assets,EAST,'2026-12-08'),assetsOnCardDate(assets,EAST,'2026-12-14'));
});

test('the server hands the transfer history to the door check of the automatic save',()=>{
 const source=readFileSync(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');
 assert.match(source,/scanIssueOptions\(c,batch,masters\.equipmentRows\.concat\(issueMasters\),masters\.attach,masters\.assets\)/);
 assert.match(source,/histories\.has\(String\(r\.id\)\)\?\{transferHistory:histories\.get\(String\(r\.id\)\)\}/);
});

// 2. A hold is checked again by itself.
test('a held card is checked again once its hold is ten minutes old',()=>{
 const draft={doorText:'V446',location:EAST,bookDate:'2026-12-05',trips:[]};
 const at=Date.parse('2026-12-16T10:00:00Z');
 const card=(issues,checkedAt,error='')=>({status:'review',checks:{errors:[],warnings:[]},draft,raw_fields:{fleetReview:{signature:scanFleetSignature(draft),issues,error,checkedAt}}});
 assert.equal(scanFleetReviewNeedsRefresh(card([{door:'V446'}],new Date(at-HOLD_RECHECK_MS+1000).toISOString()),'u',at),false,'a fresh hold waits');
 assert.equal(scanFleetReviewNeedsRefresh(card([{door:'V446'}],new Date(at-HOLD_RECHECK_MS).toISOString()),'u',at),true,'an old hold is checked again');
 assert.equal(scanFleetReviewNeedsRefresh(card([{door:'V446'}],'not a time'),'u',at),true);
 assert.equal(scanFleetReviewNeedsRefresh(card([],new Date(at-86400000).toISOString()),'u',at),false,'a passed check is never asked again');
 assert.equal(canAutoSaveScanCard(card([{door:'V446'}],new Date(at).toISOString()),'vehicle',{assets:[],employees:[],shifts:[]}),false,'a hold still stops the automatic save until the check passes');
});

// 3. A transfer still waiting for its approvals while the master already holds the machine at its destination.
test('a waiting transfer keeps the old site through the transfer date when the master already moved',()=>{
 const [v]=moved('2026-12-10','Awaiting destination PM acceptance');
 for(const [day,east,jayant] of [['2026-12-05',true,true],['2026-12-10',true,true],['2026-12-11',false,true]]){
  assert.equal(assetAtSiteOnDate(v,v.transferHistory,EAST,day),east,'old site on '+day);
  assert.equal(assetAtSiteOnDate(v,v.transferHistory,JAYANT,day),jayant,'new site on '+day+' as before');
 }
 assert.equal(assetAtSiteOnDate(v,v.transferHistory,'Sasti OB','2026-12-05'),false,'another site gains nothing');
});

test('the rule is unchanged while the master still holds the machine at the old site',()=>{
 const [v]=moved('2026-12-10','Awaiting destination PM acceptance',EAST);
 assert.equal(enterableAtSiteOnDate(v,v.transferHistory,EAST,'2026-12-05'),true);
 assert.equal(enterableAtSiteOnDate(v,v.transferHistory,EAST,'2026-12-11'),false);
 assert.equal(enterableAtSiteOnDate(v,v.transferHistory,JAYANT,'2026-12-10'),true);
 assert.equal(enterableAtSiteOnDate(v,v.transferHistory,JAYANT,'2026-12-09'),false);
});

test('the scan gate takes the old site card of a waiting transfer, and holds it after the transfer date',()=>{
 const assets=moved('2026-12-10','Awaiting destination PM acceptance');
 const other=assets[1];
 const gate=(fleet,bookDate)=>{const draft={doorText:'V446'.replace('446','746'),location:EAST,bookDate};return scanFleetIssues(scanFleetForEntryDate(fleet,assets,draft),draft,{});};
 const pulseRow={id:'p1',door:'V-746',category:'Vehicle',currentLocation:JAYANT};
 assert.deepEqual(gate([other,pulseRow],'2026-12-05'),[],'Pulse lists it at the new site');
 assert.deepEqual(gate([other],'2026-12-05'),[],'Pulse no longer lists it for the old site');
 assert.equal(gate([other,pulseRow],'2026-12-11').length,1,'after the transfer date it is still held');
});

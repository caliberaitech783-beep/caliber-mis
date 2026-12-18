import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {entryDateEligibility,entryAssignmentPeriods,assetForSiteOnDate,attachTransferHistory,visibleForEntry,transferForAsset,unrecordedReturn} from '../shared/equipment-transfer-history.mjs';
import {entryAssignmentWindows,assignmentWindows,logBookAssignment} from '../shared/log-book-transfers.mjs';
import {scanFleetForEntryDate} from '../shared/scan-fleet-date.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {TEMPORARY_TRANSFER_SCHEMA,activeTemporaryTransfers,withTemporaryTransfers,temporaryTransferIssue,temporaryTransferDays,temporaryTransfersOverlap} from '../server/services/temporary-transfers.mjs';
import {readEntryTransfers} from '../server/services/log-book-transfer-history.mjs';
import {batchVehicles} from '../server/rules/batch-vehicles.mjs';

// Owner, 18 Dec 2026: TPC80 of Jayant OC lent to Dudhichua OC from 5 to 9 Dec.
const machine={id:'2283',door:'TPC80 - 50126',currentLocation:'Jayant OC'};
const loan={temporary:true,status:'Temporary',transferNo:'TT-1',equipmentMasterId:'2283',source:'Jayant OC',destination:'Dudhichua OC',fromDate:'2026-12-05',toDate:'2026-12-09'};
const at=(site,date,transfers=[loan],asset=machine)=>entryDateEligibility(asset,transfers,site,date);

test('a lent machine leaves its own site between the dates and joins the other site from the first to the last date',()=>{
 const expected={'2026-12-04':[true,false],'2026-12-05':[true,true],'2026-12-06':[false,true],'2026-12-08':[false,true],'2026-12-09':[true,true],'2026-12-10':[true,false],'2027-01-15':[true,false]};
 for(const [date,[home,away]] of Object.entries(expected)){
  assert.equal(at('Jayant OC',date).eligible,home,'Jayant '+date);
  assert.equal(at('Dudhichua OC',date).eligible,away,'Dudhichua '+date);
  assert.equal(at('Sasti OC',date).eligible,false,'a third site '+date);
 }
 const refusal=at('Jayant OC','2026-12-07');
 assert.equal(refusal.code,'TEMPORARY_TRANSFER_AWAY');
 assert.match(refusal.message,/temporary transfer to Dudhichua OC from 05-12-2026 to 09-12-2026/);
});

test('the roster, the door list, the save windows and the scan gate follow the same dates',()=>{
 const [asset]=attachTransferHistory([machine],[loan]);
 assert.equal(asset.transferHistory.length,1);
 assert.equal(canonicalSiteName(assetForSiteOnDate(asset,'Dudhichua OC','2026-12-07').currentLocation),canonicalSiteName('Dudhichua OC'));
 assert.notEqual(canonicalSiteName(assetForSiteOnDate(asset,'Jayant OC','2026-12-07').currentLocation),canonicalSiteName('Jayant OC'));
 assert.equal(canonicalSiteName(assetForSiteOnDate(asset,'Jayant OC','2026-12-10').currentLocation),canonicalSiteName('Jayant OC'));
 assert.equal(asset.currentLocation,'Jayant OC','the Vehicle Master site is not changed');
 const only=site=>value=>canonicalSiteName(value)===canonicalSiteName(site);
 assert.ok(visibleForEntry(asset,only('Dudhichua OC'))&&visibleForEntry(asset,only('Jayant OC'))&&!visibleForEntry(asset,only('Sasti OC')));
 const windows=entryAssignmentWindows(asset,asset.transferHistory);
 assert.equal(logBookAssignment(windows,'Dudhichua OC','2026-12-07','06:00',8),null);
 assert.throws(()=>logBookAssignment(windows,'Jayant OC','2026-12-07','06:00',8),/not assigned/);
 assert.equal(logBookAssignment(windows,'Jayant OC','2026-12-09','06:00',8),null);
 // Pulse lists the machine in Jayant's fleet only: Dudhichua gets it for its dates, Jayant loses it.
 const fleet=[{door:'TPC80 - 50126',currentLocation:'Jayant OC'}];
 const inFleet=(site,date,rows)=>scanFleetForEntryDate(rows,[asset],{location:site,bookDate:date}).some(row=>/TPC80/.test(row.door)&&canonicalSiteName(row.currentLocation)===canonicalSiteName(site));
 assert.equal(inFleet('Dudhichua OC','2026-12-07',[]),true);
 assert.equal(inFleet('Jayant OC','2026-12-07',fleet),false);
 assert.equal(inFleet('Jayant OC','2026-12-10',fleet),true);
 assert.equal(inFleet('Dudhichua OC','2026-12-10',[]),false);
});

test('a temporary transfer is never read as a move of the machine',()=>{
 assert.equal(transferForAsset(loan,machine),false);
 assert.equal(unrecordedReturn(machine,[loan]),null);
 assert.deepEqual(assignmentWindows(machine,[loan]),[],'physical fleet reconciliation is unchanged');
 // With recorded transfers: Dudhichua to Jayant on 11 Nov; the loan still applies on top.
 const moved=[{equipmentMasterId:'2283',source:'Dudhichua OC',destination:'Jayant OC',transferDate:'2026-11-11',status:'Completed'},loan];
 assert.equal(at('Dudhichua OC','2026-11-05',moved).eligible,true);
 assert.equal(at('Jayant OC','2026-11-20',moved).eligible,true);
 assert.equal(at('Jayant OC','2026-12-07',moved).eligible,false);
 assert.equal(at('Dudhichua OC','2026-12-07',moved).eligible,true);
 assert.equal(at('Dudhichua OC','2026-12-12',moved).eligible,false);
 // A one-day loan closes no date at home; another machine's loan, a cancelled or a broken one changes nothing.
 const oneDay={...loan,fromDate:'2026-12-07',toDate:'2026-12-07'};
 assert.ok(at('Jayant OC','2026-12-07',[oneDay]).eligible&&at('Dudhichua OC','2026-12-07',[oneDay]).eligible&&!at('Dudhichua OC','2026-12-08',[oneDay]).eligible);
 for(const other of [{...loan,equipmentMasterId:'9'},{...loan,temporary:false,status:'Cancelled'},{...loan,toDate:'2026-12-01'},{...loan,toDate:''},{...loan,destination:'Jayant OC'}]){
  assert.equal(at('Jayant OC','2026-12-07',[other]).eligible,true);
  assert.equal(at('Dudhichua OC','2026-12-07',[other]).eligible,false);
 }
 assert.equal(entryAssignmentPeriods(machine,[]).length,1);
});

test('the request is checked: sites, dates and at most 30 days',()=>{
 const ok={source:'Jayant OC',destination:'Dudhichua OC',fromDate:'2026-12-05',toDate:'2026-12-09'};
 assert.equal(temporaryTransferIssue(ok),'');
 assert.equal(temporaryTransferDays('2026-12-05','2026-12-09'),5);
 assert.match(temporaryTransferIssue({...ok,destination:'Jayant OB'}),/already at this site/);
 assert.match(temporaryTransferIssue({...ok,toDate:'2026-12-04'}),/cannot be before/);
 assert.match(temporaryTransferIssue({...ok,toDate:'2026-02-30'}),/both dates/);
 assert.equal(temporaryTransferIssue({...ok,toDate:'2027-01-03'}),'');
 assert.match(temporaryTransferIssue({...ok,toDate:'2027-01-04'}),/at most 30 days/);
 assert.ok(temporaryTransfersOverlap({fromDate:'2026-12-05',toDate:'2026-12-09'},{fromDate:'2026-12-09',toDate:'2026-12-12'}));
 assert.ok(!temporaryTransfersOverlap({fromDate:'2026-12-05',toDate:'2026-12-09'},{fromDate:'2026-12-10',toDate:'2026-12-12'}));
});

test('only an approved temporary transfer reaches the entry checks and the batch roster',async()=>{
 const db=new PGlite();try{
  await db.exec("CREATE TABLE master_records(id bigserial primary key,master_name text,record_data jsonb,created_at timestamptz default now());INSERT INTO master_records(id,master_name,record_data) VALUES(2283,'Equipment master','{\"door\":\"TPC80 - 50126\",\"currentLocation\":\"Jayant OC\"}')");
  assert.deepEqual(await activeTemporaryTransfers(db),[],'a server without the table has none');
  assert.deepEqual(await readEntryTransfers(db),[]);
  await db.exec('CREATE TABLE mis_log_books(id bigint primary key);'+TEMPORARY_TRANSFER_SCHEMA);
  const add=(id,status,from,to)=>db.query("INSERT INTO mis_temporary_transfers(id,transfer_no,asset_id,door,source,destination,from_date,to_date,status,requested_by) VALUES($1,$2,2283,'TPC80 - 50126','Jayant OC','Dudhichua OC',$3,$4,$5,'mis')",[id,'TT-'+status,from,to,status]);
  await add('00000000-0000-4000-8000-000000000001','awaiting_otp','2026-12-05','2026-12-09');
  await add('00000000-0000-4000-8000-000000000002','cancelled','2026-12-05','2026-12-09');
  assert.deepEqual(await readEntryTransfers(db),[]);
  const roster=async(site,date)=>canonicalSiteName((await batchVehicles(db,{site,report_date:date}))[0].currentLocation)===canonicalSiteName(site);
  assert.equal(await roster('Dudhichua OC','2026-12-07'),false);
  await db.query("UPDATE mis_temporary_transfers SET status='active' WHERE status='awaiting_otp'");
  const [rule]=await readEntryTransfers(db);
  assert.deepEqual(rule,{temporary:true,status:'Temporary',transferNo:'TT-awaiting_otp',equipmentMasterId:'2283',door:'TPC80 - 50126',source:'Jayant OC',destination:'Dudhichua OC',fromDate:'2026-12-05',toDate:'2026-12-09'});
  assert.equal((await withTemporaryTransfers(db,[rule,{transferNo:'VT-1'}])).length,2,'added once');
  assert.equal(await roster('Dudhichua OC','2026-12-07'),true);
  assert.equal(await roster('Jayant OC','2026-12-07'),false);
  assert.equal(await roster('Jayant OC','2026-12-10'),true);
  assert.equal(canonicalSiteName((await batchVehicles(db,{site:'Dudhichua OC',report_date:'2026-12-07',closed_at:new Date()}))[0].currentLocation),canonicalSiteName('Jayant OC'),'a closed batch reads the master as it is');
 }finally{await db.close()}
});

test('Pulse-II logins can reach it: Masters › Temporary Transfers, and its server routes',async()=>{
 const {readFileSync}=await import('node:fs');
 const {misPageAllowed,misRequestAllowed}=await import('../shared/mis-application-access.mjs');
 const main=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');
 assert.match(main,/'Capacity master','Temporary transfers','Region master'/);
 assert.match(main,/page==='Temporary transfers'\?\{label:'Temporary Transfers',page\}/);
 assert.match(main,/renderedActive === "Temporary transfers" \? \(\s*<section className="vehicle-transfer-workflow"><TemporaryTransfers /);
 assert.match(main,/if\(name==='Temporary transfers'\)return canOpenAdminPage\('Caliber ID Re-check'\)\|\|vehicleTransferRoleAccess;/);
 // A login with its own MIS credentials: the people who enter cards open the page and reach every route of it.
 const login=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages,misMobileAccess:[]}});
 assert.equal(misPageAllowed(login(['Vehicle Log Book']),'Temporary transfers','desktop'),true);
 assert.equal(misPageAllowed(login(['Job Card Bulk Scan']),'Temporary transfers','desktop'),true);
 assert.equal(misPageAllowed(login(['Reports']),'Temporary transfers','desktop'),false);
 for(const [path,method] of [['/api/temporary-transfers','GET'],['/api/temporary-transfers','POST'],['/api/temporary-transfers/00000000-0000-4000-8000-000000000001/verify','POST'],['/api/temporary-transfers/00000000-0000-4000-8000-000000000001/to-date','POST'],['/api/temporary-transfers/00000000-0000-4000-8000-000000000001/cancel','POST']]){
  assert.equal(misRequestAllowed(login(['Vehicle Log Book']),{path,method}),true,method+' '+path);
  assert.equal(misRequestAllowed(login(['Reports']),{path,method}),false,'Reports only: '+method+' '+path);
 }
 assert.equal(misRequestAllowed(login(['Vehicle Log Book']),{path:'/api/temporary-transfersx',method:'GET'}),false);
 assert.equal(misRequestAllowed(login(['Vehicle Log Book']),{path:'/api/vehicle-transfers',method:'GET'}),false,'the Vehicle transfers page stays closed to these logins');
});

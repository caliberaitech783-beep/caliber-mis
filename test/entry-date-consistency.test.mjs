import {registerBulkCardScanning} from '../server/routes/bulk-card-scanning.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {attachTransferHistory,assetForSiteOnDate,enterableAtSiteOnDate,requireEntrySiteOnDate,entryDateEligibility} from '../shared/equipment-transfer-history.mjs';
import {entryAssignmentWindows,logBookAssignment} from '../shared/log-book-transfers.mjs';
import {scanFleetForEntryDate} from '../shared/scan-fleet-date.mjs';
import {scanFleetIssues} from '../shared/scan-fleet-assignment.mjs';
import {registerLogBooks,resolveLogBookData,LOG_BOOK_SCHEMA} from '../server/routes/log-book.mjs';
const source='Sasti OC',destination='Majri OC',previous='Gauri Pauni OC (2nd)';
const machines=[56,57,58].map(id=>({id:String(id),door:'E'+id,category:'Vehicle',currentLocation:destination}));
const history=machines.flatMap(asset=>[
 {equipmentMasterId:asset.id,source:previous,destination:source,transferDate:'2026-12-12',status:'Completed'},
 {equipmentMasterId:asset.id,source,destination,transferDate:'2026-12-12',status:'Completed',sourceApprovedAt:'2026-12-13T09:00:00+05:30',destinationAcceptedAt:'2026-12-13T09:30:00+05:30'}
]);
test('all entry-date consumers agree for all vehicles with successive transfers and later approvals',()=>{
 for(const status of ['Completed','Awaiting source approval','Awaiting destination MIS verification','Awaiting destination PM acceptance']){
  const moves=history.map(row=>({...row,status}));
  const assets=attachTransferHistory(machines,moves);
  for(const asset of assets)for(const [site,date,expected] of [[source,'2026-12-01',true],[source,'2026-12-10',true],[source,'2026-12-11',true],[source,'2026-12-12',true],[source,'2026-12-13',false],[destination,'2026-12-11',false],[destination,'2026-12-12',true],[destination,'2026-12-13',true]]){
   const draft={doorText:asset.door,location:site,bookDate:date};
   const offered=assetForSiteOnDate(asset,site,date).location===site;
   assert.equal(offered,expected,asset.door+' selector '+site+' '+date);
   assert.equal(enterableAtSiteOnDate(asset,asset.transferHistory,site,date),expected);
   assert.equal(scanFleetIssues(scanFleetForEntryDate([asset],assets,draft),draft).length===0,expected);
   if(expected){assert.doesNotThrow(()=>requireEntrySiteOnDate(asset,asset.transferHistory,site,date));assert.equal(logBookAssignment(entryAssignmentWindows(asset,asset.transferHistory),site,date,'21:00',8),null);}
   else {assert.throws(()=>requireEntrySiteOnDate(asset,asset.transferHistory,site,date),/not assigned/);assert.throws(()=>logBookAssignment(entryAssignmentWindows(asset,asset.transferHistory),site,date,'21:00',8),/not assigned/);}
  }
 }
});
test('invalid transfer records report a history issue instead of a wrong-site verdict',()=>{
 const broken=[{...history[0],transferDate:'missing'}];
 const decision=entryDateEligibility(machines[0],broken,source,'2026-12-10');
 assert.equal(decision.code,'TRANSFER_HISTORY_REQUIRED');assert.match(decision.message,/history needs checking/i);
 assert.throws(()=>requireEntrySiteOnDate(machines[0],broken,source,'2026-12-10'),error=>error.code==='TRANSFER_HISTORY_REQUIRED');
});
test('actual entry validation and BD-hours service accept E56 E57 E58 at Sasti on 10 and 11 December without writes',async t=>{
 const db=new PGlite();t.after(()=>db.close());await db.exec('CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 const records=machines.map(asset=>[Number(asset.id),'Equipment master',asset]);
 records.push([602,'Shift Master',{site:source,shiftName:'Shift A',startTime:'05:00:00',endTime:'13:00:00'}],[603,'Shift Master',{site:source,shiftName:'Shift B',startTime:'13:00:00',endTime:'21:00:00'}],[601,'Shift Master',{site:source,shiftName:'Shift C',startTime:'21:00:00',endTime:'05:00:00'}],[701,'C-Dir Employee master',{name:'Synthetic driver',empId:'EMP-701',site:source}],[801,'Work Order master',{site:source,woNo:'TEST-WO'}],[901,'Equipment master',{category:'Equipment',door:'VPC1',currentLocation:source}]);
 for(const [id,name,data] of records)await db.query('INSERT INTO master_records VALUES($1,$2,$3)',[id,name,JSON.stringify(data)]);
 await db.exec("CREATE TABLE IF NOT EXISTS data_revisions(revision_key TEXT PRIMARY KEY,revision BIGINT); INSERT INTO data_revisions VALUES('master-data',7) ON CONFLICT(revision_key) DO UPDATE SET revision=7");
 const calls=[];const query=(sql,args)=>{calls.push(sql);if(sql.includes('pg_advisory_xact_lock'))return Promise.resolve({rows:[]});return !args&&sql.includes(';')?db.exec(sql):db.query(sql,args);};
 const pool={query,connect:async()=>({query,release(){}})};
 const app=express();const auth=(q,s,n)=>{q.session={login:'synthetic',role:'super',permissions:{adminLevel:'Admin'}};n();};
 const service=registerLogBooks(app,{pool,requireSession:auth,requireAdministrator:auth,pulseMasterSync:{status:()=>({connected:true}),readTransferHistory:async()=>history,readBreakdownRequests:async()=>[]}});
 let transferReads=0;
 const scan=registerBulkCardScanning(app,{pool,requireSession:auth,requireAdministrator:auth,readHours:service.readHours,readBreakdownRows:async()=>[],readPulseFleet:async()=>machines,readTransferHistory:async()=>{transferReads++;return history;},ocr:{close(){}}});
 await scan.start();await scan.stop();
 app.use((error,req,res,next)=>res.status(error.status||500).json({error:error.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));t.after(()=>{server.closeAllConnections();server.close();});
 const assets=attachTransferHistory(records.filter(row=>row[1]==='Equipment master').map(([id,,data])=>({...data,id:String(id)})),history);
 calls.length=0;
 for(const asset of machines)for(const bookDate of ['2026-12-10','2026-12-11']){
  const input={assetId:asset.id,employeeId:'701',shiftId:'601',workOrderId:'801',location:source,bookDate,cardShift:'III',shiftHours:8,openingKmr:100,closingKmr:120,openingHmr:100,closingHmr:105,timeMode:'without',trips:[{equipmentName:'VPC1',equipmentId:'901',tripCount:1}]};
  const hours=await service.readHours({...input,entryTransfers:history,breakdownRows:[]});assert.equal(hours.breakdownHours,0);
  const data=await resolveLogBookData(pool,'vehicle',input,{assets,transfers:history});assert.equal(data.assetId,Number(asset.id));
  const params=new URLSearchParams({location:source,bookDate,doorText:asset.door});
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/scan-batches/equipment-assignment-check?'+params);
  const result=await response.json();assert.equal(response.status,200,JSON.stringify(result));assert.equal(result.eligible,true);assert.equal(result.entryValidation.eligible,true);assert.equal(result.hours.length,3);assert.ok(result.hours.every(row=>row.eligible),JSON.stringify(result));
 }
 const snapshot={assets,transfers:history,masterRevision:'7'};
 const scanInput={assetId:'56',shiftId:'601',location:source,bookDate:'2026-12-10',shiftHours:8,entryTransfers:history,breakdownRows:[]};
 calls.length=0;
 assert.equal((await service.readHours(scanInput,snapshot)).breakdownHours,0);
 assert.equal(calls.length,1,'one selected-master read without reloading the fleet');
 await assert.rejects(service.readHours({...scanInput,bookDate:'2026-12-13'},snapshot),/not assigned/);
 calls.length=0;
 await service.readHours(scanInput,{...snapshot,masterRevision:'6'});
 assert.equal(calls.length,2,'a changed master revision requires fresh identity matching');
 assert.equal(transferReads,6,'each diagnostic request reads one transfer snapshot shared with every hours check');
 await assert.rejects(service.readHours({assetId:'56',shiftId:'601',location:source,bookDate:'2026-12-13',shiftHours:8,entryTransfers:history,breakdownRows:[]}),/not assigned/);
 assert.ok(!calls.some(sql=>/^(?:INSERT|UPDATE|DELETE|ALTER|CREATE)\b/i.test(sql.trim())),calls.join('\n'));
});

import {readFileSync} from 'node:fs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {registerBulkCardScanning} from '../server/routes/bulk-card-scanning.mjs';
import {LOG_BOOK_SCHEMA} from '../server/routes/log-book.mjs';
import {attachTransferHistory} from '../shared/equipment-transfer-history.mjs';
import {scanFleetForEntryDate} from '../shared/scan-fleet-date.mjs';
import {scanFleetIssues,scanFleetSignature,scanFleetReviewNeedsRefresh} from '../shared/scan-fleet-assignment.mjs';
const door='E51- MH34BZ5365',source='Gauri Pauni OB (2nd)',destination='Sasti OC';
const move={equipmentMasterId:'51',transferNo:'VT-E51',source,destination,transferDate:'2026-12-10',status:'Completed',destinationAcceptedAt:'2026-12-11T11:20:28+05:30'};
const fleet=[{id:'pulse-700',door,category:'Vehicle',currentLocation:destination}];
const assets=attachTransferHistory([{id:'51',door,kind:'vehicle',currentLocation:destination}],[move]);
test('scan fleet applies entry dates at both sites despite later approval',()=>{
 for(const status of ['Completed','Awaiting source approval','Awaiting destination MIS verification','Awaiting destination PM acceptance']){
  const current=status==='Completed'?destination:source;
  const rows=fleet.map(row=>({...row,currentLocation:current}));
  const linked=attachTransferHistory([{...assets[0],currentLocation:current}],[{...move,status}]);
  const eligible=(location,bookDate)=>{const draft={doorText:door,location,bookDate};return scanFleetIssues(scanFleetForEntryDate(rows,linked,draft),draft).length===0;};
  for(let d=1;d<=10;d++)assert.equal(eligible(source,'2026-12-'+String(d).padStart(2,'0')),true);
  assert.equal(eligible(source,'2026-12-11'),false);
  assert.equal(eligible(destination,'2026-12-09'),false);
  assert.equal(eligible(destination,'2026-12-10'),true);
  assert.equal(eligible(destination,'2026-12-11'),true);
 }
});
test('date projection never lends a different full vehicle identifier its transfer history',()=>{
 const other={id:'52',door:'E51- OTHER',currentLocation:source,transferHistory:[{...move,equipmentMasterId:'52'}]};
 const draft={doorText:door,location:source,bookDate:'2026-12-02'};
 const projected=scanFleetForEntryDate(fleet,[other],draft);
 // A short key alone cannot override a conflicting full registration.
 assert.equal(projected[0].currentLocation,destination);
});
test('old wrong-site reviews are invalidated when calendar eligibility is introduced',()=>{
 const draft={doorText:door,location:source,bookDate:'2026-12-02'};
 const previous=JSON.parse(scanFleetSignature(draft));previous[0]=4;
 assert.equal(scanFleetReviewNeedsRefresh({draft,raw_fields:{fleetReview:{signature:JSON.stringify(previous),issues:[{door}],error:''}}},'reader'),true);
});
test('read-only live assignment check uses remote transfers without updating any production-style rows',async t=>{
 const db=new PGlite();t.after(()=>db.close());await db.exec('CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 await db.query("INSERT INTO master_records VALUES(51,'Equipment master',$1)",[JSON.stringify({door,category:'Vehicle',currentLocation:destination})]);
 const calls=[];const query=(sql,args)=>{calls.push(sql);return !args&&sql.includes(';')?db.exec(sql):db.query(sql,args);};
 const pool={query,connect:async()=>({query,release(){}})};
 const app=express();const auth=(req,res,next)=>{req.session={login:'reader'};next();};let transferReads=0;
 const service=registerBulkCardScanning(app,{pool,requireSession:auth,requireAdministrator:auth,getSiteScope:async()=>({sites:[source,destination].map(canonicalSiteName)}),readPulseFleet:async()=>fleet,readTransferHistory:async local=>{assert.deepEqual(local,[]);transferReads++;return [move];},ocr:{close(){}}});
 await service.start();await service.stop();
 app.use((e,req,res,next)=>res.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));t.after(()=>{server.closeAllConnections();server.close();});
 const check=async(location,bookDate)=>{const params=new URLSearchParams({location,bookDate,doorText:door});const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/scan-batches/equipment-assignment-check?'+params);return {status:response.status,data:await response.json()};};
 calls.length=0;
 const result=await check(source,'2026-12-02');assert.equal(result.status,200,JSON.stringify(result));assert.equal(result.data.eligible,true);assert.deepEqual(result.data.issues,[]);
 assert.equal((await check(destination,'2026-12-02')).data.eligible,false);
 const denied=await check('Unassigned mine','2026-12-02');assert.equal(denied.status,403);
 assert.equal(transferReads,2);
 assert.ok(!calls.some(sql=>/^(?:UPDATE|INSERT|DELETE|ALTER|CREATE)\b/i.test(sql.trim())),calls.join('\n'));
});

test('scan validation and save masters receive the same remote entry transfer history',async()=>{
 const code=readFileSync(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');
 const body=code.split('const readSaveEquipment=async(client=pool)=>{')[1].split(/\r?\n };/)[0];
 const read=new Function('pool','readScanMasters','readTransferHistory','equipmentAliasAttacher','attachTransferHistory','scanEquipmentMasters','return async(client=pool)=>{'+body+'}')(null,async()=>({rows:[{id:51,master_name:'Equipment master',record_data:{door,currentLocation:destination}}]}),async local=>{assert.deepEqual(local,[]);return [move];},async()=>rows=>rows,attachTransferHistory,rows=>rows.map(row=>({...row.record_data,id:String(row.id)})));
 const result=await read();assert.equal(result.assets[0].transferHistory[0].transferNo,'VT-E51');assert.equal(result.equipment[0].transferHistory[0].transferNo,'VT-E51');
});

// E51 (10 Dec) and E57 / E58 (12 Dec 2026) left Gauri Pauni for Sasti and then Majri. Their scanned
// cards of earlier dates were held at Gauri Pauni although the manual save took them: the fleet Pulse
// gives the scan gate no longer listed them, so the gate read them as not registered.
test('a vehicle the Pulse fleet no longer lists is judged by its transfer dates, as the manual save does',()=>{
 const e57='E57-MH34BZ5696',majri='Majri OC',lalpeth='Lalpeth OC';
 const row=(from,to,transferDate,more={})=>({equipmentMasterId:'57',source:from,destination:to,transferDate,status:'Completed',...more});
 const history=[row(lalpeth,majri,'2026-11-12',{destinationAcceptedAt:'2026-11-12T12:06:00.000Z'}),row(majri,source,'2026-11-12',{destinationAcceptedAt:'2026-11-14T06:11:00.000Z'}),row(source,destination,'2026-12-12'),row(destination,majri,'2026-12-12')];
 const linked=attachTransferHistory([{id:'57',door:e57,category:'Vehicle',currentLocation:majri},{id:'9',door:'E9-MH34AA0009',category:'Vehicle',currentLocation:majri}],history);
 // The fleet of the site: other vehicles only.
 const others=[{id:'pulse-1',door:'E60-MH34BZ0001',category:'Vehicle',currentLocation:source}];
 const issues=(location,bookDate,doorText='E57',rows=others)=>{const draft={doorText,location,bookDate};return scanFleetIssues(scanFleetForEntryDate(rows,linked,draft),draft);};
 for(const date of ['2026-11-12','2026-12-03','2026-12-12'])assert.deepEqual(issues(source,date),[],date);
 assert.equal(issues(source,'2026-12-13').length,1);
 assert.equal(issues(source,'2026-11-11').length,1);
 assert.deepEqual(issues(destination,'2026-12-12'),[]);
 assert.deepEqual(issues(destination,'2026-12-03'),[],'an outgoing source may enter from the 1st of its transfer month');
 // A machine with no transfer history is still unknown, wherever the stored master holds it.
 assert.equal(issues(majri,'2026-12-03','E9')[0].reason,'unknown-machine');
 // A fleet row for the same door always answers by itself: nothing is added beside it.
 const listed=[...others,{id:'pulse-57',door:e57,category:'Vehicle',currentLocation:majri}];
 assert.equal(scanFleetForEntryDate(listed,linked,{doorText:'E57',location:source,bookDate:'2026-12-03'}).length,listed.length);
 assert.deepEqual(issues(source,'2026-12-03','E57',listed),[]);
});
test('stored holds of vehicles that left the site are judged again (signature 8)',()=>{
 const draft={doorText:'E57',location:source,bookDate:'2026-12-03'};
 const previous=JSON.parse(scanFleetSignature(draft));assert.equal(previous[0],8);previous[0]=7;
 assert.equal(scanFleetReviewNeedsRefresh({draft,raw_fields:{fleetReview:{signature:JSON.stringify(previous),issues:[{door:'E57'}],error:''}}},'reader'),true);
});

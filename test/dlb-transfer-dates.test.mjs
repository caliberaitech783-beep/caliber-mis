// 17 Dec 2026, "Haan, DLB fix karo": a drill transferred on 10 Dec while the cards of 8 Dec were still being entered was
// refused at the site it left, because the Drill Log Book judged it by its site today. It now follows the one entry-date
// rule of the other books (shared/equipment-transfer-history.mjs): the source through the transfer date, the destination
// from that date.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {registerLogBooks} from '../server/routes/log-book.mjs';
import {batchVehicles} from '../server/rules/batch-vehicles.mjs';
import {siteRoster} from '../shared/batch-fleet-coverage.mjs';
import {assetForSiteOnDate} from '../shared/equipment-transfer-history.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {fixedDrillJobs,isDrillMachine} from '../shared/drill-log-book.mjs';

const FROM='Jayant OB',TO='Dudhichua East OB',MOVED='2026-12-10';
const drill={category:'Equipment',equipmentGroup:'DRILL',door:'LDM-55',equipmentName:'D75K',currentLocation:TO};
const move={transferNo:'VT-1',equipmentMasterId:'1',source:FROM,destination:TO,transferDate:MOVED,transferTime:'13:00',status:'Completed'};
// [card date, taken at the site it left, taken at the site it went to]
const DATES=[['2026-12-08',true,false],['2026-12-09',true,false],[MOVED,true,true],['2026-12-11',false,true]];

async function site(t,{equipment=drill,transfers=[move]}={}){
 const db=new PGlite();t.after(()=>db.close());await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB)');
 const shift=name=>({site:name,shiftName:'Shift A',startTime:'05:00:00',endTime:'13:00:00'});
 for(const [name,data] of [['Equipment master',equipment],['C-Dir Employee master',{name:'Operator One',empId:'CMPL100',site:FROM}],['C-Dir Employee master',{name:'Operator Two',empId:'CMPL200',site:TO}],['Shift Master',shift(FROM)],['Shift Master',shift(TO)],...transfers.map(row=>['Vehicle transfers',row])])
  await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2)',[name,JSON.stringify(data)]);
 const query=(sql,args)=>sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args),pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json());const auth=(req,res,next)=>{req.session={login:'dlb-test',role:'super',permissions:{adminLevel:'Admin'}};next();};
 registerLogBooks(app,{pool,requireSession:auth,requireAdministrator:auth});app.use((e,req,res,next)=>res.status(500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close();});
 const call=async(path,method='GET',body)=>{const r=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};};
 const options=await call('/api/log-books/options');assert.equal(options.status,200,JSON.stringify(options.data));
 // Two cards of one date and shift both open at the closing of the date before (the previous-reading rule).
 let meter=1000,closing=1000,day='';
 const save=async(location,bookDate)=>{
  const batchId=randomUUID();
  await db.query("INSERT INTO mis_vlb_batches(id,name,site,book_date,shift,sequence,created_by,request_key,stage,vlb_locked_at,lmv_locked_at) VALUES($1::uuid,('DLB '||$1::text),$2,$3,'S1',1,('dlb-'||$1::text),$4,'dlb_open',NOW(),NOW())",[batchId,location,bookDate,randomUUID()]);
  if(bookDate!==day){day=bookDate;meter=closing;}
  const source=location===FROM;
  const body={batchId,bookDate,location,assetId:'1',employeeId:source?'2':'3',shiftId:source?'4':'5',shiftPeriod:'day',compressorOpening:meter,compressorClosing:meter+8,machineOpening:meter,machineClosing:meter+8,jobRows:fixedDrillJobs(),breakdowns:[],requestKey:randomUUID()};
  const saved=await call('/api/drill-log-books','POST',body);if(saved.status===201)closing=meter+8;
  return {...saved,body};
 };
 return {db,call,save,options:options.data};
}

for(const [name,setup] of [
 ['completed',{}],
 ['still waiting for its approvals, the master at the source',{equipment:{...drill,currentLocation:FROM},transfers:[{...move,status:'Awaiting source approval'}]}],
])test('a drill whose transfer is '+name+' saves at its site on the card date',async t=>{
 const {save}=await site(t,setup);
 for(const [date,left,arrived] of DATES)for(const [location,taken] of [[FROM,left],[TO,arrived]]){
  const saved=await save(location,date);
  assert.equal(saved.status,taken?201:400,location+' '+date+' '+JSON.stringify(saved.data));
  if(!taken)assert.match(saved.data.error,/not assigned to this site on the selected entry date/);
 }
});

test('a drill with no transfer is taken at its own site only, on any date',async t=>{
 const {save}=await site(t,{transfers:[]});
 assert.equal((await save(TO,'2026-12-08')).status,201);
 assert.equal((await save(FROM,'2026-12-08')).status,400);
});

test('the saved card of a drill that has left can still be edited',async t=>{
 const {save,call}=await site(t);
 const saved=await save(FROM,'2026-12-08');
 const edited=await call('/api/drill-log-books/'+saved.data.id,'PUT',{...saved.body,revision:saved.data.revision,machineClosing:saved.body.machineClosing+1});
 assert.equal(edited.status,200,JSON.stringify(edited.data));
});

test('the DLB screen lists the drill where the save takes it',async t=>{
 const {options}=await site(t);
 const listed=(location,date)=>options.assets.map(row=>assetForSiteOnDate(row,location,date)).filter(row=>isDrillMachine(row)&&canonicalSiteName(row.site)===canonicalSiteName(location)).length===1;
 for(const [date,left,arrived] of DATES)assert.deepEqual([listed(FROM,date),listed(TO,date)],[left,arrived],date);
 const source=readFileSync(new URL('../src/drill-log-book.jsx',import.meta.url),'utf8');
 assert.match(source,/\.map\(row=>assetForSiteOnDate\(row,form\.location,form\.bookDate\)\)\.filter\(row=>isDrillMachine\(row\)&&sameSite\(row\)\)/);
 assert.match(source,/\{id:String\(saved\.assetId\),door:saved\.rigNo,name:saved\.rigName\}/,'a saved card keeps its rig in the list');
});

test('the batch asks for the drill at the site that can enter it, never at the one it had not reached',async()=>{
 const asset={...drill,id:'1'};
 for(const [date,left,arrived] of DATES)for(const [location,asked] of [[FROM,left],[TO,arrived]]){
  const assets=await batchVehicles(null,{site:location,report_date:date},[asset],[move]);
  assert.equal(siteRoster(assets,location).dlb.length,Number(asked),location+' '+date);
 }
});

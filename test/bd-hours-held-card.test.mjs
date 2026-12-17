import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA,registerLogBooks} from '../server/routes/log-book.mjs';

// Owner, 12 Dec 2026: a Gauri Pauni card for E58 read "BD hours not checked: Pulse could not provide them (This asset
// was not assigned to this site...)". Source-month history must permit the lookup; a wrong site stays refused.
test('BD hours are read for a machine the transfer history places at another site',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB)');await db.exec(LOG_BOOK_SCHEMA);
 const add=async(master,data)=>String((await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',[master,JSON.stringify(data)])).rows[0].id);
 const assetId=await add('Equipment master',{category:'Vehicle',door:'E58',site:'Sasti OC'});
 const shiftId=await add('Shift Master',{name:'Shift A',site:'Gauri Pauni OC (2nd)',startTime:'05:00',endTime:'13:00'});
 const otherShiftId=await add('Shift Master',{name:'Shift A',site:'Sasti OC',startTime:'05:00',endTime:'13:00'});
 const query=(sql,args)=>!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 const rows=[{ref:'BD1',door:'E58',site:'Gauri Pauni OC (2nd)',start:'2026-12-02 06:00',closedAt:'2026-12-02 08:00'}];
 const app=express();app.use(express.json());
 const requireSession=(req,res,next)=>{req.session={role:'super',login:'site',site:'Gauri Pauni OC (2nd)',permissions:{adminLevel:'Admin',separateMisCredentials:true}};next()};
 registerLogBooks(app,{pool,requireSession,requireAdministrator:(req,res,next)=>next(),pulseMasterSync:{status:()=>({connected:false}),readBreakdownRequests:async()=>rows}});
 const server=app.listen(0);t.after(()=>{server.closeAllConnections();server.close()});
 const hours=async body=>{const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/log-books/hours',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,data:await r.json()}};
 const body={location:'Gauri Pauni OC (2nd)',bookDate:'2026-12-02',assetId,shiftId,shiftHours:8};
 const noHistory=await hours(body);
 assert.equal(noHistory.status,400,'without assignment evidence the shared rule refuses the lookup');assert.match(noHistory.data.error,/not assigned to this site on the selected entry date/);
 await add('Vehicle transfers',{equipmentMasterId:assetId,source:'Gauri Pauni OC (2nd)',destination:'Sasti OC',transferDate:'2026-12-12',status:'Completed'});
 const moved=await hours(body);
 assert.equal(moved.status,200,JSON.stringify(moved.data));assert.equal(moved.data.breakdownHours,2);
 const wrongShift=await hours({...body,shiftId:otherShiftId});
 assert.equal(wrongShift.status,400,'a shift of another site is still refused');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {registerShiftAttendance,SHIFT_ATTENDANCE_SCHEMA} from '../server/routes/shift-attendance.mjs';

test('VLB and ELB require every zero-trip field and update the same shift record',async t=>{
 const pool=new PGlite();
 t.after(()=>pool.close());
 await pool.exec(`CREATE TABLE master_records (id BIGINT PRIMARY KEY, master_name TEXT, record_data JSONB);
  INSERT INTO master_records VALUES
   (1,'Employee master','{"name":"Driver","site":"Sasti OC"}'),
   (2,'Shift Master','{"shiftCode":"A","site":"Sasti OC"}'),
   (3,'Equipment master','{"door":"V1","group":"Vehicle","site":"Sasti OC"}'),
   (4,'Equipment master','{"door":"E1","group":"Excavator","site":"Sasti OC"}');`+SHIFT_ATTENDANCE_SCHEMA);
 let handler;
 registerShiftAttendance({post(path,...steps){if(path==='/api/shift-attendance')handler=steps.at(-1);}},
  {pool,protect:[],ensureBooks:async()=>{}});
 const save=async (overrides={})=>{
  let status=200,payload;
  await handler({
   session:{login:'supervisor'},logBookScope:{sites:['sasti ob']},
   body:{kind:'vehicle',bookDate:'2026-11-10',location:'Sasti OC',shiftId:'2',employeeId:'1',assetId:'3',reason:'Rain',remarks:'No trips due to rain',...overrides}
  },{status(value){status=value;return this;},json(value){payload=value;}},error=>{throw error;});
  return {status,payload};
 };
 for(const missing of [{location:''},{bookDate:''},{shiftId:null},{employeeId:''},{assetId:''},{reason:''},{remarks:'   '}]){
  assert.equal((await save(missing)).status,400,JSON.stringify(missing));
 }
 assert.equal((await save({location:'Jayant OC'})).status,403);
 assert.deepEqual((await save()).payload,{present:true,trips:0});
 assert.equal((await save({kind:'equipment',location:'Sasti OB',assetId:'4',reason:'Other',remarks:'Work suspended'})).status,200);
 const {rows}=await pool.query('SELECT site,shift,asset_id,kind,reason,remarks FROM mis_shift_attendance');
 assert.deepEqual(rows,[{site:'sasti ob',shift:'S1',asset_id:4,kind:'equipment',reason:'Other',remarks:'Work suspended'}]);
 for(const shiftCode of ['D','N']){
  assert.equal((await save({shiftId:null,shiftCode})).status,200);
 }
 assert.equal((await save({shiftId:null,shiftCode:'S1'})).status,400);
 assert.equal((await save({shiftCode:'D'})).status,400);
 const savedShifts=await pool.query('SELECT shift FROM mis_shift_attendance ORDER BY shift');
 assert.deepEqual(savedShifts.rows.map(row=>row.shift),['D','N','S1']);
});

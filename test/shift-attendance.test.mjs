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

// Delete of one Present — 0 trips entry (19 Dec 2026), behind the server's deletion guard as the server runs it.
test('a Present — 0 trips entry is deleted with a reason, kept with who and why, and nothing else is',async t=>{
 const {enforceContentDeletionPolicy,contentDeletionBlocked}=await import('../server/rules/content-deletion-policy.mjs');
 const pool=new PGlite();
 t.after(()=>pool.close());
 await pool.exec(SHIFT_ATTENDANCE_SCHEMA+`ALTER TABLE mis_shift_attendance ADD COLUMN master_id BIGINT;
  INSERT INTO mis_shift_attendance (book_date,site,shift,employee_id,asset_id,kind,reason,remarks,recorded_by) VALUES
   ('2026-11-10','sasti ob','S1',1,3,'vehicle','Rain','No trips due to rain','supervisor'),
   ('2026-11-10','sasti ob','S2',1,3,'vehicle','Rain','Second shift','supervisor'),
   ('2026-11-10','sasti ob','S1',5,NULL,'vehicle','VTC Training','VTC Nagpur','supervisor'),
   ('2026-11-10','sasti ob','S1',6,NULL,'hr','Marked present in HR Pulse','RHR','hr-user'),
   ('2026-11-10','jayant ob','S1',1,3,'vehicle','Rain','Other site','other');`);
 let handler;
 registerShiftAttendance({post(path,...steps){if(path==='/api/shift-attendance/delete')handler=steps.at(-1);}},{pool,protect:[],ensureBooks:async()=>{}});
 const remove=async(overrides={},scope={sites:['sasti ob']})=>{
  let status=200,payload;const req={method:'POST',path:'/api/shift-attendance/delete',session:{login:'mis1'},logBookScope:scope,
   body:{kind:'vehicle',bookDate:'2026-11-10',location:'sasti ob',shift:'S1',employeeId:'1',reason:'Entered for the wrong driver',...overrides}};
  const res={status(value){status=value;return this;},json(value){payload=value;}};
  let passed=false;enforceContentDeletionPolicy(req,res,()=>{passed=true;});
  if(passed)await handler(req,res,error=>{throw error;});
  return {status,payload,audit:req.audit};
 };
 const left=async()=>(await pool.query('SELECT site,shift,employee_id::int AS e FROM mis_shift_attendance ORDER BY site,shift,employee_id')).rows.map(r=>r.site+'|'+r.shift+'|'+r.e);
 const all=await left();
 for(const bad of [{reason:''},{reason:'abc'},{reason:'12345 67'},{employeeId:''},{shift:''},{bookDate:'10-11-2026'},{kind:'lmv'},{location:''}])assert.equal((await remove(bad)).status,400,JSON.stringify(bad));
 assert.equal((await remove({location:'Jayant OC'})).status,403,'only a site of the login');
 assert.equal((await remove({employeeId:'5'})).status,404,'a VTC Training entry is not deleted here');
 assert.equal((await remove({employeeId:'6',kind:'vehicle'})).status,404,'a Present from HR Pulse is not deleted here');
 assert.equal((await remove({kind:'equipment'})).status,404,'the entry of the other book is not this one');
 assert.equal((await remove({shift:'S3'})).status,404);
 assert.deepEqual(await left(),all,'a refused request deletes nothing');
 const done=await remove();
 assert.deepEqual(done.payload,{deleted:true});assert.equal(done.audit.action,'Delete a Present — 0 trips entry');assert.equal(done.audit.reason,'Entered for the wrong driver');
 assert.deepEqual(await left(),all.filter(line=>line!=='sasti ob|S1|1'),'only that entry left: the other shift, the other site, VTC and HR stay');
 const kept=(await pool.query('SELECT book_date::text AS d,site,shift,employee_id::int AS e,asset_id::int AS a,kind,reason,remarks,recorded_by,removed_by,removed_reason FROM mis_shift_attendance_removed')).rows;
 assert.deepEqual(kept,[{d:'2026-11-10',site:'sasti ob',shift:'S1',e:1,a:3,kind:'vehicle',reason:'Rain',remarks:'No trips due to rain',recorded_by:'supervisor',removed_by:'mis1',removed_reason:'Entered for the wrong driver'}]);
 assert.equal((await remove()).status,404,'a second press finds nothing');
 // A day frozen by attendance approval: the database refuses, nothing is deleted and nothing is kept as removed.
 await pool.exec(`CREATE FUNCTION frozen() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'This day is locked after attendance approval.' USING ERRCODE='CA423'; END $$ LANGUAGE plpgsql;
  CREATE TRIGGER frozen_day BEFORE DELETE ON mis_shift_attendance FOR EACH ROW EXECUTE FUNCTION frozen();`);
 await assert.rejects(remove({shift:'S2'}),error=>error.code==='CA423','the lock error goes to the server error handler (423)');
 assert.equal((await left()).includes('sasti ob|S2|1'),true);assert.equal((await pool.query('SELECT 1 FROM mis_shift_attendance_removed')).rows.length,1);
 // Only this exact address is open in the guard.
 assert.equal(contentDeletionBlocked('POST','/api/shift-attendance/delete'),false);
 for(const [verb,path] of [['DELETE','/api/shift-attendance'],['DELETE','/api/shift-attendance/delete'],['POST','/api/shift-attendance/delete/all'],['POST','/api/training-attendance/delete'],['POST','/api/shift-attendance/bulk-delete']])assert.equal(contentDeletionBlocked(verb,path),true,verb+' '+path);
});

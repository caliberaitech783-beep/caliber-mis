// Owner, 4 Dec 2026: "Pulse-II uses all employee master data including joining date only from HR Pulse ... there is no
// reference of old ERP API connection. HR Pulse will be the main employee master, and MIS2 will just synchronize two
// ways with HR employee master only." These tests keep it so.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
import express from 'express';
import {registerErpMasters,ERP_ONLY_MASTERS} from '../server/routes/erp-master-sync.mjs';
import {MASTER_SYNC_ROWS} from '../server/routes/master-sync.mjs';
import {registerEmployeeMaster} from '../server/routes/employee-master.mjs';
import {joiningOf,JOINED_FROM,ASSUMED_JOINING} from '../shared/joining-date.mjs';
import {buildAFormPeople} from '../shared/a-form-people.mjs';

const fixture=async()=>{
 const db=new PGlite();
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB)');
 // Schema scripts hold several statements, which PGlite runs only through exec.
 const query=(s,a)=>s.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!a&&s.includes(';')?db.exec(s):db.query(s,a);
 return {db,pool:{query,connect:async()=>({query,release(){}})}};
};
const add=(db,data,master='Employee master')=>db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',[master,JSON.stringify(data)]).then(r=>r.rows[0].id);
const get=async(db,id)=>(await db.query('SELECT master_name,record_data FROM master_records WHERE id=$1',[id])).rows[0];

test('Employee Master comes only from HR Pulse; Oracle is refused an employee list before it is read, and its timed run copies the other masters only',async()=>{
 assert.deepEqual(MASTER_SYNC_ROWS.filter(r=>r.name==='Employee master').map(r=>r.source),['HR']);
 assert.deepEqual(MASTER_SYNC_ROWS.filter(r=>r.source==='Oracle').map(r=>r.name).sort(),['Company master','Financial Year master','Work Order master']);
 const {db,pool}=await fixture();
 try{
  const kept=await add(db,{caliberId:'CMPL7',employeeId:'CMPL7',name:'SEVEN AS HR PULSE SENT',site:'Majri OC'});
  const app={get(){},post(){},use(){}};const order=[];
  const erpMasters=registerErpMasters(app,{pool,config:{user:'x'},requireSession:()=>{},requireAdministrator:()=>{},
   readSource:async()=>{order.push('masters');throw new Error('masters down')}});
  await erpMasters.initialize();
  for(const name of ['Employee master','ERP Employee master','C-Dir Employee master','Users & employees'])
   await assert.rejects(erpMasters.sync(name),error=>error.status===400&&error.message===ERP_ONLY_MASTERS,name);
  assert.deepEqual(order,[],'Oracle is not even read for an employee list');
  assert.equal(erpMasters.syncEmployees,undefined,'no employee copy from Oracle exists');
  await erpMasters.start();erpMasters.stop();
  await new Promise(r=>setTimeout(r,50));
  assert.deepEqual(order,['masters'],'the timed run copies the other ERP masters only');
  assert.equal((await get(db,kept)).record_data.name,'SEVEN AS HR PULSE SENT');
  assert.equal(Number((await db.query("SELECT count(*) n FROM master_records WHERE master_name='Employee master'")).rows[0].n),1,'no employee is added');
 }finally{await db.close();}
});

test("the joining date is HR Pulse's or 1 Nov 2026 assumed: an old ERP date on a Pulse-II line is never read",()=>{
 assert.deepEqual(Object.keys(JOINED_FROM).sort(),['assumed','earlier','hr']);
 assert.deepEqual(joiningOf({hr:'2026-11-16'}),{date:'2026-11-16',from:'hr',label:JOINED_FROM.hr});
 assert.deepEqual(joiningOf({hr:'',erp:'2026-11-20'}),{date:ASSUMED_JOINING,from:'assumed',label:JOINED_FROM.assumed},'an ERP date given anyway is ignored');
 const people=buildAFormPeople([{id:1,master_name:'Employee master',record_data:{caliberId:'CMPL21365',caliberCode:'CMLL21365',name:'A',site:'Majri OC',dateOfJoining:'2026-11-09',hrListed:true}}]);
 assert.equal(Object.hasOwn(people.byNumber.get('21365')[0],'joinedOn'),false,"Pulse-II's Date Of Joining (the old ERP's) is not carried");
});

test('no code reads employees from the old ERP / Oracle',()=>{
 const root=fileURLToPath(new URL('..',import.meta.url));
 const walk=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(path.join(dir,entry.name)):/\.(mjs|js|jsx)$/.test(entry.name)?[path.join(dir,entry.name)]:[]);
 const files=[path.join(root,'server.mjs'),...['server','shared','src'].flatMap(dir=>walk(path.join(root,dir)))];
 for(const gone of ['server/services/erp-employee-sync.mjs','shared/erp-employee-fields.mjs'])assert.equal(fs.existsSync(path.join(root,gone)),false,gone+' is removed');
 // The ERP's employee tables, the removed modules, and Pulse-II's old ERP Date Of Joining read for a joining date.
 const banned=[/\bCMPL\.EMPLOYEE\b/,/\bMA_EMPLOYEE\b/,/erp-employee-sync|erp-employee-fields/,/\berpJoinings\b|\bmasterJoinings\b|\bemployeeJoinings\b/,/\bisErpEmployee\b|\bsyncEmployees\(\)/];
 const found=files.flatMap(file=>{const source=fs.readFileSync(file,'utf8');return banned.filter(pattern=>pattern.test(source)).map(pattern=>path.relative(root,file)+' '+pattern);});
 assert.deepEqual(found,[]);
});

test('Employee Master saves edits',async()=>{
 const {db,pool}=await fixture();let server;
 try{
  const id=await add(db,{caliberId:'CMPL8',employeeId:'CMPL8',name:'EIGHT',site:'Jayant OC',employeeMasterRevision:1});
  const app=express();app.use(express.json());registerEmployeeMaster(app,{pool,requireSession:(q,s,n)=>n(),requireAdministrator:(q,s,n)=>n()});
  server=app.listen(0);const url=`http://127.0.0.1:${server.address().port}/api/employee-master/${id}`;
  const saved=(await get(db,id)).record_data;
  const ok=await fetch(url,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...saved,name:'CHANGED',status:'On leave',resignationStatus:'Pending'})});
  assert.equal(ok.status,200);
  const changed=(await get(db,id)).record_data;
  assert.equal(changed.name,'CHANGED');assert.equal(changed.status,'On leave');
 }finally{server?.close();await db.close();}
});

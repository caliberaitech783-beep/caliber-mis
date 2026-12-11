// Owner, 9 Dec 2026 (trial of the one-date OTP): the same driver was saved at Dudhichua West and Dudhichua East in
// Shift A of 1 Nov. One person, one site per date and duty shift (server/rules/driver-one-site-per-shift.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {otherSiteSameShift,otherSiteSameShiftMessage} from '../server/rules/driver-one-site-per-shift.mjs';
import {rowSecurityPool,rowSecurityContext,initializeRowSecurity} from '../server/services/row-security.mjs';

const EAST='Dudhichua East OC',WEST='Dudhichua OC';
async function db(){
 const pg=new PGlite();
 await pg.query(`CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_no TEXT,book_type TEXT,book_date DATE,data JSONB,deleted_at TIMESTAMPTZ)`);
 const client={query:(sql,params)=>pg.query(sql,params)};
 const save=async(type,data,deleted=false)=>(await pg.query('INSERT INTO mis_log_books(book_no,book_type,book_date,data,deleted_at) VALUES($1,$2,$3,$4::jsonb,$5) RETURNING id',[`${type.toUpperCase()}-${data.location}-${data.bookShiftCode}`,type,data.bookDate,JSON.stringify(data),deleted?new Date().toISOString():null])).rows[0].id;
 return {client,save};
}
const card=(location,shift,extra={})=>({location,bookDate:'2026-11-01',bookShiftCode:shift,employeeId:'501',caliberId:'CMPL5001',employeeName:'RAM',...extra});

test('the same driver at another site in the same shift is found, with a plain message',async()=>{
 const {client,save}=await db();
 await save('vehicle',card(EAST,'S1'));
 const found=await otherSiteSameShift(client,card(WEST,'S1'));
 assert.ok(found);
 assert.equal(found.site,EAST);
 const message=otherSiteSameShiftMessage(found,card(WEST,'S1'));
 assert.match(message,/RAM · CMPL5001 is already on card .* at Dudhichua East OC on 01-11-2026, Shift A\./);
 assert.match(message,/two sites in the same shift/);
});

test('allowed: another shift, the same site, a deleted card, another person, editing the card itself',async()=>{
 const {client,save}=await db();
 const id=await save('vehicle',card(EAST,'S1'));
 await save('vehicle',card(EAST,'S2',{employeeId:'777',caliberId:'CMPL7777'}),true);
 assert.equal(await otherSiteSameShift(client,card(WEST,'S2')),null,'another shift (OT, as before)');
 assert.equal(await otherSiteSameShift(client,card(EAST,'S1')),null,'same site: relief / second card, as before');
 assert.equal(await otherSiteSameShift(client,card(WEST,'S1',{employeeId:'502',caliberId:'CMPL5002'})),null,'another person');
 assert.equal(await otherSiteSameShift(client,card(WEST,'S2',{employeeId:'777',caliberId:'CMPL7777'})),null,'deleted card does not count');
 assert.equal(await otherSiteSameShift(client,card(EAST,'S1'),id),null,'the card being edited');
 assert.equal(await otherSiteSameShift(client,{...card(WEST,'S1'),bookDate:'2026-11-02'}),null,'another date');
});

test('found by Caliber ID alone, on an LMV, and as the second operator of an ELB',async()=>{
 const {client,save}=await db();
 await save('lmv',card(EAST,'S1',{employeeId:'999'}));
 assert.ok(await otherSiteSameShift(client,card(WEST,'S1')),'same Caliber ID, other master id');
 const b=await db();
 await b.save('equipment',card(EAST,'S1',{employeeId:'888',caliberId:'CMPL8888',operatorSplit:{secondOperatorId:'501',secondOperatorCaliberId:'CMPL5001'}}));
 assert.ok(await otherSiteSameShift(b.client,card(WEST,'S1')),'second operator');
});

test('a dummy ID stands for many temporary drivers and is never held',async()=>{
 const {client,save}=await db();
 const dummy={employeeId:'9001',caliberId:'CMPL99999'};
 await save('vehicle',card(EAST,'S1',dummy));
 const {isDummyEmployeeId}=await import('../shared/dummy-employee-ids.mjs');
 if(!isDummyEmployeeId('CMPL99999',{date:'2026-11-01'}))return; // the dummy list decides; covered by shareCardOperator's own tests
 assert.equal(await otherSiteSameShift(client,card(WEST,'S1',dummy)),null);
});

// Change request of 9 Dec 2026 (CALIBER PULSE 2, System Development, Point 1): CMPL19759 on a scanned West trip card
// and on a manual East card, 1 Dec 2026, Shift A.
const WEST_CARD={location:'Dudhichua OB',bookDate:'2026-12-01',bookShiftCode:'S1',cardShift:'I',shiftName:'Shift A',employeeId:'4711',caliberId:'CMPL19759',employeeName:'ROHIT KORI'};
const EAST_CARD={location:'dudhichua east ob',bookDate:'2026-12-01',bookShiftCode:'S1',shiftName:'Shift A',employeeId:'4711',caliberId:'CMPL19759',employeeName:'ROHIT KORI'};
test('the cards of the change request: a manual East card after the scanned West card is refused, both ways',async()=>{
 const {client,save}=await db();
 await save('vehicle',WEST_CARD);
 const found=await otherSiteSameShift(client,EAST_CARD);
 assert.ok(found,'East after West');
 assert.match(otherSiteSameShiftMessage(found,EAST_CARD),/ROHIT KORI · CMPL19759 is already on card .* on 01-12-2026, Shift A\./);
 const b=await db();
 await b.save('vehicle',EAST_CARD);
 assert.ok(await otherSiteSameShift(b.client,WEST_CARD),'West after East');
});

test('an LMV Day card is the Shift A batch and a Night card the Shift C batch: the same shift at another site',async()=>{
 const lmvDay={...EAST_CARD,bookShiftCode:'',shiftName:'Day',manualShift:'day'},lmvNight={...EAST_CARD,bookShiftCode:'',shiftName:'Night',manualShift:'night'};
 const {client,save}=await db();
 await save('vehicle',WEST_CARD);
 const found=await otherSiteSameShift(client,lmvDay);
 assert.ok(found,'LMV Day at East, VLB Shift A at West');
 assert.match(otherSiteSameShiftMessage(found,lmvDay),/on 01-12-2026, Shift A\. .*Day.*Shift A batch/);
 assert.equal(await otherSiteSameShift(client,lmvNight),null,'Night is not Shift A');
 assert.equal(await otherSiteSameShift(client,{...lmvDay,location:'Dudhichua OB'}),null,'the same site stays allowed (LMV beside the VLB)');
 const b=await db();
 await b.save('lmv',lmvDay);
 assert.ok(await otherSiteSameShift(b.client,WEST_CARD),'VLB Shift A at West after the LMV Day at East');
 assert.equal(await otherSiteSameShift(b.client,{...WEST_CARD,bookShiftCode:'S2',cardShift:'II',shiftName:'Shift B'}),null,'Shift B after a Day card stays allowed (OT, as before)');
 const c=await db();
 await c.save('vehicle',{...WEST_CARD,bookShiftCode:'S3',cardShift:'III',shiftName:'Shift C'});
 assert.ok(await otherSiteSameShift(c.client,lmvNight),'LMV Night at East, VLB Shift C at West');
});

test('one person whatever the prefix or the master line: CMPL19759, CMLL19759 and CMLL-019759 are one number',async()=>{
 const {client,save}=await db();
 await save('vehicle',WEST_CARD);
 assert.ok(await otherSiteSameShift(client,{...EAST_CARD,employeeId:'9120',caliberId:'CMLL19759'}),'CMLL on another master line');
 assert.ok(await otherSiteSameShift(client,{...EAST_CARD,employeeId:'9120',caliberId:'cmll-019759'}),'written with a dash and a leading zero');
 assert.equal(await otherSiteSameShift(client,{...EAST_CARD,employeeId:'9121',caliberId:'CMLL1975'}),null,'another number');
 const b=await db();
 await b.save('equipment',{...WEST_CARD,employeeId:'1',caliberId:'CMPL1',operatorSplit:{secondOperatorId:'77',secondOperatorCaliberId:'CMLL19759'}});
 assert.ok(await otherSiteSameShift(b.client,{...EAST_CARD,employeeId:'9120'}),'as the second operator, by number');
});

// Owner, 10 Dec 2026 ("it is for the 4th time"): MANJESH KUMAR · CMPL12752 saved on LMV card CAL/LMV/01-12-26/188 at
// Dudhichua East and on card CAL/LMV/01-12-26/189 at Dudhichua (West), both 1 Dec 2026, Day. The rule above was live.
// The live database keeps a site wall on the saved cards (server/services/row-security.mjs): a query made for a login
// returns the cards of that login's sites only. The rule asked "is he on a card of another site?" as the login that was
// saving, so a login of one site was always answered "no". Only an all-sites login was ever refused. The tests above run
// on a database without the wall, which is why they passed while the sites kept saving both cards.
async function walledDb(t){
 const pg=new PGlite();t.after(()=>pg.close());
 await pg.exec(`CREATE ROLE mis_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
 GRANT CREATE,USAGE ON SCHEMA public TO mis_app;GRANT CREATE ON DATABASE postgres TO mis_app;
 SET ROLE mis_app;CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,site TEXT NOT NULL,book_no TEXT,book_type TEXT,book_date DATE,data JSONB,deleted_at TIMESTAMPTZ);`);
 const native={query:(...args)=>pg.query(...args),connect:async()=>({query:(...args)=>pg.query(...args),release(){}})};
 await initializeRowSecurity(native,{enabled:true});
 const pool=rowSecurityPool(native,{enabled:true,resolveScope:async req=>req.scope});
 // One HTTP request of a login whose sites are `sites` (null: every site), as rowSecurityContext runs it on the server.
 const as=(sites,task)=>new Promise((resolve,reject)=>rowSecurityContext({securitySession:{login:'site-mis'},scope:{sites}},null,()=>Promise.resolve().then(task).then(resolve,reject)));
 const save=(sites,type,bookNo,data)=>as(sites,()=>pool.query('INSERT INTO mis_log_books(site,book_no,book_type,book_date,data) VALUES($1,$2,$3,$4,$5::jsonb)',[data.location,bookNo,type,data.bookDate,JSON.stringify(data)]));
 return {pool,as,save};
}
const MANJESH={bookDate:'2026-12-01',employeeId:'30117',caliberId:'CMPL12752',employeeName:'MANJESH KUMAR',manualShift:'day',shiftName:'Day',shiftHours:12};
const CARD_188={...MANJESH,location:'dudhichua east ob',bookShiftCode:'S1'},CARD_189={...MANJESH,location:'dudhichua ob'};
const EAST_LOGIN=['dudhichua east ob'],WEST_LOGIN=['dudhichua ob'];

test('cards 188 and 189 of 10 Dec 2026: a login of one site is refused the driver already on a card of the other site',async t=>{
 const {pool,as,save}=await walledDb(t);
 await save(EAST_LOGIN,'lmv','CAL/LMV/01-12-26/188',CARD_188);
 // The wall is really on: the West login cannot read East's card by itself.
 assert.equal((await as(WEST_LOGIN,()=>pool.query('SELECT id FROM mis_log_books'))).rows.length,0);
 // The save of card 189, as the server makes it: one connection, one transaction, the West login.
 const found=await as(WEST_LOGIN,async()=>{
  const client=await pool.connect();
  try{await client.query('BEGIN');const hit=await otherSiteSameShift(client,CARD_189);await client.query('COMMIT');return hit;}finally{client.release();}
 });
 assert.ok(found,'the West login must be told about the East card');
 assert.equal(found.bookNo,'CAL/LMV/01-12-26/188');
 assert.equal(found.site,'Dudhichua East OC');
 assert.match(otherSiteSameShiftMessage(found,CARD_189),/MANJESH KUMAR · CMPL12752 is already on card CAL\/LMV\/01-12-26\/188 at Dudhichua East OC on 01-12-2026, Day\./);
});

test('the other way round, and the wall stays up for everything else the login reads',async t=>{
 const {pool,as,save}=await walledDb(t);
 await save(WEST_LOGIN,'lmv','CAL/LMV/01-12-26/189',{...CARD_189,bookShiftCode:'S1'});
 const result=await as(EAST_LOGIN,async()=>{
  const client=await pool.connect();
  try{
   await client.query('BEGIN');
   const hit=await otherSiteSameShift(client,CARD_188);
   // After the check the same connection is the East login again: it still cannot read or write West's cards.
   const seen=(await client.query('SELECT id FROM mis_log_books')).rows.length;
   await client.query('SAVEPOINT own_site_only');
   const refused=await client.query('INSERT INTO mis_log_books(site,book_no,book_type,book_date,data) VALUES($1,$2,$3,$4,$5::jsonb)',['Dudhichua OC','X','lmv','2026-12-01','{}']).then(()=>false,error=>error.code==='42501');
   await client.query('ROLLBACK TO SAVEPOINT own_site_only');
   await client.query('COMMIT');return {hit,seen,refused};
  }finally{client.release();}
 });
 assert.ok(result.hit,'the East login must be told about the West card');
 assert.equal(result.hit.bookNo,'CAL/LMV/01-12-26/189');
 assert.equal(result.seen,0,'East still reads none of West\'s cards');
 assert.equal(result.refused,true,'East still cannot write a West card');
 // Night at the other site on the same date is another shift: allowed, as before (OT).
 assert.equal(await as(EAST_LOGIN,async()=>{const client=await pool.connect();try{return await otherSiteSameShift(client,{...CARD_188,manualShift:'night',shiftName:'Night',bookShiftCode:'S3'});}finally{client.release();}}),null);
});

test('every card save runs the rule (resolveLogBookData)',()=>{
 const source=readFileSync(new URL('../server/routes/log-book.mjs',import.meta.url),'utf8');
 assert.match(source,/otherSiteSameShift\(client,data,recordId\)/);
});

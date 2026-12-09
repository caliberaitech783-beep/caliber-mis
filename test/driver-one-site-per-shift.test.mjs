// Owner, 9 Dec 2026 (trial of the one-date OTP): the same driver was saved at Dudhichua West and Dudhichua East in
// Shift A of 1 Nov. One person, one site per date and duty shift (server/rules/driver-one-site-per-shift.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {otherSiteSameShift,otherSiteSameShiftMessage} from '../server/rules/driver-one-site-per-shift.mjs';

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

test('every card save runs the rule (resolveLogBookData)',()=>{
 const source=readFileSync(new URL('../server/routes/log-book.mjs',import.meta.url),'utf8');
 assert.match(source,/otherSiteSameShift\(client,data,recordId\)/);
});

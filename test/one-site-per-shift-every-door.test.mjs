// One person, one site per date and duty shift: EVERY door (owner, 10 Dec 2026: "do a permanent bug solution").
// The rule (server/rules/driver-one-site-per-shift.mjs) was reported done three times and still let a driver onto
// cards of two sites, because it was proved only on a database without the site wall and only on the card save.
// This file is the guard against a fifth report:
//  1. it lists every statement in the server that writes a card, so a new one cannot be added without deciding
//     whether it must run the rule;
//  2. it runs the other doors (Caliber re-check Submit and Undo) as a login of ONE site, with the site wall on;
//  3. it proves that two sites saving the same person in the same instant cannot both pass.
// Do not delete or loosen these tests to make a change pass; change the door so that it runs the rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import path from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import pg from 'pg';
import {otherSiteSameShift,assertOneSitePerShift,PERSON_BUSY} from '../server/rules/driver-one-site-per-shift.mjs';
import {applyCaliberCorrection,undoCaliberCorrection} from '../server/routes/caliber-recheck.mjs';
import {rowSecurityPool,rowSecurityContext,initializeRowSecurity} from '../server/services/row-security.mjs';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');

// Every file of the server that writes mis_log_books, how many such statements it holds, and why each is safe.
// A new statement fails the test below. Before raising a number: does the statement put a person, a date, a shift or a
// site on a saved card, or bring a deleted card back? Then it must run the rule first (assertOneSitePerShift).
const DOORS={
 'server/routes/log-book.mjs':[8,'card save and scan save run resolveLogBookData; a new drill card runs assertOneSitePerShift; the sheet join and the drill edit keep person, date, shift and site; three deletions'],
 'server/routes/caliber-recheck.mjs':[2,'Submit, Undo and the shift choice run the rule before either statement'],
 'server/routes/vlb-batch-deletions.mjs':[3,'restore runs the rule for every card it brings back; the other two delete'],
 'server/rules/vlb-batch-stages.mjs':[2,'ELB from the fleet list is resolved by resolveLogBookData (ops.resolve); the card order mark changes nothing else'],
 'server/routes/vlb-card-correction.mjs':[1,'corrects trips, machines, times and meter readings only'],
 'server/routes/elb-pulse-repair.mjs':[1,'patches breakdown hours and shift status only'],
 'server/services/scan-duplicates.mjs':[1,'fills the card number key column'],
 'server/routes/log-book-deletion-api.mjs':[1,'deletes'],
 'server/routes/scan-card-group-deletion.mjs':[1,'deletes'],
};
const WRITE=/\b(?:UPDATE|INSERT INTO|DELETE FROM)\s+(?:ONLY\s+)?mis_log_books\b/g;
function cardWriters(){
 const root=new URL('../',import.meta.url),found={};
 const scan=relative=>{const count=(read(relative).match(WRITE)||[]).length;if(count)found[relative]=count;};
 const walk=folder=>{for(const entry of readdirSync(new URL(folder+'/',root),{withFileTypes:true})){const relative=folder+'/'+entry.name;if(entry.isDirectory())walk(relative);else if(/\.(mjs|js)$/.test(entry.name))scan(relative);}};
 walk('server');walk('shared');scan('server.mjs');
 return found;
}

test('every statement that writes a card is known, so a new door cannot skip the one-site rule',()=>{
 assert.deepEqual(cardWriters(),Object.fromEntries(Object.entries(DOORS).map(([file,[count]])=>[file,count])),
  'A statement that writes mis_log_books was added or removed. If it puts a person, a date, a shift or a site on a saved card, or brings a deleted card back, run assertOneSitePerShift before it; then record it in DOORS with the reason.');
});

test('each door that changes who, when or where runs the rule, and the rule reads past the site wall',()=>{
 const rule=read('server/rules/driver-one-site-per-shift.mjs');
 // Either form of the question (all cards of the date, or the cards mis_log_book_people names) is read as the server.
 assert.match(rule,/const sql=await peopleKeysReady\(client\)\?OTHER_CARDS_KEYED_SQL:OTHER_CARDS_SQL;\s*const \{rows\}=await withoutRowSecurityRequest\(\(\)=>activeBookReader\(client\)\.query\(sql,/,'the other site\'s cards are read as the server, never as the login');
 assert.match(rule,/await holdPeople\(client,data,batchShift\(duty\.code\)\);\s*const sql=await peopleKeysReady\(client\)[^\n]*\n\s*const \{rows\}=await withoutRowSecurityRequest/,'the person is held before the cards are read');
 const book=read('server/routes/log-book.mjs');
 assert.match(book,/const elsewhere=await otherSiteSameShift\(client,data,recordId\);if\(elsewhere\)fail\(/,'card save and scan save (resolveLogBookData)');
 const drill=book.indexOf("await assertOneSitePerShift(client,{...data,bookShiftCode:batch.shift});"),drillInsert=book.indexOf("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by) VALUES($1,'dlb'");
 assert.ok(drill>0&&drillInsert>drill,'a new drill card asks before it is inserted');
 const recheck=read('server/routes/caliber-recheck.mjs');
 const submit=recheck.indexOf('otherSiteSameShift(client,cardForSiteRule(card,next),card.id)'),submitWrite=recheck.indexOf('query(UPDATE_CARD_SQL,[card.id,JSON.stringify(patch)])');
 assert.ok(submit>0&&submitWrite>submit,'re-check Submit asks before it writes');
 const undo=recheck.indexOf('elsewhere=await otherSiteSameShift(client,back,card.id)'),undoWrite=recheck.indexOf('query(UNDO_CARD_SQL');
 assert.ok(undo>0&&undoWrite>undo,'re-check Undo asks before it writes');
 const shift=recheck.indexOf('await assertOneSitePerShift(client,cardForSiteRule(card,{...(live.data||{}),...patch}),card.id);'),shiftWrite=recheck.lastIndexOf('query(UPDATE_CARD_SQL,[card.id,JSON.stringify(patch)])');
 assert.ok(shift>0&&shiftWrite>shift&&shiftWrite!==submitWrite,'the re-check shift choice asks before it writes');
 const restore=read('server/routes/vlb-batch-deletions.mjs');
 const ask=restore.indexOf('const elsewhere=await otherSiteSameShift(c,current.data,r.id);if(elsewhere)fail('),back=restore.indexOf('UPDATE mis_log_books SET deleted_at=NULL');
 assert.ok(ask>0&&back>ask,'a restored batch asks for every card before it brings the card back');
});

// The live arrangement: the restricted database role, the site wall on mis_log_books, one HTTP request per login.
async function walledDb(t){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE ROLE mis_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
 GRANT CREATE,USAGE ON SCHEMA public TO mis_app;GRANT CREATE ON DATABASE postgres TO mis_app;
 SET ROLE mis_app;
 CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,site TEXT NOT NULL,book_no TEXT,book_type TEXT,book_date DATE,data JSONB,revision INTEGER NOT NULL DEFAULT 1,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ,deleted_at TIMESTAMPTZ);
 CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);
 CREATE TABLE mis_caliber_corrections(id BIGSERIAL PRIMARY KEY,logbook_id BIGINT,status TEXT,new_employee_id TEXT);`);
 const native={query:(...args)=>db.query(...args),connect:async()=>({query:(...args)=>db.query(...args),release(){}})};
 await initializeRowSecurity(native,{enabled:true});
 const pool=rowSecurityPool(native,{enabled:true,resolveScope:async req=>req.scope});
 const as=(sites,task)=>new Promise((resolve,reject)=>rowSecurityContext({securitySession:{login:'site-mis'},scope:{sites}},null,()=>Promise.resolve().then(task).then(resolve,reject)));
 const save=async(sites,type,bookNo,data)=>(await as(sites,()=>pool.query('INSERT INTO mis_log_books(site,book_no,book_type,book_date,data) VALUES($1,$2,$3,$4,$5::jsonb) RETURNING id',[data.location,bookNo,type,data.bookDate,JSON.stringify(data)]))).rows[0].id;
 // One save as the server makes it: one connection, one transaction, the login's wall.
 const inSave=(sites,task)=>as(sites,async()=>{const client=await pool.connect();try{await client.query('BEGIN');const result=await task(client);await client.query('ROLLBACK');return result;}finally{client.release();}});
 return {db,pool,as,save,inSave};
}
const EAST=['dudhichua east ob'],WEST=['dudhichua ob'];
const DAY={bookDate:'2026-12-01',manualShift:'day',shiftName:'Day',shiftHours:12,bookShiftCode:'S1'};
const manjesh=id=>({employeeId:String(id),caliberId:'CMPL12752',employeeName:'MANJESH KUMAR'});
const OTHER_DRIVER={employeeId:'900',caliberId:'CMPL99999',employeeName:'ANOTHER DRIVER'};
const ALREADY=/MANJESH KUMAR · CMPL12752 is already on card CAL\/LMV\/01-12-26\/188 at Dudhichua East OC on 01-12-2026, Day\./;
async function withManjeshAtEast(t){
 const world=await walledDb(t);
 const id=(await world.db.query("INSERT INTO master_records(master_name,record_data) VALUES('Employee master',$1) RETURNING id",[JSON.stringify({name:'MANJESH KUMAR',employeeId:'CMPL12752',caliberId:'CMPL12752',site:'Dudhichua OC',designation:'DIESEL BOWSER DRIVER'})])).rows[0].id;
 await world.save(EAST,'lmv','CAL/LMV/01-12-26/188',{...DAY,...manjesh(id),location:'dudhichua east ob'});
 return {...world,id};
}

test('the shared refusal (assertOneSitePerShift) stops a West login with 409 and leaves a free person alone',async t=>{
 const {inSave,id}=await withManjeshAtEast(t);
 await assert.rejects(inSave(WEST,client=>assertOneSitePerShift(client,{...DAY,...manjesh(id),location:'dudhichua ob'})),error=>error.status===409&&ALREADY.test(error.message));
 await inSave(WEST,client=>assertOneSitePerShift(client,{...DAY,...OTHER_DRIVER,location:'dudhichua ob'}));
});

test('Caliber re-check Submit by a West login: the driver it puts on the card is already on an East card',async t=>{
 const {save,inSave,id}=await withManjeshAtEast(t);
 const card=await save(WEST,'lmv','CAL/LMV/01-12-26/300',{...DAY,...OTHER_DRIVER,location:'dudhichua ob'});
 const result=await inSave(WEST,client=>applyCaliberCorrection(client,{id:1,logbook_id:card,old_employee_id:'900',new_employee_id:String(id),reason:'wrong ID on the card',picked_by:'vinaykumar'},{by:'vinaykumar'}));
 assert.match(result.refused||'',ALREADY,JSON.stringify(result));
 // The West card still holds the driver it had.
 assert.equal((await inSave(WEST,client=>client.query('SELECT data FROM mis_log_books WHERE id=$1',[card]))).rows[0].data.employeeId,'900');
});

test('Caliber re-check Undo by a West login: the driver who would go back on the card is meanwhile on an East card',async t=>{
 const {db,save,inSave,id}=await withManjeshAtEast(t);
 const correction=(await db.query("INSERT INTO mis_caliber_corrections(status,new_employee_id) VALUES('applied','900') RETURNING id")).rows[0].id;
 const card=await save(WEST,'lmv','CAL/LMV/01-12-26/301',{...DAY,...OTHER_DRIVER,location:'dudhichua ob',caliberCorrection:{correctionId:String(correction),fromEmployeeId:String(id),fromCaliberId:'CMPL12752',fromName:'MANJESH KUMAR'}});
 const result=await inSave(WEST,client=>undoCaliberCorrection(client,{id:correction,logbook_id:card,new_employee_id:'900'},{by:'vinaykumar'}));
 assert.match(result.refused||'',ALREADY,JSON.stringify(result));
});

// The hold of a person, on a client that only records what it is asked.
const recorder=held=>{const asked=[];return {asked,query:async(sql,args)=>{if(/pg_try_advisory_xact_lock/.test(sql)){asked.push(args[0]);return {rows:[{held}]};}if(/to_regclass/.test(sql))return {rows:[{name:'mis_log_books',present:'mis_log_books',columns:['id']}]};return {rows:[]};}};};
test('a person is held for the date and the batch shift: Day at one site and Shift A at another ask for the same hold',async()=>{
 const lmv=recorder(true),vlb=recorder(true);
 await otherSiteSameShift(lmv,{...DAY,...manjesh(7),location:'dudhichua east ob'});
 await otherSiteSameShift(vlb,{bookDate:'2026-12-01',bookShiftCode:'S1',shiftName:'Shift A',employeeId:'55',caliberId:'CMLL12752',location:'dudhichua ob'});
 assert.deepEqual(lmv.asked,['one-site-per-shift|12752|2026-12-01|S1']);
 assert.deepEqual(vlb.asked,lmv.asked,'CMPL12752 on a Day card and CMLL12752 on a Shift A card are one person in one shift');
 // A shared dummy ID stands on many cards at once and is never held.
 const dummy=recorder(true);
 await otherSiteSameShift(dummy,{...DAY,employeeId:'3',caliberId:'CMLL12893',location:'dudhichua ob'});
 assert.deepEqual(dummy.asked,[]);
});
test('a person who stays held by another save is not let through: the user is told to save again',async()=>{
 const busy=recorder(false);
 await assert.rejects(otherSiteSameShift(busy,{...DAY,...manjesh(7),location:'dudhichua ob'}),error=>error.status===409&&error.message===PERSON_BUSY);
 assert.equal(busy.asked.length,25,'it asks again for about three seconds before it gives up');
});

// Two real connections of a real PostgreSQL: the same instant, as two sites would save.
const connectionString=process.env.DELETION_TEST_DATABASE_URL;
async function twoSites(t){
 const schema='one_site_race_'+process.pid+'_'+Date.now();
 const east=new pg.Client({connectionString}),west=new pg.Client({connectionString});
 await east.connect();await west.connect();
 t.after(async()=>{for(const client of [east,west])await client.query('ROLLBACK').catch(()=>{});await east.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE').catch(()=>{});await east.end();await west.end();});
 await east.query('CREATE SCHEMA '+schema);
 for(const client of [east,west])await client.query('SET search_path='+schema);
 await east.query('CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,site TEXT NOT NULL,book_no TEXT,book_type TEXT,book_date DATE,data JSONB,deleted_at TIMESTAMPTZ)');
 const insert=(client,bookNo,data)=>client.query('INSERT INTO mis_log_books(site,book_no,book_type,book_date,data) VALUES($1,$2,$3,$4,$5::jsonb)',[data.location,bookNo,'lmv',data.bookDate,JSON.stringify(data)]);
 return {east,west,insert};
}
const CARD_188={...DAY,...manjesh(7),location:'dudhichua east ob'},CARD_189={...DAY,...manjesh(7),location:'dudhichua ob'};
test('two sites save the same driver in the same instant: the second waits for the first and is then refused',{skip:!connectionString},async t=>{
 const {east,west,insert}=await twoSites(t);
 await east.query('BEGIN');
 assert.equal(await otherSiteSameShift(east,CARD_188),null);
 await insert(east,'CAL/LMV/01-12-26/188',CARD_188);
 // West asks while East has checked and inserted but not yet committed. Without the hold it would read "no card".
 await west.query('BEGIN');
 const asked=otherSiteSameShift(west,CARD_189);
 await new Promise(resolve=>setTimeout(resolve,400));
 await east.query('COMMIT');
 const found=await asked;
 await west.query('ROLLBACK');
 assert.equal(found?.bookNo,'CAL/LMV/01-12-26/188','West is told about the card East saved a moment before');
});
test('two sites in the same instant, and the first save hangs: the second is told to save again, never let through',{skip:!connectionString},async t=>{
 const {east,west,insert}=await twoSites(t);
 await east.query('BEGIN');
 assert.equal(await otherSiteSameShift(east,CARD_188),null);
 await insert(east,'CAL/LMV/01-12-26/188',CARD_188);
 await west.query('BEGIN');
 await assert.rejects(otherSiteSameShift(west,CARD_189),error=>error.status===409&&error.message===PERSON_BUSY);
 await west.query('ROLLBACK');await east.query('ROLLBACK');
});

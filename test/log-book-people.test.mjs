// The card save checks find a person's or a vehicle's cards through mis_log_book_people once it is ready
// (server/services/log-book-people.mjs). A key too few would let a driver onto two sites in one shift or two jobs at
// once, so every way a card is written must leave its keys exact, and both forms of each question must give the same
// rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {ensureLogBookPeople,logBookPeopleState,peopleKeysReady,resetPeopleKeysReady,PEOPLE_READY_SQL} from '../server/services/log-book-people.mjs';
import {OTHER_CARDS_SQL,OTHER_CARDS_KEYED_SQL,otherSiteSameShift} from '../server/rules/driver-one-site-per-shift.mjs';
import {OVERLAP_CANDIDATES_SQL,OVERLAP_CANDIDATES_KEYED_SQL,OVERLAP_KEYS_ONE,OVERLAP_KEYS_MANY,assertNoCrossCardOverlap} from '../server/rules/cross-card-overlap.mjs';
import {GROUPED_READS_READY} from '../server/rules/scan-validation-cache.mjs';

const quiet={log:()=>{}};
async function db(){
 const pg=new PGlite();
 await pg.query(`CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_no TEXT,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,deleted_at TIMESTAMPTZ)`);
 const client={query:(sql,params)=>pg.query(sql,params)};
 const save=async(type,date,asset,data,deleted=false)=>(await pg.query('INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,deleted_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7) RETURNING id',
  [`${type}-${date}-${asset}`,type,date,data.location||'',asset,JSON.stringify({bookDate:date,...data}),deleted?new Date().toISOString():null])).rows[0].id;
 return {pg,client,save};
}
const keysNow=async pg=>(await pg.query('SELECT logbook_id::text AS id,array_agg(key ORDER BY key) AS keys FROM mis_log_book_people GROUP BY 1 ORDER BY 1')).rows.map(row=>[row.id,row.keys]);
const keysWanted=async pg=>(await pg.query(`SELECT id::text AS id,mis_log_book_people_keys(data,asset_id) AS keys FROM mis_log_books WHERE deleted_at IS NULL AND cardinality(mis_log_book_people_keys(data,asset_id))>0 ORDER BY 1`)).rows.map(row=>[row.id,row.keys]);
const ids=result=>result.rows.map(row=>String(row.id));

test('the build fills every live card saved before it, and only then is it ready',async()=>{
 resetPeopleKeysReady();
 const {pg,client,save}=await db();
 await save('vehicle','2026-12-01',11,{employeeId:'501',caliberId:'cmpl0501'});
 await save('equipment','2026-12-01',12,{employeeId:'601',caliberId:'CMLL601',operatorSplit:{secondOperatorId:'602',secondOperatorCaliberId:'CMPL 602'}});
 await save('vehicle','2026-12-01',13,{employeeId:'',caliberId:''});
 await save('vehicle','2026-12-02',14,{employeeId:'777',caliberId:'CMPL777'},true);
 assert.equal((await client.query(PEOPLE_READY_SQL)).rows[0].ready,false,'nothing built yet: the checks read every card as before');
 assert.equal(await ensureLogBookPeople(client,{...quiet,fillRows:1,fillPauseMs:0}),true);
 assert.equal(logBookPeopleState().state,'valid');
 assert.deepEqual(await keysNow(pg),await keysWanted(pg));
 const first=(await keysNow(pg))[0][1];
 assert.deepEqual(first,['a:11','c:CMPL0501','e:501','n:501'],'raw id, upper code, employee number and vehicle');
 assert.deepEqual((await keysNow(pg))[1][1],['a:12','c:CMLL601','c:CMPL 602','e:601','e:602','n:601','n:602'],'and the ELB second operator');
 assert.equal((await pg.query("SELECT count(*)::int AS n FROM mis_log_book_people WHERE key IN ('e:','c:','n:') OR logbook_id=4")).rows[0].n,0,'no empty key, no deleted card');
 assert.equal(await peopleKeysReady(client),true);
 assert.equal(await ensureLogBookPeople(client,quiet),false,'a second start changes nothing');
 resetPeopleKeysReady();
});

test('every write keeps the keys exact: new card, new driver, other field, new date, deleted, back, removed, emptied',async()=>{
 resetPeopleKeysReady();
 const {pg,client,save}=await db();
 await ensureLogBookPeople(client,{...quiet,fillPauseMs:0});
 const a=await save('vehicle','2026-12-01',21,{employeeId:'501',caliberId:'CMPL501'});
 const b=await save('lmv','2026-12-01',22,{employeeId:'502',caliberId:'CMPL502'});
 const check=async what=>assert.deepEqual(await keysNow(pg),await keysWanted(pg),what);
 await check('inserted');
 await pg.query(`UPDATE mis_log_books SET data=jsonb_set(data,'{employeeId}','"503"') WHERE id=$1`,[a]);await check('driver changed');
 await pg.query(`UPDATE mis_log_books SET data=jsonb_set(data,'{caliberId}','"CMLL00503"') WHERE id=$1`,[a]);await check('code changed');
 await pg.query(`UPDATE mis_log_books SET data=jsonb_set(data,'{trips}','[]') WHERE id=$1`,[a]);await check('an autosave of the trips only');
 await pg.query(`UPDATE mis_log_books SET book_date='2026-12-03',asset_id=31 WHERE id=$1`,[a]);await check('date and vehicle changed');
 assert.equal((await pg.query('SELECT DISTINCT book_date::text AS d FROM mis_log_book_people WHERE logbook_id=$1',[a])).rows[0].d,'2026-12-03');
 await pg.query(`UPDATE mis_log_books SET data=jsonb_set(data,'{operatorSplit}','{"secondOperatorId":"900","secondOperatorCaliberId":"CMPL900"}') WHERE id=$1`,[b]);await check('second operator added');
 await pg.query('UPDATE mis_log_books SET deleted_at=now() WHERE id=$1',[b]);await check('deleted');
 assert.equal((await pg.query('SELECT count(*)::int AS n FROM mis_log_book_people WHERE logbook_id=$1',[b])).rows[0].n,0);
 await pg.query('UPDATE mis_log_books SET deleted_at=NULL WHERE id=$1',[b]);await check('brought back');
 await pg.query('DELETE FROM mis_log_books WHERE id=$1',[b]);await check('removed for good');
 await pg.query(`INSERT INTO mis_log_books(book_no,book_type,book_date,asset_id,data) VALUES('X','vehicle','2026-12-04',40,'{"employeeId":"1","caliberId":"CMPL1"}') ON CONFLICT (id) DO NOTHING`);await check('another insert');
 await pg.query('TRUNCATE mis_log_books');
 assert.equal((await pg.query('SELECT count(*)::int AS n FROM mis_log_book_people')).rows[0].n,0,'emptied with the table');
 resetPeopleKeysReady();
});

// A mix of cards: prefixes and leading zeros, spaces and dashes in codes, second operators, the same person on two
// master lines, several dates, vehicles shared, deleted cards.
async function mixed(){
 const base=await db();
 await ensureLogBookPeople(base.client,{...quiet,fillPauseMs:0});
 const people=[['501','CMPL501'],['501','CMLL0501'],['888','cmpl-501'],['502','CMPL502'],['503',''],['','CMPL504'],['505','CMPL 505'],['506','TF/26-27/014']];
 let n=0;
 for(const date of ['2026-11-30','2026-12-01','2026-12-02','2026-12-03'])for(const [i,[id,code]] of people.entries()){
  const type=['vehicle','equipment','lmv','dlb'][(n++)%4],second=i%3===0?{operatorSplit:{secondOperatorId:people[(i+1)%people.length][0],secondOperatorCaliberId:people[(i+1)%people.length][1]}}:{};
  await base.save(type,date,100+(i%3),{employeeId:id,caliberId:code,...second},i===4&&date==='2026-12-02');
 }
 return base;
}

test('the one-site-per-shift question gives the same cards both ways',async()=>{
 resetPeopleKeysReady();
 const {client}=await mixed();
 let found=0;
 const asks=[[['501'],['CMPL501'],['501']],[['888'],['CMPL-501'],['501']],[['503'],[],[]],[[],['CMPL504'],['504']],[['506'],['TF/26-27/014'],['TF2627014']],[['505','502'],['CMPL 505','CMPL502'],['505','502']],[['999'],['CMPL999'],['999']]];
 for(const date of ['2026-12-01','2026-12-02','2026-12-05'])for(const [who,codes,numbers] of asks)for(const except of [null,'3']){
  const args=[date,except,who,codes,numbers];
  const plain=ids(await client.query(OTHER_CARDS_SQL,args));if(plain.length)found++;
  assert.deepEqual(ids(await client.query(OTHER_CARDS_KEYED_SQL,args)),plain,JSON.stringify(args));
 }
 assert.ok(found>=20,`only ${found} of 42 questions found cards`);
 resetPeopleKeysReady();
});

test('the overlap question gives the same cards both ways, for one card and for a scan entry',async()=>{
 resetPeopleKeysReady();
 const {client}=await mixed();
 let found=0;
 for(const date of ['2026-12-01','2026-12-02','2026-12-03'])for(const [asset,person] of [['100','501'],['101',''],['','502'],['','888'],['102','999'],['0102','506']])for(const except of [null,'5']){
  const args=[date,asset,person,except];
  const plain=ids(await client.query(OVERLAP_CANDIDATES_SQL,args));if(plain.length)found++;
  assert.deepEqual(ids(await client.query(OVERLAP_CANDIDATES_KEYED_SQL,args)),plain,JSON.stringify(args));
 }
 assert.ok(found>=25,`only ${found} of 36 questions found cards`);
 // The scan entry asks once for all its vehicles and people (server/rules/scan-validation-cache.mjs).
 const ONE="AND (asset_id=NULLIF($2,'')::bigint OR ($3::text<>'' AND data->>'employeeId'=$3))",MANY="AND (asset_id=ANY($2::bigint[]) OR data->>'employeeId'=ANY($3::text[]))";
 assert.ok(GROUPED_READS_READY);
 const plainMany=OVERLAP_CANDIDATES_SQL.replace(ONE,MANY),keyedMany=OVERLAP_CANDIDATES_KEYED_SQL.replace(ONE,MANY).replace(OVERLAP_KEYS_ONE,OVERLAP_KEYS_MANY);
 assert.notEqual(keyedMany,OVERLAP_CANDIDATES_KEYED_SQL);
 for(const [assets,persons] of [[['100','101'],['502','888']],[[],['501']],[['102'],[]]]){
  const args=['2026-12-02',assets,persons,null];
  const plain=ids(await client.query(plainMany,args));assert.ok(plain.length,JSON.stringify(args));
  assert.deepEqual(ids(await client.query(keyedMany,args)),plain,JSON.stringify(args));
 }
 resetPeopleKeysReady();
});

test('the rules find the same clash once the keys are ready',async()=>{
 const {client,save}=await db();
 await ensureLogBookPeople(client,{...quiet,fillPauseMs:0});
 await save('vehicle','2026-11-01',1,{location:'Dudhichua East OC',bookShiftCode:'S1',employeeId:'501',caliberId:'CMPL5001',employeeName:'RAM'});
 const west={location:'Dudhichua OC',bookDate:'2026-11-01',bookShiftCode:'S1',employeeId:'999',caliberId:'CMLL05001',employeeName:'RAM'};
 resetPeopleKeysReady(false);
 const before=await otherSiteSameShift(client,west);
 resetPeopleKeysReady(true);
 const after=await otherSiteSameShift(client,west);
 assert.ok(after);
 assert.deepEqual(after,before);
 const trip=(a,b)=>({loadingTime:a,unloadingTime:b});
 const vlb=extra=>({bookDate:'2026-12-02',bookShiftCode:'S1',shiftName:'Shift A',assetId:'118',employeeId:'501',caliberId:'CMPL501',trips:[trip('06:00','06:20')],...extra});
 await save('vehicle','2026-12-02',999,vlb({assetId:'999',trips:[trip('06:05','06:15')]}));
 const lock=async()=>{};
 resetPeopleKeysReady(true);
 await assert.rejects(assertNoCrossCardOverlap(client,'vehicle',vlb(),{lock}),/same driver/);
 await assert.doesNotReject(assertNoCrossCardOverlap(client,'vehicle',vlb({employeeId:'777',caliberId:'CMPL777'}),{lock}));
 resetPeopleKeysReady();
});

test('a database restore brings the keys back before the cards, so the trigger adds none twice',async()=>{
 // restoreDatabase inserts tables in the backup's order; the trigger's ON CONFLICT DO NOTHING then skips the keys the
 // backup already restored. Cards first would make the restored keys collide with the trigger's.
 const {orderTablesByDependency}=await import('../server/services/database-backup.mjs');
 const order=orderTablesByDependency(['mis_log_books','mis_vlb_batches','mis_log_book_people'],[{child:'mis_log_books',parent:'mis_vlb_batches'}]);
 assert.ok(order.indexOf('mis_log_book_people')<order.indexOf('mis_log_books'),order.join(','));
 assert.ok(orderTablesByDependency(['mis_log_books','mis_log_book_people']).indexOf('mis_log_book_people')===0);
});

test('combined driver hours use exact comparisons with and without people keys',async t=>{
 const {assertCombinedShiftMeters}=await import('../server/rules/log-book-shift-hmr.mjs');
 const {pg,client,save}=await db();t.after(async()=>{resetPeopleKeysReady();await pg.close()});
 const date='2026-12-19',data={location:'Sasti OC',bookDate:date,bookShiftCode:'S1',shiftHours:8,openingHmr:0,closingHmr:6};
 await save('vehicle',date,10,{...data,employeeId:301,caliberId:' cmpl-00492 '});
 await save('vehicle',date,11,{...data,employeeId:302,caliberId:'000'});
 async function check(ready){
  resetPeopleKeysReady(ready);
  for(const [id,code,conflict] of [['301','',true],['99','CMPL-00492',true],['99','CMLL492',false],['98','000',true],['99','CMPL231',false]]){
   const queries=[];
   const result=await assertCombinedShiftMeters({query:(sql,args)=>{queries.push(sql);return client.query(sql,args)}},'vehicle',{...data,employeeId:id,caliberId:code,assetId:12}).then(()=>null,e=>{if(!e.details)throw e;return e.details.code});
   assert.equal(result,conflict?'driver_shift_hmr_limit':null);
   assert.equal(queries.some(q=>q.includes('FROM mis_log_book_people p')),ready&&code!=='000');
  }
 }
 await check(false);await ensureLogBookPeople(client,{log:quiet});await check(true);
});

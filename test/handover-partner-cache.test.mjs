import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {VLB_TRIP_HANDOVER_SCHEMA} from '../server/rules/vlb-trip-handover-schema.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {withVlbTripHandovers,createPartnerCache,partnerData,PARTNER_CARD_FIELDS,PARTNER_TRIP_FIELDS,linkVlbTripHandovers} from '../shared/vlb-trip-handover.mjs';

// 15 Dec 2026: the batch page's handover read keeps the partner cards between reads (createPartnerCache). Every answer must
// be the answer of the uncached read of the same moment: after cards are added, changed (also twice in one transaction),
// deleted, moved to another site, when the cache is too small to hold them, and for every site limit.
const loading=(time)=>({equipmentName:'E1',loadingTime:time,unloadingTime:'',tripCount:1,hmr:5,remarks:'x'});
const unloading=(time)=>({equipmentName:'E2',loadingTime:'',unloadingTime:time,tripCount:1,kmr:7});
let next=1;
const card=(date,door,location,trips,patch={})=>{const id=next++;return {id,book_no:'VLB/'+id,data:{location,door,bookDate:date,employeeId:'CMPL'+id,employeeName:'Driver '+id,shiftId:'1',masterShiftStart:'05:00:00',timeMode:'with',trips,pulseCopy:{rows:[1,2,3]},history:[{by:'a'}],...patch}};};

async function database(t){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE mis_log_books(id BIGINT PRIMARY KEY,book_no TEXT,book_type TEXT,site TEXT,book_date DATE,data JSONB,deleted_at TIMESTAMPTZ)');
 await db.exec(VLB_TRIP_HANDOVER_SCHEMA);
 const put=async row=>db.query("INSERT INTO mis_log_books VALUES($1,$2,'vehicle',$3,$4,$5,NULL)",[row.id,row.book_no,row.data.location,row.data.bookDate,JSON.stringify(row.data)]);
 return {db,put};
}
const doors=['V189','V-190','Volvo 0191','D7'];
function history(){
 const rows=[];
 for(let day=1;day<=12;day++)for(const [i,door] of doors.entries()){
  const date='2026-12-'+String(day).padStart(2,'0');
  const location=['Sasti OC','Sasti II','sasti  ob','Jayant OC'][(day+i)%4];
  const patch=day===3?{employeeName:undefined}:day===5?{employeeId:null}:day===7?{masterShiftStart:null}:{};
  const first=day%4?unloading('05:'+String(10+i).padStart(2,'0')):{...unloading('05:20'),loadingTime:'05:00',timeEstimates:{loadingTime:{value:'05:00',anchorField:'unloadingTime',anchorValue:'05:20'}}};
  const row=card(date,door,location,[first,{...loading('06:00'),unloadingTime:'06:30'},loading('12:'+String(10+day).padStart(2,'0'))],patch);
  if(patch.employeeName===undefined&&day===3)delete row.data.employeeName;
  rows.push(row);
 }
 return rows;
}
const batchOf=(rows,date)=>rows.filter(r=>r.data.bookDate===date);
async function both(db,records,scope,cache){
 const client={query:(sql,args)=>db.query(sql,args)};
 const want=await withVlbTripHandovers(client,records,scope,{cache:null});
 const got=await withVlbTripHandovers(client,records,scope,{cache});
 assert.deepEqual(got,want);
 return want;
}
const fresh=async(db,ids)=>(await db.query('SELECT id::text AS id,book_no,data FROM mis_log_books WHERE id=ANY($1::bigint[]) ORDER BY id',[ids])).rows;

test('the cached partner read gives the uncached answer as cards are added, changed, deleted and moved',async t=>{
 const {db,put}=await database(t);
 const rows=history();for(const row of rows)await put(row);
 const cache=createPartnerCache();
 const ids=batchOf(rows,'2026-12-12').map(r=>r.id);
 let records=await fresh(db,ids);
 const first=await both(db,records,null,cache);
 assert.ok(first.some(r=>r.data.trips.some(row=>row.handoverLinks.length)),'the batch links to earlier cards');
 const read=cache.stats.cardsRead;assert.ok(read>0);
 await both(db,records,null,cache);
 assert.equal(cache.stats.cardsRead,read,'nothing changed: no card is read again');
 // A partner changes: its trip is closed on its own card.
 await db.query(`UPDATE mis_log_books SET data=jsonb_set(data,'{trips,2,unloadingTime}','"12:50"') WHERE id=$1`,[rows[4].id]);
 await both(db,records,null,cache);
 assert.equal(cache.stats.cardsRead,read+1,'only the changed card is read again');
 // Changed twice in one transaction: the second version is the one answered.
 await db.query('BEGIN');
 await db.query(`UPDATE mis_log_books SET data=jsonb_set(data,'{trips,2,loadingTime}','"12:01"') WHERE id=$1`,[rows[8].id]);
 await both(db,records,null,cache);
 await db.query(`UPDATE mis_log_books SET data=jsonb_set(data,'{trips,2,loadingTime}','"12:02"') WHERE id=$1`,[rows[8].id]);
 await both(db,records,null,cache);
 await db.query('COMMIT');
 await both(db,records,null,cache);
 // Rolled back: the card as it was before.
 await db.query('BEGIN');
 await db.query(`UPDATE mis_log_books SET data=jsonb_set(data,'{door}','"V999"') WHERE id=$1`,[rows[12].id]);
 await both(db,records,null,cache);
 await db.query('ROLLBACK');
 await both(db,records,null,cache);
 // Deleted, moved to another site, its door changed, its trips completed, a new card added.
 await db.query('UPDATE mis_log_books SET deleted_at=NOW() WHERE id=$1',[rows[16].id]);
 await db.query(`UPDATE mis_log_books SET data=jsonb_set(data,'{location}','"Jayant OC"') WHERE id=$1`,[rows[20].id]);
 await db.query(`UPDATE mis_log_books SET data=jsonb_set(data,'{door}','"V-189"') WHERE id=$1`,[rows[21].id]);
 await db.query(`UPDATE mis_log_books SET data=jsonb_set(data,'{trips}','[{"loadingTime":"06:00","unloadingTime":"06:30","tripCount":1}]') WHERE id=$1`,[rows[24].id]);
 const added=card('2026-12-11','V189','Sasti OC',[loading('13:00')]);await put(added);
 await both(db,records,null,cache);
 // A card of the batch itself changed on screen (not yet saved) and one more card.
 records=[...records.slice(1),{...records[0],data:{...records[0].data,trips:[unloading('05:01')]}}];
 await both(db,records,null,cache);
 // Every site limit.
 for(const scope of [['Sasti OC'],['Sasti OC','Sasti II','sasti  ob'],['Jayant OC'],[]])await both(db,records,scope,cache);
 // Another batch date and a batch of one card.
 await both(db,await fresh(db,batchOf(rows,'2026-12-06').map(r=>r.id)),null,cache);
 await both(db,await fresh(db,[rows[30].id]),null,cache);
});

// 22 Dec 2026: an unchanged read opens no card to find its site and door, and asks the active and site filters only about
// the cards of the batch's own doors. A changed card's site and door are read again, alone.
test('finding the partner cards opens only new or changed cards',async t=>{
 const {db,put}=await database(t);
 const rows=history();for(const row of rows)await put(row);
 const cache=createPartnerCache(),asked=[];
 const client={query:async(sql,args)=>{if(sql.includes('FROM ONLY mis_log_books'))asked.push({sql,args});return db.query(sql,args);}};
 const records=await fresh(db,[rows.find(r=>r.data.bookDate==='2026-12-12'&&r.data.door==='D7').id]);
 await withVlbTripHandovers(client,records,null,{cache});
 const all=cache.stats.doorsRead;assert.equal(all,rows.length);
 asked.length=0;await withVlbTripHandovers(client,records,null,{cache});
 assert.equal(cache.stats.doorsRead,all,'no site or door is read again');
 assert.equal(asked.length,2);
 assert.ok(!asked[0].sql.includes('data->>'),'the first search reads no card field');
 const site=canonicalSiteName(records[0].data.location);
 assert.equal(asked[1].args[2].length,rows.filter(r=>r.data.door==='D7'&&canonicalSiteName(r.data.location)===site).length,'only the cards of the batch site and door are asked about');
 await db.query(`UPDATE mis_log_books SET data=jsonb_set(data,'{door}','"V189"') WHERE id=$1`,[rows[3].id]);
 await both(db,records,null,cache);
 assert.equal(cache.stats.doorsRead,all+1);
});

test('a cache too small to hold the cards still gives the uncached answer, reading what it dropped',async t=>{
 const {db,put}=await database(t);
 const rows=history();for(const row of rows)await put(row);
 const cache=createPartnerCache({maxCards:3});
 for(const date of ['2026-12-12','2026-12-09','2026-12-12','2026-12-04'])await both(db,await fresh(db,batchOf(rows,date).map(r=>r.id)),null,cache);
 assert.ok(cache.cards.size<=3);
});

test('a partner keeps exactly the fields the linker reads',async()=>{
 const data={location:'Sasti OC',door:'V1',bookDate:'2026-12-01',employeeId:null,shiftId:'2',timeMode:'with',pulse:{a:1},
  trips:[{tripCount:2,loadingTime:'05:00',unloadingTime:'',hmr:4,timeEstimates:{loadingTime:{value:'05:00'}}},null,'x',[1]]};
 assert.deepEqual(partnerData(data),{location:'Sasti OC',door:'V1',bookDate:'2026-12-01',employeeId:null,shiftId:'2',timeMode:'with',
  trips:[{tripCount:2,loadingTime:'05:00',unloadingTime:'',timeEstimates:{loadingTime:{value:'05:00'}}},null,'x',[1]]});
 assert.deepEqual(partnerData({door:'V2',trips:{a:1}}),{door:'V2',trips:{a:1}});
 assert.deepEqual(partnerData({door:'V3'}),{door:'V3'});
 // Linking a batch with whole partners and with partnerData partners gives the same cards.
 const partners=history(),batch=partners.filter(r=>r.data.bookDate==='2026-12-12');
 const whole=linkVlbTripHandovers(partners).filter(r=>batch.some(b=>b.id===r.id));
 const slim=linkVlbTripHandovers([...partners.filter(r=>!batch.includes(r)).map(r=>({...r,data:partnerData(r.data)})),...batch]);
 assert.deepEqual(slim.filter(r=>batch.some(b=>b.id===r.id)).sort((a,b)=>a.id-b.id),whole.sort((a,b)=>a.id-b.id));
 assert.deepEqual(PARTNER_CARD_FIELDS,['location','door','bookDate','masterShiftStart','timeMode','employeeId','employeeName','shiftId']);
 assert.deepEqual(PARTNER_TRIP_FIELDS,['tripCount','loadingTime','unloadingTime','timeEstimates']);
});

// Every field the linker reads of a card or trip row must be one partnerData keeps: a new field read there and not added
// to PARTNER_CARD_FIELDS / PARTNER_TRIP_FIELDS would link differently with the cache on.
test('the linker reads no card or trip field that partnerData leaves out',async()=>{
 const source=await readFile(new URL('../shared/vlb-trip-handover.mjs',import.meta.url),'utf8');
 const linker=source.slice(source.indexOf('export function linkVlbTripHandovers'),source.indexOf('// The trip counts linkVlbTripHandovers writes'));
 const helpers=source.slice(source.indexOf('const keyFor='),source.indexOf('// Rebuild from active source cards'));
 const read=new Set([...(linker+helpers).matchAll(/\b(?:data|row|start\.row|end\.row|record\.data)\.(\w+)/g)].map(m=>m[1]));
 const written=new Set(['openingTrips','endingTrips','completedTrips','totalTrips','handoverLinks','tripStatus','unmatchedTrips','entries','trips','push']);
 const unknown=[...read].filter(key=>!written.has(key)&&!PARTNER_CARD_FIELDS.includes(key)&&!PARTNER_TRIP_FIELDS.includes(key));
 assert.deepEqual(unknown,[]);
 const rules=await readFile(new URL('../shared/trip-card-rules.mjs',import.meta.url),'utf8');
 const unloadingOnly=rules.slice(rules.indexOf('export function isUnloadingOnlyTrip'),rules.indexOf('}',rules.indexOf('export function isUnloadingOnlyTrip')));
 assert.deepEqual([...new Set([...unloadingOnly.matchAll(/row\.(\w+)/g)].map(m=>m[1]))].sort(),['loadingTime','timeEstimates','unloadingTime']);
});

test('the server turns the cache on once and shows it on the speed test',async()=>{
 const server=await readFile(new URL('../server.mjs',import.meta.url),'utf8');
 assert.equal(server.match(/useHandoverPartnerCache\(/g)?.length,1);
 assert.match(server,/handoverPartners:handoverPartnerCacheStats\(\)/);
});

// The active-card filter is written into the cached read's query (it reads with ONLY to see the row version): a card of
// a deleted batch, or one marked permanently deleted, is left out exactly as the active reader leaves it out.
test('the cached read leaves out the cards the active reader leaves out',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE TABLE mis_vlb_batches(id text primary key,site text,book_date date,shift text,created_at timestamptz,deleted_at timestamptz,archived_at timestamptz,purged_at timestamptz);
  CREATE TABLE mis_log_books(id BIGINT PRIMARY KEY,book_no TEXT,book_type TEXT,site TEXT,book_date DATE,data JSONB,created_at timestamptz,deleted_at TIMESTAMPTZ);
  CREATE TABLE mis_vlb_batch_entries(batch_id text,logbook_id bigint);CREATE TABLE mis_vlb_batch_fleet(batch_id text,logbook_id bigint);
  CREATE TABLE mis_elb_batch_entries(batch_id text,logbook_id bigint);CREATE TABLE mis_dlb_batch_entries(batch_id text,logbook_id bigint);`);
 await db.exec(VLB_TRIP_HANDOVER_SCHEMA);
 const rows=history();
 for(const row of rows)await db.query("INSERT INTO mis_log_books VALUES($1,$2,'vehicle',$3,$4,$5,NOW(),NULL)",[row.id,row.book_no,row.data.location,row.data.bookDate,JSON.stringify(row.data)]);
 await db.query("INSERT INTO mis_vlb_batches VALUES('gone','Sasti OC','2026-12-10','S1',NOW(),NOW(),NULL,NULL),('live','Sasti OC','2026-12-11','S1',NOW(),NULL,NULL,NULL)");
 const of=date=>rows.filter(r=>r.data.bookDate===date).map(r=>r.id);
 for(const id of of('2026-12-10'))await db.query("INSERT INTO mis_vlb_batch_entries VALUES('gone',$1)",[id]);
 for(const id of of('2026-12-11'))await db.query("INSERT INTO mis_vlb_batch_entries VALUES('live',$1)",[id]);
 await db.query(`UPDATE mis_log_books SET data=data||'{"permanentlyDeleted":"true"}' WHERE id=$1`,[of('2026-12-09')[0]]);
 const cache=createPartnerCache();
 const records=await fresh(db,of('2026-12-12'));
 const answer=await both(db,records,null,cache);
 const counterparts=answer.flatMap(r=>r.data.trips.flatMap(row=>row.handoverLinks.map(link=>Number(link.counterpart.logBookId))));
 assert.ok(counterparts.length,'links are made');
 assert.ok(!counterparts.some(id=>of('2026-12-10').includes(id)),'no card of the deleted batch is a partner');
 const read=[...cache.cards.keys()].map(Number);
 assert.ok(read.some(id=>of('2026-12-11').includes(id)),'cards of a live batch are read as partners');
 assert.ok(!read.some(id=>of('2026-12-10').includes(id)),'cards of the deleted batch are not read');
 assert.ok(!read.includes(of('2026-12-09')[0]),'a card marked permanently deleted is not read');
 await db.query("UPDATE mis_vlb_batches SET deleted_at=NULL WHERE id='gone'");
 await both(db,records,null,cache);
});

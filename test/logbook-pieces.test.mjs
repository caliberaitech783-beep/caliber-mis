// The log book pieces (owner, 3 Dec 2026): Trip Timing & Gap and Loading (Chart) read each mine-day's saved cards from a
// piece built ahead, while the piece still matches the cards; a mine-day whose cards changed is read live and stored again.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA,TIMING_UNUSED_CARD_FIELDS} from '../server/routes/log-book.mjs';
import {REPORT_PIECES_SCHEMA} from '../server/services/report-pieces.mjs';
import {LOGBOOK_PIECE_FORM,logbookDaySignatures,readLogbookRows,buildLogbookPieces} from '../server/services/logbook-pieces.mjs';

const SITES=['Sasti OC','Jayant OC','Nigahi OC'],DATES=['2026-11-24','2026-11-25','2026-11-26','2026-11-27'];
// The reading Trip Timing used before the pieces: every saved VLB and ELB of the dates, scan details left out.
const LIVE="SELECT id,book_no,book_type,data - $3::text[] AS data FROM mis_log_books WHERE deleted_at IS NULL AND book_date>=$$2026-11-01$$ AND book_date BETWEEN $1 AND $2 AND book_type IN ('vehicle','equipment') ORDER BY book_date,id";

async function database(t){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(LOG_BOOK_SCHEMA+REPORT_PIECES_SCHEMA);
 // Three sites by four days, two VLB and one ELB each, saved in shuffled order so ids do not follow the dates.
 const cards=SITES.flatMap(site=>DATES.flatMap(date=>[['vehicle',1],['vehicle',2],['equipment',3]].map(([type,n])=>({site,date,type,n}))));
 cards.sort((a,b)=>((a.n*7+a.date.charCodeAt(9)*3+a.site.length)%11)-((b.n*7+b.date.charCodeAt(9)*3+b.site.length)%11));
 // An LMV card and a card from before 1 Nov are never part of the reading.
 cards.push({site:'Sasti OC',date:'2026-11-25',type:'lmv',n:4});
 let k=0;
 for(const c of cards)await insert(db,c.site,c.date,c.type,'B'+(++k),{door:'V'+c.n,hoursSource:{big:'x'.repeat(40)},trips:[{loadingTime:'06:0'+c.n}]});
 return db;
}
const insert=(db,site,date,type,no,extra={})=>db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by) VALUES($1,$2,$3,$4,1,$5,gen_random_uuid(),'fixture')",
 [no,type,date,site,JSON.stringify({bookDate:date,location:site,...extra})]);
const live=async(db,from='2026-11-24',to='2026-11-27')=>(await db.query(LIVE,[from,to,TIMING_UNUSED_CARD_FIELDS])).rows;
const pieceCount=async db=>(await db.query("SELECT count(*)::int AS n FROM mis_report_pieces WHERE family='logbooks'")).rows[0].n;

test('the fingerprint is one grouped reading per site-day and names the piece form',async t=>{
 const db=await database(t);
 const signatures=await logbookDaySignatures(db,{from:'2026-11-24',to:'2026-11-27'});
 assert.equal(signatures.size,12,'three sites by four days; the LMV card makes no site-day of its own');
 const one=signatures.get('Sasti OC|2026-11-25');
 assert.equal(one.site,'Sasti OC');assert.equal(one.date,'2026-11-25');
 assert.ok(one.fingerprint.startsWith(LOGBOOK_PIECE_FORM+'|3:'),one.fingerprint);
 assert.match(LOGBOOK_PIECE_FORM,/^logbooks-v1\|[0-9a-f]{40}$/);
});

test('readLogbookRows from pieces equals a live read',async t=>{
 const db=await database(t);
 const first=await readLogbookRows(db,{from:'2026-11-24',to:'2026-11-27'},{useStore:true});
 assert.deepEqual(first.rows,await live(db));
 assert.deepEqual([first.stats.stored,first.stats.built],[0,12],'nothing stored yet: every site-day is read live');
 assert.equal(await pieceCount(db),12,'and stored');
 const second=await readLogbookRows(db,{from:'2026-11-24',to:'2026-11-27'},{useStore:true});
 assert.deepEqual([second.stats.stored,second.stats.built],[12,0]);
 assert.deepEqual(second.rows,await live(db),'the same rows in the same order, book date then id');
 assert.ok(second.rows.every(r=>!('hoursSource' in r.data)),'the scan details stay out');
 const part=await readLogbookRows(db,{from:'2026-11-25',to:'2026-11-26'},{useStore:true});
 assert.deepEqual(part.rows,await live(db,'2026-11-25','2026-11-26'),'a shorter range reads only its own days');
 assert.deepEqual([part.stats.stored,part.stats.built],[6,0]);
});

test('a card changed after the pieces were stored is read live and stored again',async t=>{
 const db=await database(t);
 await readLogbookRows(db,{from:'2026-11-24',to:'2026-11-27'},{useStore:true});
 await db.query("UPDATE mis_log_books SET data=data||'{\"door\":\"V9\"}'::jsonb,revision=revision+1 WHERE site='Jayant OC' AND book_date='2026-11-26' AND book_type='vehicle' AND data->>'door'='V1'");
 const after=await readLogbookRows(db,{from:'2026-11-24',to:'2026-11-27'},{useStore:true});
 assert.deepEqual([after.stats.stored,after.stats.built],[11,1]);
 assert.deepEqual(after.rows,await live(db));
 assert.ok(after.rows.some(r=>r.data.door==='V9'),'the change shows at once');
 const again=await readLogbookRows(db,{from:'2026-11-24',to:'2026-11-27'},{useStore:true});
 assert.deepEqual([again.stats.stored,again.stats.built],[12,0],'the changed site-day was stored again');
});

test('a deleted card and a new card each rebuild only their site-day',async t=>{
 const db=await database(t);
 await readLogbookRows(db,{from:'2026-11-24',to:'2026-11-27'},{useStore:true});
 await db.query("UPDATE mis_log_books SET deleted_at=NOW(),revision=revision+1 WHERE site='Sasti OC' AND book_date='2026-11-24' AND book_type='equipment'");
 await insert(db,'Nigahi OC','2026-11-27','vehicle','NEW-1',{door:'V77'});
 const after=await readLogbookRows(db,{from:'2026-11-24',to:'2026-11-27'},{useStore:true});
 assert.deepEqual([after.stats.stored,after.stats.built],[10,2]);
 assert.deepEqual(after.rows,await live(db));
 // A site-day whose last card is deleted has no rows at all; its old piece must not bring them back.
 await db.query("UPDATE mis_log_books SET deleted_at=NOW(),revision=revision+1 WHERE site='Jayant OC' AND book_date='2026-11-25'");
 const emptied=await readLogbookRows(db,{from:'2026-11-24',to:'2026-11-27'},{useStore:true});
 assert.deepEqual(emptied.rows,await live(db));
 assert.ok(!emptied.rows.some(r=>r.data.location==='Jayant OC'&&r.data.bookDate==='2026-11-25'));
});

test('buildLogbookPieces stores the days it is given for the next open',async t=>{
 const db=await database(t);
 const days=[...(await logbookDaySignatures(db,{from:'2026-11-24',to:'2026-11-27'})).values()];
 const built=await buildLogbookPieces(db,days.slice(0,5));
 assert.equal(built.written,5);assert.ok(built.bytes>0);
 const read=await readLogbookRows(db,{from:'2026-11-24',to:'2026-11-27'},{useStore:true,store:false});
 assert.deepEqual([read.stats.stored,read.stats.built],[5,7]);
 assert.deepEqual(read.rows,await live(db));
 assert.equal(await pieceCount(db),5,'store:false reads live without writing');
});

test('REPORT_PREBUILD=0 reads everything live and writes nothing',async t=>{
 const db=await database(t);
 const before=process.env.REPORT_PREBUILD;process.env.REPORT_PREBUILD='0';
 t.after(()=>{if(before===undefined)delete process.env.REPORT_PREBUILD;else process.env.REPORT_PREBUILD=before;});
 const read=await readLogbookRows(db,{from:'2026-11-24',to:'2026-11-27'});
 assert.deepEqual(read.rows,await live(db));
 assert.deepEqual([read.stats.stored,read.stats.built],[0,0]);
 assert.equal(await pieceCount(db),0);
});

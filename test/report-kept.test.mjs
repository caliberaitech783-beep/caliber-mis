// Kept report pieces in the database (Stage 2 of "every report ready at 4 a.m.", owner 3 Dec 2026).
// OT & Multiple Duties, the attendance register, the HR feed and the Manpower views keep their work by a key made of
// everything a piece is built from. Until now the pieces lived in each server's memory only, and every release emptied
// it. mis_report_kept holds them by the same key, so a new server (or the next morning) finds them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {REPORT_KEPT_SCHEMA,createKeptPieces,keptSites,purgeKept,keptSize} from '../server/services/report-kept.mjs';
import {createTextCache} from '../server/services/attendance-answer-cache.mjs';
import {packJson,unpackJson} from '../server/rules/packed-json.mjs';

async function database(t,{schema=true}={}){
 const db=new PGlite();t.after(()=>db.close());
 if(schema)await db.exec(REPORT_KEPT_SCHEMA);
 return {query:(...args)=>db.query(...args)};
}
const quiet={warn(){},error(){}};
const store=(pool,extra={})=>createKeptPieces({pool,memory:createTextCache({maxBytes:10*1024*1024}),family:'ot',keepMs:60_000,enabled:true,log:quiet,...extra});
const rowsOf=async pool=>(await pool.query('SELECT key,family,slot,book_date::text AS date,sites,bytes FROM mis_report_kept ORDER BY key')).rows;

test('a piece set on one server is found by another through the database',async t=>{
 const pool=await database(t);
 const first=store(pool),packed=packJson('{"date":"2026-11-25","ot":[1]}');
 first.set('key-a',packed,60_000,{slot:'slot-1',date:'2026-11-25',sites:null});
 await first.flush();
 assert.deepEqual((await rowsOf(pool)).map(r=>[r.key,r.family,r.slot,r.date,r.sites]),[['key-a','ot','slot-1','2026-11-25',null]]);
 const second=store(pool);
 assert.equal(second.get('key-a'),null,'a new server starts empty');
 assert.equal(await second.load(pool,['key-a','key-missing']),1);
 assert.equal(unpackJson(second.get('key-a')),'{"date":"2026-11-25","ot":[1]}');
});

test('a text piece is kept packed in the database and comes back packed; the workers unpack both',async t=>{
 const pool=await database(t);
 const first=store(pool),text=JSON.stringify({week:'2026-11-03',lines:Array.from({length:200},(_,i)=>({i,name:'Driver '+i}))});
 first.set('week-1',text,60_000,{slot:'w',date:'2026-11-09',sites:['Sasti OC']});
 assert.equal(first.get('week-1'),text,'the server that built it keeps the text');
 await first.flush();
 const [row]=await rowsOf(pool);
 assert.ok(row.bytes<text.length/2,'packed in the database');
 assert.deepEqual(row.sites,['sasti ob'],'sites are written as canonical names');
 const second=store(pool);await second.load(pool,['week-1']);
 assert.ok(second.get('week-1') instanceof Uint8Array);
 assert.equal(unpackJson(second.get('week-1')),text);
});

// Review, 4 Dec 2026: a kept piece is a finished table built by the rule code of its day, and it outlives a release. The
// version of the rule code is part of its key in the database, so a release with other rules builds it again.
test('a piece built by other rule code is not used, and the new piece replaces it in its slot',async t=>{
 const pool=await database(t);
 const before=store(pool,{version:'rules-1'});
 before.set('key-a',packJson('[1]'),60_000,{slot:'slot-1',date:'2026-11-25',sites:null});
 await before.flush();
 const after=store(pool,{version:'rules-2'});
 assert.equal(await after.load(pool,['key-a']),0,'the release with other rules builds it again');
 assert.equal(after.get('key-a'),null);
 after.set('key-a',packJson('[2]'),60_000,{slot:'slot-1',date:'2026-11-25',sites:null});
 await after.flush();
 assert.equal((await rowsOf(pool)).length,1,'the new piece replaces the old one in its slot');
 const again=store(pool,{version:'rules-2'});
 assert.equal(await again.load(pool,['key-a']),1);
 assert.equal(unpackJson(again.get('key-a')),'[2]');
 assert.equal(await store(pool,{version:'rules-1'}).load(pool,['key-a']),0,'a server still on the old rules does not read it either');
});

test('the newest piece of a slot replaces the older ones',async t=>{
 const pool=await database(t),kept=store(pool);
 kept.set('old',packJson('[1]'),60_000,{slot:'ot|2026-11-25',date:'2026-11-25',sites:null});
 kept.set('other',packJson('[3]'),60_000,{slot:'ot|2026-11-26',date:'2026-11-26',sites:null});
 kept.set('new',packJson('[2]'),60_000,{slot:'ot|2026-11-25',date:'2026-11-25',sites:null});
 await kept.flush();
 assert.deepEqual((await rowsOf(pool)).map(r=>r.key),['new','other']);
});

test('setting the same key again only touches it',async t=>{
 const pool=await database(t),kept=store(pool);
 kept.set('same',packJson('[1]'),60_000,{slot:'s',date:'2026-11-25',sites:null});
 kept.set('same',packJson('[1]'),60_000,{slot:'s',date:'2026-11-25',sites:null});
 await kept.flush();
 assert.equal((await rowsOf(pool)).length,1);
 assert.equal(kept.stats().written,2);
 assert.equal(kept.stats().lastError,'','no write failed');
});

test('only keys missing from memory are read, in one query',async t=>{
 const pool=await database(t),seen=[];
 const writer=store(pool);
 for(const key of ['a','b','c'])writer.set(key,packJson('"'+key+'"'),60_000,{slot:key,date:'2026-11-25',sites:null});
 await writer.flush();
 const counted={query:(...args)=>{if(/FROM mis_report_kept/.test(args[0]))seen.push(args[1]?.[0]);return pool.query(...args);}};
 const reader=store(counted);
 reader.set('a',packJson('"a"'),60_000);
 await reader.load(counted,['a','b','c','b']);
 assert.deepEqual(seen,[['b','c']]);
 assert.equal(await reader.load(pool,['a','b','c']),0,'nothing left to read');
});

test('switched off, it is only the memory store and never touches the database',async t=>{
 const calls=[],pool={query:async(...args)=>{calls.push(args[0]);return {rows:[]};}};
 const kept=store(pool,{enabled:false});
 kept.set('k',packJson('[1]'),60_000,{slot:'s',date:'2026-11-25',sites:null});
 await kept.flush();
 assert.equal(await kept.load(pool,['k','x']),0);
 assert.ok(kept.get('k'));
 assert.deepEqual(calls,[]);
});

test('a failed write is counted and never thrown; a failed read leaves the transaction usable',async t=>{
 const pool=await database(t,{schema:false});
 const kept=store(pool);
 kept.set('k',packJson('[1]'),60_000,{slot:'s',date:'2026-11-25',sites:null});
 await kept.flush();
 assert.equal(kept.stats().failed,1);
 // 4 Dec 2026, live: attendance-week showed 5 failed writes and nothing said why. The last failure is shown by its code.
 assert.equal(kept.stats().lastError,'42P01','the table is missing');
 await pool.query('BEGIN');
 assert.equal(await kept.load(pool,['x']),0,'the table is missing: nothing found');
 assert.deepEqual((await pool.query('SELECT 1 AS one')).rows,[{one:1}],'the read goes on in its transaction');
 await pool.query('COMMIT');
});

test('pieces older than the days kept are removed',async t=>{
 const pool=await database(t),kept=store(pool);
 kept.set('old',packJson('[1]'),60_000,{slot:'a',date:'2026-10-18',sites:null});
 kept.set('new',packJson('[2]'),60_000,{slot:'b',date:'2026-10-19',sites:null});
 await kept.flush();
 assert.equal(await purgeKept(pool,'2026-10-19'),1);
 assert.deepEqual((await rowsOf(pool)).map(r=>r.key),['new']);
});

// Review, 4 Dec 2026: slots follow the dates and site lists people open, so the nightly also removes the pieces that were
// not built again for 14 days, and reports the table's size.
test('the nightly also removes pieces not built again for 14 days, and the table size can be read',async t=>{
 const pool=await database(t),kept=store(pool);
 for(const [key,date] of [['used','2026-11-30'],['unused','2026-11-30'],['old','2026-10-01']])
  kept.set(key,packJson('['+JSON.stringify(key)+']'),60_000,{slot:key,date,sites:null});
 await kept.flush();
 await pool.query("UPDATE mis_report_kept SET built_at='2026-11-15T00:00:00Z' WHERE key='unused'");
 await pool.query("UPDATE mis_report_kept SET built_at='2026-12-03T00:00:00Z' WHERE key IN ('used','old')");
 assert.ok(await keptSize(pool)>0);
 assert.equal(await purgeKept(pool,'2026-10-21','2026-11-20T00:00:00Z'),2);
 assert.deepEqual((await rowsOf(pool)).map(r=>r.key),['used']);
});

test('the sites of a scope are written once each, canonical and sorted; all sites is null',()=>{
 assert.equal(keptSites(null),null);
 assert.deepEqual(keptSites(['Sasti OC','Jayant OC','sasti ob']),['jayant ob','sasti ob']);
 assert.deepEqual(keptSites([]),[]);
});

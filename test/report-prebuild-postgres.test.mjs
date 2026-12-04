// The 4 a.m. run on a real PostgreSQL (owner, 3 Dec 2026: "fetch the data every day at 4 a.m."): the pieces, the claim
// row and the site rule, with the restricted database role the server uses (row security forced, as in production).
// Runs only with DELETION_TEST_DATABASE_URL pointing at a local throwaway database (see .local/run-pg-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {REPORT_PIECES_SCHEMA,readPieces,pieceKey} from '../server/services/report-pieces.mjs';
import {readLogbookRows,timingDayList,timingDays} from '../server/services/logbook-pieces.mjs';
import {unpackJson} from '../server/rules/packed-json.mjs';
import {VLB_TRIP_HANDOVER_SCHEMA} from '../server/rules/vlb-trip-handover-schema.mjs';
import {reportPrebuild,PREBUILD_CLAIM_KEY} from '../server/services/report-prebuild.mjs';
import {initializeRowSecurity,rowSecurityPool,rowSecurityContext} from '../server/services/row-security.mjs';

const connectionString=process.env.DELETION_TEST_DATABASE_URL;
const at=(date,hhmm)=>{const [h,m]=hhmm.split(':').map(Number);return Date.parse(date+'T00:00:00+05:30')+(h*60+m)*60000;};
const SITES=['Sasti OC','Jayant OC','Gauri Pauni'];
const BUILT_DATES=['2026-12-19','2026-12-15','2026-12-09','2026-12-08','2026-11-20','2026-11-05'];
const DATES=[...BUILT_DATES,'2026-11-04','2026-12-20'];

test('the 4 a.m. run stores the pieces, keeps its claim, honours the site rule and the catch-up rebuilds a changed day',{skip:!connectionString},async t=>{
 const url=new URL(connectionString);
 assert.ok(['localhost','127.0.0.1'].includes(url.hostname),'only a local throwaway database');
 const id=randomUUID().replaceAll('-','').slice(0,12),schema='prebuild_'+id,role='prebuild_'+id,database=url.pathname.slice(1);
 const admin=new pg.Pool({connectionString});
 // The row security schema (mis_security) has one name in the database: the tests that make it for a role of their own
 // (report-kept-postgres, report-prebuild-postgres) take turns, or one role is refused the other's schema.
 const turn=await admin.connect();await turn.query("SELECT pg_advisory_lock(hashtext('mis_security_test_turn'))");
 await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD 'pw' NOSUPERUSER NOBYPASSRLS`);
 await admin.query(`CREATE SCHEMA ${schema} AUTHORIZATION ${role}`);
 await admin.query(`GRANT CREATE ON DATABASE ${database} TO ${role}`);
 const roleUrl=new URL(connectionString);roleUrl.username=role;roleUrl.password='pw';
 const native=new pg.Pool({connectionString:roleUrl.toString(),options:'-c search_path='+schema+',public'});
 t.after(async()=>{
  await native.end();
  await admin.query(`DROP OWNED BY ${role} CASCADE`);await admin.query(`DROP ROLE ${role}`);
  await turn.query("SELECT pg_advisory_unlock(hashtext('mis_security_test_turn'))");turn.release();await admin.end();
 });
 await native.query(`CREATE TABLE mis_log_books(id BIGINT PRIMARY KEY,book_no TEXT,book_type TEXT NOT NULL,book_date DATE NOT NULL,
  site TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,data JSONB NOT NULL,deleted_at TIMESTAMPTZ,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
 await native.query(REPORT_PIECES_SCHEMA);
 await native.query(VLB_TRIP_HANDOVER_SCHEMA);
 await initializeRowSecurity(native,{enabled:true});
 const pool=rowSecurityPool(native,{enabled:true,resolveScope:async req=>req.scope});
 const asSite=(sites,task)=>new Promise((resolve,reject)=>rowSecurityContext({securitySession:{login:'site'},scope:{sites}},null,()=>Promise.resolve().then(task).then(resolve,reject)));

 let next=1;
 for(const date of DATES)for(const site of SITES)for(const [type,door] of [['vehicle','V'+next],['equipment','E'+next]]){
  const card={bookDate:date,location:site,door,shiftName:'Shift A',trips:[{loadingTime:'06:10',unloadingTime:'06:40'}],scanBatchId:'b'+next,autoSavedBy:'scanner'};
  await native.query('INSERT INTO mis_log_books(id,book_no,book_type,book_date,site,data) VALUES($1,$2,$3,$4,$5,$6)',[next,'BK'+next,type,date,site,card]);next++;
 }
 // A piece left from an older day, past the 45 days kept.
 await native.query("INSERT INTO mis_report_pieces(family,scope,site,book_date,fingerprint,piece,rows,bytes,build_ms) VALUES('logbooks','*','Sasti OC','2026-11-01','old','\\x00',0,1,0)");

 const clock={now:at('2026-12-20','04:00')},primed=[];
 const run=reportPrebuild({pool,now:()=>clock.now,log:{error(){},warn(){}},runner:{prime:async range=>{primed.push(range);}},isLive:()=>true,env:{}});
 let started=performance.now();
 const night=await run.runOnce();
 const nightMs=Math.round(performance.now()-started);
 assert.equal(night.mode,'nightly');
 assert.equal(night.built,BUILT_DATES.length*SITES.length,'every site-day of yesterday back to 45 days, nothing of today or older');
 assert.equal(night.failed,0);
 assert.deepEqual(primed,[{from:'2026-12-09',to:'2026-12-19'}]);
 const stored=(await admin.query(`SELECT site,book_date::text AS date FROM ${schema}.mis_report_pieces ORDER BY 2,1`)).rows.map(r=>r.date);
 assert.equal(stored.length,18);
 assert.ok(!stored.includes('2026-11-01')&&!stored.includes('2026-11-04')&&!stored.includes('2026-12-20'),'old piece removed; older and today not built');
 const claim=(await admin.query(`SELECT setting_value FROM ${schema}.app_settings WHERE setting_key=$1`,[PREBUILD_CLAIM_KEY])).rows[0].setting_value;
 assert.equal(claim.date,'2026-12-20');assert.equal(claim.built,18);assert.equal(claim.failed,0);assert.ok(claim.doneAt);assert.ok(claim.bytes>0);

 // An open reads every site-day from the pieces, and the rows are those of the live reading, without the scan details.
 const range={from:'2026-11-05',to:'2026-12-19'};
 const live=await readLogbookRows(pool,range,{useStore:false});
 started=performance.now();
 const ready=await readLogbookRows(pool,range);
 const readyMs=Math.round(performance.now()-started);
 assert.deepEqual(ready.stats.stored,18);assert.equal(ready.stats.built,0);
 assert.deepEqual(ready.rows,live.rows);
 assert.ok(ready.rows.every(row=>row.data.scanBatchId===undefined&&row.data.autoSavedBy===undefined));

 // A site login: only its own site's pieces and cards.
 const sasti=await asSite(['sasti ob'],()=>readLogbookRows(pool,range));
 assert.equal(sasti.stats.stored,6);assert.equal(sasti.stats.built,0);
 assert.ok(sasti.rows.length>0&&sasti.rows.every(row=>row.data.location==='Sasti OC'));
 const sastiPieces=await asSite(['sasti ob'],()=>readPieces(pool,{family:'logbooks',from:range.from,to:range.to}));
 assert.deepEqual([...new Set([...sastiPieces.keys()].map(key=>key.split('|')[0]))],['Sasti OC']);

 // A card corrected after 4 a.m.: the open reads that day live at once; the 10:10 catch-up stores it again.

 // Written through the scoped pool as the server writes (a raw connection may still carry a site login's scope).
 await pool.query("UPDATE mis_log_books SET revision=revision+1,updated_at=NOW(),data=jsonb_set(data,'{door}','\"V999\"') WHERE site='Jayant OC' AND book_date='2026-12-15' AND book_type='vehicle'");
 const changed=await readLogbookRows(pool,range,{store:false});
 assert.equal(changed.stats.built,1);assert.equal(changed.stats.stored,17);
 assert.ok(changed.rows.some(row=>row.data.door==='V999'),'the correction shows at once');
 clock.now=at('2026-12-20','10:10');
 const catchUp=await run.runOnce();
 assert.equal(catchUp.mode,'catch-up');assert.equal(catchUp.built,1);
 const after=await readLogbookRows(pool,range);
 assert.equal(after.stats.built,0);assert.deepEqual(after.rows,(await readLogbookRows(pool,range,{useStore:false})).rows);
 assert.equal(pieceKey('Jayant OC','2026-12-15'),'Jayant OC|2026-12-15');

 // The step thread's reading (review of 3 Dec 2026): the site-days listed with their fingerprints, each sent as its
 // stored piece; unpacked they are the cards of the live reading. A site login lists and gets only its own site-days.
 const deps=sites=>({filterSites:async()=>sites,readMasters:async()=>({assets:[],shifts:[]})});
 const list=await timingDayList(pool,{...range,scope:{sites:null}},deps(null));
 assert.equal(list.days.length,18);assert.equal(list.partners,'[]');
 started=performance.now();
 const sent=await timingDays(pool,{days:list.days});
 const daysMs=Math.round(performance.now()-started);
 assert.deepEqual(sent.stats,{stored:18,built:0});
 const cards=sent.days.flatMap(day=>JSON.parse(day.piece?unpackJson(day.piece):day.text).map(row=>[day.date,Number(row.id),row]))
  .sort((a,b)=>a[0].localeCompare(b[0])||a[1]-b[1]).map(entry=>entry[2]);
 assert.deepEqual(cards,after.rows);
 const sastiList=await asSite(['sasti ob'],()=>timingDayList(pool,{...range,scope:{sites:['sasti ob']}},deps(['Sasti OC'])));
 assert.deepEqual([...new Set(sastiList.days.map(day=>day.site))],['Sasti OC']);
 const sastiDays=await asSite(['sasti ob'],()=>timingDays(pool,{days:sastiList.days}));
 assert.deepEqual(sastiDays.stats,{stored:6,built:0});
 // A site-day the step thread could not use is read live as text.
 const again=await timingDays(pool,{days:list.days.slice(0,1),live:[list.days[0].key]});
 assert.equal(again.stats.built,1);assert.equal(typeof JSON.parse(again.days[0].text)[0].id,'string');

 // Another server holding the lock: this one skips.
 const holder=await admin.connect();
 try{
  await holder.query("SELECT pg_advisory_lock(hashtext('mis_report_pieces'))");
  clock.now=at('2026-12-20','10:20');
  assert.deepEqual(await run.runOnce(),{skipped:'another instance'});
 }finally{await holder.query("SELECT pg_advisory_unlock(hashtext('mis_report_pieces'))");holder.release();}
 t.diagnostic(`nightly ${nightMs} ms for 18 site-days; open from pieces ${readyMs} ms; step thread's site-days ${daysMs} ms`);
});

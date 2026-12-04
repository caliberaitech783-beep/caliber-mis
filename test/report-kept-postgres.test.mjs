// The site rule of the kept report pieces on a real PostgreSQL, with the restricted role the server uses (row security
// forced, as in production). A piece is built for a login's sites (or for every site, NULL); a login sees it only when it
// may see every site it was built for, and only an all-sites login (or the server itself) sees or writes a piece for
// every site. Runs only with DELETION_TEST_DATABASE_URL pointing at a local throwaway database (.local/run-pg-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {createKeptPieces} from '../server/services/report-kept.mjs';
import {createTextCache} from '../server/services/attendance-answer-cache.mjs';
import {packJson} from '../server/rules/packed-json.mjs';
import {initializeRowSecurity,rowSecurityPool,rowSecurityContext} from '../server/services/row-security.mjs';

const connectionString=process.env.DELETION_TEST_DATABASE_URL;

test('a kept piece is seen only by a login that may see every site it was built for',{skip:!connectionString},async t=>{
 const url=new URL(connectionString);
 assert.ok(['localhost','127.0.0.1'].includes(url.hostname),'only a local throwaway database');
 const id=randomUUID().replaceAll('-','').slice(0,12),schema='kept_'+id,role='kept_'+id,database=url.pathname.slice(1);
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
 await initializeRowSecurity(native,{enabled:true});
 const pool=rowSecurityPool(native,{enabled:true,resolveScope:async req=>req.scope});
 const as=(sites,task)=>new Promise((resolve,reject)=>rowSecurityContext({securitySession:{login:'site'},scope:{sites}},null,()=>Promise.resolve().then(task).then(resolve,reject)));
 const quiet={warn(){},error(){}};
 const store=()=>createKeptPieces({pool,memory:createTextCache({maxBytes:1024*1024}),family:'ot',keepMs:60_000,enabled:true,log:quiet});

 // Written by the server itself (no request): one piece for every site, one for each site, one for both.
 const writer=store();
 for(const [key,sites] of [['all',null],['sasti',['Sasti OC']],['jayant',['Jayant OC']],['both',['Jayant OC','Sasti OC']]])
  writer.set(key,packJson(JSON.stringify({key})),60_000,{slot:key,date:'2026-11-25',sites});
 await writer.flush();
 assert.equal(writer.stats().written,4);
 const keys=['all','sasti','jayant','both'];
 const found=async sites=>as(sites,async()=>{
  const client=await pool.connect();
  try{
   await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   const reader=store();await reader.load(client,keys);
   await client.query('COMMIT');
   return keys.filter(key=>reader.get(key));
  }finally{client.release();}
 });
 assert.deepEqual(await found(['Sasti OC']),['sasti'],'one site sees only its own piece');
 assert.deepEqual(await found(['sasti ob']),['sasti'],'the site rule reads canonical names');
 assert.deepEqual(await found(['Sasti OC','Jayant OC']),['sasti','jayant','both'],'two sites see their pieces, not the one for every site');
 assert.deepEqual(await found(null),keys,'an all-sites login sees every piece');

 // A one-site login cannot write a piece for every site or for another site; its own is written.
 await as(['Sasti OC'],async()=>{
  const kept=store();
  kept.set('sasti-all',packJson('[1]'),60_000,{slot:'x1',date:'2026-11-25',sites:null});
  kept.set('sasti-jayant',packJson('[1]'),60_000,{slot:'x2',date:'2026-11-25',sites:['Jayant OC']});
  kept.set('sasti-own',packJson('[1]'),60_000,{slot:'x3',date:'2026-11-25',sites:['Sasti OC']});
  await kept.flush();
  assert.deepEqual([kept.stats().written,kept.stats().failed],[1,2]);
 });
 // Replacing a slot removes only rows the login may see.
 await as(['Jayant OC'],async()=>{
  const kept=store();kept.set('jayant-new',packJson('[2]'),60_000,{slot:'sasti',date:'2026-11-25',sites:['Jayant OC']});await kept.flush();
 });
 const left=(await admin.query(`SELECT key FROM ${schema}.mis_report_kept ORDER BY key`)).rows.map(r=>r.key);
 assert.deepEqual(left,['all','both','jayant','jayant-new','sasti','sasti-own']);
});

// The site lists in use (server/services/report-scopes.mjs) on a real PostgreSQL: two servers noting at once both stay,
// a scope seen again moves its time, and the prune keeps only the scopes seen in the last 14 days. Runs only with
// DELETION_TEST_DATABASE_URL pointing at a local throwaway database (.local/run-pg-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {createReportScopes,scopeId,SCOPES_KEY} from '../server/services/report-scopes.mjs';

const connectionString=process.env.DELETION_TEST_DATABASE_URL;
const quiet={error(){},warn(){},info(){},log(){}};
const until=async check=>{for(let i=0;i<200&&!(await check());i++)await new Promise(resolve=>setTimeout(resolve,10));};

test('scopes noted by two servers at once both stay, and the prune drops those not seen for 14 days',{skip:!connectionString},async t=>{
 const url=new URL(connectionString);
 assert.ok(['localhost','127.0.0.1'].includes(url.hostname),'only a local throwaway database');
 const schema='scopes_'+randomUUID().replaceAll('-','').slice(0,12),admin=new pg.Pool({connectionString});
 await admin.query('CREATE SCHEMA '+schema);
 const pool=new pg.Pool({connectionString,options:'-c search_path='+schema});
 t.after(async()=>{await pool.end();await admin.query('DROP SCHEMA '+schema+' CASCADE');await admin.end();});
 let now=Date.parse('2026-12-01T05:00:00Z');
 const a=createReportScopes({pool,now:()=>now,log:quiet}),b=createReportScopes({pool,now:()=>now,log:quiet});
 // Before the first note has made the table there is nothing yet.
 const value=async()=>{try{return (await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[SCOPES_KEY])).rows[0]?.setting_value||{};}catch(error){if(error.code==='42P01')return {};throw error;}};
 // The first notes of two servers at the same moment: the table is made once and both scopes are merged in.
 a.note(['sasti ob']);b.note(null);
 await until(async()=>Object.keys(await value()).length===2);
 assert.deepEqual(Object.keys(await value()).sort(),['*',scopeId(['sasti ob'])].sort());
 // 15 days later every site is seen again and a new site list appears; Sasti alone is not seen.
 now+=15*86400000;
 a.note(null);b.note(['gauri pauni','sasti ob']);
 await until(async()=>Object.keys(await value()).length===3&&(await value())['*'].seenAt===new Date(now).toISOString());
 assert.deepEqual((await a.list()).map(s=>s.sites),[null,['gauri pauni','sasti ob']],'only the scopes of the last 14 days are listed');
 assert.equal(await a.prune(),1);
 assert.deepEqual(Object.keys(await value()).sort(),['*',scopeId(['gauri pauni','sasti ob'])].sort(),'the old scope is dropped');
});

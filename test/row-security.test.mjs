import {SITE_ALIASES,canonicalSiteName} from '../shared/site-location.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {PGlite} from '@electric-sql/pglite';
import {rowSecurityPool,rowSecurityContext,initializeRowSecurity} from '../server/services/row-security.mjs';
import {requireHrAttendance} from '../server/routes/hr-attendance-access.mjs';

test('validated HR attendance can read earlier saved cards only at its assigned sites',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE ROLE mis_app NOSUPERUSER NOBYPASSRLS;
 GRANT CREATE,USAGE ON SCHEMA public TO mis_app;GRANT CREATE ON DATABASE postgres TO mis_app;
 SET ROLE mis_app;CREATE TABLE mis_log_books(id SERIAL PRIMARY KEY,site TEXT NOT NULL,book_date DATE NOT NULL);
 INSERT INTO mis_log_books(site,book_date) VALUES('Jayant OC','2026-11-07'),('Sasti OC','2026-11-07'),('Jayant OC','2026-11-14');`);
 const native={query:db.query.bind(db),connect:async()=>({query:db.query.bind(db),release(){}})};
 await initializeRowSecurity(native,{enabled:true});
 const pool=rowSecurityPool(native,{enabled:true,resolveScope:req=>req.logBookScope});
 const guard=requireHrAttendance(async()=>Response.json({profile:{
  login:'site-hr',permissions:{application:'HR',hrDesktopAccess:['Employee Master'],site:'NCL-JAYANT'}
 }}));
 const req={headers:{authorization:'Bearer '+'a'.repeat(43)}};
 const result=await rowSecurityContext(req,null,()=>guard(req,{set(){}},()=>
  pool.query("SELECT site,book_date::text AS date FROM mis_log_books WHERE book_date<'2026-11-15' ORDER BY book_date")
 ));
 assert.deepEqual(result.rows,[{site:'Jayant OC',date:'2026-11-07'},{site:'Jayant OC',date:'2026-11-14'}]);
});
test('forced database RLS isolates sites, rejects cross-site writes and never leaks pooled scope',async t=>{
 const db=new PGlite();t.after(()=>db.close());await db.exec(`CREATE ROLE mis_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
 GRANT CREATE,USAGE ON SCHEMA public TO mis_app;GRANT CREATE ON DATABASE postgres TO mis_app;
 SET ROLE mis_app;CREATE TABLE mis_log_books(id SERIAL PRIMARY KEY,site TEXT NOT NULL);
 INSERT INTO mis_log_books(site) VALUES('Sasti OC'),('SASTI II'),('Jayant OB 2nd');CREATE VIEW mis_log_book_view AS SELECT * FROM mis_log_books;`);
 const native={query:(...args)=>db.query(...args),connect:async()=>({query:(...args)=>db.query(...args),release(){}})};
 await initializeRowSecurity(native,{enabled:true});
 const values=[...SITE_ALIASES.keys(),...SITE_ALIASES.values(),' Sasti OC ','Site-99','Jayant OB 2nd'];
 const names=(await db.query('SELECT mis_security.canonical_site(site) AS name FROM unnest($1::text[]) AS cases(site)',[values])).rows;
 assert.deepEqual(names.map(row=>row.name),values.map(value=>canonicalSiteName(value)));
 const pool=rowSecurityPool(native,{enabled:true,resolveScope:async req=>req.scope});
 const request=(scope,task)=>new Promise((resolve,reject)=>rowSecurityContext({securitySession:{login:'user'},scope},null,()=>Promise.resolve().then(task).then(resolve,reject)));
 assert.deepEqual((await request({sites:['sasti ob']},()=>pool.query('SELECT site FROM mis_log_books ORDER BY id'))).rows.map(x=>x.site),['Sasti OC','SASTI II']);
 assert.equal((await request({sites:['sasti ob']},()=>pool.query('SELECT * FROM mis_log_book_view'))).rows.length,2,'view queries retain the request scope');
 await assert.rejects(request({sites:['sasti ob']},()=>pool.query("INSERT INTO mis_log_books(site) VALUES('Jayant OC')")),error=>error.code==='42501');
 assert.equal((await request({sites:['jayant ob']},()=>pool.query('SELECT * FROM mis_log_books'))).rows.length,1);
 await request({sites:['sasti ob']},async()=>{const client=await pool.connect();try{await client.query('BEGIN');await client.query('SAVEPOINT before_scope');assert.equal((await client.query('SELECT * FROM mis_log_books')).rows.length,2);await client.query('ROLLBACK TO SAVEPOINT before_scope');assert.equal((await client.query('SELECT * FROM mis_log_books')).rows.length,2);assert.equal((await client.query("UPDATE mis_log_books SET site='Sasti OC' WHERE site='Jayant OB 2nd'")).rowCount,0);await client.query('COMMIT');}finally{client.release();}});
 assert.equal((await request({sites:[]},()=>pool.query('SELECT * FROM mis_log_books'))).rows.length,0);
 assert.equal((await request({sites:null},()=>pool.query('SELECT * FROM mis_log_books'))).rows.length,3);
 assert.equal((await pool.query('SELECT * FROM mis_log_books')).rows.length,3,'trusted background jobs keep their existing scope');
 const flags=(await db.query("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='mis_log_books'::regclass")).rows[0];assert.equal(flags.relrowsecurity,true);assert.equal(flags.relforcerowsecurity,true);
});

test('the request scope is set once per connection, reset for trusted callers and set again after a rollback',async t=>{
 const db=new PGlite();t.after(()=>db.close());await db.exec(`CREATE ROLE mis_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
 GRANT CREATE,USAGE ON SCHEMA public TO mis_app;GRANT CREATE ON DATABASE postgres TO mis_app;
 SET ROLE mis_app;CREATE TABLE mis_log_books(id SERIAL PRIMARY KEY,site TEXT NOT NULL);
 INSERT INTO mis_log_books(site) VALUES('Sasti OC'),('SASTI II'),('Jayant OB 2nd');`);
 // One pooled connection, handed out again and again, as a pg pool does.
 const sent=[];const client={query:(...args)=>{sent.push(typeof args[0]==='string'?args[0]:args[0].text);return db.query(...args);},release(){}};
 const native={query:(...args)=>db.query(...args),connect:async()=>client};
 await initializeRowSecurity(native,{enabled:true});
 const pool=rowSecurityPool(native,{enabled:true,resolveScope:async req=>req.scope});
 const request=(scope,task)=>new Promise((resolve,reject)=>rowSecurityContext({securitySession:{login:'user'},scope},null,()=>Promise.resolve().then(task).then(resolve,reject)));
 const statements=async task=>{sent.length=0;const result=await task();return {result,statements:[...sent]};};
 const isScope=text=>/set_config\('mis\.request_scope'/.test(text);
 const migrationSent=[];const restartNative={query:native.query,connect:async()=>({query:(...args)=>{migrationSent.push(args[0]);return db.query(...args);},release(){}})};
 await initializeRowSecurity(restartNative,{enabled:true});
 assert.equal(migrationSent.some(sql=>/CREATE|ALTER|DROP/.test(sql)),false,'an unchanged restart keeps the installed policies without taking table DDL locks');
 let run=await statements(()=>request({sites:['sasti ob']},()=>pool.query('SELECT site FROM mis_log_books ORDER BY id')));
 assert.equal(run.result.rows.length,2);assert.equal(run.statements.filter(isScope).length,1,'first query on a connection sets the scope');
 assert.equal(run.statements.length,2,'no BEGIN or COMMIT around a single query');
 run=await statements(()=>request({sites:['sasti ob']},()=>pool.query('SELECT site FROM mis_log_books ORDER BY id')));
 assert.equal(run.result.rows.length,2);assert.deepEqual(run.statements,['SELECT site FROM mis_log_books ORDER BY id'],'same scope again: only the query is sent');
 run=await statements(()=>request({sites:['jayant ob']},()=>pool.query('SELECT site FROM mis_log_books')));
 assert.equal(run.result.rows.length,1,'another site gets its own scope on the same connection');assert.equal(run.statements.filter(isScope).length,1);
 run=await statements(()=>pool.query('SELECT site FROM mis_log_books'));
 assert.equal(run.result.rows.length,3,'a trusted caller sees every site, never the previous request scope');assert.equal(run.statements.filter(isScope).length,1);
 run=await statements(()=>pool.query('SELECT site FROM mis_log_books'));
 assert.deepEqual(run.statements,['SELECT site FROM mis_log_books'],'trusted scope is remembered too');
 run=await statements(()=>request({sites:['sasti ob']},async()=>{const c=await pool.connect();try{await c.query('BEGIN');const inside=(await c.query('SELECT site FROM mis_log_books')).rows.length;await c.query('ROLLBACK');return inside;}finally{c.release();}}));
 assert.equal(run.result,2);assert.equal(run.statements.filter(isScope).length,1);
 run=await statements(()=>request({sites:['sasti ob']},()=>pool.query('SELECT site FROM mis_log_books')));
 assert.equal(run.result.rows.length,2);assert.equal(run.statements.filter(isScope).length,1,'a rollback undid the scope set inside it, so it is set again');
 run=await statements(()=>request({sites:['sasti ob']},async()=>{const c=await pool.connect();try{await c.query('BEGIN');await c.query('SELECT site FROM mis_log_books');await c.query('SAVEPOINT s');await c.query('SELECT 1');await c.query('ROLLBACK TO SAVEPOINT s');const rows=(await c.query('SELECT site FROM mis_log_books')).rows.length;await c.query('COMMIT');return rows;}finally{c.release();}}));
 assert.equal(run.result,2,'rows stay scoped after a rollback to a savepoint');
 run=await statements(()=>request({sites:['jayant ob']},()=>pool.query('SELECT site FROM mis_log_books')));
 assert.equal(run.result.rows.length,1,'a committed scope is carried by the connection and replaced for the next site');
 await assert.rejects(request({sites:['sasti ob']},()=>pool.query("INSERT INTO mis_log_books(site) VALUES('Jayant OC')")),error=>error.code==='42501');
 run=await statements(()=>pool.query('SELECT site FROM mis_log_books'));
 assert.equal(run.result.rows.length,3,'after a refused statement the trusted scope is set again');
});

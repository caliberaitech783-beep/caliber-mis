import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {registerRosterCopyHr,RECORD_COPY_PATH,addToSum} from '../server/routes/roster-copy-hr.mjs';

const KEY='k'.repeat(40);
async function server(t,{tables=['mis_salary_runs','mis_salary_notices','mis_salary_holds'],failOn}={}){
 const db=new PGlite(),statements=[];
 await db.exec(`CREATE TABLE mis_salary_runs(id BIGSERIAL PRIMARY KEY,lines JSONB NOT NULL,net NUMERIC(14,2),saved_at TIMESTAMPTZ);
   CREATE TABLE mis_salary_holds(id BIGINT PRIMARY KEY);
   INSERT INTO mis_salary_runs(lines,net,saved_at) VALUES('[{"name":"A"}]',12345678901.25,'2026-12-01 10:00:00.123456+05:30'),('[]',NULL,NULL),('[]',0,NULL);`);
 const client={query:async(sql,params)=>{statements.push(sql);if(failOn&&sql.includes(failOn))throw new Error('read failed');return db.query(sql,params);},release:()=>{}};
 const app=express();
 registerRosterCopyHr(app,{pool:{connect:async()=>client},key:()=>KEY,tables,batch:2});
 const listening=app.listen(0);
 t.after(async()=>{listening.close();await db.close();});
 const get=(key=KEY)=>fetch(`http://127.0.0.1:${listening.address().port}${RECORD_COPY_PATH}`,{headers:key?{'X-HR-Pulse-Key':key}:{}});
 return {db,get,statements};
}

test('nothing is given without the shared key',async t=>{
 const {get,statements}=await server(t);
 for(const key of ['', 'x'.repeat(40)])assert.equal((await get(key)).status,401);
 assert.equal(statements.length,0);
});

test('every record is sent once, with a total that ends the copy, in one read-only transaction',async t=>{
 const {get,statements}=await server(t);
 const response=await get();
 assert.equal(response.status,200);
 const lines=(await response.text()).trim().split('\n').map(JSON.parse);
 assert.deepEqual(lines[0],{table:'mis_salary_runs',columns:[['id','bigint'],['lines','jsonb'],['net','numeric(14,2)'],['saved_at','timestamp with time zone']]});
 const rows=lines.filter(line=>line.row).map(line=>line.row);
 assert.equal(rows.length,3);
 assert.match(rows[0],/12345678901\.25/);
 assert.match(rows[0],/2026-12-01T04:30:00\.123456\+00:00/);
 const last=lines.at(-1);
 assert.equal(last.done,true);
 assert.deepEqual(last.tables.mis_salary_runs,{rows:3,sum:rows.reduce(addToSum,0n).toString(16)});
 assert.deepEqual(last.tables.mis_salary_holds,{rows:0,sum:'0'});
 // A table this server has not made yet is left out, not an error.
 assert.equal('mis_salary_notices' in last.tables,false);
 assert.match(statements[0],/REPEATABLE READ READ ONLY/);
 assert.equal(statements.some(sql=>/\b(INSERT|UPDATE|DELETE|ALTER|DROP|CREATE)\b/.test(sql)),false);
});

test('a copy that fails half way is cut off, never ended normally',async t=>{
 const {get}=await server(t,{failOn:'FROM mis_salary_holds'});
 await assert.rejects(async()=>{const response=await get();assert.equal(response.status,200);await response.text();});
});

test('the total does not depend on the order of the records',()=>{
 assert.equal(['a','b','b'].reduce(addToSum,0n),['b','a','b'].reduce(addToSum,0n));
 assert.notEqual(['a','b'].reduce(addToSum,0n),['a','b','b'].reduce(addToSum,0n));
});

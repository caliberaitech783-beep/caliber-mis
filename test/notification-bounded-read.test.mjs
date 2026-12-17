import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
const start=server.indexOf('SELECT n.id,n.ticket_reference AS "ticketReference"'),end=server.indexOf('`,[login]',start);
const sql=server.slice(start,end);
test('bounded notification polling preserves the latest fifty joined results and recipient isolation',async t=>{
 assert.ok(start>=0&&end>start);
 const before=sql.replace('FROM (SELECT * FROM crm_notifications WHERE recipient_login=$1 ORDER BY created_at DESC,id DESC LIMIT 50) n','FROM crm_notifications n');assert.notEqual(before,sql);
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE TABLE crm_notifications(id BIGSERIAL PRIMARY KEY,recipient_login TEXT,ticket_reference TEXT,message TEXT,is_read BOOLEAN,created_at TIMESTAMPTZ);
 CREATE TABLE maintenance_requests(reference TEXT,site TEXT,door_number TEXT,requester_role TEXT);
 CREATE TABLE crm_tickets(reference TEXT,site TEXT,category TEXT);
 CREATE TABLE master_records(id BIGINT,master_name TEXT,record_data JSONB);
 CREATE TABLE employee_transfers(id BIGINT,record_data JSONB);CREATE TABLE cdir_deletion_requests(id BIGINT,record_data JSONB);
 CREATE INDEX crm_notifications_latest_idx ON crm_notifications(recipient_login,created_at DESC,id DESC);
 INSERT INTO crm_notifications(recipient_login,ticket_reference,message,is_read,created_at) SELECT CASE WHEN n%7=0 THEN 'other' ELSE 'site' END,CASE WHEN n%3=0 THEN 'MOVE' ELSE 'TICKET' END,'message-'||n,n%2=0,'2026-12-01'::timestamptz+(n/20)*interval '1 second' FROM generate_series(1,3000) n;
 INSERT INTO crm_tickets VALUES('TICKET','Sasti OC','Breakdown');
 INSERT INTO master_records VALUES(1,'Vehicle transfers','{"transferNo":"MOVE","destination":"Majri OC","door":"E56"}');`);
 for(const login of ['site','other','missing']){
  const expected=(await db.query(before,[login])).rows,actual=(await db.query(sql,[login])).rows;
  assert.deepEqual(actual,expected);assert.equal(actual.length,login==='missing'?0:50);
 }
 const first=(await db.query(sql,['site'])).rows[0];await db.query('UPDATE crm_notifications SET is_read=NOT is_read WHERE id=$1',[first.id]);
 assert.equal((await db.query(sql,['site'])).rows[0].isRead,!first.isRead,'no cached result hides read acknowledgement');
 assert.match(server,/CREATE INDEX IF NOT EXISTS crm_notifications_latest_idx ON crm_notifications \(recipient_login, created_at DESC, id DESC\)/);
});

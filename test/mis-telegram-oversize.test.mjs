import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {MIS_TELEGRAM_SCHEMA,OUTBOX_SET_ASIDE,OUTBOX_MESSAGE_MAX_CHARS,OUTBOX_MAX_CLAIMS} from '../server/routes/mis-telegram.mjs';

// 28 Dec 2026: one queued Telegram row too large to read stopped the live server at every start.
test('a queued Telegram message too large to send, or claimed again and again, is set aside before the queue is read',async()=>{
 const db=new PGlite();await db.exec(MIS_TELEGRAM_SCHEMA);
 const add=(key,message,extra={})=>db.query('INSERT INTO mis_telegram_outbox(event_key,chat_id,message,status,attempts,document,photo) VALUES($1,$2,$3,$4,$5,$6,$7)',
  [key,'1',message,extra.status||'pending',extra.attempts||0,extra.document||null,extra.photo||null]);
 await add('ok','hello',{document:Buffer.from('small file'),photo:JSON.stringify({kind:'card'})});
 await add('long','x'.repeat(OUTBOX_MESSAGE_MAX_CHARS+1));
 await add('stuck','hello',{status:'sending',attempts:OUTBOX_MAX_CLAIMS});
 await add('sent','x'.repeat(OUTBOX_MESSAGE_MAX_CHARS+1),{status:'sent'});
 await db.query(OUTBOX_SET_ASIDE);
 const rows=Object.fromEntries((await db.query('SELECT event_key,status,last_error FROM mis_telegram_outbox')).rows.map(row=>[row.event_key,row]));
 assert.equal(rows.ok.status,'pending');
 assert.equal(rows.long.status,'failed');assert.match(rows.long.last_error,/too large or never finished/);assert.match(rows.long.last_error,/text 100001 characters/);
 assert.equal(rows.stuck.status,'failed');
 assert.equal(rows.sent.status,'sent');
});

test('the queue is cleared of such rows before a row is claimed',()=>{
 const source=readFileSync(new URL('../server/routes/mis-telegram.mjs',import.meta.url),'utf8');
 assert.ok(source.indexOf('await pool.query(OUTBOX_SET_ASIDE)')>0);
 assert.ok(source.indexOf('await pool.query(OUTBOX_SET_ASIDE)')<source.indexOf('RETURNING *'));
});

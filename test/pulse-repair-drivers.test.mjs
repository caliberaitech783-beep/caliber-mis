import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {latestRepairDrivers} from '../server/routes/pulse-repair-drivers.mjs';

test('indexed driver lookup checks active batch ownership, site and shift before choosing a driver',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 await db.exec(`
   CREATE TABLE pulse_master_links(source_id text,local_id bigint,master_name text);
   INSERT INTO pulse_master_links VALUES ('17',81,'Equipment master'),('18',82,'Equipment master');
   CREATE TABLE mis_log_books(id bigint primary key,asset_id bigint,site text,book_type text,book_date date,deleted_at timestamp,data jsonb);
   CREATE TABLE mis_vlb_batches(id bigint primary key,deleted_at timestamp);
   INSERT INTO mis_vlb_batches VALUES (1,NULL),(2,now());
   CREATE TABLE mis_vlb_batch_fleet(logbook_id bigint,batch_id bigint);
   INSERT INTO mis_vlb_batch_fleet VALUES(4,2);
   INSERT INTO mis_log_books VALUES
     (1,81,'Sasti OC','vehicle',current_date-5,NULL,'{"employeeName":"Older"}'),
     (2,81,'Sasti OC','vehicle',current_date-4,NULL,'{"employeeName":" Ravi ","bookShiftCode":"S3"}'),
     (3,81,'Sasti OC','vehicle',current_date-4,NULL,'{"employeeName":"Earlier","bookShiftCode":"S1"}'),
     (4,81,'Sasti OC','vehicle',current_date-3,NULL,'{"employeeName":"Inactive link"}'),
     (5,81,'Sasti OC','vehicle',current_date-2,NULL,'{"employeeName":"Inactive owner","batchId":"2"}'),
     (6,81,'Majri OC','vehicle',current_date-1,NULL,'{"employeeName":"Other site"}'),
     (7,81,'Sasti OC','vehicle',current_date-1,NULL,'{"employeeName":" "}'),
     (8,82,'Sasti OC','equipment',current_date-1,NULL,'{"employeeName":"Operator"}');
 `);
 const read=ids=>latestRepairDrivers(db,ids,['Sasti OC']);
 assert.deepEqual(await read(['17']),[{id:'17',name:'Ravi'}]);
 assert.deepEqual(await read(['18']),[{id:'18',name:'Operator'}]);
 await db.exec('UPDATE mis_vlb_batches SET deleted_at=NULL WHERE id=2');
 assert.deepEqual(await read(['17']),[{id:'17',name:'Inactive owner'}]);
});

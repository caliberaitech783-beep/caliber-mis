// The master-data revision moves only when a master row really changes (server/services/master-revision.mjs).
// On the live database (17 Dec 2026) 98% of master write statements changed nothing, and each one made every
// server read every master again; batch opens and card auto-saves were slow all day because of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {MASTER_REVISION_SQL,MASTER_REVISION_TRIGGERS} from '../server/services/master-revision.mjs';
import {createMasterCache} from '../server/services/scan-master-cache.mjs';

// The schema as server.mjs leaves it: data_revisions, bump_data_revision, and an older database's statement trigger.
async function database(){
 const db=new PGlite();
 await db.exec(`CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT NOT NULL,record_data JSONB NOT NULL DEFAULT '{}');
  CREATE TABLE data_revisions(revision_key TEXT PRIMARY KEY,revision BIGINT NOT NULL DEFAULT 1,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
  INSERT INTO data_revisions(revision_key) VALUES('master-data');
  CREATE OR REPLACE FUNCTION bump_data_revision() RETURNS TRIGGER AS $$
  BEGIN
    INSERT INTO data_revisions (revision_key,revision,updated_at) VALUES (TG_ARGV[0],2,NOW())
      ON CONFLICT (revision_key) DO UPDATE SET revision=data_revisions.revision+1,updated_at=NOW();
    RETURN NULL;
  END;
  $$ LANGUAGE plpgsql;
  CREATE TRIGGER master_records_revision_trigger AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON master_records
    FOR EACH STATEMENT EXECUTE FUNCTION bump_data_revision('master-data');`);
 await db.exec(MASTER_REVISION_SQL);
 return db;
}
const revision=async db=>Number((await db.query("SELECT revision FROM data_revisions WHERE revision_key='master-data'")).rows[0].revision);

test('the master revision moves for real changes only',async t=>{
 const db=await database();t.after(()=>db.close());
 const triggers=(await db.query("SELECT tgname FROM pg_trigger WHERE tgrelid='master_records'::regclass AND NOT tgisinternal ORDER BY tgname")).rows.map(r=>r.tgname);
 assert.deepEqual(triggers,[...MASTER_REVISION_TRIGGERS].sort(),'the old statement trigger is replaced');
 const moves=async(label,sql,args,expected)=>{const before=await revision(db);await db.query(sql,args);assert.equal(await revision(db)-before,expected,label);};

 await moves('insert','INSERT INTO master_records(master_name,record_data) VALUES($1,$2)',['Equipment master',{door:'V1'}],1);
 await moves('insert of three rows in one statement',"INSERT INTO master_records(master_name,record_data) SELECT 'Delayed Reason',jsonb_build_object('delayedReason',r) FROM unnest(ARRAY['Rain','Blast','Shift change']) r",[],1);
 const id=(await db.query("SELECT id FROM master_records WHERE master_name='Equipment master'")).rows[0].id;
 // The Pulse master sync and the delay remark: statements that match nothing change nothing.
 await moves('update with the same data',"UPDATE master_records SET record_data=$1::jsonb WHERE id=$2 AND record_data IS DISTINCT FROM $1::jsonb",[{door:'V1'},id],0);
 await moves('insert that finds the reason already there',"INSERT INTO master_records(master_name,record_data) SELECT 'Delayed Reason',$1::jsonb WHERE NOT EXISTS(SELECT 1 FROM master_records WHERE master_name='Delayed Reason' AND lower(trim(record_data->>'delayedReason'))=lower(trim($2)))",[{delayedReason:'Rain'},'rain'],0);
 await moves('delete of nothing','DELETE FROM master_records WHERE id=-1',[],0);
 await moves('update of a row',"UPDATE master_records SET record_data=$1::jsonb WHERE id=$2 AND record_data IS DISTINCT FROM $1::jsonb",[{door:'V2'},id],1);
 await moves('delete of a row','DELETE FROM master_records WHERE id=$1',[id],1);
 await moves('truncate','TRUNCATE master_records',[],1);

 // Starting again (the schema block runs at every release that changes it) keeps exactly these triggers.
 await db.exec(MASTER_REVISION_SQL);
 assert.equal((await db.query("SELECT count(*)::int AS n FROM pg_trigger WHERE tgrelid='master_records'::regclass AND NOT tgisinternal")).rows[0].n,4);
});

test('a write that changes nothing keeps the masters in memory',async t=>{
 const db=await database();t.after(()=>db.close());
 for(let i=1;i<=20;i++)await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2)',['Equipment master',{door:'V'+i}]);
 let reads=0;const client={query:(sql,args)=>{if(/FROM master_records WHERE master_name=ANY/.test(sql)&&!sql.includes('md5'))reads++;return db.query(sql,args);}};
 const readMasters=createMasterCache(),names=['Equipment master'];
 const first=await readMasters(client,names);assert.equal(first.rows.length,20);assert.equal(reads,1);
 // What the live database did all day: the same data written back, a reason that was already there.
 for(let i=0;i<10;i++)await db.query("UPDATE master_records SET record_data=record_data WHERE id=$1 AND record_data IS DISTINCT FROM record_data",[1]);
 await db.query("INSERT INTO master_records(master_name,record_data) SELECT 'Delayed Reason','{}' WHERE false");
 const again=await readMasters(client,names);
 assert.equal(reads,1,'no reload after writes that changed nothing');
 assert.equal(again.masterRevision,first.masterRevision);
 // A real change is still seen at once.
 await db.query("UPDATE master_records SET record_data=$1 WHERE id=1",[{door:'V1 moved'}]);
 const changed=await readMasters(client,names);
 assert.equal(reads,2,'a real change reloads');
 assert.equal(changed.rows.find(row=>Number(row.id)===1).record_data.door,'V1 moved');
});

// Startup tests run the schema block of server.mjs on its own, so server.mjs holds this SQL as plain text.
test('server.mjs installs exactly the master revision SQL of master-revision.mjs',async()=>{
 const {readFileSync}=await import('node:fs');
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 const words=text=>text.replace(/\s+/g,' ').trim();
 assert.ok(words(server).includes(words(MASTER_REVISION_SQL)),'server.mjs and master-revision.mjs differ');
 assert.doesNotMatch(server,/CREATE TRIGGER master_records_revision_trigger/);
});

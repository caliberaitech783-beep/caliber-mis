// An open batch board refreshes every 10 seconds, and each refresh read the whole Equipment master from the
// database. The page read now keeps the list per master-data revision (server/rules/vlb-batch-stages.mjs).
// Rules held here: the kept list equals a direct read, any master change reloads it, a refresh with nothing
// changed does not read the master again, and only the page read uses the kept list.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {equipmentAssets} from '../server/rules/vlb-batch-stages.mjs';

test('the batch page keeps the Equipment master until a master changes',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE data_revisions(revision_key TEXT PRIMARY KEY,revision BIGINT NOT NULL DEFAULT 1,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
  INSERT INTO data_revisions(revision_key) VALUES('master-data');
  CREATE FUNCTION bump_data_revision() RETURNS TRIGGER AS $$ BEGIN UPDATE data_revisions SET revision=revision+1 WHERE revision_key=TG_ARGV[0];RETURN NULL;END;$$ LANGUAGE plpgsql;
  CREATE TRIGGER master_records_revision_trigger AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON master_records FOR EACH STATEMENT EXECUTE FUNCTION bump_data_revision('master-data');`);
 for(let i=1;i<=40;i++)await db.query('INSERT INTO master_records VALUES($1,$2,$3)',[i,i%5?'Equipment master':'Shift Master',JSON.stringify({door:'V'+i,category:i%2?'Vehicle':'Equipment',currentLocation:'Sasti OC'})]);
 let masterReads=0,statements=0;
 const client={query:(sql,args)=>{statements++;if(/FROM master_records/.test(sql))masterReads++;return db.query(sql,args);}};
 const byId=list=>[...list].sort((a,b)=>Number(a.id)-Number(b.id));
 const same=async label=>{const kept=await equipmentAssets(client,{kept:true}),direct=await equipmentAssets(client);assert.deepEqual(byId(kept),byId(direct),label);return kept;};

 let assets=await same('first read');
 assert.equal(assets.length,32);assert.ok(assets.every(asset=>typeof asset.id==='string'));
 masterReads=0;
 for(let i=0;i<5;i++)await equipmentAssets(client,{kept:true});
 assert.equal(masterReads,0,'five refreshes with nothing changed do not read the master');
 // A caller that changes its copy does not change the kept list.
 assets[0].door='changed by a caller';
 assert.notEqual((await equipmentAssets(client,{kept:true})).find(asset=>asset.id===assets[0].id).door,'changed by a caller');

 await db.query("UPDATE master_records SET record_data=record_data||'{\"door\":\"RENAMED\"}'::jsonb WHERE id=1");
 assets=await same('after a rename');assert.equal(assets.find(asset=>asset.id==='1').door,'RENAMED');
 await db.query("INSERT INTO master_records VALUES(101,'Equipment master','{\"door\":\"NEW\"}')");
 assets=await same('after a new machine');assert.equal(assets.length,33);
 await db.query('DELETE FROM master_records WHERE id=2');
 assets=await same('after a machine was removed');assert.equal(assets.length,32);
 // A change to another master also reloads: the revision covers every master, so nothing stale can be kept.
 masterReads=0;await db.query("UPDATE master_records SET record_data=record_data WHERE id=5");
 await equipmentAssets(client,{kept:true});assert.equal(masterReads,1);

 // The off switch reads directly every time.
 process.env.MIS_BATCH_PAGE_KEPT_MASTERS='false';
 try{masterReads=0;await equipmentAssets(client,{kept:true});await equipmentAssets(client,{kept:true});assert.equal(masterReads,2);}
 finally{delete process.env.MIS_BATCH_PAGE_KEPT_MASTERS;}
 // Without `kept` (locks, saves, close) the master is read inside the caller's own transaction, every time.
 masterReads=0;await equipmentAssets(client);await equipmentAssets(client);assert.equal(masterReads,2);
});

test('only the batch page read uses the kept Equipment master',()=>{
 const route=readFileSync(new URL('../server/routes/vlb-batches.mjs',import.meta.url),'utf8');
 const stages=readFileSync(new URL('../server/rules/vlb-batch-stages.mjs',import.meta.url),'utf8');
 assert.match(route,/async function details\(client,batch,req,\{kept=false,fork=null,timer=null,pageInputs=\{\}\}=\{\}\)\{[\s\S]*?equipmentAssets\(db,\{kept\}\)/,'the page builder takes the kept list only when told to');
 assert.equal(route.split('{kept:true').length-1,1,'and only one caller tells it to');
 assert.match(route,/const readBatchPage=async\(req,build=details\)=>\{[\s\S]{0,400}?const timer=createPageTimer\(\),db=await timer\.step\('connection',pool\.connect\(\)\);\s*try\{const page=await build\(db,await timer\.step\('batch',visible\(db,req\.params\.id,req\)\),req,\{kept:true,fork:pageFork\(pool\),timer\}\);/,'the page read outside a transaction');
 assert.equal(stages.split('kept:true').length-1,0,'no lock, save or close step uses the kept list');
});

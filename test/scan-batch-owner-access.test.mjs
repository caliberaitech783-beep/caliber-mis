import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {allowedScanBatches,requireLogBookSite,logBookSiteScope,scanDeletionAllowed} from '../shared/log-book-access.mjs';
const previousRule=async(client,_scope,login)=>(await client.query("SELECT b.id FROM mis_scan_batches b LEFT JOIN mis_scan_cards c ON c.batch_id=b.id GROUP BY b.id HAVING b.created_by=$1 AND bool_and(COALESCE(c.status,'queued')<>'posted')",[login])).rows.map(row=>row.id);

test('card deletion follows the confirmed batch site, not uploader ownership or another card OCR location',()=>{
 const scope=logBookSiteScope({role:'normal',site:'Dudhichua OB'});
 assert.equal(scanDeletionAllowed(scope,{created_by:'another-user',expected_context:{location:'Dudhichua OB'}}),true);
 assert.equal(scanDeletionAllowed(scope,{created_by:'same-user',expected_context:{location:'Jayant OC'}}),false);
 assert.equal(scanDeletionAllowed(scope,{created_by:'same-user',expected_context:{}}),false);
});

test('owner access never exposes known out-of-scope cards during partial posting',async t=>{
 const db=new PGlite();
 try{
  await db.exec('CREATE TABLE mis_scan_batches(id TEXT PRIMARY KEY,created_by TEXT NOT NULL);CREATE TABLE mis_scan_cards(id SERIAL PRIMARY KEY,batch_id TEXT,status TEXT,draft JSONB)');
  const scope=logBookSiteScope({role:'normal',site:'Majri OC'});
  const add=async(id,owner,cards)=>{await db.query('INSERT INTO mis_scan_batches VALUES($1,$2)',[id,owner]);for(const card of cards)await db.query('INSERT INTO mis_scan_cards(batch_id,status,draft) VALUES($1,$2,$3)',[id,card.status,JSON.stringify(card.draft||{})])};
  await add('affected','owner',[...Array.from({length:21},()=>({status:'posted',draft:{location:'Dudhichua East OC'}})),...Array.from({length:48},()=>({status:'queued'}))]);
  await add('empty','owner',[]);
  await add('in-scope','other',[{status:'posted',draft:{location:'Majri OB'}}]);
  await add('completed-outside','owner',[{status:'posted',draft:{location:'Dudhichua East OC'}}]);
  await add('mixed-other','other',[{status:'posted',draft:{location:'Majri OC'}},{status:'reading'}]);
  await add('all-in-scope','owner',[{status:'posted',draft:{location:'Majri OC'}}]);
  await t.test('partially posted out-of-scope batch remains inaccessible',async()=>{assert.equal((await previousRule(db,scope,'owner')).includes('affected'),false);assert.equal((await allowedScanBatches(db,scope,'owner')).includes('affected'),false)});
  await t.test('owner remains blocked through every out-of-scope card-save transition',async()=>{
   for(let posted=22;posted<69;posted++){await db.query("UPDATE mis_scan_cards SET status='posted',draft=$1 WHERE batch_id='affected' AND id=(SELECT min(id) FROM mis_scan_cards WHERE batch_id='affected' AND status<>'posted')",[JSON.stringify({location:'Dudhichua East OC'})]);assert.equal((await allowedScanBatches(db,scope,'owner')).includes('affected'),false,'lost access after '+posted+' saved cards')}
  });
  await t.test('completed out-of-scope batches no longer use the unfinished-owner exception',async()=>{await db.query("UPDATE mis_scan_cards SET status='posted',draft=$1 WHERE batch_id='affected'",[JSON.stringify({location:'Dudhichua East OC'})]);assert.equal((await allowedScanBatches(db,scope,'owner')).includes('affected'),false);assert.equal((await allowedScanBatches(db,scope,'owner')).includes('completed-outside'),false)});
  await t.test('empty batches and fully in-scope completed batches remain accessible',async()=>{const ids=await allowedScanBatches(db,scope,'owner');for(const id of ['empty','in-scope','all-in-scope'])assert.equal(ids.includes(id),true,id)});
  await t.test('a different user cannot inherit owner access to incomplete mixed-site cards',async()=>{assert.equal((await allowedScanBatches(db,scope,'viewer')).includes('mixed-other'),false);assert.equal((await allowedScanBatches(db,scope,'viewer')).includes('empty'),false)});
  await t.test('card saving still rejects locations outside the assigned sites',()=>{assert.throws(()=>requireLogBookSite(scope,'Dudhichua East OC'),{status:403});assert.doesNotThrow(()=>requireLogBookSite(scope,'Majri OB'))});
  await t.test('unassigned users remain blocked and all-sites users keep their normal scope',async()=>{assert.deepEqual(await allowedScanBatches(db,{sites:[]},'owner'),[]);assert.equal(await allowedScanBatches(db,{sites:null},'owner'),null)});
  await t.test('the preview lookup agrees with full batch authorization',async()=>{
   const ids=['affected','completed-outside','empty','in-scope','all-in-scope','mixed-other','missing'];
   for(const login of ['owner','viewer']){
    const all=await allowedScanBatches(db,scope,login);
    for(const id of ids)assert.deepEqual(await allowedScanBatches(db,scope,login,id),all.filter(allowed=>allowed===id));
   }
  });
 }finally{await db.close()}
});

test('a request about one scan entry or card checks that entry alone; only the history download reads every entry',async()=>{
 const {readFile}=await import('node:fs/promises');
 const route=await readFile(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');
 const gate=route.slice(route.indexOf('if(req.logBookScope.sites!==null&&req.params.id){'),route.indexOf("if(req.body?.draft?.location&&req.body.action!=='reject')"));
 assert.ok(gate.length>0,'the per-entry gate exists');
 assert.match(gate,/req\.allowedSiteBatches=uuid\(batchId\)\?await allowedScanBatches\(pool,req\.logBookScope,req\.session\.login\|\|req\.session\.name,batchId\):\[\]/,'one entry is checked with the narrow read');
 assert.match(gate,/\}else if\(\/\^\\\/api\\\/scan-history\\\.csv\\\/\?\$\/i\.test\(req\.path\)\)req\.allowedSiteBatches=await allowedScanBatches\(pool,req\.logBookScope,req\.session\.login\|\|req\.session\.name\);/,'only the history download still gets every allowed entry (the list: test/scan-entry-list-cost.test.mjs)');
 assert.equal(gate.split('allowedScanBatches(').length-1,2,'no other whole-table read in the gate');
 assert.match(gate,/return res\.status\(403\)\.json\(\{error:'This scan batch is not assigned to your site or region\.'\}\)/);
});

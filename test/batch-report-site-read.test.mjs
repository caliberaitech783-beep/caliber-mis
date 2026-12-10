import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {SITE_ALIASES,canonicalSiteName} from '../shared/site-location.mjs';
import {siteSqlSpellings,normalizedSiteSql} from '../shared/site-location-sql.mjs';
import {batchLmvRecords} from '../server/rules/vlb-batch-stages.mjs';

test('SQL site narrowing preserves every canonical alias and excludes other sites',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 const names=[...SITE_ALIASES.keys(),'Sasti OC','Sasti ( 2nd )','Dhoptala OC (2nd)','Dudhichua East OC','  JAYANT   OC ','Unknown Site',null];
 for(const site of ['Sasti OC','Jayant OB','Dudhichua East OC','Dhoptala OC (2nd)','Unknown Site']){
  const rows=(await db.query(`SELECT name FROM unnest($1::text[]) name WHERE ${normalizedSiteSql('name')}=ANY($2::text[])`,[names,siteSqlSpellings([site])])).rows;
  assert.deepEqual(rows.map(row=>row.name),names.filter(name=>canonicalSiteName(name)===canonicalSiteName(site)),site);
 }
});

test('batch LMV reads keep only their site, aliases and shift, excluding deleted cards',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE mis_log_books(id INT,book_no TEXT,book_type TEXT,book_date DATE,deleted_at TIMESTAMPTZ,data JSONB,revision INT)');
 for(const [id,location,shift,deleted] of [[1,'Sasti II','S1',false],[2,'Sasti OC','S1',false],[3,'Jayant OC','S1',false],[4,'Sasti OB','S2',false],[5,'Sasti OC','S1',true]]){
  await db.query('INSERT INTO mis_log_books VALUES($1,$2,$3,$4,$5,$6,1)',[id,'LMV/'+id,'lmv','2026-12-01',deleted?'2026-12-02':null,{location,bookDate:'2026-12-01',bookShiftCode:shift}]);
 }
 const queries=[],client={query:(sql,args)=>{queries.push({sql,args});return db.query(sql,args)}};
 const result=await batchLmvRecords(client,{site:'Sasti OC',report_date:'2026-12-01',shift:'S1'});
 assert.deepEqual(result.map(row=>row.id),[1,2]);
 const read=queries.find(query=>query.sql.includes("book_type='lmv'"));
 assert.ok(read.args[1].includes('sasti ii'));assert.ok(!read.args[1].includes('jayant ob'));
});

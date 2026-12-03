// Ready report pieces (owner, 3 Dec 2026): each mine-day of a report is built at 4 a.m. and kept packed in
// mis_report_pieces, with a fingerprint of the cards it was built from, so an open reads it instead of the cards.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {REPORT_PIECES_SCHEMA,reportPrebuildEnabled,readPieces,writePieces,unpackPiece,purgePieces,pieceKey,readPieceFingerprints} from '../server/services/report-pieces.mjs';
import {rowSecurityPool,rowSecurityContext,initializeRowSecurity} from '../server/services/row-security.mjs';

async function database(t){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(REPORT_PIECES_SCHEMA);
 return {query:(...args)=>db.query(...args)};
}
const day=(site,date,value,extra={})=>({site,date,fingerprint:'fp-'+site+'-'+date,value,rows:value.length,buildMs:12,...extra});

test('writePieces then readPieces returns the same value and fingerprint',async t=>{
 const client=await database(t);
 const value=[{card:1,door:'V101',trips:[{loading:'06:00'}]},{card:2,door:'V102',trips:[]}];
 const written=await writePieces(client,'logbooks',[day('Sasti OC','2026-11-25',value)]);
 assert.equal(written.written,1);
 assert.ok(written.bytes>0,'the packed size is reported');
 const pieces=await readPieces(client,{family:'logbooks',from:'2026-11-25',to:'2026-11-25'});
 const piece=pieces.get(pieceKey('Sasti OC','2026-11-25'));
 assert.equal(piece.fingerprint,'fp-Sasti OC-2026-11-25');
 assert.deepEqual(unpackPiece(piece.piece),value);
});

test('writing the same mine-day again replaces it',async t=>{
 const client=await database(t);
 await writePieces(client,'logbooks',[day('Sasti OC','2026-11-25',[{card:1}])]);
 await writePieces(client,'logbooks',[day('Sasti OC','2026-11-25',[{card:1},{card:9}],{fingerprint:'fp-new'})]);
 const pieces=await readPieces(client,{family:'logbooks',from:'2026-11-25',to:'2026-11-25'});
 assert.equal(pieces.size,1);
 const piece=pieces.get(pieceKey('Sasti OC','2026-11-25'));
 assert.equal(piece.fingerprint,'fp-new');
 assert.deepEqual(unpackPiece(piece.piece),[{card:1},{card:9}]);
});

test('readPieces keeps only the dates, family and scope asked',async t=>{
 const client=await database(t);
 await writePieces(client,'logbooks',[day('Sasti OC','2026-11-24',[1]),day('Sasti OC','2026-11-25',[2]),day('Jayant OC','2026-11-26',[3]),day('Jayant OC','2026-11-27',[4])]);
 await writePieces(client,'manpower',[day('Sasti OC','2026-11-25',[5])]);
 await writePieces(client,'logbooks',[day('Sasti OC','2026-11-25',[6],{scope:'site:sasti ob'})]);
 const pieces=await readPieces(client,{family:'logbooks',from:'2026-11-25',to:'2026-11-26'});
 assert.deepEqual([...pieces.keys()].sort(),[pieceKey('Jayant OC','2026-11-26'),pieceKey('Sasti OC','2026-11-25')]);
 assert.deepEqual(unpackPiece(pieces.get(pieceKey('Sasti OC','2026-11-25')).piece),[2],'the all-sites piece, not the scoped one');
 const scoped=await readPieces(client,{family:'logbooks',scope:'site:sasti ob',from:'2026-11-25',to:'2026-11-25'});
 assert.deepEqual(unpackPiece(scoped.get(pieceKey('Sasti OC','2026-11-25')).piece),[6]);
});

test('purgePieces deletes the family’s rows before the date',async t=>{
 const client=await database(t);
 await writePieces(client,'logbooks',[day('Sasti OC','2026-10-01',[1]),day('Sasti OC','2026-10-19',[2]),day('Sasti OC','2026-10-20',[3])]);
 await writePieces(client,'manpower',[day('Sasti OC','2026-10-01',[4])]);
 assert.equal(await purgePieces(client,{family:'logbooks',before:'2026-10-20'}),2);
 assert.deepEqual([...(await readPieces(client,{family:'logbooks',from:'2026-09-01',to:'2026-12-31'})).keys()],[pieceKey('Sasti OC','2026-10-20')]);
 assert.equal((await readPieces(client,{family:'manpower',from:'2026-09-01',to:'2026-12-31'})).size,1,'other families are kept');
});

test('REPORT_PREBUILD=0 turns the ready pieces off',()=>{
 assert.equal(reportPrebuildEnabled({}),true);
 assert.equal(reportPrebuildEnabled({REPORT_PREBUILD:'1'}),true);
 assert.equal(reportPrebuildEnabled({REPORT_PREBUILD:'0'}),false);
});

test('a site login reads only its own sites’ pieces',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE ROLE mis_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
 GRANT CREATE,USAGE ON SCHEMA public TO mis_app;GRANT CREATE ON DATABASE postgres TO mis_app;
 SET ROLE mis_app;CREATE TABLE mis_log_books(id SERIAL PRIMARY KEY,site TEXT NOT NULL);`);
 const native={query:(...args)=>db.query(...args),connect:async()=>({query:(...args)=>db.query(...args),release(){}})};
 await initializeRowSecurity(native,{enabled:true});
 await writePieces(native,'logbooks',[day('Sasti OC','2026-11-25',[1]),day('Jayant OC','2026-11-25',[2])]);
 const pool=rowSecurityPool(native,{enabled:true,resolveScope:async req=>req.scope});
 const request=(scope,task)=>new Promise((resolve,reject)=>rowSecurityContext({securitySession:{login:'user'},scope},null,()=>Promise.resolve().then(task).then(resolve,reject)));
 const seen=await request({sites:['sasti ob']},()=>readPieces(pool,{family:'logbooks',from:'2026-11-25',to:'2026-11-25'}));
 assert.deepEqual([...seen.keys()],[pieceKey('Sasti OC','2026-11-25')]);
 const flags=(await db.query("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='mis_report_pieces'::regclass")).rows[0];
 assert.deepEqual(flags,{relrowsecurity:true,relforcerowsecurity:true});
});

// The 4 a.m. run compares fingerprints only; it does not read every packed piece of 45 days to do so.
test('readPieceFingerprints gives the fingerprint of each stored mine-day of the dates, family and scope, without the piece',async t=>{
 const client=await database(t);
 await writePieces(client,'logbooks',[day('Sasti OC','2026-11-24',[1]),day('Sasti OC','2026-11-25',[2]),day('Jayant OC','2026-11-26',[3])]);
 await writePieces(client,'manpower',[day('Sasti OC','2026-11-25',[5],{fingerprint:'other family'})]);
 await writePieces(client,'logbooks',[day('Sasti OC','2026-11-25',[6],{scope:'site:sasti ob',fingerprint:'scoped'})]);
 const found=await readPieceFingerprints(client,{family:'logbooks',from:'2026-11-25',to:'2026-11-26'});
 assert.deepEqual([...found].sort(),[[pieceKey('Jayant OC','2026-11-26'),'fp-Jayant OC-2026-11-26'],[pieceKey('Sasti OC','2026-11-25'),'fp-Sasti OC-2026-11-25']]);
});

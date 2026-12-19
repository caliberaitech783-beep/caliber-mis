import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createMasterCache,MASTER_SQL} from '../server/services/scan-master-cache.mjs';

function fakeClient(state){
  return {calls:[],async query(sql,args){this.calls.push(sql.includes('data_revisions')?'revision':'masters');
    if(sql.includes('data_revisions')){if(state.noRevision)throw Error('relation "data_revisions" does not exist');return {rows:[{revision:String(state.revision)}]};}
    assert.equal(sql,MASTER_SQL);return {rows:state.rows.map(r=>({...r}))};}};
}
const rows=[{id:1,master_name:'Employee master',record_data:{name:'A'}},{id:2,master_name:'Equipment master',record_data:{door:'V1'}}];

test('the master lists are read once per master-data revision and reread when masters change',async()=>{
  const state={revision:7,rows},client=fakeClient(state),read=createMasterCache();
  assert.deepEqual((await read(client,['Employee master','Equipment master'])).rows,rows);
  assert.deepEqual((await read(client,['Equipment master','Employee master'])).rows,rows);
  assert.deepEqual(client.calls,['revision','masters','revision']);
  state.revision=8;state.rows=[...rows,{id:3,master_name:'Employee master',record_data:{name:'B'}}];
  assert.equal((await read(client,['Employee master','Equipment master'])).rows.length,3);
  assert.deepEqual(read.stats(),{hits:1,loads:2,cached:1});
});

test('callers that replace a row\'s record_data do not change the shared copy',async()=>{
  const client=fakeClient({revision:1,rows}),read=createMasterCache();
  const first=(await read(client,['Equipment master'])).rows;first[1].record_data={...first[1].record_data,cardAliases:['X']};
  assert.equal((await read(client,['Equipment master'])).rows[1].record_data.cardAliases,undefined);
});

test('readers that arrive together share one load',async()=>{
  let release;const gate=new Promise(r=>release=r);let loads=0;
  const client={async query(sql){if(sql.includes('data_revisions'))return {rows:[{revision:'3'}]};loads++;await gate;return {rows};}};
  const read=createMasterCache();const all=Promise.all([read(client,['Employee master']),read(client,['Employee master']),read(client,['Employee master'])]);
  await new Promise(r=>setImmediate(r));release();await all;assert.equal(loads,1);
});

test('without a revision table the lists are read directly and never kept',async()=>{
  const state={noRevision:true,rows},client=fakeClient(state),read=createMasterCache();
  await read(client,['Employee master']);await read(client,['Employee master']);
  assert.deepEqual(client.calls,['revision','masters','revision','masters']);
});

test('a failed load is not kept',async()=>{
  let fail=true;const client={async query(sql){if(sql.includes('data_revisions'))return {rows:[{revision:'1'}]};if(fail){fail=false;throw Error('connection lost');}return {rows};}};
  const read=createMasterCache();await assert.rejects(read(client,['Employee master']),/connection lost/);
  assert.equal((await read(client,['Employee master'])).rows.length,2);
});

test('card reading and the scan-entry read use the shared master copy',()=>{
  const source=readFileSync(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');
  assert.match(source,/const masters=scanMastersForBook\(\(await readScanMasters\(pool,MASTER_NAMES\)\)\.rows,batch\);/);
  assert.match(source,/matchingMasters\?\?=scanMastersForBook\(\(await readScanMasters\(db,MASTER_NAMES\)\)\.rows,batch\);/);
});

test('automatic saving reads only the selected employee and shift IDs and reuses the equipment snapshot before its transaction',async()=>{
 const {readFile}=await import('node:fs/promises');
 const route=await readFile(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');
 const reader=route.slice(route.indexOf('const readScanIssueMasters='),route.indexOf('const scanIssueOptions='));
 assert.match(reader,/SELECT id,master_name FROM master_records WHERE id=\$1::bigint/);
 assert.doesNotMatch(reader,/readScanMasters\(pool,MASTER_NAMES\)/);
 assert.match(route,/masters\.equipmentRows\.concat\(issueMasters\)/);
 const options=route.slice(route.indexOf('const scanIssueOptions='),route.indexOf('const liveCards='));
 assert.doesNotMatch(options,/MASTER_SQL|readScanMasters/,'no master read while the save transaction is open');
 const save=route.slice(route.indexOf("app.post('/api/scan-cards/:id/auto-save'"));
 assert.match(save,/\[prefetched,issueMasters,masters\]=initial\.status==='posted'\?\[\]:await Promise\.all\(/);
 assert.ok(save.indexOf('readScanIssueMasters(initial.draft?.employeeId)')>0&&save.indexOf('readScanIssueMasters(initial.draft?.employeeId)')<save.indexOf('pool.connect()'),'masters are read before the connection is taken');
 assert.ok(save.indexOf('readSaveEquipment()')>0&&save.indexOf('readSaveEquipment()')<save.indexOf('pool.connect()'),'the equipment lists are read before the connection is taken');
});

test('save membership keeps every shift and the same legacy employee fallback',async t=>{
 const {PGlite}=await import('@electric-sql/pglite');
 const db=new PGlite();t.after(()=>db.close());
 const route=readFileSync(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');
 const body=route.split('const readScanIssueMasters=async employeeId=>{')[1].split(/\r?\n };/)[0];
 const read=new Function('pool','return async employeeId=>{'+body+'}')(db);
 await db.exec("CREATE TABLE master_records(id bigint PRIMARY KEY, master_name text); INSERT INTO master_records VALUES(1,'Shift Master'),(2,'Shift Master'),(3,'Users & employees'),(4,'Employee master'),(5,'ERP Employee master')");
 const ids=async id=>(await read(id)).map(r=>Number(r.id)).sort();
 assert.deepEqual(await ids('3'),[1,2,3]);
 await db.exec("INSERT INTO master_records VALUES(6,'C-Dir Employee master')");
 assert.deepEqual(await ids(3),[1,2]);
 for(const id of [4,5,6])assert.deepEqual(await ids(id),[1,2,id]);
 for(const id of [null,'','x','9999999999999999999'])assert.deepEqual(await ids(id),[1,2]);
});

test('save equipment reuses only identical inputs, keeping people and LMV selection separate',async()=>{
 const route=readFileSync(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');
 const code=route.slice(route.indexOf('let lastSaveEquipment;'),route.indexOf('// A trip card can be saved only while'));
 const {equipmentAliasAttacher}=await import('../shared/equipment-aliases.mjs');
 let masterRevision='9',moves=[],aliases=[],reads=0;
 const pool={query:async sql=>({rows:sql.includes('to_regclass')?[{present:true}]:sql.includes('SELECT a.*')?aliases:[]})};
 const rows=[{id:2,master_name:'Equipment master',record_data:{door:'V2',site:'East'}}];
 const {read,issues}=new Function('pool','readScanMasters','readTransferHistory','equipmentAliasAttacher','attachTransferHistory','scanEquipmentMasters','isLmvScan','scanMastersForBook','assetBookKind',code+';return {read:readSaveEquipment,issues:scanIssueOptions}')(
  pool,async()=>({masterRevision,rows}),async()=>{reads++;return moves},equipmentAliasAttacher,a=>a,()=>[],b=>b.lmv,(list,b)=>b.lmv?list.filter(r=>r.master_name!=='Equipment master'):list,()=>'vehicle');
 const a=await read();assert.equal(await read(),a);assert.equal(reads,2);
 const options=(id,lmv=false)=>issues(pool,{lmv},rows.concat({master_name:'Employee master',id}),a.attach,a.assets);
 const first=await options(51),second=await options(52);
 assert.equal(first.assets.length,1);assert.equal(second.assets,first.assets);
 assert.deepEqual(second.employees,[{id:'52'}]);assert.deepEqual((await options(53,true)).assets,[]);
 moves=[{temporary:true,from:'West'}];const b=await read();assert.notEqual(b,a);
 aliases=[{status:'suspended',equipment_id:2,written_key:'V3'}];const c=await read();assert.notEqual(c,b);
 masterRevision='10';assert.notEqual(await read(),c);
 masterRevision=null;assert.notEqual(await read(),await read());
});

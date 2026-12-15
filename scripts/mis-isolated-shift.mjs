import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import net from 'node:net';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import {initializeRowSecurity,rowSecurityContext,rowSecurityPool,currentRequest} from '../server/services/row-security.mjs';
import {installWorkPriority} from '../server/services/mis-priority.mjs';

const cycles=process.argv.includes('--cycles')?20:0;
const backlog=process.argv.includes('--backlog');
const small=process.argv.includes('--smoke');
const users=small?2:10, rounds=small?2:3;
async function seed(db,day){
 // 50 days x 10 sites. Keep history outside the working fleet.
 await db.query(`INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by)
 SELECT 'H'||n,'vehicle',dt,location,asset,
 jsonb_build_object('location',location,'assetId',asset::text,'bookDate',dt::text,
 'cardShift',CASE WHEN n<=${backlog?3400:cycles?0:20} THEN 'I' ELSE 'II' END,'employeeId',(asset+1000000)::text,'scanCardNumber','H'||n,
 'trips',jsonb_build_array(jsonb_build_object('loadingTime','08:10','unloadingTime','08:30','tripCount',1))),
 gen_random_uuid(),'history'
 FROM (SELECT n,$1::date-((n-1)/3400) dt,CASE WHEN n%10=0 THEN 'Sasti OC' ELSE 'Site '||(n%10) END location,
 200000+n%3400 asset FROM generate_series(1,170000) n) h`,[day]);
 await db.query(`INSERT INTO mis_scan_batches(id,name,kind,created_by,expected_context,created_at)
 SELECT md5('history'||n)::uuid,'History '||n,'vehicle','test',
 jsonb_build_object('location',CASE WHEN n%10=0 THEN 'Sasti OC' ELSE 'Site '||(n%10) END,
 'bookDate',($1::date-1-(n-1)/60)::text,'cardShift','I'),now()-interval '1 day'*(1+(n-1)/60)
 FROM generate_series(1,2900) n`,[day]);
 await db.query(`INSERT INTO mis_scan_cards(id,batch_id,ordinal,filename,image,image_hash,draft,status,created_at)
 SELECT gen_random_uuid(),id,k,'history.png','x',md5(id::text||k),expected_context||jsonb_build_object('assetId',200000+k,'aFormNo',k),
 'review',created_at FROM mis_scan_batches CROSS JOIN generate_series(1,40) k WHERE created_by='test' AND name LIKE 'History %'`);
 // Model occupied batch tables as well as card counts. Two cards at this
 // site are unlinked in the open shift, so reopen must attach and audit both.
 await db.query(`INSERT INTO mis_vlb_batches(id,name,site,book_date,shift,sequence,created_by,closed_at,request_key,stage)
 SELECT md5(site||book_date::text)::uuid,'History II '||site||book_date::text,site,book_date,'S2',1,'history',now(),gen_random_uuid(),'closed'
 FROM (SELECT DISTINCT site,book_date FROM mis_log_books WHERE created_by='history') b`);
 await db.query(`INSERT INTO mis_vlb_batch_entries(batch_id,logbook_id,snapshot)
 SELECT md5(site||book_date::text)::uuid,id,to_jsonb(l) FROM mis_log_books l
 WHERE created_by='history' AND data->>'cardShift'='II' ORDER BY id LIMIT 121000`);
 await db.query(`INSERT INTO mis_vlb_batch_audit(batch_id,actor,action,detail)
 SELECT batch_id,'history','card_added',jsonb_build_object('logbookId',logbook_id)
 FROM mis_vlb_batch_entries CROSS JOIN generate_series(1,2) k LIMIT 219000`);
 await db.query('ANALYZE');
}
const times={},queries=new Map();

// pg-pool can resolve end() after removing its last client from the pool,
// before the final TCP close. Keep the fixture alive until every client ends.
function fixturePool(options){
 const pool=new pg.Pool(options);
 const connections=new Set();
 pool.on('connect',client=>{
  const closed=new Promise(resolve=>client.once('end',resolve));
  connections.add(closed);
  closed.then(()=>connections.delete(closed));
 });
 pool.drainFixture=async()=>{
  let timer;
  try{
   await Promise.race([
    (async()=>{await pool.end();await Promise.all([...connections])})(),
    new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Benchmark connections did not drain')),15000)})
   ]);
  }finally{clearTimeout(timer)}
 };
 return pool;
}
export async function runShift(shift){
 const socket=net.createServer();
 await new Promise(r=>socket.listen(0,'127.0.0.1',r));
 const port=socket.address().port;
 await new Promise(r=>socket.close(r));
 const password=randomUUID().replaceAll('-','');
 const databaseDir=await mkdtemp(join(tmpdir(),'mis-load-'));
 const config={port,user:'bench_admin',password};
 const server=new EmbeddedPostgres({...config,databaseDir,persistent:true,authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],onLog:()=>{},onError:console.error});
 await server.initialise();await server.start();
 const opts={...config,host:'127.0.0.1',database:'postgres',ssl:false,connectionTimeoutMillis:10000};
 const admin=new pg.Client(opts);
 const db=fixturePool({...opts,user:'bench_app',max:30});
 try{
  await admin.connect();
  await admin.query("CREATE ROLE bench_app LOGIN PASSWORD '"+password+"'; GRANT CREATE ON DATABASE postgres TO bench_app; GRANT CREATE ON SCHEMA public TO bench_app");
  db.exec=db.query.bind(db);db.close=async()=>{};
  const pool=fixturePool({...opts,user:'bench_app',max:30});
  let progress;
  try{
   pool.on('connect',c=>{
    const original=c.query.bind(c);
    c.query=(q,...args)=>{
     const req=currentRequest(),begin=performance.now(),result=original(q,...args);
     const capture=process.argv.includes('--profile-scan')? /^\/api\/scan-batches\/[^/?]+$/.test(req?.originalUrl??'')&&req.method==='GET':req?.originalUrl?.endsWith('/auto-save');
     if(capture&&result?.then){
      const key=String(q?.text??q).replace(/\s+/g,' ').slice(0,100);
      result.then(()=>{const item=queries.get(key)??{key,count:0,ms:0};item.count++;item.ms+=performance.now()-begin;queries.set(key,item)},()=>{});
     }
     return result;
    };
   });
   installWorkPriority(pool,{request:currentRequest});
   progress=setInterval(async()=>{try{console.error('local activity',(await admin.query("SELECT state,wait_event,left(query,50) operation FROM pg_stat_activity WHERE datname='postgres' AND state<>'idle' AND pid<>pg_backend_pid() LIMIT 4")).rows)}catch{}},20000);progress.unref();
   const postgres={db,pool:rowSecurityPool(pool,{enabled:true,resolveScope:async()=>({sites:['Sasti OC']})}),secure:()=>initializeRowSecurity(db,{enabled:true}),context:rowSecurityContext,async prepare(day){
    await db.query('CREATE INDEX IF NOT EXISTS mis_log_books_active_asset_date_idx ON mis_log_books(book_type,asset_id,book_date,id) WHERE deleted_at IS NULL');
    if(!small)await seed(db,day);
    await db.query('ANALYZE mis_log_books');
    console.error((await db.query('SELECT (SELECT count(*) FROM mis_scan_cards) cards,(SELECT count(*) FROM mis_log_books) books,(SELECT count(*) FROM mis_vlb_batch_entries) entries,(SELECT count(*) FROM mis_vlb_batch_audit) audits')).rows);
    queries.clear();
   }};
   await shift(2,{CARDS:users*rounds+2,postgres,benchmark:async({call,B,cards,entryId,readyToClose,books})=>{
    await books.initialize();await books.initializeBatchPages?.();
    const scan='/api/scan-batches/'+entryId;
    const act=async(i,name,path,body)=>{
     const start=performance.now();
     const r=await call(path,body?'POST':'GET',body,{'x-bench-user':'test-'+i});
     assert.equal(r.status,200,name+' '+JSON.stringify(r.data).slice(0,250));
     (times[name]??=[]).push(performance.now()-start);
     return r.data;
    };
    const saved=[];
    for(let round=0;round<rounds;round++){
     await Promise.all(Array.from({length:users},async(_,i)=>{
      const card=cards[2+round*users+i],url='/api/scan-cards/'+card.id+'/auto-save';
      await act(i,'list','/api/scan-batches');
      await act(i,'scan',scan);
      await act(i,'open',B);
      const start=performance.now(),body={revision:card.revision,deferArchive:true};
      const posted=await act(i,'save',url,body);
      assert.equal(posted.status,'posted');
      saved.push(posted.record);
      await act(i,'refresh',scan+'?progress=1&afterSave=1');
      (times.next??=[]).push(performance.now()-start);
      const retry=await act(i,'retry',url,body);
      assert.equal(retry.record.id,posted.record.id);
      await act(i,'report',B+'?view=report');
     }));
     console.error('round',round+1);
    }
    assert.equal(new Set(saved.map(x=>x.id)).size,users*rounds);
    console.error([...queries.values()].sort((a,b)=>b.ms-a.ms).slice(0,10));
    await readyToClose();
    await act(0,'lock',B+'/lock-vlb',{});
    const closed=await act(0,'close',B+'/close',{response:'receipt'});
    assert.ok(closed.closed_at);
    const record=saved.find(x=>String(x.data.assetId)==='1002');
    const corrected=await act(0,'correction','/api/log-books/card-corrections',{logbookId:record.id,revision:Number(record.revision||1),changes:[{field:'closingKmr',value:1041}],reason:'Local test reading',evidence:'Synthetic card',requestKey:randomUUID()});
    assert.equal(Number(corrected.data.closingKmr),1041);
    const reopened=await act(0,'reopen',B+'/reopen',{});
    assert.equal(reopened.closed_at,null);
    const ids=new Set(reopened.records.map(row=>String(row.id)));
    for(const record of saved)assert.ok(ids.has(String(record.id)),'saved card missing after reopen');
    if(!small){
     const linked=await db.query(`SELECT count(*)::int AS n,count(DISTINCT a.detail->>'logbookId')::int AS audited
      FROM mis_vlb_batch_entries e JOIN mis_log_books l ON e.logbook_id=l.id
      LEFT JOIN mis_vlb_batch_audit a ON a.batch_id=e.batch_id AND a.action='card_added' AND a.detail->>'logbookId'=e.logbook_id::text
      WHERE e.batch_id=$1 AND l.created_by='history'`,[B.split('/').at(-1)]);
     const expected=backlog?340:cycles?0:2;
     assert.deepEqual(linked.rows[0],{n:expected,audited:expected});
    }
    let revision=corrected.revision;
    for(let cycle=0;cycle<cycles;cycle++){
     const user=cycle%users;
     assert.ok((await act(user,'repeatClose',B+'/close',{response:'receipt'})).closed_at);
     const value=cycle%2?1041:1040;
     const change=await act(user,'repeatCorrection','/api/log-books/card-corrections',{
      logbookId:record.id,revision,changes:[{field:'closingKmr',value}],
      reason:'Local repeat correction',evidence:'Synthetic card',requestKey:randomUUID()
     });
     assert.equal(Number(change.revision),Number(revision)+1);
     revision=change.revision;
     const result=await act(user,'repeatReopen',B+'/reopen',{});
     assert.equal(result.closed_at,null);
     assert.equal(result.records.length,users*rounds+2);
     assert.equal(Number(result.records.find(row=>String(row.id)===String(record.id)).data.closingKmr),value);
    }
    console.error('completed',Object.keys(times));
    await writeFile('shift-results.json',JSON.stringify({users,rounds:times.save.length/users,times}));
   }});
  }catch(e){console.error(e);throw e}finally{clearInterval(progress);await pool.drainFixture()}
 }finally{await admin.end();await db.drainFixture();
  const stopTimer=setTimeout(()=>{if(process.platform==='win32')server.process?.kill()},5000);try{await server.stop()}finally{clearTimeout(stopTimer)}
  await rm(databaseDir,{recursive:true,force:true,maxRetries:12,retryDelay:250}).catch(error=>{if(error.code!=='EBUSY')throw error;console.warn('Temporary fixture still busy',databaseDir)});}
}
process.env.MIS_ISOLATED_SHIFT='1';
process.env.SPEED_GATE_HISTORY_CARDS='10';
const {shift}=await import('../test/speed-gate.test.mjs');
try{
 const batches=small||process.argv.includes('--single')?1:3;
 for(let i=0;i<batches;i++){
  await runShift(shift);
  await writeFile('shift-results.json',JSON.stringify({users,rounds:rounds*(i+1),times}));
 }
 process.exit(0)
}catch(error){console.error(error);process.exit(1)}

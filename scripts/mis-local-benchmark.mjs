// Run with MIS_LOCAL_BENCH=1 node test/speed-gate.test.mjs. In-memory PGlite, loopback HTTP only.
import assert from 'node:assert/strict';
export async function run(shift){
 const results=[];
 for(let round=0;round<Number(process.env.BENCH_ROUNDS||5);round++){
  const extra=process.env.BENCH_ACTIONS==='1';
  await shift(10,{CARDS:extra?6:40,benchmark:async({books,call,B,entryId,cards,db,readyToClose,start,stop})=>{
   const boot=process.env.BENCH_BOOT==='1';
   if(boot){await books.initialize();await books.initializeBatchPages?.()}
   const scan='/api/scan-batches/'+entryId;
   async function time(name,path,method='GET',body){
    start();const begin=performance.now();
    const {status,data}=await call(path,method,body,boot&&['Open','Reopen','Repeat reopen','Report'].includes(name)?{'X-MIS-Audit':'board'}:{});
    const ms=performance.now()-begin,queries=stop(name);
    assert.equal(status,200,JSON.stringify(data?.error??status));
    results.push({round,name,ms,queries,bytes:Buffer.byteLength(JSON.stringify(data))});
    return data;
   }
   if(extra){
    const card=cards[2];
    await time('Preview','/api/scan-cards/'+card.id+'/image');
    const saved=await time('Save','/api/scan-cards/'+card.id+'/auto-save','POST',{revision:card.revision});
    await readyToClose();
    await time('Lock',B+'/lock-vlb','POST',{});
    await time('Close',B+'/close','POST',{response:'receipt'});
    const updated=await time('Correction','/api/log-books/card-corrections','POST',{
     logbookId:saved.record.id,revision:Number(saved.record.revision||1),changes:[{field:'closingKmr',value:1041}],
     reason:'Correct the reading in the local test',evidence:'Synthetic test card',requestKey:crypto.randomUUID()
    });
    assert.equal(Number(updated.data.closingKmr),1041);
    return;
   }
   await time('List','/api/scan-batches');
   await time('Scan',scan);
   if(process.env.BENCH_EXTENDED)await time('Cold report',B+'?view=report');
   await time('Open',B);
   await time('Report',B+'?view=report');
   const card=cards[2],save='/api/scan-cards/'+card.id+'/auto-save';
   const saved=await time('Save',save,'POST',{revision:card.revision});
   assert.equal(saved.status,'posted');
   const retry=await time('Retry',save,'POST',{revision:card.revision});
   assert.equal(retry.record.id,saved.record.id);
   await time('Refresh',scan+(process.env.BENCH_DELTA==='1'?'?progress=1&afterSave=1':''));
   await readyToClose();
   const closed=await time('Close',B+'/close','POST',{response:'receipt'});
   assert.ok(closed.closed_at);
   for(const users of [10,25,50]){
    const begin=performance.now();start();
    const rows=await Promise.all(Array.from({length:users},async()=>{const r=await call(B+'?view=report');assert.equal(r.status,200);assert.equal(r.data.records.length,40);return performance.now()-begin}));
    results.push({round,name:'Report x'+users,ms:rows.sort((a,b)=>a-b)[Math.ceil(users*.95)-1],queries:stop(),bytes:0});
   }
   if(boot){
    const updated=await time('Correction','/api/log-books/card-corrections','POST',{
     logbookId:saved.record.id,revision:Number(saved.record.revision||1),changes:[{field:'closingKmr',value:1041}],
     reason:'Verify the test reading',evidence:'Synthetic card',requestKey:crypto.randomUUID()
    });
    assert.equal(Number(updated.data.closingKmr),1041);
    const opened=await time('Reopen',B+'/reopen','POST',{});
    assert.equal(opened.records.length,40);
    assert.equal(opened.closed_at,null);
    const legacy=await call(B);
    assert.deepEqual(opened.records,legacy.data.records);
    assert.equal(opened.audit.length,legacy.data.audit.length);
    for(const [i,row] of opened.audit.entries()){
     const full=legacy.data.audit[i];
     if(row.action==='card_added'&&!row.detail.before)delete full.detail.after.data;
     if(row.action==='card_added'&&!row.detail.before)delete row.detail.after.data;
     assert.deepEqual(row,full);
    }
    // Isolate repeat corrections and reopening from the cost of preparing the shift.
    let revision=updated.revision;
    for(let cycle=0;cycle<Number(process.env.BENCH_CYCLES||0);cycle++){
     const closedAgain=await time('Repeat close',B+'/close','POST',{response:'receipt'});
     assert.ok(closedAgain.closed_at);
     const value=cycle%2?1041:1040;
     const corrected=await time('Repeat correction','/api/log-books/card-corrections','POST',{
      logbookId:saved.record.id,revision,changes:[{field:'closingKmr',value}],
      reason:'Verify repeat correction',evidence:'Synthetic card',requestKey:crypto.randomUUID()
     });
     assert.equal(Number(corrected.data.closingKmr),value);
     assert.equal(Number(corrected.revision),Number(revision)+1);
     revision=corrected.revision;
     const openAgain=await time('Repeat reopen',B+'/reopen','POST',{});
     assert.equal(openAgain.closed_at,null);
     assert.equal(openAgain.records.length,40);
     assert.equal(Number(openAgain.records.find(r=>String(r.id)===String(saved.record.id)).data.closingKmr),value);
    }
   }else if(process.env.BENCH_EXTENDED){
    await time('Reopen',B+'/reopen','POST',{});
    const ids=(await db.query("SELECT id FROM mis_scan_batches WHERE id<>$1 ORDER BY id LIMIT 50",[entryId])).rows;
    for(const count of [10,50]){
     start();const begin=performance.now();
     let total=0;
     for(const {id} of ids.slice(0,count)){
      const r=await call('/api/scan-batches/'+id+'?progress=1');
      assert.equal(r.status,200);total+=r.data.cards.length;
     }
     assert.equal(total,count*10);
     results.push({round,name:total+' cards across '+count+' entries',ms:performance.now()-begin,queries:stop(),bytes:0});
    }
   }
   console.error('completed round',round+1);
  }});
 }
 console.log(JSON.stringify(results));
}

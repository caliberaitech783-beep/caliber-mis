import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {readCardBatches,registerHrCardBatches} from '../server/routes/hr-card-batches.mjs';

const client=(vlb,dlb)=>({query:async sql=>{
 if(String(sql).includes('mis_dlb_batch_entries')){if(dlb instanceof Error)throw dlb;return {rows:dlb};}
 return {rows:vlb};
}});

test('each card is named with its own batch, both of them when it is in two',async()=>{
 const batches=await readCardBatches(client([{book_no:'VLB/1',name:'S2/B01'},{book_no:'VLB/2',name:'S2/B02'},{book_no:'VLB/2',name:'S2/B02'}],[{book_no:'VLB/1',name:'DLB/B03'}]),{from:'2026-12-01',to:'2026-12-02'});
 assert.deepEqual(batches,{'VLB/1':'S2/B01; DLB/B03','VLB/2':'S2/B02'});
});

test('a database without the DLB batch table still answers',async()=>{
 const missing=Object.assign(new Error('no table'),{code:'42P01'});
 assert.deepEqual(await readCardBatches(client([{book_no:'VLB/1',name:'B01'}],missing),{from:'2026-12-01',to:'2026-12-01'}),{'VLB/1':'B01'});
});

test('the route takes at most 31 days and reads the sites of the login',async()=>{
 let handler,asked;
 const pool={connect:async()=>({...client([],[]),release(){}})};
 registerHrCardBatches({get:(path,guard,run)=>{assert.equal(path,'/api/integrations/hr/attendance/batches');handler=run;}},
  {pool,guard:()=>{},filterSites:async(_,scope)=>{asked=scope;return ['Jayant OB'];}});
 const call=async query=>{const res={code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
  await handler({query,logBookScope:{sites:['jayant ob']}},res,error=>{throw error;});return res;};
 assert.equal((await call({from:'2026-11-01',to:'2026-12-05'})).code,400);
 assert.equal((await call({from:'2026-12-02',to:'2026-12-01'})).code,400);
 assert.deepEqual((await call({from:'2026-12-01',to:'2026-12-02'})).body,{batches:{}});
 assert.deepEqual(asked,{sites:['jayant ob']});
});

// One Close batch runs Lock VLB, Lock LMV, Lock DLB and the close check. Each read the whole Equipment master
// again while the batch lock was held. The route now reads it once and hands every step its own copy.
// Auto-save read the card's scan entry twice on the same connection; it now reads it once.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lockLmv,lockDlb} from '../server/rules/vlb-batch-stages.mjs';

const fake=()=>{const sent=[];return {sent,query:async sql=>{sent.push(String(sql));return {rows:[]};}};};
const master=sent=>sent.filter(sql=>/master_name='Equipment master'/.test(sql)).length;
const batch=stage=>({id:'3f2b8c1e-9a4d-4e7b-8c21-5d6e7f809a1b',site:'Sasti OC',report_date:'2026-12-20',shift:'A',stage});

test('Lock DLB and Lock LMV use the machine list they are given and read it themselves when given none',async()=>{
 delete process.env.VLB_TWO_STAGE_BATCHES;
 let client=fake();await lockDlb(client,batch('dlb_open'),'tester',{assets:[]}).catch(()=>{});
 assert.equal(master(client.sent),0,'Lock DLB with a list');assert.ok(client.sent.length>0);
 client=fake();await lockDlb(client,batch('dlb_open'),'tester').catch(()=>{});
 assert.equal(master(client.sent),1,'Lock DLB alone still reads the master');
 client=fake();await lockLmv(client,batch('lmv_open'),'tester',{assets:[]}).catch(()=>{});
 assert.equal(master(client.sent),0,'Lock LMV with a list');
 client=fake();await lockLmv(client,batch('lmv_open'),'tester').catch(()=>{});
 assert.equal(master(client.sent),1,'Lock LMV alone still reads the master');
});

test('Close batch reads the Equipment master once and gives each step its own copy',()=>{
 const route=readFileSync(new URL('../server/routes/vlb-batches.mjs',import.meta.url),'utf8');
 const close=route.slice(route.indexOf("app.post('/api/vlb-batches/:id/close'"),route.indexOf("res.json(await actionAnswer(req));}));",route.indexOf("app.post('/api/vlb-batches/:id/close'")));
 assert.equal(close.split('equipmentAssets(client)').length-1,1,'one read in the transaction');
 assert.match(close,/const assets=\(\)=>master\?\.map\(asset=>\(\{\.\.\.asset\}\)\);/,'a copy per step');
 for(const step of ['lockVlb(client,batch,req.batchActor.login,{assets:assets(),pulseRows})','lockLmv(client,batch,req.batchActor.login,{assets:assets(),pulseRows})','lockDlb(client,batch,req.batchActor.login,{assets:assets(),pulseRows,closing:true})','assertCloseAllowed(client,batch,{assets:assets(),pulseRows})'])assert.ok(close.includes(step),step);
});

test('auto-save reads the scan entry once inside its transaction',()=>{
 const route=readFileSync(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');
 assert.ok(route.includes('batch=await getBatch(c,initial.batch_id);const card=await getCard(c,initial.id,true,{image:false,batch});'));
 assert.ok(route.includes('requireCardDate(row,batch&&String(batch.id)===String(row.batch_id)?batch:await getBatch(client,row.batch_id));'),'only the same entry is reused');
});

// 16 Dec 2026: from the DLB stop day Lock DLB checks every drill. Inside Close batch that check is left to the close check
// that follows in the same transaction (closeBlockers with 'dlb'), so the close reads the machine coverage once.
test('inside Close batch, Lock DLB leaves the drill check to the close check that follows',()=>{
 const rules=readFileSync(new URL('../server/rules/vlb-batch-stages.mjs',import.meta.url),'utf8');
 assert.match(rules,/export async function lockDlb\(client,batch,actor,\{assets,transfers,pulseRows,closing=false\}=\{\}\)\{/);
 assert.match(rules,/const dlbStop=!closing&&batchDrillShifts\(batch\)\.length>0&&dlbCoverageStop\(batch\)\.active;/);
 assert.match(rules,/closeBlockers:stage==='elb_open'\?\[[^\n]*coverageBlockers\(coverage,\['vlb','elb','lmv','dlb'\],stop\)/);
});

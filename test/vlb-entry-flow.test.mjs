// The 2-day Directors lock rule (12 Dec 2026, shared/batch-hr-gate.mjs) is off here: these tests make batches on late dates with no approvals.
process.env.BATCH_LOCK_GATE_FROM='off';
import {lmvExcludedFromBatch} from '../shared/duty-shift.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {randomUUID} from 'node:crypto';
import {registerVlbBatches} from '../server/routes/vlb-batches.mjs';
import {VLB_TRIP_HANDOVER_SCHEMA} from '../server/rules/vlb-trip-handover-schema.mjs';
import {syncVlbBatchRecord} from '../server/rules/vlb-batch-policy.mjs';
import {vlbEntryContext,vlbEntryFields,sameVlbEntryContext,withLmvEntrySite} from '../src/vlb-entry-context.mjs';
process.env.VLB_BATCH_ORDER_FROM='off'; // these tests open batches out of shift order; vlb-batch-order.test.mjs covers the order
process.env.VLB_MULTI_DAY_BATCHES_UNTIL='off'; // the multi-day, multi-shift window is covered in multi-day-batches.test.mjs

test('LMV defaults to the assigned site or a previously selected authorized VLB or ELB batch site',async()=>{
 const options={sites:['Sasti OC','Jayant OC']};
 const storage={getItem:key=>key==='vlb-entry-batch:operator'?'selected-batch':null};
 const session={login:'operator'};
 const read=async path=>{
  assert.equal(path,'/api/vlb-batches?view=entry-picker');
  return {batches:[{id:'selected-batch',site:'Sasti OB'}]};
 };
 assert.equal((await withLmvEntrySite(options,session,read,storage)).lmvEntrySite,'Sasti OC');
 assert.equal((await withLmvEntrySite({...options,accountLocation:'Jayant OC'},session,read,storage)).lmvEntrySite,'Jayant OC');
 assert.equal((await withLmvEntrySite({sites:['Jayant OC']},session,read,storage)).lmvEntrySite,'Jayant OC');
 assert.equal((await withLmvEntrySite({...options,sites:['Jayant OC','Majri OC']},session,read,storage)).lmvEntrySite,undefined);
});

process.env.VLB_TWO_STAGE_BATCHES='0'; // legacy single-step batch expectations
test('selected batch fixes manual and scan context with the effective site shift',()=>{
 const batch={site:'Jayant OB',report_date:'2026-12-31',shift:'S1'};
 const options={shifts:[{id:1,site:'Sasti OC',shiftCode:'I'},{id:2,site:'Jayant OB',shiftCode:'I',effectiveTo:'2026-12-30'},{id:3,site:'Jayant OB',shiftCode:'I',effectiveFrom:'2026-12-31'}]};
 const fields=vlbEntryFields(batch,options);assert.equal(fields.shiftId,'3');assert.equal(fields.bookDate,'2026-12-31');assert.equal(fields.shiftHours,8);assert.equal(fields.cardShift,'I');assert.ok(sameVlbEntryContext(batch,fields));assert.ok(sameVlbEntryContext(batch,vlbEntryContext(batch)));
 for(const patch of [{location:'Sasti OC'},{bookDate:'2026-12-30'},{cardShift:'II'}])assert.equal(sameVlbEntryContext(batch,{...vlbEntryContext(batch),...patch}),false);
});

test('manual and scan entry keep the site and batch popup on one row and auto-fetch one open site batch',async()=>{
 const fs=await import('node:fs');const React=(await import('react')).default;const {transformWithOxc}=await import('vite');
 const source=fs.readFileSync(new URL('../src/vlb-create-batch.jsx',import.meta.url),'utf8');
 const compiled=source.replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export function','function');
 const {code}=await transformWithOxc(compiled,'vlb-create-batch.jsx',{jsx:{runtime:'classic'}});
 const openVlbEntryBatches=new Function('React','canonicalSiteName','lmvExcludedFromBatch',code+';return openVlbEntryBatches')(React,(await import('../shared/site-location.mjs')).canonicalSiteName,lmvExcludedFromBatch);
 const open={id:'open',site:'Jayant OB',closed_at:null},closed={id:'closed',site:'Jayant OC',closed_at:'2026-12-31T10:00:00Z'},other={id:'other',site:'Sasti OC',closed_at:null};
 assert.deepEqual(openVlbEntryBatches([closed,other,open],'Jayant OC','vehicle').map(batch=>batch.id),['open']);
 assert.deepEqual(openVlbEntryBatches([closed,other,open],'Jayant OC','equipment').map(batch=>batch.id),['closed','open']);
 assert.match(source,/preferredVlbEntryBatch\(entryMatching,remembered\)/,'auto-fetch restores the selected batch or the sole open batch');
 const vlbOpen={...open,stage:'vlb_open',twoStage:true};
 const lmvOpen={...vlbOpen,id:'lmv',stage:'lmv_open'};
 const elbOpen={...vlbOpen,id:'elb',stage:'elb_open'};
 const lmvBatches=openVlbEntryBatches([closed,other,vlbOpen,lmvOpen,elbOpen],'Jayant OC','lmv');
 assert.deepEqual(lmvBatches.map(batch=>batch.id),['lmv']);
 assert.deepEqual(openVlbEntryBatches([{...lmvOpen,report_date:'2026-12-01',shift:'S2'}],'Jayant OC','lmv'),[]);
 const preferred=new Function('React','canonicalSiteName',code+';return preferredVlbEntryBatch')(React,(await import('../shared/site-location.mjs')).canonicalSiteName);
 assert.equal(preferred(lmvBatches,vlbOpen.id),lmvOpen);
 assert.deepEqual(openVlbEntryBatches([{...lmvOpen,stageWait:'Lock LMV in the previous batch first.'}],'Jayant OC','lmv'),[]);
 assert.deepEqual(openVlbEntryBatches([vlbOpen,closed,{...elbOpen,stageWait:'Close ELB in the previous batch first.'}],'Jayant OC','equipment').map(batch=>batch.id),['closed']);
 assert.equal(preferred([closed,open],closed.id),open);assert.equal(preferred([closed,open],''),open);assert.equal(preferred([closed,{...closed,id:'second'}],''),null);
 assert.equal(preferred([closed],closed.id),null,'closed batches do not become the automatic working batch');
 assert.match(source,/\[entryMode,selection\.site,batchStatusReady,batches\]/,'auto-fetch reruns when the asynchronous batch list arrives');
 const css=fs.readFileSync(new URL('../src/vlb-create-batch.css',import.meta.url),'utf8');
 assert.match(css,/\.vlb-entry-batch-picker \.vlb-batch-setup\{[^}]*justify-content:flex-start[^}]*flex-wrap:nowrap/);
 assert.match(css,/\.vlb-entry-batch-picker \.vlb-batch-notice\{[^}]*display:flex[^}]*align-items:center/);
});

test('empty batches accept repeated manual and scan cards; every user gets one open batch per site',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_no TEXT,book_type TEXT,site TEXT,book_date DATE,data JSONB,revision INTEGER DEFAULT 1,created_by TEXT,created_at TIMESTAMPTZ DEFAULT NOW(),deleted_at TIMESTAMPTZ)');
 await db.exec(VLB_TRIP_HANDOVER_SCHEMA);
 const query=(sql,args)=>sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json());
 const protect=[(req,res,next)=>{const user=req.headers.authorization;req.session={login:user,role:user==='admin'?'super':'normal',permissions:user==='admin'?{adminLevel:'Admin'}:{}};req.logBookScope={sites:user==='restricted'?['jayant ob']:null};next()}];
 registerVlbBatches(app,{pool,protect,ensureBooks:async()=>{},getActor:async s=>({login:s.login,mis:true,pm:false,pmScope:{sites:[]}})});
 app.use((e,req,res,next)=>res.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));t.after(()=>{server.closeAllConnections();server.close()});
 const call=async(path='',body,user='alice')=>{const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/vlb-batches'+path,{method:body?'POST':'GET',headers:{Authorization:user,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()}};
 const create=(site,user='alice',shift='S1')=>call('',{site,date:'2026-12-31',shift,requestKey:randomUUID()},user);
 const created=await create('Jayant OB');assert.equal(created.status,201,JSON.stringify(created.data));const batch=created.data;assert.equal(batch.entry_count,0);assert.equal(batch.closed_at,null);assert.ok(batch.continuous_entry);
 for(const [index,scan] of [false,true,false,true].entries()){
  const record={id:index+1,book_no:'VLB-'+index,book_type:'vehicle',data:{location:'Jayant OB',bookDate:'2026-12-31',bookShiftCode:'S1',...(scan?{scanCardId:randomUUID()}:{}),door:'V07'}};
  await db.query('INSERT INTO mis_log_books(id,book_no,book_type,site,book_date,data,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[record.id,record.book_no,record.book_type,record.data.location,record.data.bookDate,JSON.stringify(record.data),'alice']);
  await syncVlbBatchRecord(pool,record,'alice');
  const current=await call('/'+batch.id);assert.equal(current.data.entry_count,index+1);assert.equal(current.data.closed_at,null,'each save leaves continuous batch open');
 }
 const found=await call('',undefined,'bob');assert.ok(found.data.batches.some(b=>b.id===batch.id&&!b.closed_at),'same batch discoverable by either entry mode');
 assert.equal((await create('Sasti OC')).status,409,'ordinary user must finish the open batch');
 const a=await create('Sasti OC','admin');assert.equal(a.status,201,JSON.stringify(a.data));assert.equal(a.data.closed_at,null);assert.equal(a.data.created_by,'admin');assert.ok(a.data.canClose);assert.equal((await create('Jayant OB','admin','S2')).status,409,'admin cannot create another open batch for the same site');assert.equal((await call('/'+a.data.id+'/close',{},'admin')).status,200);
 assert.equal((await create('Sasti OC','restricted','S2')).status,403,'admin flow does not bypass site authorization');
 assert.equal((await create('Jayant OB','bob')).status,409,'same scope cannot create a duplicate');
 assert.equal((await call('/'+batch.id+'/close',{})).status,200);
 const b=await create('Jayant OB','admin','S2');assert.equal(b.status,201,JSON.stringify(b.data));assert.equal((await call('/'+b.data.id+'/close',{},'admin')).status,200,'a new date or shift is allowed after the site batch is closed');
 await assert.rejects(()=>syncVlbBatchRecord(pool,{id:1,book_no:'VLB-0',book_type:'vehicle',data:{location:'Jayant OB',bookDate:'2026-12-31',bookShiftCode:'S1'}},'alice'),/closed/);
});

test('batch selection opens the requested editor directly without an intermediate action screen',async()=>{
 const fs=await import('node:fs');const React=(await import('react')).default;const {renderToStaticMarkup}=await import('react-dom/server');const {transformWithOxc}=await import('vite');
 const source=fs.readFileSync(new URL('../src/vlb-entry-workspace.jsx',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export const','const').replaceAll('export function','function');
 const {code}=await transformWithOxc(source,'vlb-entry-workspace.jsx',{jsx:{runtime:'classic'}});
 const batch={id:randomUUID(),name:'Jayant 31 Oct S1',site:'Jayant OB',report_date:'2026-12-31',shift:'S1',closed_at:null,canClose:true,canContinue:true};
 const nodes=(tree,predicate)=>{const found=[];const walk=n=>{if(Array.isArray(n))return n.forEach(walk);if(!React.isValidElement(n))return;if(predicate(n))found.push(n);walk(n.props.children)};walk(tree);return found};
 for(const mode of ['manual','scan']){
  const slots=[];let cursor=0;const useState=initial=>{const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],v=>slots[i]=typeof v==='function'?v(slots[i]):v]};
  const Picker=()=>null,Editor=()=>null;const saved=[];
  const fetch=async()=>({ok:true,json:async()=>batch});
  const workspace=new Function('React','useState','useEffect','VlbCreateBatch','ElbBatchManual','FleetReconciliation','fetch','sessionStorage','window',code+';return VlbEntryWorkspace')(React,useState,()=>{},Picker,()=>null,()=>null,fetch,{setItem:(...v)=>saved.push(v)},{location:{href:'https://example.test/?page=trip-scan&batch=old'},history:{replaceState(){}}});
  const render=()=>{cursor=0;return workspace({kind:'vehicle',session:{login:'alice',token:'test'},mode,children:React.createElement(Editor)})};
  let tree=render();assert.equal(nodes(tree,n=>n.type===Picker).length,1);assert.equal(nodes(tree,n=>n.type===Editor).length,0,'entry requires an open site batch selection');nodes(tree,n=>n.type===Picker)[0].props.onSelected(batch);
  tree=render();assert.ok(saved.some(v=>v[1]===batch.id));
  const editor=nodes(tree,n=>n.type===Editor)[0];assert.equal(editor.props.vlbBatch.id,batch.id);
  assert.equal(nodes(tree,n=>n.type==='details').length,0,'VLB entry workspace does not place fleet details above the editor');
  assert.ok(React.isValidElement(editor.props.fleetReconciliation),`VLB ${mode} supplies fleet details to its own workspace`);
  assert.equal(nodes(tree,n=>n.type===Picker).length,1,'site picker remains above manual and scan entry');assert.equal(nodes(tree,n=>n.type==='button'&&['Manual entry','Scan / Upload files','Search / change batch'].includes(n.props.children)).length,0);assert.doesNotMatch(renderToStaticMarkup(tree),/Manual entries, scans and uploads continue/);
  nodes(tree,n=>n.type===Picker)[0].props.onSelected({...batch,twoStage:true,stage:'elb_open',vlb_locked_at:'2026-12-31T12:00:00Z'});tree=render();assert.equal(nodes(tree,n=>n.type===Editor).length,0,'locked VLB batches cannot reopen manual, scan or upload entry');assert.match(renderToStaticMarkup(tree),/is locked\. Unlock or reopen the batch/);
 }
});

test('ELB manual and scan sit behind the site batch picker and open only once VLB and LMV are locked',async()=>{
 const fs=await import('node:fs');const React=(await import('react')).default;const {renderToStaticMarkup}=await import('react-dom/server');const {transformWithOxc}=await import('vite');
 const source=fs.readFileSync(new URL('../src/vlb-entry-workspace.jsx',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export const','const').replaceAll('export function','function');
 const {code}=await transformWithOxc(source,'vlb-entry-workspace.jsx',{jsx:{runtime:'classic'}});
 const nodes=(tree,predicate)=>{const found=[];const walk=n=>{if(Array.isArray(n))return n.forEach(walk);if(!React.isValidElement(n))return;if(predicate(n))found.push(n);walk(n.props.children)};walk(tree);return found};
 const vlbOpen={id:randomUUID(),name:'Sasti 18 Dec S1',site:'Sasti OC',report_date:'2026-12-18',shift:'S1',closed_at:null,twoStage:true,stage:'vlb_open'};
 const elbOpen={...vlbOpen,stage:'elb_open'};
 const singleStep={...vlbOpen,twoStage:undefined,stage:undefined};
 for(const mode of ['manual','scan']){
  const slots=[];let cursor=0;const useState=initial=>{const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],v=>slots[i]=typeof v==='function'?v(slots[i]):v]};
  const Picker=()=>null,Editor=()=>null,ElbManual=()=>null;
  const workspace=new Function('React','useState','useEffect','VlbCreateBatch','ElbBatchManual','FleetReconciliation','fetch','sessionStorage','window',code+';return VlbEntryWorkspace')(React,useState,()=>{},Picker,ElbManual,()=>null,async()=>({ok:true,json:async()=>({})}),{setItem(){},removeItem(){}},{location:{href:'https://example.test/?page=elb'},history:{replaceState(){}}});
  const render=()=>{cursor=0;return workspace({kind:'equipment',session:{login:'alice',token:'test'},mode,children:React.createElement(Editor)})};
  let tree=render();assert.equal(nodes(tree,n=>n.type===Picker).length,1,'ELB entry shows the site batch picker');assert.equal(nodes(tree,n=>n.type===Editor).length,0,'no ELB editor without a batch');assert.match(renderToStaticMarkup(tree),/Select a site batch with ELB open/);
  nodes(tree,n=>n.type===Picker)[0].props.onSelected(vlbOpen);tree=render();
  assert.equal(nodes(tree,n=>n.type===Editor).length,0,'VLB still open keeps the ELB editor closed');assert.match(renderToStaticMarkup(tree),/Lock VLB, LMV and DLB in batch Sasti 18 Dec S1 before entering ELB cards/);
  nodes(tree,n=>n.type===Picker)[0].props.onSelected(elbOpen);tree=render();
  assert.equal(tree.props.children.at(-1)?.type,'details','ELB site fleet is the last card below the entry workflow');
  if(mode==='manual'){assert.ok(nodes(tree,n=>n.type==='details'&&n.props.open).length,'ELB manual keeps the full roster available below entry');assert.equal(nodes(tree,n=>n.type===ElbManual)[0].props.batch.id,elbOpen.id,'two-stage ELB manual opens the combined batch machine workflow');assert.equal(nodes(tree,n=>n.type===Editor).length,0)}
  else assert.equal(nodes(tree,n=>n.type===Editor)[0].props.vlbBatch.id,elbOpen.id,'ELB scan opens the editor fixed to the batch');
  nodes(tree,n=>n.type===Picker)[0].props.onSelected({...elbOpen,stage:'closed',closed_at:'2026-12-18T12:00:00Z'});tree=render();
  assert.equal(nodes(tree,n=>n.type===Editor).length,1,'closed batches accept new ELB cards');
  nodes(tree,n=>n.type===Picker)[0].props.onSelected(singleStep);tree=render();
  assert.equal(nodes(tree,n=>n.type===Editor).length,1,'single-step batches (flag off) open the editor as before');
 }
});

// SPEED GATE (owner, 12 Dec 2026). The sites scan about 3,500 cards a day. The seven actions they use all day must stay
// inside the owner's limits (95 of 100 within): open scan batch 3 s, scan batch list 2 s, open VLB batch 3 s, card
// auto-save 3 s, close batch 10 s. Speed slipped back again and again because
//   - a read looked at every record ever kept, not the day's, so it got slower each day (12 Dec 2026: the "cards still
//     waiting" check read every unsaved card ever scanned; the VLB batch page went to 3.15 s), and
//   - a change added more database statements to one of these actions (16 Nov 2026: a duplicate check made a card
//     save 3 s slower).
// This test runs on every pull request and before every release of server code (the full test suite), so a change
// that does either is refused before it reaches the sites. It builds the same shift twice, once with 10 days of
// history and once with 40 (saved cards, unsaved scans left behind, closed batches, at ten sites), runs the seven
// actions on each, and checks for every action:
//   1. the statements sent are the same with 40 days of history as with 10;
//   2. the card rows the database reads do not grow with the history (the database's own row counters, the same on
//      every machine, unlike a time);
//   3. the statements stay within the budget below.
// What it cannot see: on the live database, with months of cards, Postgres may choose a slower way to run the same
// statement than it chooses here (that is what slowed the VLB batch page on 11 Dec 2026). The dashboard Speed report
// shows that (the Telegram speed alarm, server/services/speed-alarm.mjs, was stopped on 23 Dec 2026).
// When this test fails, the message names the action, the numbers and the statement. Do not raise a budget to make it
// pass: make the action read only the day, the shift or the batch it works on. A budget is raised only with the
// owner's yes. SPEED_GATE_DETAIL=1 prints the heaviest statements of every action.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {randomUUID} from 'node:crypto';
import {prepareVlbFixture} from './operational-fixture.mjs';
import {registerBulkCardScanning} from '../server/routes/bulk-card-scanning.mjs';
import {LOG_BOOK_SCHEMA,registerLogBooks} from '../server/routes/log-book.mjs';

// Photos are read in this process (the pool starts on first use): a fingerprint worker would keep the test run open
// for a minute after it ends.
process.env.MIS_SCAN_FINGERPRINT_WORKERS??='0';

// Statement ceilings for the 15 Dec workflow, with room for master refreshes.
const BUDGET={'scan batch list':6,'open scan batch':20,'open VLB batch':36,'card auto-save':45,'close batch':55,'view report':24,'scan progress':8};
// Rows read may differ a little between the two histories, never by much.
const ROW_SLACK=1.25,ROW_FLOOR=400;
// Unsaved scans left behind per site and day, and saved copies of each of the shift's two saved cards.
const HISTORY_CARDS=Number(process.env.SPEED_GATE_HISTORY_CARDS||10);
const CARDS=6,DAY='2026-12-19',SITE='Sasti OC',OTHER_SITES=9,SHORT_DAYS=10,LONG_DAYS=40;
// Tables that grow by one row for every card (about 3,500 a day): an action may read only the rows of its day,
// shift or batch from them. The batch tables grow by a few dozen rows a day and are not counted.
// A master list is read again only when its short-lived copy has run out: that depends on the clock, not the history.
const MASTER_READ=/^\s*SELECT id,master_name,record_data FROM master_records WHERE master_name=ANY\(\$1::text\[\]\) ORDER BY id\s*$/;
const CARD_TABLES=['mis_scan_cards','mis_log_books','mis_vlb_batch_entries'];

export async function shift(historyDays,{benchmark,CARDS=6,postgres}={}){
 const previous=process.env.VLB_TWO_STAGE_BATCHES;delete process.env.VLB_TWO_STAGE_BATCHES;
 const db=postgres?.db??new PGlite();
 await db.exec(`CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE data_revisions(revision_key TEXT PRIMARY KEY,revision BIGINT NOT NULL DEFAULT 1,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
  INSERT INTO data_revisions(revision_key) VALUES('master-data');
  CREATE FUNCTION bump_data_revision() RETURNS TRIGGER AS $$ BEGIN UPDATE data_revisions SET revision=revision+1 WHERE revision_key=TG_ARGV[0];RETURN NULL;END;$$ LANGUAGE plpgsql;
  CREATE TRIGGER master_records_revision_trigger AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON master_records FOR EACH STATEMENT EXECUTE FUNCTION bump_data_revision('master-data');`);
 await db.exec(LOG_BOOK_SCHEMA);
 if(postgres)await postgres.secure();
 const masters=[{id:3,master_name:'Shift Master',record_data:{site:SITE,shiftName:'Shift A',shiftCode:'I',startTime:'06:00',endTime:'14:00'}},{id:5,master_name:'Equipment master',record_data:{category:'Equipment',door:'LPC01',equipmentName:'LPC01',currentLocation:SITE}}];
 for(let i=0;i<CARDS;i++)masters.push({id:1000+i,master_name:'Equipment master',record_data:{category:'Vehicle',door:'V'+(400+i),currentLocation:SITE}});
 for(let i=0;i<200;i++)masters.push({id:50000+i,master_name:'Equipment master',record_data:{category:'Vehicle',door:'X'+(400+i),currentLocation:'Site '+(1+i%OTHER_SITES)}});
 for(let i=0;i<600;i++)masters.push({id:100000+i,master_name:'C-Dir Employee master',record_data:{name:'Driver '+i,empId:'EMP'+(500+i),site:i<100?SITE:'Site '+(1+i%OTHER_SITES)}});
 await db.query("INSERT INTO master_records SELECT (x->>'id')::bigint,x->>'master_name',x->'record_data' FROM jsonb_array_elements($1::jsonb) x",[JSON.stringify(masters)]);
 const cardText=i=>`Book date: 19-12-2026\nLocation: ${SITE}\nDoor No: V${400+i}\nEmployee ID: EMP${500+i}\nShift: Shift A\nSHIFT [x] I\nShift hours: 8\nOpening KMR: 1000\nClosing KMR: 1040\nOpening HMR: 200\nClosing HMR: 206\nTrip Card No: CARD-${i}\nL01 08:20 08:40 2\nMACHINE-WISE SUMMARY\n1 LPC01 2`;
 // Every statement with the action it belongs to; the row counters are read straight from the database.
 let log=null;
 const run=(q,a)=>q.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!a&&q.includes(';')?db.exec(q):db.query(q,a);
 const query=(q,a)=>{if(log)log.push({q:String(q),a});return run(q,a);};
 let tail=Promise.resolve();
 const pool=postgres?.pool??{query,connect:async()=>{const before=tail;let done;tail=new Promise(r=>done=r);await before;return {query,release(){done();}};}};
 const app=express();if(postgres)app.use(postgres.context);app.use(express.json({limit:'20mb'}));
 const numberOf=image=>Number(Buffer.from(image).toString('latin1').match(/card(\d+)$/)?.[1]??0);
 const ocr={recognize:async image=>({text:cardText(numberOf(image)),confidence:91}),close(){}};
 const requireSession=(req,res,next)=>{req.session={login:postgres?req.headers['x-bench-user']||'test-admin':'test-admin',role:'super',permissions:{adminLevel:'admin'}};next();};
 const books=registerLogBooks(app,{pool,requireSession,requireAdministrator:(req,res,next)=>next(),getSiteScope:async()=>({sites:null})});
 const service=registerBulkCardScanning(app,{pool,requireSession,requireAdministrator:(req,res,next)=>next(),ocr,localDrafts:true,getSiteScope:async()=>({sites:null}),readHours:async()=>({breakdownHours:1,availabilityHours:6,idleHours:2})});
 await service.start();
 app.use((e,req,res,next)=>res.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));
 const base='http://127.0.0.1:'+server.address().port;
 // A new connection for every call: building the history can outlast the server's 5 s keep-alive on a busy runner,
 // and a reused connection the server has just closed fails the call.
 const call=async(path,method='GET',body,headers={})=>{const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json',Connection:'close',...headers},...(body?{body:JSON.stringify(body)}:{})});const text=await r.text();let data;try{data=JSON.parse(text);}catch{data=text;}return {status:r.status,data};};
 const close=async()=>{books.stopBatchRetention?.();await service.stop();server.closeAllConnections();server.close();await db.close();if(previous===undefined)delete process.env.VLB_TWO_STAGE_BATCHES;else process.env.VLB_TWO_STAGE_BATCHES=previous;};
 try{
  const context={bookDate:DAY,location:SITE,cardShift:'I'};
  await prepareVlbFixture(db,context);
  const vlbBatch=(await db.query('SELECT id FROM mis_vlb_batches WHERE book_date=$1 ORDER BY created_at DESC LIMIT 1',[DAY])).rows[0].id;
  const entryId=(await call('/api/scan-batches','POST',{kind:'vehicle',expectedContext:context})).data.id;
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jBEkAAAAASUVORK5CYII=','base64');
  for(let n=0;n<CARDS;n++){const r=await call('/api/scan-batches/'+entryId+'/cards','POST',{base64:Buffer.concat([png,Buffer.from('card'+n)]).toString('base64'),uploadKey:randomUUID(),filename:'scan'+n+'.png'});assert.equal(r.status,201,JSON.stringify(r.data));}
  for(let tries=0;tries<2000;tries++){await call('/api/scan-batches/'+entryId+'?progress=1');if((await db.query("SELECT count(*) FILTER(WHERE status='review')::int AS n FROM mis_scan_cards WHERE batch_id=$1",[entryId])).rows[0].n===CARDS)break;await new Promise(r=>setTimeout(r,25));}
  assert.equal((await call('/api/scan-batches/'+entryId+'/validate-context','POST',{action:'proceed'})).status,200);
  const cards=(await call('/api/scan-batches/'+entryId)).data.cards;
  assert.equal(cards.length,CARDS);
  // Two cards of the shift are saved first: the history is made from them.
  for(const card of cards.slice(0,2)){const r=await call('/api/scan-cards/'+card.id+'/auto-save','POST',{revision:card.revision});assert.equal(r.status,200,JSON.stringify(r.data));}
  await addHistory(db,{historyDays,entryId,vlbBatch});
  if(postgres){
   // Do not run retention DDL while the synthetic history is bulk-loaded.
   books.stopBatchRetention?.();
   await postgres.prepare(DAY);
  }

  const tableRows=async()=>{await db.query('SELECT pg_stat_force_next_flush()');return new Map((await db.query('SELECT relname,COALESCE(seq_tup_read,0)::bigint AS seq,COALESCE(idx_tup_fetch,0)::bigint AS idx FROM pg_stat_user_tables')).rows.map(r=>[r.relname,{seq:Number(r.seq),idx:Number(r.idx)}]));};
  const measure=async(name,path,method='GET',body)=>{
   await new Promise(r=>setTimeout(r,150));
   const before=await tableRows();log=[];
   const answer=await call(path,method,body);
   const statements=log;log=null;
   const after=await tableRows(),tables={};let rows=0;
   for(const [t,v] of after){const b=before.get(t)||{seq:0,idx:0},seq=v.seq-b.seq,idx=v.idx-b.idx;if(seq||idx)tables[t]={seq,idx};if(CARD_TABLES.includes(t))rows+=seq+idx;}
   // Each read statement is run once more on its own to find the one that reads the old records.
   const reads=[];
   for(const [i,s] of statements.entries()){
    if(!/^\s*(?:SELECT|WITH)\b/i.test(s.q)||/FOR UPDATE|FOR SHARE|nextval|pg_advisory/i.test(s.q))continue;
    const b=await tableRows();try{await db.query(s.q,s.a);}catch{continue;}const a=await tableRows();
    let n=0;for(const t of CARD_TABLES){const x=a.get(t),y=b.get(t);if(x&&y)n+=x.seq+x.idx-y.seq-y.idx;}
    reads.push({i,rows:n,sql:s.q.replace(/\s+/g,' ').trim()});
   }
   return {name,status:answer.status,statements:statements.length,sql:statements.map(x=>x.q),rows,tables,reads,answer:answer.data};
  };
  await service.stop({drainMs:0});
  const third=(await call('/api/scan-batches/'+entryId)).data.cards[2],B='/api/vlb-batches/'+vlbBatch;
  // As at the site: every card saved, the loading machine's ELB written (it needs Lock VLB first), then Close runs
  // the whole chain (Lock VLB, Lock LMV, Lock DLB, close) in one call.
  const readyToClose=async()=>{
   for(const card of (await call('/api/scan-batches/'+entryId)).data.cards.slice(3)){const r=await call('/api/scan-cards/'+card.id+'/auto-save','POST',{revision:card.revision});assert.equal(r.status,200,JSON.stringify(r.data));}
   for(const step of ['lock-vlb','lock-lmv','lock-dlb']){const r=await call(B+'/'+step,'POST',{});assert.equal(r.status,200,step+': '+JSON.stringify(r.data).slice(0,400));}
   const elb=await call(B+'/fleet/5','POST',{manualShift:'batch',shiftHours:8,shiftStatus:'working',employeeId:'100090',openingHmr:200,closingHmr:205});
   assert.ok(elb.status<300,'ELB: '+JSON.stringify(elb.data).slice(0,400));
   const unlock=await call(B+'/unlock-vlb','POST',{reason:'speed gate: measure the whole close chain'});assert.equal(unlock.status,200,'unlock: '+JSON.stringify(unlock.data).slice(0,400));
  };
  if(benchmark)return await benchmark({books,call,B,entryId,cards,db,readyToClose,start(){log=[]},stop(name){if(name&&process.env.BENCH_SQL===name)console.error(log.map(({q})=>q.replace(/\s+/g,' ').slice(0,105)).join('\n'));const n=log.length;log=null;return n}});
  const actions=[
   await measure('scan batch list','/api/scan-batches'),
   await measure('open scan batch','/api/scan-batches/'+entryId),
   await measure('open VLB batch','/api/vlb-batches/'+vlbBatch),
   await measure('card auto-save','/api/scan-cards/'+third.id+'/auto-save','POST',{revision:third.revision,deferArchive:true}),
   await measure('view report',B+'?view=report').then(async result=>{
    const board=(await call(B)).data;
    for(const field of ['records','zeroTripEntries','stage'])assert.deepEqual(result.answer[field],board[field],field);
    return result;
   }),
   await measure('scan progress','/api/scan-batches/'+entryId+'?progress=1&afterSave=1'),
   await readyToClose().then(()=>measure('close batch',B+'/close','POST',{response:'receipt'})),
  ];
  const [,,initial,saved,report,progress,closed]=actions.map(a=>a.answer);
  assert.equal(initial.records.length,2);
  assert.equal(report.records.length,3,'the report sees the save even while the old board is cached');
  assert.equal(report.zeroTripEntries.length,initial.zeroTripEntries.length);
  assert.ok(report.records.some(row=>String(row.id)===String(saved.record.id)));
  assert.equal(progress.cards.find(c=>c.id===third.id).revision,saved.postedRevision);
  assert.ok(closed.committed&&closed.closed_at&&!closed.records);
  const finalReport=(await call(B+'?view=report')).data,full=(await call(B)).data;
  const compact=(await call(B,'GET',undefined,{'X-MIS-Audit':'board'})).data;
  const again=(await call(B)).data;
  assert.deepEqual(compact.records,full.records);
  assert.deepEqual(again.audit,full.audit,'compact reads cannot replace full history');
  assert.ok(full.audit.some(event=>event.action==='card_added'&&event.detail.after?.data));
  const expected=structuredClone(full.audit);
  for(const event of expected)if(event.action==='card_added'&&!event.detail.before)delete event.detail.after.data;
  assert.deepEqual(compact.audit,expected);
  assert.equal(full.records.length,CARDS);
  for(const field of ['records','zeroTripEntries','machineReport','stage'])assert.deepEqual(finalReport[field],full[field],field);
  return actions;
 }finally{await close();}
}

// Earlier days of the same site and of nine other sites: the two saved cards ten times a day at each site, a scan
// entry a day at each site with ten cards left unsaved, and a closed batch a day at each site.
async function addHistory(db,{historyDays,entryId,vlbBatch}){
 const sites=`(SELECT 0 AS s UNION ALL SELECT generate_series(1,${OTHER_SITES}))`;
 const siteName=`CASE WHEN s=0 THEN '${SITE}' ELSE 'Site '||s END`;
 await db.query(`INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by,created_at)
  SELECT l.book_no||'-H'||d||'-'||s||'-'||k,l.book_type,l.book_date-d,${siteName},l.asset_id,
   l.data-'scanCardId'-'scanBatchId'||jsonb_build_object('bookDate',(l.book_date-d)::text,'location',${siteName},'scanCardNumber',COALESCE(l.data->>'scanCardNumber','')||'-'||s||'-'||k),
   gen_random_uuid(),l.created_by,l.created_at-d*INTERVAL '1 day'
  FROM mis_log_books l CROSS JOIN generate_series(1,$1::int) d CROSS JOIN ${sites} x CROSS JOIN generate_series(1,${HISTORY_CARDS}) k
  WHERE l.deleted_at IS NULL AND l.book_date=$2::date`,[historyDays,DAY]);
 await db.query(`INSERT INTO mis_scan_batches
  SELECT (jsonb_populate_record(NULL::mis_scan_batches,to_jsonb(b)||jsonb_build_object('id',md5('h'||d||'-'||s)::uuid,'name',b.name||' H'||d||'-'||s,
   'created_at',b.created_at-d*INTERVAL '1 day','expected_context',b.expected_context||jsonb_build_object('bookDate',(DATE '${DAY}'-d)::text,'location',${siteName})))).*
  FROM mis_scan_batches b CROSS JOIN generate_series(1,$1::int) d CROSS JOIN ${sites} x WHERE b.id=$2`,[historyDays,entryId]);
 await db.query(`INSERT INTO mis_scan_cards
  SELECT (jsonb_populate_record(NULL::mis_scan_cards,to_jsonb(c)||jsonb_build_object('id',gen_random_uuid(),'batch_id',md5('h'||d||'-'||s)::uuid,'ordinal',k,'status','review','image_hash',md5('i'||d||'-'||s||'-'||k),'fingerprint',md5('f'||d||'-'||s||'-'||k),'upload_key',gen_random_uuid(),
   'created_at',c.created_at-d*INTERVAL '1 day'))).*
  FROM (SELECT * FROM mis_scan_cards WHERE batch_id=$2 ORDER BY ordinal LIMIT 1) c CROSS JOIN generate_series(1,$1::int) d CROSS JOIN ${sites} x CROSS JOIN generate_series(1,${HISTORY_CARDS}) k`,[historyDays,entryId]);
 await db.query(`INSERT INTO mis_vlb_batches
  SELECT (jsonb_populate_record(NULL::mis_vlb_batches,to_jsonb(v)||jsonb_build_object('id',md5('v'||d||'-'||s)::uuid,'name',v.name||' H'||d||'-'||s,'book_date',(v.book_date-d)::text,
   'site',${siteName},'request_key',gen_random_uuid(),'closed_at',v.created_at-d*INTERVAL '1 day','stage','closed','created_at',v.created_at-d*INTERVAL '1 day'))).*
  FROM mis_vlb_batches v CROSS JOIN generate_series(1,$1::int) d CROSS JOIN ${sites} x WHERE v.id=$2`,[historyDays,vlbBatch]);
 await db.exec('ANALYZE');
}

if(process.env.MIS_ISOLATED_SHIFT==='1'&&process.argv[1]?.endsWith('mis-isolated-shift.mjs')){
 // The local PostgreSQL driver invokes shift after loading this module.
}else if(process.env.MIS_LOCAL_BENCH==='1'){
 const {run}=await import('../scripts/mis-local-benchmark.mjs');
 await run(shift);
}else test('speed gate: the seven site actions do not read more as the history grows, and stay within their statement budget',{timeout:240000},async()=>{
 const short=await shift(SHORT_DAYS),long=await shift(LONG_DAYS);
 const problems=[];
 for(const [i,action] of long.entries()){
  const before=short[i];
  assert.equal(action.status,before.status,`${action.name}: answered ${before.status} with ${SHORT_DAYS} days of history and ${action.status} with ${LONG_DAYS} (${JSON.stringify(action.answer).slice(0,300)})`);
  assert.ok(action.status===200,`${action.name} failed: ${JSON.stringify(action.answer).slice(0,300)}`);
  const counted=list=>list.filter(x=>!MASTER_READ.test(x));
  if(counted(action.sql).length!==counted(before.sql).length){
   const shape=list=>counted(list).map(x=>x.replace(/\s+/g,' ').slice(0,160)),was=shape(before.sql),now=shape(action.sql);
   const extra=now.filter(x=>!was.includes(x)),gone=was.filter(x=>!now.includes(x));
   problems.push(`${action.name} sends ${action.statements} database statements with ${LONG_DAYS} days of history and ${before.statements} with ${SHORT_DAYS}: it repeats work for old records.`+extra.map(x=>'\n   only with '+LONG_DAYS+' days: '+x).join('')+gone.map(x=>'\n   only with '+SHORT_DAYS+' days: '+x).join(''));
  }
  if(action.rows>before.rows*ROW_SLACK+ROW_FLOOR){
   const grew=action.reads.map(r=>({...r,was:before.reads.find(x=>x.i===r.i)?.rows??0})).filter(r=>r.rows>r.was*ROW_SLACK+50).sort((x,y)=>y.rows-x.rows).slice(0,3);
   problems.push(`${action.name} reads ${action.rows.toLocaleString('en-IN')} card rows with ${LONG_DAYS} days of history and ${before.rows.toLocaleString('en-IN')} with ${SHORT_DAYS}: it reads old records and will get slower every day.`+grew.map(r=>`\n   statement ${r.i+1} reads ${r.was} → ${r.rows} rows: ${r.sql.slice(0,400)}`).join(''));
  }
  if(action.statements>BUDGET[action.name])problems.push(`${action.name} sends ${action.statements} database statements; its budget is ${BUDGET[action.name]}.`);
 }
 console.log(`speed gate (${SHORT_DAYS} → ${LONG_DAYS} days of history):\n`+long.map((a,i)=>`  ${a.name.padEnd(16)} ${short[i].statements} → ${a.statements} statements, ${short[i].rows} → ${a.rows} card rows read (HTTP ${a.status})`).join('\n'));
 if(problems.length)console.log(`rows read per table (${SHORT_DAYS} → ${LONG_DAYS} days):\n`+long.map((a,i)=>'  '+a.name+': '+Object.entries(a.tables).map(([t,v])=>{const b=short[i].tables[t]||{seq:0,idx:0};return t+' '+(b.seq+b.idx)+'→'+(v.seq+v.idx)+(v.seq>b.seq?' (scan)':'');}).filter(x=>!/ (\d+)→\1$/.test(x)).join(', ')).join('\n'));
 // SPEED_GATE_DETAIL=1: the read statements of each action that read the most card rows.
 if(process.env.SPEED_GATE_DETAIL)for(const a of long)console.log('\n== '+a.name+'\n'+[...a.reads].sort((x,y)=>y.rows-x.rows).slice(0,4).map(r=>`  ${r.rows} rows, statement ${r.i+1}: ${r.sql.slice(0,700)}`).join('\n'));
 assert.deepEqual(problems,[],'SPEED GATE refused this change:\n'+problems.join('\n'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {deletedLmvReportCards,OT_DAY_CARDS_SQL,registerManpowerReports,slimCards} from '../server/routes/manpower-report-api.mjs';
import {OT_STEP_FIELDS} from '../shared/ot-steps.mjs';
import {SHIFT_ATTENDANCE_SCHEMA} from '../server/routes/shift-attendance.mjs';
import {VLB_TRIP_HANDOVER_SCHEMA} from '../server/rules/vlb-trip-handover-schema.mjs';
import {REPORT_KEPT_SCHEMA} from '../server/services/report-kept.mjs';

const connectionString=process.env.DELETION_TEST_DATABASE_URL;
// The saved books of one day (10 Nov 2026): Shift A and B cards of one driver at Sasti, one at Jayant, one deleted.
async function booksFixture(t,prefix){
 const target=new URL(connectionString);assert.ok(['localhost','127.0.0.1'].includes(target.hostname)&&target.pathname==='/caliber_mis');
 const {default:pg}=await import('pg');
 const schema=prefix+'_'+randomUUID().replaceAll('-',''),bootstrap=new pg.Client({connectionString});await bootstrap.connect();await bootstrap.query('CREATE SCHEMA '+schema);
 const pool=new pg.Pool({connectionString,options:'-c search_path='+schema});
 t.after(async()=>{await pool.end();await bootstrap.query('DROP SCHEMA '+schema+' CASCADE');await bootstrap.end();});
 await pool.query(`CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE mis_log_books(id BIGINT PRIMARY KEY,book_no TEXT,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,deleted_at TIMESTAMPTZ,revision INTEGER NOT NULL DEFAULT 1,created_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE mis_vlb_batches(id UUID PRIMARY KEY,name TEXT,site TEXT,book_date DATE,closed_at TIMESTAMPTZ,archived_at TIMESTAMPTZ,deleted_at TIMESTAMPTZ,shift TEXT,stage TEXT,closure_revision INTEGER NOT NULL DEFAULT 0,created_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE mis_vlb_batch_entries(batch_id UUID,logbook_id BIGINT);CREATE TABLE mis_elb_batch_entries(batch_id UUID,logbook_id BIGINT);CREATE TABLE mis_dlb_batch_entries(batch_id UUID,logbook_id BIGINT,snapshot JSONB);`+SHIFT_ATTENDANCE_SCHEMA+VLB_TRIP_HANDOVER_SCHEMA+REPORT_KEPT_SCHEMA);
 for(const [id,master_name,record_data] of [[1,'Equipment master',{door:'V1',site:'Sasti OC',category:'Vehicle',group:'Tipper',make:'Volvo',model:'FMX'}],[21,'Employee master',{caliberId:'101',caliberCode:'CMLL101',name:'Example Driver'}],[31,'Shift Master',{site:'Sasti OC',shiftCode:'A',startTime:'05:00',endTime:'13:00'}],[32,'Shift Master',{site:'Sasti OC',shiftCode:'B',startTime:'13:00',endTime:'21:00'}]])await pool.query('INSERT INTO master_records VALUES($1,$2,$3)',[id,master_name,record_data]);
 const batchId=randomUUID();await pool.query("INSERT INTO mis_vlb_batches VALUES($1,'TEST BATCH','Sasti OC','2026-11-10',NOW(),NULL,NULL,'S1','closed')",[batchId]);
 for(const [id,shift,site,deleted] of [[1,1,'Sasti OC',null],[2,2,'Sasti OC',null],[3,1,'Jayant OC',null],[4,1,'Sasti OC','2026-11-11']]){
  const data={bookDate:'2026-11-10',location:site,door:'V1',assetId:1,employeeId:21,caliberId:'101',shiftId:30+shift,bookShiftCode:'S'+shift,shiftName:'Shift '+(shift===1?'A':'B'),masterShiftStart:shift===1?'05:00':'13:00',openingHmr:100,closingHmr:shift===1?108:107,openingKmr:100,closingKmr:140,trips:[{equipmentName:'E1',tripCount:5}],timeMode:'without'};
  await pool.query("INSERT INTO mis_log_books VALUES($1,$2,'vehicle','2026-11-10',$3,1,$4,$5)",[id,'CARD-'+id,site,data,deleted]);if(id===1)await pool.query('INSERT INTO mis_vlb_batch_entries VALUES($1,$2)',[batchId,id]);
 }
 return {pool,batchId};
}
test('manpower HTTP report reads scoped saved books and batches from PostgreSQL',{skip:!connectionString},async t=>{
 const {default:express}=await import('express');
 const {withVlbTripHandovers}=await import('../shared/vlb-trip-handover.mjs');
 const {pool,batchId}=await booksFixture(t,'manpower');
 // The lane is written down, to see what each read asks of it (it runs every read, as the direct lane does).
 const laneAsked=[],lane={run:(key,compute,options)=>{laneAsked.push({key,options});return compute();},stats:()=>null};
 const app=express();registerManpowerReports(app,{pool,lane,ensureBooks:async()=>{},withHandovers:withVlbTripHandovers,protect:[(req,res,next)=>{if(req.headers.authorization!=='Bearer fixture')return res.status(401).json({error:'Sign in'});req.logBookScope={sites:['sasti ob']};next();}]});app.use((e,req,res,next)=>res.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));t.after(()=>{server.closeAllConnections();server.close();});
 const url=`http://127.0.0.1:${server.address().port}/api/reports/manpower?from=2026-11-10&to=2026-11-10`;
 assert.equal((await fetch(url)).status,401);
 const response=await fetch(url,{headers:{Authorization:'Bearer fixture'}}),payload=await response.json();assert.equal(response.status,200,JSON.stringify(payload));assert.equal(payload.details.length,2);assert.equal(payload.performance.length,2);assert.equal(payload.ot[0].combinedHours,15);assert.equal(payload.ot[0].severity,'red');assert.equal(payload.performance[0].trips,5);assert.ok(payload.details.every(r=>r.site==='Sasti OC'));assert.equal(payload.options.batches[0].label,'TEST BATCH');
 assert.equal((await fetch(url+'&site=Jayant%20OC',{headers:{Authorization:'Bearer fixture'}})).status,403);
 // The batch's shift and stage are read from the batch table: Shift 1 has a closed batch, and only this login's site is listed.
 assert.deepEqual(payload.attendanceShifts.find(b=>b.shift==='S1'),{siteKey:'sasti ob',date:'2026-11-10',shift:'S1',state:'closed',batch:'TEST BATCH'});assert.deepEqual([...new Set(payload.attendanceShifts.map(b=>b.siteKey))],['sasti ob']);assert.deepEqual(payload.attendanceSites,[{siteKey:'sasti ob',site:'Sasti OC'}]);
 const filtered=await (await fetch(url+'&batch='+batchId,{headers:{Authorization:'Bearer fixture'}})).json();assert.equal(filtered.details.length,1);assert.match(filtered.ot[0].shifts,/S1.*S2/);
 // OT & Multiple Duties reads the same cases week by week, with only the duty fields and each card's batches.
 const ot=await (await fetch(url+'&view=ot',{headers:{Authorization:'Bearer fixture'}})).json();
 assert.deepEqual(ot.ot,payload.ot);assert.deepEqual(ot.otDuties,payload.otDuties);assert.deepEqual(ot.otSites,payload.otSites);assert.deepEqual(ot.options.batches,payload.options.batches);
 assert.match(ot.ot[0].batches,/TEST BATCH/);
 // 6 Dec 2026 (owner: "do the same old way ... and all the connected report"): the OT screen downloads only what its
 // steps read (parts=steps) once, and works every step out in the browser.
 const otSteps=await (await fetch(url+'&view=ot&parts=steps',{headers:{Authorization:'Bearer fixture'}})).json();
 assert.deepEqual(Object.keys(otSteps),OT_STEP_FIELDS.filter(field=>field in ot),'only the fields the steps read');
 for(const field of Object.keys(otSteps))if(field!=='generatedAt')assert.deepEqual(otSteps[field],ot[field],field);
 assert.ok(Object.keys(ot).some(field=>!OT_STEP_FIELDS.includes(field)),'the whole answer holds lists the steps never read');
 // Refresh on that screen (fresh=1): the lane is told to read again, under the key of the ordinary read, so the answer
 // read now takes the kept one's place. An ordinary read asks nothing of the kind.
 const stepsAsk=laneAsked.at(-1);assert.deepEqual(stepsAsk.options,{refresh:false});
 const otFresh=await (await fetch(url+'&view=ot&parts=steps&fresh=1',{headers:{Authorization:'Bearer fixture'}})).json();
 assert.deepEqual({...otFresh,generatedAt:''},{...otSteps,generatedAt:''},'the same reading');
 assert.deepEqual(laneAsked.at(-1),{key:stepsAsk.key,options:{refresh:true}});
 assert.doesNotMatch(stepsAsk.key,/fresh/);
 const otBatch=await (await fetch(url+'&view=ot&batch='+batchId,{headers:{Authorization:'Bearer fixture'}})).json();assert.deepEqual(otBatch.ot,filtered.ot);
 // 29 Nov 2026: 10 Nov is long finished, so its week is kept; a repeat gives the same answer, and a card put into another
 // batch (of another date, so neither the card nor the week's batches change) is still seen: its week is built again.
 const otAgain=await (await fetch(url+'&view=ot',{headers:{Authorization:'Bearer fixture'}})).json();assert.deepEqual({...otAgain,generatedAt:''},{...ot,generatedAt:''});
 const lateBatch=randomUUID();await pool.query("INSERT INTO mis_vlb_batches VALUES($1,'LATE BATCH','Sasti OC','2026-11-20',NULL,NULL,NULL,'S2','vlb_open')",[lateBatch]);await pool.query('INSERT INTO mis_vlb_batch_entries VALUES($1,2)',[lateBatch]);
 const otMoved=await (await fetch(url+'&view=ot',{headers:{Authorization:'Bearer fixture'}})).json();assert.match(otMoved.ot[0].batches,/LATE BATCH/,'the card in another batch is seen');
 await pool.query('DELETE FROM mis_vlb_batch_entries WHERE batch_id=$1',[lateBatch]);
 // The other four Manpower tabs read week by week as well and get only their own tables, the same as the full read.
 for(const [view,tables] of Object.entries({category:['details','summary'],reconciliation:['fleet','fleetWork'],performance:['performance'],equipment:['attendanceEquipment','attendanceShifts']})){
  const response=await fetch(url+'&view='+view,{headers:{Authorization:'Bearer fixture'}}),weekly=await response.json();assert.equal(response.status,200,view+' '+JSON.stringify(weekly));
  for(const table of tables)assert.deepEqual(weekly[table],payload[table],view+' '+table);
  assert.deepEqual(weekly.totals,payload.totals,view+' totals');assert.deepEqual(weekly.otSites,payload.otSites);assert.deepEqual(weekly.options.batches,payload.options.batches);assert.equal(weekly.otDuties,undefined);
 }
 const category=await (await fetch(url+'&view=category&batch='+batchId,{headers:{Authorization:'Bearer fixture'}})).json();assert.deepEqual(category.details,filtered.details);assert.match(category.details[0].batches,/TEST BATCH/);
 // Manpower by Category now gets the counts of every card (built on a worker thread) and one date's cards on their own.
 const {manpowerCategoryCells}=await import('../server/rules/manpower-report.mjs');
 const counts=await (await fetch(url+'&view=category-counts',{headers:{Authorization:'Bearer fixture'}})).json();
 assert.deepEqual(counts.cells,manpowerCategoryCells(payload.details));assert.deepEqual(counts.summary,payload.summary);assert.deepEqual(counts.totals,payload.totals);assert.equal(counts.details,undefined);
 const cards=await (await fetch(url+'&view=category-cards',{headers:{Authorization:'Bearer fixture'}})).json();assert.deepEqual(cards.details,payload.details);
});

// Stage 2 of "every report ready at 4 a.m." (4 Dec 2026): OT dates are kept in the database as well, so a fresh server
// (a release, the other instance) finds them and builds none; and today and yesterday are kept too, until a shift ends.
test('OT dates kept in the database are found by a fresh server, and today is built again only when a shift ends',{skip:!connectionString},async t=>{
 const {default:express}=await import('express');
 const {withVlbTripHandovers}=await import('../shared/vlb-trip-handover.mjs');
 const {createTextCache}=await import('../server/services/attendance-answer-cache.mjs');
 const {buildReportInWorker}=await import('../server/services/report-build-pool.mjs');
 const {keptSites}=await import('../server/services/report-kept.mjs');
 const {pool}=await booksFixture(t,'otkept');
 let clock=Date.parse('2026-11-10T12:00:00+05:30');
 const serve=async({rulesVersion}={})=>{
  const builds=[],app=express();
  const api=registerManpowerReports(app,{pool,ensureBooks:async()=>{},withHandovers:withVlbTripHandovers,answerCache:createTextCache(),otDays:createTextCache(),clock:()=>clock,
   ...(rulesVersion?{rulesVersion}:{}),
   buildInWorker:(task,input)=>{builds.push(task);return buildReportInWorker(task,input);},protect:[(req,res,next)=>{req.logBookScope={sites:['sasti ob']};next();}]});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));t.after(()=>{server.closeAllConnections();server.close();});
  const read=async()=>{
   const response=await fetch(`http://127.0.0.1:${server.address().port}/api/reports/manpower?from=2026-11-10&to=2026-11-10&view=ot`),body=await response.json();
   assert.equal(response.status,200,JSON.stringify(body));await api.kept.flush();return {...body,generatedAt:''};
  };
  return {builds,read};
 };
 // 12:00 on 10 Nov: the date is today. It is built once and kept, with its cards, in the database.
 const first=await serve(),answer=await first.read();
 assert.deepEqual(first.builds,['manpower-ot-days','manpower-ot-answer']);assert.equal(answer.ot[0].severity,'red');
 const kept=(await pool.query('SELECT family,book_date::text AS date,sites FROM mis_report_kept ORDER BY family')).rows;
 assert.deepEqual(kept.map(r=>[r.family,r.date]),[['ot','2026-11-10'],['ot-cards','2026-11-10']]);
 assert.deepEqual(kept[0].sites,keptSites(['sasti ob']),'the piece names the login\'s sites');
 // 12:30: no shift has ended since. A fresh server finds the date and its cards in the database and builds none.
 clock=Date.parse('2026-11-10T12:30:00+05:30');
 const second=await serve();
 assert.deepEqual(await second.read(),answer);assert.deepEqual(second.builds,['manpower-ot-answer'],'the fresh server builds no date');
 assert.deepEqual(await first.read(),answer);assert.deepEqual(first.builds.slice(2),['manpower-ot-answer'],'today is kept while no shift ends');
 // A release with other rule code does not use what the old code built: it builds the date again (review, 4 Dec 2026).
 const released=await serve({rulesVersion:'next-release'});
 assert.deepEqual(await released.read(),answer);assert.deepEqual(released.builds,['manpower-ot-days','manpower-ot-answer'],'other rules build the date again');
 assert.equal((await pool.query("SELECT count(*)::int AS n FROM mis_report_kept WHERE family='ot'")).rows[0].n,1,'the new piece replaces the old one in its slot');
 // 13:30: Shift A ended at 13:00, so today is built again (its cards are found); the newer piece replaces the older one.
 clock=Date.parse('2026-11-10T13:30:00+05:30');
 await first.read();assert.deepEqual(first.builds.slice(3),['manpower-ot-days','manpower-ot-answer']);
 assert.equal((await pool.query("SELECT count(*)::int AS n FROM mis_report_kept WHERE family='ot'")).rows[0].n,1,'one row per slot');
});

// The attendance register keeps its weeks and the HR feed its days the same way (Stage 2, 4 Dec 2026).
test('attendance weeks and HR feed days kept in the database are found by a fresh server, and built again when a shift ends',{skip:!connectionString},async t=>{
 const {default:express}=await import('express');
 const {withVlbTripHandovers}=await import('../shared/vlb-trip-handover.mjs');
 const {createTextCache}=await import('../server/services/attendance-answer-cache.mjs');
 const {buildReportInWorker}=await import('../server/services/report-build-pool.mjs');
 const {pool}=await booksFixture(t,'attkept');
 // Shift B locked too, so the day is locked and the register counts it.
 await pool.query("INSERT INTO mis_vlb_batches VALUES($1,'B BATCH','Sasti OC','2026-11-10',NOW(),NULL,NULL,'S2','closed')",[randomUUID()]);
 let clock=Date.parse('2026-11-10T12:00:00+05:30');
 const serve=async()=>{
  const builds=[],app=express(),memory=createTextCache();
  const api=registerManpowerReports(app,{pool,ensureBooks:async()=>{},withHandovers:withVlbTripHandovers,answerCache:memory,readyAnswers:createTextCache(),dayPieces:createTextCache(),otDays:createTextCache(),
   clock:()=>clock,today:()=>'2026-11-10',useDayStore:false,readPunches:async()=>[],
   buildInWorker:(task,input)=>{builds.push(task);return buildReportInWorker(task,input);},protect:[(req,res,next)=>{req.logBookScope={sites:['sasti ob']};next();}]});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));t.after(()=>{server.closeAllConnections();server.close();});
  const register=async()=>{
   const response=await fetch(`http://127.0.0.1:${server.address().port}/api/reports/manpower/attendance?from=2026-11-10&to=2026-11-10`),body=await response.json();
   assert.equal(response.status,200,JSON.stringify(body));await api.kept.flush();return {...body,generatedAt:''};
  };
  const feed=async()=>{const days=await api.hrFeedDays({from:'2026-11-10',to:'2026-11-10'});await api.kept.flush();return days;};
  return {builds,register,feed};
 };
 const built=(list,task)=>list.filter(name=>name===task).length;
 // 12:00 on 10 Nov (today): the register's week and the feed's date are built and kept in the database.
 const first=await serve(),week=await first.register(),days=await first.feed();
 assert.equal(built(first.builds,'attendance-week'),1);assert.equal(built(first.builds,'attendance-days'),1);
 assert.ok(week.otDuties.length>0,'the register lists the locked shift');
 const families=(await pool.query('SELECT family,count(*)::int AS n FROM mis_report_kept GROUP BY family ORDER BY family')).rows;
 // 6 Dec 2026: the week's questions (who it asks the Employee master for) are kept beside it, one row per week slot.
 assert.deepEqual(families,[{family:'attendance-day',n:1},{family:'attendance-week',n:1},{family:'attendance-week-people',n:1}]);
 // 12:30: a fresh server finds both and builds neither; the answers are the same.
 clock=Date.parse('2026-11-10T12:30:00+05:30');
 const second=await serve();
 assert.deepEqual(await second.register(),week);assert.deepEqual(await second.feed(),days);
 assert.equal(built(second.builds,'attendance-week'),0,'no week built');assert.equal(built(second.builds,'attendance-days'),0,'no date built');
 // 13:30: Shift A ended at 13:00; both are built again, and each slot still holds one row.
 clock=Date.parse('2026-11-10T13:30:00+05:30');
 await second.register();await second.feed();
 assert.equal(built(second.builds,'attendance-week'),1);assert.equal(built(second.builds,'attendance-days'),1);
 assert.deepEqual((await pool.query('SELECT family,count(*)::int AS n FROM mis_report_kept GROUP BY family ORDER BY family')).rows,families);
});

// Owner, 6 Dec 2026: "make the month read faster also". A kept week is keyed by the people it names, with the real list
// hashes of PostgreSQL: an edit of an employee no card names leaves it kept, on a fresh server too; an edit of its driver
// builds it again (server/rules/attendance-week-people.mjs).
test('a kept week of the register outlives an edit of an employee it does not name, and is built again for its driver',{skip:!connectionString},async t=>{
 const {default:express}=await import('express');
 const {withVlbTripHandovers}=await import('../shared/vlb-trip-handover.mjs');
 const {createTextCache}=await import('../server/services/attendance-answer-cache.mjs');
 const {buildReportInWorker}=await import('../server/services/report-build-pool.mjs');
 const {pool}=await booksFixture(t,'weekpeople');
 await pool.query("INSERT INTO mis_vlb_batches VALUES($1,'B BATCH','Sasti OC','2026-11-10',NOW(),NULL,NULL,'S2','closed')",[randomUUID()]);
 await pool.query("INSERT INTO master_records VALUES(22,'Employee master',$1)",[{caliberId:'202',caliberCode:'CMLL202',name:'Somebody Else',designation:'Clerk'}]);
 const serve=async()=>{
  const builds=[],app=express();
  const api=registerManpowerReports(app,{pool,ensureBooks:async()=>{},withHandovers:withVlbTripHandovers,answerCache:createTextCache(),readyAnswers:createTextCache(),dayPieces:createTextCache(),otDays:createTextCache(),
   clock:()=>Date.parse('2026-11-20T12:00:00+05:30'),today:()=>'2026-11-20',useDayStore:false,readPunches:async()=>[],
   buildInWorker:(task,input)=>{builds.push(task);return buildReportInWorker(task,input);},protect:[(req,res,next)=>{req.logBookScope={sites:['sasti ob']};next();}]});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));t.after(()=>{server.closeAllConnections();server.close();});
  const register=async()=>{
   const response=await fetch(`http://127.0.0.1:${server.address().port}/api/reports/manpower/attendance?from=2026-11-10&to=2026-11-10`),body=await response.json();
   assert.equal(response.status,200,JSON.stringify(body));await api.kept.flush();return {...body,generatedAt:''};
  };
  return {builds,register,people:api.kept.people};
 };
 const first=await serve(),week=await first.register();
 assert.deepEqual(first.builds,['attendance-week','attendance-answer']);assert.ok(week.otDuties.some(d=>d.employeeName==='Example Driver'));
 // HR Pulse's copy renames the clerk: a field the reports read, of a person no card names.
 await pool.query("UPDATE master_records SET record_data=record_data||'{\"name\":\"Renamed Else\"}' WHERE id=22");
 assert.deepEqual(await first.register(),week);
 assert.deepEqual(first.builds.slice(2),['attendance-people'],'the same server checks its people once and builds nothing');
 assert.deepEqual(first.people(),{checked:1,same:1,moved:0,outside:0,failed:0});
 const second=await serve();
 assert.deepEqual(await second.register(),week);
 assert.deepEqual(second.builds,['attendance-people','attendance-answer'],'a fresh server finds the week by its people and builds none');
 // The card's driver is renamed: the week is built again, and the new piece replaces the old one in its slot.
 await pool.query("UPDATE master_records SET record_data=record_data||'{\"name\":\"Renamed Driver\"}' WHERE id=21");
 const renamed=await second.register();
 assert.deepEqual(second.builds.slice(2),['attendance-people','attendance-week','attendance-answer']);
 assert.ok(renamed.otDuties.every(d=>d.employeeName==='Renamed Driver'));
 assert.deepEqual((await pool.query('SELECT family,count(*)::int AS n FROM mis_report_kept GROUP BY family ORDER BY family')).rows,[{family:'attendance-week',n:1},{family:'attendance-week-people',n:1}]);
 const third=await serve();
 assert.deepEqual(await third.register(),renamed);assert.deepEqual(third.builds,['attendance-people','attendance-answer']);
});

// The four Manpower views keep their weeks the same way (Stage 2, 4 Dec 2026).
test('Manpower view weeks kept in the database are found by a fresh server, and a saved card builds its week again',{skip:!connectionString},async t=>{
 const {default:express}=await import('express');
 const {withVlbTripHandovers}=await import('../shared/vlb-trip-handover.mjs');
 const {createTextCache}=await import('../server/services/attendance-answer-cache.mjs');
 const {buildReportInWorker}=await import('../server/services/report-build-pool.mjs');
 const {pool}=await booksFixture(t,'viewkept');
 const clock=Date.parse('2026-11-10T12:00:00+05:30');
 const serve=async()=>{
  const builds=[],app=express();
  const api=registerManpowerReports(app,{pool,ensureBooks:async()=>{},withHandovers:withVlbTripHandovers,answerCache:createTextCache(),otDays:createTextCache(),clock:()=>clock,
   buildInWorker:(task,input)=>{builds.push(task);return buildReportInWorker(task,input);},protect:[(req,res,next)=>{req.logBookScope={sites:['sasti ob']};next();}]});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));t.after(()=>{server.closeAllConnections();server.close();});
  const read=async view=>{
   const response=await fetch(`http://127.0.0.1:${server.address().port}/api/reports/manpower?from=2026-11-10&to=2026-11-10&view=${view}`),body=await response.json();
   assert.equal(response.status,200,JSON.stringify(body));await api.kept.flush();return {...body,generatedAt:''};
  };
  return {builds,read};
 };
 const weeksBuilt=list=>list.filter(name=>name==='manpower-view-week').length;
 const rows=async()=>(await pool.query("SELECT count(*)::int AS n FROM mis_report_kept WHERE family IN ('manpower-equipment','manpower-performance')")).rows[0].n;
 // Each view's week is built once and kept in the database.
 const first=await serve(),equipment=await first.read('equipment'),performance=await first.read('performance');
 assert.equal(weeksBuilt(first.builds),2);assert.equal(await rows(),2);
 assert.deepEqual(performance.performance.map(p=>[p.shift,p.hours]),[['S1',8],['S2',7]]);
 // A fresh server finds both weeks and builds neither; the answers are the same.
 const second=await serve();
 assert.deepEqual(await second.read('equipment'),equipment);assert.deepEqual(await second.read('performance'),performance);
 assert.equal(weeksBuilt(second.builds),0,'no week built');
 // Shift B's card corrected: its week is built again with the new hours; the newer piece replaces the older one.
 await pool.query("UPDATE mis_log_books SET data=jsonb_set(data,'{closingHmr}','106'),revision=revision+1 WHERE id=2");
 const corrected=await second.read('performance');
 assert.equal(weeksBuilt(second.builds),1);assert.deepEqual(corrected.performance.map(p=>[p.shift,p.hours]),[['S1',8],['S2',6]]);
 assert.equal(await rows(),2,'one row per slot');
});

// 28 Nov 2026 (owner: "plz make the MIS read faster also"): the master lists are read again only when their mark moves.
// The mark is made of every line's id and the number of the change that last wrote it (xmin); this is the real database
// saying that it moves with every insert, edit and delete, that nothing else moves it, and that it belongs to the read's
// own snapshot.
test('the mark of the master lists moves with every insert, edit and delete, and only then',{skip:!connectionString},async t=>{
 const target=new URL(connectionString);assert.ok(['localhost','127.0.0.1'].includes(target.hostname)&&target.pathname==='/caliber_mis');
 const {default:pg}=await import('pg');
 const {createKeptMasters,reportMastersText}=await import('../server/routes/manpower-report-api.mjs');
 const schema='masters_'+randomUUID().replaceAll('-',''),bootstrap=new pg.Client({connectionString});await bootstrap.connect();await bootstrap.query('CREATE SCHEMA '+schema);
 const pool=new pg.Pool({connectionString,options:'-c search_path='+schema});
 t.after(async()=>{await pool.end();await bootstrap.query('DROP SCHEMA '+schema+' CASCADE');await bootstrap.end();});
 await pool.query('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB)');
 const add=(name,data)=>pool.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',[name,data]).then(r=>r.rows[0].id);
 await add('Equipment master',{door:'V1',site:'Sasti OC'});
 const driver=await add('Employee master',{caliberId:'101',name:'Example Driver'});
 await add('Shift Master',{site:'Sasti OC',shiftCode:'A',startTime:'05:00',endTime:'13:00'});
 const keep=createKeptMasters(),names=text=>JSON.parse(text).employees.map(e=>e.name);
 const first=await keep(pool),again=await keep(pool);
 assert.deepEqual([first.kept,again.kept],[false,true]);
 assert.equal(first.mastersJson,(await reportMastersText(pool)).mastersJson,'the kept text is exactly what the database writes');
 assert.deepEqual(names(first.mastersJson),['Example Driver']);assert.equal(first.shifts.length,1);
 // An edit, an insert and a delete each give a new mark, and the text read then holds the change.
 await pool.query("UPDATE master_records SET record_data=record_data||'{\"name\":\"Renamed Driver\"}' WHERE id=$1",[driver]);
 const edited=await keep(pool);assert.equal(edited.kept,false);assert.deepEqual(names(edited.mastersJson),['Renamed Driver']);
 const second=await add('ERP Employee master',{caliberId:'102',name:'Second Driver'});
 const added=await keep(pool);assert.equal(added.kept,false);assert.deepEqual(names(added.mastersJson),['Renamed Driver','Second Driver']);
 await pool.query('DELETE FROM master_records WHERE id=$1',[second]);
 const removed=await keep(pool);assert.equal(removed.kept,false);assert.deepEqual(names(removed.mastersJson),['Renamed Driver']);
 assert.equal((await keep(pool)).kept,true);
 // A list the report does not read moves nothing.
 await add('Vehicle transfers',{door:'V1'});
 assert.equal((await keep(pool)).kept,true);
 // Inside a read's snapshot the mark is the snapshot's: a change made meanwhile is not seen, and neither is its text.
 const client=await pool.connect();
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.equal((await keep(client)).kept,true);
  await pool.query("UPDATE master_records SET record_data=record_data||'{\"name\":\"Changed Meanwhile\"}' WHERE id=$1",[driver]);
  const inside=await keep(client);
  assert.equal(inside.kept,true);assert.deepEqual(names(inside.mastersJson),['Renamed Driver']);
  await client.query('COMMIT');
 }finally{client.release();}
 const after=await keep(pool);assert.equal(after.kept,false);assert.deepEqual(names(after.mastersJson),['Changed Meanwhile']);
});

// 4 Dec 2026: HR Pulse's minute copy writes every changed person (hrCopiedAt, employeeMasterRevision), and a key made of the
// whole master text then threw away every kept OT and register piece. The key is now a hash per list of only the fields the
// reports read, the line ids and their order. This is the real database saying what moves a list's hash and what does not.
test('the masters key moves only with the fields the reports read, the lines and their order',{skip:!connectionString},async t=>{
 const target=new URL(connectionString);assert.ok(['localhost','127.0.0.1'].includes(target.hostname)&&target.pathname==='/caliber_mis');
 const {default:pg}=await import('pg');
 const {MASTERS_KEY_SQL,MASTER_NAMES}=await import('../server/routes/manpower-report-api.mjs');
 const schema='masterskey_'+randomUUID().replaceAll('-',''),bootstrap=new pg.Client({connectionString});await bootstrap.connect();await bootstrap.query('CREATE SCHEMA '+schema);
 const pool=new pg.Pool({connectionString,options:'-c search_path='+schema});
 t.after(async()=>{await pool.end();await bootstrap.query('DROP SCHEMA '+schema+' CASCADE');await bootstrap.end();});
 await pool.query('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB)');
 const add=(name,data)=>pool.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',[name,data]).then(r=>r.rows[0].id);
 const edit=(id,patch)=>pool.query('UPDATE master_records SET record_data=record_data||$2::jsonb WHERE id=$1',[id,JSON.stringify(patch)]);
 const hashes=async()=>Object.fromEntries((await pool.query(MASTERS_KEY_SQL,[MASTER_NAMES])).rows.map(r=>[r.master_name,r.hash]));
 const door=await add('Equipment master',{door:'V1',category:'Tipper',site:'Sasti OC'});
 const driver=await add('Employee master',{caliberId:'101',name:'Example Driver',designation:'Driver',site:'Sasti OC'});
 const user=await add('Users & employees',{login:'example',name:'Example User',passwordHash:'one'});
 const erp=await add('ERP Employee master',{caliberId:'102',name:'ERP Driver'});
 const shift=await add('Shift Master',{site:'Sasti OC',shiftCode:'A',startTime:'05:00',endTime:'13:00'});
 let before=await hashes(),longLine=null;
 assert.deepEqual(Object.keys(before),['ERP Employee master','Employee master','Equipment master','Shift Master','Users & employees'],'one row per list present, in a fixed order');
 for(const hash of Object.values(before))assert.match(hash,/^[0-9a-f]{32}$/);
 const same=async(label,change)=>{await change();assert.deepEqual(await hashes(),before,label);};
 const moves=async(label,lists,change)=>{
  await change();const now=await hashes();
  assert.deepEqual(Object.keys({...before,...now}).filter(name=>before[name]!==now[name]).sort(),[...lists].sort(),label);
  before=now;
 };
 // What HR's copy and the sync write, and what the reports never read, moves nothing.
 await same('HR copy marks',()=>edit(driver,{hrCopiedAt:'2026-12-04T10:00:00Z',employeeMasterRevision:7}));
 await same('HR contact',()=>edit(driver,{hrContact:'9999999999'}));
 await same('an employee line\'s site',()=>edit(driver,{site:'Jayant OC'}));
 await same('a password',()=>edit(user,{passwordHash:'two'}));
 await same('an equipment field outside the list',()=>edit(door,{pulseSyncedAt:'2026-12-04T10:00:00Z'}));
 await same('a list the reports do not read',()=>add('Vehicle transfers',{door:'V1'}));
 // What the reports read moves the hash of that list only.
 await moves('a name',['Employee master'],()=>edit(driver,{name:'Renamed Driver'}));
 await moves('a designation',['Employee master'],()=>edit(driver,{designation:'Operator'}));
 await moves('a Caliber ID',['Employee master'],()=>edit(driver,{caliberId:'111'}));
 await moves('a field set to null',['Employee master'],()=>edit(driver,{employeeCode:null}));
 await moves('a door',['Equipment master'],()=>edit(door,{door:'V2'}));
 await moves('a category',['Equipment master'],()=>edit(door,{category:'Dozer'}));
 await moves('any Shift Master field',['Shift Master'],()=>edit(shift,{note:'changed'}));
 await moves('a login',['Users & employees'],()=>edit(user,{login:'renamed'}));
 const third=await add('Employee master',{caliberId:'103',name:'Third Driver'});
 before=await hashes();
 await moves('a delete',['Employee master'],()=>pool.query('DELETE FROM master_records WHERE id=$1',[third]));
 await moves('an insert',['Employee master'],()=>add('Employee master',{caliberId:'103',name:'Third Driver'}));
 await moves('a line moved between employee lists',['ERP Employee master','Employee master'],()=>pool.query("UPDATE master_records SET master_name='Employee master' WHERE id=$1",[erp]));
 // A long line (over 2 KB, as live employee lines are) is stored apart from its row and fetched once: the same rules hold.
 const history=n=>Array.from({length:n},(_,i)=>((i+1)*2654435761>>>0).toString(36)).join(' ');
 await moves('a long line added',['Employee master'],async()=>{longLine=await add('Employee master',{caliberId:'190',name:'Long Line',history:history(500)});});
 assert.ok((await pool.query('SELECT pg_column_size(record_data) AS n FROM master_records WHERE id=$1',[longLine])).rows[0].n>1000);
 await same('an edit outside the lists on a long line',()=>edit(longLine,{history:history(520)}));
 await moves('a name on a long line',['Employee master'],()=>edit(longLine,{name:'Long Line Renamed'}));
 // The same lines under new ids are a new order: the hash holds the ids.
 await moves('the same line under a new id',['Equipment master'],async()=>{
  const data=(await pool.query('SELECT record_data FROM master_records WHERE id=$1',[door])).rows[0].record_data;
  await pool.query('DELETE FROM master_records WHERE id=$1',[door]);await add('Equipment master',data);
 });
 // The kept masters use the hashes: HR's copy keeps the text and the key; a name edit reads again under a new key.
 const {createKeptMasters}=await import('../server/routes/manpower-report-api.mjs');
 const keep=createKeptMasters(),first=await keep(pool);
 await edit(driver,{hrCopiedAt:'2026-12-04T11:00:00Z',employeeMasterRevision:8});
 const copied=await keep(pool);
 assert.deepEqual([copied.kept,copied.changed],[true,[]]);
 assert.equal(copied.mastersKey,first.mastersKey);assert.equal(copied.mastersJson,first.mastersJson);
 await edit(driver,{name:'Edited Again'});
 const renamed=await keep(pool);
 assert.deepEqual([renamed.kept,renamed.changed],[false,['Employee master']]);assert.notEqual(renamed.mastersKey,first.mastersKey);
 assert.ok(JSON.parse(renamed.mastersJson).employees.some(e=>e.name==='Edited Again'));
 // A fresh server makes the same key from the same lines.
 assert.equal((await createKeptMasters()(pool)).mastersKey,renamed.mastersKey);
 assert.deepEqual(keep.stats().sameKey,1);
});

// Site Sheet vs Trip Card (6 Dec 2026): the register cut to one site and the sheet's people is the register's own answer,
// cut (shared/site-sheet-cut.mjs); a site that is not the login's is refused.
test('the attendance of a site sheet is the register answer cut to its site and people',{skip:!connectionString},async t=>{
 const {default:express}=await import('express');
 const {withVlbTripHandovers}=await import('../shared/vlb-trip-handover.mjs');
 const {cutAnswerToSheet,sheetCut}=await import('../shared/site-sheet-cut.mjs');
 const {createTextCache}=await import('../server/services/attendance-answer-cache.mjs');
 const {pool}=await booksFixture(t,'sheetcut');
 // Every shift of the day closed at both sites, so the day is locked and its duties are read.
 for(const [site,shift] of [['Sasti OC','S2'],['Sasti OC','S3'],['Jayant OC','S1'],['Jayant OC','S2'],['Jayant OC','S3']])await pool.query("INSERT INTO mis_vlb_batches VALUES($1,$2,$3,'2026-11-10',NOW(),NULL,NULL,$4,'closed')",[randomUUID(),site+' '+shift,site,shift]);
 const app=express();app.use(express.json());
 const protect=[(req,res,next)=>{req.logBookScope={sites:req.headers['x-all']?null:['sasti ob']};next();}];
 const api=registerManpowerReports(app,{pool,ensureBooks:async()=>{},withHandovers:withVlbTripHandovers,answerCache:createTextCache(),readyAnswers:createTextCache(),dayPieces:createTextCache(),otDays:createTextCache(),today:()=>'2026-11-20',useDayStore:false,readPunches:async()=>[],protect});
 app.post('/api/reports/manpower/attendance-sheet/duties',...protect,api.sheetDuties);app.use((e,req,res,next)=>res.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));t.after(()=>{server.closeAllConnections();server.close();});
 const base=`http://127.0.0.1:${server.address().port}/api/reports/manpower/`;
 const ask=(body,headers={})=>fetch(base+'attendance-sheet/duties',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
 const whole=await (await fetch(base+'attendance?from=2026-11-10&to=2026-11-10',{headers:{'x-all':'1'}})).json();
 assert.ok(Array.isArray(whole.otDuties),JSON.stringify(whole));
 assert.ok(whole.otDuties.some(d=>d.siteKey!=='sasti ob')&&whole.otDuties.some(d=>d.siteKey==='sasti ob'),'the fixture has duties at both sites: '+JSON.stringify([whole.lockedDays,whole.otDuties.map(d=>d.siteKey)]));
 const response=await ask({site:'Sasti OC',from:'2026-11-10',to:'2026-11-10',ids:['CMPL999']},{'x-all':'1'}),cut=await response.json();
 assert.equal(response.status,200,JSON.stringify(cut));
 const expected=cutAnswerToSheet(whole,sheetCut('Sasti OC',['CMPL999']));
 assert.deepEqual({...cut,generatedAt:''},{...JSON.parse(JSON.stringify(expected)),generatedAt:''});
 assert.ok(cut.otDuties.length&&cut.otDuties.every(d=>d.siteKey==='sasti ob'));
 // The same person's duty at the other site comes along once his number is in the sheet.
 const withPerson=await (await ask({site:'Sasti OC',from:'2026-11-10',to:'2026-11-10',ids:['CMLL101']},{'x-all':'1'})).json();
 assert.equal(withPerson.otDuties.length,whole.otDuties.length);
 assert.equal((await ask({site:'Jayant OC',from:'2026-11-10',to:'2026-11-10',ids:[]})).status,403);
 assert.equal((await ask({site:'Sasti OC',from:'2026-11-10',to:'2026-11-10'})).status,400);
 assert.equal((await ask({site:'Sasti OC',from:'2026-11-10',to:'2027-11-10',ids:[]})).status,400);
});

test('OT card reads exclude ELB cards linked to a deleted batch and include them again after restore',{skip:!connectionString},async t=>{
 const {pool,batchId}=await booksFixture(t,'deleted_elb_parent');
 await pool.query("INSERT INTO mis_log_books (id,book_no,book_type,book_date,site,asset_id,data) VALUES (5,'ELB-LINKED','equipment','2026-11-10','Sasti OC',1,'{}'), (6,'ELB-UNLINKED','equipment','2026-11-10','Sasti OC',1,'{}')");
 await pool.query('INSERT INTO mis_elb_batch_entries VALUES($1,5)',[batchId]);
 const site='Sasti OC',date='2026-11-10',range={contextFrom:date,contextTo:date};
 const read=async()=>{
  const slim=(await slimCards(pool,range,[site],[],{withBatches:true})).filter(card=>card.book_type==='equipment');
  const {rows}=await pool.query(OT_DAY_CARDS_SQL,[[site],[date],date,date,[]]);
  const packed=JSON.parse(rows[0].cards).filter(card=>card.book_type==='equipment');
  assert.deepEqual(packed.map(card=>card.book_no),slim.map(card=>card.book_no));
  return slim;
 };
 assert.deepEqual((await read()).map(card=>card.book_no),['ELB-LINKED','ELB-UNLINKED']);
 assert.equal((await read())[0].batches[0].name,'TEST BATCH');
 await pool.query('UPDATE mis_vlb_batches SET deleted_at=NOW(),archived_at=NOW() WHERE id=$1',[batchId]);
 assert.deepEqual((await read()).map(card=>card.book_no),['ELB-UNLINKED']);
 await pool.query('UPDATE mis_vlb_batches SET deleted_at=NULL,archived_at=NULL WHERE id=$1',[batchId]);
 assert.deepEqual((await read()).map(card=>card.book_no),['ELB-LINKED','ELB-UNLINKED']);
});

test('deleted LMV batch read matches sites and shifts and preserves replacement duties',{skip:!connectionString},async t=>{
 const {pool}=await booksFixture(t,'deleted_lmv_parent');
 const date='2026-12-02',deletedAt='2026-12-03T05:00:00Z',startedAt='2026-12-01T05:00:00Z';
 const deleted=randomUUID(),otherDeleted=randomUUID(),replacement=randomUUID();
 for(const [id,site,shift,created,removed] of [[deleted,'Dudhichua OC','S1',startedAt,deletedAt],[otherDeleted,'Jayant OC','S3',startedAt,deletedAt],[replacement,'Dudhichua OC','S1',deletedAt,null]]){
  await pool.query('INSERT INTO mis_vlb_batches (id,site,shift,book_date,created_at,deleted_at) VALUES($1,$2,$3,$4,$5,$6)',[id,site,shift,date,created,removed]);
 }
 for(const [id,site,shift,created,parent] of [[10,'Dudhichua OC','Shift A',date,null],[11,'Jayant OC','S3',date,null],[12,'Dudhichua OC','S1','2026-12-04',null],[13,'Dudhichua OC','S2',date,null],[14,'Majri OC','S1',date,null],[15,'Dudhichua OC','S1','2026-11-30',null],[16,'Dudhichua OC','S1',date,replacement],[17,'Dudhichua OC','Day','2026-12-04',deleted]]){
  await pool.query("INSERT INTO mis_log_books (id,book_type,book_date,site,data,created_at) VALUES ($1,'lmv',$2,$3,$4,$5)",[id,date,site,{bookShiftCode:shift,batchId:parent},created]);
 }
 const range={contextFrom:date,contextTo:date};
 const read=async sites=>(await deletedLmvReportCards(pool,range,sites)).map(row=>row.id);
 assert.deepEqual(await read(null),['10','11','17']);
 assert.deepEqual(await read(['Dudhichua OC']),['10','17']);
 await pool.query('UPDATE mis_vlb_batches SET deleted_at=NULL WHERE id=$1',[deleted]);
 assert.deepEqual(await read(null),['11']);
});

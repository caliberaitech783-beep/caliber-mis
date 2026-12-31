import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {needsTripDecision,commonGaps,resolveTripDecision,thresholds,gapCredit} from '../shared/batch-trip-exceptions.mjs';
import {tripEntries,withBreakdownTime,withExceptionTime,entryRemark} from '../shared/trip-timing-report.mjs';
import {exceptionPeriods} from '../shared/shift-chart-report.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {approvedExceptionRules,ensureTripSchema} from '../server/routes/trip-exceptions.mjs';
import {saveTripDecision,batchGapPlan} from '../server/rules/batch-trip-exceptions.mjs';
import {LOG_BOOK_SCHEMA} from '../server/routes/log-book.mjs';

const date='2027-01-01',site=canonicalSiteName('Sasti OC');
const card=(id,start='16:30',end='18:00')=>({id,kind:'vehicle',book:'B'+id,bookDate:date,location:'Sasti OC',cardShift:'II',shiftName:'Shift B',masterShiftStart:'13:00',shiftHours:8,assetId:String(id),door:'V'+id,
 trips:[{loadingTime:'16:20',unloadingTime:start},{loadingTime:end,unloadingTime:'18:10'}]});
const sample=(count,long)=>Array.from({length:count},(_,i)=>card(i+1,i<long?'16:30':'17:50'));
const automatic={method:'automatic',event:0};
const event={reason:'Blasting',allowance:90};
const input={answer:'yes',events:[event],groups:[automatic]};
const planOf=cards=>commonGaps(tripEntries(cards));

test('the book date drives the stop even if the batch is reopened later',()=>{
 for(const shift of ['S1','S2','S3']){
  assert.equal(needsTripDecision({shift,report_date:'2026-12-31'}),false);
  assert.equal(needsTripDecision({shift,report_date:date}),true);
 }
 assert.equal(needsTripDecision({shift:'S3',report_date:'2027-02-15'}),true);
});
test('all timed vehicles count once, 15% review, 25% automatic with five or more',()=>{
 assert.deepEqual(thresholds(122),{minimum:45,review:19,automatic:31});
 for(const [n,count,expected] of [[122,18,undefined],[122,19,true],[122,30,true],[122,31,false],[12,3,true],[239,59,true],[239,60,false],[3,1,undefined]]){
  const plan=planOf(sample(n,count));
  assert.equal(plan.total,n);
  assert.equal(plan.groups[0]?.reviewNeeded,expected);
 }
 const plan=planOf([...sample(20,5),{...card(1),id:21}]);
 assert.equal(plan.total,20);assert.equal(plan.groups[0].count,5);
 assert.throws(()=>resolveTripDecision(plan,input),/Review/);
});
test('Sasti staggered start, exact cap and 45 consecutive minutes',()=>{
 const cards=sample(122,116);
 cards[1]=card(2,'16:31');cards[2]=card(3,'16:33');
 const plan=planOf(cards),result=resolveTripDecision(plan,input);
 assert.equal(plan.groups[0].count,116);
 assert.equal(result.matches.reduce((s,m)=>s+m.minutes,0),10436);
 assert.deepEqual(result.matches.slice(0,3).map(m=>m.minutes),[90,89,87]);
 const other=planOf([...sample(5,5),card(6,'17:16'),card(7,'17:15'),card(8,'17:10')]);
 const chosen=resolveTripDecision(other,{...input,events:[{...event,allowance:60}]}).matches;
 assert.deepEqual(chosen.map(m=>m.minutes),[60,60,60,60,60,45,50]);
 assert.equal(planOf([]).total,0);
});
test('review cannot be bypassed, reason and included vehicles required',()=>{
 const plan=planOf(sample(20,4)),group=plan.groups[0];
 assert.throws(()=>resolveTripDecision(plan,input),/Review/);
 const choice={event:0,method:'confirm',include:[group.rows[0].id],note:'Site confirmed'};
 assert.throws(()=>resolveTripDecision(plan,{...input,groups:[{...choice,note:''}]}),/Review/);
 assert.equal(resolveTripDecision(plan,{...input,groups:[choice]}).matches.length,1);
 assert.equal(resolveTripDecision(plan,{...input,groups:[{...choice,method:'decline'}]}).matches.length,0);
});
test('two events for the same vehicle, ties, and two short gaps',()=>{
 const fleet=sample(5,5);
 for(const c of fleet)c.trips=[{loadingTime:'13:00',unloadingTime:'13:15'},{loadingTime:'14:15',unloadingTime:'14:30'},{loadingTime:'15:30',unloadingTime:'15:40'}];
 const plan=planOf(fleet);
 assert.throws(()=>resolveTripDecision(plan,{...input,groups:[automatic,automatic]}),/equally/);
 const result=resolveTripDecision(plan,{...input,events:[event,{reason:'Maintenance',allowance:60}],groups:[automatic,{...automatic,event:1}]});
 assert.equal(result.matches.length,10);
 for(const c of fleet){c.trips[1].loadingTime='13:45';c.trips[2].loadingTime='15:00';}
 assert.equal(planOf(fleet).groups.length,0);
});
test('Shift C crosses midnight and a timed trip on another card disqualifies the gap',()=>{
 const fleet=sample(5,5).map(c=>({...c,cardShift:'III',shiftName:'Shift C',masterShiftStart:'21:00',trips:[{loadingTime:'23:00',unloadingTime:'23:40'},{loadingTime:'00:35',unloadingTime:'00:45'}]}));
 assert.equal(resolveTripDecision(planOf(fleet),input).matches[0].minutes,55);
 const conflict={...fleet[0],id:9,trips:[{loadingTime:'23:50',unloadingTime:'00:15'}]};
 assert.equal(planOf([...fleet,conflict]).issues.length,1);
});
test('saved rules follow the current closed revision and exact gap, never a site stop',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(LOG_BOOK_SCHEMA);await ensureTripSchema(db);
 const id='12345678-aaaa-4000-8000-123456789012',batch={id,report_date:date,site,shift:'S2',closure_revision:0};
 await db.query("INSERT INTO mis_vlb_batches(id,site,book_date,shift,name,sequence,request_key,closure_revision,closed_at,stage) VALUES($1,$2,$3,'S2','sample',1,$1,1,now(),'closed')",[id,site,date]);
 const cards=sample(6,5);
 for(const c of cards){
  await db.query("INSERT INTO mis_log_books(id,book_no,book_type,book_date,site,asset_id,data,request_key,created_by) VALUES($1,$2,'vehicle',$3,$4,$1,$5,gen_random_uuid(),'mis')",[c.id,c.book,date,site,JSON.stringify(c)]);
  await db.query("INSERT INTO mis_vlb_batch_entries VALUES($1,$2,'{}')",[id,c.id]);
 }
 const plan=await batchGapPlan(db,batch,{assets:[],pulseRows:{rows:[]},rules:[]});
 assert.equal(plan.groups.length,1);
 await saveTripDecision(db,batch,'alice',plan,{...input,stamp:plan.stamp});
 const read=sites=>approvedExceptionRules(db,{from:date,to:date,scope:{sites}});
 assert.equal((await read(['other'])).length,0);
 const rules=await read(null),raw=tripEntries(cards),entries=withExceptionTime(raw,rules);
 assert.equal(rules.length,1);
 assert.equal(raw[1]['unload-load'].minutes,90);
 assert.equal(entries[1]['unload-load'].minutes,0);
 assert.equal(entries[1]['unload-load'].band,'ok');
 assert.match(entryRemark(entries[1]),/Blasting.*closed by alice/);
 assert.equal(entries[11]['unload-load'].minutes,10);
 assert.equal(entries[0]['load-unload'].minutes,10);
 assert.deepEqual(exceptionPeriods(rules,{site,date,shiftCode:'II'}),[]);
 assert.equal(withExceptionTime(tripEntries([card(1,'16:40')]),rules)[1]['unload-load'].minutes,80);
 await db.query('UPDATE mis_vlb_batches SET closed_at=NULL');
 assert.equal((await read(null)).length,0);
 await db.query('UPDATE mis_vlb_batches SET closed_at=now(),closure_revision=2');
 assert.equal((await read(null)).length,0);
});
test('breakdown, breakfast and vehicle allowance do not count any minute twice',()=>{
 const raw=tripEntries(sample(5,5)),bd=withBreakdownTime(raw,[{site,door:'V1',start:date+'T16:30:00+05:30',end:date+'T17:00:00+05:30'}]);
 const breakfast={kind:'breakfast',site,since:date,shift:'II',from:'16:50',to:'17:10'};
 const plan=commonGaps(withExceptionTime(bd,[breakfast],{keepParts:true})),group=plan.groups[0];
 assert.equal(group.reviewNeeded,true);
 assert.equal(gapCredit(group.rows[0],group,60).minutes,20);
 const result=resolveTripDecision(plan,{...input,events:[{...event,allowance:60}],groups:[{event:0,method:'confirm',note:'checked',include:group.rows.map(g=>g.id)}]});
 const net=withExceptionTime(bd,[breakfast,{kind:'vehicle',site,date,shift:'II',...result}])[1]['unload-load'];
 assert.equal(net.minutes,30);
 assert.equal(net.stops[1].minutes,20);
});

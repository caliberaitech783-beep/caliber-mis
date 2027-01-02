import assert from 'node:assert/strict';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {missedLockDeadlines,lateTargetHours,misHeadsOf,lockDeadlineMessage,lockDeadlineScorecard,lockDeadlineCsv,LOCK_DEADLINE_FROM} from '../shared/shift-lock-deadline.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {buildShiftSummary} from '../shared/shift-report-summary.mjs';
import {createLockDeadline,LOCK_DEADLINE_SCHEMA,OLD_RULE_REASON,OLD_RULE_CANCELLED_BY} from '../server/services/shift-lock-deadline.mjs';
import {MIS_TELEGRAM_SCHEMA} from '../server/routes/mis-telegram.mjs';
import {AUTOMATIONS} from '../server/rules/automation-catalogue.mjs';

// Owner, 28 Dec 2026: from 1 Jan 2027 a batch is closed within 4 hours of the shift closure, otherwise a negative mark
// to the site's MIS Head and one message to the channel. Owner, 2 Jan 2027: 10 hours in place of 4. Invented names only.
const ist=text=>Date.parse(text+'+05:30');
// Default shift clock: Shift A 5:00 am to 1:00 pm, Shift B to 9:00 pm, Shift C to 5:00 am of the next day.
const starts=[{site:'Jayant OC',firstDate:'2026-11-01'}];
const batch=(date,shift,extra={})=>({id:date+shift,name:'B-'+date+shift,site:'Jayant OC',date,shift,closed_at:null,firstLockedAt:null,...extra});

test('a shift is marked only after 10 hours from its end, and never for a date before 1 January 2027',()=>{
 assert.equal(LOCK_DEADLINE_FROM,'2027-01-01');
 assert.equal(lateTargetHours('2026-12-31'),24);assert.equal(lateTargetHours('2027-01-01'),10);
 // 31 Dec 2026, days late: nothing is marked.
 assert.deepEqual(missedLockDeadlines({now:ist('2026-12-31T23:00:00'),siteStarts:starts,batches:[batch('2026-12-30','S1')]}),[]);
 // 1 Jan 2027, 10:59 pm: Shift A (ended 1:00 pm) is not due yet, and was not at the old 5:00 pm. At 11:00 pm it is.
 const open=[batch('2027-01-01','S1')];
 assert.deepEqual(missedLockDeadlines({now:ist('2027-01-01T17:00:00'),siteStarts:starts,batches:open}),[]);
 assert.deepEqual(missedLockDeadlines({now:ist('2027-01-01T22:59:00'),siteStarts:starts,batches:open}),[]);
 const due=missedLockDeadlines({now:ist('2027-01-01T23:00:00'),siteStarts:starts,batches:open});
 assert.equal(due.length,1);assert.equal(due[0].shift,'S1');assert.equal(due[0].date,'2027-01-01');assert.equal(due[0].deadline,ist('2027-01-01T23:00:00'));assert.equal(due[0].lockedAt,null);
 // The shifts of 31 December are not looked at on 1 January.
 assert.ok(due.every(miss=>miss.date>='2027-01-01'));
});

test('locked in time is not marked, even when reopened later; locked late or no batch at all is marked',()=>{
 const now=ist('2027-01-02T09:00:00');
 // Shift A locked 9 h 30 min after its end: late by the old 4 hours, in time by the 10.
 const inTime=batch('2027-01-01','S1',{closed_at:null,firstLockedAt:new Date(ist('2027-01-01T22:30:00'))});// reopened since
 const late=batch('2027-01-01','S2',{closed_at:new Date(ist('2027-01-02T08:00:00')),firstLockedAt:new Date(ist('2027-01-02T08:00:00'))});
 const missed=missedLockDeadlines({now,siteStarts:starts,batches:[inTime,late]});
 assert.deepEqual(missed.map(miss=>miss.date+miss.shift),['2027-01-01S2']);
 assert.equal(missed[0].lockedAt,ist('2027-01-02T08:00:00'));
 // Shift C of 1 Jan ends 5:00 am on 2 Jan and is due at 3:00 pm: no batch at all is a miss then, and not before.
 assert.equal(missedLockDeadlines({now:ist('2027-01-02T14:59:00'),siteStarts:starts,batches:[inTime,late]}).some(miss=>miss.shift==='S3'),false);
 const morning=missedLockDeadlines({now:ist('2027-01-02T15:00:00'),siteStarts:starts,batches:[inTime,late]});
 const shiftC=morning.find(miss=>miss.date==='2027-01-01'&&miss.shift==='S3');
 assert.ok(shiftC);assert.equal(shiftC.batchId,null);
 assert.match(lockDeadlineMessage({...shiftC,misHead:''}),/No batch has been created/);
});

test('the MIS Head is the person written as MIS Head for the site; the message names the mark',()=>{
 const people={siteHeads:[{site:'Jayant OC',role:'MIS Head',name:'Asha Test',login:'asha'},{site:'Jayant OC',role:'HR Head',name:'Ravi Test',login:'ravi'},{site:'Sasti OC',role:'MIS Head',name:'Other Test',login:'other'}]};
 assert.deepEqual(misHeadsOf(people,'Jayant OC').map(person=>person.name),['Asha Test']);
 const message=lockDeadlineMessage({site:'Jayant OC',date:'2027-01-01',shiftLabel:'Shift A',deadline:ist('2027-01-01T23:00:00'),batchName:'B1',misHead:'Asha Test'});
 assert.match(message,/JAYANT OC · SHIFT REPORT NOT ARRIVED/);assert.match(message,/01-01-27 · Shift A/);assert.match(message,/10-hour deadline completed at <b>11:00 PM, 01-01-27<\/b>/);assert.match(message,/Negative mark recorded: <b>Asha Test<\/b>/);
});

test('the lock message says LATE against 10 hours from 1 January 2027 and against 24 hours before',()=>{
 const figures={cards:1,trips:1,changed:0,ot:{drivers:0,red:0,orange:0,review:0,list:[]},late:{trips:0,gaps:0,longest:0,list:[]}};
 const of=(date,lockHours=11)=>buildShiftSummary({batch:{site:'Jayant OC',date,shiftLabel:'Shift A',lockHours},current:figures}).lock;
 assert.equal(of('2026-12-31').late,false);assert.match(of('2026-12-31').text,/ON TIME \(target 24 h\)/);
 assert.equal(of('2027-01-01').late,true);assert.match(of('2027-01-01').text,/LOCKED 11 h AFTER SHIFT END · LATE \(target 10 h\)/);
 // 9 hours was late against 4 and is in time against 10.
 assert.equal(of('2027-01-01',9).late,false);assert.match(of('2027-01-01',9).text,/ON TIME \(target 10 h\)/);
});

test('the scorecard counts a mark per MIS Head and lists a cancelled mark without counting it',()=>{
 const mark=(shift,extra={})=>({siteKey:'jayant oc',site:'Jayant OC',date:'2027-01-01',shift,shiftLabel:shift,deadline:new Date(ist('2027-01-01T17:00:00')).toISOString(),misHead:'Asha Test',lockedAt:null,cancelledAt:null,...extra});
 const card=lockDeadlineScorecard([mark('S1',{lockedAt:new Date(ist('2027-01-01T22:00:00')).toISOString()}),mark('S2'),mark('S3',{cancelledAt:'2027-01-02T00:00:00Z',cancelledBy:'owner',cancelReason:'Server was down'})],ist('2027-01-01T19:00:00'));
 assert.equal(card.marks,2);
 assert.deepEqual(card.totals,[{misHead:'Asha Test',site:'Jayant OC',marks:2,cancelled:1,hoursLate:7,open:1}]);
 assert.equal(card.rows[0].hoursLate,5);
 const csv=lockDeadlineCsv(card);assert.match(csv,/^Site,Date,Shift,MIS Head/);assert.match(csv,/Cancelled,owner,Server was down/);
});

test('the checker marks a missed shift once, tells the channel-less site through the owner and the MIS Head, and the owner cancels with a reason',async()=>{
 const db=new PGlite();
 await db.exec(MIS_TELEGRAM_SCHEMA);
 await db.exec(`CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE mis_vlb_batches(id TEXT PRIMARY KEY,name TEXT,site TEXT,book_date DATE,shift TEXT,closed_at TIMESTAMPTZ,deleted_at TIMESTAMPTZ,archived_at TIMESTAMPTZ);
  CREATE TABLE mis_vlb_batch_audit(id BIGSERIAL PRIMARY KEY,batch_id TEXT,action TEXT,occurred_at TIMESTAMPTZ);
  CREATE TABLE app_settings(setting_key TEXT PRIMARY KEY,setting_value JSONB,updated_at TIMESTAMPTZ);
  INSERT INTO mis_telegram_links(login_name,chat_id) VALUES('owner','100'),('asha','200');
  INSERT INTO mis_vlb_batches(id,name,site,book_date,shift) VALUES('old','Old','Jayant OC','2026-11-05','S1'),('b1','B1','Jayant OC','2027-01-01','S1'),('gone','Gone','Sasti OC','2026-11-20','S1');`);
 const pool={query:(text,values)=>/CREATE TABLE/.test(text)?db.exec(text):db.query(text,values)};
 let clock=ist('2027-01-01T17:01:00');// past the old 4 hours: nothing yet
 const people={siteHeads:[{site:'Jayant OC',role:'MIS Head',name:'Asha Test',login:'asha',mobile:''}],hods:[]};
 const checker=createLockDeadline({pool,owners:async()=>['owner'],switchOn:async()=>true,people:async()=>people,resolve:async person=>({login:person.login}),now:()=>clock,log:{}});
 assert.deepEqual(await checker.tick(),{marked:0});
 clock=ist('2027-01-01T23:01:00');
 assert.deepEqual(await checker.tick(),{marked:1});
 assert.deepEqual(await checker.tick(),{marked:0});
 const outbox=(await db.query('SELECT event_key,chat_id,message FROM mis_telegram_outbox ORDER BY chat_id')).rows;
 assert.deepEqual(outbox.map(row=>row.chat_id),['100','200']);
 assert.match(outbox[0].message,/SHIFT REPORT NOT ARRIVED/);assert.match(outbox[0].event_key,/^shift-deadline:/);
 let card=await checker.scorecard('2027-01');
 assert.equal(card.marks,1);assert.equal(card.rows[0].misHead,'Asha Test');assert.equal(card.rows[0].lockedAt,null);
 // Locked at last, three hours after the deadline: the time goes on the mark and no second message is sent.
 await db.query("INSERT INTO mis_vlb_batch_audit(batch_id,action,occurred_at) VALUES('b1','saved_and_locked',$1)",[new Date(ist('2027-01-02T02:00:00'))]);
 await db.query("UPDATE mis_vlb_batches SET closed_at=$1 WHERE id='b1'",[new Date(ist('2027-01-02T02:00:00'))]);
 clock=ist('2027-01-02T02:05:00');await checker.tick();
 card=await checker.scorecard('2027-01');
 assert.equal(card.rows.find(row=>row.shift==='S1').hoursLate,3);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_telegram_outbox')).rows[0].n,2);// Shift B (ended 9:00 pm) is due at 7:00 am, not yet
 await assert.rejects(checker.cancel({site:'Jayant OC',date:'2027-01-01',shift:'S1',reason:'x',login:'owner'}),/reason/);
 const cancelled=await checker.cancel({site:'Jayant OC',date:'2027-01-01',shift:'S1',reason:'Server was down',login:'owner'});
 assert.equal(cancelled.cancelledBy,'owner');
 assert.equal((await checker.scorecard('2027-01')).marks,0);
 await assert.rejects(checker.cancel({site:'Jayant OC',date:'2027-01-01',shift:'S1',reason:'Again please',login:'owner'}),/already cancelled/);
});

test('A39 is a line of the Automation Centre',()=>{
 const line=AUTOMATIONS.find(item=>item.key==='shift-lock-deadline');
 assert.equal(line.code,'A39');assert.match(line.rule,/10 hours/);assert.match(line.name,/^10-hour/);
});

// Owner, 2 Jan 2027: "cancel the old 4-hour negative marks of 1 and 2 January"; only those locked within 10 hours.
test('the marks of the 4-hour rule are reviewed once: locked within 10 hours is cancelled, the rest keep the mark on the 10-hour deadline',async()=>{
 const db=new PGlite();
 await db.exec(MIS_TELEGRAM_SCHEMA);
 await db.exec(`CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE mis_vlb_batches(id TEXT PRIMARY KEY,name TEXT,site TEXT,book_date DATE,shift TEXT,closed_at TIMESTAMPTZ,deleted_at TIMESTAMPTZ,archived_at TIMESTAMPTZ);
  CREATE TABLE mis_vlb_batch_audit(id BIGSERIAL PRIMARY KEY,batch_id TEXT,action TEXT,occurred_at TIMESTAMPTZ);
  CREATE TABLE app_settings(setting_key TEXT PRIMARY KEY,setting_value JSONB,updated_at TIMESTAMPTZ);`);
 // The table as the 4-hour release left it (no deadline_hours), with the marks of 1 January.
 await db.exec(LOCK_DEADLINE_SCHEMA.split('ALTER TABLE')[0]);
 const at=text=>new Date(ist(text)).toISOString();
 const key=canonicalSiteName('Jayant OC');
 const old=(shift,deadline,extra='NULL,NULL')=>`('${key}','2027-01-01','${shift}','Jayant OC','${at(deadline)}','Asha Test','${at(deadline)}',${extra})`;
 await db.exec(`INSERT INTO mis_shift_lock_marks(site_key,book_date,shift,site,deadline_at,mis_head,created_at,locked_at,cancelled_at) VALUES
   ${old('S1','2027-01-01T17:00:00')},${old('S2','2027-01-02T01:00:00')},${old('S3','2027-01-02T09:00:00')};
  -- A mark of the 10-hour rule, made after the release: never looked at.
  INSERT INTO mis_shift_lock_marks(site_key,book_date,shift,site,deadline_at,created_at) VALUES('${key}','2027-01-02','S1','Jayant OC','${at('2027-01-02T23:00:00')}','${at('2027-01-02T23:00:30')}');
  -- Shift A locked 7 hours after its end (reopened since), Shift B 12 hours after, Shift C has no batch.
  INSERT INTO mis_vlb_batches(id,name,site,book_date,shift,closed_at) VALUES('a','A','JAYANT OC','2027-01-01','S1',NULL),('b','B','Jayant OC','2027-01-01','S2','${at('2027-01-02T09:00:00')}');
  INSERT INTO mis_vlb_batch_audit(batch_id,action,occurred_at) VALUES('a','saved_and_locked','${at('2027-01-01T20:00:00')}'),('b','saved_and_locked','${at('2027-01-02T09:00:00')}');`);
 const pool={query:(text,values)=>values?db.query(text,values):db.exec(text)};
 const make=()=>createLockDeadline({pool,owners:async()=>[],switchOn:async()=>false,people:async()=>({siteHeads:[]}),now:()=>ist('2027-01-03T10:00:00'),log:{}});
 let card=await make().scorecard('2027-01');
 const row=(date,shift)=>card.rows.find(item=>item.date===date&&item.shift===shift);
 assert.equal(card.marks,3,'Shift A of 1 Jan no longer counts');
 assert.equal(row('2027-01-01','S1').cancelledBy,OLD_RULE_CANCELLED_BY);assert.equal(row('2027-01-01','S1').cancelReason,OLD_RULE_REASON);
 assert.equal(row('2027-01-01','S1').lockedAt,at('2027-01-01T20:00:00'));
 // Shift B: still marked, 2 hours late against 7:00 am in place of 8 against 1:00 am.
 assert.equal(row('2027-01-01','S2').cancelledAt,null);assert.equal(row('2027-01-01','S2').deadline,at('2027-01-02T07:00:00'));assert.equal(row('2027-01-01','S2').hoursLate,2);
 // Shift C: no batch, still marked, due 3:00 pm.
 assert.equal(row('2027-01-01','S3').cancelledAt,null);assert.equal(row('2027-01-01','S3').deadline,at('2027-01-02T15:00:00'));
 assert.equal(row('2027-01-02','S1').deadline,at('2027-01-02T23:00:00'),'a 10-hour mark is left as it is');
 // A second start changes nothing more, and no message was queued.
 const before=JSON.stringify(card.rows);card=await make().scorecard('2027-01');assert.equal(JSON.stringify(card.rows),before);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_telegram_outbox')).rows[0].n,0);
});

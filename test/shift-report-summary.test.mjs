// Shift wise report summary, Automation Centre line A37 (owner, 27 Dec 2026): the people list read from the team's
// Excel, who gets a site's message, the red / green remark, the figures of a locked batch, the picture, and the
// reporter that sends once per locking. Every name and number here is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {parseShiftReportSheets,shiftReportPeopleFor,remarkOf,SUMMARY_LINES,buildShiftSummary,shiftSummaryMessage,buildDailySummary,dailySummaryMessage,siteChannelName,siteChannelKey,siteOfChannelKey,shiftReportSites} from '../shared/shift-report-summary.mjs';
import {shiftReportFigures} from '../server/rules/shift-report-figures.mjs';
import {shiftReportCard,shiftDailyCard} from '../server/services/shift-report-card.mjs';
import {createShiftReporter,shiftReportChannels,shiftReportPeopleCheck,writeShiftReportPeople,shiftReportPdf,shiftReportEnabled} from '../server/services/shift-report-summary.mjs';
import {AUTOMATIONS} from '../server/rules/automation-catalogue.mjs';
import {automationForEventKey} from '../server/services/automation-switches.mjs';
import {AUTOMATION_CHANNELS_SCHEMA,automationChannelFor,channelKeyAllowed,createChannelCode,linkChannelFromPost} from '../server/services/automation-channels.mjs';
import {SHIFT_ATTENDANCE_SCHEMA} from '../server/routes/shift-attendance.mjs';
import {VLB_TRIP_HANDOVER_SCHEMA} from '../server/rules/vlb-trip-handover-schema.mjs';
import {REPORT_KEPT_SCHEMA} from '../server/services/report-kept.mjs';

const HEADS=['Sr','Site','Role','Full name','Pulse-II User ID','Mobile number (10 digits)'];
const SHEETS={
 'How to fill':[['Read me']],
 'Site heads details':[['Site heads'],HEADS,
  ['EXAMPLE','Jayant OC','Project Manager','Example Person','example','9999999999'],
  [1,'Sasti OC','Project Manager','Asha Rao','Asharao','9000000001'],
  [2,'Sasti OC','  Maintenance Head (Tipper)','Bala Iyer','bala','9000000002'],
  [3,'Sasti OC','Manway Head','','',''],
  [4,'Jayant OC','East Production Head','Chetan Das','Chetan Das','90000 00003'],
  [5,'Lalpur OC','HR Head','Dev Nair','dev','9000000004'],
  [6,'Dhoptala OC','MIS Head','Esha Kale','esha','12345']],
 HOD:[['HOD'],['Sr','Department','Full name','Pulse-II User ID','Mobile number (10 digits)','Gets messages of (WCL / NCL / Both)'],
  ['EXAMPLE','HR','Example Person','example','9999999999','Both'],
  [1,'HR','Farah Khan','farah','9000000011','Both'],[2,'Production','Gopal Jha','gopal','9000000012','NCL'],[3,'Maintenance','Hari Om','hari','9000000013','wcl'],[4,'MIS','Indu Roy','indu','9000000014','']],
 'Site channels':[['Site','Channel name']],
};

test('the team\'s Excel is read by sheet name and heading; the example and empty rows are left out and bad rows are said',()=>{
 const {people,problems}=parseShiftReportSheets(SHEETS);
 assert.deepEqual(people.siteHeads.map(p=>[p.site,p.role,p.login,p.mobile]),[
  ['Sasti OC','Project Manager','asharao','9000000001'],['Sasti OC','Maintenance Head (Tipper)','bala','9000000002'],
  ['Jayant OC','East Production Head','chetan das','9000000003'],['Dhoptala OC (2nd)','MIS Head','esha','']]);
 assert.deepEqual(people.hods.map(p=>[p.login,p.region]),[['farah','Both'],['gopal','NCL'],['hari','WCL']]);
 assert.equal(problems.length,3);
 assert.match(problems.join('\n'),/row 8: "Lalpur OC" is not a site/);assert.match(problems.join('\n'),/"12345" is not 10 digits/);assert.match(problems.join('\n'),/choose WCL, NCL or Both for Indu Roy/);
 assert.match(parseShiftReportSheets({Sheet1:[['x']]}).problems[0],/No sheet named/);
});
test('a site\'s message goes to its own heads and to the heads of department of its region or of both',()=>{
 const {people}=parseShiftReportSheets(SHEETS);
 assert.deepEqual(shiftReportPeopleFor(people,'SASTI OB').map(p=>p.login),['asharao','bala','farah','hari']);
 assert.deepEqual(shiftReportPeopleFor(people,'Jayant OC').map(p=>p.login),['chetan das','farah','gopal']);
 assert.deepEqual(shiftReportPeopleFor(people,'Nowhere'),[]);
});
test('each site has its own channel name and key',()=>{
 assert.equal(siteChannelName('Jayant OC'),'JAYANT (SHIFT WISE REPORT SUMMARY)');
 assert.equal(siteChannelName('Gauri Pauni OC (2nd)'),'GAURI PAUNI (SHIFT WISE REPORT SUMMARY)');
 assert.equal(siteChannelName('Dudhichua East OC'),'DUDHICHUA EAST (SHIFT WISE REPORT SUMMARY)');
 const keys=shiftReportSites().map(s=>siteChannelKey(s.site));
 assert.equal(new Set(keys).size,8);
 for(const {site} of shiftReportSites()){assert.equal(siteOfChannelKey(siteChannelKey(site)),site);assert.ok(channelKeyAllowed(siteChannelKey(site)));}
 assert.equal(channelKeyAllowed('shift-report-summary@nowhere'),false);assert.equal(channelKeyAllowed('shift-report-summary'),false,'A37 has site channels only');
});
test('the remark is red when a figure moved the wrong way and green when it moved the right way',()=>{
 const line=key=>SUMMARY_LINES.find(l=>l.key===key);
 assert.deepEqual(remarkOf(line('trips'),120,100),{text:'▲ 20 increased',tone:'good'});
 assert.deepEqual(remarkOf(line('trips'),80,100),{text:'▼ 20 decreased',tone:'bad'});
 assert.deepEqual(remarkOf(line('otDrivers'),5,2),{text:'▲ 3 increased',tone:'bad'});
 assert.deepEqual(remarkOf(line('late30'),1,4),{text:'▼ 3 decreased',tone:'good'});
 assert.deepEqual(remarkOf(line('longest'),44,31),{text:'▲ 13 min increased',tone:'bad'});
 assert.deepEqual(remarkOf(line('cards'),30,28),{text:'▲ 2 increased',tone:''});
 assert.deepEqual(remarkOf(line('trips'),100,100),{text:'No change',tone:'same'});
 assert.deepEqual(remarkOf(line('trips'),100,null),{text:'No previous batch',tone:''});
});

// One site, two days. Driver 101 works Shift A and Shift B on both days (back-to-back: red). On the 21st his Shift B
// card has a 40-minute trip and a 35-minute gap; on the 20th every trip is short.
const site='Sasti OC';
const masters={shifts:[['A','05:00','13:00'],['B','13:00','21:00'],['C','21:00','05:00']].map(([shiftCode,startTime,endTime],i)=>({id:String(31+i),site,shiftCode,shiftName:'Shift '+shiftCode,startTime,endTime,status:'Active'})),
 employees:[{id:'21',caliberId:'101',caliberCode:'CMLL101',name:'Example Driver'},{id:'22',caliberId:'102',caliberCode:'CMLL102',name:'Second Driver'}],
 assets:[{id:'1',door:'V1',site,category:'Vehicle',group:'Tipper',make:'Volvo',model:'FMX'},{id:'2',door:'V2',site,category:'Vehicle',group:'Tipper',make:'Volvo',model:'FMX'}]};
const trip=(loadingTime,unloadingTime)=>({equipmentName:'E1',tripCount:1,loadingTime,unloadingTime});
function card(id,date,shift,employee,trips){
 const start=masters.shifts[shift-1].startTime,data={bookDate:date,location:site,assetId:employee===21?1:2,door:employee===21?'V1':'V2',employeeId:employee,caliberId:employee===21?'101':'102',employeeName:employee===21?'Example Driver':'Second Driver',
  shiftId:30+shift,shiftName:'Shift '+'ABC'[shift-1],bookShiftCode:'S'+shift,masterShiftStart:start,openingHmr:100*id,closingHmr:100*id+7,openingKmr:1000*id,closingKmr:1000*id+40,totalTrips:trips.length,trips,timeMode:'with'};
 return {id:String(id),book_no:'CARD-'+id,book_type:'vehicle',book_date:date,site,asset_id:String(data.assetId),data};
}
const short=[trip('13:10','13:22'),trip('13:30','13:44')];
const CARDS=[card(1,'2026-12-20',1,21,[trip('05:10','05:22')]),card(2,'2026-12-20',2,21,short),card(3,'2026-12-20',2,22,short),
 card(4,'2026-12-21',1,21,[trip('05:10','05:22')]),card(5,'2026-12-21',2,21,[trip('13:10','13:50'),trip('14:25','14:40')]),card(6,'2026-12-21',2,22,[...short,trip('14:00','14:12')])];
const figuresInput=()=>({site,date:'2026-12-21',shift:'S2',previousDate:'2026-12-20',rowsJson:JSON.stringify(CARDS.map(c=>({...c,batches:[]}))),mastersJson:JSON.stringify(masters),
 current:{rows:[CARDS[4],CARDS[5]],changed:2},previous:{rows:[CARDS[1],CARDS[2]],changed:0},rules:[]});

test('the figures of a locked batch: cards, trips, OT drivers of that shift, trips and gaps above 30 minutes',()=>{
 const {current,previous}=shiftReportFigures(figuresInput());
 assert.equal(current.cards,2);assert.equal(current.trips,5);assert.equal(current.changed,2);
 assert.deepEqual([current.ot.drivers,current.ot.red,current.ot.orange,current.ot.review],[1,1,0,0]);
 assert.equal(current.ot.list[0].name,'Example Driver');
 assert.deepEqual([current.late.trips,current.late.gaps,current.late.longest],[1,1,40]);
 assert.deepEqual(current.late.list.map(l=>[l.kind,l.driver,l.door,l.minutes]),[['Trip','Example Driver','V1',40],['Gap','Example Driver','V1',35]]);
 assert.equal(previous.trips,4);assert.equal(previous.ot.drivers,1);assert.deepEqual([previous.late.trips,previous.late.gaps],[0,0]);
 const alone=shiftReportFigures({...figuresInput(),previous:null});assert.equal(alone.previous,null);assert.equal(alone.current.trips,5);
});
test('the summary, its text and its picture',async()=>{
 const {current,previous}=shiftReportFigures(figuresInput());
 const summary=buildShiftSummary({batch:{site,date:'2026-12-21',shiftLabel:'Shift B',name:'B1',lockedAt:'4:10 PM, 22-12-26',lockedBy:'Asha Rao',lockHours:27.2,relocked:true},current,previous,previousLabel:'20-12-26 Shift B'});
 assert.equal(summary.lock.late,true);assert.match(summary.lock.text,/LOCKED 27 h AFTER SHIFT END · LATE \(target 24 h\)/);
 const of=key=>summary.lines.find(l=>l.key===key);
 assert.deepEqual([of('trips').now,of('trips').before,of('trips').remark.tone],['5','4','good']);
 assert.deepEqual([of('late30').remark.text,of('late30').remark.tone],['▲ 1 increased','bad']);
 assert.equal(of('otSplit').now,'1 · 0 · 0');assert.equal(of('longest').now,'40 min');
 const message=shiftSummaryMessage(summary);
 assert.match(message,/<b>SASTI OC · SHIFT WISE REPORT SUMMARY<\/b>/);assert.match(message,/RE-LOCKED/);assert.match(message,/🔴 30\+ min trips: <b>1<\/b> \(was 0\)/);
 const png=await shiftReportCard(summary);
 assert.deepEqual([...png.subarray(0,4)],[0x89,0x50,0x4e,0x47]);assert.ok(png.length>20000);
 const pdf=await shiftReportPdf(summary,current);assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
 const first=buildShiftSummary({batch:{site,date:'2026-12-21',shiftLabel:'Shift B',lockHours:3},current,previous:null});
 assert.equal(first.lock.late,false);assert.equal(first.previousLabel,'');assert.equal(first.lines[0].remark.text,'No previous batch');
 assert.match(shiftSummaryMessage(first),/No locked batch of the previous day's same shift/);
});

test('A37 is on the Automation Centre, its messages are counted and switched under it, and it has no single channel',()=>{
 const item=AUTOMATIONS.find(a=>a.code==='A37');
 assert.equal(item.key,'shift-report-summary');assert.equal(item.name,'Shift wise report summary');assert.notEqual(item.channel,true);
 assert.equal(automationForEventKey('shift-report:x:1:123'),'shift-report-summary');
 assert.equal(shiftReportEnabled({}),true);assert.equal(shiftReportEnabled({MIS_SHIFT_REPORT:'off'}),false);
});

// A small database, in memory: the tables the reporter reads and writes.
async function database(t){
 const db=new PGlite();t.after(()=>db.close());
 const run=(sql,params)=>params?db.query(sql,params):db.exec(sql).then(results=>results.at(-1)||{rows:[]});
 const pool={query:run,connect:async()=>({query:run,release(){}})};
 await db.exec(`CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE app_settings(setting_key TEXT PRIMARY KEY,setting_value JSONB,updated_at TIMESTAMPTZ);
  CREATE TABLE mis_log_books(id BIGINT PRIMARY KEY,book_no TEXT,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,deleted_at TIMESTAMPTZ,revision INTEGER NOT NULL DEFAULT 1,created_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE mis_vlb_batches(id UUID PRIMARY KEY,name TEXT,site TEXT,book_date DATE,shift TEXT,closed_at TIMESTAMPTZ,closure_revision INTEGER NOT NULL DEFAULT 0,stage TEXT,archived_at TIMESTAMPTZ,deleted_at TIMESTAMPTZ,purged_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE mis_vlb_batch_entries(batch_id UUID,logbook_id BIGINT);CREATE TABLE mis_elb_batch_entries(batch_id UUID,logbook_id BIGINT);CREATE TABLE mis_dlb_batch_entries(batch_id UUID,logbook_id BIGINT,snapshot JSONB);
  CREATE TABLE mis_vlb_batch_audit(id BIGSERIAL PRIMARY KEY,batch_id UUID,actor TEXT,action TEXT,occurred_at TIMESTAMPTZ DEFAULT NOW(),detail JSONB);
  CREATE TABLE mis_telegram_links(login_name TEXT PRIMARY KEY,chat_id TEXT);
  CREATE TABLE mis_telegram_outbox(id BIGSERIAL PRIMARY KEY,event_key TEXT UNIQUE,chat_id TEXT,message TEXT,parse_mode TEXT,photo JSONB,document BYTEA,document_name TEXT,status TEXT DEFAULT 'pending');`
  +SHIFT_ATTENDANCE_SCHEMA+VLB_TRIP_HANDOVER_SCHEMA+REPORT_KEPT_SCHEMA+AUTOMATION_CHANNELS_SCHEMA);
 let id=0;const master=(name,data)=>db.query('INSERT INTO master_records VALUES($1,$2,$3)',[++id,name,JSON.stringify(data)]);
 for(const s of masters.shifts)await master('Shift Master',s);
 for(const e of masters.employees)await master('Employee master',e);
 for(const a of masters.assets)await master('Equipment master',a);
 for(const [login,employee,mobile] of [['owner','The Owner','9000000099'],['asharao','Asha Rao','9000000001'],['bala.iyer','Bala Iyer','9000000002'],['farah','Farah Khan','9000000011'],['gopal','Gopal Jha','9000000012']])await master('Users & employees',{login,employee,mobile});
 for(const c of CARDS)await db.query("INSERT INTO mis_log_books(id,book_no,book_type,book_date,site,asset_id,data) VALUES($1,$2,'vehicle',$3,$4,$5,$6)",[Number(c.id),c.book_no,c.book_date,c.site,Number(c.asset_id),JSON.stringify(c.data)]);
 return {db,pool};
}
async function batch(db,date,cards,{closed='NOW()',revision=1}={}){
 const id=randomUUID();
 await db.query(`INSERT INTO mis_vlb_batches(id,name,site,book_date,shift,closed_at,closure_revision,stage) VALUES($1,$2,$3,$4,'S2',${closed},$5,'closed')`,[id,'BATCH '+date,site,date,revision]);
 for(const card of cards)await db.query('INSERT INTO mis_vlb_batch_entries VALUES($1,$2)',[id,card]);
 await db.query("INSERT INTO mis_vlb_batch_audit(batch_id,actor,action) VALUES($1,'asharao','saved_and_locked')",[id]);
 return id;
}
const figures=async input=>shiftReportFigures(input);

test('the people check finds a login written differently by its mobile number and says who has not connected Telegram',async t=>{
 const {db,pool}=await database(t);
 await writeShiftReportPeople(pool,parseShiftReportSheets(SHEETS).people,{login:'owner'});
 await db.query("INSERT INTO mis_telegram_links VALUES('asharao','501')");
 const check=await shiftReportPeopleCheck(pool);
 const of=name=>check.rows.find(r=>r.name===name);
 assert.equal(of('Asha Rao').connected,true);
 assert.equal(of('Bala Iyer').login,'bala.iyer');assert.match(of('Bala Iyer').note,/found by the mobile number as bala\.iyer.*not connected yet/);
 assert.equal(of('Chetan Das').login,'');assert.match(of('Chetan Das').note,/No Pulse-II login has this User ID or this mobile number/);
 assert.deepEqual([check.total,check.found,check.connected,check.importedBy],[7,4,1,'owner']);
});

test('a locked batch is told once: to the site channel, and to the listed people who are not in the channel',async t=>{
 const {db,pool}=await database(t);
 await writeShiftReportPeople(pool,parseShiftReportSheets(SHEETS).people);
 for(const [login,chat] of [['owner','500'],['asharao','501'],['bala.iyer','502'],['farah','503'],['gopal','504']])await db.query('INSERT INTO mis_telegram_links VALUES($1,$2)',[login,chat]);
 // The site's channel is linked by a code posted in it, as every automation channel is.
 const {code}=await createChannelCode(pool,{key:siteChannelKey(site),login:'asharao'});
 await linkChannelFromPost(pool,{chat:{id:-1001234567890,type:'channel',title:'SASTI (SHIFT WISE REPORT SUMMARY)'},message_id:7,text:code},{call:async()=>({})});
 assert.equal((await automationChannelFor(pool,siteChannelKey(site))).chatId,'-1001234567890');
 // Owner, 29 Dec 2026: the page says "Already joined" for the person looking at it; never the chat id.
 const listed=async joined=>(await shiftReportChannels(pool,{joined})).find(c=>c.site===site).linked;
 assert.equal((await listed()).joined,false);
 assert.equal((await listed(async chat=>chat==='-1001234567890')).joined,true);
 assert.equal((await listed(async()=>{throw Error('Telegram down');})).joined,false);
 assert.ok(!JSON.stringify(await shiftReportChannels(pool)).includes('1001234567890'));
 let on=true;
 const reporter=createShiftReporter({pool,figures,owners:async()=>['owner'],switchOn:async()=>on,dailyOn:async()=>false,inChannel:async(channel,chat)=>chat==='503',log:{error(){}}});
 // A batch locked before the feature started is never reported.
 await reporter.tick();
 await batch(db,'2026-12-19',[],{closed:"NOW()-INTERVAL '2 hours'"});
 const earlier=await batch(db,'2026-12-20',[2,3]);
 await db.query('INSERT INTO mis_shift_report_summaries(batch_id,revision) VALUES($1,1)',[earlier]);// the previous day's own message is not under test
 const id=await batch(db,'2026-12-21',[5,6]);
 await db.query("INSERT INTO mis_vlb_batch_audit(batch_id,actor,action) VALUES($1,'asharao','card_updated')",[id]);
 assert.deepEqual(await reporter.tick(),{reported:1});
 const rows=(await db.query('SELECT event_key,chat_id,message,photo,document_name,document IS NOT NULL AS has_file FROM mis_telegram_outbox ORDER BY id')).rows;
 const pictures=rows.filter(r=>r.photo);
 assert.deepEqual(pictures.map(r=>r.chat_id).sort(),['-1001234567890','500','501','502'],'the channel, the owner and the Sasti people; Farah reads the channel; Gopal is NCL');
 assert.equal(rows.filter(r=>r.has_file).length,4,'each gets the PDF of names');
 assert.ok(pictures.find(r=>r.chat_id==='-1001234567890').event_key.startsWith('channel:shift-report:'));
 const summary=pictures[0].photo.shiftCard;
 assert.equal(summary.site,'Sasti OC');assert.equal(summary.shiftLabel,'Shift B');assert.equal(summary.lockedBy,'Asha Rao');assert.equal(summary.previousLabel,'20-12-26 Shift B');
 assert.equal(summary.lines.find(l=>l.key==='trips').now,'5');assert.equal(summary.lines.find(l=>l.key==='changed').now,'1');
 assert.equal(summary.lock.late,true,'locked days after the shift ended');
 assert.match(pictures[0].photo.caption,/SASTI OC · SHIFT WISE REPORT SUMMARY/);
 assert.match(rows.find(r=>r.has_file).document_name,/^Sasti OC 21-12-26 Shift B names\.pdf$/);
 // The next look sends nothing more.
 assert.deepEqual(await reporter.tick(),{reported:0});
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_telegram_outbox')).rows[0].n,rows.length);
 // Reopened and locked again: told again, marked RE-LOCKED.
 await db.query('UPDATE mis_vlb_batches SET closure_revision=2,closed_at=NOW() WHERE id=$1',[id]);
 assert.deepEqual(await reporter.tick(),{reported:1});
 const again=(await db.query("SELECT photo FROM mis_telegram_outbox WHERE event_key LIKE $1 AND photo IS NOT NULL",['channel:shift-report:'+id+':2%'])).rows[0];
 assert.equal(again.photo.shiftCard.relocked,true);
 // Switched OFF: the locking is noted and nothing is sent, also not later.
 on=false;const before=(await db.query('SELECT count(*)::int AS n FROM mis_telegram_outbox')).rows[0].n;
 await db.query('UPDATE mis_vlb_batches SET closure_revision=3,closed_at=NOW() WHERE id=$1',[id]);
 await reporter.tick();on=true;await reporter.tick();
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_telegram_outbox')).rows[0].n,before);
 assert.match((await db.query('SELECT note FROM mis_shift_report_summaries WHERE batch_id=$1 AND revision=3',[id])).rows[0].note,/switched OFF/);
 // The sample goes only to the administrator who asked, marked SAMPLE, and is not recorded as a report.
 const sample=await reporter.sendSample('GOPAL');
 assert.deepEqual([sample.connected,sample.sent,sample.site],[true,1,'Sasti OC']);
 const last=(await db.query('SELECT chat_id,photo FROM mis_telegram_outbox WHERE photo IS NOT NULL ORDER BY id DESC LIMIT 1')).rows[0];
 assert.equal(last.chat_id,'504');assert.equal(last.photo.shiftCard.sample,true);
 assert.deepEqual(await reporter.sendSample('nobody'),{batch:null,connected:false,sent:0});
});

test('the figures are worked out on a thread of their own',async t=>{
 const {db,pool}=await database(t);
 await db.query("INSERT INTO mis_telegram_links VALUES('owner','500')");
 const reporter=createShiftReporter({pool,owners:async()=>['owner'],switchOn:async()=>true,dailyOn:async()=>false,log:{error(){}}});
 await reporter.tick();
 await batch(db,'2026-12-21',[5,6]);
 assert.deepEqual(await reporter.tick(),{reported:1});
 const row=(await db.query('SELECT photo FROM mis_telegram_outbox WHERE photo IS NOT NULL')).rows[0];
 assert.equal(row.photo.shiftCard.lines.find(l=>l.key==='late30').now,'1');
 assert.equal(row.photo.shiftCard.lines.find(l=>l.key==='otDrivers').now,'1');
 assert.equal(row.photo.shiftCard.previousLabel,'');
});

// A38: the 12:15 am message of all sites for the India day that just ended.
test('the daily message lists every batch locked in the day, the totals and the sites that locked nothing',async()=>{
 const {current,previous}=shiftReportFigures(figuresInput());
 const one=(siteName,lockHours)=>buildShiftSummary({batch:{site:siteName,date:'2026-12-21',shiftLabel:'Shift B',lockedAt:'4:10 PM, 22-12-26',lockedBy:'Asha Rao',lockHours},current,previous,previousLabel:'20-12-26 Shift B'});
 const daily=buildDailySummary({day:'2026-12-22',batches:[{summary:one('Jayant OC',30)},{summary:one('Sasti OC',5)},{summary:null,site:'Majri OC',date:'2026-12-21',shiftLabel:'Shift A'}]});
 assert.deepEqual(daily.rows.map(r=>[r.site,r.late,r.trips,r.ot,r.late30]),[['Sasti OC',false,5,1,1],['Majri OC',false,null,null,null],['Jayant OC',true,5,1,1]],'in the order of the sites');
 assert.deepEqual(daily.totals,{batches:3,late:1,cards:4,trips:10,ot:2,late30:2,gap30:2});
 assert.equal(daily.noBatch.length,5);assert.ok(daily.noBatch.includes('Lalpeth OC'));
 const message=dailySummaryMessage(daily);
 assert.match(message,/Batches locked on 22-12-26: <b>3<\/b> · 🔴 1 locked late/);assert.match(message,/🔴 <b>Jayant OC<\/b> · 21-12-26 Shift B: 30 h after shift · trips 5 · OT 1 · 30\+ min 1/);assert.match(message,/No batch locked: /);
 const png=await shiftDailyCard(daily);assert.deepEqual([...png.subarray(0,4)],[0x89,0x50,0x4e,0x47]);
 const empty=buildDailySummary({day:'2026-12-22',batches:[]});
 assert.match(dailySummaryMessage(empty),/No batch was locked on this day/);assert.ok((await shiftDailyCard(empty)).length>5000);
});
test('the daily message goes once, after 12:15 am, to the owner, for the batches locked the day before',async t=>{
 const {db,pool}=await database(t);
 await db.query("INSERT INTO mis_telegram_links VALUES('owner','500'),('asharao','501')");
 await writeShiftReportPeople(pool,parseShiftReportSheets(SHEETS).people);
 // India time: 22 Dec 2026 12:05 am, then 12:20 am.
 let clock=Date.parse('2026-12-21T18:35:00Z'),on=true;
 const reporter=createShiftReporter({pool,figures,owners:async()=>['owner'],switchOn:async()=>false,dailyOn:async()=>on,now:()=>clock,log:{error(){}}});
 // Locked on 21 Dec (India): one at 10 am, one at 11:50 pm. Locked on 20 Dec and at 12:10 am on the 22nd: not of this day.
 await batch(db,'2026-12-20',[2,3],{closed:"'2026-12-21T04:30:00Z'"});
 const night=await batch(db,'2026-12-21',[5,6],{closed:"'2026-12-21T18:20:00Z'"});
 await batch(db,'2026-12-19',[],{closed:"'2026-12-20T10:00:00Z'"});
 await batch(db,'2026-12-18',[],{closed:"'2026-12-21T18:40:00Z'"});
 assert.deepEqual(await reporter.tick(),{reported:0},'12:05 am: not yet');
 clock=Date.parse('2026-12-21T18:50:00Z');
 const first=await reporter.tick();assert.equal(first.daily,1);
 const rows=(await db.query("SELECT event_key,chat_id,photo,document IS NOT NULL AS has_file,document_name FROM mis_telegram_outbox WHERE event_key LIKE 'shift-daily:%' ORDER BY id")).rows;
 assert.deepEqual(rows.map(r=>r.chat_id),['500','500'],'the owner only: the picture, then the PDF');
 const daily=rows[0].photo.shiftDaily;
 assert.equal(daily.day,'2026-12-21');assert.equal(daily.totals.batches,2);
 assert.deepEqual(daily.rows.map(r=>[r.date,r.trips,r.late30]),[['2026-12-20',4,0],['2026-12-21',5,1]]);
 assert.equal(daily.noBatch.includes('Sasti OC'),false);assert.equal(daily.noBatch.length,7);
 assert.equal(rows[1].has_file,true);assert.equal(rows[1].document_name,'Daily lock summary 21-12-26.pdf');
 // The figures worked out for it are kept with the locking.
 assert.equal((await db.query('SELECT summary FROM mis_shift_report_summaries WHERE batch_id=$1',[night])).rows[0].summary.summary.site,'Sasti OC');
 // Not again that day; the next day's goes only after 12:15 am of the day after.
 assert.deepEqual(await reporter.tick(),{reported:0});
 clock=Date.parse('2026-12-22T12:00:00Z');assert.deepEqual(await reporter.tick(),{reported:0});
 // Switched OFF: the day is noted and nothing is sent.
 on=false;clock=Date.parse('2026-12-22T19:00:00Z');await reporter.tick();
 assert.equal((await db.query("SELECT count(*)::int AS n FROM mis_telegram_outbox WHERE event_key LIKE 'shift-daily:%'")).rows[0].n,2);
 assert.match((await db.query("SELECT note FROM mis_shift_report_daily WHERE day='2026-12-22'")).rows[0].note,/A38 is switched OFF/);
 // The sample goes to the administrator who asked.
 const sample=await reporter.sendDailySample('asharao');
 assert.deepEqual([sample.connected,sample.sent,sample.day],[true,1,'2026-12-22']);
 assert.equal((await db.query("SELECT photo FROM mis_telegram_outbox WHERE chat_id='501' AND photo IS NOT NULL")).rows[0].photo.shiftDaily.sample,true);
 assert.equal(AUTOMATIONS.find(a=>a.code==='A38').key,'shift-report-daily');assert.equal(automationForEventKey('shift-daily:2026-12-21:500'),'shift-report-daily');
});

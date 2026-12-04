// Trip Timing exception requests: breakfast sets and day sheets, OTP to Dhruv and Mohit, approval, replacement.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {registerTripExceptions,approvedExceptionRules} from '../server/routes/trip-exceptions.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {readFileSync} from 'node:fs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {automationForEventKey,automationOnForEventKey} from '../server/services/automation-switches.mjs';
import {AUTOMATIONS} from '../server/rules/automation-catalogue.mjs';
import {CHANNEL_AUTOMATION_KEYS} from '../server/services/automation-channels.mjs';

const SHIFTS=[['I','06:00','14:00'],['II','14:00','22:00'],['III','22:00','06:00']];
const SITES=['Majri OC','Sasti OC'];
const TODAY='2026-12-03';
const OTP_RE=/OTP: (\d{6})/;

async function harness(t,{linked=['dhruv','mohitchadda'],on=true,scope={sites:null}}={}){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB)');
 for(const site of SITES)for(const [code,start,end] of SHIFTS)
  await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Shift Master',$1)",[JSON.stringify({site,shiftCode:code,startTime:start,endTime:end,status:'Active'})]);
 const ctx={now:Date.parse('2026-12-03T10:00:00Z'),linked:new Set(linked),on,scope,session:{login:'site.mis',name:'Site MIS'},sent:[],audits:[]};
 const query=(q,a)=>!a&&q.includes(';')?db.exec(q):db.query(q,a);
 // PGlite is one connection: a client holds it exclusively from connect to release, as separate pg connections would
 // not interleave inside one transaction. (The advisory lock is reentrant on one session, so only the real database can test it.)
 let held=Promise.resolve();
 const connect=async()=>{
  const before=held;let free;held=new Promise(r=>{free=r;});await before;
  return {query,release:()=>free()};
 };
 const pool={query,connect};
 const app=express();app.use(express.json());
 const protect=[(req,res,next)=>{req.session=ctx.session;req.logBookScope=ctx.scope;res.on('finish',()=>{if(req.audit)ctx.audits.push(req.audit);});next();}];
 const deliver=async request=>{ctx.sent.push(request);if(ctx.deliverHook){const hooked=await ctx.deliverHook(request);if(hooked)return hooked;}return {sentTo:request.logins.filter(login=>ctx.linked.has(login)),channels:['telegram'],failures:[]};};
 registerTripExceptions(app,{pool,protect,deliver,switchOn:async()=>ctx.on,now:()=>ctx.now,today:()=>TODAY});
 app.use((e,q,s,n)=>s.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
 const call=async(path,body)=>{
  const r=await fetch('http://127.0.0.1:'+server.address().port+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  return {status:r.status,data:await r.json()};
 };
 const send=body=>call('/api/log-books/trip-exceptions',body);
 const verify=(id,otp)=>call(`/api/log-books/trip-exceptions/${id}/verify`,{otp});
 const codeFor=(id,login)=>{const request=ctx.sent.find(row=>row.eventKey.endsWith(':'+id)&&row.logins[0]===login);return request?.message.match(OTP_RE)?.[1];};
 const row=async id=>(await db.query('SELECT * FROM mis_trip_exception_requests WHERE id=$1',[id])).rows[0];
 const range={from:'2026-11-01',to:TODAY};
 const rules=(over={})=>approvedExceptionRules(db,{...range,scope:{sites:null},...over});
 return {db,ctx,call,send,verify,codeFor,row,rules};
}
const stop=(shift,from,to,reason='Blasting',note='')=>({shift,from,to,reason,note});
const day=(items,site='Majri OC',date=TODAY)=>({kind:'day',site,date,items});
const breakfast=(effectiveFrom,items,site='Majri OC')=>({kind:'breakfast',site,effectiveFrom,items});
const minute=ctx=>{ctx.now+=61000;};

test('a day sheet goes to both approvers with different codes and either code approves',async t=>{
 const {ctx,send,verify,codeFor,row}=await harness(t);
 const asked=await send(day([stop('I','09:00','09:30'),stop('II','15:00','15:20','Other','pump check')]));
 assert.equal(asked.status,200,JSON.stringify(asked.data));
 assert.deepEqual(asked.data.sentTo,['Dhruv','Mohit']);
 assert.equal(asked.data.expiresInMinutes,10);
 assert.equal(ctx.sent.length,2);
 assert.ok(ctx.sent.every(request=>request.logins.length===1));
 assert.deepEqual(ctx.sent.map(request=>request.logins[0]),['dhruv','mohitchadda']);
 const dhruv=codeFor(asked.data.id,'dhruv'),mohit=codeFor(asked.data.id,'mohitchadda');
 assert.match(dhruv,/^\d{6}$/);assert.match(mohit,/^\d{6}$/);assert.notEqual(dhruv,mohit);
 assert.ok(ctx.sent.every(request=>request.eventKey==='trip-exception-otp:'+asked.data.id));
 const stored=await row(asked.data.id);
 assert.deepEqual(Object.keys(stored.otp_hashes).sort(),['dhruv','mohitchadda']);
 const dump=JSON.stringify(stored);
 assert.ok(!/\b\d{6}\b/.test(dump),'no six-digit value stored');
 for(const code of [dhruv,mohit]){assert.ok(!dump.includes(code));assert.ok(!JSON.stringify(asked.data).includes(code));}
 const ok=await verify(asked.data.id,mohit);
 assert.equal(ok.status,200,JSON.stringify(ok.data));
 assert.equal(ok.data.approved.approverName,'Mohit');assert.equal(ok.data.approved.id,asked.data.id);
 assert.ok(!JSON.stringify(ok.data).includes(mohit));
 const done=await row(asked.data.id);
 assert.equal(done.status,'approved');assert.equal(done.verified_by,'mohitchadda');
 assert.deepEqual(done.otp_hashes,{});
 assert.equal((await verify(asked.data.id,mohit)).status,400,'single use');
});

test('only Mohit linked: the page is told; nobody linked: refused and nothing saved',async t=>{
 const one=await harness(t,{linked:['mohitchadda']});
 const asked=await one.send(day([stop('I','09:00','09:30')]));
 assert.equal(asked.status,200,JSON.stringify(asked.data));
 assert.deepEqual(asked.data.sentTo,['Mohit']);
 assert.equal(asked.data.note,'OTP sent to Mohit only (Dhruv has not connected Telegram)');
 assert.deepEqual(Object.keys((await one.row(asked.data.id)).otp_hashes),['mohitchadda']);
 assert.equal((await one.verify(asked.data.id,one.codeFor(asked.data.id,'mohitchadda'))).status,200);

 const other=await harness(t,{linked:['dhruv']});
 const dhruvOnly=await other.send(day([stop('I','09:00','09:30')]));
 assert.equal(dhruvOnly.data.note,'OTP sent to Dhruv only (Mohit has not connected Telegram)');

 const none=await harness(t,{linked:[]});
 const refused=await none.send(day([stop('I','09:00','09:30')]));
 assert.equal(refused.status,409);
 assert.equal(refused.data.error,'The OTP could not reach Dhruv or Mohit: neither has connected Telegram.');
 assert.equal((await none.db.query('SELECT count(*)::int AS n FROM mis_trip_exception_requests')).rows[0].n,0);
});

test('five wrong tries cancel the request',async t=>{
 const {send,verify,codeFor,row}=await harness(t);
 const asked=await send(day([stop('I','09:00','09:30')]));
 const right=codeFor(asked.data.id,'dhruv'),wrong=right==='123456'?'654321':'123456';
 let last;
 for(let i=0;i<5;i++)last=await verify(asked.data.id,wrong);
 assert.equal(last.status,400);assert.equal(last.data.error,'Too many wrong attempts. Request a new OTP.');
 assert.equal((await row(asked.data.id)).status,'cancelled');
 const late=await verify(asked.data.id,right);
 assert.equal(late.status,400);assert.equal(late.data.error,'This OTP was cancelled. Request a new OTP.');
});

test('an OTP past ten minutes has expired',async t=>{
 const {ctx,send,verify,codeFor,row}=await harness(t);
 const asked=await send(day([stop('I','09:00','09:30')]));
 ctx.now+=11*60000;
 const late=await verify(asked.data.id,codeFor(asked.data.id,'dhruv'));
 assert.equal(late.status,400);assert.equal(late.data.error,'This OTP has expired. Request a new OTP.');
 assert.equal((await row(asked.data.id)).status,'expired');
});

test('send again cancels the waiting request for the same site and date',async t=>{
 const {ctx,send,verify,codeFor,row}=await harness(t);
 const first=await send(day([stop('I','09:00','09:30')]));
 const firstCode=codeFor(first.data.id,'dhruv');
 ctx.session={login:'other.mis',name:'Other MIS'};
 minute(ctx);
 const second=await send(day([stop('I','09:10','09:40')]));
 assert.equal(second.status,200,JSON.stringify(second.data));
 assert.equal((await row(first.data.id)).status,'cancelled');
 const stale=await verify(first.data.id,firstCode);
 assert.equal(stale.status,400);assert.equal(stale.data.error,'This OTP was cancelled. Request a new OTP.');
 const tooSoon=await send(day([stop('I','09:20','09:50')]));
 assert.equal(tooSoon.status,429);assert.equal(tooSoon.data.error,'Wait a minute before asking again.');
 assert.equal((await row(second.data.id)).status,'sent');
});

test('approval replaces the earlier approved sheet; an empty sheet leaves no stop rule',async t=>{
 const {ctx,send,verify,codeFor,row,rules}=await harness(t);
 const approve=async items=>{
  const asked=await send(day(items));assert.equal(asked.status,200,JSON.stringify(asked.data));
  const ok=await verify(asked.data.id,codeFor(asked.data.id,'dhruv'));assert.equal(ok.status,200,JSON.stringify(ok.data));
  minute(ctx);return asked.data.id;
 };
 const one=await approve([stop('I','09:00','09:30')]);
 assert.equal((await rules()).length,1);
 const two=await approve([stop('II','15:00','15:30','Strike')]);
 assert.equal((await row(one)).status,'replaced');
 const second=await row(two);
 assert.equal(second.status,'approved');assert.equal(second.replaces,one);
 const stops=await rules();
 assert.deepEqual(stops.map(rule=>[rule.kind,rule.shift,rule.from,rule.to,rule.reason,rule.date]),[['stop','II','15:00','15:30','Strike',TODAY]]);
 assert.equal(stops[0].approverName,'Dhruv');
 const three=await approve([]);
 assert.equal((await row(two)).status,'replaced');assert.equal((await row(three)).status,'approved');
 assert.deepEqual(await rules(),[]);
});

test('breakfast versions: each from date stays in force; the same from date is replaced',async t=>{
 const {ctx,send,verify,codeFor,rules}=await harness(t);
 const approve=async(from,time)=>{
  const asked=await send(breakfast(from,[{shift:'I',from:time[0],to:time[1]}]));assert.equal(asked.status,200,JSON.stringify(asked.data));
  assert.equal((await verify(asked.data.id,codeFor(asked.data.id,'mohitchadda'))).status,200);
  minute(ctx);return asked.data.id;
 };
 await approve('2026-12-01',['09:00','09:30']);
 await approve('2026-11-28',['08:00','08:20']);
 const list=(await rules()).filter(rule=>rule.kind==='breakfast').sort((a,b)=>a.since.localeCompare(b.since));
 assert.deepEqual(list.map(rule=>[rule.since,rule.until,rule.from,rule.reason]),[['2026-11-28','2026-12-01','08:00','Breakfast'],['2026-12-01',null,'09:00','Breakfast']]);
});

test('a second breakfast approval with the same from date marks the first replaced',async t=>{
 const {ctx,send,verify,codeFor,row,rules}=await harness(t);
 const approve=async time=>{
  const asked=await send(breakfast('2026-12-01',[{shift:'I',from:time[0],to:time[1]}]));
  assert.equal((await verify(asked.data.id,codeFor(asked.data.id,'dhruv'))).status,200);minute(ctx);return asked.data.id;
 };
 const a=await approve(['09:00','09:30']),b=await approve(['09:05','09:35']);
 assert.equal((await row(a)).status,'replaced');assert.equal((await row(b)).replaces,a);
 assert.deepEqual((await rules()).map(rule=>rule.from),['09:05']);
});

test('site scope: another site is refused on send and on read, and absent from the approved rules',async t=>{
 const {ctx,send,call,verify,codeFor,rules}=await harness(t);
 for(const site of SITES){
  const asked=await send(day([stop('I','09:00','09:30')],site));
  assert.equal((await verify(asked.data.id,codeFor(asked.data.id,'dhruv'))).status,200);minute(ctx);
 }
 assert.equal((await rules()).length,2);
 const scope={sites:[canonicalSiteName('Majri OC')]};
 assert.deepEqual((await rules({scope})).map(rule=>rule.siteLabel),['Majri OC']);
 ctx.scope=scope;
 assert.equal((await send(day([stop('I','09:00','09:30')],'Sasti OC'))).status,403);
 assert.equal((await call('/api/log-books/trip-exceptions/site?site=Sasti%20OC&date='+TODAY)).status,403);
 assert.equal((await call('/api/log-books/trip-exceptions/site?site=Majri%20OC&date='+TODAY)).status,200);
});

test('rules refused: a stop outside the shift gets the rule text and sends nothing',async t=>{
 const {ctx,send}=await harness(t);
 const refused=await send(day([stop('I','13:30','14:30')]));
 assert.equal(refused.status,400);
 assert.equal(refused.data.error,'Shift A: 13:30–14:30 is outside Majri OC Shift A (06:00–14:00).');
 assert.equal(ctx.sent.length,0);
});

test('switched off: no codes, nothing saved; an approved sheet still applies',async t=>{
 const {ctx,db,send,verify,codeFor,rules}=await harness(t);
 const asked=await send(day([stop('I','09:00','09:30')]));
 assert.equal((await verify(asked.data.id,codeFor(asked.data.id,'dhruv'))).status,200);
 ctx.on=false;minute(ctx);
 const before=ctx.sent.length;
 const off=await send(day([stop('II','15:00','15:30')]));
 assert.equal(off.status,409);assert.equal(off.data.error,'Trip exception OTP is switched off in the Automation Centre.');
 assert.equal(ctx.sent.length,before);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_trip_exception_requests')).rows[0].n,1);
 assert.equal((await rules()).length,1);
});

test('the site read shows versions, waiting request, windows and history; a late waiting request reads expired',async t=>{
 const {ctx,send,verify,codeFor,call,row}=await harness(t);
 const bf=await send(breakfast('2026-12-01',[{shift:'I',from:'09:00',to:'09:30'}]));
 await verify(bf.data.id,codeFor(bf.data.id,'dhruv'));minute(ctx);
 const ok=await send(day([stop('II','15:00','15:30')]));
 await verify(ok.data.id,codeFor(ok.data.id,'dhruv'));minute(ctx);
 const waiting=await send(day([stop('II','16:00','16:30')]));
 const path='/api/log-books/trip-exceptions/site?site=Majri%20OC&date='+TODAY;
 const read=await call(path);
 assert.equal(read.status,200,JSON.stringify(read.data));
 assert.equal(read.data.siteLabel,'Majri OC');assert.equal(read.data.date,TODAY);
 assert.deepEqual(read.data.windows.I,{start:'06:00',end:'14:00',minutes:480});
 assert.equal(read.data.breakfast.current.effectiveFrom,'2026-12-01');
 assert.equal(read.data.breakfast.versions.length,1);
 assert.equal(read.data.day.approved.id,ok.data.id);
 assert.deepEqual(Object.keys(read.data.day.waiting).sort(),['expiresAt','id','items','sentTo']);
 assert.deepEqual(read.data.day.waiting.items,[{shift:'II',from:'16:00',to:'16:30',reason:'Blasting',note:''}]);
 assert.equal(read.data.day.waiting.id,waiting.data.id);
 assert.equal(read.data.history.length,3);
 assert.ok(!/\b\d{6}\b/.test(JSON.stringify(read.data)),'no code or six-digit value in the read');
 ctx.now+=11*60000;
 const later=await call(path);
 assert.equal(later.data.day.waiting,null);
 assert.equal((await row(waiting.data.id)).status,'expired');
});

test('two sends at once for the same site and date: one waiting request, one pair of codes',async t=>{
 const {ctx,send,db}=await harness(t);
 const body=day([stop('I','09:00','09:30')]);
 const answers=await Promise.all([send(body),send(body)]);
 assert.deepEqual(answers.map(answer=>answer.status).sort(),[200,429],JSON.stringify(answers.map(answer=>answer.data)));
 assert.equal(answers.find(answer=>answer.status===429).data.error,'Wait a minute before asking again.');
 assert.equal(ctx.sent.length,2,'one code per approver, once');
 const rows=(await db.query('SELECT status FROM mis_trip_exception_requests')).rows;
 assert.deepEqual(rows.map(row=>row.status),['sent']);
});

test('a breakfast send cancels the same site\'s waiting breakfast whatever its from date',async t=>{
 const {ctx,send,verify,codeFor,row}=await harness(t);
 const first=await send(breakfast('2026-12-01',[{shift:'I',from:'09:00',to:'09:30'}]));
 const firstCode=codeFor(first.data.id,'dhruv');
 minute(ctx);
 const second=await send(breakfast('2026-11-28',[{shift:'I',from:'08:00',to:'08:20'}]));
 assert.equal(second.status,200,JSON.stringify(second.data));
 assert.equal((await row(first.data.id)).status,'cancelled');
 assert.equal((await verify(first.data.id,firstCode)).data.error,'This OTP was cancelled. Request a new OTP.');
 assert.equal((await row(second.data.id)).status,'sent');
 const tooSoon=await send(breakfast('2026-11-20',[{shift:'I',from:'08:00',to:'08:20'}]));
 assert.equal(tooSoon.status,429,'the 60 s wait is per site for breakfast');
});

// The page's site picker (Task 7): the login's own sites, by OC name, read from the Region master.
test('the site list gives each login only its own sites, by OC name',async t=>{
 const {db,ctx,call}=await harness(t);
 await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Region master',$1)",[JSON.stringify({region:'East',sites:['Sasti OC','Majri OC']})]);
 const all=await call('/api/log-books/trip-exceptions/sites');
 assert.equal(all.status,200);
 assert.deepEqual(all.data.sites,['Majri OC','Sasti OC']);
 ctx.scope={sites:[canonicalSiteName('Majri OC')]};
 assert.deepEqual((await call('/api/log-books/trip-exceptions/sites')).data.sites,['Majri OC']);
 const session=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages,misMobileAccess:[]}});
 assert.equal(misRequestAllowed(session(['Reports']),{method:'GET',path:'/api/log-books/trip-exceptions/sites'}),true);
 assert.equal(misRequestAllowed(session(['Equipment Log Book']),{method:'GET',path:'/api/log-books/trip-exceptions/sites'}),false);
});

// Wiring (Task 4): allow-list, Automation Centre line A32, Telegram only.
test('site MIS logins reach the trip exception routes with VLB, Trip Card Bulk Scan or Reports',()=>{
 const session=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages,misMobileAccess:[]}});
 const id='123e4567-e89b-12d3-a456-426614174000';
 const asks=[['GET','/api/log-books/trip-exceptions/site'],['POST','/api/log-books/trip-exceptions'],['POST',`/api/log-books/trip-exceptions/${id}/verify`]];
 for(const page of ['Vehicle Log Book','Trip Card Bulk Scan','Reports'])for(const [method,path] of asks)assert.equal(misRequestAllowed(session([page]),{method,path}),true,`${page} ${method} ${path}`);
 for(const [method,path] of asks)assert.equal(misRequestAllowed(session(['Equipment Log Book']),{method,path}),false,`Equipment only: ${method} ${path}`);
});

test('the OTP has its own Automation Centre line, ON by default, not a channel copy',async()=>{
 assert.equal(automationForEventKey('trip-exception-otp:123e4567-e89b-12d3-a456-426614174000'),'trip-exception-otp');
 const entry=AUTOMATIONS.find(row=>row.key==='trip-exception-otp');
 assert.deepEqual([entry.code,entry.category,entry.people],['A32','Approvals','Dhruv and Mohit']);
 assert.equal(entry.whatsapp(),null);
 assert.notEqual(entry.channel,true);
 assert.equal(CHANNEL_AUTOMATION_KEYS.has('trip-exception-otp'),false,'a channel copy would carry the code');
 assert.equal(await automationOnForEventKey('trip-exception-otp:123e4567-e89b-12d3-a456-426614174000'),true,'no saved setting: ON');
});

test('no WhatsApp for trip exception codes',()=>{
 const source=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 const statement=source.match(/const tripExceptionOtpDelivery=createOtpDelivery\(\{[^\r\n]*;/);
 assert.ok(statement,'server.mjs builds tripExceptionOtpDelivery');
 assert.equal(/whatsapp/i.test(statement[0]),false);
 assert.match(source,/tripExceptionOtp:\{deliver:request=>tripExceptionOtpDelivery\.send\(request\)\}/);
});

const SIX_DIGITS=/\b\d{6}\b/;
const fieldOf=(audit,name)=>(audit.changedFields||[]).find(change=>change.field===name);

test('the Audit Trail rows name the approver, kind, site, date and stop count, and never a code (I1)',async t=>{
 const {ctx,send,verify,codeFor}=await harness(t);
 const asked=await send(day([stop('I','09:00','09:30'),stop('II','15:00','15:20','Other','pump check')]));
 const dhruv=codeFor(asked.data.id,'dhruv'),mohit=codeFor(asked.data.id,'mohitchadda');
 const sentAudit=ctx.audits.at(-1);
 assert.equal(sentAudit.action,'Send day sheet OTP');
 assert.equal(fieldOf(sentAudit,'Kind').after,'Day sheet');
 assert.equal(fieldOf(sentAudit,'Site').after,'Majri OC');
 assert.equal(fieldOf(sentAudit,'Date').after,TODAY);
 assert.equal(fieldOf(sentAudit,'Stops').after,'2');
 assert.equal(fieldOf(sentAudit,'Sent to').after,'Dhruv, Mohit');
 await verify(asked.data.id,mohit);
 const approved=ctx.audits.at(-1);
 assert.equal(approved.action,'Approve day sheet');
 assert.equal(fieldOf(approved,'Approved by').after,'Mohit');
 assert.equal(fieldOf(approved,'Kind').after,'Day sheet');
 assert.equal(fieldOf(approved,'Site').after,'Majri OC');
 assert.equal(fieldOf(approved,'Date').after,TODAY);
 assert.equal(fieldOf(approved,'Stops').after,'2');
 for(const audit of ctx.audits){
  const dump=JSON.stringify(audit);
  assert.ok(!SIX_DIGITS.test(dump),'no six-digit value in an audit row');
  assert.ok(!dump.includes(dhruv)&&!dump.includes(mohit));
 }
 minute(ctx);
 const bf=await send(breakfast('2026-12-01',[{shift:'I',from:'09:00',to:'09:30'}]));
 assert.equal(fieldOf(ctx.audits.at(-1),'Kind').after,'Breakfast set');
 assert.equal(fieldOf(ctx.audits.at(-1),'From date').after,'2026-12-01');
 await verify(bf.data.id,codeFor(bf.data.id,'dhruv'));
 assert.equal(fieldOf(ctx.audits.at(-1),'Approved by').after,'Dhruv');
 assert.equal(fieldOf(ctx.audits.at(-1),'From date').after,'2026-12-01');
});

test('a delivery that failed is not reported as "not connected": 503 and nothing saved when nobody was reached (I3)',async t=>{
 const {ctx,send,db}=await harness(t);
 const warned=[];const warn=console.warn;console.warn=(...args)=>warned.push(args.join(' '));t.after(()=>{console.warn=warn;});
 ctx.deliverHook=async request=>({sentTo:[],channels:[],failures:[`${request.logins[0]}: connection timeout`]});
 const refused=await send(day([stop('I','09:00','09:30')]));
 assert.equal(refused.status,503);
 assert.equal(refused.data.error,'The OTP could not be sent just now. Try again in a minute.');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_trip_exception_requests')).rows[0].n,0);
 assert.ok(warned.some(line=>line.includes('dhruv')&&line.includes('connection timeout')));
 assert.ok(warned.every(line=>!SIX_DIGITS.test(line)&&!line.includes('OTP:')),'no code or message text in the log');
});

test('a delivery failure for one approver is named honestly; the request is kept (I3)',async t=>{
 const {ctx,send,verify,codeFor,db}=await harness(t);
 const warn=console.warn;console.warn=()=>{};t.after(()=>{console.warn=warn;});
 ctx.deliverHook=async request=>request.logins[0]==='dhruv'?{sentTo:[],channels:[],failures:['dhruv: connection timeout']}:null;
 const asked=await send(day([stop('I','09:00','09:30')]));
 assert.equal(asked.status,200,JSON.stringify(asked.data));
 assert.deepEqual(asked.data.sentTo,['Mohit']);
 assert.equal(asked.data.note,'OTP sent to Mohit only (could not reach Dhruv just now)');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_trip_exception_requests')).rows[0].n,1);
 assert.equal((await verify(asked.data.id,codeFor(asked.data.id,'mohitchadda'))).status,200);
});

test('one approver not linked and the other reached keeps the spec copy (I3)',async t=>{
 const {send}=await harness(t,{linked:['dhruv']});
 const asked=await send(day([stop('I','09:00','09:30')]));
 assert.equal(asked.data.note,'OTP sent to Dhruv only (Mohit has not connected Telegram)');
});

test('one approver not linked and the other failed: refused as a delivery problem, not "not connected" (I3)',async t=>{
 const {ctx,send,db}=await harness(t,{linked:['dhruv']});
 const warn=console.warn;console.warn=()=>{};t.after(()=>{console.warn=warn;});
 ctx.deliverHook=async request=>request.logins[0]==='dhruv'?{sentTo:[],channels:[],failures:['dhruv: connection timeout']}:null;
 const refused=await send(day([stop('I','09:00','09:30')]));
 assert.equal(refused.status,503);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_trip_exception_requests')).rows[0].n,0);
});

test('the site read gives a waiting request its own items and from date, so Send again re-sends what waits (I2)',async t=>{
 const {ctx,send,call}=await harness(t);
 const bf=await send(breakfast('2026-11-20',[{shift:'I',from:'09:00',to:'09:30'},{shift:'II',from:'17:00',to:'17:20'}]));
 const path=date=>'/api/log-books/trip-exceptions/site?site=Majri%20OC&date='+date;
 const read=await call(path('2026-12-02'));
 const waiting=read.data.breakfast.waiting;
 assert.equal(waiting.id,bf.data.id);
 assert.equal(waiting.effectiveFrom,'2026-11-20');
 assert.deepEqual(waiting.items.map(item=>[item.shift,item.from,item.to]),[['I','09:00','09:30'],['II','17:00','17:20']]);
 minute(ctx);
 await send(day([stop('I','09:00','09:30')],'Majri OC','2026-12-02'));
 const other=await call(path('2026-12-02'));
 assert.equal(other.data.day.waiting.items.length,1);
 assert.equal(other.data.day.waiting.effectiveFrom,undefined);
 assert.ok(!SIX_DIGITS.test(JSON.stringify(other.data)));
});

test('a breakfast version replaced before the report starts is not in the rules (M9)',async t=>{
 const {db,rules}=await harness(t);await rules();
 const insert=(from,start)=>db.query(`INSERT INTO mis_trip_exception_requests(id,kind,site,site_label,effective_from,items,requested_by,sent_to,channels,otp_hashes,expires_at,status,verified_at,verified_by)
  VALUES(gen_random_uuid(),'breakfast',$1,'Majri OC',$2::date,$3::jsonb,'site.mis','{dhruv}','{telegram}','{}'::jsonb,NOW(),'approved',$4,'dhruv')`,
  [canonicalSiteName('Majri OC'),from,JSON.stringify([{shift:'I',from:start,to:start.replace(/..$/,'30'),reason:'Breakfast',note:''}]),from+'T05:00:00Z']);
 await insert('2026-09-01','08:00');await insert('2026-10-01','09:00');await insert('2026-11-10','10:00');
 const inReport=await rules({from:'2026-11-01',to:TODAY});
 assert.deepEqual(inReport.filter(rule=>rule.kind==='breakfast').map(rule=>[rule.since,rule.until]),[['2026-10-01','2026-11-10'],['2026-11-10',null]]);
 const later=await rules({from:'2026-11-12',to:TODAY});
 assert.deepEqual(later.filter(rule=>rule.kind==='breakfast').map(rule=>rule.since),['2026-11-10']);
});

test('a login scoped to another site cannot verify a request and the try count does not move (T)',async t=>{
 const {ctx,send,verify,codeFor,row}=await harness(t);
 const asked=await send(day([stop('I','09:00','09:30')]));
 const code=codeFor(asked.data.id,'dhruv');
 ctx.scope={sites:[canonicalSiteName('Sasti OC')]};
 for(const otp of ['000000',code]){
  const refused=await verify(asked.data.id,otp);
  assert.equal(refused.status,403);
 }
 const stored=await row(asked.data.id);
 assert.equal(stored.attempts,0);assert.equal(stored.status,'sent');
 ctx.scope={sites:null};
 assert.equal((await verify(asked.data.id,code)).status,200);
});

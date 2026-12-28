// Request correction OTP (owner, 28 Dec 2026): no OTP for the 1st and 2nd correction of a card, Nitesh Tiwari
// for the 3rd and 4th, Dhruv Chachra from the 5th.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {registerCardCorrection} from '../server/routes/vlb-card-correction.mjs';
import {correctionOtpLevel,siteTeamMobiles} from '../server/rules/card-correction-otp.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

test('the level goes by the corrections of the card made from Request correction',()=>{
 const made=n=>[{by:'old, not counted'},...Array.from({length:n},(_,i)=>i%2?{otp:{id:'x'}}:{requestCorrection:i+1})];
 assert.deepEqual([0,1,2,3,4,5,9].map(n=>correctionOtpLevel(made(n)).level),[0,0,2,2,3,3,3]);
 assert.deepEqual([0,1,2,3].map(n=>correctionOtpLevel(made(n)).free),[true,true,false,false]);
 assert.equal(correctionOtpLevel(made(4)).number,5);
 assert.deepEqual(siteTeamMobiles('Sasti OC'),['7379771776']);
 assert.equal(siteTeamMobiles('Jayant OC').length,2);
});

async function harness(t,{siteLogin=true}={}){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_no TEXT,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,revision INTEGER NOT NULL DEFAULT 1,created_at TIMESTAMPTZ DEFAULT NOW(),updated_at TIMESTAMPTZ DEFAULT NOW(),deleted_at TIMESTAMPTZ);
  CREATE TABLE mis_vlb_batches(id UUID PRIMARY KEY,name TEXT,site TEXT,book_date DATE,shift TEXT,closed_at TIMESTAMPTZ,archived_at TIMESTAMPTZ,deleted_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE mis_elb_batch_entries(batch_id UUID,logbook_id BIGINT PRIMARY KEY,snapshot JSONB);
  CREATE TABLE mis_scan_cards(id UUID PRIMARY KEY,logbook_id BIGINT);`);
 const user=data=>db.query("INSERT INTO master_records(master_name,record_data) VALUES('Users & employees',$1)",[JSON.stringify(data)]);
 await user({login:'mis.user',roles:['MIS User'],assignedRole:'MIS User'});
 if(siteLogin)await user({login:'sasti.mis',mobile:'+91 73797 71776'});
 const id=String((await db.query('INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',['CAL/ELB/011226/0001','equipment','2026-12-01','Sasti OC',300,
  JSON.stringify({bookDate:'2026-12-01',location:'Sasti OC',assetId:300,shiftHours:8,openingHmr:100,closingHmr:106,correctionHistory:[{requestKey:'old',by:'before the rule'}]})])).rows[0].id);
 const query=(q,a)=>!a&&q.includes(';')?db.exec(q):db.query(q,a);const pool={query,connect:async()=>({query,release(){}})};
 const sent=[];
 const deliverOtp=async request=>{sent.push(request);return {sentTo:request.logins,channels:['telegram']};};
 const app=express();app.use(express.json());
 registerCardCorrection(app,{pool,deliverOtp,protect:[(req,res,next)=>{req.session={login:'mis.user',name:'MIS User'};req.logBookScope={sites:null};next();}]});
 app.use((e,q,s,n)=>s.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
 const post=async(path,body)=>{const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/log-books/card-corrections'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};};
 const revision=async()=>(await db.query('SELECT revision FROM mis_log_books WHERE id=$1',[id])).rows[0].revision;
 const body=async(value,extra={})=>({logbookId:id,revision:await revision(),changes:[{field:'closingHmr',value}],reason:'Read wrongly from the paper card',evidence:'Original paper',requestKey:randomUUID(),source:'request-correction',reviewDate:'2026-12-02',...extra});
 const otpOf=request=>/OTP: (\d{6})/.exec(request.message)[1];
 // The one-a-minute limit is lifted between corrections of the test.
 const age=()=>db.query("UPDATE mis_card_correction_otps SET requested_at=requested_at-INTERVAL '2 minutes'");
 return {db,id,post,body,sent,otpOf,age,revision};
}

test('the first two corrections of a card are saved with no OTP; from the third the OTP is needed and climbs',async t=>{
 const {db,post,body,sent,otpOf,age,revision}=await harness(t);
 const expected=[null,null,['nitish'],['nitish'],['dhruv'],['dhruv']];
 for(let n=0;n<expected.length;n++){
  const request=await body(107+n/10);
  const asked=await post('/otp',request);
  assert.equal(asked.status,200,JSON.stringify(asked.data));
  assert.equal(asked.data.number,n+1);
  assert.equal(await revision(),n+1,'asking changes nothing');
  if(!expected[n]){
   assert.equal(asked.data.free,true);assert.equal(sent.length,0,'no OTP is sent for correction '+(n+1));
   const saved=await post('',request);
   assert.equal(saved.status,200,JSON.stringify(saved.data));
   const entry=saved.data.data.correctionHistory.at(-1);
   assert.equal(entry.requestCorrection,n+1);assert.equal(entry.otp,undefined);
   continue;
  }
  assert.deepEqual(sent.at(-1).logins,expected[n],'correction '+(n+1));
  assert.match(sent.at(-1).message,new RegExp('Correction no\\. '+(n+1)+' of this card'));
  if(n===2){
   // No OTP: refused, nothing changes.
   const bare=await post('',request);
   assert.equal(bare.status,400);assert.match(bare.data.error,/Ask for the OTP first/);assert.equal(await revision(),3);
   const wrong=await post('',{...request,otpRequestId:asked.data.requestId,otp:'000000'===otpOf(sent.at(-1))?'111111':'000000'});
   assert.equal(wrong.status,409);assert.match(wrong.data.error,/Wrong OTP\. 4 attempts left/);
   const other=await post('',{...request,changes:[{field:'closingHmr',value:105}],otpRequestId:asked.data.requestId,otp:otpOf(sent.at(-1))});
   assert.equal(other.status,409);assert.match(other.data.error,/changed after the OTP was sent/);
   assert.equal(await revision(),3);
  }
  const saved=await post('',{...request,otpRequestId:asked.data.requestId,otp:otpOf(sent.at(-1))});
  assert.equal(saved.status,200,JSON.stringify(saved.data));
  const entry=saved.data.data.correctionHistory.at(-1);
  assert.equal(entry.otp.number,n+1);assert.deepEqual(entry.otp.sentTo,expected[n]);
  assert.equal(JSON.stringify(saved.data).includes(otpOf(sent.at(-1))),false,'the OTP is kept nowhere on the card');
  const again=await post('',{...request,requestKey:randomUUID(),revision:await revision(),otpRequestId:asked.data.requestId,otp:otpOf(sent.at(-1))});
  assert.equal(again.status,409,'an OTP is used once');
  await age();
 }
 assert.equal((await db.query("SELECT count(*)::int AS n FROM mis_card_correction_otps WHERE status='used'")).rows[0].n,4);
});

test('a second OTP within a minute is refused, a refused correction sends none, and a card corrected with an OTP before the change keeps its count',async t=>{
 const {db,id,post,body,sent}=await harness(t,{siteLogin:false});
 const bad=await post('/otp',await body(90));
 assert.equal(bad.status,400);assert.match(bad.data.error,/below opening HMR/);assert.equal(sent.length,0);
 // Two corrections saved with the site MIS team's OTP on 28 Dec 2026, before the change: the next is the 3rd.
 await db.query("UPDATE mis_log_books SET data=jsonb_set(data,'{correctionHistory}',$2::jsonb) WHERE id=$1",[id,JSON.stringify([{by:'old'},{otp:{id:'a',level:1}},{otp:{id:'b',level:1}}])]);
 const asked=await post('/otp',await body(107));
 assert.equal(asked.status,200,JSON.stringify(asked.data));
 assert.equal(asked.data.number,3);assert.deepEqual(sent.at(-1).logins,['nitish']);assert.match(asked.data.message,/Nitesh Tiwari/);
 const soon=await post('/otp',await body(107));
 assert.equal(soon.status,429);
});

test('the route is wired with the OTP delivery and open to the log book pages; the closed-batch correction asks none',async()=>{
 assert.match(readFileSync(new URL('../server/routes/log-book.mjs',import.meta.url),'utf8'),/registerCardCorrection\(app,\{pool,protect,deliverOtp:approvalOtp\.deliver\|\|null\}\)/);
 const session=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages,misMobileAccess:[]}});
 assert.equal(misRequestAllowed(session(['Trip Card Bulk Scan']),{method:'POST',path:'/api/log-books/card-corrections/otp'}),true);
 assert.equal(misRequestAllowed(session(['Reports']),{method:'POST',path:'/api/log-books/card-corrections/otp'}),false);
 const screen=readFileSync(new URL('../src/scan-request-correction.jsx',import.meta.url),'utf8');
 assert.match(screen,/card-corrections\/otp/);assert.match(screen,/otpRequestId:otp\.requestId/);
 assert.match(screen,/asked\.free/);assert.match(screen,/first two corrections of a card are saved without an OTP/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA} from '../server/routes/log-book.mjs';
import {registerTemporaryTransfers} from '../server/routes/temporary-transfers.mjs';
import {readEntryTransfers} from '../server/services/log-book-transfer-history.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';

// Owner, 18 Dec 2026: Temporary Transfer master. The lending site's PM approves by OTP; nothing changes before that.
test('a temporary transfer is requested, approved by the lending PM\'s OTP, changed and cancelled',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB,created_at TIMESTAMPTZ DEFAULT NOW());'+LOG_BOOK_SCHEMA);
 const ids={};for(const [key,data] of [['tpc80',{category:'Equipment',door:'TPC80 - 50126',currentLocation:'Jayant OC'}],['v1',{category:'Vehicle',door:'V101',currentLocation:'Jayant OC'}],['lost',{category:'Equipment',door:'L5',currentLocation:'Nowhere OC'}]]){const {rows}=await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Equipment master',$1) RETURNING id",[JSON.stringify(data)]);ids[key]=String(rows[0].id);}
 const query=(sql,args)=>sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 const sent=[];
 const deliver=async({logins,message,otp})=>{sent.push({logins,message,otp});return {sentTo:logins,channels:['telegram'],failures:[]};};
 const audits=[];
 registerTemporaryTransfers;const app=express();app.use(express.json());
 registerTemporaryTransfers(app,{pool,requireSession:(req,res,next)=>{req.session={login:req.headers.authorization,name:req.headers.authorization};next()},
  accessContext:async session=>({canView:session.login!=='stranger',canSubmit:!['viewer','stranger'].includes(session.login),administrator:session.login==='admin',scope:{sites:session.login==='sasti-mis'?[canonicalSiteName('Sasti OC')]:session.login==='dudhichua-mis'?[canonicalSiteName('Dudhichua OC')]:session.login==='jayant-mis'?[canonicalSiteName('Jayant OC')]:session.login==='admin'?[]:null}}),
  pmLogins:async(client,site)=>({'jayant oc':['pm-jayant'],'dudhichua oc':['pm-dudhichua']})[String(site).toLowerCase()]||[],deliver,
  siteOptions:async()=>['Jayant OC','Dudhichua OC','Sasti OC','Nowhere OC'],auditEvent:(req,event)=>audits.push(event.action)});
 app.use((error,req,res,next)=>res.status(500).json({error:error.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close()});
 const call=async(route,body,auth='alice',method='POST')=>{const r=await fetch(`http://127.0.0.1:${server.address().port}`+route,{method,headers:{Authorization:auth,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()}};
 const ask={assetId:ids.tpc80,destination:'Dudhichua OC',fromDate:'2026-12-05',toDate:'2026-12-09',reason:'Loading at Dudhichua'};
 const rules=async()=>(await readEntryTransfers(db)).filter(row=>row.temporary);
 const card=(bookNo,date,site,asset=ids.tpc80)=>db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by) VALUES($1,'equipment',$2,$3,$4,$5,$6,'mis')",[bookNo,date,site,asset,JSON.stringify({location:site,bookDate:date}),randomUUID()]);

 assert.equal((await call('/api/temporary-transfers',null,'stranger','GET')).status,403);
 assert.equal((await call('/api/temporary-transfers',ask,'viewer')).status,403);
 assert.equal((await call('/api/temporary-transfers',ask,'sasti-mis')).status,403,'neither site is the requester\'s');
 // Owner, 18 Dec 2026: a login sees and lends only the machines of its own site.
 const receiving=await call('/api/temporary-transfers',ask,'dudhichua-mis');
 assert.equal(receiving.status,403);assert.match(receiving.data.error,/belongs to Jayant OC, which is not a site of your login/);
 const doors=async login=>(await call('/api/temporary-transfers',null,login,'GET')).data.machines.map(machine=>machine.door).sort();
 assert.deepEqual(await doors('jayant-mis'),['TPC80 - 50126','V101']);
 assert.deepEqual(await doors('dudhichua-mis'),[]);
 assert.deepEqual(await doors('admin'),['L5','TPC80 - 50126','V101'],'an administrator with no site has every site');
 assert.deepEqual(await doors('viewer'),[],'a login that cannot raise one is given no machines');
 assert.match((await call('/api/temporary-transfers',{...ask,destination:'Jayant OB'})).data.error,/already at this site/);
 assert.match((await call('/api/temporary-transfers',{...ask,destination:'Mars OC'})).data.error,/from the list/);
 assert.match((await call('/api/temporary-transfers',{...ask,toDate:'2027-02-01'})).data.error,/at most 30 days/);
 assert.match((await call('/api/temporary-transfers',{...ask,assetId:ids.lost,destination:'Sasti OC'})).data.error,/No Project Manager is assigned to Nowhere OC/);
 // A card already saved at the lending site between the dates stops the request; one on an end date does not.
 await card('ELB/1','2026-12-05','Jayant OC');await card('ELB/2','2026-12-07','Jayant OC');
 const blocked=await call('/api/temporary-transfers',ask);
 assert.equal(blocked.status,409);assert.match(blocked.data.error,/already has cards saved at Jayant OC between these dates: ELB\/2 \(07-12-2026\)/);
 await db.query("UPDATE mis_log_books SET deleted_at=NOW() WHERE book_no='ELB/2'");
 assert.equal(sent.length,0);

 const requested=await call('/api/temporary-transfers',ask);
 assert.equal(requested.status,201,JSON.stringify(requested.data));
 const record=requested.data.record;
 assert.equal(record.status,'awaiting_otp');assert.equal(record.source,'Jayant OC');assert.equal(record.days,5);assert.match(record.transferNo,/^TT-/);
 assert.deepEqual(sent[0].logins,['pm-jayant'],'the OTP goes to the PM of the site that lends the machine');
 assert.match(sent[0].message,/TPC80 - 50126 is to go from Jayant OC to Dudhichua OC from 05-12-2026 to 09-12-2026/);
 assert.deepEqual(await rules(),[],'nothing changes before the OTP');
 assert.match((await call('/api/temporary-transfers',{...ask,fromDate:'2026-12-09',toDate:'2026-12-11'})).data.error,/already has temporary transfer .* \(waiting for its OTP\)/);
 assert.equal((await call(`/api/temporary-transfers/${record.id}/otp`)).status,429,'one OTP a minute');
 const wrong=await call(`/api/temporary-transfers/${record.id}/verify`,{otp:sent[0].otp==='000000'?'111111':'000000'});
 assert.equal(wrong.status,400);assert.match(wrong.data.error,/Wrong OTP\. 4 attempts left/);
 assert.equal((await db.query('SELECT attempts FROM mis_temporary_transfer_otps')).rows[0].attempts,1,'the wrong attempt is kept');
 const approved=await call(`/api/temporary-transfers/${record.id}/verify`,{otp:sent[0].otp});
 assert.equal(approved.status,200,JSON.stringify(approved.data));assert.equal(approved.data.record.status,'active');assert.equal(approved.data.record.approvedBy,'pm-jayant');
 assert.deepEqual((await rules()).map(row=>[row.equipmentMasterId,row.source,row.destination,row.fromDate,row.toDate]),[[ids.tpc80,'Jayant OC','Dudhichua OC','2026-12-05','2026-12-09']]);
 assert.match((await call(`/api/temporary-transfers/${record.id}/verify`,{otp:sent[0].otp})).data.error,/already used/);
 // The machine is now Dudhichua's between the dates: a second loan from Jayant inside them is refused by the date rule.
 assert.match((await call('/api/temporary-transfers',{...ask,destination:'Sasti OC',fromDate:'2026-12-06',toDate:'2026-12-07'})).data.error,/is not at Jayant OC on 06-12-2026/);

 // To date: later needs the OTP again, earlier is at once but never past a card saved at the destination.
 await db.query("UPDATE mis_temporary_transfer_otps SET requested_at=NOW()-INTERVAL '2 minutes'");
 const extend=await call(`/api/temporary-transfers/${record.id}/to-date`,{toDate:'2026-12-12'});
 assert.equal(extend.status,200,JSON.stringify(extend.data));assert.equal(extend.data.needsOtp,true);assert.equal(extend.data.record.toDate,'2026-12-09');
 assert.match(sent[1].message,/is to be extended from 09-12-2026 to 12-12-2026/);
 assert.equal((await rules())[0].toDate,'2026-12-09');
 assert.equal((await call(`/api/temporary-transfers/${record.id}/verify`,{otp:sent[1].otp})).data.record.toDate,'2026-12-12');
 assert.equal((await rules())[0].toDate,'2026-12-12');
 await card('ELB/3','2026-12-10','Dudhichua OC');
 assert.match((await call(`/api/temporary-transfers/${record.id}/to-date`,{toDate:'2026-12-08'})).data.error,/already has cards saved at Dudhichua OC after 08-12-2026: ELB\/3/);
 const earlier=await call(`/api/temporary-transfers/${record.id}/to-date`,{toDate:'2026-12-10'});
 assert.equal(earlier.status,200);assert.equal(earlier.data.record.toDate,'2026-12-10');assert.equal(earlier.data.needsOtp,undefined);
 assert.equal((await rules())[0].toDate,'2026-12-10');

 assert.match((await call(`/api/temporary-transfers/${record.id}/cancel`,{})).data.error,/Write why/);
 assert.match((await call(`/api/temporary-transfers/${record.id}/cancel`,{reason:'Entered by mistake'})).data.error,/already has cards saved at Dudhichua OC under this temporary transfer: ELB\/3/);
 await db.query("UPDATE mis_log_books SET deleted_at=NOW() WHERE book_no='ELB/3'");
 const cancelled=await call(`/api/temporary-transfers/${record.id}/cancel`,{reason:'Entered by mistake'});
 assert.equal(cancelled.data.record.status,'cancelled');
 assert.deepEqual(await rules(),[]);
 assert.equal((await call(`/api/temporary-transfers/${record.id}/to-date`,{toDate:'2026-12-08'})).status,409);

 const list=await call('/api/temporary-transfers',null,'alice','GET');
 assert.equal(list.status,200);assert.equal(list.data.records.length,1);assert.equal(list.data.canSubmit,true);
 assert.deepEqual(list.data.records[0].history.map(step=>step.action),['Requested','Approved','Extended','To date brought forward','Cancelled']);
 assert.ok(list.data.machines.some(machine=>machine.door==='TPC80 - 50126'&&machine.site==='Jayant OC'));
 assert.equal((await call('/api/temporary-transfers',null,'sasti-mis','GET')).data.records.length,0,'another site does not see it');
 assert.equal((await call('/api/temporary-transfers',null,'dudhichua-mis','GET')).data.records.length,1,'the site the machine was sent to sees it');
 assert.deepEqual(audits,['Request temporary transfer OTP','Approve temporary transfer by OTP','Request temporary transfer extension OTP','Extend temporary transfer by OTP','Bring temporary transfer To date forward','Cancel temporary transfer']);
});

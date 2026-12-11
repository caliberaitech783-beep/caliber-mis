// Owner, 1 Dec 2026 (R2): one OTP from one eligible approver for a meter that genuinely does not work.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {namedApprovers,siteRegionCode,waivedMeters} from '../shared/meter-fault.mjs';
import {registerMeterFault,attachMeterFaultApproval,meterFaultFingerprint} from '../server/routes/vlb-meter-fault.mjs';
import {normalizeLogBook,normalizeDrillLogBook} from '../server/routes/log-book.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

const users=[
 {login:'mohitchadda',employee:'Mohit Chadda'},{login:'hemanth',name:'Hemant Raju'},{login:'amit.s',employee:'Amit Sharma'},
 {login:'chandan',employee:'Chandan Tiwari'},{login:'ranjit1',employee:'Ranjit Das'},{login:'ranjit2',employee:'Ranjit Das'},
];

test('approvers follow the site region: both-region people, the region list, never the other region',()=>{
 assert.equal(siteRegionCode('Jayant OC'),'NCL');assert.equal(siteRegionCode('Dudhichua East OC'),'NCL');assert.equal(siteRegionCode('Sasti OC'),'WCL');
 const jayant=namedApprovers(users,'Jayant OC');
 assert.deepEqual(jayant.approvers.map(row=>row.login).sort(),['hemanth','mohitchadda']);
 assert.ok(jayant.unmapped.includes('Ranjit Das'),'a name with two logins approves nothing');
 assert.ok(jayant.unmapped.includes('Manish Chadda'));
 const sasti=namedApprovers(users,'Sasti OC');
 assert.deepEqual(sasti.approvers.map(row=>row.login).sort(),['amit.s','chandan','mohitchadda']);
 assert.equal(sasti.approvers.find(row=>row.login==='mohitchadda').group,'Both NCL and WCL');
});

async function harness(t,{pms=['pm.sasti'],now=()=>Date.now()}={}){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec("CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB)");
 for(const user of users)await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Users & employees',$1)",[JSON.stringify(user)]);
 const sent=[];const query=(q,a)=>!a&&q.includes(';')?db.exec(q):db.query(q,a);const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json());
 const scope=(req,res,next)=>{req.session={login:'site.mis',name:'Site MIS'};req.logBookScope={sites:null};next();};
 registerMeterFault(app,{pool,protect:[scope],pmLogins:async(_client,site)=>/sasti/i.test(site)?pms:[],deliver:async request=>{sent.push(request);return {sentTo:request.logins,channels:['telegram']};},now});
 app.use((e,q,s,n)=>s.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
 const call=async(path,body)=>{const r=await fetch('http://127.0.0.1:'+server.address().port+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};};
 return {db,call,sent};
}
const card={location:'Sasti OC',assetId:'118',door:'V118',bookDate:'2026-12-02',cardShift:'I',openingHmr:19674,closingHmr:19674,openingKmr:5000,closingKmr:5040};

test('one OTP from the site PM approves the named meter; the save reads the verified approval only',async t=>{
 const {db,call,sent}=await harness(t);
 const list=await call('/api/log-books/meter-fault/approvers?site=Sasti%20OC');assert.equal(list.status,200,JSON.stringify(list.data));
 assert.ok(list.data.approvers.some(row=>row.login==='pm.sasti'&&row.group==='PM of Sasti OC'));
 assert.equal((await call('/api/log-books/meter-fault',{...card,meters:['Hmr'],reason:'Meter dead',approver:'hemanth'})).status,403,'an NCL approver cannot approve a WCL site');
 assert.equal((await call('/api/log-books/meter-fault',{...card,bookDate:'2026-11-30',meters:['Hmr'],reason:'Meter dead',approver:'pm.sasti'})).status,400,'November cards keep the earlier rules');
 const asked=await call('/api/log-books/meter-fault',{...card,meters:['Hmr'],reason:'HMR meter dead since Shift A',approver:'pm.sasti'});
 assert.equal(asked.status,200,JSON.stringify(asked.data));assert.deepEqual(sent[0].logins,['pm.sasti']);
 const otp=sent[0].message.match(/OTP: (\d{6})/)[1];
 assert.equal((await call(`/api/log-books/meter-fault/${asked.data.id}/verify`,{otp:otp==='000000'?'111111':'000000'})).status,400);
 const ok=await call(`/api/log-books/meter-fault/${asked.data.id}/verify`,{otp});
 assert.equal(ok.status,200,JSON.stringify(ok.data));assert.deepEqual(ok.data.approval.meters,['Hmr']);
 assert.equal((await call(`/api/log-books/meter-fault/${asked.data.id}/verify`,{otp})).status,400,'the OTP is single use');
 const client={query:(q,a)=>db.query(q,a)};
 const approval=await attachMeterFaultApproval(client,{...card,meterFaultApprovalId:asked.data.id});
 assert.deepEqual(waivedMeters({meterFaultApproval:approval}),new Set(['Hmr']));
 await assert.rejects(attachMeterFaultApproval(client,{...card,closingHmr:19675,meterFaultApprovalId:asked.data.id}),/no longer matches this card.*Closing HMR was .+, now 19675.*Press Remove/);
 await assert.rejects(attachMeterFaultApproval(client,{...card,assetId:'119',meterFaultApprovalId:asked.data.id}),/no longer matches this card/);
 assert.equal(await attachMeterFaultApproval(client,card),null);
});

test('LMV reuses one approved door and meter for 30 days, without widening to another door, meter or book',async t=>{
 let clock=Date.parse('2026-12-08T05:00:00Z');
 const {db,call,sent}=await harness(t,{now:()=>clock});
 const lmv={...card,bookKind:'lmv',bookDate:'2026-12-08',cardShift:'I',meters:['Hmr'],reason:'LMV HMR meter is faulty',approver:'pm.sasti'};
 const asked=await call('/api/log-books/meter-fault',lmv);
 assert.equal(asked.status,200,JSON.stringify(asked.data));assert.equal(sent.length,1);
 const otp=sent[0].message.match(/OTP: (\d{6})/)[1];
 const verified=await call(`/api/log-books/meter-fault/${asked.data.id}/verify`,{otp});
 assert.equal(verified.status,200,JSON.stringify(verified.data));assert.equal(verified.data.approval.reusableForLmvDoor,true);
 assert.equal(verified.data.approval.validUntil,'2027-01-07T05:00:00.000Z');

 clock+=29*86400000;
 const changed={...lmv,bookDate:'2027-01-06',cardShift:'II',openingHmr:20000,closingHmr:20010};
 const reused=await call('/api/log-books/meter-fault',changed);
 assert.equal(reused.status,200,JSON.stringify(reused.data));assert.equal(reused.data.reused,true);assert.equal(reused.data.approval.id,asked.data.id);assert.equal(sent.length,1,'no second OTP is delivered');
 const client={query:(q,a)=>db.query(q,a)};
 const approval=await attachMeterFaultApproval(client,{...changed,meterFaultApprovalId:asked.data.id},{now:()=>clock});
 assert.equal(approval.reusableForLmvDoor,true);assert.deepEqual(approval.meters,['Hmr']);
 await assert.rejects(attachMeterFaultApproval(client,{...changed,bookKind:'vehicle',meterFaultApprovalId:asked.data.id},{now:()=>clock}),/another door number/);
 await assert.rejects(attachMeterFaultApproval(client,{...changed,assetId:'119',meterFaultApprovalId:asked.data.id},{now:()=>clock}),/another door number/);

 const otherMeter=await call('/api/log-books/meter-fault',{...changed,meters:['Kmr'],reason:'LMV KMR meter is faulty'});
 assert.equal(otherMeter.status,200,JSON.stringify(otherMeter.data));assert.equal(sent.length,2,'a newly faulty meter still needs an OTP');
 clock=Date.parse('2027-01-08T05:00:01Z');
 const expired=await call('/api/log-books/meter-fault',{...changed,bookDate:'2027-01-08'});
 assert.equal(expired.status,200,JSON.stringify(expired.data));assert.equal(sent.length,3,'after 30 days the LMV door needs a fresh OTP');
});

test('a faulty meter keeps its readings as written and its hours unknown, never 0',()=>{
 const base={...card,location:'Sasti OC',employeeId:2,shiftId:3,shiftHours:8,trips:[],aFormNo:'1'};
 const data=normalizeLogBook('vehicle',{...base,meterFaultApproval:{id:'x',verifiedAt:'2026-12-02T05:00:00Z',meters:['Hmr']}});
 assert.equal(data.openingHmr,19674);assert.equal(data.closingHmr,19674);assert.equal(data.totalWorkingHmr,null);assert.equal(data.totalRunningKmr,40);
 assert.equal(normalizeLogBook('vehicle',base).totalWorkingHmr,0);
 assert.equal(meterFaultFingerprint(card,['Hmr']),meterFaultFingerprint({...card,openingHmr:'19674.0'},['Hmr']));
});

test('LMV, ELB and DLB keep written readings but report a failed meter as unknown',()=>{
 const approval=meters=>({id:'x',verifiedAt:'2026-12-08T05:00:00Z',meters});
 const common={...card,employeeId:2,shiftId:3,shiftHours:12,trips:[],meterFaultApproval:approval(['Hmr'])};
 assert.equal(normalizeLogBook('lmv',common).totalWorkingHmr,null);
 assert.equal(normalizeLogBook('equipment',{...common,shiftHours:8,openingKmr:undefined,closingKmr:undefined}).totalWorkingHmr,null);
 const dlb=normalizeDrillLogBook({location:'Sasti OC',bookDate:'2026-12-08',assetId:1,employeeId:2,shiftId:3,shiftPeriod:'day',compressorOpening:100,compressorClosing:90,machineOpening:200,machineClosing:206,meterFaultApproval:approval(['CompressorHmr']),jobRows:[{jobType:'Clay Area',holes:0,holeLength:0},{jobType:'Hard Bench',holes:0,holeLength:0},{jobType:'COAL',holes:0,holeLength:0}]});
 assert.equal(dlb.compressorRunning,null);assert.equal(dlb.machineRunning,6);
 assert.deepEqual(waivedMeters(dlb),new Set(['CompressorHmr']));
 const fingerprint=meterFaultFingerprint({...dlb,cardShift:'day'},['CompressorHmr']);
 assert.notEqual(fingerprint,meterFaultFingerprint({...dlb,compressorClosing:91,cardShift:'day'},['CompressorHmr']));
});

test('site MIS logins reach the meter fault routes from VLB, LMV, ELB and DLB screens',()=>{
 const session=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages,misMobileAccess:[]}});
 const req=(method,path)=>({method,path});
 for(const pages of [['Vehicle Log Book'],['Trip Card Bulk Scan'],['Equipment Log Book'],['Job Card Bulk Scan']]){
  const s=session(pages);
  assert.equal(misRequestAllowed(s,req('GET','/api/log-books/meter-fault/approvers')),true);
  assert.equal(misRequestAllowed(s,req('POST','/api/log-books/meter-fault')),true);
  assert.equal(misRequestAllowed(s,req('POST','/api/log-books/meter-fault/123e4567-e89b-12d3-a456-426614174000/verify')),true);
 }
});

// Owner, 1 Dec 2026: Hemanth, Gulnawaz and Ranjit by their logins; Vivek and Rohit added for WCL.
test('approvers named by login: Hemanth, Gulnawaz, Ranjit for NCL; Vivek and Rohit for WCL',()=>{
 const live=[{login:'hemanth',employee:'HEMANTH RAJU'},{login:'gulnawaz',employee:'GULNAWAZ MOHAMMAD'},{login:'ranjitkumardas',employee:'RANJIT KR DAS'},{login:'arunsoni',employee:'Arun Soni'},
  {login:'vivek',employee:'VIVEK PRABHAKAR KHADILKAR'},{login:'rohit',employee:'ROHIT SINGH PARIHAR'},{login:'amitsharma',employee:'AMIT SHARMA'},{login:'chandantiwari',employee:'Chandan Tiwari'}];
 const ncl=namedApprovers(live,'Jayant OC');
 assert.deepEqual(ncl.approvers.map(row=>row.login).sort(),['arunsoni','gulnawaz','hemanth','ranjitkumardas']);
 assert.deepEqual(ncl.unmapped,['Manish Chadda','Mohit Chadda','Rahul Chadda','Ashish Thakur'],'only the names not in this fixture');
 const wcl=namedApprovers(live,'Sasti OC');
 assert.deepEqual(wcl.approvers.map(row=>row.login).sort(),['amitsharma','chandantiwari','rohit','vivek']);
 assert.equal(wcl.approvers.find(row=>row.login==='rohit').name,'Rohit Singh Parihar');
 assert.ok(namedApprovers([],'Sasti OC').unmapped.includes('Vivek'),'a login missing from Users & employees approves nothing');
});

// Re-run salary for the month with one OTP (owner, 5 Dec 2026): the preview writes nothing; the OTP goes to Mohit / Manish Chadda
// only; the run re-locks each site's roster with today's rules and replaces its sheets, one site per transaction; a failed or
// changed site is left exactly as it was; one re-run at a time, decided in the database (several server instances); the result
// PDF to Mohit, Manish, Rohit and each site's Office HR and RHR, never its Site HR. Made-up people.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {personChanges,laterMonthsNote} from '../shared/salary-rerun.mjs';
import {buildRerunResultPdf} from '../server/services/pay-list-pdf.mjs';
import {sanctionResultLogins} from '../shared/sanction-results.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {createSalary} from '../server/routes/salary.mjs';
import {createSalaryApproval} from '../server/routes/salary-approval.mjs';
import {createSalaryRerun,registerSalaryRerun,RERUN_RECOVER_NOTE} from '../server/routes/salary-rerun.mjs';
import {createOtpDelivery,telegramOutboxSender} from '../server/services/otp-delivery.mjs';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const pdfText=async buffer=>{
 const task=getDocument({data:new Uint8Array(buffer),isEvalSupported:false,verbosity:0,standardFontDataUrl:fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/',import.meta.url))+'/'});
 const pdf=await task.promise,pages=[];
 for(let n=1;n<=pdf.numPages;n++)pages.push((await (await pdf.getPage(n)).getTextContent()).items.map(item=>item.str).join(' '));
 await task.destroy();return pages.join(' ');
};
const APPROVERS=[{level:1,scope:'Majri OC',login:'site.hr'},{level:2,scope:'Majri OC',login:'office.hr'},{level:1,scope:'Sasti OC',login:'sasti.site'},{level:2,scope:'Sasti OC',login:'office.hr'},
 {level:3,scope:'WCL',login:'rhr.wcl'},{level:4,scope:'*',login:'director.one'}];
const MAJRI='majri ob',SASTI='sasti ob',MONTH='2026-11';
const PEOPLE=[{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator',site:MAJRI},{number:'2602',name:'Anita Wankhede',designation:'Store keeper',site:MAJRI},
 {number:'3301',name:'Prakash Rao',designation:'Supervisor',site:MAJRI},{number:'4404',name:'Sunil Patil',designation:'Helper',site:MAJRI},
 {number:'5501',name:'Kavita Meshram',designation:'Clerk',site:SASTI},{number:'5502',name:'Rohan Dhote',designation:'Fitter',site:SASTI}];
const bank={bankName:'SBI',accountNo:'38200114567',ifsc:'SBIN0010455'};
const MASTER={'8812':{scheme:'FIX',fixedSalary:42270},'2602':{scheme:'FIX',fixedSalary:28000},'3301':{scheme:'FIX',fixedSalary:60000},'4404':{scheme:'HPC',skill:'B'},
 '5501':{scheme:'FIX',fixedSalary:25000},'5502':{scheme:'FIX',fixedSalary:31000}};
const masterLines=(site,over={})=>PEOPLE.filter(p=>p.site===site&&MASTER[p.number]).map(p=>({employeeId:'CMPL'+p.number,ptState:'Maharashtra',...bank,...MASTER[p.number],...(over[p.number]||{})}));
const rosterLine=p=>({employeeId:'CMPL'+p.number,number:p.number,name:p.name,designation:p.designation,category:'staff',payableDays:30,otDays:0,phWorkedDays:0});
const user=(login,name,administrator=false)=>({login,name,administrator});
const who={office:user('office.hr','Office HR'),rhr:user('rhr.wcl','RHR West'),d1:user('director.one','Director One'),maker:user('maker1','Maker'),
 mohit:user('mohitchadda','Mohit Chadda'),manish:user('manishchadda','Manish Chadda')};
const REASON='Final roster rules of 5 Dec applied to November';
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(pattern)assert.match(error.message,pattern);return true;});

// PGlite with the real salary and salary approval; the Final Attendance Roster is a stub whose lock is a table, so a rolled
// back site keeps its lock exactly as the real roster would.
// driver: 3302, a Driver at Majri with no salary master line and no day paid, is on the roster too.
const DRIVER={number:'3302',name:'Vikas Thakre',designation:'Driver',site:MAJRI};
// approversList: other Masters lines; otpDelivery(pool): another OTP delivery (the real outbox sender).
const fixture=async({master={},sendPdf=null,driver=false,approversList=APPROVERS,otpDelivery=null}={})=>{
 const db=new PGlite(),log=[],people=driver?[...PEOPLE,DRIVER]:PEOPLE;
 const clock={now:Date.parse('2026-12-02T06:00:00Z')},otps=[],sent=[],reopened=[],loans=[];
 // exportedInTx: a bank file that went to the bank after the site was worked out, seen only inside the site's transaction.
 // onQuery: a hook that sees every statement first (a test makes one fail); failAfterWrite: the site whose first new sheet is
 // written and then the run fails.
 const state={live:{},refusal:{},waiting:{},exported:'',loansFail:false,relockFails:'',onRebuild:null,rebuilds:0,kicks:[],relocks:[],onQuery:null,afterQuery:null,failAfterWrite:'',blind:'',exportedInTx:''};
 const query=async(sql,params)=>{log.push(String(sql).trim().split(/\s+/)[0].toUpperCase());if(state.onQuery)await state.onQuery(String(sql),params||[]);const out=await(!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params));if(state.afterQuery)await state.afterQuery(String(sql),params||[]);return out;};
 const pool={query,connect:async()=>({query,release(){}})};
 await db.exec('CREATE TABLE stub_roster(site_key TEXT NOT NULL,month TEXT NOT NULL,locked_at TIMESTAMPTZ,salary JSONB,PRIMARY KEY(site_key,month))');
 // The bank lines, HR Pulse loan queue and Telegram notices, kept in the database so a rolled back site takes them back too.
 await db.exec('CREATE TABLE stub_bank(calc_no TEXT NOT NULL,cancelled BOOLEAN NOT NULL DEFAULT false);CREATE TABLE stub_loans(calc_no TEXT,action TEXT);CREATE TABLE stub_notices(site_key TEXT,calc_no TEXT,kind TEXT,details JSONB)');
 for(const key of [MAJRI,SASTI]){
  const lines=people.filter(p=>p.site===key).map(rosterLine);
  state.live[key]=lines.map(line=>({...line}));
  await db.query('INSERT INTO stub_roster(site_key,month,locked_at,salary) VALUES($1,$2,$3,$4::jsonb)',[key,MONTH,'2026-12-01T10:00:00.000Z',JSON.stringify(lines)]);
 }
 const row=async(site,month)=>(await db.query('SELECT * FROM stub_roster WHERE site_key=$1 AND month=$2',[canonicalSiteName(site),month])).rows[0];
 const iso=value=>value?new Date(value).toISOString():null;
 const roster={
  monthLocked:async({site,month})=>(await row(site,month))?.locked_at?'locked':'',
  siteRoster:async({site,month})=>{const r=await row(site,month);return r?.locked_at?{site,month,locked:true,lockedAt:iso(r.locked_at),salary:r.salary}:{site,month,locked:false,state:{},people:[]};},
  rerunRoster:async({site,month})=>{
   state.rebuilds++;
   if(state.onRebuild)await state.onRebuild(site);
   const r=await row(site,month),key=canonicalSiteName(site);
   if(!r?.locked_at)return null;
   const salary=state.live[key].map(line=>({...line}));
   return {site,siteKey:key,month,lockedAt:r.locked_at,builtAt:new Date(clock.now).toISOString(),fixes:'',old:{salary:r.salary,lockedBy:'Office HR'},live:{people:salary,summary:{}},salary,refusal:state.refusal[key]||'',changed:personChanges(r.salary,salary).length>0};
  },
  relockForRerun:async(client,{site,month,live,expectLockedAt,builtAt,fixes,by,rerunId})=>{
   const key=canonicalSiteName(site);
   if(!builtAt||fixes===undefined)throw new Error('The re-run did not say when the roster was built.');
   if(state.relockFails===key)throw new Error('The roster store refused the lock.');
   const r=(await client.query('SELECT * FROM stub_roster WHERE site_key=$1 AND month=$2 FOR UPDATE',[key,month])).rows[0];
   if(!r?.locked_at||new Date(r.locked_at).getTime()!==new Date(expectLockedAt).getTime())throw Object.assign(new Error('The roster was unlocked or locked again since the preview.'),{status:409});
   const lockedAt=builtAt;
   await client.query('UPDATE stub_roster SET locked_at=$3,salary=$4::jsonb WHERE site_key=$1 AND month=$2',[key,month,lockedAt,JSON.stringify(live.people)]);
   state.relocks.push({site,by,rerunId});
   return {lockedAt};
  },
  waitingForRerun:async({site})=>state.waiting[canonicalSiteName(site)]||[],
 };
 const approvers=async()=>approversList;
 const hrLoans={dues:async()=>{if(state.loansFail)throw new Error('HR Pulse did not answer');return null;},queue:async(client,x)=>{loans.push([x.calcNo,x.action]);await client.query('INSERT INTO stub_loans(calc_no,action) VALUES($1,$2)',[x.calcNo,x.action]);},
  kick:()=>{const open=log.lastIndexOf('BEGIN')>Math.max(log.lastIndexOf('COMMIT'),log.lastIndexOf('ROLLBACK'));state.kicks.push({open});}};
 const bankFile={exportedFor:async db=>state.exported||(db!==pool&&state.exportedInTx)||'',
  onApproved:async(client,run)=>{await client.query('INSERT INTO stub_bank(calc_no) VALUES($1)',[run.calc_no]);return {bankEmployees:0,bankTotal:0,nothingToPay:0};},
  onReopened:async(client,run)=>{reopened.push(run.calc_no);await client.query('UPDATE stub_bank SET cancelled=true WHERE calc_no=$1',[run.calc_no]);}};
 const notices={queue:async(client,x)=>{await client.query('INSERT INTO stub_notices(site_key,calc_no,kind,details) VALUES($1,$2,$3,$4::jsonb)',[x.siteKey,x.calcNo,x.kind,JSON.stringify(x.details||{})]);}};
 const readIndex=async()=>({byNumber:new Map(people.map(p=>[p.number,[{...p,master:'Employee master',listed:true,siteKeys:[p.site]}]]))});
 const salary=createSalary({pool,roster,approvers,now:()=>clock.now,readIndex,hrLoans,notices});
 const deliverOtp=otpDelivery?otpDelivery(pool):async request=>{otps.push(request);return {sentTo:request.logins,channels:['telegram'],failures:[]};};
 const approval=createSalaryApproval({pool,salary,roster,approvers,now:()=>clock.now,deliverOtp,bank:bankFile,hrLoans,notices});
 // The re-run's salary: the real one, except that writeRun can fail after it has written a site's first new sheet.
 const rerunSalary={...salary,rolesFor:async u=>{const role=await salary.rolesFor(u);return site=>u.login===state.blind?{...role(site),view:false}:role(site);},writeRun:async(client,input)=>{const out=await salary.writeRun(client,input);if(state.failAfterWrite===input.siteKey)throw new Error('The disk filled up after the first new sheet.');return out;}};
 const rerun=createSalaryRerun({pool,roster,salary:rerunSalary,approval,bank:bankFile,hrLoans,approvers,deliverOtp,now:()=>clock.now,
  sendPdf:sendPdf?async request=>{sent.push(request);return sendPdf(request);}:null});
 await rerun.ensure();
 await salary.masterSave({site:'Majri OC',lines:masterLines(MAJRI,master),user:who.office});
 await salary.masterSave({site:'Sasti OC',lines:masterLines(SASTI,master),user:who.office});
 const tick=(minutes=2)=>{clock.now+=minutes*60000;};
 const save=async(scheme='FIX',site='Majri OC')=>{tick(1);return (await salary.save({site,month:MONTH,scheme,payDate:'2026-12-02',user:who.office})).calcNo;};
 const setLive=(key,number,change)=>{Object.assign(state.live[key].find(line=>line.number===number),change);};
 const lockOf=async key=>iso((await db.query('SELECT locked_at FROM stub_roster WHERE site_key=$1',[key])).rows[0].locked_at);
 const runs=async key=>(await db.query('SELECT id,calc_no,scheme,status,lines,roster_locked_at,replaced_at,pay_date::text AS pay_date FROM mis_salary_runs WHERE site_key=$1 ORDER BY id',[key])).rows;
 const live=async(key,scheme)=>(await runs(key)).find(r=>r.scheme===scheme&&!r.replaced_at)||null;
 const counts=async()=>Object.fromEntries(await Promise.all(['mis_salary_runs','mis_salary_master','mis_salary_master_log','mis_salary_trail'].map(async table=>[table,Number((await db.query(`SELECT COUNT(*)::int AS n FROM ${table}`)).rows[0].n)])));
 const otpOf=()=>/OTP: (\d{6})/.exec(otps.at(-1).message)[1];
 const preview=async({sites=['Majri OC'],by=who.office}={})=>{const started=await rerun.startPreview({month:MONTH,sites,user:by});await started.done;return started.id;};
 // Preview, OTP, the run: what the owner does, start to end.
 const runAll=async({sites=['Majri OC'],by=who.office,between=null}={})=>{
  const id=await preview({sites,by});
  if(between)await between(id);
  tick(1);
  await rerun.requestOtp({id,reason:REASON,user:by});
  const started=await rerun.verifyOtp({id,otp:otpOf(),user:who.mohit});
  assert.equal(started.status,'running');
  await started.done;
  return rerun.status({id,user:who.mohit});
 };
 return {db,pool,log,salary,approval,rerun,state,clock,otps,sent,reopened,loans,tick,save,setLive,lockOf,runs,live,counts,otpOf,preview,runAll};
};

test('the preview writes nothing and names who changes and by how much',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 const calcNo=await f.save();
 f.setLive(MAJRI,'2602',{otDays:2});
 f.state.waiting[MAJRI]=[{kind:'correction',number:'2602',name:'Anita Wankhede',date:'2026-11-12',what:'Absent made Present',by:'Office HR',at:'2026-12-01T12:00:00Z',sanctionedBy:'Mohit Chadda',takenBack:false}];
 const before=await f.counts(),lock=await f.lockOf(MAJRI);
 const started=await f.rerun.startPreview({month:MONTH,sites:['Majri OC'],user:who.office});
 assert.equal(started.status,'previewing');
 await started.done;
 assert.deepEqual(await f.counts(),before,'no salary run, master line, master log or trail written');
 assert.equal(await f.lockOf(MAJRI),lock,'the roster keeps its lock time');
 const view=await f.rerun.status({id:started.id,user:who.office});
 assert.equal(view.status,'previewed');
 const site=view.preview.sites.find(s=>s.site==='Majri OC');
 assert.equal(site.action,'rerun');
 const fix=site.schemes.find(s=>s.scheme==='FIX'),old=(await f.live(MAJRI,'FIX')).lines.find(l=>l.number==='2602');
 assert.deepEqual([fix.action,fix.calcNo],['replace',calcNo]);
 const anita=fix.changes.find(c=>c.number==='2602');
 assert.deepEqual(anita.fields.find(x=>x.field==='otDays'),{field:'otDays',from:0,to:2});
 const toPay=anita.fields.find(x=>x.field==='toPay');
 assert.equal(toPay.from,old.toPay);assert.ok(toPay.to>toPay.from);
 assert.equal(Math.round(site.difference),Math.round(toPay.to-toPay.from));
 assert.equal(site.people,1);
 assert.deepEqual(site.waiting.map(w=>w.what),['Absent made Present']);
 assert.deepEqual(site.laterMonths,[]);
 assert.match(site.signature,/^[0-9a-f]{64}$/);
 assert.deepEqual([view.preview.people,Math.round(view.preview.difference)],[1,Math.round(site.difference)]);
 // The same login asking by month sees the newest.
 assert.equal((await f.rerun.status({month:MONTH,user:who.office})).id,started.id);
 await refused(f.rerun.status({id:started.id,user:who.maker}),403);
 // A later month already saved is named: re-run it next.
 await f.db.query("INSERT INTO mis_salary_runs(site_key,site,month,scheme,pay_date,lines,totals,saved_by) VALUES('majri ob','Majri OC','2026-12','FIX','2027-01-02','[]','{}','x')");
 const again=await f.rerun.startPreview({month:MONTH,sites:['Majri OC'],user:who.office});await again.done;
 assert.deepEqual((await f.rerun.status({id:again.id,user:who.office})).preview.sites[0].laterMonths,['2026-12']);
});

test('the OTP: only a login that prepares salary or a Director asks, with a reason, on a fresh preview; to Mohit and Manish only; five wrong and it lapses',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 await f.save();
 f.setLive(MAJRI,'2602',{otDays:2});
 const id=await f.preview();
 await refused(f.rerun.requestOtp({id,reason:REASON,user:who.maker}),403);
 await refused(f.rerun.requestOtp({id,reason:'short',user:who.office}),400,/10 letters/);
 f.tick(31);
 await refused(f.rerun.requestOtp({id,reason:REASON,user:who.office}),409,/Preview again/);
 const fresh=await f.preview();
 const sentOtp=await f.rerun.requestOtp({id:fresh,reason:REASON,user:who.office});
 assert.equal(sentOtp.status,'sent');
 assert.deepEqual(f.otps.at(-1).logins,['mohitchadda','manishchadda']);
 assert.match(f.otps.at(-1).eventKey,new RegExp('^salary-rerun-otp:'+fresh+':[0-9]+$'),'a key of its own for every OTP');
 for(const text of ['Majri OC','1 person changes','Office HR',REASON])assert.ok(f.otps.at(-1).message.includes(text),text);
 await refused(f.rerun.requestOtp({id:fresh,reason:REASON,user:who.office}),429);
 await refused(f.rerun.verifyOtp({id:fresh,otp:'000000',user:who.rhr}),403,/Only the person who asked/);
 const otp=f.otpOf(),wrong=otp==='111111'?'222222':'111111';
 for(let n=0;n<5;n++)await refused(f.rerun.verifyOtp({id:fresh,otp:wrong,user:who.manish}),400);
 assert.equal((await f.rerun.status({id:fresh,user:who.office})).status,'lapsed');
 await refused(f.rerun.verifyOtp({id:fresh,otp,user:who.office}),400);
 assert.equal((await f.live(MAJRI,'FIX')).replaced_at,null,'nothing was re-run');
});

test('the stage of the old sheet: saved, sent back, with the Director and approved are each replaced by a new sheet with RHR',async t=>{
 for(const stage of ['saved','returned','rhr_passed','approved']){
  const f=await fixture();t.after(()=>f.db.close());
  const hpc=await f.save('HPC'),calcNo=await f.save('FIX'),at={site:'Majri OC',month:MONTH,scheme:'FIX'};
  if(stage==='returned')await f.approval.sendBack({...at,calcNo,to:'office',remark:'Check the attendance again',user:who.rhr});
  if(stage==='rhr_passed'||stage==='approved'){f.tick();await f.approval.pass({...at,calcNo,user:who.rhr});}
  if(stage==='approved'){f.tick();await f.approval.approve({...at,calcNo,user:who.d1});}
  assert.equal((await f.live(MAJRI,'FIX')).status,stage);
  f.state.kicks.length=0;f.loans.length=0;
  f.setLive(MAJRI,'2602',{otDays:2});
  f.tick(5);
  const view=await f.runAll();
  assert.equal(view.status,'done',stage);
  const site=view.result.sites.find(s=>s.site==='Majri OC');
  assert.equal(site.outcome,'done',stage);
  const all=await f.runs(MAJRI),old=all.find(r=>r.calc_no===calcNo),now=await f.live(MAJRI,'FIX'),lock=await f.lockOf(MAJRI);
  assert.ok(old.replaced_at,stage);
  assert.notEqual(now.calc_no,calcNo);
  assert.deepEqual([now.status,now.pay_date],['saved','2026-12-02'],'a new sheet with RHR, on the old pay date');
  assert.equal(new Date(now.roster_locked_at).toISOString(),lock);
  assert.equal(now.lines.find(l=>l.number==='2602').otDays,2);
  const trail=(await f.db.query('SELECT action,role,calc_no,remark,details FROM mis_salary_trail WHERE calc_no=$1 ORDER BY id',[calcNo])).rows;
  assert.deepEqual(trail.filter(s=>s.role==='Re-run OTP').map(s=>s.action),stage==='approved'?['re-run-reopened','re-run']:['re-run'],stage);
  assert.equal(trail.at(-1).details.rerunId,view.id);
  assert.equal(trail.at(-1).remark,REASON);
  assert.deepEqual(f.reopened,stage==='approved'?[calcNo]:[],'an approved sheet\'s waiting bank lines are withdrawn');
  assert.deepEqual(f.loans,stage==='approved'?[[calcNo,'withdraw']]:[]);
  assert.deepEqual(f.state.kicks,stage==='approved'?[{open:false}]:[],'HR Pulse is told after the COMMIT, never inside it');
  if(stage==='approved')assert.equal(old.status,'rhr_passed','the approved sheet was opened again before it was replaced');
  // HPC came out the same: it keeps its number and stage, with the new lock time.
  const keep=await f.live(MAJRI,'HPC');
  assert.deepEqual([keep.calc_no,keep.status,new Date(keep.roster_locked_at).toISOString()],[hpc,'saved',lock]);
  assert.equal(view.result.sites[0].schemes.find(s=>s.scheme==='HPC').action,'keep');
  // Its trail says the re-run checked it and found no change; its stage did not move.
  const kept=(await f.db.query('SELECT action,role,remark,details FROM mis_salary_trail WHERE calc_no=$1 ORDER BY id',[hpc])).rows.filter(s=>s.role==='Re-run OTP');
  assert.deepEqual(kept.map(s=>[s.action,s.remark,s.details.rerunId]),[['re-run-kept',REASON,view.id]],stage);
 }
});

test('a site whose bank file went out, or where nothing changes, is not re-run and nothing is written',async t=>{
 const paid=await fixture();t.after(()=>paid.db.close());
 await paid.save();
 paid.setLive(MAJRI,'2602',{otDays:2});
 paid.state.exported='BF-0001';
 const before=await paid.counts(),lock=await paid.lockOf(MAJRI);
 const id=await paid.preview();
 const site=(await paid.rerun.status({id,user:who.office})).preview.sites[0];
 assert.deepEqual([site.action,site.exported],['skip','BF-0001']);
 assert.match(site.reason,/BF-0001/);
 await refused(paid.rerun.requestOtp({id,reason:REASON,user:who.office}),409,/no site/i);
 assert.deepEqual([await paid.counts(),await paid.lockOf(MAJRI)],[before,lock]);

 const same=await fixture();t.after(()=>same.db.close());
 await same.save();
 const was=await same.counts(),locked=await same.lockOf(MAJRI);
 const idle=await same.preview();
 assert.equal((await same.rerun.status({id:idle,user:who.office})).preview.sites[0].action,'no-change');
 await refused(same.rerun.requestOtp({id:idle,reason:REASON,user:who.office}),409,/no site/i);
 assert.deepEqual([await same.counts(),await same.lockOf(MAJRI)],[was,locked],'no new lock time');
});

test('a site that changed between the preview and the OTP is skipped: a master line, or a sheet passed by RHR',async t=>{
 const master=await fixture();t.after(()=>master.db.close());
 const calcNo=await master.save();
 master.setLive(MAJRI,'2602',{otDays:2});
 const lock=await master.lockOf(MAJRI);
 const view=await master.runAll({between:async()=>{await master.salary.masterSave({site:'Majri OC',lines:[{employeeId:'CMPL2602',scheme:'FIX',fixedSalary:29000,ptState:'Maharashtra',...bank}],user:who.office});}});
 assert.deepEqual([view.status,view.result.sites[0].outcome],['done','skipped']);
 assert.match(view.result.sites[0].reason,/Changed since the preview\. Preview again\./);
 assert.deepEqual([(await master.live(MAJRI,'FIX')).calc_no,await master.lockOf(MAJRI)],[calcNo,lock]);

 const passed=await fixture();t.after(()=>passed.db.close());
 const sheet=await passed.save();
 passed.setLive(MAJRI,'2602',{otDays:2});
 const moved=await passed.runAll({between:async()=>{await passed.approval.pass({site:'Majri OC',month:MONTH,scheme:'FIX',calcNo:sheet,user:who.rhr});}});
 assert.match(moved.result.sites[0].reason,/Changed since the preview/);
 assert.deepEqual([(await passed.live(MAJRI,'FIX')).calc_no,(await passed.live(MAJRI,'FIX')).status],[sheet,'rhr_passed']);
});

test('one re-run at a time, decided in the database: a live one refuses, a silent one (another instance gone) does not',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 await f.rerun.ensure();
 const at=new Date(f.clock.now-5*60000).toISOString();
 await f.db.query("INSERT INTO mis_salary_reruns(id,month,sites,status,requested_by,requested_name,requested_at,heartbeat_at) VALUES('11111111-1111-4111-8111-111111111111','2026-11','{Majri OC}','running','mohitchadda','Mohit Chadda',$1,$1)",[at]);
 await refused(f.rerun.startPreview({month:MONTH,user:who.office}),409,/Mohit Chadda/);
 await f.rerun.recover();
 assert.equal((await f.db.query("SELECT status FROM mis_salary_reruns WHERE id='11111111-1111-4111-8111-111111111111'")).rows[0].status,'running','a heartbeat 5 minutes old belongs to another live instance');
 f.tick(16);
 const next=await f.rerun.startPreview({month:MONTH,sites:['Majri OC'],user:who.office});
 await next.done;
 await f.rerun.recover();
 const old=(await f.db.query("SELECT status,result FROM mis_salary_reruns WHERE id='11111111-1111-4111-8111-111111111111'")).rows[0];
 assert.equal(old.status,'stopped');
 assert.equal(old.result.note,RERUN_RECOVER_NOTE);
 assert.equal((await f.rerun.status({id:next.id,user:who.office})).status,'previewed');
});

test('holds, other income and the pay date stay; the new line of 2602 carries the adjustment',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 await f.salary.adjustmentSave({site:'Majri OC',month:MONTH,number:'2602',body:{otherIncome:500,remark:'Arrears'},user:who.office});
 const calcNo=await f.save();
 await f.approval.hold({site:'Majri OC',month:MONTH,scheme:'FIX',calcNo,number:'2602',remark:'Attendance query',user:who.rhr});
 f.setLive(MAJRI,'2602',{otDays:2});
 const view=await f.runAll();
 assert.equal(view.result.sites[0].outcome,'done');
 const now=await f.live(MAJRI,'FIX'),line=now.lines.find(l=>l.number==='2602');
 assert.equal(line.otherIncome,500);
 const holds=(await f.db.query("SELECT employee_number,remark FROM mis_salary_holds WHERE site_key='majri ob' AND ended_at IS NULL")).rows;
 assert.deepEqual(holds.map(h=>[h.employee_number,h.remark]),[['2602','Attendance query']]);
 assert.equal((await f.db.query("SELECT COUNT(*)::int AS n FROM mis_salary_adjustments WHERE employee_number='2602' AND replaced_at IS NULL")).rows[0].n,1);
});

test('a site that fails is left exactly as it was; the next site is re-run; the result PDF goes to the right people',async t=>{
 const f=await fixture({sendPdf:async request=>request.logins});t.after(()=>f.db.close());
 const majri=await f.save('FIX','Majri OC');await f.save('FIX','Sasti OC');
 f.setLive(MAJRI,'2602',{otDays:2});f.setLive(SASTI,'5501',{otDays:1});
 f.state.relockFails=MAJRI;
 const lock=await f.lockOf(MAJRI);
 const view=await f.runAll({sites:['Majri OC','Sasti OC']});
 const bySite=Object.fromEntries(view.result.sites.map(s=>[s.site,s]));
 assert.equal(bySite['Majri OC'].outcome,'failed');
 assert.match(bySite['Majri OC'].reason,/refused the lock/);
 assert.equal(bySite['Sasti OC'].outcome,'done');
 assert.deepEqual([(await f.live(MAJRI,'FIX')).calc_no,await f.lockOf(MAJRI)],[majri,lock]);
 assert.equal((await f.runs(MAJRI)).filter(r=>r.replaced_at).length,0);
 assert.equal((await f.db.query("SELECT COUNT(*)::int AS n FROM mis_salary_trail WHERE site_key='majri ob'")).rows[0].n,0,'its trail was rolled back too');
 assert.ok((await f.runs(SASTI)).some(r=>r.replaced_at));
 // The PDF: Mohit, Manish, Rohit, Sasti's Office HR and RHR; not its Site HR; the asker (Office HR) is told on the screen.
 assert.deepEqual(f.sent.map(s=>s.logins),sanctionResultLogins(APPROVERS,['Sasti OC'],{askedBy:'office.hr',siteHr:false}).map(login=>[login]),'one PDF per person');
 assert.deepEqual(f.sent.flatMap(s=>s.logins),['mohitchadda','manishchadda','rohitkarade','rhr.wcl']);
 assert.equal(f.sent[0].eventKey,'salary-rerun-result:'+view.id);
 assert.match(f.sent[0].filename,/^Salary-re-run-2026-11-\d{4}-\d{2}-\d{2}-\d{4}\.pdf$/);
 assert.match(f.sent[0].caption,/Sasti OC/);
 assert.equal(f.sent[0].buffer.subarray(0,4).toString(),'%PDF');
 const text=await f.rerun.status({id:view.id,user:who.mohit});
 assert.deepEqual(text.result.pdfSentTo,f.sent.flatMap(s=>s.logins));
 const page=await pdfText(f.sent[0].buffer);
 for(const s of ['Salary re-run','November 2026','Sasti OC','CMPL5501','Kavita Meshram','Majri OC','refused the lock',REASON])assert.ok(page.includes(s),s);
});

test('HR Pulse loans not answering stop the site, with the scheme named',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 await f.save();
 f.setLive(MAJRI,'2602',{otDays:2});
 f.state.loansFail=true;
 const before=await f.counts();
 const id=await f.preview();
 const site=(await f.rerun.status({id,user:who.office})).preview.sites[0];
 assert.equal(site.action,'skip');
 assert.match(site.reason,/Non-HPC|HPC/);
 assert.match(site.reason,/HR Pulse/);
 await refused(f.rerun.requestOtp({id,reason:REASON,user:who.office}),409);
 assert.deepEqual(await f.counts(),before);
});

test('a person who moved scheme: both schemes are replaced and the person is on the new scheme only; a failed PDF send never undoes the run',async t=>{
 const f=await fixture({master:{'8812':{scheme:'HPC',skill:'C',fixedSalary:0}},sendPdf:async()=>{throw new Error('Telegram is down');}});t.after(()=>f.db.close());
 const hpc=await f.save('HPC'),fix=await f.save('FIX');
 assert.ok((await f.live(MAJRI,'HPC')).lines.some(l=>l.number==='8812'));
 await f.salary.masterSave({site:'Majri OC',lines:[{employeeId:'CMPL8812',scheme:'FIX',fixedSalary:42270,ptState:'Maharashtra',...bank}],user:who.office});
 const view=await f.runAll();
 assert.equal(view.status,'done');
 assert.deepEqual(view.result.sites[0].schemes.filter(s=>s.action==='replace').map(s=>s.scheme).sort(),['FIX','HPC']);
 const newHpc=await f.live(MAJRI,'HPC'),newFix=await f.live(MAJRI,'FIX');
 assert.ok(![hpc,fix].includes(newHpc.calc_no)&&![hpc,fix].includes(newFix.calc_no));
 assert.deepEqual([newHpc.lines.some(l=>l.number==='8812'),newFix.lines.some(l=>l.number==='8812')],[false,true]);
 assert.match(view.result.pdfError,/Telegram is down/);
});

test('recover: a run left running by a server that went away is stopped with a note',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 await f.rerun.ensure();
 const old=new Date(f.clock.now-20*60000).toISOString();
 await f.db.query("INSERT INTO mis_salary_reruns(id,month,sites,status,requested_by,requested_at,heartbeat_at,result) VALUES('22222222-2222-4222-8222-222222222222','2026-11','{Majri OC}','running','mohitchadda',$1,$1,'{\"sites\":[{\"site\":\"Majri OC\",\"outcome\":\"done\"}]}')",[old]);
 await f.db.query("INSERT INTO mis_salary_reruns(id,month,sites,status,requested_by,requested_at,heartbeat_at) VALUES('33333333-3333-4333-8333-333333333333','2026-11','{Majri OC}','previewing','mohitchadda',$1,$1)",[old]);
 await f.rerun.recover();
 const rows=(await f.db.query('SELECT id,status,result FROM mis_salary_reruns ORDER BY id')).rows;
 assert.deepEqual(rows.map(r=>r.status),['stopped','stopped']);
 assert.equal(rows[0].result.note,RERUN_RECOVER_NOTE);
 assert.deepEqual(rows[0].result.sites,[{site:'Majri OC',outcome:'done'}],'what was done is kept');
});

test('a run whose row is no longer running stops before the site and leaves it untouched',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 const calcNo=await f.save();
 f.setLive(MAJRI,'2602',{otDays:2});
 const lock=await f.lockOf(MAJRI);
 const view=await f.runAll({between:async id=>{f.state.onRebuild=async()=>{await f.db.query("UPDATE mis_salary_reruns SET status='stopped' WHERE id=$1",[id]);};}});
 assert.equal(view.status,'stopped');
 assert.deepEqual([(await f.live(MAJRI,'FIX')).calc_no,await f.lockOf(MAJRI),f.state.relocks.length],[calcNo,lock,0]);
});

test('wiring: the four routes, the allow-list, server.mjs, and the result people without Site HR',async()=>{
 const login={permissions:{separateMisCredentials:true,misDesktopAccess:['Reports'],misAccess:['Reports']}};
 const allowed=(method,path)=>misRequestAllowed(login,{method,path});
 assert.equal(allowed('GET','/api/salary/rerun'),true);
 assert.equal(allowed('POST','/api/salary/rerun'),false);
 for(const path of ['/api/salary/rerun/preview','/api/salary/rerun/otp','/api/salary/rerun/otp/verify']){assert.equal(allowed('POST',path),true,path);assert.equal(allowed('GET',path),false,path);}
 const routes={},add=method=>(path,...steps)=>{routes[method+' '+path]=steps;};
 const requireSession=()=>{},seen=[];
 const rerun={startPreview:async input=>{seen.push(input);return {id:'r1',status:'previewing',done:Promise.resolve()};},status:async input=>({id:input.id||'r1',status:'previewed'}),
  requestOtp:async input=>({id:input.id,status:'sent',sentTo:['mohitchadda','manishchadda'],channels:['telegram'],reason:input.reason}),
  verifyOtp:async()=>{throw Object.assign(new Error('Wrong OTP. 4 attempts left.'),{status:400});}};
 registerSalaryRerun({get:add('GET'),post:add('POST')},{rerun,requireSession,isAdministrator:()=>false});
 assert.deepEqual(Object.keys(routes).sort(),['GET /api/salary/rerun','POST /api/salary/rerun/otp','POST /api/salary/rerun/otp/verify','POST /api/salary/rerun/preview']);
 for(const steps of Object.values(routes))assert.equal(steps[0],requireSession);
 const call=async(key,req)=>{const out={};const res={set(){return res;},status(code){out.status=code;return res;},json(body){out.body=body;return res;}};const request={session:{login:'Office.HR',name:'Office HR'},query:{},body:{},...req};await routes[key].at(-1)(request,res,error=>{out.error=error;});return {...out,audit:request.audit};};
 const started=await call('POST /api/salary/rerun/preview',{body:{month:'2026-11',sites:['Majri OC']}});
 assert.deepEqual([started.status,started.body],[202,{id:'r1',status:'previewing'}]);
 assert.deepEqual(seen[0],{month:'2026-11',sites:['Majri OC'],user:{login:'office.hr',name:'Office HR',administrator:false}});
 assert.deepEqual([started.audit.module,started.audit.eventType],['Salary re-run','Payroll']);
 const asked=await call('POST /api/salary/rerun/otp',{body:{id:'r1',reason:REASON}});
 assert.deepEqual([asked.status,asked.audit.details.reason],[201,REASON]);
 assert.deepEqual(await call('POST /api/salary/rerun/otp/verify',{body:{id:'r1',otp:'123456'}}),{status:400,body:{error:'Wrong OTP. 4 attempts left.'},audit:undefined});
 assert.deepEqual((await call('GET /api/salary/rerun',{query:{id:'r1'}})).body,{id:'r1',status:'previewed'});
 const server=source('server.mjs');
 assert.ok(server.includes('const salaryRerun=createSalaryRerun({pool,roster:finalRoster,salary,approval:salaryApproval,bank:salaryBank,hrLoans:salaryHrLoans,approvers:()=>attendanceApproval.approvers(),deliverOtp:request=>approvalOtpDelivery.send(request),sendPdf:sendSanctionResultPdf});'));
 assert.ok(server.includes('registerSalaryRerun(app,{rerun:salaryRerun,requireSession});'));
 assert.ok(server.indexOf('registerSalaryRerun(app,')>server.indexOf('registerSalaryApproval(app,'));
 assert.deepEqual(sanctionResultLogins(APPROVERS,['Majri OC'],{siteHr:false}),['mohitchadda','manishchadda','rohitkarade','office.hr','rhr.wcl'],'Level 1 left out; Level 2, 3 and the named three kept');
 assert.deepEqual(sanctionResultLogins(APPROVERS,['Majri OC']),['mohitchadda','manishchadda','rohitkarade','site.hr','office.hr','rhr.wcl'],'Site HR stays by default');
});

test('a site is listed done if and only if it committed: the progress write after its COMMIT failing does not lose it',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 const calcNo=await f.save();
 f.setLive(MAJRI,'2602',{otDays:2});
 let failed=false;
 // The heartbeat after the site (the one that carries the result) fails once: the job stops there.
 const view=await f.runAll({between:async()=>{f.state.onQuery=async(sql,params)=>{if(!failed&&sql.includes('result=COALESCE($5::jsonb,result)')&&params[4]!=null){failed=true;throw new Error('The database connection dropped.');}};}});
 assert.ok(failed);
 assert.equal(view.status,'stopped');
 assert.match(view.result.note,/connection dropped/);
 const site=view.result.sites.find(s=>s.site==='Majri OC'),now=await f.live(MAJRI,'FIX');
 assert.equal(site.outcome,'done');
 assert.notEqual(now.calc_no,calcNo);
 assert.equal(site.schemes.find(s=>s.scheme==='FIX').newCalcNo,now.calc_no,'the committed site keeps its new calc number in the result');
 assert.equal(site.lockedAt,await f.lockOf(MAJRI));
});

test('an OTP past its 10 minutes ends only that OTP: a new one on the same fresh preview starts the run',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 await f.save();
 f.setLive(MAJRI,'2602',{otDays:2});
 const id=await f.preview();
 f.tick(1);
 await f.rerun.requestOtp({id,reason:REASON,user:who.office});
 const first=f.otpOf();
 f.tick(11);
 await refused(f.rerun.verifyOtp({id,otp:first,user:who.mohit}),400,/expired\. Ask for a new OTP\.$/);
 assert.equal((await f.rerun.status({id,user:who.office})).status,'sent','the preview stands');
 await f.rerun.requestOtp({id,reason:REASON,user:who.office});
 assert.equal(f.otps.length,2);
 await refused(f.rerun.verifyOtp({id,otp:first,user:who.mohit}),400);
 const started=await f.rerun.verifyOtp({id,otp:f.otpOf(),user:who.mohit});
 await started.done;
 assert.equal((await f.rerun.status({id,user:who.office})).status,'done');
 // Past the preview's 30 minutes an expired OTP says to preview again.
 f.setLive(MAJRI,'2602',{otDays:3});
 const old=await f.preview();
 f.tick(1);
 await f.rerun.requestOtp({id:old,reason:REASON,user:who.office});
 f.tick(31);
 await refused(f.rerun.verifyOtp({id:old,otp:f.otpOf(),user:who.mohit}),400,/after previewing again/);
 await refused(f.rerun.requestOtp({id:old,reason:REASON,user:who.office}),409,/Preview again/);
});

test('a failure after an approved sheet was taken back and its new sheet written rolls the whole site back; the next site runs',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 const calcNo=await f.save('FIX','Majri OC');await f.save('FIX','Sasti OC');
 const at={site:'Majri OC',month:MONTH,scheme:'FIX',calcNo};
 f.tick();await f.approval.pass({...at,user:who.rhr});
 f.tick();await f.approval.approve({...at,user:who.d1});
 f.setLive(MAJRI,'2602',{otDays:2});f.setLive(SASTI,'5501',{otDays:1});
 f.state.failAfterWrite=MAJRI;f.state.kicks.length=0;
 const one=async(sql,params=[])=>(await f.db.query(sql,params)).rows;
 const snapshot=async()=>({
  runs:(await f.runs(MAJRI)).map(r=>[r.calc_no,r.status,r.replaced_at]),lock:await f.lockOf(MAJRI),
  bank:await one('SELECT calc_no,cancelled FROM stub_bank ORDER BY calc_no'),
  withdraw:await one("SELECT calc_no FROM stub_loans WHERE action='withdraw'"),
  saved:await one("SELECT calc_no FROM stub_notices WHERE kind='saved' AND site_key='majri ob' ORDER BY calc_no"),
  trail:await one("SELECT action FROM mis_salary_trail WHERE site_key='majri ob' ORDER BY id")});
 const before=await snapshot();
 assert.deepEqual(before.bank,[{calc_no:calcNo,cancelled:false}],'the approved sheet has its bank lines');
 const view=await f.runAll({sites:['Majri OC','Sasti OC']});
 const bySite=Object.fromEntries(view.result.sites.map(s=>[s.site,s]));
 assert.equal(bySite['Majri OC'].outcome,'failed');
 assert.match(bySite['Majri OC'].reason,/disk filled up/);
 assert.equal(bySite['Sasti OC'].outcome,'done');
 assert.deepEqual(await snapshot(),before,'old sheet live and approved, bank lines standing, no withdraw, no saved notice, no trail, the same lock');
 const old=await f.live(MAJRI,'FIX');
 assert.deepEqual([old.calc_no,old.status],[calcNo,'approved']);
 assert.deepEqual(f.state.kicks,[],'HR Pulse is not told of a withdraw that was rolled back');
 assert.ok((await f.runs(SASTI)).some(r=>r.replaced_at));
 assert.deepEqual(await one("SELECT site_key FROM stub_notices WHERE kind='saved' AND details->>'rerun'='true'"),[{site_key:SASTI}],'Sasti\'s new sheet only');
});

test('a roster locked again or unlocked between the preview and the OTP: that site is skipped, the others run',async t=>{
 for(const change of ['relocked','unlocked']){
  const f=await fixture();t.after(()=>f.db.close());
  const majri=await f.save('FIX','Majri OC');await f.save('FIX','Sasti OC');
  f.setLive(MAJRI,'2602',{otDays:2});f.setLive(SASTI,'5501',{otDays:1});
  const view=await f.runAll({sites:['Majri OC','Sasti OC'],between:async()=>{
   await f.db.query('UPDATE stub_roster SET locked_at=$2 WHERE site_key=$1',[MAJRI,change==='relocked'?'2026-12-02T05:30:00.000Z':null]);}});
  const bySite=Object.fromEntries(view.result.sites.map(s=>[s.site,s]));
  assert.deepEqual([bySite['Majri OC'].outcome,bySite['Majri OC'].reason],['skipped','Changed since the preview. Preview again.'],change);
  assert.equal(bySite['Sasti OC'].outcome,'done',change);
  assert.equal((await f.live(MAJRI,'FIX')).calc_no,majri,change);
  assert.equal((await f.runs(MAJRI)).filter(r=>r.replaced_at).length,0,change);
  assert.deepEqual(f.state.relocks.map(r=>r.site),['Sasti OC'],change);
 }
});

test('a person with no salary master line at the preview: the preview and the run give the same lines, so the site is re-run',async t=>{
 const f=await fixture({driver:true});t.after(()=>f.db.close());
 const calcNo=await f.save();
 assert.equal((await f.live(MAJRI,'FIX')).lines.some(l=>l.number==='3302'),false);
 await f.salary.rulesSave({rules:[{designation:'Driver',scheme:'FIX',fixedSalary:20000}],user:user('mis.admin','MIS Admin',true)});
 f.setLive(MAJRI,'3302',{payableDays:10});
 const masterOf=async()=>(await f.db.query("SELECT COUNT(*)::int AS n FROM mis_salary_master WHERE employee_number='3302'")).rows[0].n;
 let atPreview=null;
 const view=await f.runAll({between:async id=>{
  atPreview=await masterOf();
  const site=(await f.rerun.status({id,user:who.office})).preview.sites[0];
  assert.equal(site.action,'rerun');
  assert.ok(site.schemes.find(s=>s.scheme==='FIX').changes.some(c=>c.number==='3302'),'the preview counts the line a run would build');
 }});
 assert.equal(atPreview,0,'the preview wrote no master line');
 const site=view.result.sites[0];
 assert.equal(site.outcome,'done',site.reason);
 const now=await f.live(MAJRI,'FIX');
 assert.notEqual(now.calc_no,calcNo);
 assert.ok(now.lines.some(l=>l.number==='3302'));
 assert.equal(await masterOf(),1,'the run built the line');
});

// ---- Final fix wave (6 Dec 2026) ----
// C2: nobody is left on no live sheet, and a held salary never loses its person to another scheme.
test('C2: a person who moved to a scheme with no saved sheet stops the site and is named; nothing is written',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 const fix=await f.save('FIX');
 await f.salary.masterSave({site:'Majri OC',lines:[{employeeId:'CMPL8812',scheme:'HPC',skill:'C',fixedSalary:0,ptState:'Maharashtra',...bank}],user:who.office});
 f.setLive(MAJRI,'2602',{otDays:2});
 const before=await f.counts(),lock=await f.lockOf(MAJRI);
 const id=await f.preview();
 const site=(await f.rerun.status({id,user:who.office})).preview.sites[0];
 assert.equal(site.action,'skip');
 assert.equal(site.reason,'Would be left on no sheet: CMPL8812 Ramesh Yadav (now HPC, no sheet saved for that scheme). Save that scheme\'s sheet or correct the scheme in HR Pulse, then preview again.');
 await refused(f.rerun.requestOtp({id,reason:REASON,user:who.office}),409,/no site/i);
 assert.deepEqual([await f.counts(),await f.lockOf(MAJRI),(await f.live(MAJRI,'FIX')).calc_no],[before,lock,fix]);
});
test('C2: a person whose scheme is no longer set stops the site; and one who moves at the run, after the preview, skips it',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 const fix=await f.save('FIX');
 f.setLive(MAJRI,'2602',{otDays:2});
 // The scheme goes after the preview: the run works the site out again and leaves it as it was.
 const lock=await f.lockOf(MAJRI);
 const view=await f.runAll({between:async()=>{await f.db.query("DELETE FROM mis_salary_master WHERE employee_number='8812'");}});
 const done=view.result.sites[0];
 assert.equal(done.outcome,'skipped');
 assert.deepEqual([(await f.live(MAJRI,'FIX')).calc_no,await f.lockOf(MAJRI)],[fix,lock]);
 assert.ok((await f.live(MAJRI,'FIX')).lines.some(l=>l.number==='8812'),'still on the sheet they are paid in');
 const id=await f.preview();
 const site=(await f.rerun.status({id,user:who.office})).preview.sites[0];
 assert.deepEqual([site.action,site.reason],['skip','Would be left on no sheet: CMPL8812 Ramesh Yadav (scheme not set). Save that scheme\'s sheet or correct the scheme in HR Pulse, then preview again.']);
});
test('C2: a held salary that would move scheme stops the site; the hold stays where it is',async t=>{
 const f=await fixture({master:{'8812':{scheme:'HPC',skill:'C',fixedSalary:0}}});t.after(()=>f.db.close());
 const hpc=await f.save('HPC'),fix=await f.save('FIX');
 await f.approval.hold({site:'Majri OC',month:MONTH,scheme:'HPC',calcNo:hpc,number:'8812',remark:'Attendance query',user:who.rhr});
 await f.salary.masterSave({site:'Majri OC',lines:[{employeeId:'CMPL8812',scheme:'FIX',fixedSalary:42270,ptState:'Maharashtra',...bank}],user:who.office});
 const id=await f.preview();
 const site=(await f.rerun.status({id,user:who.office})).preview.sites[0];
 assert.deepEqual([site.action,site.reason],['skip','Held salary: CMPL8812 Ramesh Yadav moves scheme. Release or re-enter the hold after the move.']);
 await refused(f.rerun.requestOtp({id,reason:REASON,user:who.office}),409,/no site/i);
 assert.deepEqual([(await f.live(MAJRI,'HPC')).calc_no,(await f.live(MAJRI,'FIX')).calc_no],[hpc,fix]);
 const holds=(await f.db.query("SELECT scheme,employee_number FROM mis_salary_holds WHERE site_key='majri ob' AND ended_at IS NULL")).rows;
 assert.deepEqual(holds,[{scheme:'HPC',employee_number:'8812'}]);
});

// I1: a row left running or previewing by a server that went away is stopped by the next read, preview or OTP.
const entryOf=(sr,site,siteKey,over={})=>({sr,site,siteKey,action:'rerun',reason:'The site is re-run.',schemes:[],people:1,oldToPay:100,newToPay:110,difference:10,waiting:[],laterMonths:[],exported:'',signature:'x',...over});
const leftRunning=async(f,id,{status='running',done=true}={})=>{
 const at=new Date(f.clock.now).toISOString(),run=status==='running';
 const preview={month:MONTH,monthLabel:'November 2026',sites:[entryOf(1,'Majri OC',MAJRI),entryOf(2,'Sasti OC',SASTI)]};
 const result=run&&done?{sites:[{...entryOf(1,'Majri OC',MAJRI),outcome:'done',changes:[]}]}:null;
 await f.db.query(`INSERT INTO mis_salary_reruns(id,month,sites,status,preview,result,reason,requested_by,requested_name,requested_at,previewed_at,sent_to,otp_by,otp_name,otp_at,used_at,used_by,heartbeat_at)
  VALUES($1,$2,'{Majri OC,Sasti OC}',$3,$4::jsonb,$5::jsonb,$6,'office.hr','Office HR',$7,$7,$8,$9,$10,$11,$11,$12,$7)`,
  [id,MONTH,status,JSON.stringify(preview),result?JSON.stringify(result):null,REASON,at,run?['mohitchadda','manishchadda']:[],run?'office.hr':null,run?'Office HR':null,run?at:null,run?'mohitchadda':null]);
};
test('I1: after a restart the next read stops a run whose heartbeat is 15 minutes old, sends the PDF of what was done and lists the rest Not reached; a new preview starts',async t=>{
 const f=await fixture({sendPdf:async request=>request.logins});t.after(()=>f.db.close());
 assert.equal(RERUN_RECOVER_NOTE,'The server restarted during the re-run. Sites already done are kept; preview again for the rest.');
 const id='44444444-4444-4444-8444-444444444444';
 await leftRunning(f,id);
 assert.equal((await f.rerun.status({id,user:who.mohit})).status,'running','a fresh heartbeat: another instance is at work');
 await refused(f.rerun.startPreview({month:MONTH,user:who.office}),409,/One re-run at a time/);
 f.tick(16);
 const view=await f.rerun.status({id,user:who.mohit});
 assert.deepEqual([view.status,view.result.note],['stopped',RERUN_RECOVER_NOTE]);
 assert.deepEqual(view.result.sites.map(s=>[s.site,s.outcome]),[['Majri OC','done'],['Sasti OC','not-reached']]);
 assert.match(view.result.sites[1].reason,/^Not reached/);
 assert.ok(f.sent.length>0,'the PDF of what was done is sent');
 assert.deepEqual(view.result.pdfSentTo,f.sent.flatMap(s=>s.logins));
 const page=await pdfText(f.sent[0].buffer);
 for(const s of ['Majri OC','Sasti OC','Not reached'])assert.ok(page.includes(s),s);
 const n=f.sent.length;
 assert.equal((await f.rerun.status({id,user:who.mohit})).status,'stopped');
 assert.equal(f.sent.length,n,'stopped once: no second PDF');
 // A run that finished no site, and a preview: stopped, no PDF. Each by a different door: the OTP check, a new preview.
 const none='55555555-5555-4555-8555-555555555555',pre='66666666-6666-4666-8666-666666666666';
 await leftRunning(f,none,{done:false});
 f.tick(16);
 await refused(f.rerun.verifyOtp({id:none,otp:'123456',user:who.mohit}),400);
 const stopped=await f.rerun.status({id:none,user:who.mohit});
 assert.deepEqual([stopped.status,stopped.result.sites.map(s=>s.outcome)],['stopped',['not-reached','not-reached']]);
 await leftRunning(f,pre,{status:'previewing'});
 f.tick(16);
 const next=await f.rerun.startPreview({month:MONTH,sites:['Majri OC'],user:who.office});
 await next.done;
 assert.equal((await f.db.query('SELECT status FROM mis_salary_reruns WHERE id=$1',[pre])).rows[0].status,'stopped');
 assert.equal((await f.rerun.status({id:next.id,user:who.office})).status,'previewed');
 assert.equal(f.sent.length,n,'no PDF for a run that did nothing or for a preview');
});

// I2: a second OTP on the same re-run reaches Telegram, and the OTP the row holds is the one that was sent.
test('I2: every OTP of a re-run is its own outbox line for each of the two people; two requests at once leave one OTP, the one sent',async t=>{
 const f=await fixture({otpDelivery:pool=>{const delivery=createOtpDelivery({pool,telegram:telegramOutboxSender(pool)});return request=>delivery.send(request);}});t.after(()=>f.db.close());
 await f.db.exec("CREATE TABLE mis_telegram_links(login_name TEXT PRIMARY KEY,chat_id TEXT NOT NULL);CREATE TABLE mis_telegram_outbox(id BIGSERIAL PRIMARY KEY,event_key TEXT UNIQUE,chat_id TEXT,message TEXT,parse_mode TEXT,photo JSONB,document BYTEA,document_name TEXT);INSERT INTO mis_telegram_links VALUES('mohitchadda','41'),('manishchadda','42')");
 const outbox=async()=>(await f.db.query('SELECT event_key,chat_id,message FROM mis_telegram_outbox ORDER BY id')).rows.map(r=>({key:r.event_key,chat:r.chat_id,otp:/OTP: (\d{6})/.exec(r.message)[1]}));
 await f.save();
 f.setLive(MAJRI,'2602',{otDays:2});
 const id=await f.preview();
 f.tick(1);
 const first=await f.rerun.requestOtp({id,reason:REASON,user:who.office});
 assert.deepEqual(first.sentTo,['mohitchadda','manishchadda']);
 f.tick(2);
 await f.rerun.requestOtp({id,reason:REASON,user:who.office});
 const lines=await outbox();
 assert.deepEqual(lines.map(l=>l.chat),['41','42','41','42'],'two OTP requests: two lines for each person');
 assert.equal(new Set(lines.map(l=>l.key)).size,4);
 assert.deepEqual([lines[0].otp===lines[1].otp,lines[2].otp===lines[3].otp],[true,true]);
 if(lines[0].otp!==lines[2].otp)await refused(f.rerun.verifyOtp({id,otp:lines[0].otp,user:who.mohit}),400);
 const started=await f.rerun.verifyOtp({id,otp:lines[2].otp,user:who.mohit});
 await started.done;
 assert.equal((await f.rerun.status({id,user:who.office})).status,'done');
 // Two requests at the same moment: one is refused, and the OTP that reached Telegram is the one the row holds.
 f.setLive(MAJRI,'2602',{otDays:3});
 const again=await f.preview();
 f.tick(1);
 const both=await Promise.allSettled([f.rerun.requestOtp({id:again,reason:REASON,user:who.office}),f.rerun.requestOtp({id:again,reason:REASON,user:who.office})]);
 assert.deepEqual(both.map(r=>r.status).sort(),['fulfilled','rejected']);
 assert.ok([409,429].includes(both.find(r=>r.status==='rejected').reason.status));
 const now=(await outbox()).slice(4);
 assert.deepEqual(now.map(l=>l.chat),['41','42']);
 const run=await f.rerun.verifyOtp({id:again,otp:now[0].otp,user:who.manish});
 await run.done;
 assert.equal((await f.rerun.status({id:again,user:who.office})).status,'done');
});

// I5: an error after the site's COMMIT went through never turns a committed site into "failed".
test('I5: a COMMIT that went through and then failed: the site stays listed done with its new sheet',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 const calcNo=await f.save();
 f.setLive(MAJRI,'2602',{otDays:2});
 let armed=false,thrown=false;
 const view=await f.runAll({between:async()=>{f.state.afterQuery=async sql=>{
  if(sql.includes("jsonb_build_object('sites'"))armed=true;
  else if(armed&&!thrown&&sql.trim()==='COMMIT'){thrown=true;throw new Error('The connection dropped at COMMIT.');}};}});
 assert.ok(thrown,'the COMMIT threw after it went through');
 const site=view.result.sites[0],now=await f.live(MAJRI,'FIX');
 assert.deepEqual([view.status,site.outcome],['done','done']);
 assert.notEqual(now.calc_no,calcNo);
 assert.equal(site.schemes.find(s=>s.scheme==='FIX').newCalcNo,now.calc_no);
});

// I7: nobody gets another site's person-wise pay.
test('I7: one result PDF per person with only the sites that login may view; the three named people get every site; a login with no site gets none',async t=>{
 const list=[...APPROVERS,{level:2,scope:'Majri OC',login:'majri.office'},{level:2,scope:'Sasti OC',login:'sasti.office'}];
 const f=await fixture({approversList:list,sendPdf:async request=>request.logins});t.after(()=>f.db.close());
 await f.save('FIX','Majri OC');await f.save('FIX','Sasti OC');
 f.setLive(MAJRI,'2602',{otDays:2});f.setLive(SASTI,'5501',{otDays:1});
 const view=await f.runAll({sites:['Majri OC','Sasti OC']});
 assert.deepEqual(view.result.sites.map(s=>s.outcome),['done','done']);
 assert.ok(f.sent.every(s=>s.logins.length===1),'one PDF per person');
 const by=Object.fromEntries(f.sent.map(s=>[s.logins[0],s]));
 assert.deepEqual(Object.keys(by).sort(),['majri.office','manishchadda','mohitchadda','rhr.wcl','rohitkarade','sasti.office'],'the asker (Office HR) reads the screen');
 const text={};
 for(const login of Object.keys(by))text[login]=await pdfText(by[login].buffer);
 for(const login of ['mohitchadda','manishchadda','rohitkarade','rhr.wcl'])for(const s of ['Anita Wankhede','Kavita Meshram','Majri OC','Sasti OC'])assert.ok(text[login].includes(s),login+' '+s);
 for(const s of ['Anita Wankhede','Majri OC'])assert.ok(text['majri.office'].includes(s)&&!text['sasti.office'].includes(s)&&!by['sasti.office'].caption.includes(s),s);
 for(const s of ['Kavita Meshram','Sasti OC'])assert.ok(text['sasti.office'].includes(s)&&!text['majri.office'].includes(s)&&!by['majri.office'].caption.includes(s),s);
 assert.deepEqual(view.result.pdfSentTo.slice().sort(),Object.keys(by).sort());
 // A login that may view no site of the re-run gets no PDF.
 f.sent.length=0;f.state.blind='sasti.office';
 f.setLive(MAJRI,'2602',{otDays:3});f.setLive(SASTI,'5501',{otDays:2});
 const second=await f.runAll({sites:['Majri OC','Sasti OC']});
 assert.deepEqual(second.result.sites.map(s=>s.outcome),['done','done']);
 assert.ok(!f.sent.some(s=>s.logins.includes('sasti.office')));
 assert.ok(!second.result.pdfSentTo.includes('sasti.office')&&second.result.pdfSentTo.includes('majri.office'));
});

// I9: the result names the later months to re-run next.
test('I9: the result PDF names the later months already locked or saved',async()=>{
 assert.equal(laterMonthsNote(['2026-12']),'Later months already locked or saved: December 2026. Re-run it next.');
 assert.equal(laterMonthsNote(['2026-12','2027-01']),'Later months already locked or saved: December 2026, January 2027. Re-run them next.');
 assert.equal(laterMonthsNote([]),'');
 const site={...entryOf(1,'Majri OC',MAJRI),outcome:'done',changes:[],laterMonths:['2026-12']};
 const buffer=await buildRerunResultPdf({id:'r1',month:MONTH,monthLabel:'November 2026',sites:['Majri OC'],people:1,difference:10,askedBy:'Office HR',askedLogin:'office.hr',askedAt:'2026-12-02T06:00:00Z',reason:REASON,
  sentTo:['mohitchadda','manishchadda'],enteredBy:'mohitchadda',sanctionedAt:'2026-12-02T06:05:00Z',sanctionedBy:'Mohit Chadda / Manish Chadda',siteResults:[site],note:''});
 const page=(await pdfText(buffer)).replace(/\s+/g,' ');
 assert.ok(page.includes('Majri OC: Later months already locked or saved: December 2026. Re-run it next.'),page);
});

// ---- I11: the checks made again inside the site's transaction, what is never written, and where the OTP never is ----
// The site is worked out with no connection held; a change committed after that and before the site's transaction is caught
// by the checks inside it. armed: the first BEGIN after the run worked the site out.
const beforeSiteTransaction=(f,change)=>{
 const from=f.state.rebuilds;let fired=false;
 f.state.onQuery=async sql=>{if(fired||sql.trim()!=='BEGIN'||f.state.rebuilds<=from)return;fired=true;await change();};
 return ()=>fired;
};
const runWith=async(f,arm)=>{
 const id=await f.preview();
 f.tick(1);
 await f.rerun.requestOtp({id,reason:REASON,user:who.office});
 const fired=arm();
 const started=await f.rerun.verifyOtp({id,otp:f.otpOf(),user:who.mohit});
 await started.done;
 f.state.onQuery=null;
 assert.equal(fired(),true,'the change was made after the site was worked out');
 return f.rerun.status({id,user:who.mohit});
};

test('I11: a sheet that changes after the site was worked out is caught inside its transaction: skipped, the lock and the sheet untouched',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 const calcNo=await f.save();
 f.setLive(MAJRI,'2602',{otDays:2});
 const lock=await f.lockOf(MAJRI),before=await f.counts();
 const view=await runWith(f,()=>beforeSiteTransaction(f,()=>f.db.query("UPDATE mis_salary_runs SET status='rhr_passed' WHERE calc_no=$1",[calcNo])));
 assert.deepEqual([view.status,view.result.sites[0].outcome,view.result.sites[0].reason],['done','skipped','Changed since the preview. Preview again.']);
 const sheet=await f.live(MAJRI,'FIX');
 assert.deepEqual([sheet.calc_no,sheet.status,await f.lockOf(MAJRI),f.state.relocks.length],[calcNo,'rhr_passed',lock,0]);
 assert.deepEqual(await f.counts(),before,'no sheet, master line or trail entry was written');
});

test('I11: a bank file that goes to the bank after the site was worked out is caught inside its transaction: skipped, nothing written',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 const calcNo=await f.save();
 f.setLive(MAJRI,'2602',{otDays:2});
 const lock=await f.lockOf(MAJRI),before=await f.counts();
 const view=await runWith(f,()=>beforeSiteTransaction(f,async()=>{f.state.exportedInTx='BF-0007';}));
 assert.deepEqual([view.status,view.result.sites[0].outcome],['done','skipped']);
 assert.equal(view.result.sites[0].reason,'The bank file BF-0007 of this month went to the bank. A month paid is not re-run.');
 assert.deepEqual([(await f.live(MAJRI,'FIX')).calc_no,await f.lockOf(MAJRI),f.state.relocks.length],[calcNo,lock,0]);
 assert.deepEqual(await f.counts(),before);
});

test('I11: the re-run and everything it calls write only salary and Final Attendance Roster tables: no log book, batch, attendance or Employee Master table',()=>{
 const ALLOWED=/^mis_(salary_[a-z_]+|final_roster_[a-z_]+|roster_[a-z_]+|ph_master_requests|public_holidays)$/;
 const FORBIDDEN=/log_book|batch|attendance|employee|a_form|master_records/;
 for(const file of ['server/routes/salary-rerun.mjs','server/routes/final-roster.mjs','server/routes/salary-approval.mjs','server/routes/salary.mjs','server/routes/salary-bank.mjs','shared/salary-rerun.mjs','shared/final-roster.mjs']){
  const tables=[...source(file).matchAll(/\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(?:ONLY\s+)?([a-z]+_[a-z_]+)/g)].map(m=>m[1]);
  for(const table of tables){assert.match(table,ALLOWED,file+' writes '+table);assert.doesNotMatch(table,FORBIDDEN,file+' writes '+table);}
  if(file.startsWith('server/routes/salary'))assert.ok(tables.length>0,file+': the scan found its statements');
 }
 const own=[...source('server/routes/salary-rerun.mjs').matchAll(/\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+([a-z]+_[a-z_]+)/g)].map(m=>m[1]);
 assert.deepEqual([...new Set(own)].sort(),['mis_salary_reruns','mis_salary_runs'],'the job itself writes only its own row and the sheets it replaces');
});

test('I11: the OTP is nowhere but in the message to Mohit / Manish Chadda: not in the re-run row, the answers or the audit details',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 await f.save();
 f.setLive(MAJRI,'2602',{otDays:2});
 const routes={},add=method=>(path,...steps)=>{routes[method+' '+path]=steps;};
 registerSalaryRerun({get:add('GET'),post:add('POST')},{rerun:f.rerun,requireSession:()=>{},isAdministrator:()=>false});
 const call=async(key,session,req)=>{const out={};const res={set(){return res;},status(code){out.status=code;return res;},json(body){out.body=body;return res;}};const request={session,query:{},body:{},...req};await routes[key].at(-1)(request,res,error=>{out.error=error;});assert.equal(out.error,undefined);return {...out,audit:request.audit};};
 const office={login:'office.hr',name:'Office HR'},mohit={login:'mohitchadda',name:'Mohit Chadda'};
 const id=await f.preview();
 f.tick(1);
 const asked=await call('POST /api/salary/rerun/otp',office,{body:{id,reason:REASON}});
 assert.equal(asked.status,201);
 const otp=f.otpOf();
 const seen=[asked.body,asked.audit,(await call('GET /api/salary/rerun',office,{query:{id}})).body,(await f.db.query('SELECT * FROM mis_salary_reruns WHERE id=$1',[id])).rows[0]];
 const wrong=await call('POST /api/salary/rerun/otp/verify',mohit,{body:{id,otp:otp==='000000'?'000001':'000000'}});
 assert.equal(wrong.status,400);
 seen.push(wrong.body);
 const run=await call('POST /api/salary/rerun/otp/verify',mohit,{body:{id,otp}});
 assert.equal(run.status,202);
 seen.push(run.body,run.audit);
 for(let n=0;n<200&&(await f.rerun.status({id,user:who.mohit})).status==='running';n++)await new Promise(resolve=>setTimeout(resolve,10));
 const done=await call('GET /api/salary/rerun',mohit,{query:{id}});
 assert.equal(done.body.status,'done');
 const row=(await f.db.query('SELECT * FROM mis_salary_reruns WHERE id=$1',[id])).rows[0];
 seen.push(done.body,row);
 const whole=new RegExp('(^|[^0-9])'+otp+'([^0-9]|$)');
 for(const item of seen){const text=JSON.stringify(item);assert.doesNotMatch(text,whole);assert.ok(!/OTP: /.test(text));}
 assert.ok(row.otp_hash&&row.otp_hash!==otp&&row.otp_hash.length>=32,'only a hash is kept');
 for(const item of [asked.body,done.body,asked.audit,run.audit])assert.ok(!/otp_?hash/i.test(JSON.stringify(item)),'the hash is not answered or audited either');
});

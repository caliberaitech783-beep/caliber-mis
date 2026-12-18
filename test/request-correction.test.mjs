// Request correction opens the saved card the issue points at, and MIS corrects trips, machine numbers, times, the
// machine-wise summary and the readings of that card (VLB, LMV, ELB, DLB) without an OTP, with everything recorded.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import express from 'express';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {applyCardCorrection,newCardProblems,summaryProblems,registerCardCorrection} from '../server/routes/vlb-card-correction.mjs';
import {requestCorrectionOffered,mentionedBooks,correctionForm,correctionChanges,blankCorrectionTrip,blankCorrectionSummary} from '../shared/request-correction.mjs';
import {blockingScanWarnings} from '../shared/scan-auto-save.mjs';
import {meterContinuityIssues} from '../server/rules/vlb-meter-continuity.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {auditDetailKept} from '../shared/audit-details.mjs';

const source=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const trip=(loadingTime,unloadingTime,equipmentName='EX1',tripCount=1)=>({equipmentName,loadingTime,unloadingTime,tripCount});
const vlb=(extra={})=>({bookDate:'2026-11-30',location:'Sasti OC',cardShift:'II',masterShiftStart:'13:00',shiftHours:8,timeMode:'with',assetId:118,door:'V118',
 openingHmr:100,closingHmr:107,openingKmr:1000,closingKmr:1040,totalWorkingHmr:7,totalRunningKmr:40,
 trips:[trip('14:00','14:20'),trip('14:40','15:00'),trip('15:20','15:40')],scanMachineSummary:[{equipmentName:'EX1',tripCount:3}],
 machineSummary:[{equipmentName:'EX1',tripCount:3}],totalRecords:3,openingTrips:3,endingTrips:3,totalTrips:3,...extra});

const review={reviewActionable:true,bookDate:'2026-12-03',reviewErrors:[],blockingReviewWarnings:[],manualIssues:{},machineIssues:[]};

test('correction follows unresolved card checks independently of the selected view',()=>{
 for(const issue of [{reviewErrors:['Missing opening HMR']},{manualIssues:{employeeId:'Missing driver'}},{machineIssues:['Trip mismatch']},{cardError:true},{bdFallbackMissing:true}]){
  assert.equal(requestCorrectionOffered({...review,...issue}),true);
  assert.equal(requestCorrectionOffered({...review,...issue,reviewActionable:false}),false);
 }
 assert.equal(requestCorrectionOffered(review),false);
 assert.equal(requestCorrectionOffered({...review,blockingReviewWarnings:blockingScanWarnings(['Batch values applied.'])}),false);
});

test('the previous VLB card is available for either meter conflict after advancing',()=>{
 const previous={book_no:'VLB_S/2ND-DEC26/S3/563',data:{bookDate:'2026-12-02',cardShift:'III',closingHmr:23148,closingKmr:314010.2}};
 const messages=meterContinuityIssues({bookDate:review.bookDate,openingHmr:23151,openingKmr:314054.2},{previous});
 assert.equal(messages.length,2);
 assert.deepEqual(mentionedBooks(messages),[previous.book_no]);
 for(const message of messages){
  assert.equal(requestCorrectionOffered({...review,reviewErrors:[message]}),true);
  assert.equal(requestCorrectionOffered({...review,blockingReviewWarnings:blockingScanWarnings([message])}),true);
 }
});

test('the cutoff belongs to the current card, including 2 December; missing dates cannot enter',()=>{
 for(const bookDate of ['2026-12-01','2026-11-30','',undefined])assert.equal(requestCorrectionOffered({...review,bookDate,cardError:true}),false);
 assert.equal(requestCorrectionOffered({...review,bookDate:'2026-12-02',cardError:true}),true);
});

test('Caliber ID and all employee names are rejected by the correction field allow-list',()=>{
 for(const kind of ['vehicle','lmv','equipment','dlb'])for(const field of ['caliberId','employeeId','employeeName','operatorName','secondEmployeeId','secondEmployeeName']){
  assert.throws(()=>applyCardCorrection(vlb(),[{field,value:'changed'}],kind),/cannot be corrected here/);
 }
});

test('the card review header has the button between the heading and "Show only fields needing input"',()=>{
 const scan=source('bulk-card-scanning.jsx');
 assert.match(scan,/'Review all card values'\}<\/h2>\{canRequestCorrection&&<button type="button" className="scan-request-correction-button" disabled=\{busy\} onClick=\{\(\)=>setCorrectionFor\(card\.id\)\}>Request correction<\/button>\}\{card&&<button type="button" onClick=\{\(\)=>setShowAll\(value=>!value\)\}>/);
 assert.match(scan,/const canRequestCorrection=requestCorrectionOffered\(\{reviewActionable,bookDate:draft\?\.bookDate,reviewErrors,blockingReviewWarnings,manualIssues,machineIssues,bdFallbackMissing,/);
 // The panel uses the same eligibility check as the button.
 assert.match(scan,/const correctionOpen=Boolean\(canRequestCorrection&&correctionFor===card\.id\);/);
 assert.match(scan,/\{correctionOpen&&<ScanRequestCorrection key=\{card\.id\}[^\n]*\/>\}\r?\n <div className="scan-draft" hidden=\{correctionOpen\}>/);
 assert.match(scan,/onSaved=\{saved=>\{setCorrectionFor\(''\);[^\n]*void load\(batch\.id\)/,'the checks of the card under review are run again');
 const css=source('bulk-card-scanning.css');
 assert.match(css,/\.scan-review-page \.scan-draft-heading>\.scan-review-heading-row>button\.scan-request-correction-button\{grid-column:3\}/);
 assert.match(css,/\.scan-draft\[hidden\]\{display:none!important\}/);
});

test('the Drill Log Book form offers it only while the opening does not continue from the previous card',()=>{
 const dlb=source('drill-log-book.jsx');
 assert.match(dlb,/\{!initialRecord&&!correcting&&requestCorrectionReviewAllowed\(form\.bookDate\)&&openingGaps\('dlb',form,previousReadings\.previous\)\.length>0&&<p className="dlb-note"><button type="button" className="scan-request-correction-button"/);
 assert.match(dlb,/<ScanRequestCorrection api=\{api\} token=\{session\.token\} kind="dlb"/);
});

test('the panel names the saved card being edited and keeps the card under review unchanged',()=>{
 const panel=source('scan-request-correction.jsx');
 assert.match(panel,/<strong>Editing saved card \{record\.book_no\}<\/strong>/);
 assert.match(panel,/is closed and stays closed\./);
 assert.match(panel,/on the right is not changed here\./);
 // 18 Dec 2026: a card the warning names is not called the "previous" card, and another machine's card says so.
 assert.match(panel,/<h3>\{record\.named\?'Saved card named in the warning':'Previous saved card'\} · \{record\.book_no\}<\/h3>/);
 assert.match(panel,/\{otherMachine&&<p className="scan-warning" role="note">This is /);
 assert.match(panel,/go back to the card review and correct it there/);
 assert.match(panel,/api\('\/api\/log-books\/card-corrections',\{method:'POST'/);
});

test('a warning that names a saved card opens that exact card',()=>{
 assert.deepEqual(mentionedBooks(["This card's trip 1 (04:49 to 05:06) overlaps VLB VLB_S/30TH-NOV26/S3/812 trip 12 (05:04 to 05:19) on 30-11-26, Shift C, by 2 min: the same vehicle cannot be on two jobs at once."]),['VLB_S/30TH-NOV26/S3/812']);
 assert.deepEqual(mentionedBooks(['Opening HMR 105 does not continue from 100 on CAL/ELB/011226/0007 (01-12-26, Shift A).','again CAL/ELB/011226/0007, and VLB_M/08TH-DEC26/S1/009.']),['CAL/ELB/011226/0007','VLB_M/08TH-DEC26/S1/009']);
 assert.deepEqual(mentionedBooks(['Closing HMR 90 is below opening HMR 100.',null]),[]);
});

test('the form names only what was changed: fields, a row taken out, a row added',()=>{
 const record={id:'7',book_type:'vehicle',revision:3,data:vlb()};
 const form=correctionForm(record);
 assert.deepEqual(correctionChanges(record,form),[],'an untouched form changes nothing');
 form.meters.closingHmr='108';
 form.trips[0].equipmentName='EX2';form.trips[1].loadingTime='14:45';form.trips[2].removed=true;
 form.trips.push({...blankCorrectionTrip(),equipmentName:'EX1',loadingTime:'16:00',unloadingTime:'16:20'});
 form.trips.push(blankCorrectionTrip());
 form.summary[0].tripCount='2';form.summary.push({...blankCorrectionSummary(),equipmentName:'EX2',tripCount:'1'});
 assert.deepEqual(correctionChanges(record,form),[
  {field:'closingHmr',value:'108'},
  {field:'trips.0.equipmentName',value:'EX2'},
  {field:'trips.1.loadingTime',value:'14:45'},
  {field:'trips.2',value:null},
  {field:'trips.3',value:{equipmentName:'EX1',loadingTime:'16:00',unloadingTime:'16:20',tripCount:'1'}},
  {field:'scanMachineSummary.0.tripCount',value:'2'},
  {field:'scanMachineSummary.1',value:{equipmentName:'EX2',tripCount:'1'}}]);
 const elb={id:'8',book_type:'equipment',revision:1,data:{openingHmr:10,closingHmr:16}},elbForm=correctionForm(elb);
 assert.deepEqual(Object.keys(elbForm.meters),['openingHmr','closingHmr']);assert.deepEqual(elbForm.trips,[]);
 elbForm.meters.closingHmr='17';assert.deepEqual(correctionChanges(elb,elbForm),[{field:'closingHmr',value:'17'}]);
});

test('trips, machine number and the machine-wise summary are corrected; totals follow',()=>{
 const {next,done,touched}=applyCardCorrection(vlb(),[
  {field:'trips.0.equipmentName',value:'EX2'},
  {field:'trips.1.tripCount',value:'2'},
  {field:'trips.2',value:null},
  {field:'trips.3',value:{equipmentName:'EX1',loadingTime:'16:00',unloadingTime:'16:20',tripCount:1}},
  {field:'scanMachineSummary.0.tripCount',value:3},
  {field:'scanMachineSummary.1',value:{equipmentName:'EX2',tripCount:1}}]);
 assert.deepEqual(next.trips.map(row=>[row.equipmentName,row.loadingTime,row.tripCount]),[['EX2','14:00',1],['EX1','14:40',2],['EX1','16:00',1]]);
 assert.equal(next.totalRecords,3);assert.equal(next.totalTrips,4);assert.equal(next.openingTrips,4);
 assert.deepEqual(next.machineSummary.map(row=>[row.equipmentName,row.tripCount]).sort(),[['EX1',3],['EX2',1]]);
 assert.deepEqual(next.scanMachineSummary,[{equipmentName:'EX1',tripCount:3},{equipmentName:'EX2',tripCount:1}]);
 assert.deepEqual(touched.machines,[0,2],'the machine numbers to read against Equipment Master, by their row after the change');
 assert.deepEqual(done.map(change=>change.field),['trips.0.equipmentName','trips.1.tripCount','trips.2','trips.3','scanMachineSummary.0.tripCount','scanMachineSummary.1']);
 assert.deepEqual(done[0],{field:'trips.0.equipmentName',before:'EX1',after:'EX2'});
 assert.equal(done[2].after,'');assert.match(done[2].before,/EX1 · L 15:20 · UL 15:40/);
 assert.deepEqual(summaryProblems(next,touched),[],'summary and trip entry details agree');
});

test('the machine-wise summary is compared with the trip entry details when either is corrected',()=>{
 const trips=applyCardCorrection(vlb(),[{field:'trips.1.tripCount',value:2}]);
 assert.match(summaryProblems(trips.next,trips.touched).join(' '),/EX1: detail trips 4, scanned summary 3/);
 const summary=applyCardCorrection(vlb(),[{field:'scanMachineSummary.0.tripCount',value:5}]);
 assert.match(summaryProblems(summary.next,summary.touched).join(' '),/detail trips 3, scanned summary 5/);
 const meters=applyCardCorrection(vlb(),[{field:'closingHmr',value:106}]);
 assert.deepEqual(summaryProblems(meters.next,meters.touched),[],'a reading alone asks nothing of the summary');
});

test('what a correction may not do',()=>{
 assert.throws(()=>applyCardCorrection(vlb(),[{field:'employeeId',value:'9'}]),/cannot be corrected here/);
 assert.throws(()=>applyCardCorrection(vlb(),[{field:'door',value:'V1'}]),/cannot be corrected here/);
 assert.throws(()=>applyCardCorrection(vlb(),[{field:'trips.0.tripCount',value:0}]),/whole number/);
 assert.throws(()=>applyCardCorrection(vlb(),[{field:'trips.0.equipmentName',value:''}]),/machine number of trip 1/);
 assert.throws(()=>applyCardCorrection(vlb(),[{field:'trips.5',value:{equipmentName:'EX1',loadingTime:'16:00',tripCount:1}}]),/added after trip 3/);
 assert.throws(()=>applyCardCorrection(vlb(),[{field:'trips.3',value:{equipmentName:'EX1',tripCount:1}}]),/no time at all/);
 assert.throws(()=>applyCardCorrection(vlb(),[{field:'trips.0',value:null},{field:'trips.1',value:null},{field:'trips.2',value:null}]),/no trip at all/);
 assert.throws(()=>applyCardCorrection(vlb(),[{field:'trips.2',value:null},{field:'trips.2.loadingTime',value:'15:25'}]),/not on this card/);
 assert.throws(()=>applyCardCorrection({openingHmr:1,closingHmr:2},[{field:'openingKmr',value:5}],'equipment'),/only the opening and closing readings/);
 assert.throws(()=>applyCardCorrection({openingHmr:1,closingHmr:2},[{field:'trips.0.tripCount',value:5}],'equipment'),/cannot be corrected here/);
 assert.throws(()=>applyCardCorrection({},[{field:'openingHmr',value:5}],'tender'),/cannot be corrected here/);
});

test('an ELB card and a Drill Log Book: the readings, and the hours they give',()=>{
 const elb={shiftHours:8,openingHmr:200,closingHmr:206,totalWorkingHmr:6,idleHours:2,totalRunningKmr:null};
 const fixed=applyCardCorrection(elb,[{field:'closingHmr',value:207}],'equipment').next;
 assert.equal(fixed.totalWorkingHmr,7);assert.equal(fixed.idleHours,1);assert.equal(fixed.totalRunningKmr,null,'an ELB card has no KMR');
 assert.equal('trips' in fixed,false);
 assert.match(newCardProblems(elb,applyCardCorrection(elb,[{field:'closingHmr',value:190}],'equipment').next,'equipment').join(' '),/Closing HMR 190 is below opening HMR 200/);
 const dlb={compressorOpening:50,compressorClosing:54,compressorRunning:4,machineOpening:900,machineClosing:906,machineRunning:6,jobs:[{jobType:'Coal',holes:8,holeLength:6,totalMetrage:48,holesPerHour:2,metersPerHour:12}]};
 const drilled=applyCardCorrection(dlb,[{field:'compressorClosing',value:58}],'dlb').next;
 assert.equal(drilled.compressorRunning,8);assert.equal(drilled.jobs[0].holesPerHour,1);assert.equal(drilled.jobs[0].metersPerHour,6);
 assert.match(newCardProblems(dlb,drilled,'dlb').join(' '),/Machine running HMR must be greater than or equal to compressor running HMR/);
 assert.match(newCardProblems(dlb,applyCardCorrection(dlb,[{field:'machineClosing',value:890}],'dlb').next,'dlb').join(' '),/Machine closing HMR cannot be less than opening HMR/);
 assert.deepEqual(newCardProblems(dlb,applyCardCorrection(dlb,[{field:'machineClosing',value:907}],'dlb').next,'dlb'),[]);
});

async function harness(t,{mis=true,scope=null}={}){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_no TEXT,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,revision INTEGER NOT NULL DEFAULT 1,created_at TIMESTAMPTZ DEFAULT NOW(),updated_at TIMESTAMPTZ DEFAULT NOW(),deleted_at TIMESTAMPTZ);
  CREATE TABLE mis_vlb_batches(id UUID PRIMARY KEY,name TEXT,site TEXT,book_date DATE,shift TEXT,closed_at TIMESTAMPTZ,archived_at TIMESTAMPTZ,deleted_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE mis_vlb_batch_entries(batch_id UUID,logbook_id BIGINT PRIMARY KEY,snapshot JSONB);
  CREATE TABLE mis_elb_batch_entries(batch_id UUID,logbook_id BIGINT PRIMARY KEY,snapshot JSONB);
  CREATE TABLE mis_dlb_batch_entries(batch_id UUID,logbook_id BIGINT PRIMARY KEY,snapshot JSONB);
  CREATE TABLE mis_scan_cards(id UUID PRIMARY KEY,logbook_id BIGINT);
  CREATE TABLE data_revisions(revision_key TEXT PRIMARY KEY,revision BIGINT NOT NULL DEFAULT 1);
  CREATE TABLE mis_vlb_batch_audit(id BIGSERIAL PRIMARY KEY,batch_id UUID,actor TEXT,action TEXT,detail JSONB,created_at TIMESTAMPTZ DEFAULT NOW());`);
 await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Users & employees',$1)",[JSON.stringify({login:'mis.user',roles:mis?['MIS User']:[],assignedRole:mis?'MIS User':''})]);
 for(const door of ['EX1','EX2'])await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Equipment master',$1)",[JSON.stringify({door,equipmentName:door,category:'Equipment',equipmentGroup:'Excavator',site:'Sasti OC',currentLocation:'Sasti OC'})]);
 const batch=randomUUID();await db.query("INSERT INTO mis_vlb_batches(id,name,site,book_date,shift,closed_at) VALUES($1,'Sasti/30-11/S2','Sasti OC','2026-11-30','S2',NOW())",[batch]);
 const add=async(bookNo,type,date,data,asset=118,table=null)=>{
  const id=(await db.query('INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',[bookNo,type,date,data.location||'Sasti OC',asset,JSON.stringify(data)])).rows[0].id;
  if(table)await db.query(`INSERT INTO ${table} VALUES($1,$2,$3)`,[batch,id,JSON.stringify({})]);
  return String(id);
 };
 const query=(q,a)=>!a&&q.includes(';')?db.exec(q):db.query(q,a);const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json());
 const audits=[];
 registerCardCorrection(app,{pool,protect:[(req,res,next)=>{req.session={login:'mis.user'};req.logBookScope=scope||{sites:null};res.on('finish',()=>{if(req.audit)audits.push(req.audit);});next();}]});
 app.use((e,q,s,n)=>s.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
 const base='http://127.0.0.1:'+server.address().port;
 const call=async body=>{const r=await fetch(base+'/api/log-books/card-corrections',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};};
 const cards=async params=>{const r=await fetch(base+'/api/log-books/card-corrections/cards?'+new URLSearchParams(params));return {status:r.status,data:await r.json()};};
 return {db,batch,add,call,cards,audits};
}
const request=(id,changes,extra={})=>({logbookId:id,revision:1,changes,reason:'Read wrongly from the paper card',evidence:'Original paper and its photo',requestKey:randomUUID(),...extra});

test('MIS corrects the machine number and trips of a saved VLB card in a closed batch, without an OTP',async t=>{
 const {db,batch,add,call,audits}=await harness(t);
 const id=await add('VLB_S/30TH-NOV26/S2/008','vehicle','2026-11-30',vlb(),118,'mis_vlb_batch_entries');
 const saved=await call(request(id,[{field:'trips.0.equipmentName',value:'EX 2'},{field:'scanMachineSummary.0.tripCount',value:2},{field:'scanMachineSummary.1',value:{equipmentName:'EX2',tripCount:1}}]));
 assert.equal(saved.status,200,JSON.stringify(saved.data));assert.equal(saved.data.revision,2);
 const data=saved.data.data;
 assert.equal(data.trips[0].equipmentId!==undefined,true,'the machine number was read against Equipment Master');
 assert.deepEqual(data.machineSummary.map(row=>row.tripCount).sort(),[1,2]);
 const entry=data.correctionHistory[0];
 assert.equal(entry.by,'mis.user');assert.equal(entry.reason,'Read wrongly from the paper card');assert.equal(entry.evidence,'Original paper and its photo');assert.ok(entry.at);
 assert.deepEqual(entry.changes[0],{field:'trips.0.equipmentName',before:'EX1',after:'EX 2'});
 // The batch stays closed; its copy of the card and its audit follow.
 assert.ok((await db.query('SELECT closed_at FROM mis_vlb_batches WHERE id=$1',[batch])).rows[0].closed_at);
 assert.equal((await db.query('SELECT snapshot FROM mis_vlb_batch_entries')).rows[0].snapshot.revision,2);
 const audit=(await db.query('SELECT actor,action,detail FROM mis_vlb_batch_audit')).rows;
 assert.equal(audit.length,1);assert.equal(audit[0].action,'card_corrected');assert.equal(audit[0].actor,'mis.user');assert.equal(audit[0].detail.changes.length,3);
 // The Audit Trail line: who is the line's user; the reason, the source and the old and new values are its details.
 assert.equal(audits.length,1);assert.equal(audits[0].module,'Card correction');assert.equal(audits[0].targetReference,'VLB_S/30TH-NOV26/S2/008');
 assert.deepEqual(audits[0].details.changes[0],{field:'trips.0.equipmentName',before:'EX1',after:'EX 2'});
 for(const name of Object.keys(audits[0].details))assert.equal(auditDetailKept('Card correction',name),true,name);
 // Scan cards waiting for review are checked again on their next read.
 assert.equal(Number((await db.query("SELECT revision FROM data_revisions WHERE revision_key='saved-card-corrections'")).rows[0].revision),2);
});

test('a correction is refused when it leaves the summary different, names an unknown machine, or comes from outside MIS',async t=>{
 const {add,call,db}=await harness(t);
 const id=await add('VLB_S/30TH-NOV26/S2/008','vehicle','2026-11-30',vlb(),118,'mis_vlb_batch_entries');
 const different=await call(request(id,[{field:'trips.1.tripCount',value:2}]));
 assert.equal(different.status,400);assert.match(different.data.error,/detail trips 4, scanned summary 3/);
 const unknown=await call(request(id,[{field:'trips.0.equipmentName',value:'EX 77'},{field:'scanMachineSummary.0.tripCount',value:2},{field:'scanMachineSummary.1',value:{equipmentName:'EX 77',tripCount:1}}]));
 assert.equal(unknown.status,400);assert.match(unknown.data.error,/EX 77/);
 assert.equal((await db.query('SELECT revision FROM mis_log_books WHERE id=$1',[id])).rows[0].revision,1,'nothing was saved');
 assert.equal((await call(request(id,[{field:'closingHmr',value:106}],{reason:'short'}))).status,400);
 assert.equal((await call(request(id,[{field:'closingHmr',value:106}],{evidence:''}))).status,400);
 const outsider=await harness(t,{mis:false});
 const other=await outsider.add('VLB_S/30TH-NOV26/S2/008','vehicle','2026-11-30',vlb(),118,'mis_vlb_batch_entries');
 assert.equal((await outsider.call(request(other,[{field:'closingHmr',value:106}]))).status,403);
});

test('ELB, DLB and LMV cards are corrected too, each with its batch audit',async t=>{
 const {db,add,call}=await harness(t);
 const elb=await add('CAL/ELB/301126/0007','equipment','2026-11-30',{bookDate:'2026-11-30',location:'Sasti OC',shiftHours:8,assetId:300,openingHmr:200,closingHmr:206,totalWorkingHmr:6,idleHours:2},300,'mis_elb_batch_entries');
 const dlb=await add('CAL/DLB/301126/0002','dlb','2026-11-30',{bookDate:'2026-11-30',location:'Sasti OC',assetId:400,compressorOpening:50,compressorClosing:54,compressorRunning:4,machineOpening:900,machineClosing:906,machineRunning:6,jobs:[]},400,'mis_dlb_batch_entries');
 const lmv=await add('CAL/LMV/301126/0003','lmv','2026-11-30',{bookDate:'2026-11-30',location:'Sasti OC',cardShift:'II',shiftHours:8,assetId:500,openingHmr:10,closingHmr:12,openingKmr:5000,closingKmr:5040},500);
 const a=await call(request(elb,[{field:'closingHmr',value:207}]));
 assert.equal(a.status,200,JSON.stringify(a.data));assert.equal(a.data.data.totalWorkingHmr,7);
 assert.equal((await db.query('SELECT snapshot FROM mis_elb_batch_entries')).rows[0].snapshot.revision,2);
 const b=await call(request(dlb,[{field:'machineClosing',value:907}]));
 assert.equal(b.status,200,JSON.stringify(b.data));assert.equal(b.data.data.machineRunning,7);
 assert.equal((await db.query('SELECT snapshot FROM mis_dlb_batch_entries')).rows[0].snapshot.revision,2);
 const c=await call(request(lmv,[{field:'closingKmr',value:5045}]));
 assert.equal(c.status,200,JSON.stringify(c.data));assert.equal(c.data.data.totalRunningKmr,45);
 assert.equal((await call(request(elb,[{field:'openingKmr',value:5}],{revision:2}))).status,400,'an ELB card has no KMR');
 const audit=(await db.query("SELECT detail->>'bookNo' AS book FROM mis_vlb_batch_audit WHERE action='card_corrected' ORDER BY id")).rows.map(row=>row.book);
 assert.deepEqual(audit.slice(0,2),['CAL/ELB/301126/0007','CAL/DLB/301126/0002']);
});

test('a day locked by attendance approval stays locked: the correction is refused with 423',async t=>{
 const {db,add,call}=await harness(t);
 const id=await add('VLB_S/30TH-NOV26/S2/008','vehicle','2026-11-30',vlb(),118,'mis_vlb_batch_entries');
 await db.exec(`CREATE FUNCTION locked_day() RETURNS TRIGGER AS $$ BEGIN RAISE EXCEPTION 'Attendance of this day is approved and locked.' USING ERRCODE='CA423'; END;$$ LANGUAGE plpgsql;
  CREATE TRIGGER mis_attendance_lock_guard BEFORE UPDATE ON mis_log_books FOR EACH ROW EXECUTE FUNCTION locked_day();`);
 const refused=await call(request(id,[{field:'closingHmr',value:106}]));
 assert.equal(refused.status,423);
 assert.equal((await db.query('SELECT revision FROM mis_log_books WHERE id=$1',[id])).rows[0].revision,1);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_vlb_batch_audit')).rows[0].n,0);
});

test('the saved cards a review may correct: the card a warning names first, then the machine\'s previous cards',async t=>{
 const {db,add,cards}=await harness(t);
 const earlier=await add('VLB_S/29TH-NOV26/S2/004','vehicle','2026-11-29',vlb({bookDate:'2026-11-29',closingHmr:100,openingHmr:93}),118);
 const previous=await add('VLB_S/30TH-NOV26/S2/008','vehicle','2026-11-30',vlb({scanCardId:'123e4567-e89b-12d3-a456-426614174000'}),118,'mis_vlb_batch_entries');
 const named=await add('VLB_S/30TH-NOV26/S3/812','vehicle','2026-11-30',vlb({cardShift:'III',assetId:119}),119);
 await db.query('INSERT INTO mis_scan_cards VALUES($1,$2)',['123e4567-e89b-12d3-a456-426614174000',previous]);
 const found=await cards({kind:'vehicle',assetId:'118',bookDate:'2026-12-02',shift:'S1',location:'Sasti OC',books:'VLB_S/30TH-NOV26/S3/812'});
 assert.equal(found.status,200,JSON.stringify(found.data));
 assert.deepEqual(found.data.cards.map(card=>card.id),[named,previous,earlier]);
 assert.deepEqual(found.data.cards.map(card=>card.named),[true,false,false]);
 const card=found.data.cards[1];
 assert.equal(card.book_no,'VLB_S/30TH-NOV26/S2/008');assert.equal(card.revision,1);assert.equal(card.data.trips.length,3);
 assert.deepEqual(card.scanPages,[1],'its original scan is shown');assert.deepEqual(card.batch,{name:'Sasti/30-11/S2',closed:true});
 assert.deepEqual(found.data.cards[2].scanPages,[],'a card entered by hand has no scan');
 const none=await cards({kind:'vehicle',assetId:'',bookDate:'',shift:'',location:'',books:''});
 assert.deepEqual(none.data.cards,[]);
 assert.equal((await cards({kind:'tender',assetId:'118',bookDate:'2026-12-01'})).status,400);
});

test('the correction addresses are on the MIS allow-list for the log book and scan menus',()=>{
 const session=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages,misMobileAccess:[]}});
 const req=(method,path)=>({method,path});
 for(const pages of [['Vehicle Log Book'],['Trip Card Bulk Scan'],['Equipment Log Book'],['Job Card Bulk Scan']]){
  const s=session(pages);
  assert.equal(misRequestAllowed(s,req('POST','/api/log-books/card-corrections')),true,pages[0]);
  assert.equal(misRequestAllowed(s,req('GET','/api/log-books/card-corrections/cards')),true,pages[0]);
  assert.equal(misRequestAllowed(s,req('POST','/api/log-books/card-corrections/cards')),false,pages[0]);
 }
 assert.equal(misRequestAllowed(session(['Reports']),req('POST','/api/log-books/card-corrections')),false);
});

test('a 2 December review can edit 1 December and November; earlier current cards cannot enter',async t=>{
 const {db,add,cards,call}=await harness(t);
 const id=await add('CAL/ELB/011226/0001','equipment','2026-12-01',{bookDate:'2026-12-01',location:'Sasti OC',assetId:300,shiftHours:8,openingHmr:100,closingHmr:106,caliberId:'CMPL1',employeeName:'Original operator'},300);
 const before=await cards({kind:'equipment',assetId:'300',bookDate:'2026-12-01'});
 assert.deepEqual(before.data.cards,[]);
 const found=await cards({kind:'equipment',assetId:'300',bookDate:'2026-12-02'});
 assert.equal(found.data.cards[0].id,id);
 const refused=await call(request(id,[{field:'closingHmr',value:107}],{source:'request-correction',reviewDate:'2026-12-01'}));
 assert.equal(refused.status,400);
 const saved=await call(request(id,[{field:'closingHmr',value:107}],{source:'request-correction',reviewDate:'2026-12-02'}));
 assert.equal(saved.status,200,JSON.stringify(saved.data));
 assert.equal(saved.data.data.caliberId,'CMPL1');assert.equal(saved.data.data.employeeName,'Original operator');
 const old=await add('CAL/ELB/301126/0001','equipment','2026-11-30',{bookDate:'2026-11-30',location:'Sasti OC',assetId:300,shiftHours:8,openingHmr:90,closingHmr:96},300);
 const oldSaved=await call(request(old,[{field:'closingHmr',value:97}],{source:'request-correction',reviewDate:'2026-12-02'}));
 assert.equal(oldSaved.status,200,JSON.stringify(oldSaved.data));
 assert.equal((await db.query('SELECT revision FROM mis_log_books WHERE id=$1',[id])).rows[0].revision,2);
});

test('Request correction accepts the 1 Dec Shift C baseline but protects the 2 Dec handover',async t=>{
 const {add,call}=await harness(t);
 const options={source:'request-correction',reviewDate:'2026-12-02'};
 const insert=(name,bookDate,cardShift,openingHmr,closingHmr,openingKmr,closingKmr)=>add(name,'vehicle',bookDate,
  vlb({bookDate,cardShift,openingHmr,closingHmr,openingKmr,closingKmr}),118,'mis_vlb_batch_entries');
 await insert('SASTI/1/B','2026-12-01','II',27630,27636,358400,358440);
 const baseline=await insert('SASTI/1/C','2026-12-01','III',27640,27642,358455,358481);
 const current=await insert('SASTI/2/A','2026-12-02','I',27643,27646,358482,358520);
 const changes=[{field:'openingHmr',value:27641},{field:'closingHmr',value:27643},{field:'openingKmr',value:358456},{field:'closingKmr',value:358482}];
 const saved=await call(request(baseline,changes,options));
 assert.equal(saved.status,200,JSON.stringify(saved.data));
 assert.equal(saved.data.revision,2);
 const wrongClose=await call(request(baseline,[{field:'closingHmr',value:27644}],{...options,revision:2}));
 assert.match(wrongClose.data.error,/Closing HMR .* does not meet opening HMR/);
 const wrongOpen=await call(request(current,[{field:'openingHmr',value:27644}],options));
 assert.match(wrongOpen.data.error,/Opening HMR .* does not continue from closing HMR/);
});

test('save both HMR corrections from scan review without changing KMR',async t=>{
 const {db,add,call}=await harness(t);
 const scanCardId=randomUUID();
 await db.query('ALTER TABLE mis_scan_cards ADD COLUMN draft JSONB');
 await db.query('INSERT INTO mis_scan_cards(id,draft) VALUES($1,$2)',[scanCardId,JSON.stringify({bookDate:'2026-12-11',location:'Sasti OC'})]);
 const id=await add('VLB_S/10TH-DEC26/S2/587','vehicle','2026-12-10',vlb({bookDate:'2026-12-10',openingHmr:18494,closingHmr:18497,totalWorkingHmr:3,openingKmr:222997,closingKmr:223039,totalRunningKmr:42}),118,'mis_vlb_batch_entries');
 const result=await call(request(id,[{field:'openingHmr',value:26159},{field:'closingHmr',value:26162}],{source:'request-correction',scanCardId}));
 assert.equal(result.status,200,JSON.stringify(result.data));
 const {openingHmr,closingHmr,openingKmr,closingKmr}=(await db.query('SELECT data FROM mis_log_books WHERE id=$1',[id])).rows[0].data;
 assert.deepEqual([openingHmr,closingHmr,openingKmr,closingKmr].map(Number),[26159,26162,222997,223039]);
});

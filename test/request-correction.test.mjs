// Request correction from the card status screen (development request, 8 Dec 2026): the button is offered only from
// the issue boxes, it opens the saved card the issue points at, and MIS corrects trips, machine numbers, times, the
// machine-wise summary and the readings of that card (VLB, LMV, ELB, DLB) without an OTP, with everything recorded.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import express from 'express';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {applyCardCorrection,newCardProblems,summaryProblems,registerCardCorrection} from '../server/routes/vlb-card-correction.mjs';
import {REQUEST_CORRECTION_GROUPS,requestCorrectionOffered,mentionedBooks,correctionForm,correctionChanges,blankCorrectionTrip,blankCorrectionSummary} from '../shared/request-correction.mjs';
import {CARD_GROUPS} from '../shared/scan-card-groups.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {auditDetailKept} from '../shared/audit-details.mjs';

const source=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const trip=(loadingTime,unloadingTime,equipmentName='EX1',tripCount=1)=>({equipmentName,loadingTime,unloadingTime,tripCount});
const vlb=(extra={})=>({bookDate:'2026-11-30',location:'Sasti OC',cardShift:'II',masterShiftStart:'13:00',shiftHours:8,timeMode:'with',assetId:118,door:'V118',
 openingHmr:100,closingHmr:107,openingKmr:1000,closingKmr:1040,totalWorkingHmr:7,totalRunningKmr:40,
 trips:[trip('14:00','14:20'),trip('14:40','15:00'),trip('15:20','15:40')],scanMachineSummary:[{equipmentName:'EX1',tripCount:3}],
 machineSummary:[{equipmentName:'EX1',tripCount:3}],totalRecords:3,openingTrips:3,endingTrips:3,totalTrips:3,...extra});

test('the button is offered from the eight issue boxes only, never from All cards or All okay',()=>{
 const card={id:'c1',status:'review'};
 assert.deepEqual([...REQUEST_CORRECTION_GROUPS],['brown','red','error','wrong-door','wrong-caliber','wrong-hmr','wrong-kmr','mws-ted']);
 // Every box of Card status except All okay.
 assert.deepEqual(CARD_GROUPS.map(group=>group.id).filter(id=>id!=='orange').sort(),[...REQUEST_CORRECTION_GROUPS].sort());
 for(const group of REQUEST_CORRECTION_GROUPS)assert.equal(requestCorrectionOffered(group,card),true,group);
 // The same card opened from All cards or All okay does not show it, whatever its issues.
 for(const group of ['all','orange','duplicate',''])assert.equal(requestCorrectionOffered(group,card),false,group);
 // The review that opens by itself after the cards are read holds only cards that need action: the button is there too.
 assert.equal(requestCorrectionOffered('actionable',card),true);
 assert.match(source('bulk-card-scanning.jsx'),/navigateReview\(true,'actionable'\);/);
 assert.equal(requestCorrectionOffered('wrong-hmr',null),false);
 assert.equal(requestCorrectionOffered('wrong-hmr',{status:'posted'}),false,'a saved card is not under review');
 // Option B: only on a card under review dated 2 December 2026 or later; a card whose date is not read yet still shows it.
 assert.equal(requestCorrectionOffered('wrong-hmr',{status:'review',draft:{bookDate:'2026-12-02'}}),true);
 assert.equal(requestCorrectionOffered('wrong-hmr',{status:'review',draft:{bookDate:'2026-12-01'}}),false);
 assert.equal(requestCorrectionOffered('actionable',{status:'review',draft:{bookDate:'2026-11-30'}}),false);
 assert.equal(requestCorrectionOffered('wrong-hmr',{status:'review',draft:{bookDate:''}}),true);
});

test('the card review header has the button between the heading and "Show only fields needing input"',()=>{
 const scan=source('bulk-card-scanning.jsx');
 assert.match(scan,/'Review all card values'\}<\/h2>\{requestCorrectionOffered\(groupFilter,card\)&&<button type="button" className="scan-request-correction-button" disabled=\{busy\} onClick=\{\(\)=>setCorrectionFor\(card\.id\)\}>Request correction<\/button>\}\{card&&<button type="button" onClick=\{\(\)=>setShowAll\(value=>!value\)\}>/);
 // The box that was clicked decides (groupFilter), and the saved card takes the left half while the scan stays on the right.
 assert.match(scan,/const correctionOpen=Boolean\(card&&correctionFor===card\.id&&requestCorrectionOffered\(groupFilter,card\)\);/);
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
 assert.match(panel,/<h3>Previous saved card · \{record\.book_no\}<\/h3>/);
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
 const earlier=await add('VLB_S/30TH-NOV26/S2/004','vehicle','2026-11-30',vlb({closingHmr:100,openingHmr:93}),118);
 const previous=await add('VLB_S/01ST-DEC26/S2/008','vehicle','2026-12-01',vlb({bookDate:'2026-12-01',scanCardId:'123e4567-e89b-12d3-a456-426614174000'}),118,'mis_vlb_batch_entries');
 const named=await add('VLB_S/01ST-DEC26/S3/812','vehicle','2026-12-01',vlb({bookDate:'2026-12-01',cardShift:'III',assetId:119}),119);
 await db.query('INSERT INTO mis_scan_cards VALUES($1,$2)',['123e4567-e89b-12d3-a456-426614174000',previous]);
 const found=await cards({kind:'vehicle',assetId:'118',bookDate:'2026-12-02',shift:'S1',location:'Sasti OC',books:'VLB_S/01ST-DEC26/S3/812,VLB_S/30TH-NOV26/S2/004'});
 assert.equal(found.status,200,JSON.stringify(found.data));
 assert.deepEqual(found.data.cards.map(card=>card.id),[named,previous],'the 30 November card is never offered, named or not');assert.ok(earlier);
 assert.deepEqual(found.data.cards.map(card=>card.named),[true,false]);
 const card=found.data.cards[1];
 assert.equal(card.book_no,'VLB_S/01ST-DEC26/S2/008');assert.equal(card.revision,1);assert.equal(card.data.trips.length,3);
 assert.deepEqual(card.scanPages,[1],'its original scan is shown');assert.equal(card.batch?.closed,true);
 assert.deepEqual((await cards({kind:'vehicle',assetId:'118',bookDate:'2026-12-01',shift:'S3',location:'Sasti OC',books:'VLB_S/01ST-DEC26/S2/008'})).data.cards,[],'nothing is offered for a card under review dated 1 December');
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

test('the readings show the total working hours and the total KM, and Save asks no remark',async()=>{
 const {correctionTotal,CORRECTION_TOTAL_LABELS,REQUEST_CORRECTION_REASON,requestCorrectionSource}=await import('../shared/request-correction.mjs');
 assert.equal(correctionTotal('17893','17900'),'7');
 assert.equal(correctionTotal('288543.8','288630.2'),'86.4');
 assert.equal(correctionTotal('','17900'),'');
 assert.equal(correctionTotal('abc','5'),'');
 assert.equal(correctionTotal('10','8'),'-2');
 assert.equal(CORRECTION_TOTAL_LABELS.closingHmr,'Total working hours');
 assert.equal(CORRECTION_TOTAL_LABELS.closingKmr,'Total KM');
 assert.ok(REQUEST_CORRECTION_REASON.length>=10);
 assert.ok(requestCorrectionSource(true).length>=5&&requestCorrectionSource(false).length>=5);
 const panel=source('scan-request-correction.jsx');
 assert.doesNotMatch(panel,/Why is it corrected|Source checked|<textarea/);
 assert.match(panel,/className="scan-correction-save" disabled=\{busy\} onClick=\{save\}/);
 assert.match(panel,/reason:REQUEST_CORRECTION_REASON,evidence:requestCorrectionSource\(scan\.pages\.length>0\)/);
});

// User, 8 Dec 2026: "Dont ask OTP for Only correction Only".
test('a correction from the Request correction panel saves on a day frozen by attendance approval, without the OTP',async t=>{
 const {ATTENDANCE_LOCK_GUARD}=await import('../server/routes/attendance-approval.mjs');
 const {db,add,call}=await harness(t);
 const id=await add('VLB_S/01ST-DEC26/S2/009','vehicle','2026-12-01',vlb({bookDate:'2026-12-01'}),118,'mis_vlb_batch_entries');
 await db.exec('CREATE TABLE IF NOT EXISTS mis_attendance_locked_sites(site TEXT NOT NULL,book_date DATE NOT NULL,locked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(site,book_date))');
 await db.exec(ATTENDANCE_LOCK_GUARD);
 await db.query("INSERT INTO mis_attendance_locked_sites(site,book_date) SELECT lower(btrim(site)),book_date FROM mis_log_books WHERE id=$1",[id]);
 // The Correct buttons of VLB Manual and OT review do not say they are the panel: refused, as before.
 const refused=await call(request(id,[{field:'closingHmr',value:106}]));
 assert.equal(refused.status,423,JSON.stringify(refused.data));assert.match(refused.data.error,/frozen by attendance approval/);
 const saved=await call({...request(id,[{field:'closingHmr',value:106}]),source:'request-correction'});
 assert.equal(saved.status,200,JSON.stringify(saved.data));assert.equal(Number(saved.data.data.closingHmr),106);
 assert.equal(saved.data.data.correctionHistory.at(-1).approvedDay,true);
 // Option B: a November card is never edited from the panel; the older Correct buttons are not touched by this.
 const november=await add('VLB_S/30TH-NOV26/S2/010','vehicle','2026-11-30',vlb(),118);
 const old=await call({...request(november,[{field:'closingHmr',value:106}]),source:'request-correction'});
 assert.equal(old.status,400,JSON.stringify(old.data));assert.match(old.data.error,/dated before 1 December 2026/);
 // Outside that transaction the day is still frozen, and the panel's transaction cannot move a card to another day.
 await assert.rejects(db.query("UPDATE mis_log_books SET data=data||'{\"x\":1}'::jsonb WHERE id=$1",[id]),/frozen by attendance approval/);
 await assert.rejects(db.transaction(async tx=>{await tx.query("SELECT set_config('mis.card_correction','1',true)");await tx.query("UPDATE mis_log_books SET book_date='2026-12-05' WHERE id=$1",[id]);}),/frozen by attendance approval/);
});

// The whole route the user described on 9 Dec 2026: a 2 December card under review, the 1 December saved card beside it,
// its closing reading corrected and saved without an OTP on an approved day, and the 2 December card then joins it.
test('2 December card under review: the 1 December card is corrected and saved, and the 2 December card then continues from it',async t=>{
 const {ATTENDANCE_LOCK_GUARD}=await import('../server/routes/attendance-approval.mjs');
 const {assertMeterContinuity}=await import('../server/rules/vlb-meter-continuity.mjs');
 const {db,add,call,cards}=await harness(t);
 await add('VLB_S/30TH-NOV26/S3/001','vehicle','2026-11-30',vlb({cardShift:'III',openingHmr:90,closingHmr:100,openingKmr:900,closingKmr:1000}),118);
 const first=await add('VLB_S/01ST-DEC26/S3/002','vehicle','2026-12-01',vlb({bookDate:'2026-12-01',cardShift:'III',openingHmr:100,closingHmr:107,openingKmr:1000,closingKmr:1040}),118,'mis_vlb_batch_entries');
 // 1 December is already approved by Site HR.
 await db.exec('CREATE TABLE IF NOT EXISTS mis_attendance_locked_sites(site TEXT NOT NULL,book_date DATE NOT NULL,locked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(site,book_date))');
 await db.exec(ATTENDANCE_LOCK_GUARD);
 await db.query('INSERT INTO mis_attendance_locked_sites(site,book_date) SELECT lower(btrim(site)),book_date FROM mis_log_books WHERE id=$1',[first]);
 const second=vlb({bookDate:'2026-12-02',cardShift:'I',openingHmr:108,closingHmr:115,openingKmr:1041,closingKmr:1080});
 const judge=()=>db.transaction(tx=>assertMeterContinuity(tx,second));
 await assert.rejects(judge(),/Opening HMR 108 does not continue from closing HMR 107 on VLB_S\/01ST-DEC26\/S3\/002/);
 // Request correction on the 2 December card offers the 1 December card, and not the 30 November one.
 const offered=await cards({kind:'vehicle',assetId:'118',bookDate:'2026-12-02',shift:'S1',location:'Sasti OC',books:''});
 assert.deepEqual(offered.data.cards.map(card=>card.book_no),['VLB_S/01ST-DEC26/S3/002']);
 // Closing HMR and KMR corrected from the paper and saved: no OTP, the approved day does not stop it.
 const saved=await call({...request(first,[{field:'closingHmr',value:108},{field:'closingKmr',value:1041}]),source:'request-correction'});
 assert.equal(saved.status,200,JSON.stringify(saved.data));
 assert.equal(Number(saved.data.data.closingHmr),108);assert.equal(Number(saved.data.data.closingKmr),1041);
 assert.equal(Number(saved.data.data.totalWorkingHmr),8);assert.equal(Number(saved.data.data.totalRunningKmr),41);
 assert.deepEqual(await judge(),[],'the 2 December card now continues from the 1 December closing');
});

// User, 9 Dec 2026: "Don't save Card Without click on save button after correction".
test('after a Request correction the card under review is held from the automatic save until Save is pressed',async t=>{
 const {awaitsSaveConfirmation}=await import('../shared/scan-auto-save.mjs');
 const {db,add,call}=await harness(t);
 await db.exec("ALTER TABLE mis_scan_cards ADD COLUMN raw_fields JSONB, ADD COLUMN status TEXT NOT NULL DEFAULT 'review'");
 const review='223e4567-e89b-12d3-a456-426614174111',saved='323e4567-e89b-12d3-a456-426614174222';
 const first=await add('VLB_S/01ST-DEC26/S3/020','vehicle','2026-12-01',vlb({bookDate:'2026-12-01',cardShift:'III'}),118,'mis_vlb_batch_entries');
 await db.query('INSERT INTO mis_scan_cards(id,logbook_id,raw_fields) VALUES($1,NULL,$2),($3,$4,NULL)',[review,JSON.stringify({extractionDraft:{a:1}}),saved,first]);
 const done=await call({...request(first,[{field:'closingHmr',value:108}]),source:'request-correction',scanCardId:review});
 assert.equal(done.status,200,JSON.stringify(done.data));
 const held=(await db.query('SELECT raw_fields,status FROM mis_scan_cards WHERE id=$1',[review])).rows[0];
 assert.equal(held.raw_fields.correctionPending.requestCorrection,'VLB_S/01ST-DEC26/S3/020');assert.deepEqual(held.raw_fields.extractionDraft,{a:1},'the rest of the card is kept');
 assert.equal(awaitsSaveConfirmation(held),true,'the automatic save passes over it');
 assert.equal((await db.query('SELECT raw_fields FROM mis_scan_cards WHERE id=$1',[saved])).rows[0].raw_fields,null,'a scan card already saved is not touched');
 const panel=source('scan-request-correction.jsx');assert.ok(panel.includes("...(scanCardId?{scanCardId}:{})"));
 assert.ok(source('bulk-card-scanning.jsx').includes('scanCardId={card.id}'));
});

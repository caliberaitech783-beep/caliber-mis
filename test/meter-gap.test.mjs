import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import express from 'express';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA,registerLogBooks} from '../server/routes/log-book.mjs';
import {fixedDrillJobs} from '../shared/drill-log-book.mjs';
import {GAP_LIMIT,GAP_BOOKS_FROM,OTHER_REASON,DEFAULT_GAP_REASONS,openingGaps,cleanGapReasons,gapReasonIssue,gapRecord,cleanReasonList,gapSummary,savedGapReasons,shownGap} from '../shared/meter-gap.mjs';
import {meterContinuityIssues} from '../server/rules/vlb-meter-continuity.mjs';
import {buildMeterContinuityReport} from '../shared/meter-continuity-report.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
process.env.BATCH_COVERAGE_STOP_FROM='off';
process.env.VLB_BATCH_ORDER_FROM='off';
process.env.VLB_MULTI_DAY_BATCHES_UNTIL='off';

// Owner, 7 Dec 2026, "MIS Discussion Points & Solutions", Sl. No. 12: the difference from the previous card in a
// column of its own, with a reason from a list, and the user moves ahead. His answers: forward and backward; a limit
// (10 hours, 50 km) with the OTP above it; a starting list an MIS administrator edits; all four books.
test('the difference is the opening less the previous closing, forward or backward, per meter of the book',()=>{
 assert.deepEqual(GAP_LIMIT,{hours:10,km:50});assert.equal(GAP_BOOKS_FROM,'2026-12-02');
 const previous={openingHmr:{value:100,bookNo:'CAL/VLB/1'},openingKmr:{value:5000,bookNo:'CAL/VLB/1'}};
 // The owner's case: closed at 100, engine kept running in the garage, the next card opens at 102.
 const garage=openingGaps('vehicle',{openingHmr:102,openingKmr:5002},previous);
 assert.equal(garage.length,1,'KMR within 2 km needs no reason');
 assert.deepEqual(garage[0],{meter:'Hmr',label:'HMR',field:'openingHmr',opening:102,previousClosing:100,previousBook:'CAL/VLB/1',difference:2,unit:'hours',overLimit:false});
 const back=openingGaps('vehicle',{openingHmr:99.5,openingKmr:4990},previous);
 assert.deepEqual(back.map(gap=>[gap.meter,gap.difference,gap.unit,gap.overLimit]),[['Hmr',-0.5,'hours',false],['Kmr',-10,'km',false]]);
 assert.equal(shownGap(2),'+2');assert.equal(shownGap(-0.5),'-0.5');
 // At the limit a reason passes; above it it does not.
 assert.equal(openingGaps('vehicle',{openingHmr:110,openingKmr:5050},previous).every(gap=>!gap.overLimit),true);
 assert.deepEqual(openingGaps('vehicle',{openingHmr:110.001,openingKmr:5050.5},previous).map(gap=>gap.overLimit),[true,true]);
 // A scan misread (Sl. No. 3: 321367 read as 32136.7) is far above the limit.
 assert.equal(openingGaps('vehicle',{openingKmr:32136.7},{openingKmr:{value:321300,bookNo:'X'}})[0].overLimit,true);
 assert.deepEqual(openingGaps('vehicle',{openingHmr:100,openingKmr:5000},previous),[]);
 assert.deepEqual(openingGaps('vehicle',{openingHmr:'',openingKmr:null},previous),[],'a blank opening is not a difference');
 assert.deepEqual(openingGaps('equipment',{openingHmr:104},{openingHmr:{value:100,bookNo:'E1'}}).map(gap=>[gap.meter,gap.difference]),[['Hmr',4]]);
 assert.deepEqual(openingGaps('dlb',{machineOpening:1215,compressorOpening:1010},{machineOpening:{value:1212,bookNo:'D1'},compressorOpening:{value:1010,bookNo:'D1'}}).map(gap=>[gap.meter,gap.label,gap.difference,gap.unit]),[['Machine','Machine HMR',3,'hours']]);
});

test('a reason from the list passes a difference; "Other" needs a remark; the list is 1 to 15 reasons',()=>{
 const gap=openingGaps('vehicle',{openingHmr:102},{openingHmr:{value:100,bookNo:'CAL/VLB/1'}})[0],list=[...DEFAULT_GAP_REASONS];
 assert.match(gapReasonIssue(gap,undefined,list),/Choose the reason for the HMR difference of \+2 hours from the previous card \(CAL\/VLB\/1\)/);
 assert.match(gapReasonIssue(gap,{reason:'Made up'},list),/not on the list/);
 assert.equal(gapReasonIssue(gap,{reason:list[0]},list),'');
 assert.match(gapReasonIssue(gap,{reason:OTHER_REASON,remark:'ok'},list),/needs a remark of at least 5 letters/);
 assert.equal(gapReasonIssue(gap,{reason:OTHER_REASON,remark:'Towed by dozer'},list),'');
 assert.deepEqual(gapRecord(gap,{reason:list[0],remark:''}),{meter:'Hmr',label:'HMR',previousClosing:100,previousBook:'CAL/VLB/1',opening:102,difference:2,unit:'hours',overLimit:false,reason:list[0],remark:''});
 assert.equal(gapSummary([gapRecord(gap,{reason:list[0],remark:'bay 2'})]),'HMR +2 hours · '+list[0]+' (bay 2)');
 assert.deepEqual(cleanGapReasons({Hmr:{reason:' Trial run ',remark:'x'},bad:'text','<x>':{reason:'a'},Kmr:{reason:''}}),{Hmr:{reason:'Trial run',remark:'x'}});
 assert.deepEqual(savedGapReasons([{meter:'Kmr',reason:'Driven to workshop / garage',remark:''}]),{Kmr:{reason:'Driven to workshop / garage',remark:''}});
 assert.deepEqual(cleanReasonList(undefined),{reasons:[...DEFAULT_GAP_REASONS],issue:''});
 assert.deepEqual(cleanReasonList(['  Tyre change run ','tyre change run','Other','ab']),{reasons:['Tyre change run'],issue:''});
 assert.match(cleanReasonList(['ab']).issue,/at least one reason/);
 assert.match(cleanReasonList(Array.from({length:16},(_,i)=>'Reason number '+i)).issue,/At most 15/);
});

test('VLB: within the limit a reason passes the opening; above the limit and on the next card side nothing changed',()=>{
 const card=(o,c)=>({bookDate:'2026-12-10',cardShift:'II',openingHmr:o,closingHmr:c,openingKmr:5000,closingKmr:5040});
 const previous={book_no:'CAL/VLB/1',data:{bookDate:'2026-12-10',cardShift:'I',closingHmr:100,closingKmr:5000}};
 const next={book_no:'CAL/VLB/3',data:{bookDate:'2026-12-10',cardShift:'III',openingHmr:108,openingKmr:5040}};
 const list=[...DEFAULT_GAP_REASONS];
 const none=meterContinuityIssues(card(102,108),{previous,next},{list});
 assert.equal(none.length,1);assert.match(none[0],/does not continue from closing HMR 100/);assert.match(none[0],/Choose the reason for the HMR difference of \+2 hours/);
 const gaps=[];
 assert.deepEqual(meterContinuityIssues(card(102,108),{previous,next},{list,reasons:{Hmr:{reason:list[0],remark:''}},gaps}),[]);
 assert.deepEqual(gaps.map(gap=>[gap.meter,gap.difference,gap.reason,gap.previousBook]),[['Hmr',2,list[0],'CAL/VLB/1']]);
 const backward=[];
 assert.deepEqual(meterContinuityIssues(card(98,108),{previous,next},{list,reasons:{Hmr:{reason:list[5],remark:''}},gaps:backward}),[]);
 assert.equal(backward[0].difference,-2);
 const over=meterContinuityIssues(card(111,119),{previous,next:null},{list,reasons:{Hmr:{reason:list[0],remark:''}}});
 assert.equal(over.length,1);assert.match(over[0],/more than 10 hours, so a reason cannot pass it/);assert.match(over[0],/meter fault approval/);
 const late=meterContinuityIssues(card(100,105),{previous,next},{list,reasons:{Hmr:{reason:list[0],remark:''}}});
 assert.equal(late.length,1);assert.match(late[0],/Closing HMR 105 does not meet opening HMR 108/);
});

async function site(t){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 const masters=[
  ['Equipment master',{category:'Vehicle',door:'V1',currentLocation:'Sasti OC',equipmentName:'Tipper'}],
  ['Equipment master',{category:'LMV',door:'L1',currentLocation:'Sasti OC',equipmentName:'Pickup'}],
  ['Users & employees',{login:'alice',employee:'Alice',employeeId:'CM-1',userRoles:'MIS User',status:'active',site:'Sasti OC'}],
  ['Users & employees',{login:'bob',employee:'Bob',employeeId:'CM-2',userRoles:'MIS User',status:'active',site:'Sasti OC'}],
  ['Shift Master',{site:'Sasti OC',shiftName:'Shift A',shiftCode:'I',startTime:'05:00:00',endTime:'13:00:00'}],
  ['Shift Master',{site:'Sasti OC',shiftName:'Shift B',shiftCode:'II',startTime:'13:00:00',endTime:'21:00:00'}],
  ['Equipment master',{category:'Equipment',door:'D1',equipmentName:'Dozer D1',group:'Dozer',currentLocation:'Sasti OC'}],
  ['Equipment master',{category:'Equipment',equipmentGroup:'DRILL',door:'DR-01',equipmentName:'D75K',currentLocation:'Sasti OC'}],
 ];
 const ids={};for(const [name,data] of masters){const {rows}=await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',[name,JSON.stringify(data)]);ids[data.door||data.login||data.shiftName]=String(rows[0].id);}
 const query=(sql,args)=>sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json({limit:'5mb'}));
 const requireSession=(req,res,next)=>{if(!req.headers.authorization)return res.status(401).json({error:'Sign in'});req.session={login:req.headers.authorization,role:'super',site:req.headers.authorization==='bob'?'Sasti OC':undefined,permissions:{adminLevel:req.headers.authorization==='alice'?'Admin':''}};next()};
 registerLogBooks(app,{pool,requireSession,requireAdministrator:(req,res,next)=>next(),pulseMasterSync:{status:()=>({connected:false}),readBreakdownRequests:async()=>[]}});
 app.use((error,req,res,next)=>res.status(500).json({error:error.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close()});
 const base=`http://127.0.0.1:${server.address().port}`;
 const call=async(route,method='GET',body,auth='alice')=>{const r=await fetch(base+route,{method,headers:{Authorization:auth,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()}};
 const batch=async(date,shift='S1')=>{const made=await call('/api/vlb-batches','POST',{site:'Sasti OC',date,shift,requestKey:randomUUID()});assert.equal(made.status,201,JSON.stringify(made.data));return made.data.id;};
 const close=async id=>{const closed=await call('/api/vlb-batches/'+id+'/close','POST',{});assert.equal(closed.status,200,JSON.stringify(closed.data));};
 return {db,ids,call,batch,close};
}

test('saving: every book asks the reason for a difference from the previous card and keeps it on the card',async t=>{
 const {db,ids,call,batch,close}=await site(t);
 const reason=DEFAULT_GAP_REASONS[0];
 const vlb=(date,shift,hmr,kmr,more={})=>({bookDate:date,location:'Sasti OC',assetId:ids.V1,employeeId:ids.alice,shiftId:ids[shift==='I'?'Shift A':'Shift B'],shiftHours:8,cardShift:shift,openingKmr:kmr[0],closingKmr:kmr[1],openingHmr:hmr[0],closingHmr:hmr[1],timeMode:'without',trips:[],requestKey:randomUUID(),...more});
 const lmv=(date,hmr,more={})=>({bookDate:date,location:'Sasti OC',assetId:ids.L1,employeeId:ids.bob,shiftId:'',manualShift:'day',shiftHours:12,manualEntry:true,cardShift:'I',openingKmr:date==='2026-12-18'?700:740,closingKmr:date==='2026-12-18'?740:780,openingHmr:hmr[0],closingHmr:hmr[1],timeMode:'without',trips:[],requestKey:randomUUID(),...more});
 const elb=(date,hmr,more={})=>({bookDate:date,location:'Sasti OC',assetId:ids.D1,employeeId:ids.bob,shiftId:ids['Shift A'],shiftHours:8,openingHmr:hmr[0],closingHmr:hmr[1],requestKey:randomUUID(),...more});
 const dlb=(batchId,date,machine,more={})=>({batchId,bookDate:date,location:'Sasti OC',assetId:ids['DR-01'],employeeId:ids.alice,shiftId:ids['Shift A'],shiftPeriod:'day',compressorOpening:1000,compressorClosing:1000,machineOpening:machine[0],machineClosing:machine[1],jobRows:fixedDrillJobs(),breakdowns:[],requestKey:randomUUID(),...more});

 // Day 1, Shift A: the first cards of every machine have no previous card, so nothing is asked.
 const first=await batch('2026-12-18');
 for(const [route,body] of [['/api/log-books/vehicle',vlb('2026-12-18','I',[100,106],[1000,1050])],['/api/log-books/lmv',lmv('2026-12-18',[50,56])],['/api/log-books/equipment',elb('2026-12-18',[1,3])],['/api/drill-log-books',dlb(first,'2026-12-18',[1200,1212])]]){
  const saved=await call(route,'POST',body);assert.equal(saved.status,201,route+': '+JSON.stringify(saved.data));assert.equal(saved.data.data.meterGaps,undefined);
 }
 await close(first);

 // Day 2: the tipper stood in the garage with the engine on (HMR 106 -> 108) and was driven back (KMR within 2 km).
 const second=await batch('2026-12-19');
 const refused=await call('/api/log-books/vehicle','POST',vlb('2026-12-19','I',[108,112],[1051,1090]));
 assert.equal(refused.status,400);assert.match(refused.data.error,/Choose the reason for the HMR difference of \+2 hours/);assert.doesNotMatch(refused.data.error,/KMR/);
 const over=await call('/api/log-books/vehicle','POST',vlb('2026-12-19','I',[120,124],[1051,1090],{meterGapReasons:{Hmr:{reason}}}));
 assert.equal(over.status,400);assert.match(over.data.error,/more than 10 hours, so a reason cannot pass it/);
 const tipper=await call('/api/log-books/vehicle','POST',vlb('2026-12-19','I',[108,112],[1051,1090],{meterGapReasons:{Hmr:{reason}},meterGaps:[{meter:'Kmr',reason:'typed by the browser'}]}));
 assert.equal(tipper.status,201,JSON.stringify(tipper.data));
 assert.deepEqual(tipper.data.data.meterGaps,[{meter:'Hmr',label:'HMR',previousClosing:106,previousBook:tipper.data.data.meterGaps[0].previousBook,opening:108,difference:2,unit:'hours',overLimit:false,reason,remark:''}]);
 assert.match(tipper.data.data.meterGaps[0].previousBook,/^VLB_M\//);
 // Saved again without the reason: the card keeps the one it holds.
 const again=await call('/api/log-books/vehicle/'+tipper.data.id,'PUT',{...vlb('2026-12-19','I',[108,113],[1051,1090]),revision:tipper.data.revision});
 assert.equal(again.status,200,JSON.stringify(again.data));assert.equal(again.data.data.meterGaps[0].reason,reason);

 // LMV, ELB and DLB: a new check, forward or backward; "Other" needs its remark.
 const pickup=await call('/api/log-books/lmv','POST',lmv('2026-12-19',[54,60]));
 assert.equal(pickup.status,400);assert.match(pickup.data.error,/Choose the reason for the HMR difference of -2 hours/);assert.match(pickup.data.error,/Previous readings/);
 const pickupOther=await call('/api/log-books/lmv','POST',lmv('2026-12-19',[54,60],{meterGapReasons:{Hmr:{reason:OTHER_REASON,remark:'no'}}}));
 assert.equal(pickupOther.status,400);assert.match(pickupOther.data.error,/needs a remark/);
 const pickupSaved=await call('/api/log-books/lmv','POST',lmv('2026-12-19',[54,60],{meterGapReasons:{Hmr:{reason:OTHER_REASON,remark:'Meter glass changed'}}}));
 assert.equal(pickupSaved.status,201,JSON.stringify(pickupSaved.data));assert.equal(pickupSaved.data.data.meterGaps[0].difference,-2);assert.equal(pickupSaved.data.data.meterGaps[0].remark,'Meter glass changed');
 const dozer=await call('/api/log-books/equipment','POST',elb('2026-12-19',[5,9]));
 assert.equal(dozer.status,400);assert.match(dozer.data.error,/HMR difference of \+2 hours/);
 const dozerSaved=await call('/api/log-books/equipment','POST',elb('2026-12-19',[5,9],{meterGapReasons:{Hmr:{reason}}}));
 assert.equal(dozerSaved.status,201,JSON.stringify(dozerSaved.data));assert.equal(dozerSaved.data.data.meterGaps[0].reason,reason);
 const drill=await call('/api/drill-log-books','POST',dlb(second,'2026-12-19',[1215,1220]));
 assert.equal(drill.status,400);assert.match(drill.data.error,/Machine HMR difference of \+3 hours/);
 const drillSaved=await call('/api/drill-log-books','POST',dlb(second,'2026-12-19',[1215,1220],{meterGapReasons:{Machine:{reason}}}));
 assert.equal(drillSaved.status,201,JSON.stringify(drillSaved.data));assert.deepEqual(drillSaved.data.data.meterGaps.map(gap=>[gap.meter,gap.difference,gap.reason]),[['Machine',3,reason]]);
 // Before the 8 Dec 2026 rollout these books had no meter-fault OTP: above the limit the reason is still taken and the line is marked.
 await close(second);
 const third=await batch('2026-12-20');
 const far=await call('/api/log-books/equipment','POST',elb('2026-12-20',[40,44],{meterGapReasons:{Hmr:{reason}}}));
 assert.equal(far.status,201,JSON.stringify(far.data));assert.equal(far.data.data.meterGaps[0].overLimit,true);
 assert.ok(third);

 // The Meter Continuity Report shows the reason beside the gap.
 const records=(await db.query("SELECT id,book_no,asset_id,data FROM mis_log_books WHERE book_type='vehicle' ORDER BY id")).rows;
 const report=buildMeterContinuityReport({records,from:'2026-12-18',to:'2026-12-20'});
 assert.equal(report.rows.find(row=>row.date==='2026-12-19').gapReason,'HMR +2 hours · '+reason);
});

test('cards of a duty date before 2 Dec 2026 are not asked: the chain starts at the 1 December Shift 3 closing',async t=>{
 const {ids,call,batch,close}=await site(t);
 const elb=(date,hmr)=>({bookDate:date,location:'Sasti OC',assetId:ids.D1,employeeId:ids.bob,shiftId:ids['Shift A'],shiftHours:8,openingHmr:hmr[0],closingHmr:hmr[1],requestKey:randomUUID()});
 const tipper={bookDate:'2026-11-30',location:'Sasti OC',assetId:ids.V1,employeeId:ids.alice,shiftId:ids['Shift A'],shiftHours:8,cardShift:'I',openingKmr:1000,closingKmr:1050,openingHmr:100,closingHmr:106,timeMode:'without',trips:[],requestKey:randomUUID()};
 await batch('2026-11-30').then(async id=>{assert.equal((await call('/api/log-books/vehicle','POST',tipper)).status,201);assert.equal((await call('/api/log-books/equipment','POST',elb('2026-11-30',[1,3]))).status,201);await close(id);});
 await batch('2026-12-01');
 const saved=await call('/api/log-books/equipment','POST',elb('2026-12-01',[5,9]));
 const late=await call('/api/log-books/vehicle','POST',{...tipper,bookDate:'2026-12-01',openingHmr:110,closingHmr:116,openingKmr:1100,closingKmr:1150,requestKey:randomUUID()});
 assert.equal(late.status,201,'a 1 December VLB card is not checked against 30 November: '+JSON.stringify(late.data));assert.equal(late.data.data.meterGaps,undefined);
 assert.equal(saved.status,201,JSON.stringify(saved.data));assert.equal(saved.data.data.meterGaps,undefined);
});

test('the list of reasons: everyone reads it, only an MIS administrator changes it, and the entry follows it',async t=>{
 const {call}=await site(t);
 const read=await call('/api/log-book-meter-gap-reasons','GET',undefined,'bob');
 assert.equal(read.status,200);assert.deepEqual(read.data.reasons,[...DEFAULT_GAP_REASONS]);assert.equal(read.data.canEdit,false);assert.deepEqual(read.data.limit,{hours:10,km:50});assert.equal(read.data.other,'Other');
 assert.equal((await call('/api/log-book-meter-gap-reasons','PUT',{reasons:['Engine ON in garage']},'bob')).status,403);
 assert.equal((await call('/api/log-book-meter-gap-reasons','PUT',{reasons:[]})).status,400);
 const saved=await call('/api/log-book-meter-gap-reasons','PUT',{reasons:['Engine ON in garage','Travel to workshop','engine on in garage']});
 assert.equal(saved.status,200,JSON.stringify(saved.data));assert.deepEqual(saved.data.reasons,['Engine ON in garage','Travel to workshop']);assert.equal(saved.data.canEdit,true);
 assert.deepEqual((await call('/api/log-book-meter-gap-reasons','GET',undefined,'bob')).data.reasons,['Engine ON in garage','Travel to workshop']);
});

test('MIS logins reach the previous readings and the reasons; the screens carry the reason entry',()=>{
 const login=(pages,role)=>({role,permissions:{separateMisCredentials:true,misDesktopAccess:pages,misMobileAccess:[]}});
 for(const page of ['Vehicle Log Book','Equipment Log Book','Trip Card Bulk Scan','Job Card Bulk Scan','Reports'])for(const path of ['/api/log-book-previous-readings','/api/log-book-meter-gap-reasons'])
  assert.equal(misRequestAllowed(login([page]),{path,method:'GET'}),true,page+' '+path);
 assert.equal(misRequestAllowed(login(['Masters']),{path:'/api/log-book-meter-gap-reasons',method:'GET'}),false);
 assert.equal(misRequestAllowed(login(['Reports'],'super'),{path:'/api/log-book-meter-gap-reasons',method:'PUT'}),false);
 assert.equal(misRequestAllowed(login(['Reports','Users & employees'],'super'),{path:'/api/log-book-meter-gap-reasons',method:'PUT'}),true);
 const source=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
 for(const [file,kind] of [['log-book-form.jsx','gap={{kind,'],['drill-log-book.jsx',"gap={{kind:'dlb',"],['vlb-fleet-stepper.jsx',"gap={{kind:'equipment',"]]){
  assert.ok(source(file).includes(kind),file);assert.match(source(file),/onChange:value=>\w+\('meterGapReasons',value\)/);
 }
 assert.match(source('bulk-card-scanning.jsx'),/<ScanMeterGap token=\{session\.token\} kind=\{lmv\?'lmv':kind\} draft=\{draft\} update=\{update\}/);
 const panel=source('previous-readings.jsx');
 assert.match(panel,/Reason for the difference \*/);assert.match(panel,/Difference \{shownGap\(line\.difference\)\} \{line\.unit\}/);
 // The hooks of the panel come before its early return (a card with no machine yet draws nothing).
 assert.ok(panel.indexOf('const reasonsFor=useRef(result.key);')<panel.indexOf('if(!result.key&&!result.loading&&!result.error)return null;'));
 assert.match(readFileSync(new URL('../server/rules/vlb-batch-stages.mjs',import.meta.url),'utf8'),/meterGapReasons:input\.meterGapReasons/);
 assert.match(source('meter-continuity-report.jsx'),/column\('gapReason','Reason for the difference'/);
});

// User, 9 Dec 2026: a 1 December card showed the 30 November readings and asked a reason above its own fields.
test('a card dated before 2 December is not shown the difference box, a reason or the meter approval',async()=>{
 const {readFileSync}=await import('node:fs');const src=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
 const {meterContinuityApplies}=await import('../shared/meter-gap.mjs');
 assert.equal(meterContinuityApplies('2026-12-01'),false);assert.equal(meterContinuityApplies('2026-12-02'),true);assert.equal(meterContinuityApplies(''),false);
 assert.ok(src('meter-gap-scan.jsx').includes('!(meterContinuityApplies(draft.bookDate)&&openingGaps(kind,draft,result.previous).length)'));
 assert.ok(src('previous-readings.jsx').includes('const asked=gap&&meterContinuityApplies(values?.bookDate)?gap:null;'));
 assert.ok(src('meter-fault-approval.jsx').includes('if(!card||!meterContinuityApplies(card.bookDate))return null;'));
});

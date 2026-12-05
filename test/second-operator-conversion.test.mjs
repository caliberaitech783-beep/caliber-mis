// One person, one ELB card: converting the old cards (owner, 5 Dec 2026: "Approved, build it").
// An ELB saved with a second operator between 5 Nov and 4 Dec 2026 becomes the first operator's card up to the handover
// HMR plus a relief card in the second operator's own name from there. The list (94 cards, 61 to convert, 4 held for the
// site, 29 where the second operator has a card of his own in the shift) went to the owner first.
import test from 'node:test';
import assert from 'node:assert/strict';
import {planSecondOperatorConversion,HELD_CARDS,conversionRequestKey} from '../server/rules/second-operator-conversion.mjs';

// Card CAL/ELB/06-11-26/034 as it was saved: SM1 at Sasti OC, Shift A, first operator 3.3 h, second operator 2.0 h.
const split={secondOperatorId:8,secondOperatorName:'RUDAL KUMAR',secondOperatorCaliberId:'CMPL6770',handoverHmr:4434,firstHours:3.3,secondHours:2,totalHours:5.3};
const pulse={breakdownHours:0,breakdowns:[],shiftStart:'2026-11-06T00:30:00.000Z',shiftEnd:'2026-11-06T08:30:00.000Z'};
const data=(extra={})=>({bookDate:'2026-11-06',location:'Sasti OC',assetId:19,door:'SM1 - 25488034',assetName:'Surface Miner',assetMake:'WIRTGEN',assetModel:'2200 SM',
 employeeId:7,employeeName:'MONU KUMAR',caliberId:'CMPL6734',shiftId:4,shiftName:'Shift A',bookShiftCode:'S1',shiftHours:8,manualShift:'',manualShiftOverride:true,docType:'QLB',
 openingHmr:4430.7,closingHmr:4436,totalWorkingHmr:5.3,runningHours:5.3,availabilityHours:5.3,idleHours:2.7,breakdownHours:0,breakdownHoursSource:'pulse',manualBreakdownHours:null,
 hoursSource:pulse,pulseBreakdowns:[],shiftStatus:'working',statusReason:'',fleetTrips:12,entrySource:'batch-fleet',elbEntryMode:'working-only',batchId:'f58be8a4-886a-477d-9cff-e03c7cbec483',
 workOrderId:'3',workOrderContract:'CMPL/SOB/23-24/000001',jobCardNo:'',remark:'',timeMode:'without',trips:[],siteHolds:[],operatorSplit:split,...extra});
const card=(extra={},book='CAL/ELB/06-11-26/034',id='34')=>({id,book_no:book,book_type:'equipment',data:data(extra)});
const at='2026-12-05T10:00:00.000Z',by='mohitchadda';
const plan=(c=card(),others={})=>planSecondOperatorConversion(c,{machineCards:[],personCards:[],at,by,...others});

test('the old card stays the first operator\'s up to the handover HMR; the second operator gets a relief card from there',()=>{
 const {first,relief,skip}=plan();
 assert.equal(skip,undefined);
 // The first operator's card: same book, same person, closing = handover, his own hours.
 assert.equal(first.data.employeeName,'MONU KUMAR');assert.equal(first.data.caliberId,'CMPL6734');assert.equal(first.data.employeeId,7);
 assert.deepEqual([first.data.openingHmr,first.data.closingHmr,first.data.totalWorkingHmr],[4430.7,4434,3.3]);
 assert.deepEqual([first.data.runningHours,first.data.availabilityHours],[3.3,3.3]);
 assert.equal(first.data.idleHours,4.7,'8 h shift - 3.3 h worked - 0 h BD');
 assert.ok(!('operatorSplit' in first.data),'the second operator is taken off the old card');
 // The relief card: the second operator's own, from the handover HMR to the old closing HMR.
 assert.equal(relief.data.employeeId,8);assert.equal(relief.data.employeeName,'RUDAL KUMAR');assert.equal(relief.data.caliberId,'CMPL6770');
 assert.deepEqual([relief.data.openingHmr,relief.data.closingHmr,relief.data.totalWorkingHmr],[4434,4436,2]);
 assert.deepEqual([relief.data.runningHours,relief.data.availabilityHours],[2,2]);
 assert.equal(relief.data.idleHours,6,'8 h shift - 2 h worked - 0 h BD');
 assert.ok(!('operatorSplit' in relief.data));
 // Same machine, date, shift and batch, and the machine's trips and Pulse hours as every card of the machine carries them.
 for(const field of ['bookDate','location','assetId','door','assetName','assetMake','assetModel','shiftId','shiftName','bookShiftCode','shiftHours','manualShift','batchId','fleetTrips','shiftStatus',
  'entrySource','elbEntryMode','breakdownHours','breakdownHoursSource','hoursSource','pulseBreakdowns','workOrderId','workOrderContract','docType','timeMode'])
  assert.deepEqual(relief.data[field],first.data[field],field);
 // The machine's hours do not change.
 assert.equal(Math.round((first.data.totalWorkingHmr+relief.data.totalWorkingHmr)*1000)/1000,5.3);
});

test('the old values stay on the old card with date and login; the relief card names the card it came from',()=>{
 const {first,relief}=plan();
 assert.deepEqual(first.data.secondOperatorConversion,{at,by,previous:{closingHmr:4436,totalWorkingHmr:5.3,runningHours:5.3,availabilityHours:5.3,idleHours:2.7,operatorSplit:split}});
 assert.deepEqual(relief.data.secondOperatorConversion,{at,by,from:{id:'34',bookNo:'CAL/ELB/06-11-26/034',firstOperator:'MONU KUMAR',firstOperatorCaliberId:'CMPL6734'}});
 // What is written to the old card: only these fields are merged, and the second operator is removed.
 assert.deepEqual(Object.keys(first.patch).sort(),['availabilityHours','closingHmr','idleHours','runningHours','secondOperatorConversion','totalWorkingHmr']);
 assert.deepEqual(first.remove,['operatorSplit']);
});

test('the list line shows before and after for both people',()=>{
 const {change}=plan();
 assert.deepEqual(change,{door:'SM1 - 25488034',date:'2026-11-06',shift:'Shift A',shiftHours:8,breakdownHours:0,openingHmr:4430.7,handoverHmr:4434,closingHmr:4436,
  first:{name:'MONU KUMAR',caliberId:'CMPL6734',closingHmr:[4436,4434],hours:[5.3,3.3],idleHours:[2.7,4.7]},
  relief:{name:'RUDAL KUMAR',caliberId:'CMPL6770',openingHmr:4434,closingHmr:4436,hours:2,idleHours:6}});
});

test('BD hours stay as saved on both cards; each card\'s idle hours are its own shift hours less its hours and the BD',()=>{
 const bd={breakdownHours:1.5,shiftStatus:'working_partial_breakdown',statusReason:'Engine fault',idleHours:1.2,pulseBreakdowns:[{reference:'BD-1',description:'Engine fault',hours:1.5}],hoursSource:{...pulse,breakdownHours:1.5}};
 const {first,relief}=plan(card(bd));
 assert.deepEqual([first.data.breakdownHours,relief.data.breakdownHours],[1.5,1.5]);
 assert.deepEqual([first.data.idleHours,relief.data.idleHours],[3.2,4.5]);
 assert.deepEqual([first.data.shiftStatus,relief.data.shiftStatus],['working_partial_breakdown','working_partial_breakdown']);
 assert.equal(relief.data.statusReason,'Engine fault');assert.deepEqual(relief.data.pulseBreakdowns,bd.pulseBreakdowns);
 // A 12-hour card, and a machine that was at the site for part of the shift (scheduled hours).
 const twelve=plan(card({shiftHours:12,idleHours:6.7}));
 assert.deepEqual([twelve.first.data.idleHours,twelve.relief.data.idleHours],[8.7,10]);
 const part=plan(card({scheduledHours:6,idleHours:0.7}));
 assert.deepEqual([part.first.data.idleHours,part.relief.data.idleHours],[2.7,4]);
});

test('what belongs to the old card alone is not copied to the relief card',()=>{
 const {first,relief}=plan(card({pulseRepair:{at:'2026-11-18T00:00:00.000Z',by:'x',previous:{breakdownHours:8}},manualAttachments:[{name:'a.pdf',data:'data:application/pdf;base64,AAAA'}],jobDetails:[{jobType:'Coal cutting',tripCount:12}]}));
 assert.ok(!('pulseRepair' in relief.data));assert.ok(!('manualAttachments' in relief.data));
 assert.deepEqual(relief.data.jobDetails,[{jobType:'Coal cutting',tripCount:12}],'the machine\'s job rows are on every card of the machine, as Add relief card starts with them');
 assert.ok(!('pulseRepair' in first.patch)&&!('jobDetails' in first.patch),'the old card keeps its own');
});

test('a card that is not an old second-operator machine entry is left alone',()=>{
 assert.match(plan(card({operatorSplit:undefined})).skip,/no second operator/);
 assert.match(plan(card({operatorSplit:{...split,secondOperatorId:''}})).skip,/no second operator/);
 assert.match(plan(card({entrySource:'form'})).skip,/ELB Manual machine entry/);
 assert.match(plan(card({elbEntryMode:undefined})).skip,/ELB Manual machine entry/);
 assert.match(plan(card({batchId:''})).skip,/ELB Manual machine entry/);
 assert.match(plan({...card(),book_type:'vehicle'}).skip,/not an ELB/);
 assert.match(plan(card({shiftStatus:'breakdown'})).skip,/not a working card/);
});

test('a card whose people or readings do not hold together is left for the site',()=>{
 assert.match(plan(card({operatorSplit:{...split,secondOperatorId:7}})).skip,/same person/);
 assert.match(plan(card({operatorSplit:{...split,secondOperatorCaliberId:'cmpl6734'}})).skip,/same person/);
 assert.match(plan(card({operatorSplit:{...split,secondOperatorName:''}})).skip,/not named in full/);
 assert.match(plan(card({operatorSplit:{...split,secondOperatorCaliberId:''}})).skip,/not named in full/);
 assert.match(plan(card({operatorSplit:{...split,handoverHmr:4430.7}})).skip,/readings/);
 assert.match(plan(card({operatorSplit:{...split,handoverHmr:4436}})).skip,/readings/);
 assert.match(plan(card({operatorSplit:{...split,handoverHmr:null}})).skip,/readings/);
 assert.match(plan(card({totalWorkingHmr:6})).skip,/do not agree/);
 assert.match(plan(card({operatorSplit:{...split,firstHours:3,secondHours:2.3}})).skip,/do not agree/);
 assert.match(plan(card({runningHours:4})).skip,/do not agree/);
 assert.match(plan(card({availabilityHours:4})).skip,/do not agree/);
 // Hours a save left empty stay empty and do not stop the card.
 const blank=plan(card({runningHours:null,availabilityHours:undefined}));
 assert.equal(blank.skip,undefined);assert.ok(!('runningHours' in blank.first.patch)&&!('availabilityHours' in blank.first.patch));
 assert.equal(blank.relief.data.runningHours,null);
});

test('the four cards held for the site are never converted',()=>{
 assert.deepEqual(Object.keys(HELD_CARDS).sort(),['CAL/ELB/01-12-26/059','CAL/ELB/01-12-26/203','CAL/ELB/07-11-26/896','CAL/ELB/09-11-26/622']);
 for(const book of Object.keys(HELD_CARDS))assert.match(plan(card({},book)).skip,/^Held for the site: /,book);
});

test('two cards of one machine and date with the same meter readings are left for the site',()=>{
 const twin={id:'35',book_no:'CAL/ELB/06-11-26/177',book_type:'equipment',data:data({bookShiftCode:'S2',shiftName:'Shift B'})};
 assert.match(plan(card(),{machineCards:[twin]}).skip,/CAL\/ELB\/06-11-26\/177.*same meter readings/);
 const next={...twin,data:data({bookShiftCode:'S2',shiftName:'Shift B',openingHmr:4436,closingHmr:4441,totalWorkingHmr:5,operatorSplit:undefined})};
 assert.equal(plan(card(),{machineCards:[next]}).skip,undefined,'the next shift\'s card of the machine does not stop it');
});

test('a second operator who has a card of his own in the same shift waits for the owner\'s ruling',()=>{
 const own=(extra={},book='CAL/ELB/06-11-26/051',type='equipment')=>({id:'51',book_no:book,book_type:type,data:{bookDate:'2026-11-06',location:'Sasti OC',employeeId:8,caliberId:'CMPL6770',bookShiftCode:'S1',shiftName:'Shift A',door:'TPC24 - 01116',...extra}});
 assert.match(plan(card(),{personCards:[own()]}).skip,/has a card of his own in this shift \(CAL\/ELB\/06-11-26\/051\).*owner/);
 assert.match(plan(card(),{personCards:[own({},'CAL/VLB/061126/S1/0007','vehicle')]}).skip,/CAL\/VLB\/061126\/S1\/0007/);
 // Day in a Shift A batch is the same shift for this purpose; so is a card whose shift cannot be read.
 assert.match(plan(card(),{personCards:[own({manualShift:'day',shiftHours:12})]}).skip,/card of his own in this shift/);
 assert.match(plan(card(),{personCards:[own({bookShiftCode:'',shiftName:''})]}).skip,/shift is not clear/);
});

// Found 5 Dec 2026 by running the app's own report code on a converted card: a relief card makes the second operator a
// duty of that shift, and the OT & Multiple Duties report, the MIS-HR OT Report and the Final Attendance Roster then count
// his two shifts as an OT case (before, he was only Present in the shift of someone else's card). 22 of the 60 cards.
test('a second operator who has a card of his own in another shift of the date, or back to back overnight, waits for the owner\'s ruling',()=>{
 const own=(extra={},date='2026-11-06')=>({id:'51',book_no:'CAL/ELB/06-11-26/254',book_type:'equipment',date,data:{bookDate:date,location:'Sasti OC',employeeId:8,caliberId:'CMPL6770',bookShiftCode:'S2',shiftName:'Shift B',...extra}});
 assert.match(plan(card(),{personCards:[own()]}).skip,/card of his own in another shift of this date \(CAL\/ELB\/06-11-26\/254, Shift B\).*two shifts.*OT.*owner/);
 // A card in this shift is the stronger reason, whatever else he has that date.
 assert.match(plan(card(),{personCards:[own(),own({bookShiftCode:'S1',shiftName:'Shift A'})]}).skip,/card of his own in this shift/);
 // Shift C of the day before and then this Shift A; this Shift C and then the next day's Shift A (Night and Day likewise).
 assert.match(plan(card(),{personCards:[own({bookShiftCode:'S3',shiftName:'Shift C'},'2026-11-05')]}).skip,/Shift C of the day before.*back to back.*OT.*owner/);
 const night=card({bookShiftCode:'S3',shiftName:'Shift C'});
 assert.match(plan(night,{personCards:[own({bookShiftCode:'S1',shiftName:'Shift A'},'2026-11-07')]}).skip,/Shift A of the next day.*back to back/);
 assert.match(plan(card({manualShift:'night',shiftHours:12,bookShiftCode:'S3'}),{personCards:[own({manualShift:'day',shiftHours:12,bookShiftCode:'S1',shiftName:'Day'},'2026-11-07')]}).skip,/back to back/);
 // His duty on the days around it, in shifts that do not meet this one, is no reason to wait.
 const around=[own({bookShiftCode:'S1',shiftName:'Shift A'},'2026-11-05'),own({},'2026-11-05'),own({bookShiftCode:'S1',shiftName:'Shift A'},'2026-11-07'),own({bookShiftCode:'S3',shiftName:'Shift C'},'2026-11-07')];
 assert.equal(plan(card(),{personCards:around}).skip,undefined);
 assert.equal(plan(night,{personCards:[own({bookShiftCode:'S3',shiftName:'Shift C'},'2026-11-05'),own({},'2026-11-07')]}).skip,undefined);
});

// Review, 5 Dec 2026: the relief card is a copy of the old card, and a mark made on the old card for its first operator
// (a Caliber ID Re-check correction, a meter correction, the scan it was read from) is not the second operator's.
test('marks made on the old card for its first operator stay there and are not copied to the relief card',()=>{
 const marks={caliberCorrection:{correctionId:'c1',fromEmployeeId:7},meterCorrectionHistory:[{field:'closingHmr',from:4435,to:4436}],scanCardId:'77',scanBatchId:'9',reviewedBy:'site.user'};
 const p=plan(card(marks));
 for(const field of Object.keys(marks)){assert.ok(!(field in p.relief.data),field+' is not on the relief card');assert.deepEqual(p.first.data[field],marks[field],field+' stays on the old card');}
});

// Review, 5 Dec 2026: CMPL6770, CMLL6770 and 6770 are one person everywhere else (shared/employee-identity.mjs).
test('the CMPL and CMLL forms of one number are one person',()=>{
 assert.match(plan(card({employeeId:99,caliberId:'CMLL6770'})).skip,/same person/);
 assert.match(plan(card({employeeId:99,caliberId:'cmpl 6770'})).skip,/same person/);
 assert.equal(plan(card({employeeId:99,caliberId:'CMLL67700'})).skip,undefined);
});

// Found while the rule was tried on the 94 saved cards (5 Dec 2026): three of them name a site dummy ID as the second
// operator (shared/dummy-employee-ids.mjs: DCH EAST on CAL/ELB/17-11-26/385 and CAL/ELB/12-11-26/906, TESTING on the
// held CAL/ELB/09-11-26/622). A dummy ID is many temporary operators, so a relief card under it waits for the owner.
test('a second operator who is a site dummy ID waits for the owner\'s ruling; a dummy first operator does not stop a real second operator',()=>{
 const dummySecond=card({location:'Dudhichua East OC',operatorSplit:{...split,secondOperatorId:99,secondOperatorName:'DCH EAST',secondOperatorCaliberId:'CMPL18152'}},'CAL/ELB/17-11-26/385');
 assert.match(plan(dummySecond).skip,/dummy ID.*CMPL18152.*owner/);
 // The dummy ID's other cards are other people, so they are not what holds the card.
 const others=[{id:'51',book_no:'CAL/ELB/17-11-26/903',book_type:'equipment',data:{employeeId:99,caliberId:'CMPL18152',bookShiftCode:'S1',shiftName:'Shift A'}}];
 assert.match(plan(dummySecond,{personCards:others}).skip,/dummy ID/);
 const dummyFirst=plan(card({employeeId:99,employeeName:'DCH EAST',caliberId:'CMPL18152'},'CAL/ELB/20-11-26/032'));
 assert.equal(dummyFirst.skip,undefined);assert.equal(dummyFirst.relief.data.employeeName,'RUDAL KUMAR');assert.equal(dummyFirst.first.data.employeeName,'DCH EAST');
 assert.match(HELD_CARDS['CAL/ELB/09-11-26/622'],/dummy ID/);
});

test('the relief card\'s save reference is fixed by the old card, so one old card can never get two relief cards',()=>{
 const key=conversionRequestKey('34');
 assert.match(key,/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
 assert.equal(conversionRequestKey(34),key);
 assert.notEqual(conversionRequestKey('35'),key);
});

// ---- The check-first tool, against the app's own tables and routes (a real test database) ----
import express from 'express';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA,registerLogBooks} from '../server/routes/log-book.mjs';
import {ATTENDANCE_APPROVAL_SCHEMA} from '../server/routes/attendance-approval.mjs';
import {actionStage} from '../shared/batch-status-report.mjs';

const ROUTE='/api/admin/second-operator-conversion';
// A closed batch of Sasti OC, 6 Nov 2026, Shift A, built through the app's own routes: one excavator loaded by one
// tipper, its ELB saved by ELB Manual machine entry, and a dozer. `fail`: SQL text that makes the next matching
// statement throw once (a fault in the middle of a conversion).
async function closedBatch(t){
 const previous=process.env.VLB_TWO_STAGE_BATCHES;delete process.env.VLB_TWO_STAGE_BATCHES;t.after(()=>{if(previous===undefined)delete process.env.VLB_TWO_STAGE_BATCHES;else process.env.VLB_TWO_STAGE_BATCHES=previous;});
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 const masters=[
  ['Equipment master',{category:'Vehicle',door:'V1',currentLocation:'Sasti OC',equipmentName:'Tipper'}],
  ['Equipment master',{category:'Equipment',door:'EX1',equipmentName:'Excavator EX1',group:'Excavator',currentLocation:'Sasti OC'}],
  ['Equipment master',{category:'Equipment',door:'D1',equipmentName:'Dozer D1',group:'Dozer',currentLocation:'Sasti OC'}],
  ['Users & employees',{login:'alice',employee:'Alice',employeeId:'CM-1',userRoles:'MIS User',status:'active',site:'Sasti OC'}],
  ['Users & employees',{login:'bob',employee:'Bob',employeeId:'CM-2',userRoles:'MIS User',status:'active',site:'Sasti OC'}],
  ['Users & employees',{login:'carol',employee:'Carol',employeeId:'CM-3',userRoles:'MIS User',status:'active',site:'Sasti OC'}],
  ['Shift Master',{site:'Sasti OC',shiftName:'Shift A',shiftCode:'I',startTime:'05:00:00',endTime:'13:00:00'}],
 ];
 const ids={};for(const [name,record] of masters){const {rows}=await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',[name,JSON.stringify(record)]);ids[record.door||record.login||record.shiftName]=String(rows[0].id);}
 const state={fail:''};
 const query=(sql,args)=>{
  if(state.fail&&sql.includes(state.fail)){state.fail='';return Promise.reject(new Error('made to fail'));}
  return sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 };
 const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json({limit:'5mb'}));
 // alice and admin are MIS administrators (shared/mis-admin-access.mjs); bob is a site MIS user; siteadmin is an
 // administrator whose login is limited to Sasti OC.
 const requireSession=(req,res,next)=>{const login=req.headers.authorization;if(!login)return res.status(401).json({error:'Sign in'});req.session={login,role:'super',site:['bob','siteadmin'].includes(login)?'Sasti OC':undefined,permissions:{adminLevel:['alice','admin','siteadmin'].includes(login)?'Admin':''}};next()};
 registerLogBooks(app,{pool,requireSession,requireAdministrator:(req,res,next)=>next(),pulseMasterSync:{status:()=>({connected:false}),readBreakdownRequests:async()=>[]}});
 app.use((error,req,res,next)=>res.status(500).json({error:error.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close()});
 const base=`http://127.0.0.1:${server.address().port}`;
 const call=async(route,method='GET',body,auth='alice')=>{const r=await fetch(base+route,{method,headers:{Authorization:auth,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()}};
 const ok=(result,label)=>{assert.ok(result.status<300,label+': '+JSON.stringify(result.data));return result.data;};
 const date='2026-11-06';
 const created=ok(await call('/api/vlb-batches','POST',{site:'Sasti OC',date,shift:'S1',requestKey:randomUUID()}),'create batch');
 const batch='/api/vlb-batches/'+created.id;
 ok(await call('/api/log-books/vehicle','POST',{bookDate:date,location:'Sasti OC',assetId:ids.V1,employeeId:ids.carol,shiftId:ids['Shift A'],shiftHours:8,cardShift:'I',openingKmr:1000,closingKmr:1050,openingHmr:100,closingHmr:106,timeMode:'without',trips:[{equipmentName:'EX1',tripCount:5}],requestKey:randomUUID()}),'trip card');
 for(const step of ['lock-vlb','lock-lmv','lock-dlb'])ok(await call(batch+'/'+step,'POST',{}),step);
 const entry=(door,input)=>call(batch+'/fleet/'+ids[door],'POST',{entryMode:'working-only',manualShift:'batch',shiftHours:8,...input});
 const split=(first,second,handover)=>db.query(`UPDATE mis_log_books SET data=data||$2::jsonb WHERE id=$1`,[first.id,JSON.stringify({operatorSplit:{secondOperatorId:Number(ids[second.login]),secondOperatorName:second.name,secondOperatorCaliberId:second.code,handoverHmr:handover,
  firstHours:Math.round((handover-first.data.openingHmr)*100)/100,secondHours:Math.round((first.data.closingHmr-handover)*100)/100,totalHours:first.data.totalWorkingHmr}})]);
 return {db,ids,call,ok,batch,batchId:created.id,date,entry,split,state};
}
// A saved ELB written straight into the table: another shift, date or spelling of a person.
const tableCard=async(db,assetId,{bookNo,bookDate,employeeId,caliberId,code='S2',name='Shift B'})=>(await db.query(`INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by) VALUES($1,'equipment',$2,'Sasti OC',$3,$4::jsonb,$5,'carol') RETURNING id`,
 [bookNo,bookDate,assetId,JSON.stringify({bookDate,location:'Sasti OC',employeeId,caliberId,bookShiftCode:code,shiftName:name,door:'D1'}),randomUUID()])).rows[0].id;
const count=async(db,table)=>(await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
const bookCard=async(db,id)=>(await db.query('SELECT id::text,book_no,book_type,book_date::text AS date,site,asset_id::text,data,revision,created_by FROM mis_log_books WHERE id=$1',[id])).rows[0];

test('dry run lists what would change and writes nothing; the conversion writes the old card and its relief card together',async t=>{
 const {db,ids,call,ok,batch,batchId,date,entry,split}=await closedBatch(t);
 // The excavator's ELB, saved as an old card with a second operator: Alice 500 to 502, Bob 502 to 505.
 const saved=ok(await entry('EX1',{employeeId:ids.alice,openingHmr:500,closingHmr:505,jobCardNo:'JC-7'}),'machine entry').record;
 await split(saved,{login:'bob',name:'Bob',code:'CM-2'},502);
 ok(await call(batch+'/close','POST',{}),'close batch');
 const before={cards:await count(db,'mis_log_books'),entries:await count(db,'mis_elb_batch_entries'),audit:await count(db,'mis_vlb_batch_audit'),card:await bookCard(db,saved.id)};
 assert.equal(before.card.data.operatorSplit.secondOperatorName,'Bob');

 // Only an MIS administrator may list or convert.
 assert.equal((await call(ROUTE+'?from='+date+'&to='+date,'GET',undefined,'bob')).status,403);
 assert.equal((await call(ROUTE,'POST',{ids:[String(saved.id)]},'bob')).status,403);
 assert.equal((await call(ROUTE+'?from=2026-11-07&to='+date)).status,400,'From on or before To');
 assert.equal((await call(ROUTE,'POST',{})).status,400,'nothing is converted without the list of cards');

 const dry=ok(await call(ROUTE+'?from='+date+'&to='+date),'dry run');
 assert.deepEqual([dry.dryRun,dry.cards,dry.toConvert,dry.notConverted],[true,1,1,0]);
 assert.deepEqual(dry.changes[0],{id:String(saved.id),bookNo:saved.book_no,site:'Sasti OC',door:'EX1',date,shift:'Shift A',shiftHours:8,breakdownHours:0,openingHmr:500,handoverHmr:502,closingHmr:505,
  first:{name:'Alice',caliberId:'CM-1',closingHmr:[505,502],hours:[5,2],idleHours:[3,6]},relief:{name:'Bob',caliberId:'CM-2',openingHmr:502,closingHmr:505,hours:3,idleHours:5}});
 assert.deepEqual({cards:await count(db,'mis_log_books'),entries:await count(db,'mis_elb_batch_entries'),audit:await count(db,'mis_vlb_batch_audit'),card:await bookCard(db,saved.id)},before,'a dry run writes nothing');

 const applied=ok(await call(ROUTE,'POST',{ids:[String(saved.id)]}),'convert');
 assert.deepEqual([applied.asked,applied.converted,applied.skippedCards],[1,1,[]]);
 const made=applied.changes[0];
 assert.equal(made.bookNo,saved.book_no);assert.match(made.reliefBookNo,/^CAL\/ELB\/06-11-26\/\d{3}$/);assert.notEqual(made.reliefBookNo,saved.book_no);

 // The old card: same book number, Alice's, closes at the handover HMR, its old values kept, a new revision.
 const first=await bookCard(db,saved.id),relief=await bookCard(db,made.reliefId);
 assert.equal(first.book_no,saved.book_no);assert.equal(first.revision,before.card.revision+1);
 assert.deepEqual([first.data.employeeName,first.data.openingHmr,first.data.closingHmr,first.data.totalWorkingHmr,first.data.runningHours,first.data.idleHours],['Alice',500,502,2,2,6]);
 assert.ok(!('operatorSplit' in first.data));
 assert.deepEqual(first.data.secondOperatorConversion.previous,{closingHmr:505,totalWorkingHmr:5,runningHours:5,availabilityHours:5,idleHours:3,operatorSplit:before.card.data.operatorSplit});
 assert.deepEqual(first.data.secondOperatorConversion.relief,{id:relief.id,bookNo:relief.book_no});
 assert.equal(first.data.secondOperatorConversion.by,'alice');
 assert.equal(first.data.jobCardNo,'JC-7');assert.equal(first.data.fleetTrips,5);
 // The relief card: Bob's own, from the handover HMR, same machine, date, shift and batch.
 assert.deepEqual([relief.book_no,relief.book_type,relief.date,relief.site,relief.asset_id,relief.created_by],[made.reliefBookNo,'equipment',date,first.site,first.asset_id,'alice']);
 assert.deepEqual([relief.data.employeeId,relief.data.employeeName,relief.data.caliberId,relief.data.openingHmr,relief.data.closingHmr,relief.data.totalWorkingHmr,relief.data.idleHours],[Number(ids.bob),'Bob','CM-2',502,505,3,5]);
 assert.deepEqual([relief.data.batchId,relief.data.bookShiftCode,relief.data.shiftName,relief.data.shiftHours,relief.data.fleetTrips,relief.data.breakdownHours,relief.data.shiftStatus],[batchId,'S1','Shift A',8,5,0,'working']);
 assert.deepEqual(relief.data.secondOperatorConversion.from,{id:first.id,bookNo:first.book_no,firstOperator:'Alice',firstOperatorCaliberId:'CM-1'});
 // The batch holds both cards, each copy as the card now is; the machine line points to the newest card; the audit names who did it.
 const links=(await db.query('SELECT logbook_id::text AS id,batch_id::text AS batch,snapshot FROM mis_elb_batch_entries ORDER BY logbook_id')).rows;
 assert.deepEqual(links.map(l=>[l.id,l.batch,l.snapshot.book_no,l.snapshot.revision,l.snapshot.data.employeeName,l.snapshot.data.closingHmr]),[[first.id,batchId,first.book_no,first.revision,'Alice',502],[relief.id,batchId,relief.book_no,1,'Bob',505]]);
 assert.equal((await db.query('SELECT logbook_id::text AS id FROM mis_vlb_batch_fleet WHERE batch_id=$1 AND asset_id=$2',[batchId,ids.EX1])).rows[0].id,relief.id);
 const audit=(await db.query("SELECT actor,detail FROM mis_vlb_batch_audit WHERE action='second_operator_converted'")).rows;
 assert.equal(audit.length,1);assert.equal(audit[0].actor,'alice');
 assert.deepEqual([audit[0].detail.bookNo,audit[0].detail.reliefBookNo,audit[0].detail.first.name,audit[0].detail.relief.name],[first.book_no,relief.book_no,'Alice','Bob']);

 // The app reads the batch as before: still closed, the machine's hours and trips unchanged, both operators and both cards named.
 const view=ok(await call(batch),'batch view');
 assert.equal(view.stage,'closed');
 const line=view.machineReport.loaders.find(row=>row.door==='EX1');
 assert.deepEqual([line.hours,line.trips,line.openingHmr,line.closingHmr,line.operator,line.bookNo],[5,5,500,505,'Alice, Bob',first.book_no+', '+relief.book_no]);
 assert.deepEqual(view.elbRecords.map(record=>record.book_no).sort(),[first.book_no,relief.book_no].sort());

 // Asked again, nothing more is converted and nothing is written.
 const after={cards:await count(db,'mis_log_books'),audit:await count(db,'mis_vlb_batch_audit')};
 const again=ok(await call(ROUTE,'POST',{ids:[String(saved.id),made.reliefId,'999999']}),'convert again');
 assert.equal(again.converted,0);
 assert.deepEqual(again.skippedCards.map(card=>[card.id,card.skip]),[[String(saved.id),'The card has no second operator.'],[made.reliefId,'The card has no second operator.'],['999999','This ELB card was not found.']]);
 assert.deepEqual({cards:await count(db,'mis_log_books'),audit:await count(db,'mis_vlb_batch_audit')},after);
 assert.deepEqual([(await call(ROUTE+'?from='+date+'&to='+date)).data.cards],[0],'no card with a second operator is left');
});

// The second operator's other cards are read from the table: the date of the card and the day before and after.
test('the tool judges a card against the second operator\'s other saved cards, and a card left out is not written',async t=>{
 const {db,ids,call,ok,batch,date,entry,split}=await closedBatch(t);
 const saved=ok(await entry('EX1',{employeeId:ids.alice,openingHmr:500,closingHmr:505}),'machine entry').record;
 await split(saved,{login:'bob',name:'Bob',code:'CM-2'},502);
 const own=ok(await entry('D1',{employeeId:ids.bob,openingHmr:900,closingHmr:904}),'the dozer, in his own name').record;
 ok(await call(batch+'/close','POST',{}),'close batch');
 const state=async()=>({cards:await count(db,'mis_log_books'),entries:await count(db,'mis_elb_batch_entries'),audit:await count(db,'mis_vlb_batch_audit'),card:await bookCard(db,saved.id)});
 const before=await state();
 const range=ROUTE+'?from='+date+'&to='+date;
 const dry=ok(await call(range),'dry run');
 assert.deepEqual([dry.cards,dry.toConvert,dry.notConverted,dry.changes],[1,0,1,[]]);
 const left=dry.skippedCards[0];
 assert.deepEqual([left.id,left.bookNo,left.site,left.door,left.date,left.shift,left.first.name,left.relief.name],[String(saved.id),saved.book_no,'Sasti OC','EX1',date,'Shift A','Alice','Bob']);
 assert.match(left.skip,new RegExp('card of his own in this shift \\('+own.book_no.replaceAll('/','\\/')+'\\)'));
 const refused=ok(await call(ROUTE,'POST',{ids:[String(saved.id)]}),'convert');
 assert.deepEqual([refused.asked,refused.converted,refused.changes],[1,0,[]]);
 assert.equal(refused.skippedCards[0].skip,left.skip);
 assert.deepEqual(await state(),before,'a card left out is not written');

 // A deleted card of his is no card. Then his cards around the date, as the table holds them.
 await db.query('UPDATE mis_log_books SET deleted_at=NOW() WHERE id=$1',[own.id]);
 assert.equal(ok(await call(range),'dry run').toConvert,1);
 const other=(bookDate,code,name)=>tableCard(db,ids.D1,{bookNo:'CAL/ELB/TEST/'+code+bookDate,bookDate,employeeId:Number(ids.bob),caliberId:'cm-2',code,name});
 const gone=id=>db.query('UPDATE mis_log_books SET deleted_at=NOW() WHERE id=$1',[id]);
 const reason=async()=>ok(await call(range),'dry run').skippedCards[0]?.skip||'';
 const sameDate=await other(date,'S2','Shift B');
 assert.match(await reason(),/card of his own in another shift of this date \(CAL\/ELB\/TEST\/S22026-11-06, Shift B\)/);
 await gone(sameDate);
 const dayBefore=await other('2026-11-05','S3','Shift C');
 assert.match(await reason(),/Shift C of the day before \(CAL\/ELB\/TEST\/S32026-11-05\)/);
 assert.match(ok(await call(ROUTE,'POST',{ids:[String(saved.id)]}),'convert').skippedCards[0].skip,/day before/);
 await gone(dayBefore);
 await other('2026-11-05','S2','Shift B');await other('2026-11-07','S1','Shift A');
 assert.equal(await reason(),'','his duty on the days around it, in shifts that do not meet this one, is no reason to wait');
 assert.equal(ok(await call(ROUTE,'POST',{ids:[String(saved.id)]}),'convert').converted,1);
});

test('a fault in the middle of a conversion leaves the card as it was: no relief card, no book number used',async t=>{
 const {db,ids,call,ok,batch,batchId,date,entry,split,state}=await closedBatch(t);
 const saved=ok(await entry('EX1',{employeeId:ids.alice,openingHmr:500,closingHmr:505}),'machine entry').record;
 await split(saved,{login:'bob',name:'Bob',code:'CM-2'},502);
 ok(await call(batch+'/close','POST',{}),'close batch');
 const read=async()=>({cards:await count(db,'mis_log_books'),entries:(await db.query('SELECT logbook_id::text AS id,snapshot FROM mis_elb_batch_entries ORDER BY logbook_id')).rows,audit:await count(db,'mis_vlb_batch_audit'),card:await bookCard(db,saved.id),
  counter:(await db.query("SELECT last_number FROM mis_log_book_counters WHERE book_type='equipment' AND book_date=$1",[date])).rows[0].last_number,
  fleet:(await db.query('SELECT logbook_id::text AS id FROM mis_vlb_batch_fleet WHERE batch_id=$1 AND asset_id=$2',[batchId,ids.EX1])).rows[0].id});
 const before=await read();
 // The last write of a conversion fails: everything before it in that card's transaction is undone.
 state.fail='UPDATE mis_vlb_batch_fleet SET logbook_id';
 const failed=ok(await call(ROUTE,'POST',{ids:[String(saved.id)]}),'convert');
 assert.deepEqual([failed.asked,failed.converted,failed.changes],[1,0,[]]);
 assert.deepEqual(failed.skippedCards,[{id:String(saved.id),skip:'Not converted, nothing written: made to fail'}]);
 assert.deepEqual(await read(),before);
 // Asked again, it converts, with the book number the failed attempt did not use.
 const applied=ok(await call(ROUTE,'POST',{ids:[String(saved.id)]}),'convert again');
 assert.equal(applied.converted,1);
 assert.equal(Number(applied.changes[0].reliefBookNo.slice(-3)),before.counter+1);
 assert.equal((await read()).cards,before.cards+1);
});

// A route under /api/admin is closed to an MIS administrator's separate MIS login unless it is listed in
// shared/mis-application-access.mjs (the BD hours repair was once left off that list).
test('an MIS administrator\'s separate MIS login may run the dry run and the conversion; nobody else may',async()=>{
 const {misRequestAllowed}=await import('../shared/mis-application-access.mjs');
 const misAdmin={role:'super',permissions:{separateMisCredentials:true,adminLevel:'admin',misDesktopAccess:'Users & employees | Reports'}};
 const siteUser={role:'user',permissions:{separateMisCredentials:true,misDesktopAccess:'Reports'}};
 assert.equal(misRequestAllowed(misAdmin,{path:ROUTE,method:'GET'}),true);
 assert.equal(misRequestAllowed(misAdmin,{path:ROUTE,method:'POST'}),true);
 assert.equal(misRequestAllowed(misAdmin,{path:ROUTE,method:'DELETE'}),false);
 assert.equal(misRequestAllowed(siteUser,{path:ROUTE,method:'GET'}),false);
 assert.equal(misRequestAllowed(siteUser,{path:ROUTE,method:'POST'}),false);
});

// Review, 5 Dec 2026. A check-first list must say what would stop a conversion before anyone asks for it.
test('the list says up front what would stop a conversion: an open batch, a day frozen by attendance approval, a login limited to some sites',async t=>{
 const {db,ids,call,ok,batch,date,entry,split}=await closedBatch(t);
 const saved=ok(await entry('EX1',{employeeId:ids.alice,openingHmr:500,closingHmr:505}),'machine entry').record;
 await split(saved,{login:'bob',name:'Bob',code:'CM-2'},502);
 const range=ROUTE+'?from='+date+'&to='+date,id=String(saved.id);
 const state=async()=>({cards:await count(db,'mis_log_books'),entries:await count(db,'mis_elb_batch_entries'),audit:await count(db,'mis_vlb_batch_audit'),card:await bookCard(db,saved.id)});
 // The batch is still open: there the site changes the card itself.
 const open=await state();
 let dry=ok(await call(range),'dry run');
 assert.deepEqual([dry.toConvert,dry.notConverted],[0,1]);assert.match(dry.skippedCards[0].skip,/batch of this card is not closed/);
 assert.match(ok(await call(ROUTE,'POST',{ids:[id]}),'convert').skippedCards[0].skip,/not closed/);
 assert.deepEqual(await state(),open);
 ok(await call(batch+'/close','POST',{}),'close batch');
 // Site HR approved the day: the database refuses every change of its cards until a Director reopens it with an OTP.
 await db.exec(ATTENDANCE_APPROVAL_SCHEMA);
 await db.query("INSERT INTO mis_attendance_locked_sites(site,book_date) VALUES('sasti oc',$1)",[date]);
 await assert.rejects(db.query('UPDATE mis_log_books SET data=data||$2::jsonb WHERE id=$1',[saved.id,'{"x":1}']),/frozen by attendance approval/,'the freeze this test sets is the one the database keeps');
 const closed=await state();
 dry=ok(await call(range),'dry run');
 assert.deepEqual([dry.cards,dry.toConvert,dry.notConverted,dry.frozen],[1,0,1,1]);
 const held=dry.skippedCards[0];
 assert.match(held.skip,/^Attendance of Sasti OC on 06-11-2026 is frozen by attendance approval.*Director/);
 assert.deepEqual([held.frozen,held.first.hours,held.relief.hours],[true,[5,2],3],'what it would write is still shown');
 const refused=ok(await call(ROUTE,'POST',{ids:[id]}),'convert');
 assert.deepEqual([refused.converted,refused.skippedCards[0].skip],[0,held.skip]);
 assert.deepEqual(await state(),closed);
 // A login limited to some sites does not see the second operator's cards at the other sites, so it may not run this.
 for(const [method,route,body] of [['GET',range],['POST',ROUTE,{ids:[id]}]]){const answer=await call(route,method,body,'siteadmin');assert.equal(answer.status,409,method);assert.match(answer.data.error,/every site/);}
 assert.deepEqual(await state(),closed);
 // Reopened by a Director, the card converts.
 await db.query('DELETE FROM mis_attendance_locked_sites');
 dry=ok(await call(range),'dry run');
 assert.deepEqual([dry.toConvert,dry.frozen],[1,0]);
 assert.equal(ok(await call(ROUTE,'POST',{ids:[id]}),'convert').converted,1);
});

// Review, 5 Dec 2026: the second operator's own card may be saved under the other prefix of his ID, with spaces, as the
// bare number, or under another line of the employee masters. It is his card all the same.
test('a card saved under another form of the second operator\'s ID, or another master line, is his card',async t=>{
 const {db,ids,call,ok,batch,date,entry,split}=await closedBatch(t);
 const saved=ok(await entry('EX1',{employeeId:ids.alice,openingHmr:500,closingHmr:505}),'machine entry').record;
 await split(saved,{login:'bob',name:'Bob',code:'CMPL202'},502);
 ok(await call(batch+'/close','POST',{}),'close batch');
 const range=ROUTE+'?from='+date+'&to='+date;
 assert.equal(ok(await call(range),'dry run').toConvert,1);
 for(const caliberId of ['CMLL202','cmll 202','202','CMPL-0202']){
  const own=await tableCard(db,ids.D1,{bookNo:'CAL/ELB/TEST/'+caliberId,bookDate:date,employeeId:987654,caliberId});
  const dry=ok(await call(range),'dry run');
  assert.equal(dry.toConvert,0,caliberId);assert.match(dry.skippedCards[0].skip,/card of his own in another shift of this date/,caliberId);
  await db.query('UPDATE mis_log_books SET deleted_at=NOW() WHERE id=$1',[own]);
 }
 // Another person's number is not his.
 await tableCard(db,ids.D1,{bookNo:'CAL/ELB/TEST/other',bookDate:date,employeeId:987655,caliberId:'CMLL2020'});
 assert.equal(ok(await call(range),'dry run').toConvert,1);
});

// Done after the batch closed, by an administrator: not part of the time the site took on its ELB stage.
test('the batch history names a conversion, outside the ELB stage the site worked',()=>{
 assert.equal(actionStage('second_operator_converted'),'Batch');
});

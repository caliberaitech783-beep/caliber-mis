import test from 'node:test';
import assert from 'node:assert/strict';
import {buildManpowerReport,manpowerCategoryCells,manpowerFilters,lockedSiteDays,pendingSiteDays,attendanceWindows,otHistoryWindows,otHistorySummary,otYearWindows,otDriverTally} from '../server/rules/manpower-report.mjs';
import {registerManpowerReports,otDateKey,otKeyParts,otKeyChange,otDayKey,OT_BUILDS_AT_ONCE} from '../server/routes/manpower-report-api.mjs';
import {linkVlbTripHandovers} from '../shared/vlb-trip-handover.mjs';
import {createTextCache} from '../server/services/attendance-answer-cache.mjs';
import {buildReportInWorker} from '../server/services/report-build-pool.mjs';
import {otDaysOf} from '../shared/final-roster.mjs';

const site='Sasti OC',date='2026-11-10';
const shifts=[['A','05:00','13:00'],['B','13:00','21:00'],['C','21:00','05:00']].map(([shiftCode,startTime,endTime],i)=>({id:String(31+i),site,shiftCode,shiftName:'Shift '+shiftCode,startTime,endTime,status:'Active'}));
const employees=[{id:'21',caliberId:'101',caliberCode:'CMLL101',name:'Driver One'},{id:'22',caliberId:'102',caliberCode:'CMLL102',name:'Driver One'}];
const assets=Array.from({length:10},(_,i)=>({id:String(i+1),door:'V'+(i+1),site,category:'Vehicle',group:'Tipper',make:'Volvo',model:'FMX'}));
function card(id=1,shift=1,patch={},extra={}){
 const data={bookDate:date,location:site,assetId:1,employeeId:21,caliberId:'101',employeeName:'Driver One',shiftId:30+shift,shiftName:'Shift '+['A','B','C'][shift-1],bookShiftCode:'S'+shift,masterShiftStart:shifts[shift-1].startTime,door:'V1',openingHmr:100,closingHmr:108,openingKmr:1000,closingKmr:1100,totalTrips:5,trips:[],...patch};
 return {id,book_no:'CARD-'+id,book_type:'vehicle',book_date:data.bookDate,site:data.location,asset_id:data.assetId,data,batches:[{id:'b'+shift,name:'BATCH-S'+shift,closed_at:'2026-11-11'}],...extra};
}
const report=(records,extra={})=>buildManpowerReport({records,assets,employees,shifts,filters:{from:date,to:date},...extra});
test('unassigned zero-trip attendance keeps the exact recorder for the final roster source trace',()=>{
 const entry={date,site:'sasti ob',shift:'S1',employee_id:21,asset_id:null,reason:'Rain',remarks:'Standby checked',recorded_by:'site.hr'};
 const attendance=[entry,{...entry,reason:'No work'}];
 const zero=report([],{attendance});
 assert.equal(zero.shiftAttendance.length,1);
 assert.equal(zero.shiftAttendance[0].status,'Present — 0 trips');
 assert.equal(zero.shiftAttendance[0].trips,0);
 assert.equal(zero.attendanceEquipment[0].recordedBy,'site.hr');
 assert.equal(zero.totals.savedRecords,0);
 const elb=card(3,1,{fleetTrips:5},{book_type:'equipment'});
 const both=report([card(),card(2,2),elb],{attendance});
 assert.equal(both.shiftAttendance.length,2);
 assert.equal(both.shiftAttendance[0].status,'Present — with trips');
 assert.equal(both.shiftAttendance[0].trips,5);
 assert.match(both.shiftAttendance[0].reason,/Rain/);
 assert.equal(report([elb],{attendance}).shiftAttendance[0].status,'Present — with trips');
});
test('a saved DLB entry becomes the drill operator duty used by the attendance sheet check',()=>{
 const dlb=card(91,1,{rigNo:'DR-1',operatorName:'Driver One',machineOpening:500,machineClosing:506,door:undefined,employeeName:undefined,openingHmr:undefined,closingHmr:undefined},{book_type:'dlb'});
 const drill={...assets[0],door:'DR-1',group:'Drill Machine'};
 const result=buildManpowerReport({records:[dlb],assets:[drill],employees,shifts,filters:{from:date,to:date},parts:'attendance'});
 assert.equal(result.otDuties.length,1);
 assert.deepEqual([result.otDuties[0].logBook,result.otDuties[0].employeeName,result.otDuties[0].doors],['DLB','Driver One','DR-1']);
});
test('ten Volvo vehicles count once each despite trip rows and repeated records',()=>{
 const records=assets.map((a,i)=>card(i+1,1,{assetId:a.id,door:a.door,employeeId:i%2?22:21,caliberId:i%2?'102':'101'}));
 const r=report([...records,records[0],card(100,1)]);
 assert.equal(r.summary[0].assets,10);assert.equal(r.summary[0].employees,2);assert.equal(r.totals.assets,10);assert.equal(r.totals.duties,2);assert.equal(r.exceptions.filter(e=>/Repeated|repeated/.test(e.reason)).length,2);
});
test('empty created batch supplies a selector, never fabricated assignments',()=>{
 const r=report([],{batches:[{id:'empty',name:'EMPTY BATCH',site,report_date:date}]});assert.equal(r.totals.assets,0);assert.equal(r.summary.length,0);assert.equal(r.options.batches[0].value,'empty');
});
test('Shift Performance steps (owner, 16 Nov 2026): each duty carries its site key and its machines\' equipment categories',()=>{
 const r=report([card(1,1),card(2,1,{assetId:2,door:'V2'})],{assets:[assets[0],{...assets[1],group:'WATER TANKER'}]});
 assert.equal(r.performance.length,1,'two vehicles in one shift stay one duty');
 assert.deepEqual([r.performance[0].siteKey,r.performance[0].categories],['sasti ob',['Tipper','Water Tanker']]);
 assert.ok(r.performance[0].employeeKey);
});

test('performance separates 8 and 7 hours; only OT combines to 15',()=>{
 const r=report([card(1,1),card(2,2,{closingHmr:107})]);assert.deepEqual(r.performance.map(d=>d.hours),[8,7]);assert.ok(r.performance.every(d=>!Object.hasOwn(d,'combinedHours')));assert.equal(r.ot[0].combinedHours,15);assert.equal(r.ot[0].severity,'red');assert.match(r.ot[0].shiftHours,/S1: 8.*S2: 7/);
});
test('S2 + S3 is red, S1 + S3 orange, all three red with priority',()=>{
 assert.equal(report([card(1,2),card(2,3)]).ot[0].severity,'red');assert.equal(report([card(1,1),card(2,3)]).ot[0].severity,'orange');const all=report([card(1,1),card(2,2),card(3,3)]);assert.equal(all.ot.length,1);assert.equal(all.ot[0].severity,'red');assert.match(all.ot[0].reason,/All three/);
});
test('S3 → next day S1 is red with zero scheduled gap',()=>{
 const r=report([card(1,3),card(2,1,{bookDate:'2026-11-11'})]);assert.equal(r.performance.length,1);assert.equal(r.ot.length,1);assert.equal(r.ot[0].severity,'red');assert.equal(r.ot[0].gaps,'0 h');assert.match(r.ot[0].schedule,/2026-11-11 05:00/);
});
test('a case is placed once, on the date and shift of its first duty',()=>{
 const start=cards=>{const [e]=report(cards).ot;return [e.startDate,e.startShift];};
 assert.deepEqual(start([card(1,1),card(2,2)]),[date,'S1']);assert.deepEqual(start([card(1,2),card(2,3)]),[date,'S2']);
 assert.deepEqual(start([card(1,1),card(2,3)]),[date,'S1'],'Shift A and Shift C sit under Shift A');
 assert.deepEqual(start([card(1,3),card(2,2),card(3,1)]),[date,'S1'],'all three shifts sit under Shift A');
 assert.deepEqual(start([card(1,3),card(2,1,{bookDate:'2026-11-11'})]),[date,'S3'],'an overnight pair sits under Shift C of the first day');
 assert.deepEqual(start([card(1,3,{bookDate:'2026-11-09'}),card(2,1)]),['2026-11-09','S3'],'also when the first day is the day before the selected dates');
});
test('left boundary includes previous-day S3 for selected-day S1',()=>{
 const r=report([card(1,3,{bookDate:'2026-11-09'}),card(2,1)]);assert.equal(r.ot[0].severity,'red');assert.match(r.ot[0].dates,/2026-11-09/);assert.equal(r.performance.length,1);
});
test('shift and batch filters cannot hide the other OT duty',()=>{
 const r=report([card(1,1),card(2,2)],{filters:{from:date,to:date,shift:'S1',batch:'b1'}});assert.equal(r.details.length,1);assert.equal(r.ot.length,1);assert.match(r.ot[0].shifts,/S1.*S2/);
});
test('same names with different employee IDs do not create OT',()=>{
 const r=report([card(1,1),card(2,2,{employeeId:22,caliberId:'102'})]);assert.equal(r.ot.length,0);assert.equal(r.totals.employees,2);
});
test('Employee ID and mapped Caliber ID resolve the same person',()=>{
 const r=report([card(1,1),card(2,2,{employeeId:21,caliberId:'CMLL101'})]);assert.equal(r.totals.employees,1);assert.equal(r.ot[0].severity,'red');
});
test('unresolved and conflicting identities remain visible and cannot create OT',()=>{
 const r=report([card(1,1),card(2,2,{employeeId:999,caliberId:'999',employeeName:'Driver One'}),card(3,3,{employeeId:21,caliberId:'102'})]);assert.equal(r.details.length,3);assert.equal(r.performance.length,1);assert.equal(r.ot.length,0);assert.equal(r.exceptions.filter(e=>/Employee ID/.test(e.reason)).length,2);
});
test('ambiguous identity mapping is excluded instead of choosing a name',()=>{
 const r=report([card()],{employees:[...employees,{id:'23',caliberId:'101',caliberCode:'OTHER101',name:'Other'}]});assert.equal(r.performance.length,0);assert.match(r.exceptions[0].reason,/ambiguous/);
});
test('Employee Master decides an ambiguous ID: an Employee Code or another list does not keep the card out (24 Nov 2026)',()=>{
 const aabid={id:'13503',caliberId:'CMPL9040',employeeId:'CMPL9040',caliberCode:'CMLL9040',employeeCode:'9040',name:'MD AABID ANSARI',sourceMaster:'Employee master'};
 const jashan={id:'13504',caliberId:'CMPLCMPL9040',employeeId:'CMPLCMPL9040',caliberCode:'',employeeCode:'CMPL9040',name:'JASHAN SINGH',sourceMaster:'Employee master'};
 const cardOf=(patch={})=>card(1,1,{employeeId:13503,caliberId:'CMPL9040',employeeName:'MD AABID ANSARI',...patch});
 // The Lalpeth line holds CMPL9040 only as its Employee Code: the card is Aabid's duty.
 const coded=report([cardOf()],{employees:[aabid,jashan]});
 assert.equal(coded.performance.length,1);assert.equal(coded.details[0].employeeName,'MD AABID ANSARI');
 assert.equal(coded.exceptions.filter(e=>/ambiguous/.test(e.reason)).length,0);
 // An ERP line of the same person with its Caliber ID written another way: Employee Master answers.
 const erp={id:'90001',caliberId:'CMPL9040',caliberCode:'CMPL9040',name:'MD AABID ANSARI',sourceMaster:'ERP Employee master'};
 const listed=report([cardOf()],{employees:[aabid,erp]});
 assert.equal(listed.performance.length,1);assert.equal(listed.exceptions.filter(e=>/ambiguous/.test(e.reason)).length,0);
 // A card linked to that ERP line counts as the Employee Master person.
 const linked=report([cardOf({employeeId:90001})],{employees:[aabid,erp]});
 assert.equal(linked.performance.length,1);assert.equal(linked.performance[0].caliberCode,'CMLL9040');
 // Two Employee Master lines with different Caliber IDs for one Employee ID stay ambiguous.
 const twice=report([cardOf()],{employees:[aabid,{...aabid,id:'13600',caliberCode:'CMLL19040'}]});
 assert.equal(twice.performance.length,0);assert.match(twice.exceptions[0].reason,/ambiguous/);
 // A person only in another list keeps the old check across every list.
 const other=report([card(1,1,{employeeId:91,caliberId:'CMPL555',employeeName:'X'})],{employees:[{id:'91',caliberId:'CMPL555',caliberCode:'CMLL555',name:'X',sourceMaster:'ERP Employee master'},{id:'92',caliberId:'CMPL555',caliberCode:'CMLL5550',name:'Y',sourceMaster:'C-Dir Employee master'}]});
 assert.equal(other.performance.length,0);assert.match(other.exceptions[0].reason,/ambiguous/);
});
test('a card saved with only an Employee ID finds its master by the written forms of that ID, as the one-by-one check did',()=>{
 const only=(caliberId,list=employees)=>report([card(1,1,{employeeId:undefined,caliberId})],{employees:list});
 for(const written of ['101','CMLL101','CMLL-101','cmll 101'])assert.equal(only(written).details[0].employeeName,'Driver One',written);
 // Owner, 24 Nov 2026: CMPL101 and CMLL101 are one person (HR Pulse writes CMPL), so CMPL101 finds the CMLL101 line.
 assert.equal(only('CMPL101').details[0].employeeName,'Driver One');
 assert.match(only('CMPL102',[employees[0]]).exceptions[0].reason,/cannot be resolved/,'another number stays unresolved');
 // The same person in two masters: the first master record in order is used.
 assert.equal(only('101',[{id:'41',caliberId:'101',caliberCode:'CMLL101',name:'Driver One (ERP)'},...employees]).details[0].employeeName,'Driver One (ERP)');
 // Two different people answering to the same written ID: nobody is picked.
 const two=only('101',[...employees,{id:'42',caliberId:'7',idNo:'101',name:'Someone Else'}]);
 assert.match(two.exceptions[0].reason,/cannot be resolved/);assert.equal(two.performance.length,0);
});
test('multiple vehicles in one shift form one duty and no OT',()=>{
 const r=report([card(1,1,{closingHmr:104}),card(2,1,{assetId:2,door:'V2',closingHmr:103})]);assert.equal(r.performance.length,1);assert.equal(r.performance[0].hours,7);assert.equal(r.ot.length,0);assert.equal(r.totals.assets,2);
});
test('multiple nonoverlapping cards aggregate in the same duty',()=>{
 const r=report([card(1,1,{closingHmr:103}),card(2,1,{openingHmr:103,closingHmr:107,openingKmr:1100,closingKmr:1200})]);assert.equal(r.performance[0].hours,7);assert.equal(r.performance[0].trips,10);assert.equal(r.totals.duties,1);assert.equal(r.summary[0].assets,1);
});
test('overlapping meters do not inflate performance totals',()=>{
 const r=report([card(1,1,{closingHmr:105}),card(2,1,{openingHmr:103,closingHmr:108})]);assert.equal(r.performance[0].hours,null);assert.equal(r.performance[0].trips,null);assert.ok(r.exceptions.some(e=>/Overlapping/.test(e.reason)));
});
test('effective shift revisions override default schedules; real gaps are not red',()=>{
 const revised=[...shifts,{...shifts[1],id:'40',effectiveFrom:'2026-11-01',startTime:'14:00',endTime:'22:00'}];
 const r=report([card(1,1),card(2,2,{masterShiftStart:'14:00'})],{shifts:revised});assert.equal(r.ot[0].severity,'review');assert.equal(r.ot[0].gaps,'1 h');
});
test('missing, ambiguous and inconsistent schedule data stays in review',()=>{
 assert.equal(report([card(1,1),card(2,2)],{shifts:[]}).ot[0].severity,'review');
 const ambiguous=[...shifts,{...shifts[1],id:'40',startTime:'14:00'}];assert.equal(report([card(1,1),card(2,2)],{shifts:ambiguous}).ot[0].severity,'review');
 assert.equal(report([card(1,1),card(2,2,{masterShiftStart:'14:00'})]).ot[0].severity,'review');
});
test('unknown day/night patterns require review rather than inventing approved colours',()=>{
 const day=card(1,1,{shiftName:'Day',bookShiftCode:'D',shiftId:40}),night=card(2,1,{shiftName:'Night',bookShiftCode:'N',shiftId:41});
 assert.equal(report([day,night],{shifts:[]}).ot[0].severity,'review');
});
test('deleted, historical and out-of-context cards are excluded',()=>{
 const r=report([card(1,1,{}, {deleted_at:'2026-11-11'}),card(2,1,{bookDate:'2026-10-31'}),card(3,1,{bookDate:'2026-11-20'})]);assert.equal(r.details.length,0);assert.equal(r.performance.length,0);
});
test('numeric model codes and missing masters are explicit exceptions',()=>{
 const r=report([card()],{assets:[{...assets[0],model:'147'}]});assert.match(r.details[0].model,/Unresolved model code 147/);assert.ok(r.exceptions.some(e=>/no name mapping/.test(e.reason)));assert.equal(report([card()],{assets:[]}).summary.length,0);
});
test('saved site/date and shift conflicts cannot enter official totals',()=>{
 const a=card(1,1,{}, {site:'Jayant OC'}),b=card(2,1,{shiftName:'Shift B'});const r=report([a,b]);assert.equal(r.totals.duties,0);assert.equal(r.summary.length,0);assert.equal(r.details.length,2);
});
test('zero readings remain zero; missing hours remain unavailable',()=>{
 const r=report([card(1,1,{openingHmr:0,closingHmr:0}),card(2,2,{closingHmr:null})]);assert.equal(r.performance[0].hours,0);assert.equal(r.performance[1].hours,null);assert.equal(r.ot[0].combinedHours,null);
});
test('range validation includes calendar dates, cutoff, length and query types',()=>{
 for(const q of [{from:'2026-11-31',to:'2026-11-31'},{from:'2026-10-31',to:date},{from:date,to:'2026-12-11'},{from:date,to:date,site:['Sasti']}])assert.throws(()=>manpowerFilters(q),e=>e.status===400);
 assert.equal(manpowerFilters({from:'2026-11-01',to:'2026-11-30'}).contextFrom,'2026-11-01');
});

// Every shift of both sites locked from 1 to 17 Nov; a test may reopen some (`open`: "site|date|S3" keys).
const lockedBatches=(open=[])=>Array.from({length:17},(_,i)=>'2026-11-'+String(i+1).padStart(2,'0')).flatMap(day=>[site,'Jayant OC'].flatMap(name=>['S1','S2','S3'].map(shift=>{
 const k=[name,day,shift].join('|');return {id:k,name:'BATCH '+k,site:name,report_date:day,shift,stage:open.includes(k)?'vlb_open':'closed',closed_at:open.includes(k)?null:day+'T23:00:00Z'};})));
// The card signature read of the stored locked days: count, id sum and revision sum per card site and date.
const signatureRows=(cards,[from,to,sites])=>{const out=new Map();for(const c of cards){if(c.book_date<from||c.book_date>to||sites&&!sites.includes(c.site))continue;const k=c.site+'|'+c.book_date,row=out.get(k)||{site:c.site,date:c.book_date,n:0,ids:0,revs:0};row.n++;row.ids+=Number(c.id);row.revs+=Number(c.revision||1);out.set(k,row);}return [...out.values()].map(r=>({...r,ids:String(r.ids),revs:String(r.revs)}));};
function apiHarness(scope={sites:['sasti ob']},cards=[card()],{batches=[],answerCache=createTextCache(),today='2026-11-12',builds=[],more={}}={}){
 const handlers={};const calls=[];let released=false;const client={async query(sql,args){calls.push({sql,args});if(sql.includes('GROUP BY c.site,c.book_date')){const out=new Map();for(const c of cards){if(!args[0].some((name,i)=>name===c.site&&args[1][i]===c.book_date))continue;const k=c.site+'|'+c.book_date;if(!out.has(k))out.set(k,{site:c.site,date:c.book_date,list:[]});out.get(k).list.push({...c,data:Object.fromEntries(Object.entries(c.data).filter(([k])=>args[4].includes(k)))});}return {rows:[...out.values()].map(d=>({site:d.site,date:d.date,n:d.list.length,cards:JSON.stringify(d.list.sort((a,b)=>Number(a.id)-Number(b.id)))}))};}if(sql.startsWith('SELECT DISTINCT site'))return {rows:[{site},{site:'Jayant OC'}]};if(sql.includes('GROUP BY site,book_date'))return {rows:signatureRows(cards,args)};if(sql.includes('AS cards_json'))return {rows:[{card_count:cards.length,cards_json:JSON.stringify(cards.map(c=>({...c,data:Object.fromEntries(Object.entries(c.data).filter(([k])=>args[3].includes(k)))})))}]};if(sql.includes('json_agg(c ORDER BY')){const day=cards.filter(c=>args[0].some((name,i)=>name===c.site&&args[1][i]===c.book_date));return {rows:[{n:day.length,cards:JSON.stringify(day)}]};}if(sql.startsWith("SELECT json_build_object('assets'"))return {rows:[{masters:JSON.stringify({assets:assets.map(a=>({...a,id:String(a.id)})),employees:employees.map(e=>({...e,id:String(e.id)})),shifts:shifts.map(x=>({...x,id:String(x.id)}))})}]};if(sql.startsWith('SELECT id,record_data FROM master_records'))return {rows:shifts.map(record_data=>({id:record_data.id,record_data}))};if(sql.includes('SELECT l.id')&&sql.includes('unnest('))return {rows:cards.filter(c=>args[0].some((name,i)=>name===c.site&&args[1][i]===c.book_date))};if(sql.includes('SELECT l.id'))return {rows:Array.isArray(args?.[3])?cards.map(c=>({...c,data:Object.fromEntries(Object.entries(c.data).filter(([k])=>args[3].includes(k)))})):cards};if(sql.includes('FROM mis_vlb_batches'))return {rows:typeof batches==='function'?batches():batches};if(sql.startsWith('SELECT id,master_name'))return {rows:[...assets.map(record_data=>({id:record_data.id,master_name:'Equipment master',record_data})),...employees.map(record_data=>({id:record_data.id,master_name:'Employee master',record_data})),...shifts.map(record_data=>({id:record_data.id,master_name:'Shift Master',record_data}))]};return {rows:[]};},release(){released=true;}};
 const protect=[()=>{},()=>{},()=>{}];const api=registerManpowerReports({get(path,...steps){if(path==='/api/integrations/hr/attendance')assert.equal(steps.length,2);else assert.deepEqual(steps.slice(0,3),protect);handlers[path]=steps.at(-1);}},{pool:{connect:async()=>client},protect,ensureBooks:async()=>{},withHandovers:async(_,rows)=>rows,today:()=>today,answerCache,keep:false,...more,buildInWorker:(task,input)=>{builds.push(task);return (more.watchBuild||buildReportInWorker)(task,input);}});
 return {calls,builds,client,hrFeedDays:api.hrFeedDays,attendanceRead:api.attendanceRead,warm:api.warm,kept:api.kept,async run(query={from:date,to:date},path='/api/reports/manpower'){let result,status=200;const headers={};await handlers[path]({query,logBookScope:scope},{set(k,v){headers[k]=v;return this;},status(s){status=s;return this;},type(t){headers['Content-Type']=t;return this;},send(text){result=JSON.parse(text);},json(value){result=value;}},e=>{throw e;});return {result,status,headers,released};}};
}
test('API uses scope, excludes deleted cards, and reads one private consistent snapshot',async()=>{
 const h=apiHarness(),r=await h.run();assert.equal(r.status,200);assert.equal(r.result.totals.assets,1);assert.equal(r.headers['Cache-Control'],'private, no-store');assert.equal(r.released,true);assert.match(h.calls[0].sql,/REPEATABLE READ READ ONLY/);const query=h.calls.find(c=>c.sql.includes('SELECT l.id'));assert.deepEqual(query.args[2],[site]);assert.match(query.sql,/l.deleted_at IS NULL/);assert.match(query.sql,/b.deleted_at IS NULL/);assert.ok(query.sql.includes("l.book_type IN ('vehicle','equipment','lmv')"),'LMV books are read for the OT view');assert.equal(h.calls.at(-1).sql,'COMMIT');assert.ok(!JSON.stringify(r.result).includes('record_data'));
});
test('attendance API reads slim card fields and returns the register duties of the full report',async()=>{
 const split=card(2,2,{operatorSplit:{secondOperatorId:22,secondOperatorCaliberId:'102'},trips:[{tripCount:3,loadingTime:'06:10',unloadingTime:'06:40'}]});
 const cards=[card(1,1),split],h=apiHarness({sites:null},cards,{batches:lockedBatches()}),r=await h.run({from:date,to:date,view:'attendance'},'/api/reports/manpower/attendance');
 assert.equal(r.status,200);assert.equal(r.released,true);assert.equal(r.headers['Cache-Control'],'private, no-store');
 const read=h.calls.find(c=>c.sql.includes('SELECT l.id'));
 assert.ok(read.sql.includes('FROM jsonb_each(l.data) AS field WHERE field.key=ANY($5::text[])'),'only the listed card fields are read');assert.doesNotMatch(read.sql,/mis_vlb_batch_entries/,'no batch list per card');
 for(const field of ['trips','operatorSplit','fleetTrips','employeeId','closingHmr'])assert.ok(read.args[4].includes(field),field);
 assert.equal(h.calls.find(c=>c.sql.includes('GROUP BY site,book_date')).args[2],null,'an all-sites login reads every site');assert.equal(h.calls.at(-1).sql,'COMMIT');
 const full=report(linkVlbTripHandovers(cards)),fields=Object.keys(r.result.otDuties[0]);
 assert.deepEqual(r.result.otDuties,full.otDuties.map(d=>Object.fromEntries(fields.map(k=>[k,d[k]]))));
 assert.equal(r.result.otDuties[1].trips,3,'trip count from the card rows');
 assert.ok(!('details' in r.result)&&!('performance' in r.result)&&!('fleetWork' in r.result),'tables of other views are not sent');
 assert.deepEqual(r.result.attendanceEquipment.map(p=>[p.employeeId,p.shift,p.actual]),[['102','S2',true]],'only the second operator, whom no duty line holds');
 assert.ok(Array.isArray(r.result.attendanceShifts)&&Array.isArray(r.result.otSites)&&Array.isArray(r.result.notes));
 assert.equal((await h.run({from:'bad',to:date},'/api/reports/manpower/attendance')).status,400);
});
test('attendance over a month is read a week at a time and joins to the same register as one build',async()=>{
 // 16 Nov 2026: Attendance Month-wise for every site from 1 to 16 Nov passed 50,000 cards in one read and stopped.
 const on=(id,day,shift,patch={})=>card(id,shift,{bookDate:day,...patch});
 const cards=[on(1,'2026-11-02',1),on(2,'2026-11-07',3),on(3,'2026-11-08',1),on(4,'2026-11-10',2),on(5,'2026-11-16',1,{employeeId:22,caliberId:'102'})];
 const range={from:'2026-11-01',to:'2026-11-16'},one=buildManpowerReport({records:linkVlbTripHandovers(cards),assets,employees,shifts,filters:manpowerFilters(range),parts:'attendance',batches:lockedBatches(),lockedOnly:true});
 assert.ok(one.ot.some(e=>e.dutyDates.includes('2026-11-07')&&e.dutyDates.includes('2026-11-08')),'the fixture has an OT case across the week edge');
 const h=apiHarness({sites:null},cards,{batches:lockedBatches()}),r=await h.run({...range,view:'attendance'},'/api/reports/manpower/attendance');
 assert.equal(r.status,200);assert.equal(r.released,true);
 // Only saved, locked days are read: each week's cards with its adjoining days (2, 7, 8 · 7, 8, 10 · 16).
 assert.deepEqual(h.calls.filter(c=>c.sql.includes('SELECT l.id')).map(c=>[c.args[2],c.args[3]]),[['2026-11-02','2026-11-08'],['2026-11-07','2026-11-10'],['2026-11-16','2026-11-16']],'three weeks, each with its adjoining days');
 assert.equal(h.calls.at(-1).sql,'COMMIT');
 const fields=Object.keys(r.result.otDuties[0]);
 assert.deepEqual(r.result.otDuties,one.otDuties.map(d=>Object.fromEntries(fields.map(k=>[k,d[k]]))));
 assert.deepEqual(r.result.attendanceShifts,one.attendanceShifts);assert.deepEqual(r.result.otSites,one.otSites);assert.deepEqual(r.result.attendanceSites,one.attendanceSites);
 assert.deepEqual(r.result.filters,manpowerFilters(range));
 const hr=await h.run(range,'/api/integrations/hr/attendance');
 assert.deepEqual(hr.result.ot,one.ot.map(e=>({site:e.site,siteKey:e.siteKey,employeeId:e.employeeId,schedule:e.schedule})),'an OT case across the week edge is sent once');
});
test('OT & Multiple Duties over a month is read a week at a time and matches one build of every saved card',async()=>{
 // 17 Nov 2026: dashboard Sr 5 OT & Multiple Duties for every site from 1 to 16 Nov passed 50,000 cards in one read and stopped.
 const on=(id,day,shift,patch={})=>card(id,shift,{bookDate:day,...patch});
 const cards=[on(1,'2026-11-02',1),on(2,'2026-11-07',3),on(3,'2026-11-08',1),on(4,'2026-11-10',2),on(5,'2026-11-16',1,{employeeId:22,caliberId:'102'})];
 // 8 Nov Shift A is still open: the OT view counts every saved card, as it did before.
 const range={from:'2026-11-01',to:'2026-11-16'},batches=lockedBatches([site+'|2026-11-08|S1']);
 const one=buildManpowerReport({records:linkVlbTripHandovers(cards),assets,employees,shifts,filters:manpowerFilters(range),batches});
 assert.ok(one.ot.some(e=>e.dutyDates.includes('2026-11-07')&&e.dutyDates.includes('2026-11-08')),'the fixture has an OT case across the week edge, into an open shift');
 const h=apiHarness({sites:null},cards,{batches}),r=await h.run({...range,site:'',shift:'',batch:'',employee:'',asset:'',view:'ot'});
 assert.equal(r.status,200);assert.equal(r.released,true);assert.equal(h.calls.at(-1).sql,'COMMIT');
 const reads=h.calls.filter(c=>c.sql.includes('SELECT l.id'));
 // Today is 12 Nov in the harness: whole weeks up to 10 Nov (they can be kept), then 11 to 16 Nov, each with its adjoining days.
 // 29 Nov 2026 (kept date by date): the dates to build are read a week at a time from the first one, 1 to 7, 8 to 14 and 15 to 16 Nov.
 assert.deepEqual(reads.map(c=>[c.args[0],c.args[1]]),[['2026-11-01','2026-11-08'],['2026-11-07','2026-11-15'],['2026-11-14','2026-11-17']],'three builds of at most a week, each with its adjoining days');
 for(const c of reads){assert.match(c.sql,/mis_vlb_batch_entries/,'each card comes with its batches');assert.ok(!c.sql.includes("l.data-'manualAttachments'"),'only the duty fields are read');}
 assert.deepEqual(r.result.ot,one.ot,'an OT case across the week edge is listed once');
 assert.deepEqual(r.result.otDuties,one.otDuties);assert.deepEqual(r.result.otSites,one.otSites);assert.deepEqual(r.result.exceptions,one.exceptions);
 assert.deepEqual(r.result.options.employees,one.options.employees);assert.deepEqual(r.result.options.assets,one.options.assets);assert.deepEqual(r.result.options.sites,one.options.sites);
 assert.deepEqual(r.result.filters,manpowerFilters(range));
 const tooMany=apiHarness({sites:null},Array.from({length:50001},(_,i)=>on(i+1,'2026-11-02',1)),{batches});
 const stop=await tooMany.run({...range,view:'ot'});assert.equal(stop.status,400);assert.match(stop.result.error,/One week of saved cards is too large/);
});
test('OT & Multiple Duties keeps every date: a repeat open builds nothing, a change builds the three dates beside it again, a shift end builds its date again',async()=>{
 // 29 Nov 2026: dashboard Sr 3 for 1 to 29 Nov of every site took 240 s on live; Azure ends a request at 230 s.
 const on=(id,day,shift,patch={})=>card(id,shift,{bookDate:day,...patch});
 const cards=[on(1,'2026-11-02',1),on(2,'2026-11-07',3),on(3,'2026-11-08',1),on(4,'2026-11-10',2),on(5,'2026-11-16',1,{employeeId:22,caliberId:'102'})];
 const range={from:'2026-11-01',to:'2026-11-16',site:'',shift:'',batch:'',employee:'',asset:'',view:'ot'},batches=lockedBatches([site+'|2026-11-08|S1']);
 // The read's time: 14:00 on 16 Nov, the last date asked (Shift A has ended, Shift B has not).
 let now=Date.parse('2026-11-16T14:00:00+05:30');
 const one=buildManpowerReport({records:linkVlbTripHandovers(cards),assets,employees,shifts,filters:manpowerFilters(range),batches,now});
 let marks=[];
 const builds=[],h=apiHarness({sites:null},cards,{batches,builds,more:{clock:()=>now}}),plain=h.client.query;
 h.client.query=async(sql,args)=>sql.includes('string_agg(e.logbook_id')?{rows:marks}:plain.call(h.client,sql,args);
 // weekBuilds: builds of dates next to each other, at most a week of them in one build (29 Nov 2026: kept date by date).
 const weekBuilds=()=>builds.filter(t=>t==='manpower-ot-days').length,cardReads=()=>h.calls.filter(c=>c.sql.includes('SELECT l.id')).length;
 const cardRanges=()=>h.calls.filter(c=>c.sql.includes('SELECT l.id')).map(c=>[c.args[0],c.args[1]]);
 const first=await h.run(range);
 assert.equal(first.status,200);assert.equal(weekBuilds(),3);assert.ok(first.headers['Server-Timing'].includes('build;dur='),'the steps go out with the answer');
 const same=r=>{assert.deepEqual(r.ot,one.ot);assert.deepEqual(r.otDuties,one.otDuties);assert.deepEqual(r.otSites,one.otSites);assert.deepEqual(r.exceptions,one.exceptions);assert.deepEqual(r.attendanceShifts,one.attendanceShifts);assert.deepEqual(r.options.employees,one.options.employees);assert.deepEqual(r.options.sites,one.options.sites);};
 same(first.result);
 // Again: every date is kept, today and yesterday too (4 Dec 2026, Stage 2): nothing is read or built.
 const reads=cardReads(),again=await h.run(range);
 assert.equal(weekBuilds(),3,'no date is built again');assert.equal(cardReads(),reads,'no card is read');
 assert.deepEqual({...again.result,generatedAt:''},{...first.result,generatedAt:''},'the same answer from kept dates');
 // A card of 8 Nov edited (its revision moves): 7, 8 and 9 Nov read it (as their own date or the day beside it) and are
 // built again, in one build; 1 to 6 Nov and 10 Nov stay kept. Before, two whole weeks were built again.
 cards[2]={...cards[2],revision:2,data:{...cards[2].data,employeeId:22,caliberId:'102'}};
 const before=cardRanges().length,edited=await h.run(range);
 assert.equal(weekBuilds(),4,'7 to 9 Nov in one build');
 assert.deepEqual(cardRanges().slice(before),[['2026-11-06','2026-11-10']]);
 const moved=buildManpowerReport({records:linkVlbTripHandovers(cards),assets,employees,shifts,filters:manpowerFilters(range),batches,now});
 assert.deepEqual(edited.result.ot,moved.ot,'the edit is in the answer');assert.notDeepEqual(moved.ot,one.ot,'the edit changes the OT cases');
 // A card moved to another batch, a batch locked, or a master changed builds the weeks it touches again.
 marks=[{site,date:'2026-11-02',mark:'moved'}];await h.run(range);assert.equal(weekBuilds(),5,'a card in another batch: 1 to 3 Nov again');
 batches.find(b=>b.report_date==='2026-11-08'&&b.site===site&&b.shift==='S1').closed_at='2026-11-09T01:00:00Z';await h.run(range);assert.equal(weekBuilds(),6,'a batch locked on 8 Nov: 7 to 9 Nov again');
 await h.run(range);assert.equal(weekBuilds(),6,'unchanged again: nothing is built');
 // 21:30: Shift B of 16 Nov has ended. Only 16 Nov is built again, and it now shows Shift B as due, as a build at 21:30 does.
 now=Date.parse('2026-11-16T21:30:00+05:30');
 const late=await h.run(range);assert.equal(weekBuilds(),7,'today alone is built again after a shift end');
 const atLate=buildManpowerReport({records:linkVlbTripHandovers(cards),assets,employees,shifts,filters:manpowerFilters(range),batches,now});
 assert.deepEqual(late.result.attendanceShifts,atLate.attendanceShifts);assert.deepEqual(late.result.ot,atLate.ot);
 assert.notDeepEqual(late.result.attendanceShifts,edited.result.attendanceShifts,'the shift that ended is no longer "not due"');
 // Another login's sites never use this login's weeks, even with one store.
 const store=createTextCache(),otherBuilds=[],all=apiHarness({sites:null},cards,{batches,answerCache:store}),one_site=apiHarness({sites:[site]},cards,{batches,answerCache:store,builds:otherBuilds});
 await all.run(range);await one_site.run(range);assert.equal(otherBuilds.filter(t=>t==='manpower-ot-days').length,3,'its own dates');
});
test('OT open days: only the site-days that changed are read again, the builds run two at a time, the answer is the same',async()=>{
 const on=(id,day,shift,patch={})=>card(id,shift,{bookDate:day,...patch});
 const cards=[on(1,'2026-11-02',1),on(2,'2026-11-07',3),on(3,'2026-11-08',1),on(4,'2026-11-10',2),on(5,'2026-11-16',1,{employeeId:22,caliberId:'102'}),on(6,'2026-11-12',2,{location:'Jayant OC'})];
 const range={from:'2026-11-01',to:'2026-11-16',site:'',shift:'',batch:'',employee:'',asset:'',view:'ot'},batches=lockedBatches([site+'|2026-11-08|S1']);
 const direct=()=>buildManpowerReport({records:linkVlbTripHandovers(cards),assets,employees,shifts,filters:manpowerFilters(range),batches});
 let running=0,most=0;
 const watchBuild=async(task,input)=>{if(task!=='manpower-ot-days')return buildReportInWorker(task,input);running++;most=Math.max(most,running);await new Promise(r=>setTimeout(r,30));try{return await buildReportInWorker(task,input);}finally{running--;}};
 const otDays=createTextCache(),builds=[],h=apiHarness({sites:null},cards,{batches,builds,more:{otDays,watchBuild}});
 const dayReads=()=>h.calls.filter(c=>c.sql.includes('GROUP BY c.site,c.book_date')).map(c=>c.args[0].map((s,i)=>s+'|'+c.args[1][i]).sort());
 const same=r=>{const one=direct();assert.deepEqual(r.ot,one.ot);assert.deepEqual(r.otDuties,one.otDuties);assert.deepEqual(r.otSites,one.otSites);assert.deepEqual(r.exceptions,one.exceptions);assert.deepEqual(r.attendanceShifts,one.attendanceShifts);};
 const first=await h.run(range);
 assert.equal(first.status,200);same(first.result);
 assert.ok(!h.calls.some(c=>c.sql.includes('AS cards_json')),'no whole-week card read');
 assert.ok(most<=OT_BUILDS_AT_ONCE&&most===2,'two weeks build at once, never more');
 // Each saved site-day is read once, though the weeks share the day on either side.
 const once=dayReads().flat();assert.equal(new Set(once).size,once.length,'no site-day read twice');assert.equal(otDays.stats().entries,once.length);
 // Again, nothing changed: every date is kept, nothing is read or built.
 const before=dayReads().length,again=await h.run(range);
 assert.equal(dayReads().length,before,'no site-day read');assert.deepEqual({...again.result,generatedAt:''},{...first.result,generatedAt:''});
 assert.doesNotMatch(again.headers['Server-Timing'],/cards;dur=/);
 // A card of 8 Nov edited: only Sasti OC on 8 Nov is read again; both weeks that use it are built again and show the edit.
 cards[2]={...cards[2],revision:2,data:{...cards[2].data,employeeId:22,caliberId:'102'}};
 const edited=await h.run(range);
 assert.deepEqual(dayReads().at(-1),[site+'|2026-11-08']);assert.equal(dayReads().length,before+1);same(edited.result);
 // A card moved to another batch (its batch links change) reads that site-day again.
 const plain=h.client.query;h.client.query=async(sql,args)=>sql.includes('string_agg(e.logbook_id')?{rows:[{site,date:'2026-11-10',mark:'moved'}]}:plain.call(h.client,sql,args);
 await h.run(range);assert.deepEqual(dayReads().at(-1),[site+'|2026-11-10']);
 // The key of a site-day changes with its fingerprint, its batch links and the fields read.
 const day={site,date:'2026-11-08',signature:'1:3:1|'};
 assert.notEqual(otDayKey(day,'',['a']),otDayKey({...day,signature:'1:3:2|'},'',['a']));
 assert.notEqual(otDayKey(day,'',['a']),otDayKey(day,'x',['a']));assert.notEqual(otDayKey(day,'',['a']),otDayKey(day,'',['b']));
});
test('OT date key: the same lines in any order give one key, any change gives another',()=>{
 const base={scopeSites:['b','a'],sites:null,range:manpowerFilters({from:'2026-11-05',to:'2026-11-05'}),mastersKey:'m',batches:[{id:'2'},{id:'1'}],days:[['s','2026-11-05','x',''],['t','2026-11-04','y','']],entries:[],changes:[]};
 assert.match(otDateKey(base),/^[0-9a-f]{64}$/);
 assert.equal(otDateKey(base),otDateKey({...base,scopeSites:['a','b'],batches:[{id:'1'},{id:'2'}],days:[...base.days].reverse()}));
 for(const change of [{mastersKey:'n'},{days:[['s','2026-11-05','z',''],base.days[1]]},{days:[['s','2026-11-05','x','moved'],base.days[1]]},{sites:['s']},{range:manpowerFilters({from:'2026-11-05',to:'2026-11-05',shift:'S1'})},{range:manpowerFilters({from:'2026-11-06',to:'2026-11-06'})},{entries:[{date:'2026-11-05',employee_id:1}]},{changes:[{id:'c1'}]}])assert.notEqual(otDateKey(base),otDateKey({...base,...change}),JSON.stringify(change));
});
// Owner, 29 Nov 2026: a finished week was built again on two opens 90 seconds apart and nothing outside the server could
// say why. The read now names what changed, by date and number of sites (no site is named on the health page).
test('a date built again says what changed in its key',()=>{
 const parts=(patch={})=>otKeyParts({mastersKey:'m',batches:[{id:'1',closure_revision:1}],entries:[],changes:[],days:[['Sasti OC','2026-11-05','3:6:3|b1@1',''],['Majri OC','2026-11-05','2:9:2|b7@1',''],['Sasti OC','2026-11-06','1:4:1|b2@1','']],...patch});
 const days=(...lines)=>({days:lines});
 assert.deepEqual(otKeyChange(parts(),parts()),['no longer kept (time or room)']);
 assert.deepEqual(otKeyChange(parts(),parts(days(['Sasti OC','2026-11-05','3:6:4|b1@1',''],['Majri OC','2026-11-05','3:19:3|b7@1',''],['Sasti OC','2026-11-06','1:4:1|b2@1','']))),['cards saved or corrected 2026-11-05 (2 sites)']);
 assert.deepEqual(otKeyChange(parts(),parts({batches:[{id:'1',closure_revision:2}],...days(['Sasti OC','2026-11-05','3:6:3|b1@2',''],['Majri OC','2026-11-05','2:9:2|b7@1',''],['Sasti OC','2026-11-06','1:4:1|b2@1',''])})),['a batch locked or reopened 2026-11-05 (1 site)']);
 assert.deepEqual(otKeyChange(parts(),parts(days(['Sasti OC','2026-11-05','3:6:3|b1@1','moved'],['Majri OC','2026-11-05','2:9:2|b7@1',''],['Sasti OC','2026-11-06','1:4:1|b2@1','']))),['cards moved between batches 2026-11-05 (1 site)']);
 assert.deepEqual(otKeyChange(parts(),parts(days(['Sasti OC','2026-11-05','3:6:3|b1@1',''],['Majri OC','2026-11-05','2:9:2|b7@1','']))),['cards saved or corrected 2026-11-06 (1 site)'],'the first or the last card of a site-day');
 assert.deepEqual(otKeyChange(parts(),parts({batches:[{id:'1',closure_revision:1,name:'renamed'}]})),['a batch changed']);
 assert.deepEqual(otKeyChange(parts(),parts({mastersKey:'n',entries:[{id:1}],changes:[{id:'c'}]})),['a master changed','zero-trip entries changed','HR Pulse absences changed']);
 assert.ok(!JSON.stringify(otKeyChange(parts(),parts(days(['Sasti OC','2026-11-05','9:9:9|',''])))).includes('Sasti'),'no site name');
});
// Stage 2 of "every report ready at 4 a.m." (4 Dec 2026): the four Manpower views keep their weeks by a key made of
// everything a week is built from, as the attendance register does.
test('the Manpower views keep their weeks: a repeat open builds none, a changed card or a shift end builds only its week again',async()=>{
 const on=(id,day,shift,patch={})=>card(id,shift,{bookDate:day,...patch});
 const cards=[on(1,'2026-11-02',1),on(2,'2026-11-07',3),on(3,'2026-11-08',1),on(4,'2026-11-10',2),on(5,'2026-11-16',1,{employeeId:22,caliberId:'102'})];
 const range={from:'2026-11-01',to:'2026-11-16',site:'',shift:'',batch:'',employee:'',asset:'',view:'equipment'};
 // Shift B and C of 16 Nov at Sasti have no batch yet: whether they are due depends on the clock.
 const batches=lockedBatches().filter(b=>!(b.report_date==='2026-11-16'&&b.site===site&&b.shift!=='S1'));
 let now=Date.parse('2026-11-16T14:00:00+05:30');
 const direct=()=>buildManpowerReport({records:linkVlbTripHandovers(cards),assets,employees,shifts,filters:manpowerFilters(range),batches,now});
 const builds=[],h=apiHarness({sites:null},cards,{batches,builds,more:{clock:()=>now}});
 const weekBuilds=()=>builds.filter(t=>t==='manpower-view-week').length;
 const same=r=>{const one=direct();assert.deepEqual(r.attendanceEquipment,one.attendanceEquipment);assert.deepEqual(r.attendanceShifts,one.attendanceShifts);assert.deepEqual(r.totals,one.totals);};
 const first=await h.run(range);assert.equal(first.status,200,JSON.stringify(first.result));same(first.result);assert.equal(weekBuilds(),3);
 const again=await h.run(range);assert.equal(weekBuilds(),3,'a repeat open builds no week');
 assert.deepEqual({...again.result,generatedAt:''},{...first.result,generatedAt:''});
 // A card of 2 Nov edited: only the first week (1 to 7 Nov, with 31 Oct and 8 Nov beside it) has it.
 cards[0]={...cards[0],revision:2,data:{...cards[0].data,closingHmr:109}};
 same((await h.run(range)).result);assert.equal(weekBuilds(),4,'only the week of 2 Nov is built again');
 // 21:30 on 16 Nov: Shift B of the 16th has ended with no batch. Only the last week is built again, and shows it missing.
 now=Date.parse('2026-11-16T21:30:00+05:30');
 const late=await h.run(range);assert.equal(weekBuilds(),5,'only the week of today');same(late.result);
 assert.ok(late.result.attendanceShifts.some(s=>s.date==='2026-11-16'&&s.shift==='S2'&&s.state==='none'));
 // Another view never uses these weeks.
 await h.run({...range,view:'performance'});assert.equal(weekBuilds(),8);
});
// Review, 4 Dec 2026: the database keeps the plain reads (dates and site lists). A read narrowed by shift, batch, employee
// or asset keeps its pieces in memory only, so trying filters does not fill mis_report_kept. (The register reads only its
// dates, so it has no such reads.)
test('a read with a shift, batch, employee or asset filter keeps its pieces in memory only; the database holds the plain reads',async()=>{
 const on=(id,day,shift,patch={})=>card(id,shift,{bookDate:day,...patch});
 const cards=[on(1,'2026-11-02',1),on(2,'2026-11-07',3),on(3,'2026-11-08',1),on(4,'2026-11-10',2),on(5,'2026-11-16',1,{employeeId:22,caliberId:'102'})];
 const now=Date.parse('2026-11-16T14:00:00+05:30');
 const h=apiHarness({sites:null},cards,{batches:lockedBatches(),today:'2026-11-16',more:{keep:true,clock:()=>now}}),plain=h.client.query;
 h.client.query=async(sql,args)=>sql.includes('string_agg(e.logbook_id')?{rows:[]}:plain.call(h.client,sql,args);
 // Writes are counted whether the database takes them or not (this test's pool has none). Card-day pieces hold no filter.
 const sent=async()=>{await h.kept.flush();return h.kept.stats().filter(s=>s.family!=='ot-cards').reduce((n,s)=>n+s.written+s.failed,0);};
 const range={from:'2026-11-01',to:'2026-11-16',site:'',shift:'',batch:'',employee:'',asset:''};
 for(const filter of [{shift:'S1'},{employee:'22'}])for(const view of ['ot','equipment'])
  assert.equal((await h.run({...range,view,...filter})).status,200);
 assert.equal(await sent(),0,'nothing of a filtered read goes to the database');
 // The kept handle also gives the masters' figures for /api/health (this test's database answers no mark: read each time).
 const masters=h.kept.masters();
 assert.deepEqual([masters.marks,masters.sameKey,masters.lastChange],[0,0,null]);assert.ok(masters.reads>=4,'each read read the lists');
 await h.run({...range,view:'ot'});
 assert.ok(await sent()>0,'a plain read keeps its pieces in the database');
});
// Review, 4 Dec 2026: a register week's key is made in one fixed order (the lesson of PR 605). Rows that come back from the
// database in another order (a batch locked rewrites its row) must not build every week again.
test('the register weeks keep their keys when the same rows come back in another order',async()=>{
 const on=(id,day,shift,patch={})=>card(id,shift,{bookDate:day,...patch});
 const cards=[on(1,'2026-11-02',1),on(2,'2026-11-07',3),on(3,'2026-11-08',1),on(4,'2026-11-10',2),on(5,'2026-11-16',1,{employeeId:22,caliberId:'102'}),
  on(6,'2026-11-08',2,{site:'Jayant OC'})];
 const batches=[...lockedBatches(),...lockedBatches().map(b=>({...b,id:'j'+b.id,site:'Jayant OC'}))];
 const builds=[],h=apiHarness({sites:null},cards,{batches,builds,today:'2026-11-16'}),path='/api/reports/manpower/attendance';
 const weeks=()=>builds.filter(t=>t==='attendance-week').length;
 const first=await h.run({from:'2026-11-01',to:'2026-11-16',view:'attendance'},path);
 assert.equal(first.status,200,JSON.stringify(first.result));assert.equal(weeks(),3);
 cards.reverse();batches.reverse();
 const again=await h.run({from:'2026-11-01',to:'2026-11-16',view:'attendance'},path);
 assert.equal(weeks(),3,'no week is built again');
 assert.deepEqual({...again.result,generatedAt:''},{...first.result,generatedAt:''});
});
// Review, 4 Dec 2026: REPORT_PREBUILD=0 is the way back if a key ever misses something. It gives the reads of before
// Stage 2: yesterday and today are built at every open (OT dates, HR feed days, register weeks), and the views keep no week.
test('REPORT_PREBUILD=0 gives the reads of before Stage 2: yesterday and today are built at every open, the views keep no week',async()=>{
 const on=(id,day,shift,patch={})=>card(id,shift,{bookDate:day,...patch});
 const fresh=()=>[on(1,'2026-11-02',1),on(2,'2026-11-07',3),on(3,'2026-11-08',1),on(4,'2026-11-10',2),on(5,'2026-11-16',1,{employeeId:22,caliberId:'102'})];
 const now=Date.parse('2026-11-16T14:00:00+05:30');
 const harness=(cards,batches)=>{
  const builds=[],h=apiHarness({sites:null},cards,{batches,builds,today:'2026-11-16',more:{clock:()=>now,prebuild:false}}),plain=h.client.query;
  h.client.query=async(sql,args)=>sql.includes('string_agg(e.logbook_id')?{rows:[]}:plain.call(h.client,sql,args);
  return {h,count:task=>builds.filter(t=>t===task).length};
 };
 const range={from:'2026-11-01',to:'2026-11-16',site:'',shift:'',batch:'',employee:'',asset:''};
 // OT: 1 to 14 Nov stay kept; 15 and 16 Nov (yesterday and today) are built at every open, in one build.
 const ot=harness(fresh(),lockedBatches([site+'|2026-11-08|S1']));
 assert.equal((await ot.h.run({...range,view:'ot'})).status,200);assert.equal(ot.count('manpower-ot-days'),3);
 await ot.h.run({...range,view:'ot'});assert.equal(ot.count('manpower-ot-days'),4,'yesterday and today built again');
 // The views: every week is built at every open.
 const views=harness(fresh(),lockedBatches());
 assert.equal((await views.h.run({...range,view:'equipment'})).status,200);assert.equal(views.count('manpower-view-week'),3);
 await views.h.run({...range,view:'equipment'});assert.equal(views.count('manpower-view-week'),6,'no week is kept');
 // The register: a card of 2 Nov edited; its week is built again, and so is the week of yesterday and today.
 const cards=fresh(),register=harness(cards,lockedBatches()),path='/api/reports/manpower/attendance';
 assert.equal((await register.h.run({from:range.from,to:range.to,view:'attendance'},path)).status,200);assert.equal(register.count('attendance-week'),3);
 cards[0]={...cards[0],revision:2,data:{...cards[0].data,closingHmr:109}};
 await register.h.run({from:range.from,to:range.to,view:'attendance'},path);assert.equal(register.count('attendance-week'),5,'the edited week and the recent week');
});
// The 4 a.m. warm (server/services/report-scopes.mjs) makes the reads people make for a site list. Each open notes its site
// list; a warm notes none, so a list nobody opens drops out after 14 days.
test('the 4 a.m. warm builds what the first opens need, notes no site list, and OT and Shift-wise stop at their pieces',async()=>{
 const on=(id,day,shift,patch={})=>card(id,shift,{bookDate:day,...patch});
 const cards=[on(1,'2026-11-02',1),on(2,'2026-11-07',3),on(3,'2026-11-08',1),on(4,'2026-11-10',2)];
 const noted=[],scopes={note:sites=>{noted.push(sites);return true;}};
 const now=Date.parse('2026-11-12T04:00:00+05:30'),range={from:'2026-11-01',to:'2026-11-11'};
 const builds=[],h=apiHarness({sites:null},cards,{batches:lockedBatches(),builds,today:'2026-11-12',more:{clock:()=>now,scopes}});
 await h.warm.ot({...range,sites:null});await h.warm.shiftWise({...range,sites:null});await h.warm.register({...range,sites:null});
 assert.ok(builds.includes('manpower-ot-days')&&builds.includes('manpower-view-week')&&builds.includes('attendance-week'),builds.join());
 assert.ok(!builds.includes('manpower-ot-answer')&&!builds.includes('manpower-view-answer'),'OT and Shift-wise stop at their pieces');
 await h.warm.hrFeed(range);assert.ok(builds.includes('attendance-days'),'the HR feed\'s dates are built');
 assert.deepEqual(noted,[],'a warm notes no site list');
 // The first opens of the morning (the dashboard's Sr 3, Sr 6 and Sr 5) build no date and no week.
 const before=builds.length,filters={...range,site:'',shift:'',batch:'',employee:'',asset:''};
 const ot=await h.run({...filters,view:'ot'}),shiftWise=await h.run({...filters,view:'equipment'}),register=await h.run({...range,view:'attendance'},'/api/reports/manpower/attendance');
 for(const r of [ot,shiftWise,register])assert.equal(r.status,200,JSON.stringify(r.result));
 assert.deepEqual(builds.slice(before),['manpower-ot-answer','manpower-view-answer'],'only the answers are put together; the register\'s was ready');
 assert.deepEqual(noted,[null,null,null],'each open notes its site list');
 // The HR feed is HR Pulse's: it notes no site list.
 await h.run(range,'/api/integrations/hr/attendance');assert.equal(noted.length,3);
});
test('Manpower by Category, Reconciliation, Shift Performance and Equipment Wise over a month are read a week at a time and match one build',async()=>{
 // 17 Nov 2026: the four other Manpower tabs read a month of every site in one go and stopped at 50,000 cards, as OT did.
 const on=(id,day,shift,patch={})=>card(id,shift,{bookDate:day,...patch});
 const cards=[on(1,'2026-11-02',1,{remark:'Tyre change'}),on(2,'2026-11-07',3),on(3,'2026-11-08',1),on(4,'2026-11-10',2),on(6,'2026-11-14',2,{trips:[]}),on(5,'2026-11-16',1,{employeeId:22,caliberId:'102'})];
 const range={from:'2026-11-01',to:'2026-11-16'},batches=lockedBatches([site+'|2026-11-08|S1']);
 const one=buildManpowerReport({records:linkVlbTripHandovers(cards),assets,employees,shifts,filters:manpowerFilters(range),batches});
 const byId=list=>[...list].sort((a,b)=>String(a.id).localeCompare(String(b.id)));
 // 'category-counts' (17 Nov 2026) sends the Category counts worked out from every card instead of the cards themselves.
 const views={category:['details','summary'],'category-counts':['summary','cells'],reconciliation:['fleet','fleetWork'],performance:['performance'],equipment:['attendanceEquipment','attendanceShifts']};
 one.cells=manpowerCategoryCells(one.details);
 for(const [view,tables] of Object.entries(views)){
  const h=apiHarness({sites:null},cards,{batches}),r=await h.run({...range,site:'',shift:'',batch:'',employee:'',asset:'',view});
  assert.equal(r.status,200,view+' '+JSON.stringify(r.result));assert.equal(r.released,true);assert.equal(h.calls.at(-1).sql,'COMMIT');
  const reads=h.calls.filter(c=>c.sql.includes('SELECT l.id'));
  assert.deepEqual(reads.map(c=>[c.args[0],c.args[1]]),[['2026-11-01','2026-11-08'],['2026-11-07','2026-11-15'],['2026-11-14','2026-11-17']],view+': three weeks, each with its adjoining days');
  for(const c of reads){assert.match(c.sql,/mis_vlb_batch_entries/);assert.ok(!c.sql.includes("l.data-'manualAttachments'"),view+': only the fields the report uses are read');}
  for(const table of tables)assert.deepEqual(r.result[table],one[table],view+' '+table+' as one build of every card');
  for(const table of ['details','summary','cells','performance','fleet','fleetWork','attendanceEquipment','otDuties','ot','shiftAttendance'].filter(t=>!tables.includes(t)))assert.equal(r.result[table],undefined,view+' sends no '+table);
  assert.deepEqual(r.result.totals,one.totals,view+' totals');assert.deepEqual(byId(r.result.exceptions),byId(one.exceptions));assert.deepEqual(r.result.otSites,one.otSites);
  assert.deepEqual(r.result.options.employees,one.options.employees);assert.deepEqual(r.result.options.sites,one.options.sites);assert.deepEqual(r.result.notes,one.notes);
 }
 assert.ok(one.details.some(r=>/Tyre change/.test(r.remarks)),'a card remark still reaches Manpower by Category');
 assert.ok(one.details.length>=5&&one.performance.length>=5&&one.fleetWork.length>=5&&one.attendanceEquipment.length>=5,'the fixture fills every table');
 const tooMany=apiHarness({sites:null},Array.from({length:50001},(_,i)=>on(i+1,'2026-11-02',1)),{batches});
 const stop=await tooMany.run({...range,view:'category'});assert.equal(stop.status,400);assert.match(stop.result.error,/One week of saved cards is too large/);
 // The Category card list is one opened date: the same card lines as one build of that day, and never a longer range.
 const day={from:'2026-11-10',to:'2026-11-10'},oneDay=buildManpowerReport({records:linkVlbTripHandovers(cards),assets,employees,shifts,filters:manpowerFilters(day),batches});
 const h=apiHarness({sites:null},cards,{batches}),list=await h.run({...day,site:'',shift:'',batch:'',employee:'',asset:'',view:'category-cards'});
 assert.equal(list.status,200,JSON.stringify(list.result));assert.ok(oneDay.details.length>0);assert.deepEqual(list.result.details,oneDay.details);
 assert.equal(list.result.summary,undefined);assert.equal(list.result.cells,undefined);assert.equal(h.calls.filter(c=>c.sql.includes('SELECT l.id')).length,1);
 const longer=await apiHarness({sites:null},cards,{batches}).run({...range,view:'category-cards'});assert.equal(longer.status,400);assert.match(longer.result.error,/one day at a time/);
});
test('Category counts: different machines, employees and duties for every site, date, shift and category, and each total',()=>{
 const key=(employee,site,date,shift)=>employee&&JSON.stringify([employee,site,date,shift]);
 const line=(site,date,shift,equipment,asset,employee)=>({siteKey:site,date,shift,equipment,assetKey:asset,employeeKey:employee,dutyKey:key(employee,site,date,shift)});
 // V1 works S1 and S2 with the same driver; V2 has a card with no matched driver; a card with no group falls under "Group missing in master".
 const cells=manpowerCategoryCells([line('a','2026-11-10','S1','Tipper','a|V1','E1'),line('a','2026-11-10','S2','Tipper','a|V1','E1'),line('a','2026-11-10','S1','Tipper','a|V2',''),line('b','2026-11-11','S1','','b|X1','E2')]);
 const at=(...k)=>cells.find(c=>c.slice(0,4).join('|')===k.join('|'))?.slice(4);
 assert.deepEqual(at('a','2026-11-10','S1','Tipper'),[2,1,1,2],'two machines, one driver, one duty, two cards');
 assert.deepEqual(at('a','2026-11-10','*','Tipper'),[2,1,2,3],'over the day: the same machine and driver count once, the duties twice');
 assert.deepEqual(at('*','*','*','*'),[3,2,3,4]);assert.deepEqual(at('b','*','*','Group missing in master'),[1,1,1,1]);assert.equal(at('b','*','*',''),undefined);
});
test('locked days only (owner, 16 Nov 2026): an open, reopened or missing shift keeps the whole site-day out until it is locked again',async()=>{
 let open=['Sasti OC|2026-11-10|S3'],drop='';
 const h=apiHarness({sites:null},[card(1,1),card(2,2)],{batches:()=>lockedBatches(open).filter(b=>b.id!==drop)});
 const read=async()=>(await h.run({from:date,to:date,view:'attendance'},'/api/reports/manpower/attendance')).result;
 let r=await read();
 assert.deepEqual([r.otDuties.length,r.attendanceEquipment.length],[0,0],'Shift C open: nothing of the 10th counts, not even the locked Shift A and 2');
 assert.notEqual(r.attendanceShifts.find(s=>s.siteKey==='sasti ob'&&s.shift==='S3').state,'closed');
 const hr=(await h.run({from:date,to:date},'/api/integrations/hr/attendance')).result;
 assert.deepEqual(hr.otDuties,[],'HR gets no figure of an unlocked day');
 assert.deepEqual(hr.pendingDays.filter(d=>d.siteKey==='sasti ob').map(d=>[d.date,d.shifts.map(s=>s.shift)]),[[date,['S3']]],'and is told which day and shift are still open');
 open=[];r=await read();
 assert.equal(r.otDuties.length,2,'every shift locked: both duties count');
 open=['Sasti OC|2026-11-10|S1'];r=await read();
 assert.equal(r.otDuties.length,0,'Shift A reopened: the day is out again');
 open=[];r=await read();
 assert.equal(r.otDuties.length,2,'locked again: read again from the cards as they are now');
 drop='Sasti OC|2026-11-10|S2';r=await read();
 assert.equal(r.otDuties.length,0,'a shift the Shift Master runs that day but without any batch keeps the day out');
});
test('a locked day is a whole day: Shift A-3 even where the Shift Master also lists Day and Shift Night (live, 16 Nov 2026)',()=>{
 // Jayant and Dudhichua East list Day and Shift Night beside Shift A to 3 but run only Shift A to 3; their days never locked.
 const both=[...shifts,{id:'40',site,shiftCode:'D',shiftName:'Shift Day',startTime:'06:00',endTime:'18:00',status:'Active'},{id:'41',site,shiftCode:'N',shiftName:'Shift Night',startTime:'18:00',endTime:'06:00',status:'Active'}];
 const b=(shift,closed=true)=>({id:shift,site,report_date:date,shift,closed_at:closed?date+'T23:00:00Z':null});
 const locked=list=>lockedSiteDays(both,list).has('sasti ob|'+date);
 assert.equal(locked([b('S1'),b('S2'),b('S3')]),true,'Shift A, 2 and 3 locked: the whole day, Day and Shift Night unused');
 assert.equal(locked([b('D'),b('N')]),true,'Day and Shift Night locked: the whole day');
 assert.equal(locked([b('S1'),b('S2')]),false,'Shift C never created');
 assert.equal(locked([b('S1'),b('S2'),b('S3'),b('D',false)]),false,'any batch of the day still open');
 assert.equal(locked([b('S1'),b('S2'),b('S3',false)]),false);
 // A site whose Shift Master runs only two shifts that day: both locked is its whole day.
 const two=[{id:'50',site,shiftCode:'A',shiftName:'Shift A',startTime:'06:00',endTime:'14:00',status:'Active'},{id:'51',site,shiftCode:'B',shiftName:'Shift B',startTime:'14:00',endTime:'22:00',status:'Active'}];
 assert.equal(lockedSiteDays(two,[b('S1'),b('S2')]).has('sasti ob|'+date),true);
 // The report counts the day, and the HR pending list leaves it out although Day and Shift Night have no batch.
 const r=buildManpowerReport({records:[card(1,1),card(2,2)],assets,employees,shifts:both,batches:[b('S1'),b('S2'),b('S3')].map(x=>({...x,name:x.id})),filters:manpowerFilters({from:date,to:date}),parts:'attendance',lockedOnly:true});
 assert.equal(r.otDuties.length,2);
 assert.ok(r.attendanceShifts.some(s=>s.shift==='D'&&s.state!=='closed'),'the unused Shift Day still shows as a box without a batch');
 assert.deepEqual(pendingSiteDays(r.attendanceShifts,lockedSiteDays(both,[b('S1'),b('S2'),b('S3')])),[]);
});
test('the attendance API sends the locked site-days of the selected dates',async()=>{
 const h=apiHarness({sites:null},[card(1,1)],{batches:lockedBatches(['Sasti OC|2026-11-11|S2'])});
 const r=(await h.run({from:'2026-11-10',to:'2026-11-11',view:'attendance'},'/api/reports/manpower/attendance')).result;
 assert.deepEqual(r.lockedDays,['jayant ob|2026-11-10','jayant ob|2026-11-11','sasti ob|2026-11-10']);
});
test('attendance weeks cover the range without gaps',()=>{
 assert.deepEqual(attendanceWindows('2026-11-01','2026-11-30'),[{from:'2026-11-01',to:'2026-11-07'},{from:'2026-11-08',to:'2026-11-14'},{from:'2026-11-15',to:'2026-11-21'},{from:'2026-11-22',to:'2026-11-28'},{from:'2026-11-29',to:'2026-11-30'}]);
 assert.deepEqual(attendanceWindows(date,date),[{from:date,to:date}]);
});
test('attendance-only build skips the other tables and keeps the same duty lines',()=>{
 const cards=[card(1,1),card(2,2)],all=report(cards),slim=report(cards,{parts:'attendance'});
 assert.deepEqual(slim.otDuties,all.otDuties);assert.deepEqual(slim.attendanceEquipment,all.attendanceEquipment);assert.deepEqual(slim.attendanceShifts,all.attendanceShifts);assert.deepEqual(slim.otSites,all.otSites);
 assert.deepEqual([slim.details,slim.summary,slim.performance,slim.shiftAttendance,slim.fleet,slim.fleetWork,slim.options.employees],[[],[],[],[],[],[],[]]);
 assert.ok(all.details.length&&all.performance.length&&all.options.employees.length);
});
test('HR attendance receives saved sources and effective schedules without exposing card data',async()=>{
 const h=apiHarness(undefined,[card(1,1,{scanCardId:'scan-one'}),card(2,2,{}, {site:'Jayant OC'})],{batches:lockedBatches()});
 const {result,status}=await h.run({from:date,to:date},'/api/integrations/hr/attendance');
 assert.equal(status,200);
 assert.equal(result.otDuties.length,1);
 assert.deepEqual(result.otDuties[0].logBooks,['VLB']);
 assert.equal(result.details[0].batchStatus,'Saved scan');
 assert.ok(result.performance[0].start);
 assert.ok(result.attendanceShifts.find(shift=>shift.shift==='S1').end);
 assert.ok(!('fleet' in result));
});
test('API rejects unassigned sites and malformed dates before reading records',async()=>{
 const h=apiHarness();assert.equal((await h.run({from:date,to:date,site:'Jayant OC'})).status,403);assert.equal((await h.run({from:'bad',to:date})).status,400);assert.equal(h.calls.length,0);
});

test('two employee IDs sharing one Caliber ID are ambiguous, not one person',()=>{
 const r=report([card(1,1),card(2,2,{employeeId:22,caliberId:'102'})],{employees:[employees[0],{...employees[1],caliberCode:'CMLL101'}]});assert.equal(r.totals.duties,0);assert.equal(r.ot.length,0);assert.ok(r.exceptions.every(e=>/ambiguous/.test(e.reason)));
});
test('duplicate equipment master door identities are not arbitrarily counted',()=>{
 const r=report([card()],{assets:[assets[0],{...assets[0],id:'999'}]});assert.equal(r.totals.assets,0);assert.match(r.exceptions[0].reason,/multiple equipment/);
});
test('flagged duties carry the driver category and every known site gets a count',()=>{
 const staff=[{...employees[0],currentDesignationName:'Volvo Driver'},employees[1]];
 const r=report([card(1,1),card(2,2),card(3,1,{employeeId:22,caliberId:'102',assetId:2,door:'V2'}),card(4,3,{employeeId:22,caliberId:'102',assetId:2,door:'V2'})],{employees:staff,shifts:[...shifts,{id:'50',site:'Jayant OC',shiftCode:'A',startTime:'05:00',endTime:'13:00'}]});
 assert.deepEqual(r.ot.map(e=>[e.severity,e.category]),[['red','Volvo Driver'],['orange','Category not in Employee master']]);
 assert.equal(r.ot[0].equipment,'Tipper / Volvo');assert.equal(r.ot[0].siteKey,'sasti ob');assert.deepEqual(r.ot[0].dutyDates,[date]);
 const none={red:0,orange:0,yellow:0,lightyellow:0,review:0};
 assert.deepEqual(r.otSites,[{site:'Jayant OC',siteKey:'jayant ob',...none,books:{VLB:none,ELB:none,LMV:none,DLB:none}},{site,siteKey:'sasti ob',red:1,orange:1,yellow:0,lightyellow:0,review:0,books:{VLB:{red:1,orange:1,yellow:0,lightyellow:0,review:0},ELB:none,LMV:none,DLB:none}}]);
 assert.deepEqual(r.ot.map(e=>[e.logBook,e.logBooks]),[['VLB',['VLB']],['VLB',['VLB']]]);
});
test('LMV log books count in OT, under each log book the duty was saved in, and nowhere else',()=>{
 const lmv=card(2,2,{assetId:2,door:'V2'},{book_type:'lmv'}),elb=card(3,3,{assetId:3,door:'V3'},{book_type:'equipment'});
 assert.equal(report([card(1,1)]).ot.length,0,'one VLB shift alone is not OT');
 const r=report([card(1,1),lmv]);
 assert.deepEqual(r.ot.map(e=>[e.severity,e.logBook,e.logBooks]),[['red','VLB + LMV',['VLB','LMV']]],'an LMV shift after a VLB shift is back-to-back OT');
 const none={red:0,orange:0,yellow:0,lightyellow:0,review:0},one={red:1,orange:0,yellow:0,lightyellow:0,review:0};
 assert.deepEqual(r.otSites,[{site,siteKey:'sasti ob',...one,books:{VLB:one,ELB:none,LMV:one,DLB:none}}],'the duty is listed under both log books and once in the site total');
 assert.deepEqual([r.details.length,r.summary.length,r.performance.length,r.shiftAttendance.length,r.totals.savedRecords,r.totals.duties],[1,1,1,1,1,1],'the other manpower tables stay VLB and ELB only');
 assert.ok(r.details.every(d=>d.book==='CARD-1'));
 const all=report([card(1,1),lmv,elb]);
 assert.deepEqual(all.ot.map(e=>e.logBook),['VLB + ELB + LMV']);assert.deepEqual(all.otSites[0].books,{VLB:one,ELB:one,LMV:one,DLB:none});
 const review=report([card(1,1),{...lmv,asset_id:999,data:{...lmv.data,assetId:999}}]);
 assert.deepEqual(review.exceptions.map(e=>[e.logBook,e.reason]),[['LMV','Equipment master match is missing.']]);assert.equal(review.totals.exceptions,0,'LMV review items are not counted on the VLB and ELB views');
 const blank=report([card(1,1),{...lmv,data:{...lmv.data,openingHmr:null,closingHmr:null}}]);
 assert.deepEqual([blank.ot.map(e=>e.severity),blank.exceptions.length,blank.ot[0].combinedHours],[['red'],0,null],'an LMV card saved without HMR still counts as a duty and is not a review item');
 assert.match(report([card(1,1),{...lmv,data:{...lmv.data,openingHmr:200,closingHmr:150}}]).exceptions[0].reason,/Invalid or excessive HMR/);
});
// Owner, 17 Dec 2026: Drill OT did not show in OT & Multiple Duties; a Drill (DLB) choice beside VLB, ELB and LMV.
test('DLB (Drill) cards count in OT and are listed under DLB, as LMV cards are',()=>{
 const drillAsset={...assets[0],id:'11',door:'DR-1',category:'Equipment',group:'Drill Machine',make:'Epiroc',model:'D65'};
 const dlb=card(91,2,{assetId:11,rigNo:'DR-1',operatorName:'Driver One',machineOpening:500,machineClosing:507,door:undefined,employeeName:undefined,openingHmr:undefined,closingHmr:undefined},{book_type:'dlb',asset_id:11});
 const ot=records=>buildManpowerReport({records,assets:[...assets,drillAsset],employees,shifts,filters:{from:date,to:date},parts:'ot'});
 assert.equal(ot([dlb]).ot.length,0,'one Drill shift alone is not OT');
 const r=ot([card(1,1),dlb]);
 assert.deepEqual(r.ot.map(e=>[e.severity,e.logBook,e.logBooks]),[['red','VLB + DLB',['VLB','DLB']]],'a Drill shift after a VLB shift is back-to-back OT');
 const none={red:0,orange:0,yellow:0,lightyellow:0,review:0},one={red:1,orange:0,yellow:0,lightyellow:0,review:0};
 assert.deepEqual(r.otSites.find(s=>s.siteKey==='sasti ob').books,{VLB:one,ELB:none,LMV:none,DLB:one});
 const drill=r.otDuties.find(d=>d.shift==='S2');
 assert.deepEqual([drill.logBook,drill.logBooks,drill.flag,drill.doors,drill.equipment,drill.hours,drill.books],['DLB',['DLB'],'red','DR-1','Drill Machine',7,'CARD-91']);
 assert.deepEqual(r.otDuties.find(d=>d.shift==='S1').logBooks,['VLB'],'the first shift of the case stays a VLB normal duty');
});
test('earlier repeats look back at most 90 days, never before the first day of records',()=>{
 assert.deepEqual(otHistoryWindows('2026-11-01'),[]);
 assert.deepEqual(otHistoryWindows('2026-11-10'),[{from:'2026-11-01',to:'2026-11-07'},{from:'2026-11-08',to:'2026-11-09'}]);
 const far=otHistoryWindows('2027-06-01');assert.equal(far[0].from,'2027-03-03');assert.equal(far.at(-1).to,'2027-05-31');assert.equal(far.length,13);
});
test('earlier repeats count each event once and leave out events inside the selected dates',()=>{
 const event=(id,severity,...dutyDates)=>({id,severity,employeeKey:'E1',siteKey:'sasti ob',dutyDates});
 const drivers=otHistorySummary([event('a','red','2026-11-03'),event('a','red','2026-11-03'),event('b','orange','2026-11-05'),event('c','red','2026-11-09','2026-11-10'),{...event('d','red','2026-11-04'),employeeKey:'E2'}],'2026-11-10');
 assert.deepEqual(drivers,[{employeeKey:'E1',siteKey:'sasti ob',red:1,orange:1,yellow:0,lightyellow:0,review:0,redDates:['2026-11-03'],orangeDates:['2026-11-05']},{employeeKey:'E2',siteKey:'sasti ob',red:1,orange:0,yellow:0,lightyellow:0,review:0,redDates:['2026-11-04'],orangeDates:[]}]);
});
test('month and year OT counts cover the calendar month and year of the To date, never before records or after today',()=>{
 assert.deepEqual(otYearWindows('2026-11-09','2026-11-09'),{year:'2026',month:'2026-11',yearFrom:'2026-11-01',yearTo:'2026-11-09',monthFrom:'2026-11-01',monthTo:'2026-11-09',windows:[{from:'2026-11-01',to:'2026-11-09'}]});
 const mid=otYearWindows('2027-03-15','2027-06-20');assert.deepEqual([mid.yearFrom,mid.yearTo,mid.monthFrom,mid.monthTo],['2027-01-01','2027-06-20','2027-03-01','2027-03-31']);
 assert.deepEqual(mid.windows.map(w=>w.from+'/'+w.to),['2027-01-01/2027-01-31','2027-02-01/2027-02-28','2027-03-01/2027-03-31','2027-04-01/2027-04-30','2027-05-01/2027-05-31','2027-06-01/2027-06-20']);
 assert.equal(otYearWindows('2027-12-31','2027-12-31').windows.length,12);assert.ok(otYearWindows('2028-02-29','2028-12-31').windows.some(w=>w.to==='2028-02-29'));
 assert.equal(otYearWindows('bad','2026-11-09'),null);assert.deepEqual(otYearWindows('2028-01-10','2027-12-20').windows,[],'a year that has not started has nothing to read');
 for(const w of mid.windows)assert.doesNotThrow(()=>manpowerFilters(w),'every month fits one report read');
});
test('driver OT counts take each event once, by the day of its first duty',()=>{
 const event=(id,severity,...dutyDates)=>({id,severity,reason:severity,employeeKey:'E1',siteKey:'sasti ob',dutyDates,dates:dutyDates.join('; '),shifts:'',logBook:'VLB',equipment:'',combinedHours:null,books:''});
 const range={yearFrom:'2026-11-01',yearTo:'2026-12-31',monthFrom:'2026-12-01',monthTo:'2026-12-31'};
 const drivers=otDriverTally([event('a','red','2026-11-03'),event('a','red','2026-11-03'),event('b','orange','2026-11-30','2026-12-01'),event('c','red','2026-12-05'),event('d','review','2026-12-09'),event('e','red','2027-01-01'),{...event('f','red','2026-12-02'),employeeKey:'E2'}],range);
 assert.deepEqual(drivers.map(d=>[d.employeeKey,d.month,d.year]),[['E1',{red:1,orange:0,yellow:0,lightyellow:0,review:1,total:2},{red:2,orange:1,yellow:0,lightyellow:0,review:1,total:4}],['E2',{red:1,orange:0,yellow:0,lightyellow:0,review:0,total:1},{red:1,orange:0,yellow:0,lightyellow:0,review:0,total:1}]]);
 assert.deepEqual(drivers[0].events.map(e=>e.date),['2026-12-09','2026-12-05','2026-11-30','2026-11-03'],'newest first; the overnight pair stays in the month it started; next year is left out');
});
test('driver OT API reads one site a month at a time within scope and without a long transaction',async()=>{
 const h=apiHarness({sites:['sasti ob']},[card(1,1),card(2,2),card(3,1,{bookDate:'2026-11-04'}),card(4,2,{bookDate:'2026-11-04'})]),path='/api/reports/manpower/ot-drivers';
 const r=await h.run({site,to:'2026-11-06'},path);assert.equal(r.status,200);assert.equal(r.released,true);assert.equal(r.headers['Cache-Control'],'private, no-store');
 assert.deepEqual([r.result.year,r.result.month,r.result.yearFrom,r.result.yearTo,r.result.monthFrom,r.result.monthTo],['2026','2026-11','2026-11-01','2026-11-12','2026-11-01','2026-11-12'],'the fixture clock says 12 November');
 const reads=h.calls.filter(c=>c.sql.includes('SELECT l.id'));assert.equal(reads.length,1,'November is the only month of records so far');assert.deepEqual(reads[0].args[2],[site]);assert.ok(reads[0].sql.includes("l.book_type IN ('vehicle','equipment','lmv','dlb')"));
 assert.ok(!h.calls.some(c=>/BEGIN|COMMIT/.test(c.sql)),'counts are read without holding a transaction open');
 assert.equal(r.result.drivers.length,1);const [driver]=r.result.drivers;assert.deepEqual([driver.month,driver.year],[{red:2,orange:0,yellow:0,lightyellow:0,review:0,total:2},{red:2,orange:0,yellow:0,lightyellow:0,review:0,total:2}]);
 assert.deepEqual(driver.events.map(e=>[e.date,e.severity,e.logBook]),[[date,'red','VLB'],['2026-11-04','red','VLB']]);assert.ok(!JSON.stringify(r.result).includes('record_data'));
 assert.equal((await h.run({site:'Jayant OC',to:date},path)).status,403);assert.equal((await h.run({to:date},path)).status,400,'a site is required');assert.equal((await h.run({site,to:'bad'},path)).status,400);
});
test('history API reads only earlier dates within scope and returns one repeat per event',async()=>{
 const h=apiHarness({sites:['sasti ob']},[card(1,1),card(2,2)]),path='/api/reports/manpower/ot-history';
 const r=await h.run({from:'2026-11-12',to:'2026-11-12'},path);assert.equal(r.status,200);assert.equal(r.released,true);
 assert.equal(r.result.historyFrom,'2026-11-01');assert.equal(r.result.historyTo,'2026-11-11');
 assert.deepEqual(r.result.drivers.map(d=>[d.red,d.orange,d.redDates]),[[1,0,[date]]]);
 const reads=h.calls.filter(c=>c.sql.includes('SELECT l.id'));assert.equal(reads.length,2);assert.deepEqual(reads[0].args.slice(0,3),['2026-11-01','2026-11-08',[site]]);assert.ok(reads.every(c=>c.args[3].includes('employeeId')&&!c.args[3].includes('trips')));
 assert.ok(reads.every(c=>c.sql.includes("l.book_type IN ('vehicle','equipment','lmv','dlb')")&&c.sql.includes('l.deleted_at IS NULL')),'earlier duties read the same four log books as the OT list');
 const first=await h.run({from:'2026-11-01',to:'2026-11-01'},path);assert.equal(first.result.historyFrom,null);assert.deepEqual(first.result.drivers,[]);
 assert.equal((await h.run({from:date,to:date,site:'Jayant OC'},path)).status,403);
});

// Shift Attendance Equipment Wise
const crew=[...employees,...[23,24,25,26,27].map(n=>({id:String(n),caliberId:String(80+n),caliberCode:'CMLL'+(80+n),name:'Driver '+n}))];
const fleet=[...assets,{id:'50',door:'G13',site,category:'Equipment',group:'GRADERS',make:'CASE',model:'865C'},{id:'51',door:'WT1',site,category:'Vehicle',group:'Water Tanker',make:'EICHER',model:'PRO'},{id:'52',door:'WT2',site,category:'Vehicle',group:'WATER  TANKER',make:'61',model:'PRO'},{id:'53',door:'X9',site,category:'Vehicle',make:'TATA',model:'LPK'}];
const by=(n,patch={})=>({employeeId:n,caliberId:String(80+n),employeeName:'Driver '+n,...patch});
const equipmentWise=(records,extra={})=>buildManpowerReport({records,assets:fleet,employees:crew,shifts,filters:{from:date,to:date},...extra});
test('equipment-wise duties count a driver on each equipment group, actual duties once',()=>{
 const tipper=card(1,1,{closingHmr:102}),grader=card(2,1,{assetId:50,door:'G13',openingHmr:200,closingHmr:205},{book_type:'equipment'});
 const r=equipmentWise([tipper,grader]),rows=r.attendanceEquipment;
 assert.deepEqual(rows.map(x=>[x.equipment,x.doors,x.actual,x.actualLabel]),[['Graders','G13',true,'Yes'],['Tipper','V1',false,'No — second machine']],'the machine with more HMR hours carries the actual duty');
 assert.equal(rows.filter(x=>x.actual).length,r.shiftAttendance.length,'actual duties equal one per driver, date and shift');
 assert.match(rows[0].note,/Also worked on V1 \(Tipper\)/);assert.match(rows[1].note,/Second machine in this shift; actual duty counted on G13 \(Graders\)/);
 assert.equal(rows[0].makeModel,'CASE 865C');assert.equal(rows[1].trips,5);assert.equal(rows[0].trips,null);
 const tie=equipmentWise([card(1,1,{closingHmr:105}),card(2,1,{assetId:50,door:'G13',openingHmr:200,closingHmr:205},{book_type:'equipment'})]).attendanceEquipment;
 assert.deepEqual(tie.filter(x=>x.actual).map(x=>x.equipment),['Tipper'],'equal hours: the card saved first carries the actual duty');
 const same=equipmentWise([card(1,1,{closingHmr:103}),card(2,1,{assetId:2,door:'V2',openingHmr:300,closingHmr:304})]).attendanceEquipment;
 assert.equal(same.length,1,'two machines of one group in a shift are one equipment-wise duty');assert.equal(same[0].doors,'V1; V2');
});
// One driver, one shift, one payment (owner, 23 Nov 2026): "there can be a person working in 3 different door in a
// shift, but he will get only one payment … if a driver works for more than 8 hours, then also he will get single
// shift payment only." This is the payment (attendance) rule alone. The same day he said the two are different
// issues: "that doesn't mean we will remove the 8-hour clause for batch creation". The rules that save a card
// (server/rules/log-book-shift-hmr.mjs) are not touched by it; whatever cards are saved for a driver in one shift,
// by whatever way, count as one duty here.
test('three vehicles and more than 8 hours in one shift are one duty, one attendance and no OT',()=>{
 const r=report([card(1,1,{closingHmr:105}),card(2,1,{assetId:2,door:'V2',openingHmr:300,closingHmr:304}),card(3,1,{assetId:3,door:'V3',openingHmr:500,closingHmr:503})]);
 assert.equal(r.shiftAttendance.length,1,'one attendance line for the shift');
 assert.equal(r.otDuties.length,1,'one duty for the shift');assert.equal(r.otDuties[0].doors,'V1; V2; V3');assert.equal(r.otDuties[0].flag,'normal');
 assert.equal(r.otDuties[0].books,'CARD-1; CARD-2; CARD-3','his number stays on every card');
 assert.equal(r.ot.length,0,'12 hours inside one shift are not OT');
 assert.equal(r.attendanceEquipment.filter(row=>row.actual).length,1,'one actual duty');
 assert.equal(r.totals.duties,1);
});
test('equipment names follow the master group, merge spelling differences and report a missing group',()=>{
 const rows=equipmentWise([card(1,1,{assetId:51,door:'WT1'}),card(2,2,{assetId:52,door:'WT2',...by(23)}),card(3,3,{assetId:53,door:'X9',...by(24)})]).attendanceEquipment;
 assert.deepEqual(rows.map(x=>x.equipment).sort(),['Group missing in master','Water Tanker','Water Tanker']);
 assert.equal(rows.find(x=>x.doors==='WT2').makeModel,'Make not named PRO');
});
test('rows are red, orange, brown for review, blue for zero trips, in that order of priority',()=>{
 const attendance=[{date,site:'sasti ob',shift:'S1',employee_id:25,asset_id:3,reason:'Rain',remarks:'Road closed'},{date,site:'sasti ob',shift:'S2',employee_id:26,asset_id:null,reason:'No work',remarks:''}];
 const records=[card(1,1),card(2,2),
  card(3,1,{assetId:2,door:'V2',...by(22,{caliberId:'102',employeeName:'Driver One'})}),card(4,3,{assetId:2,door:'V2',...by(22,{caliberId:'102',employeeName:'Driver One'})}),
  card(5,1,{assetId:4,door:'V4',masterShiftStart:'06:00',...by(23)}),card(6,2,{assetId:4,door:'V4',...by(23)}),
  card(7,1,{assetId:5,door:'V5',totalTrips:0,...by(24)}),
  card(8,3,{assetId:50,door:'G13',openingHmr:200,closingHmr:205,...by(27)},{book_type:'equipment'}),
  card(9,2,{assetId:6,door:'V6',totalTrips:0,...by(27)})];
 const r=equipmentWise(records,{attendance}),rows=r.attendanceEquipment,of=(name,shift)=>rows.find(x=>x.employeeName===name&&x.shift===shift&&(x.caliberCode!=='CMLL102'));
 const one=rows.filter(x=>x.caliberCode==='CMLL101'),two=rows.filter(x=>x.caliberCode==='CMLL102');
 // Owner, 28 Nov 2026: only the later shift of a case is OT; the first stays a normal duty and still names the other shift.
 assert.deepEqual(one.map(x=>[x.shift,x.flag,x.note]),[['S1','normal','Also worked S2'],['S2','red','Also worked S1']]);assert.match(one[1].flagLabel,/^RED — Back-to-back/);assert.equal(one[0].flagLabel,'Normal duty');
 assert.deepEqual(two.map(x=>[x.shift,x.flag]),[['S1','normal'],['S3','orange']]);assert.match(two[1].flagLabel,/^ORANGE/);
 assert.deepEqual([of('Driver 23','S1').flag,of('Driver 23','S2').flag],['normal','review']);assert.match(of('Driver 23','S2').flagLabel,/^REVIEW/);
 const zeroCard=of('Driver 24','S1');assert.deepEqual([zeroCard.flag,zeroCard.status,zeroCard.flagLabel],['zero','Present — 0 trips','BLUE — Present with 0 trips']);
 const marked=of('Driver 25','S1');assert.deepEqual([marked.flag,marked.equipment,marked.doors,marked.reason,marked.remarks,marked.trips,marked.actual],['zero','Tipper','V3','Rain','Road closed',0,true]);
 const unassigned=of('Driver 26','S2');assert.deepEqual([unassigned.flag,unassigned.equipment,unassigned.makeModel],['zero','No equipment assigned','']);
 const operator=of('Driver 27','S3'),zeroThenWork=of('Driver 27','S2');
 assert.equal(operator.status,'Present','an equipment operator with a saved card is measured in hours');
 assert.deepEqual([zeroThenWork.flag,zeroThenWork.status],['zero','Present — 0 trips'],'the first shift of a case is not OT, so its 0 trips show blue');assert.equal(operator.flag,'red');
 assert.deepEqual(rows.filter(x=>x.flag==='normal').map(x=>x.employeeName+' '+x.shift).sort(),['Driver 23 S1','Driver One S1','Driver One S1'],'only the first shift of each case is a normal duty');
});
test('a zero-trip entry beside a saved card adds its reason, not a second machine; every assigned site is listed',()=>{
 const attendance=[{date,site:'sasti ob',shift:'S1',employee_id:21,asset_id:50,reason:'Breakdown',remarks:''}];
 const r=equipmentWise([card()],{attendance,shifts:[...shifts,{id:'40',site:'Jayant OC',shiftCode:'A',shiftName:'Shift A',startTime:'05:00',endTime:'13:00',status:'Active'}]}),rows=r.attendanceEquipment;
 assert.deepEqual(rows.map(x=>[x.equipment,x.actual,x.reason,x.flag,x.note,x.site,x.siteKey]),[['Tipper',true,'Breakdown','normal','','Sasti OC','sasti ob']]);
 assert.deepEqual(r.attendanceSites,[{siteKey:'jayant ob',site:'Jayant OC'},{siteKey:'sasti ob',site:'Sasti OC'}]);
 assert.ok(r.notes.some(note=>/^Shift Attendance Equipment Wise:/.test(note)));
});

// Batches behind each shift, site names and the driver history (10 Nov 2026)
test('each site, date and shift reports its batch: missing once the shift has ended, open, or closed',()=>{
 const at=clock=>Date.parse(clock+'+05:30'),batch=(shift,patch={})=>({id:'b'+shift,name:'BATCH-'+shift,site:'sasti ob',report_date:date,shift,closed_at:null,stage:'vlb_open',...patch});
 const states=(batches,now,filters={from:date,to:date})=>buildManpowerReport({records:[],assets,employees,shifts,batches,filters,now}).attendanceShifts.map(b=>[b.date,b.shift,b.state,b.batch]);
 // 10 Nov, 14:00: Shift A (05:00 to 13:00) has ended, Shift B is running, Shift C has not started.
 assert.deepEqual(states([],at('2026-11-10T14:00:00')),[[date,'S1','none',''],[date,'S2','not_due',''],[date,'S3','not_due','']],'the running shift is not reported as missing');
 assert.deepEqual(states([],at('2026-11-11T05:00:00')).map(b=>b[2]),['none','none','none'],'Shift C is due when it ends at 05:00 the next morning');
 assert.deepEqual(states([batch('S1',{closed_at:'2026-11-10T15:00:00Z',stage:'closed'}),batch('S2',{stage:'elb_open'}),batch('S3')],at('2026-11-11T09:00:00')),
  [[date,'S1','closed','BATCH-S1'],[date,'S2','elb_open','BATCH-S2'],[date,'S3','vlb_open','BATCH-S3']]);
 assert.deepEqual(states([batch('S1',{stage:'lmv_open'})],at('2026-11-10T14:00:00'))[0],[date,'S1','lmv_open','BATCH-S1'],'the LMV stage between VLB and ELB is reported as it is');
 assert.deepEqual(states([batch('S2',{closed_at:'2026-11-10T22:00:00Z'}),batch('S2',{id:'again',name:'BATCH-S2-2'})],at('2026-11-10T14:00:00'))[1],[date,'S2','vlb_open','BATCH-S2-2'],'a reopened or second batch keeps the shift open');
 assert.deepEqual(states([],at('2026-11-12T09:00:00'),{from:date,to:'2026-11-11',shift:'S2'}).map(b=>b.slice(0,3)),[[date,'S2','none'],['2026-11-11','S2','none']],'one row per day; the Shift selection narrows the shifts');
 // A site lists the shifts its Shift Master holds; a site without any is expected to run Shift A to 3, due after the day ends.
 const twoShift=shifts.slice(0,2),bare=buildManpowerReport({records:[],assets,employees,shifts:twoShift,batches:[{id:'x',name:'OTHER',site:'Majri OC',report_date:date,shift:'S1',closed_at:null,stage:'vlb_open'}],filters:{from:date,to:date},now:at('2026-11-10T23:00:00')});
 assert.deepEqual(bare.attendanceShifts.map(b=>[b.siteKey,b.shift,b.state]),[['majri ob','S1','vlb_open'],['majri ob','S2','not_due'],['majri ob','S3','not_due'],['sasti ob','S1','none'],['sasti ob','S2','none']]);
});
test('a site is shown under one properly written name, never its stored lower-case key',()=>{
 const attendance=[{date,site:'sasti ob',shift:'S3',employee_id:22,asset_id:2,reason:'Rain',remarks:''}];
 const lower=card(1,1,{},{site:'sasti ob'}),second=card(2,2,{location:'sasti ob'},{site:'sasti ob'});
 const r=buildManpowerReport({records:[lower,second,card(3,1,{location:'gauri pauni ob 2nd',assetId:99},{site:'gauri pauni ob 2nd'})],attendance,assets,employees,shifts,batches:[{id:'b',name:'B',site:'sasti ob',report_date:date,shift:'S1',closed_at:null,stage:'vlb_open'}],filters:{from:date,to:date}});
 assert.deepEqual(r.attendanceSites,[{siteKey:'gauri pauni ob 2nd',site:'gauri pauni ob 2nd'},{siteKey:'sasti ob',site:'Sasti OC'}],'the Shift Master spelling wins; a site known only by its key keeps it');
 assert.deepEqual(r.otSites.map(s=>s.site),['gauri pauni ob 2nd','Sasti OC']);
 assert.deepEqual(r.options.sites,['Gauri Pauni OC (2nd)','Sasti OC'],'the Site selector lists each site once, by its OC name');
 assert.deepEqual([...new Set(r.details.map(d=>d.site))].sort(),['Sasti OC','gauri pauni ob 2nd']);assert.deepEqual(r.ot.map(e=>[e.severity,e.site]),[['red','Sasti OC'],['yellow','gauri pauni ob 2nd'],['yellow','Sasti OC']],'Shift A at gauri pauni and Shift B at Sasti is a two-site case, shown at both sites');
 assert.deepEqual([...new Set(r.exceptions.map(e=>e.site))],['gauri pauni ob 2nd']);
 assert.deepEqual([...new Set(r.attendanceEquipment.map(x=>x.site))].sort(),['Sasti OC','gauri pauni ob 2nd']);
});
test('driver history counts actual duties month by month for every driver, beside the OT counts',()=>{
 const range={yearFrom:'2026-11-01',yearTo:'2026-12-31',monthFrom:'2026-12-01',monthTo:'2026-12-31'};
 const event=(id,dutyDate,severity)=>({id,employeeKey:'A',siteKey:'sasti ob',dutyDates:[dutyDate],dates:dutyDate,severity,reason:severity,shifts:'',logBook:'VLB',equipment:'',combinedHours:15,books:''});
 const duty=(employeeKey,day)=>({employeeKey,siteKey:'sasti ob',date:day});
 const tally=otDriverTally([event('1','2026-11-05','red'),event('2','2026-12-02','orange')],range,[duty('A','2026-11-05'),duty('A','2026-11-06'),duty('A','2026-12-02'),duty('B','2026-12-03'),duty('B','2026-10-30')]);
 assert.deepEqual(tally.map(d=>[d.employeeKey,d.duties,d.year.total,d.month.total,d.events.length]),[['A',{'2026-11':2,'2026-12':1},2,1,2],['B',{'2026-12':1},0,0,0]],'a driver with duties and no OT is listed; duties outside the year are left out');
 assert.deepEqual(otDriverTally([event('1','2026-11-05','red')],range).map(d=>d.duties),[{}]);
 // The attendance rows carry the driver key that joins them to this history.
 const rows=report([card(1,1),card(2,2)]).attendanceEquipment;assert.deepEqual(rows.map(x=>x.employeeKey),[rows[0].employeeKey,rows[0].employeeKey]);assert.ok(rows[0].employeeKey);
});
test('OT duty lines list every duty with the colour of its case, its equipment category and the other shift worked',()=>{
 const other={...assets[1],group:'water tanker'};
 const r=buildManpowerReport({records:[card(1,1),card(2,2),card(3,1,{assetId:2,door:'V2',employeeId:22,caliberId:'102'})],assets:[assets[0],other],employees:[employees[0],{...employees[1],name:'Driver Two',designation:'Tanker Driver'}],shifts,filters:{from:date,to:date}});
 assert.deepEqual(r.otDuties.map(d=>[d.employeeName,d.shift,d.flag,d.equipment,d.others,d.category,d.logBook,d.doors]),[
  ['Driver One','S1','normal','Tipper','Also worked S2','Category not in Employee master','VLB','V1'],
  ['Driver Two','S1','normal','Water Tanker','','Tanker Driver','VLB','V2'],
  ['Driver One','S2','red','Tipper','Also worked S1','Category not in Employee master','VLB','V1']]);
 // Owner, 28 Nov 2026: Shift A + Shift B makes Shift B the OT duty; Shift A is a normal duty linked to the case.
 assert.equal(r.otDuties[0].flagLabel,'Normal duty · first shift of RED case (OT is the later shift)');assert.match(r.otDuties[2].flagLabel,/^RED/);assert.equal(r.otDuties[1].flagLabel,'Normal duty');
 assert.equal(r.ot.length,1,'one case');assert.equal(r.ot[0].otShifts,date+' S2','the case names its OT shift');
 assert.deepEqual(report([card(1,1),card(2,2)],{filters:{from:date,to:date,shift:'S2'}}).otDuties.map(d=>d.shift),['S2'],'the Shift selection keeps only matching duties');
 const lmv=card(4,3,{employeeId:22,caliberId:'102',assetId:2,door:'V2'},{book_type:'lmv'});
 assert.deepEqual(buildManpowerReport({records:[lmv],assets,employees,shifts,filters:{from:date,to:date}}).otDuties.map(d=>[d.logBook,d.flag]),[['LMV','normal']],'LMV duties are part of the OT duty count');
});
// Owner, 28 Nov 2026 (Jayant OC, Shift Night showed an orange box): a 12-hour Day / Night duty beside a Shift A / B / C duty of
// the same date is checked (brown), never coloured red or orange by the 8-hour patterns.
test('a Day or Night duty beside Shift A, B or C makes the day brown, not red or orange',()=>{
 const both=[...shifts,{id:'40',site,shiftCode:'D',shiftName:'Shift Day',startTime:'06:00',endTime:'18:00',status:'Active'},{id:'41',site,shiftCode:'N',shiftName:'Shift Night',startTime:'18:00',endTime:'06:00',status:'Active'}];
 const night=card(3,1,{shiftName:'Night',bookShiftCode:'N',shiftId:41,masterShiftStart:'18:00',assetId:2,door:'V2'});
 const mixed=buildManpowerReport({records:[card(1,1),card(2,3),night],assets,employees,shifts:both,filters:{from:date,to:date}});
 const flags=mixed.otDuties.filter(d=>d.employeeName==='Driver One').map(d=>d.flag);
 assert.ok(!flags.includes('orange')&&!flags.includes('red'),'no 8-hour colour on a mixed day: '+flags);
 assert.deepEqual(flags.filter(f=>f==='review').length,2,'the later duties are brown, the first is a normal duty');
 assert.equal(mixed.ot.length,1);assert.equal(mixed.ot[0].severity,'review');assert.match(mixed.ot[0].reason,/12-hour \(Day \/ Night\) and 8-hour/);
 // Without the Night card the same Shift A + Shift C day is orange, on Shift C.
 const plain=buildManpowerReport({records:[card(1,1),card(2,3)],assets,employees,shifts:both,filters:{from:date,to:date}});
 assert.deepEqual(plain.otDuties.map(d=>[d.shift,d.flag]),[['S1','normal'],['S3','orange']]);
});
test('assignment and summary rows carry the keys the Manpower by Category steps count with',()=>{
 const flawed=card(3,3,{},{site:'Jayant OC'});
 const r=report([card(1,1),card(2,2,{assetId:2,door:'V2'}),flawed]);
 assert.deepEqual(r.details.map(d=>[d.siteKey,d.equipment,d.assetKey,d.employeeKey,Boolean(d.dutyKey)]),[['sasti ob','Tipper','sasti ob|V1','CMLL101',true],['sasti ob','Tipper','sasti ob|V2','CMLL101',true],['jayant ob','Tipper','','',false]],'a card left out of totals carries no key');
 assert.equal(new Set(r.details.map(d=>d.assetKey).filter(Boolean)).size,r.totals.assets);
 assert.equal(new Set(r.details.map(d=>d.employeeKey).filter(Boolean)).size,r.totals.employees);
 assert.equal(new Set(r.details.map(d=>d.dutyKey).filter(Boolean)).size,r.totals.duties);
 assert.deepEqual(r.summary.map(s=>[s.siteKey,s.equipment]),[['sasti ob','Tipper'],['sasti ob','Tipper']]);
});
test('reconciliation lists the site fleet from the Equipment master and what each machine did per shift',()=>{
 const fleetAssets=[...assets.slice(0,4).map((a,i)=>({...a,currentLocation:site,chassisNo:'CH'+i})),{...assets[4],currentLocation:'Jayant OC',chassisNo:'CH9'}];
 const records=[card(1,1),card(2,1,{assetId:2,door:'V2',totalTrips:0,closingKmr:1000}),card(3,2,{assetId:5,door:'V5'}),card(4,1,{assetId:3,door:'V3',totalTrips:0})];
 const r=buildManpowerReport({records,assets:fleetAssets,employees,shifts,filters:{from:date,to:date}});
 assert.deepEqual(r.fleet.map(m=>[m.siteKey,m.door,m.equipment]),[['sasti ob','V1','Tipper'],['sasti ob','V2','Tipper'],['sasti ob','V3','Tipper'],['sasti ob','V4','Tipper']],'machines the master places at another site are not in this site’s fleet');
 const work=Object.fromEntries(r.fleetWork.map(w=>[w.door+w.shift,[w.inFleet,w.active,w.zeroKm,w.trips,w.km]]));
 assert.deepEqual(work,{V1S1:[true,true,false,5,100],V2S1:[true,false,true,0,0],V3S1:[true,false,false,0,100],V5S2:[false,true,false,5,100]},'a zero-trip card is not active; zero km is marked apart; a card of a machine now at another site is outside the fleet list');
 assert.ok(r.fleetWork.every(w=>w.siteKey==='sasti ob'&&w.logBook==='VLB'));
});

// Repeat opens of the attendance read (owner, 24 Nov 2026: "instant next"): the answer and the weeks that ended at least two
// days ago are kept, and used again only while every card, batch, link, zero-trip entry and master behind them is unchanged.
test('the attendance cache keeps text by key, for its time, within its size',()=>{
 let time=0;const cache=createTextCache({maxBytes:10,now:()=>time});
 cache.set('a','1234',1000);cache.set('b','5678',1000);
 assert.equal(cache.get('a'),'1234');
 cache.set('c','9999',1000);
 assert.equal(cache.get('b'),null,'the one used longest ago leaves first');assert.equal(cache.get('a'),'1234');
 cache.set('big','123456',1000);assert.equal(cache.get('big'),null,'more than half the cache is not kept');
 time=1000;assert.equal(cache.get('a'),null,'old text is not used');
 const off=createTextCache({maxBytes:0});off.set('a','1',1000);assert.equal(off.get('a'),null);
});
const onDay=(id,day,shift,patch={})=>card(id,shift,{bookDate:day,...patch});
const monthCards=()=>[onDay(1,'2026-11-02',1),onDay(2,'2026-11-07',3),onDay(3,'2026-11-08',1),onDay(4,'2026-11-10',2),onDay(5,'2026-11-16',1)];
test('a repeat open of the same attendance dates is answered at once, and a change rebuilds only its week',async()=>{
 const cards=monthCards(),builds=[],answerCache=createTextCache(),range={from:'2026-11-01',to:'2026-11-16'};
 const h=apiHarness({sites:null},cards,{batches:lockedBatches(),answerCache,today:'2026-11-30',builds});
 const reads=()=>h.calls.filter(c=>c.sql.includes('json_agg(c ORDER BY')).length;
 const first=await h.run({...range,view:'attendance'},'/api/reports/manpower/attendance');
 assert.equal(first.status,200);assert.deepEqual(builds,['attendance-week','attendance-week','attendance-week','attendance-answer']);assert.equal(reads(),3);
 // Another screen asks for the same dates: nothing is read or built again, and the connection is still given back.
 const again=await h.run(range,'/api/reports/manpower/attendance');
 assert.deepEqual(again.result,first.result);assert.equal(builds.length,4);assert.equal(reads(),3);assert.equal(again.released,true);assert.equal(h.calls.at(-1).sql,'COMMIT');
 // A card of 16 Nov is corrected: only its week is read and built again.
 Object.assign(cards[4],{revision:2,data:{...cards[4].data,employeeId:22,caliberId:'102'}});
 const edited=await h.run(range,'/api/reports/manpower/attendance');
 assert.deepEqual(builds.slice(4),['attendance-week','attendance-answer']);assert.equal(reads(),4);
 assert.ok(edited.result.otDuties.some(d=>d.employeeId==='102'),'the correction shows');
 const fresh=(await apiHarness({sites:null},cards,{batches:lockedBatches(),today:'2026-11-30'}).run(range,'/api/reports/manpower/attendance')).result;
 assert.deepEqual({...edited.result,generatedAt:0},{...fresh,generatedAt:0},'the same as a read with nothing kept');
 // A reopened shift on 2 Nov changes that week's batches: that week is built again.
 const reopened=lockedBatches(['Sasti OC|2026-11-02|S1']);
 const h2=apiHarness({sites:null},cards,{batches:reopened,answerCache,today:'2026-11-30',builds:[]});
 await h2.run(range,'/api/reports/manpower/attendance');assert.deepEqual(h2.builds,['attendance-week','attendance-answer']);
 // The HR feed and a site login never get this answer.
 const hr=await h.run(range,'/api/integrations/hr/attendance');assert.equal(hr.status,200);assert.ok(!('lockedDays' in hr.result));
 const site=apiHarness({sites:['jayant ob']},cards,{batches:lockedBatches(),answerCache,today:'2026-11-30',builds:[]});
 const siteRead=await site.run(range,'/api/reports/manpower/attendance');
 assert.equal(site.builds.at(-1),'attendance-answer','built for its own sites');assert.deepEqual(siteRead.result.otDuties,[]);
});
test('an answer with recent days is kept five minutes; weeks stay until one of their shifts ends',async()=>{
 // 12:50 on the 12th; Shift A of the 12th ends at 13:00.
 let time=Date.parse('2026-11-12T12:50:00+05:30');
 const builds=[],answerCache=createTextCache({now:()=>time}),range={from:'2026-11-01',to:'2026-11-16'};
 const h=apiHarness({sites:null},monthCards(),{batches:lockedBatches(),answerCache,today:'2026-11-12',builds,more:{clock:()=>time}});
 await h.run(range,'/api/reports/manpower/attendance');assert.equal(builds.length,4);
 time+=4*60_000;await h.run(range,'/api/reports/manpower/attendance');assert.equal(builds.length,4,'within five minutes: the answer is kept');
 time+=2*60_000;await h.run(range,'/api/reports/manpower/attendance');
 // 4 Dec 2026 (Stage 2): the weeks are kept, the recent ones too; only the answer is written again.
 assert.deepEqual(builds.slice(4),['attendance-answer']);
 // 13:05 on the 12th: Shift A of the 12th has ended, so 8-14 Nov is built again; 1-7 and 15-16 Nov stay.
 time=Date.parse('2026-11-12T13:05:00+05:30');await h.run(range,'/api/reports/manpower/attendance');
 assert.deepEqual(builds.slice(5),['attendance-week','attendance-answer']);
});

// Owner, 28 Nov 2026: HR Pulse's roster shows one site. With cut=site the HR feed holds that site only (shared/hr-site-cut.mjs).
test('the HR feed is cut to one site only when HR Pulse asks for it, and each answer is kept under its own key',async()=>{
 const on=(id,day,shift,patch={})=>card(id,shift,{bookDate:day,...patch});
 const cards=[on(1,'2026-11-10',1),on(2,'2026-11-10',2,{employeeId:22,caliberId:'102'})],range={from:'2026-11-09',to:'2026-11-11'};
 const h=apiHarness({sites:null},cards,{batches:lockedBatches()}),path='/api/integrations/hr/attendance';
 const whole=(await h.run(range,path)).result;
 assert.equal(whole.cut,undefined);assert.deepEqual(whole.supports,['site-cut','duty-times']);assert.equal(whole.otDuties.length,2);
 // HR Pulse writes the site its own way; an HR Pulse from before this change sends site without cut and gets every site.
 assert.equal((await h.run({...range,site:'Majri OC'},path)).result.cut,undefined);
 const sasti=(await h.run({...range,site:'Sasti',cut:'site'},path)).result;
 assert.equal(sasti.cut,'site');assert.deepEqual(sasti.otDuties,whole.otDuties);assert.deepEqual(sasti.attendanceEquipment,whole.attendanceEquipment);
 assert.deepEqual(sasti.days,whole.days.filter(d=>d.siteKey==='sasti ob'),'a site\'s day is signed the same, cut or not');
 assert.deepEqual(sasti.misSiteDays,{'2026-11-10':[site]});
 const majri=(await h.run({...range,site:'Majri OC',cut:'site'},path)).result;
 assert.equal(majri.cut,'site');assert.deepEqual([majri.otDuties.length,majri.attendanceEquipment.length,majri.days.length],[0,0,0]);
 assert.deepEqual(majri.misSiteDays,{'2026-11-10':[site]},'HR Pulse is told where the lines were');
 // The signature check is not cut and says what the feed can do.
 const days=(await h.run({...range,only:'days',site:'Majri OC',cut:'site'},path)).result;
 assert.deepEqual(Object.keys(days).sort(),['days','generatedAt','pendingDays','supports']);assert.deepEqual(days.days,whole.days);
 // The nightly check of HR Pulse's saved days (28 Nov 2026) asks this server itself and gets the same signatures, for every site.
 assert.ok(whole.days.length>0);assert.deepEqual(await h.hrFeedDays(range),whole.days);
 await assert.rejects(h.hrFeedDays({from:'2026-10-01',to:'2026-10-02'}),error=>error.status===400&&/1 November 2026/.test(error.message));
 // The whole answer is still served whole after the cut ones were kept.
 assert.equal((await h.run(range,path)).result.otDuties.length,2);
 // Pulse-II's own register is never cut.
 const register=(await h.run({...range,site:'Majri OC',cut:'site',view:'attendance'},'/api/reports/manpower/attendance')).result;
 assert.equal(register.cut,undefined);assert.equal(register.otDuties.length,2);
});

// Final Attendance Roster (owner, 28 Nov 2026): the server reads the register for itself, one site at a time, and gets the
// answer the screen gets, so the roster and Attendance Month-wise always count the same duties.
test('the register read the server makes itself gives the same answer as the route',async()=>{
 const cards=[card(1,1)],h=apiHarness({sites:null},cards,{batches:lockedBatches()});
 const route=(await h.run({from:date,to:date},'/api/reports/manpower/attendance')).result;
 const own=await h.attendanceRead({from:date,to:date,scope:{sites:null}});
 assert.ok(own.otDuties.length>0&&own.lockedDays.length>0);
 assert.deepEqual({...own,generatedAt:''},{...route,generatedAt:''});
 const one=await h.attendanceRead({from:date,to:date,scope:{sites:['sasti ob']}});
 assert.deepEqual(one.otDuties.map(d=>d.siteKey),own.otDuties.filter(d=>d.siteKey==='sasti ob').map(d=>d.siteKey));
 assert.ok(one.otDuties.every(d=>Array.isArray(d.logBooks)&&'trips' in d&&'hours' in d),'a duty carries its log books, trips and hours: the OT rule reads them');
 await assert.rejects(h.attendanceRead({from:'2026-10-01',to:'2026-10-02',scope:{sites:null}}),error=>error.status===400&&/1 November 2026/.test(error.message));
});

// Owner, 28 Nov 2026: "plz make the MIS read faster also". Measured on live that day through HR Pulse, one day of one site:
// 21 s the first time, 3 to 5 s when the answer was already kept, and the store of kept texts full (190 of 200 MB, 24
// texts) with 6 hits against 73 misses.
test('the master lists are read again only when one of them has changed',async()=>{
 const {createKeptMasters,MASTERS_MARK_SQL,MASTERS_KEY_SQL}=await import('../server/routes/manpower-report-api.mjs');
 let answer={n:3,mark:'m1'},reads=0,hashRun=0;
 // Every mark that moves here comes with a new hash of the Employee master: a field the reports read changed.
 const client={async query(sql,args){
  assert.ok(args[0].includes('Employee master')&&args[0].includes('Shift Master'));
  if(sql===MASTERS_KEY_SQL)return {rows:[{master_name:'Employee master',hash:String(++hashRun).padStart(32,'0')}]};
  assert.equal(sql,MASTERS_MARK_SQL);return {rows:answer?[answer]:[]};}};
 const keep=createKeptMasters({read:async()=>{reads++;return {shifts:[{id:'31'}],mastersJson:'{"employees":['+reads+']}'};}});
 const first=await keep(client),again=await keep(client);
 assert.equal(reads,1,'the same count and mark: the lists are not read again');
 assert.deepEqual([first.kept,again.kept],[false,true]);
 assert.equal(again.mastersJson,first.mastersJson);assert.equal(again.mastersKey,first.mastersKey);assert.match(first.mastersKey,/^[0-9a-f]{64}$/);assert.deepEqual(again.shifts,[{id:'31'}]);
 // A line edited (a new mark), then a line removed (a new count): each is read again, once.
 answer={n:3,mark:'m2'};const edited=await keep(client);
 assert.deepEqual([reads,edited.kept],[2,false]);assert.notEqual(edited.mastersKey,first.mastersKey);
 answer={n:2,mark:'m2'};await keep(client);await keep(client);
 assert.equal(reads,3);
 // A database that does not answer the question: the lists are read every time, as before.
 answer=null;const none=await keep(client);await keep(client);
 assert.deepEqual([reads,none.kept],[5,false]);
});

// 4 Dec 2026, live after Stage 2: OT asked 176 kept dates and found 0. HR Pulse's minute copy writes hrCopiedAt and a new
// employeeMasterRevision on every person it copies; the reports read neither, but the whole-text key moved with them.
test('a master edit outside the report fields keeps the text and the key, and one inside them reads again',async()=>{
 const {createKeptMasters,MASTERS_MARK_SQL,MASTERS_KEY_SQL}=await import('../server/routes/manpower-report-api.mjs');
 const {fingerprint}=await import('../server/services/attendance-answer-cache.mjs');
 const hash=c=>c.repeat(32);
 let mark={n:3,mark:'m1'},lists=[{master_name:'Employee master',hash:hash('a')},{master_name:'Shift Master',hash:hash('b')}],reads=0;
 const asked=[];
 const client={async query(sql){asked.push(sql===MASTERS_MARK_SQL?'mark':sql===MASTERS_KEY_SQL?'key':'other');
  return {rows:sql===MASTERS_MARK_SQL?[mark]:sql===MASTERS_KEY_SQL?lists:[]};}};
 const keep=createKeptMasters({read:async()=>{reads++;return {shifts:[{id:'31',read:reads}],mastersJson:'{"employees":['+reads+']}'};}});
 const first=await keep(client);
 assert.deepEqual([first.kept,reads],[false,1]);assert.match(first.mastersKey,/^[0-9a-f]{64}$/);
 assert.notEqual(first.mastersKey,fingerprint(first.mastersJson),'the key comes from the list hashes, not the text');
 // HR's copy wrote a person: a new mark, the same hashes. The text is not read; the held text, shifts and key come back.
 mark={n:3,mark:'m2'};asked.length=0;
 const copied=await keep(client);
 assert.deepEqual(asked,['mark','key'],'the hashes are asked only because the mark moved');
 assert.deepEqual([copied.kept,reads,copied.changed],[true,1,[]]);
 assert.equal(copied.mastersJson,first.mastersJson);assert.deepEqual(copied.shifts,first.shifts);assert.equal(copied.mastersKey,first.mastersKey);
 asked.length=0;assert.equal((await keep(client)).kept,true);assert.deepEqual(asked,['mark'],'the same mark again: no hash question');
 assert.deepEqual(keep.stats(),{marks:2,sameKey:1,reads:1,lastChange:null});
 // A name edited: the Employee master's hash moves, the text is read again, and the change names the list.
 mark={n:3,mark:'m3'};lists=[{master_name:'Employee master',hash:hash('c')},{master_name:'Shift Master',hash:hash('b')}];
 const renamed=await keep(client);
 assert.deepEqual([renamed.kept,reads,renamed.changed],[false,2,['Employee master']]);
 assert.notEqual(renamed.mastersKey,first.mastersKey);assert.equal(renamed.mastersJson,'{"employees":[2]}');
 const stats=keep.stats();
 assert.deepEqual([stats.marks,stats.sameKey,stats.reads,stats.lastChange.lists],[3,1,2,['Employee master']]);assert.match(stats.lastChange.at,/^\d{4}-\d\d-\d\dT/);
 // A list gone (its last line removed) is a change too.
 mark={n:2,mark:'m4'};lists=[{master_name:'Employee master',hash:hash('c')}];
 const gone=await keep(client);assert.deepEqual([gone.kept,gone.changed],[false,['Shift Master']]);
 // A database that gives no hashes (or none while the mark counts lines): the key is the text's fingerprint, as before.
 mark={n:2,mark:'m5'};lists=[];
 const none=await keep(client);
 assert.deepEqual([none.kept,reads],[false,4]);assert.equal(none.mastersKey,fingerprint(none.mastersJson));
 mark={n:2,mark:'m6'};
 assert.equal((await keep(client)).kept,false,'without hashes a new mark always reads again');
 // narrow:false (REPORT_PREBUILD=0, the way back): no hash question; every mark move reads the text, keyed by the text.
 const wide=createKeptMasters({narrow:false,read:async()=>{reads++;return {shifts:[],mastersJson:'{"employees":['+reads+']}'};}});
 lists=[{master_name:'Employee master',hash:hash('d')}];asked.length=0;
 mark={n:2,mark:'w1'};const one=await wide(client);mark={n:2,mark:'w2'};const two=await wide(client);
 assert.deepEqual(asked,['mark','mark']);assert.deepEqual([one.kept,two.kept],[false,false]);
 assert.equal(two.mastersKey,fingerprint(two.mastersJson));assert.equal(wide.stats().sameKey,0);
});

// Review, 4 Dec 2026: REPORT_PREBUILD=0 is the way back if a key ever misses something, so with it off the master lists are
// read again at every mark move and keyed by their whole text, as before the masters key.
test('with REPORT_PREBUILD off the master lists are read again at every mark move',async()=>{
 const {MASTERS_MARK_SQL,MASTERS_KEY_SQL}=await import('../server/routes/manpower-report-api.mjs');
 const range={from:'2026-11-01',to:'2026-11-16',site:'',shift:'',batch:'',employee:'',asset:'',view:'ot'};
 for(const prebuild of [true,false]){
  const h=apiHarness({sites:null},[card()],{batches:lockedBatches(),today:'2026-11-16',more:{prebuild}}),plain=h.client.query;
  let mark=0,hashAsked=0;
  h.client.query=async(sql,args)=>sql===MASTERS_MARK_SQL?{rows:[{n:3,mark:'m'+(++mark)}]}
   :sql===MASTERS_KEY_SQL?(hashAsked++,{rows:[{master_name:'Employee master',hash:'a'.repeat(32)}]}):plain.call(h.client,sql,args);
  for(let i=0;i<3;i++)assert.equal((await h.run(range)).status,200);
  const m=h.kept.masters();
  if(prebuild){assert.ok(m.sameKey>=2&&hashAsked>=3,'on: a mark move with the same hashes keeps the text');assert.equal(m.reads,1);}
  else{assert.equal(hashAsked,0,'off: the hashes are never asked');assert.deepEqual([m.sameKey,m.reads],[0,m.marks]);assert.ok(m.reads>=3);}
 }
});

// 4 Dec 2026: the masters key holds only REPORT_EMPLOYEE_FIELDS and REPORT_ASSET_FIELDS (with the line ids, lists and order),
// so a kept piece is used again after an edit of any other master field. Here every other field is changed, removed or
// added, the keys are written in another order, and every answer a kept piece can hold must come out the same: the full
// report the Manpower views are cut from, OT, the register and the HR feed. The same build with one read field left off
// the list must come out different, or the fixture could not see a field the lists miss.
test('a master field outside the report lists changes no answer',async()=>{
 const {REPORT_EMPLOYEE_FIELDS,REPORT_ASSET_FIELDS}=await import('../server/routes/manpower-report-api.mjs');
 const jayant='Jayant OC',line=(id,sourceMaster,fields)=>({id,sourceMaster,...fields,site:site,status:'Active',hrCopiedAt:'2026-12-04T10:00:00Z',
  employeeMasterRevision:3,hrContact:'9999999999',hrReportingTo:'Shift Incharge',hrWorkingHours:'8',hrLeavingDate:'',hrListed:true,mobile:'98'+id});
 const people=[
  line('21','Employee master',{caliberId:'101',caliberCode:'CMLL101',employeeId:'101',name:'Driver One',designation:'Dumper Operator'}),
  line('22','ERP Employee master',{erpEmployeeCode:'E-102',employeeCode:'102',empId:'102',employee:'Driver Two',designationName:'Excavator Operator'}),
  line('23','C-Dir Employee master',{empId:'103',idNo:'103',empCode:'103',name:'Helper Three',currentDesignationName:'Fitter'}),
  line('24','Users & employees',{login:'supervisor',code:'104',empId:'104',name:'Shift Supervisor',passwordHash:'x',mustChangePassword:false}),
  line('25','Employee master',{caliberId:'105',name:'Lathe Five',designation:'Lathe Machine Operator'}),
  line('26','Employee master',{caliberId:'106',name:'Zero Trip Six',designation:'Dumper Operator'}),
  line('27','ERP Employee master',{caliberId:'101',name:'Driver One ERP',designation:'Driver'})];
 const machines=[
  {id:'1',door:'V1',reg:'CG10-1',site,category:'Vehicle',group:'Tipper',make:'Volvo',model:'FMX',pulseSyncedAt:'2026-12-04',owner:'Caliber',purchaseDate:'2021-01-01'},
  {id:'2',doorNo:'E2',equipmentName:'Excavator',equipmentCategory:'Excavator',equipmentGroup:'Excavator',makeName:'Komatsu',modelName:'PC450',location:site,pulseSyncedAt:'2026-12-04'},
  {id:'3',lmvDoor:'L3',lmv:true,kind:'LMV',registrationNumber:'CG10-3',itemName:'Bolero',currentLocation:site},
  {id:'4',door:'SM4',equipment:'Surface Miner',category:'Surface Miner',chassisNo:'CH4',engineNo:'EN4',manufacturerSerialNo:'MS4',modelNo:'2200SM',site},
  {id:'5',door:'V5',registration:'CG10-5',site:jayant,category:'Vehicle',group:'Tipper',chassis:'CH5',itemName:'Tipper'},
  {id:'6',door:'V6',site,category:'Vehicle',name:'Water Tanker',sourceMissing:true}];
 const both=[...shifts,...shifts.map(s=>({...s,id:String(Number(s.id)+10),site:jayant}))];
 const on=(id,day,shift,patch={},extra={})=>card(id,shift,{bookDate:day,...patch},extra);
 const cards=[
  on(1,'2026-11-10',1),on(2,'2026-11-09',3),
  on(3,'2026-11-10',2,{assetId:2,door:'E2',employeeId:22,caliberId:'102',employeeName:'Driver Two',openingHmr:300,closingHmr:307},{book_type:'equipment'}),
  on(4,'2026-11-10',1,{assetId:3,door:'L3',employeeId:null,caliberId:'103',employeeName:'Helper Three'},{book_type:'lmv'}),
  on(5,'2026-11-10',2,{assetId:4,door:'SM4',employeeId:24,caliberId:'104',employeeName:'Shift Supervisor',openingHmr:50,closingHmr:58},{book_type:'equipment'}),
  on(6,'2026-11-10',1,{location:jayant,assetId:5,door:'V5'}),
  on(7,'2026-11-11',1,{assetId:6,door:'V6',employeeId:25,caliberId:'105',employeeName:'Lathe Five'}),
  on(8,'2026-11-11',3,{assetId:1,door:'V1',employeeId:null,caliberId:'CMPL101',employeeName:'Driver One'}),
  on(9,'2026-11-11',2,{assetId:null,door:'G9',employeeId:21,caliberId:'101'},{book_type:'equipment'})];
 const attendance=[{date:'2026-11-10',site:'sasti ob',shift:'S1',employee_id:26,asset_id:null,reason:'Rain',remarks:''},
  {date:'2026-11-11',site:'sasti ob',shift:'S2',employee_id:22,asset_id:2,reason:'No work',remarks:''}];
 const filters=manpowerFilters({from:'2026-11-09',to:'2026-11-11'}),now=Date.parse('2026-11-20T00:00:00Z'),batches=lockedBatches();
 const answers=(employees,assets)=>{
  const at=(parts,more={})=>buildManpowerReport({records:linkVlbTripHandovers(cards),attendance,assets,employees,shifts:both,batches,filters,now,parts,...more});
  return {all:at('all'),days:at('all',{dayOptions:true}),ot:at('ot'),register:at('attendance',{lockedOnly:true}),hr:at('hr-attendance',{lockedOnly:true,punched:['101|sasti ob|2026-11-10']})};
 };
 // Every field outside the list: changed or removed by turns, a few added, and the key order turned round.
 const scramble=(lines,kept,added)=>lines.map(entry=>{
  let turn=0;const out={};
  for(const [field,value] of Object.entries(entry).reverse()){
   if(field==='id'||field==='sourceMaster'||kept.includes(field))out[field]=value;
   else if(turn++%2===0)out[field]=typeof value==='string'?'changed '+value:typeof value==='boolean'?!value:value==null?'changed':Number(value)+7;
  }
  for(const [field,value] of Object.entries(added))if(!kept.includes(field))out[field]=value;
  return out;
 });
 const added={hrCopiedAt:'2030-01-01T00:00:00Z',employeeMasterRevision:999,status:'Inactive',hrLeft:true,hrLeavingDate:'2020-01-01',hrNotListedAt:'2026-12-01',
  siteLockedAt:'2026-12-01',siteLockedBy:'someone',pulseWrite:true,source:'hr',importedAt:'2026-12-01',sourceMissing:true,shiftCode:'C'};
 const plain=answers(people,machines);
 // The fixture is a real one: people are named, OT is found, and the register and the HR feed hold duties.
 assert.ok(plain.all.shiftAttendance.length>=5&&plain.ot.ot.length>0&&plain.register.otDuties.length>0&&plain.hr.otDuties.length>0);
 assert.ok(plain.register.otDuties.some(d=>d.category==='Excavator Operator'),'a designation names the category of a duty');
 assert.ok(plain.all.exceptions.some(e=>/normal staff/i.test(e.reason)),'a Lathe designation is normal staff');
 const scrambled=answers(scramble(people,REPORT_EMPLOYEE_FIELDS,added),scramble(machines,REPORT_ASSET_FIELDS,added));
 for(const part of Object.keys(plain))assert.deepEqual(scrambled[part],plain[part],part+': a field outside the lists changed the answer');
 // The fixture sees a read field the lists would miss.
 for(const [field,employeeFields,assetFields] of [['designation',REPORT_EMPLOYEE_FIELDS.filter(f=>f!=='designation'),REPORT_ASSET_FIELDS],
  ['name',REPORT_EMPLOYEE_FIELDS.filter(f=>f!=='name'),REPORT_ASSET_FIELDS],['caliberId',REPORT_EMPLOYEE_FIELDS.filter(f=>f!=='caliberId'),REPORT_ASSET_FIELDS],
  ['door',REPORT_EMPLOYEE_FIELDS,REPORT_ASSET_FIELDS.filter(f=>f!=='door')],['category',REPORT_EMPLOYEE_FIELDS,REPORT_ASSET_FIELDS.filter(f=>f!=='category')]]){
  const missed=answers(scramble(people,employeeFields,added),scramble(machines,assetFields,added));
  assert.ok(Object.keys(plain).some(part=>JSON.stringify(missed[part])!==JSON.stringify(plain[part])),field+' left off the list: the fixture must see it');
 }
});

// Owner, 28 Nov 2026: "Yes, build it" (neighbouring days of the HR feed share built work). The roster asks one day at a
// time, each with the day before and after. Every date is now a piece of its own (test/hr-attendance-day-pieces.test.mjs
// says a piece is the same whichever dates it was built with); these say what the read itself does with them.
const feedCards=()=>{const out=[];let id=0;for(let n=3;n<=14;n++){const day='2026-11-'+String(n).padStart(2,'0');
 out.push(onDay(++id,day,1),onDay(++id,day,2,{employeeId:22,caliberId:'102',assetId:2,door:'V2'}));
 // Shift C and the next day's Shift A by one driver now and then: an OT case over two dates.
 if(n%3===0)out.push(onDay(++id,day,3));}
 return out;};
// The answer one build of exactly the dates asked gives (the review notes date by date, as the pieces list them).
async function directFeed(cards,from,to,extra={}){
 const {buildAttendanceWeek,trimAttendanceWeek,attendanceAnswer}=await import('../server/rules/attendance-read.mjs');
 const filters=manpowerFilters({from,to}),batches=lockedBatches();
 const report=trimAttendanceWeek(buildAttendanceWeek({cards,masters:{assets,employees,shifts},batches,filters,hr:true,scope:{sites:null}}));
 const answer=attendanceAnswer({parts:[{window:{from,to},report}],filters,hr:true,scope:{sites:null},locked:[...lockedSiteDays(shifts,batches)],...extra});
 return JSON.parse(JSON.stringify({...answer,generatedAt:'',...(answer.exceptions?{exceptions:[...answer.exceptions].sort((a,b)=>a.date.localeCompare(b.date))}:{})}));
}
const feedResult=r=>({...r.result,generatedAt:''});

test('the roster\'s day reads share built days: a read builds only what is missing, and at most three dates',async()=>{
 const {createReadTimes}=await import('../server/services/attendance-read-times.mjs');
 const cards=feedCards(),kept=createTextCache(),answers=createTextCache(),readTimes=createReadTimes(),builds=[];
 const h=apiHarness({sites:null},cards,{batches:lockedBatches(),answerCache:kept,today:'2026-11-30',builds,more:{readyAnswers:answers,readTimes}});
 const path='/api/integrations/hr/attendance',day=n=>'2026-11-'+String(n).padStart(2,'0');
 const cardReads=()=>h.calls.filter(c=>c.sql.includes('json_agg(c ORDER BY')).map(c=>[c.args[2],c.args[3]]);
 const ask=async(n,query={site:'Sasti',cut:'site'})=>{const r=await h.run({from:day(n-1),to:day(n+1),...query},path);assert.equal(r.status,200);return r;};
 // 5 Nov: nothing is kept yet, so its three dates are built in one build, as before.
 const first=await ask(5);
 assert.deepEqual(builds,['attendance-days','attendance-answer']);
 assert.deepEqual(cardReads(),[[day(3),day(7)]],'the three dates with a day on either side');
 assert.equal(kept.stats().entries,3,'each date is kept as its own piece');
 assert.deepEqual(feedResult(first),await directFeed(cards,day(4),day(6),{site:'Sasti'}));
 assert.match(first.headers['Server-Timing'],/^punches;dur=\d+, entries;dur=\d+, masters;dur=\d+, batches;dur=\d+, signatures;dur=\d+, keys;dur=\d+, cards;dur=\d+, build;dur=\d+, answer;dur=\d+$/);
 // 6 Nov: 5 and 6 Nov are there; 7 Nov is missing, and the build goes on to 8 and 9 Nov (three dates, one build).
 const second=await ask(6);
 assert.deepEqual(builds.slice(2),['attendance-days','attendance-answer']);
 assert.deepEqual(cardReads().slice(1),[[day(6),day(10)]]);
 assert.equal(kept.stats().entries,6);
 assert.deepEqual(feedResult(second),await directFeed(cards,day(5),day(7),{site:'Sasti'}));
 // 7 and 8 Nov: every date is already built. No card is read and nothing is built; only the answer is written.
 const third=await ask(7),fourth=await ask(8);
 assert.deepEqual(builds.slice(4),['attendance-answer','attendance-answer']);assert.equal(cardReads().length,2);
 assert.deepEqual(feedResult(third),await directFeed(cards,day(6),day(8),{site:'Sasti'}));
 assert.deepEqual(feedResult(fourth),await directFeed(cards,day(7),day(9),{site:'Sasti'}));
 // 9 Nov: 10 Nov is missing; again three dates in one build.
 await ask(9);
 assert.deepEqual(cardReads().slice(2),[[day(9),day(13)]]);assert.equal(kept.stats().entries,9);
 // Five day reads: three builds of three dates (before: five builds of three dates).
 assert.equal(builds.filter(task=>task==='attendance-days').length,3);
 // Another site's roster and the saved-days check use the same pieces: nothing is read or built for them.
 const other=await ask(7,{site:'Jayant OC',cut:'site'});
 const check=await h.run({from:day(4),to:day(12),only:'days'},path);
 assert.equal(cardReads().length,3);assert.equal(builds.filter(task=>task==='attendance-days').length,3);
 assert.deepEqual(feedResult(other),await directFeed(cards,day(6),day(8),{site:'Jayant OC'}));
 assert.deepEqual(feedResult(check),await directFeed(cards,day(4),day(12),{only:'days'}));
 assert.ok(check.result.days.length>=9,'a signature for every locked day of the dates');
 // The same day again: the kept answer.
 const again=await ask(7);
 assert.deepEqual(again.result,third.result);assert.match(again.headers['Server-Timing'],/keys;dur=\d+$/);
 // What the reads say of themselves.
 const told=readTimes.stats().latest.map(r=>[r.from,r.datesFound??null,r.datesBuilt??null,r.ahead??null]);
 assert.deepEqual(told,[['kept answer',null,null,null],['kept days',9,0,0],['kept days',3,0,0],['build',2,3,2],['kept days',3,0,0],['kept days',3,0,0],['build',2,3,2],['build',0,3,0]]);
});

test('two reads that need the same date at the same moment share one build',async()=>{
 const cards=feedCards(),builds=[];
 const h=apiHarness({sites:null},cards,{batches:lockedBatches(),today:'2026-11-30',builds});
 const path='/api/integrations/hr/attendance',cardReads=()=>h.calls.filter(c=>c.sql.includes('json_agg(c ORDER BY')).map(c=>[c.args[2],c.args[3]]);
 // The roster reads two days at a time: 5 Nov (4 to 6) and 6 Nov (5 to 7) start together.
 const [a,b]=await Promise.all([h.run({from:'2026-11-04',to:'2026-11-06',site:'Sasti',cut:'site'},path),h.run({from:'2026-11-05',to:'2026-11-07',site:'Sasti',cut:'site'},path)]);
 assert.deepEqual([a.status,b.status],[200,200]);
 // 5 and 6 Nov are built once, by the first read; the second builds only 7 Nov (and on to 8 and 9 Nov).
 assert.deepEqual(cardReads(),[['2026-11-03','2026-11-07'],['2026-11-06','2026-11-10']]);
 assert.equal(builds.filter(task=>task==='attendance-days').length,2);
 assert.deepEqual(feedResult(a),await directFeed(cards,'2026-11-04','2026-11-06',{site:'Sasti'}));
 assert.deepEqual(feedResult(b),await directFeed(cards,'2026-11-05','2026-11-07',{site:'Sasti'}));
});

test('a date that changes is built again, alone; yesterday and today are kept until a shift ends; a failed build gives its dates up',async()=>{
 const cards=feedCards(),kept=createTextCache(),builds=[];
 const h=apiHarness({sites:null},cards,{batches:lockedBatches(),answerCache:kept,today:'2026-11-30',builds});
 const path='/api/integrations/hr/attendance',cardReads=()=>h.calls.filter(c=>c.sql.includes('json_agg(c ORDER BY')).map(c=>[c.args[2],c.args[3]]);
 const day5={from:'2026-11-04',to:'2026-11-06',site:'Sasti',cut:'site'};
 await h.run(day5,path);
 // A card of 5 Nov is corrected in MIS: 4, 5 and 6 Nov all have it beside them, so all three are built again.
 const edited=cards.find(c=>c.book_date==='2026-11-05');Object.assign(edited,{revision:2,data:{...edited.data,closingHmr:104}});
 const after=await h.run(day5,path);
 assert.deepEqual(cardReads().slice(1),[['2026-11-03','2026-11-07']]);
 assert.deepEqual(feedResult(after),await directFeed(cards,'2026-11-04','2026-11-06',{site:'Sasti'}));
 // A card of 8 Nov is corrected: 4 to 6 Nov do not have it beside them and stay as they are.
 const far=cards.find(c=>c.book_date==='2026-11-08');Object.assign(far,{revision:2,data:{...far.data,closingHmr:104}});
 const reads=cardReads().length;
 await h.run({...day5,site:'Jayant OC'},path);
 assert.equal(cardReads().length,reads,'nothing is read again for 4 to 6 Nov');
 // Yesterday and today are kept too (4 Dec 2026, Stage 2), until one of their shifts ends; nothing is built past today.
 let now=Date.parse('2026-11-13T12:00:00+05:30');
 const recent=apiHarness({sites:null},cards,{batches:lockedBatches(),answerCache:createTextCache(),today:'2026-11-13',builds:[],more:{clock:()=>now}});
 const recentReads=()=>recent.calls.filter(c=>c.sql.includes('json_agg(c ORDER BY')).map(c=>[c.args[2],c.args[3]]);
 await recent.run({from:'2026-11-12',to:'2026-11-13',site:'Sasti',cut:'site'},path);
 assert.deepEqual(recentReads(),[['2026-11-11','2026-11-14']],'12 and 13 Nov, nothing built past today');
 await recent.run({from:'2026-11-12',to:'2026-11-13',site:'Jayant OC',cut:'site'},path);
 assert.equal(recentReads().length,1,'yesterday and today are kept');
 now=Date.parse('2026-11-13T13:05:00+05:30');
 const later=await recent.run({from:'2026-11-12',to:'2026-11-13',site:'Jayant OC',cut:'site'},path);
 assert.deepEqual(recentReads().slice(1),[['2026-11-12','2026-11-14']],'Shift A of 13 Nov ended: 13 Nov alone is built again');
 assert.equal(later.status,200);
 // A build that fails: the read fails, and the next read builds the dates itself (it does not wait for a build that is gone).
 let fail=true;
 const handlers={},client={query:h.client.query,release(){}};
 registerManpowerReports({get(route,...steps){handlers[route]=steps.at(-1);}},{pool:{connect:async()=>client},keep:false,protect:[()=>{},()=>{},()=>{}],ensureBooks:async()=>{},today:()=>'2026-11-30',answerCache:createTextCache(),
  buildInWorker:(task,input)=>fail&&task==='attendance-days'?Promise.reject(new Error('worker lost')):buildReportInWorker(task,input)});
 const run=query=>new Promise((resolve,reject)=>{void handlers[path]({query,logBookScope:{sites:null}},{set(){return this;},status(){return this;},type(){return this;},send(text){resolve(JSON.parse(text));},json(value){resolve(value);}},reject).catch(reject);});
 await assert.rejects(run(day5),/worker lost/);
 fail=false;
 assert.deepEqual({...(await run(day5)),generatedAt:''},await directFeed(cards,'2026-11-04','2026-11-06',{site:'Sasti'}));
});

test('the times of the reads are kept per step, the newest few are listed, and old ones leave',async()=>{
 const {createReadTimes}=await import('../server/services/attendance-read-times.mjs');
 let time=0;const times=createReadTimes({kept:3,now:()=>time,clock:()=>'t'+time});
 const read=(stepsMs,about)=>{const clock=times.start();for(const [step,ms] of stepsMs){time+=ms;clock.mark(step);}return clock.done(about);};
 const one=read([['punches',1000],['masters',2000],['cards',300],['build',700],['cards',200]],{from:'build'});
 assert.equal(one.ms,4200);assert.deepEqual(one.steps,{punches:1000,masters:2000,cards:500,build:700});
 assert.equal(one.header,'punches;dur=1000, masters;dur=2000, cards;dur=500, build;dur=700');
 read([['punches',0],['masters',10]],{from:'kept answer'});read([['punches',0],['masters',30]],{from:'kept answer'});
 let s=times.stats();
 // A read is stamped when it ends.
 assert.deepEqual([s.reads,s.usualMs,s.worstMs,s.since],[3,30,4200,'t4200']);
 assert.deepEqual(s.answerKept,{reads:2,usualMs:10,worstMs:30,usualSteps:{punches:0,masters:10,cards:0,build:0}});
 assert.deepEqual(s.built.usualSteps,{punches:1000,masters:2000,cards:500,build:700});
 read([['punches',5]],{from:'build'});
 s=times.stats();
 assert.equal(s.reads,3,'only the newest three are kept');assert.deepEqual(s.latest.map(r=>r.ms),[5,30,10]);
});

test('the kept answers, the kept weeks and the built days share the room the one store had',async()=>{
 const {attendanceCacheBytes,attendanceAnswerBytes,attendanceDayBytes}=await import('../server/services/attendance-answer-cache.mjs');
 // 29 Nov 2026: the built days got a store of their own. The three together are still the 200 MB the one store had.
 assert.equal((attendanceCacheBytes({})+attendanceAnswerBytes({})+attendanceDayBytes({}))/1048576,200);
 assert.equal(attendanceDayBytes({})/1048576,30);
 assert.equal(attendanceDayBytes({ATTENDANCE_DAY_CACHE_MB:'0'}),0);assert.equal(attendanceDayBytes({ATTENDANCE_DAY_CACHE_MB:'64'}),64*1048576);assert.equal(attendanceDayBytes({ATTENDANCE_DAY_CACHE_MB:'x'}),30*1048576);
 assert.equal(attendanceAnswerBytes({ATTENDANCE_ANSWER_CACHE_MB:'0'}),0);assert.equal(attendanceAnswerBytes({ATTENDANCE_ANSWER_CACHE_MB:'64'}),64*1048576);
 assert.equal(attendanceCacheBytes({ATTENDANCE_CACHE_MB:'300'}),300*1048576);
});

// 29 Nov 2026: an hour after the built days went live, every read still built all three of its dates. The live database
// returns the batches and the signed days in another order for another range of dates, and the key of a date's piece took
// them in that order, so the same date never had the same key twice.
test('a date\'s key does not depend on the order the database answers in',async()=>{
 const {hrDayKey}=await import('../server/routes/manpower-report-api.mjs');
 const range=manpowerFilters({from:'2026-11-05',to:'2026-11-05'});
 const batches=[{id:'b2',site:'Sasti OC',report_date:'2026-11-05',shift:'S2',closed_at:'x'},{id:'b1',site:'Jayant OC',report_date:'2026-11-05',shift:'S1',closed_at:'x'},{id:'b3',site:'Majri OC',report_date:'2026-11-04',shift:'S1',closed_at:'x'}];
 const signed=[{site:'Sasti OC',date:'2026-11-05',count:3,signature:'3:6:3|b2'},{site:'Jayant OC',date:'2026-11-04',count:1,signature:'1:9:1|b9'},{site:'Majri OC',date:'2026-11-06',count:2,signature:'2:5:2|'}];
 const entries=[{date:'2026-11-05',site:'sasti ob',shift:'S1',employee_id:21},{date:'2026-11-05',site:'jayant ob',shift:'S2',employee_id:22}];
 const changes=[{id:'c2',siteKey:'sasti ob',date:'2026-11-05'},{id:'c1',siteKey:'jayant ob',date:'2026-11-04'}];
 const input={sites:null,range,mastersKey:'m',siteNames:['Sasti OC','Jayant OC','Majri OC'],batches,signed,entries,punched:['101|sasti ob|2026-11-05','102||2026-11-05'],changes};
 const key=hrDayKey(input),turned=list=>[...list].reverse();
 assert.match(key,/^[0-9a-f]{64}$/);
 assert.equal(hrDayKey({...input,siteNames:turned(input.siteNames),batches:turned(batches),signed:turned(signed),entries:turned(entries),punched:turned(input.punched),changes:turned(changes)}),key,'every list the other way round: the same key');
 // Anything the date's lines come from still gives a new key.
 for(const [what,changed] of [['a card corrected',{signed:[{...signed[0],signature:'3:6:4|b2'},...signed.slice(1)]}],['a batch locked again',{batches:[{...batches[0],closure_revision:2},...batches.slice(1)]}],['a site more',{siteNames:[...input.siteNames,'Dhoptala OC']}],
  ['a zero-trip entry more',{entries:[...entries,{date:'2026-11-05',site:'sasti ob',shift:'S3',employee_id:23}]}],['a punch more',{punched:[...input.punched,'103||2026-11-05']}],['a day marked absent',{changes:[...changes,{id:'c3',siteKey:'sasti ob',date:'2026-11-06'}]}],
  ['a master changed',{mastersKey:'m2'}],['another login\'s sites',{sites:['sasti ob']}],['another date',{range:manpowerFilters({from:'2026-11-06',to:'2026-11-06'})}]])
  assert.notEqual(hrDayKey({...input,...changed}),key,what);
});

test('the day reads share built days also when the database answers in a changing order',async()=>{
 const cards=feedCards(),kept=createTextCache(),builds=[];let call=0;
 // The batches come back turned round on every second read, as a database without ORDER BY may give them.
 const h=apiHarness({sites:null},cards,{batches:()=>call++%2?lockedBatches().reverse():lockedBatches(),answerCache:kept,today:'2026-11-30',builds});
 const path='/api/integrations/hr/attendance',cardReads=()=>h.calls.filter(c=>c.sql.includes('json_agg(c ORDER BY')).map(c=>[c.args[2],c.args[3]]);
 const day=n=>'2026-11-'+String(n).padStart(2,'0');
 for(const n of [5,6,7,8])assert.equal((await h.run({from:day(n-1),to:day(n+1),site:'Sasti',cut:'site'},path)).status,200);
 assert.deepEqual(cardReads(),[[day(3),day(7)],[day(6),day(10)]],'two builds for four day reads');
 assert.equal(kept.stats().hits>0,true,'kept dates are found again');
});

// 29 Nov 2026 (owner: "Yes, build it"). Measured on live the morning the built days worked: one date of every site is about
// 5 MB of text, and the built days sat in the store of the kept weeks (160 MB), so about thirty dates filled it. One month
// read for HR Pulse's roster could push out the weeks the Pulse-II attendance screens keep. The live server had no clear
// room for a second store of that size (2.7 to 4.4 GB in use that noon), so the built days are kept packed, in a store of
// their own.
test('a store keeps packed bytes as it keeps text, by their size',()=>{
 const store=createTextCache({maxBytes:100});
 const bytes=new Uint8Array(40).fill(7);
 store.set('a',bytes,1000);store.set('b','x'.repeat(40),1000);
 assert.equal(store.get('a'),bytes,'the same bytes come back');assert.equal(store.get('b'),'x'.repeat(40));
 assert.deepEqual([store.stats().entries,store.stats().kilobytes],[2,0]);
 // 40 more do not fit beside 80: the one used longest ago leaves.
 store.set('c',Buffer.alloc(40),1000);
 assert.equal(store.get('a'),null);assert.equal(store.stats().entries,2);
 // Nothing but text and bytes is kept, and nothing over half the room.
 store.set('d',{length:10},1000);store.set('e',12345,1000);store.set('f',new Uint8Array(51),1000);
 assert.deepEqual([store.get('d'),store.get('e'),store.get('f')],[null,null,null]);
 const big=createTextCache({maxBytes:4*1048576});big.set('k',new Uint8Array(1536*1024),1000);
 assert.deepEqual([big.stats().megabytes,big.stats().kilobytes],[2,1536]);
});

test('a built day packs to a fraction of its text and unpacks to the same text',async()=>{
 const {packDay,unpackDay,attendanceDaysJson,attendanceDaysPacked,attendanceAnswerJson}=await import('../server/rules/attendance-read.mjs');
 const {REPORT_BUILDS}=await import('../server/services/report-builds.mjs');
 assert.equal(REPORT_BUILDS['attendance-days'],attendanceDaysPacked,'the worker hands the days over packed');
 const cards=feedCards(),filters=manpowerFilters({from:'2026-11-05',to:'2026-11-07'}),days=['2026-11-05','2026-11-06','2026-11-07'];
 const input={cardsJson:[JSON.stringify(cards.filter(c=>c.book_date>=filters.contextFrom&&c.book_date<=filters.contextTo))],linksJson:null,mastersJson:JSON.stringify({assets:assets.map(a=>({...a,id:String(a.id)})),employees:employees.map(e=>({...e,id:String(e.id)})),shifts:shifts.map(x=>({...x,id:String(x.id)}))}),
  attendance:[],batches:lockedBatches(),filters,hr:true,scope:{sites:null},punched:[],hrChanges:[],days};
 const texts=attendanceDaysJson(input),packed=attendanceDaysPacked(input);
 assert.deepEqual(Object.keys(packed),days);
 for(const date of days){
  assert.ok(packed[date] instanceof Uint8Array);
  assert.equal(unpackDay(packed[date]),texts[date],date);
  // As it arrives from a worker thread: plain bytes, no longer a Buffer.
  assert.equal(unpackDay(new Uint8Array(packed[date])),texts[date]);
  assert.ok(packed[date].length<texts[date].length/2,'packed '+packed[date].length+' of '+texts[date].length);
 }
 assert.equal(unpackDay(texts[days[0]]),texts[days[0]],'text is left as it is (the weeks of the register)');
 assert.equal(unpackDay(packDay('{"नाम":"रमेश"}')),'{"नाम":"रमेश"}','other scripts survive');
 // The answer is the same from packed days as from their text.
 const answer=json=>({...JSON.parse(attendanceAnswerJson({weeks:days.map(date=>({window:{from:date,to:date},json:json[date]})),filters,hr:true,scope:{sites:null},locked:[...lockedSiteDays(shifts,lockedBatches())],only:'',site:'Sasti',hrTimes:[]})),generatedAt:''});
 assert.deepEqual(answer(packed),answer(texts));
});

test('the HR feed\'s built days go to their own store, packed, and never push out a kept week',async()=>{
 const {ATTENDANCE_DAY_KEEP_MS,ATTENDANCE_WEEK_KEEP_MS,attendanceAnswerCache,attendanceReadyAnswers,attendanceDayPieces}=await import('../server/services/attendance-answer-cache.mjs');
 const {unpackDay}=await import('../server/rules/attendance-read.mjs');
 assert.ok(ATTENDANCE_DAY_KEEP_MS>ATTENDANCE_WEEK_KEEP_MS,'a packed day is small, so it is kept longer');
 assert.ok(attendanceDayPieces&&attendanceDayPieces!==attendanceAnswerCache&&attendanceDayPieces!==attendanceReadyAnswers,'the server has three stores');
 const cards=feedCards(),builds=[],put=[];
 // The weeks store is full to its last byte with two week texts of the register.
 const weeks=createTextCache({maxBytes:2000}),held=createTextCache(),answers=createTextCache();
 weeks.set('week-1','w'.repeat(1000),60_000);weeks.set('week-2','x'.repeat(1000),60_000);
 const days={get:key=>held.get(key),set(key,value,keepMs){put.push({value,keepMs});held.set(key,value,keepMs);},stats:()=>held.stats()};
 const h=apiHarness({sites:null},cards,{batches:lockedBatches(),answerCache:weeks,today:'2026-11-30',builds,more:{readyAnswers:answers,dayPieces:days}});
 const path='/api/integrations/hr/attendance',day=n=>'2026-11-'+String(n).padStart(2,'0');
 const cardReads=()=>h.calls.filter(c=>c.sql.includes('json_agg(c ORDER BY')).map(c=>[c.args[2],c.args[3]]);
 const ask=async n=>{const r=await h.run({from:day(n-1),to:day(n+1),site:'Sasti',cut:'site'},path);assert.equal(r.status,200);return r;};
 const first=await ask(5),second=await ask(6),third=await ask(7),fourth=await ask(8);
 // The reads build as before: 4 to 6 Nov, then 7 to 9 Nov, then nothing.
 assert.deepEqual(cardReads(),[[day(3),day(7)],[day(6),day(10)]]);
 assert.deepEqual(builds,['attendance-days','attendance-answer','attendance-days','attendance-answer','attendance-answer','attendance-answer']);
 // The answers are those of one build of the dates asked.
 assert.deepEqual(feedResult(first),await directFeed(cards,day(4),day(6),{site:'Sasti'}));
 assert.deepEqual(feedResult(second),await directFeed(cards,day(5),day(7),{site:'Sasti'}));
 assert.deepEqual(feedResult(third),await directFeed(cards,day(6),day(8),{site:'Sasti'}));
 assert.deepEqual(feedResult(fourth),await directFeed(cards,day(7),day(9),{site:'Sasti'}));
 // Six dates were kept: all in the days' store, packed, for the days' own time.
 assert.equal(put.length,6);assert.equal(held.stats().entries,6);assert.ok(held.stats().hits>=5,'kept dates are found again');
 for(const {value,keepMs} of put){
  assert.ok(value instanceof Uint8Array,'packed bytes, not text');assert.equal(keepMs,ATTENDANCE_DAY_KEEP_MS);
  assert.match(JSON.parse(unpackDay(value)).filters.from,/^2026-11-0[4-9]$/);
 }
 // The weeks store was not touched: its two weeks are still there, and no read of the feed looked into it.
 assert.deepEqual(weeks.stats(),{entries:2,megabytes:0,kilobytes:2,maxMegabytes:0,hits:0,misses:0});
 assert.equal(weeks.get('week-1'),'w'.repeat(1000));assert.equal(weeks.get('week-2'),'x'.repeat(1000));
 // The register (Attendance Batch-wise and the other Pulse-II screens) keeps its weeks where it did, as text.
 const registerWeeks=createTextCache(),before=put.length;
 const r=apiHarness({sites:null},cards,{batches:lockedBatches(),answerCache:registerWeeks,today:'2026-11-30',more:{readyAnswers:createTextCache(),dayPieces:days}});
 assert.equal((await r.run({from:day(3),to:day(14),view:'attendance'},'/api/reports/manpower/attendance')).status,200);
 assert.ok(registerWeeks.stats().entries>0,'weeks kept');assert.equal(put.length,before,'no week goes to the days\' store');
});

test('the health page shows the built days\' store beside the weeks and the answers',async()=>{
 const {readFile}=await import('node:fs/promises');
 const server=await readFile(new URL('../server.mjs',import.meta.url),'utf8');
 assert.ok(server.includes('attendanceCache:attendanceAnswerCache.stats(),attendanceAnswers:attendanceReadyAnswers.stats(),attendanceDays:attendanceDayPieces.stats()'),'attendanceDays is on the health page');
});

// 29 Nov 2026 (owner: "Yes, look into it", then "Yes, build it"). The afternoon the OT weeks were first kept (PR 617), one
// open of OT & Multiple Duties for 1 to 29 Nov of every site left three week texts of about 35 MB each in the weeks' store.
// They were packed (PR 622), and the same afternoon kept date by date, packed, because a kept week was built again whenever
// one card of nine days was saved. test/ot-day-pieces.test.mjs holds the pieces against one build; these say what the
// read does with them.
test('OT & Multiple Duties keeps its finished dates packed, answers the same from them, and says why a date was built again',async()=>{
 const {OT_DATE_KEEP_MS}=await import('../server/routes/manpower-report-api.mjs');
 const {unpackJson}=await import('../server/rules/packed-json.mjs');
 const {createReadTimes}=await import('../server/services/attendance-read-times.mjs');
 const on=(id,day,shift,patch={})=>card(id,shift,{bookDate:day,...patch});
 const cards=[on(1,'2026-11-02',1),on(2,'2026-11-07',3),on(3,'2026-11-08',1),on(4,'2026-11-10',2),on(5,'2026-11-16',1,{employeeId:22,caliberId:'102'})];
 const range={from:'2026-11-01',to:'2026-11-16',site:'',shift:'',batch:'',employee:'',asset:'',view:'ot'},batches=lockedBatches();
 const held=createTextCache(),put=[],builds=[],otTimes=createReadTimes();
 const days={get:key=>held.get(key),set(key,value,keepMs){put.push({value,keepMs});held.set(key,value,keepMs);},stats:()=>held.stats()};
 // today 30 Nov: every date of 1 to 16 Nov is finished.
 const h=apiHarness({sites:null},cards,{batches,answerCache:createTextCache(),today:'2026-11-30',builds,more:{otDates:days,otTimes}});
 const dayBuilds=()=>builds.filter(t=>t==='manpower-ot-days').length,told=()=>{const r=otTimes.stats().latest[0];return {from:r.from,dates:r.dates,datesKept:r.datesKept,datesBuilt:r.datesBuilt,builds:r.builds,builtAgain:r.builtAgain};};
 const first=await h.run(range);
 assert.equal(first.status,200);assert.equal(dayBuilds(),3,'16 dates in three builds of at most a week');
 assert.equal(put.length,16,'every finished date is kept as its own piece');
 for(const {value,keepMs} of put){
  assert.ok(value instanceof Uint8Array,'packed bytes, not text');assert.equal(keepMs,OT_DATE_KEEP_MS);
  const piece=JSON.parse(unpackJson(value));assert.ok(Array.isArray(piece.otDuties)&&Array.isArray(piece.ot)&&piece.options&&piece.optionsBefore&&piece.optionsAfter,'a whole date');
  assert.ok(piece.otDuties.every(d=>d.date===piece.filters.from),'only its own date');
 }
 assert.deepEqual(told(),{from:'build',dates:16,datesKept:0,datesBuilt:16,builds:3,builtAgain:undefined});
 // Again: nothing is read or built, and the answer from the packed dates is the same.
 const reads=h.calls.filter(c=>c.sql.includes('SELECT l.id')).length,again=await h.run(range);
 assert.equal(dayBuilds(),3,'no date is built again');assert.equal(held.stats().hits,16);assert.equal(h.calls.filter(c=>c.sql.includes('SELECT l.id')).length,reads,'no card is read');
 assert.deepEqual({...again.result,generatedAt:''},{...first.result,generatedAt:''});
 assert.deepEqual(told(),{from:'kept dates',dates:16,datesKept:16,datesBuilt:0,builds:0,builtAgain:undefined});
 const one=buildManpowerReport({records:linkVlbTripHandovers(cards),assets,employees,shifts,filters:manpowerFilters(range),batches});
 assert.deepEqual(again.result.ot,one.ot);assert.deepEqual(again.result.otDuties,one.otDuties);assert.deepEqual(again.result.attendanceShifts,one.attendanceShifts);assert.deepEqual(again.result.otSites,one.otSites);
 // A card of 10 Nov is corrected: 9, 10 and 11 Nov are built again, in one build, and the read says why.
 cards[3]={...cards[3],revision:2,data:{...cards[3].data,closingHmr:109}};
 const edited=await h.run(range);
 assert.equal(dayBuilds(),4);assert.equal(put.length,19);
 assert.deepEqual(told(),{from:'build',dates:16,datesKept:13,datesBuilt:3,builds:1,builtAgain:['cards saved or corrected 2026-11-10 (1 site)']});
 const moved=buildManpowerReport({records:linkVlbTripHandovers(cards),assets,employees,shifts,filters:manpowerFilters(range),batches});
 assert.deepEqual(edited.result.otDuties,moved.otDuties,'the correction is in the answer');
 // A shorter range inside the month uses the same dates: nothing is built.
 const part=await h.run({...range,from:'2026-11-03',to:'2026-11-12'});
 assert.equal(part.status,200);assert.equal(dayBuilds(),4,'a week or a day inside the month is already there');
 const inside=buildManpowerReport({records:linkVlbTripHandovers(cards),assets,employees,shifts,filters:manpowerFilters({...range,from:'2026-11-03',to:'2026-11-12'}),batches});
 assert.deepEqual(part.result.otDuties,inside.otDuties);assert.deepEqual(part.result.ot,inside.ot);
});

test('a Day / Night duty at a site with no Day / Night in the Shift Master takes the hours saved on its card (2 Dec 2026)',()=>{
 // Sasti OC's Shift Master here holds Shift A, B and C only. The card was saved as Day, 08:00, 12 hours. Before the fix the
 // pattern /^(d{1,2}):(d{2})/ matched no time, so the duty had no window at all.
 const at=clock=>Date.parse(date+'T'+clock+':00+05:30');
 const day=card(2,1,{manualShift:'day',shiftName:'Day',shiftId:null,masterShiftStart:'08:00',shiftHours:12,assetId:2,door:'V2'});
 const lines=report([card(1,1),day]).otDuties.filter(d=>d.employeeId==='21'||d.caliberCode==='CMLL101');
 const dayLine=lines.find(d=>d.shift==='D');
 assert.ok(dayLine,'the Day duty is a duty line');
 assert.deepEqual(dayLine.sched,[at('08:00'),at('08:00')+12*3600000],'08:00 to 20:00 IST from the card');
 assert.equal(otDaysOf(lines),0,'a Day card over Shift A is the same work: no OT in the Final Attendance Roster');
 const third=report([card(3,3),card(4,3,{manualShift:'day',shiftName:'Day',shiftId:null,bookShiftCode:'S3',masterShiftStart:'08:00',shiftHours:12,assetId:2,door:'V2'})]).otDuties;
 assert.equal(otDaysOf(third),1,'Day 08:00–20:00 and Shift C 21:00–05:00 do not meet: separate work, one OT day');
});
// One person, one ELB card (owner, 4 Dec 2026: "One card per person"): an old card's second operator stays present until
// the card is converted, and his line names the card it came from, so it is never mistaken for a card of his own.
test('a second operator\'s Present names the card it came from and its first operator',()=>{
 const split=card(5,1,{operatorSplit:{secondOperatorId:22,secondOperatorCaliberId:'102'}});
 const r=report([split]);
 const second=r.attendanceEquipment.find(p=>p.employeeId==='102');
 assert.ok(second,'the second operator of an old card stays present');
 assert.match(second.note,/Second operator on CARD-5 \(first operator Driver One\)/);
 const first=r.attendanceEquipment.find(p=>p.employeeId==='101');
 assert.ok(first);assert.doesNotMatch(first.note,/Second operator/);
});

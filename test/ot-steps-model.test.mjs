// Stage 2b (4 Dec 2026): the steps of OT & Multiple Duties are worked out by shared/ot-steps.mjs, on the server, from the
// joined OT answer. The expected rows are the ones the screen tests asserted when the browser worked them out itself
// (test/ot-shift-drivers.test.mjs, test/mis-report-controls.test.mjs), so the move changes no figure.
import test from 'node:test';
import assert from 'node:assert/strict';
import {otShiftSteps,otDateSteps,otStepsAnswer,otDayFile,otSiteList,otExceptions,linkedDuties,linkedBooks,noOtPick,noOsPick,EVERY} from '../shared/ot-steps.mjs';

// The Shift-wise fixture of test/ot-shift-drivers.test.mjs: E1 red on 01-11 (Shift A + B) and orange on 02-11 (Shift A + C);
// E2 red on 01-11 (Shift B + C), an Excavator; E3 brown in Shift A on 02-11; N1 a normal Shift A duty on both dates.
const duty=(key,date,shift,flag,equipment='Volvo Tippers',name='Driver '+key)=>({id:key+date+shift,date,shift,site:'Jayant OC',siteKey:'jayant ob',employeeKey:key,employeeId:key,caliberCode:'C'+key,employeeName:name,category:'Volvo Driver',equipment,doors:'V'+key,makeModel:'Volvo FMX',logBooks:['VLB'],logBook:'VLB',flag,flagLabel:flag==='normal'?'Normal duty':flag.toUpperCase()+' — fixture',others:'',hours:8,trips:5,books:'CARD-'+key+'-'+date+'-'+shift,batches:'B-'+date+'-'+shift});
const otDuties=[duty('E1','2026-11-01','S1','red'),duty('E1','2026-11-01','S2','red'),duty('E1','2026-11-02','S1','orange'),duty('E1','2026-11-02','S3','orange'),
 duty('E2','2026-11-01','S2','red','Excavator'),duty('E2','2026-11-01','S3','red','Excavator'),duty('E3','2026-11-02','S1','review'),duty('N1','2026-11-01','S1','normal'),duty('N1','2026-11-02','S1','normal')];
const event=(id,key,severity,shifts)=>({id,employeeKey:key,siteKey:'jayant ob',site:'Jayant OC',severity,reason:severity.toUpperCase()+' — fixture',logBook:'VLB',logBooks:['VLB'],shifts,combinedHours:16,books:'CARD'});
const ot=[event('c1','E1','red','2026-11-01 S1; 2026-11-01 S2'),event('c2','E1','orange','2026-11-02 S1; 2026-11-02 S3'),event('c3','E2','red','2026-11-01 S2; 2026-11-01 S3'),event('c4','E3','review','2026-11-02 S1')];
const report={generatedAt:'2026-11-28T10:00:00Z',ot,otDuties,otSites:[{site:'Jayant OC',siteKey:'jayant ob',red:2},{site:'Sasti OC',siteKey:'sasti ob',red:0}],exceptions:[],notes:[]};
const range={from:'2026-11-01',to:'2026-11-02'},sites=otSiteList(report);

test('the sites of the screen are the answer\'s sites, narrowed by the Site selection, without their tallies',()=>{
 assert.deepEqual(sites,[{site:'Jayant OC',siteKey:'jayant ob'},{site:'Sasti OC',siteKey:'sasti ob'}]);
 assert.deepEqual(otSiteList(report,'Sasti OC'),[{site:'Sasti OC',siteKey:'sasti ob'}]);
});

test('Shift-wise: sites, shifts, the drivers of a shift, a colour, a driver, his case and its cards, as the screen counted them',()=>{
 const steps=pick=>otShiftSteps(report,{...range,sites,pick:{...noOsPick,...pick}});
 assert.deepEqual(steps({}).siteRows.map(r=>[r.site,r.drivers,r.red,r.orange,r.review,r.ot,r.duties]),[['Jayant OC',3,2,1,1,7,9],['Sasti OC',0,0,0,0,0,0],['All sites',3,2,1,1,7,9]],'drivers are counted once; E1 is in Red and in Orange');
 assert.deepEqual(steps({}).shiftRows,[],'no site open: no shift lines');
 const site=steps({siteKey:'jayant ob'});
 assert.deepEqual(site.shiftRows.map(r=>[r.shift,r.drivers,r.red,r.orange,r.review,r.ot,r.duties]),[['Shift A',2,1,1,1,3,5],['Shift B',2,2,0,0,2,2],['Shift C',2,1,1,0,2,2],['All shifts',3,2,1,1,7,9]]);
 const shiftA=steps({siteKey:'jayant ob',shift:'S1'});
 assert.deepEqual(shiftA.drivers.map(r=>[r.employeeId,r.red,r.orange,r.review,r.ot,r.duties,r.dates]),[['E1',1,1,0,2,2,'01-11-26, 02-11-26'],['E3',0,0,1,1,1,'02-11-26']],'all his colours on his own line');
 assert.equal(shiftA.drivers[0].flag,'red');assert.equal(shiftA.drivers[0].driverId,'E1|jayant ob');
 assert.ok(!('otMonthRed' in shiftA.drivers[0]),'month and year counts are added on the screen');
 assert.deepEqual(steps({siteKey:'jayant ob',shift:'S1',flag:'orange'}).drivers.map(r=>[r.employeeId,r.red,r.orange]),[['E1',1,1]]);
 const opened=steps({siteKey:'jayant ob',shift:'S1',driver:'E1|jayant ob'});
 assert.equal(opened.driver,'E1|jayant ob');assert.deepEqual(opened.otDays.map(r=>r.date),['2026-11-01','2026-11-02']);
 const theCase=steps({siteKey:'jayant ob',shift:'S1',driver:'E1|jayant ob',duty:'E12026-11-02S1'});
 assert.deepEqual(theCase.caseRows.map(c=>c.id),['c2']);
 assert.deepEqual(theCase.caseDuties.map(r=>r.id),['E12026-11-02S1','E12026-11-02S3'],'every shift of the case, with its cards');
});

test('a two-site case keeps the other site in the pairs and the case cards with one site open',()=>{
 const here={...duty('E5','2026-11-01','S1','yellow'),id:'E5-jayant'},there={...duty('E5','2026-11-01','S2','yellow'),id:'E5-sasti',site:'Sasti OC',siteKey:'sasti ob',doors:'V55'};
 const two={...event('c5@jayant ob','E5','yellow','2026-11-01 S1; 2026-11-01 S2'),dutyKeys:['E5-jayant','E5-sasti'],twoSites:true};
 const both={...report,otDuties:[...otDuties,here,there],ot:[...ot,two]};
 const shiftA=otShiftSteps(both,{...range,sites,pick:{siteKey:'jayant ob',shift:'S1'}});
 const e5=shiftA.drivers.find(d=>d.employeeId==='E5');
 assert.deepEqual(e5.pairs,[{normal:'01-11 · Shift A · VE5',ot:'01-11 · Shift B · V55 · Sasti OC',severity:'yellow'}],'the other site is named in the pair');
 const cards=otShiftSteps(both,{...range,sites,pick:{siteKey:'jayant ob',shift:'S1',driver:'E5|jayant ob',duty:'E5-jayant'}});
 assert.deepEqual(cards.caseDuties.map(r=>r.id),['E5-jayant','E5-sasti'],'the Sasti shift is listed with the case');
});

// The Date by shift fixture of test/mis-report-controls.test.mjs: 137 red cases on 10 Nov at Sasti, two in three Shift A +
// Shift B (91), the rest Shift B + Shift C (46); odd drivers a Tipper, even ones an Excavator; ten more normal Shift A duties.
const day='2026-11-10';
const cases137=Array.from({length:137},(_,id)=>({id,date:day,site:'Sasti OC',shift:'S1',employeeId:'E'+id,employeeKey:'E'+id,siteKey:'sasti ob',category:id%2?'Volvo Driver':'Dumper Operator',dates:day,employeeName:'Example',hours:0,trips:null,reason:'RED — Back-to-back OT',severity:'red',combinedHours:15,
 startDate:day,startShift:id%3?'S1':'S3',logBooks:id?[['VLB','ELB','LMV'][id%3]]:['VLB','ELB'],logBook:id?['VLB','ELB','LMV'][id%3]:'VLB + ELB'}));
const pair=id=>id%3?['S1','S2']:['S2','S3'],machine=id=>id%2?'Tipper':'Excavator';
const dateDuty=(id,code,flag,key='E'+id)=>({id:key+code,date:day,shift:code,site:'Sasti OC',siteKey:'sasti ob',employeeKey:key,employeeId:key,caliberCode:'C'+key,employeeName:'Example',category:'Volvo Driver',equipment:machine(id),doors:'V'+key,makeModel:'Volvo FMX',logBooks:flag==='normal'?['VLB']:cases137[id].logBooks,logBook:'VLB',flag,flagLabel:flag==='normal'?'Normal duty':'RED — Back-to-back OT',others:'',hours:8,trips:null,books:'CARD'});
const dateReport={ot:cases137.map(r=>({...r,shifts:pair(r.id).map(code=>day+' '+code).join('; ')})),otDuties:[...cases137.flatMap(r=>pair(r.id).map(code=>dateDuty(r.id,code,'red'))),...Array.from({length:10},(_,i)=>dateDuty(1,'S1','normal','N'+i))],
 otSites:[{site:'Jayant OC',siteKey:'jayant ob'},{site:'Sasti OC',siteKey:'sasti ob'}],exceptions:[{id:'x1',siteKey:'sasti ob',logBook:'LMV'},{id:'x2',siteKey:'jayant ob',logBook:'VLB'}],notes:['n']};
const oneDay={from:day,to:day},dateSites=otSiteList(dateReport);

test('Date by shift: the site lines, the date by shift table and its boxes, as the screen counted them',()=>{
 const closed=otDateSteps(dateReport,{...oneDay,sites:dateSites,pick:noOtPick});
 assert.deepEqual(closed.siteRows.map(r=>[r.site,r.duties,r.red,r.redPct,r.orangePct,r.drivers]),[['Sasti OC',284,137,'96.5%','0%',137],['Jayant OC',0,0,'—','—',0],['All sites',284,137,'96.5%','0%',137]]);
 assert.deepEqual(closed.dateRows,[],'no site open: no date lines');
 assert.deepEqual(closed.notice,{otCases:137,drivers:137,rows:284,unitsLine:closed.notice.unitsLine,twoSiteCases:0});
 assert.match(closed.notice.unitsLine,/^284 duty rows · /);
 const sasti=otDateSteps(dateReport,{...oneDay,sites:dateSites,pick:{...noOtPick,siteKey:'sasti ob'}});
 assert.deepEqual(sasti.dateRows.map(r=>[r.date,r.S1_duties,r.S1_red,r.S2_red,r.S3_duties,r.duties,r.ot,r.redPct]),[['10-11-26',101,91,137,46,284,274,'96.5%']]);
 assert.equal(sasti.oneDate,true);assert.deepEqual(sasti.gridShifts,['S1','S2','S3']);
 assert.deepEqual(sasti.strip,[{equipment:'Tipper',n:146},{equipment:'Excavator',n:138}],'the category strip with its duties');
 const shiftA=otDateSteps(dateReport,{...oneDay,sites:dateSites,pick:{...noOtPick,siteKey:'sasti ob',scope:true,date:day,shift:'S1'}});
 assert.deepEqual([...shiftA.categories,shiftA.everyCategory].map(c=>[c.equipment,c.duties,c.red,c.ot]),[['Tipper',55,45,45],['Excavator',46,46,46],['All categories',101,91,91]]);
 const drivers=otDateSteps(dateReport,{...oneDay,sites:dateSites,pick:{...noOtPick,siteKey:'sasti ob',scope:true,date:day,shift:'S1',equipment:'Tipper',flag:''}});
 assert.equal(drivers.listed.length,55);assert.equal(drivers.listed[0].flag,'red');assert.equal(drivers.listed.at(-1).flag,'normal','OT duties first');
 assert.equal(drivers.listed[0].driverId,drivers.listed[0].employeeKey+'|sasti ob');
 assert.equal(drivers.listedCases.length,45,'one case per red Tipper duty in Shift A');
});

test('a resolved REVIEW row carries its resolution into the units and Step 4',()=>{
 const resolved=[['E32026-11-02S1',{by:'Mohit',at:'2026-12-01T10:00:00Z',valid:true}]];
 const steps=otDateSteps(report,{...range,sites,resolved,pick:{...noOtPick,siteKey:'jayant ob',scope:true,equipment:EVERY,flag:'review'}});
 assert.deepEqual(steps.listed.map(r=>[r.id,r.reviewResolved?.by]),[['E32026-11-02S1','Mohit']]);
 assert.match(steps.notice.unitsLine,/1 REVIEW \(brown, not confirmed OT; 1 checked and resolved\)/);
 assert.ok(!otShiftSteps(report,{...range,sites,pick:{siteKey:'jayant ob',shift:'S1',driver:'E3|jayant ob'}}).otDays.some(r=>r.reviewResolved),'Shift-wise never carried resolutions');
});

test('a pick naming nothing in the reading falls back as the screen did',()=>{
 const odd=otDateSteps(report,{...range,sites,pick:{...noOtPick,siteKey:'jayant ob',filter:'Bulldozer',scope:true,date:'2026-12-31',shift:'S9',equipment:'Grader'}});
 assert.deepEqual([odd.filter,odd.date,odd.shift,odd.open],['','','',''],'an unknown category, date, shift or machine group is not open');
 assert.equal(odd.scope,true,'the whole dates stay open');
 assert.equal(otDateSteps(report,{...range,sites,pick:{...noOtPick,siteKey:'nowhere'}}).siteKey,'','an unknown site is not open');
 assert.equal(otDateSteps(report,{...range,sites:[sites[0]],pick:noOtPick}).siteKey,'jayant ob','a single site opens by itself');
 const shift=otShiftSteps(report,{...range,sites,pick:{siteKey:'jayant ob',shift:'S7',flag:'purple',driver:'nobody'}});
 assert.deepEqual([shift.shift,shift.flag,shift.driver,shift.duty],['','','','']);
});

test('otStepsAnswer sends the list for the MIS team, the Dhruv lines and the linked duties only when asked',()=>{
 const press={mode:'dates',...oneDay,site:'',logBook:'',pick:{...noOtPick,siteKey:'sasti ob',filter:'Excavator'}};
 const plain=otStepsAnswer(dateReport,press);
 assert.deepEqual(Object.keys(plain).sort(),['exceptionCount','mode','sites','view']);
 assert.equal(plain.exceptionCount,2);assert.equal(plain.view.mode,'dates');
 const all=otStepsAnswer(dateReport,{...press,exceptions:true,dayFile:true,linked:'E3S2'});
 assert.deepEqual(all.exceptions.map(e=>e.id),['x1','x2']);
 assert.equal(all.dayFile.lines.length,138,'Dhruv: every Excavator duty of the open site');assert.deepEqual(all.dayFile.dates,[day]);
 assert.deepEqual(all.linked.map(r=>r.id),['E3S2','E3S3'],'the same driver a day either side');
 assert.deepEqual(otStepsAnswer(dateReport,{...press,site:'Jayant OC',exceptions:true}).exceptions.map(e=>e.id),['x2'],'the Site selection narrows the list');
 assert.deepEqual(otStepsAnswer(dateReport,{...press,linked:'no-such-duty'}).linked,[]);
 assert.equal(otStepsAnswer(dateReport,{...press,mode:'shift',pick:{siteKey:'sasti ob'}}).view.mode,'shift');
 assert.equal(otStepsAnswer(dateReport,{...press,logBook:'XYZ'}).view.notice.rows,284,'an unknown log book reads every log book');
});

test('the log book narrows every step: a duty in two log books counts under each',()=>{
 const vlb=otDateSteps(dateReport,{...oneDay,logBook:'VLB',sites:dateSites,pick:noOtPick}),elb=otDateSteps(dateReport,{...oneDay,logBook:'ELB',sites:dateSites,pick:noOtPick});
 assert.equal(vlb.siteRows[0].red+elb.siteRows.find(r=>r.siteKey==='sasti ob').red,47+46,'46 VLB cases and 47 ELB cases: case 0 is in both');
});

test('the review dialog helpers moved here unchanged',()=>{
 assert.deepEqual(linkedDuties(otDuties[2],otDuties).map(r=>r.id),['E12026-11-01S1','E12026-11-01S2','E12026-11-02S1','E12026-11-02S3'],'E1 a day either side of 02-11, in date and shift order');
 assert.deepEqual(linkedBooks([{books:'A; B'},{books:'B;C'}]),['A','B','C']);
 assert.equal(otExceptions(dateReport,'').length,2);
});

test('Dhruv lines follow the open site and the category picked',()=>{
 const file=otDayFile(dateReport,{...oneDay,sites:dateSites,pick:{...noOtPick,siteKey:'sasti ob'}});
 assert.equal(file.lines.length,284);
 assert.deepEqual(otDayFile(dateReport,{...oneDay,sites:dateSites,pick:noOtPick}).lines,[],'no site open: nothing to print');
});

// Owner, 17 Dec 2026: a Drill (DLB) choice beside VLB, ELB and LMV. E2's two duties are on Drill Log Book cards here.
test('the DLB (Drill) choice keeps only the duties saved in the Drill Log Book',()=>{
 const onDrill=r=>r.employeeKey==='E2'?{...r,logBooks:['DLB'],logBook:'DLB'}:r;
 const drill={...report,otDuties:report.otDuties.map(onDrill),ot:report.ot.map(onDrill)};
 const press=logBook=>otStepsAnswer(drill,{...range,mode:'shift',logBook,pick:{...noOsPick,siteKey:'jayant ob',shift:'S2'}});
 assert.deepEqual(press('DLB').view.drivers.map(r=>r.employeeId),['E2'],'only the Drill operator of Shift B');
 assert.deepEqual(press('VLB').view.drivers.map(r=>r.employeeId),['E1'],'VLB leaves the Drill duties out');
 assert.deepEqual(press('').view.drivers.map(r=>r.employeeId).sort(),['E1','E2'],'All log books holds both');
});

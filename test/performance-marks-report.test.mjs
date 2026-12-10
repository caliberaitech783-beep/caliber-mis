// Performers · Marks out of 100 (owner, 10 Dec 2026): site, dates, every equipment category, then the top 200 good and
// the top 200 bad performers of a category, each with marks out of 100. Every door, name and site here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import {normalise} from '../src/operations-report-model.mjs';
import {machineShifts} from '../shared/loading-machine-report.mjs';
import {rankShift} from '../shared/shift-chart-report.mjs';
import {MERGED_TIPPERS,PARTS,MARK_BANDS,LIST_SIZE,marksCategory,bestTenth,minShiftsFor,bandOfMarks,performers,rankedLists,categoryLines,siteLines} from '../shared/performance-marks-report.mjs';

const hm=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const at=clock=>Number(clock.slice(0,2))*60+Number(clock.slice(3));
const shiftI={shiftId:1,shiftName:'Shift I',shiftHours:8,masterShiftStart:'05:00',bookShiftCode:'S1'};
const DATES=['2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05'];
// `n` trips, the first loading at `first`, one every `step` minutes, each taking `take` minutes to unload.
const run=(n,first,step,take,machine='EX1')=>Array.from({length:n},(_,i)=>({equipmentName:machine,loadingTime:hm(at(first)+i*step),unloadingTime:hm(at(first)+i*step+take),tripCount:1}));
let serial=0;
const vlb=(site,date,asset,person,trips,extra={})=>({id:++serial,book_no:'VLB'+serial,book_type:'vehicle',data:{bookDate:date,location:site,assetId:asset.id,door:asset.door,employeeName:person.name,caliberId:person.id,timeMode:'with',trips,...shiftI,...extra}});
const elb=(site,date,asset,person,extra={})=>({id:++serial,book_no:'ELB'+serial,book_type:'equipment',data:{bookDate:date,location:site,assetId:asset.id,door:asset.door,assetName:asset.name,employeeName:person.name,caliberId:person.id,openingHmr:100,closingHmr:106,breakdownHours:0,trips:[],...shiftI,...extra}});
const asset=(id,door,site,kind,group)=>({id:String(id),door,site,kind,group,name:'SAMPLE '+door});
const person=(n,name)=>({id:'CMPL9'+String(n).padStart(4,'0'),name:'SAMPLE '+name});

const V1=asset(1,'V1','Site A','vehicle','VOLVO TIPPERS'),V2=asset(2,'V2','Site A','vehicle','VOLVO TIPPERS'),V3=asset(3,'V3','Site A','vehicle','VOLVO TIPPERS'),
 S1=asset(4,'S1','Site A','vehicle','SCANIA TIPPERS'),E1=asset(5,'E1','Site A','vehicle','EICHER TIPPERS');
const EX1=asset(11,'EX1','Site B','equipment','Excavator'),EX2=asset(12,'EX2','Site B','equipment','Excavator'),V8=asset(21,'V8','Site B','vehicle','VOLVO TIPPERS'),V9=asset(22,'V9','Site B','vehicle','VOLVO TIPPERS');
const DZ1=asset(31,'DZ1','Site C','equipment','Dozer'),DZ2=asset(32,'DZ2','Site C','equipment','Dozer');
const assets=[V1,V2,V3,S1,E1,EX1,EX2,V8,V9,DZ1,DZ2];
const A=person(1,'ARUN'),B=person(2,'BALU'),C=person(3,'CHAND'),D=person(4,'DEV'),E=person(5,'ESHAN');
const OP1=person(11,'OPERATOR ONE'),OP2=person(12,'OPERATOR TWO'),T8=person(18,'TIPPER EIGHT'),T9=person(19,'TIPPER NINE');
const OD1=person(21,'DOZER ONE'),OD2=person(22,'DOZER TWO');

// Site A, five dates of Shift I. A: 24 trips, all in time. B: 18 trips, all in time. C (a Scania): 12 trips of 20 minutes,
// first loading at 06:10. D (the only Eicher): 20 trips, all in time. E: two dates only.
const siteA=DATES.flatMap((date,i)=>[
 vlb('Site A',date,V1,A,run(24,'05:10',19,10)),
 vlb('Site A',date,V2,B,run(18,'05:10',25,10)),
 vlb('Site A',date,S1,C,run(12,'06:10',34,20)),
 vlb('Site A',date,E1,D,run(20,'05:10',23,10)),
 ...(i<2?[vlb('Site A',date,V3,E,run(10,'05:10',45,10))]:[]),
]);
// Site B, EX1 with operator ONE: V9 loads four times, then V8 comes after a stop of 23 minutes that kept no tipper
// waiting, loads four times, stands 23 minutes (the tipper is kept waiting) and then loads every 4 minutes till 12:40.
const v8Times=['05:45','05:49','05:53','05:57',...Array.from({length:96},(_,i)=>hm(at('06:20')+i*4))];
const siteB=DATES.flatMap(date=>[
 vlb('Site B',date,V9,T9,['05:10','05:14','05:18','05:22'].map(t=>({equipmentName:'EX1',loadingTime:t,unloadingTime:hm(at(t)+1),tripCount:1}))),
 vlb('Site B',date,V8,T8,v8Times.map(t=>({equipmentName:'EX1',loadingTime:t,unloadingTime:hm(at(t)+1),tripCount:1}))),
 elb('Site B',date,EX1,OP1),
 // EX2 loaded no tipper: three hours on its meter.
 elb('Site B',date,EX2,OP2,{closingHmr:103}),
]);
// Site C, two dozers. ONE: 6 of 8 hours every date. TWO: 3 hours every date, four of the hours of 05 Dec in breakdown.
const siteC=DATES.flatMap((date,i)=>[
 elb('Site C',date,DZ1,OD1),
 elb('Site C',date,DZ2,OD2,{closingHmr:103,breakdownHours:i===4?4:0}),
]);
const records=normalise([...siteA,...siteB,...siteC]);
const options={assets,from:'2026-12-01',to:'2026-12-05',pulseBreakdowns:[]};
const lines=performers(records,options);
const lineOf=(name,list=lines)=>list.find(l=>l.name==='SAMPLE '+name);
const part=(line,key)=>line.parts.find(p=>p.key===key);
const near=(actual,expected,message)=>assert.ok(Math.abs(actual-expected)<0.0005,`${message||''} ${actual} is not ${expected}`);

test('Volvo and Scania tippers are one category; every other group keeps its own name',()=>{
 assert.equal(MERGED_TIPPERS,'Volvo and Scania Tippers');
 for(const group of ['VOLVO TIPPERS','Volvo Tipper','SCANIA TIPPERS','scania tippers','VOLVO','Scania'])assert.equal(marksCategory(group),MERGED_TIPPERS,group);
 assert.equal(marksCategory('EICHER TIPPERS'),'Eicher Tippers');
 assert.equal(marksCategory('Dozer'),'Dozer');
 assert.equal(marksCategory(''),'Group missing in master');
});

test('the marks split of each kind of category adds up to 100',()=>{
 assert.deepEqual(Object.keys(PARTS),['trips','loading','hours']);
 for(const [type,parts] of Object.entries(PARTS))assert.equal(parts.reduce((sum,p)=>sum+p.outOf,0),100,type);
 assert.deepEqual(PARTS.trips.map(p=>p.outOf),[40,25,15,20]);
 assert.deepEqual(PARTS.loading.map(p=>p.outOf),[35,30,15,20]);
 assert.deepEqual(PARTS.hours.map(p=>p.outOf),[50,30,20]);
});

test('the best tenth, the least shifts to be ranked and the bands',()=>{
 assert.equal(bestTenth([]),null);
 assert.equal(bestTenth([5,24,18]),24,'with fewer than ten, the best one');
 assert.equal(bestTenth([1,2,3,4,5,6,7,8,9,10,11]),10,'with eleven, the second best');
 assert.deepEqual([1,2,4,9,10,31].map(minShiftsFor),[1,1,2,5,5,5]);
 assert.deepEqual(MARK_BANDS.map(b=>b.label),['90 and above','75 to 89','60 to 74','Below 60']);
 assert.deepEqual([100,90,89.9,75,74.9,60,59.9,0].map(bandOfMarks),['m90','m90','m75','m75','m60','m60','m0','m0']);
});

test('a tipper driver: trips against the best of the same shift, times within 15 minutes, start and finish on time',()=>{
 const a=lineOf('ARUN'),b=lineOf('BALU'),c=lineOf('CHAND');
 for(const l of [a,b,c]){assert.equal(l.site,'Site A');assert.equal(l.category,MERGED_TIPPERS);assert.equal(l.type,'trips');assert.equal(l.shifts,5);assert.equal(l.ranked,true);}
 assert.deepEqual([a.marks,b.marks,c.marks],[100,90,45]);
 assert.deepEqual([a.rank,b.rank,c.rank],[1,2,3]);
 // B: 90 trips against 120 by the best of his five shifts.
 near(part(b,'trips').value,0.75);assert.equal(part(b,'trips').earned,30);assert.match(part(b,'trips').text,/90 trips against 120/);
 // C: every trip took 20 minutes, every gap was 14; the first loading 70 minutes after the shift started.
 assert.equal(part(c,'loaded').value,0);assert.match(part(c,'loaded').text,/0 of 60 timed trips within 15 minutes/);
 assert.equal(part(c,'empty').value,1);assert.match(part(c,'empty').text,/55 of 55 timed gaps within 15 minutes/);
 near(part(c,'time').value,0.5);assert.match(part(c,'time').text,/5 of 10 on time: 5 late starts, 0 early finishes/);
 assert.deepEqual(c.doors,['S1']);assert.equal(c.caliberId,'CMPL90003');
});

test('a part the cards cannot judge is left out of the marks, never counted as zero',()=>{
 const d=lineOf('DEV');
 assert.equal(d.category,'Eicher Tippers');
 // The only Eicher of its shift has nobody to be compared with: 60 points can be judged, all earned.
 assert.equal(part(d,'trips').value,null);assert.match(part(d,'trips').text,/Not judged/);
 assert.equal(d.possible,60);assert.equal(d.earned,60);assert.equal(d.marks,100);assert.equal(d.ranked,true);
});

test('fewer shifts than the least are listed, not ranked',()=>{
 const e=lineOf('ESHAN');
 // Five dates: three shifts are the least (half the days).
 assert.equal(e.shifts,2);assert.equal(e.ranked,false);assert.equal(e.rank,null);assert.match(e.reason,/Fewer than 3 shifts in the dates/);
 // Ten dates or more: five shifts.
 assert.match(lineOf('ESHAN',performers(records,{...options,to:'2026-12-10'})).reason,/Fewer than 5 shifts in the dates/);
 // Over two dates only, one shift is enough.
 const short=performers(records.filter(r=>r.bookDate<='2026-12-02'),{...options,to:'2026-12-02'});
 assert.equal(lineOf('ESHAN',short).ranked,true);
});

test('a loading machine operator: the same idle stops as the Shift Chart, tippers kept waiting, hours and time',()=>{
 const one=lineOf('OPERATOR ONE');
 assert.equal(one.site,'Site B');assert.equal(one.category,'Excavator');assert.equal(one.type,'loading');assert.equal(one.shifts,5);
 // One shift: 104 loadings, 103 gaps, two stops of 23 minutes; only the second kept a tipper waiting.
 const entries=machineShifts(records,{assets}).filter(e=>e.door==='EX1'&&e.date==='2026-12-01');
 assert.equal(rankShift(entries).ranked[0].stops,2);
 near(part(one,'steady').value,101/103);assert.match(part(one,'steady').text,/505 of 515 gaps between loadings within 5 minutes/);
 near(part(one,'waiting').value,102/103);assert.match(part(one,'waiting').text,/5 stops kept a tipper waiting/);
 assert.equal(part(one,'hours').value,1);assert.match(part(one,'hours').text,/30 of 40 hours/);
 assert.equal(part(one,'time').value,1);
 assert.equal(one.marks,99);assert.equal(one.ranked,true);
});

test('approved exception time is taken out of a stop first',()=>{
 const blasting=DATES.map(date=>({kind:'stop',site:'Site B',shift:'I',date,from:'05:22',to:'05:45',reason:'Blasting'}));
 const one=lineOf('OPERATOR ONE',performers(records,{...options,tripExceptions:blasting}));
 near(part(one,'steady').value,102/103);
});

test('an operator whose machine loaded no tipper has too little to judge',()=>{
 const two=lineOf('OPERATOR TWO');
 assert.equal(two.category,'Excavator');assert.equal(two.shifts,5);
 // 15 hours of 40 against the best of the category (30 of 40).
 near(part(two,'hours').value,0.5);
 assert.equal(part(two,'steady').value,null);assert.equal(two.possible,15);
 assert.equal(two.ranked,false);assert.match(two.reason,/Too little to judge/);
});

test('every other category: hours of the hours available, shifts worked, attendance; breakdown is not cut',()=>{
 const one=lineOf('DOZER ONE'),two=lineOf('DOZER TWO');
 for(const l of [one,two]){assert.equal(l.site,'Site C');assert.equal(l.category,'Dozer');assert.equal(l.type,'hours');}
 assert.equal(one.marks,100);
 // TWO: 15 hours of 36 available (4 hours in breakdown are not his), against ONE's 30 of 40.
 near(part(two,'hours').value,(15/36)/0.75);assert.match(part(two,'hours').text,/15 of 36 hours/);
 assert.equal(part(two,'worked').value,1);assert.equal(part(two,'attendance').value,1);
 assert.equal(two.marks,77.8);
 assert.deepEqual([one.rank,two.rank],[1,2]);
});

test('a machine not in use is not cut; attendance is duty days against six days a week',()=>{
 const idle=normalise([...siteC,elb('Site C','2026-12-06',DZ1,OD1,{closingHmr:100,shiftStatus:'not_in_use'}),elb('Site C','2026-12-07',DZ1,OD1,{closingHmr:100})]);
 const one=lineOf('DOZER ONE',performers(idle,{...options,to:'2026-12-10'}));
 // 06 Dec is left out of the hours and of the shifts; 07 Dec, the machine was there and showed no hours.
 assert.match(part(one,'hours').text,/30 of 48 hours/);
 near(part(one,'worked').value,5/6);
 // Seven duty days in ten dates, of which nine are working days.
 near(part(one,'attendance').value,7/9);assert.match(part(one,'attendance').text,/7 duty days against 9 expected/);
});

test('a breakdown in Pulse is not charged to the tipper driver',()=>{
 // V2 stood in breakdown from 09:00 to 13:00 on 01 Dec, and B made 9 trips before it, the last unloaded at 08:40.
 const broken=normalise([...siteA.filter(r=>!(r.data.door==='V2'&&r.data.bookDate==='2026-12-01')),vlb('Site A','2026-12-01',V2,B,run(9,'05:10',25,10))]);
 const pulseBreakdowns=[{site:'Site A',door:'V2',equipment:'',reg:'',chassis:'',ref:'BD-1',reason:'Tyre',status:'Restored',start:'2026-12-01T09:00:00+05:30',end:'2026-12-01T13:00:00+05:30'}];
 const charged=lineOf('BALU',performers(broken,{...options,pulseBreakdowns:[]})),b=lineOf('BALU',performers(broken,{...options,pulseBreakdowns}));
 // Without the breakdown he is held to the whole shift: 81 trips against 120, and one early finish.
 near(part(charged,'trips').value,81/120);near(part(charged,'time').value,0.9);
 // With it, half of that shift is not his: 81 trips against 24 x 4.5 = 108, and the early finish is the breakdown's.
 near(part(b,'trips').value,81/108);assert.match(part(b,'trips').text,/81 trips against 108/);
 assert.equal(part(b,'time').value,1);
});

test('the two lists: best first and worst first, cut at the middle so that nobody is in both',()=>{
 const tippers=lines.filter(l=>l.site==='Site A'&&l.category===MERGED_TIPPERS);
 const lists=rankedLists(tippers);
 assert.deepEqual(lists.good.map(l=>l.name),['SAMPLE ARUN','SAMPLE BALU']);
 assert.deepEqual(lists.bad.map(l=>l.name),['SAMPLE CHAND']);
 assert.deepEqual(lists.notRanked.map(l=>l.name),['SAMPLE ESHAN']);
 assert.equal(lists.ranked,3);
 // 450 ranked people: 200 in each list, the 50 in the middle in neither.
 assert.equal(LIST_SIZE,200);
 const many=Array.from({length:450},(_,i)=>({id:'p'+i,name:'P'+i,marks:i/5,shifts:5,ranked:true,rank:450-i}));
 const big=rankedLists(many);
 assert.equal(big.good.length,200);assert.equal(big.bad.length,200);
 assert.deepEqual([big.good[0].rank,big.good.at(-1).rank,big.bad[0].rank,big.bad.at(-1).rank],[1,200,450,251]);
});

test('Step 3, one line per category of the site; Step 1, one line per site',()=>{
 const categories=categoryLines(lines.filter(l=>l.site==='Site A'));
 assert.deepEqual(categories.rows.map(r=>[r.category,r.machines,r.people,r.ranked,r.average,r.m90,r.m75,r.m60,r.m0]),[
  ['Eicher Tippers',1,1,1,100,1,0,0,0],
  [MERGED_TIPPERS,4,4,3,78.3,2,0,0,1]]);
 assert.deepEqual([categories.total.category,categories.total.people,categories.total.ranked,categories.total.average],['All categories',5,4,83.8]);
 const sites=siteLines(lines);
 assert.deepEqual(sites.rows.map(r=>[r.site,r.categories,r.people,r.ranked]),[['Site A',2,5,4],['Site B',2,4,3],['Site C',1,2,2]]);
 assert.equal(sites.total.people,11);
});

test('the tipper drivers of a site that loads are a category of that site too',()=>{
 const eight=lineOf('TIPPER EIGHT'),nine=lineOf('TIPPER NINE');
 assert.equal(eight.category,MERGED_TIPPERS);assert.equal(eight.site,'Site B');
 // Two tippers in the shift are too few to compare trips; the other three parts are judged.
 assert.equal(part(eight,'trips').value,null);assert.equal(eight.possible,60);
 assert.equal(nine.shifts,5);
});

test('one stray trip row, or a machine named once on a tipper card, does not change how a category is judged',()=>{
 const WT1=asset(41,'WT1','Site D','vehicle','Water Tanker'),DZ9=asset(42,'DZ9','Site D','equipment','Dozer'),V7=asset(43,'V7','Site D','vehicle','VOLVO TIPPERS');
 const W=person(41,'WATER'),Z=person(42,'DOZER NINE'),T=person(43,'TIPPER SEVEN');
 const cards=normalise(DATES.flatMap((date,i)=>[
  // A water tanker carries no trips; one old card has a trip row all the same.
  vlb('Site D',date,WT1,W,i===0?run(1,'06:00',10,10,'EX0'):[],{openingHmr:10,closingHmr:16}),
  elb('Site D',date,DZ9,Z),
  // On 01 Dec one trip row of the tipper names the dozer as its loading machine.
  vlb('Site D',date,V7,T,run(20,'05:10',23,10,i===0?'DZ9':'EX0')),
 ]));
 const found=performers(cards,{...options,assets:[WT1,DZ9,V7]});
 assert.equal(lineOf('WATER',found).type,'hours');
 assert.equal(lineOf('DOZER NINE',found).type,'hours');assert.equal(lineOf('DOZER NINE',found).marks,100);
 assert.equal(lineOf('TIPPER SEVEN',found).type,'trips');
});

test('a machine of a loading category that loaded no tipper still shows its operator',()=>{
 const SM1=asset(51,'SM1','Site E','equipment','Surface Miner'),SM2=asset(52,'SM2','Site E','equipment','Surface Miner'),V6=asset(53,'V6','Site E','vehicle','VOLVO TIPPERS');
 const M1=person(51,'MINER ONE'),M2=person(52,'MINER TWO'),T=person(53,'TIPPER SIX');
 const cards=normalise(DATES.flatMap(date=>[vlb('Site E',date,V6,T,run(40,'05:10',11,5,'SM1')),elb('Site E',date,SM1,M1),elb('Site E',date,SM2,M2,{closingHmr:104})]));
 const found=performers(cards,{...options,assets:[SM1,SM2,V6]});
 const one=lineOf('MINER ONE',found),two=lineOf('MINER TWO',found);
 assert.equal(one.type,'loading');assert.equal(one.ranked,true);
 assert.equal(two.type,'loading');assert.equal(two.category,'Surface Miner');assert.equal(two.shifts,5);
 assert.match(part(two,'hours').text,/20 of 40 hours/);assert.match(two.reason,/Too little to judge/);
});

test('the best hours of a category are set by people with enough shifts, not by one full shift',()=>{
 const OD3=person(23,'DOZER THREE');
 const withOne=normalise([...siteC,elb('Site C','2026-12-01',DZ1,OD3,{openingHmr:200,closingHmr:208,shiftId:2,shiftName:'Shift II',masterShiftStart:'13:00',bookShiftCode:'S2'})]);
 const two=lineOf('DOZER TWO',performers(withOne,options));
 near(part(two,'hours').value,(15/36)/0.75);
});

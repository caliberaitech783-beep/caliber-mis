// Card + punch (owner, 24 Nov 2026: "attendance should be fetched if there is punch", "Card + punch" chosen): a trip card
// left out of attendance because its driver is not one Employee Master person counts for its Caliber ID when that ID
// punched the biometric machine that day at that site. Nobody is counted without a card. Every ID and name is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildManpowerReport} from '../server/rules/manpower-report.mjs';
import {buildAttendanceWeek} from '../server/rules/attendance-read.mjs';
import {createAttendancePunches,punchKeys,punchKeysBetween} from '../server/services/attendance-punches.mjs';
import {uncountedCards} from '../shared/attendance-sheet-check.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';

const site='Majri OC',date='2026-11-05',KEY=canonicalSiteName(site);
const shifts=[['A','06:00','14:00'],['B','14:00','22:00'],['C','22:00','06:00']].map(([shiftCode,startTime,endTime],i)=>({id:String(31+i),site,shiftCode,shiftName:'Shift '+shiftCode,startTime,endTime,status:'Active'}));
const assets=[{id:'1',door:'D12',site,category:'Equipment',group:'Dozer',make:'BEML',model:'D155'}];
const batches=['S1','S2','S3'].map((shift,i)=>({id:'b'+i,name:'B'+i,site,report_date:date,shift,closed_at:'2026-11-06'}));
const card=(patch={})=>{
 const data={bookDate:date,location:site,assetId:1,employeeId:'21',caliberId:'CMPL907040',employeeName:'AABID',shiftId:32,shiftName:'Shift B',bookShiftCode:'S2',masterShiftStart:'14:00',door:'D12',openingHmr:100,closingHmr:106,trips:[],...patch};
 return {id:1,book_no:'CAL/ELB/1',book_type:'equipment',book_date:date,site,asset_id:1,data,batches:[{id:'b1',name:'B1',closed_at:'2026-11-06'}]};
};
// Two different Caliber IDs on one person's lines: the match refuses the card ("ambiguous").
const AMBIGUOUS=[{id:'21',caliberId:'CMPL907040',caliberCode:'CMPL907040',name:'AABID'},{id:'62',employeeId:'907040',caliberCode:'CMLL555',name:'AABID'}];
const build=(punched,{employees=AMBIGUOUS,patch}={})=>buildManpowerReport({records:[card(patch)],employees,assets,shifts,batches,filters:{from:date,to:date},parts:'attendance',lockedOnly:true,punched});

test('a refused card counts for its Caliber ID when that ID punched that day at that site',()=>{
 assert.equal(build([]).otDuties.length,0,'no punch: left out, as before');
 const r=build(['907040|'+KEY+'|'+date]);
 assert.deepEqual(r.otDuties.map(d=>[d.employeeId,d.date,d.shift]),[['CMPL907040',date,'S2']]);
 const note=r.exceptions.find(e=>/bio-punch/.test(e.reason));
 assert.match(note.reason,/two lines hold this ID/);
 assert.equal(uncountedCards(r.exceptions).length,0,'the sheet check does not call it "not counted"');
 // A punch with no site (an imported line) counts too; a punch on another date or at another site does not.
 assert.equal(build(['907040||'+date]).otDuties.length,1);
 assert.equal(build(['907040|'+KEY+'|2026-11-06']).otDuties.length,0);
 assert.equal(build(['907040|'+canonicalSiteName('Sasti OC')+'|'+date]).otDuties.length,0);
 assert.equal(build(['907041|'+KEY+'|'+date]).otDuties.length,0,'another number punched');
});

test('a card not in Employee Master, or naming another line, also counts by its punch; a matched card is unchanged',()=>{
 assert.equal(build(['907040|'+KEY+'|'+date],{employees:[]}).otDuties[0].employeeId,'CMPL907040');
 const conflict=build(['907040|'+KEY+'|'+date],{employees:[{id:'22',caliberId:'CMPL907041',name:'RAJU'}],patch:{employeeId:'22'}});
 assert.deepEqual(conflict.otDuties.map(d=>d.employeeId),['CMPL907040'],'the punched Caliber ID, not the other line');
 const matched=build(['907040|'+KEY+'|'+date],{employees:[AMBIGUOUS[0]]});
 assert.equal(matched.otDuties[0].employeeName,'AABID');
 assert.ok(!matched.exceptions.some(e=>/bio-punch/.test(e.reason)));
 assert.equal(build(['907040|'+KEY+'|'+date],{patch:{caliberId:''}}).otDuties.length,0,'no Caliber ID on the card: nobody to count');
});

test('the week build passes the punches through',()=>{
 const week=punched=>buildAttendanceWeek({cards:[card()],links:{},masters:{employees:AMBIGUOUS,assets,shifts},batches,filters:{from:date,to:date},scope:{sites:null},punched});
 assert.equal(week([]).otDuties.length,0);
 assert.equal(week(['907040|'+KEY+'|'+date]).otDuties.length,1);
});

test('punch keys come from the machine and the imported punches; HR Pulse not answering counts no machine punch',async()=>{
 assert.deepEqual(punchKeys([{caliberCode:'CMLL907040',date,site:'Majri OC'},{caliberCode:'907041',date,site:''},{caliberCode:'',date}]),
  ['907040|'+KEY+'|'+date,'907041||'+date]);
 assert.deepEqual(punchKeysBetween(['1||2026-11-04','1||2026-11-05','1||2026-11-07'],'2026-11-05','2026-11-06'),['1||2026-11-05']);
 const pool={query:async()=>({rows:[{caliber_code:'CMPL907041',date,in_time:'06:00',out_time:'14:00',site:''}]})};
 let asked=0;
 const answer={punches:[['CMPL907040','17',date+' 13:55:00',0,'0']],sites:['Majri OC']};
 const read=createAttendancePunches({pool,hrPunches:async()=>{asked++;return answer;}});
 assert.deepEqual(await read({from:date,to:date}),['907040|'+KEY+'|'+date,'907041||'+date]);
 await read({from:date,to:date});
 assert.equal(asked,1,'HR Pulse is asked once for the same dates within a few minutes');
 const silent=createAttendancePunches({pool,hrPunches:()=>new Promise(()=>{}),waitMs:20});
 assert.deepEqual(await silent({from:date,to:date}),['907041||'+date],'only the imported punches');
 const noTable=createAttendancePunches({pool:{query:async()=>{throw Object.assign(Error('relation "mis_biometric_punches" does not exist'),{code:'42P01'});}}});
 assert.deepEqual(await noTable({from:date,to:date}),[]);
});

// 28 Nov 2026 (owner: "plz make the MIS read faster also"). HR Pulse's roster asks for one day at a time, each with two days
// on either side; the machine punches were read from HR Pulse again for every day asked. They are now read in fixed blocks
// of dates that the asks for neighbouring days share.
test('machine punches are read in fixed blocks of dates that neighbouring days share',async()=>{
 const {punchBlocks,PUNCH_BLOCK_DAYS}=await import('../server/services/attendance-punches.mjs');
 assert.equal(PUNCH_BLOCK_DAYS,4);
 assert.deepEqual(punchBlocks('2026-11-01','2026-11-04'),[['2026-11-01','2026-11-04']]);
 assert.deepEqual(punchBlocks('2026-11-03','2026-11-07'),[['2026-11-01','2026-11-04'],['2026-11-05','2026-11-08']]);
 assert.deepEqual(punchBlocks('2026-11-04','2026-11-09'),[['2026-11-01','2026-11-04'],['2026-11-05','2026-11-08'],['2026-11-09','2026-11-12']]);
 assert.deepEqual(punchBlocks('2026-10-31','2026-11-01'),[['2026-10-28','2026-10-31'],['2026-11-01','2026-11-04']],'a date before 1 Nov falls in an earlier block');
 // One punch a day by one person, 1 to 12 Nov; HR Pulse answers the dates it is asked for (the read adds the day before).
 const asks=[];
 const hrPunches=async({from,to})=>{asks.push(from+'..'+to);const punches=[];for(let d=1;d<=12;d++){const day='2026-11-'+String(d).padStart(2,'0');if(day>=from&&day<=to)punches.push(['CMPL907040','17',day+' 06:05',0,'0']);}return {sites:['Majri OC'],punches};};
 const pool={query:async()=>({rows:[]})};
 const read=createAttendancePunches({pool,hrPunches});
 const keys=(from,to)=>Array.from({length:Number(to.slice(8))-Number(from.slice(8))+1},(_,i)=>'907040|'+KEY+'|2026-11-'+String(Number(from.slice(8))+i).padStart(2,'0'));
 // The roster's read of 5 Nov (3 to 7 Nov with the adjoining days) takes two blocks, each asked with its day before.
 assert.deepEqual(await read({from:'2026-11-03',to:'2026-11-07'}),keys('2026-11-03','2026-11-07'));
 assert.deepEqual(asks,['2026-10-31..2026-11-04','2026-11-04..2026-11-08']);
 // The reads of 6 Nov and 7 Nov ask HR Pulse for only the one block they do not have yet.
 assert.deepEqual(await read({from:'2026-11-04',to:'2026-11-08'}),keys('2026-11-04','2026-11-08'));
 assert.equal(asks.length,2,'6 Nov: nothing new is asked');
 assert.deepEqual(await read({from:'2026-11-05',to:'2026-11-09'}),keys('2026-11-05','2026-11-09'));
 assert.deepEqual(asks.slice(2),['2026-11-08..2026-11-12']);
 // The same keys as one read of exactly those dates gave before the blocks.
 const whole=await hrPunches({from:'2026-11-04',to:'2026-11-09'});
 assert.deepEqual(await read({from:'2026-11-05',to:'2026-11-09'}),punchKeys(whole.punches.filter(p=>p[2]>='2026-11-05').map(p=>({caliberCode:p[0],date:p[2].slice(0,10),site:'Majri OC'}))));
});

test('a block HR Pulse does not answer costs only its own dates, and is asked again after a minute',async()=>{
 let time=0,asked=0;
 const hrPunches=async({from})=>{asked++;if(from<'2026-11-04')throw Error('HR Pulse is down');return {sites:['Majri OC'],punches:[['CMPL907040','17','2026-11-06 06:05',0,'0']]};};
 const read=createAttendancePunches({pool:{query:async()=>({rows:[]})},hrPunches,now:()=>time});
 assert.deepEqual(await read({from:'2026-11-03',to:'2026-11-07'}),['907040|'+KEY+'|2026-11-06'],'the block that answered still counts');
 assert.equal(asked,2);
 await read({from:'2026-11-03',to:'2026-11-07'});
 assert.equal(asked,2,'within the minute the failed block is not asked again');
 time=61_000;
 await read({from:'2026-11-03',to:'2026-11-07'});
 assert.equal(asked,3,'after a minute only the failed block is asked again');
});

test('when HR Pulse does not answer, a month\'s read waits for the punches once, not once for every block',async()=>{
 let asked=0;
 const silent=createAttendancePunches({pool:{query:async()=>({rows:[]})},hrPunches:()=>{asked++;return new Promise(()=>{});},waitMs:30});
 const began=Date.now();
 assert.deepEqual(await silent({from:'2026-11-01',to:'2026-11-30'}),[]);
 assert.equal(asked,2,'only the first two of the eight blocks were asked');
 assert.ok(Date.now()-began<500,'one wait, not eight');
});

// 6 Dec 2026 (owner, asked whether to keep old-date punches for 30 minutes: "Yes, build all"). A month's read asked HR Pulse
// for all eight blocks again whenever 5 minutes had passed (10 to 29 seconds on live). Blocks of old dates are kept longer.
test('a block of dates older than 7 days is kept 30 minutes; today and the 7 days before it stay at 5 minutes',async()=>{
 const {oldPunchKeepMs,OLD_PUNCH_DAYS,OLD_PUNCH_KEEP_MS}=await import('../server/services/attendance-punches.mjs');
 assert.equal(OLD_PUNCH_DAYS,7);assert.equal(OLD_PUNCH_KEEP_MS,30*60_000);
 const start=Date.parse('2026-12-06T10:00:00+05:30');let time=start;const asks=[];
 const hrPunches=async({from,to})=>{asks.push(from+'..'+to);return {sites:['Majri OC'],punches:[]};};
 const read=createAttendancePunches({pool:{query:async()=>({rows:[]})},hrPunches,now:()=>time});
 // Today is 6 Dec: the block 25 to 28 Nov is all older than 7 days; the block 29 Nov to 2 Dec holds 29 Nov, the 7th day back.
 const month=()=>read({from:'2026-11-25',to:'2026-12-02'});
 await month();
 assert.deepEqual(asks,['2026-11-24..2026-11-28','2026-11-28..2026-12-02'],'each block asked once, with its day before');
 // 29 Dec 2026: in the last 1.5 of its 5 minutes a block of the last days is read again behind the read (see below).
 time=start+3*60_000;await month();
 assert.equal(asks.length,2,'in the first 3.5 of its 5 minutes nothing is asked again');
 time=start+6*60_000;await month();
 assert.deepEqual(asks.slice(2),['2026-11-28..2026-12-02'],'after 5 minutes only the block of the last 7 days is asked again');
 time=start+29*60_000;await month();
 assert.deepEqual(asks.slice(3),['2026-11-28..2026-12-02'],'the old block is still kept at 29 minutes');
 time=start+31*60_000;await month();
 assert.deepEqual(asks.slice(4),['2026-11-24..2026-11-28'],'and asked again after 30 minutes');
 // The same block is no longer old for a read made on a day when one of its dates is within the last 7 days.
 let early=Date.parse('2026-12-04T10:00:00+05:30'),earlyAsks=0;
 const before=createAttendancePunches({pool:{query:async()=>({rows:[]})},hrPunches:async()=>{earlyAsks++;return {sites:[],punches:[]};},now:()=>early});
 await before({from:'2026-11-25',to:'2026-11-28'});early+=6*60_000;await before({from:'2026-11-25',to:'2026-11-28'});
 assert.equal(earlyAsks,2,'on 4 Dec, 28 Nov is 6 days back: kept 5 minutes');
 // The way back: the Azure setting, or the same time for every block.
 assert.equal(oldPunchKeepMs(undefined),30*60_000);
 assert.equal(oldPunchKeepMs('off'),5*60_000);
 assert.equal(oldPunchKeepMs('45'),45*60_000);
 assert.equal(oldPunchKeepMs('2'),30*60_000,'a figure outside 5 to 240 minutes is not taken');
 assert.equal(oldPunchKeepMs('soon'),30*60_000);
 let same=start,sameAsks=0;
 const flat=createAttendancePunches({pool:{query:async()=>({rows:[]})},hrPunches:async()=>{sameAsks++;return {sites:[],punches:[]};},oldKeepMs:oldPunchKeepMs('off'),now:()=>same});
 await flat({from:'2026-11-25',to:'2026-11-28'});same+=6*60_000;await flat({from:'2026-11-25',to:'2026-11-28'});
 assert.equal(sameAsks,2,'switched off, an old block is asked again after 5 minutes');
});

// 29 Dec 2026 (owner: "fix the attendance register read"): on live a register read waited 10 to 17 s for HR Pulse each
// time a block's five minutes had passed.
test('a block is read again shortly before its time runs out, behind the read that asked, and is never older than its keep time',async()=>{
 let time=0,asked=0,punch='2026-11-06 06:05',release=null;
 const hrPunches=async()=>{asked++;if(release)await release;return {sites:['Majri OC'],punches:[['CMPL907040','17',punch,0,'0']]};};
 const read=createAttendancePunches({pool:{query:async()=>({rows:[]})},hrPunches,now:()=>time,keepMs:300_000,oldKeepMs:300_000});
 const ask=()=>read({from:'2026-11-05',to:'2026-11-08'});
 assert.deepEqual(await ask(),['907040|'+KEY+'|2026-11-06']);
 const first=asked;
 time=200_000;await ask();
 assert.equal(asked,first,'in the first part of its time the block is not read again');
 // In the last part of its time: the held block answers at once while HR Pulse is asked behind it.
 punch='2026-11-07 06:05';let open;release=new Promise(resolve=>{open=resolve;});
 time=220_000;
 assert.deepEqual(await ask(),['907040|'+KEY+'|2026-11-06'],'the read does not wait for HR Pulse');
 assert.equal(asked,first+1);
 await ask();
 assert.equal(asked,first+1,'one refresh at a time');
 open();release=null;await new Promise(resolve=>setTimeout(resolve,10));
 assert.deepEqual(await ask(),['907040|'+KEY+'|2026-11-07'],'the next read has the new punches');
 // A refresh that fails leaves the held block until its own time, and then it is read as before.
 const before=asked;let down=true;
 const failing=createAttendancePunches({pool:{query:async()=>({rows:[]})},hrPunches:async()=>{asked++;if(down)throw Error('down');return {sites:['Majri OC'],punches:[['CMPL907040','17','2026-11-06 06:05',0,'0']]};},now:()=>time,keepMs:300_000,oldKeepMs:300_000});
 down=false;time=0;
 assert.equal((await failing({from:'2026-11-05',to:'2026-11-08'})).length,1);
 down=true;time=250_000;
 assert.equal((await failing({from:'2026-11-05',to:'2026-11-08'})).length,1,'still the held block');
 await new Promise(resolve=>setTimeout(resolve,10));
 assert.equal((await failing({from:'2026-11-05',to:'2026-11-08'})).length,1,'a failed refresh does not empty the block');
 time=301_000;
 assert.equal((await failing({from:'2026-11-05',to:'2026-11-08'})).length,0,'past its time the block is read, and HR Pulse is down');
 assert.ok(asked>before);
});

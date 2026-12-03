// People on duty (Payroll Dashboard, Step 4) reads the attendance register's own answer. This test feeds the real
// register (server/rules/manpower-report.mjs) into dutyLines, so the field names are proven, not assumed: the register's
// presence list holds the card duties too, and a card duty must be listed once.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildManpowerReport} from '../server/rules/manpower-report.mjs';
import {dutyLines} from '../shared/payroll-exceptions.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';

const site='Sasti OC',date='2026-11-10';
const shifts=[['A','05:00','13:00'],['B','13:00','21:00'],['C','21:00','05:00']].map(([shiftCode,startTime,endTime],i)=>({id:String(31+i),site,shiftCode,shiftName:'Shift '+shiftCode,startTime,endTime,status:'Active'}));
const employees=[{id:'21',caliberId:'101',caliberCode:'CMLL101',name:'Driver One'},{id:'22',caliberId:'102',caliberCode:'CMLL102',name:'Driver Two'}];
const assets=[1,2,3].map(n=>({id:String(n),door:'V'+n,site,category:'Vehicle',group:'Tipper',make:'Volvo',model:'FMX'}));
function card(id,shift,patch={}){
 const data={bookDate:date,location:site,assetId:1,employeeId:21,caliberId:'101',employeeName:'Driver One',shiftId:30+shift,shiftName:'Shift '+['A','B','C'][shift-1],bookShiftCode:'S'+shift,masterShiftStart:shifts[shift-1].startTime,door:'V1',openingHmr:100,closingHmr:108,openingKmr:1000,closingKmr:1100,totalTrips:5,trips:[],...patch};
 return {id,book_no:'CARD-'+id,book_type:'vehicle',book_date:data.bookDate,site:data.location,asset_id:data.assetId,data,batches:[{id:'b'+shift,name:'BATCH-S'+shift,closed_at:'2026-11-11'}]};
}

test('the real register\'s answer: a card duty is one line of People on duty, however many presence lines it has',()=>{
 // Driver One: two machines in Shift A. Driver Two: one card in Shift B.
 const records=[card(1,1),card(2,1,{assetId:2,door:'V2',openingHmr:200,closingHmr:204,totalTrips:3}),card(3,2,{assetId:3,door:'V3',employeeId:22,caliberId:'102',employeeName:'Driver Two'})];
 const answer=buildManpowerReport({records,assets,employees,shifts,filters:{from:date,to:date}});
 const siteKey=canonicalSiteName(site);
 const duties=answer.otDuties.filter(d=>d.date===date),presence=answer.attendanceEquipment.filter(p=>p.date===date);
 assert.ok(duties.length>=2,'the register holds the duties');
 assert.ok(presence.length>=duties.length,'and a presence line for each of them');
 const lines=dutyLines(answer,{siteKey,date}),counted=lines.filter(line=>line.counted);
 assert.equal(counted.length,duties.length,'one line per duty of the register, none from its presence list');
 assert.deepEqual([...new Set(counted.map(line=>line.employeeId+' '+line.shift))].sort(),[...new Set(duties.map(d=>(d.employeeId||d.caliberCode)+' '+d.shift))].sort());
 for(const line of counted){
  assert.match(line.cameFrom,/ card$/);
  assert.ok(line.books.length>0,'each with its cards');
  assert.ok(line.employeeName&&line.shift&&line.machine);
 }
 assert.deepEqual(counted.flatMap(line=>line.books).sort(),['CARD-1','CARD-2','CARD-3']);
});

// Found by the review of 3 Dec 2026.
test('a second operator of a card is a card line, not a manual entry without a card',()=>{
 const K='majri ob',D='2026-11-08';
 const [line]=dutyLines({otDuties:[],attendanceEquipment:[{id:'p9',date:D,shift:'Shift A',siteKey:K,employeeKey:'E2',employeeId:'CMPL2',employeeName:'SECOND MAN',doors:'D-1',logBooks:['VLB'],source:'scanned',batches:'Majri Shift A',trips:null,flag:'normal',flagLabel:'Normal duty',status:'Present'}],exceptions:[]},{siteKey:K,date:D});
 assert.deepEqual([line.cameFrom,line.entered,line.batch,line.onCard,line.doors,line.counted],['VLB card','Scanned','Majri Shift A',true,['D-1'],true]);
 assert.match(line.note,/another operator/);
});
test('a card counted by the bio-punch is one counted line that says so, never a card left out',()=>{
 const K='majri ob',D='2026-11-08';
 const lines=dutyLines({otDuties:[{id:'1',date:D,shift:'Shift A',siteKey:K,employeeKey:'E1',employeeId:'CMPL1',employeeName:'ONE MAN',doors:'D-1',logBook:'VLB',books:'VLB-1',source:'scanned',flag:'normal'}],attendanceEquipment:[],
  exceptions:[{date:D,siteKey:K,shift:'Shift A',book:'VLB-1',employeeId:'CMPL1',reason:'Counted by bio-punch: the card has no time.'},{date:D,siteKey:K,shift:'Shift A',book:'VLB-1',reason:'Equipment master match is missing.'}]},{siteKey:K,date:D});
 assert.equal(lines.length,1);
 assert.deepEqual([lines[0].counted,lines[0].note],[true,'Counted by bio-punch: the card has no time.']);
});
test('two presence lines of one person with no machine keep their own keys',()=>{
 const K='majri ob',D='2026-11-08',row=(id,flagLabel)=>({id,date:D,shift:'',siteKey:K,employeeKey:'E5',employeeId:'CMPL5',employeeName:'AWAY MAN',doors:'',flagLabel});
 const keys=dutyLines({otDuties:[],attendanceEquipment:[row('a','VTC Training'),row('b','On Duty (OD)')],exceptions:[]},{siteKey:K,date:D}).map(line=>line.key);
 assert.equal(new Set(keys).size,2);
});

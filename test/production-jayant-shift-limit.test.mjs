import test from 'node:test';
import assert from 'node:assert/strict';
import {buildProductionReport} from '../shared/production-report.mjs';
import {cardShiftHourLimit} from '../shared/site-shift-hours.mjs';

// Owner's brief "MIS - five errors and prevention rules", error 1 (1 Dec 2026): the production report uses the
// shift limit the card save uses. Jayant Shift B (12:00-21:00) is nine hours. From 1 December 2026, Shift A onward
// by duty date; November duties keep the earlier eight-hour calculation.
function fixture({site='Jayant OC',date='2026-12-01',hours=8.5}={}){
 const assets=[{id:'1',door:'V410',site,category:'Vehicle',make:'Volvo',model:'FM'},{id:'3',door:'PC1',site,category:'Equipment'}];
 const shifts=[['A','05:00','12:00'],['B','12:00','21:00'],['C','21:00','05:00']].map(([shiftCode,startTime,endTime],i)=>({id:String(i+10),site,shiftCode,startTime,endTime}));
 const batch={id:'b2',name:'Batch S2',site,report_date:date,shift:'S2',closed_at:'2026-12-02T06:00:00Z',closure_revision:1};
 const card=(id,type,asset,data)=>({id,book_no:'Card '+id,book_type:type,book_date:date,site,asset_id:asset,revision:1,batches:type==='vehicle'?[{...batch,snapshotRevision:1}]:[],
  data:{bookDate:date,location:site,assetId:asset,employeeId:'E'+id,employeeName:'Driver '+id,cardShift:'S2',timeMode:'without',shiftHours:9,...data}});
 const records=[
  card('1','vehicle','1',{door:'V410',openingHmr:100,closingHmr:100+hours,trips:[{equipmentId:'3',equipmentName:'PC1',tripCount:2,completedTrips:2}]}),
  card('2','equipment','3',{door:'PC1',openingHmr:50,closingHmr:56,trips:[]}),
 ];
 return {assets,shifts,batches:[batch],records,capacities:[{id:'c1',make:'Volvo',model:'FM',capacity:20,effectiveFrom:'2026-11-01'}],filters:{site,date,mode:'shift',shift:'S2'}};
}
const hmrIssue=report=>report.issues.find(issue=>issue.code==='hmr');

test('December Jayant Shift B: 8, 8.5 and 9 hours generate the report; above nine is still refused',()=>{
 for(const hours of [8,8.5,9]){
  const report=buildProductionReport(fixture({hours}));
  assert.equal(report.ready,true,hours+' h: '+JSON.stringify(report.issues));
  assert.equal(report.doorRows[0].S2Hours,hours);
 }
 const over=buildProductionReport(fixture({hours:9.25}));
 assert.equal(over.ready,false);
 assert.match(hmrIssue(over).message,/9\.25 hours.*limit is 9 hours/);
});

test('relief cards in December Jayant Shift B are judged together against nine hours',()=>{
 const f=fixture({hours:5});
 f.records.push({...f.records[0],id:'1r',book_no:'Card 1 relief',data:{...f.records[0].data,employeeId:'R',employeeName:'Relief',openingHmr:105,closingHmr:108.5}});
 assert.equal(buildProductionReport(f).ready,true);
 f.records.at(-1).data.closingHmr=109.5;
 assert.match(hmrIssue(buildProductionReport(f)).message,/9\.5 hours.*limit is 9/);
});

test('November duties keep the earlier eight-hour production check, 30 November included',()=>{
 for(const date of ['2026-11-28','2026-11-30']){
  const report=buildProductionReport(fixture({date,hours:8.5}));
  assert.equal(report.ready,false);
  assert.match(hmrIssue(report).message,/limit is 8 hours/);
  assert.equal(buildProductionReport(fixture({date,hours:8})).ready,true);
 }
});

test('another site keeps its own eight-hour Shift B limit in December',()=>{
 const f=fixture({site:'Sasti OC',hours:8.5});
 f.shifts=f.shifts.map(s=>s.shiftCode==='B'?{...s,startTime:'13:00',endTime:'21:00'}:s);
 assert.match(hmrIssue(buildProductionReport(f)).message,/limit is 8 hours/);
 assert.equal(buildProductionReport(fixture({site:'Sasti OC',hours:8})).ready,true);
});

test('the save check and the production report read one shift limit',()=>{
 assert.equal(cardShiftHourLimit({location:'Jayant OC'},'S2'),9);
 assert.equal(cardShiftHourLimit({location:'Jayant OC'},'S1'),8);
 assert.equal(cardShiftHourLimit({location:'Sasti OC'},'S2'),8);
 assert.equal(cardShiftHourLimit({location:'Sasti OC',manualShiftOverride:true,shiftHours:12},'S2'),12);
});

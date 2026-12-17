import test from 'node:test';
import assert from 'node:assert/strict';
import {vehicleRegisterShift} from '../shared/vehicle-register-shift.mjs';
import {normalise} from '../src/operations-report-model.mjs';
import {operationsStepRecord} from '../server/services/operations-day-store.mjs';
import {stepReport} from '../src/saved-report-steps-answer.mjs';
import {resolveLogBookData} from '../server/routes/log-book.mjs';
import {auditDay} from '../scripts/audit-vehicle-shifts.mjs';
import {dayLogbookSheets} from '../src/day-logbook-export.mjs';
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';
import readXlsxFile from 'read-excel-file/node';

const date='2026-11-01',site='Jayant OC';
const card=(id,code)=>({id,book_no:'VLB_M/1ST-NOV26/'+code+'/059',book_type:'vehicle',book_date:date,site,asset_id:id,
 data:{bookDate:date,location:site,assetId:id,door:'T'+id,employeeId:21,caliberId:'6429',employeeName:'Driver',
 shiftName:'',bookShiftCode:code,shiftHours:8,openingHmr:100,closingHmr:103,openingKmr:1000,closingKmr:1036,totalTrips:4,trips:[]}});
const masters={employees:[{id:'21',caliberId:'6429',caliberCode:'CMLL6429',name:'Driver'}],
 assets:[1,2].map(id=>({id:String(id),door:'T'+id,site,category:'Vehicle',group:'Service Van'})),
 shifts:['A','B'].map((shiftCode,i)=>({id:String(31+i),site,shiftCode,shiftName:'Shift '+shiftCode,startTime:i?'13:00':'05:00',endTime:i?'21:00':'13:00',status:'Active'}))};

test('manual vehicle without a master retains its marked shift on save',async()=>{
 const rows=[{id:1,master_name:'Equipment master',record_data:{kind:'vehicle',site,door:'T1'}},{id:21,master_name:'Employee master',record_data:{name:'Driver',site}}];
 const client={query:async sql=>({rows:sql.includes("master_name='Vehicle transfers'")?[]:sql.includes('master_name=ANY')?[]:sql.includes("master_name='Equipment master'")?[rows[0]]:sql.includes('master_records')?rows:[]})};
 const data=await resolveLogBookData(client,'vehicle',{...card(1,'S1').data,cardShift:'I'},{manualEntry:true});
 assert.equal(data.shiftName,'Shift A');
 assert.equal(data.bookShiftCode,'S1');
});
test('live and stored VLB steps, filters and export rows use the same shift',()=>{
 for(const [code,name] of Object.entries({S1:'Shift A',S2:'Shift B',S3:'Shift C',D:'Day',N:'Night'})){
  const row=card(1,code);
  for(const source of [row,operationsStepRecord(row),{...row,data:{...row.data,bookShiftCode:''}}]){
   const reading={all:normalise([source]),assets:[],shifts:[],cards:[]};
   const result=stepReport(reading,'vehicle',{shift:code});
   assert.equal(result.items[0].shift,name);
   assert.equal(result.report.rows[0][6],name);
  }
  assert.equal(row.data.shiftName,'');
 }
});
test('Excel shows Day and Night for two manual cards under the same S1 batch',async()=>{
 const records=['day','night'].map((manualShift,i)=>{
  const row=card(i+1,'S1');
  row.book_no='VLB_M/7TH-NOV26/S1/'+(i?'106':'109');
  Object.assign(row.data,{bookDate:'2026-11-07',manualShift,cardShift:'I',shiftName:i?'Shift A':''});
  return operationsStepRecord(row);
 });
 const reading={all:normalise(records),assets:[],shifts:[],cards:[]};
 const {report}=stepReport(reading,'vehicle',{});
 const sheets=dayLogbookSheets({...report,date:'2026-11-07',site});
 assert.deepEqual(sheets.map(s=>s.name),['Day','Night']);
 const file=buildXlsxSheetsWorkbook('Vehicle Logbook Register',sheets);
 const bytes=Buffer.from(await file.arrayBuffer());
 for(const [i,shift] of ['Day','Night'].entries()){
  const values=await readXlsxFile(bytes,{sheet:shift});
  const row=values.find(r=>r.includes(records[i].book_no));
  assert.equal(row[values.find(r=>r.includes('Shift')).indexOf('Shift')],shift);
  assert.equal(stepReport(reading,'vehicle',{shift}).selected.length,1);
 }
 assert.equal(stepReport(reading,'vehicle',{shift:'S1'}).selected.length,0);
 assert.equal(vehicleRegisterShift({manualShift:'day',cardShift:'night',bookShiftCode:'S1'}).conflict,true);
});
test('conflicts, unknown formats and wrong dates do not invent a shift',()=>{
 const row=card(1,'S1');
 assert.equal(vehicleRegisterShift({...row.data,cardShift:'II'},row.book_no).conflict,true);
 assert.equal(vehicleRegisterShift({...row.data,shiftName:'Shift B'},row.book_no).name,'Shift B');
 for(const book of ['X/S1/001','VLB_M/2ND-NOV26/S1/001','VLB_M/1ST-NOV26/S1/000'])
  assert.equal(vehicleRegisterShift({bookDate:date},book).name,'');
 assert.equal(normalise([{...row,book_type:'equipment'}])[0].shiftName,'');
});
test('simulated recovery preserves coded duties and detects number-only OT exposure without changing cards',()=>{
 const rows=[card(1,'S1'),card(2,'S2')];
 assert.deepEqual(auditDay(rows,masters,date).changes,[]);
 rows[1].data.bookShiftCode='';
 const original=structuredClone(rows);
 const result=auditDay(rows,masters,date);
 assert.equal(result.numberOnly,1);
 assert.equal(result.changes[0].before.ot,0);
 assert.equal(result.changes[0].after.ot,1);
 assert.deepEqual(rows,original);
});

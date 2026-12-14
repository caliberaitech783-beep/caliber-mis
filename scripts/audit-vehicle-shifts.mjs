import {pathToFileURL} from 'node:url';
import pg from 'pg';
import {misDatabaseConfig} from '../server/rules/mis-database-config.mjs';
import {reportMasters,slimCards} from '../server/routes/manpower-report-api.mjs';
import {ATTENDANCE_CARD_FIELDS} from '../server/services/attendance-day-store.mjs';
import {buildManpowerReport,nextReportDate} from '../server/rules/manpower-report.mjs';
import {OPERATIONAL_START} from '../shared/operational-start.mjs';
import {vehicleRegisterShift} from '../shared/vehicle-register-shift.mjs';
import {otDaysOf} from '../shared/final-roster.mjs';

// Compare card-derived duties only. No payroll, roster edits or snapshot writes.
export function auditDay(records,masters,date){
 const shifts=new Map(masters.shifts.map(s=>[String(s.id),s]));
 const review=[];
 let vehicles=0,missing=0,recovered=0,numberOnly=0;
 const proposed=records.map(row=>{
  if(row.book_type!=='vehicle')return row;
  const d=row.data,focus=row.book_date===date;
  const result=vehicleRegisterShift(d,row.book_no);
  const checked=vehicleRegisterShift(d,row.book_no,shifts.get(String(d.shiftId)));
  if(focus){
   vehicles++;
   if(result.missing)missing++;
   if(checked.conflict||!result.name||result.numberOnly)review.push({book:row.book_no,site:row.site,
    reason:checked.conflict?'conflict':result.numberOnly?'number only':'unresolved'});
  }
  if(!result.missing||!result.name||checked.conflict)return row;
  if(focus){recovered++;if(result.numberOnly)numberOnly++;}
  return {...row,data:{...d,shiftName:result.name}};
 });
 const compare=rows=>{
  const duties=buildManpowerReport({...masters,records:rows,filters:{from:date,to:date},parts:'ot'}).otDuties;
  const byPerson=new Map();
  for(const duty of duties){
   if(duty.date!==date)continue;
   if(!byPerson.has(duty.employeeKey))byPerson.set(duty.employeeKey,[]);
   byPerson.get(duty.employeeKey).push(duty);
  }
  return new Map([...byPerson].map(([key,list])=>[key,{
   shifts:list.map(d=>[d.site,d.shift,d.flag]).sort(),ot:otDaysOf(list)
  }]));
 };
 const changes=[];
 if(recovered){
  const before=compare(records),after=compare(proposed);
  for(const employee of new Set([...before.keys(),...after.keys()])){
   const a=before.get(employee)??{shifts:[],ot:0},b=after.get(employee)??{shifts:[],ot:0};
   if(JSON.stringify(a)!==JSON.stringify(b))changes.push({employee,before:a,after:b});
  }
 }
 return {date,vehicles,missing,recovered,numberOnly,review,changes};
}

async function run(){
 const client=new pg.Client(misDatabaseConfig());
 await client.connect();
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await client.query("SET LOCAL statement_timeout='45s'");
  const masters=await reportMasters(client);
  const end=(await client.query("SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date::text AS today")).rows[0].today;
  const load=day=>slimCards(client,{contextFrom:day,contextTo:day},null,ATTENDANCE_CARD_FIELDS);
  let prev=[],current=await load(OPERATIONAL_START);
  for(let date=OPERATIONAL_START;date<=end;date=nextReportDate(date)){
   const next=await load(nextReportDate(date));
   console.log(JSON.stringify(auditDay([...prev,...current,...next],masters,date)));
   prev=current;
   current=next;
  }
 }finally{
  try{await client.query('ROLLBACK');}finally{await client.end();}
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await run();

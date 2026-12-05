// A made-up reading for the step views of Trip Timing & Gap and Loading (Chart) (test/trip-timing-steps.test.mjs,
// test/loading-machine-steps.test.mjs): three sites, three days, two shifts; every tipper with trips in each band, rows
// with only an unloading time, rows with several trips on one line, the same driver on two cards at the same time, and
// loading machines running, in breakdown (on the ELB and in Uptime), part-time in breakdown and with no ELB.
import assert from 'node:assert/strict';
import {normalise} from '../../src/operations-report-model.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';

export const SITES=['Sasti OC','Jayant OC','Nigahi OC'],DATES=['2026-11-28','2026-11-29','2026-11-30'];
const SHIFTS=[{shiftName:'Shift A',masterShiftStart:'06:00:00',cardShift:'I',bookShiftCode:'S1'},{shiftName:'Shift B',masterShiftStart:'14:00:00',cardShift:'II',bookShiftCode:'S2'}];
const clock=m=>String(Math.floor(m/60)%24).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
// The IST clock time of a date as a UTC instant.
const at=(date,minutes)=>new Date(Date.parse(date+'T00:00:00.000Z')+(minutes-330)*60000).toISOString();

// Approved stops of 06:20 to 06:50 for every site, date and shift of these entries (the same rule shape as shared/trip-exception-rules.mjs).
export function approvedStopsFor(entries,{from='06:20',to='06:50'}={}){
 const rules=new Map();
 for(const e of entries){
  if(!['I','II','III'].includes(e.shiftCode))continue;
  const key=JSON.stringify([e.site,e.shiftCode,e.date]);
  if(!rules.has(key))rules.set(key,{kind:'stop',site:canonicalSiteName(e.site),siteLabel:e.site,shift:e.shiftCode,date:e.date,from,to,reason:'Blasting',note:'',approverName:'Dhruv'});
 }
 return [...rules.values()];
}

export function reading(){
 const records=[],assets=[];let id=0;
 SITES.forEach((site,s)=>{
  for(let v=1;v<=3;v++)assets.push({id:String(s*10+v),door:'V'+s+v,site,kind:'vehicle',group:v===3?'WATER TANKER':'TIPPER',name:'SAMPLE TIPPER'});
  for(let x=1;x<=4;x++)assets.push({id:String(500+s*10+x),door:'EX'+x,site,kind:'equipment',group:x===4?'LOADER':'EXCAVATOR',name:'SAMPLE EXCAVATOR',chassis:'CH'+s+x});
  DATES.forEach((date,d)=>SHIFTS.forEach((shift,h)=>{
   const start=(h?14:6)*60,common={bookDate:date,location:site,shiftId:h+1,shiftHours:8,...shift};
   for(let v=1;v<=3;v++){
    const gaps=[12,18,26,40,9,33][(v+d+h+s)%6];
    const trips=[];let t0=start+10+v*3;
    for(let t=0;t<4;t++){
     const machine='EX'+((t+v)%2+1);
     if(t===1&&v===2)trips.push({equipmentName:machine,loadingTime:'',unloadingTime:clock(t0+gaps),tripCount:1});
     else if(t===2&&v===3)trips.push({equipmentName:machine,loadingTime:clock(t0),unloadingTime:clock(t0+gaps+30),tripCount:2});
     else trips.push({equipmentName:machine,loadingTime:clock(t0),unloadingTime:clock(t0+gaps),tripCount:1});
     t0+=gaps+[8,17,24,45][(t+v+d)%4];
    }
    records.push({id:String(++id),book_no:'VLB_'+id,book_type:'vehicle',data:{...common,assetId:s*10+v,door:'V'+s+v,
     employeeId:'E'+s+v,employeeName:'DRIVER '+s+v,caliberId:'CMPL'+(9000+s*10+v),timeMode:'with',trips}});
   }
   // The same driver on a second card at the same time (an overlap), on another vehicle.
   records.push({id:String(++id),book_no:'VLB_'+id,book_type:'vehicle',data:{...common,assetId:s*10+1,door:'V'+s+'9',
    employeeId:'E'+s+'1',employeeName:'DRIVER '+s+'1',caliberId:'CMPL'+(9000+s*10+1),timeMode:'with',
    trips:[{equipmentName:'EX1',loadingTime:clock(start+15),unloadingTime:clock(start+40),tripCount:1}]}});
   const elb=(x,extra)=>records.push({id:String(++id),book_no:'ELB_'+id,book_type:'equipment',data:{...common,assetId:500+s*10+x,door:'EX'+x,
    assetName:'SAMPLE EXCAVATOR',employeeName:'OPERATOR '+s+x,openingHmr:100,closingHmr:106,breakdownHours:0,trips:[],...extra}});
   elb(1,{});
   // EX2 loads and was down for an hour in Uptime; EX3 never loaded and was in breakdown; EX4 has no ELB at all on day 2.
   elb(2,{closingHmr:105,breakdownHours:1,shiftStatus:'working_partial_breakdown',statusReason:'Hose',
    pulseBreakdowns:[{reference:'BD-'+s+d+h,description:'Hose burst',start:at(date,start+90),end:at(date,start+150)}]});
   elb(3,{openingHmr:0,closingHmr:0,breakdownHours:8,shiftStatus:'breakdown',statusReason:'Engine',
    pulseBreakdowns:[{reference:'BD-3'+s+d+h,description:'Engine',start:at(date,start-60),end:null}]});
   if(d!==1)elb(4,{openingHmr:0,closingHmr:0,shiftStatus:'no_operator',statusReason:'No operator'});
  }));
 });
 // `rows`: the cards as the server reads them; `records`: as the browser works with them.
 return {records:normalise(records),assets,rows:records};
}

// Plain data only: what JSON can carry without change.
export function assertPlain(value,where='view'){
 if(value===null||value===undefined||typeof value==='string'||typeof value==='boolean')return;
 if(typeof value==='number'){assert.ok(Number.isFinite(value),where+' is '+value);return;}
 assert.ok(typeof value==='object',where+' is a '+typeof value);
 const proto=Object.getPrototypeOf(value);
 assert.ok(Array.isArray(value)||proto===Object.prototype||proto===null,where+' is a '+(value?.constructor?.name||'non-plain object'));
 for(const [key,inner] of Object.entries(value))assertPlain(inner,where+'.'+key);
}

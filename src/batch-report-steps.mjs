// VLB Reports and ELB Reports in the owner's steps (3 Dec 2026, after the Back button on step headings: "HR first and
// then VLB"). Step 1 one line per site; Step 2 that site date by shift, a box for every shift batch; Step 3 the vehicles
// (VLB) or machines (ELB) of the batch opened; Step 4 the cards of the vehicle or machine pressed; Step 5 the card.
// Every line is counted from what the two pages already read, the batch list and the opened batch: nothing here asks
// the server, and no step adds a read.
import {canonicalSiteName} from '../shared/site-location.mjs';
import {displaySiteName} from '../shared/region-scope.mjs';
import {OPERATIONAL_START} from '../shared/operational-start.mjs';
import {SHIFT_LABELS,displayDate} from '../shared/batch-status-report.mjs';
import {vlbRecordTrips} from '../shared/vlb-batch-format.mjs';

export const EVERY='*';
const text=value=>String(value??'').trim();
const number=value=>{const n=Number(value);return Number.isFinite(n)?n:0;};
const round2=value=>Math.round(value*100)/100;
const byName=(a,b)=>String(a).localeCompare(String(b),undefined,{numeric:true,sensitivity:'base'});
const plural=(count,one,many=one+'s')=>count+' '+(count===1?one:many);

// The dates the pages open on: the last 31 days, never before the first operational date.
export const REPORT_DAYS=31;
const indiaToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function batchReportDates(today=indiaToday()){
 const from=new Date(Date.parse(today+'T00:00:00Z')-(REPORT_DAYS-1)*86400000).toISOString().slice(0,10);
 return {from:from<OPERATIONAL_START?OPERATIONAL_START:from,to:today};
}
export const datesValid=({from,to})=>/^\d{4}-\d{2}-\d{2}$/.test(from)&&/^\d{4}-\d{2}-\d{2}$/.test(to)&&from>=OPERATIONAL_START&&to>=from;
export const stepPeriod=({from,to})=>from===to?displayDate(from):displayDate(from)+' to '+displayDate(to);
export const inDates=(batches,{from,to})=>batches.filter(batch=>text(batch.report_date)>=from&&text(batch.report_date)<=to);

// One site, one name (owner, 22 Nov 2026): a site is counted once, under its OC name.
export const siteKeyOf=site=>canonicalSiteName(site)||text(site);
export const siteNameOf=site=>displaySiteName(site)||text(site)||'No site';
export const shiftName=code=>SHIFT_LABELS[code]||text(code)||'No shift';
// Where an opened batch is, for the note under a step heading: "Majri OC · 02-12-26 · Shift A".
export const batchWhere=batch=>[siteNameOf(batch.site),displayDate(text(batch.report_date))||'No date',shiftName(batch.shift)].join(' · ');

const STAGES={vlb_open:'VLB open',lmv_open:'LMV open',dlb_open:'DLB open',elb_open:'ELB open',closed:'Closed'};
export const batchStageKey=batch=>batch?.closed_at||batch?.stage==='closed'?'closed':STAGES[batch?.stage]?batch.stage:'vlb_open';
export const batchStageLabel=batch=>STAGES[batchStageKey(batch)];

// Step 1: one line per site and the line of all of them. `countKey` is the batch list's count for the page:
// entry_count (VLB cards) or elb_entry_count (ELB entries).
export function siteLines(batches,countKey){
 const blank=(id,site)=>({id,siteKey:id,site,batches:0,cards:0,empty:0,vlbOpen:0,inWork:0,closed:0,latest:''});
 const add=(line,batch)=>{
  const count=number(batch[countKey]),stage=batchStageKey(batch),date=text(batch.report_date);
  line.batches++;line.cards+=count;if(!count)line.empty++;
  line[stage==='closed'?'closed':stage==='vlb_open'?'vlbOpen':'inWork']++;
  if(date>line.latest)line.latest=date;
 };
 const sites=new Map(),total={...blank('all-sites','All sites'),total:true};
 for(const batch of batches){
  const key=siteKeyOf(batch.site);
  if(!sites.has(key))sites.set(key,blank(key,siteNameOf(batch.site)));
  add(sites.get(key),batch);add(total,batch);
 }
 return {rows:[...sites.values()].sort((a,b)=>byName(a.site,b.site)),total};
}
export const siteColumns=(counted,emptyLabel)=>[
 {key:'site',label:'Site',value:r=>r.site},
 {key:'batches',label:'Shift batches',value:r=>r.batches},
 {key:'cards',label:counted,value:r=>r.cards},
 {key:'empty',label:emptyLabel,value:r=>r.empty},
 {key:'vlbOpen',label:'VLB open',value:r=>r.vlbOpen},
 {key:'inWork',label:'VLB locked, batch open',value:r=>r.inWork},
 {key:'closed',label:'Batch closed',value:r=>r.closed},
 {key:'latest',label:'Latest batch date',value:r=>displayDate(r.latest)||'—',sortValue:r=>r.latest},
];

// Step 2: the shift batches of the site opened (or of every site), one row each for the date by shift table.
export const shiftRows=(batches,siteKey,countKey)=>batches.filter(batch=>siteKey===EVERY||siteKeyOf(batch.site)===siteKey)
 .map(batch=>({...batch,date:text(batch.report_date),siteName:siteNameOf(batch.site),shiftLabel:shiftName(batch.shift),cards:number(batch[countKey]),batchCount:1,stageKey:batchStageKey(batch),stageLabel:batchStageLabel(batch)}));
// The newest date is the first line: today's batches are the ones looked for.
export const newestFirst=date=>String(99999999-number(text(date).replaceAll('-','')));
export const shiftColumns=(allSites,counted)=>[
 ...(allSites?[{key:'site',label:'Site',value:r=>r.siteName}]:[]),
 {key:'date',label:'Date',value:r=>displayDate(r.date),sortValue:r=>r.date},
 {key:'shift',label:'Shift',value:r=>r.shiftLabel},
 {key:'name',label:'Batch',value:r=>r.name},
 {key:'stage',label:'Stage now',value:r=>r.stageLabel},
 {key:'cards',label:counted,value:r=>r.cards},
];

// Step 3 of VLB Reports: one line per vehicle of the batch opened. A door is one vehicle however it was typed
// (T-01, T 01 and t01 are the same door).
export const doorKeyOf=door=>text(door).toUpperCase().replace(/[^A-Z0-9]/g,'')||'NO-DOOR';
export function vehicleLines(records=[]){
 const blank=(id,door)=>({id,doorKey:id,door,cards:0,trips:0,km:0,hours:0,scan:0,manual:0,names:new Set()});
 const doors=new Map(),total={...blank('all-vehicles','All vehicles'),total:true};
 for(const record of records){
  const data=record.data||{},key=doorKeyOf(data.door);
  if(!doors.has(key))doors.set(key,blank(key,text(data.door)||'No vehicle'));
  for(const line of [doors.get(key),total]){
   line.cards++;line.trips+=vlbRecordTrips(record);line.km+=number(data.totalRunningKmr);line.hours+=number(data.totalWorkingHmr);
   line[data.scanCardId?'scan':'manual']++;
   if(text(data.employeeName))line.names.add(text(data.employeeName));
  }
 }
 const done=({names,...line})=>({...line,km:round2(line.km),hours:round2(line.hours),drivers:line.total?plural(names.size,'driver'):[...names].join(', ')||'—'});
 return {rows:[...doors.values()].map(done).sort((a,b)=>byName(a.door,b.door)),total:done(total)};
}
export const vehicleColumns=[
 {key:'door',label:'Vehicle',value:r=>r.door},
 {key:'cards',label:'VLB cards',value:r=>r.cards},
 {key:'trips',label:'Trips',value:r=>r.trips},
 {key:'drivers',label:'Driver',value:r=>r.drivers},
 {key:'km',label:'Total KMR',value:r=>r.km},
 {key:'hours',label:'Total HMR',value:r=>r.hours},
 {key:'scan',label:'Scan / upload cards',value:r=>r.scan},
 {key:'manual',label:'Manual cards',value:r=>r.manual},
];
export const recordsOfVehicle=(records=[],doorKey)=>doorKey===EVERY?records:records.filter(record=>doorKeyOf(record.data?.door)===doorKey);

// Step 3 of ELB Reports: one line per machine: every machine of the batch's fleet list, with or without an ELB yet,
// and any machine an ELB was saved for. `entries` are the page's ELB lines (elbBatchRows), each with its assetId.
export function machineLines(batch,entries=[]){
 const statusLabel=status=>batch?.statuses?.[status]?.label||text(status);
 const blank=(id,door,equipment='',group='',trips=null)=>({id,machineKey:id,door,equipment,group,vlbTrips:trips,entries:0,working:0,breakdown:0,idle:0,states:new Set(),names:new Set()});
 const lines=new Map(),byAsset=new Map(),byDoor=new Map();
 for(const row of batch?.fleet||[]){
  const id='m:'+text(row.assetId||doorKeyOf(row.door));
  if(lines.has(id))continue;
  const line=blank(id,text(row.door)||'No door',text(row.equipmentName),text(row.equipmentGroup),number(row.trips));
  lines.set(id,line);byAsset.set(text(row.assetId),line);byDoor.set(doorKeyOf(row.door),line);
 }
 for(const entry of entries){
  const door=doorKeyOf(entry.door);
  let line=(text(entry.assetId)&&byAsset.get(text(entry.assetId)))||byDoor.get(door);
  if(!line){line=blank('d:'+door,text(entry.door)||'No door',text(entry.equipment),'',entry.tripCount==null?null:number(entry.tripCount));lines.set(line.id,line);byDoor.set(door,line);}
  line.entries++;line.working+=number(entry.workingHmr);line.breakdown+=number(entry.breakdownHours);line.idle+=number(entry.idleHours);
  if(text(entry.shiftStatus))line.states.add(statusLabel(entry.shiftStatus));
  if(text(entry.operator))line.names.add(text(entry.operator));
  line.entryIds=[...(line.entryIds||[]),entry.id];
 }
 const done=({states,names,...line})=>({...line,entryIds:line.entryIds||[],working:round2(line.working),breakdown:round2(line.breakdown),idle:round2(line.idle),status:line.entries?[...states].join(', ')||'—':'No ELB yet',operators:[...names].join(', ')||'—'});
 const rows=[...lines.values()].map(done).sort((a,b)=>byName(a.door,b.door));
 const sum=key=>round2(rows.reduce((n,r)=>n+number(r[key]),0)),waiting=rows.filter(r=>!r.entries).length;
 const total={id:'all-machines',machineKey:EVERY,total:true,door:'All machines',equipment:plural(rows.length,'machine'),group:'',vlbTrips:sum('vlbTrips'),entries:sum('entries'),working:sum('working'),breakdown:sum('breakdown'),idle:sum('idle'),
  status:waiting?plural(waiting,'machine')+' with no ELB yet':rows.length?'Every machine has its ELB':'—',operators:'',entryIds:entries.map(entry=>entry.id)};
 return {rows,total};
}
export const machineColumns=[
 {key:'door',label:'Equipment / Door',value:r=>r.door},
 {key:'equipment',label:'Equipment name',value:r=>r.equipment||'—'},
 {key:'group',label:'Category',value:r=>r.group||'—'},
 {key:'vlbTrips',label:'VLB trips',value:r=>r.vlbTrips??'—'},
 {key:'entries',label:'ELB entries',value:r=>r.entries},
 {key:'status',label:'Status',value:r=>r.status},
 {key:'operators',label:'Operator',value:r=>r.operators},
 {key:'working',label:'Working HMR',value:r=>r.working},
 {key:'breakdown',label:'BD hours',value:r=>r.breakdown},
 {key:'idle',label:'Idle hours',value:r=>r.idle},
];

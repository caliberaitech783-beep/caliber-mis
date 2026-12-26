import {compactLogBookLabel,tripSerialNumber} from './log-book-labels.mjs';
import {meterCorrectionReport} from './scan-meter-history.mjs';
import {scanContextIssues} from './scan-batch-context.mjs';
import {shiftDisplayName} from './shift-master.mjs';
import {machineLabel,isUnloadingOnlyTrip} from './trip-card-rules.mjs';
import {matchCardMachine} from './scan-machine-rules.mjs';
import {loadingMachines} from './equipment-kind.mjs';
const number=value=>value===null||value===undefined||String(value).trim()===''||!Number.isFinite(Number(value))?null:Number(value);
const round=value=>Math.round(value*1000)/1000;
const difference=(opening,closing)=>{const a=number(opening),b=number(closing);return a!==null&&b!==null&&b>=a?round(b-a):null};
const sum=values=>{const known=values.filter(v=>v!==null);return known.length?round(known.reduce((a,b)=>a+b,0)):null};
const date=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')?value.split('-').reverse().join('-'):value||'';
const states={queued:'Waiting for extraction',reading:'Extracting',review:'Pending correction / saving',approved:'Waiting to save',posted:'Saved',rejected:'Rejected',error:'Extraction failed'};

// Batch membership, rather than date, door or the visible card filter, defines
// this report. Saved totals use the current log book values, never OCR drafts.
export function scanBatchReport(batch,cards=[],options=null,{includeAllCards=false}={}){
 if(!batch?.id)return null;
 const vehicle=batch.kind==='vehicle',batchMembers=cards.filter(c=>c.batch_id===batch.id&&c.review_note!=='Removed from batch: wrong date, site or shift'),members=batchMembers.filter(c=>(includeAllCards||!batch.expected_context||(!['queued','reading'].includes(c.status)&&!scanContextIssues(batch.expected_context,{...c.draft,...(c.status==='posted'?c.saved_data:{})}).length))).slice().sort((a,b)=>a.ordinal-b.ordinal);
 const rows=members.map(card=>{
  const processing=['queued','reading'].includes(card.status),contextIssues=batch.expected_context&&!processing?scanContextIssues(batch.expected_context,{...card.draft,...(card.status==='posted'?card.saved_data:{})}):[];
  const saved=!contextIssues.length&&card.status==='posted'&&Boolean(card.saved_data)&&card.saved_data.scanCardId===card.id&&card.saved_data.scanBatchId===batch.id&&!card.logbook_deleted_at;
  const deleted=card.status==='posted'&&Boolean(card.logbook_deleted_at);
  const data=saved?card.saved_data:card.draft||{},raw=card.raw_fields||{};
  const employee=(options?.employees||[]).find(row=>String(row.id)===String(data.employeeId||''));
  const totalTrips=vehicle?(number(data.totalTrips)??sum((data.trips||[]).map(t=>number(t.tripCount)))):null;
  return {id:card.id,ordinal:card.ordinal,saved,deleted,contextIssues,status:deleted?'Deleted log book':contextIssues.length&&card.status!=='rejected'?'Date/site/shift mismatch':card.status==='posted'&&!saved?'Saved values unavailable':states[card.status]||card.status,
   bookNo:card.book_no||'',cardNo:(vehicle?data.aFormNo:data.jobCardNo)||'',bookDate:date(data.bookDate),location:data.location||'',door:data.door||data.doorText||raw.door||'',
   employeeCode:data.caliberId||employee?.caliberId||employee?.employeeCode||raw.employeeCode||'',employeeName:data.employeeName||employee?.name||raw.employeeName||'',shift:shiftDisplayName(data.shiftName)||data.cardShift||'',shiftHours:number(data.shiftHours),workOrder:data.workOrderContract||'',
   openingKmr:number(data.openingKmr),closingKmr:number(data.closingKmr),kilometres:vehicle?(number(data.totalRunningKmr)??difference(data.openingKmr,data.closingKmr)):null,
   openingHmr:number(data.openingHmr),closingHmr:number(data.closingHmr),hours:number(data.totalWorkingHmr)??difference(data.openingHmr,data.closingHmr),trips:totalTrips,openingTrips:number(data.openingTrips),endingTrips:number(data.endingTrips),
   ...meterCorrectionReport(data,data.meterCorrectionHistory||raw.meterCorrectionHistory),filename:card.filename||'',remark:data.remark||'',details:saved?data.trips||[]:[]};
 });
 const saved=rows.filter(r=>r.saved),tripRows=saved.flatMap(card=>card.details.map((t,i)=>({card:card.ordinal,cardNo:card.cardNo,bookNo:card.bookNo,door:card.door,trip:tripSerialNumber(t,i),equipment:machineLabel(t.equipmentName||''),equipmentId:t.equipmentId?String(t.equipmentId):'',written:String(t.originalEquipmentName||t.equipmentNotation?.original||'').trim(),location:card.location,loading:t.loadingTime||'',unloading:t.unloadingTime||'',trips:number(t.completedTrips??t.tripCount),machineTrips:isUnloadingOnlyTrip(t)?0:number(t.tripCount),handoverTrips:(t.handoverLinks||[]).filter(link=>link.role==='unloading').reduce((total,link)=>total+link.tripCount,0)})));
 // Group by Equipment master id (saved rows carry it); text-only rows resolve through the matcher and saved aliases at read time, never by rewriting stored rows. Rows that still cannot be resolved stay as their own flagged line.
 const assets=options?.assets||[],machines=new Map();
 for(const trip of tripRows){if(!trip.equipment||trip.machineTrips===null||trip.machineTrips===0)continue;const resolvedId=trip.equipmentId||(assets.length?String(matchCardMachine(loadingMachines(assets),trip.written||trip.equipment,trip.location,'equipment').match?.id||''):'');const key=resolvedId?'id:'+resolvedId:'text:'+trip.equipment;const group=machines.get(key)||{equipment:trip.equipment,equipmentId:resolvedId||'',written:new Set(),unresolved:!resolvedId,trips:0,cards:new Set(),vehicles:new Set()};if(trip.written&&trip.written!==trip.equipment)group.written.add(trip.written);group.trips+=trip.machineTrips;group.cards.add(trip.card);group.vehicles.add(trip.door);machines.set(key,group);}
 const rejectedCards=batchMembers.filter(card=>card.status==='rejected'),visibleIds=new Set(members.map(card=>card.id));
 const counts={cards:rows.length+rejectedCards.filter(card=>!visibleIds.has(card.id)).length,saved:saved.length,rejected:rejectedCards.length,deleted:rows.filter(c=>c.deleted).length};counts.pending=counts.cards-counts.saved-counts.rejected-counts.deleted;
 const totals={trips:vehicle?sum(saved.map(r=>r.trips)):null,kilometres:vehicle?sum(saved.map(r=>r.kilometres)):null,hours:sum(saved.map(r=>r.hours))};
 const tripBreakdown=vehicle?{completed:totals.trips,machineLoading:sum(tripRows.map(row=>row.machineTrips)),handover:sum(tripRows.map(row=>row.handoverTrips))}:null;
 const title=`${vehicle?'Trip':'Job'} Card batch report · ${batch.id.slice(0,8)}`;
 const summaryRows=[['Batch ID',batch.id],['Batch name',batch.name||''],['Created',batch.created_at||''],['Cards in this batch',counts.cards],['Saved cards',counts.saved],['Pending / unresolved cards',counts.pending],['Rejected cards',counts.rejected],['Deleted log books',counts.deleted],...(vehicle?[['Trips (saved cards)',totals.trips],['Kilometres (saved cards)',totals.kilometres]]:[]),['Working hours (saved cards)',totals.hours]].map(([metric,value])=>({metric,value}));
 return {contextChecked:Boolean(batch.expected_context),title,batchId:batch.id,name:batch.name||'',vehicle,counts,totals,tripBreakdown,rows,tripRows,summaryRows,machineRows:[...machines.values()].map(r=>({equipment:r.equipment,equipmentId:r.equipmentId,written:[...r.written].join(', '),unresolved:r.unresolved,trips:r.trips,cards:r.cards.size,vehicles:r.vehicles.size})).sort((a,b)=>a.equipment.localeCompare(b.equipment))};
}

const column=(key,label)=>({key,label:compactLogBookLabel(label),value:row=>row[key]});
export function scanBatchReportTables(report){
 const common=[column('ordinal','Card'),column('status','Status'),column('cardNo','Card number'),column('bookNo','Book number'),column('bookDate','Date'),column('location','Location'),column('door','Door / Equipment'),column('employeeCode','Employee ID'),column('employeeName',report.vehicle?'Driver':'Operator'),column('shift','Shift'),column('shiftHours','Shift hours'),column('workOrder','Work order')];
 const meters=[...(report.vehicle?[column('openingKmr','Opening KMR'),column('closingKmr','Closing KMR'),column('kilometres','Kilometres')]:[]),column('openingHmr','Opening HMR'),column('closingHmr','Closing HMR'),column('hours','Working hours'),...(report.vehicle?[column('openingTrips','Opening trips'),column('endingTrips','Ending trips'),column('trips','Counted trips')]:[])];
 return [{name:'Batch summary',title:report.title+' · Summary',columns:[column('metric','Metric'),column('value','Value')],rows:report.summaryRows},
  {name:'Cards',title:report.title+' · Cards',columns:[...common,...meters,column('filename','Source file'),column('remark','Remarks'),...(report.rows.some(row=>row.original)?[{...column('original','HMR / KMR errors'),tone:'error'},{...column('corrected','Corrected HMR / KMR readings'),tone:'corrected'}]:[])],rows:report.contextChecked?report.rows.filter(row=>row.saved):report.rows},
  ...(report.vehicle?[{name:'Individual trips',title:report.title+' · Saved trip details',columns:[column('card','Card'),column('cardNo','Card number'),column('bookNo','Book number'),column('door','Vehicle door'),column('trip','Trip row'),column('equipment','Loading equipment'),column('loading','Loading time'),column('unloading','Unloading time'),column('trips','Trips')],rows:report.tripRows},
   {name:'Loading equipment',title:report.title+' · Saved loading equipment summary',columns:[column('equipment','Loading equipment'),column('written','Written on card'),column('cards','Cards'),column('vehicles','Vehicles'),column('trips','Trips')],rows:report.machineRows}]:[])];
}

export function scanBatchExportTables(report,{pdf=false}={}){
 return scanBatchReportTables(report).map((table,i)=>{
  const compact=['ordinal','status','cardNo','bookNo','bookDate','location','door','employeeName','shift','trips','kilometres','hours','original','corrected'];
  if(report.contextChecked&&table.name==='Cards')table={...table,rows:table.rows.filter(row=>row.saved)};
  const columns=pdf&&i===1?table.columns.filter(c=>compact.includes(c.key)):table.columns;
  return {...table,columns:columns.map(c=>({key:c.key,label:c.label,...(c.tone?{tone:c.tone}:{})})),rows:table.rows.map(row=>columns.map(c=>c.value(row)??''))};
 });
}

/** Apply a confirmed log-book response, irrespective of how the card was reviewed. */
export function applySavedScanCard(card,record,revision){
 const data=record?.data;
 if(!data||data.scanCardId!==card.id||data.scanBatchId!==card.batch_id)return card;
 if(Number.isSafeInteger(revision)&&revision<card.revision)return card;
 return {...card,revision:Number.isSafeInteger(revision)?revision:card.revision,status:'posted',logbook_id:record.id,book_no:record.book_no,saved_revision:record.revision,saved_data:data,logbook_deleted_at:null,checks:{errors:[],warnings:[]}};
}



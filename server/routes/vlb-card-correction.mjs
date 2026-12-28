import {activeBookReader} from '../../shared/active-log-books.mjs';
// One-card correction in a closed batch (owner, 1 Dec 2026, R7; "MIS will do the change", no OTP).
//   POST /api/log-books/card-corrections  {logbookId, revision, changes:[{field, value}], reason, evidence, requestKey}
// A closed batch must not trap a missed reading forever, so an MIS user may correct named fields of ONE saved log book
// card, from its source paper, while its batch stays closed:
// - a time may be cleared (unknown), never guessed;
// - the card's current revision must match (a stale page is refused); a retry with the same requestKey changes nothing;
// - only what the change touches is checked again: it may not add a new trip-time conflict or meter problem on the card;
//   a December card whose meters change must still join its neighbours (R2); a November card keeps the earlier rules;
// - the original values, the new values, the reason, the source evidence, who and when are kept on the card
//   (correctionHistory) and in the batch audit; nothing else on the card or any other card changes.
// It is a deliberate, authorised action for one card at a time; it never runs by itself and never in bulk. Owner,
// 1 Dec 2026: it may be used on a card of any date, November included, by MIS only.
//
// Request correction from the card status screen (development request, 8 Dec 2026): the same correction is opened from
// the scan review of a card with an issue, on the saved card that issue points at. It widened what may be corrected:
// - the books: VLB, LMV, ELB and DLB (it was VLB only);
// - the fields, where the card has them: trips (the trips of a row, a row added or taken out), the machine number of a
//   row, loading and unloading time, the machine-wise summary, and the opening and closing HMR and KMR;
// - the machine-wise summary and the trip entry details are compared again whenever either changes: a correction that
//   leaves them different is refused;
//   GET /api/log-books/card-corrections/cards  the saved cards a review may correct: the earlier cards of the machine
//   and the cards its warnings name.
// Request correction asks an OTP from 28 Dec 2026 (server/rules/card-correction-otp.mjs); the closed-batch correction
// of R7 still asks none. Not changed: MIS only, the batch stays closed, and a day frozen by attendance approval still refuses the
// change (the database guard, 423).
import {cardOnShiftClock,tripTimeConflicts} from '../../shared/shift-clock.mjs';
import {shiftMeterIssues,interTripGap,machineSummary,machineDiscrepancies,tripEquipmentRequired} from '../../shared/trip-card-rules.mjs';
import {requireLogBookSite,siteAllowed} from '../../shared/log-book-access.mjs';
import {newRulesApply} from '../../shared/duty-date-rules.mjs';
import {waivedMeters} from '../../shared/meter-fault.mjs';
import {vlbCountedTrips} from '../../shared/vlb-trip-handover.mjs';
import {validateTripEquipment} from '../../shared/trip-equipment-validation.mjs';
import {attachTransferHistory,assetForSiteOnDate} from '../../shared/equipment-transfer-history.mjs';
import {withTemporaryTransfers} from '../services/temporary-transfers.mjs';
import {withEquipmentAliases} from '../../shared/equipment-aliases.mjs';
import {drillJobMetrics} from '../../shared/drill-log-book.mjs';
import {savedCardPages} from '../../shared/trip-card-sheet.mjs';
import {PREVIOUS_READINGS_SQL,previousReadings} from '../../shared/previous-readings.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {vlbRecordShift} from '../../shared/vlb-batch-format.mjs';
import {vlbBatchActor} from '../rules/vlb-batch-access.mjs';
import {auditVlbBatch} from '../rules/vlb-batch-policy.mjs';
import {twoStageEnabled} from '../rules/vlb-two-stage.mjs';
import {assertMeterContinuity} from '../rules/vlb-meter-continuity.mjs';
import {isMisAdministrator} from '../../shared/mis-admin-access.mjs';
import {elbCountedHours} from '../../shared/site-shift-hours.mjs';
import {requestCorrectionReviewAllowed} from '../../shared/request-correction.mjs';
import {decodeScanRow} from '../rules/scan-text-storage.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {generateOtp,hashOtp,otpExpiresAt,checkOtpAttempt,resendTooSoon,OTP_TTL_MINUTES} from '../../shared/otp-approval.mjs';
import {correctionOtpLevel,correctionOtpMessage,siteTeamMobiles,CORRECTION_OTP_HEAD,CORRECTION_OTP_FINAL,CORRECTION_OTP_LEVELS} from '../rules/card-correction-otp.mjs';
import {correctionCardShift} from '../../shared/request-correction.mjs';

// Request correction OTP (owner, 28 Dec 2026; server/rules/card-correction-otp.mjs). One row per OTP asked.
export const CARD_CORRECTION_OTP_SCHEMA=`CREATE TABLE IF NOT EXISTS mis_card_correction_otps(id UUID PRIMARY KEY,logbook_id BIGINT NOT NULL,
 book_no TEXT NOT NULL,site TEXT NOT NULL,correction_no INTEGER NOT NULL,level INTEGER NOT NULL,payload_hash TEXT NOT NULL,reason TEXT NOT NULL,
 requested_by TEXT NOT NULL,sent_to TEXT[] NOT NULL DEFAULT '{}',sent_level INTEGER NOT NULL,otp_hash TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'sent',requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),used_at TIMESTAMPTZ);
 CREATE INDEX IF NOT EXISTS mis_card_correction_otps_card ON mis_card_correction_otps(logbook_id,requested_at DESC);`;
const payloadHash=body=>createHash('sha256').update(JSON.stringify([String(body.logbookId),Number(body.revision),body.changes??null])).digest('hex');

const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const clean=(value,max=500)=>String(value??'').trim().slice(0,max);
const METERS=['openingHmr','closingHmr','openingKmr','closingKmr'];
// The readings each book has: an ELB card has no KMR, a Drill Log Book has the machine's and the compressor's hours.
export const CORRECTION_METERS=Object.freeze({vehicle:METERS,lmv:METERS,equipment:['openingHmr','closingHmr'],dlb:['machineOpening','machineClosing','compressorOpening','compressorClosing']});
export const CORRECTION_BOOKS=Object.freeze({vehicle:'Vehicle Log Book',lmv:'LMV Log Book',equipment:'Equipment Log Book',dlb:'Drill Log Book'});
const METER_LABELS={openingHmr:'opening HMR',closingHmr:'closing HMR',openingKmr:'opening KMR',closingKmr:'closing KMR',machineOpening:'machine opening HMR',machineClosing:'machine closing HMR',compressorOpening:'compressor opening HMR',compressorClosing:'compressor closing HMR'};
const TIME=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const MAX_ROWS=300;
const round=value=>Math.round(value*1000)/1000;
const minutesBetween=(a,b)=>{const p=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));return (p(b)-p(a)+1440)%1440;};
const hasTrips=kind=>kind==='vehicle'||kind==='lmv';
const wholeTrips=(raw,label)=>{const value=Number(raw);if(raw===null||raw===undefined||String(raw).trim()===''||!Number.isSafeInteger(value)||value<1||value>999)fail(`Write ${label} as a whole number from the card (1 or more).`);return value;};

// What follows from the trip rows and the meters; a card's other values are left as they were saved.
function deriveCard(next,kind,touched){
 if(hasTrips(kind)){
  // Times on the shift clock, then each row's minutes and gaps; meters, then the hours and km they give.
  if(next.timeMode!=='without'&&Array.isArray(next.trips)&&next.trips.length){
   const read=cardOnShiftClock(next)||next;next.trips=read.trips;
   next.trips.forEach((row,index)=>{row.durationMinutes=row.loadingTime&&row.unloadingTime?round(minutesBetween(String(row.loadingTime).slice(0,5),String(row.unloadingTime).slice(0,5))):null;row.gapMinutes=interTripGap(next.trips,index);});
  }
  if(touched.rows){
   const timeMode=next.timeMode==='without'?'without':'with';
   Object.assign(next,{machineSummary:machineSummary(next.trips),totalRecords:next.trips.length,
    openingTrips:next.trips.reduce((sum,row)=>sum+(row.loadingTime?Number(row.tripCount)||0:0),0),
    endingTrips:next.trips.reduce((sum,row)=>sum+(row.unloadingTime?Number(row.tripCount)||0:0),0),
    totalTrips:next.trips.reduce((sum,row)=>sum+vlbCountedTrips(row,timeMode),0)});
  }
 }
 if(!touched.meters)return;
 if(kind==='dlb'){
  const faulty=waivedMeters(next),gone=value=>value===null||value===undefined||value==='';
  const run=(meter,opening,closing)=>faulty.has(meter)||gone(next[opening])||gone(next[closing])?null:round(Number(next[closing])-Number(next[opening]));
  next.compressorRunning=run('CompressorHmr','compressorOpening','compressorClosing');
  next.machineRunning=run('MachineHmr','machineOpening','machineClosing');
  if(Array.isArray(next.jobs))next.jobs=next.jobs.map(job=>({...job,...drillJobMetrics(job,next.compressorRunning)}));
  return;
 }
 const faulty=waivedMeters(next);
 const working=faulty.has('Hmr')?null:next.replacementHmr!=null?Number(next.replacementHmr):next.openingHmr==null||next.closingHmr==null?null:round(Number(next.closingHmr)-Number(next.openingHmr));
 // An ELB counts at most its shift hours, as its save does (26 Dec 2026; shared/site-shift-hours.mjs).
 const counted=kind==='equipment'?elbCountedHours(working,next):{hours:working};
 delete next.meterWorkingHmr;delete next.workingHmrCapped;
 if(counted.meterHours!==undefined)Object.assign(next,{meterWorkingHmr:counted.meterHours,workingHmrCapped:true});
 const hours=counted.hours;
 Object.assign(next,{totalWorkingHmr:hours,availabilityHours:hours,runningHours:hours,idleHours:hours===null?null:round(Number(next.shiftHours)-hours)});
 if(kind!=='equipment')next.totalRunningKmr=faulty.has('Kmr')?null:next.replacementKmr!=null?Number(next.replacementKmr):round(Number(next.closingKmr)-Number(next.openingKmr));
}

// The corrected card, or a thrown 400 naming the first change that cannot be made.
// touched: what the correction changed (meters, rows of the trip entry details, machine numbers, the machine-wise summary).
export function applyCardCorrection(data,changes,kind='vehicle'){
 if(!CORRECTION_METERS[kind])fail('This log book cannot be corrected here.');
 if(!Array.isArray(changes)||!changes.length||changes.length>60)fail('Name the field or fields to correct (at most 60).');
 const meters=CORRECTION_METERS[kind],trips=hasTrips(kind);
 const next={...data,...(trips?{trips:(data.trips||[]).map(row=>({...row})),scanMachineSummary:(data.scanMachineSummary||[]).map(row=>({...row}))}:{})},done=[];
 const touched={meters:false,times:false,rows:false,machines:[],summary:false,summaryMachines:[]};
 const removeTrips=new Set(),removeSummary=new Set();
 const only=trips?'only the trips, machine number, loading / unloading times, machine-wise summary and the meter readings':'only the opening and closing readings';
 for(const change of changes){
  const field=clean(change?.field,60),raw=change?.value;
  const trip=trips&&field.match(/^trips\.(\d{1,3})(?:\.(loadingTime|unloadingTime|tripCount|equipmentName))?$/);
  if(trip){
   const index=Number(trip[1]),key=trip[2];
   if(!key){
    // The whole row: taken out (value null), or written new at the end of the card.
    if(raw===null){
     if(!next.trips[index]||index>=(data.trips||[]).length)fail(`Trip ${index+1} is not on this card.`);
     if(!removeTrips.has(index)){removeTrips.add(index);touched.rows=true;done.push({field,before:tripText(data.trips[index]),after:''});}
     continue;
    }
    if(index!==next.trips.length)fail(`A new trip is added after trip ${next.trips.length}, the last one on the card.`);
    if(index>=MAX_ROWS)fail('A log book can contain up to 300 trip rows.');
    const without=data.timeMode==='without',row={equipmentName:clean(raw?.equipmentName,200),loadingTime:without?'':clean(raw?.loadingTime,5),unloadingTime:without?'':clean(raw?.unloadingTime,5),tripCount:wholeTrips(raw?.tripCount??1,`the trips of trip ${index+1}`)};
    for(const [label,value] of [['loading',row.loadingTime],['unloading',row.unloadingTime]])if(value&&!TIME.test(value))fail(`Write trip ${index+1}'s ${label} time as HH:MM from the card, or leave it blank if the card has no time.`);
    if(!without&&!row.loadingTime&&!row.unloadingTime)fail(`Trip ${index+1} would have no time at all. Write at least one time from the card.`);
    if(tripEquipmentRequired(row,data.timeMode)&&!row.equipmentName)fail(`Write the machine number of trip ${index+1} from the card.`);
    row.originalEquipmentName=row.equipmentName;
    next.trips.push(row);touched.rows=true;touched.times=true;if(row.equipmentName)touched.machines.push(index);
    done.push({field,before:'',after:tripText(row)});
    continue;
   }
   const row=next.trips[index];
   if(!row||removeTrips.has(index))fail(`Trip ${index+1} is not on this card.`);
   if(key==='tripCount'){
    const value=wholeTrips(raw,`the trips of trip ${index+1}`);
    done.push({field,before:row.tripCount??'',after:value});row.tripCount=value;touched.rows=true;continue;
   }
   if(key==='equipmentName'){
    const value=clean(raw,200);
    if(!value&&tripEquipmentRequired(row,data.timeMode))fail(`Write the machine number of trip ${index+1} from the card.`);
    done.push({field,before:row.equipmentName??'',after:value});
    row.equipmentName=value;row.originalEquipmentName=value;delete row.equipmentId;delete row.equipmentSite;delete row.equipmentSource;delete row.equipmentProvenance;
    touched.rows=true;touched.machines.push(index);continue;
   }
   if(data.timeMode==='without')fail('This card was saved without trip times.');
   const value=clean(raw,5);
   if(value&&!TIME.test(value))fail(`Write trip ${index+1}'s ${key==='loadingTime'?'loading':'unloading'} time as HH:MM from the card, or leave it blank if the card has no time.`);
   const other=key==='loadingTime'?'unloadingTime':'loadingTime';
   if(!value&&!clean(row[other]))fail(`Trip ${index+1} would have no time at all. Leave one time on the row.`);
   done.push({field,before:row[key]??'',after:value});
   row[key]=value;touched.times=true;touched.rows=true;
   const written='written'+key[0].toUpperCase()+key.slice(1);delete row[written];delete row.timeEstimates;
   continue;
  }
  const summary=trips&&field.match(/^scanMachineSummary\.(\d{1,3})(?:\.(equipmentName|tripCount))?$/);
  if(summary){
   const index=Number(summary[1]),key=summary[2],label=`line ${index+1} of the machine-wise summary`;
   if(!key){
    if(raw===null){
     if(!next.scanMachineSummary[index]||index>=(data.scanMachineSummary||[]).length)fail(`There is no ${label} on this card.`);
     if(!removeSummary.has(index)){removeSummary.add(index);touched.summary=true;done.push({field,before:summaryText(data.scanMachineSummary[index]),after:''});}
     continue;
    }
    if(index!==next.scanMachineSummary.length)fail(`A new line of the machine-wise summary is added after line ${next.scanMachineSummary.length}.`);
    if(index>=MAX_ROWS)fail('The machine-wise summary is full.');
    const row={equipmentName:clean(raw?.equipmentName,200),tripCount:wholeTrips(raw?.tripCount,`the trips of ${label}`)};
    if(!row.equipmentName)fail(`Write the machine number of ${label} from the card.`);
    next.scanMachineSummary.push(row);touched.summary=true;touched.summaryMachines.push(index);
    done.push({field,before:'',after:summaryText(row)});
    continue;
   }
   const row=next.scanMachineSummary[index];
   if(!row||removeSummary.has(index))fail(`There is no ${label} on this card.`);
   if(key==='tripCount'){const value=wholeTrips(raw,`the trips of ${label}`);done.push({field,before:row.tripCount??'',after:value});row.tripCount=value;touched.summary=true;continue;}
   const value=clean(raw,200);
   if(!value)fail(`Write the machine number of ${label} from the card.`);
   done.push({field,before:row.equipmentName??'',after:value});
   row.equipmentName=value;delete row.equipmentId;delete row.equipmentSite;delete row.originalEquipmentName;
   touched.summary=true;touched.summaryMachines.push(index);
   continue;
  }
  if(meters.includes(field)){
   const value=Number(raw);
   if(raw===null||raw===undefined||String(raw).trim()===''||!Number.isFinite(value)||value<0)fail(`Write the ${METER_LABELS[field]} from the card as a number.`);
   done.push({field,before:data[field]??null,after:value});next[field]=value;touched.meters=true;continue;
  }
  fail(`${field||'This field'} cannot be corrected here: ${kind==='vehicle'?'only trip loading / unloading times and the four meter readings, the trips, the machine number and the machine-wise summary':only}.`);
 }
 if(trips){
  // Rows taken out leave the card last, so every change above names a row by its number on the saved card.
  const keep=(rows,removed)=>rows.filter((_,index)=>!removed.has(index));
  const moved=(list,removed)=>list.filter(index=>!removed.has(index)).map(index=>index-[...removed].filter(gone=>gone<index).length);
  if(removeTrips.size){next.trips=keep(next.trips,removeTrips);touched.machines=moved(touched.machines,removeTrips);}
  if(removeSummary.size){next.scanMachineSummary=keep(next.scanMachineSummary,removeSummary);touched.summaryMachines=moved(touched.summaryMachines,removeSummary);}
  if(touched.rows&&!next.trips.length&&(data.trips||[]).length)fail('A card cannot be left with no trip at all. Delete the card instead, from its batch.');
  if(!Array.isArray(data.scanMachineSummary)&&!next.scanMachineSummary.length)delete next.scanMachineSummary;
  if(!Array.isArray(data.trips)&&!next.trips.length)delete next.trips;
 }
 deriveCard(next,kind,touched);
 return {next,done,touched};
}
const tripText=row=>[row?.equipmentName,row?.loadingTime&&'L '+String(row.loadingTime).slice(0,5),row?.unloadingTime&&'UL '+String(row.unloadingTime).slice(0,5),(row?.tripCount??1)+' trip(s)'].filter(Boolean).join(' · ');
const summaryText=row=>[row?.equipmentName,(row?.tripCount??0)+' trip(s)'].filter(Boolean).join(' · ');

// The problems the correction adds to the card (problems it already had are not held against it).
export function newCardProblems(before,after,kind='vehicle'){
 const added=(a,b)=>[...b].filter(([key])=>!a.has(key)).map(([,message])=>message);
 if(kind==='dlb'){
  const issues=card=>{
   const faulty=waivedMeters(card),out=new Map(),below=(opening,closing)=>card[opening]!=null&&card[closing]!=null&&Number(card[closing])<Number(card[opening]);
   if(!faulty.has('CompressorHmr')&&below('compressorOpening','compressorClosing'))out.set('compressor','Compressor closing HMR cannot be less than opening HMR.');
   if(!faulty.has('MachineHmr')&&below('machineOpening','machineClosing'))out.set('machine','Machine closing HMR cannot be less than opening HMR.');
   if(!out.size&&card.machineRunning!=null&&card.compressorRunning!=null&&Number(card.machineRunning)<Number(card.compressorRunning))out.set('running','Machine running HMR must be greater than or equal to compressor running HMR.');
   return out;
  };
  return added(issues(before),issues(after));
 }
 const conflicts=card=>new Map(hasTrips(kind)?tripTimeConflicts(card).map(row=>[row.key,row.message]):[]);
 const meters=card=>{
  // An ELB above its shift hours is not an issue: its hours are counted as the shift hours.
  const out=new Map(kind==='equipment'?[]:Object.entries(shiftMeterIssues(card,kind)));
  // An ELB card has no rule of its own for a closing below the opening (it has no meter replacement).
  if(kind==='equipment'&&!waivedMeters(card).has('Hmr')&&card.openingHmr!=null&&card.closingHmr!=null&&Number(card.closingHmr)<Number(card.openingHmr))out.set('closingHmr',`Closing HMR ${card.closingHmr} is below opening HMR ${card.openingHmr}. Negative working hours cannot be saved. Check both readings on the original card.`);
  return out;
 };
 return [...added(conflicts(before),conflicts(after)),...added(meters(before),meters(after))];
}

// Machine-wise summary against trip entry details, asked again whenever either was corrected.
export function summaryProblems(card,touched){
 if(!touched?.rows&&!touched?.summary)return [];
 return machineDiscrepancies(card.trips||[],card.scanMachineSummary||[]);
}

// A machine number written in a correction is read against Equipment Master like one typed on the entry screen.
async function resolveMachines(client,kind,next,touched){
 if(!touched.machines.length&&!touched.summaryMachines.length)return;
 const historical=attachTransferHistory((await client.query("SELECT id,record_data FROM master_records WHERE master_name='Equipment master'")).rows.map(row=>({...row.record_data,id:String(row.id)})),await withTemporaryTransfers(client,(await client.query("SELECT record_data FROM master_records WHERE master_name='Vehicle transfers'")).rows.map(row=>row.record_data)));
 const assets=(await withEquipmentAliases(client,historical)).map(asset=>assetForSiteOnDate(asset,next.location,next.bookDate));
 const validation=validateTripEquipment(next,assets,{anySite:kind==='vehicle'&&twoStageEnabled()});
 const problems=[];
 for(const [field,rows] of [['trips',touched.machines],['scanMachineSummary',touched.summaryMachines]])for(const index of new Set(rows)){
  const issue=validation.issues[field+'.'+index+'.equipmentName'];
  if(issue)problems.push(issue);else if(next[field][index]?.equipmentName)next[field][index]=validation.draft[field][index];
 }
 if(problems.length)fail([...new Set(problems)].join(' '));
}

const BATCH_LINKS={vehicle:'mis_vlb_batch_entries',equipment:'mis_elb_batch_entries',dlb:'mis_dlb_batch_entries'};
const tableReady=async(client,table)=>Boolean((await client.query('SELECT to_regclass($1) IS NOT NULL AS ready',[table])).rows[0]?.ready);
// The batch of a saved card: through its link, or for an LMV card (it has none) by site, date and shift.
async function cardBatch(client,row){
 const table=BATCH_LINKS[row.book_type];
 if(table){
  if(row.book_type!=='vehicle'&&!await tableReady(client,table))return null;
  const entry=(await activeBookReader(client).query(`SELECT batch_id FROM ${table} WHERE logbook_id=$1`,[row.id])).rows[0];
  return entry?{id:entry.batch_id,table}:null;
 }
 if(!await tableReady(client,'mis_vlb_batches'))return null;
 const data=row.data||{},shift=vlbRecordShift(data);
 if(!shift||!data.bookDate)return null;
 const rows=(await client.query('SELECT id,site FROM mis_vlb_batches WHERE book_date=$1 AND shift=$2 AND archived_at IS NULL AND deleted_at IS NULL ORDER BY created_at,id',[data.bookDate,shift])).rows.filter(batch=>canonicalSiteName(batch.site)===canonicalSiteName(data.location||row.site));
 return rows.length===1?{id:rows[0].id,table:null}:null;
}

const cardView=row=>{const {manualAttachments,...data}=row.data||{};return {id:String(row.id),book_no:row.book_no,book_type:row.book_type,site:row.site,data,revision:row.revision};};

export function registerCardCorrection(app,{pool,protect,deliverOtp=null}){
 let otpReady=null;const ensureOtp=()=>otpReady??=pool.query(CARD_CORRECTION_OTP_SCHEMA).catch(error=>{otpReady=null;throw error;});
 // Everything a correction is checked for before it is written. Runs inside the caller's transaction.
 async function prepare(client,req,body,{lock=true}={}){
  const id=clean(body.logbookId,20),reason=clean(body.reason,1000),evidence=clean(body.evidence,1000),requestKey=clean(body.requestKey,64);
  if(!/^\d+$/.test(id))fail('Choose the saved card to correct.');
  if(reason.length<10)fail('Write why the card is being corrected (at least 10 characters).');
  if(evidence.length<5)fail('Name the source checked: the original paper, its photo, or both.');
  if(!/^[0-9a-f-]{36}$/i.test(requestKey))fail('Reload the page and try again.');
  const actor=await vlbBatchActor(client,req.session);
  if(!actor.mis&&!isMisAdministrator(req.session))fail('Only MIS corrects a card in a closed batch.',403);
  await client.query('BEGIN');
  if(body.source==='request-correction'){
   let reviewDate=body.reviewDate;
   if(body.scanCardId){
    const current=decodeScanRow((await client.query('SELECT draft FROM mis_scan_cards WHERE id=$1',[body.scanCardId])).rows[0]);
    if(!current)fail('The card under review was not found.',404);
    requireLogBookSite(req.logBookScope,current.draft?.location);
    reviewDate=current.draft?.bookDate;
   }
   if(!requestCorrectionReviewAllowed(reviewDate))fail('Request correction is available for current cards dated 2 December 2026 onward.');
  }
  const row=(await activeBookReader(client).query("SELECT id,book_no,book_type,site,data,revision,to_regclass('data_revisions') IS NOT NULL AS has_revisions FROM mis_log_books WHERE id=$1 AND deleted_at IS NULL"+(lock?' FOR UPDATE':''),[id])).rows[0];
  if(!row||!CORRECTION_METERS[row.book_type])fail('That saved log book card was not found.',404);
  const kind=row.book_type;
  requireLogBookSite(req.logBookScope,row.site);
  const history=Array.isArray(row.data?.correctionHistory)?row.data.correctionHistory:[];
  if(history.some(entry=>entry.requestKey===requestKey))return {row,kind,repeated:true};
  if(Number(body.revision)!==Number(row.revision))fail(`${row.book_no} changed since it was opened (revision ${row.revision}). Reload it and correct again.`,409);
  const {next,done,touched}=applyCardCorrection(row.data,body.changes,kind);
  if(touched.machines.length||touched.summaryMachines.length){await resolveMachines(client,kind,next,touched);if(touched.rows)next.machineSummary=machineSummary(next.trips);}
  const problems=[...newCardProblems(row.data,next,kind),...summaryProblems(next,touched)];
  if(problems.length)fail(problems.join(' '));
  if(kind==='vehicle'&&newRulesApply(next)&&done.some(change=>METERS.includes(change.field))){
   await assertMeterContinuity(client,next,{recordId:row.id,requestCorrection:body.source==='request-correction'});
  }
  return {row,kind,history,next,done,touched,actor,reason,evidence,requestKey};
 }
 const otpNeeded=body=>Boolean(deliverOtp)&&body?.source==='request-correction';
 const loginsOfMobiles=async mobiles=>mobiles.length?(await pool.query(`SELECT DISTINCT lower(trim(record_data->>'login')) AS login FROM master_records
  WHERE master_name='Users & employees' AND coalesce(trim(record_data->>'login'),'')<>''
   AND EXISTS(SELECT 1 FROM unnest(ARRAY['whatsapp','mobile','phone','contact']) AS field
    WHERE right(regexp_replace(coalesce(record_data->>field,''),'[^0-9]','','g'),10)=ANY($1::text[])) ORDER BY 1`,[mobiles])).rows.map(row=>row.login):[];
 const levelLogins=async(level,site)=>level===1?loginsOfMobiles(siteTeamMobiles(site)):[level===2?CORRECTION_OTP_HEAD:CORRECTION_OTP_FINAL];
 // Step 1 of a Request correction: the correction is checked as the save checks it. The 1st and 2nd correction of a
 // card need no OTP; from the 3rd the OTP goes to the level its number on the card names. A level nobody of which
 // can be reached hands the OTP to the next level.
 app.post('/api/log-books/card-corrections/otp',...protect,async(req,res,next)=>{
  const client=await pool.connect();
  try{
   const body={...(req.body||{}),source:'request-correction'};
   if(!deliverOtp)fail('The OTP cannot be sent from this server.',503);
   await ensureOtp();
   const checked=await prepare(client,req,body,{lock:false});
   await client.query('ROLLBACK');
   if(checked.repeated)return res.json({repeated:true});
   const {row,kind,history,done,actor,reason,evidence}=checked,{number,level,free}=correctionOtpLevel(history);
   // The first two corrections of a card ask no OTP (owner, 28 Dec 2026): the screen saves at once.
   if(free)return res.json({free:true,number,message:`Correction no. ${number} of ${row.book_no}: no OTP is needed.`});
   const last=(await pool.query("SELECT requested_at FROM mis_card_correction_otps WHERE logbook_id=$1 AND requested_by=$2 AND status='sent' ORDER BY requested_at DESC LIMIT 1",[row.id,actor.login])).rows[0];
   if(last&&resendTooSoon(last.requested_at))fail('An OTP was sent less than a minute ago. Wait before asking again.',429);
   const id=randomUUID(),otp=generateOtp(),expiresAt=otpExpiresAt(),data=row.data||{};
   const message=correctionOtpMessage({otp,minutes:OTP_TTL_MINUTES,bookNo:row.book_no,book:CORRECTION_BOOKS[kind],site:row.site,date:clean(data.bookDate,10),shift:correctionCardShift(data),door:clean(data.door,40),
    number,changes:done,reason,evidence,requestedBy:clean(req.session?.name,80)||actor.login});
   // The row is written first, so the OTP kept is always the OTP sent; an earlier OTP of this card and person stops.
   await pool.query("UPDATE mis_card_correction_otps SET status='cancelled' WHERE logbook_id=$1 AND requested_by=$2 AND status='sent'",[row.id,actor.login]);
   await pool.query('INSERT INTO mis_card_correction_otps(id,logbook_id,book_no,site,correction_no,level,payload_hash,reason,requested_by,sent_level,otp_hash,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$6,$10,$11)',
    [id,row.id,row.book_no,row.site,number,level,payloadHash(body),reason,actor.login,hashOtp(id,otp),expiresAt]);
   let sentTo=[],sentLevel=level;
   for(;sentLevel<=CORRECTION_OTP_LEVELS.length;sentLevel++){
    const logins=await levelLogins(sentLevel,row.site);
    if(!logins.length)continue;
    const delivery=await deliverOtp({logins,message,otp,eventKey:`card-correction-otp:${id}:${sentLevel}`});
    if(delivery?.sentTo?.length){sentTo=delivery.sentTo;break;}
   }
   if(!sentTo.length){
    await pool.query("UPDATE mis_card_correction_otps SET status='cancelled' WHERE id=$1",[id]);
    fail('The OTP could not be sent: nobody who approves this correction has Telegram or a mobile number registered in the MIS. Ask the MIS administrator.',409);
   }
   await pool.query('UPDATE mis_card_correction_otps SET sent_to=$2,sent_level=$3 WHERE id=$1',[id,sentTo,sentLevel]);
   const label=CORRECTION_OTP_LEVELS[sentLevel-1].label;
   req.audit={eventType:'Approval',module:'Card correction',action:'Ask the OTP to correct a saved card',targetType:'Log book',targetReference:row.book_no,details:{book:CORRECTION_BOOKS[kind],site:row.site,reason,correctionNo:number,sentTo:label}};
   res.json({requestId:id,expiresAt,number,level:sentLevel,sentTo:label,message:`OTP sent to ${label}. This is correction no. ${number} of ${row.book_no}.`});
  }catch(error){await client.query('ROLLBACK').catch(()=>{});next(error);}finally{client.release();}
 });
 // The saved cards the review of a card may correct: the cards its warnings name (books), then the machine's earlier
 // cards, latest first (shared/previous-readings.mjs). Each comes whole, with its revision and the pages of its scan.
 app.get('/api/log-books/card-corrections/cards',...protect,async(req,res,next)=>{
  try{
   const kind=clean(req.query.kind,20),assetId=clean(req.query.assetId,20),bookDate=clean(req.query.bookDate,10);
   if(!CORRECTION_METERS[kind])fail('Invalid log book type.');
   const books=[...new Set(clean(req.query.books,2000).split(',').map(book=>clean(book,120)).filter(Boolean))].slice(0,6);
   const found=new Map();
   if(!requestCorrectionReviewAllowed(bookDate))return res.set('Cache-Control','private, no-store').json({cards:[]});
   const columns="id,book_no,book_type,site,book_date::text AS book_date,data-'manualAttachments' AS data,revision";
   if(books.length)for(const row of (await activeBookReader(pool).query(`SELECT ${columns} FROM mis_log_books WHERE book_no=ANY($1::text[]) AND deleted_at IS NULL ORDER BY book_date DESC,id DESC`,[books])).rows)found.set(String(row.id),{...row,named:true});
   if(/^[1-9]\d{0,17}$/.test(assetId)&&/^\d{4}-\d{2}-\d{2}$/.test(bookDate)){
    const earlier=previousReadings({kind,bookDate,shift:clean(req.query.shift,20)},(await activeBookReader(pool).query(PREVIOUS_READINGS_SQL,[kind,assetId,bookDate,null])).rows).cards.map(card=>card.id);
    if(earlier.length){
     const rows=(await activeBookReader(pool).query(`SELECT ${columns} FROM mis_log_books WHERE id=ANY($1::bigint[]) AND deleted_at IS NULL`,[earlier])).rows;
     for(const id of earlier){const row=rows.find(item=>String(item.id)===id);if(row&&!found.has(id))found.set(id,{...row,named:false});}
    }
   }
   const cards=[];
   for(const row of found.values()){
    if(!CORRECTION_METERS[row.book_type]||!siteAllowed(req.logBookScope,row.site))continue;
    const pages=row.book_type==='dlb'?[]:savedCardPages(row.data||{});
    const posted=pages.length?new Set((await pool.query('SELECT id::text AS id FROM mis_scan_cards WHERE id=ANY($1::uuid[]) AND logbook_id=$2',[pages.map(page=>page.scanCardId),row.id])).rows.map(card=>card.id)):new Set();
    const batch=await cardBatch(pool,row),state=batch&&(await pool.query('SELECT name,closed_at FROM mis_vlb_batches WHERE id=$1',[batch.id])).rows[0];
    cards.push({...cardView(row),named:row.named,scanPages:pages.filter(page=>posted.has(page.scanCardId)).map(page=>page.page),batch:state?{name:state.name||'',closed:Boolean(state.closed_at)}:null});
   }
   res.set('Cache-Control','private, no-store').json({cards});
  }catch(error){next(error);}
 });
 app.post('/api/log-books/card-corrections',...protect,async(req,res,next)=>{
  const client=await pool.connect();
  try{
   const body=req.body||{};
   if(otpNeeded(body))await ensureOtp();
   const checked=await prepare(client,req,body);
   if(checked.repeated){await client.query('COMMIT');const {row,kind}=checked;return res.json({id:row.id,book_no:row.book_no,book_type:kind,data:row.data,revision:row.revision,repeated:true});}
   const {row,kind,history,next,done,touched,actor,reason,evidence,requestKey}=checked;
   // Request correction is saved only with the OTP asked for exactly this correction (owner, 28 Dec 2026).
   let otpUsed=null;
   const turn=body.source==='request-correction'?correctionOtpLevel(history):null;
   if(otpNeeded(body)&&!turn.free){
    const requestId=clean(body.otpRequestId,64);
    if(!/^[0-9a-f-]{36}$/i.test(requestId))fail('Ask for the OTP first.');
    const asked=(await pool.query('SELECT * FROM mis_card_correction_otps WHERE id=$1 AND logbook_id=$2 AND requested_by=$3',[requestId,row.id,actor.login])).rows[0];
    if(asked&&asked.status==='sent'&&asked.payload_hash!==payloadHash(body))fail('The correction was changed after the OTP was sent. Ask for a new OTP.',409);
    const check=checkOtpAttempt(asked,body.otp);
    if(!check.ok){
     // A wrong try is counted on its own connection: this transaction is rolled back.
     if(asked&&asked.status==='sent')await pool.query("UPDATE mis_card_correction_otps SET status=$2,attempts=$3 WHERE id=$1 AND status='sent'",[requestId,check.status,check.attempts??asked.attempts]);
     fail(check.message,409);
    }
    if(!(await client.query("UPDATE mis_card_correction_otps SET status='used',used_at=NOW() WHERE id=$1 AND status='sent'",[requestId])).rowCount)fail('This OTP was already used.',409);
    otpUsed={id:asked.id,number:asked.correction_no,level:asked.sent_level,approver:CORRECTION_OTP_LEVELS[asked.sent_level-1]?.label||'',sentTo:asked.sent_to};
   }
   const at=new Date().toISOString(),by=actor.login;
   next.correctionHistory=[...history,{requestKey,at,by,reason,evidence,changes:done,revisionBefore:row.revision,...(turn?{requestCorrection:turn.number}:{}),...(otpUsed?{otp:otpUsed}:{})}];
   const saved=(await client.query('UPDATE mis_log_books SET data=$1::jsonb,updated_at=NOW(),revision=revision+1 WHERE id=$2 AND revision=$3 RETURNING id,book_no,book_type,data,revision,created_at,updated_at',[JSON.stringify(next),row.id,row.revision])).rows[0];
   if(!saved)fail(`${row.book_no} changed while it was being corrected. Reload it and correct again.`,409);
   const batch=await cardBatch(client,row);
   if(batch){
    if(batch.table)await client.query(`UPDATE ${batch.table} SET snapshot=$2::jsonb WHERE logbook_id=$1`,[row.id,JSON.stringify(saved)]);
    await auditVlbBatch(client,{id:batch.id},by,'card_corrected',{logbookId:row.id,bookNo:row.book_no,reason,evidence,changes:done});
    // A VLB card whose trips changed after Lock VLB: the batch's machine trips follow it, and the batch stays as it is.
    if(kind==='vehicle'&&touched.rows&&await tableReady(client,'mis_vlb_batch_machines')&&(await client.query('SELECT 1 FROM mis_vlb_batch_machines WHERE batch_id=$1 LIMIT 1',[batch.id])).rows.length){
     const whole=(await client.query('SELECT * FROM mis_vlb_batches WHERE id=$1',[batch.id])).rows[0];
     if(whole){const {refreshLateVlbTrips}=await import('../rules/vlb-batch-stages.mjs');await refreshLateVlbTrips(client,whole);}
    }
   }
   // Pulse is asked again about a scanned VLB card whose trips were corrected (server/routes/pulse-trip-verification.mjs).
   if(kind==='vehicle'&&touched.rows&&saved.data?.scanCardId&&await tableReady(client,'mis_pulse_trip_verifications')){const {enqueueTripVerification}=await import('./pulse-trip-verification.mjs');await enqueueTripVerification(client,saved);}
   // Scan cards waiting for review are checked again on their next read (scanCheckWorld in bulk-card-scanning.mjs).
   if(row.has_revisions)await client.query("INSERT INTO data_revisions(revision_key,revision) VALUES('saved-card-corrections',2) ON CONFLICT(revision_key) DO UPDATE SET revision=data_revisions.revision+1");
   await client.query('COMMIT');
   req.audit={eventType:'Log book',module:'Card correction',action:'Correct a saved card',targetType:'Log book',targetReference:row.book_no,details:{book:CORRECTION_BOOKS[kind],site:row.site,date:clean(next.bookDate,10),reason,source:evidence,correctionNo:otpUsed?.number??turn?.number,otpFrom:otpUsed?.approver,changes:done.map(change=>({field:change.field,before:change.before,after:change.after}))}};
   res.json(saved);
  }catch(error){await client.query('ROLLBACK').catch(()=>{});if(error?.code==='CA423')error.status=423;next(error);}finally{client.release();}
 });
}

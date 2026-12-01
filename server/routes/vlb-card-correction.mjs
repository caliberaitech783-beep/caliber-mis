// One-card correction in a closed batch (owner, 1 Dec 2026, R7; "MIS will do the change", no OTP).
//   POST /api/log-books/card-corrections  {logbookId, revision, changes:[{field, value}], reason, evidence, requestKey}
// A closed batch must not trap a missed reading forever, so an MIS user may correct named fields of ONE saved Vehicle Log
// Book card, from its source paper, while its batch stays closed:
// - only trip loading / unloading times and the four meter readings; a time may be cleared (unknown), never guessed;
// - the card's current revision must match (a stale page is refused); a retry with the same requestKey changes nothing;
// - only what the change touches is checked again: it may not add a new trip-time conflict or meter problem on the card;
//   a December card whose meters change must still join its neighbours (R2); a November card keeps the earlier rules;
// - the original values, the new values, the reason, the source evidence, who and when are kept on the card
//   (correctionHistory) and in the batch audit; nothing else on the card or any other card changes.
// It is a deliberate, authorised action for one card at a time; it never runs by itself and never in bulk. Owner,
// 1 Dec 2026: it may be used on a card of any date, November included, by MIS only.
import {cardOnShiftClock,tripTimeConflicts} from '../../shared/shift-clock.mjs';
import {shiftMeterIssues,interTripGap} from '../../shared/trip-card-rules.mjs';
import {requireLogBookSite} from '../../shared/log-book-access.mjs';
import {newRulesApply} from '../../shared/duty-date-rules.mjs';
import {waivedMeters} from '../../shared/meter-fault.mjs';
import {vlbBatchActor} from '../rules/vlb-batch-access.mjs';
import {auditVlbBatch} from '../rules/vlb-batch-policy.mjs';
import {assertMeterContinuity} from '../rules/vlb-meter-continuity.mjs';
import {isMisAdministrator} from '../../shared/mis-admin-access.mjs';

const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const clean=(value,max=500)=>String(value??'').trim().slice(0,max);
const METERS=['openingHmr','closingHmr','openingKmr','closingKmr'];
const TIME=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const round=value=>Math.round(value*1000)/1000;
const minutesBetween=(a,b)=>{const p=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));return (p(b)-p(a)+1440)%1440;};

// The corrected card, or a thrown 400 naming the first change that cannot be made.
export function applyCardCorrection(data,changes){
 if(!Array.isArray(changes)||!changes.length||changes.length>20)fail('Name the field or fields to correct (at most 20).');
 const next={...data,trips:(data.trips||[]).map(row=>({...row}))},done=[];
 for(const change of changes){
  const field=clean(change?.field,40),raw=change?.value;
  const trip=field.match(/^trips\.(\d{1,3})\.(loadingTime|unloadingTime)$/);
  if(trip){
   const index=Number(trip[1]),key=trip[2],row=next.trips[index];
   if(!row)fail(`Trip ${index+1} is not on this card.`);
   if(data.timeMode==='without')fail('This card was saved without trip times.');
   const value=clean(raw,5);
   if(value&&!TIME.test(value))fail(`Write trip ${index+1}'s ${key==='loadingTime'?'loading':'unloading'} time as HH:MM from the card, or leave it blank if the card has no time.`);
   const other=key==='loadingTime'?'unloadingTime':'loadingTime';
   if(!value&&!clean(row[other]))fail(`Trip ${index+1} would have no time at all. Leave one time on the row.`);
   done.push({field,before:row[key]??'',after:value});
   row[key]=value;
   const written='written'+key[0].toUpperCase()+key.slice(1);delete row[written];delete row.timeEstimates;
   continue;
  }
  if(METERS.includes(field)){
   const value=Number(raw);
   if(raw===null||raw===undefined||String(raw).trim()===''||!Number.isFinite(value)||value<0)fail(`Write the ${field.replace(/([A-Z])/g,' $1').toLowerCase()} from the card as a number.`);
   done.push({field,before:data[field]??null,after:value});next[field]=value;continue;
  }
  fail(`${field||'This field'} cannot be corrected here: only trip loading / unloading times and the four meter readings.`);
 }
 // Times on the shift clock, then each row's minutes and gaps; meters, then the hours and km they give.
 if(next.timeMode!=='without'){
  const read=cardOnShiftClock(next)||next;next.trips=read.trips;
  next.trips.forEach((row,index)=>{row.durationMinutes=row.loadingTime&&row.unloadingTime?round(minutesBetween(String(row.loadingTime).slice(0,5),String(row.unloadingTime).slice(0,5))):null;row.gapMinutes=interTripGap(next.trips,index);});
 }
 if(done.some(change=>METERS.includes(change.field))){
  const faulty=waivedMeters(next);
  const working=faulty.has('Hmr')?null:next.replacementHmr!=null?Number(next.replacementHmr):round(Number(next.closingHmr)-Number(next.openingHmr));
  Object.assign(next,{totalWorkingHmr:working,availabilityHours:working,runningHours:working,idleHours:working===null?null:round(Number(next.shiftHours)-working),
   totalRunningKmr:faulty.has('Kmr')?null:next.replacementKmr!=null?Number(next.replacementKmr):round(Number(next.closingKmr)-Number(next.openingKmr))});
 }
 return {next,done};
}

// The problems the correction adds to the card (problems it already had are not held against it).
export function newCardProblems(before,after){
 const conflicts=card=>new Map(tripTimeConflicts(card).map(row=>[row.key,row.message]));
 const meters=card=>new Map(Object.entries(shiftMeterIssues(card,'vehicle')));
 const added=(a,b)=>[...b].filter(([key])=>!a.has(key)).map(([,message])=>message);
 return [...added(conflicts(before),conflicts(after)),...added(meters(before),meters(after))];
}

export function registerCardCorrection(app,{pool,protect}){
 app.post('/api/log-books/card-corrections',...protect,async(req,res,next)=>{
  const client=await pool.connect();
  try{
   const body=req.body||{},id=clean(body.logbookId,20),reason=clean(body.reason,1000),evidence=clean(body.evidence,1000),requestKey=clean(body.requestKey,64);
   if(!/^\d+$/.test(id))fail('Choose the saved card to correct.');
   if(reason.length<10)fail('Write why the card is being corrected (at least 10 characters).');
   if(evidence.length<5)fail('Name the source checked: the original paper, its photo, or both.');
   if(!/^[0-9a-f-]{36}$/i.test(requestKey))fail('Reload the page and try again.');
   const actor=await vlbBatchActor(client,req.session);
   if(!actor.mis&&!isMisAdministrator(req.session))fail('Only MIS corrects a card in a closed batch.',403);
   await client.query('BEGIN');
   const row=(await client.query("SELECT id,book_no,book_type,site,data,revision FROM mis_log_books WHERE id=$1 AND deleted_at IS NULL FOR UPDATE",[id])).rows[0];
   if(!row||row.book_type!=='vehicle')fail('That saved Vehicle Log Book card was not found.',404);
   requireLogBookSite(req.logBookScope,row.site);
   const history=Array.isArray(row.data?.correctionHistory)?row.data.correctionHistory:[];
   if(history.some(entry=>entry.requestKey===requestKey)){await client.query('COMMIT');return res.json({id:row.id,book_no:row.book_no,data:row.data,revision:row.revision,repeated:true});}
   if(Number(body.revision)!==Number(row.revision))fail(`${row.book_no} changed since it was opened (revision ${row.revision}). Reload it and correct again.`,409);
   const {next,done}=applyCardCorrection(row.data,body.changes);
   const problems=newCardProblems(row.data,next);
   if(problems.length)fail(problems.join(' '));
   if(newRulesApply(next)&&done.some(change=>METERS.includes(change.field)))await assertMeterContinuity(client,{...next,assetId:next.assetId},{recordId:row.id});
   const at=new Date().toISOString(),by=actor.login;
   next.correctionHistory=[...history,{requestKey,at,by,reason,evidence,changes:done,revisionBefore:row.revision}];
   const saved=(await client.query('UPDATE mis_log_books SET data=$1::jsonb,updated_at=NOW(),revision=revision+1 WHERE id=$2 AND revision=$3 RETURNING id,book_no,book_type,data,revision,created_at,updated_at',[JSON.stringify(next),row.id,row.revision])).rows[0];
   if(!saved)fail(`${row.book_no} changed while it was being corrected. Reload it and correct again.`,409);
   const entry=(await client.query('SELECT batch_id FROM mis_vlb_batch_entries WHERE logbook_id=$1',[row.id])).rows[0];
   if(entry){
    await client.query('UPDATE mis_vlb_batch_entries SET snapshot=$2::jsonb WHERE logbook_id=$1',[row.id,JSON.stringify(saved)]);
    await auditVlbBatch(client,{id:entry.batch_id},by,'card_corrected',{logbookId:row.id,bookNo:row.book_no,reason,evidence,changes:done});
   }
   await client.query('COMMIT');
   res.json(saved);
  }catch(error){await client.query('ROLLBACK').catch(()=>{});if(error?.code==='CA423')error.status=423;next(error);}finally{client.release();}
 });
}

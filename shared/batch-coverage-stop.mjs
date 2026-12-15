// Part 3 of machine coverage (owner, 25 Nov 2026: "close pe rok"). From STOP_FROM (India time) a batch whose report
// date is that day or later is stopped until every machine of its site has an answer (shared/batch-fleet-coverage.mjs):
// - Lock VLB: every VLB machine (card, whole-shift breakdown in Pulse-1, or an idle reason);
// - Lock LMV: every LMV machine, the same way;
// - Close batch: every VLB, ELB and LMV machine (an ELB machine is also answered on the ELB fleet list).
// Batches of earlier dates close as before, so nobody has to fill in old shifts. Before that day the batch page only warns.
// Owner, 26 Nov 2026: compulsory from 27 Nov 2026 00:00 IST (it was 2 Dec), also while the lock pause and multi-day
// batches run: Close batch then does Lock VLB and Lock LMV itself, with this check. The Azure setting
// BATCH_COVERAGE_STOP_FROM=YYYY-MM-DD moves the first day; BATCH_COVERAGE_STOP_FROM=off keeps it a warning.
// DLB (owner, 15 Dec 2026, "Haan, DLB zaroori"): in a batch a drill shift starts in, every drill of the site needs an
// answer too (a DLB card, Pulse-1 or an answer by hand), at Lock DLB and Close batch, for batches of DLB_STOP_FROM or later.
// The day is the build's, so batches already made are not stopped. BATCH_DLB_STOP_FROM=YYYY-MM-DD moves it, =off keeps
// DLB optional. It stops only while the stop above applies to the batch.
export const STOP_FROM='2026-11-27';
export const DLB_STOP_FROM='2026-12-16';
const IST_OFFSET_MS=330*60*1000;
const OFF=['0','off','false','no'];

const settingFrom=(value,fallback)=>{
 value=String(value||'').trim();
 if(OFF.includes(value.toLowerCase()))return null;
 return /^\d{4}-\d{2}-\d{2}$/.test(value)?value:fallback;
};
export const coverageStopFrom=(env=process.env)=>settingFrom(env?.BATCH_COVERAGE_STOP_FROM,STOP_FROM);
export const dlbStopFrom=(env=process.env)=>settingFrom(env?.BATCH_DLB_STOP_FROM,DLB_STOP_FROM);

// The moment the stop starts: midnight in India at the start of the first day.
export const coverageStopStartsAt=from=>from?new Date(Date.parse(from+'T00:00:00Z')-IST_OFFSET_MS):null;

function stopsBatch(batch,from,now){
 const startsAt=coverageStopStartsAt(from);
 const reportDate=String(batch?.report_date||batch?.book_date||'').slice(0,10);
 const started=Boolean(startsAt)&&now.getTime()>=startsAt.getTime();
 return started&&/^\d{4}-\d{2}-\d{2}$/.test(reportDate)&&reportDate>=from;
}

// Whether this batch is stopped until its machines are answered.
export function coverageStop(batch,env=process.env,now=new Date()){
 const from=coverageStopFrom(env);
 return {active:stopsBatch(batch,from,now),from};
}

// Whether the DLB book of this batch must be answered too.
export function dlbCoverageStop(batch,env=process.env,now=new Date()){
 const from=dlbStopFrom(env);
 return {active:coverageStop(batch,env,now).active&&stopsBatch(batch,from,now),from};
}

const displayDate=date=>{const [y,m,d]=String(date||'').split('-');return d&&m&&y?d+'-'+m+'-'+y:'';};
export function coverageStopNote(stop){
 if(stop?.active)return 'Every machine needs an answer: Lock VLB, Lock LMV'+(stop.dlb?', Lock DLB':'')+' and Close batch are stopped until each machine of the site has T (trip card), BD (breakdown / maintenance) or ID (idle): no NA may be left.';
 if(stop?.from)return 'Warning only, nothing is stopped yet. From '+displayDate(stop.from)+' a batch of that date or later cannot lock or close until every machine has an answer.';
 return 'Warning only, nothing is stopped.';
}

// The blocker sentence for each book still missing answers; [] when nothing stops.
export function coverageBlockers(coverage,books,stop){
 if(!stop?.active||!coverage?.books)return [];
 const out=[];
 for(const key of books){
  const book=coverage.books[key];
  // An optional book (DLB of a batch before DLB_STOP_FROM) never stops a lock or a close.
  if(!book||book.complete||book.optional)continue;
  const shown=book.missing.slice(0,25).map(row=>row.door||row.assetId),more=book.missing.length-shown.length;
  const how=key==='elb'?'Save its ELB on the Equipment ELB list, or tick it under Machine roster and give the answer.':key==='dlb'?'Add its Drill Log Book card, or tick it under Machine roster and give the answer.':'Add the card, or tick it under Machine roster and give the answer.';
  out.push(`Every ${book.label} machine needs an answer: ${book.answered}/${book.total} answered; no answer yet: ${shown.join(', ')}${more>0?` and ${more} more`:''}. ${how}`);
 }
 // Machines in breakdown or idle in Pulse-1 are answered from it; when it could not be read they may be among those listed.
 if(out.length&&coverage.pulseRead&&!coverage.pulseRead.ok)out.push('Pulse-1 could not be read just now ('+coverage.pulseRead.error+'), so machines in breakdown or idle there are not counted: try again in a minute.');
 return out;
}

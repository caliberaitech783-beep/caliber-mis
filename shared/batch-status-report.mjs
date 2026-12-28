// Batch Status & Turnaround: where every due shift stands (batch not created, VLB open, LMV open, ELB open, locked),
// how long each stage took by the clock, and how much of that was actual work on the website.
// A report only. It reads batches, their history log and LMV log books; it changes nothing.
import {canonicalSiteName} from './site-location.mjs';
import {displaySiteName} from './region-scope.mjs';
import {operationalDate,OPERATIONAL_START} from './operational-start.mjs';
import {selectedMasterShift,bookShiftCode} from './trip-card-rules.mjs';
import {newRulesApplyOn} from './duty-date-rules.mjs';

export const IDLE_LIMIT_MINUTES=10,TARGET_HOURS=24,MAX_DAYS=31;
// Rating of a site by the share of its due shifts that are locked: Good from 50%, Poor below 25%, Average in between.
export const GOOD_PERCENT=50,POOR_PERCENT=25;
export const RATING_LABELS={good:'Good',average:'Average',poor:'Poor'};
export const ratingOf=percent=>percent===null||percent===undefined?'':percent>=GOOD_PERCENT?'good':percent>=POOR_PERCENT?'average':'poor';
const indiaDate=time=>new Date(time+19800000).toISOString().slice(0,10);
export const SHIFT_CODES=['S1','S2','S3','D','N'];
export const SHIFT_LABELS={S1:'Shift A',S2:'Shift B',S3:'Shift C',D:'Shift Day',N:'Shift Night'};
export const STAGE_LABELS={none:'Batch not created',vlb_open:'VLB open',lmv_open:'LMV open',dlb_open:'DLB open',elb_open:'ELB open',locked:'Locked'};
export const PENDING_STAGES=['none','vlb_open','lmv_open','dlb_open','elb_open'];

const fail=message=>{throw Object.assign(new Error(message),{status:400});};
const ms=value=>value===null||value===undefined||value===''?null:new Date(value).getTime();
const round1=value=>Math.round(value*10)/10;
const hoursBetween=(from,to)=>from===null||to===null||from===undefined||to===undefined?null:round1(Math.max(0,to-from)/3600000);
const average=values=>{const known=values.filter(v=>v!==null&&v!==undefined);return known.length?round1(known.reduce((a,b)=>a+b,0)/known.length):null;};
const clock=value=>{const m=String(value||'').match(/^(\d{1,2}):(\d{2})/);return m?Number(m[1])*60+Number(m[2]):null;};
const nextDate=date=>new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
export const displayDate=date=>/^\d{4}-\d{2}-\d{2}$/.test(date||'')?date.slice(8)+'-'+date.slice(5,7)+'-'+date.slice(2,4):date||'';
const DEFAULT_CLOCK={S1:[300,780],S2:[780,1260],S3:[1260,300]};

export function batchStatusFilters(query={}){
 const from=String(query.from||''),to=String(query.to||'');
 if(!operationalDate(from)||!operationalDate(to))fail('Select valid dates on or after 1 November 2026.');
 if(from>to)fail('The From date must not be after the To date.');
 if((Date.parse(to)-Date.parse(from))/86400000>=MAX_DAYS)fail('Choose a range of at most '+MAX_DAYS+' days.');
 return {from,to};
}

// The moment a shift ends, in India time, from the Shift Master. A shift that ends at or before its start ends on the next day.
export function shiftEndTime(shifts,site,code,date){
 const master=selectedMasterShift(shifts,site,code,date);
 let start=clock(master?.startTime||master?.start),end=clock(master?.endTime||master?.end);
 if(start===null||end===null){if(!DEFAULT_CLOCK[code])return null;[start,end]=DEFAULT_CLOCK[code];}
 return Date.parse(date+'T00:00:00+05:30')+(end>start?end:end+1440)*60000;
}

// Shifts a site is expected to enter on a date. A site configured for both three shifts and day / night follows the pattern its batches use.
export function dueShifts(shifts,site,date,used){
 const configured=SHIFT_CODES.filter(code=>selectedMasterShift(shifts,site,code,date));
 const three=configured.filter(code=>code.startsWith('S')),dayNight=configured.filter(code=>!code.startsWith('S'));
 const usesDayNight=[...used].some(code=>!code.startsWith('S')),usesThree=[...used].some(code=>code.startsWith('S'));
 if(three.length&&dayNight.length)return usesDayNight&&!usesThree?dayNight:three;
 if(configured.length)return configured;
 return usesDayNight&&!usesThree?['D','N']:['S1','S2','S3'];
}

// Minutes of actual work: the gaps between one action and the next, counting only gaps up to the idle limit.
export function workingMinutes(times,limit=IDLE_LIMIT_MINUTES){
 const sorted=times.filter(t=>t!==null).sort((a,b)=>a-b);let total=0;
 for(let i=1;i<sorted.length;i++){const gap=(sorted[i]-sorted[i-1])/60000;if(gap<=limit)total+=gap;}
 return Math.round(total);
}

export const batchStageKey=batch=>!batch?'none':batch.closed_at?'locked':['lmv_open','dlb_open','elb_open'].includes(batch.stage)?batch.stage:'vlb_open';
const lastEvent=(events,action)=>events.filter(e=>e.action===action).map(e=>ms(e.at)).sort((a,b)=>b-a)[0]??null;
// Final lock times. An unlock clears the column, so a batch that moved on without it falls back to its history log.
// From 1 December 2026, Shift A (the batch's duty date; owner's brief "MIS - five errors and prevention rules", error 5)
// DLB is its own stage: LMV lock → DLB lock, then DLB lock → batch close for ELB. A batch whose LMV was locked and that
// moved past DLB without a recorded DLB lock time has its DLB and ELB times unverified, never the DLB wait under ELB.
// A batch with no LMV lock (no two-stage workflow) has no DLB stage. Earlier duties keep the earlier calculation.
export const dlbStageApplies=batch=>newRulesApplyOn(batch?.date);
function milestones(batch,events){
 const stage=batchStageKey(batch),created=ms(batch.created_at),closed=ms(batch.closed_at);
 const vlbLocked=stage==='vlb_open'?null:ms(batch.vlb_locked_at)??lastEvent(events,'vlb_locked');
 const lmvLocked=['vlb_open','lmv_open'].includes(stage)?null:ms(batch.lmv_locked_at)??lastEvent(events,'lmv_locked');
 if(!dlbStageApplies(batch))return {created,vlbLocked,lmvLocked,closed,dlb:false};
 const dlbLocked=['vlb_open','lmv_open','dlb_open'].includes(stage)?null:ms(batch.dlb_locked_at)??lastEvent(events,'dlb_locked');
 const dlbUnverified=['elb_open','locked'].includes(stage)&&lmvLocked!==null&&dlbLocked===null;
 return {created,vlbLocked,lmvLocked,dlbLocked,closed,dlb:true,dlbUnverified};
}
// DLB and ELB stage clocks: DLB from the LMV lock to the DLB lock, ELB from the DLB lock to batch close.
const stageClocks=m=>!m.dlb?{dlbFrom:null,dlbTo:null,elbFrom:m.lmvLocked}:m.dlbUnverified?{dlbFrom:null,dlbTo:null,elbFrom:null}:{dlbFrom:m.lmvLocked,dlbTo:m.dlbLocked,elbFrom:m.lmvLocked===null?null:m.dlbLocked};
const REWORK_ACTIONS=['vlb_unlocked','reopened'];
const scopeKey=(site,date,shift)=>canonicalSiteName(site)+'|'+date+'|'+shift;

export function buildBatchStatusReport({from,to,now=Date.now(),siteStarts=[],shifts=[],batches=[],events=[],lmvBooks=[]}){
 const byScope=new Map(),eventsByBatch=new Map(),lmvByScope=new Map();
 for(const batch of batches)byScope.set(scopeKey(batch.site,batch.date,bookShiftCode(batch.shift)||batch.shift),batch);
 for(const event of events){if(!eventsByBatch.has(event.batch_id))eventsByBatch.set(event.batch_id,[]);eventsByBatch.get(event.batch_id).push(event);}
 for(const book of lmvBooks){const key=scopeKey(book.site,book.date,book.shift);if(!lmvByScope.has(key))lmvByScope.set(key,[]);lmvByScope.get(key).push(book);}
 // One entry per site, counted from the date of its first batch.
 const sites=new Map();
 for(const {site,firstDate} of siteStarts){const key=canonicalSiteName(site);if(!key)continue;const known=sites.get(key);if(!known||firstDate<known.firstDate)sites.set(key,{key,site:displaySiteName(site),firstDate});}
 const rows=[],today=indiaDate(now);
 for(const entry of [...sites.values()].sort((a,b)=>a.site.localeCompare(b.site))){
  const used=new Set(batches.filter(b=>canonicalSiteName(b.site)===entry.key).map(b=>bookShiftCode(b.shift)||b.shift));
  for(let date=from;date<=to;date=nextDate(date)){
   const have=SHIFT_CODES.filter(code=>byScope.has(scopeKey(entry.key,date,code)));
   const due=date<entry.firstDate?[]:dueShifts(shifts,entry.site,date,used);
   const listed=SHIFT_CODES.filter(code=>due.includes(code)||have.includes(code));
   if(date===today){entry.todayShifts=listed.length;entry.todayCounted=0;}
   // Total batches / shifts (owner, 24 Dec 2026: "we should start changing the shift after the shift timing is over ...
   // 5 a.m. to 1 p.m. So after 1 p.m. that shift should become due"): a shift joins the total the moment its own end time
   // passes, by the site's Shift Master (4 to 12 as well as 5 to 1). Before that, from 16 Dec 2026, today's whole day was
   // counted from midnight. dayCounted: the shifts of this date now in the total.
   let dayCounted=0;
   for(const code of listed){
    const batch=byScope.get(scopeKey(entry.key,date,code))||null,shiftEnd=shiftEndTime(shifts,entry.site,code,date);
    if(!batch&&(shiftEnd===null||shiftEnd>now))continue; // not yet due
    if(date===today)entry.todayCounted++;
    dayCounted++;
    const batchEvents=batch?eventsByBatch.get(batch.id)||[]:[],books=lmvByScope.get(scopeKey(entry.key,date,code))||[];
    const stage=batchStageKey(batch),m=batch?milestones(batch,batchEvents):{created:null,vlbLocked:null,lmvLocked:null,closed:null,dlb:false},c=stageClocks(m);
    rows.push({id:entry.key+'|'+date+'|'+code,siteKey:entry.key,site:entry.site,date,shift:code,shiftLabel:SHIFT_LABELS[code]||code,shiftEnd:shiftEnd===null?null:new Date(shiftEnd).toISOString(),
     batchId:batch?.id||'',batchName:batch?.name||'',stage,stageLabel:STAGE_LABELS[stage],
     pendingHours:stage==='locked'||shiftEnd===null?null:Math.round(Math.max(0,now-shiftEnd)/3600000),
     waitHours:batch?hoursBetween(shiftEnd,m.created):null,vlbHours:hoursBetween(m.created,m.vlbLocked),lmvHours:hoursBetween(m.vlbLocked,m.lmvLocked),dlbHours:m.dlb?hoursBetween(c.dlbFrom,c.dlbTo):null,elbHours:hoursBetween(c.elbFrom,m.closed),dlbUnverified:Boolean(m.dlbUnverified),
     lockHours:stage==='locked'?hoursBetween(shiftEnd,m.closed):null,
     workHours:batch?round1(workingMinutes([...batchEvents.map(e=>ms(e.at)),...books.map(b=>ms(b.at))])/60):null,
     cards:batch?Number(batch.cards)||0:null,lmvBooks:batch?books.length:null,machinesSaved:batch&&stage!=='vlb_open'&&stage!=='lmv_open'?Number(batch.machines_saved)||0:null,machinesTotal:batch&&stage!=='vlb_open'&&stage!=='lmv_open'?Number(batch.machines_total)||0:null,
     rework:batch?batchEvents.filter(e=>REWORK_ACTIONS.includes(e.action)).length:null,enteredBy:batch?.created_by||''});
   }
   // A day is complete once every one of its shifts is over: totalDays and totalFull are those days and their shifts.
   if(listed.length&&dayCounted===listed.length){entry.totalDays=(entry.totalDays||0)+1;entry.totalFull=(entry.totalFull||0)+dayCounted;}
  }
 }
 const siteRows=rankSites([...sites.values()].map(entry=>siteSummary(entry,rows.filter(r=>r.siteKey===entry.key))).filter(s=>s.due));
 return {from,to,today:today>=from&&today<=to?today:'',asOf:new Date(now).toISOString(),targetHours:TARGET_HOURS,idleLimitMinutes:IDLE_LIMIT_MINUTES,sites:siteRows,total:allSitesRow(siteRows),shifts:rows};
}

const STAGE_HOUR_KEYS=[['VLB','vlbHours'],['LMV','lmvHours'],['DLB','dlbHours'],['ELB','elbHours']];
function siteSummary(entry,rows){
 const count=stage=>rows.filter(r=>r.stage===stage).length,locked=rows.filter(r=>r.stage==='locked'),timed=locked.filter(r=>r.lockHours!==null);
 const pending=rows.filter(r=>r.stage!=='locked').sort((a,b)=>(a.shiftEnd||a.date).localeCompare(b.shiftEnd||b.date));
 const stageAverages=STAGE_HOUR_KEYS.map(([stage,key])=>({stage,hours:average(locked.map(r=>r[key]))})).filter(s=>s.hours!==null).sort((a,b)=>b.hours-a.hours);
 const totalBatches=rows.length,percentDone=totalBatches?Math.round(locked.length/totalBatches*100):null;
 return {id:entry.key,siteKey:entry.key,site:entry.site,rank:null,percentDone,rating:ratingOf(percentDone),ratingLabel:RATING_LABELS[ratingOf(percentDone)]||'',todayShifts:entry.todayShifts??null,todayCounted:entry.todayCounted??null,totalDays:entry.totalDays||0,totalFull:entry.totalFull||0,totalBatches,completed:locked.length,balanceBatches:totalBatches-locked.length,due:rows.length,locked:locked.length,balance:rows.length-locked.length,notCreated:count('none'),vlbOpen:count('vlb_open'),lmvOpen:count('lmv_open'),dlbOpen:count('dlb_open'),elbOpen:count('elb_open'),
  oldestPending:pending[0]?displayDate(pending[0].date)+' '+pending[0].shiftLabel:'',oldestPendingHours:pending[0]?.pendingHours??null,
  timedLocked:timed.length,withinTarget:timed.filter(r=>r.lockHours<=TARGET_HOURS).length,withinTargetPercent:timed.length?Math.round(timed.filter(r=>r.lockHours<=TARGET_HOURS).length/timed.length*100):null,
  averageLockHours:average(timed.map(r=>r.lockHours)),slowestStage:stageAverages[0]?.stage||'',slowestStageHours:stageAverages[0]?.hours??null,rework:rows.reduce((n,r)=>n+(r.rework||0),0)};
}
// Rank 1 is the site with the largest share of its total batches / shifts (the shifts whose time is over) locked. Sites with the same share hold the same rank.
export function rankSites(sites){
 const share=s=>{const total=s.totalBatches||s.due;return total?s.locked/total:0;},sorted=[...sites].sort((a,b)=>share(b)-share(a)||a.site.localeCompare(b.site));
 sorted.forEach((s,index)=>{s.rank=index&&share(sorted[index-1])===share(s)?sorted[index-1].rank:index+1;});
 return sorted;
}
export function allSitesRow(sites){
 const sum=key=>sites.reduce((n,s)=>n+(s[key]||0),0),timed=sum('timedLocked'),percentDone=sum('totalBatches')?Math.round(sum('locked')/sum('totalBatches')*100):null,today=sites.some(s=>s.todayShifts!==null&&s.todayShifts!==undefined);
 return {id:'all-sites',siteKey:'',site:'ALL SITES',rank:null,percentDone,rating:ratingOf(percentDone),ratingLabel:RATING_LABELS[ratingOf(percentDone)]||'',todayShifts:today?sum('todayShifts'):null,todayCounted:today?sum('todayCounted'):null,totalDays:Math.max(0,...sites.map(s=>s.totalDays||0)),totalBatches:sum('totalBatches'),completed:sum('completed'),balanceBatches:sum('balanceBatches'),due:sum('due'),locked:sum('locked'),balance:sum('balance'),notCreated:sum('notCreated'),vlbOpen:sum('vlbOpen'),lmvOpen:sum('lmvOpen'),dlbOpen:sum('dlbOpen'),elbOpen:sum('elbOpen'),oldestPending:'',oldestPendingHours:null,
  timedLocked:timed,withinTarget:sum('withinTarget'),withinTargetPercent:timed?Math.round(sum('withinTarget')/timed*100):null,
  averageLockHours:timed?round1(sites.reduce((n,s)=>n+(s.averageLockHours||0)*s.timedLocked,0)/timed):null,slowestStage:'',slowestStageHours:null,rework:sum('rework')};
}

// The Total batches / shifts cell: the number, and beside it the complete days and the shifts already over of the days
// still running, "70 (23 days × 3 + 1)". ALL SITES shows the number alone.
export const totalText=r=>{
 if(r.totalBatches===null||r.totalBatches===undefined)return '—';
 const days=r.totalDays||0,full=r.totalFull||0,extra=r.totalBatches-full;
 return r.totalBatches+(r.id!=='all-sites'&&days&&full%days===0&&extra>=0?` (${days} ${days===1?'day':'days'} × ${full/days}${extra?' + '+extra:''})`:'');
};

// The lines in plain words shown above each step. Worked out from the same rows as the table.
export function sitesInsights(sites,total){
 if(!sites.length||!total.due)return [];
 const lines=[],parts=[['Batch not created',total.notCreated],['VLB open',total.vlbOpen],['LMV open',total.lmvOpen],['DLB open',total.dlbOpen],['ELB open',total.elbOpen]].sort((a,b)=>b[1]-a[1]);
 lines.push(`${total.completed} of the ${total.totalBatches} batches / shifts whose shift time is over are completed (locked), ${total.balanceBatches} balance.`+(total.balance?` Most of the balance: ${parts[0][0]} (${parts[0][1]}).`:''));
 const names=list=>list.map(s=>s.site).join(', '),ranked=sites.filter(s=>s.rank),first=ranked.filter(s=>s.rank===1),lastRank=Math.max(0,...ranked.map(s=>s.rank)),last=ranked.filter(s=>s.rank===lastRank);
 if(lastRank>1)lines.push(`Rank 1: ${names(first)}, ${first[0].percentDone}% of total batches / shifts completed. Last (rank ${lastRank}): ${names(last)}, ${last[0].percentDone}%.`);
 const timed=sites.filter(s=>s.averageLockHours!==null).sort((a,b)=>b.averageLockHours-a.averageLockHours);
 if(timed.length>1)lines.push(`Slowest to lock: ${timed[0].site}, ${timed[0].averageLockHours} hours after shift end on average. Fastest: ${timed.at(-1).site}, ${timed.at(-1).averageLockHours} hours.`);
 else if(timed.length)lines.push(`Locked shifts took ${timed[0].averageLockHours} hours on average after shift end.`);
 return lines;
}
export function shiftsInsight(rows){
 if(!rows.length)return '';
 const locked=rows.filter(r=>r.stage==='locked'),none=rows.filter(r=>r.stage==='none').length,timed=locked.filter(r=>r.lockHours!==null),late=timed.filter(r=>r.lockHours>TARGET_HOURS).length;
 return `${locked.length} of ${rows.length} shifts locked. ${none} ${none===1?'shift has':'shifts have'} no batch yet.`+(timed.length?` Locked shifts took ${average(timed.map(r=>r.lockHours))} hours on average after shift end; ${late} took more than ${TARGET_HOURS} hours.`:'');
}

const ACTIONS={created:['Batch','Batch created'],restored_to_batch_list:['Batch','Batch restored to the list'],batch_restored:['Batch','Deleted batch restored'],
 card_added:['VLB','Trip card saved',true],card_added_duplicate:['VLB','Duplicate trip card recorded'],card_updated:['VLB','Trip card changed'],card_deleted:['VLB','Trip card deleted'],vlb_locked:['VLB','VLB locked'],
 lmv_saved:['LMV','LMV log book saved',true],lmv_locked:['LMV','LMV locked'],
 dlb_saved:['DLB','DLB log book saved',true],dlb_locked:['DLB','DLB locked'],
 machine_saved:['ELB','Machine entry saved',true],machine_updated:['ELB','Machine entry changed'],elb_card_linked:['ELB','ELB card linked'],saved_and_locked:['ELB','Batch locked'],
 vlb_unlocked:['Rework','VLB unlocked'],reopen_requested:['Rework','Reopening requested'],reopen_approved:['Rework','Reopening approved'],reopen_rejected:['Rework','Reopening rejected'],reopen_request_withdrawn:['Rework','Reopening request withdrawn'],
 reopened:['Rework','Batch reopened'],approval_otp_sent:['Rework','Approval code sent'],approval_invalidated:['Rework','Approval cancelled'],saved_lock_policy_enabled:['Batch','Locked by the system']};

// Stage of a recorded batch action: VLB, LMV, DLB, ELB, Batch, Rework or Other. DLB actions of a batch dated before
// 1 December 2026 keep the earlier grouping (Other), as the report showed them.
export const actionStage=(action,batch)=>batch&&!dlbStageApplies(batch)&&['dlb_saved','dlb_locked'].includes(action)?'Other':ACTIONS[action]?.[0]||'Other';

// Steps 3 and 4 for one batch: its milestones, the time taken in each stage and every recorded action.
// shiftEnd: the moment the shift ended, when the caller already holds it (the reading a browser works a batch out from,
// below); otherwise it is read from the Shift Master here.
export function buildBatchDetail({batch,shifts=[],events=[],lmvBooks=[],dlbBooks=[],now=Date.now(),shiftEnd:heldEnd}){
 const code=bookShiftCode(batch.shift)||batch.shift,shiftEnd=heldEnd===undefined?shiftEndTime(shifts,batch.site,code,batch.date):heldEnd,m=milestones(batch,events),stage=batchStageKey(batch);
 const actor=action=>events.filter(e=>e.action===action).sort((a,b)=>ms(b.at)-ms(a.at))[0]?.actor||'';
 const c=stageClocks(m),dlbPoint=m.dlb&&m.lmvLocked!==null?[['DLB locked',m.dlbLocked,actor('dlb_locked'),m.dlbUnverified]]:[];
 const points=[['Shift ended',shiftEnd,''],['Batch created',m.created,batch.created_by||actor('created')],['VLB locked',m.vlbLocked,actor('vlb_locked')],['LMV locked',m.lmvLocked,actor('lmv_locked')],...dlbPoint,['Batch locked',m.closed,actor('saved_and_locked')]];
 let previous=null;
 const timeline=points.map(([label,at,by,unverified],index)=>{const row={id:'m'+index,label,at:at===null?null:new Date(at).toISOString(),by:at===null?'':by,sincePrevious:index&&at!==null?hoursBetween(previous,at):null,sinceShiftEnd:index&&at!==null?hoursBetween(shiftEnd,at):null,...(unverified?{unverified:true,remark:'DLB lock time not recorded: DLB and ELB times unverified'}:{})};if(at!==null)previous=at;return row;});
 const listed=[...events.map(e=>({at:ms(e.at),action:e.action,by:e.actor||'',item:e.item||''})),...lmvBooks.map(b=>({at:ms(b.at),action:'lmv_saved',by:b.by||'',item:b.book_no||''})),...(m.dlb?dlbBooks:[]).map(b=>({at:ms(b.at),action:'dlb_saved',by:b.by||'',item:b.book_no||''}))].filter(e=>e.at!==null).sort((a,b)=>a.at-b.at);
 const actions=listed.map((e,index)=>{
  const [,label,item]=ACTIONS[e.action]||['Other',String(e.action||'').replaceAll('_',' ')],group=actionStage(e.action,batch),gap=index?Math.round((e.at-listed[index-1].at)/60000):null,waiting=gap!==null&&gap>IDLE_LIMIT_MINUTES;
  return {id:'a'+index,sr:index+1,at:new Date(e.at).toISOString(),stage:group,action:label,item:e.item,by:e.by,gapMinutes:gap,workMinutes:gap===null?null:waiting?0:gap,waiting,counted:Boolean(item),remark:waiting?'Waiting: gap above the idle limit':''};
 });
 const stageRow=(name,from,to,list)=>{const clockHours=hoursBetween(from,to),work=list.reduce((n,a)=>n+(a.workMinutes||0),0),items=list.filter(a=>a.counted).length;
  return {id:'s-'+name,stage:name,clockHours,workMinutes:work,waitHours:clockHours===null?null:round1(Math.max(0,clockHours-work/60)),items,minutesPerItem:items?round1(work/items):null};};
 const stages=[stageRow('VLB',m.created,m.vlbLocked,actions.filter(a=>a.stage==='VLB')),stageRow('LMV',m.vlbLocked,m.lmvLocked,actions.filter(a=>a.stage==='LMV')),...(m.dlb?[stageRow('DLB',c.dlbFrom,c.dlbTo,actions.filter(a=>a.stage==='DLB'))]:[]),stageRow('ELB',c.elbFrom,m.closed,actions.filter(a=>a.stage==='ELB')),stageRow('Whole batch',m.created,m.closed,actions)];
 const count=name=>events.filter(e=>e.action===name).length;
 const rework=[['VLB unlocked after locking',count('vlb_unlocked')],['Batch reopened after locking',count('reopened')],['Trip cards changed after saving',count('card_updated')],['Trip cards deleted',count('card_deleted')],['Machine entries changed after saving',count('machine_updated')]].map(([label,value],index)=>({id:'r'+index,label,count:value}));
 const whole=stages.at(-1),slowest=stages.slice(0,-1).filter(s=>s.waitHours!==null).sort((a,b)=>b.waitHours-a.waitHours)[0],lockedAfter=hoursBetween(shiftEnd,m.closed);
 const insight=stage==='locked'
  ?`${lockedAfter===null?'Locked.':`Locked ${lockedAfter} hours after the shift ended.`} On the batch: ${whole.clockHours??'—'} hours by the clock, ${whole.workMinutes} minutes of actual work.${slowest&&slowest.waitHours>0?` Longest wait: ${slowest.stage} stage, ${slowest.waitHours} hours.`:''}`
  :`${STAGE_LABELS[stage]}. ${shiftEnd===null?'':`Pending for ${Math.round(Math.max(0,now-shiftEnd)/3600000)} hours since the shift ended. `}${whole.workMinutes} minutes of actual work so far.`;
 return {batch:{id:batch.id,name:batch.name,site:displaySiteName(batch.site),date:batch.date,shift:code,shiftLabel:SHIFT_LABELS[code]||code,stage,stageLabel:STAGE_LABELS[stage],enteredBy:batch.created_by||''},
  idleLimitMinutes:IDLE_LIMIT_MINUTES,insight,timeline,stages,rework,actions};
}

// Steps 3 and 4 in the browser (owner, 7 Dec 2026, asked whether the last step of dashboard Sr 1, a batch's timeline,
// should open the old way too: "Yes, do it"). The report's one download carries, for every batch of the dates, what the
// batch route reads for one batch: the batch itself (its times in milliseconds), the moment its shift ended, and its
// history, LMV log books and DLB log books in that route's order and within its limits, cut to what buildBatchDetail
// reads. The screen then works the batch pressed out itself (batchDetailHere), so a press never waits for the server.
// Not in it: the Item of a history line (the card or machine it was about). That sits inside each saved card's own
// record, and reading it for every card of the dates would make the report slow to open; it is read apart for the one
// batch opened and set on the lines (detailWithItems).
export const DETAIL_EVENT_LIMIT=5000,DETAIL_DLB_LIMIT=2000;
const wordList=()=>{const list=[],seen=new Map();return {list,of:value=>{const word=value??'';let at=seen.get(word);if(at===undefined){at=list.length;list.push(word);seen.set(word,at);}return at;}};};
const grouped=(rows,keyOf)=>{const map=new Map();for(const row of rows){const key=keyOf(row);if(!map.has(key))map.set(key,[]);map.get(key).push(row);}return map;};
// batches, events and dlbBooks as the report route reads them; lmvBooks: every LMV log book of the dates, before the
// caller's sites are applied, because the batch route takes a batch's books by its own site, date and shift.
export function batchDetailsReading({batches=[],events=[],lmvBooks=[],dlbBooks=[],shifts=[]}){
 const actions=wordList(),people=wordList(),history=grouped(events,e=>e.batch_id),drill=grouped(dlbBooks,b=>b.batch_id),lmvOn=grouped(lmvBooks,b=>b.date),held={};
 const books=list=>{const flat=[];for(const b of list)flat.push(b.book_no||'',b.by||'',ms(b.at));return flat;};
 for(const batch of batches){
  const site=canonicalSiteName(batch.site),code=bookShiftCode(batch.shift)||batch.shift,flat=[];
  for(const e of (history.get(batch.id)||[]).slice(0,DETAIL_EVENT_LIMIT))flat.push(actions.of(e.action),people.of(e.actor),ms(e.at));
  held[batch.id]={name:batch.name,site:batch.site,date:batch.date,shift:batch.shift,stage:batch.stage,by:batch.created_by||'',
   times:[batch.created_at,batch.vlb_locked_at,batch.lmv_locked_at,batch.dlb_locked_at,batch.closed_at].map(ms),end:shiftEndTime(shifts,batch.site,code,batch.date),
   events:flat,lmv:books((lmvOn.get(batch.date)||[]).filter(b=>canonicalSiteName(b.site)===site&&b.shift===batch.shift)),dlb:books((drill.get(batch.id)||[]).slice(0,DETAIL_DLB_LIMIT))};
 }
 return {actions:actions.list,people:people.list,batches:held};
}
const threes=(flat,make)=>{const out=[];for(let at=0;at+2<(flat?.length||0);at+=3)out.push(make(flat[at],flat[at+1],flat[at+2]));return out;};
// One batch worked out from that reading: the answer the batch route gives for it, without the items. now: the time the
// reading was taken (the report's "as on"), so Step 3 says what Steps 1 and 2 beside it say; a save made after the report
// opened shows when the report is read again. Null for a batch the reading does not hold, or with no reading.
export function batchDetailHere(details,batchId,now){
 const held=details?.batches?.[batchId];if(!held?.times)return null;
 const [created_at,vlb_locked_at,lmv_locked_at,dlb_locked_at,closed_at]=held.times,book=(book_no,by,at)=>({book_no,by,at});
 return buildBatchDetail({batch:{id:batchId,name:held.name,site:held.site,date:held.date,shift:held.shift,stage:held.stage,created_at,vlb_locked_at,lmv_locked_at,dlb_locked_at,closed_at,created_by:held.by},
  shiftEnd:held.end,now,events:threes(held.events,(action,person,at)=>({action:details.actions[action],actor:details.people[person],at})),lmvBooks:threes(held.lmv,book),dlbBooks:threes(held.dlb,book)});
}
// The Item column of the action list, from the batch route's answer for the batch opened: the k-th line here of a time,
// stage, action and person takes the k-th item the route gives for the same four. History lines are only ever added, so
// a save made after the report opened moves none of them. A line that has its item (an LMV or DLB log book: its number
// came with the reading) keeps it, and so does a line the route does not give.
export function detailWithItems(detail,served){
 if(!detail||!Array.isArray(served?.actions))return detail;
 const keyOf=a=>[a.at,a.stage,a.action,a.by].join('|'),given=grouped(served.actions,keyOf),taken=new Map();
 return {...detail,actions:detail.actions.map(a=>{const key=keyOf(a),list=given.get(key),at=taken.get(key)||0;taken.set(key,at+1);return a.item||!list||at>=list.length||!list[at].item?a:{...a,item:list[at].item};})};
}
export {OPERATIONAL_START};

// A reading that does not continue from the previous card: the difference and its reason.
// Owner, 7 Dec 2026, "MIS Discussion Points & Solutions", Sl. No. 12 (Dudhichua West): a tipper breaks down at closing
// HMR 100, the engine is kept running in the garage, or it is driven 2 km to the workshop, and the next shift's card
// opens at 102. "Whenever there is a mismatch ... take the difference ... That difference should be put in a separate
// column, and beside it there should be 5 to 10 types of reasons, which my team will give to you ... the user will
// select one and be allowed to move ahead."
// His answers the same day:
// - which gaps: "Forward and backward" (an opening above or below the previous closing);
// - a limit: "Limit, OTP above it": a reason passes up to 10 hours on an hour meter and 50 km on KMR;
// - the reasons: "Start list, editable": the list below until his team sends theirs; an MIS administrator edits it;
// - the books: "All four books" (VLB, LMV, ELB, DLB).
// The difference is the card's opening less the previous card's closing: +2 after the garage, negative when the
// card opens below it. The previous card and the readings compared are those of shared/previous-readings.mjs; VLB
// keeps its own save check (server/rules/vlb-meter-continuity.mjs), which this rule now lets a reason pass.
import {READING_METERS} from './previous-readings.mjs';

export const GAP_LIMIT=Object.freeze({hours:10,km:50});
// User, 8 Dec 2026 ("1 December 3rd batch closing will HMR and KMR open with 2 December opening"; asked, the answers
// were "Start from 2 Dec opening" and "All four books"): the chain of readings starts at the closing of 1 December,
// Shift 3. The first card checked against its previous card is one dated 2 December 2026; a card dated 1 December or
// earlier (Shift 1, 2 or 3) is not checked against any other card. This replaces the two earlier starts: VLB from
// 1 Dec 2026 (against the 30 November closing) and LMV, ELB and DLB from 8 Dec 2026.
export const METER_CONTINUITY_FROM='2026-12-02';
export const meterContinuityApplies=date=>{const value=String(date??'').trim().slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(value)&&value>=METER_CONTINUITY_FROM;};
// LMV, ELB and DLB: the same day (kept under its own name for the callers that send it to the screen).
export const GAP_BOOKS_FROM=METER_CONTINUITY_FROM;
export const OTHER_REASON='Other';
export const DEFAULT_GAP_REASONS=Object.freeze(['Engine run during repair in workshop','Driven to workshop / garage','Trial run after repair','Shifted inside the site (not on a trip)','Fuelling / washing / servicing run','Meter replaced or reset','Previous card reading wrong (to be corrected)']);
export const GAP_REASON_MAX=15;
export const GAP_REMARK_MIN=5;

const number=value=>value===null||value===undefined||String(value).trim()===''||!Number.isFinite(Number(value))?null:Number(value);
const units=value=>Math.round(value*1000);
const text=(value,max=200)=>String(value??'').replace(/\s+/g,' ').trim().slice(0,max);
export const gapUnit=meter=>meter==='Kmr'?'km':'hours';
// A KMR may differ by up to 2 km without a word (owner, 1 Dec 2026, R2); an hour meter must be the same reading.
export const gapTolerance=meter=>meter==='Kmr'?2:0;
export const gapLimit=meter=>meter==='Kmr'?GAP_LIMIT.km:GAP_LIMIT.hours;
export const shownGap=value=>(value>0?'+':'')+String(Number(Number(value).toFixed(3)));

// previous: {openingField:{value,bookNo,date,shift}} of previousReadings(). One line per meter whose opening does not
// continue from the previous closing.
export function openingGaps(kind,data={},previous={}){
 const gaps=[];
 for(const [meter,label,opening] of READING_METERS[kind]||[]){
  const own=number(data[opening]),before=number(previous?.[opening]?.value);
  if(own===null||before===null)continue;
  const difference=(units(own)-units(before))/1000;
  if(Math.abs(units(difference))<=units(gapTolerance(meter)))continue;
  gaps.push({meter,label,field:opening,opening:own,previousClosing:before,previousBook:text(previous[opening].bookNo,80),difference,unit:gapUnit(meter),overLimit:Math.abs(units(difference))>units(gapLimit(meter))});
 }
 return gaps;
}

// What the screen sends: {Hmr:{reason,remark}}. Anything else is dropped.
export function cleanGapReasons(input){
 const out={};
 if(!input||typeof input!=='object'||Array.isArray(input))return out;
 for(const [meter,value] of Object.entries(input)){
  if(!/^[A-Za-z]{2,20}$/.test(meter)||!value||typeof value!=='object')continue;
  const reason=text(value.reason,80),remark=text(value.remark,300);
  if(reason)out[meter]={reason,remark};
 }
 return out;
}
// The reasons a saved card already holds, so saving it again keeps them.
export const savedGapReasons=gaps=>Object.fromEntries((Array.isArray(gaps)?gaps:[]).filter(gap=>gap?.meter&&gap.reason).map(gap=>[gap.meter,{reason:text(gap.reason,80),remark:text(gap.remark,300)}]));

export const reasonChoices=list=>[...cleanReasonList(list).reasons,OTHER_REASON];
// Why a gap's reason is not accepted, or ''.
export function gapReasonIssue(gap,entry,list){
 const name=`${gap.label} difference of ${shownGap(gap.difference)} ${gap.unit} from the previous card${gap.previousBook?' ('+gap.previousBook+')':''}`;
 if(!entry?.reason)return `Choose the reason for the ${name}.`;
 if(!reasonChoices(list).includes(entry.reason))return `The reason chosen for the ${name} is not on the list. Choose it again.`;
 if(entry.reason===OTHER_REASON&&text(entry.remark).length<GAP_REMARK_MIN)return `Write what happened for the ${name} (reason "Other" needs a remark of at least ${GAP_REMARK_MIN} letters).`;
 return '';
}
// What is kept on the card (data.meterGaps): the separate column of the difference, with its reason.
export const gapRecord=(gap,entry)=>({meter:gap.meter,label:gap.label,previousClosing:gap.previousClosing,previousBook:gap.previousBook,opening:gap.opening,difference:gap.difference,unit:gap.unit,overLimit:gap.overLimit,reason:entry?.reason||'',remark:entry?.remark||''});

// The list an MIS administrator saves: 1 to 15 different reasons of 3 to 60 letters. "Other" is always offered and
// is never part of the list.
export function cleanReasonList(list){
 const seen=new Set(),reasons=[];
 for(const item of Array.isArray(list)?list:[]){
  const reason=text(item,60),key=reason.toLowerCase();
  if(reason.length<3||key===OTHER_REASON.toLowerCase()||seen.has(key))continue;
  seen.add(key);reasons.push(reason);
 }
 if(!reasons.length)return {reasons:[...DEFAULT_GAP_REASONS],issue:Array.isArray(list)&&list.length?'Enter at least one reason of 3 letters or more.':''};
 if(reasons.length>GAP_REASON_MAX)return {reasons:reasons.slice(0,GAP_REASON_MAX),issue:`At most ${GAP_REASON_MAX} reasons.`};
 return {reasons,issue:''};
}

// One line for a report or a saved card: "HMR +2 hours · Engine run during repair in workshop".
export const gapLine=gap=>`${gap.label} ${shownGap(gap.difference)} ${gap.unit}${gap.reason?' · '+gap.reason:''}${gap.remark?' ('+gap.remark+')':''}`;
export const gapSummary=gaps=>(Array.isArray(gaps)?gaps:[]).map(gapLine).join('; ');

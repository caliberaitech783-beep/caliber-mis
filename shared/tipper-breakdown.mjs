// A tipper's own breakdown in Pulse is not a trip gap (29 Dec 2026, V-807 of Dudhichua East OB, 28-12-26 Shift B: the
// card showed a 165-minute gap between unloading trip 4 and loading trip 5, 73 minutes of it a breakdown Pulse already
// held). A vehicle under maintenance cannot make trips, so those minutes are taken out wherever a tipper's trip, gap or
// wait is judged: Trip Timing & Gap, the Telegram shift summaries, Performers, the loading charts and Shift Loss.
// `pulseBreakdowns` is the list the reports already read (server/rules/report-pulse-breakdowns.mjs: site, door,
// equipment, reg, chassis, start, end as ISO times, ref, reason). The vehicle is matched as a loading machine is
// (shared/loading-machine-report.mjs): by chassis when both sides have one, else by a key that names one machine only.
import {pulseMachineKey,pulseMachineKeys} from './pulse-machine-key.mjs';
import {canonicalSiteName} from './site-location.mjs';
import {cardOnShiftClock,shiftWindowOf,shiftPosition,SLACK_BEFORE} from './shift-clock.mjs';

const text=v=>String(v??'').trim();
const NONE=[];
// (vehicle) => its breakdowns as [{from,to,ref,reason}] in epoch milliseconds, merged where they overlap, oldest first.
// null when there is no list to read (Pulse not read): the callers then judge as before.
export function tipperBreakdowns(pulseBreakdowns,{assets=[],now=Date.now()}={}){
 if(!Array.isArray(pulseBreakdowns)||!pulseBreakdowns.length)return null;
 const bySite=new Map();
 for(const b of pulseBreakdowns){
  const from=Date.parse(b?.start),to=b?.end?Date.parse(b.end):now;if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from)continue;
  const site=canonicalSiteName(b.site);if(!bySite.has(site))bySite.set(site,[]);
  bySite.get(site).push({from,to,ref:text(b.ref),reason:text(b.reason),keys:pulseMachineKeys([b.door,b.equipment,b.reg]),chassisKey:pulseMachineKey(b.chassis)});
 }
 if(!bySite.size)return null;
 const byId=new Map(assets.map(a=>[String(a.id),a])),held=new Map();
 return ({site='',assetId='',door=''}={})=>{
  const siteKey=canonicalSiteName(site),mine=bySite.get(siteKey);if(!mine)return NONE;
  const key=siteKey+'\n'+text(assetId)+'\n'+text(door);if(held.has(key))return held.get(key);
  const asset=text(assetId)?byId.get(text(assetId)):null;
  const aliases=new Set(pulseMachineKeys([asset?.door,/\d/.test(text(asset?.name))?asset.name:'',door])),chassis=pulseMachineKey(asset?.chassis);
  const spans=[];
  for(const b of mine.filter(b=>chassis&&b.chassisKey?chassis===b.chassisKey:b.keys.some(k=>aliases.has(k))).sort((x,y)=>x.from-y.from)){
   const prev=spans.at(-1);
   if(prev&&b.from<=prev.to){prev.to=Math.max(prev.to,b.to);if(b.ref&&!prev.ref.split(', ').includes(b.ref))prev.ref=[prev.ref,b.ref].filter(Boolean).join(', ');}
   else spans.push({from:b.from,to:b.to,ref:b.ref,reason:b.reason});
  }
  const out=spans.length?spans:NONE;held.set(key,out);return out;
 };
}
// The parts of [from, to] (epoch ms) inside the breakdowns, and their minutes.
export function breakdownInside(spans,from,to){
 const parts=[];let ms=0;
 if(Number.isFinite(from)&&Number.isFinite(to)&&to>from)for(const s of spans||NONE){const a=Math.max(from,s.from),b=Math.min(to,s.to);if(b>a){parts.push({from:a,to:b,ref:s.ref,reason:s.reason});ms+=b-a;}}
 return {parts,minutes:Math.round(ms/6000)/10};
}
// "16:01" in India time.
export const indiaClock=ms=>{const m=Math.floor((ms+19800000)/60000)%1440;return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');};
// The epoch time of a clock time `minutes` after the midnight (India) that starts `date`.
export const indiaTime=(date,minutes)=>{const day=Date.parse(String(date||'').slice(0,10)+'T00:00:00+05:30');return Number.isFinite(day)&&Number.isFinite(minutes)?day+minutes*60000:null;};

// On the trip card itself: the minutes of the gap before row `index` (the row above's unloading to this loading) that the
// vehicle was in breakdown in Pulse. `breakdowns` are the card's own Pulse breakdowns as its hours summary holds them
// ({start, end} as ISO times; no end: still open). 0 when the card has no shift clock, a time is missing or none touches the gap.
// The gap on the card stays the clock difference; this figure is shown beside it.
export function gapBreakdownMinutes(card,index,breakdowns,now=Date.now()){
 if(!(index>0)||!Array.isArray(breakdowns)||!breakdowns.length||!card||card.timeMode==='without')return 0;
 const window=shiftWindowOf(card);if(!window)return 0;
 const rows=cardOnShiftClock(card).trips||[],from=shiftPosition(rows[index-1]?.unloadingTime,window),to=shiftPosition(rows[index]?.loadingTime,window);
 if(from===null||to===null||to<=from)return 0;
 const base=window.start-SLACK_BEFORE,a=indiaTime(card.bookDate,base+from),b=indiaTime(card.bookDate,base+to);if(a===null||b===null)return 0;
 const spans=[];
 for(const p of breakdowns.map(x=>({from:Date.parse(x?.start),to:x?.end?Date.parse(x.end):now})).filter(p=>Number.isFinite(p.from)&&Number.isFinite(p.to)&&p.to>p.from).sort((x,y)=>x.from-y.from)){
  const prev=spans.at(-1);if(prev&&p.from<=prev.to)prev.to=Math.max(prev.to,p.to);else spans.push(p);
 }
 return breakdownInside(spans,a,b).minutes;
}

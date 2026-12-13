// Speed report on the MIS dashboard, Sr 1 (owner, 12 Dec 2026): the five site actions hour by hour, read in blocks of
// two hours, each shown green, orange or red. Shared by the server (what it keeps) and the screen (how it colours).
//
// The colour is the speed rule itself (11 Dec 2026: 95 of every 100 calls must finish inside the limit), counted
// exactly from every call, not estimated:
//   red    = fewer than 95 of 100 finished inside the limit: the rule was broken;
//   orange = the rule was kept, but fewer than 95 of 100 finished inside 80% of the limit: close to breaking;
//   green  = 95 of 100 or more finished inside 80% of the limit.
// Fewer than MIN_CALLS calls are shown with their figures but not judged.
export const SPEED_ACTIONS=Object.freeze([
 {key:'scan-open',name:'Open scan batch',route:'GET /api/scan-batches/:id',limitMs:3000},
 {key:'scan-list',name:'Scan batch list',route:'GET /api/scan-batches',limitMs:2000},
 {key:'vlb-open',name:'Open VLB batch',route:'GET /api/vlb-batches/:id',limitMs:3000},
 {key:'auto-save',name:'Card auto-save',route:'POST /api/scan-cards/:id/auto-save',limitMs:3000},
 {key:'close',name:'Close batch',route:'POST /api/vlb-batches/:id/close',limitMs:10000},
]);
export const RULE_SHARE=0.95,NEAR_SHARE=0.8,MIN_CALLS=5;
export const BLOCK_HOURS=2;
const IST_MS=330*60000;

// The India date and hour of a moment: "2026-12-12", 11.
export function istHour(at){
 const d=new Date(at+IST_MS);
 return {date:d.toISOString().slice(0,10),hour:d.getUTCHours()};
}

export const emptyFigures=()=>({count:0,totalMs:0,maxMs:0,within:0,fast:0});
export function addCall(figures,durationMs,limitMs){
 figures.count++;figures.totalMs+=durationMs;figures.maxMs=Math.max(figures.maxMs,durationMs);
 if(durationMs<=limitMs)figures.within++;
 if(durationMs<=limitMs*NEAR_SHARE)figures.fast++;
 return figures;
}
export function mergeFigures(a,b){
 const out=emptyFigures();
 for(const f of [a,b])if(f){out.count+=f.count||0;out.totalMs+=f.totalMs||0;out.maxMs=Math.max(out.maxMs,f.maxMs||0);out.within+=f.within||0;out.fast+=f.fast||0;}
 return out;
}

// 'green' | 'orange' | 'red' | 'few' (too few calls to judge) | 'none' (no call).
export function speedColour(figures){
 const count=figures?.count||0;
 if(!count)return 'none';
 if(count<MIN_CALLS)return 'few';
 if(figures.within<count*RULE_SHARE)return 'red';
 if(figures.fast<count*RULE_SHARE)return 'orange';
 return 'green';
}
const RANK={none:0,few:1,green:2,orange:3,red:4};
export const worstColour=colours=>colours.reduce((worst,c)=>RANK[c]>RANK[worst]?c:worst,'none');

// One block of hours (e.g. 10–12) from a day's hourly figures: one line per action and the block's colour.
export function blockRows(hours,startHour,span=BLOCK_HOURS){
 const rows=SPEED_ACTIONS.map(action=>{
  let f=emptyFigures();
  for(let h=startHour;h<startHour+span;h++)f=mergeFigures(f,hours?.[h]?.[action.key]);
  return {...action,...f,averageMs:f.count?Math.round(f.totalMs/f.count):0,colour:speedColour(f)};
 });
 return {rows,colour:worstColour(rows.map(r=>r.colour)),calls:rows.reduce((n,r)=>n+r.count,0)};
}
// Hours are shown in AM / PM for everybody (owner, 13 Dec 2026: "17 will be called as 5 PM"). 0 is 12 AM, 12 is 12 PM.
export const hourLabel=h=>{const n=((Number(h)%24)+24)%24;return `${n%12||12} ${n<12?'AM':'PM'}`;};
export const blockLabel=start=>`${hourLabel(start)}–${hourLabel(start+BLOCK_HOURS)}`;

// Hour by hour, against the hour before (owner, 12 Dec 2026: "10 seconds, next hour 8: improvement, green; then 6,
// green again; then 9, above 8: red"). Each hour with calls is compared, by its average shown to 0.1 s, with the
// latest earlier hour of the same day that had calls (an empty hour in between is skipped):
//   'better' = faster than that hour (green), 'worse' = slower (red), 'same' = equal to 0.1 s (grey),
//   'first'  = the first hour of the day with calls: nothing to compare with (grey), 'none' = no calls.
// The speed rule colour (speedColour) still judges each hour against its limit; it is shown in the cell's title.
export function hourTrend(hours,actionKey){
 let previous=null;
 return Array.from({length:24},(_,hour)=>{
  const f=hours?.[hour]?.[actionKey];
  if(!f?.count)return {hour,trend:'none'};
  const averageMs=Math.round(f.totalMs/f.count),tenths=Math.round(averageMs/100);
  const out={hour,averageMs,count:f.count,trend:'first'};
  if(previous){
   out.previousHour=previous.hour;out.previousMs=previous.averageMs;out.changeMs=averageMs-previous.averageMs;
   out.trend=tenths<previous.tenths?'better':tenths>previous.tenths?'worse':'same';
  }
  previous={hour,averageMs,tenths};
  return out;
 });
}

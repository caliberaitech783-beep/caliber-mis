// Hourly Trip Timing (owner's brief "Sr 2 — Trip Timing & Gap, Hourly view", 2 Dec 2026). The Loading → Unloading trips of
// the shifts picked in Step 2, counted hour by hour from the start of each shift: Hour 1 is the first 60 minutes after the
// card's Shift Master start, so a 05:00 Shift A and a 21:00 Shift C are compared at the same Hour 2 (06:00–07:00 and
// 22:00–23:00), each with its own clock range. Pure rules only; the screen is src/trip-timing-hourly.jsx.
//
// A trip row is placed by its loading time, once: the start of an hour belongs to it and its end to the next hour (a load
// at 06:00 on a 05:00 shift is Hour 2). The band of a trip is the report's own (shared/trip-timing-report.mjs): an 18-minute
// trip loaded at 06:55 and unloaded at 07:13 is a 15–20 min trip of Hour 2. Rows that cannot be placed stay in view:
//   Outside scheduled hours: the loading time is read within the shift's slack (up to 60 minutes before the start or 120
//   after the end, shared/shift-clock.mjs), so it is a real early or late load, not an hour of the shift.
//   Hour unverified: the card has no shift start (a Day or Night card with no saved start), the loading time is not
//   written (or was only the 22-minute estimate), or it fits the shift neither way.
// A night shift stays under its duty date; an hour that starts after 12 at night says "next day". Every hour, with these
// two groups, adds up to the shift's own totals in Step 2.
import {shiftPosition,SLACK_BEFORE,SLACK_AFTER} from './shift-clock.mjs';
import {groupKey,tripCounts,DELAY_LIMIT} from './trip-timing-report.mjs';

export const MODE='load-unload';
export const OUTSIDE='outside';
export const UNVERIFIED='unverified';
export const PLACE_LABELS={[OUTSIDE]:'Outside scheduled hours',[UNVERIFIED]:'Hour unverified'};
const DAY=1440;
const pad=n=>String(n).padStart(2,'0');
const clockAt=minutes=>{const m=((Math.round(minutes)%DAY)+DAY)%DAY;return pad(Math.floor(m/60))+':'+pad(m%60);};
export const hourKey=hour=>'h'+hour;
export const hourOfKey=key=>{const m=String(key||'').match(/^h(\d+)$/);return m?Number(m[1]):null;};
export const placeLabel=key=>PLACE_LABELS[key]||(hourOfKey(key)?'Hour '+hourOfKey(key):'All hours');

// Where one trip row falls: {place, hour?, minute?, why?}. `minute` is minutes from the shift start (negative before it).
export function placeOfEntry(e){
 if(e.shiftStart===null||e.shiftStart===undefined||!(e.shiftHours>0))return {place:UNVERIFIED,why:'The card has no shift start'};
 const pos=shiftPosition(e.loadingTime,{start:e.shiftStart,hours:e.shiftHours});
 if(pos===null)return {place:UNVERIFIED,why:'Loading time not written'};
 const minute=pos-SLACK_BEFORE,length=e.shiftHours*60;
 if(minute<0)return {place:OUTSIDE,minute,why:'Loaded before the shift started'};
 if(minute>=length)return minute<=length+SLACK_AFTER?{place:OUTSIDE,minute,why:'Loaded after the shift ended'}:{place:UNVERIFIED,why:'Loading time fits the shift neither way'};
 const hour=Math.floor(minute/60)+1;
 return {place:hourKey(hour),hour,minute};
}

// The clock range of one hour of a shift window ({start, hours}); a shorter final hour ends at the shift's own end.
// Null for an hour beyond the shift.
export function hourClock(window,hour){
 if(!window||!(hour>=1)||hour>Math.ceil(window.hours))return null;
 const from=window.start+(hour-1)*60,to=Math.min(window.start+hour*60,window.start+window.hours*60);
 return {from,to,label:clockAt(from)+'–'+clockAt(to)+(from>=DAY?' (next day)':'')};
}
const windowLabel=w=>clockAt(w.start)+'–'+clockAt(w.start+w.hours*60);

// The shifts picked in Step 2 (`slotKeys`, the report's date-and-shift keys) with their trip rows, each row placed.
// A shift's window is the one its cards carry; cards of one shift with two starts (All sites, or a site that changed
// its Shift Master) keep each start, and each row is placed on its own card's clock.
export function hourlyModel(entries,slotKeys){
 const wanted=new Set(slotKeys),bySlot=new Map(slotKeys.map(key=>[key,[]]));
 for(const e of entries){const key=groupKey('shift',e);if(wanted.has(key))bySlot.get(key).push({...e,hourPlace:placeOfEntry(e)});}
 const slots=slotKeys.map(key=>{
  const list=bySlot.get(key),[date,shift]=JSON.parse(key),seen=new Map();
  for(const e of list)if(e.shiftStart!==null&&e.shiftStart!==undefined&&e.shiftHours>0){const id=e.shiftStart+'|'+e.shiftHours;seen.set(id,{start:e.shiftStart,hours:e.shiftHours,n:(seen.get(id)?.n||0)+1});}
  const windows=[...seen.values()].sort((a,b)=>b.n-a.n||a.start-b.start).map(({start,hours})=>({start,hours,label:windowLabel({start,hours})}));
  return {key,date,shift:shift||'Not recorded',windows,hours:windows.length?Math.max(...windows.map(w=>Math.ceil(w.hours))):0,entries:list};
 }).sort((a,b)=>String(a.date).localeCompare(String(b.date))||a.shift.localeCompare(b.shift,undefined,{numeric:true}));
 const hours=slots.length?Math.max(0,...slots.map(s=>s.hours)):0;
 return {slots,hours,entries:slots.flatMap(s=>s.entries)};
}

// The rows of the model in one place ('' = every hour and group) and one shift ('' = every shift picked).
export function entriesAt(model,place='',slotKey=''){
 return model.entries.filter(e=>(!place||e.hourPlace.place===place)&&(!slotKey||groupKey('shift',e)===slotKey));
}
// The hour buttons: All hours, Hour 1 to the longest shift's last hour, then the two groups when they hold any row.
// `count` is the timed trips there, `rows` every trip row there (timed and not judged).
export function placeButtons(model,slotKey=''){
 const list=entriesAt(model,'',slotKey),of=place=>list.filter(e=>!place||e.hourPlace.place===place);
 const button=key=>{const at=of(key),c=tripCounts(at,MODE);return {key,label:placeLabel(key),count:c.timed,rows:at.length};};
 const hours=Array.from({length:model.hours},(_,i)=>button(hourKey(i+1)));
 const groups=[OUTSIDE,UNVERIFIED].map(button).filter(b=>b.rows>0);
 return [button(''),...hours,...groups];
}
// The shift chips under the hour buttons: All selected shifts, then each shift, counted in the hour chosen.
export function slotButtons(model,place=''){
 const at=slotKey=>tripCounts(entriesAt(model,place,slotKey),MODE).timed;
 return [{key:'',label:'All selected shifts',count:at('')},...model.slots.map(s=>({key:s.key,label:slotName(s),count:at(s.key)}))];
}
const dmy=d=>/^\d{4}-\d{2}-\d{2}/.test(String(d))?d.slice(8,10)+'-'+d.slice(5,7)+'-'+d.slice(2,4):String(d||'');
export const slotName=s=>dmy(s.date)+' · '+s.shift;

// One line per shift picked for the hour chosen, with its own clock range and the counts there, then the line for all of
// them. A shift shorter than the hour chosen shows a dash (`beyond`).
export function slotRows(model,place='',slotKey=''){
 const hour=hourOfKey(place);
 const rows=model.slots.filter(s=>!slotKey||s.key===slotKey).map(s=>{
  const list=s.entries.filter(e=>!place||e.hourPlace.place===place);
  const clocks=hour?s.windows.map(w=>hourClock(w,hour)).filter(Boolean).map(c=>c.label):[];
  const beyond=Boolean(hour)&&s.hours>0&&hour>s.hours;
  const clock=!hour?(place?PLACE_LABELS[place]:s.windows.map(w=>w.label).join(', ')||'Shift start not known'):beyond?'—':[...new Set(clocks)].join(', ')||'Shift start not known';
  return {id:'slot:'+s.key,key:s.key,date:s.date,shift:s.shift,label:slotName(s),clock,beyond,...tripCounts(list,MODE)};
 });
 const all=model.entries.filter(e=>(!place||e.hourPlace.place===place)&&(!slotKey||groupKey('shift',e)===slotKey));
 return {rows,total:{id:'slot:total',key:null,total:true,date:'',shift:'',label:'ALL SELECTED SHIFTS',clock:'',beyond:false,...tripCounts(all,MODE)}};
}

// Band filters of the detail (owner's brief): each band alone, 15–30 min as one (over 15 through 30: 15–20 and 20–30
// together) and the rows not judged. '' is every timed trip.
export const BAND_FILTERS=[
 {key:'',label:'All timed trips'},
 {key:'ok',label:'Within '+DELAY_LIMIT+' min'},
 {key:'b1',label:DELAY_LIMIT+'–20 min'},
 {key:'b2',label:'20–30 min'},
 {key:'b3',label:'30+ min'},
 {key:'b12',label:DELAY_LIMIT+'–30 min'},
 {key:'notJudged',label:'Not judged'}
];
export const bandFilterLabel=key=>BAND_FILTERS.find(b=>b.key===key)?.label||'All timed trips';
export function matchesBand(e,key=''){
 const band=e[MODE].band;
 if(key==='notJudged')return !band;
 if(!band)return false;
 if(!key)return true;
 if(key==='b12')return band==='b1'||band==='b2';
 return band===key;
}

// Vehicles or loading machines of the rows, one line each, with every band. A vehicle is the one saved on the card (else
// its door at the site); a row with neither is kept as "Vehicle not identified". A loading machine is the name written
// on the trip row; a row without one is "Not recorded". Each tab adds up to the same timed trips.
const EQUIPMENT={
 vehicle:{key:e=>e.vehicleKey||'unidentified',label:e=>e.vehicleKey?(e.door==='Not recorded'?'Door not recorded':e.door):'Vehicle not identified'},
 machine:{key:e=>e.machine||'Not recorded',label:e=>e.machine||'Not recorded'}
};
export function equipmentRows(entries,by){
 const pick=EQUIPMENT[by],groups=new Map();
 for(const e of entries){const key=(by==='vehicle'?e.site+'|':'')+pick.key(e);if(!groups.has(key))groups.set(key,{label:pick.label(e),site:e.site,list:[]});groups.get(key).list.push(e);}
 const line=(id,label,site,list,extra={})=>{const c=tripCounts(list,MODE);return {id,key:id,label,site,...c,b12:c.b1+c.b2,...extra};};
 const rows=[...groups.entries()].map(([key,g])=>line(by+':'+key,g.label,g.site,g.list))
  .sort((a,b)=>b.b3-a.b3||b.b2-a.b2||b.b1-a.b1||b.timed-a.timed||a.label.localeCompare(b.label,undefined,{numeric:true}));
 return {rows,total:line(by+':total','TOTAL','',entries,{total:true})};
}
export const equipmentKey=(by,e)=>by+':'+(by==='vehicle'?e.site+'|':'')+EQUIPMENT[by].key(e);

// The trip rows behind a count, in the order of the shift: date, shift, then loading time from the shift start.
export function hourlyTrips(entries,band=''){
 const at=e=>e.hourPlace?.minute??Infinity;
 return entries.filter(e=>matchesBand(e,band)).sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.shift).localeCompare(String(b.shift),undefined,{numeric:true})||at(a)-at(b)||String(a.book).localeCompare(String(b.book))||a.id.localeCompare(b.id,undefined,{numeric:true}));
}
// The hour a row is shown under, in a list.
export const hourText=e=>e.hourPlace?.hour?'Hour '+e.hourPlace.hour:PLACE_LABELS[e.hourPlace?.place]||'—';

// The open steps of Loading (Chart) and its BD tabs, worked out from the machine shifts (3 Dec 2026). The screen and the
// server use the same functions, so a step served ready from the 4 a.m. pieces is exactly what the screen would work out.
// Every value returned is plain data (JSON carries it unchanged).
import {BANDS,summarise,loadingLines,shiftsNotWorked,groupKey} from './loading-machine-report.mjs';
import {bdLines,summariseBd,machineShiftLines,MISMATCH_KINDS} from './bd-hours-report.mjs';
import {tripEntries} from './trip-timing-report.mjs';

export const EVERY='*';
const isBand=key=>BANDS.some(b=>b.key===key);
// A machine shift has a strip to draw when it loaded, or was in breakdown on a known shift clock.
export const canDraw=e=>e.lines.length>0||e.bdPeriods.length>0&&e.axis.known;
// Newest shift on top, then Shift A/B/C, then the door number.
export const stripOrder=(a,b)=>String(b.date).localeCompare(String(a.date))||a.shift.localeCompare(b.shift,undefined,{numeric:true})||a.door.localeCompare(b.door,undefined,{numeric:true});
// The loading machine chosen in the filters: by its name on the card or its door number.
export const loadingMatcher=loading=>e=>e.names.includes(loading)||e.door===loading;
const requestRows=e=>list=>(list||[]).map((r,i)=>({...r,id:e.id+'|bd|'+i,site:e.site,date:e.date,shift:e.shift,door:e.door,machineName:e.machineName}));

// "Machine working and idle time": site → date and shift → category → machine → strip, with the colour chip `only`.
export function loadingView(entries,{site='',slot=null,category=null,item=null,strip='',only='',chartAll=false,bdShift='',card='',loading=''}={},records=[]){
 const visible=loading?entries.filter(loadingMatcher(loading)):entries;
 const cardRows=card?tripEntries(records).filter(e=>e.recordId===card):[];
 const band=isBand(only)?only:'';
 // The green chip belongs to the time-line of Step 4 only, so the steps above it read the colour chosen without it.
 const upper=only==='ok'?'':only;
 const sites=summarise(visible,'site');
 const siteEntries=!site?[]:site===EVERY?visible:visible.filter(e=>e.site===site);
 const shifts=summarise(siteEntries,'shift'),shiftsListed=upper?shifts.rows.filter(r=>r[upper]>0):shifts.rows;
 const slotEntries=!site?[]:!slot?siteEntries:siteEntries.filter(e=>groupKey('shift',e)===slot.key),allShifts=!slot;
 const categories=summarise(slotEntries,'category'),categoriesListed=upper?categories.rows.filter(r=>r[upper]>0):categories.rows;
 const categoryEntries=!category?[]:category.key===EVERY?slotEntries:slotEntries.filter(e=>groupKey('category',e)===category.key);
 const machines=summarise(categoryEntries,'machine'),machinesListed=upper?machines.rows.filter(r=>r[upper]>0):machines.rows;
 const itemEntries=!item?[]:item.key===EVERY?categoryEntries:categoryEntries.filter(e=>groupKey('machine',e)===item.key);
 // The chart of every machine follows the lines of Step 4 and keeps each line's Sr. No.; only one shift is drawn at a time.
 const chartItems=chartAll&&slot&&category?machinesListed.map((row,i)=>({row,sr:i+1,entries:categoryEntries.filter(e=>groupKey('machine',e)===row.key&&canDraw(e))})).filter(c=>c.entries.length):[];
 const drawable=itemEntries.filter(canDraw).sort(stripOrder),stacked=drawable.length>1;
 const focus=strip?itemEntries.find(e=>e.id===strip)||null:null;
 const shownEntries=focus?[focus]:itemEntries;
 const level=!site?1:!category?2:!item?3:4;
 const pick=band||(only==='ok'?'ok':''),ran=shownEntries.some(e=>e.state==='running'),notWorked=focus?[]:shiftsNotWorked(itemEntries);
 const lines=item?loadingLines(shownEntries,pick):[],opened=summarise(shownEntries,'machine').total,manyLines=shownEntries.length>1;
 const bdEntry=bdShift?notWorked.find(e=>e.id===bdShift)||null:null;
 const bdRows=bdEntry?requestRows(bdEntry)(bdEntry.bdRequests):[];
 const manyDates=new Set(shownEntries.map(e=>e.date)).size>1;
 // With a band chosen, the stops of that band for every machine of the category, each with the tipper trips delayed in it.
 const bandStops=category&&band?loadingLines(categoryEntries,band):[];
 return {level,band,upper,allShifts,sites,shifts,shiftsListed,categories,categoriesListed,machines,machinesListed,itemEntries,chartItems,stacked,focus,shownEntries,
  pick,ran,notWorked,lines,opened,manyLines,bdEntry,bdRows,manyDates,bandStops,cardRows};
}

// "BD hours (Uptime + ELB)" (mode 'bd') and "BD mismatch" (mode 'mismatch'): site → date and shift → category → machine →
// machine shift, with the mismatch kind `only`.
export function bdView(entries,{mode='bd',site='',slot=null,category=null,item=null,line='',only=''}={}){
 const all=bdLines(entries);
 const lines=only?all.filter(l=>l.kind===only):all;
 const sites=summariseBd(lines,'site',mode);
 const siteLines=!site?[]:site===EVERY?lines:lines.filter(l=>l.site===site);
 const shifts=summariseBd(siteLines,'shift',mode);
 const slotLines=!site?[]:!slot?siteLines:siteLines.filter(l=>groupKey('shift',l)===slot.key);
 const categories=summariseBd(slotLines,'category',mode);
 const categoryLines=!category?[]:category.key===EVERY?slotLines:slotLines.filter(l=>groupKey('category',l)===category.key);
 const machines=summariseBd(categoryLines,'machine',mode);
 const itemLines=!item?[]:item.key===EVERY?categoryLines:categoryLines.filter(l=>groupKey('machine',l)===item.key);
 const shiftLines=machineShiftLines(itemLines,mode),opened=line?itemLines.find(l=>l.id===line)||null:null;
 const level=!site?1:!category?2:!item?3:4;
 // Step 6 lists the Uptime requests inside this shift only.
 const bdRows=opened?requestRows(opened)(opened.shiftRequests):[];
 // The mismatch chips count every kind before a kind is chosen.
 const kinds={all:all.length,...Object.fromEntries(MISMATCH_KINDS.map(k=>[k.key,all.filter(l=>l.kind===k.key).length]))};
 return {level,sites,shifts,categories,machines,shiftLines,opened,bdRows,kinds};
}

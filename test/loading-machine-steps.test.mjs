// The open steps of Loading (Chart) and its BD tabs as plain data (3 Dec 2026): the server works them out from the ready
// log book pieces and the screen shows them. They must be exactly what the screens worked out inline before.
import test from 'node:test';
import assert from 'node:assert/strict';
import {BANDS,machineShifts,summarise,loadingLines,shiftsNotWorked,groupKey} from '../shared/loading-machine-report.mjs';
import {bdLines,summariseBd,machineShiftLines,MISMATCH_KINDS} from '../shared/bd-hours-report.mjs';
import {tripEntries} from '../shared/trip-timing-report.mjs';
import {EVERY,canDraw,stripOrder,loadingView,bdView,cardRowsOf} from '../shared/loading-machine-steps.mjs';
import {reading,assertPlain} from './helpers/report-steps-reading.mjs';

// Today's inline code of LoadingMachineReport (src/loading-machine-report.jsx before 3 Dec 2026), kept as the reference.
const isBand=key=>BANDS.some(b=>b.key===key);
function inlineLoading(entries,records,{site,slot,category,item,strip,only,chartAll,bdShift,card,loading}){
 const visible=loading?entries.filter(e=>e.names.includes(loading)||e.door===loading):entries;
 const cardRows=card?tripEntries(records).filter(e=>e.recordId===card):[];
 const band=isBand(only)?only:'';
 const upper=only==='ok'?'':only;
 const sites=summarise(visible,'site');
 const siteEntries=!site?[]:site===EVERY?visible:visible.filter(e=>e.site===site);
 const shifts=summarise(siteEntries,'shift'),shiftsListed=upper?shifts.rows.filter(r=>r[upper]>0):shifts.rows;
 const slotEntries=!site?[]:!slot?siteEntries:siteEntries.filter(e=>groupKey('shift',e)===slot.key),allShifts=!slot;
 const categories=summarise(slotEntries,'category'),categoriesListed=upper?categories.rows.filter(r=>r[upper]>0):categories.rows;
 const categoryEntries=!category?[]:category.key===EVERY?slotEntries:slotEntries.filter(e=>groupKey('category',e)===category.key);
 const machines=summarise(categoryEntries,'machine'),machinesListed=upper?machines.rows.filter(r=>r[upper]>0):machines.rows;
 const itemEntries=!item?[]:item.key===EVERY?categoryEntries:categoryEntries.filter(e=>groupKey('machine',e)===item.key);
 const chartItems=chartAll&&slot&&category?machinesListed.map((row,i)=>({row,sr:i+1,entries:categoryEntries.filter(e=>groupKey('machine',e)===row.key&&canDraw(e))})).filter(c=>c.entries.length):[];
 const drawable=itemEntries.filter(canDraw).sort(stripOrder),stacked=drawable.length>1;
 const focus=strip?itemEntries.find(e=>e.id===strip)||null:null;
 const shownEntries=focus?[focus]:itemEntries;
 const level=!site?1:!category?2:!item?3:4;
 const pick=band||(only==='ok'?'ok':''),ran=shownEntries.some(e=>e.state==='running'),notWorked=focus?[]:shiftsNotWorked(itemEntries);
 const lines=item?loadingLines(shownEntries,pick):[],opened=summarise(shownEntries,'machine').total,manyLines=shownEntries.length>1;
 const bdEntry=bdShift?notWorked.find(e=>e.id===bdShift)||null:null;
 const bdRows=bdEntry?(bdEntry.bdRequests||[]).map((r,i)=>({...r,id:bdEntry.id+'|bd|'+i,site:bdEntry.site,date:bdEntry.date,shift:bdEntry.shift,door:bdEntry.door,machineName:bdEntry.machineName})):[];
 const manyDates=new Set(shownEntries.map(e=>e.date)).size>1;
 const bandStops=category&&band?loadingLines(categoryEntries,band):[];
 return {level,band,upper,allShifts,sites,shifts,shiftsListed,categories,categoriesListed,machines,machinesListed,itemEntries,chartItems,stacked,focus,shownEntries,
  pick,ran,notWorked,lines,opened,manyLines,bdEntry,bdRows,manyDates,bandStops,cardRows};
}
// Today's inline code of BdHoursReport (src/bd-hours-report.jsx).
function inlineBd(entries,{mode,site,slot,category,item,line,only}){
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
 const bdRows=opened?(opened.shiftRequests||[]).map((r,i)=>({...r,id:opened.id+'|bd|'+i,site:opened.site,date:opened.date,shift:opened.shift,door:opened.door,machineName:opened.machineName})):[];
 const kinds={all:all.length,...Object.fromEntries(MISMATCH_KINDS.map(k=>[k.key,all.filter(l=>l.kind===k.key).length]))};
 return {level,sites,shifts,categories,machines,shiftLines,opened,bdRows,kinds};
}

const {records,assets}=reading();
const entries=machineShifts(records,{assets,now:Date.parse('2026-12-01T06:00:00.000Z')});

test('the made-up reading has running, BD, part BD and no-hours machines, and every idle band',()=>{
 for(const state of ['running','breakdown','nohours'])assert.ok(entries.some(e=>e.state===state),state);
 for(const b of BANDS)assert.ok(entries.some(e=>e[b.key]>0),b.key);
 assert.ok(entries.some(e=>e.bdMinutes>0),'minutes in breakdown on a running machine');
 assert.ok(entries.some(e=>(e.bdRequests||[]).length&&e.state!=='running'),'a machine down with its Pulse request');
});

test('loadingView is the screen\'s own working at every step, chip and filter',()=>{
 let compared=0,strips=0,bdOpened=0,cardsOpened=0;
 const base={site:'',slot:null,category:null,item:null,strip:'',only:'',chartAll:false,bdShift:'',card:'',loading:''};
 const check=state=>{
  const full={...base,...state};
  const view=loadingView(entries,full,records),inline=inlineLoading(entries,records,full);
  assert.deepEqual(view,inline,JSON.stringify(state));
  assertPlain(view);compared++;
  return view;
 };
 for(const loading of ['','EX2'])for(const only of ['','ok',...BANDS.map(b=>b.key),'breakdown','nohours']){
  const one=check({loading,only});
  for(const siteRow of [one.sites.rows[0],one.sites.total]){
   const site=siteRow.total?EVERY:siteRow.key;
   const two=check({loading,only,site});
   for(const slot of [null,{key:two.shifts.rows[0]?.key}].filter(s=>!s||s.key)){
    const three=check({loading,only,site,slot});
    for(const categoryRow of [three.categories.rows[0],three.categories.total].filter(Boolean)){
     const category={key:categoryRow.total?EVERY:categoryRow.key};
     for(const chartAll of [false,true]){
      const four=check({loading,only,site,slot,category,chartAll});
      for(const itemRow of [four.machines.rows[0],four.machines.rows.find(r=>r.state!=='running'),four.machines.total].filter(Boolean)){
       const item={key:itemRow.total?EVERY:itemRow.key};
       const five=check({loading,only,site,slot,category,item,chartAll});
       if(five.stacked&&++strips)check({loading,only,site,slot,category,item,strip:five.shownEntries.filter(canDraw)[0].id});
       const down=five.notWorked.find(e=>(e.bdRequests||[]).length);
       if(down&&++bdOpened)assert.ok(check({loading,only,site,slot,category,item,bdShift:down.id}).bdRows.length>0);
       if(five.lines[0]&&++cardsOpened)assert.ok(check({loading,only,site,slot,category,item,card:five.lines[0].to.recordId}).cardRows.length>0);
      }
     }
    }
   }
  }
 }
 assert.ok(compared>500,compared+' views compared');
 assert.ok(strips>0&&bdOpened>0&&cardsOpened>0,JSON.stringify({strips,bdOpened,cardsOpened}));
});

// Owner, 6 Dec 2026 ("do the same old way for loading chart also"): the screen works its steps out itself again, and its
// last step, a trip card, from that card alone, so it opens at once (every trip of 11 days took about two seconds a press).
test('a trip card worked out alone has the rows the whole reading gives it; only the overlaps with other cards are left unmarked',()=>{
 const every=tripEntries(records),rowsOfCard=cardRowsOf(records);
 const withoutOverlaps=list=>list.map(({overlaps,...row})=>row);
 let cards=0,rows=0;
 for(const record of records){
  if(record.kind!=='vehicle')continue;
  const whole=every.filter(e=>e.recordId===String(record.id)),alone=rowsOfCard(record.id);
  assert.deepEqual(alone,withoutOverlaps(whole),'card '+record.id);
  assert.ok(alone.every(e=>!('overlaps' in e)));
  cards++;rows+=alone.length;
 }
 assert.ok(cards>10&&rows>cards,cards+' cards, '+rows+' trip rows');
 assert.deepEqual(rowsOfCard('no such card'),[]);
 // An equipment card has no trip rows of its own.
 const equipment=records.find(r=>r.kind!=='vehicle');
 if(equipment)assert.deepEqual(rowsOfCard(equipment.id),[]);
 // The view takes the card's rows from it, and is otherwise the view worked out from every trip.
 const state={site:EVERY,category:{key:EVERY},item:{key:EVERY},card:String(records.find(r=>r.kind==='vehicle').id)};
 const fromAll=loadingView(entries,state,records),fromOne=loadingView(entries,state,records,rowsOfCard);
 assert.ok(fromOne.cardRows.length>0);
 assert.deepEqual(fromOne,{...fromAll,cardRows:withoutOverlaps(fromAll.cardRows)});
});

test('a trip card worked out alone names its site as the whole reading names it',()=>{
 const vehicle=records.find(r=>r.kind==='vehicle'&&(r.trips||[]).length);
 const other=String(vehicle.location).toLowerCase()===vehicle.location?String(vehicle.location).toUpperCase():String(vehicle.location).toLowerCase();
 // One card writes the site in another case; every other card of the site keeps the usual spelling.
 const mixed=records.map(r=>r===vehicle?{...r,location:other}:r);
 const whole=tripEntries(mixed).filter(e=>e.recordId===String(vehicle.id)),alone=cardRowsOf(mixed)(vehicle.id);
 assert.ok(whole.length>0);
 assert.notEqual(whole[0].site,other,'the reading names the site by its usual spelling');
 assert.deepEqual(alone.map(e=>e.site),whole.map(e=>e.site));
});

test('bdView is the BD tabs\' own working at every step and kind',()=>{
 let compared=0,requests=0;
 for(const mode of ['bd','mismatch'])for(const only of ['',...(mode==='mismatch'?MISMATCH_KINDS.map(k=>k.key):[])]){
  const base={mode,site:'',slot:null,category:null,item:null,line:'',only};
  const check=state=>{
   const full={...base,...state};
   const view=bdView(entries,full),inline=inlineBd(entries,full);
   assert.deepEqual(view,inline,JSON.stringify(state));
   assertPlain(view);compared++;
   return view;
  };
  const one=check({});
  for(const siteRow of [one.sites.rows[0],one.sites.total].filter(Boolean)){
   const site=siteRow.total?EVERY:siteRow.key;
   const two=check({site});
   for(const slot of [null,{key:two.shifts.rows[0]?.key}].filter(s=>!s||s.key)){
    const three=check({site,slot});
    for(const categoryRow of [three.categories.rows[0],three.categories.total].filter(Boolean)){
     const category={key:categoryRow.total?EVERY:categoryRow.key};
     const four=check({site,slot,category});
     for(const itemRow of [four.machines.rows[0],four.machines.total].filter(Boolean)){
      const item={key:itemRow.total?EVERY:itemRow.key};
      const five=check({site,slot,category,item});
      for(const opened of five.shiftLines.slice(0,3))requests+=check({site,slot,category,item,line:opened.id}).bdRows.length;
     }
    }
   }
  }
 }
 assert.ok(compared>60,compared+' views compared');
 assert.ok(requests>0,'a machine shift opened with its Pulse requests');
});

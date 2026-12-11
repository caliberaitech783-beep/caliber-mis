// The open steps of Trip Timing & Gap as plain data (3 Dec 2026), worked out the same way on the screen and on the server.
// src/trip-timing-report.jsx used to work these out inline from every trip of the dates; the server now works them out
// once from the ready log book pieces and sends only the steps open (server/services/timing-steps-engine.mjs).
// Every value is plain data (no functions, Maps or Sets), so it can be sent as JSON.
import {BANDS,EXCEPTION_KEY,summarise,delayedEntries,groupKey,overlapPairs,summariseOverlaps,overlapSlotKey} from './trip-timing-report.mjs';

// The line for every site (or every date, category or line) pressed: its key.
export const EVERY='*';

// `entries`: every trip row, after the personal exception time when it is on. `loading`: the loading machine filter
// (the trips loaded by that machine), or ''. site: a site or EVERY; slot, category, item: {key} of the line opened
// (item also {group}); band: a band key, EXCEPTION_KEY or ''; card: the record id of the trip card opened.
export function timingView(entries,{mode='load-unload',site='',slot=null,category=null,group='driver',item=null,band='',card='',loading=''}={}){
 const visible=loading?entries.filter(e=>e.machine===loading):entries;
 const sites=summarise(visible,mode,'site');
 const siteEntries=!site?[]:site===EVERY?visible:visible.filter(e=>e.site===site);
 const shifts=summarise(siteEntries,mode,'shift'),shiftsListed=band?shifts.rows.filter(r=>r[band]>0):shifts.rows;
 const slotEntries=!slot?[]:slot.key===EVERY?siteEntries:siteEntries.filter(e=>groupKey('shift',e)===slot.key);
 // Step 3: the shift by equipment category; Step 4: the drivers (doors, machines) of the category opened.
 const categories=summarise(slotEntries,mode,'category'),categoriesListed=band?categories.rows.filter(r=>r[band]>0):categories.rows;
 const categoryEntries=!category?[]:category.key===EVERY?slotEntries:slotEntries.filter(e=>e.category===category.key);
 const manySites=site===EVERY;
 const lines=summarise(categoryEntries,mode,group,manySites),listed=band?lines.rows.filter(r=>r[band]>0):lines.rows;
 const itemEntries=!item?[]:item.key===EVERY?categoryEntries:categoryEntries.filter(e=>groupKey(item.group,e,manySites)===item.key);
 const delayed=delayedEntries(itemEntries,mode,band),allDelayed=band?delayedEntries(itemEntries,mode):delayed;
 // Step 5's chips: every trip over the limit, each band, and the trips the exception time moved down.
 const delayedCounts={all:allDelayed.length,...Object.fromEntries(BANDS.map(b=>[b.key,allDelayed.filter(e=>e[mode].band===b.key).length])),
  [EXCEPTION_KEY]:delayedEntries(itemEntries,mode,EXCEPTION_KEY).length};
 const cardEntries=card?entries.filter(e=>e.recordId===card):[];
 const level=!site?1:!slot?2:!category?3:!item?4:!card?5:6;
 return {level,sites,shifts,shiftsListed,categories,categoriesListed,lines,listed,delayed,delayedCounts,cardEntries};
}

// Overlaps: the same driver or vehicle on two trips at the same time, on two cards. Pairs are found among every trip; a
// loading machine filter (`loading`) lists the pairs with either trip on that machine. `pairs` may be handed in when the
// caller keeps them (they depend only on the trips and the filter).
export const overlapMatcher=loading=>loading?e=>e.machine===loading:null;
export function overlapView(entries,{loading='',site='',slot=null,box='',pairId='',pairs=null}={}){
 const all=pairs||overlapPairs(entries,{matches:overlapMatcher(loading)});
 const sites=summariseOverlaps(all,'site');
 const sitePairs=!site?[]:site===EVERY?all:all.filter(p=>p.site===site);
 const slots=summariseOverlaps(sitePairs,'shift');
 const slotPairs=!slot?[]:slot.key===EVERY?sitePairs:sitePairs.filter(p=>overlapSlotKey(p)===slot.key);
 const listed=box?slotPairs.filter(p=>p.match===box):slotPairs;
 const pair=pairId?all.find(p=>p.id===pairId)||null:null;
 const cardRows=pair?entries.filter(e=>e.recordId===pair.first.recordId||e.recordId===pair.second.recordId):[];
 const level=!site?1:!slot?2:!pair?3:4;
 return {level,sites,slots,slotPairs,listed,pair,cardRows,slotTotal:summariseOverlaps(slotPairs,'site').total};
}

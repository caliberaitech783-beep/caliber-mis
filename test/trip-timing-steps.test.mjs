// The open steps of Trip Timing & Gap as plain data (3 Dec 2026): the server works them out from the ready log book pieces
// and the screen shows them. They must be exactly what the screen worked out inline before, step by step.
import test from 'node:test';
import assert from 'node:assert/strict';
import {BANDS,EXCEPTION_KEY,GROUPS,MODES,tripEntries,summarise,delayedEntries,groupKey,overlapPairs,summariseOverlaps,overlapSlotKey,withExceptionTime,addExceptionRule} from '../shared/trip-timing-report.mjs';
import {EVERY,timingView,overlapView} from '../shared/trip-timing-steps.mjs';
import {reading,assertPlain} from './helpers/report-steps-reading.mjs';

// Today's inline code of TripTimingReport (src/trip-timing-report.jsx before 3 Dec 2026), kept here as the reference.
function inlineTiming(entries,{mode,site,slot,category,group,item,band,card,loading}){
 const visible=loading?entries.filter(e=>e.machine===loading):entries;
 const sites=summarise(visible,mode,'site');
 const siteEntries=!site?[]:site===EVERY?visible:visible.filter(e=>e.site===site);
 const shifts=summarise(siteEntries,mode,'shift'),shiftsListed=band?shifts.rows.filter(r=>r[band]>0):shifts.rows;
 const slotEntries=!slot?[]:slot.key===EVERY?siteEntries:siteEntries.filter(e=>groupKey('shift',e)===slot.key);
 const categories=summarise(slotEntries,mode,'category'),categoriesListed=band?categories.rows.filter(r=>r[band]>0):categories.rows;
 const categoryEntries=!category?[]:category.key===EVERY?slotEntries:slotEntries.filter(e=>e.category===category.key);
 const manySites=site===EVERY;
 const lines=summarise(categoryEntries,mode,group,manySites),listed=band?lines.rows.filter(r=>r[band]>0):lines.rows;
 const itemEntries=!item?[]:item.key===EVERY?categoryEntries:categoryEntries.filter(e=>groupKey(item.group,e,manySites)===item.key);
 const delayed=delayedEntries(itemEntries,mode,band),allDelayed=band?delayedEntries(itemEntries,mode):delayed;
 const cardEntries=card?entries.filter(e=>e.recordId===card):[];
 const level=!site?1:!slot?2:!category?3:!item?4:!card?5:6;
 // The Step 5 chips: count(key) as the screen worked them out.
 const delayedCounts={all:allDelayed.length,...Object.fromEntries(BANDS.map(b=>[b.key,allDelayed.filter(e=>e[mode].band===b.key).length])),[EXCEPTION_KEY]:delayedEntries(itemEntries,mode,EXCEPTION_KEY).length};
 return {level,sites,shifts,shiftsListed,categories,categoriesListed,lines,listed,delayed,delayedCounts,cardEntries};
}
// Today's inline code of OverlapSteps.
function inlineOverlap(entries,{matches,site,slot,box,pairId}){
 const pairs=overlapPairs(entries,{matches});
 const sites=summariseOverlaps(pairs,'site');
 const sitePairs=!site?[]:site===EVERY?pairs:pairs.filter(p=>p.site===site);
 const slots=summariseOverlaps(sitePairs,'shift');
 const slotPairs=!slot?[]:slot.key===EVERY?sitePairs:sitePairs.filter(p=>overlapSlotKey(p)===slot.key);
 const listed=box?slotPairs.filter(p=>p.match===box):slotPairs;
 const pair=pairId?pairs.find(p=>p.id===pairId):null;
 const cardRows=pair?entries.filter(e=>e.recordId===pair.first.recordId||e.recordId===pair.second.recordId):[];
 const level=!site?1:!slot?2:!pair?3:4;
 return {level,sites,slots,slotPairs,listed,pair:pair||null,cardRows,slotTotal:summariseOverlaps(slotPairs,'site').total};
}

const {records,assets}=reading();
const raw=tripEntries(records,{assets});
const ruled=withExceptionTime(raw,addExceptionRule([],{from:'06:20',to:'06:50',reason:'Blasting',site:'',slot:'',where:'All sites'}).rules);

test('the made-up reading has every case the steps must carry',()=>{
 assert.ok(raw.length>200);
 for(const mode of Object.keys(MODES))for(const b of BANDS)assert.ok(raw.some(e=>e[mode].band===b.key),mode+' '+b.key);
 assert.ok(overlapPairs(raw).length>0,'overlaps');
 assert.ok(ruled.some(e=>e['load-unload'].excepted>0),'the exception time takes minutes out');
});

test('timingView is the screen\'s own working at every step, mode, group, band and filter',()=>{
 let compared=0;
 for(const exception of [false,true])for(const loading of ['','EX1'])for(const mode of Object.keys(MODES)){
  const entries=exception?ruled:raw;
  const bands=['',...BANDS.map(b=>b.key),...(exception?[EXCEPTION_KEY]:[])];
  const check=state=>{
   const view=timingView(entries,{mode,loading,...state}),inline=inlineTiming(entries,{mode,loading,group:'driver',item:null,band:'',card:'',site:'',slot:null,category:null,...state});
   assert.deepEqual(view,inline,JSON.stringify(state));
   assertPlain(view);compared++;
   return view;
  };
  for(const band of bands){
   const one=check({band});
   for(const siteRow of [one.sites.rows[0],one.sites.total]){
    const site=siteRow.total?EVERY:siteRow.key;
    const two=check({band,site});
    for(const slotRow of [two.shifts.rows[1],two.shifts.total].filter(Boolean)){
     const slot={key:slotRow.total?EVERY:slotRow.key};
     const three=check({band,site,slot});
     for(const categoryRow of [three.categories.rows[0],three.categories.total].filter(Boolean)){
      const category={key:categoryRow.total?EVERY:categoryRow.key};
      for(const group of Object.keys(GROUPS)){
       const four=check({band,site,slot,category,group});
       for(const itemRow of [four.lines.rows[0],four.lines.total].filter(Boolean)){
        const item={group,key:itemRow.total?EVERY:itemRow.key};
        const five=check({band,site,slot,category,group,item});
        const card=(five.delayed[0]||entries[0]).recordId;
        const six=check({band,site,slot,category,group,item,card});
        assert.equal(six.level,6);
       }
      }
     }
    }
   }
  }
 }
 assert.ok(compared>1000,compared+' views compared');
});

test('overlapView is the screen\'s own working at every step, box and filter',()=>{
 let compared=0;
 for(const exception of [false,true])for(const loading of ['','EX1']){
  const entries=exception?ruled:raw,matches=loading?e=>e.machine===loading:null;
  const check=state=>{
   const view=overlapView(entries,{loading,...state}),inline=inlineOverlap(entries,{matches,site:'',slot:null,box:'',pairId:'',...state});
   assert.deepEqual(view,inline,JSON.stringify(state));
   assertPlain(view);compared++;
   return view;
  };
  const one=check({});
  assert.ok(one.sites.total.pairs>0);
  for(const siteRow of [one.sites.rows[0],one.sites.total]){
   const site=siteRow.total?EVERY:siteRow.key;
   const two=check({site});
   for(const slotRow of [two.slots.rows[0],two.slots.total]){
    const slot={key:slotRow.total?EVERY:slotRow.key};
    for(const box of ['','driver','vehicle','both']){
     const three=check({site,slot,box});
     if(three.listed[0])assert.equal(check({site,slot,box,pairId:three.listed[0].id}).level,4);
    }
   }
  }
  // Pairs kept by the caller give the same view.
  const pairs=overlapPairs(entries,{matches});
  assert.deepEqual(overlapView(entries,{loading,site:EVERY,pairs}),overlapView(entries,{loading,site:EVERY}));
 }
 assert.ok(compared>40,compared+' views compared');
});

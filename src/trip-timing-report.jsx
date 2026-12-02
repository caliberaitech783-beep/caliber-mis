import React,{useEffect,useMemo,useRef,useState} from 'react';
import {StepBackButton} from './step-back.jsx';
import {DateShiftGrid,dateShiftGrid,dateShiftExport} from './date-shift-grid.jsx';
import {tableLayoutAccount} from './table-layouts.mjs';
import {BANDS,BAND_LABELS,MODES,GROUPS,DELAY_LIMIT,EXCEPTION_KEY,EXCEPTION_LABEL,tripEntries,summarise,delayedEntries,entryRemark,groupKey,
 overlapPairs,summariseOverlaps,overlapSlotKey,OVERLAP_MATCHES,OUTSIDE_FILTER,
 withExceptionTime,addExceptionRule,exceptionRulesFor,exceptionSiteKey,exceptionStorageKey,readExceptionView,storeExceptionView} from '../shared/trip-timing-report.mjs';
import TripTimingHourly from './trip-timing-hourly.jsx';
import './trip-timing-report.css';

// Trip Timing & Gap Report: two delay sub-tabs (Loading → Unloading, Unloading → next Loading) and the plain trip rows.
// Each delay sub-tab drills in six steps: all sites, one site date by date and shift by shift, that shift by equipment
// category (as OT & Multiple Duties), the drivers (or doors, or loading machines) of one category, the delayed trips of
// one line, the full card.
// A report only: it reads the saved Vehicle Log Books already loaded by the shared operations screen.
const EVERY='*';
const OTHER={'load-unload':'unload-load','unload-load':'load-unload'};
const blank=v=>v===null||v===undefined||v==='';
const column=(key,label,value,render)=>({key,label,value:value||(r=>blank(r[key])?'—':r[key]),...(render?{render}:{})});
const pill=(band,text)=>band&&band!=='ok'?<span className={'tt-band tt-'+band}>{text}</span>:text;
const day=date=>/^\d{4}-\d{2}-\d{2}/.test(String(date))?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):date;
const minutes=(e,mode)=>blank(e[mode].minutes)?'—':e[mode].minutes;
// The times as the card wrote them, where the shift clock read them differently, or the outside-shift mark.
export const writtenOnCard=e=>[e.writtenLoading&&'Loading '+e.writtenLoading,e.writtenUnloading&&'Unloading '+e.writtenUnloading,e.outsideShift&&'Outside shift hours'].filter(Boolean).join(' · ')||'—';
// The clock minutes as written on the card; they differ from the counted minutes only where an exception time took some out.
const written=(e,mode)=>blank(e[mode].rawMinutes)?'—':e[mode].rawMinutes;
const LABELS={...BAND_LABELS,[EXCEPTION_KEY]:EXCEPTION_LABEL};
const NO_VIEW={on:false,rules:[]};
const browserStorage=()=>typeof localStorage==='undefined'?null:localStorage;

const identity={
 site:[column('site','Site'),column('driversLate','Drivers with a delay')],
 shift:[column('date','Date',r=>r.total?'ALL DATES':day(r.date)),column('shift','Shift'),column('driversLate','Drivers with a delay')],
 category:[column('category','Equipment category'),column('vehicleCount','Vehicles'),column('driverCount','Drivers'),column('driversLate','Drivers with a delay')],
 driver:[column('caliberId','Caliber ID'),column('driver','Driver'),column('doors','Door no.')],
 door:[column('door','Door no.'),column('driverCount','Drivers on it')],
 machine:[column('machine','Loading machine'),column('vehicleCount','Vehicles loaded')]
};
// `exception`: the personalised view is on, so one more column counts the trips its exception time moved to a lower band.
// `manySites`: the list was opened from All sites, so each line names its site.
export function summaryColumns(group,mode,onBand,exception=false,manySites=false){
 const number=band=>column(band,LABELS[band],null,r=>r[band]>0?(onBand?<button type="button" className={'tt-band tt-'+band} title={'Show only '+LABELS[band]} onClick={e=>{e.stopPropagation();onBand(r,band);}}>{r[band]}</button>:pill(band,r[band])):r[band]);
 return [...(manySites&&group!=='site'?[column('site','Site')]:[]),...identity[group],column('timed',MODES[mode].unit),column('ok',BAND_LABELS.ok),...BANDS.map(b=>number(b.key)),column('over','Total over '+DELAY_LIMIT+' min'),
  column('percent','% over '+DELAY_LIMIT+' min',r=>blank(r.percent)?'—':r.percent+'%'),...(exception?[number(EXCEPTION_KEY)]:[]),column('longest','Longest (min)'),
  // The same driver's (or shift's) delays in the other timing, so that everything against a name is on one line.
  column('otherOver','Also over '+DELAY_LIMIT+' min in '+MODES[OTHER[mode]].label),column('notJudged','Not judged')];
}
// `exception`: the personalised view is on, so the minutes as written, the minutes inside the exception time and the
// minutes counted are three columns.
export function delayedColumns(mode,withDriver,exception=false,manySites=false){
 const who=withDriver?[column('caliberId','Caliber ID'),column('driver','Driver')]:[];
 const start=[column('date','Date',e=>day(e.date)),column('shift','Shift'),...(manySites?[column('site','Site')]:[]),column('book','Book no.'),column('door','Door no.'),...who,column('sr','Tr.Sr.No')];
 const band=column('band','Band',e=>BAND_LABELS[e[mode].band],e=>pill(e[mode].band,BAND_LABELS[e[mode].band]));
 const counted=label=>exception
  ?[column('rawMinutes',label,e=>written(e,mode)),column('excepted','In exception time (min)',e=>e[mode].excepted||0),column('minutes','Counted (min)',e=>minutes(e,mode),e=>pill(e[mode].band,minutes(e,mode)))]
  :[column('minutes',label,e=>minutes(e,mode),e=>pill(e[mode].band,minutes(e,mode)))];
 // Shift clock (owner, 17 Nov 2026): a time the card wrote on a 12-hour clock is shown as read, with the written time here.
 const before=[...(exception?[column('rawBand','Band without exception',e=>BAND_LABELS[e[mode].rawBand])]:[]),column('asWritten','As written on card',e=>writtenOnCard(e))];
 return mode==='load-unload'
  ?[...start,column('machine','Loading machine'),column('trips','Trips'),column('loadingTime','Loading time'),column('unloadingTime','Unloading time'),...counted('Minutes taken'),band,...before]
  :[...start,column('previousUnloadingTime','Unloaded at (previous trip)'),column('loadingTime','Loaded again at'),column('machine','Loading machine'),...counted('Gap minutes'),band,...before];
}
// The card shows the minutes as written; the colour follows the band counted, and the Remark says what an exception time took out.
// Owner, 16 Nov 2026: the site and date on every line of the card, and the loading-to-unloading minutes named Gap time,
// as on the Loading Equipment-wise trip card.
export const cardColumns=[column('site','Site'),column('date','Date',e=>day(e.date)),column('shift','Shift'),column('door','Door no.'),column('sr','Tr.Sr.No'),column('machine','Loading machine'),column('trips','Trips'),column('loadingTime','Loading time'),column('unloadingTime','Unloading time'),
 column('taken','Gap time · loading to unloading (min)',e=>written(e,'load-unload'),e=>pill(e['load-unload'].band,written(e,'load-unload'))),
 column('gap','Unloading → this loading (min)',e=>e.first?'—':written(e,'unload-load'),e=>e.first?'—':pill(e['unload-load'].band,written(e,'unload-load'))),
 column('remark','Remark',e=>entryRemark(e)||'—')];
const itemLabel=(group,row)=>group==='driver'?`${row.driver} · ${row.caliberId}`:group==='door'?'Door '+row.door:'Loading machine '+row.machine;

// Owner, 16 Nov 2026: the Step 2 heading stays in view while the dates scroll under it, and so does the line with the
// shifts and the minutes of each colour. The app's top bar grows to two lines on narrow screens, so its height is measured,
// not assumed. The shift line stays only when the table fits the width; a wider table keeps its own sideways scroll.
const STEP2='[data-category="operations-timing-shifts"]';
function useStep2InView(){
 const [node,setNode]=useState(null),placing=useRef(null);
 useEffect(()=>{
  if(!node||typeof ResizeObserver==='undefined')return undefined;
  const bar=document.querySelector('main.content>.top'),seen=new Set();
  const watch=new ResizeObserver(()=>place());
  const look=el=>{if(el&&!seen.has(el)){seen.add(el);watch.observe(el);}};
  function place(){
   const stuck=bar&&['sticky','fixed'].includes(getComputedStyle(bar).position);
   const below=stuck?Math.max(0,Math.ceil(bar.getBoundingClientRect().height+(parseFloat(getComputedStyle(bar).top)||0))):0;
   const head=node.querySelector(STEP2+'>.reports-section-heading'),table=node.querySelector(STEP2+' .dsg');
   look(head);look(table);
   node.style.setProperty('--tt-stick',below+'px');
   node.style.setProperty('--tt-head',(head?Math.ceil(head.getBoundingClientRect().height):0)+'px');
   if(table){const fits=table.scrollWidth<=table.clientWidth+1;if(fits!==table.hasAttribute('data-tt-fits'))table.toggleAttribute('data-tt-fits',fits);}
  }
  watch.observe(node);if(bar)watch.observe(bar);
  window.addEventListener('resize',place);
  place();placing.current=place;
  return ()=>{watch.disconnect();window.removeEventListener('resize',place);placing.current=null;};
 },[node]);
 // A step opened or closed: measure again at once, without waiting for the size watcher.
 useEffect(()=>{placing.current?.();});
 return setNode;
}
// The minutes of each colour, written above it in Step 2: "15–20 min", "20–30 min", "30+ min".
export const bandRange=b=>b.upTo===Infinity?b.above+'+ min':b.above+'–'+b.upTo+' min';

// Overlaps (owner, 29 Nov 2026): the same driver or the same vehicle on two trips at the same time, on two cards. Steps as
// every report: Step 1 sites, Step 2 date by shift, Step 3 the pairs of one shift, Step 4 the two cards side by side.
// A pair is listed under the site, date and shift of the trip that starts first.
const OVERLAP_BOXES=Object.entries(OVERLAP_MATCHES).map(([key,label])=>({key,label,className:'tt-band tt-ov-'+key}));
// Owner, 1 Dec 2026 (R5): pairs and trip rows are different units, so they are named apart; with a loading-machine filter
// one more column counts the other trips of the pairs, outside the filter.
export function overlapSummaryColumns(group,onBox,filtered=false){
 const box=b=>column(b.key,b.label,null,r=>r[b.key]>0?(onBox?<button type="button" className={b.className} title={'Show only '+b.label} onClick={e=>{e.stopPropagation();onBox(r,b.key);}}>{r[b.key]}</button>:<span className={b.className}>{r[b.key]}</span>):r[b.key]);
 return [...(group==='site'?[column('site','Site')]:[column('date','Date',r=>r.total?'ALL DATES':day(r.date)),column('shift','Shift')]),column('pairs','Overlapping pairs'),column('rows',filtered?'Trip rows in these pairs · in the filter':'Trip rows in these pairs'),
  ...(filtered?[column('context','Other trip rows · outside the filter')]:[]),...OVERLAP_BOXES.map(box),column('longest','Longest overlap (min)')];
}
// Each card takes two columns, so the pair fits the screen with book numbers as long as the sites' own: the card (with its
// date, shift and door below it) and the driver (with the trip below it).
const cardWhere=e=>day(e.date)+' · '+(e.shift||'shift not recorded')+' · door '+e.door;
const driverOf=e=>(e.driver||'Name not recorded')+' · '+(e.caliberId||'ID not recorded');
const tripOf=e=>'Tr '+e.sr+' · '+e.loadingTime+' to '+e.unloadingTime;
const SAME_SHORT={driver:'Driver',vehicle:'Vehicle',both:'Driver + vehicle'};
const twoLines=(top,below)=><span>{top}<small>{below}</small></span>;
// The trip of a pair that the filter does not match is kept for context and says so, on screen and in Smart Print / Excel.
const tripText=(e,inside)=>tripOf(e)+(inside===false?' · '+OUTSIDE_FILTER:'');
export function overlapPairColumns(manySites=false){
 const card=(n,pick,inside)=>[column('card'+n,'Card '+n,p=>pick(p).book+' · '+cardWhere(pick(p)),p=>twoLines(pick(p).book,cardWhere(pick(p)))),
  column('trip'+n,'Driver and trip '+n,p=>driverOf(pick(p))+' · '+tripText(pick(p),inside(p)),p=>twoLines(driverOf(pick(p)),tripText(pick(p),inside(p))))];
 return [column('date','Date',p=>day(p.date)),column('shift','Shift'),...(manySites?[column('site','Site')]:[]),column('match','Same',p=>SAME_SHORT[p.match],p=><span className={'tt-band tt-ov-'+p.match}>{SAME_SHORT[p.match]}</span>),column('minutes','Overlap (min)'),
  ...card(1,p=>p.first,p=>p.firstInFilter),...card(2,p=>p.second,p=>p.secondInFilter)];
}
// `entries`: every trip, so a pair is found with both its trips; `matches`: the filter on screen (the loading machine), or
// null; `filterLabel` names it.
function OverlapSteps({entries,matches=null,filterLabel='',ReportSection,dataReady,period}){
 const [site,setSite]=useState(''),[slot,setSlot]=useState(null),[box,setBox]=useState(''),[pairId,setPairId]=useState('');
 const pairs=useMemo(()=>overlapPairs(entries,{matches}),[entries,matches]),filtered=Boolean(matches);
 const sites=summariseOverlaps(pairs,'site');
 const sitePairs=!site?[]:site===EVERY?pairs:pairs.filter(p=>p.site===site),siteLabel=site===EVERY?'All sites':site;
 const slots=summariseOverlaps(sitePairs,'shift');
 const slotPairs=!slot?[]:slot.key===EVERY?sitePairs:sitePairs.filter(p=>overlapSlotKey(p)===slot.key);
 const listed=box?slotPairs.filter(p=>p.match===box):slotPairs;
 const pair=pairId?pairs.find(p=>p.id===pairId):null;
 const cardRows=pair?entries.filter(e=>e.recordId===pair.first.recordId||e.recordId===pair.second.recordId):[];
 const level=!site?1:!slot?2:!pair?3:4;
 const openSite=(r,only='')=>{setSite(r.total?EVERY:r.key);setSlot(null);setBox(only);setPairId('');};
 const openSlot=(r,only=box)=>{setSlot(r.total?{key:EVERY,label:'All dates and shifts'}:{key:r.key,label:day(r.date)+' · '+r.shift});setBox(only);setPairId('');};
 const crumbs=[['All sites',()=>{setSite('');setSlot(null);setBox('');setPairId('');}],...(site?[[siteLabel,()=>{setSlot(null);setPairId('');}]]:[]),...(slot?[[slot.label,()=>setPairId('')]]:[]),...(pair?[[pair.first.book+' and '+pair.second.book,null]]:[])];
 const back=level>1?crumbs[level-2][1]:null;
 const picked=(r,key)=>key&&(r.total?key===EVERY:r.key===key)?' report-row-picked':'';
 const rowWords=n=>n+' trip row'+(n===1?'':'s');
 const within=t=>filtered?` ${rowWords(t.rows)} ${t.rows===1?'is':'are'} in the filter (${filterLabel})${t.context?` and ${rowWords(t.context)} outside it ${t.context===1?'is':'are'} shown for context`:''}.`:` ${rowWords(t.rows)} in them.`;
 const line=t=>t.pairs?`${t.pairs} pair${t.pairs===1?'':'s'} of trips overlap: the same driver or the same vehicle on two trips at the same time, on two cards.${within(t)} ${OVERLAP_BOXES.map(b=>t[b.key]+' '+b.label.toLowerCase()).join(', ')}. One of the two cards usually has a wrong time or shift, or it is the same paper saved twice: compare both papers before correcting either. These trips are still counted in the delay views.`:'No two trips of the same driver or vehicle overlap in these dates and filters.';
 const grid=dateShiftGrid(slots.rows,{sumKeys:['pairs','rows','context','driver','vehicle','both']});
 const boxes=OVERLAP_BOXES.filter(b=>!box||b.key===box);
 const dayColumns=[{key:'pairs',label:'Day pairs',value:t=>t.pairs}];
 const gridExport=dateShiftExport(grid,{count:r=>r.pairs,countLabel:'pairs',boxes,dayColumns});
 const chips=t=><nav className="tt-chips" aria-label="Same driver or vehicle">{[['','All pairs',t.pairs],...OVERLAP_BOXES.map(b=>[b.key,b.label,t[b.key]])].map(([key,label,n])=><button key={key||'all'} type="button" className={key?'tt-ov-'+key:''} aria-current={box===key?'page':undefined} onClick={()=>setBox(key)}>{label} · {n}</button>)}</nav>;
 return <>
  <nav className="tt-crumbs" aria-label="Steps">{back&&<StepBackButton onBack={back} label={'Back to '+crumbs[level-2][0]}/>}{crumbs.map(([label,go],i)=><React.Fragment key={i}>{i>0&&<span aria-hidden="true">›</span>}{go&&i<crumbs.length-1?<button type="button" onClick={go}>{label}</button>:<strong aria-current="step">{label}</strong>}</React.Fragment>)}</nav>
  <p className="tt-insight">{line(sites.total)}</p>
  <ReportSection key="tt-ov-sites" reportKey="Trip timing overlaps sites" dataReady={dataReady} title={'Step 1 · Overlaps · All sites · '+period} category="operations-timing-overlap-sites" description="One line per site. Press a site to see it date by date and shift by shift. Press a coloured number to see only those pairs."
   rows={sites.rows.length?[...sites.rows,sites.total]:[]} columns={overlapSummaryColumns('site',openSite,filtered)} rowKey={r=>r.id} rowClassName={r=>(r.total?'tt-total':'')+picked(r,site)} onRowClick={r=>openSite(r)} emptyMessage="No overlapping trips in these dates and filters."/>
  {level>=2&&<>
   <p className="tt-insight">{line(slots.total)}</p>
   {chips(slots.total)}
   <ReportSection key={'tt-ov-shifts-'+site+box} reportKey="Trip timing overlaps shifts" dataReady={dataReady} title={'Step 2 · Overlaps · '+siteLabel+' · date by shift · '+period+(box?' · '+OVERLAP_MATCHES[box]:'')} category="operations-timing-overlap-shifts" description="In each box: the pairs of that shift (by the trip that starts first), then how many are the same driver, the same vehicle, or both. Press a box for its pairs."
    rows={gridExport.rows} columns={gridExport.columns} rowKey={r=>r.id} showSearch={false} recordDateFilter={false}>
    <DateShiftGrid grid={grid} count={r=>r.pairs} countLabel="Pairs" boxes={boxes} dayColumns={dayColumns} onOpen={(r,b)=>openSlot(r,b||box)} onOpenAll={()=>openSlot(slots.total)}
     isPicked={r=>slot?.key===r.key} pickedBox={box} allPicked={slot?.key===EVERY} ariaLabel="Overlapping pairs by date and shift" emptyMessage="No overlapping trips here."/>
   </ReportSection>
  </>}
  {level>=3&&<>
   {chips(summariseOverlaps(slotPairs,'site').total)}
   <ReportSection key={'tt-ov-pairs-'+site+slot.key+box} reportKey="Trip timing overlap pairs" dataReady={dataReady} title={'Step 3 · Overlaps · '+siteLabel+' · '+slot.label+(box?' · '+OVERLAP_MATCHES[box]:'')} category="operations-timing-overlap-pairs" description={'Every pair, newest first, longest overlap first. Press a pair to see both cards.'+(filtered?' A pair is listed when either trip is in the filter ('+filterLabel+'); the other trip is marked “'+OUTSIDE_FILTER+'”.':'')}
    rows={listed} columns={overlapPairColumns(site===EVERY)} rowKey={p=>p.id} rowClassName={p=>p.id===pairId?'report-row-picked':''} onRowClick={p=>setPairId(p.id)} emptyMessage="No pair here."/>
  </>}
  {level>=4&&pair&&<ReportSection key={'tt-ov-cards-'+pair.id} reportKey="Trip timing overlap cards" dataReady={dataReady} showSearch={false} title={'Step 4 · Two cards · '+pair.first.book+' and '+pair.second.book} category="operations-timing-overlap-cards"
   description={`${OVERLAP_MATCHES[pair.match]} · ${pair.minutes} min at the same time · card 1: ${day(pair.first.date)} ${pair.first.shift}, door ${pair.first.door}, ${pair.first.driver||'name not recorded'} · card 2: ${day(pair.second.date)} ${pair.second.shift}, door ${pair.second.door}, ${pair.second.driver||'name not recorded'} · every trip row of both cards`}
   rows={cardRows} columns={[column('book','Card',e=>e.book+' · '+day(e.date)+' · '+(e.shift||'—'),e=>twoLines(e.book,day(e.date)+' · '+(e.shift||'shift not recorded'))),...cardColumns.filter(c=>!['site','date','shift'].includes(c.key))]} rowKey={e=>e.id} rowClassName={e=>e.id===pair.first.id||e.id===pair.second.id?'report-row-picked':''} emptyMessage="No trip rows on these cards."/>}
  <details className="tt-notes"><summary>How overlaps are found</summary><ul>
   <li>Two trips overlap when the same driver (by the number of the Employee ID) or the same vehicle (the vehicle saved on the card, else its door number at the site) is on both for at least one minute. A trip that ends at the minute the other starts does not overlap.</li>
   <li>Every trip is placed on one clock for all cards, from the card's Book Date and shift: a Shift C trip after 12 at night counts on the next day, so cards of two dates are compared too. A card with no shift hours is not compared.</li>
   <li>Only trips that are judged are compared. A trip not judged for a misread time, a time outside the shift or several trips on one line is left out, so it cannot mark the correct trips around it. Trips of one card are checked by the order checks of the delay views.</li>
   <li>A pair with the same driver and the same vehicle is one pair, and a pair across 12 at night is listed once, under the trip that starts first. Shared dummy IDs (CMLL, CMPL or the bare number, e.g. 8856) and cards with no ID are compared by vehicle only.</li>
   <li>Pairs and trip rows are different counts: one pair is two trip rows. With a loading machine chosen, overlaps are still found among all trips; a pair is listed when either of its trips is on that machine, the pair is counted once, and its other trip is shown marked “{OUTSIDE_FILTER}”.</li>
   <li>Nothing is dropped or corrected here: both trips stay in the delay views, and the trip card's Remark names the other trip.</li>
  </ul></details>
 </>;
}

export default function TripTimingReport({records=[],assets=[],loading='',period='',ReportSection,dataReady=true,rowsView=null}){
 const step2InView=useStep2InView();
 const [mode,setMode]=useState('load-unload'),[group,setGroup]=useState('driver'),[site,setSite]=useState(''),[item,setItem]=useState(null),[band,setBand]=useState(''),[card,setCard]=useState(''),[slot,setSlot]=useState(null);
 // Exception time: the signed-in user's own periods (blasting, breakfast) and whether his personalised view is open.
 // Kept on this device for each login, as the table layouts are; nobody else's report changes.
 const viewKey=useMemo(()=>{try{return exceptionStorageKey(tableLayoutAccount());}catch{return '';}},[]);
 const [personal,setPersonal]=useState(()=>viewKey&&browserStorage()?readExceptionView(browserStorage(),viewKey):NO_VIEW);
 const [draft,setDraft]=useState({from:'',to:'',reason:''}),[problem,setProblem]=useState('');
 // Step 3: the equipment category opened ({key,label}); kept after the other state.
 const [category,setCategory]=useState(null);
 // Hourly Trip Timing (owner, 2 Dec 2026): `picking` is '' (off), 'one' (press a shift to open it hour by hour) or 'many'
 // (tick shifts, then View selected shifts); `chosen` holds the ticked shift keys; `hourly` is the view open, {slots, band}.
 const [picking,setPicking]=useState(''),[chosen,setChosen]=useState([]),[hourly,setHourly]=useState(null);
 const stopHourly=()=>{setPicking('');setChosen([]);setHourly(null);};
 const savePersonal=next=>{setPersonal(next);if(viewKey&&browserStorage())storeExceptionView(browserStorage(),viewKey,next);};
 const exception=personal.on;
 const rawEntries=useMemo(()=>tripEntries(records,{assets}),[records,assets]);
 const entries=useMemo(()=>exception?withExceptionTime(rawEntries,personal.rules):rawEntries,[rawEntries,exception,personal.rules]);
 // The loading machine filter keeps the trips loaded by that machine. Overlaps are found among all trips (R5).
 const machineMatch=useMemo(()=>loading?e=>e.machine===loading:null,[loading]);
 const visible=useMemo(()=>machineMatch?entries.filter(machineMatch):entries,[entries,machineMatch]);
 const tabs=<nav className="production-tabs tt-tabs" aria-label="Report view">{[...Object.entries(MODES).map(([key,m])=>[key,m.label]),['overlaps','Overlaps'],['rows','All trip rows']].map(([key,label])=><button key={key} type="button" aria-current={mode===key?'page':undefined} onClick={()=>{setMode(key);stopHourly();setSite('');setSlot(null);setCategory(null);setItem(null);setBand('');setCard('');}}>{label}</button>)}</nav>;
 if(mode==='rows')return <div className="tt-report">{tabs}{rowsView}</div>;
 if(mode==='overlaps')return <div className="tt-report">{tabs}<OverlapSteps entries={entries} matches={machineMatch} filterLabel={loading?'loading machine '+loading:''} ReportSection={ReportSection} dataReady={dataReady} period={period}/></div>;
 const m=MODES[mode],what=mode==='load-unload'?'from loading to unloading':'from unloading to the next loading';
 const sites=summarise(visible,mode,'site');
 const siteEntries=!site?[]:site===EVERY?visible:visible.filter(e=>e.site===site),siteLabel=site===EVERY?'All sites':site;
 const shifts=summarise(siteEntries,mode,'shift'),shiftsListed=band?shifts.rows.filter(r=>r[band]>0):shifts.rows;
 const slotEntries=!slot?[]:slot.key===EVERY?siteEntries:siteEntries.filter(e=>groupKey('shift',e)===slot.key);
 // Step 3: the shift by equipment category; Step 4: the drivers (doors, machines) of the category opened.
 const categories=summarise(slotEntries,mode,'category'),categoriesListed=band?categories.rows.filter(r=>r[band]>0):categories.rows;
 const categoryEntries=!category?[]:category.key===EVERY?slotEntries:slotEntries.filter(e=>e.category===category.key);
 const manySites=site===EVERY;
 const lines=summarise(categoryEntries,mode,group,manySites),listed=band?lines.rows.filter(r=>r[band]>0):lines.rows;
 const itemEntries=!item?[]:item.key===EVERY?categoryEntries:categoryEntries.filter(e=>groupKey(item.group,e,manySites)===item.key);
 const delayed=delayedEntries(itemEntries,mode,band),allDelayed=band?delayedEntries(itemEntries,mode):delayed;
 const cardEntries=card?entries.filter(e=>e.recordId===card):[],cardHead=cardEntries[0];
 const level=!site?1:!slot?2:!category?3:!item?4:!card?5:6;
 const openSite=(row,only='')=>{stopHourly();setSite(row.total?EVERY:row.key);setSlot(null);setCategory(null);setItem(null);setBand(only);setCard('');};
 const openSlot=(row,only=band)=>{setSlot(row.total?{key:EVERY,label:'All dates and shifts'}:{key:row.key,label:day(row.date)+' · '+row.shift});setCategory(null);setItem(null);setBand(only);setCard('');};
 const openCategory=(row,only=band)=>{setCategory(row.total?{key:EVERY,label:'All categories'}:{key:row.key,label:row.category});setItem(null);setBand(only);setCard('');};
 const openItem=(row,only=band)=>{setItem(row.total?{group,key:EVERY,label:'All delays'}:{group,key:row.key,label:itemLabel(group,row)});setBand(only);setCard('');};
 const crumbs=[['All sites',()=>{setSite('');setSlot(null);setCategory(null);setItem(null);setBand('');setCard('');}],...(site?[[siteLabel,()=>{setSlot(null);setCategory(null);setItem(null);setCard('');}]]:[]),...(slot?[[slot.label,()=>{setCategory(null);setItem(null);setCard('');}]]:[]),
  ...(category?[[category.label,()=>{setItem(null);setCard('');}]]:[]),...(item?[[item.label,()=>setCard('')]]:[]),...(card?[[cardHead?.book||'Trip card',null]]:[])];
 const chips=(total,count)=><nav className="tt-chips" aria-label="Delay band">{[['','All over '+DELAY_LIMIT+' min',total],...BANDS.map(b=>[b.key,b.label,count(b.key)]),...(exception?[[EXCEPTION_KEY,EXCEPTION_LABEL,count(EXCEPTION_KEY)]]:[])].map(([key,label,n])=><button key={key||'all'} type="button" className={key?'tt-'+key:''} aria-current={band===key?'page':undefined} onClick={()=>setBand(key)}>{label} · {n}</button>)}</nav>;
 const exceptionLine=t=>!exception?'':t[EXCEPTION_KEY]?` Personalised view: your exception time moved ${t[EXCEPTION_KEY]} ${m.noun}${t[EXCEPTION_KEY]===1?'':'s'} to a lower band.`:` Personalised view: no ${m.noun} here falls in your exception time.`;
 const summaryLine=t=>(t.timed?`${t.over} of ${t.timed} timed ${m.noun}s (${t.percent}%) took more than ${DELAY_LIMIT} minutes ${what}: ${BANDS.map(b=>t[b.key]+' in '+b.label).join(', ')}.${t.notJudged?' '+t.notJudged+' could not be judged'+(t.combined?` (${t.combined} of them ${t.combined===1?'is a row':'are rows'} with several trips written on one line, ${t.combinedTrips} trips in all)`:'')+'.':''}${t.overlapping?` ${t.overlapping} timed trip row${t.overlapping===1?'':'s'} overlap${t.overlapping===1?'s':''} a trip of the same driver or vehicle on another card, in ${t.overlapPairs} overlapping pair${t.overlapPairs===1?'':'s'}${loading?' (the other trip may be outside the loading machine filter)':''}: see Overlaps.`:''}`:`No ${m.noun} with both times written in these dates and filters.`)+exceptionLine(t);
 const withTotal=(rows,total)=>rows.length?[...rows,total]:[];
 // Step 2 is the date by shift table of the OT report: a colour chosen above it keeps only that colour in the boxes.
 const gridBoxes=[...BANDS,...(exception?[{key:EXCEPTION_KEY,label:EXCEPTION_LABEL}]:[])].filter(b=>!band||b.key===band).map(b=>({key:b.key,label:LABELS[b.key],range:b.key===EXCEPTION_KEY?'Exception':bandRange(b),className:'tt-band tt-'+b.key}));
 const shiftGrid=dateShiftGrid(shiftsListed,{sumKeys:['timed','ok',...BANDS.map(b=>b.key),'over','notJudged',EXCEPTION_KEY]});
 const overShare=t=>t.timed?Math.round(t.over/t.timed*1000)/10+'%':'—';
 const shiftDay=[{key:'timed',label:'Day '+m.noun+'s',value:t=>t.timed},{key:'over',label:'Over '+DELAY_LIMIT+' min',sub:'Any colour',value:t=>t.over},{key:'percent',label:'Over '+DELAY_LIMIT+' min %',value:overShare}];
 const shiftExport=dateShiftExport(shiftGrid,{count:r=>r.timed,countLabel:m.unit.toLowerCase(),boxes:gridBoxes,dayColumns:shiftDay});
 const rowClass=r=>r.total?'tt-total':'';
 // Steps stay one below the other; the line that opened the step below it is marked.
 const picked=(r,key)=>key&&(r.total?key===EVERY:r.key===key)?' report-row-picked':'';
 const slotWhere=siteLabel+(slot?' · '+slot.label:''),where=slotWhere+(category?' · '+category.label:'');
 // An exception time is saved for what is on the screen: all sites, one site, or one date and shift.
 const scopeSite=site&&site!==EVERY?exceptionSiteKey(site):'',scopeSlot=slot&&slot.key!==EVERY?slot.key:'';
 const scopeLabel=(scopeSite?site:'All sites')+' · '+(scopeSlot?slot.label:'every date and shift');
 const rulesHere=exceptionRulesFor(personal.rules,scopeSite,scopeSlot);
 const ruleText=r=>r.from+' to '+r.to+(r.reason?' ('+r.reason+')':'');
 const viewTitle=exception?' · Personalised view':'';
 const viewNote=exception?' Personalised view: minutes inside your exception time'+(rulesHere.length?' ('+rulesHere.map(ruleText).join(', ')+')':'')+' are not counted.':'';
 const showView=on=>{savePersonal({...personal,on:on&&personal.rules.length>0});if(!on&&band===EXCEPTION_KEY)setBand('');};
 const addException=event=>{
  event.preventDefault();
  const result=addExceptionRule(personal.rules,{...draft,site:scopeSite,slot:scopeSlot,where:scopeLabel});
  setProblem(result.problem);if(result.problem)return;
  setDraft({from:'',to:'',reason:''});savePersonal({on:true,rules:result.rules});
 };
 const removeException=id=>{const rules=personal.rules.filter(r=>r.id!==id),on=personal.on&&rules.length>0;savePersonal({on,rules});if(!on&&band===EXCEPTION_KEY)setBand('');};
 const exceptionPanel=<section className="tt-exception" aria-label="Exception time">
  <form className="tt-exception-form" onSubmit={addException}>
   <strong title="Blasting, breakfast or any other stop. Minutes of a trip that fall inside this time are not counted as delay. This is your own view; the standard report stays as it is for everyone.">Exception time</strong>
   <label>From<input type="time" value={draft.from} onChange={e=>setDraft({...draft,from:e.target.value})}/></label>
   <label>To<input type="time" value={draft.to} onChange={e=>setDraft({...draft,to:e.target.value})}/></label>
   <label>Reason<input type="text" maxLength={40} placeholder="Blasting, breakfast" value={draft.reason} onChange={e=>setDraft({...draft,reason:e.target.value})}/></label>
   <button type="submit">Add exception time</button>
   <span className="tt-exception-scope">For: <b>{scopeLabel}</b></span>
  </form>
  {problem&&<p className="tt-exception-problem" role="alert">{problem}</p>}
  <div className="tt-exception-foot">
   <div className="tt-view" role="group" aria-label="View">
    <button type="button" aria-pressed={!exception} onClick={()=>showView(false)}>Standard view</button>
    <button type="button" aria-pressed={exception} disabled={!personal.rules.length} title={personal.rules.length?'Count the trips with your exception time left out':'Add an exception time first'} onClick={()=>showView(true)}>Personalised view · exception time left out</button>
   </div>
   {rulesHere.length>0&&<ul className="tt-exception-list" aria-label="Saved exception times">{rulesHere.map(r=><li key={r.id}><span><b>{r.from} to {r.to}</b>{r.reason?' · '+r.reason:''} · {r.where}</span><button type="button" title="Remove this exception time" aria-label={'Remove exception time '+r.from+' to '+r.to+', '+r.where} onClick={()=>removeException(r.id)}>Remove</button></li>)}</ul>}
   <span className="tt-exception-hint">{exception?'Minutes inside your exception time are not counted. Only you see this view.':personal.rules.length?'Showing every trip as written. Press Personalised view to leave your exception time out.':'Enter the time of blasting, breakfast or any stop, so those trips do not show as delays.'}</span>
  </div>
 </section>;
 // One step back: the step before the one on screen, as in the line of steps above the table.
 const back=level>1?crumbs[level-2][1]:null,backTo=level>1?'Back to '+crumbs[level-2][0]:'';
 // Hourly Trip Timing (owner, 2 Dec 2026), Loading → Unloading only: the purple button left of Smart Print in Step 2 turns
 // the shift boxes into choices. One shift: press its box (or a colour, which opens that band). Several: Select multiple
 // shifts, tick them, View selected shifts. Back to shift view returns to Step 2 as it was.
 const hourlyOn=mode==='load-unload';
 const toggleChosen=key=>setChosen(list=>list.includes(key)?list.filter(k=>k!==key):[...list,key]);
 const openHourly=(slots,only='')=>{setHourly({slots,band:only===EXCEPTION_KEY?'':only});setPicking('');setChosen([]);};
 const gridOpen=(r,b)=>picking==='one'?openHourly([r.key],b||band):picking==='many'?toggleChosen(r.key):openSlot(r,b||band);
 const gridOpenAll=()=>picking==='one'?openHourly(shiftsListed.map(r=>r.key),band):picking==='many'?setChosen(chosen.length===shiftsListed.length?[]:shiftsListed.map(r=>r.key)):openSlot(shifts.total);
 const pickCell=(list,where)=>{const r=list[0],on=chosen.includes(r.key);return <label className={'tt-pick'+(on?' is-on':'')}><input type="checkbox" checked={on} onChange={()=>toggleChosen(r.key)} aria-label={(on?'Selected':'Select')+' · '+where}/><span>{on?'Selected':'Select'}</span><small>{r.timed} {m.noun}{r.timed===1?'':'s'}</small></label>;};
 const hourlyButton=hourlyOn?<button type="button" className="tt-hourly-button" aria-pressed={Boolean(picking)} title="See the trips of a shift hour by hour, or compare several shifts" onClick={()=>{setPicking(picking?'':'one');setChosen([]);}}>Hourly Trip Timing</button>:null;
 const hourlyBar=picking?<div className="tt-hourly-bar" role="group" aria-label="Hourly mode">
  <strong>Hourly mode</strong>
  <button type="button" className={picking==='many'?'tt-hourly-button':'tth-plain'} aria-pressed={picking==='many'} onClick={()=>{setPicking(picking==='many'?'one':'many');setChosen([]);}}>Select multiple shifts</button>
  <span>{picking==='one'?'Press a shift, or one of its colours, to see it hour by hour.':'Tick the shifts to compare, on one date or several, then press View selected shifts.'}</span>
  {picking==='many'&&<button type="button" className="tt-hourly-button" disabled={!chosen.length} onClick={()=>openHourly(chosen)}>View {chosen.length} selected shift{chosen.length===1?'':'s'}</button>}
  <button type="button" className="tth-plain" onClick={()=>{setPicking('');setChosen([]);}}>Cancel</button>
 </div>:null;
 if(hourly)return <div className="tt-report">{tabs}
  <nav className="tt-crumbs" aria-label="Steps"><StepBackButton onBack={()=>setHourly(null)} label="Back to shift view"/><button type="button" onClick={()=>{stopHourly();setSite('');setSlot(null);setCategory(null);setItem(null);setBand('');setCard('');}}>All sites</button><span aria-hidden="true">›</span><button type="button" onClick={()=>setHourly(null)}>{siteLabel}</button><span aria-hidden="true">›</span><strong aria-current="step">Hourly Trip Timing</strong></nav>
  <TripTimingHourly entries={siteEntries} slotKeys={hourly.slots} siteLabel={siteLabel} manySites={manySites} period={period} initialBand={hourly.band} exception={exception} viewTitle={viewTitle} viewNote={viewNote}
   ReportSection={ReportSection} dataReady={dataReady} cardColumns={cardColumns} onBack={()=>setHourly(null)}/>
 </div>;
 return <div className="tt-report" ref={step2InView}>{tabs}
  <nav className="tt-crumbs" aria-label="Steps">{back&&<StepBackButton onBack={back} label={backTo}/>}{crumbs.map(([label,go],i)=><React.Fragment key={i}>{i>0&&<span aria-hidden="true">›</span>}{go&&i<crumbs.length-1?<button type="button" onClick={go}>{label}</button>:<strong aria-current="step">{label}</strong>}</React.Fragment>)}</nav>
  {exceptionPanel}
  {<>
   <p className="tt-insight">{summaryLine(sites.total)}</p>
   <ReportSection key={'tt-sites-'+mode+exception} reportKey={'Trip timing sites '+mode} dataReady={dataReady} title={'Step 1 · '+m.label+' · All sites · '+period+viewTitle} category="operations-timing-sites" description={'One line per site. Press a site to see it date by date and shift by shift. Press a coloured number to see only the shifts behind it.'+viewNote}
    rows={withTotal(sites.rows,sites.total)} columns={summaryColumns('site',mode,openSite,exception)} rowKey={r=>r.id} rowClassName={r=>rowClass(r)+picked(r,site)} onRowClick={r=>openSite(r)} emptyMessage="No trip rows in these dates and filters."/>
  </>}
  {level>=2&&<>
   <p className="tt-insight">{summaryLine(shifts.total)}</p>
   {chips(shifts.total.over,key=>shifts.total[key])}
   <ReportSection key={'tt-shifts-'+mode+site+band+exception} reportKey={'Trip timing shifts '+mode} dataReady={dataReady} title={'Step 2 · '+m.label+' · '+siteLabel+' · date by shift · '+period+(band?' · '+LABELS[band]:'')+viewTitle} category="operations-timing-shifts" description={'In each box: '+m.noun+'s timed, then the '+m.noun+'s among them by minutes taken; the minutes of each colour are written above it. Press a box for that shift by equipment category; press a colour for only those. Press All dates for every date together.'+viewNote}
    rows={shiftExport.rows} columns={shiftExport.columns} rowKey={r=>r.id} showSearch={false} recordDateFilter={false} headingControl={hourlyButton}>
    <DateShiftGrid grid={shiftGrid} count={r=>r.timed} countLabel={m.unit} boxes={gridBoxes} dayColumns={shiftDay} onOpen={gridOpen} onOpenAll={gridOpenAll} hint={hourlyBar}
     {...(picking==='many'?{renderCell:pickCell,renderTotal:()=>null}:{})}
     isPicked={r=>picking==='many'?chosen.includes(r.key):!picking&&slot?.key===r.key} pickedBox={picking?'':band} allPicked={!picking&&slot?.key===EVERY} ariaLabel={m.unit+' by date and shift'} emptyMessage={'No '+m.noun+' over '+DELAY_LIMIT+' minutes here.'}/>
   </ReportSection>
  </>}
  {level>=3&&<>
   <p className="tt-insight">{summaryLine(categories.total)}</p>
   {chips(categories.total.over,key=>categories.total[key])}
   <ReportSection key={'tt-categories-'+mode+site+slot.key+band+exception} reportKey={'Trip timing categories '+mode} dataReady={dataReady} title={'Step 3 · '+m.label+' · '+slotWhere+' · by equipment category'+(band?' · '+LABELS[band]:'')+viewTitle} category="operations-timing-categories" description={'One line per equipment category of the vehicles (their group in the Equipment master), worst first. Press a category for its drivers; press a colour for only those.'+viewNote}
    rows={withTotal(categoriesListed,band?{...categories.total,id:'shown-total'}:categories.total)} columns={summaryColumns('category',mode,openCategory,exception)} rowKey={r=>r.id} rowClassName={r=>rowClass(r)+picked(r,category?.key)} onRowClick={r=>openCategory(r)} emptyMessage={'No '+m.noun+' over '+DELAY_LIMIT+' minutes here.'}/>
  </>}
  {level>=4&&<>
   <nav className="tt-subtabs" aria-label="Count by">{Object.entries(GROUPS).map(([key,label])=><button key={key} type="button" aria-current={group===key?'page':undefined} onClick={()=>{setGroup(key);setItem(null);setCard('');}}>{label}</button>)}</nav>
   <p className="tt-insight">{summaryLine(lines.total)}</p>
   {chips(lines.total.over,key=>lines.total[key])}
   <ReportSection key={'tt-lines-'+mode+group+site+slot.key+category.key+band+exception} reportKey={'Trip timing '+group+' '+mode} dataReady={dataReady} title={'Step 4 · '+m.label+' · '+where+' · '+GROUPS[group]+(band?' · '+LABELS[band]:'')+viewTitle} category={'operations-timing-'+group} description={'One line per '+(group==='driver'?'driver':group==='door'?'door number':'loading machine')+', worst first, with every band against the name. Press a line to see its delayed '+m.noun+'s.'+viewNote}
    rows={withTotal(listed,band?{...lines.total,id:'shown-total'}:lines.total)} columns={summaryColumns(group,mode,openItem,exception,manySites)} rowKey={r=>r.id} rowClassName={r=>rowClass(r)+(item?.group===group?picked(r,item.key):'')} onRowClick={r=>openItem(r)} emptyMessage={'No '+m.noun+' over '+DELAY_LIMIT+' minutes here.'}/>
  </>}
  {level>=5&&<>
   {chips(allDelayed.length,key=>key===EXCEPTION_KEY?delayedEntries(itemEntries,mode,EXCEPTION_KEY).length:allDelayed.filter(e=>e[mode].band===key).length)}
   <ReportSection key={'tt-delayed-'+mode+item.group+item.key+slot.key+category.key+band+exception} reportKey={'Trip timing delayed '+mode+(item.group==='driver'&&item.key!==EVERY?'':' with driver')} dataReady={dataReady} title={'Step 5 · '+m.label+' · '+item.label+' · '+where+(band?' · '+LABELS[band]:'')+viewTitle} category="operations-timing-delayed" description={(band===EXCEPTION_KEY?'Every '+m.noun+' your exception time moved to a lower band, newest first.':'Every '+m.noun+' over '+DELAY_LIMIT+' minutes, newest first.')+' Press a line to see the full trip card.'+viewNote}
    rows={delayed} columns={delayedColumns(mode,item.group!=='driver'||item.key===EVERY,exception,manySites)} rowKey={e=>e.id} rowClassName={e=>card&&e.recordId===card?'report-row-picked':''} onRowClick={e=>setCard(e.recordId)} emptyMessage={'No '+m.noun+' in this band.'}/>
  </>}
  {level>=6&&cardHead&&<ReportSection key={'tt-card-'+card+exception} reportKey="Trip timing card" dataReady={dataReady} showSearch={false} title={'Step 6 · Trip card '+cardHead.book+viewTitle} category="operations-timing-card" description={`${cardHead.site} · ${day(cardHead.date)} · ${cardHead.shift} · Door ${cardHead.door} · ${cardHead.driver||'Name not recorded'} · ${cardHead.caliberId||'ID not recorded'} · every trip row of this card with both timings`}
   rows={cardEntries} columns={cardColumns} rowKey={e=>e.id} emptyMessage="No trip rows on this card."/>}
  <details className="tt-notes"><summary>How this report counts</summary><ul>
   <li>Loading → Unloading is the unloading time minus the loading time of the same trip row.</li>
   <li>Unloading → next Loading is the loading time of a trip row minus the unloading time of the row above it on the same card. The first trip of a card has no gap and is not counted.</li>
   <li>{DELAY_LIMIT} minutes or less is not a delay. Blue is more than {DELAY_LIMIT} and up to 20 minutes, orange is more than 20 and up to 30, red is more than 30.</li>
   <li>Date and shift are the Book Date and the shift saved on the card.</li>
   <li>Not judged: a time is not written, the card was saved without times, or the time works out longer than a shift, or a trip's unloading time comes after the next trip's loading time on the same card, or a trip's loading time comes before the trip above it unloaded (a misread or wrongly written time: check the card). These are never counted as delays.</li>
   <li>A row that carries several trips on one line (Trips more than 1) is not timed: its loading and unloading times are the span of all its trips with the gaps between them, and the time of each trip is not known. It is counted under Not judged, and the line above the table says how many such rows there are. The gaps before and after it are judged as usual.</li>
   <li>Times that cross 12 at night are counted forward. Tea and meal breaks are not removed in the Standard view.</li>
   <li>Exception time (Personalised view): enter the time of blasting, breakfast or any other stop. The minutes of a trip or gap that fall inside that time are not counted, and the band is judged on the minutes left. Example: exception time 06:00 to 07:00; a trip loaded at 05:50 and unloaded at 06:45 is 55 minutes as written, 45 of them inside the exception time, so it counts as 10 minutes. “Exception given” is the number of {m.noun}s that moved to a lower band this way.</li>
   <li>An exception time applies to what was on the screen when it was added: all sites, one site, or one date and shift. It is kept for your login on this device. Other users, and the Standard view, always show every trip as written.</li>
   <li>A delay is counted against the driver named on the card and the loading machine written on the row being loaded. A driver is counted once by the number of the Employee ID (CMPL, CMLL and the bare number are one person), even when the name is spelt differently on two cards; a shared dummy ID (CMLL, CMPL or the bare number, e.g. 8856) and a card with no ID are counted by ID and name, and such a card with no name is a driver of its own, so different temporary drivers are never joined.</li>
   <li>Equipment category is the group of the card's vehicle in the Equipment master (the same names as OT & Multiple Duties). A vehicle not found in the master is counted under “Group missing in master”.</li>
  </ul></details>
 </div>;
}

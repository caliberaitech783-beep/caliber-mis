import React,{useMemo,useState} from 'react';
import {BAND_LABELS,DELAY_LIMIT,entryRemark} from '../shared/trip-timing-report.mjs';
import {hourlyModel,entriesAt,placeButtons,slotButtons,slotRows,placeLabel,hourOfKey,BAND_FILTERS,bandFilterLabel,matchesBand,equipmentRows,equipmentKey,hourlyTrips,hourText,MODE} from '../shared/trip-timing-hourly.mjs';

// Hourly Trip Timing (owner's brief, 2 Dec 2026): the Loading → Unloading trips of the shifts picked in Step 2, hour by
// hour from the start of each shift. Step A: the hour and the shifts, one line per shift with its own clock range. Step B:
// the trips of that hour by vehicle, by loading machine, or one by one. Step C: the trips behind one count. Step D: the
// card. The steps stay one under the other, as in the report.
const blank=v=>v===null||v===undefined||v==='';
const column=(key,label,value,render)=>({key,label,value:value||(r=>blank(r[key])?'—':r[key]),...(render?{render}:{})});
const day=date=>/^\d{4}-\d{2}-\d{2}/.test(String(date))?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):date;
const pill=(band,text)=>band&&band!=='ok'?<span className={'tt-band tt-'+band}>{text}</span>:text;
const BAND_CLASS={ok:'',b1:'tt-b1',b2:'tt-b2',b3:'tt-b3',b12:'tt-b12',notJudged:'tt-nj'};
const STEP_B_TABS=[['trips','Trips'],['vehicle','Vehicles'],['machine','Excavators / loading machines']];
const noun=n=>n===1?'trip':'trips';

// A count that opens its trips: a button when there is something behind it.
const countButton=(n,band,onPick,title)=>n>0&&onPick?<button type="button" className={'tt-band tth-count '+(BAND_CLASS[band]??'')} title={title} onClick={e=>{e.stopPropagation();onPick();}}>{n}</button>:n;

export default function TripTimingHourly({entries=[],slotKeys=[],siteLabel='',manySites=false,period='',initialBand='',exception=false,viewTitle='',viewNote='',ReportSection,dataReady=true,cardColumns=[],onBack}){
 const model=useMemo(()=>hourlyModel(entries,slotKeys),[entries,slotKeys]);
 const [place,setPlace]=useState(''),[slotKey,setSlotKey]=useState('');
 // Step B opens at once when Step 2's colour opened this view, with that band chosen.
 const [band,setBand]=useState(initialBand),[detail,setDetail]=useState(Boolean(initialBand)),[tab,setTab]=useState('trips');
 const [pick,setPick]=useState(null),[card,setCard]=useState('');
 const hours=placeButtons(model,slotKey),slots=slotButtons(model,place);
 const slotLabel=slotKey?slots.find(s=>s.key===slotKey)?.label||'':'';
 const shiftsWord=model.slots.length===1?slotButtons(model)[1]?.label||'1 shift':model.slots.length+' shifts';
 const hour=hourOfKey(place),hereLabel=placeLabel(place);
 const where=siteLabel+' · '+(slotLabel||shiftsWord);
 const list=useMemo(()=>entriesAt(model,place,slotKey),[model,place,slotKey]);
 const summary=slotRows(model,place,slotKey);
 const open=(nextBand,nextSlot=slotKey)=>{setSlotKey(nextSlot);setBand(nextBand);setDetail(true);setPick(null);setCard('');};
 const choosePlace=key=>{setPlace(key);setPick(null);setCard('');};
 const chooseSlot=key=>{setSlotKey(key);setPick(null);setCard('');};

 // Step A: one line per shift picked, in the hour chosen.
 const bandCell=key=>column(key,BAND_LABELS[key]||bandFilterLabel(key),null,r=>r.beyond?'—':countButton(r[key],key,()=>open(key,r.total?slotKey:r.key),'Show the '+bandFilterLabel(key)+' trips'));
 const summaryColumns=[column('label','Duty date and shift'),column('clock',hour?hereLabel+' clock time (IST)':place?'Hours':'Shift hours (IST)'),
  column('timed','Timed trips',r=>r.beyond?'—':r.timed,r=>r.beyond?'—':countButton(r.timed,'',()=>open('',r.total?slotKey:r.key),'Show the timed trips')),
  bandCell('ok'),bandCell('b1'),bandCell('b2'),bandCell('b3'),
  column('percent','% over '+DELAY_LIMIT+' min',r=>r.beyond||blank(r.percent)?'—':r.percent+'%'),
  column('driverCount','Drivers',r=>r.beyond?'—':r.driverCount),
  column('notJudged','Not judged',r=>r.beyond?'—':r.notJudged,r=>r.beyond?'—':countButton(r.notJudged,'notJudged',()=>open('notJudged',r.total?slotKey:r.key),'Show the rows that could not be judged'))];
 const summaryRows=summary.rows.length>1?[...summary.rows,summary.total]:summary.rows;
 const timedHere=summary.total.timed;
 const controls=<div className="tth-controls">
  <nav className="tt-subtabs tth-hours" aria-label="Hour of the shift">{hours.map(b=><button key={b.key||'all'} type="button" aria-current={place===b.key?'page':undefined} onClick={()=>choosePlace(b.key)}>{b.label} <b>{b.count}</b></button>)}</nav>
  <nav className="tt-subtabs tth-slots" aria-label="Shift">{slots.map(s=><button key={s.key||'all'} type="button" aria-current={slotKey===s.key?'page':undefined} onClick={()=>chooseSlot(s.key)}>{s.label} <b>{s.count}</b></button>)}</nav>
  <div className="tth-open">
   <strong>{hereLabel}</strong>
   <button type="button" className="tt-hourly-button" aria-pressed={detail&&!band} onClick={()=>open('')}>{timedHere} timed {noun(timedHere)} →</button>
   <span>{model.slots.length===1?'1 shift selected':model.slots.length+' shifts selected'}</span>
  </div>
  <nav className="tt-chips" aria-label="Delay band">{['ok','b1','b2','b3'].map(key=><button key={key} type="button" className={BAND_CLASS[key]} aria-current={detail&&band===key?'page':undefined} onClick={()=>open(key)}>{bandFilterLabel(key)} · {summary.total[key]}</button>)}</nav>
 </div>;
 const insight=summary.total.timed||summary.total.notJudged
  ?`${hereLabel}${slotLabel?' · '+slotLabel:''}: ${summary.total.over} of ${summary.total.timed} timed trips (${summary.total.percent??0}%) took more than ${DELAY_LIMIT} minutes from loading to unloading: ${summary.total.b1} in ${DELAY_LIMIT}–20 min, ${summary.total.b2} in 20–30 min, ${summary.total.b3} in 30+ min.${summary.total.notJudged?' '+summary.total.notJudged+' could not be judged.':''} A trip is counted in the hour of its loading time.`
  :`No trip was loaded in ${hereLabel.toLowerCase()} of these shifts.`;

 // Step B: the trips of the hour by vehicle, by loading machine, or one by one, with the band chosen.
 const bandTitle=band?' · '+bandFilterLabel(band):'';
 const bandCounts=Object.fromEntries(BAND_FILTERS.map(b=>[b.key,list.filter(e=>matchesBand(e,b.key)).length]));
 const equipment=tab==='trips'?null:equipmentRows(list,tab);
 const equipmentWord=tab==='vehicle'?'Vehicle':'Excavator / loading machine';
 const openPick=(row,key)=>{setPick({by:tab,key:row.key,label:row.label,band:key});setCard('');};
 const equipmentCell=key=>column(key,bandFilterLabel(key),null,r=>countButton(r[key],key,r.total?null:()=>openPick(r,key),'Show these trips'));
 const equipmentColumns=[column('label',equipmentWord),...(manySites&&tab==='vehicle'?[column('site','Site')]:[]),
  ...(band?[column('inBand',bandFilterLabel(band)+' (chosen)',r=>r[band==='notJudged'?'notJudged':band]??0,r=>countButton(r[band]??0,band,r.total?null:()=>openPick(r,band),'Show these trips'))]:[]),
  column('timed','Timed trips',null,r=>countButton(r.timed,'',r.total?null:()=>openPick(r,''),'Show the timed trips')),
  equipmentCell('ok'),equipmentCell('b1'),equipmentCell('b2'),equipmentCell('b3'),equipmentCell('b12'),equipmentCell('notJudged'),column('longest','Longest (min)')];
 const tripColumns=[...(manySites?[column('site','Site')]:[]),column('date','Duty date',e=>day(e.date)),column('shift','Shift'),column('hour','Hour',e=>hourText(e)),
  column('driver','Driver',e=>e.driver||'Name not recorded'),column('caliberId','Caliber ID',e=>e.caliberId||'ID not recorded'),column('door','Vehicle door no.'),column('machine','Excavator / loading machine'),
  column('loadingTime','Loading time'),column('unloadingTime','Unloading time'),
  ...(exception
   ?[column('rawMinutes','Recorded (min)',e=>blank(e[MODE].rawMinutes)?'—':e[MODE].rawMinutes),column('minutes','Adjusted (min)',e=>blank(e[MODE].minutes)?'—':e[MODE].minutes,e=>pill(e[MODE].band,blank(e[MODE].minutes)?'—':e[MODE].minutes))]
   :[column('minutes','Minutes',e=>blank(e[MODE].minutes)?'—':e[MODE].minutes,e=>pill(e[MODE].band,blank(e[MODE].minutes)?'—':e[MODE].minutes))]),
  column('band','Band',e=>e[MODE].band?BAND_LABELS[e[MODE].band]:'Not judged',e=>e[MODE].band?pill(e[MODE].band,BAND_LABELS[e[MODE].band]):'Not judged'),
  column('book','Saved card'),column('remark','Remark',e=>entryRemark(e)||'—')];
 const trips=tab==='trips'?hourlyTrips(list,band):[];
 const stepB=<div className="tth-controls">
  <nav className="tt-subtabs" aria-label="Count by">{STEP_B_TABS.map(([key,label])=><button key={key} type="button" aria-current={tab===key?'page':undefined} onClick={()=>{setTab(key);setPick(null);setCard('');}}>{label}</button>)}</nav>
  <nav className="tt-chips" aria-label="Band">{BAND_FILTERS.map(b=><button key={b.key||'all'} type="button" className={BAND_CLASS[b.key]||''} aria-current={band===b.key?'page':undefined} onClick={()=>{setBand(b.key);setPick(null);setCard('');}}>{b.label} · {bandCounts[b.key]}</button>)}</nav>
 </div>;

 // Step C: the trips behind one vehicle's or machine's count.
 const picked=pick?hourlyTrips(list.filter(e=>equipmentKey(pick.by,e)===pick.key),pick.band):[];
 const cardRows=card?entries.filter(e=>e.recordId===card):[],cardHead=cardRows[0];
 const rowPicked=e=>card&&e.recordId===card?'report-row-picked':'';
 return <div className="tth">
  <ReportSection key={'tth-hours'+place+slotKey} reportKey="Hourly trip timing" dataReady={dataReady} showSearch={false} recordDateFilter={false}
   title={'Hourly Trip Timing · Loading → Unloading · '+where+' · '+hereLabel+' · '+period+viewTitle} category="operations-timing-hourly"
   description={'Hour 1 is the first hour after each shift starts, so shifts that start at different times are compared at the same hour, each with its own clock. Press a number to see its trips.'+viewNote}
   headingControl={<button type="button" className="tth-back" onClick={onBack}>← Back to shift view</button>}
   controls={<>{controls}<p className="tt-insight">{insight}</p></>}
   rows={summaryRows} columns={summaryColumns} rowKey={r=>r.id} rowClassName={r=>r.total?'tt-total':''} isTotalRow={r=>Boolean(r.total)} emptyMessage="No shift selected."/>
  {detail&&<ReportSection key={'tth-detail'+tab+band+place+slotKey} reportKey={'Hourly trip timing '+tab} dataReady={dataReady} showSearch={tab==='trips'} recordDateFilter={false}
   title={hereLabel+' / Timed trips · '+STEP_B_TABS.find(t=>t[0]===tab)[1]+' · '+where+bandTitle+viewTitle} category="operations-timing-hourly-detail"
   description={(tab==='trips'?'Every trip row of '+hereLabel.toLowerCase()+(band?' in '+bandFilterLabel(band):'')+', in the order of the shift. Press a trip to see its saved card.':'One line per '+(tab==='vehicle'?'vehicle':'excavator or loading machine')+', worst first, with every band; the lines add up to the timed trips. Press a count to see its trips.')+(band==='b12'?' '+DELAY_LIMIT+'–30 min is over '+DELAY_LIMIT+' through 30 minutes: '+DELAY_LIMIT+'–20 and 20–30 together.':'')+viewNote}
   controls={stepB}
   rows={tab==='trips'?trips:[...equipment.rows,...(equipment.rows.length?[equipment.total]:[])]} columns={tab==='trips'?tripColumns:equipmentColumns}
   rowKey={r=>r.id} rowClassName={r=>r.total?'tt-total':tab==='trips'?rowPicked(r):pick?.key===r.key&&pick?.by===tab?'report-row-picked':''}
   onRowClick={tab==='trips'?e=>setCard(e.recordId):null} isTotalRow={r=>Boolean(r.total)} emptyMessage={'No trip here'+(band?' in '+bandFilterLabel(band):'')+'.'}/>}
  {detail&&pick&&tab===pick.by&&<ReportSection key={'tth-pick'+pick.by+pick.key+pick.band} reportKey="Hourly trip timing matching trips" dataReady={dataReady} showSearch={false} recordDateFilter={false}
   title={pick.label+' / '+bandFilterLabel(pick.band)+' / '+picked.length+' matching '+noun(picked.length)+' · '+hereLabel+' · '+where+viewTitle} category="operations-timing-hourly-trips"
   description="The trips behind the count, with the vehicle and the excavator or loading machine on every line. Press a trip to see its saved card."
   rows={picked} columns={tripColumns} rowKey={e=>e.id} rowClassName={rowPicked} onRowClick={e=>setCard(e.recordId)} emptyMessage="No trip here."/>}
  {card&&cardHead&&<ReportSection key={'tth-card'+card} reportKey="Hourly trip timing card" dataReady={dataReady} showSearch={false} recordDateFilter={false}
   title={'Trip card '+cardHead.book+viewTitle} category="operations-timing-card"
   description={`${cardHead.site} · ${day(cardHead.date)} · ${cardHead.shift} · Door ${cardHead.door} · ${cardHead.driver||'Name not recorded'} · ${cardHead.caliberId||'ID not recorded'} · every trip row of this card with both timings`}
   rows={cardRows} columns={cardColumns} rowKey={e=>e.id} emptyMessage="No trip rows on this card."/>}
  <details className="tt-notes"><summary>How the hourly view counts</summary><ul>
   <li>Hours are counted from the start of each shift as saved for the site, date and shift (else the start of Shift I, II or III): with a 05:00 start, Hour 2 is 06:00–07:00; with a 21:00 start, Hour 2 is 22:00–23:00. A shorter final hour ends with the shift. A night shift stays under its duty date; an hour after 12 at night says “next day”.</li>
   <li>A trip is counted once, in the hour of its loading time. The first minute of an hour belongs to it and the last to the next hour. Example: loaded 06:55, unloaded 07:13 on a 05:00 shift is an 18-minute trip of Hour 2, in {DELAY_LIMIT}–20 min.</li>
   <li>Outside scheduled hours: loaded up to an hour before the shift started or up to two hours after it ended. Hour unverified: the card has no shift start, or the loading time is not written or fits the shift neither way.</li>
   <li>The bands are the report's own: within {DELAY_LIMIT} min includes exactly {DELAY_LIMIT}; {DELAY_LIMIT}–30 min is over {DELAY_LIMIT} through 30; 30+ is over 30. Not judged rows are counted in their hour too, never as delays.</li>
   <li>Every hour, with Outside scheduled hours and Hour unverified, adds up to the shift's totals in Step 2. A shift shorter than the hour chosen shows a dash.</li>
  </ul></details>
 </div>;
}

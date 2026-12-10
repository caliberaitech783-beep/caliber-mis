import React,{useMemo,useState} from 'react';
import {StepBackButton} from './step-back.jsx';
import {MARK_BANDS,PARTS,TYPE_LABELS,LIST_SIZE,MIN_SHIFTS,MIN_COMPARED,MIN_POSSIBLE,SHIFT_GRACE,MERGED_TIPPERS,performers,rankedLists,categoryLines,siteLines,minShiftsFor,rangeDays} from '../shared/performance-marks-report.mjs';
import {siteLabels,DELAY_LIMIT} from '../shared/trip-timing-report.mjs';
import {IDLE_LIMIT} from '../shared/loading-machine-report.mjs';
import './trip-timing-report.css';
import './performance-marks-report.css';

// Performers · Marks out of 100 (owner, 10 Dec 2026: "1) select site 2) from date to date 3) then show category ... we need
// to cover all in ours like dozer and grader all 4) then upon clicking any category then top 200 good and top 200 bad
// perfomers in each category"; Dashboard Sr 10). Step 1 the sites, Step 2 the dates, Step 3 every equipment category of the
// site, Step 4 the good and the bad performers of the category pressed, Step 5 how one person's marks were judged.
// It reads the same download as Loading Equipment-wise Report (Chart) and asks the server nothing more; the marks are
// worked out by rule in shared/performance-marks-report.mjs.
const blank=v=>v===null||v===undefined||v==='';
const day=date=>/^\d{4}-\d{2}-\d{2}/.test(String(date))?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(0,4):date;
const column=(key,label,value,render,sortBy)=>({key,label,value:value||(r=>blank(r[key])?'—':r[key]),...(render?{render}:{}),...(sortBy?{sortValue:sortBy}:{})});
const isTotal=r=>Boolean(r.total);
export const marksText=marks=>blank(marks)?'—':Number(marks).toFixed(1);
const MarksBox=({marks,band})=>blank(marks)?'—':<span className={'pm-marks pm-'+band}>{marksText(marks)}</span>;
const bandOf=marks=>blank(marks)?'':MARK_BANDS.find(b=>marks>=b.from).key;
const bandColumns=MARK_BANDS.map(b=>column(b.key,b.label,r=>r[b.key],r=>r[b.key]?<span className={'pm-count pm-'+b.key}>{r[b.key]}</span>:0));
const averageColumn=column('average','Average marks',r=>marksText(r.average),r=><MarksBox marks={r.average} band={bandOf(r.average)}/>,r=>r.average??-1);
// The keys stay clear of the table's own duration sort (src/duration-sort.mjs: "hours", "days").
export const siteColumns=[column('site','Site'),column('categories','Equipment categories'),column('machines','Machines'),column('people','People'),column('ranked','Ranked'),column('notRanked','Not ranked'),averageColumn,...bandColumns];
export const categoryColumns=[column('category','Equipment category'),column('judgedOn','How it is judged',r=>TYPE_LABELS[r.type]||'—'),column('machines','Machines'),column('people','People'),column('ranked','Ranked'),column('notRanked','Not ranked'),averageColumn,...bandColumns];
const partOf=(line,key)=>line.parts.find(p=>p.key===key);
const earnedText=p=>!p||p.earned===null?'Not judged':p.earned.toFixed(1);
export const performerColumns=(type,{reason=false}={})=>[
 column('rank','Rank',l=>l.rank??'—',l=>l.rank?<span className={'pm-rank pm-'+l.band}>{l.rank}</span>:'—',l=>l.rank??99999),
 column('caliberId','Caliber ID'),column('name','Name'),column('doorNos','Door no.',l=>l.doors.join(', ')),column('shifts','Shifts'),
 column('marks','Marks out of 100',l=>marksText(l.marks),l=><MarksBox marks={l.marks} band={l.band}/>,l=>l.marks??-1),
 ...(PARTS[type]||[]).map(part=>column('part-'+part.key,part.short+' ('+part.outOf+')',l=>earnedText(partOf(l,part.key)),null,l=>partOf(l,part.key)?.earned??-1)),
 ...(reason?[column('reason','Why not ranked')]:[])];
export const makeUpColumns=[column('label','What is judged'),column('text','What the cards show'),
 column('share','Result',p=>p.total?'':p.value===null?'Not judged':Math.round(p.value*100)+'%',null,p=>p.value??-1),
 column('earned','Marks earned',p=>p.earned===null?'—':p.earned.toFixed(1),null,p=>p.earned??-1),column('outOf','Out of',p=>p.value===null&&!p.total?'Left out':p.outOf)];
const yesNo=(flag,bad,good)=>flag===null||flag===undefined?'—':flag?bad:good;
const startColumn=column('started','Start',c=>yesNo(c.late,'Late','On time'),c=>c.late?<span className="pm-count pm-m0">Late</span>:yesNo(c.late,'Late','On time'));
const finishColumn=column('finished','Finish',c=>yesNo(c.early,'Early','On time'),c=>c.early?<span className="pm-count pm-m0">Early</span>:yesNo(c.early,'Early','On time'));
// Whose breakdown figure it is: a tipper's from Pulse, a loading machine's from Pulse and its ELB card, the others' from the card.
const bdColumn=label=>column('inBd',label,c=>c.bdMinutes>0?Math.round(c.bdMinutes):'—',null,c=>c.bdMinutes||0);
const cardHead=[column('date','Date',c=>day(c.date),null,c=>c.date),column('shift','Shift'),column('door','Door no.')];
export const cardColumns={
 trips:[...cardHead,column('book','Trip card'),column('trips','Trips'),column('best','Best of the same shift',c=>c.best??'Not compared'),
  column('slow','Trips above '+DELAY_LIMIT+' min'),column('slowGaps','Gaps above '+DELAY_LIMIT+' min'),startColumn,finishColumn,bdColumn('In BD (Pulse), min')],
 loading:[...cardHead,column('machine','Machine'),column('trips','Trips loaded'),column('loadings','Loadings timed',c=>c.loadings??'—'),column('stops','Idle stops above '+IDLE_LIMIT+' min',c=>c.stops??'—'),
  column('kept','Stops that kept a tipper waiting',c=>c.kept??'—'),column('hoursWorked','Hours worked',c=>c.hours??'—',null,c=>c.hours??-1),column('hoursAvailable','Hours available',c=>c.available??'—',null,c=>c.available??-1),
  column('first','First loading',c=>c.first||'—'),column('last','Last loading',c=>c.last||'—'),startColumn,finishColumn,bdColumn('In BD (Pulse + ELB), min')],
 hours:[...cardHead,column('machine','Machine'),column('book','Log book'),column('hoursWorked','Hours worked',c=>c.hours??'—',null,c=>c.hours??-1),column('hoursAvailable','Hours available',c=>c.available??'—',null,c=>c.available??-1),column('status','Shift status'),bdColumn('BD on the card, min')]};
const dateColumns=[column('date','Date',r=>r.total?'All dates':day(r.date),null,r=>r.date),column('cards','Cards saved'),column('people','People on the cards'),column('slots','Shifts with a card')];

// One line per date of the site with cards, so that a date not yet entered is seen before its marks are read.
export function dateLines(records,site){
 const nameOf=siteLabels(records),byDate=new Map(),everyone=new Set(),everySlot=new Set();let cards=0;
 for(const r of records){
  if(nameOf(r.location)!==site)continue;
  if(!byDate.has(r.bookDate))byDate.set(r.bookDate,{id:'date:'+r.bookDate,date:r.bookDate,cards:0,people:new Set(),slots:new Set()});
  const line=byDate.get(r.bookDate),who=String(r.caliberId||r.employeeName||'').trim().toUpperCase();
  line.cards++;cards++;if(who){line.people.add(who);everyone.add(who);}line.slots.add(r.shiftName||'');everySlot.add(r.bookDate+'|'+(r.shiftName||''));
 }
 const rows=[...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(l=>({...l,people:l.people.size,slots:l.slots.size}));
 return {rows,total:{id:'date:total',total:true,date:'',cards,people:everyone.size,slots:everySlot.size}};
}

// Step 2: the dates the marks are worked out for, inside the dates the page has read.
export function DatePick({from,to,loadedFrom,loadedTo,onChange}){
 const days=rangeDays(from,to),whole=from===loadedFrom&&to===loadedTo;
 return <div className="pm-dates">
  <label>From date<input type="date" value={from} min={loadedFrom} max={to||loadedTo} onChange={e=>e.target.value&&onChange({from:e.target.value,to})}/></label>
  <label>To date<input type="date" value={to} min={from||loadedFrom} max={loadedTo} onChange={e=>e.target.value&&onChange({from,to:e.target.value})}/></label>
  {!whole&&<button type="button" className="secondary-button" onClick={()=>onChange({from:loadedFrom,to:loadedTo})}>All dates read ({day(loadedFrom)} to {day(loadedTo)})</button>}
  <span className="pm-dates-note">{days||0} {days===1?'date':'dates'} · a person is ranked with {minShiftsFor(days)} {minShiftsFor(days)===1?'shift':'shifts'} or more in them. For other dates, change the From and To dates at the top of the page.</span>
 </div>;
}

export default function PerformanceMarksReport({records=[],assets=[],pulseBreakdowns=null,pulseBreakdownsError='',tripExceptions=[],filters={},period='',ReportSection,dataReady=true,initial=null}){
 const loadedFrom=filters.from||'',loadedTo=filters.to||'',loaded=loadedFrom+'|'+loadedTo;
 const [kept,setKept]=useState(()=>({loaded,from:loadedFrom,to:loadedTo,site:'',category:'',person:'',...(initial||{})}));
 // Other dates read at the top of the page start the report again at Step 1.
 const open=kept.loaded===loaded?kept:{loaded,from:loadedFrom,to:loadedTo,site:'',category:'',person:''};
 const set=patch=>setKept({...open,...patch});
 const {from,to}=open;
 // The marks are worked out from every card of every site at once. A card the rules cannot read must not take the
 // dashboard down with it: the screen says so in a line and shows no marks (the report went live without a trial on real cards).
 const worked=useMemo(()=>{
  try{const inDates=records.filter(r=>(!from||r.bookDate>=from)&&(!to||r.bookDate<=to));return {inDates,lines:performers(inDates,{assets,pulseBreakdowns,tripExceptions,from,to}),failed:''};}
  catch(error){return {inDates:[],lines:[],failed:String(error?.message||error)};}
 },[records,assets,pulseBreakdowns,tripExceptions,from,to]);
 const {inDates,lines,failed}=worked;
 const sites=useMemo(()=>siteLines(lines),[lines]);
 // A login of one site, or a Site filter at the top, leaves one site: it opens by itself.
 const site=open.site||(sites.rows.length===1?sites.rows[0].site:'');
 const siteList=useMemo(()=>site?lines.filter(l=>l.site===site):[],[lines,site]);
 const dates=useMemo(()=>site?dateLines(inDates,site):{rows:[],total:null},[inDates,site]);
 const categories=useMemo(()=>categoryLines(siteList),[siteList]);
 const category=open.category&&categories.rows.some(r=>r.category===open.category)?open.category:'';
 const categoryLine=category?categories.rows.find(r=>r.category===category):null;
 const lists=useMemo(()=>category?rankedLists(siteList.filter(l=>l.category===category)):null,[siteList,category]);
 const person=category&&open.person?siteList.find(l=>l.id===open.person&&l.category===category)||null:null;
 const dated=day(from)+' to '+day(to),type=categoryLine?.type||'hours';
 const crumbs=[['All sites',()=>set({site:'',category:'',person:''})],...(site?[[site,()=>set({category:'',person:''})]]:[]),...(category?[[category,()=>set({person:''})]]:[]),...(person?[[person.name,null]]:[])];
 const back=crumbs.length>1?crumbs.at(-2)[1]:null,backTo=crumbs.length>1?'Back to '+crumbs.at(-2)[0]:'';
 const lineClass=(row,key)=>row.total?'tt-total':key&&row.key===key?'report-row-picked':'';
 const openPerson=line=>set({person:line.id});
 const listRow=l=>(person?.id===l.id?'report-row-picked':'');
 const makeUp=person?[...person.parts,{key:'total',total:true,label:'Marks out of 100',text:`${person.earned.toFixed(1)} marks earned of the ${person.possible} that could be judged`,value:person.possible?person.earned/person.possible:null,earned:person.marks,outOf:100}]:[];
 const cut=lists&&lists.ranked<LIST_SIZE*2;
 return <div className="tt-report pm-report">
  <nav className="tt-crumbs" aria-label="Steps">{back&&<StepBackButton onBack={back} label={backTo}/>}{crumbs.map(([label,go],i)=><React.Fragment key={i}>{i>0&&<span aria-hidden="true">›</span>}{go&&i<crumbs.length-1?<button type="button" onClick={go}>{label}</button>:<strong aria-current="step">{label}</strong>}</React.Fragment>)}</nav>
  {pulseBreakdownsError&&<p className="tt-insight" role="status">Pulse could not be read just now ({pulseBreakdownsError}). Breakdowns of tippers are not taken out of these marks, and the machines use the breakdowns copied onto their ELB cards; press Refresh to read Pulse again.</p>}
  {failed&&<p role="alert">The marks could not be worked out ({failed}). Press Refresh; if it stays, tell the MIS team.</p>}
  <p className="tt-insight">Press a site, choose the dates, then press an equipment category: the report lists its best and its worst performers with marks out of 100. Press a person to see how the marks were judged.</p>
  <ReportSection key="pm-sites" reportKey="Marks sites" dataReady={dataReady} title={'Step 1 · Marks out of 100 · All sites · '+dated} category="operations-marks-sites" description={'One line per site: its people on the cards of '+dated+', how many are ranked, their average marks and how many stand in each band. People are ranked inside their own site and equipment category only. Press a site.'}
   rows={sites.rows.length?[...sites.rows,sites.total]:[]} columns={siteColumns} rowKey={r=>r.id} rowClassName={r=>lineClass(r,site)} isTotalRow={isTotal} onRowClick={r=>{if(!r.total)set({site:r.site,category:'',person:''});}} emptyMessage="No card with a driver or an operator in these dates and filters."/>
  {site&&<ReportSection key={'pm-dates-'+site} reportKey="Marks dates" dataReady={dataReady} showSearch={false} recordDateFilter={false} title={'Step 2 · Dates · '+site+' · '+dated} category="operations-marks-dates" description="The marks are worked out from the cards of these dates. One line per date with cards: a date still being entered has few cards, and its marks change when the rest are saved."
   controls={<DatePick from={from} to={to} loadedFrom={loadedFrom} loadedTo={loadedTo} onChange={range=>set({...range,category:'',person:''})}/>}
   rows={dates.rows.length?[...dates.rows,dates.total]:[]} columns={dateColumns} rowKey={r=>r.id} rowClassName={r=>r.total?'tt-total':''} isTotalRow={isTotal} emptyMessage="No card of this site in these dates."/>}
  {site&&<ReportSection key={'pm-categories-'+site} reportKey="Marks categories" dataReady={dataReady} showSearch={false} recordDateFilter={false} title={'Step 3 · Equipment categories · '+site+' · '+dated} category="operations-marks-categories" description={'One line per equipment category of the Equipment master with a card in the dates. Volvo and Scania tippers are one category ('+MERGED_TIPPERS+'). Press a category to see its top '+LIST_SIZE+' good and top '+LIST_SIZE+' bad performers.'}
   rows={categories.rows.length?[...categories.rows,categories.total]:[]} columns={categoryColumns} rowKey={r=>r.id} rowClassName={r=>lineClass(r,category)} isTotalRow={isTotal} onRowClick={r=>{if(!r.total)set({category:r.category,person:''});}} emptyMessage="No card with a driver or an operator at this site in these dates."/>}
  {lists&&<>
   <p className="tt-insight">{category} · {site}: {lists.ranked} of {categoryLine.people} people are ranked{lists.notRanked.length?`, ${lists.notRanked.length} are not (too few shifts, or too little on the cards to judge)`:''}. {TYPE_LABELS[type]}.{cut&&lists.ranked>1?` With fewer than ${LIST_SIZE*2} ranked people the two lists are cut at the middle, so nobody is in both.`:''}{!cut&&lists.between>0?` ${lists.between} people in the middle are in neither list.`:''}{categoryLine.unnamed>0?` ${categoryLine.unnamed} machine shifts that ran have no ELB card, so no operator is credited with them.`:''}</p>
   <ReportSection key={'pm-good-'+site+category} reportKey="Marks good performers" dataReady={dataReady} showSearch={false} recordDateFilter={false} title={'Step 4 · Top '+LIST_SIZE+' good performers · '+category+' · '+site} category="operations-marks-good" description={'The best first: rank 1 has the highest marks of the category at this site in '+dated+'. Each column after the marks is one part of the 100 (the figure in brackets), with the marks earned in it. Press a person to see how the marks were judged.'}
    rows={lists.good} columns={performerColumns(type)} rowKey={l=>l.id} rowClassName={listRow} onRowClick={openPerson} emptyMessage="Nobody of this category could be ranked in these dates."/>
   <ReportSection key={'pm-bad-'+site+category} reportKey="Marks bad performers" dataReady={dataReady} showSearch={false} recordDateFilter={false} title={'Step 4 · Top '+LIST_SIZE+' bad performers · '+category+' · '+site} category="operations-marks-bad" description={'The worst first: the lowest marks of the category at this site in '+dated+' are on top. Press a person to see what cut the marks.'}
    rows={lists.bad} columns={performerColumns(type)} rowKey={l=>l.id} rowClassName={listRow} onRowClick={openPerson} emptyMessage={lists.ranked===1?'Only one person is ranked: see the list above.':'Nobody of this category could be ranked in these dates.'}/>
   {lists.notRanked.length>0&&<ReportSection key={'pm-rest-'+site+category} reportKey="Marks not ranked" dataReady={dataReady} showSearch={false} recordDateFilter={false} title={'Step 4 · Not ranked · '+category+' · '+site} category="operations-marks-not-ranked" description={'People on the cards of the category who are not ranked, with the reason. Their marks are shown for what could be judged, and they stand in neither list.'}
    rows={lists.notRanked} columns={performerColumns(type,{reason:true})} rowKey={l=>l.id} rowClassName={listRow} onRowClick={openPerson}/>}
  </>}
  {person&&<>
   <ReportSection key={'pm-person-'+person.id} reportKey="Marks of one person" dataReady={dataReady} showSearch={false} recordDateFilter={false} title={'Step 5 · How the marks were judged · '+person.name+' · '+person.caliberId} category="operations-marks-person"
    description={`${person.category} · ${person.site} · ${dated} · ${person.shifts} shifts · door ${person.doors.join(', ')} · ${person.ranked?'rank '+person.rank+' of '+person.of:'not ranked: '+person.reason}. A part the cards cannot judge is left out, it is not counted as zero: the marks are the marks earned against the marks that could be judged.`}
    rows={makeUp} columns={makeUpColumns} rowKey={p=>p.key} rowClassName={p=>p.total?'tt-total':''} isTotalRow={isTotal}/>
   <p className="tt-insight"><b>Not cut:</b> time in breakdown in Pulse, approved exception time (breakfast, blasting or another stop approved by OTP), a gap in which the loading machine was in breakdown, and a machine marked not in use or with no operator.</p>
   <ReportSection key={'pm-cards-'+person.id} reportKey="Marks shifts of one person" dataReady={dataReady} showSearch={false} recordDateFilter={false} title={'Step 5 · Shifts of '+person.name+' · '+dated} category="operations-marks-cards" description="One line per card of the person in the dates, with what was read from it."
    rows={person.cards} columns={cardColumns[person.type]} rowKey={(c,i)=>c.recordId+'|'+c.door+'|'+i} emptyMessage="No card."/>
  </>}
  <details className="tt-notes"><summary>How the marks are judged</summary><ul>
   <li>A performer is a person: the driver or operator written on the cards, by Caliber ID. A person is ranked only against people of the same equipment category at the same site. A person on two categories has a line in each.</li>
   <li>Marks out of 100 are the marks earned against the marks that could be judged. A part the cards cannot judge is left out of both.</li>
   <li><b>{TYPE_LABELS.trips}</b> (tippers and other vehicles whose cards carry trips): {PARTS.trips.map(p=>p.label+' '+p.outOf).join('; ')}. The trips of a shift are set against the best tenth of the same category in that shift (with ten people or fewer, the best one); a shift with fewer than {MIN_COMPARED} people of the category is not compared. The {DELAY_LIMIT} minutes are the limit of Trip Timing &amp; Gap.</li>
   <li><b>{TYPE_LABELS.loading}</b> (machines named on tipper cards): {PARTS.loading.map(p=>p.label+' '+p.outOf).join('; ')}. The idle stops are those of Loading Equipment-wise Report (Chart) and Shift Chart. A tipper is kept waiting when it stood more than {IDLE_LIMIT} minutes of the stop after waiting more than {DELAY_LIMIT} minutes for its loading.</li>
   <li><b>{TYPE_LABELS.hours}</b> (dozers, graders, water tankers and every other category): {PARTS.hours.map(p=>p.label+' '+p.outOf).join('; ')}. Attendance is the duty days on any card against six days a week of the dates.</li>
   <li>Hours worked of the hours available are set against the best tenth of the people of the category at the site who have enough shifts to be ranked.</li>
   <li>On time: the first loading within {SHIFT_GRACE} minutes of the shift start, and the last unloading (a tipper) or loading (a machine) within {SHIFT_GRACE} minutes of the shift end.</li>
   <li>Ranked: {MIN_SHIFTS} shifts or more in the dates (half the days when the dates are fewer than 10) and at least {MIN_POSSIBLE} of the 100 marks judged. The others are listed under Not ranked.</li>
   <li>Bands: {MARK_BANDS.map(b=>b.label).join(', ')}.</li>
   <li>Read from the VLB and ELB cards. Drill machines (DLB book) and light vehicles (LMV book) are not in this report yet.</li>
   <li>The cards do not hold tonnes, bucket fill, fuel or the dump point, so a longer haul is not allowed for. The marks follow the cards saved so far: a date still being entered changes them.</li>
   <li>The marks split, the {SHIFT_GRACE} minutes and the least shifts were set when the report was built on 10 December 2026 and can be changed.</li>
  </ul></details>
 </div>;
}

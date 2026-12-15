// Final Attendance Roster, for salary (owner, 28 Nov 2026): Masters, after OD Master. Drawn in the owner's report steps:
// Step 1 the sites of the login, Step 2 the person × date roster of a site, Step 3 one person's days with the rule
// behind each, Step 4 the salary roster (what goes to payroll). On the same page: the Public Holiday calendar, the
// user-wise report of single-punch decisions, "Final from HR" for Roster 1 and Roster 2, Lock for salary, and the
// unlock with a Director's OTP. Rule: shared/final-roster.mjs; routes: server/routes/final-roster.mjs.
import {idLabel} from '../shared/trial-id.mjs';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {MARKS,showMark,CATEGORY_LABEL,STAFF,REASON_MIN,STAFF_OT_MAX_DAYS,OT_PAID,STAFF_OT_PAID,STAFF_RULES,monthLabel,markInfo,openMissPunches} from '../shared/final-roster.mjs';
import {OT_EDIT_REASON_MIN,cardOtOf} from '../shared/roster-ot-edit.mjs';
import {holidayMoneyWords,HOLIDAY_MONEY_NOTE} from '../shared/decision-money.mjs';
import {CORRECTION_REASONS,CORRECTION_OTP_NAME,CORRECTION_OTP_MINUTES,CORRECTION_REMARK_MIN,CORRECTION_BATCH_MAX,correctionTarget,correctionMark,correctionScheme,correctionLoss,correctionLossWords,correctionRupees,CORRECTION_LOSS_NOTE} from '../shared/roster-correction.mjs';
import {readCorrectionSheet,peopleToChange,CORRECTION_SHEET_HEADINGS,correctionTemplateSheets} from '../shared/roster-correction-sheet.mjs';
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';
import {downloadBlob} from './download-history.mjs';
import {PH_OTP_NAME,PH_OTP_MINUTES,PH_NEAR_DAYS,holidayScopeLabel,holidaySource,holidaysAt,holidayClash} from '../shared/ph-master.mjs';
import {JOINED_FROM} from '../shared/joining-date.mjs';
import {waitingHeading} from '../shared/salary-rerun.mjs';
import PayLists from './pay-lists.jsx';
import {SortableHeader,useSortableRows} from './sortable-table.jsx';
import './caliber-recheck.css';
import './attendance-masters.css';
import './final-roster.css';

const count=value=>Number(value||0).toLocaleString('en-IN');
const shortDate=date=>date?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):'';
const fullDate=date=>date?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(0,4):'';
const JOINED_SHORT={hr:'HR Pulse',earlier:'HR Pulse, or earlier',assumed:'Assumed: none in HR Pulse'};
const weekday=date=>new Date(date+'T00:00:00Z').toLocaleDateString('en-IN',{weekday:'short',timeZone:'UTC'});
const stamp=value=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'';
// After a critical OTP the server sends the result PDF on Telegram (shared/sanction-results.mjs); the notice says to how many.
const resultNote=answer=>answer?.resultSentTo?.length?` Its result PDF went on Telegram to ${answer.resultSentTo.length} ${answer.resultSentTo.length===1?'person':'people'}.`:'';
const markClass=mark=>'fr-mark fr-'+String(mark||'none').replace('?','wait').replace(/[^A-Za-z]/g,'').toLowerCase();
// A day decided on Site Sheet vs Trip Card with the Director OTP (owner, 15 Dec 2026; shared/roster-sheet-decision.mjs) is
// marked with * and a ring, + OT for a double duty; hovering says the sheet mark, the decision, the remark and whose OTP.
const decidedTitle=s=>`Decided on Site Sheet vs Trip Card: ${s.from} made ${s.to}${s.sheetSays?' · sheet says '+s.sheetSays:''}${s.remark?' · '+s.remark:''}${s.reason?' · '+s.reason:''} · asked by ${s.by} · OTP of ${s.otpFrom}`;
const Mark=({day})=>day?.mark?(day.sheetDecided
 ?<span className={markClass(day.mark)+' fr-sheet-decided'} title={decidedTitle(day.sheetDecided)}>{showMark(day.mark)}{day.ot?'+OT':''}*</span>
 :<span className={markClass(day.mark)} title={day.note||markInfo(day.mark)?.label||''}>{showMark(day.mark)}</span>):<span className="fr-mark fr-none"> </span>;
// Working days, PH day and total days (owner, 4 Dec 2026): a PH worked is a working day, and its PH day is shown in a
// column of its own, never inside the working days; total = working days + PH days. A roster locked before keeps only
// payableDays and phWorkedDays, so the three are worked out from those.
// Final PH rule (owner, 5 Dec 2026; shared/final-roster.mjs dayTotals): worked on the PH = 1 working day + 1 PH day; a PH
// not worked but paid (PH-P) = 1 PH day and no working day. The three are always worked out here from the payable days and
// the PH counts, never from a saved workingDays / phDays, so a roster locked before 5 Dec 2026 shows the same columns.
const round2=n=>Math.round(n*100)/100;
const payableOf=r=>Number(r?.payableDays??r?.workingDays)||0;
const phWorkedOf=r=>Number(r?.phWorkedDays??r?.phWorked??r?.counts?.['PH-W'])||0;
const phPaidOf=r=>Number(r?.counts?.['PH-P']??r?.phPaid)||0;
const phDays=r=>round2(phWorkedOf(r)+phPaidOf(r));
const workingDays=r=>Math.max(0,round2(payableOf(r)-phPaidOf(r)));
const totalDays=r=>round2(payableOf(r)+phWorkedOf(r));
const PhDay=({value})=>value?<strong className="fr-phday" title="Public holidays paid: 1 for a holiday worked (beside its working day), 1 for a holiday not worked but paid. Never inside the working days.">{value}</strong>:<span>0</span>;
const DAY_COLUMNS=[{key:'working',label:'Working days',value:r=>workingDays(r)},
 {key:'phday',label:'PH day',value:r=>phDays(r),render:r=><PhDay value={phDays(r)}/>},
 {key:'totaldays',label:'Total days (working + PH)',value:r=>totalDays(r),render:r=><strong>{totalDays(r)}</strong>}];
const finalText=mark=>mark?`Final · ${mark.name||mark.by}`:'Not final';
const TRAIL={'roster1-final':'Roster 1 marked final','roster1-taken-back':'Roster 1 taken back','roster2-final':'Roster 2 marked final','roster2-taken-back':'Roster 2 taken back',locked:'Locked for salary',unlocked:'Unlocked with a Director\'s OTP'};
// Owner, 5 Dec 2026 ("Yes, let them wait"): a Present / Absent change, a single-punch decision, a holiday and a leave are made on
// a locked roster too. The locked roster does not change; the fix waits for the re-run of the month's salary (Salary Processing).
const WAITS_FOR_RERUN="This roster is locked for salary. The change is saved now and reaches pay only when Mohit / Manish Chadda re-run the month's salary with an OTP.";
const WAITING_KIND={correction:'Present / Absent',ot:'OT days','single punch':'Single punch',holiday:'Public holiday',leave:'Leave'};

export default function FinalRoster({session,ReportSection}){
 const headers=useMemo(()=>({Authorization:`Bearer ${session.token}`,'Content-Type':'application/json'}),[session.token]);
 const [month,setMonth]=useState(()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit'}).format(new Date()).slice(0,7));
 const [list,setList]=useState(null),[roster,setRoster]=useState(null),[site,setSite]=useState(''),[person,setPerson]=useState('');
 const [busy,setBusy]=useState(false),[reading,setReading]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [panel,setPanel]=useState(''),[showOpen,setShowOpen]=useState(false),[pickDate,setPickDate]=useState(''),[many,setMany]=useState(false);
 const run=useRef(0),siteRun=useRef(0);
 const ask=async(url,options)=>{
  const response=await fetch(url,{headers,...options}),answer=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(answer.error||'The Final Attendance Roster is unavailable.');
  return answer;
 };
 // A file (the PDF of a sanctioned list change) rather than an answer.
 const askFile=async url=>{
  const response=await fetch(url,{headers});
  if(!response.ok)throw new Error((await response.json().catch(()=>({}))).error||'The file could not be made.');
  return response.blob();
 };
 const loadSites=async()=>{
  const mine=++run.current;setBusy(true);setError('');
  try{const answer=await ask('/api/final-roster?month='+month);if(run.current===mine)setList(answer);}
  catch(e){if(run.current===mine)setError(e.message);}
  finally{if(run.current===mine)setBusy(false);}
 };
 const loadSite=async(name=site)=>{
  if(!name)return;
  const mine=++siteRun.current;setReading(true);setError('');
  try{const answer=await ask(`/api/final-roster/site?site=${encodeURIComponent(name)}&month=${month}`);if(siteRun.current===mine)setRoster(answer);}
  catch(e){if(siteRun.current===mine){setError(e.message);setRoster(null);}}
  finally{if(siteRun.current===mine)setReading(false);}
 };
 const reload=async message=>{if(message)setNotice(message);await Promise.all([loadSites(),loadSite()]);};
 useEffect(()=>{setRoster(null);setPerson('');setShowOpen(false);void loadSites();if(site)void loadSite(site);return()=>{run.current++;siteRun.current++;};},[month]);
 const openSite=name=>{setSite(name);setPerson('');setPickDate('');setShowOpen(false);setRoster(null);setNotice('');void loadSite(name);};
 // A line of the open miss punches opens that person's Step 3 with the date chosen to decide.
 const openPerson=(number,date='')=>{setPerson(number);setPickDate(date);if(date)requestAnimationFrame(()=>document.getElementById('fr-step3')?.scrollIntoView({behavior:'smooth',block:'start'}));};

 const sites=list?.sites||[];
 const siteColumns=[{key:'site',label:'Site',value:r=>r.site},
  {key:'roster1',label:'Roster 1 · driver / operator',value:r=>finalText(r.roster1)},{key:'roster2',label:'Roster 2 · other staff',value:r=>finalText(r.roster2)},
  {key:'lock',label:'Salary roster',value:r=>r.lockedAt?'Locked · '+r.lockedBy:'Not locked',render:r=><span className={'fr-state '+(r.lockedAt?'fr-locked':'fr-open')}>{r.lockedAt?'Locked · '+r.lockedBy:'Not locked'}</span>},
  {key:'people',label:'People (locked)',value:r=>r.summary?.people??''},{key:'payable',label:'Payable days (locked)',value:r=>r.summary?.payableDays??''},...(OT_PAID?[{key:'ot',label:'OT days (locked)',value:r=>r.summary?.otDays??''}]:[])];
 const people=roster?.people||[],days=roster?.days||[],chosen=people.find(p=>p.number===person);
 const holidayDates=new Set((roster?.holidays||[]).map(h=>h.date));
 const rosterColumns=[{key:'employeeId',label:'Emp. ID',value:r=>r.employeeId},{key:'name',label:'Employee',value:r=>r.name,render:r=><span>{r.name}<span className="cr-sub">{r.designation}</span></span>},
  {key:'category',label:'Category',value:r=>CATEGORY_LABEL[r.category]},
  // Joining date (owner, 5 Dec 2026, hard rule): only HR Pulse's, shown as HR Pulse holds it; 1 Nov 2026 assumed only
  // while HR Pulse holds none (shared/joining-date.mjs). Where it comes from is a column of its own, so the Excel says it.
  {key:'joined',label:'Joined',value:r=>r.joinedOn||'',render:r=>r.joinedOn?<span>{fullDate(r.joinedOn)}<span className="cr-sub">{JOINED_SHORT[r.joinedFrom]||''}</span></span>:''},
  {key:'joinedFrom',label:'Joining date from',value:r=>r.joinedOn?JOINED_SHORT[r.joinedFrom]||'':''},
  ...days.map(date=>({key:'d'+date,label:date.slice(8)+(holidayDates.has(date)?' PH':''),value:r=>showMark(r.days[date]?.mark),render:r=><Mark day={r.days[date]}/>})),
  ...DAY_COLUMNS,...(OT_PAID?[{key:'ot',label:'OT days',value:r=>r.otDays}]:[]),{key:'open',label:'Open',value:r=>r.openIssues}];
 const salaryColumns=[{key:'employeeId',label:'Emp. ID',value:r=>r.employeeId},{key:'name',label:'Name',value:r=>r.name},{key:'category',label:'Category',value:r=>r.total?'':CATEGORY_LABEL[r.category]},
  ...MARKS.filter(m=>m.mark!=='?').map(m=>({key:'m'+m.mark,label:showMark(m.mark),value:r=>r.counts[m.mark]||0})),
  {key:'open',label:'Open issues',value:r=>r.openIssues},{key:'gate',label:'Gate pass cut (days)',value:r=>r.gatePassCut||0},...DAY_COLUMNS,...(OT_PAID?[{key:'ot',label:'OT days',value:r=>r.otDays}]:[])];
 const totalLine=people.length?{total:true,employeeId:'',name:'All '+people.length,category:'',counts:Object.fromEntries(MARKS.map(m=>[m.mark,people.reduce((sum,p)=>sum+(p.counts[m.mark]||0),0)])),
  openIssues:people.reduce((sum,p)=>sum+p.openIssues,0),gatePassCut:roster.summary.gatePassCut||0,payableDays:roster.summary.payableDays,otDays:roster.summary.otDays,phWorkedDays:roster.summary.phWorked}:null;
 const summary=roster?.summary,openPunches=useMemo(()=>openMissPunches(people),[people]);
 const openColumns=[{key:'sr',label:'Sr. No.',value:r=>r.sr},{key:'employeeId',label:'Emp. ID',value:r=>r.employeeId},{key:'name',label:'Employee',value:r=>r.name},
  {key:'designation',label:'Designation',value:r=>r.designation},{key:'date',label:'Date',value:r=>shortDate(r.date)},{key:'weekday',label:'Day',value:r=>weekday(r.date)},
  {key:'punch',label:'Single punch',value:r=>r.inTime?'In '+r.inTime:r.outTime?'Out '+r.outTime:''},{key:'note',label:'Where it comes from',value:r=>r.note}];
 const waitingColumns=[{key:'kind',label:'Kind',value:r=>WAITING_KIND[r.kind]||r.kind},{key:'employeeId',label:'Emp. ID',value:r=>r.number?idLabel('CMPL',r.number):''},{key:'name',label:'Employee / holiday',value:r=>r.name||''},
  {key:'date',label:'Date',value:r=>shortDate(r.date)},{key:'what',label:'What',value:r=>r.what||''},{key:'by',label:'By',value:r=>r.by||''},{key:'at',label:'When',value:r=>stamp(r.at)},
  {key:'sanctionedBy',label:'Sanctioned by',value:r=>r.sanctionedBy||''},{key:'takenBack',label:'Taken back',value:r=>r.takenBack?'Taken back: drops out':''}];

 return <section className="caliber-recheck attendance-masters final-roster">
  <header className="cr-head">
   <div><h1>Final Attendance Roster</h1>
    <p>The attendance salary is paid on: one line per employee, one mark per day. Roster 1 is drivers and operators, from the trip cards of the days the Directors locked. Roster 2 is other staff, from the biometric punches.
     Pay is for present days only: P, PH-W, PH-P and OD are a day, HD is half a day; A, PH and an undecided single punch (MP) are not paid. A public holiday worked (PH-W, also OD or VTC on the holiday) is one working day and one PH day: 2 days, never 3 (worked 26 days with the PH = 26 working days + 1 PH day = 27). A public holiday not worked but paid (PH-P) is one PH day and no working day (25 days worked + 1 PH day = 26). Working days never hold a holiday not worked; Total days = working days + PH days. Leave and OD come from HR Pulse (Employee Master › Leave / OD / Gatepass / VTC), once approved there: L is a paid leave day, LWP is unpaid, OD is a day on duty. A VTC training day is OD. There is no weekly off.</p></div>
   <div className="am-head-tools">
    <label title="The month of the roster shown below. A holiday goes into the month of its own date.">Roster month<input type="month" value={month} min="2026-11" onChange={e=>e.target.value&&setMonth(e.target.value)}/></label>
    <button type="button" onClick={()=>setPanel(panel==='holidays'?'':'holidays')}>{panel==='holidays'?'Close PH Master':`PH Master (public holidays)${(list?.holidayRequests||[]).length?` · ${list.holidayRequests.length} waiting for the OTP`:''}`}</button>
    <button type="button" onClick={()=>setPanel(panel==='paylists'?'':'paylists')}>{panel==='paylists'?'Close lists':'No-PH list · Mess exemption list'}</button>
    <button type="button" onClick={()=>setPanel(panel==='audit'?'':'audit')}>{panel==='audit'?'Close audit':'Single punch audit'}</button>
    <button type="button" onClick={()=>setPanel(panel==='changes'?'':'changes')}>{panel==='changes'?'Close changes':'Present / Absent changes'}</button>
    <button type="button" disabled={busy||reading} onClick={()=>void reload('')}>{busy||reading?'Reading…':'Refresh'}</button>
   </div>
  </header>
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {notice&&<p className="am-notice" role="status">{notice}</p>}
  <div className="am-legend fr-legend">{MARKS.map(m=><span key={m.mark}><span className={markClass(m.mark)}>{showMark(m.mark)}</span> {m.label}</span>)}</div>
  {panel==='holidays'&&<Holidays ask={ask} list={list} onChanged={message=>void reload(message)}/>}
  {panel==='paylists'&&<PayLists ask={ask} askFile={askFile} sites={(list?.sites||[]).map(s=>s.site)} site={site}/>}
  {panel==='audit'&&<SanctionAudit ask={ask} month={month} site={site} ReportSection={ReportSection}/>}
  {panel==='changes'&&<CorrectionAudit ask={ask} month={month} site={site} ReportSection={ReportSection}/>}
  <ReportSection key="fr-sites" reportKey="Final Attendance Roster sites" title={`Step 1 · Sites · ${monthLabel(month)}`} category="final-roster-sites" dataReady={!busy} recordDateFilter={false}
   description="One line per site: whether HR marked each roster final and whether the salary roster is locked. Press a site for its roster."
   rows={sites} columns={siteColumns} rowKey={r=>r.siteKey} rowClassName={r=>r.site===site?'report-row-picked':''} onRowClick={r=>openSite(r.site)} emptyMessage={busy?'Reading…':'No site is assigned to your login.'}/>
  {site&&!roster&&<p className="cr-progress" role="status">{reading?`Reading the roster of ${site}…`:''}</p>}
  {roster&&<>
   {roster.closesOn&&<p className="am-note" role="note">Testing: this month's roster closes on {shortDate(roster.closesOn)}. It holds the days up to that date only, and can be marked final and locked for salary from the next day.</p>}
   {!roster.locked&&roster.biometric?.machineAsked&&!roster.biometric.machineRead&&<p className="cr-error" role="alert">The machine punches could not be read from HR Pulse just now, so other staff may show absent. {roster.biometric.machineError} Press Refresh.</p>}
   {!roster.locked&&roster.hrLeave&&!roster.hrLeave.read&&<p className="cr-error" role="alert">The leave and OD approved in HR Pulse could not be read just now, so other staff on leave or OD may show absent. {roster.hrLeave.error} Press Refresh.</p>}
   <div className="cr-summary" aria-label="Summary">
    <span><strong>{count(summary.drivers)}</strong> drivers / operators</span><span><strong>{count(summary.staff)}</strong> other staff</span>
    <span><strong>{count(workingDays(summary))}</strong> working days</span><span className="fr-phday-chip"><strong>{count(phDays(summary))}</strong> PH days</span><span><strong>{count(totalDays(summary))}</strong> total days (working + PH)</span>{OT_PAID&&<span><strong>{count(summary.otDays)}</strong> OT days</span>}
    <span><strong>{count(summary.pendingDays)}</strong> days not locked by the Directors</span>{summary.missPunch>0
     ?<button type="button" className="fr-open-link" aria-expanded={showOpen} onClick={()=>setShowOpen(!showOpen)}><strong>{count(summary.missPunch)}</strong> single punches to decide</button>
     :<span><strong>{count(summary.missPunch)}</strong> single punches to decide</span>}
    <span className={'fr-state '+(roster.locked?'fr-locked':'fr-open')}>{roster.locked?`Locked for salary by ${roster.lockedBy} · ${stamp(roster.lockedAt)}`:'Live: not locked yet'}</span>
   </div>
   <FinalAndLock ask={ask} roster={roster} site={site} month={month} onChanged={message=>void reload(message)} showOpen={showOpen} onShowOpen={()=>setShowOpen(!showOpen)}/>
   {roster.locked&&<ReportSection key={'fr-waiting-'+site} reportKey="Final Attendance Roster waiting for re-run" title={`${waitingHeading((roster.waiting||[]).length,roster.waitingPaid)} · ${site} · ${monthLabel(month)}`} category="final-roster-waiting" dataReady={!reading} recordDateFilter={false}
    description={roster.waitingPaid?'The fixes made after the roster was locked for salary. They were not re-run before the bank file of this month went to the bank, so they are NOT in the pay of this month.':"The fixes made since the roster was locked for salary. The locked roster and the salary sheets do not change: these reach pay only when Mohit / Manish Chadda re-run the month's salary with an OTP (Salary Processing › Re-run salary for the month). A fix taken back drops out."}
    rows={(roster.waiting||[]).map((r,i)=>({...r,key:i}))} columns={waitingColumns} rowKey={r=>r.key} rowClassName={r=>r.takenBack?'fr-has-open':''} emptyMessage="No fix is waiting for the re-run."/>}
   <button type="button" className="fr-many-open" aria-expanded={many} onClick={()=>setMany(!many)}>{many?'Close: change many people':`Change many people (Present / Absent)${(roster.correctionRequests||[]).length?` · ${(roster.correctionRequests||[]).length} waiting for the OTP`:''}`}</button>
   {many&&<CorrectMany key={'fr-many-'+site+month} ask={ask} roster={roster} site={site} onChanged={message=>void reload(message)}/>}
   {showOpen&&<ReportSection key={'fr-open-'+site} reportKey="Final Attendance Roster open miss punches" title={`Miss punches still to decide · ${site} · ${monthLabel(month)}`} category="final-roster-open" dataReady={!reading} recordDateFilter={false}
    description="Every day of other staff with only one punch (only In or only Out) that HR has not decided. These stop Roster 2 from being marked final. Press a line to decide it in Step 3."
    rows={openPunches.map((r,i)=>({...r,sr:i+1}))} columns={openColumns} rowKey={r=>r.number+'|'+r.date} rowClassName={r=>r.number===person&&r.date===pickDate?'report-row-picked':''}
    onRowClick={r=>openPerson(r.number,r.date)} emptyMessage="No single punch is left to decide."/>}
   <ReportSection key={'fr-roster-'+site} reportKey="Final Attendance Roster people" title={`Step 2 · ${site} · person × date · ${monthLabel(month)}`} category="final-roster-people" dataReady={!reading} recordDateFilter={false}
    stepSearch stepColumnFilters
    description="One line per employee, one mark per day; PH beside a date is a public holiday. Press a line for the rule behind each day or to decide a single punch."
    rows={people} columns={rosterColumns} rowKey={r=>r.number} rowClassName={r=>(r.openIssues?'fr-has-open ':'')+(r.number===person?'report-row-picked':'')} onRowClick={r=>openPerson(r.number)} emptyMessage="No one at this site in the month."/>
   {chosen&&<PersonDays key={chosen.number+month+pickDate} startDate={pickDate} ask={ask} person={chosen} site={site} month={month} locked={roster.locked} otEditMonth={roster.otEditMonth||''} requests={roster.correctionRequests||[]} ReportSection={ReportSection} onChanged={message=>void reload(message)}/>}
   <ReportSection key={'fr-salary-'+site} reportKey="Final Attendance Roster salary" title={`Step 4 · Salary roster (what goes to payroll) · ${site}`} category="final-roster-salary" dataReady={!reading} recordDateFilter={false}
    description={roster.locked?'Locked: payroll reads exactly these figures.':'A preview: payroll reads these figures only after the roster is locked for salary.'}
    rows={totalLine?[...people,totalLine]:[]} columns={salaryColumns} rowKey={r=>r.total?'total':r.number} rowClassName={r=>r.total?'tt-total':''} isTotalRow={r=>Boolean(r.total)} emptyMessage="No one at this site in the month."/>
  </>}
 </section>;
}

// Final from HR for each roster, Lock for salary, and the unlock with a Director's OTP.
function FinalAndLock({ask,roster,site,month,onChanged,showOpen=false,onShowOpen}){
 // The unlock OTP was taken: the result stands where the OTP box was until the roster is read again as unlocked.
 const [unlocked,setUnlocked]=useState('');
 useEffect(()=>{if(!roster.locked)setUnlocked('');},[roster.locked]);
 const [reason,setReason]=useState(''),[otp,setOtp]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState(''),[request,setRequest]=useState(roster.unlockRequest||null);
 useEffect(()=>{setRequest(roster.unlockRequest||null);},[roster.unlockRequest?.id]);
 const state=roster.state||{},refusals=roster.refusals||{};
 const send=async(what,url,body,done)=>{
  setBusy(what);setError('');
  try{const answer=await ask(url,{method:'POST',body:JSON.stringify({site,month,...body})});await done(answer);}
  catch(e){setError(e.message);}finally{setBusy('');}
 };
 const final=(which,value)=>send('final'+which,'/api/final-roster/final',{roster:which,final:value,reason},()=>{setReason('');onChanged(`Roster ${which} ${value?'marked final':'taken back'} for ${site}.`);});
 const line=which=>{
  const mark=state['roster'+which],refusal=refusals['roster'+which];
  return <div className="fr-step" key={which}>
   <strong>Roster {which} · {which===1?'drivers and operators':'other staff'}</strong>
   <span className={'fr-state '+(mark?'fr-locked':'fr-open')}>{mark?`Final from HR · ${mark.name||mark.by} · ${stamp(mark.at)}`:'Not final'}</span>
   {!roster.locked&&(mark
    ?<button type="button" disabled={Boolean(busy)||reason.trim().length<REASON_MIN} title={reason.trim().length<REASON_MIN?'Write the reason below first':''} onClick={()=>void final(which,false)}>{busy==='final'+which?'Saving…':'Take back'}</button>
    :<button type="button" disabled={Boolean(busy)||Boolean(refusal)} onClick={()=>void final(which,true)}>{busy==='final'+which?'Saving…':`Mark Roster ${which} final`}</button>)}
   {!roster.locked&&!mark&&refusal&&(which===2&&roster.summary?.roster2Open&&onShowOpen
    ?<button type="button" className="fr-why fr-why-link" aria-expanded={showOpen} onClick={onShowOpen}>{refusal} {showOpen?'Hide the list':'Show who they are'}</button>
    :<small className="fr-why">{refusal}</small>)}
  </div>;
 };
 return <div className="am-form fr-lock">
  <h2>Final from HR and lock for salary</h2>
  {line(1)}{line(2)}
  <div className="fr-step">
   <strong>Salary roster</strong>
   <span className={'fr-state '+(roster.locked?'fr-locked':'fr-open')}>{roster.locked?`Locked · ${roster.lockedBy} · ${stamp(roster.lockedAt)}`:'Not locked'}</span>
   {!roster.locked&&<button type="button" className="cr-run" disabled={Boolean(busy)||Boolean(refusals.lock)} onClick={()=>void send('lock','/api/final-roster/lock',{},()=>onChanged(`The roster of ${site} for ${monthLabel(month)} is locked for salary.`))}>{busy==='lock'?'Locking…':'Lock for salary'}</button>}
   {!roster.locked&&refusals.lock&&<small className="fr-why">{refusals.lock}</small>}
  </div>
  {(!roster.locked&&(state.roster1||state.roster2))&&<label>Reason to take a roster back (at least {REASON_MIN} letters)<input value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></label>}
  {roster.locked&&<div className="fr-unlock">
   <p className="am-note">A locked roster is kept exactly as it was locked. Only a Director can open it again, with an OTP{roster.directors?.length?` (${roster.directors.join(', ')})`:''}. After it is opened both rosters are marked final and locked again.</p>
   {unlocked&&<p className="am-notice fr-otp-done" role="status"><strong>{unlocked}</strong> The roster is being read again now. Nothing more needs to be done.</p>}
   {!request&&!unlocked&&<><label>Why does this roster have to be opened again? (at least {REASON_MIN} letters)<input value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></label>
    <div className="am-actions"><button type="button" disabled={Boolean(busy)||reason.trim().length<REASON_MIN} onClick={()=>void send('ask','/api/final-roster/unlock',{reason},answer=>{setRequest(answer.request);setReason('');})}>{busy==='ask'?'Sending…':'Send OTP request to the Director'}</button></div></>}
   {request&&<><p className="am-note">OTP sent to {request.sentTo.join(', ')} on {request.channels.join(' / ')||'Telegram'} for: {request.reason}. It is valid until {stamp(request.expiresAt)}.</p>
    <label>Director's OTP<input inputMode="numeric" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/></label>
    <div className="am-actions">
     <button type="button" disabled={Boolean(busy)||otp.length!==6} onClick={()=>void send('verify','/api/final-roster/unlock/verify',{id:request.id,otp},()=>{const text=`The roster of ${site} for ${monthLabel(month)} is unlocked. Mark both rosters final and lock it again after the change.`;setOtp('');setRequest(null);setUnlocked(text);onChanged(text);})}>{busy==='verify'?'Checking…':'Unlock with OTP'}</button>
     <button type="button" disabled={Boolean(busy)} onClick={()=>setRequest(null)}>Ask again</button>
    </div></>}
  </div>}
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {state.trail?.length>0&&<details className="fr-trail"><summary>Trail ({state.trail.length})</summary>
   <ul>{state.trail.map((entry,index)=><li key={index}>{stamp(entry.at)} · {TRAIL[entry.action]||entry.action} · {entry.name||entry.by}{entry.reason?` · ${entry.reason}`:''}{entry.approvedBy?.length?` · OTP of ${entry.approvedBy.join(', ')}`:''}</li>)}</ul></details>}
 </div>;
}

// Step 3: one person's days with the rule behind each. A single punch is decided here; OT days of other staff are entered here.
function PersonDays({ask,person,site,month,locked,otEditMonth='',requests=[],ReportSection,onChanged,startDate=''}){
 const staff=person.category===STAFF;
 const single=Object.entries(person.days).filter(([,day])=>day.single).map(([date])=>date);
 const [date,setDate]=useState(single.includes(startDate)?startDate:single.find(d=>person.days[d].mark==='MP')||single[0]||''),[decision,setDecision]=useState('P'),[reason,setReason]=useState('');
 const [otDays,setOtDays]=useState(String(person.otDays||0)),[otReason,setOtReason]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState('');
 const rows=Object.entries(person.days).filter(([,day])=>day.mark).map(([day,value])=>({date:day,...value}));
 const columns=[{key:'date',label:'Date',value:r=>shortDate(r.date)},{key:'weekday',label:'Day',value:r=>weekday(r.date)},{key:'mark',label:'Mark',value:r=>showMark(r.mark),render:r=><Mark day={r}/>},
  {key:'meaning',label:'Meaning',value:r=>markInfo(r.mark)?.label||''},{key:'note',label:'Where it comes from',value:r=>r.note||''},...(OT_PAID?[{key:'ot',label:'OT days',value:r=>r.ot||''}]:[])];
 const send=async(what,url,method,body,message)=>{
  setBusy(what);setError('');
  try{await ask(url,{method,body:JSON.stringify({site,...body})});onChanged(message);}
  catch(e){setError(e.message);}finally{setBusy('');}
 };
 return <>
  <span id="fr-step3"/>
  <ReportSection key={'fr-person-'+person.number} reportKey="Final Attendance Roster person" title={`Step 3 · ${person.employeeId} ${person.name} · ${monthLabel(month)}`} category="final-roster-person" recordDateFilter={false}
   description={`${CATEGORY_LABEL[person.category]}${person.designation?' · '+person.designation:''}${person.joinedOn?` · joined ${fullDate(person.joinedOn)} (${JOINED_FROM[person.joinedFrom]||''})`:''} · ${person.payableDays} payable days${OT_PAID?` · ${person.otDays} OT days${person.otEntry?` (entered by ${person.otEntry.by}: ${person.otEntry.reason})`:''}`:''}.`}
   rows={rows} columns={columns} rowKey={r=>r.date} rowClassName={r=>r.mark==='MP'||r.mark==='?'?'fr-has-open':''} emptyMessage="No day of the month has arrived."/>
  {staff&&single.length>0&&<form className="am-form" onSubmit={e=>{e.preventDefault();void send('sanction','/api/final-roster/sanction','POST',{date,number:person.number,decision,reason},`Single punch of ${person.name} on ${shortDate(date)} decided: ${decision}.${locked?' It waits for the re-run of the month\'s salary.':''}`);}}>
   <h2>Decide a single punch</h2>
   {locked&&<p className="cr-refused">{WAITS_FOR_RERUN}</p>}
   <div className="am-grid">
    <label>Date<select required value={date} onChange={e=>setDate(e.target.value)}>{single.map(d=><option key={d} value={d}>{shortDate(d)} · {person.days[d].inTime?'In '+person.days[d].inTime:'Out '+person.days[d].outTime} · now {person.days[d].mark}</option>)}</select></label>
    <label>Decision<select value={decision} onChange={e=>setDecision(e.target.value)}><option value="P">Present (P)</option><option value="HD">Half day (HD)</option><option value="A">Absent (A)</option></select></label>
    <label>Reason (kept for audit)<input required minLength={REASON_MIN} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Why the second punch is missing"/></label>
   </div>
   <p className="am-note">A single punch is not paid until it is decided. Your name, the time and this reason go into the Single punch audit report.</p>
   {date&&(decision==='A'?<p className="fr-otp-loss" role="status"><strong>Kept Absent: no cost to the company.</strong></p>:<DecisionMoney ask={ask} site={site} items={[{number:person.number,date,to:'P'}]}/>)}
   <button type="submit" disabled={Boolean(busy)}>{busy==='sanction'?'Saving…':'Save decision'}</button>
  </form>}
  {STAFF_OT_PAID&&staff&&!locked&&<form className="am-form" onSubmit={e=>{e.preventDefault();void send('ot','/api/final-roster/staff-ot','PUT',{month,number:person.number,days:Number(otDays),reason:otReason},`OT days of ${person.name} set to ${Number(otDays)}.`);}}>
   <h2>OT days of this month</h2>
   <div className="am-grid">
    <label>OT days (0 to {STAFF_OT_MAX_DAYS})<input type="number" required min={0} max={STAFF_OT_MAX_DAYS} step={1} value={otDays} onChange={e=>setOtDays(e.target.value)}/></label>
    <label>Reason (kept for audit)<input required minLength={REASON_MIN} maxLength={500} value={otReason} onChange={e=>setOtReason(e.target.value)}/></label>
   </div>
   <p className="am-note">A punch carries no trips or hours, so OT days of other staff are entered by HR. A driver's or operator's OT days come from the trip cards: every extra shift of a day that has trips (VLB) or working hours (ELB, LMV).</p>
   <button type="submit" disabled={Boolean(busy)}>{busy==='ot'?'Saving…':'Save OT days'}</button>
  </form>}
  {OT_PAID&&!staff&&otEditMonth===month&&<EditOt ask={ask} person={person} site={site} locked={locked} onChanged={onChanged}/>}
  <CorrectDay ask={ask} person={person} site={site} locked={locked} requests={requests} onChanged={onChanged}/>
  {!staff&&<p className="am-note">A driver or operator is judged by the trip card of a day the Directors locked. A full punch for staff is {STAFF_RULES.fullDayHours} hours or more; this person's punches are not read.</p>}
  {error&&<p className="cr-error" role="alert">{error}</p>}
 </>;
}

// OT days of a driver's or operator's date, lowered by HR (owner, 6 Dec 2026: "OT kam karna hai ... mujhe edit karne ka
// option dijeye", "HR seedha bina otp lakin ise mahine ke liye"). Saved at once, no OTP; never above the trip cards' OT;
// setting it back to the cards' OT takes the edit back. shared/roster-ot-edit.mjs, POST /api/final-roster/ot-edit.
function EditOt({ask,person,site,locked,onChanged}){
 const days=Object.entries(person.days).filter(([,day])=>cardOtOf(day)>0).map(([date])=>date);
 const [date,setDate]=useState(days[0]||''),[ot,setOt]=useState(''),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 if(!days.length)return null;
 const day=person.days[date]||{},card=cardOtOf(day),choices=Array.from({length:card},(_,i)=>i);
 const submit=async()=>{
  setBusy(true);setError('');
  try{
   const answer=await ask('/api/final-roster/ot-edit',{method:'POST',body:JSON.stringify({site,date,number:person.number,ot:Number(ot),reason})});
   setOt('');setReason('');
   onChanged(answer.takenBack?`OT of ${person.name} on ${shortDate(date)} is back to the trip cards' ${answer.cardOt}.`:`OT of ${person.name} on ${shortDate(date)} made ${answer.ot} (trip cards: ${answer.cardOt})${locked?", waiting for the re-run of the month's salary":''}.`);
  }catch(e){setError(e.message);}finally{setBusy(false);}
 };
 return <form className="am-form" onSubmit={e=>{e.preventDefault();void submit();}}>
  <h2>Edit OT days of a date</h2>
  {locked&&<p className="cr-refused">{WAITS_FOR_RERUN}</p>}
  <p className="am-note">The trip cards give the OT of each date. HR may lower it here (for example 1 to 0), with a reason; it is saved at once, without an OTP. It can never be more than the trip cards give.</p>
  <div className="am-grid">
   <label>Date<select required value={date} onChange={e=>{setDate(e.target.value);setOt('');}}>{days.map(d=><option key={d} value={d}>{shortDate(d)} · cards {cardOtOf(person.days[d])} OT · now {person.days[d].ot||0}</option>)}</select></label>
   <label>OT days for this date<select required value={ot} onChange={e=>setOt(e.target.value)}><option value="">Choose</option>{choices.map(n=><option key={n} value={n}>{n}</option>)}</select></label>
   <label>Reason (kept for audit)<input required minLength={OT_EDIT_REASON_MIN} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Why the OT is lowered"/></label>
  </div>
  {day.otEdited&&<p className="am-note">Edited by {day.otEdited.by}: OT {day.otEdited.from} made {day.otEdited.to}. {day.otEdited.reason}</p>}
  <button type="submit" disabled={busy||ot===''}>{busy?'Saving…':'Save OT days'}</button>
  {error&&<p className="cr-error" role="alert">{error}</p>}
 </form>;
}

// The box where the OTP of an Absent to Present request is typed (owner, 7 Dec 2026). Each day shows the person's salary
// scheme in brackets (HPC, Non-HPC, Site Staff) and, for a login that may see the site's salary, the tentative loss if it
// is passed. "Send the OTP again" sends a NEW OTP for the same days (the earlier one stops working); "Cancel this request"
// ends it. Once the OTP is taken the box goes at once: the parent shows the result and does not wait for the roster to be
// read again (that read takes half a minute at a big site, and the box used to stay, empty, until it ended).
const otpTime=value=>new Date(value).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'});
function CorrectionOtpBox({ask,waiting,site,oneLine=false,onDone,onWaiting,onCancelled}){
 const [otp,setOtp]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState(''),[note,setNote]=useState(''),[pay,setPay]=useState(null);
 const items=waiting.items||[],n=items.length,numbers=[...new Set(items.map(item=>String(item.number)))].join(',');
 useEffect(()=>{
  let live=true;setPay(null);
  if(n)ask('/api/final-roster/correction/pay',{method:'POST',body:JSON.stringify({site,month:items[0].date.slice(0,7),numbers:numbers.split(',')})}).then(answer=>{if(live)setPay(answer);},()=>{});
  return()=>{live=false;};
 },[waiting.id,numbers]);
 const run=async(what,fn)=>{setBusy(what);setError('');setNote('');try{await fn();}catch(e){setError(e.message);}finally{setBusy('');}};
 const post=(what,body)=>ask('/api/final-roster/correction/'+what,{method:'POST',body:JSON.stringify(body)});
 const verify=()=>run('verify',async()=>{const answer=await post('verify',{id:waiting.id,otp});setOtp('');onDone(answer,waiting);});
 const resend=()=>run('resend',async()=>{
  const answer=await post('resend',{id:waiting.id});setOtp('');onWaiting(answer.waiting);
  setNote(`A new OTP was sent to ${CORRECTION_OTP_NAME} (${(answer.waiting.channels||[]).join(', ')||'Telegram'}) at ${otpTime(Date.now())} IST. The earlier OTP no longer works. Enter the new one.${answer.waiting.pdfSentTo?.length?' The list went again as a PDF.':''}`);
 });
 const cancel=()=>run('cancel',async()=>{await post('cancel',{id:waiting.id});onCancelled(waiting);});
 const byNumber=Object.fromEntries(numbers.split(',').filter(Boolean).map(no=>[no,{scheme:pay?.schemes?.[no]||'',rate:pay?.rates?.[no]||0}]));
 const money=pay?correctionLoss(items,byNumber):null;
 const schemeOf=item=>pay?` (${correctionScheme(byNumber[String(item.number)]?.scheme)})`:'';
 return <form className="am-form fr-otp-box" onSubmit={e=>{e.preventDefault();void verify();}}>
  <h2>Enter the OTP of {CORRECTION_OTP_NAME} · {n} day{n===1?'':'s'} Absent to Present</h2>
  <p className="am-note">One OTP was sent to {CORRECTION_OTP_NAME} only, either may give it ({(waiting.channels||[]).join(', ')||'Telegram'}){waiting.by?`, asked by ${waiting.by}`:''}. It is valid {CORRECTION_OTP_MINUTES} minutes{waiting.expiresAt?`, until ${otpTime(waiting.expiresAt)} IST`:''}. Nothing changes until it is entered.</p>
  {oneLine?<p className="am-note">{items[0]?`${idLabel('CMPL',items[0].number)} ${items[0].name}${schemeOf(items[0])}: `:''}{items.map(item=>shortDate(item.date)).join(', ')}</p>
   :<ul className="fr-many-list">{items.slice(0,40).map(item=><li key={item.id||item.number+item.date}>{shortDate(item.date)} · CMPL{item.number} {item.name}{schemeOf(item)}{pay?.allowed&&byNumber[String(item.number)]?.rate?` · ${correctionRupees(byNumber[String(item.number)].rate)}`:''}</li>)}{n>40&&<li>… and {n-40} more</li>}</ul>}
  {money&&(pay.allowed
   ?<p className="fr-otp-loss" role="status"><strong>{correctionLossWords(money)}.</strong> {CORRECTION_LOSS_NOTE}</p>
   :<p className="fr-otp-loss" role="status"><strong>{money.schemes.map(s=>`${s.label}: ${s.days} day${s.days===1?'':'s'}`).join(' · ')}.</strong> The tentative loss in rupees is in the OTP message and the PDF sent to {CORRECTION_OTP_NAME}; salary amounts are shown here only to a login that may see the site's salary.</p>)}
  <div className="am-grid"><label>OTP (6 digits)<input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/></label></div>
  <div className="am-actions">
   <button type="submit" disabled={Boolean(busy)||otp.length!==6}>{busy==='verify'?'Checking…':`Make ${n} day${n===1?'':'s'} Present`}</button>
   <button type="button" disabled={Boolean(busy)} onClick={()=>void resend()}>{busy==='resend'?'Sending…':'Send the OTP again'}</button>
   <button type="button" disabled={Boolean(busy)} onClick={()=>void cancel()}>{busy==='cancel'?'Cancelling…':'Cancel this request'}</button>
  </div>
  <p className="am-note">OTP not received? Press Send the OTP again (once a minute): a new OTP goes for the same days, reason and remark, and the earlier one stops working.</p>
  {note&&<p className="am-notice" role="status">{note}</p>}
  {error&&<p className="cr-error" role="alert">{error}</p>}
 </form>;
}
const REREAD_NOTE=' The roster is being read again now (up to half a minute at a big site); the days show P once it is back. Nothing more needs to be done.';

// Present ↔ Absent (owner, 4 Dec 2026): a Present or Half day is made Absent at once; an Absent day is made Present only
// with the OTP of Mohit Chadda / Manish Chadda (60 minutes). Many days are ticked together: the Present to Absent days are saved at once and
// all the Absent to Present days go under ONE OTP. A reason of the list and a remark are kept. shared/roster-correction.mjs.
// What a decision costs, before it is made (owner, 7 Dec 2026: "the person who is taking the decision should know"): the days to
// be made Absent are a tentative profit, the days to be made Present a tentative loss, each at the person's own per-day rate
// of the salary master. items: [{number,date,to:'A'|'P'}]. Shown to every login of the site.
function DecisionMoney({ask,site,items}){
 const [pay,setPay]=useState(null);
 const numbers=[...new Set(items.map(item=>String(item.number)))].sort().join(','),month=items[0]?.date?.slice(0,7)||'';
 useEffect(()=>{
  let live=true;setPay(null);
  if(!numbers||!month)return undefined;
  const timer=setTimeout(()=>{ask('/api/final-roster/correction/pay',{method:'POST',body:JSON.stringify({site,month,numbers:numbers.split(',')})}).then(answer=>{if(live)setPay(answer);},()=>{});},250);
  return()=>{live=false;clearTimeout(timer);};
 },[site,month,numbers]);
 if(!pay||!items.length)return null;
 const byNumber=Object.fromEntries(numbers.split(',').map(no=>[no,{scheme:pay.schemes?.[no]||'',rate:pay.rates?.[no]||0}]));
 const side=to=>correctionLoss(items.filter(item=>item.to===to),byNumber),absent=side('A'),present=side('P');
 const words=(money,gain)=>money.days?`${gain?'Made Absent':'Made Present'}: tentative ${gain?'profit':'loss'} ${correctionRupees(money.loss)} for ${money.days-money.unknown} day${money.days-money.unknown===1?'':'s'}${money.schemes.length?' ('+money.schemes.map(s=>`${s.label} ${correctionRupees(s.loss)}`).join(', ')+')':''}${money.unknown?` · ${money.unknown} with no salary line, not counted`:''}`:'';
 const lines=[words(absent,true),words(present,false)].filter(Boolean);
 const one=numbers.split(',').length===1?byNumber[numbers]:null;
 return <p className="fr-otp-loss" role="status">{one&&<>{correctionScheme(one.scheme)}{one.rate?` · ${correctionRupees(one.rate)} a day`:''} · </>}<strong>{lines.join(' · ')}.</strong> {CORRECTION_LOSS_NOTE}</p>;
}

function CorrectDay({ask,person,site,locked,requests=[],onChanged}){
 const days=Object.entries(person.days).filter(([,day])=>correctionTarget(correctionMark(day))).map(([date])=>date);
 const mine=requests.filter(r=>r.number===person.number);
 const waitingOf=list=>list.length?{id:list[0].batch||list[0].id,expiresAt:list[0].expiresAt,channels:list[0].channels,items:list.filter(r=>(r.batch||r.id)===(list[0].batch||list[0].id))}:null;
 const [picked,setPicked]=useState([]),[reasonA,setReasonA]=useState(''),[reasonP,setReasonP]=useState(''),[remark,setRemark]=useState(''),[otp,setOtp]=useState(''),[asked,setAsked]=useState(()=>waitingOf(mine));
 const [busy,setBusy]=useState(''),[error,setError]=useState(''),[done,setDone]=useState(null);
 if(!days.length&&!asked&&!done)return null;
 const chosen=picked.filter(d=>days.includes(d)),toA=chosen.filter(d=>correctionTarget(person.days[d].mark)==='A'),toP=chosen.filter(d=>correctionTarget(person.days[d].mark)==='P');
 const tick=(list,on)=>setPicked(on?[...new Set([...picked,...list])]:picked.filter(d=>!list.includes(d)));
 const run=async(what,fn)=>{setBusy(what);setError('');try{await fn();}catch(e){setError(e.message);}finally{setBusy('');}};
 const submit=()=>run('save',async()=>{
  const items=[...toA.map(date=>({date,number:person.number,to:'A',reason:reasonA,remark})),...toP.map(date=>({date,number:person.number,to:'P',reason:reasonP,remark}))];
  const answer=await ask('/api/final-roster/correction/many',{method:'POST',body:JSON.stringify({site,items})});
  setPicked([]);setRemark('');setOtp('');setDone(null);
  if(answer.waiting)setAsked(answer.waiting);
  if(answer.saved.length||!answer.waiting)onChanged(`${answer.saved.length} day${answer.saved.length===1?'':'s'} of ${person.name} made Absent${locked?', waiting for the re-run of the month\'s salary':''}.${answer.waiting?` ${answer.waiting.count} day${answer.waiting.count===1?'':'s'} wait for the OTP of ${CORRECTION_OTP_NAME}.`:''}`);
 });
 // The OTP was taken: the box goes at once and the result is said here, beside it, while the roster is read again.
 const verified=answer=>{
  const message=`${answer.corrections.length} day${answer.corrections.length===1?'':'s'} of ${person.name} made Present with the OTP of ${CORRECTION_OTP_NAME}${locked?', waiting for the re-run of the month\'s salary':''}.${resultNote(answer)}`;
  setAsked(null);setOtp('');setDone({text:message,reread:true});onChanged(message);
 };
 const group=(title,list)=>list.length>0&&<fieldset className="fr-correct-days"><legend>{title} <button type="button" onClick={()=>tick(list,!list.every(d=>picked.includes(d)))}>{list.every(d=>picked.includes(d))?'Clear all':'Tick all'}</button></legend>
  {list.map(d=><label key={d}><input type="checkbox" checked={picked.includes(d)} onChange={e=>tick([d],e.target.checked)}/> {shortDate(d)} · {showMark(person.days[d].mark)}</label>)}</fieldset>;
 const ready=chosen.length>0&&(!toA.length||reasonA)&&(!toP.length||reasonP);
 return <>
  {days.length>0&&<form className="am-form" onSubmit={e=>{e.preventDefault();void submit();}}>
   <h2>Change Present to Absent, or Absent to Present</h2>
   {locked&&<p className="cr-refused">{WAITS_FOR_RERUN}</p>}
   <p className="am-note">Tick one day or many. Present to Absent is saved at once, without an OTP. All the Absent to Present days you tick go under one OTP, sent only to {CORRECTION_OTP_NAME} (either may give it) and valid {CORRECTION_OTP_MINUTES} minutes.</p>
   {group('Present or Half day: make Absent',days.filter(d=>correctionTarget(person.days[d].mark)==='A'))}
   {group(`Absent: make Present (OTP of ${CORRECTION_OTP_NAME})`,days.filter(d=>correctionTarget(person.days[d].mark)==='P'))}
   <div className="am-grid">
    {toA.length>0&&<label>Reason, Present to Absent ({toA.length})<select required value={reasonA} onChange={e=>setReasonA(e.target.value)}><option value="">Choose the reason</option>{CORRECTION_REASONS.A.map((r,i)=><option key={r} value={r}>{i+1}. {r}</option>)}</select></label>}
    {toP.length>0&&<label>Reason, Absent to Present ({toP.length})<select required value={reasonP} onChange={e=>setReasonP(e.target.value)}><option value="">Choose the reason</option>{CORRECTION_REASONS.P.map((r,i)=><option key={r} value={r}>{i+1}. {r}</option>)}</select></label>}
    <label>Remark (kept for audit)<input required minLength={CORRECTION_REMARK_MIN} maxLength={500} value={remark} onChange={e=>setRemark(e.target.value)} placeholder="Who verified it, and what happened"/></label>
   </div>
   <p className="am-note">The trip card and the punches are not changed; your name, the time, the reason and the remark are kept with every day.</p>
   {chosen.length>0&&<DecisionMoney ask={ask} site={site} items={[...toA.map(date=>({number:person.number,date,to:'A'})),...toP.map(date=>({number:person.number,date,to:'P'}))]}/>}
   <button type="submit" disabled={Boolean(busy)||!ready}>{busy==='save'?'Saving…':!chosen.length?'Tick the days':toP.length?`${toA.length?`Make ${toA.length} Absent and s`:'S'}end one OTP for ${toP.length} day${toP.length===1?'':'s'}`:`Make ${toA.length} day${toA.length===1?'':'s'} Absent`}</button>
  </form>}
  {done&&<p className="am-notice fr-otp-done" role="status"><strong>{done.text}</strong>{done.reread?REREAD_NOTE:''}</p>}
  {asked&&<CorrectionOtpBox key={asked.id} ask={ask} waiting={asked} site={site} oneLine onDone={verified} onWaiting={setAsked} onCancelled={()=>{setAsked(null);setDone({text:'The request was cancelled. Nothing was changed.'});}}/>}
  {error&&<p className="cr-error" role="alert">{error}</p>}
 </>;
}

// Many people, one request (owner, 4 Dec 2026: "give option to make multiple A to P and P to A with single OTP"). Either
// one date with the people ticked, or an Excel sheet (Employee ID · Date · Change to · Reason · Remark). Present to Absent
// is saved at once; all the Absent to Present days of the request go under ONE OTP, sent only to Mohit / Manish Chadda, 60 minutes.
// The server checks every day again and saves nothing when one is refused (POST /api/final-roster/correction/many).
function CorrectMany({ask,roster,site,onChanged}){
 const people=roster.people||[],days=roster.days||[],requests=roster.correctionRequests||[];
 const batches=useMemo(()=>{const by=new Map();for(const r of requests){const id=r.batch||r.id;if(!by.has(id))by.set(id,{id,expiresAt:r.expiresAt,channels:r.channels,by:r.by,items:[]});by.get(id).items.push(r);}return [...by.values()];},[requests]);
 const [mode,setMode]=useState('date'),[date,setDate]=useState(''),[to,setTo]=useState('A'),[picked,setPicked]=useState([]),[find,setFind]=useState('');
 const [reason,setReason]=useState(''),[remark,setRemark]=useState(''),[sheet,setSheet]=useState(null);
 const [busy,setBusy]=useState(''),[error,setError]=useState('');
 // Every request still waiting for its OTP has its own box: the ones the roster read lists and the ones this screen just
 // asked or sent again (local). A request passed or cancelled here (gone) leaves at once, before the roster is read again.
 const [local,setLocal]=useState({}),[gone,setGone]=useState([]),[done,setDone]=useState(null);
 const open=[...Object.values(local),...batches.filter(b=>!local[b.id])].filter(b=>!gone.includes(b.id));
 const keep=waiting=>setLocal(now=>({...now,[waiting.id]:waiting}));
 const able=useMemo(()=>date?peopleToChange(people,date,to):[],[people,date,to]);
 const shown=able.filter(p=>!find.trim()||(p.employeeId+' '+p.name).toLowerCase().includes(find.trim().toLowerCase()));
 const chosen=picked.filter(number=>able.some(p=>p.number===number));
 const tick=(numbers,on)=>setPicked(on?[...new Set([...picked,...numbers])]:picked.filter(n=>!numbers.includes(n)));
 const run=async(what,fn)=>{setBusy(what);setError('');try{await fn();}catch(e){setError(e.message);}finally{setBusy('');}};
 const send=items=>run('save',async()=>{
  const answer=await ask('/api/final-roster/correction/many',{method:'POST',body:JSON.stringify({site,items:items.map(({date,number,to,reason,remark})=>({date,number,to,reason,remark}))})});
  setPicked([]);setRemark('');setSheet(null);setDone(null);
  if(answer.waiting)keep(answer.waiting);
  onChanged(`${answer.saved.length} day${answer.saved.length===1?'':'s'} made Absent.${answer.waiting?` ${answer.waiting.count} day${answer.waiting.count===1?'':'s'} wait for the OTP of ${CORRECTION_OTP_NAME}.`:''}`);
 });
 const verified=(answer,waiting)=>{
  const message=`${answer.corrections.length} day${answer.corrections.length===1?'':'s'} made Present with the OTP of ${CORRECTION_OTP_NAME}.${resultNote(answer)}`;
  setGone(now=>[...now,waiting.id]);setDone({text:message,reread:true});onChanged(message);
 };
 const readFile=event=>{
  const file=event.target.files?.[0];event.target.value='';if(!file)return;
  void run('read',async()=>{
   const {default:readXlsxFile}=await import('read-excel-file');
   const result=readCorrectionSheet(await readXlsxFile(file),{people,days});
   if(!result.found)throw new Error(`No heading row was found. The first row must have: ${CORRECTION_SHEET_HEADINGS.join(' · ')}.`);
   setSheet({...result,file:file.name});
  });
 };
 const downloadTemplate=()=>downloadBlob(buildXlsxSheetsWorkbook('Final Attendance Correction Template',correctionTemplateSheets()),'Final-Attendance-Correction-Template.xlsx',{title:'Final Attendance Correction Template'});
 const sheetA=sheet?sheet.items.filter(i=>i.to==='A').length:0,sheetP=sheet?sheet.items.length-sheetA:0;
 return <div className="fr-many">
  {done&&<p className="am-notice fr-otp-done" role="status"><strong>{done.text}</strong>{done.reread?REREAD_NOTE:''}</p>}
  {open.map(waiting=><CorrectionOtpBox key={waiting.id} ask={ask} waiting={waiting} site={site} onDone={verified} onWaiting={keep}
   onCancelled={w=>{setGone(now=>[...now,w.id]);setDone(null);onChanged(`The request of ${w.items.length} day${w.items.length===1?'':'s'} was cancelled. Nothing was changed.`);}}/>)}
  <div className="am-form">
   <h2>Change many people · {site}</h2>
   {roster.locked&&<p className="cr-refused">{WAITS_FOR_RERUN}</p>}
   <p className="am-note">Present to Absent is saved at once, without an OTP. All the Absent to Present days of one request go under one OTP, sent only to {CORRECTION_OTP_NAME} (either may give it) and valid {CORRECTION_OTP_MINUTES} minutes. At most {CORRECTION_BATCH_MAX} days in one request. The trip cards and punches are not changed.</p>
   <div className="fr-many-mode" role="tablist">
    <button type="button" role="tab" aria-selected={mode==='date'} className={mode==='date'?'active':''} onClick={()=>setMode('date')}>One date, many people</button>
    <button type="button" role="tab" aria-selected={mode==='excel'} className={mode==='excel'?'active':''} onClick={()=>setMode('excel')}>Upload an Excel</button>
   </div>
   {mode==='date'&&<form onSubmit={e=>{e.preventDefault();void send(chosen.map(number=>({date,number,to,reason,remark})));}}>
    <div className="am-grid">
     <label>Date<select required value={date} onChange={e=>{setDate(e.target.value);setPicked([]);}}><option value="">Choose the date</option>{days.map(d=><option key={d} value={d}>{shortDate(d)} · {weekday(d)}</option>)}</select></label>
     <label>Change<select value={to} onChange={e=>{setTo(e.target.value);setPicked([]);setReason('');}}><option value="A">Present to Absent (no OTP)</option><option value="P">Absent to Present (OTP of {CORRECTION_OTP_NAME})</option></select></label>
     {date&&<label>Find a person<input value={find} onChange={e=>setFind(e.target.value)} placeholder="Employee ID or name"/></label>}
    </div>
    {date&&<fieldset className="fr-correct-days fr-many-people"><legend>{able.length} {to==='A'?'Present or Half day':'Absent'} on {shortDate(date)} · {chosen.length} ticked
      {shown.length>0&&<button type="button" onClick={()=>tick(shown.map(p=>p.number),!shown.every(p=>picked.includes(p.number)))}>{shown.every(p=>picked.includes(p.number))?'Clear all':'Tick all'}</button>}</legend>
     {shown.map(p=><label key={p.number}><input type="checkbox" checked={picked.includes(p.number)} onChange={e=>tick([p.number],e.target.checked)}/> {p.employeeId} {p.name} · {showMark(p.days[date].mark)}</label>)}
     {!shown.length&&<span className="am-note">{able.length?'No one matches the search.':`No one is ${to==='A'?'Present':'Absent'} on this date.`}</span>}
    </fieldset>}
    {chosen.length>0&&<div className="am-grid">
     <label>Reason<select required value={reason} onChange={e=>setReason(e.target.value)}><option value="">Choose the reason</option>{CORRECTION_REASONS[to].map((r,i)=><option key={r} value={r}>{i+1}. {r}</option>)}</select></label>
     <label>Remark (kept for audit)<input required minLength={CORRECTION_REMARK_MIN} maxLength={500} value={remark} onChange={e=>setRemark(e.target.value)} placeholder="Who verified it, and what happened"/></label>
    </div>}
    {chosen.length>0&&date&&<DecisionMoney ask={ask} site={site} items={chosen.map(number=>({number,date,to}))}/>}
    <button type="submit" disabled={Boolean(busy)||!chosen.length||chosen.length>CORRECTION_BATCH_MAX||!reason}>{busy==='save'?'Saving…':!chosen.length?'Tick the people':chosen.length>CORRECTION_BATCH_MAX?`At most ${CORRECTION_BATCH_MAX} in one request`:to==='A'?`Make ${chosen.length} Absent`:`Send one OTP for ${chosen.length}`}</button>
   </form>}
   {mode==='excel'&&<>
    <p className="am-note">The sheet's first row: <strong>{CORRECTION_SHEET_HEADINGS.join(' · ')}</strong>. One line per person and day. Reason is the number in the list below; Remark has at least {CORRECTION_REMARK_MIN} letters. Days of this site and month only.</p>
    <div className="fr-many-reasons">
     <div><strong>Present to Absent (A)</strong><ol>{CORRECTION_REASONS.A.map(r=><li key={r}>{r}</li>)}</ol></div>
     <div><strong>Absent to Present (P)</strong><ol>{CORRECTION_REASONS.P.map(r=><li key={r}>{r}</li>)}</ol></div>
    </div>
    <div className="fr-many-file-actions"><button type="button" onClick={downloadTemplate}>Download Excel Template</button><label className="fr-many-file">Excel file (.xlsx)<input type="file" accept=".xlsx" disabled={Boolean(busy)} onChange={readFile}/></label></div>
    {busy==='read'&&<p className="cr-progress" role="status">Reading the Excel…</p>}
    {sheet&&<>
     <p className="am-note" role="status"><strong>{sheet.file}</strong>: {sheet.items.length} line{sheet.items.length===1?'':'s'} ready ({sheetA} to Absent, {sheetP} to Present) · {sheet.problems.length} not taken.</p>
     {sheet.problems.length>0&&<table className="fr-many-table"><thead><tr><th>Row</th><th>Employee ID</th><th>Date</th><th>Why it is not taken</th></tr></thead>
      <tbody>{sheet.problems.slice(0,200).map((p,i)=><tr key={i}><td>{p.row||''}</td><td>{p.employeeId}</td><td>{p.date}</td><td>{p.why}</td></tr>)}</tbody></table>}
     {sheet.items.length>0&&<table className="fr-many-table"><thead><tr><th>Row</th><th>Employee</th><th>Date</th><th>Change</th><th>Reason</th><th>Remark</th></tr></thead>
      <tbody>{sheet.items.slice(0,200).map(i=><tr key={i.number+i.date}><td>{i.row}</td><td>{i.employeeId} {i.name}</td><td>{shortDate(i.date)}</td><td>{showMark(i.from)} → {i.to}</td><td>{i.reason}</td><td>{i.remark}</td></tr>)}</tbody></table>}
     {sheet.items.length>0&&<DecisionMoney ask={ask} site={site} items={sheet.items.map(({number,date,to})=>({number,date,to}))}/>}
     <button type="button" disabled={Boolean(busy)||!sheet.items.length||sheet.items.length>CORRECTION_BATCH_MAX||sheet.problems.length>0} onClick={()=>void send(sheet.items)}>
      {busy==='save'?'Saving…':sheet.problems.length?'Correct the file first: every line must be taken':sheetP?`${sheetA?`Make ${sheetA} Absent and s`:'S'}end one OTP for ${sheetP}`:`Make ${sheetA} Absent`}</button>
    </>}
   </>}
   {error&&<p className="cr-error" role="alert">{error}</p>}
  </div>
 </div>;
}

// Every Present / Absent change of the month, newest first: who asked, the reason and remark, and whose OTP made an
// Absent day Present. A change replaced later, an OTP not entered and a cancelled request all stay here for audit.
const CHANGE_STATE={live:'In force',sent:'Waiting for the OTP',cancelled:'Cancelled (asked again, or cancelled)',replaced:'Replaced later'};
function CorrectionAudit({ask,month,site,ReportSection}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[here,setHere]=useState(Boolean(site));
 useEffect(()=>{
  let live=true;setData(null);setError('');
  ask(`/api/final-roster/corrections?month=${month}${here&&site?'&site='+encodeURIComponent(site):''}`).then(answer=>{if(live)setData(answer);}).catch(e=>{if(live)setError(e.message);});
  return()=>{live=false};
 },[month,site,here]);
 const state=r=>r.status==='sent'&&r.expiresAt&&new Date(r.expiresAt)<new Date()?'OTP not entered in time':CHANGE_STATE[r.status]||r.status;
 const rows=(data?.corrections||[]).map((r,i)=>({...r,sr:i+1}));
 const columns=[{key:'sr',label:'Sr',value:r=>r.sr},{key:'at',label:'Asked on',value:r=>stamp(r.at)},{key:'site',label:'Site',value:r=>r.site},{key:'date',label:'Attendance date',value:r=>shortDate(r.date)},
  {key:'employeeId',label:'Emp. ID',value:r=>idLabel('CMPL',r.number)},{key:'name',label:'Employee',value:r=>r.name},
  {key:'change',label:'Change',value:r=>`${showMark(r.from)} to ${r.to}`,render:r=><span><Mark day={{mark:r.from}}/> → <Mark day={{mark:r.to}}/></span>},
  {key:'reason',label:'Reason',value:r=>r.reason},{key:'remark',label:'Remark',value:r=>r.remark},{key:'by',label:'Asked by',value:r=>r.by},
  {key:'otp',label:'OTP',value:r=>r.to==='P'?(r.approvedAt?`OTP entered by ${r.approvedBy||''} · ${stamp(r.approvedAt)}`:'Not entered'):'Not needed'},
  {key:'state',label:'State',value:r=>state(r)}];
 const total=rows.length,toA=rows.filter(r=>r.to==='A'&&r.status==='live').length,toP=rows.filter(r=>r.to==='P'&&r.status==='live').length,wait=rows.filter(r=>state(r)===CHANGE_STATE.sent).length;
 return <>
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {site&&<label className="fr-only"><input type="checkbox" checked={here} onChange={e=>setHere(e.target.checked)}/> Only {site}</label>}
  {data&&<div className="cr-summary" aria-label="Present / Absent changes"><span><strong>{count(total)}</strong> requests</span><span><strong>{count(toA)}</strong> Present to Absent in force</span><span><strong>{count(toP)}</strong> Absent to Present in force</span><span><strong>{count(wait)}</strong> waiting for the OTP</span></div>}
  <ReportSection key="fr-changes" reportKey="Final Attendance Roster present absent changes" title={`Present / Absent changes · ${here&&site?site:'all your sites'} · ${monthLabel(month)}`} category="final-roster-changes" dataReady={Boolean(data)} recordDateFilter={false}
   stepSearch stepColumnFilters
   description={`Every day changed from Present to Absent (no OTP) or from Absent to Present (OTP of ${CORRECTION_OTP_NAME}), newest first. A change replaced later and an OTP that was not entered stay here for audit.`}
   rows={rows} columns={columns} rowKey={r=>r.id} emptyMessage={data?'No day was changed in this month.':'Reading…'}/>
 </>;
}

// PH Master (owner, 4 Dec 2026): the holiday's name, the sites ticked, a date for each ticked site. Nothing enters the
// calendar and nothing leaves it without the OTP of Mohit / Manish Chadda (60 minutes); one OTP sanctions every site of the request.
// Owner, 5 Dec 2026: "you have prefixed that all the sites will have the same date … every site will have a different or
// same date that they will take manually … show me how many holidays we have already marked. Otherwise, it should not
// become double." So no date is filled in for a site: each ticked site's date is typed against it. The holidays already
// marked (the PH Master's own and the older list HR Pulse still sends) are counted and listed, and shown against each
// site; a line that would double one is stopped here, and again by the server (shared/ph-master.mjs holidayClash).
const MARKED_HEADINGS=[['date','Date'],['day','Day'],['name','Holiday'],['site','Site'],['source','Marked in'],['by','Asked by · sanctioned by']];
const markedBy=h=>h.hr?'HR Pulse Holiday Master':h.sanctionedBy?`${h.by} · OTP of ${h.sanctionedBy}`:h.by;
const markedValue=(h,key)=>key==='date'?h.date:key==='day'?weekday(h.date):key==='name'?h.name:key==='site'?holidayScopeLabel(h.scope):key==='source'?holidaySource(h):markedBy(h);
function Holidays({ask,list,onChanged}){
 const sites=(list?.sites||[]).map(s=>s.site),waiting=list?.holidayRequests||[];
 const [marked,setMarked]=useState(null),[markedError,setMarkedError]=useState('');
 const [name,setName]=useState(''),[picked,setPicked]=useState({}),[second,setSecond]=useState({}),[removing,setRemoving]=useState(''),[reason,setReason]=useState('');
 const [otps,setOtps]=useState({}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 // A request whose OTP was taken leaves at once, with the result where its box was: the page's list is read again behind it.
 const [settled,setSettled]=useState([]),[said,setSaid]=useState(''),[otpError,setOtpError]=useState(''),[fresh,setFresh]=useState({}),[saidReread,setSaidReread]=useState(true);
 // Read again whenever the page's list is read again (a holiday asked, sanctioned or removed).
 useEffect(()=>{
  let live=true;
  ask('/api/final-roster/holidays?marked=1').then(answer=>{if(live){setMarked(answer);setMarkedError('');}},e=>{if(live)setMarkedError(e.message);});
  return()=>{live=false;};
 },[list]);
 const own=marked?.holidays||[],fromHr=marked?.hrHolidays||[];
 const all=useMemo(()=>[...own,...fromHr].sort((a,b)=>a.date.localeCompare(b.date)||holidayScopeLabel(a.scope).localeCompare(holidayScopeLabel(b.scope))),[marked]);
 // The list sorts from its headings (smart sorting on every table); it opens by date, then site.
 const [shown,markedSort,changeMarkedSort]=useSortableRows(all,'',markedValue);
 const asked=waiting.filter(w=>w.action!=='remove').flatMap(w=>w.items.map(item=>({...item,name:w.name,by:w.by})));
 const ticked=sites.filter(site=>site in picked);
 // What a ticked site's date would double, once its date is typed.
 const clashOf=site=>picked[site]?holidayClash({scope:site,date:picked[site],name},all):null;
 const stopped=site=>{const clash=clashOf(site);return Boolean(clash)&&(clash.kind!=='near'||!second[site]);};
 const ready=ticked.length>0&&ticked.every(site=>picked[site]&&!stopped(site));
 const tick=site=>{setPicked(now=>{const next={...now};if(site in next)delete next[site];else next[site]='';return next;});setSecond(now=>({...now,[site]:false}));};
 const send=async(url,options,message)=>{
  setBusy(true);setError('');
  try{const answer=await ask(url,options);setName('');setPicked({});setSecond({});setRemoving('');setReason('');onChanged(typeof message==='function'?message(answer):message);}
  catch(e){setError(e.message);}finally{setBusy(false);}
 };
 const verify=async w=>{
  setBusy(true);setError('');setOtpError('');setSaid('');
  try{
   const answer=await ask('/api/final-roster/holidays/verify',{method:'POST',body:JSON.stringify({id:w.id,otp:otps[w.id]||''})});
   setFresh(now=>{const next={...now};delete next[w.id];return next;});
   const message=(answer.action==='remove'?`Holiday removed: ${answer.name}.`:`Holiday sanctioned: ${answer.name} for ${answer.holidays.length} site${answer.holidays.length===1?'':'s'}.`)+resultNote(answer);
   setSettled(now=>[...now,w.id]);setOtps(now=>({...now,[w.id]:''}));setSaid(message);setSaidReread(true);onChanged(message);
  }catch(e){setOtpError(e.message);}finally{setBusy(false);}
 };
 // Send the OTP again: the request stays, with its new valid-till time, and the earlier OTP stops working.
 const resend=async w=>{
  setBusy(true);setError('');setOtpError('');setSaid('');
  try{
   const answer=await ask('/api/final-roster/holidays/resend',{method:'POST',body:JSON.stringify({id:w.id})});
   setFresh(now=>({...now,[w.id]:answer.waiting}));setOtps(now=>({...now,[w.id]:''}));
   setSaid(`A new OTP was sent to ${PH_OTP_NAME} for ${w.name}. The earlier OTP no longer works. Enter the new one.`);setSaidReread(false);
  }catch(e){setOtpError(e.message);}finally{setBusy(false);}
 };
 const open=waiting.filter(w=>!settled.includes(w.id)).map(w=>fresh[w.id]||w);
 const sentTo=`The OTP is sent only to ${PH_OTP_NAME} (either may give it) and is valid ${PH_OTP_MINUTES} minutes. Once sanctioned, the result goes as a PDF on Telegram to Mohit and Manish Chadda, Rohit Karade and the Site HR, Office HR and RHR of every site it covers.`;
 return <div className="am-form fr-ph">
  <h2>PH Master · public holidays</h2>
  <h3>Holidays already marked · every month from November 2026</h3>
  {marked?<p className="fr-ph-count" role="status"><span><strong>{count(all.length)}</strong> already marked</span><span><strong>{count(own.length)}</strong> in the PH Master (with the OTP)</span>
    <span><strong>{count(fromHr.length)}</strong> from HR Pulse (older list)</span><span><strong>{count(asked.length)}</strong> waiting for the OTP</span></p>
   :<p className="am-note">{markedError?'':'Reading the holidays already marked…'}</p>}
  {markedError&&<p className="cr-error" role="alert">The holidays already marked could not be read: {markedError} The server still checks every site before an OTP is sent.</p>}
  {marked?.hrMissing?.length>0&&<p className="cr-error" role="alert">HR Pulse did not answer for {marked.hrMissing.map(monthLabel).join(', ')}: its holidays of those months are not in this list. They are read again before an OTP is sent.</p>}
  {marked&&(all.length?<table className="fr-many-table fr-ph-marked"><thead><tr><th>Sr</th>{MARKED_HEADINGS.map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={markedSort} onSort={changeMarkedSort} filterIcon={false}/>)}<th>Remove</th></tr></thead>
    <tbody>{shown.map((h,index)=><tr key={(h.id||'hr')+h.date+h.scope}><td>{index+1}</td><td><strong>{fullDate(h.date)}</strong></td><td>{weekday(h.date)}</td><td>{h.name}</td><td>{holidayScopeLabel(h.scope)}</td><td>{holidaySource(h)}</td>
     <td>{markedBy(h)}</td>
     <td>{h.hr?<span className="am-note">kept in HR Pulse</span>:<><button type="button" onClick={()=>{setRemoving(removing===h.id?'':h.id);setReason('');}}>{removing===h.id?'Cancel':'Remove'}</button>
      {removing===h.id&&<span className="fr-remove"><input value={reason} maxLength={500} placeholder={`Why (at least ${REASON_MIN} letters)`} onChange={e=>setReason(e.target.value)}/>
       <button type="button" disabled={busy||reason.trim().length<REASON_MIN} onClick={()=>void send('/api/final-roster/holidays/'+h.id,{method:'DELETE',body:JSON.stringify({reason})},`OTP sent to ${PH_OTP_NAME}. The holiday of ${shortDate(h.date)} stays until the OTP is entered.`)}>Send OTP to remove</button></span>}</>}</td></tr>)}</tbody></table>
   :<p className="am-note">No public holiday is marked yet.</p>)}
  {said&&<p className="am-notice fr-otp-done" role="status"><strong>{said}</strong>{saidReread?' The list of holidays and the roster are being read again now. Nothing more needs to be done.':''}</p>}
  {otpError&&<p className="cr-error" role="alert">{otpError}</p>}
  {open.length>0&&<div className="fr-ph-waiting"><h3>Waiting for the OTP of {PH_OTP_NAME}</h3>
   {open.map(w=><form key={w.id} className="fr-ph-otp" onSubmit={e=>{e.preventDefault();void verify(w);}}>
    <p><strong>{w.action==='remove'?'Remove':'New holiday'}: {w.name}</strong> · asked by {w.by} on {stamp(w.at)} · OTP valid till {stamp(w.expiresAt)}{w.reason?` · Reason: ${w.reason}`:''}</p>
    <ul className="fr-many-list">{w.items.map(item=><li key={item.scope+item.date}>{holidayScopeLabel(item.scope)} · {fullDate(item.date)} · {weekday(item.date)}{item.second?` · second holiday there${item.also?', besides '+item.also:''}`:''}</li>)}</ul>
    {holidayMoneyWords(w.action,w.money)&&<p className="fr-otp-loss" role="status"><strong>{holidayMoneyWords(w.action,w.money)}.</strong> {HOLIDAY_MONEY_NOTE}</p>}
    <label>OTP (6 digits)<input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={otps[w.id]||''} onChange={e=>setOtps(now=>({...now,[w.id]:e.target.value.replace(/\D/g,'')}))}/></label>
    <button type="submit" disabled={busy||(otps[w.id]||'').length!==6}>{busy?'Checking…':w.action==='remove'?'Enter OTP and remove':'Enter OTP and sanction'}</button>
    <button type="button" disabled={busy} onClick={()=>void resend(w)}>Send the OTP again</button>
   </form>)}</div>}
  <form className="fr-ph-new" onSubmit={e=>{e.preventDefault();void send('/api/final-roster/holidays',{method:'POST',body:JSON.stringify({name,items:ticked.map(site=>({scope:site,date:picked[site],...(second[site]&&clashOf(site)?.kind==='near'?{second:true}:{})}))})},`OTP sent to ${PH_OTP_NAME} for ${name}: ${ticked.length} site${ticked.length===1?'':'s'}. Nothing is in the calendar until the OTP is entered below.`);}}>
   <h3>New holiday</h3>
   <div className="am-grid">
    <label>Name of the holiday<input required minLength={3} maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label>
    <label> <span className="fr-ph-all"><button type="button" onClick={()=>setPicked(Object.fromEntries(sites.map(site=>[site,picked[site]||''])))}>Tick all sites</button>
     <button type="button" onClick={()=>{setPicked({});setSecond({});}}>Clear</button></span></label>
   </div>
   <p className="am-note">Tick a site and type its own date against it. No date is filled in for you: a site may have the same date as another site or a different one. The holiday goes into the month of its date; the Roster month box above is only for the roster below.</p>
   <table className="fr-many-table fr-ph-sites"><thead><tr><th>Tick</th><th>Site</th><th>Already marked at this site</th><th>Date of the holiday at this site</th></tr></thead>
    <tbody>{sites.map(site=>{
     const here=holidaysAt(all,site),queue=asked.filter(item=>holidaysAt([item],site).length>0),clash=site in picked?clashOf(site):null;
     return <tr key={site}><td><input type="checkbox" aria-label={'Holiday at '+site} checked={site in picked} onChange={()=>tick(site)}/></td><td>{site}</td>
      <td>{!marked?<span className="am-note">{markedError?'not read':'reading…'}</span>:here.length+queue.length===0?<span className="am-note">none yet</span>
       :<ul className="fr-ph-here">{here.map(h=><li key={h.date+h.scope+h.name}><strong>{fullDate(h.date)}</strong> {h.name} · {holidaySource(h)}</li>)}
        {queue.map(item=><li key={'w'+item.date+item.scope+item.name}><strong>{fullDate(item.date)}</strong> {item.name} · waiting for the OTP</li>)}</ul>}</td>
      <td>{site in picked?<><input type="date" required min="2026-11-01" aria-label={'Date at '+site} value={picked[site]} onChange={e=>setPicked(now=>({...now,[site]:e.target.value}))}/>
        {clash&&<p className="fr-ph-clash" role="alert">{clash.message}</p>}
        {clash?.kind==='near'&&<label className="fr-ph-second"><input type="checkbox" checked={Boolean(second[site])} onChange={e=>setSecond(now=>({...now,[site]:e.target.checked}))}/> Second holiday: {fullDate(picked[site])} is one more holiday at {site}</label>}</>
       :<span className="am-note">not ticked</span>}</td></tr>;
    })}</tbody></table>
   <button type="submit" disabled={busy||!ready||name.trim().length<3}>{busy?'Sending…':`Send one OTP to ${PH_OTP_NAME} for ${ticked.length} site${ticked.length===1?'':'s'}`}</button>
  </form>
  <p className="am-note">{sentTo} A holiday is added, and removed, only with that OTP; to change a date, remove the holiday and add it again. The person who asked, or {PH_OTP_NAME}, enters the OTP here. No site gets a holiday twice: the same date, or the same holiday name in the year, is refused; one more holiday at a site in the same month or within {PH_NEAR_DAYS} days is sent only with "Second holiday" ticked, and the OTP message says so. A holiday with a trip card, a punch, an OD or a VTC training is PH-W: one working day, and its PH day in the PH day column, paid as ex-gratia. A holiday not worked is PH-P (paid: one PH day in the PH day column, no working day) when the person was present (P, PH-W, OD, HD or paid leave) the day before or the day after, else PH (not paid). A holiday before the person's first working day (the joining date, or an earlier day worked) is never paid: joined on 9 Nov, the holiday of 8 Nov stays PH. The joining date is HR Pulse's joining form, else the Date Of Joining in the ERP's Excel (Employee Master), else 1 Nov 2026 is assumed. In a month locked for salary the holiday waits for the re-run of the month's salary.</p>
  {error&&<p className="cr-error" role="alert">{error}</p>}
 </div>;
}

// The user-wise report of single-punch decisions, for audit: who decided how many, and every decision under it.
function SanctionAudit({ask,month,site,ReportSection}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[user,setUser]=useState(''),[here,setHere]=useState(Boolean(site));
 useEffect(()=>{
  let live=true;setData(null);setError('');
  ask(`/api/final-roster/sanctions?month=${month}${here&&site?'&site='+encodeURIComponent(site):''}`).then(answer=>{if(live)setData(answer);}).catch(e=>{if(live)setError(e.message);});
  return()=>{live=false};
 },[month,site,here]);
 const users=data?.users||[],chosen=users.find(u=>u.login===user);
 const userColumns=[{key:'name',label:'Decided by',value:r=>r.name},{key:'login',label:'Login',value:r=>r.login},{key:'decisions',label:'Decisions',value:r=>r.decisions},
  {key:'present',label:'Made present (P)',value:r=>r.present},{key:'halfDay',label:'Made half day (HD)',value:r=>r.halfDay},{key:'absent',label:'Kept absent (A)',value:r=>r.absent},{key:'replaced',label:'Later replaced',value:r=>r.replaced}];
 const lineColumns=[{key:'at',label:'Decided on',value:r=>stamp(r.at)},{key:'site',label:'Site',value:r=>r.site},{key:'date',label:'Punch date',value:r=>shortDate(r.date)},{key:'employeeId',label:'Emp. ID',value:r=>r.employeeId},
  {key:'employeeName',label:'Employee',value:r=>r.employeeName},{key:'designation',label:'Designation',value:r=>r.designation},{key:'punch',label:'Punch',value:r=>[r.inTime&&'In '+r.inTime,r.outTime&&'Out '+r.outTime].filter(Boolean).join(', ')},
  {key:'decision',label:'Decision',value:r=>r.decision,render:r=><Mark day={{mark:r.decision}}/>},{key:'reason',label:'Reason',value:r=>r.reason},{key:'live',label:'In force',value:r=>r.replaced?'Replaced later':'Yes'}];
 return <>
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {site&&<label className="fr-only"><input type="checkbox" checked={here} onChange={e=>{setHere(e.target.checked);setUser('');}}/> Only {site}</label>}
  <ReportSection key="fr-audit-users" reportKey="Single punch audit users" title={`Step 1 · Single punch decisions by user · ${monthLabel(month)}`} category="final-roster-audit" dataReady={Boolean(data)} recordDateFilter={false}
   description="Who decided single punches (only In or only Out) in the month, and how. Press a line for every decision of that user."
   rows={users} columns={userColumns} rowKey={r=>r.login} rowClassName={r=>r.login===user?'report-row-picked':''} onRowClick={r=>setUser(r.login)} emptyMessage={data?'No single punch was decided in this month.':'Reading…'}/>
  {chosen&&<ReportSection key={'fr-audit-'+chosen.login} reportKey="Single punch audit decisions" title={`Step 2 · Decisions of ${chosen.name}`} category="final-roster-audit-lines" recordDateFilter={false}
   description="Every decision, newest first. A decision replaced later stays here for audit."
   rows={chosen.lines} columns={lineColumns} rowKey={r=>r.id} emptyMessage="No decision."/>}
 </>;
}

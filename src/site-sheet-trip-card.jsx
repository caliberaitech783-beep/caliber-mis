// Site Sheet vs Trip Card (owner, 23 Nov 2026): Reports > Manpower & OT, the tab beside Attendance Month-wise.
// The attendance Excel a site keeps by hand is uploaded (file, site, Check) and compared with Pulse-II trip cards of the
// locked dates. On screen, in the owner's step pattern:
//   Step 1  the site, with the people-days found each way
//   Step 2  date by shift: in each box the people, a blue box for "trip card present, sheet not P", an orange one for
//           "sheet P, no trip card" (under "Shift not in sheet": the sheet has no shift) and a purple one for a card at
//           another site
//   Step 3  the people of the box pressed
//   Step 4  one person day by day
// The Excel has the site's sheet coloured, the date by shift counts, the lines of each way, and the corrections.
// Nothing is saved in Pulse-II. Rules: shared/attendance-sheet-check.mjs and shared/site-sheet-days.mjs.
// Owner, 24 Nov 2026 (morning): a batch and From / To choose what is seen, at once, without reading Pulse-II again; every
// trip card of the selection is judged against the sheet: the OK ones are only counted ("need no attention") and only
// the ones that need attention are listed, each with its problem (TripCardVerdict).
// Owner, 24 Nov 2026 (same morning, PR 517): the three steps stand one under the other; Step 2 holds the site with
// "Select by" Date to date / Batch wise / Batch + dates; Check is the last step, with the download of a selection.
// Owner, 24 Nov 2026 (later): "3 tabs to select the VLB, ELB and LMV sheets, process and upload differently; the user
// selects the category of file to upload and the same way it fetches the result". The log book is now chosen BEFORE the
// upload: three tabs (SHEET_BOOKS), each with its own file, its own Check and its own result, compared with the trip
// cards of that log book only. One upload seen through a log book could not say which log book a "sheet P, no trip
// card" belongs to; a sheet uploaded as VLB can. A P whose trip card is in another log book is listed apart (teal).
// Owner, 24 Nov 2026 (afternoon): "also give the option to select all ... the combine of three of them". A fourth tab,
// All sheets (ALL_SHEETS): one sheet compared with the trip cards of VLB, ELB and LMV together, nothing listed apart.
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Download,Upload} from 'lucide-react';
import {TripCardFilters,TripCardVerdict} from './trip-card-verdict.jsx';
import {dmy,DAY_NUMBERS_CODE,sheetReadNotes} from '../shared/attendance-sheet-check.mjs';
import {ALL_SHEETS,DAY_KINDS,DAY_SUM_KEYS,SHEET_TABS,dayShiftRows,kindLabel,kindTotals,otherBookRows,personDays,sheetBookOf,sheetTabName,shiftName,wrongTab} from '../shared/site-sheet-days.mjs';
import {readAttendanceFile,sheetApi} from './attendance-sheet-run.mjs';
import SheetMonthAsk from './sheet-month-ask.jsx';
import {SELECT_BY,readSiteSheetData,selectionOf,siteSheetView,siteSheetWorkbook} from './site-sheet-run.mjs';
import {DateShiftGrid,dateShiftExport,dateShiftGrid} from './date-shift-grid.jsx';
import {downloadBlob} from './download-history.mjs';
import {DecisionButton,DecisionDialog,DeleteDialog,UndoOtpDialog,ReasonDialog,SavedChecks,VerdictLine,savedChecksApi} from './site-sheet-saved.jsx';
import {cardDecisionKey,checkCounts,checkVerdict,decisionWords,fixDecisionKey,lineSortKey,namesNotRead,otherCorrections,UNDO_OTP_NAME} from '../shared/site-sheet-saved.mjs';
import {ChangeBar,ChangesMade,DoneMoneyLine,MoneyLine,OtpChangeDialog,lineMoneyWords,sheetChangesApi} from './site-sheet-otp-change.jsx';
import {CORRECTION_OTP_NAME} from '../shared/roster-correction.mjs';
import {sheetAnswerAfterChange} from '../shared/site-sheet-otp-change.mjs';
import {decisionChoices,decisionDefault,decisionLabel} from '../shared/roster-sheet-decision.mjs';
import {employeeNumber} from '../shared/hr-employee-master.mjs';
import {applySheetFixes,dutyLinesOf,fixNeedsRead,idCandidates,summaryLines} from '../shared/site-sheet-fix.mjs';
import {FixesMade,GiveIdDialog,SummaryDrill,SummaryTable,sheetFixesApi} from './site-sheet-summary.jsx';
import {AskBox} from './site-sheet-ask.jsx';
import './attendance-sheet-check.css';
import './site-sheet-trip-card.css';

const many=(n,one,more=one+'s')=>n+' '+(n===1?one:more);
const TONE=Object.fromEntries(DAY_KINDS.map(k=>[k.key,k.tone]));
const STATE_TONE={duty:'blue',noDuty:'orange',site:'purple',uncounted:'pink',vtc:'brown',double:'cyan',book:'teal',skip:'grey'};
const TONE_COLOUR={blue:'#1d5fd1',orange:'#d46a00',purple:'#6a3fa0',pink:'#c2185b',brown:'#7a4a21'};
// day: one whole date opened from the summary (every shift of it).
const noPick={kind:'',date:'',shift:'',box:'',all:false,person:'',others:false,day:''};
const col=(key,label,extra={})=>({key,label,value:r=>r[key]===''||r[key]===undefined||r[key]===null?'—':r[key],...extra});
// A Pass or a Reject is undone only with the OTP of Mohit Chadda (owner, 6 Dec 2026: "Mohit Chadda alone").
const UNDO_NOTE='A decision is undone only with the OTP of '+UNDO_OTP_NAME+': press Undo beside it.';
const lineKey=l=>[l.row,l.date,l.shift,l.kind].join('|');
// What one log book tab holds: its file, its check, what is opened in its result and its batch and dates.
// file.numbered: the file itself and the month it was read as, kept only for a sheet whose date headings are day numbers
// (owner, 6 Dec 2026), so the month can be asked and changed without choosing the file again.
const blankTab=()=>({file:{busy:false,name:'',sheet:null,error:'',numbered:null},run:{busy:false,error:'',done:null},pick:noPick,filter:{by:'dates',from:'',to:'',batch:''}});
// The sheet of a tab as the corrections kept with its saved check read it (shared/site-sheet-fix.mjs).
const sheetOfTab=tab=>applySheetFixes(tab.file.sheet,tab.run.done?.fixes);
// made: the live changes and decisions of the site read on screen; its decisions (15 Dec 2026) count only for a tab of that site.
const decidedOf=(made,site)=>made?.site&&made.site===site?Object.fromEntries((made.list||[]).filter(c=>c.decision&&c.where==='here'&&c.number).map(c=>[c.number+'|'+c.date,c])):{};
const viewOfTab=(tab,book,made)=>tab.run.done?.data&&tab.file.sheet?siteSheetView({sheet:sheetOfTab(tab),data:tab.run.done.data,site:tab.run.done.site,...selectionOf(tab.filter),sheetBook:sheetBookOf(book),decided:decidedOf(made,tab.run.done.site)}):null;

export default function SiteSheetTripCard({session,ReportSection}){
 const [sites,setSites]=useState({list:null,error:''}),[site,setSite]=useState('');
 const [book,setBook]=useState(SHEET_TABS[0].key);
 const [tabs,setTabs]=useState(()=>Object.fromEntries(SHEET_TABS.map(b=>[b.key,blankTab()])));
 // Owner, 5 Dec 2026: every Check is saved (src/site-sheet-saved.jsx). busy: the id of the saved check being opened or deleted.
 // otp: false only for Mohit Chadda / Manish Chadda, who delete without an OTP. note: what the last Delete did.
 const [saved,setSaved]=useState({list:null,error:'',note:'',otp:true,showDeleted:false,busy:''});
 // Owner, 6 Dec 2026: two sub tabs above the page's text: "Upload" (the sheet, the site, Check) and "Saved data site wise".
 const [pane,setPane]=useState('upload');
 const wantDeleted=useRef(false);
 const loadSaved=shown=>{if(typeof shown==='boolean')wantDeleted.current=shown;const deleted=wantDeleted.current;return savedChecksApi.list(session,deleted).then(({list,otp})=>setSaved(s=>({...s,list,otp,error:'',showDeleted:deleted})),e=>setSaved(s=>({...s,list:s.list||[],error:e.message,showDeleted:deleted})));};
 useEffect(()=>{loadSaved(false);},[session.token]);
 useEffect(()=>{
  let live=true;
  sheetApi('/api/reports/manpower/attendance-sheet/sites',session).then(p=>{if(!live)return;setSites({list:p.sites||[],error:''});if(p.sites?.length===1)setSite(p.sites[0]);},e=>live&&setSites({list:[],error:e.message}));
  return()=>{live=false;};
 },[session.token]);
 // A change always names its log book: a file read or a check that ends after the user moved to another tab still lands
 // in its own tab.
 const patch=(key,change)=>setTabs(all=>({...all,[key]:{...all[key],...(typeof change==='function'?change(all[key]):change)}}));
 const tab=tabs[book],{file,run,pick,filter}=tab,active=SHEET_TABS.find(b=>b.key===book);
 // isAll: the All sheets tab. name: the tab in sentences ("VLB", or "VLB + ELB + LMV").
 const isAll=book===ALL_SHEETS.key,name=sheetTabName(book);
 const setPick=next=>patch(book,t=>({pick:typeof next==='function'?next(t.pick):next}));
 // The file is read; with a month, its day-number headings are read as the dates of that month. A file of day numbers
 // read with no month is not an error: the page asks "Month of this sheet" (SheetMonthAsk) and reads it again.
 const readFile=async(key,picked,month='')=>{
  patch(key,{run:{busy:false,error:'',done:null},pick:noPick,file:{busy:true,name:picked.name,sheet:null,error:'',numbered:month?{picked,month}:null}});
  try{const read=await readAttendanceFile(picked,undefined,{month});patch(key,t=>({file:{busy:false,name:picked.name,sheet:read,error:'',numbered:read.dayNumbers?{picked,month}:null},filter:{...t.filter,from:read.filledDates[0]||'',to:read.filledDates.at(-1)||'',batch:''}}));}
  catch(error){const asks=error.code===DAY_NUMBERS_CODE;patch(key,{file:{busy:false,name:picked.name,sheet:null,error:asks?'':error.message,numbered:asks||month?{picked,month:asks?'':month}:null}});}
 };
 const choose=event=>{const picked=event.target.files?.[0];event.target.value='';if(picked)readFile(book,picked);};
 const check=async()=>{
  const key=book,at=site,held=tabs[key];
  patch(key,{run:{busy:true,error:'',done:null},pick:noPick});
  try{
   const data=await readSiteSheetData({sheet:held.file.sheet,site:at,session});
   const from=held.filter.from&&held.filter.from>=data.range.from&&held.filter.from<=data.range.to?held.filter.from:data.range.from;
   const to=held.filter.to&&held.filter.to<=data.range.to&&held.filter.to>=from?held.filter.to:data.range.to;
   const first=siteSheetView({sheet:held.file.sheet,data,site:at,...selectionOf({...held.filter,from,to,batch:''}),sheetBook:sheetBookOf(key)});
   const made=siteSheetWorkbook(first,{fileName:held.file.name,resultFirst:true});
   downloadBlob(made.blob,made.name,{title:made.title});
   patch(key,t=>({filter:{...t.filter,from,to,batch:''},run:{busy:false,error:'',done:{data,site:at,name:made.name,saved:null,sortedLines:{},decisions:{},fixes:{},saveError:''}}}));
   // The check is saved by itself: the sheet's IDs, names, designations and marks, and the counts found. No other column.
   savedChecksApi.save(session,{site:at,logBook:key,from,to,fileName:held.file.name,sheet:held.file.sheet,counts:checkCounts(first)})
    .then(check=>{patch(key,t=>t.run.done?.data===data?{run:{...t.run,done:{...t.run.done,saved:check}}}:{});loadSaved();},
     e=>patch(key,t=>t.run.done?.data===data?{run:{...t.run,done:{...t.run.done,saveError:e.message}}}:{}));
  }catch(error){patch(key,{run:{busy:false,error:error.message,done:null}});}
 };
 // One site for every tab: another site clears every result (the files stay; Check again).
 const chooseSite=value=>{setSite(value);setTabs(all=>Object.fromEntries(Object.entries(all).map(([key,t])=>[key,{...t,run:{busy:false,error:'',done:null},pick:noPick,filter:{...t.filter,batch:''}}])));};
 // A saved check is opened by comparing its saved sheet with today's trip cards: what was corrected in Pulse-II since
 // drops off by itself. Nothing is downloaded; the steps below open as after a Check.
 const openSaved=async row=>{
  setSaved(s=>({...s,busy:row.id,error:''}));
  try{
   const check=await savedChecksApi.open(session,row.id),key=check.logBook;
   if(check.site!==site)chooseSite(check.site);
   setBook(key);
   patch(key,{file:{busy:false,name:check.fileName,sheet:check.sheet,error:'',numbered:null},run:{busy:true,error:'',done:null},pick:noPick,filter:{by:'dates',from:check.from,to:check.to,batch:''}});
   try{
    const fixed=applySheetFixes(check.sheet,check.fixes);
    const data=await readSiteSheetData({sheet:fixed,site:check.site,session});
    const from=check.from>=data.range.from&&check.from<=data.range.to?check.from:data.range.from,to=check.to<=data.range.to&&check.to>=from?check.to:data.range.to;
    const again=siteSheetView({sheet:fixed,data,site:check.site,...selectionOf({by:'dates',from,to,batch:''}),sheetBook:sheetBookOf(key)});
    patch(key,{filter:{by:'dates',from,to,batch:''},run:{busy:false,error:'',done:{data,site:check.site,name:'',saved:check,sortedLines:check.sortedLines||{},decisions:check.decisions||{},fixes:check.fixes||{},saveError:''}}});
    savedChecksApi.checked(session,check.id,checkCounts(again,check.sortedLines||{},check.decisions||{},check.fixes||{})).then(fresh=>{patch(key,t=>t.run.done?.data===data?{run:{...t.run,done:{...t.run.done,saved:{...t.run.done.saved,...fresh}}}}:{});loadSaved();},()=>{});
   }catch(error){patch(key,{run:{busy:false,error:error.message,done:null}});}
  }catch(error){setSaved(s=>({...s,error:error.message}));}
  setSaved(s=>({...s,busy:''}));
 };
 // Delete keeps the check with who, when and why (Show deleted). The result on screen stays, no longer tied to it.
 // Owner, 6 Dec 2026: only with the OTP of Mohit Chadda (he and Manish Chadda delete from their own login with the reason alone);
 // several ticked checks go under one OTP. The window (DeleteDialog) asks the reason, sends the OTP and takes it.
 const [ask,setAsk]=useState(null);
 const [pickedSaved,setPickedSaved]=useState({}),[deleting,setDeleting]=useState(null);
 const tickSaved=(ids,on)=>setPickedSaved(old=>{const next={...old};for(const id of ids){if(on)next[id]=true;else delete next[id];}return next;});
 const deleteSaved=rows=>{if(rows.length)setDeleting(rows);};
 const afterDelete=async done=>{
  const gone=new Set((done.deleted||[]).map(check=>check.id));
  setTabs(all=>Object.fromEntries(Object.entries(all).map(([key,t])=>[key,gone.has(t.run.done?.saved?.id)?{...t,run:{...t.run,done:{...t.run.done,saved:null,sortedLines:{},decisions:{},fixes:{}}}}:t])));
  setDeleting(null);setPickedSaved({});
  setSaved(s=>({...s,note:many(gone.size,'saved check')+' deleted'+(done.otpFrom?' with the OTP of '+done.otpFrom:'')+'. '+(gone.size===1?'It is':'They are')+' kept under Show deleted.'}));
  await loadSaved();
 };
 // Each tab's result is worked out from what that tab read; only its own batch and dates work it out again.
 // made: the live changes of this site and dates (read below); declared here because the views read its decisions.
 const [made,setMade]=useState({list:[],money:false,error:'',ticked:{},site:''});
 const vlb=useMemo(()=>viewOfTab(tabs.VLB,'VLB',made),[tabs.VLB.run.done?.data,tabs.VLB.file.sheet,tabs.VLB.filter,tabs.VLB.run.done?.fixes,made.list,made.site]);
 const elb=useMemo(()=>viewOfTab(tabs.ELB,'ELB',made),[tabs.ELB.run.done?.data,tabs.ELB.file.sheet,tabs.ELB.filter,tabs.ELB.run.done?.fixes,made.list,made.site]);
 const lmv=useMemo(()=>viewOfTab(tabs.LMV,'LMV',made),[tabs.LMV.run.done?.data,tabs.LMV.file.sheet,tabs.LMV.filter,tabs.LMV.run.done?.fixes,made.list,made.site]);
 const dlb=useMemo(()=>viewOfTab(tabs.DLB,'DLB',made),[tabs.DLB.run.done?.data,tabs.DLB.file.sheet,tabs.DLB.filter,tabs.DLB.run.done?.fixes,made.list,made.site]);
 const all=useMemo(()=>viewOfTab(tabs.ALL,'ALL',made),[tabs.ALL.run.done?.data,tabs.ALL.file.sheet,tabs.ALL.filter,tabs.ALL.run.done?.fixes,made.list,made.site]);
 const views={VLB:vlb,ELB:elb,LMV:lmv,DLB:dlb,ALL:all},view=views[book];
 const anyBusy=Object.values(tabs).some(t=>t.file.busy||t.run.busy),anyResult=Object.values(views).some(Boolean);
 const sheet=file.sheet,ready=Boolean(sheet&&site&&!run.busy);
 const data=run.done?.data;
 // The saved check of this tab's result and its "sorted" ticks ({lineSortKey: {by, at, remark}}).
 const savedNow=run.done?.saved||null,sortedLines=run.done?.sortedLines||{};
 // Taking a tick off needs no remark; putting one on asks for it (optional) in the page's own window.
 const sendTick=async({key,sorted,remark,tabKey,id})=>{const next=await savedChecksApi.sort(session,id,key,sorted,remark);patch(tabKey,t=>t.run.done?.saved?.id===id?{run:{...t.run,done:{...t.run.done,sortedLines:next}}}:{});loadSaved();};
 const tick=line=>{
  const key=lineSortKey(line),has=Boolean(sortedLines[key]),tabKey=book,id=savedNow.id;
  if(has)return sendTick({key,sorted:false,remark:'',tabKey,id}).catch(error=>patch(tabKey,t=>({run:{...t.run,error:error.message}})));
  setAsk({kind:'sorted',line,key,tabKey,id,busy:false,error:''});
 };
 const confirmTick=async remark=>{
  const {key,tabKey,id}=ask;
  setAsk(a=>({...a,busy:true,error:''}));
  try{await sendTick({key,sorted:true,remark,tabKey,id});setAsk(null);}
  catch(error){setAsk(a=>a&&{...a,busy:false,error:error.message});}
 };
 // Owner, 6 Dec 2026: a trip card that needs attention and an other correction are passed or rejected with a
 // description ({key: {decision, by, at, remark}}, kept with the saved check). The counts go with it, for the saved list.
 const decisions=run.done?.decisions||{},sheetFixes=run.done?.fixes||{};
 // An undecided problem opens Pass / Reject. A decided one opens Undo, which needs the OTP of Mohit Chadda
 // (owner, 6 Dec 2026: "make sure undo is done with otp to mohit chadda id"); it is not decided again without it.
 const decideOpen=item=>savedNow&&setAsk({kind:decisions[item.key]?'undo':'decide',...item,held:decisions[item.key]||null,tabKey:book,id:savedNow.id,busy:false,error:''});
 const confirmDecide=async(decision,remark)=>{
  const {key,tabKey,id}=ask,next={...decisions,[key]:{decision}};
  setAsk(a=>({...a,busy:true,error:''}));
  try{
   const kept=await savedChecksApi.decide(session,id,{key,decision,remark,counts:checkCounts(view,sortedLines,next,sheetFixes)});
   patch(tabKey,t=>t.run.done?.saved?.id===id?{run:{...t.run,done:{...t.run.done,decisions:kept}}}:{});
   setAsk(null);loadSaved();
  }catch(error){setAsk(a=>a&&{...a,busy:false,error:error.message});}
 };
 // Undo beside Passed and beside Rejected: the OTP window (UndoOtpDialog) sends the OTP and takes it; after it the
 // decisions it answers with are kept and the saved list is read again. The counts sent are the counts without the decision.
 const undoCounts=()=>{const next={...decisions};delete next[ask.key];return checkCounts(view,sortedLines,next,sheetFixes);};
 const afterUndo=kept=>{const {tabKey,id}=ask;patch(tabKey,t=>t.run.done?.saved?.id===id?{run:{...t.run,done:{...t.run.done,decisions:kept}}}:{});setAsk(null);loadSaved();};
 const decideColumn=open=>({key:'decision',label:'Pass / Reject',value:r=>r.decision?decisionWords(r.decision):'Left',render:r=><DecisionButton held={r.decision} onOpen={()=>open(r)} onUndo={()=>open(r)}/>});
 const openCard=card=>decideOpen({key:cardDecisionKey(card),about:[card.employeeId,card.name,card.dateLabel,card.shiftLabel].filter(Boolean).join(' · '),problem:[card.problem,card.correction].filter(Boolean).join(' — ')});
 const openFix=fix=>decideOpen({key:fix.decisionKey,about:[fix.label,fix.id,fix.name||fix.pulseName,fix.dateLabel].filter(Boolean).join(' · '),problem:fix.correction||''});
 const cardDecide=savedNow?{of:card=>decisions[cardDecisionKey(card)]||null,onOpen:openCard,column:decideColumn(openCard),note:UNDO_NOTE}:null;
 const done=view?{...view,name:run.done.name}:null,result=view?.result;
 const fixes=useMemo(()=>otherCorrections(result).map((fix,index)=>({...fix,decisionKey:fixDecisionKey(fix),key:fixDecisionKey(fix)+'#'+index,dateLabel:dmy(fix.date)})),[result]);
 const fixRows=fixes.map(fix=>({...fix,decision:decisions[fix.decisionKey]||null})),fixLeft=fixRows.filter(fix=>fix.decision?.decision!=='pass'&&!(fix.kind.startsWith('name-')&&sheetFixes['hr|ROW'+fix.row])).length;
 const fixColumns=[col('label','Correction'),col('id','EMP. ID'),col('name','Name in sheet'),col('pulseName','Name in Pulse-II'),col('dateLabel','Date'),col('sheetSays','Sheet says'),col('pulseSays','Pulse-II says'),col('correction','Correction required'),...(savedNow?[decideColumn(openFix)]:[])];
 const lines=view?.lines||[];
 // Owner, 6 Dec 2026: ticked lines of any colour are changed in Pulse-II with one OTP of Mohit Chadda / Manish Chadda
 // (src/site-sheet-otp-change.jsx). ticked: {book|lineSortKey: true}; made: the live changes of this site and dates.
 // changed: {text, reading} said after an OTP change (reading: Pulse-II is still being read again). madeTurn: reads the
 // list of changes again at once after a change taken back. rereads: {tab: the number of its latest read after a change}.
 // Owner, 15 Dec 2026: each line is decided (A → P, P + OT, A, remove OT) for the Final Attendance Roster only; chosen:
 // {book|lineSortKey: decision}, else what the sheet says (decisionDefault).
 const [ticked,setTicked]=useState({}),[change,setChange]=useState(null),[changed,setChanged]=useState(null),[chosen,setChosen]=useState({});
 const [madeTurn,setMadeTurn]=useState(0),rereads=useRef({});
 const tickKey=line=>book+'|'+lineSortKey(line);
 const decisionOf=line=>chosen[tickKey(line)]||decisionDefault(line);
 const tickedLines=useMemo(()=>lines.filter(l=>ticked[book+'|'+lineSortKey(l)]).map(l=>({...l,decision:chosen[book+'|'+lineSortKey(l)]||decisionDefault(l)})),[lines,ticked,book,chosen]);
 const doneSite=run.done?.site||'',rangeFrom=data?.range.from||'',rangeTo=data?.range.to||'';
 useEffect(()=>{
  if(!doneSite||!rangeFrom)return setMade({list:[],money:false,error:'',ticked:{},site:''});
  let live=true;
  sheetChangesApi.list(session,{site:doneSite,from:rangeFrom,to:rangeTo}).then(read=>live&&setMade({list:read.list,money:read.money,error:'',ticked:{},site:doneSite}),e=>live&&setMade({list:[],money:false,error:e.message,ticked:{},site:''}));
  return()=>{live=false;};
 },[data,doneSite,rangeFrom,rangeTo,session.token,madeTurn]);
 // Tentative loss and profit (owner, 6 Dec 2026): the per-day rates of the sheet's people, given only to a login that
 // may see the site's salary (Office HR, RHR, Director, MIS administrator); null for everyone else, and nothing is shown.
 const [rates,setRates]=useState(null);
 const sheetPeople=tab.file.sheet?.people;
 useEffect(()=>{
  setRates(null);
  if(!doneSite||!rangeFrom||!sheetPeople?.length)return;
  let live=true;
  sheetChangesApi.rates(session,{site:doneSite,from:rangeFrom,to:rangeTo,ids:sheetPeople.map(p=>p.id)}).then(answer=>live&&setRates(answer.allowed?answer.rates||{}:null),()=>{});
  return()=>{live=false;};
 },[doneSite,rangeFrom,rangeTo,sheetPeople,session.token]);
 // After the OTP (owner, 6 Dec 2026: "I have given OTP also, but still it is not getting removed"): the change was made,
 // but reading a month of Pulse-II again takes a minute or more, and until then the line stayed on screen under "Compared
 // with Pulse-II again". Now the lines sent with the OTP leave the steps at once (sheetAnswerAfterChange), the note says
 // that Pulse-II is still being read, and says "Compared" only when that read has ended. The read is asked fresh, and
 // only the latest one of a tab is taken (rereads), for the sheet it was asked for.
 const afterChange=async answer=>{
  const key=book,held=tabs[key],to=change?.to,sent=to==='P'||to==='A'?change.lines||tickedLines:[];
  setChange(null);setTicked({});
  // A decision for the Final Attendance Roster (15 Dec 2026) changes nothing Pulse-II reads here: the decided lines leave the
  // steps at once (they are put in the list of changes until it is read again), and the saved check is counted again.
  if(to==='decide'||(to==='back'&&change?.changes?.every(c=>c.decision))){
   const told=Array.isArray(answer.resultSentTo)?answer.resultSentTo.length:0,pdf=told?' The result PDF (English and Hindi) is sent to '+many(told,'person','people')+' on the MIS Telegram bot.':'';
   if(to==='decide'){
    const site=held.run.done.site,now=new Date().toISOString();
    const stand=(change.lines||tickedLines).map(l=>({id:'new-'+lineSortKey(l),site,date:l.date,shift:'',employeeId:l.id,employeeName:l.pulseName||l.name||'',number:employeeNumber(l.id),decision:l.decision,kind:l.kind,where:'here',sheetSays:l.sheetSays,remark:l.remark||'',by:'',otpFrom:answer.otpFrom,at:now}));
    setMade(m=>m.site===site?{...m,list:[...m.list.filter(c=>!stand.some(s=>s.number===c.number&&s.date===c.date&&c.where==='here')),...stand]}:m);
   }
   setChanged({text:[answer.decided&&many(answer.decided,'line')+' decided for the Final Attendance Roster',answer.back&&answer.back+' taken back'].filter(Boolean).join(' · ')+' with the OTP of '+answer.otpFrom+'. Only the Final Attendance Roster changes; the trip cards stay as they are.'+pdf,reading:false});
   setChosen({});setMadeTurn(n=>n+1);
   patch(key,t=>t.run.done?{run:{...t.run,done:{...t.run.done,recount:Date.now()}}}:{});
   return;
  }
  // The result (one PDF, English then Hindi) goes to everyone on the MIS Telegram bot; the line says to how many.
  const told=Array.isArray(answer.resultSentTo)?answer.resultSentTo.length:0;
  const said=[answer.present&&answer.present+' made Present',answer.absent&&answer.absent+' made Absent',answer.back&&answer.back+' taken back'].filter(Boolean).join(' · ')+' with the OTP of '+answer.otpFrom+'.';
  const pdf=told?' The result PDF (English and Hindi) is sent to '+many(told,'person','people')+' on the MIS Telegram bot.':'';
  const turn=(rereads.current[key]||0)+1,mine=t=>rereads.current[key]===turn&&t.run.done&&t.file.sheet===held.file.sheet&&t.run.done.site===held.run.done.site;
  rereads.current[key]=turn;
  setChanged({text:said+(sent.length?' The changed lines have left the steps below.':'')+pdf,reading:true});
  if(sent.length)patch(key,t=>mine(t)?{run:{...t.run,done:{...t.run.done,data:{...t.run.done.data,attendance:sheetAnswerAfterChange(t.run.done.data.attendance,{site:t.run.done.site,lines:sent,to})}}}}:{});
  else setMadeTurn(n=>n+1);
  try{
   const fresh=await readSiteSheetData({sheet:sheetOfTab(held),site:held.run.done.site,session,fresh:true});
   if(rereads.current[key]!==turn)return;
   patch(key,t=>mine(t)?{run:{...t.run,done:{...t.run.done,data:fresh,recount:turn}}}:{});
   setChanged({text:said+' Compared with Pulse-II again.'+pdf,reading:false});
  }catch(error){
   if(rereads.current[key]!==turn)return;
   setChanged({text:said+pdf,reading:false});
   patch(key,t=>mine(t)?{run:{...t.run,error:'The change is made. Pulse-II could not be read again: '+error.message+' Open the check again.'}}:{});
  }
 };
 // Once that read is back, the saved check is told the counts it found (recount), so the Saved checks list shows the
 // problems left after the change without the check being opened again. Once for each read, also across tab changes.
 const recount=run.done?.recount||0,recounted=useRef({});
 useEffect(()=>{
  if(!recount||recounted.current[book]===recount||!savedNow||!view)return;
  recounted.current[book]=recount;
  const key=book,id=savedNow.id;
  savedChecksApi.checked(session,id,checkCounts(view,sortedLines,decisions,sheetFixes)).then(kept=>{patch(key,t=>t.run.done?.saved?.id===id?{run:{...t.run,done:{...t.run.done,saved:{...t.run.done.saved,...kept}}}}:{});loadSaved();},()=>{});
 },[book,recount]);
 // The verdict is of the whole sheet in the dates compared, every batch; it is said before the steps.
 const verdict=useMemo(()=>view?checkVerdict(checkCounts(view,sortedLines,decisions,sheetFixes)):null,[view,sortedLines,decisions,sheetFixes]);
 // Owner, 6 Dec 2026: every figure of the summary opens its list, and the lists correct the sheet as it is read
 // (src/site-sheet-summary.jsx). sum: {tab: the line open}. A correction is kept with the saved check; a given ID and
 // a person read into the sheet are people the first read did not ask Pulse-II for, so Pulse-II is read again for them.
 const [sum,setSum]=useState({}),[give,setGive]=useState(null);
 const keepFixes=(tabKey,id,kept,read)=>{
  const held=tabs[tabKey],mine=t=>t.run.done?.saved?.id===id;
  patch(tabKey,t=>mine(t)?{run:{...t.run,done:{...t.run.done,fixes:kept,...(read?{}:{recount:Date.now()})}}}:{});
  if(!read)return;
  const turn=(rereads.current[tabKey]||0)+1;rereads.current[tabKey]=turn;
  setChanged({text:'The correction is kept with the saved check.',reading:true});
  readSiteSheetData({sheet:applySheetFixes(held.file.sheet,kept),site:held.run.done.site,session}).then(fresh=>{
   if(rereads.current[tabKey]!==turn)return;
   patch(tabKey,t=>mine(t)?{run:{...t.run,done:{...t.run.done,data:fresh,recount:Date.now()}}}:{});
   setChanged({text:'The correction is kept with the saved check. Compared with Pulse-II again.',reading:false});
  },error=>{
   if(rereads.current[tabKey]!==turn)return;
   setChanged(null);patch(tabKey,t=>mine(t)?{run:{...t.run,error:'The correction is kept. Pulse-II could not be read again: '+error.message+' Open the check again.'}}:{});
  });
 };
 const sendFix=async items=>{const tabKey=book,id=savedNow.id;keepFixes(tabKey,id,await sheetFixesApi.fix(session,id,items),items.some(item=>item.kind==='add'));};
 const backFix=async keys=>{const tabKey=book,id=savedNow.id;keepFixes(tabKey,id,await sheetFixesApi.back(session,id,keys),keys.some(fixNeedsRead));};
 const afterGive=answer=>{keepFixes(give.tabKey,give.id,answer.fixes||{},true);setGive(null);};
 // Nothing left: the whole result turns green (owner, 6 Dec 2026).
 const allGreen=verdict?.tone==='ok'||verdict?.tone==='done';
 const setChoice=change=>patch(book,t=>({filter:{...t.filter,...change},pick:noPick}));
 const download=()=>{const made=siteSheetWorkbook(view,{fileName:file.name,resultFirst:true,sortedLines,decisions,fixes:sheetFixes});downloadBlob(made.blob,made.name,{title:made.title});patch(book,t=>({run:{...t.run,done:{...t.run.done,name:made.name}}}));};
 const totals=useMemo(()=>kindTotals(lines),[lines]);
 const shown=useMemo(()=>pick.kind?lines.filter(l=>l.kind===pick.kind):lines,[lines,pick.kind]);
 const grid=useMemo(()=>dateShiftGrid(dayShiftRows(shown),{sumKeys:DAY_SUM_KEYS}),[shown]);
 // "Sheet VTC, no VTC Training entry" (owner, 6 Dec 2026: V in a site sheet is VTC) is shown only when the check found
 // such a day, so a sheet with no V reads as before.
 const kindsShown=useMemo(()=>DAY_KINDS.filter(k=>!['vtc','moreOt','lessOt'].includes(k.key)||totals[k.key]?.lines>0),[totals]);
 const others=useMemo(()=>otherBookRows(result),[result]),misplaced=useMemo(()=>wrongTab(result),[result]);
 const boxes=pick.kind?[]:DAY_KINDS.filter(k=>totals[k.key]?.lines>0).map(k=>({key:k.key,className:'ssc-'+k.tone,label:k.label}));
 const dayColumns=[{key:'total',label:'Day total',value:s=>s.total}];
 const opened=pick.all||Boolean(pick.date)||Boolean(pick.day);
 const listed=opened?shown.filter(l=>(pick.all||(pick.day?l.date===pick.day:l.date===pick.date&&l.shift===pick.shift))&&(!pick.box||l.kind===pick.box))
  .map(l=>({...l,key:lineKey(l),dateLabel:dmy(l.date),shiftLabel:shiftName(l.shift),kindLabel:kindLabel(l.kind),tick:sortedLines[lineSortKey(l)]||null})):[];
 const person=pick.person&&result?result.rows.find(r=>String(r.row)===String(pick.person)):null;
 const days=person?personDays(person).map(d=>({...d,dateLabel:dmy(d.date)})):[];
 const period=result?.dates.compared.length?dmy(result.dates.compared[0])+' to '+dmy(result.dates.compared.at(-1)):'';
 const way=pick.kind?kindLabel(pick.kind):'both ways';
 const openKind=key=>setPick({...noPick,kind:pick.kind===key?'':key});
 // What a tab says about itself before it is opened.
 const noteOf=key=>{
  const t=tabs[key],v=views[key];
  if(t.file.busy)return {tone:'wait',text:'Reading the file…'};
  if(t.run.busy)return {tone:'wait',text:'Comparing with Pulse-II…'};
  if(v&&t.run.done?.saved&&checkVerdict(checkCounts(v,t.run.done.sortedLines,t.run.done.decisions,t.run.done.fixes)).tone==='done')return {tone:'ok',text:'Checked: 0 problems left'};
  if(v){const cards=v.summary.attention,missing=v.lines.filter(l=>l.kind==='noCard').length,uncounted=v.lines.filter(l=>l.kind==='uncounted').length,vtc=v.lines.filter(l=>l.kind==='vtc').length;
   return {tone:cards||missing||uncounted||vtc?'bad':'ok',text:cards||missing||uncounted||vtc?cards+(cards===1?' trip card needs':' trip cards need')+' attention · '+missing+' sheet P, no trip card'+(uncounted?' · '+uncounted+' card not counted':'')+(vtc?' · '+vtc+' sheet VTC, no VTC entry':''):'Checked: nothing needs attention'};}
  if(t.file.error||t.run.error)return {tone:'bad',text:'Could not be checked: open this tab'};
  if(t.file.numbered&&!t.file.sheet)return {tone:'wait',text:'Choose the month of this sheet'};
  return t.file.sheet?{tone:'wait',text:'File chosen: press Check'}:{tone:'none',text:'No file yet'};
 };

 const siteRow=result?{id:'site',site:result.site,dates:result.dates.judged.length,people:result.totals.judged,...Object.fromEntries(kindsShown.map(k=>[k.key,totals[k.key]?.lines||0])),book:others.length}:null;
 const siteColumns=[col('site','Site'),col('dates','Dates compared (locked)'),col('people','People compared day by day'),
  ...kindsShown.map(k=>({key:k.key,label:k.label,value:r=>r[k.key],render:r=><button type="button" className={'ssc-num ssc-'+k.tone} disabled={!r[k.key]} aria-pressed={pick.kind===k.key} aria-label={k.label+' · '+r[k.key]} onClick={()=>openKind(k.key)}>{r[k.key]}<small>{many(totals[k.key]?.people||0,'person','people')}</small></button>})),
  ...(isAll?[]:[{key:'book',label:'Sheet P, belongs to another log book',value:r=>r.book,render:r=><button type="button" className="ssc-num ssc-teal" disabled={!r.book} aria-pressed={pick.others} aria-label={'Sheet P, belongs to another log book · '+many(r.book,'person','people')} onClick={()=>setPick(p=>({...p,others:!p.others}))}>{r.book}<small>{r.book===1?'person':'people'}</small></button>}])];
 const exported=dateShiftExport(grid,{count:r=>r.total,countLabel:'people',boxes,shiftLabel:shiftName,dayColumns});
 // A box is one date and shift: those two columns show only when every date is open.
 const step3Columns=[{key:'pick',label:'Tick',value:()=>'',render:r=><input type="checkbox" aria-label={'Tick '+r.id+' '+r.dateLabel} checked={Boolean(ticked[tickKey(r)])} onClick={event=>event.stopPropagation()} onChange={event=>setTicked(all=>{const next={...all};if(event.target.checked)next[tickKey(r)]=true;else delete next[tickKey(r)];return next;})}/>},
  // Owner, 15 Dec 2026: "give power here whether to make that A to P or give double duty". Choosing ticks the line.
  {key:'decision',label:'Decision',value:r=>decisionChoices(r.kind).length?decisionLabel(decisionOf(r)):'',render:r=>decisionChoices(r.kind).length
   ?<select className="ssc-decision" aria-label={'Decision for '+r.id+' '+r.dateLabel} value={decisionOf(r)} onClick={event=>event.stopPropagation()} onChange={event=>{const value=event.target.value;setChosen(all=>({...all,[tickKey(r)]:value}));setTicked(all=>({...all,[tickKey(r)]:true}));}}>
     {decisionChoices(r.kind).map(choice=><option key={choice} value={choice}>{decisionLabel(choice)}</option>)}</select>
   :<span className="ssc-ask-hint">{r.kind==='vtc'?'Put right in VTC Training':'—'}</span>},
  ...(pick.all?[col('dateLabel','Date'),col('shiftLabel','Shift')]:pick.day?[col('shiftLabel','Shift')]:[]),...(pick.box||pick.kind?[]:[col('kindLabel','Mismatch')]),col('id','EMP. ID'),col('name','Name in sheet'),col('pulseName','Name in Pulse-II'),col('designation','Designation'),
  col('sheetSays','Sheet says'),col('pulseSays','Pulse-II says'),...(rates?[{key:'money',label:'Tentative amount',value:r=>lineMoneyWords(r,rates)}]:[]),...(listed.some(l=>l.nearest)?[col('nearest','Nearest shift worked here')]:[]),...(listed.some(l=>l.books)?[col('books','Trip cards / log books')]:[]),
  // A line of a saved check is ticked once it is corrected; the tick stays when the sheet is compared again.
  ...(savedNow?[{key:'tick',label:'Sorted out',value:r=>r.tick?'Sorted · '+r.tick.by+(r.tick.remark?' · '+r.tick.remark:''):'',
   render:r=><button type="button" className={'ssc-tick'+(r.tick?' ssc-ticked':'')} aria-pressed={Boolean(r.tick)} title={r.tick?'Sorted by '+r.tick.by+(r.tick.remark?' · '+r.tick.remark:'')+' · press to take the tick off':'Tick once this line is corrected'} onClick={event=>{event.stopPropagation();tick(r);}}>{r.tick?'✓ Sorted':'Mark sorted'}</button>}]:[])];
 // The correction is one sentence per way: said once above the table (the Excel keeps it on every line).
 const advice=[...new Set(listed.map(l=>l.correction))];
 const step4Columns=[col('dateLabel','Date'),col('sheetSays','Sheet says'),col('pulseSays','Pulse-II says'),col('result','Result'),col('books','Trip cards / log books'),col('equipment','Equipment')];
 const otherColumns=[col('id','EMP. ID'),col('name','Name in sheet'),col('pulseName','Name in Pulse-II'),col('designation','Designation'),col('books','Belongs to log book'),col('which','Which days'),
  col('days','P days in the sheet'),col('cardDays','With a trip card there'),col('noCardDays','With no trip card'),col('datesLabel','Dates')];
 const where=pick.all?'All dates':pick.day?dmy(pick.day)+' · every shift':dmy(pick.date)+' · '+shiftName(pick.shift);
 const sumLines=summaryLines(result,{name,isAll,otherBook:others.length}),sumLine=sumLines.find(line=>line.key===sum[book]&&line.key!=='otherBook')||null;
 const openSum=key=>key==='otherBook'?setPick(p=>({...p,others:!p.others})):setSum(all=>({...all,[book]:all[book]===key?'':key}));

 return <div className={'asc-page ssc-page'+(allGreen?' ssc-all-green':'')}>
  <div className="ssc-panes" role="tablist" aria-label="Site Sheet vs Trip Card">
   <button type="button" role="tab" aria-selected={pane==='upload'} onClick={()=>setPane('upload')}>Upload</button>
   <button type="button" role="tab" aria-selected={pane==='saved'} onClick={()=>setPane('saved')}>Saved data site wise{saved.list?' ('+saved.list.filter(c=>!c.deleted).length+')':''}</button>
  </div>
  <p className="asc-intro">The site's attendance Excel is checked one log book at a time, or all four together. Choose <b>VLB</b>, <b>ELB</b>, <b>LMV</b>, <b>DLB</b> or <b>All sheets</b> (VLB + ELB + LMV + DLB together), upload the sheet of that log book (one line per employee with EMP. ID, NAME and DESIGNATION, and one column per date marked P or A; V is read as VTC training; where the date headings are only the day numbers 1 to 31, the month of the sheet is asked), choose the site and press Check. Pulse-II compares it with the trip cards, log books and zero-trip entries of that log book only (under All sheets: of the four log books together), on the locked dates, both ways: <b>trip card present, sheet not P</b>, and <b>sheet P, no trip card</b>. Each log book keeps its own file and its own result: press its tab to see it. Every Check is saved under <b>Saved data site wise</b>, with only the EMP. ID, name, designation and marks of the sheet. A check changes nothing in Pulse-II: a ticked line of Step 3 is made Present or Absent only with the OTP of {CORRECTION_OTP_NAME}.</p>
  {pane==='saved'&&<SavedChecks ReportSection={ReportSection} saved={saved} openId={savedNow?.id||''} busy={saved.busy} onOpen={openSaved} onDelete={deleteSaved} onShowDeleted={loadSaved} ticked={pickedSaved} onTick={tickSaved} needsOtp={saved.otp}/>}
  {deleting&&<DeleteDialog key={'delete-'+deleting.map(r=>r.id).join('-')} session={session} rows={deleting} needsOtp={saved.otp} onDone={afterDelete} onCancel={()=>setDeleting(null)}/>}
  {ask?.kind==='sorted'&&<ReasonDialog key={'sorted-'+ask.key} title="Mark this mismatch sorted?" about={[ask.line.id,ask.line.name||ask.line.pulseName,dmy(ask.line.date)].filter(Boolean).join(' · ')+'. The tick stays when this check is compared again.'} label="How was it corrected? (optional)" confirmLabel="Mark sorted" busy={ask.busy} error={ask.error} onConfirm={confirmTick} onCancel={()=>setAsk(null)}/>}
  {ask?.kind==='decide'&&<DecisionDialog key={'decide-'+ask.key} about={ask.about} problem={ask.problem} busy={ask.busy} error={ask.error} onDecide={confirmDecide} onCancel={()=>setAsk(null)}/>}
  {ask?.kind==='undo'&&<UndoOtpDialog key={'undo-'+ask.key} session={session} checkId={ask.id} itemKey={ask.key} about={ask.about} held={ask.held} counts={undoCounts} onDone={afterUndo} onCancel={()=>setAsk(null)}/>}
  {give&&<GiveIdDialog key={'give-'+give.line.row} session={session} checkId={give.id} line={give.line} candidates={idCandidates(view,give.line.name,data?.master?.sitePeople)} dutiesOf={number=>dutyLinesOf(view,number)} onDone={afterGive} onCancel={()=>setGive(null)}/>}
  {change&&<OtpChangeDialog key={'change-'+change.to} rates={rates} session={session} site={doneSite} to={change.to} lines={change.lines||tickedLines} changes={change.changes||[]} onDone={afterChange} onCancel={()=>setChange(null)}/>}
  {pane==='upload'&&<><section className="ssc-books" aria-label="Log book of the sheet">
   <h2>Which sheet are you uploading?</h2>
   <div className="ssc-book-tabs" role="tablist" aria-label="Log book of the sheet">
    {SHEET_TABS.map(b=>{const note=noteOf(b.key);return <button key={b.key} type="button" role="tab" className={b.key===ALL_SHEETS.key?'ssc-book-all':undefined} aria-selected={book===b.key} onClick={()=>setBook(b.key)}>
     <b>{b.label}</b><span>{b.about}</span>{tabs[b.key].file.name&&<em>{tabs[b.key].file.name}</em>}<small className={'ssc-book-'+note.tone}>{note.text}</small></button>;})}
   </div>
  </section>
  <div className="asc-steps ssc-steps" role="tabpanel" aria-label={active.label}>
   <section className="asc-step"><h2>1 · {name} attendance Excel of the site</h2>
    <label className={'asc-upload'+(file.busy?' busy':'')}><Upload size={16}/>{file.busy?'Reading the file…':sheet?'Choose another '+name+' file':'Choose the '+name+' Excel file'}<input type="file" accept=".xlsx,.xlsm,.xlk" disabled={file.busy||run.busy} onChange={choose}/></label>
    {file.numbered&&<SheetMonthAsk fileName={file.name} month={file.numbered.month} done={Boolean(sheet)} busy={file.busy} disabled={run.busy} onRead={month=>readFile(book,file.numbered.picked,month)}/>}
    {sheet&&<p className="asc-note" role="status"><strong>{file.name}</strong> · sheet “{sheet.sheetName}” · {many(sheet.people.length,'employee')} · {sheet.filledDates.length?'marks from '+dmy(sheet.filledDates[0])+' to '+dmy(sheet.filledDates.at(-1)):'no date is marked'}{sheet.missingDates.length?' · no column for '+sheet.missingDates.map(dmy).join(', '):''}{sheetReadNotes(sheet).map(note=>' · '+note).join('')}</p>}
    {file.error&&<p className="asc-error" role="alert">{file.name}: {file.error}</p>}
    {!sheet&&!file.busy&&!file.error&&!file.numbered&&isAll&&<p className="asc-hint">Upload the site's one sheet for everyone (drivers and operators of every log book). It is compared with the VLB, ELB, LMV and DLB entries together: a P with a saved entry in any of the four is a match, and nobody is listed apart.</p>}
    {!sheet&&!file.busy&&!file.error&&!file.numbered&&!isAll&&<p className="asc-hint">Only the people of the {active.about.split(' · ')[0]} belong in this file. If the site keeps one sheet for everyone, upload that same file here: the people who belong to another log book (their trip cards are there, or they have none and their designation belongs there) are listed apart.</p>}
   </section>
   {/* Owner, 24 Nov 2026: the batch and dates sit in Step 2 with the site, so Check is the last step. The log book is not
       chosen here any more: it is the tab chosen above, before the upload. */}
   <section className="asc-step"><h2>2 · Site, batch and dates</h2>
    <TripCardFilters tabs={false} filter={filter} onChange={setChoice} min={data?.range.from||sheet?.filledDates[0]} max={data?.range.to||sheet?.filledDates.at(-1)}
     batches={view?.batches} disabled={run.busy||!sheet} checked={Boolean(view)} ways={SELECT_BY}>
     <label>Site<select aria-label="Site of this attendance sheet" value={site} disabled={anyBusy||!sites.list} onChange={e=>chooseSite(e.target.value)}>
      <option value="">{sites.list?'Select the site':'Reading your sites…'}</option>{(sites.list||[]).map(name=><option key={name} value={name}>{name}</option>)}
     </select></label>
    </TripCardFilters>
    {sites.error&&<p className="asc-error" role="alert">{sites.error}</p>}
    {sites.list&&!sites.list.length&&!sites.error&&<p className="asc-error" role="alert">No site is assigned to your login.</p>}
    {!sheet&&<p className="asc-hint">{file.numbered?'The dates open once the month of this sheet is chosen in Step 1.':'The dates open once the '+name+' Excel file is chosen in Step 1.'}</p>}
    {sheet&&filter.by==='batch'&&<p className="asc-hint">Batch wise: every date of the sheet{period?' ('+period+')':''}.{view?'':' The batches are listed after Check.'}</p>}
    {sheet&&filter.by==='both'&&!view&&<p className="asc-hint">The batches are listed after Check.</p>}
    {anyResult&&<p className="asc-hint">One site for the VLB, ELB, LMV, DLB and All sheets tabs. Another site clears every result; the files stay.</p>}
   </section>
   <section className="asc-step"><h2>3 · Check</h2>
    <div className="ssc-run-row">
     <button type="button" className="asc-run" disabled={!ready} onClick={check}><Download size={16}/>{run.busy?'Comparing with Pulse-II…':'Check '+name+' and download Excel'}</button>
     {view&&<button type="button" className="asc-run light" disabled={run.busy} onClick={download}><Download size={16}/>Download Excel of this selection</button>}
    </div>
    {run.busy&&<p className="asc-note" role="status">Reading Pulse-II attendance of these dates. A full month takes up to a minute.</p>}
    {!sheet&&!file.busy&&<p className="asc-hint">{file.numbered?'Choose the month of this sheet in Step 1 first.':'Choose the '+name+' Excel file first.'}</p>}{sheet&&!site&&<p className="asc-hint">Select the site.</p>}
   </section>
  </div></>}
  {run.error&&<p className="asc-error" role="alert">{run.error}</p>}
  {misplaced?.mixed&&<p className="ssc-mixed-sheet" role="status">This file holds the people of other log books too, as one sheet for the whole site does. The {book} result below covers the <b>{many(misplaced.judged,'person','people')} compared with {book} trip cards</b>. {misplaced.books.map(b=>b.people+' belong to '+b.book).join(', ')}{misplaced.shared?' ('+misplaced.shared+' of them to more than one)':''}: they are listed apart under "belongs to another log book" and not counted here. To check them, open the {misplaced.books.map(b=>b.book+' sheet').join(' or ')} tab and upload the same file there, or the <b>All sheets</b> tab to compare everyone at once.</p>}
  {misplaced&&!misplaced.mixed&&<p className="ssc-wrong-tab" role="alert">Is this the {misplaced.book} sheet? {misplaced.whole} of the {result.totals.people} people in this file belong wholly to another log book ({misplaced.book}: {misplaced.people}), and only {result.totals.judged} can be compared with {book} trip cards. Open the <b>{misplaced.book} sheet</b> tab and upload this file there.</p>}
  {verdict&&<VerdictLine verdict={verdict} saved={savedNow}/>}
  {run.done?.saveError&&<p className="asc-error" role="alert">This check could not be saved: {run.done.saveError} The result below is complete; press Check again to save it.</p>}
  {result&&namesNotRead(result)&&<p className="ssc-notice" role="status">Names were not compared: no NAME column of this sheet was read. Head the column NAME (or EMPLOYEE NAME) and check again.</p>}
  {result&&<TripCardVerdict key={'ssc-verdict-'+book+'-'+done.name} view={view} ReportSection={ReportSection} withSheet against={'the '+name+' sheet'} site={result.site} period={period} decide={cardDecide}/>}
  {result&&fixRows.length>0&&<ReportSection key={'ssc-fixes-'+book+'-'+done.name} title={'Other corrections (EMP. ID, name, site or mark) · '+fixRows.length+' · '+fixLeft+' left'} category="site-sheet-trip-card-fixes"
   description={'The corrections that are not one person on one date: an EMP. ID, a name, a site, a mark or a person not in the sheet.'+(savedNow?' Press a line, write the description, then Pass or Reject. A passed line is no longer left; a rejected one stays left until it is corrected. '+UNDO_NOTE:'')}
   rows={fixRows} columns={fixColumns} rowKey={r=>r.key} rowClassName={r=>r.decision?.decision==='pass'?'tcv-row-passed':r.decision?.decision==='reject'?'tcv-row-rejected':''} onRowClick={savedNow?openFix:undefined} recordDateFilter={false}/>}
  {result&&<>
   <section className="asc-result" aria-label={'Result of the '+name+' check'}>
    <h2>{result.site} · {name} sheet · {period||'no date to compare'} · {many(result.totals.corrections,'correction')} for {many(result.totals.peopleWithCorrections,'employee')}</h2>
    {done.name?<p className="asc-note" role="status">The Excel <strong>{done.name}</strong> is in your Downloads folder and in Download History (the folder button at the top). <button type="button" className="asc-again" onClick={download}>Download again</button></p>
     :<p className="asc-note" role="status">Opened from Saved checks and compared with Pulse-II again just now. No Excel was downloaded. <button type="button" className="asc-again" onClick={download}>Download Excel</button></p>}
    {view.batch&&<p className="asc-hint">These counts are the whole {name} sheet from {dmy(view.from)} to {dmy(view.to)}, every batch. The trip card lines and the date by shift below are batch {view.batch} only; "Sheet P, no trip card" has no card, so no batch: it shows under All batches.</p>}
    {/* Owner, 6 Dec 2026: every line has its Sr. No. and its figure opens the list behind it (src/site-sheet-summary.jsx). */}
    <SummaryTable lines={sumLines} open={sumLine?.key||(pick.others?'otherBook':'')} onOpen={openSum}/>
    <p className="asc-hint">Press a figure to see its list under this table.{savedNow?' Names, a line with no EMP. ID and a person who is not in the sheet are corrected from their lists.':''}</p>
    {done.range.cut&&<p className="asc-hint">The sheet covers more than 31 days: only the first 31 are compared.</p>}
   </section>
   {/* Owner, 6 Dec 2026: type the problem; Claude answers from this check and suggests, the user presses (src/site-sheet-ask.jsx). */}
   {savedNow&&<AskBox key={'ssc-askbox-'+book+'-'+savedNow.id} ReportSection={ReportSection} session={session} checkId={savedNow.id} view={view} name={name} sumLines={sumLines} fixes={sheetFixes} decisions={decisions} sortedLines={sortedLines}
    onOpen={key=>setSum(all=>({...all,[book]:key}))} onFix={sendFix} onLines={(to,picked)=>setChange({to,lines:picked})} onGiveId={row=>setGive({line:row,tabKey:book,id:savedNow.id})}/>}
   {sumLine&&<SummaryDrill key={'ssc-sum-'+book+'-'+sumLine.key} ReportSection={ReportSection} line={sumLine} view={view} saved={savedNow} fixes={sheetFixes} decisions={decisions} decideColumn={savedNow?decideColumn(openFix):null} openFix={savedNow?openFix:null}
    onFix={sendFix} onBack={backFix} onGiveId={row=>setGive({line:row,tabKey:book,id:savedNow.id})} onAbsent={picked=>setChange({to:'A',lines:picked})} onOpenDate={date=>setPick(p=>({...noPick,others:p.others,day:date}))}/>}
   {savedNow&&<FixesMade key={'ssc-fixes-made-'+book} ReportSection={ReportSection} fixes={sheetFixes} onBack={backFix}/>}
   <ReportSection key={'ssc-site-'+book+'-'+done.name} title={'Step 1 · '+result.site+' · '+name+' trip card against the '+name+' sheet · '+period} category="site-sheet-trip-card-site" description={'People-days each way: one person on one date. Press a number to see only that way in the date by shift table.'+(isAll?' VLB, ELB, LMV and DLB entries are counted together.':' The last column counts people: marked P in this sheet, with the trip card in another log book.')} rows={[siteRow]} columns={siteColumns} rowKey={r=>r.id} showSearch={false} recordDateFilter={false}/>
   {pick.others&&!isAll&&<ReportSection key={'ssc-others-'+book+'-'+done.name} title={'In the '+book+' sheet, belongs to another log book · '+many(others.length,'person','people')} category="site-sheet-trip-card-other-book" description={'Marked P in the '+book+' sheet, but they belong to another log book. They are present: nothing is counted against '+book+' and nothing is listed as a missing card. "Some days" = the card of those dates is in another log book. "Every trip card" = no '+book+' trip card on any compared date. "By designation, no trip card" = no card in any log book; others with the same designation have their cards in another log book (or, when none has a card, the designation belongs there: a drill operator to ELB), so the missing cards count under that tab. Press a line for that person day by day.'} rows={others} columns={otherColumns} rowKey={r=>r.key} rowClassName={r=>'ssc-row-teal'+(String(pick.person)===String(r.row)?' report-row-picked':'')} onRowClick={r=>setPick(p=>({...p,person:String(r.row)}))} recordDateFilter={false} emptyMessage="Nobody."/>}
   <ReportSection key={'ssc-dates-'+book+'-'+done.name+'-'+pick.kind} title={'Step 2 · '+result.site+' · '+name+' · date by shift · '+way} category="site-sheet-trip-card-dates" description="In each box: the people of that date and shift, then a coloured box for each way. The site sheet has dates only, no shift: a person the sheet marks P with no trip card at all is under Shift not in sheet. Press a box for its people, All dates for everyone." rows={exported.rows} columns={exported.columns} rowKey={r=>r.id} showSearch={false} recordDateFilter={false}>
    <div className="ssc-kinds" role="group" aria-label="Ways shown">
     <button type="button" aria-pressed={!pick.kind} onClick={()=>setPick(p=>({...noPick,others:p.others}))}>Both ways <small>{lines.length}</small></button>
     {kindsShown.map(k=><button key={k.key} type="button" className={'ssc-'+k.tone} aria-pressed={pick.kind===k.key} disabled={!totals[k.key]?.lines} onClick={()=>openKind(k.key)}>{k.label} <small>{totals[k.key]?.lines||0}</small></button>)}
    </div>
    <p className="ssc-legend">{kindsShown.map(k=><span key={k.key} style={{'--ssc-tone':TONE_COLOUR[k.tone]}}>{k.label}</span>)}</p>
    <DateShiftGrid grid={grid} count={r=>r.total} countLabel="people" boxes={boxes} dayColumns={dayColumns} shiftLabel={shiftName}
     onOpen={(r,box)=>setPick(p=>({...p,date:r.date,shift:r.shift,box,all:false,person:''}))} onOpenAll={()=>setPick(p=>({...p,date:'',shift:'',box:'',all:true,person:''}))}
     isPicked={r=>!pick.all&&pick.date===r.date&&pick.shift===r.shift} pickedBox={pick.box} allPicked={pick.all} ariaLabel={name+' trip card against the sheet by date and shift'}
     emptyMessage={lines.length?'Nothing this way.':'No date of this sheet differs from Pulse-II '+name+' trip cards.'}/>
   </ReportSection>
   {changed&&<p className="asc-note" role="status" aria-busy={changed.reading}>{changed.text}{changed.reading&&<b> Pulse-II is being read again to confirm; a month can take a minute or two. Nothing more needs to be done.</b>}</p>}
   {opened?<ReportSection key={'ssc-people-'+book+'-'+done.name+'-'+pick.kind+'-'+where+'-'+pick.box} title={'Step 3 · '+result.site+' · '+name+' · '+where+' · '+(pick.box?kindLabel(pick.box):way)+' · people'} category="site-sheet-trip-card-people" description={many(listed.length,'line')+' · '+many(new Set(listed.map(l=>l.id)).size,'person','people')+' · Press a line for that person day by day. Tick lines and press Make Present or Make Absent under this step to change them in Pulse-II with the OTP of '+CORRECTION_OTP_NAME+'.'+(advice.length===1?' Correction: '+advice[0]:'')} rows={listed} columns={step3Columns} rowKey={r=>r.key} rowClassName={r=>'ssc-row-'+TONE[r.kind]+(r.tick?' ssc-row-sorted':'')+(String(pick.person)===String(r.row)?' report-row-picked':'')} onRowClick={r=>setPick(p=>({...p,person:String(r.row)}))} recordDateFilter={false} emptyMessage="Nobody in this box."/>
    :lines.length?<p className="ssc-notice">Press a box in the date by shift table to see its people, then a person for his days.</p>:null}
   {rates&&<MoneyLine lines={lines} rates={rates}/>}
   {opened&&<ChangeBar rates={rates} ticked={tickedLines} shown={listed.length} onTickShown={()=>setTicked(all=>({...all,...Object.fromEntries(listed.map(l=>[tickKey(l),true]))}))} onClear={()=>setTicked({})} onAsk={to=>setChange({to})}
    onSet={decision=>setChosen(all=>({...all,...Object.fromEntries(tickedLines.filter(l=>decisionChoices(l.kind).includes(decision)).map(l=>[tickKey(l),decision]))}))}/>}
   {person&&<ReportSection key={'ssc-person-'+book+'-'+done.name+'-'+person.row} title={'Step 4 · '+(person.name||person.id)+' · '+person.id+' · day by day'} category="site-sheet-trip-card-person" description={(person.designation||'')+' · Row '+person.row+' of the '+name+' sheet · every date of the sheet, the mark beside Pulse-II.'} rows={days} columns={step4Columns} rowKey={r=>r.id} rowClassName={r=>STATE_TONE[r.state]?'ssc-row-'+STATE_TONE[r.state]:''} recordDateFilter={false}/>}
   {made.error&&<p className="asc-error" role="alert">The changes made with the Director OTP could not be read: {made.error}</p>}
   {made.money&&made.list.length>0&&<DoneMoneyLine changes={made.list}/>}
   {made.list.length>0&&<ChangesMade ReportSection={ReportSection} site={result.site} period={dmy(rangeFrom)+' to '+dmy(rangeTo)} changes={made.list} money={made.money} ticked={made.ticked} onTick={(id,on)=>setMade(m=>({...m,ticked:{...m.ticked,[id]:on}}))} onTakeBack={changes=>setChange({to:'back',changes})}/>}
  </>}
 </div>;
}

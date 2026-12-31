import {cardOperatorsLabel} from '../shared/one-elb-card-per-person.mjs';
import {transferPeriodLabel} from '../shared/log-book-transfers.mjs';
import {MANUAL_SHIFTS,manualShiftChoices,manualShiftWindow} from '../shared/manual-shift.mjs';
import {lmvBatchDuty,LMV_NOT_IN_SHIFT_B,EIGHT_HOURS_ONLY} from '../shared/duty-shift.mjs';
import {newRulesApplyOn} from '../shared/duty-date-rules.mjs';
import {isJayantSite} from '../shared/site-shift-hours.mjs';
import './log-book-readability.css';
import PreviousReadings,{usePreviousReadings,useOpeningFromPrevious,useGapReasons} from './previous-readings.jsx';
import {compactLogBookLabel,tripSerialNumber} from '../shared/log-book-labels.mjs';
import {resolveTripEquipment,validateTripEquipment} from '../shared/trip-equipment-validation.mjs';
import {loadingMachines} from '../shared/equipment-kind.mjs';
import {vlbEntryFields,sameVlbEntryContext,withLmvEntrySite} from './vlb-entry-context.mjs';
import WorkOrderJobSelect from './work-order-job-select.jsx';
import ManualLogBookDetails from './manual-log-book-details.jsx';
import {blankJob,blankBreakdown,padManualRows} from '../shared/manual-log-book-details.mjs';
import {idleShiftHours} from '../shared/breakdown-hours-source.mjs';
import BreakdownHoursField from './breakdown-hours-field.jsx';
import MeterFaultApproval from './meter-fault-approval.jsx';
import {logBookEmployees} from '../shared/log-book-employees.mjs';
import {blankTrip,TRIP_CARD_ROWS,tripCardForRow} from '../shared/trip-entry.mjs';
import SmartSelect from './smart-select.jsx';
import DoorCombobox from './door-combobox.jsx';
import ManualAliasDialog from './manual-alias-dialog.jsx';
import {missingAssetMessage} from './log-book-asset-options.mjs';
import {saveManualLogBook,confirmedManualLogBook} from './manual-log-book-save.mjs';
import {vlbCountedTrips} from '../shared/vlb-trip-handover.mjs';
import {gapBreakdownMinutes} from '../shared/tipper-breakdown.mjs';
import {activeWorkOrders,matchingWorkOrders,machineSummary,machineTripTotal,CARD_SHIFTS,machineLabel,latestWorkOrder,interTripGap,tripRunGap,tripEquipmentRequired,kmrMeterReplaced,hmrMeterReplaced,shiftMeterIssues,normalizeCardShift,bookShiftCode} from '../shared/trip-card-rules.mjs';
import {fixedMinuteInput,manualTimeValue,resolveShiftTime,shiftTimeInputValue,timeWithinShift} from '../shared/manual-trip-time.mjs';
import EmployeeIdLookup from './employee-id-lookup.jsx';
import ManualBookDate from './manual-book-date.jsx';
import {continueManualRemark,advanceLogBookField,focusNextLogBookField,isEmptyTripPlaceholder} from './log-book-enter-navigation.mjs';
import TableSmartPrint from './table-smart-print.jsx';
import ActionsTable from './actions-table.jsx';
import {SortableHeader,sortRowsBlanksLast} from './sortable-table.jsx';
import React,{useEffect,useState,useRef} from 'react';

import {Plus,Save,Trash2,RotateCcw,BookOpen,Search,ChevronsLeft,ChevronsRight,Pencil,Printer,X,LogOut,Info,ListFilter} from 'lucide-react';

import {canonicalSiteName} from '../shared/site-location.mjs';
import {assetForSiteOnDate} from '../shared/equipment-transfer-history.mjs';

import './log-book-form.css';



const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());

const fresh=()=>({bookDate:today(),bookDateSource:'system',location:'',assetId:'',workOrderId:'',employeeId:'',secondOperatorId:'',handoverHmr:'',shiftId:'',shiftHours:8,openingKmr:'',closingKmr:'',openingHmr:'',closingHmr:'',meterFaultApprovalId:'',meterFaultMeters:[],aFormNo:'',remark:'',timeMode:'with',trips:Array.from({length:5},blankTrip),jobDetails:Array.from({length:2},blankJob),breakdownDetails:Array.from({length:2},blankBreakdown),manualAttributes:[],manualAttachments:[],openingEngineHmr:'',closingEngineHmr:'',requestKey:crypto.randomUUID()});

const delta=(opening,closing)=>opening!==''&&closing!==''&&Number(closing)>=Number(opening)?Math.round((Number(closing)-Number(opening))*1000)/1000:null;

const fixed=value=>value==null?'—':Number(value).toFixed(2);
const display=value=>value===null||value===undefined?'—':Number(value).toLocaleString('en-IN',{maximumFractionDigits:3});
// Saved log books list: click a heading to sort (numbers by value, blanks at the bottom); it opens in the saved order.
const savedBookColumns=[['bookNo','Book NO'],['bookDate','Date'],['location','Location'],['door','Door NO'],['shift','Shift'],['employee','Driver'],['workHmr','Work HMR']];
const savedBookTripColumns=[['openingTrips','Opening trips'],['endingTrips','Ending trips'],['countedTrips','Counted trips']];
const savedBookNumber=value=>{const text=String(value??'').trim();const number=Number(text);return text&&Number.isFinite(number)?number:text;};
function savedBookValue(row={},key){
 const data=row.data||{};
 if(key==='bookNo')return row.book_no||'';
 if(key==='bookDate')return data.bookDate||'';
 if(key==='location')return data.location||'';
 if(key==='door')return data.door||'';
 if(key==='shift')return data.shiftName||'';
 if(key==='employee')return cardOperatorsLabel(data)||'';
 if(key==='workHmr')return savedBookNumber(data.totalWorkingHmr);
 if(key==='openingTrips')return savedBookNumber(data.openingTrips);
 if(key==='endingTrips')return savedBookNumber(data.endingTrips);
 if(key==='countedTrips')return savedBookNumber(data.completedTrips??data.totalTrips);
 return '';
}

const gap=(start,end)=>{if(!/^\d{2}:\d{2}(?::\d{2})?$/.test(start)||!/^\d{2}:\d{2}(?::\d{2})?$/.test(end))return null;const seconds=t=>t.split(':').reduce((sum,v,i)=>sum+Number(v)*[3600,60,1][i],0);return Math.round(((seconds(end)-seconds(start)+86400)%86400)/60*1000)/1000;};

function Field({label,children,hint,wide=false,skipEnter=false,enterOrder,issue}){return <label data-enter-order={enterOrder} data-enter-skip={skipEnter||undefined} className={`logbook-field${wide?' wide':''}${issue?' logbook-meter-invalid':''}`}><span title={label}>{compactLogBookLabel(label)}</span>{issue?React.Children.map(children,child=>React.isValidElement(child)?React.cloneElement(child,{'aria-invalid':true}):child):children}{hint&&<small>{hint}</small>}{issue&&<small role="alert">{issue}</small>}</label>}



export default function LogBookForm({kind,session,onExit,onBulkScan,vlbBatch,initialRecord,onSaved,inlineEdit=false,scanEdit=false,canSaveNext=false,focusField,fleetReconciliation=null,ReportSection}){

 const lmv=kind==='lmv',vehicle=kind==='vehicle'||lmv,title=lmv?'LMV Log Book':vehicle?'Vehicle Log Book':'Equipment Log Book';

 const [form,setForm]=useState(fresh),[saved,setSaved]=useState(null),[options,setOptions]=useState(null),[records,setRecords]=useState([]),[nextCursor,setNextCursor]=useState(null),[query,setQuery]=useState(''),[error,setError]=useState(''),[success,setSuccess]=useState(''),[working,setWorking]=useState(false),[loading,setLoading]=useState(true);

 const [hours,setHours]=useState(null),[hoursError,setHoursError]=useState(''),[hoursLoading,setHoursLoading]=useState(false);
 const [hoursRefresh,setHoursRefresh]=useState(0);
 const [editing,setEditing]=useState(true),[showDelete,setShowDelete]=useState(false),[showStatus,setShowStatus]=useState(false);
 const initialLocationFocused=useRef(false);
 const advanceAfterSave=useRef(false);
 useEffect(()=>{
  if(scanEdit&&error)formRef.current?.closest('.scan-draft')?.scrollTo({top:0});
 },[scanEdit,error,working]);
 const [registerOpen,setRegisterOpen]=useState(false);
 const formRef=useRef(null);
 // Manual entry: a machine written on the card that no Pulse door matches is paired to a Pulse record here (same alias rules and OTP as scanning).
 const [aliasWritten,setAliasWritten]=useState('');
 const [showSaveConfirm,setShowSaveConfirm]=useState(false);
 const [unconfirmedSave,setUnconfirmedSave]=useState(false);
 const [tripCard,setTripCard]=useState(0);
 const [registerSort,setRegisterSort]=useState({key:'',direction:'asc'});
 const changeRegisterSort=key=>setRegisterSort(current=>({key,direction:current.key===key&&current.direction==='asc'?'desc':'asc'}));
 const hasContinuation=form.trips.length>TRIP_CARD_ROWS;
 const activeTripCard=hasContinuation?tripCard:0;

 useEffect(()=>{
   const saveShortcut=event=>{
     if(!(event.ctrlKey||event.metaKey)||event.key.toLowerCase()!=='s'||event.altKey)return;
     event.preventDefault();
     if(event.repeat||event.isComposing||!editing||working||loading||showDelete||showSaveConfirm)return;
     document.getElementById('logbook-entry-form')?.requestSubmit();
   };
   window.addEventListener('keydown',saveShortcut);
   return()=>window.removeEventListener('keydown',saveShortcut);
 },[editing,working,loading,showDelete||showSaveConfirm]);

 const api=async(url,config={})=>{if(inlineEdit&&vlbBatch&&url.startsWith('/api/log-books/'))url+=(url.includes('?')?'&':'?')+'siteBatchEdit=1&batchId='+encodeURIComponent(vlbBatch.id);const response=await fetch(url,{...config,headers:{Authorization:`Bearer ${session.token}`,'Content-Type':'application/json',...config.headers}});const body=await response.json().catch(()=>({}));if(!response.ok)throw Object.assign(new Error(body.error||'Could not reach the log book service.'),{details:body});return body;};

 const loadOptions=async()=>{
  const masters=await api('/api/log-books/options');
  return lmv?withLmvEntrySite(masters,session,api):masters;
 };

 const loadRegister=async(before)=>{if(vlbBatch){const batch=await api('/api/vlb-batches/'+vlbBatch.id);setRecords((kind==='lmv'?batch.lmvRecords:batch.records)||[]);setNextCursor(null);return;}const data=await api(`/api/log-books/${kind}${before?'?before='+encodeURIComponent(before):''}`);setRecords(current=>before?[...current,...data.records]:data.records);setNextCursor(data.nextCursor);};

 const load=async()=>{
  setLoading(true);setError('');
  const register=async()=>{
   try{const list=await (initialRecord?null:api(vlbBatch?'/api/vlb-batches/'+vlbBatch.id:`/api/log-books/${kind}`));if(list){setRecords((vlbBatch&&kind==='lmv'?list.lmvRecords:list.records)||[]);setNextCursor(list.nextCursor);}}
   catch(error){setError(error.message);}
  };
  const registerRequest=register();
  try{setOptions(await loadOptions());}catch(error){setError(error.message);}finally{setLoading(false);}
  await registerRequest;
 };

 useEffect(()=>{void load()},[kind,session.token]);

 useEffect(()=>{
   if(loading||!options||!editing||saved||initialLocationFocused.current)return;
   const frame=requestAnimationFrame(()=>{
     const location=document.getElementById('logbook-entry-form')?.querySelector('.logbook-fields .logbook-field input:not([type="hidden"]):not([readonly]), .logbook-fields .logbook-field select');
     if(location&&!location.matches(':disabled')){
       location.focus();
       initialLocationFocused.current=true;
     }
   });
   return()=>cancelAnimationFrame(frame);
 },[vehicle,loading,options,editing,saved]);

 useEffect(()=>{
   if(!inlineEdit||!editing||loading||!options)return;
   const formNode=formRef.current;
   const field=focusField==='trips'?formNode?.querySelector('.logbook-vehicle-trips'):
     [...(formNode?.querySelectorAll('.logbook-field > span[title]')||[])].find(label=>label.title===focusField)?.parentElement;
   const target=field?.querySelector('input:not([readonly]):not([type="hidden"]),select,textarea,[role="combobox"]')||formNode;
   if(scanEdit)target?.focus({preventScroll:true});else target?.focus();
 },[inlineEdit,editing,loading,options,focusField,scanEdit]);

 const update=(key,value)=>{if(vlbBatch&&['location','bookDate'].includes(key))return;setForm(current=>({...current,[key]:value,...(!lmv&&key==='manualShift'&&['day','night'].includes(value)?{shiftHours:12}:{}),...(key==='bookDate'?{bookDateSource:'manual'}:{}),...(['bookDate','assetId','location','shiftId','shiftHours','manualShift'].includes(key)?{manualBreakdownHours:''}:{})}));setSuccess('');};

 const assetMessage=missingAssetMessage(options,kind,form.location);
 const reloadDoors=async()=>{setWorking(true);setError('');try{setOptions(await loadOptions());setSuccess('Equipment Master reloaded. Your entry has been kept.')}catch(e){setError(e.message)}finally{setWorking(false)}};

 const shifts=(options?.shifts||[]).filter(shift=>lmv||!form.location||!shift.site||canonicalSiteName(shift.site)===canonicalSiteName(form.location));
 const baseShift=shifts.find(shift=>String(shift.id)===String(form.shiftId));
 let selectedShift=baseShift,manualShiftError='';try{if(baseShift)selectedShift=manualShiftWindow({...form,shiftHours:form.shiftHours||CARD_SHIFTS[form.cardShift]?.hours||8},baseShift,shifts,{flexible:lmv});}catch(error){manualShiftError=error.message;}
 // Day / Night is for LMV only from duty date 1 Dec 2026 (owner, 2 Dec 2026; shared/duty-shift.mjs): the Shift list of a
 // VLB or ELB offers it only for an earlier duty date, or as the choice the saved card already holds.
 // The strict shift rule (owner, 3 Dec 2026; shared/duty-shift.mjs), duty date from 1 Dec 2026. LMV: Day only in a
 // Shift A batch, Night only in a Shift C batch, no entry in a Shift B batch; the one shift the batch allows is filled
 // in. VLB and ELB: 8 Hrs only (Jayant keeps its own hours). A saved card keeps what it holds; the save checks it all again.
 const strictShift=newRulesApplyOn(form.bookDate),lmvBatchShift=lmv&&strictShift?bookShiftCode(form.cardShift):'';
 const lmvDuty=lmvBatchShift?lmvBatchDuty(lmvBatchShift):'';
 const eightOnly=strictShift&&!lmv&&!isJayantSite(form)&&Number(saved?.data?.shiftHours)!==12&&!['day','night'].includes(form.manualShift);
 const dayNightChoices=manualShiftChoices({kind,bookDate:form.bookDate,saved:saved?.data?.manualShift||'',batchShift:lmvBatchShift});
 if(!manualShiftError&&lmvBatchShift==='S2'&&!saved)manualShiftError=LMV_NOT_IN_SHIFT_B;
 if(!manualShiftError&&eightOnly&&Number(form.shiftHours)===12)manualShiftError=EIGHT_HOURS_ONLY;
 if(!manualShiftError&&MANUAL_SHIFTS.some(shift=>shift.value===form.manualShift)&&!dayNightChoices.some(shift=>shift.value===form.manualShift))manualShiftError=lmv?'In this batch an LMV entry is '+(lmvDuty==='night'?'Night':'Day')+' only from 1 December 2026. Select '+(lmvDuty==='night'?'Night':'Day')+'.':'Day / Night is for LMV only from 1 December 2026. Select Shift A, B or C from the list; VLB and ELB shifts are 8 hours.';
 const shiftTimeHint=selectedShift?manualTimeValue(selectedShift.startTime)+'–'+manualTimeValue(selectedShift.endTime):'';

 const selectLocation=location=>setForm(current=>({...current,location,assetId:'',employeeId:'',shiftId:'',workOrderId:'',manualShift:'',manualBreakdownHours:''}));
 const tripContracts=activeWorkOrders(options?.workOrders||[],form.location,form.bookDate);
 const eligibleWorkOrders=matchingWorkOrders(options?.workOrders||[],form.location,form.bookDate);
 useEffect(()=>{if(!editing||inlineEdit)return;setForm(current=>{const latest=latestWorkOrder(options?.workOrders||[],current.location,current.bookDate);const id=eligibleWorkOrders.some(r=>r.id===String(current.workOrderId))?current.workOrderId:latest?latest.id:'';return id===current.workOrderId?current:{...current,workOrderId:id};});},[form.location,form.bookDate,options,editing,vehicle,inlineEdit]);
 const employee=options?.employees.find(row=>row.id===String(form.employeeId));
 const secondOperator=options?.employees.find(row=>row.id===String(form.secondOperatorId));
 const selectSecondOperator=id=>{if(id&&String(id)===String(form.employeeId)){setError('Select two different operators.');return;}setError('');update('secondOperatorId',id);};
 const siteEmployees=logBookEmployees(options?.employees,form.location,form.bookDate);

 const asset=options?.assets.find(row=>row.id===String(form.assetId));
 // A new manual card opens at its machine's previous closing (shared/previous-readings.mjs). A saved card and a scanned
 // card keep their own opening.
 const readingMeters=vehicle?[{label:'KMR',opening:'openingKmr',closing:'closingKmr'},{label:'HMR',opening:'openingHmr',closing:'closingHmr'}]:[{label:'HMR',opening:'openingHmr',closing:'closingHmr'}];
 const previousReadings=usePreviousReadings({token:session.token,kind,assetId:form.assetId,bookDate:form.bookDate,location:form.location,cardNumber:form.scanCardNumber||(vehicle?form.aFormNo:form.jobCardNo)||'',
  shift:bookShiftCode(form.bookShiftCode)||bookShiftCode(form.cardShift)||bookShiftCode(vlbBatch?.shift)||bookShiftCode(form.manualShift)||bookShiftCode(baseShift?.shiftCode)||bookShiftCode(baseShift?.name),
  enabled:editing&&!saved&&!initialRecord&&!inlineEdit&&!form.scanCardId});
 const useReading=(key,value)=>{setForm(current=>({...current,[key]:value}));setSuccess('');};
 useOpeningFromPrevious(previousReadings,form,useReading,readingMeters.map(meter=>meter.opening));
 // The difference from the previous card and its reason (shared/meter-gap.mjs), sent with the card as meterGapReasons.
 const gapReasons=useGapReasons(session.token);
 // Water Tanker, Diesel Tanker, Service Van, Shift Van, Bus and LMV carry no trips: no trip rows, HMR and KMR both
 // required (owner, 24 Nov 2026; shared/equipment-kind.mjs isNoTripVehicle).
 const noTrips=vehicle&&Boolean(asset?.noTrips||lmv);
 const hmrRequired=!lmv||noTrips;
 const transferNote=transferPeriodLabel(asset,form,selectedShift);

 const datedAssets=(options?.assets||[]).map(asset=>assetForSiteOnDate(asset,form.location,form.bookDate));
 const tripEquipmentOptions=loadingMachines(datedAssets).filter(asset=>form.location&&canonicalSiteName(asset.site)===canonicalSiteName(form.location));
 const tripEquipmentValues=new Set(tripEquipmentOptions.map(asset=>machineLabel(asset.door||asset.name)));
 const equipmentValidation=vehicle?validateTripEquipment({...form,trips:noTrips?[]:form.trips.filter(row=>!isEmptyTripPlaceholder(row))},datedAssets):{draft:form,issues:{}};
 const replacedKmr=vehicle&&kmrMeterReplaced(form,kind);
 const meterIssues=vehicle?shiftMeterIssues(form,kind):{};
 const replacedHmr=vehicle&&hmrMeterReplaced(form);
 const approvedFaults=new Set(form.meterFaultMeters||form.meterFaultApproval?.meters||[]);
 const kmr=approvedFaults.has('Kmr')?null:replacedKmr?delta(0,form.replacementKmr??''):delta(form.openingKmr,form.closingKmr),hmr=approvedFaults.has('Hmr')?null:replacedHmr?delta(0,form.replacementHmr??''):delta(form.openingHmr,form.closingHmr);

 useEffect(()=>{const controller=new AbortController();setHours(null);setHoursError('');if(!form.bookDate||!form.assetId||!form.shiftId||!form.location){setHoursLoading(false);return;}setHoursLoading(true);const timer=setTimeout(()=>{api('/api/log-books/hours',{method:'POST',signal:controller.signal,body:JSON.stringify({bookDate:form.bookDate,assetId:form.assetId,shiftId:form.shiftId,location:form.location,shiftHours:form.shiftHours||CARD_SHIFTS[form.cardShift]?.hours||8,manualEntry:true,manualShift:form.manualShift,runningHours:hmr})}).then(value=>{if(!controller.signal.aborted)setHours(value)}).catch(e=>{if(!controller.signal.aborted)setHoursError(e.message)}).finally(()=>{if(!controller.signal.aborted)setHoursLoading(false)});},500);return ()=>{controller.abort();clearTimeout(timer)};},[vehicle,form.bookDate,form.assetId,form.shiftId,form.location,form.shiftHours,form.manualShift,hmr,session.token,hoursRefresh]);

 // A card entered by hand with 0 trips shows the driver's biometric punch for its date (owner, 24 Nov 2026).
 const zeroTripCard=vehicle&&!form.scanCardId&&!equipmentValidation.draft.trips.some(row=>Number(row.tripCount)>0);
 const [attendance,setAttendance]=useState(null);
 useEffect(()=>{setAttendance(null);if(!zeroTripCard||!editing||!form.employeeId||!form.bookDate||!form.location)return;const controller=new AbortController();setAttendance({status:'loading'});
  const timer=setTimeout(()=>{api('/api/log-books/attendance-check',{method:'POST',signal:controller.signal,body:JSON.stringify({location:form.location,bookDate:form.bookDate,employeeId:form.employeeId,cardShift:form.cardShift||''})})
   .then(value=>{if(!controller.signal.aborted)setAttendance(value)}).catch(e=>{if(!controller.signal.aborted)setAttendance({status:'error',message:e.message})});},400);
  return ()=>{clearTimeout(timer);controller.abort();};},[zeroTripCard,editing,form.employeeId,form.bookDate,form.location,form.cardShift]);

 const entryLocation=(lmv&&options?.lmvEntrySite)||options?.accountLocation||'';
 useEffect(()=>{if(saved||!lmvDuty||form.manualShift===lmvDuty)return;setForm(current=>({...current,manualShift:lmvDuty,shiftHours:12}));},[saved,lmvDuty,form.manualShift]);
 useEffect(()=>{if(saved)return;if(vlbBatch){setForm(current=>{const fields=vlbEntryFields(vlbBatch,options),duty=lmv&&newRulesApplyOn(fields.bookDate)?lmvBatchDuty(vlbBatch.shift):'';return {...current,...fields,...(duty?{manualShift:duty,shiftHours:12}:{})};});return;}setForm(current=>current.location===entryLocation||lmv&&options?.canSelectSite&&current.location?current:{...current,location:entryLocation,assetId:'',employeeId:'',shiftId:'',workOrderId:'',manualBreakdownHours:''});},[vehicle,saved,options,vlbBatch?.id]);


 const selectAsset=id=>{const row=options?.assets.find(asset=>asset.id===id);setForm(current=>({...current,assetId:id,manualBreakdownHours:'',...(!current.location&&row?.site?{location:row.site,shiftId:''}:{})}));setSuccess('');};

 const focusTrip=(index,root=formRef.current)=>{setTripCard(tripCardForRow(index));requestAnimationFrame(()=>{const input=root?.querySelector('[data-trip-equipment="'+index+'"]');input?.focus();input?.scrollIntoView?.({block:'nearest'});});};
 const addTrip=()=>{const index=form.trips.length;if(index>=300)return;update('trips',[...form.trips,blankTrip()]);focusTrip(index);};
 const revealInvalidTrip=event=>{const input=event.target;const row=input.closest?.('tr[data-trip-card]');if(!row?.hidden)return;event.preventDefault();const first=event.currentTarget.querySelector('input:invalid, select:invalid, textarea:invalid');if(first!==input)return;setTripCard(Number(row.dataset.tripCard));requestAnimationFrame(()=>input.reportValidity());};
 const setTrip=(index,key,value)=>setForm(current=>({...current,trips:current.trips.map((row,i)=>i===index?{...row,[key]:value}:row)}));

 const viewSource=async()=>{try{const r=await fetch('/api/scan-cards/'+saved.data.scanCardId+'/image',{headers:{Authorization:`Bearer ${session.token}`}});if(!r.ok)throw new Error('Source scan unavailable.');const url=URL.createObjectURL(await r.blob());window.open(url,'_blank','noopener,noreferrer');setTimeout(()=>URL.revokeObjectURL(url),60000);}catch(e){setError(e.message)}};
 const newEntry=()=>{if(unconfirmedSave){setError('Use Check save status before starting another entry. Your current entry has been kept.');return;}setTripCard(0);setForm({...fresh(),location:entryLocation,...(vlbBatch?vlbEntryFields(vlbBatch,options):{})});setSaved(null);setEditing(true);setShowSaveConfirm(false);setSuccess('');setError('');};

 const startHandover=keepDriver=>{
  const {bookDate,bookDateSource,location,shiftId,shiftHours,manualShift,cardShift,bookShiftCode,assetId,employeeId}=saved.data;
  setTripCard(0);setForm({...fresh(),bookDate,bookDateSource,location,shiftId:String(shiftId??''),shiftHours,manualShift,cardShift,bookShiftCode,
   ...(keepDriver?{employeeId:String(employeeId)}:{assetId:String(assetId)})});
  setHours(null);
  setSaved(null);
  setEditing(true);
  setError('');
  setSuccess(keepDriver?'Select the replacement vehicle and record its trips on this new card.':'Select the next driver and record their trips on this new card.');
 };

 const pulseBreakdowns=hours?.breakdowns||[];
 // The minutes of a row's gap the vehicle was in breakdown in Pulse (29 Dec 2026): shown under GAP UL→L with the gap left.
 const gapBd=index=>{try{return gapBreakdownMinutes({...form,masterShiftStart:selectedShift?.startTime||form.masterShiftStart},index,pulseBreakdowns);}catch{return 0;}};
 const vehicleInMaintenance=pulseBreakdowns.some(request=>request.ongoing);

 const openEntry=async (row,edit=false)=>{if(unconfirmedSave){setError('Use Check save status before opening another entry. Your current entry has been kept.');return;}if(row.data.manualAttachments?.some(file=>!file.data)){setWorking(true);try{const result=await api(`/api/log-books/${kind}/${row.id}/manual-attachments`);row={...row,data:{...row.data,manualAttachments:result.attachments}};}catch(error){setError(error.message);return;}finally{setWorking(false)}}setTripCard(0);setEditing(edit);setSaved(row);setForm({...fresh(),...row.data,assetId:String(row.data.assetId),employeeId:String(row.data.employeeId),secondOperatorId:row.data.operatorSplit?.mode==='shared'?String(row.data.operatorSplit.secondOperatorId):'',shiftId:String(row.data.shiftId??''),openingKmr:row.data.openingKmr??'',closingKmr:row.data.closingKmr??'',trips:padManualRows(row.data.trips,5,blankTrip),jobDetails:padManualRows(row.data.jobDetails,2,blankJob),breakdownDetails:padManualRows(row.data.breakdownDetails,2,blankBreakdown)});setSuccess('');setError('');if(!inlineEdit)document.querySelector('.logbook-form')?.scrollIntoView({behavior:'smooth',block:'start'});};

 useEffect(()=>{if(initialRecord)void openEntry(initialRecord,true)},[initialRecord?.id]);
 // A second manual card for the same tipper in the same shift is refused by the server
 // (409, code duplicate_card) until a reason is given. The reason travels with the card.
 const submit=async(duplicateReason='',retry=false)=>{setWorking(true);setError('');setSuccess('');try{
  const recover=saved?undefined:async signal=>confirmedManualLogBook(await api(`/api/log-books/${kind}?saveReference=${encodeURIComponent(form.requestKey)}`,{signal,cache:'no-store',priority:'high'}),form.requestKey);
  const result=await saveManualLogBook(async signal=>{
   // A deliberate retry keeps the frozen entry and its original UUID. Check
   // first; if absent, the server's request-key lock deduplicates concurrent saves.
   if(unconfirmedSave&&retry){const prior=await recover(signal);if(prior)return prior;}
   return api(`/api/log-books/${kind}${saved?'/'+saved.id:''}`,{method:saved?'PUT':'POST',signal,priority:'high',body:JSON.stringify({...equipmentValidation.draft,revision:saved?.revision,...(duplicateReason?{duplicateReason}:{})})});
  },{confirmOnly:unconfirmedSave&&!retry,recover});
  setUnconfirmedSave(false);setSaved(result);setForm(current=>({...current,manualBreakdownHours:result.data?.manualBreakdownHours??''}));setEditing(false);setSuccess(`${result.book_no} saved successfully.`);if(!initialRecord)void loadRegister().catch(()=>setError('Saved successfully, but the register could not refresh. Reload the register to see the updated record.'));if(scanEdit)onSaved?.(result,advanceAfterSave.current);else onSaved?.(result);}catch(e){
  if(e.details?.code==='duplicate_card'&&!duplicateReason){setWorking(false);const reason=window.prompt(e.message+'\n\nTo save an additional card for this tipper, enter the reason (at least 10 characters). Leave empty to cancel.','');if(reason&&reason.trim().length>=10)return submit(reason.trim(),retry);setError(e.message);return;}
  if(e.code==='SAVE_UNCONFIRMED'&&!saved)setUnconfirmedSave(true);setError(e.message)}finally{setWorking(false)}};
 const save=async event=>{event.preventDefault();advanceAfterSave.current=canSaveNext&&event.nativeEvent?.submitter?.value==='save-next';if(!vehicle&&form.secondOperatorId&&String(form.secondOperatorId)===String(form.employeeId)){setError('Select two different operators.');return;}if(initialRecord&&(!saved||!editing||working||loading||!options))return;if(unconfirmedSave){await submit();return;}if(manualShiftError){setError(manualShiftError);return;}if(vlbBatch&&!sameVlbEntryContext(vlbBatch,form)){setError('This entry must use the selected batch site, date and shift.');return;}if(Object.keys(equipmentValidation.issues).length){setError(Object.values(equipmentValidation.issues).join(' '));return;}if(vehicle){const limits=Object.values(meterIssues);if(limits.length){setError(limits.join(' '));return;}setShowSaveConfirm(true);return;}await submit();};
 const confirmSave=async()=>{setShowSaveConfirm(false);await submit();};

 const filtered=records.filter(row=>`${row.book_no} ${row.data.door} ${cardOperatorsLabel(row.data)} ${row.data.location} ${row.data.bookDate}`.toLowerCase().includes(query.toLowerCase()));

 const findRecords=()=>{setRegisterOpen(true);requestAnimationFrame(()=>{document.querySelector('.logbook-register')?.scrollIntoView({behavior:'smooth',block:'start'});document.querySelector('[aria-label="Search saved log books"]')?.focus();});};

 const firstRecord=async()=>{try{const result=await api(`/api/log-books/${kind}?first=1`);if(result.records[0])openEntry(result.records[0]);else setSuccess('No saved records yet.');}catch(e){setError(e.message)}};

 const lastRecord=async()=>{try{const result=await api(`/api/log-books/${kind}?last=1`);if(result.records[0])openEntry(result.records[0]);else setSuccess('No saved records yet.');}catch(e){setError(e.message)}};
 const deleteRecord=async()=>{setWorking(true);try{await api(`/api/log-books/${kind}/${saved.id}`,{method:'DELETE',body:JSON.stringify({revision:saved.revision})});setShowDelete(false);newEntry();setSuccess('Record deleted from the active register.');await loadRegister();}catch(e){setError(e.message)}finally{setWorking(false)}};

 const printRecord=()=>{document.body.classList.add('printing-logbook');window.addEventListener('afterprint',()=>document.body.classList.remove('printing-logbook'),{once:true});window.print();};

 return <section className={scanEdit?'logbook-page logbook-scan-edit':`logbook-page logbook-compact logbook-single-sheet${vehicle?' logbook-vehicle':''}`}>



   {!scanEdit&&<header className="logbook-page-header"><div><span className="logbook-eyebrow">MIS / DAILY OPERATIONS</span><h1><BookOpen size={26}/>{initialRecord?(lmv?"Edit LMV ":vehicle?"Edit VLB ":"Edit ELB ")+initialRecord.book_no:title}</h1><p>{vehicle?'Vehicle readings, driver assignment and trip details.':'Equipment readings, shift and operator assignment.'}</p></div>{!initialRecord&&<div className="logbook-header-actions" role="toolbar" aria-label="Log book actions"><button type="button" onClick={()=>void load()} disabled={working||loading} title="Refresh masters"><RotateCcw size={15}/><span>Refresh</span></button><button type="button" onClick={newEntry} disabled={working}><Plus size={16}/>New entry</button>{onBulkScan&&<button type="button" onClick={onBulkScan}>Bulk scan cards</button>}{saved?.data.scanCardId&&<button type="button" onClick={viewSource}>View source scan</button>}<><button type="button" onClick={findRecords}><ListFilter size={16}/>Query</button><button type="button" onClick={firstRecord} disabled={working}><ChevronsLeft size={16}/>First record</button><button type="button" onClick={lastRecord} disabled={working}><ChevronsRight size={16}/>Last record</button><button type="button" onClick={()=>setEditing(true)} disabled={!saved||editing||working}><Pencil size={16}/>Edit</button><button type="submit" form="logbook-entry-form" disabled={!editing||working||loading}><Save size={16}/>Save</button><button type="button" onClick={()=>setShowDelete(true)} disabled={!saved||working}><Trash2 size={16}/>Delete</button><button type="button" onClick={findRecords}><Search size={16}/>Search</button><button type="button" onClick={printRecord}><Printer size={16}/>Print</button><button type="button" onClick={()=>saved?openEntry(saved):newEntry()} disabled={working}><X size={16}/>Cancel</button><button type="button" onClick={onExit} disabled={working}><LogOut size={16}/>Exit</button><button type="button" onClick={()=>setShowStatus(!showStatus)} aria-expanded={showStatus}><Info size={16}/>Status</button></></div>}</header>}

   {loading&&<p role="status">Loading log books and synced masters…</p>}

   {lmv&&strictShift&&!saved&&<div className={'logbook-message'+(lmvBatchShift==='S2'?' error':'')} role="note">{lmvBatchShift==='S2'?LMV_NOT_IN_SHIFT_B:lmvDuty?'LMV in this batch: '+(lmvDuty==='day'?'Day':'Night')+' (12 Hrs) only, from 1 December 2026.':'From 1 December 2026 an LMV works Day or Night only: Day in the Shift A batch, Night in the Shift C batch, no LMV entry in the Shift B batch.'}</div>}
   {error&&<div className="logbook-message error" role="alert">{error}</div>}

   {editing&&Object.values(equipmentValidation.issues).map((message,i)=><div key={i} className="logbook-message error" role="alert">{message}</div>)}
   {success&&<div className="logbook-message success" role="status">{success}</div>}

   {showStatus&&<div className="logbook-message" role="status">{saved?`${saved.book_no} · Saved · Revision ${saved.revision} · ${editing?'Editing':'View only'}`:'New entry · Not saved'} · {working?'Saving…':loading?'Loading masters…':'Ready'}</div>}

   {showDelete&&<div className="logbook-dialog-backdrop"><section className="logbook-dialog" role="alertdialog" aria-modal="true" aria-label="Delete log book"><div className="mis-popup-close-bar"><button type="button" className="mis-popup-close" onClick={()=>setShowDelete(false)} disabled={working} aria-label="Close window">× Close</button></div><h2>Delete this log book?</h2><p>{saved?.book_no} will be removed from the active register.</p><button type="button" onClick={deleteRecord} disabled={working}>Delete record</button><button type="button" onClick={()=>setShowDelete(false)} disabled={working}>Keep record</button></section></div>}

   {showSaveConfirm&&<div className="logbook-dialog-backdrop"><section className="logbook-dialog" role="alertdialog" aria-modal="true" aria-label={lmv?'Save LMV entry':'Save VLB entry'}><div className="mis-popup-close-bar"><button type="button" className="mis-popup-close" onClick={()=>setShowSaveConfirm(false)} disabled={working} aria-label="Close window">× Close</button></div><h2>Save this entry?</h2><p>Confirm that the {lmv?'LMV':'VLB'} details are complete and correct.</p><button type="button" className="primary" onClick={confirmSave} disabled={working}>Save entry</button><button type="button" onClick={()=>setShowSaveConfirm(false)} disabled={working}>Cancel</button></section></div>}

   <form ref={formRef} tabIndex={inlineEdit?-1:undefined} id="logbook-entry-form" className="logbook-form" data-enter-confirm-save={vehicle||undefined} onSubmit={save} onInvalid={vehicle?revealInvalidTrip:undefined} onKeyDown={advanceLogBookField}>

    <fieldset className="logbook-edit-fields" disabled={!editing||working||unconfirmedSave}>

     <section className="logbook-section"><div className="logbook-section-title"><h2>Book details</h2><span>{saved?.book_no||'New log book'}</span></div><div className="logbook-fields">

<Field label="Location" hint={vlbBatch?'Fixed by the selected VLB batch':lmv&&options?.canSelectSite?'Choose a site':options?.accountLocation?'From your account':lmv&&entryLocation?'Site filled automatically':'Assign one location to your account to enter this log book'}>{!vlbBatch&&lmv&&options?.canSelectSite?<SmartSelect searchable name="location" required value={form.location} onChange={e=>selectLocation(e.target.value)}><option value="">Select a site</option>{options.sites.map(site=><option key={site}>{site}</option>)}</SmartSelect>:<input name="location" readOnly required value={form.location} aria-label="Location"/>}</Field>
<Field label="Doc type"><input readOnly value={lmv?'LMV':vehicle?'VLB':'Equipment Log Book'}/></Field>
<Field label="Book date">{vlbBatch?<input aria-label="Book date" readOnly value={form.bookDate}/>:<ManualBookDate value={form.bookDate} onChange={value=>update('bookDate',value)}/>}</Field>
<Field label="Book no." hint={lmv?'CAL/LMV/DD-MM-YY/001 · Assigned on save':vehicle?'VLB_M/DDTH-MMMYY/{S1|S2|S3|D|N}/001 · Assigned on save':'CAL/ELB/DD-MM-YY/001 · Assigned on save'}><output className="logbook-book-number">{saved?.book_no||'AUTO'}</output></Field>
<Field label="Project name"><input maxLength={500} value={form.projectName||form.location} onChange={e=>update('projectName',e.target.value)}/></Field>
<Field label={vehicle?'Door no.':'Equipment'} hint={asset?`${asset.name}${asset.registration?' · '+asset.registration:''}`:assetMessage||'Select from Equipment Master'}><DoorCombobox key={kind+':'+form.location} records={options?.assets||[]} kind={kind} location={form.location} bookDate={form.bookDate} value={form.assetId} onSelect={selectAsset} disabled={!editing||working} loading={loading} onUnmatched={lmv?null:written=>setAliasWritten(written)}/>{aliasWritten&&<ManualAliasDialog session={session} kind={kind} written={aliasWritten} site={form.location} assets={options?.assets||[]} otpEnabled={Boolean(options?.equipmentAliasOtp)} onPaired={async asset=>{selectAsset(String(asset.id));setAliasWritten('');try{setOptions(await api('/api/log-books/options'));}catch{}}} onDismiss={()=>setAliasWritten('')}/>}</Field>
<Field label="Wo.Cont." hint={eligibleWorkOrders.length===1?'Latest work order for this location/date':eligibleWorkOrders.length>1?'Latest eligible work order selected; equal-date ties require selection':'No matching Work Order available'}><SmartSelect showOverflowValue disabled={!editing||working} value={form.workOrderId||''} onChange={e=>update('workOrderId',e.target.value)}><option value="">Select Work Order / Contract</option>{eligibleWorkOrders.map(row=><option key={row.id} value={row.id}>{row.number}</option>)}</SmartSelect></Field>
<Field label="Employee ID / Caliber ID" hint={vehicle?'Search either ID or name for a driver at this site':'Type the operator ID. If the operator belonged to another site on this date, Fetch operator offers the approved OTP move.'}>{vehicle?<SmartSelect searchable showOverflowValue name="employeeId" aria-label="Employee ID / Caliber ID" emptyText="No driver matches at this site on the card date. Enter the ID in Driver of another site and use Fetch driver to check HR records." disabled={!editing||working||!form.location} required searchValue={false} value={form.employeeId} onChange={e=>{update('employeeId',e.target.value);const row=options?.employees.find(r=>r.id===e.target.value);if(row)setSuccess('Driver found: '+row.name+' · '+row.caliberId);}}><option value="">Select driver at this location</option>{siteEmployees.map(row=><option key={row.id} value={row.id}>{row.lookupLabel}</option>)}</SmartSelect>:<EmployeeIdLookup token={session.token} location={form.location} bookDate={form.bookDate} role="operator" caliberId={employee?.caliberId||''} disabled={!editing||working||!form.location} card={{door:asset?.door||'',cardNo:form.jobCardNo||''}} onResolved={async resolved=>{const refreshed=await api('/api/log-books/options');setOptions(refreshed);update('employeeId',String(resolved.id));setSuccess(resolved.moved?`${resolved.name} · ${resolved.caliberId} moved from ${resolved.moved.from} to ${resolved.moved.to} from ${String(resolved.moved.fromDate).split('-').reverse().join('-')}.`:`Operator found: ${resolved.name} · ${resolved.caliberId}`);}}/>}</Field>
{/* Change request of 9 Dec 2026 (System Development, Point 2): manual VLB / LMV entry had only the drop-down of the site's own drivers, so a driver of another site could not be fetched and the one-date OTP could not be asked from here. The Fetch box of the scan screen, for a manual card. */}
{vehicle&&<Field label="Driver of another site" skipEnter hint="Driver not in the list? Type his Employee ID or Caliber ID and press Fetch driver. For a driver of another site it offers Working here on this date only (OTP)."><EmployeeIdLookup key={'other-site-driver:'+form.location+':'+form.bookDate} inputLabel="Driver of another site: Employee ID or Caliber ID" token={session.token} location={form.location} bookDate={form.bookDate} role="driver" disabled={!editing||working||!form.location||!form.bookDate} card={{door:asset?.door||'',cardNo:form.aFormNo||''}} onResolved={async resolved=>{const refreshed=await api('/api/log-books/options');setOptions(refreshed);const day=value=>String(value||'').split('-').reverse().join('-');if(!logBookEmployees(refreshed?.employees,form.location,form.bookDate).some(row=>String(row.id)===String(resolved.id))){setError(`${resolved.name} · ${resolved.caliberId} is not a driver of ${form.location} on ${day(form.bookDate)} in Employee Master, so he cannot be put on this card. Check the number on the paper card.`);return;}setError('');update('employeeId',String(resolved.id));setSuccess(resolved.dayWork?`${resolved.name} · ${resolved.caliberId} is working at ${resolved.dayWork.to} on ${day(resolved.dayWork.date)} only (own site ${resolved.dayWork.from}). He is now the driver of this card.`:resolved.moved?`${resolved.name} · ${resolved.caliberId} moved from ${resolved.moved.from} to ${resolved.moved.to} from ${day(resolved.moved.fromDate)}.`:`Driver found: ${resolved.name} · ${resolved.caliberId}`);}}/></Field>}
<Field label="Shift" hint={manualShiftError||(form.cardShift?'Batch shift: '+(CARD_SHIFTS[form.cardShift]?.label||form.cardShift):'Location-specific Shift Master')}><SmartSelect showOverflowValue name="shiftId" searchable disabled={!editing||working} required={lmv?!form.cardShift:(!vehicle||Boolean(form.scanCardId))} value={form.manualShift?'manual:'+form.manualShift:form.shiftId} onChange={e=>{if(e.target.value.startsWith('manual:')){update('manualShift',e.target.value.slice(7));return;}update('manualShift','');update('shiftId',e.target.value);}}><option value="">Select shift</option>{dayNightChoices.map(shift=><option key={shift.value} value={'manual:'+shift.value}>{shift.label}</option>)}{(lmv&&strictShift&&!saved?[]:shifts).map(shift=><option key={shift.id} value={shift.id}>{shift.name} · {shift.startTime}–{shift.endTime}</option>)}</SmartSelect></Field>
<Field label={vehicle?'Driver name':'Operator name'} skipEnter><SmartSelect showOverflowValue disabled={!editing||working} required searchValue={false} value={form.employeeId} onChange={e=>update('employeeId',e.target.value)}><option value="">Select {vehicle?'driver':'operator'}</option>{siteEmployees.map(row=><option key={row.id} value={row.id}>{row.lookupLabel}</option>)}</SmartSelect></Field>
{!vehicle&&<>
<Field label="Second operator Employee ID / Caliber ID (optional)" hint="Optional · both operators share this card's hours"><EmployeeIdLookup inputLabel="Second operator Employee ID or Caliber ID lookup" key={'second:'+form.location} token={session.token} location={form.location} bookDate={form.bookDate} role="operator" caliberId={secondOperator?.caliberId||''} disabled={!editing||working||!form.location} card={{door:asset?.door||'',cardNo:form.jobCardNo||''}} onResolved={async resolved=>{if(String(resolved.id)===String(form.employeeId)){setError('Select two different operators.');return;}const refreshed=await api('/api/log-books/options');setOptions(refreshed);selectSecondOperator(String(resolved.id));}}/></Field>
<Field label="Second operator name (optional)" skipEnter><SmartSelect searchable showOverflowValue aria-label="Second operator name (optional)" disabled={!editing||working||!form.location} searchValue={false} value={form.secondOperatorId||''} onChange={e=>selectSecondOperator(e.target.value)}><option value="">Single operator</option>{siteEmployees.filter(row=>String(row.id)!==String(form.employeeId)).map(row=><option key={row.id} value={row.id}>{row.lookupLabel}</option>)}</SmartSelect></Field>
<Field label="Opening HMR"><input type="number" step="0.001" required={hmrRequired} value={form.openingHmr} onChange={e=>update('openingHmr',e.target.value)}/></Field>
<Field label="Closing HMR"><input type="number" step="0.001" required={hmrRequired} value={form.closingHmr} onChange={e=>update('closingHmr',e.target.value)}/></Field>
</>}
{!vehicle&&<Field label="Handover HMR (optional)" hint="Meter reading at handover; leave blank when not recorded"><input aria-label="Handover HMR (optional)" type="number" min="0" step="0.001" value={form.handoverHmr??''} onChange={e=>update('handoverHmr',e.target.value)}/></Field>}
<Field label="Shift Hrs">{lmv?<input type="number" name="shiftHours" min="0" step="any" required disabled={!editing||working} value={form.shiftHours} onChange={e=>update('shiftHours',e.target.value)}/>:<SmartSelect showOverflowValue name="shiftHours" disabled={!editing||working} required={kind!=='vehicle'} value={form.shiftHours} onChange={e=>{update('shiftHours',e.target.value?Number(e.target.value):'');}}>{kind==='vehicle'&&<option value="">Use batch hours</option>}<option value={8} disabled={['day','night'].includes(form.manualShift)}>8 Hrs</option>{!eightOnly&&<option value={12}>12 Hrs</option>}</SmartSelect>}</Field>
<Field label={vehicle?'A Form no. (Trip Card)':'Job Card no.'}><input maxLength={200} value={(vehicle?form.aFormNo:form.jobCardNo)||''} onChange={e=>update(vehicle?'aFormNo':'jobCardNo',e.target.value)} placeholder={vehicle?'Enter A Form number':'Enter Job Card number'}/></Field>
{vehicle&&<><Field label="Opening KMR"><input type="number" step="0.001" required value={form.openingKmr} onChange={e=>update('openingKmr',e.target.value)}/></Field>
<Field label="Closing KMR"><input type="number" step="0.001" required value={form.closingKmr} onChange={e=>update('closingKmr',e.target.value)}/></Field>
{replacedKmr&&<Field label="Actual distance (km)" hint="KMR meter replaced during the shift"><input type="number" min="0" max="250" step="0.001" required value={form.replacementKmr??''} onChange={e=>update('replacementKmr',e.target.value)}/></Field>}
</>}{vehicle&&<><Field label="Opening HMR"><input type="number" step="0.001" required={hmrRequired} value={form.openingHmr} onChange={e=>update('openingHmr',e.target.value)}/></Field>
<Field label="Closing HMR"><input type="number" step="0.001" required={hmrRequired} value={form.closingHmr} onChange={e=>update('closingHmr',e.target.value)}/></Field></>}
{replacedHmr&&<Field label="Actual working hours" hint="HMR meter replaced during the shift"><input type="number" min="0" max="12" step="0.001" required value={form.replacementHmr??''} onChange={e=>update('replacementHmr',e.target.value)}/></Field>}
{!vehicle&&<Field label="Total working HMR"><output>{approvedFaults.has('Hmr')?'Unknown':fixed(hmr)}</output></Field>}
<Field label="Remark"><textarea rows={2} maxLength={4000} value={form.remark} onChange={e=>update('remark',e.target.value)}/></Field>{vehicle&&<><Field label="Total running KMR"><output>{approvedFaults.has('Kmr')?'Unknown':fixed(kmr)}</output></Field><div className="logbook-sheet-spacer"/><Field label="Total working HMR"><output>{approvedFaults.has('Hmr')?'Unknown':fixed(hmr)}</output></Field></>}
     </div></section>
     <PreviousReadings result={previousReadings} meters={readingMeters} values={form} onUse={useReading} door={asset?.door} disabled={working} gap={{kind,reasons:gapReasons.reasons,value:form.meterGapReasons,onChange:value=>useReading('meterGapReasons',value)}} unloading={kind==='vehicle'?{value:form.manualUnloadingTime,onChange:value=>useReading('manualUnloadingTime',value),trips:form.trips,timeMode:form.timeMode}:null}/>
     <MeterFaultApproval api={api} bookKind={kind} card={{...form,door:asset?.door||''}} approvalId={form.meterFaultApprovalId||''} onApproved={(id,approval)=>setForm(current=>({...current,meterFaultApprovalId:id,meterFaultMeters:approval?.meters||[]}))} disabled={working||!editing}/>

     {assetMessage&&<div className="logbook-message logbook-master-help" role="status"><p>{assetMessage}</p><a href="?page=master-sync" target="_blank" rel="noopener noreferrer">Open master sync</a></div>}
     </fieldset>
     {noTrips&&<section className="logbook-section logbook-no-trips" aria-label="No trips"><div className="logbook-section-title"><h2>Trips · 0</h2></div><p role="note">{asset?.name||'This vehicle'} carries no trips (Water Tanker, Diesel Tanker, Service Van, Shift Van, Bus and LMV). The card is saved with 0 trips: enter opening and closing HMR and KMR only.</p></section>}
     {zeroTripCard&&editing&&attendance&&<div className={'logbook-zero-trip-attendance is-'+attendance.status} role="status" aria-label="Biometric attendance">
      <strong>Biometric attendance · 0 trips</strong>
      {attendance.status==='loading'&&<span>Checking the driver's punch for {form.bookDate}…</span>}
      {attendance.status==='present'&&<span>Present: {attendance.punches.map(p=>[p.date!==form.bookDate?p.date:'',p.inTime&&'In '+p.inTime,p.outTime&&'Out '+p.outTime,p.site&&'at '+p.site].filter(Boolean).join(' ')).join('; ')} (CMLL {attendance.code})</span>}
      {['absent','no-code','error'].includes(attendance.status)&&<span>{attendance.message}</span>}
      {attendance.machineNote&&<small>{attendance.machineNote}</small>}
     </div>}
     {vehicle&&!noTrips&&<section className="logbook-section logbook-vehicle-trips"><div className="logbook-section-title"><h2>Detail · vehicle trips</h2><div className="logbook-trip-actions"><label>With time / Without time<SmartSelect showOverflowValue disabled={!editing||working} aria-label="Trip time entry" value={form.timeMode} onChange={e=>update('timeMode',e.target.value)}><option value="with">With time</option><option value="without">Without time</option></SmartSelect></label><button type="button" data-enter-action="add-trip" onClick={addTrip} disabled={!editing||working||form.trips.length===TRIP_CARD_ROWS||form.trips.length>=300}><Plus size={15}/>Add trip</button><button type="button" data-enter-action="add-trip-continuation" onClick={addTrip} disabled={!editing||working||form.trips.length!==TRIP_CARD_ROWS}><Plus size={15}/>Add 2nd trip card</button></div></div>


       {hasContinuation&&<div className="logbook-trip-card-tabs" role="group" aria-label="Trip card pages">
         <button type="button" aria-pressed={activeTripCard===0} onClick={()=>setTripCard(0)}>Trip card 1 · Rows 1–24</button>
         <button type="button" aria-pressed={activeTripCard===1} onClick={()=>setTripCard(1)}>Trip card 2 · Rows 25 onward</button>
       </div>}
       <fieldset className="logbook-trip-fields" disabled={!editing||working}>
       <div className="logbook-table-wrap"><table className="logbook-table"><thead><tr><th>Tr.Sr.No</th><th>Equipment</th><th>Job type / Work Contract</th>{form.timeMode==='with'&&<><th title="Loading time">L. time</th><th title="Unloading time">U. time</th></>}<th>Trips</th>{form.timeMode==='with'&&<><th title="Loading to unloading of this trip, in minutes">GAP L→UL (min)</th><th title="Previous unloading to this loading, in minutes">GAP UL→L (min)</th></>}<th>Remark</th><th/></tr></thead><tbody>

         {form.trips.map((row,index)=><tr key={index} data-trip-card={tripCardForRow(index)} hidden={tripCardForRow(index)!==activeTripCard}><td className="logbook-trip-serial">{tripSerialNumber(row,index)}</td><td><SmartSelect searchable aria-label={`Equipment name row ${index+1}`} required={!isEmptyTripPlaceholder(row)&&tripEquipmentRequired(row,form.timeMode)} data-enter-empty-trip={isEmptyTripPlaceholder(row)||undefined} data-trip-equipment={index} disabled={!editing||working||!form.location} value={row.equipmentName} onChange={e=>setTrip(index,'equipmentName',e.target.value)}><option value="">Select equipment name</option>{row.equipmentName&&!tripEquipmentValues.has(row.equipmentName)&&<option value={row.equipmentName}>{row.equipmentName}</option>}{tripEquipmentOptions.map(asset=><option key={asset.id} value={machineLabel(asset.door||asset.name)} data-display-label={asset.door?machineLabel(asset.door):asset.name}>{asset.name}{asset.door?' · '+asset.door:''}</option>)}</SmartSelect>{!editing&&row.tripStatus&&<small>{row.tripStatus==='closed'?'Closed':row.tripStatus==='open'?'Open · awaiting unloading':row.tripStatus==='partly-closed'?'Partly closed':'Unloading carry-over'}{row.handoverLinks?.map((link,n)=><span key={n}><br/>{link.role==='loading'?'Unloaded by ':'Loaded by '}{link.counterpart.driverName} · {link.counterpart.bookNo} · {link.counterpart.date} · {link.loadingTime} → {link.unloadingTime} · {display(link.durationMinutes)} min · {link.tripCount} trip(s)</span>)}</small>}</td><td><WorkOrderJobSelect row={row} contracts={tripContracts} label={`Trip job type row ${index+1}`} disabled={!editing||working} onChange={job=>update("trips",form.trips.map((trip,i)=>i===index?{...trip,...job}:trip))}/></td>{form.timeMode==='with'&&<><td><input type="text" inputMode="numeric" placeholder="HH:MM" maxLength="5" pattern="\d{1,2}:\d{2}" aria-label={`Loading time row ${index+1}`} title={shiftTimeHint&&`Allowed shift time: ${shiftTimeHint}{transferNote&&<small role="status">{transferNote}</small>}`} required={!isEmptyTripPlaceholder(row)&&!row.unloadingTime} value={shiftTimeInputValue(row.loadingTime)} onChange={e=>setTrip(index,'loadingTime',fixedMinuteInput(e.target.value))} onBlur={e=>{const value=resolveShiftTime(e.currentTarget.value,selectedShift);e.currentTarget.setCustomValidity(!value||timeWithinShift(value,selectedShift)?'':`Enter a time within the selected shift (${shiftTimeHint}).`);setTrip(index,'loadingTime',value)}}/></td><td><input type="text" inputMode="numeric" placeholder="HH:MM" maxLength="5" pattern="\d{1,2}:\d{2}" aria-label={`Unloading time row ${index+1}`} title={shiftTimeHint&&`Allowed shift time: ${shiftTimeHint}`} required={!isEmptyTripPlaceholder(row)&&!row.loadingTime} value={shiftTimeInputValue(row.unloadingTime)} onChange={e=>setTrip(index,'unloadingTime',fixedMinuteInput(e.target.value))} onBlur={e=>{const value=resolveShiftTime(e.currentTarget.value,selectedShift);e.currentTarget.setCustomValidity(!value||timeWithinShift(value,selectedShift)?'':`Enter a time within the selected shift (${shiftTimeHint}).`);setTrip(index,'unloadingTime',value)}}/></td></>}<td><input type="number" min="1" step="1" aria-label={`No. of trips row ${index+1}`} required value={row.tripCount} onChange={e=>setTrip(index,'tripCount',e.target.value)}/></td>{form.timeMode==='with'&&<><td>{display(tripRunGap(row))}</td><td>{display(interTripGap(form.trips,index))}{gapBd(index)>0&&<small className="trip-gap-bd" title="Minutes of this gap the vehicle was in breakdown in Pulse, and the gap without them"><br/>BD {display(gapBd(index))} · net {display(Math.max(0,Math.round((interTripGap(form.trips,index)-gapBd(index))*10)/10))}</small>}</td></>}<td><input aria-label={`Trip remark row ${index+1}`} maxLength={2000} value={row.remark||''} onChange={e=>setTrip(index,'remark',e.target.value)} onKeyDown={e=>continueManualRemark(e,form.trips,index,blankTrip,rows=>update('trips',rows),'data-trip-equipment',focusTrip)}/></td><td><button type="button" className="logbook-remove" aria-label={`Remove trip row ${index+1}`} onClick={()=>update('trips',form.trips.filter((_,i)=>i!==index))}><Trash2 size={16}/></button></td></tr>)}

         {!form.trips.length&&<tr><td colSpan={form.timeMode==='with'?10:6} className="logbook-empty">No trip rows added. Use Add trip to enter loading and unloading details.</td></tr>}

       </tbody></table></div></fieldset><div className="logbook-trip-totals"><span>Total records / trips · Records: <strong>{form.trips.filter(row=>!isEmptyTripPlaceholder(row)).length}</strong></span><span>Counted trips: <strong>{!editing&&saved?saved.data.completedTrips??saved.data.totalTrips:form.trips.filter(row=>!isEmptyTripPlaceholder(row)).reduce((sum,row)=>sum+vlbCountedTrips(row,form.timeMode),0)}</strong></span>{form.timeMode==='with'&&<small>GAP = this loading time − previous unloading time. First row has no previous trip; overnight gaps continue into the next day.</small>}</div>

     </section>}


     <fieldset className="logbook-edit-fields logbook-after-trips" disabled={!editing||working||unconfirmedSave}>
     {vehicle&&!editing&&saved&&<div className="logbook-trip-totals"><span>Opening trips (loaded): <strong>{saved.data.openingTrips??0}</strong></span><span>Ending trips (unloaded): <strong>{saved.data.endingTrips??0}</strong></span><span>Counted trips: <strong>{saved.data.completedTrips??saved.data.totalTrips}</strong></span></div>}
     {vehicle&&<details className="logbook-section logbook-machine-details"><summary>Machine-wise summary · {machineTripTotal(form.trips)} trips</summary><div className="logbook-section-title"><h2>Machine-wise summary</h2><span>Calculated from trip details</span></div>{machineSummary(equipmentValidation.draft.trips).length>0&&<TableSmartPrint row title={['Machine-wise summary',asset?.door,form.location,form.bookDate].filter(Boolean).join(' · ')}/>}<table className="logbook-table"><thead><tr><th>Equipment name</th><th>Total trips</th></tr></thead><tbody>{machineSummary(equipmentValidation.draft.trips).map(row=><tr key={row.equipmentName}><td>{row.equipmentName}</td><td>{row.tripCount}</td></tr>)}</tbody><tfoot><tr><th scope="row">Total trips</th><td>{machineTripTotal(form.trips)}</td></tr></tfoot></table></details>}
     <ManualLogBookDetails contracts={tripContracts} form={form} update={update} vehicle={vehicle} editing={editing&&!working} setWorking={setWorking} onError={setError}/>
     {vehicle&&form.assetId&&form.location&&form.bookDate&&form.shiftId&&<section className="logbook-section" aria-label="Pulse maintenance">
      <div className="logbook-section-title"><h2>Pulse maintenance</h2><button type="button" disabled={working||hoursLoading} onClick={()=>setHoursRefresh(value=>value+1)}>Refresh Pulse status</button></div>
      <p role="status">{hoursLoading?'Checking Pulse maintenance status…':!hours?'Pulse maintenance status unavailable.':vehicleInMaintenance?'Vehicle in maintenance in Pulse.':pulseBreakdowns.length?'Pulse shows the vehicle was restored.':'Pulse shows no downtime for this vehicle in the selected shift.'}</p>
      {!hoursLoading&&pulseBreakdowns.length>0&&<><TableSmartPrint row title={['Pulse breakdowns',asset?.door,form.location,form.bookDate].filter(Boolean).join(' · ')} rows={pulseBreakdowns} columns={[{key:'reference',label:'Pulse reference',value:request=>request.reference||'—'},{key:'description',label:'Breakdown description',value:request=>request.description||'—'},{key:'status',label:'Status',value:request=>request.ongoing?'Open':'Restored'}]}/><ul>{pulseBreakdowns.map(request=><li key={request.reference||request.start}>{request.reference&&<strong>{request.reference} · </strong>}{request.description} · {request.ongoing?'Open':'Restored'}</li>)}</ul></>}
      {!hoursLoading&&pulseBreakdowns.length>0&&(!saved||editing?<p>Save the trips and meter readings for this driver and vehicle before starting another card.</p>:<div className="logbook-header-actions">
       <button type="button" disabled={working} onClick={()=>startHandover(true)}>New card for same driver</button>
       {!vehicleInMaintenance&&<button type="button" disabled={working} onClick={()=>startHandover(false)}>New card for next driver</button>}
      </div>)}
     </section>}
     {<section className="logbook-section logbook-hours-summary"><div className="logbook-section-title"><h2>Hours summary</h2><span>{hoursLoading?'Fetching Pulse BD hours…':hours?.breakdownHours!=null?'Source: Pulse · selected location / door / date / shift':hoursError||hours?'Pulse unavailable · manual BD entry available':`Select ${vehicle?'vehicle':'equipment'}, date and shift`}</span></div><div className="logbook-fields"><Field label="Availability HRS" hint="Closing HMR − opening HMR"><output>{fixed(hmr)}</output></Field><Field label="Running HRS" hint="Closing HMR − opening HMR"><output>{fixed(hmr)}</output></Field><Field label="BD HRS"><BreakdownHoursField pulse={hours} loading={hoursLoading} error={hoursError} ready={Boolean(form.assetId&&form.shiftId&&form.bookDate&&form.location)} manualValue={form.manualBreakdownHours} savedValue={saved?.data.breakdownHours} shiftHours={form.shiftHours} disabled={!editing||working} readOnly={!editing} onChange={value=>update('manualBreakdownHours',value)}/></Field><Field label="Idle HRS" hint="Shift hours − working HMR − recorded BD"><output>{fixed(idleShiftHours(form.shiftHours,hmr,hours?.breakdownHours??(!editing?saved?.data.breakdownHours:form.manualBreakdownHours)))}</output></Field></div>{hoursError&&<p className="logbook-message">{hoursError} Enter BD hours manually in the field above if needed.</p>}{hours?.warnings?.filter(w=>!/Working hours exceed the selected shift/.test(w)).map(w=><p key={w} className="logbook-message error">{w}</p>)}<p className="logbook-note">Breakdown intervals are restricted to the selected shift and overlapping requests are counted once. If Pulse is unavailable, BD hours can be entered manually. A zero returned by Pulse is kept as zero.</p></section>}
     {vehicle&&fleetReconciliation&&<details className="scan-fleet-reconciliation"><summary>Site fleet · VLB, breakdown and idle details</summary>{fleetReconciliation}</details>}


     </fieldset><footer className="logbook-save-bar"><span>{saved?`${saved.book_no} · Revision ${saved.revision}`:unconfirmedSave?'Save not confirmed. Check its status or retry this same entry.':'Book number will be generated on save.'}</span>{inlineEdit&&<button type="button" disabled={working} onClick={onExit}>Cancel</button>}{unconfirmedSave&&<button type="button" disabled={working} onClick={()=>submit('',true)}>Retry same entry</button>}<button className="primary" data-enter-action="save" type="submit" disabled={!editing||working||loading||!options}><Save size={16}/>{working?unconfirmedSave?'Checking save…':'Saving…':unconfirmedSave?'Check save status':saved?'Save changes':'Save log book'}</button>{canSaveNext&&<button type="submit" value="save-next" disabled={!editing||working||loading||!options||!saved}>Save &amp; Next</button>}</footer>

   </form>

   <section hidden={!registerOpen} className="logbook-section logbook-register"><div className="logbook-section-title"><h2>Saved log books</h2><input aria-label="Search saved log books" placeholder="Search book, door, employee or site…" value={query} onChange={e=>setQuery(e.target.value)}/></div>{/* On the VLB / ELB / LMV Manual pages the list has the VLB look: a filter and sort menu on every heading, Rows,
    Actions and Smart Print, under the search box above. */}
   {ReportSection?<ReportSection title={['Saved log books',title,vlbBatch?.name].filter(Boolean).join(' · ')} category={'saved-'+kind+'-register'} description={filtered.length+' loaded'+(nextCursor?' · older entries below':'')} showSearch={false} recordDateFilter={false} smartPrintAction rows={filtered} rowKey={row=>row.id} emptyMessage="No saved entries found."
    columns={[...[...savedBookColumns,...(vehicle?savedBookTripColumns:[])].map(([key,label])=>({key,label:key==='employee'&&!vehicle?'Operator':label,blanksLast:true,
     value:row=>['workHmr','openingTrips','endingTrips','countedTrips'].includes(key)?display(key==='workHmr'?row.data.totalWorkingHmr:key==='countedTrips'?row.data.completedTrips??row.data.totalTrips:row.data[key]):savedBookValue(row,key),
     sortValue:row=>savedBookValue(row,key)})),{key:'open',label:'Open',value:()=>'',render:row=><button type="button" onClick={()=>openEntry(row)}>Open</button>}]}/>:<><div className="logbook-table-wrap"><ActionsTable className="logbook-table" exportTitle={['Saved log books',title,vlbBatch?.name].filter(Boolean).join(' · ')} printTitle={['Saved log books',title,vlbBatch?.name].filter(Boolean).join(' · ')} preserveColumnOrder><thead><tr>{[...savedBookColumns,...(vehicle?savedBookTripColumns:[])].map(([key,label])=><SortableHeader key={key} label={key==='employee'&&!vehicle?'Operator':label} sortKey={key} sort={registerSort} onSort={changeRegisterSort} filterIcon={false}/>)}<th/></tr></thead><tbody>{sortRowsBlanksLast(filtered,registerSort,savedBookValue).map(row=><tr key={row.id}><td>{row.book_no}</td><td>{row.data.bookDate}</td><td>{row.data.location}</td><td>{row.data.door}</td><td>{row.data.shiftName}</td><td>{cardOperatorsLabel(row.data)}</td><td>{display(row.data.totalWorkingHmr)}</td>{vehicle&&<><td>{display(row.data.openingTrips)}</td><td>{display(row.data.endingTrips)}</td><td>{display(row.data.completedTrips??row.data.totalTrips)}</td></>}<td><button type="button" onClick={()=>openEntry(row)}>Open</button></td></tr>)}{!filtered.length&&<tr><td colSpan={vehicle?11:8} className="logbook-empty">No saved entries found.</td></tr>}</tbody></ActionsTable></div></>}{nextCursor&&<button type="button" onClick={()=>void loadRegister(nextCursor).catch(e=>setError(e.message))}>Load older entries</button>}</section>

 </section>;

}




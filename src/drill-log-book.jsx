import React,{useEffect,useMemo,useState} from 'react';
import {Plus,Save,Trash2} from 'lucide-react';
import SmartSelect from './smart-select.jsx';

import {canonicalSiteName} from '../shared/site-location.mjs';
import {logBookEmployees} from '../shared/log-book-employees.mjs';
import {matchingWorkOrders} from '../shared/trip-card-rules.mjs';
import {bookShiftCode} from '../shared/trip-card-rules.mjs';
import PreviousReadings,{usePreviousReadings,useOpeningFromPrevious,useGapReasons} from './previous-readings.jsx';
import ScanRequestCorrection from './scan-request-correction.jsx';
import {openingGaps} from '../shared/meter-gap.mjs';
import {requestCorrectionReviewAllowed} from '../shared/request-correction.mjs';
import {DRILL_SHIFT_PERIODS,blankDrillBreakdown,drillJobMetrics,fixedDrillJobs,isDrillMachine} from '../shared/drill-log-book.mjs';
import {BATCH_SHIFT_LABELS,DRILL_SHIFT_B_GUIDANCE,batchDrillPeriods,drillPeriodLabel,drillUsesShiftB} from '../shared/drill-batch-shift.mjs';
import {SortableHeader,sortRows,nextSort} from './sortable-table.jsx';
import ActionsTable from './actions-table.jsx';
import MeterFaultApproval from './meter-fault-approval.jsx';
import './drill-log-book.css';

const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
// The 12-hour drill shifts whose cards go in this 8-hour batch (shared/drill-batch-shift.mjs).
const drillShiftsOf=(batch,shifts=[])=>!batch?DRILL_SHIFT_PERIODS.map(row=>row.id):Array.isArray(batch.dlbShifts)?batch.dlbShifts:batchDrillPeriods(batch.shift,{shifts,site:batch.site,date:batch.report_date});
const fresh=(batch=null,shiftId='',periods=['day'])=>({batchId:batch?.id||'',location:batch?.site||'',bookDate:batch?.report_date||today(),assetId:'',workOrderId:batch?.work_order_id?String(batch?.work_order_id):'',employeeId:'',shiftId,shiftPeriod:periods[0]||'',drillCardNo:'',compressorOpening:'',compressorClosing:'',machineOpening:'',machineClosing:'',meterFaultApprovalId:'',jobRows:fixedDrillJobs(),breakdowns:[blankDrillBreakdown(),blankDrillBreakdown()],requestKey:crypto.randomUUID()});
const fromRecord=record=>{const data=record?.data||{};return {...data,assetId:String(data.assetId||''),employeeId:String(data.employeeId||''),shiftId:String(data.shiftId||''),workOrderId:data.workOrderId?String(data.workOrderId):'',jobRows:(data.jobs||fixedDrillJobs()).map(row=>({...row})),breakdowns:(data.breakdowns?.length?data.breakdowns:[blankDrillBreakdown(),blankDrillBreakdown()]).map(row=>({...row})),revision:record.revision,requestKey:data.requestKey||crypto.randomUUID()}};
const delta=(a,b)=>a!==''&&b!==''&&Number.isFinite(Number(a))&&Number.isFinite(Number(b))&&Number(b)>=Number(a)?Math.round((Number(b)-Number(a))*1000)/1000:null;
const show=value=>value===null||value===undefined?'—':Number(value).toLocaleString('en-IN',{maximumFractionDigits:3});
// The saved DLB list sorts from its headings (HMR as numbers, the date as saved); it opens in the order served.
const savedColumns=[['bookNo','Book NO'],['bookDate','Date'],['location','Location'],['rigNo','Rig NO'],['operator','Operator'],['shift','Shift'],['compressor','Compressor HMR'],['machine','Machine HMR']];
export const savedDlbValue=(row={},key)=>{const data=row.data||{};return key==='bookNo'?row.book_no:key==='bookDate'?data.bookDate:key==='location'?data.location:key==='rigNo'?data.rigNo:key==='operator'?data.operatorName:key==='shift'?data.shiftName:key==='compressor'?data.compressorRunning:key==='machine'?data.machineRunning:''};

function Field({label,children,wide=false}){return <label className={'dlb-field'+(wide?' wide':'')}><span>{label}</span>{children}</label>}

export default function DrillLogBook({session,onExit,initialRecord=null,inlineEdit=false,onSaved}){
 const [form,setForm]=useState(fresh),[batch,setBatch]=useState(null),[options,setOptions]=useState(null),[records,setRecords]=useState([]),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const api=async(url,config={})=>{const response=await fetch(url,{...config,headers:{Authorization:`Bearer ${session.token}`,'Content-Type':'application/json',...config.headers}});const body=await response.json().catch(()=>({}));if(!response.ok)throw new Error(body.error||'Could not reach the Drill Log Book service.');return body};
 const load=async()=>{setLoading(true);setError('');try{let batchId=initialRecord?.data?.batchId||'';try{batchId=batchId||sessionStorage.getItem('vlb-entry-batch:'+String(session.login||session.name||''))||''}catch{}if(!batchId)throw new Error('Open the DLB stage from Create Batch before entering a Drill Log Book.');const [masters,saved,selected]=await Promise.all([api('/api/log-books/options'),api('/api/drill-log-books'),api('/api/vlb-batches/'+encodeURIComponent(batchId))]);if(selected.closed_at||selected.stage!=='dlb_open'&&!selected.lockPaused)throw new Error(selected.lockPaused?'This batch is closed. Reopen it before entering a Drill Log Book.':'DLB entries can be edited only while DLB is open.');const shift=(masters.shifts||[]).find(row=>canonicalSiteName(row.site)===canonicalSiteName(selected.site)&&[row.shiftCode,row.shiftName,row.name].some(value=>bookShiftCode(value)===selected.shift));setBatch(selected);setOptions(masters);setRecords((saved.records||[]).filter(row=>row.data?.batchId===selected.id));setForm(initialRecord?fromRecord(initialRecord):fresh(selected,shift?String(shift.id):'',drillShiftsOf(selected,masters.shifts)));}catch(e){setError(e.message)}finally{setLoading(false)}};
 useEffect(()=>{void load()},[session.token]);
 const update=(key,value)=>{setNotice('');setForm(current=>({...current,[key]:value}))};
 const sameSite=row=>!form.location||canonicalSiteName(row.site)===canonicalSiteName(form.location);
 const rigs=useMemo(()=>(options?.assets||[]).filter(row=>isDrillMachine(row)&&sameSite(row)),[options,form.location]);
 const employees=useMemo(()=>logBookEmployees(options?.employees,form.location,form.bookDate),[options,form.location,form.bookDate]);
 const shifts=useMemo(()=>(options?.shifts||[]).filter(sameSite),[options,form.location]);
 const drillPeriods=useMemo(()=>initialRecord?[initialRecord.data?.shiftPeriod].filter(Boolean):drillShiftsOf(batch,options?.shifts),[batch,options,initialRecord]);
 const workOrders=useMemo(()=>matchingWorkOrders(options?.workOrders||[],form.location,form.bookDate),[options,form.location,form.bookDate]);
 const approvedFaults=new Set(form.meterFaultMeters||form.meterFaultApproval?.meters||[]),compressorRunning=approvedFaults.has('CompressorHmr')?null:delta(form.compressorOpening,form.compressorClosing),machineRunning=approvedFaults.has('MachineHmr')?null:delta(form.machineOpening,form.machineClosing);
 // A new Drill Log Book opens at its rig's previous closing readings (shared/previous-readings.mjs).
 const readingMeters=[{label:'Compressor HMR',opening:'compressorOpening',closing:'compressorClosing'},{label:'Machine HMR',opening:'machineOpening',closing:'machineClosing'}];
 // Request correction (shared/request-correction.mjs): offered only while this card has an issue, an opening that does
 // not continue from the rig's previous card. It opens that saved card for correction; the readings are read again after.
 const [correcting,setCorrecting]=useState(false),[corrected,setCorrected]=useState('');
 const previousReadings=usePreviousReadings({token:session.token,kind:'dlb',assetId:form.assetId,bookDate:form.bookDate,location:form.location,shift:(drillUsesShiftB(form.location)&&bookShiftCode(form.shiftPeriod))||bookShiftCode(shifts.find(row=>String(row.id)===String(form.shiftId))?.shiftCode)||bookShiftCode(shifts.find(row=>String(row.id)===String(form.shiftId))?.shiftName)||bookShiftCode(shifts.find(row=>String(row.id)===String(form.shiftId))?.name)||bookShiftCode(batch?.shift)||bookShiftCode(form.shiftPeriod),enabled:!initialRecord&&!loading&&!correcting});
 useOpeningFromPrevious(previousReadings,form,(key,value)=>setForm(current=>({...current,[key]:value})),readingMeters.map(meter=>meter.opening));
 const gapReasons=useGapReasons(session.token);
 const jobMetrics=form.jobRows.map(row=>drillJobMetrics(row,compressorRunning));
 useEffect(()=>{setForm(current=>{const valid=rigs.some(row=>String(row.id)===String(current.assetId)),assetId=valid?current.assetId:rigs.length===1?rigs[0].id:'';return assetId===current.assetId?current:{...current,assetId};});},[form.location,rigs]);
 const [savedSort,setSavedSort]=useState({key:'',direction:'asc'});
 const changeSavedSort=key=>setSavedSort(current=>nextSort(current,key));
 const changeRow=(list,index,key,value)=>setForm(current=>({...current,[list]:current[list].map((row,i)=>i===index?{...row,[key]:value}:row)}));
 const removeRow=(list,index)=>setForm(current=>({...current,[list]:current[list].filter((_,i)=>i!==index)}));
 const submit=async event=>{event.preventDefault();setSaving(true);setError('');setNotice('');try{const saved=await api(initialRecord?'/api/drill-log-books/'+initialRecord.id:'/api/drill-log-books',{method:initialRecord?'PUT':'POST',body:JSON.stringify(form)});setRecords(current=>[saved,...current.filter(row=>row.id!==saved.id)]);setNotice(`Saved ${saved.book_no}.`);if(initialRecord)onSaved?.(saved);else setForm(fresh(batch,form.shiftId,drillPeriods));}catch(e){setError(e.message)}finally{setSaving(false)}};
 if(loading)return <section className="dlb-page"><p role="status">Loading Drill Log Book…</p></section>;
 return <section className="dlb-page">
  <header className="dlb-title"><div><h1>{initialRecord?'Edit DLB · '+initialRecord.book_no:'Drill Log Book'}</h1><p>{batch?`${batch.name} · DLB open`:'DLB manual entry'} · only drill machines assigned to the selected site are available.</p></div><div>{onExit&&<button type="button" onClick={onExit}>{inlineEdit?'Cancel edit':'Back to batch'}</button>}<strong>Caliber Pulse-II · MIS Workspace</strong></div></header>
  {error&&<p className="dlb-message error" role="alert">{error}</p>}{notice&&<p className="dlb-message success" role="status">{notice}</p>}
  {batch&&!loading&&!drillPeriods.length&&<p className="dlb-message" role="status">No 12-hour drill shift is assigned to this {BATCH_SHIFT_LABELS[batch.shift]||batch.shift} batch, so it needs no Drill Log Book. {drillUsesShiftB(batch.site)?DRILL_SHIFT_B_GUIDANCE:'Go back to the batch and press Lock DLB.'}</p>}
  <form onSubmit={submit}>
   <div className="dlb-fields">
    <Field label="Location"><input readOnly value={form.location}/></Field>
    <Field label="Doc type"><input readOnly value="DLB"/></Field><Field label="Book date"><input required readOnly={Boolean(initialRecord)} type="date" value={form.bookDate} onChange={e=>update('bookDate',e.target.value)}/></Field>
    <Field label="Book NO"><input readOnly value="AUTO"/></Field><Field label="Project name"><input readOnly value={form.location}/></Field>
    <Field label="Door NO"><SmartSelect searchable required disabled={Boolean(initialRecord)} value={form.assetId} onChange={e=>update('assetId',e.target.value)}><option value="">Select site drill machine</option>{rigs.map(row=><option key={row.id} value={row.id}>{row.door||row.name} · {row.name}</option>)}</SmartSelect><small>{form.location?rigs.length===1?'Fetched automatically from Equipment Master':`${rigs.length} drill machines fetched from Equipment Master for this site`:'Select location first'}</small></Field>
    <Field label="WO / Contract"><SmartSelect searchable disabled={Boolean(initialRecord)} value={form.workOrderId} onChange={e=>update('workOrderId',e.target.value)}><option value="">Select Work Order</option>{workOrders.map(row=><option key={row.id} value={row.id}>{row.number}</option>)}</SmartSelect></Field>
    <Field label="Employee ID / Caliber ID"><SmartSelect searchable showOverflowValue name="employeeId" aria-label="Employee ID / Caliber ID" required disabled={Boolean(initialRecord)||saving||!form.location} value={form.employeeId} onChange={e=>update('employeeId',e.target.value)}><option value="">Select driver or operator at this location</option>{employees.map(row=><option key={row.id} value={row.id}>{row.lookupLabel}</option>)}</SmartSelect></Field>
    <Field label="Shift"><SmartSelect searchable required disabled={Boolean(initialRecord)} value={form.shiftId} onChange={e=>update('shiftId',e.target.value)}><option value="">Select batch shift</option>{shifts.filter(row=>[row.shiftCode,row.shiftName,row.name].some(value=>bookShiftCode(value)===batch?.shift)).map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</SmartSelect></Field>
    <Field label="Shift Hrs"><select required disabled={Boolean(initialRecord)} value={form.shiftPeriod} onChange={e=>update('shiftPeriod',e.target.value)}>{!drillPeriods.length&&<option value="">No drill shift in this batch</option>}{DRILL_SHIFT_PERIODS.filter(row=>drillPeriods.includes(row.id)).map(row=><option key={row.id} value={row.id}>{row.label}</option>)}</select><small>{drillPeriods.length?`${drillPeriods.map(drillPeriodLabel).join(' and ')} · 12-hour DLB entry`:drillUsesShiftB(batch?.site)?'Available in Shift II (B)':'Open the batch assigned to the drill shift'}</small></Field>
    <Field label="Drill card NO"><input value={form.drillCardNo} onChange={e=>update('drillCardNo',e.target.value)}/></Field>
   </div>
   <h2>Detail - HMR readings</h2>
   <div className="dlb-meter-grid"><b></b><b>Opening reading</b><b>Closing reading</b><b>Running HMR</b>
    <strong>Compressor HMR</strong><input required type="number" step="0.001" value={form.compressorOpening} onChange={e=>update('compressorOpening',e.target.value)}/><input required type="number" step="0.001" value={form.compressorClosing} onChange={e=>update('compressorClosing',e.target.value)}/><output>{approvedFaults.has('CompressorHmr')?'Unknown':show(compressorRunning)}</output>
    <strong>Machine HMR</strong><input required type="number" step="0.001" value={form.machineOpening} onChange={e=>update('machineOpening',e.target.value)}/><input required type="number" step="0.001" value={form.machineClosing} onChange={e=>update('machineClosing',e.target.value)}/><output>{approvedFaults.has('MachineHmr')?'Unknown':show(machineRunning)}</output>
   </div>
   <MeterFaultApproval api={api} bookKind="dlb" card={{...form,cardShift:form.shiftPeriod,door:rigs.find(row=>String(row.id)===String(form.assetId))?.door||''}} approvalId={form.meterFaultApprovalId||''} onApproved={(id,approval)=>setForm(current=>({...current,meterFaultApprovalId:id,meterFaultMeters:approval?.meters||[]}))} disabled={saving}/>
   <PreviousReadings result={previousReadings} meters={readingMeters} values={form} onUse={update} door={rigs.find(row=>String(row.id)===String(form.assetId))?.door} disabled={saving} gap={{kind:'dlb',reasons:gapReasons.reasons,value:form.meterGapReasons,onChange:value=>update('meterGapReasons',value)}}/>
   {!initialRecord&&!correcting&&requestCorrectionReviewAllowed(form.bookDate)&&openingGaps('dlb',form,previousReadings.previous).length>0&&<p className="dlb-note"><button type="button" className="scan-request-correction-button" disabled={saving} onClick={()=>{setCorrected('');setCorrecting(true);}}>Request correction</button> The previous saved card has the wrong reading? Correct that card from its paper.</p>}
   {corrected&&!correcting&&<p className="dlb-note" role="status">{corrected}</p>}
   {correcting&&<ScanRequestCorrection api={api} token={session.token} kind="dlb" draft={{assetId:form.assetId,bookDate:form.bookDate,location:form.location,bookShiftCode:bookShiftCode(shifts.find(row=>String(row.id)===String(form.shiftId))?.shiftCode)||bookShiftCode(batch?.shift)||bookShiftCode(form.shiftPeriod)}} messages={[]} currentLabel="This Drill Log Book" onClose={()=>setCorrecting(false)} onSaved={saved=>{setCorrecting(false);setCorrected(saved.book_no+' was corrected. Its readings are read again.');}}/>}
   <div className="dlb-section-title"><h2>Detail - drill job details</h2><small>Fixed job types for every DLB entry</small></div>
   <div className="dlb-table-wrap"><table className="dlb-job-table"><thead><tr><th>Job type</th><th>No. of holes</th><th>Length of hole</th><th>Total metrage</th><th>Holes/hr</th><th>Meter/hr</th></tr></thead><tbody>{form.jobRows.map((row,index)=><tr key={row.jobType}><td><strong>{index+1}. {row.jobType}</strong></td><td><input aria-label={`No. of holes ${row.jobType}`} type="number" min="0" step="1" value={row.holes} onChange={e=>changeRow('jobRows',index,'holes',e.target.value)}/></td><td><input aria-label={`Length of hole ${row.jobType}`} type="number" min="0" step="0.001" value={row.holeLength} onChange={e=>changeRow('jobRows',index,'holeLength',e.target.value)}/></td><td><output>{show(jobMetrics[index].totalMetrage)}</output></td><td><output>{show(jobMetrics[index].holesPerHour)}</output></td><td><output>{show(jobMetrics[index].metersPerHour)}</output></td></tr>)}</tbody></table></div>
   <p className="dlb-note">Holes/hr and Meter/hr are calculated using compressor running HMR. Machine running HMR must be greater than or equal to compressor running HMR.</p>
   <div className="dlb-section-title"><h2>Breakdown detail</h2><button type="button" onClick={()=>setForm(current=>({...current,breakdowns:[...current.breakdowns,blankDrillBreakdown()]}))}><Plus/> Add row</button></div>
   <div className="dlb-table-wrap"><table><thead><tr><th>Breakdown detail</th><th>Start time</th><th>End time</th><th>Action taken</th><th>Mechanic</th><th>TM execution</th><th>Remark</th><th></th></tr></thead><tbody>{form.breakdowns.map((row,index)=><tr key={index}>{[['detail','text'],['startTime','time'],['endTime','time'],['actionTaken','text'],['mechanic','text'],['tmExecution','text'],['remark','text']].map(([key,type])=><td key={key}><input aria-label={`${key} ${index+1}`} type={type} value={row[key]} onChange={e=>changeRow('breakdowns',index,key,e.target.value)}/></td>)}<td><button type="button" aria-label={`Remove breakdown row ${index+1}`} onClick={()=>removeRow('breakdowns',index)}><Trash2/></button></td></tr>)}</tbody></table></div>
   <div className="dlb-actions"><button className="primary" disabled={saving||!drillPeriods.length} type="submit"><Save/> {saving?'Saving…':'Save DLB'}</button></div>
  </form>
  {!inlineEdit&&<section className="dlb-saved"><h2>Saved Drill Log Books</h2>{records.length?<div className="dlb-table-wrap"><ActionsTable exportTitle="Saved Drill Log Books" printTitle="Saved Drill Log Books" preserveColumnOrder><thead><tr>{savedColumns.map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={savedSort} onSort={changeSavedSort} filterIcon={false}/>)}</tr></thead><tbody>{sortRows(records,savedSort,savedDlbValue,false).map(row=>{const faults=new Set(row.data.meterFaultApproval?.meters||row.data.meterFaultMeters||[]);return <tr key={row.id}><td>{row.book_no}</td><td>{row.data.bookDate}</td><td>{row.data.location}</td><td>{row.data.rigNo}</td><td>{row.data.operatorName}</td><td>{row.data.shiftName}</td><td>{faults.has('CompressorHmr')?'Unknown':show(row.data.compressorRunning)}</td><td>{faults.has('MachineHmr')?'Unknown':show(row.data.machineRunning)}</td></tr>})}</tbody></ActionsTable></div>:<p>No DLB has been saved yet.</p>}</section>}
 </section>
}

import React,{useEffect,useMemo,useState} from 'react';
import ScanBatchReports from './scan-batch-reports.jsx';
import VlbBatchReport,{MachineReport} from './vlb-batch-report.jsx';
import VlbBatchCardDetails from './vlb-batch-card-details.jsx';
import {DateShiftGrid,dateShiftGrid,dateLine} from './date-shift-grid.jsx';
import {EVERY,batchReportDates,datesValid,stepPeriod,inDates,siteKeyOf,siteNameOf,shiftName,batchWhere,siteLines,siteColumns,shiftRows,shiftColumns,newestFirst,vehicleLines,vehicleColumns,recordsOfVehicle} from './batch-report-steps.mjs';
import {OPERATIONAL_START} from '../shared/operational-start.mjs';
import './log-book-form.css';
import './bulk-card-scanning.css';
import './batch-report-steps.css';

export const vlbBatchStatus=batch=>batch?.closed_at?'Batch closed':batch?.stage==='elb_open'?'VLB locked · ELB open':'VLB open';
// "Present — 0 trips" entries saved from VLB Manual for the batch's site, date and shift (shared/vlb-zero-trip-entries.mjs).
export const zeroTripColumns=[
 {key:'driver',label:'Driver',value:r=>r.employeeName||'—'},
 {key:'employee',label:'Employee ID',value:r=>r.caliberId||'—'},
 {key:'door',label:'Vehicle',value:r=>r.door||'Unassigned'},
 {key:'trips',label:'Trips',value:r=>r.trips??0},
 {key:'reason',label:'Reason',value:r=>r.reason},
 {key:'remarks',label:'Remarks',value:r=>r.remarks||'—'},
 {key:'recordedBy',label:'Entered by',value:r=>r.recordedBy||'—'},
];
// Letters the reason of a deleted entry needs (the server's ZERO_TRIP_DELETE_REASON_MIN).
const ZERO_TRIP_DELETE_LETTERS=5;
const picked=on=>on?'report-row-picked':'';

// VLB Reports, step by step (owner, 3 Dec 2026): Step 1 the sites, Step 2 the site opened date by shift with a box for
// every shift batch, Step 3 the vehicles of the batch opened, Step 4 the cards of the vehicle pressed, Step 5 the card.
// Each step stays on screen under the one before, and from Step 2 on its heading has Back to the step before.
// Steps 1 and 2 are counted from the batch list the page already read; Step 3 onwards from the one batch opened.
// The older scan / upload batch view with the original card images stays one press away.
export default function VlbBatchReports({session,ReportSection}){
 const [view,setView]=useState('shift'),[notice,setNotice]=useState('');
 const [batches,setBatches]=useState([]),[dates,setDates]=useState(()=>batchReportDates()),[siteKey,setSiteKey]=useState(''),[selected,setSelected]=useState(''),[batch,setBatch]=useState(null),[vehicle,setVehicle]=useState(''),[listed,setListed]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
 const [selectedCard,setSelectedCard]=useState(null);
 // Delete of one Present — 0 trips entry (19 Dec 2026): the line pressed, its written reason, and what the server said.
 const [removing,setRemoving]=useState(null),[removeReason,setRemoveReason]=useState(''),[removeBusy,setRemoveBusy]=useState(false),[removeNote,setRemoveNote]=useState(null);
 const read=async(url,signal)=>{const response=await fetch(url,{signal,cache:'no-store',headers:{Authorization:'Bearer '+session.token,'X-MIS-Audit':'board'}}),data=await response.json();if(!response.ok)throw Error(data.error||'Could not load VLB batch report.');return data};
 useEffect(()=>{
  const controller=new AbortController();setError('');
  read('/api/vlb-batches',controller.signal).then(data=>{
   if(controller.signal.aborted)return;
   const rows=data.batches||[],sites=[...new Set(rows.map(row=>siteKeyOf(row.site)))];
   setBatches(rows);setListed(true);
   // A login of one site has nothing to choose in Step 1: its site opens by itself.
   if(sites.length===1)setSiteKey(current=>current||sites[0]);
  })
   // Users who may only scan cards cannot read shift batches; they keep the scan/upload report they had before.
   .catch(e=>{if(controller.signal.aborted)return;setListed(true);setNotice('Shift batch reports are not available for this login ('+e.message+'). Showing scan / upload batches.');setView('scan')});
  return()=>controller.abort();
 },[session.token,refresh]);
 useEffect(()=>{
  // A refresh of the batch on screen keeps it there until the new read comes, so the open steps do not close and open again.
  setBatch(current=>current&&current.id===selected?current:null);if(!selected)return;
  const started=performance.now(),controller=new AbortController();setLoading(true);setError('');
  read('/api/vlb-batches/'+selected+'?view=report',controller.signal).then(data=>{if(!controller.signal.aborted){setBatch(data);globalThis.misRecordPaint?.('View report',started)}}).catch(e=>{if(!controller.signal.aborted)setError(e.message)}).finally(()=>{if(!controller.signal.aborted)setLoading(false)});
  return()=>controller.abort();
 },[selected,session.token,refresh]);
 const valid=datesValid(dates),period=stepPeriod(dates);
 const shown=useMemo(()=>valid?inDates(batches,dates):[],[batches,dates,valid]);
 const sites=useMemo(()=>siteLines(shown,'entry_count'),[shown]);
 const shifts=useMemo(()=>siteKey?shiftRows(shown,siteKey,'entry_count'):[],[shown,siteKey]);
 const vehicles=useMemo(()=>vehicleLines(batch?.records),[batch]);
 const tabs=<nav className="scan-workflow-tabs" aria-label="VLB report source"><button type="button" className={view==='shift'?'selected':''} aria-pressed={view==='shift'} onClick={()=>{setNotice('');setView('shift')}}>Shift batches</button><button type="button" className={view==='scan'?'selected':''} aria-pressed={view==='scan'} onClick={()=>setView('scan')}>Scan / upload batches</button></nav>;
 if(view==='scan')return <>{tabs}{notice&&<p role="status">{notice}</p>}<ScanBatchReports kind="vehicle" session={session} ReportSection={ReportSection}/></>;
 // A press opens the step below and closes the ones under it; the step above stays as it is.
 const openSite=key=>{setSiteKey(key);setSelected('');setVehicle('');setSelectedCard(null)};
 const openBatch=id=>{setSelected(id);setVehicle('');setSelectedCard(null)};
 const openVehicle=key=>{setVehicle(key);setSelectedCard(null)};
 // Clicking anywhere on a card's line opens that card, the same as its View VLB button.
 const openCard=row=>setSelectedCard({id:row.id,viewKey:crypto.randomUUID()});
 const setDate=(key,value)=>{setDates(current=>({...current,[key]:value}));setSelected('');setVehicle('');setSelectedCard(null)};
 const allSites=siteKey===EVERY;
 const siteLabel=allSites?'All sites':siteKey?siteNameOf(batches.find(row=>siteKeyOf(row.site)===siteKey)?.site||siteKey):'';
 const shiftGrid=dateShiftGrid(shifts,{sumKeys:['batchCount','cards'],lineOf:row=>allSites
  ?{key:row.date+'|'+siteKeyOf(row.site),label:row.siteName,sub:dateLine(row).label,sort:newestFirst(row.date)+'|'+row.siteName}
  :{...dateLine(row),sort:newestFirst(row.date)}});
 const batchCell=(list,where)=><span className="dsg-cell dsg-stack">{list.map(row=><button key={row.id} type="button" className={'brs-stage brs-stage-'+row.stageKey} aria-pressed={selected===row.id}
  title={row.name} aria-label={row.cards+' VLB cards · '+row.stageLabel+' · '+where} onClick={()=>openBatch(row.id)}>{row.cards} <small>VLB · {row.stageLabel}</small></button>)}</span>;
 const totalCell=sums=>sums?<span className="dsg-cell"><span className="dsg-count">{sums.cards}</span></span>:null;
 const dayColumns=[{key:'batches',label:'Shift batches',value:sums=>sums.batchCount},{key:'cards',label:'VLB cards',value:sums=>sums.cards}];
 const record=batch?.records?.find(row=>row.id===selectedCard?.id);
 const zeroTrips=batch?.zeroTripEntries||[];
 const reasonLetters=removeReason.replace(/[^\p{L}]/gu,'').length;
 const askRemove=row=>{setRemoving(row);setRemoveReason('');setRemoveNote(null)};
 const removeEntry=async()=>{
  if(!removing||removeBusy||reasonLetters<ZERO_TRIP_DELETE_LETTERS)return;
  setRemoveBusy(true);setRemoveNote(null);
  try{
   const response=await fetch('/api/shift-attendance/delete',{method:'POST',headers:{Authorization:'Bearer '+session.token,'Content-Type':'application/json'},
    body:JSON.stringify({kind:'vehicle',bookDate:removing.date,location:removing.site,shift:removing.shiftCode,employeeId:removing.employeeId,reason:removeReason.trim()})});
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw Error(data.error||'Could not delete the entry.');
   // The result is said where the box was; the batch is read again behind it.
   setRemoveNote({ok:true,text:'Deleted: Present — 0 trips of '+(removing.employeeName||removing.caliberId||'the driver')+'. The list is being read again.'});
   setRemoving(null);setRemoveReason('');setRefresh(value=>value+1);
  }catch(e){setRemoveNote({ok:false,text:e.message})}
  finally{setRemoveBusy(false)}
 };
 const zeroColumns=[...zeroTripColumns,{key:'remove',label:'Delete',value:()=>'',render:r=>r.employeeId?<button type="button" className="zero-trip-delete" disabled={removeBusy} title="Asks the reason, then deletes this entry" onClick={event=>{event.stopPropagation();askRemove(r)}}>Delete</button>:''}];
 const zeroControls=<>{removing&&<div className="zero-trip-delete-box" role="group" aria-label="Delete a Present — 0 trips entry">
   <p><strong>Delete the Present — 0 trips entry of {removing.employeeName||'—'} ({removing.caliberId||'—'}) · {removing.door||'Unassigned'} · {removing.reason}?</strong> The driver will no longer be present from this entry. It is kept in the record of deleted entries with your name and reason. A day already approved by Site HR cannot be changed.</p>
   <label>Why is it deleted? (at least {ZERO_TRIP_DELETE_LETTERS} letters)<input type="text" maxLength={500} value={removeReason} disabled={removeBusy} onChange={event=>setRemoveReason(event.target.value)}/></label>
   <button type="button" disabled={removeBusy||reasonLetters<ZERO_TRIP_DELETE_LETTERS} onClick={removeEntry}>{removeBusy?'Deleting…':'Delete entry'}</button> <button type="button" disabled={removeBusy} onClick={()=>{setRemoving(null);setRemoveNote(null)}}>Cancel</button>
  </div>}{removeNote&&<p className={removeNote.ok?'zero-trip-delete-done':'scan-error'} role={removeNote.ok?'status':'alert'}>{removeNote.text}</p>}</>;
 const vehicleLine=vehicle&&vehicle!==EVERY?vehicles.rows.find(row=>row.doorKey===vehicle):null,vehicleLabel=vehicle===EVERY?'All vehicles':vehicleLine?.door||'';
 const cards=batch&&vehicle?recordsOfVehicle(batch.records,vehicle):[];
 const batchLine=batch?batchWhere(batch)+' · '+vlbBatchStatus(batch):'';
 return <section className="logbook-page scan-page batch-report-steps"><header className="logbook-page-header"><div><h1>VLB Reports</h1><p>Every VLB card saved in a site, date and shift batch, whether it was scanned, uploaded or entered by hand. Open it step by step: site, date and shift, vehicle, card.</p></div></header>
  {tabs}
  <section className="logbook-section"><div className="scan-settings"><label>From<input type="date" required min={OPERATIONAL_START} value={dates.from} onChange={event=>setDate('from',event.target.value)}/></label><label>To<input type="date" required min={dates.from||OPERATIONAL_START} value={dates.to} onChange={event=>setDate('to',event.target.value)}/></label><button type="button" disabled={loading} onClick={()=>setRefresh(value=>value+1)}>Refresh reports</button></div>
   {!valid&&<p role="status">Choose From and To on or after 01-11-26, with To not before From.</p>}
   {error&&<p className="scan-error" role="alert">{error}</p>}
   {!listed&&!error&&<p role="status">Loading shift batches…</p>}
   {listed&&!batches.length&&!error&&<p>No shift batches yet. A report appears here as soon as a VLB batch is created for a site, date and shift.</p>}
  </section>
  {listed&&batches.length>0&&valid&&<ReportSection key={'vr-sites-'+period} title={'Step 1 · All sites · '+period} category="vlb-report-sites" recordDateFilter={false} showSearch={false}
   description={`One line per site: its shift batches of these dates and the VLB cards saved in them. Press a site to see it date by shift.`}
   rows={sites.rows.length?[...sites.rows,sites.total]:[]} columns={siteColumns('VLB cards','Batches with no VLB card')} rowKey={row=>row.id} isTotalRow={row=>Boolean(row.total)}
   rowClassName={row=>picked(siteKey&&(row.total?allSites:row.siteKey===siteKey))} onRowClick={row=>openSite(row.total?EVERY:row.siteKey)} emptyMessage="No shift batch in these dates."/>}
  {listed&&valid&&siteKey&&<ReportSection key={'vr-shifts-'+period+'-'+siteKey} title={'Step 2 · '+siteLabel+' · date by shift · '+period} category="vlb-report-shifts" recordDateFilter={false} showSearch={false}
   description="In each box: the VLB cards saved in that shift batch and its stage now. The newest date is on top. Press a box to open the batch."
   rows={shifts} columns={shiftColumns(allSites,'VLB cards')} rowKey={row=>row.id}>
   <DateShiftGrid grid={shiftGrid} renderCell={batchCell} renderTotal={totalCell} dayColumns={dayColumns} shiftLabel={shiftName} label={allSites?'Site · date':'Date'}
    isPicked={row=>row.id===selected} ariaLabel="VLB shift batches by date and shift" emptyMessage="No shift batch at this site in these dates."/>
  </ReportSection>}
  {selected&&loading&&!batch&&<p role="status">Loading VLB batch report…</p>}
  {batch&&<ReportSection key={'vr-vehicles-'+batch.id} title={'Step 3 · '+batch.name+' · vehicles'} category="vlb-report-vehicles" recordDateFilter={false} showSearch={false}
   description={`${batchLine} · ${batch.records?.length||0} VLB cards on ${vehicles.rows.length} vehicle${vehicles.rows.length===1?'':'s'}. Press a vehicle for its cards, or All vehicles for every card of the batch.`}
   rows={vehicles.rows.length?[...vehicles.rows,vehicles.total]:[]} columns={vehicleColumns} rowKey={row=>row.id} isTotalRow={row=>Boolean(row.total)}
   rowClassName={row=>picked(vehicle&&(row.total?vehicle===EVERY:row.doorKey===vehicle))} onRowClick={row=>openVehicle(row.total?EVERY:row.doorKey)} emptyMessage="No VLB card has been saved in this batch yet."/>}
  {batch&&vehicle&&<VlbBatchReport key={batch.id+'|'+vehicle} batch={{...batch,records:cards}} ReportSection={ReportSection} onView={openCard} onRowClick={openCard}
   title={'Step 4 · '+batch.name+' · '+vehicleLabel+' · VLB cards'} description={`${cards.length} VLB card${cards.length===1?'':'s'} · ${batchLine}. Press a card to open it.`}/>}
  {record&&<VlbBatchCardDetails key={selectedCard.viewKey} step={5} kind="vehicle" session={session} batch={batch} record={selectedCard} ReportSection={ReportSection} canEdit={false} onClose={()=>setSelectedCard(null)}/>}
  {batch&&<ReportSection title={'Present — 0 trips · '+batch.name} category="vlb-zero-trip" recordDateFilter={false} description={`${zeroTrips.length} driver${zeroTrips.length===1?'':'s'} marked present with 0 trips in this site, date and shift`} columns={zeroColumns} rows={zeroTrips} rowKey={r=>r.id} showSearch={false} smartPrintAction controls={zeroControls} emptyMessage="No driver was marked Present — 0 trips in this batch."/>}
  {batch?.machineReport&&<MachineReport report={batch.machineReport} statuses={batch.statuses}/>}
 </section>;
}

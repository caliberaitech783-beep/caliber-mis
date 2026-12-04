import React,{useEffect,useMemo,useState} from 'react';
import VlbBatchCardDetails from './vlb-batch-card-details.jsx';
import {DateShiftGrid,dateShiftGrid,dateLine} from './date-shift-grid.jsx';
import {EVERY,batchReportDates,datesValid,stepPeriod,inDates,siteKeyOf,siteNameOf,shiftName,batchWhere,siteLines,siteColumns,shiftRows,shiftColumns,newestFirst,machineLines,machineColumns} from './batch-report-steps.mjs';
import {OPERATIONAL_START} from '../shared/operational-start.mjs';
import {cardOperatorsLabel} from '../shared/one-elb-card-per-person.mjs';
import './log-book-form.css';
import './bulk-card-scanning.css';
import './batch-report-steps.css';

const shown=value=>value===0||String(value??'').trim()?String(value):'—';
export const elbBatchStatus=batch=>batch?.closed_at?'ELB locked · Batch closed':batch?.stage==='elb_open'?'ELB open':'VLB open';
export function elbBatchRows(batch){
 const fleet=new Map((batch?.fleet||[]).map(row=>[String(row.assetId),row]));
 return (batch?.elbRecords||[]).map((record,index)=>{
  const data=record.data||{},assetId=String(record.asset_id||data.assetId||''),row=fleet.get(assetId)||{};
  return {id:record.id,assetId,serial:index+1,bookNo:record.book_no,door:data.door||row.door,equipment:data.assetName||row.equipmentName,tripCount:data.fleetTrips??row.trips,shiftStatus:data.shiftStatus||row.shift_status,operator:cardOperatorsLabel(data),caliberId:data.caliberId,openingHmr:data.openingHmr,closingHmr:data.closingHmr,workingHmr:data.totalWorkingHmr,breakdownHours:data.breakdownHours,idleHours:data.idleHours,availabilityHours:data.availabilityHours,jobCardNo:data.jobCardNo,remark:data.remark||data.statusReason,entrySource:data.entrySource||(data.scanCardId?'Scan / upload':'Manual'),savedBy:record.created_by,savedAt:record.created_at};
 });
}
export const ELB_BATCH_COLUMNS=[
 {key:'serial',label:'No.',value:r=>r.serial},{key:'bookNo',label:'ELB number',value:r=>shown(r.bookNo)},{key:'door',label:'Equipment / Door',value:r=>shown(r.door)},{key:'equipment',label:'Equipment name',value:r=>shown(r.equipment)},{key:'tripCount',label:'VLB trips',value:r=>shown(r.tripCount)},{key:'shiftStatus',label:'Status',value:r=>shown(r.shiftStatus)},{key:'operator',label:'Operator',value:r=>shown(r.operator)},{key:'caliberId',label:'Caliber ID',value:r=>shown(r.caliberId)},{key:'openingHmr',label:'Opening HMR',value:r=>shown(r.openingHmr)},{key:'closingHmr',label:'Closing HMR',value:r=>shown(r.closingHmr)},{key:'workingHmr',label:'Working HMR',value:r=>shown(r.workingHmr)},{key:'breakdownHours',label:'BD hours',value:r=>shown(r.breakdownHours)},{key:'idleHours',label:'Idle hours',value:r=>shown(r.idleHours)},{key:'availabilityHours',label:'Availability hours',value:r=>shown(r.availabilityHours)},{key:'jobCardNo',label:'Job card',value:r=>shown(r.jobCardNo)},{key:'remark',label:'Remarks',value:r=>shown(r.remark)},{key:'entrySource',label:'Entry source',value:r=>shown(r.entrySource)},{key:'savedBy',label:'Saved by',value:r=>shown(r.savedBy)}
];
const picked=on=>on?'report-row-picked':'';

// ELB Reports, step by step (owner, 3 Dec 2026), the same steps as VLB Reports: Step 1 the sites, Step 2 the site opened
// date by shift with a box for every shift batch, Step 3 the machines of the batch opened (with or without an ELB yet),
// Step 4 the ELB entries of the machine pressed, Step 5 the ELB. Steps 1 and 2 are counted from the batch list the page
// already read; Step 3 onwards from the one batch opened.
export default function ElbBatchReports({session,ReportSection}){
 const [batches,setBatches]=useState([]),[dates,setDates]=useState(()=>batchReportDates()),[siteKey,setSiteKey]=useState(''),[selected,setSelected]=useState(''),[batch,setBatch]=useState(null),[machine,setMachine]=useState(''),[listed,setListed]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
 const [selectedCard,setSelectedCard]=useState(null);
 const read=async(url,signal)=>{const response=await fetch(url,{signal,cache:'no-store',headers:{Authorization:'Bearer '+session.token}}),data=await response.json();if(!response.ok)throw Error(data.error||'Could not load ELB batch report.');return data};
 useEffect(()=>{
  const controller=new AbortController();setError('');
  read('/api/vlb-batches',controller.signal).then(data=>{
   if(controller.signal.aborted)return;
   const rows=data.batches||[],sites=[...new Set(rows.map(row=>siteKeyOf(row.site)))];
   setBatches(rows);setListed(true);
   // A login of one site has nothing to choose in Step 1: its site opens by itself.
   if(sites.length===1)setSiteKey(current=>current||sites[0]);
  }).catch(e=>{if(!controller.signal.aborted){setListed(true);setError(e.message)}});
  return()=>controller.abort();
 },[session.token,refresh]);
 useEffect(()=>{
  // A refresh of the batch on screen keeps it there until the new read comes, so the open steps do not close and open again.
  setBatch(current=>current&&current.id===selected?current:null);if(!selected)return;
  const controller=new AbortController();setLoading(true);setError('');
  read('/api/vlb-batches/'+selected,controller.signal).then(data=>{if(!controller.signal.aborted)setBatch(data)}).catch(e=>{if(!controller.signal.aborted)setError(e.message)}).finally(()=>{if(!controller.signal.aborted)setLoading(false)});
  return()=>controller.abort();
 },[selected,session.token,refresh]);
 const valid=datesValid(dates),period=stepPeriod(dates);
 const inRange=useMemo(()=>valid?inDates(batches,dates):[],[batches,dates,valid]);
 const sites=useMemo(()=>siteLines(inRange,'elb_entry_count'),[inRange]);
 const shifts=useMemo(()=>siteKey?shiftRows(inRange,siteKey,'elb_entry_count'):[],[inRange,siteKey]);
 const entries=useMemo(()=>elbBatchRows(batch),[batch]);
 const machines=useMemo(()=>machineLines(batch,entries),[batch,entries]);
 // A press opens the step below and closes the ones under it; the step above stays as it is.
 const openSite=key=>{setSiteKey(key);setSelected('');setMachine('');setSelectedCard(null)};
 const openBatch=id=>{setSelected(id);setMachine('');setSelectedCard(null)};
 const openMachine=key=>{setMachine(key);setSelectedCard(null)};
 const openCard=row=>setSelectedCard({id:row.id,viewKey:crypto.randomUUID()});
 const setDate=(key,value)=>{setDates(current=>({...current,[key]:value}));setSelected('');setMachine('');setSelectedCard(null)};
 const allSites=siteKey===EVERY;
 const siteLabel=allSites?'All sites':siteKey?siteNameOf(batches.find(row=>siteKeyOf(row.site)===siteKey)?.site||siteKey):'';
 const shiftGrid=dateShiftGrid(shifts,{sumKeys:['batchCount','cards'],lineOf:row=>allSites
  ?{key:row.date+'|'+siteKeyOf(row.site),label:row.siteName,sub:dateLine(row).label,sort:newestFirst(row.date)+'|'+row.siteName}
  :{...dateLine(row),sort:newestFirst(row.date)}});
 const batchCell=(list,where)=><span className="dsg-cell dsg-stack">{list.map(row=><button key={row.id} type="button" className={'brs-stage brs-stage-'+row.stageKey} aria-pressed={selected===row.id}
  title={row.name} aria-label={row.cards+' ELB entries · '+row.stageLabel+' · '+where} onClick={()=>openBatch(row.id)}>{row.cards} <small>ELB · {row.stageLabel}</small></button>)}</span>;
 const totalCell=sums=>sums?<span className="dsg-cell"><span className="dsg-count">{sums.cards}</span></span>:null;
 const dayColumns=[{key:'batches',label:'Shift batches',value:sums=>sums.batchCount},{key:'cards',label:'ELB entries',value:sums=>sums.cards}];
 const machineLine=machine===EVERY?machines.total:machine?machines.rows.find(row=>row.machineKey===machine):null;
 const rows=machineLine?entries.filter(row=>machineLine.entryIds.includes(row.id)):[];
 // The step's own Sr. No. column counts the lines; the batch-wide No. would not start at 1 for one machine.
 // The status reads as in Step 3: the name the batch gives it ("Working"), not the stored word.
 const statusName=row=>shown(batch?.statuses?.[row.shiftStatus]?.label||row.shiftStatus);
 const columns=[...ELB_BATCH_COLUMNS.filter(column=>column.key!=='serial').map(column=>column.key==='shiftStatus'?{...column,value:statusName}:column),{key:'details',label:'Details',render:row=><button type="button" onClick={()=>openCard(row)}>View ELB</button>}];
 const record=batch?.elbRecords?.find(row=>row.id===selectedCard?.id);
 const batchLine=batch?batchWhere(batch)+' · '+elbBatchStatus(batch):'';
 return <section className="logbook-page scan-page batch-report-steps"><header className="logbook-page-header"><div><h1>ELB Reports</h1><p>Every ELB is reported inside its site, date and shift batch from VLB lock until final ELB lock. Open it step by step: site, date and shift, machine, ELB.</p></div></header>
  <section className="logbook-section"><div className="scan-settings"><label>From<input type="date" required min={OPERATIONAL_START} value={dates.from} onChange={event=>setDate('from',event.target.value)}/></label><label>To<input type="date" required min={dates.from||OPERATIONAL_START} value={dates.to} onChange={event=>setDate('to',event.target.value)}/></label><button type="button" disabled={loading} onClick={()=>setRefresh(value=>value+1)}>Refresh reports</button></div>
   {!valid&&<p role="status">Choose From and To on or after 01-11-26, with To not before From.</p>}
   {error&&<p className="scan-error" role="alert">{error}</p>}
   {!listed&&!error&&<p role="status">Loading shift batches…</p>}
   {listed&&!batches.length&&!error&&<p>No shift batches yet. A report appears here as soon as a VLB batch is created for a site, date and shift.</p>}
  </section>
  {listed&&batches.length>0&&valid&&<ReportSection key={'er-sites-'+period} title={'Step 1 · All sites · '+period} category="elb-report-sites" recordDateFilter={false} showSearch={false}
   description="One line per site: its shift batches of these dates and the ELB entries saved in them. Press a site to see it date by shift."
   rows={sites.rows.length?[...sites.rows,sites.total]:[]} columns={siteColumns('ELB entries','Batches with no ELB')} rowKey={row=>row.id} isTotalRow={row=>Boolean(row.total)}
   rowClassName={row=>picked(siteKey&&(row.total?allSites:row.siteKey===siteKey))} onRowClick={row=>openSite(row.total?EVERY:row.siteKey)} emptyMessage="No shift batch in these dates."/>}
  {listed&&valid&&siteKey&&<ReportSection key={'er-shifts-'+period+'-'+siteKey} title={'Step 2 · '+siteLabel+' · date by shift · '+period} category="elb-report-shifts" recordDateFilter={false} showSearch={false}
   description="In each box: the ELB entries saved in that shift batch and its stage now. The newest date is on top. Press a box to open the batch."
   rows={shifts} columns={shiftColumns(allSites,'ELB entries')} rowKey={row=>row.id}>
   <DateShiftGrid grid={shiftGrid} renderCell={batchCell} renderTotal={totalCell} dayColumns={dayColumns} shiftLabel={shiftName} label={allSites?'Site · date':'Date'}
    isPicked={row=>row.id===selected} ariaLabel="ELB shift batches by date and shift" emptyMessage="No shift batch at this site in these dates."/>
  </ReportSection>}
  {selected&&loading&&!batch&&<p role="status">Loading ELB batch report…</p>}
  {batch&&<ReportSection key={'er-machines-'+batch.id} title={'Step 3 · '+batch.name+' · machines'} category="elb-report-machines" recordDateFilter={false} showSearch={false}
   description={`${batchLine} · ${entries.length} ELB entries · VLB cards: ${batch.records?.length||0} · Machines: ${batch.fleetProgress?.total??machines.rows.length} · ELB remaining: ${batch.fleetProgress?.remaining??machines.rows.filter(row=>!row.entries).length}. Press a machine for its ELB, or All machines for every ELB of the batch.`}
   rows={machines.rows.length?[...machines.rows,machines.total]:[]} columns={machineColumns} rowKey={row=>row.id} isTotalRow={row=>Boolean(row.total)}
   rowClassName={row=>picked(machine&&(row.total?machine===EVERY:row.machineKey===machine))} onRowClick={row=>openMachine(row.total?EVERY:row.machineKey)} emptyMessage="No machine and no ELB in this batch yet."/>}
  {batch&&machineLine&&<ReportSection key={'er-entries-'+batch.id+'|'+machine} title={'Step 4 · '+batch.name+' · '+machineLine.door+' · ELB entries'} category="elb-operational-batch" recordDateFilter={false} showSearch={false} smartPrintAction
   description={`${rows.length} ELB entr${rows.length===1?'y':'ies'} · ${batchLine}. Press an ELB to open it.`}
   onRowClick={openCard} columns={columns} rows={rows} rowKey={row=>row.id} emptyMessage={machine===EVERY?'No ELB has been saved in this batch yet.':'No ELB has been saved for this machine yet.'}/>}
  {record&&<VlbBatchCardDetails key={selectedCard.viewKey} step={5} kind="equipment" session={session} batch={batch} record={selectedCard} ReportSection={ReportSection} canEdit={(batch.stage==="elb_open"||batch.lockPaused)&&!batch.closed_at&&batch.canEditSavedFleet===true&&!record.data?.operatorSplit} onClose={()=>setSelectedCard(null)} onChanged={()=>setRefresh(value=>value+1)}/>}
 </section>;
}

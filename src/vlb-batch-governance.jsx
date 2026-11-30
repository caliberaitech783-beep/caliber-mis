import React,{useState} from 'react';
import ActionsTable from './actions-table.jsx';
import {SortableHeader,sortRows,nextSort} from './sortable-table.jsx';

// The batch audit history sorts from its headings (Time by the moment it happened); it opens in the order served.
const auditColumns=[['time','Time'],['actor','User'],['action','Action'],['details','Details']];
const auditDetail=event=>event.detail?.reason||event.detail?.note||event.detail?.after?.book_no||event.detail?.approvedBy||'';
export const auditValue=(event={},key)=>key==='time'?(event.occurred_at?Date.parse(event.occurred_at):null):key==='actor'?event.actor:key==='action'?String(event.action||'').replaceAll('_',' '):key==='details'?auditDetail(event):'';

// Owner, 18 Nov 2026: reopening needs no site PM approval, so there are no requests to show.
export default function VlbBatchGovernance({batch,actor,onManual,onScan,onRequestReopen}){
 const [auditSort,setAuditSort]=useState({key:'',direction:'asc'});
 const changeAuditSort=key=>setAuditSort(current=>nextSort(current,key));
 return <section className="logbook-section vlb-batch-governance">
  {batch?.trialExpired&&<p role="alert">This reopened batch has expired. Save and lock it, then reopen it to continue.</p>}
  {batch&&<><h2>Batch permissions</h2>{!batch.closed_at&&<div className="vlb-batch-actions">{onManual&&<button type="button" onClick={()=>onManual(batch)}>Manual entry</button>}{onScan&&<button type="button" onClick={()=>onScan(batch)}>Scan / Upload files</button>}</div>}{batch.amendment_by&&!batch.closed_at&&<><p>Reopened by {batch.amendment_by}. Every user of this site may add or change cards; saving a card keeps the batch open until it is closed.</p>{<><p>Save additional cards for this batch's site, date and shift. To correct an existing card, select View VLB in this batch report under the Edit tab.</p><div className="vlb-batch-actions">{onManual&&<button type="button" onClick={onManual}>Open VLB Manual</button>}{onScan&&<button type="button" onClick={onScan}>Open VLB Scan</button>}</div></>}</>}
   {batch.closed_at&&<p>This batch is locked. Reopen it to add cards or change saved cards.</p>}
   {batch.canRequestReopen&&<button type="button" onClick={onRequestReopen}>Reopen batch</button>}
  </>}
  {batch?.audit?.length>0&&<details><summary>Batch audit history</summary><div className="logbook-table-wrap"><ActionsTable className="logbook-table" exportTitle={'Batch audit history · '+batch.name} printTitle={'Batch audit history · '+batch.name} preserveColumnOrder><thead><tr>{auditColumns.map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={auditSort} onSort={changeAuditSort} filterIcon={false}/>)}</tr></thead><tbody>{sortRows(batch.audit,auditSort,auditValue,false).map(event=><tr key={event.id}><td>{new Date(event.occurred_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}</td><td>{event.actor}</td><td>{event.action.replaceAll('_',' ')}</td><td>{auditDetail(event)||'—'}{event.detail.before&&<details><summary>Before / after values</summary>{Object.keys(event.detail.after?.data||{}).filter(key=>JSON.stringify(event.detail.before.data?.[key])!==JSON.stringify(event.detail.after.data[key])).map(key=><p key={key}>{key.replace(/([A-Z])/g,' $1')}: {JSON.stringify(event.detail.before.data?.[key])??'—'} → {JSON.stringify(event.detail.after.data[key])}</p>)}</details>}</td></tr>)}</tbody></ActionsTable></div></details>}
 </section>;
}

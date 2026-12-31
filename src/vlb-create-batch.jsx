import BatchTripDialog from './batch-trip-dialog.jsx';
import {needsTripDecision} from '../shared/batch-trip-exceptions.mjs';
import {DRILL_FIXED_BATCH_GUIDANCE} from '../shared/drill-batch-shift.mjs';
import VlbBatchDeletion,{DeletedVlbBatches} from './vlb-batch-deletion.jsx';
import ShiftCardOrder from './shift-card-order.jsx';
import BatchHrGate from './batch-hr-gate.jsx';
import VlbBatchCardDetails from './vlb-batch-card-details.jsx';
import LogBookForm from './log-book-form.jsx';
import DrillLogBook from './drill-log-book.jsx';
import SmartSelect from './smart-select.jsx';
import LogBookDeletion from './log-book-deletion.jsx';
import React,{useEffect,useRef,useState} from 'react';
import {StepBackButton} from './step-back.jsx';
import {WaitingScans} from './vlb-waiting-scans.jsx';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {displaySiteName} from '../shared/region-scope.mjs';
import {withLmvEntrySite} from './vlb-entry-context.mjs';
import {activeWorkOrders,bookShiftCode,systemBookDate} from '../shared/trip-card-rules.mjs';
import {vlbRecordSource,vlbRecordEntryType} from '../shared/vlb-batch-format.mjs';
import VlbBatchReport,{DlbCardDetails,DlbSavedCardsReport,ElbSavedCardsReport} from './vlb-batch-report.jsx';
import SmartSearchReport from './smart-search-report.jsx';
import VlbBatchGovernance from './vlb-batch-governance.jsx';
import VlbReopenDialog from './vlb-reopen-dialog.jsx';
import VlbBatchHolds,{NewEquipmentRequest} from './vlb-batch-holds.jsx';
import BatchFleetCoverage from './batch-fleet-coverage.jsx';
import ActionsTable from './actions-table.jsx';
import {SortableHeader,sortRowsBlanksLast} from './sortable-table.jsx';
import './log-book-form.css';
import './vlb-create-batch.css';

import {lmvExcludedFromBatch} from '../shared/duty-shift.mjs';

export default function VlbCreateBatch({session,onExit,ReportSection,onManual,onScan,onLmvManual,onLmvScan,onDlbEntry,onApprovals,onSelected,entryMode,entryKind='vehicle',onElbEntry,onEquipmentElb,canDeleteManualElb}){
 const [options,setOptions]=useState(null),[selection,setSelection]=useState({site:'',date:systemBookDate(),shift:''});
 const [preview,setPreview]=useState(null),[batches,setBatches]=useState([]),[openBatch,setOpenBatch]=useState(null),[viewed,setViewed]=useState(null);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[refresh,setRefresh]=useState(0);
 const requestKey=useRef(crypto.randomUUID()),detailRequest=useRef(0),[detailLoading,setDetailLoading]=useState(false);
 const [batchStatusReady,setBatchStatusReady]=useState(false);
 const [actor,setActor]=useState(null);
 const [showApproval,setShowApproval]=useState(false);
 const [batchSearch,setBatchSearch]=useState('');
 const [batchTab,setBatchTab]=useState('open');
 const [recovery,setRecovery]=useState(null),[showDeleted,setShowDeleted]=useState(false);
 const [selectedCard,setSelectedCard]=useState(null);
 useEffect(()=>setSelectedCard(null),[viewed?.id]);
 const viewCard=(record,kind)=>setSelectedCard({id:record.id,kind,viewKey:crypto.randomUUID()});


 const autoOpenedEntryBatch=useRef('');
 // Two-stage (VLB -> ELB) state. Declared after the existing hooks so hook order stays unchanged.
 const [twoStageList,setTwoStageList]=useState(false),[newEquipment,setNewEquipment]=useState(false);
 const [equipmentElbHidden,setEquipmentElbHidden]=useState(false);
 const [entryFilter,setEntryFilter]=useState('');
 useEffect(()=>setEntryFilter(''),[viewed?.id,viewed?.stage]);
 useEffect(()=>setEquipmentElbHidden(false),[viewed?.id,viewed?.stage]);
 useEffect(()=>setEntryFilter(''),[viewed?.id]);
 const [openBatchStatuses,setOpenBatchStatuses]=useState([]);
 const twoStage=Boolean(viewed?.twoStage),stage=twoStage?viewed.stage||'vlb_open':'';
 const [inlineCard,setInlineCard]=useState(null);
 useEffect(()=>setInlineCard(null),[viewed?.id]);
 // While locking is paused (shared/batch-lock-pause.mjs) every open stage takes VLB, LMV and ELB cards.
 // The four modules are worked together (shared/batch-modules-together.mjs): DLB too, in every open stage.
 const lockPaused=Boolean(twoStage&&viewed?.lockPaused);
 const vlbLocked=viewed?.closed_at||viewed?.trialExpired||(twoStage&&stage!=='vlb_open'&&!lockPaused);
 const elbLocked=viewed?.closed_at||(stage!=='elb_open'&&!lockPaused)||viewed?.trialExpired;
 const lmvLocked=viewed?.closed_at||(stage!=='lmv_open'&&!lockPaused)||Boolean(viewed?.stageWait);
 const dlbLocked=viewed?.closed_at||(stage!=='dlb_open'&&!lockPaused)||viewed?.trialExpired;
 const cardsLocked=kind=>kind==='equipment'?elbLocked:kind==='lmv'?lmvLocked:kind==='dlb'?dlbLocked:vlbLocked;
 // An open batch never stops a user (owner, 19 Nov 2026): VLB, LMV and ELB cards show Edit
 // while that stage is open, whoever created or reopened the batch.
 const canEditCard=(record,kind)=>kind==='equipment'
  ? !elbLocked&&viewed.canEditSavedFleet===true&&!record.data?.operatorSplit
  : kind==='dlb'?!dlbLocked&&viewed.canEditSavedFleet===true:!cardsLocked(kind);
 const editingCard=(record,kind)=>inlineCard?.batchId===viewed.id&&inlineCard?.id===record.id&&inlineCard?.kind===kind;
 const editCard=(record,kind,field)=>{
  if(inlineCard&&!editingCard(record,kind)&&!window.confirm('Discard unsaved changes and edit this card?'))return;
  setInlineCard({batchId:viewed.id,id:record.id,kind,field});
 };
 // Saved LMV cards use the same confirmation-only deletion as VLB.
 const canDeleteCard=(record,kind)=>!cardsLocked(kind)&&
  Number.isInteger(record.revision);
 const action=(record,kind)=><div className="vlb-batch-actions">
  {canEditCard(record,kind)? <button type="button" aria-label={'Edit '+record.book_no} aria-expanded={editingCard(record,kind)} onClick={()=>editCard(record,kind)}>Edit</button>
  : <span>{cardsLocked(kind)?'Locked':kind==='equipment'&&record.data?.operatorSplit?'ELB Manual':'View only'}</span>}
  {canDeleteCard(record,kind)&&<button type="button" className="danger" aria-label={'Delete '+record.book_no} disabled={busy||Boolean(inlineCard)} onClick={()=>deleteCard(record,kind)}>Delete</button>}
 </div>;
 const fieldCell=(record,kind,field,value)=>canEditCard(record,kind)
  ? <button type="button" className="batch-edit-field" aria-label={'Edit '+(field==='trips'?'trips':field)+' for '+record.book_no} onClick={()=>editCard(record,kind,field)}>{shown(value)}</button>
  : shown(value);
 const editor=(record,kind,colSpan)=>editingCard(record,kind)&&canEditCard(record,kind)&&<tr className="batch-inline-editor-row"><td colSpan={colSpan}>
  <div className="batch-inline-editor">
  {kind==='dlb'?<DrillLogBook key={'dlb:'+record.id} session={session} initialRecord={record} inlineEdit onExit={()=>setInlineCard(null)} onSaved={()=>{setInlineCard(null);setRefresh(n=>n+1)}}/>:<LogBookForm key={kind+':'+record.id} kind={kind} session={session} vlbBatch={viewed} initialRecord={record} inlineEdit focusField={inlineCard.field} onExit={()=>setInlineCard(null)} onSaved={()=>{setInlineCard(null);setRefresh(n=>n+1)}}/>}
  </div>
 </td></tr>;
 const lockedSite=!entryMode&&!twoStageList&&!actor?.admin&&openBatch&&!openBatch.restricted?openBatch.site:'';
 useEffect(()=>{if(lockedSite)setSelection(current=>({...current,site:options?.sites?.find(site=>canonicalSiteName(site)===canonicalSiteName(lockedSite))||displaySiteName(lockedSite)}));},[lockedSite,options]);
 const read=async(url,{signal,method='GET',body,background=false}={})=>{
  if(entryMode==='scan')url+=(url.includes('?')?'&':'?')+'scan=1';
  const response=await fetch(url,{method,signal,cache:'no-store',headers:{Authorization:'Bearer '+session.token,'Content-Type':'application/json',...(background?{'X-MIS-Background':'1'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const data=await response.json();if(!response.ok)throw Error(data.error||'Could not read VLB batches.');return data;
 };
 const rememberedSiteResolved=useRef(false);
 useEffect(()=>{const controller=new AbortController();
  rememberedSiteResolved.current=false;
  const pickerUrl='/api/log-books/options?view=batch-picker';
  read(entryMode&&entryKind==='lmv'?pickerUrl:pickerUrl+'&siteBatchEdit=1',{signal:controller.signal}).then(async masters=>{
   const data=entryMode&&entryKind==='lmv'
    ?await withLmvEntrySite(masters,session)
    :masters;
   if(controller.signal.aborted)return;
   setOptions(data);
   const accountSite=entryMode?data.lmvEntrySite||data.accountLocation:data.sites?.find(site=>canonicalSiteName(site)===canonicalSiteName(data.accountLocation));
   const site=accountSite||(data.sites?.length===1?data.sites[0]:'');
   setSelection(current=>({...current,site,shift:''}));
  }).catch(e=>{if(!controller.signal.aborted){setError(e.message);setLoading(false)}});
  return()=>controller.abort();
 },[session.token,entryMode,entryKind]);
 // The list read is started once and stays in flight until it answers. It used to be
 // cancelled and restarted on every 10 s refresh, so on 14 Nov 2026 an answer slower than
 // 10 s never reached the Scan picker and the server was left running the cancelled reads.
 // A refresh that arrives while a read is in flight asks once more when that read ends.
 const listLoad=useRef(null);
 useEffect(()=>{const controller=new AbortController();let pending=false,again=false,failed=false;
  const load=(background=false)=>{if(pending){again=true;return}pending=true;
   return read(entryMode?'/api/vlb-batches?view=entry-picker':'/api/vlb-batches?list='+({open:'open',close:'closed',edit:'all'}[batchTab]||'all'),{signal:controller.signal,background}).then(data=>{if(controller.signal.aborted)return;background=true;setBatches(data.batches);setOpenBatchStatuses(data.openBatchStatuses||[]);setOpenBatch(data.openBatch);setTwoStageList(Boolean(data.twoStage));setActor(data.actor);setBatchStatusReady(true);if(failed){failed=false;setError('')}}).catch(e=>{if(!controller.signal.aborted){failed=true;setBatchStatusReady(false);setError(e.message)}}).finally(()=>{pending=false;if(again&&!controller.signal.aborted){again=false;void load()}});
  };
  listLoad.current=load;
  if(!entryMode){setBatches([]);setBatchStatusReady(false);}
  // A board left open in a background tab stops asking; it catches up when shown again.
  // The visible board tick below also refreshes this list. One timer is enough.
  void load();
  return()=>{controller.abort();if(listLoad.current===load)listLoad.current=null};
 },[session.token,entryMode,batchTab]);
 useEffect(()=>{if(refresh)void listLoad.current?.(polling.current);polling.current=false},[refresh]);
 // A report entry action already chose a batch. Restore its site only after
 // both authorized lists arrive, then let the normal picker fetch its details.
 useEffect(()=>{
  if(!entryMode||!options||!batchStatusReady)return;
  const user=String(session.login||session.name||'');
  const key='vlb-entry-handoff:'+user;let id='',remembered='';
  try{
   id=sessionStorage.getItem(key)||'';
   if(id)sessionStorage.removeItem(key);
   else if(entryKind==='lmv'&&!rememberedSiteResolved.current)remembered=sessionStorage.getItem('vlb-entry-batch:'+user)||'';
  }catch{}
  rememberedSiteResolved.current=true;
  if(!id&&remembered){
   const batch=batches.find(row=>row.id===remembered);
   const site=batch&&options.sites?.find(value=>canonicalSiteName(value)===canonicalSiteName(batch.site));
   if(site)setSelection(current=>current.site?current:{...current,site});
  }
  if(!id)return;
  const batch=batches.find(row=>row.id===id),site=batch&&options.sites?.find(value=>canonicalSiteName(value)===canonicalSiteName(batch.site));
  if(!batch||!site){setError('The selected batch is no longer available for your account. Select an available site and batch.');return}
  setSelection({site,date:batch.report_date,shift:batch.shift});
 },[entryMode,entryKind,options,batchStatusReady,batches,session.login,session.name]);
 // The 10 s board refresh (list, open batch, preview) runs only while the tab is visible,
 // and once at the moment it becomes visible again.
 useEffect(()=>{const tick=()=>{if(document.visibilityState!=='hidden'){polling.current=true;setRefresh(n=>n+1)}};const timer=setInterval(tick,10000);document.addEventListener('visibilitychange',tick);return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',tick)}},[]);
 // The board re-reads the open batch every 10 s. It sends the last ETag it saw, and a
 // 304 keeps the batch on screen as it is instead of downloading every record again.
 // The Manual and Scan pickers draw neither the batch details nor the unbatched preview,
 // so they ask for neither; only the Create Batch board polls them.
 const detailCache=useRef({id:'',etag:'',data:null});
 const [deleteBatchId,setDeleteBatchId]=useState(null);
 const [batchSiteByTab,setBatchSiteByTab]=useState({});
 // Click-a-heading sorting for the site batch list and open batches across sites.
 const [batchSort,setBatchSort]=useState({key:'',direction:'asc'}),[openSort,setOpenSort]=useState({key:'',direction:'asc'});
 const [closeNotice,setCloseNotice]=useState('');
 const polling=useRef(false);
 const nextSort=key=>current=>({key,direction:current.key===key&&current.direction==='asc'?'desc':'asc'});
 const changeBatchSort=key=>setBatchSort(nextSort(key)),changeOpenSort=key=>setOpenSort(nextSort(key));
 const readDetail=async(id,signal)=>{
  const cached=detailCache.current.id===id?detailCache.current:null;
  const response=await fetch('/api/vlb-batches/'+id,{method:'GET',signal,cache:'no-store',headers:{Authorization:'Bearer '+session.token,'X-MIS-Audit':'board',...(signal?{'X-MIS-Background':'1'}:{}),...(cached?.etag?{'If-None-Match':cached.etag}:{})}});
  if(response.status===304&&cached?.data)return cached.data;
  const data=await response.json();if(!response.ok)throw Error(data.error||'Could not read VLB batches.');
  detailCache.current={id,etag:response.headers.get('etag')||'',data};return data;
 };
 const detailLoad=useRef(null);
 useEffect(()=>{if(!viewed?.id||entryMode)return;const controller=new AbortController();let pending=false,again=false;
  const load=()=>{if(pending){again=true;return}pending=true;const generation=detailRequest.current;
   return readDetail(viewed.id,controller.signal).then(data=>{if(!controller.signal.aborted&&generation===detailRequest.current)setViewed(data)}).catch(e=>{if(!controller.signal.aborted)setError(e.message)}).finally(()=>{pending=false;if(again&&!controller.signal.aborted){again=false;void load()}});
  };
  detailLoad.current=load;if(detailCache.current.id!==viewed.id||detailCache.current.data!==viewed)void load();
  return()=>{controller.abort();if(detailLoad.current===load)detailLoad.current=null};
 },[viewed?.id,entryMode,session.token]);
 useEffect(()=>{if(refresh&&!busy&&!detailLoading)void detailLoad.current?.()},[refresh]);
 // Refreshes must not cancel a slow preview before it can answer.
 const previewLoad=useRef(null);
 useEffect(()=>{const controller=new AbortController();let pending=false,again=false;setPreview(null);
  if(viewed?.id||entryMode||!selection.site||!selection.date||!selection.shift){setLoading(false);return()=>controller.abort()}
  setLoading(!viewed);setError('');
  const load=()=>{if(pending){again=true;return}pending=true;
   return read('/api/vlb-batches/preview?'+new URLSearchParams(selection),{signal:controller.signal}).then(data=>{if(!controller.signal.aborted){setPreview(data);setError('')}}).catch(e=>{if(!controller.signal.aborted){setPreview(null);setError(e.message)}}).finally(()=>{pending=false;if(!controller.signal.aborted){setLoading(false);if(again){again=false;void load()}}});
  };
  previewLoad.current=load;void load();
  return()=>{controller.abort();if(previewLoad.current===load)previewLoad.current=null};
 },[viewed?.id,entryMode,selection.site,selection.date,selection.shift,selection.workOrderId,session.token]);
 useEffect(()=>{if(refresh)void previewLoad.current?.()},[refresh]);
 useEffect(()=>{if(!options||!selection.site)return;
  const shifts=availableShifts(options,selection);
  if(!shifts.some(s=>s.code===selection.shift))setSelection(current=>({...current,shift:shifts[0]?.code||''}));
 },[options,selection.site,selection.date,selection.shift]);
 const change=(key,value)=>{requestKey.current=crypto.randomUUID();setPreview(null);setViewed(null);setShowApproval(false);++detailRequest.current;setDetailLoading(false);setSelection(current=>({...current,[key]:value,...(key==="site"||key==="date"?{workOrderId:""}:{})}));if(entryMode&&key==='site'){try{sessionStorage.removeItem('vlb-entry-handoff:'+String(session.login||session.name||''))}catch{}autoOpenedEntryBatch.current='';onSelected?.(null)}};
 const clearView=()=>{setCloseNotice('');++detailRequest.current;setDetailLoading(false);setViewed(null);setShowApproval(false)};
 const view=async(batch,open=false)=>{setCloseNotice('');const clickedAt=performance.now(),id=++detailRequest.current;setDetailLoading(true);setError('');try{const result=await readDetail(batch.id);if(id===detailRequest.current){setViewed(result);globalThis.misRecordPaint?.(open?'Open batch':'View report',clickedAt);setShowApproval(Boolean(open&&!entryMode&&result.closed_at&&actor?.mis));if(open&&(entryMode||!result.closed_at))onSelected?.(result)}}catch(e){if(id===detailRequest.current){if(entryMode&&autoOpenedEntryBatch.current===batch.id)autoOpenedEntryBatch.current='';setError(e.message)}}finally{if(id===detailRequest.current)setDetailLoading(false)}};
 const entryMatching=entryMode?openVlbEntryBatches(batches,selection.site,entryKind):[];
 useEffect(()=>{
  if(!entryMode||!selection.site||!batchStatusReady)return;
  let remembered='';try{remembered=sessionStorage.getItem('vlb-entry-batch:'+String(session.login||session.name||''))||''}catch{}
  const batch=preferredVlbEntryBatch(entryMatching,remembered);
  if(!batch){
   if(autoOpenedEntryBatch.current){autoOpenedEntryBatch.current='';++detailRequest.current;setDetailLoading(false);setViewed(null);onSelected?.(null)}
   return;
  }
  if(autoOpenedEntryBatch.current===batch.id)return;
  autoOpenedEntryBatch.current=batch.id;view(batch,true);
 },[entryMode,selection.site,batchStatusReady,batches]);
 const deleteCard=async(record,kind)=>{
  if(busy||inlineCard||!canDeleteCard(record,kind))return;
  if(!window.confirm('Delete '+record.book_no+' from '+viewed.name+'? Only this saved card will be removed.'))return;
  setBusy(true);setError('');
  try{
   await read((kind==='dlb'?'/api/drill-log-books/':'/api/log-books/'+kind+'/')+record.id,{method:'DELETE',body:{revision:record.revision}});
   setSelectedCard(current=>current?.kind===kind&&String(current.id)===String(record.id)?null:current);
  }catch(error){setError(error.message)}
  finally{setRefresh(n=>n+1);setBusy(false)}
 };
 const create=async()=>{setBusy(true);setError('');try{
  const batch=await read('/api/vlb-batches',{method:'POST',body:{...selection,requestKey:requestKey.current}});
  ++detailRequest.current;setDetailLoading(false);setViewed(batch);requestKey.current=crypto.randomUUID();setOpenBatch(batch.closed_at?null:batch);setRefresh(n=>n+1);if(!batch.closed_at)onSelected?.(batch);
 }catch(e){setError(e.message);setRefresh(n=>n+1)}finally{setBusy(false)}};
 const [tripCheck,setTripCheck]=useState(null);
 const close=async(target,tripDecision)=>{const closing=target?.id?target:openBatch;if(!closing)return;setBusy(true);setError('');try{
  setCloseNotice('');
  if(needsTripDecision(closing)&&!tripDecision){
   const plan=await read('/api/vlb-batches/'+closing.id+'/close-preview',{method:'POST',body:{}});
   setTripCheck({batch:closing,plan});
   return;
  }
  const clickedAt=performance.now();
  const batch=await read('/api/vlb-batches/'+closing.id+'/close',{method:'POST',body:{response:'receipt',tripDecision}});
  setTripCheck(null);
  if(batch.committed&&batch.id===closing.id&&batch.closed_at){
   // The commit is authoritative. Never leave the previous writable board active.
   const generation=++detailRequest.current;
   setViewed(null);setShowApproval(false);setSelectedCard(null);
   setOpenBatch(current=>current?.id===batch.id?null:current);
   setBatches(rows=>rows.map(row=>row.id===batch.id?{...row,...batch}:row));
   setCloseNotice((closing.name||'Batch')+' closed.');
   globalThis.misRecordPaint?.('Close batch',clickedAt);
   setRefresh(n=>n+1);
   setDetailLoading(false);
   void readDetail(batch.id).then(data=>{
    if(generation===detailRequest.current)setViewed(data);
   }).catch(()=>{
    if(generation===detailRequest.current)setCloseNotice('Batch closed. Reopen the report to refresh its details.');
   }).finally(()=>{if(generation===detailRequest.current)setDetailLoading(false)});
   return;
  }
  ++detailRequest.current;setDetailLoading(false);setViewed(batch);setOpenBatch(current=>current?.id===batch.id?null:current);setRefresh(n=>n+1);
 }catch(e){setError(e.message);setRefresh(n=>n+1)}finally{setBusy(false)}};
 const lockStage=async kind=>{if(!viewed)return;setBusy(true);setError('');try{
  const batch=await read('/api/vlb-batches/'+viewed.id+'/lock-'+kind,{method:'POST'});
  ++detailRequest.current;setDetailLoading(false);setViewed(batch);setOpenBatch(current=>current?.id===batch.id?{...current,...batch}:current);setRefresh(n=>n+1);
 }catch(e){setError(e.message);setRefresh(n=>n+1)}finally{setBusy(false)}};
 // Sl. No. 7: the first and second card of a vehicle in this shift, as the user marks them (src/shift-card-order.jsx).
 const markCardOrder=async(assetId,cards)=>{if(!viewed)return;setBusy(true);setError('');try{
  const batch=await read('/api/vlb-batches/'+viewed.id+'/card-order',{method:'POST',body:{assetId,cards}});
  ++detailRequest.current;setDetailLoading(false);setViewed(batch);setOpenBatch(current=>current?.id===batch.id?{...current,...batch}:current);
 }catch(e){setError(e.message);setRefresh(n=>n+1)}finally{setBusy(false)}};
 const unlockVlb=async()=>{if(!viewed)return;const reason=window.prompt('Reason for unlocking VLB. The machine snapshot is cleared and recorded in the batch audit.','');if(reason==null||!reason.trim())return;setBusy(true);setError('');try{
  const batch=await read('/api/vlb-batches/'+viewed.id+'/unlock-vlb',{method:'POST',body:{reason:reason.trim()}});
  ++detailRequest.current;setDetailLoading(false);setViewed(batch);setOpenBatch(batch.closed_at?null:batch);setRefresh(n=>n+1);
 }catch(e){setError(e.message);setRefresh(n=>n+1)}finally{setBusy(false)}};
 const remove=batch=>setRecovery({batch,operation:'delete'});
 const erase=batch=>setRecovery({batch,operation:'erase'});
 const changed=async batch=>{
  if(!batch){setRefresh(n=>n+1);return}
  // Reopen already returned a complete board. Refresh the picker only.
  // Discard the closed ETag and let the next visible tick verify the board.
  ++detailRequest.current;
  detailCache.current={id:batch.id,data:batch,etag:''};
  setViewed(batch);setOpenBatch(batch.closed_at?null:batch);
  if(!batch.closed_at)onSelected?.(batch);
  void listLoad.current?.();
 };
 const records=viewed?.records||preview?.records||[],manual=records.filter(r=>vlbRecordSource(r)==='VLB Manual').length;
 const lmvOpen=stage==='lmv_open'&&!viewed?.stageWait;
 // The main list shows the LMV cards while LMV is open; while locking is paused it keeps the VLB cards and the LMV cards are listed below.
 const lmvExcluded=lmvExcludedFromBatch(viewed||{});
 const lmvList=lmvOpen&&!lockPaused&&!lmvExcluded;
 const entryCounts=(lmvList?viewed.lmvRecords||[]:records).reduce((counts,record)=>({...counts,[vlbRecordEntryType(record)]:counts[vlbRecordEntryType(record)]+1}),{manual:0,scan:0,upload:0});
 const contracts=activeWorkOrders(options?.workOrders||[],selection.site,selection.date);
 const shifts=options?availableShifts(options,selection):[];
 const batchSites=new Map();
 if(!entryMode){
  for(const site of [...(options?.sites||[]),...batches.map(batch=>batch.site)]){
   const key=canonicalSiteName(site);
   if(key&&!batchSites.has(key))batchSites.set(key,displaySiteName(site));
  }
 }
 const siteTabs=[['','All sites'],...[...batchSites].sort((a,b)=>a[1].localeCompare(b[1]))];
 const requestedBatchSite=batchSiteByTab[batchTab];
 const batchSite=batchSites.has(requestedBatchSite)?requestedBatchSite:'';
 const chooseBatchSite=site=>setBatchSiteByTab(current=>({...current,[batchTab]:site}));
 const siteBatchActions=b=><div className="vlb-batch-actions"><button type="button" disabled={busy||detailLoading} onClick={()=>view(b)}>View report</button>{(actor?.mis||actor?.admin)&&<>{batchTab==='open'?(twoStageList&&b.stage!=='elb_open'?<button type="button" disabled={busy||detailLoading} onClick={()=>view(b,true)}>Open batch</button>:<button type="button" disabled={busy||detailLoading||!(b.canClose??(String(b.amendment_by||b.created_by||'').toLowerCase()===actor?.login))} onClick={()=>close(b)}>{twoStageList?'Close batch':'Save & lock batch'}</button>):<button type="button" disabled={busy||detailLoading} onClick={()=>view(b,true)}>{batchTab==='edit'?(b.closed_at?'Reopen batch':'Edit batch'):'Open batch'}</button>}<button type="button" disabled={busy||detailLoading} onClick={()=>remove(b)}>Delete</button><button type="button" className="danger" disabled={busy||detailLoading} onClick={()=>erase(b)}>Delete permanently</button></>}</div>;
 // Site batches on the shared report table: a filter and sort menu on every heading, Rows, Actions and Smart Print, as on VLB.
 const siteBatchReportColumns=[...siteBatchColumns.filter(([key])=>twoStageList||!batchStageKeys.includes(key)).map(([key,label])=>({key,label,blanksLast:true,
  value:b=>key==='name'?b.name:key==='cards'?b.entry_count:key==='status'?batchListStatus(b,twoStageList):batchStageCells(b)[batchStageKeys.indexOf(key)],
  sortValue:b=>siteBatchValue(b,key,twoStageList)})),{key:'actions',label:'Action',value:()=>'',render:siteBatchActions}];
 const search=batchSearch.trim().toLowerCase();
 const visibleBatches=batches.filter(b=>(batchTab==='edit'||(batchTab==='close'?Boolean(b.closed_at):!b.closed_at))
  &&(!batchSite||canonicalSiteName(b.site)===batchSite)
  &&(!search||[b.name,b.site,displaySiteName(b.site),b.report_date,b.shift,b.closed_at?'locked':'open'].join(' ').toLowerCase().includes(search)));
 if(entryMode)return <section className="logbook-page vlb-create-batch vlb-entry-batch-picker">{onExit&&<StepBackButton onBack={onExit} label={entryKind==="lmv"?"Back to LMV":entryKind==="equipment"?"Back to ELB":"Back to VLB"}/>}{closeNotice&&<p role="status">{closeNotice}</p>}
  {error&&<p className="logbook-message error" role="alert">{error}</p>}<section className="logbook-section vlb-batch-setup"><div className="vlb-batch-fields"><label>Site name<select value={selection.site} disabled={busy||!options} onChange={event=>change('site',event.target.value)}><option value="">Select site</option>{(options?.sites||[]).map(site=><option key={site}>{site}</option>)}</select></label></div>{selection.site&&entryMatching.length>0&&<div className="vlb-batch-notice" role="dialog" aria-label="Select batch"><strong>Batch{entryMatching.length===1?'':'es'} for {selection.site}</strong><div className="vlb-batch-actions">{entryMatching.map(batch=><button key={batch.id} type="button" disabled={busy||detailLoading} onClick={()=>view(batch,true)}>Add cards · {batch.name}{' · '+stageLabel(batch.stage,batch)}</button>)}</div></div>}{selection.site&&!batchStatusReady&&!error&&<p role="status">Loading batches for {selection.site}…</p>}{selection.site&&batchStatusReady&&!entryMatching.length&&<p>{entryKind==='lmv'?'No existing Vehicle Log Book batch is open for LMV entry at this site.':'No batch is available for this site. Create the batch from Create Batch first.'}</p>}</section></section>
 return <section className="logbook-page vlb-create-batch">
  {tripCheck&&<BatchTripDialog {...tripCheck} busy={busy} error={error} onCancel={()=>{setTripCheck(null);setError('')}} onConfirm={input=>close(tripCheck.batch,input)}/>}
  <header className="logbook-page-header"><div><h1>{entryMode?"Select VLB batch":"Create Batch"}</h1><p>Combine all saved VLB Manual and VLB Scan cards for one site, date and shift.</p></div>{onExit&&<StepBackButton onBack={onExit} label={entryKind==="lmv"?"Back to LMV":entryKind==="equipment"?"Back to ELB":"Back to VLB"}/>}</header>
  <section className="logbook-section vlb-batch-setup"><div className="vlb-batch-fields"><label>Site name<SmartSelect value={selection.site} disabled={busy||!options||Boolean(lockedSite)} onChange={e=>change('site',e.target.value)}><option value="">Select site</option>{(options?.sites||[]).map(site=><option key={site}>{site}</option>)}</SmartSelect></label><label>Report date<input type="date" min="2026-11-01" value={selection.date} disabled={busy} onChange={e=>change('date',e.target.value)}/></label><label>Shift<SmartSelect value={selection.shift} disabled={busy||!selection.site} onChange={e=>change('shift',e.target.value)}><option value="">Select shift</option>{shifts.map(s=><option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}</SmartSelect></label><label>Work Contract<SmartSelect value={selection.workOrderId||""} disabled={busy||!contracts.length} onChange={e=>change("workOrderId",e.target.value)}><option value="">{contracts.length?"Select work contract":"No active contracts"}</option>{contracts.map(row=><option key={row.id} value={row.id}>{row.number}</option>)}</SmartSelect></label></div>
   <div className="vlb-batch-actions"><button type="button" disabled={busy||loading||detailLoading||!batchStatusReady||actor?.canCreate===false||!selection.site||!selection.date||!selection.shift||!preview||Boolean(preview?.siteOpenBatch)||Boolean(preview?.previousShift)||Boolean(preview?.hrGate)||Boolean(!twoStageList&&openBatch&&!actor?.admin)||Boolean(preview?.existingBatch)} onClick={create}>Create Batch</button><button type="button" disabled={busy||loading} onClick={()=>{clearView();setRefresh(n=>n+1)}}>Refresh saved entries</button></div>
   {preview?.creationBlocker&&!preview?.existingBatch&&<p role="status">{preview.creationBlocker}</p>}
   {preview?.previousShift&&!preview?.creationBlocker&&!preview?.existingBatch&&<p role="status">{preview.previousShift.message}</p>}
   {!preview?.existingBatch&&<BatchHrGate key={selection.site+'|'+selection.date} gate={preview?.hrGate} selection={selection} read={read} disabled={busy} canAsk={actor?.canCreate!==false} onPassed={()=>setRefresh(n=>n+1)}/>}
   {twoStageList&&!viewed&&preview?.existingBatch&&<p role="status">A batch already exists for this site, date and shift.</p>}
  </section>
  {error&&<p className="logbook-message error" role="alert">{error}</p>}
 {detailLoading&&<p role="status">Loading batch report…</p>}
 {openBatch&&<div className="vlb-batch-notice vlb-open-batch-notice" role="status"><strong>Open batch: {openBatch.restricted?'Site access changed':openBatch.name}</strong><p>{openBatch.stageWait||(twoStageList?(openBatch.stage==='elb_open'?'Save ELBs, then close and lock ELB.':openBatch.stage==='dlb_open'?'Enter DLB cards, then lock DLB to open ELB.':openBatch.stage==='lmv_open'?'Enter LMV cards, then lock LMV to open DLB.':'Enter VLB cards, then lock VLB to open LMV.'):'Continue Manual, Scan or Upload in this batch. Use Save & lock batch when finished.')}</p>{openBatch.restricted?<p>Your site assignment has changed. Contact an administrator to restore access before saving this batch.</p>:<div className="vlb-batch-actions"><button type="button" disabled={busy||detailLoading} onClick={()=>view(openBatch,true)}>Continue open batch</button>{twoStageList?(openBatch.stage==='elb_open'&&<button type="button" disabled={busy||openBatch.canClose===false} onClick={close}>{needsTripDecision(openBatch)?'Close batch':'Close & lock ELB'}</button>):openBatch.canClose!==false&&<button type="button" disabled={busy} onClick={close}>Save &amp; lock batch</button>}</div>}</div>}

  <button type="button" onClick={()=>setShowDeleted(v=>!v)}>{showDeleted?'Hide deleted batches':'Deleted batches'}</button>
  {showDeleted&&<DeletedVlbBatches read={read} refresh={refresh} canManage={actor?.canCreate} onRestore={batch=>setRecovery({batch,operation:'restore'})} onPurge={batch=>setRecovery({batch,operation:'purge'})} onPurgeAll={()=>setRecovery({batch:{id:'all',name:'All deleted batches'},operation:'purge-all'})}/>}
  {recovery&&<VlbBatchDeletion key={recovery.batch.id+recovery.operation} {...recovery} read={read} onDismiss={()=>setRecovery(null)} onChanged={()=>{clearView();setOpenBatch(null);setRefresh(n=>n+1);setShowDeleted(true)}}/>}
  <section className="logbook-section vlb-batch-list"><div className="vlb-batch-heading"><h2>Site batches</h2><div className="vlb-batch-tabs" role="tablist" aria-label="Batch management">{[['open','Open'],['close','Closed'],['edit','Edit']].map(([id,label])=><button key={id} type="button" role="tab" id={'vlb-batch-tab-'+id} aria-selected={batchTab===id} aria-controls="vlb-batch-panel" tabIndex={batchTab===id?0:-1} disabled={busy||detailLoading} onKeyDown={event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const ids=['open','close','edit'],index=ids.indexOf(batchTab),next=event.key==='Home'?0:event.key==='End'?2:(index+(event.key==='ArrowRight'?1:2))%3;setBatchTab(ids[next]);event.currentTarget.parentElement.querySelectorAll('[role=tab]')[next]?.focus();}} onClick={()=>setBatchTab(id)}>{label}</button>)}</div></div><div role="tabpanel" id="vlb-batch-panel" aria-labelledby={'vlb-batch-tab-'+batchTab}><p>{batchTab==='open'?'Open a batch to continue Manual, Scan or Upload.':batchTab==='close'?'View saved VLB details in closed batches. Reopen through Edit when corrections are required.':'Select a batch to edit its cards. Reopen a locked batch to change it.'}</p>
  <div className="vlb-batch-site-tabs" role="tablist" aria-label="Batch sites">
   {siteTabs.map(([site,label],index)=><button key={site} type="button" role="tab" id={'vlb-batch-site-'+index} aria-selected={batchSite===site} aria-controls="vlb-batch-site-panel" tabIndex={batchSite===site?0:-1}
    onKeyDown={event=>{
     if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
     event.preventDefault();
     const count=siteTabs.length,next=event.key==='Home'?0:event.key==='End'?count-1:(index+(event.key==='ArrowRight'?1:count-1))%count;
     chooseBatchSite(siteTabs[next][0]);
     event.currentTarget.parentElement.querySelectorAll('[role=tab]')[next]?.focus();
    }} onClick={()=>chooseBatchSite(site)}>{label}</button>)}
  </div>
  <div role="tabpanel" id="vlb-batch-site-panel" aria-labelledby={'vlb-batch-site-'+siteTabs.findIndex(([site])=>site===batchSite)}>
  <label>Search batches<input type="search" aria-label="Search VLB batches" placeholder="Batch name, site, date or shift" value={batchSearch} onChange={e=>setBatchSearch(e.target.value)}/></label>{ReportSection?<ReportSection title={'Site batches · '+(batchTab==='open'?'Open':batchTab==='close'?'Closed':'Open and closed')+(batchSite?' · '+batchSites.get(batchSite):'')} category="vlb-site-batches" description={visibleBatches.length+' batch'+(visibleBatches.length===1?'':'es')} showSearch={false} recordDateFilter={false} smartPrintAction columns={siteBatchReportColumns} rows={visibleBatches} rowKey={b=>b.id} emptyMessage={!batchStatusReady?'Loading batches…':batchTab==='edit'?'No batches match this site and search.':batchTab==='close'?'No closed batches match this site and search.':'No open batches match this site and search.'}/>:<><div className="logbook-table-wrap"><ActionsTable className="logbook-table" exportTitle={'Site batches · '+(batchTab==='open'?'Open':batchTab==='close'?'Closed':'Open and closed')+(batchSite?' · '+batchSites.get(batchSite):'')} printTitle={'Site batches · '+(batchTab==='open'?'Open':batchTab==='close'?'Closed':'Open and closed')+(batchSite?' · '+batchSites.get(batchSite):'')} preserveColumnOrder recordDateFilter={false}><thead><tr>{siteBatchColumns.filter(([key])=>twoStageList||!batchStageKeys.includes(key)).map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={batchSort} onSort={changeBatchSort} filterIcon={false}/>)}<th/></tr></thead><tbody>{sortRowsBlanksLast(visibleBatches,batchSort,(b,key)=>siteBatchValue(b,key,twoStageList)).map(b=><tr key={b.id}><td>{b.name}</td><td>{b.entry_count}</td>{twoStageList&&batchStageCells(b).map((label,index)=><td key={index}>{label}</td>)}<td>{batchListStatus(b,twoStageList)}</td><td>{siteBatchActions(b)}</td></tr>)}{!visibleBatches.length&&<tr><td colSpan={twoStageList?7:4}>{!batchStatusReady?'Loading batches…':batchTab==='edit'?'No batches match this site and search.':batchTab==='close'?'No closed batches match this site and search.':'No open batches match this site and search.'}</td></tr>}</tbody></ActionsTable></div></>}</div></div></section>
  {actor?.mis&&batchStatusReady&&<section className="logbook-section vlb-batch-list">
   <h2>Open batches across all sites</h2>
   <div className="logbook-table-wrap"><ActionsTable className="logbook-table" exportTitle="Open batches across all sites" printTitle="Open batches across all sites" preserveColumnOrder>
    <thead><tr>{openBatchColumns.map(([key,label])=><SortableHeader key={key} scope="col" label={label} sortKey={key} sort={openSort} onSort={changeOpenSort} filterIcon={false}/>)}</tr></thead>
    <tbody>
     {sortRowsBlanksLast(openBatchStatuses,openSort,openBatchValue).map(({site,date,shift,stage})=><tr key={JSON.stringify([site,date,shift])}>
      <td>{displaySiteName(site)}</td><td>{date}</td><td>{shift}</td><td>{stageLabel(stage)}</td>
     </tr>)}
     {!openBatchStatuses.length&&<tr><td colSpan={4}>No open batches across all sites.</td></tr>}
    </tbody>
   </ActionsTable></div>
  </section>}
  {viewed&&<section className="logbook-section vlb-active-batch-panel">{!entryMode&&<StepBackButton onBack={clearView} label="Back to batch list"/>}<h2>{viewed.name}</h2><div className="vlb-batch-stage-toolbar">{twoStage&&<StageSteps stage={stage} waiting={Boolean(viewed.stageWait)}/>}<button type="button" disabled={busy||detailLoading} onClick={clearView}>Show unbatched entries</button></div>
    {viewed.stageWait&&<p className="logbook-message" role="status">{viewed.stageWait}</p>}
    {lockPaused&&!viewed.closed_at&&viewed.lockPause?.note&&<p className="logbook-message vlb-lock-pause-note" role="status">{viewed.lockPause.note}</p>}
    {twoStage&&<WaitingScans entries={viewed.waitingScans} stage={stage}/>}
    {(lmvOpen||stage==='vlb_open'||lockPaused&&stage!=='closed')&&(onManual||onScan)&&<div className="vlb-batch-actions" role="group" aria-label="Batch entry options">
     <button type="button" aria-pressed={entryFilter==='manual'} disabled={busy||detailLoading} onClick={()=>setEntryFilter(value=>value==='manual'?'':'manual')}>Manual ({entryCounts.manual})</button>
     <button type="button" aria-pressed={entryFilter==='scan'} disabled={busy||detailLoading} onClick={()=>setEntryFilter(value=>value==='scan'?'':'scan')}>Scan ({entryCounts.scan})</button>
     <button type="button" aria-pressed={entryFilter==='upload'} disabled={busy||detailLoading} onClick={()=>setEntryFilter(value=>value==='upload'?'':'upload')}>PDF ({entryCounts.upload})</button>
   </div>}
   {viewed&&twoStage&&<div className="vlb-two-stage">
    {viewed.fleetCoverage&&<BatchFleetCoverage key={viewed.id} coverage={viewed.fleetCoverage} ReportSection={ReportSection} batch={viewed} session={session} onChanged={()=>setRefresh(n=>n+1)}/>}
    {lockPaused&&['vlb_open','lmv_open','dlb_open','elb_open'].includes(stage)&&<div className="vlb-batch-actions" role="group" aria-label="Entry while locking is off">
     {!lmvExcluded&&!lmvOpen&&onLmvManual&&<button type="button" onClick={()=>onLmvManual(viewed)}>Add LMV manually</button>}
     {!lmvExcluded&&!lmvOpen&&onLmvScan&&<button type="button" onClick={()=>onLmvScan(viewed)}>Scan or upload LMV PDF</button>}
     {stage!=='dlb_open'&&onDlbEntry&&Array.isArray(viewed.dlbShifts)&&viewed.dlbShifts.length>0&&<button type="button" onClick={()=>onDlbEntry(viewed)}>Add Drill Log Book entry</button>}
     {stage!=='elb_open'&&<button type="button" className="vlb-approval-primary" disabled={busy||detailLoading||!viewed.canClose} onClick={()=>close(viewed)}>{needsTripDecision(viewed)?'Close batch':'Close batch (locks VLB, LMV and DLB)'}</button>}
    </div>}
    <ShiftCardOrder order={viewed.shiftCardOrder} disabled={busy||detailLoading||Boolean(viewed.closed_at)} onSave={markCardOrder}/>
    {stage==='vlb_open'&&<><div className="vlb-batch-actions"><button type="button" className="vlb-approval-primary" disabled={busy||detailLoading||!viewed.canLockVlb} onClick={()=>lockStage('vlb')}>Lock VLB</button><button type="button" disabled={busy} onClick={()=>setNewEquipment(v=>!v)}>{newEquipment?'Hide new equipment form':'Create new equipment'}</button></div>{(()=>{const shown=(viewed.lockBlockers||[]).filter(text=>text!==viewed.waitingScanMessage);return shown.length>0&&<p className="logbook-message" role="status">Lock VLB is blocked: {shown.join(' ')}</p>})()}</>}
    {lmvOpen&&<div className="vlb-batch-actions">
     {!lmvExcluded&&onLmvManual&&<button type="button" onClick={()=>onLmvManual(viewed)}>Add LMV manually</button>}
     {!lmvExcluded&&onLmvScan&&<button type="button" onClick={()=>onLmvScan(viewed)}>Scan or upload LMV PDF</button>}
     <button type="button" className="vlb-approval-primary" disabled={busy||detailLoading||!viewed.canLockLmv} onClick={()=>lockStage('lmv')}>{lmvExcluded?'Continue to DLB':'Lock LMV'}</button>
     {!lockPaused&&<button type="button" disabled>DLB entry · Lock LMV first</button>}
     {viewed.canUnlockVlb&&<button type="button" disabled={busy} onClick={unlockVlb}>Unlock VLB</button>}
    </div>}
    {stage==='dlb_open'&&<div className="vlb-batch-actions">
     {Array.isArray(viewed.dlbShifts)&&<p className="vlb-stage-note" role="status">{viewed.dlbShifts.length?`Drill shift of this batch: ${viewed.dlbShifts.map(period=>period==='day'?'Day':'Night').join(' and ')} (12 Hrs). Its Drill Log Book goes here.`:DRILL_FIXED_BATCH_GUIDANCE}</p>}
     {onDlbEntry&&(!Array.isArray(viewed.dlbShifts)||viewed.dlbShifts.length>0)&&<button type="button" onClick={()=>onDlbEntry(viewed)}>Add Drill Log Book entry</button>}
     <button type="button" className="vlb-approval-primary" disabled={busy||detailLoading||!viewed.canLockDlb} onClick={()=>lockStage('dlb')}>Lock DLB</button>
     {!lockPaused&&<button type="button" disabled>ELB entry · Lock DLB first</button>}
     {viewed.canUnlockVlb&&<button type="button" disabled={busy} onClick={unlockVlb}>Unlock VLB</button>}
    </div>}
    {(['dlb_open','elb_open','closed'].includes(stage)||lockPaused)&&<DlbSavedCardsReport key={viewed.id+':dlb'} batch={viewed} ReportSection={ReportSection} onView={record=>viewCard(record,'dlb')} rowAction={record=>action(record,'dlb')} rowEditor={(record,colSpan)=>editor(record,'dlb',colSpan)}/>}
    {stage==='elb_open'&&<><div className="vlb-batch-actions">{onEquipmentElb&&!equipmentElbHidden&&<button type="button" className="vlb-approval-primary vlb-open-elb-button" disabled={busy||viewed.canEnterFleet===false} onClick={()=>onEquipmentElb(viewed)}>Process Equipment ELB</button>}<button type="button" aria-expanded={!equipmentElbHidden} aria-controls="vlb-equipment-elb-details" onClick={()=>setEquipmentElbHidden(v=>!v)}>{equipmentElbHidden?'Show Equipment ELB':'Hide Equipment ELB'}</button>{viewed.canUnlockVlb&&<button type="button" disabled={busy} onClick={unlockVlb}>Unlock VLB</button>}<button type="button" disabled={busy||detailLoading||!viewed.canClose} onClick={()=>close(viewed)}>{needsTripDecision(viewed)?'Close batch':'Close & lock ELB'}</button>{canDeleteManualElb&&<button type="button" disabled={busy||detailLoading} aria-expanded={deleteBatchId===viewed.id} onClick={()=>setDeleteBatchId(id=>id===viewed.id?null:viewed.id)}>Delete manual ELBs</button>}</div>
    {canDeleteManualElb&&deleteBatchId===viewed.id&&<LogBookDeletion key={viewed.id} session={session} context={{manualElbScope:{site:viewed.site,date:viewed.report_date,shift:viewed.shift}}}/>}
     {!viewed.stageWait&&viewed.canClose===false&&<p role="status">The batch owner or an MIS administrator can close and lock this ELB.</p>}
     <div id="vlb-equipment-elb-details" hidden={equipmentElbHidden}>
     {viewed.fleetProgress&&<p role="status">ELBs saved: {viewed.fleetProgress.saved} · Required remaining: {viewed.fleetProgress.remaining}{viewed.fleetProgress.optionalUnsaved?' · '+viewed.fleetProgress.optionalUnsaved+' optional with no saved ELB':''}{viewed.fleetProgress.skipped?' · '+viewed.fleetProgress.skipped+' skipped':''}{viewed.fleetProgress.drafts?' · '+viewed.fleetProgress.drafts+' draft'+(viewed.fleetProgress.drafts===1?'':'s'):''}{viewed.fleetProgress.loaders?' · '+viewed.fleetProgress.loaders+' loading machine'+(viewed.fleetProgress.loaders===1?'':'s'):''}</p>}
     <SmartSearchReport key={viewed.id} ReportSection={ReportSection} title={'Equipment ELB · '+viewed.name} category="elb-fleet" description={(viewed.fleet||[]).length+' machines in the fleet list · '+displaySiteName(viewed.site)+' · '+viewed.report_date+' · '+viewed.shift} searchLabel="Smart Search Equipment ELB" placeholder="Door, equipment, operator or job card" columns={fleetReportColumns(viewed)} rows={viewed.fleet||[]} rowKey={row=>row.assetId} emptyMessage="No machines in the fleet list for this site."/>
     </div>
     </>}
    {stage==='closed'&&viewed.canUnlockVlb&&<div className="vlb-batch-actions"><button type="button" disabled={busy} onClick={unlockVlb}>Unlock VLB</button></div>}
    {newEquipment&&stage==='vlb_open'&&<NewEquipmentRequest key={viewed.id} session={session} batch={viewed} onDismiss={()=>setNewEquipment(false)} onCreated={()=>setRefresh(n=>n+1)}/>}
    {viewed.elbRecords?.length>0&&<section aria-label="Saved ELB cards">
     <ElbSavedCardsReport key={viewed.id} batch={viewed} ReportSection={ReportSection} onView={record=>viewCard(record,'equipment')} rowAction={record=>action(record,'equipment')} renderField={(record,field,value)=>fieldCell(record,'equipment',field,value)} rowEditor={(record,colSpan)=>editor(record,'equipment',colSpan)}/>
    </section>}
    {!lmvList&&viewed.lmvRecords?.length>0&&<section aria-label="Saved LMV cards">
     <h3>Saved LMV cards</h3>
     <VlbBatchReport key={viewed.id+':lmv'} batch={{...viewed,records:viewed.lmvRecords}} bookLabel="LMV" ReportSection={ReportSection} onView={record=>viewCard(record,'lmv')} rowAction={record=>action(record,'lmv')} renderField={(record,field,value)=>fieldCell(record,'lmv',field,value)} rowEditor={(record,colSpan)=>editor(record,'lmv',colSpan)}/>
    </section>}
    <VlbBatchHolds session={session} batch={viewed} onChanged={()=>setRefresh(n=>n+1)}/>
   </div>}
   {loading||detailLoading?<p role="status">Loading entries…</p>:viewed?<VlbBatchReport key={viewed.id} batch={lmvList?{...viewed,records:viewed.lmvRecords||[]}:viewed} bookLabel={lmvList?'LMV':'VLB'} ReportSection={ReportSection} onView={record=>viewCard(record,lmvList?'lmv':'vehicle')} rowAction={record=>action(record,lmvList?'lmv':'vehicle')} renderField={(record,field,value)=>fieldCell(record,lmvList?'lmv':'vehicle',field,value)} rowEditor={(record,colSpan)=>editor(record,lmvList?'lmv':'vehicle',colSpan)} entryType={entryFilter}/>:<><p>{records.length} cards · {manual} Manual + {records.length-manual} Scan · All included automatically. Each scan entry holds up to 40 cards; this final batch includes all matching saved entries and can exceed 40 cards.</p><SmartSearchReport ReportSection={ReportSection} title="Unbatched entries" category="vlb-unbatched-preview" description={[displaySiteName(selection.site),selection.date,selection.shift].filter(Boolean).join(' · ')||'Choose site, date and shift'} searchLabel="Smart Search unbatched entries" placeholder="Book number, trip card, vehicle or driver" columns={previewReportColumns} rows={records} rowKey={r=>r.id} emptyMessage={selection.site&&selection.date&&selection.shift?'No saved, unbatched entries match this selection.':'Select site, date and shift to load saved entries.'}/></>}
  </section>}

  {viewed&&selectedCard&&(selectedCard.kind==='dlb'?<DlbCardDetails key={viewed.id+":"+selectedCard.viewKey} record={(viewed.dlbRecords||[]).find(row=>String(row.id)===String(selectedCard.id))} onClose={()=>{setSelectedCard(null);document.querySelector(".vlb-active-batch-panel")?.scrollIntoView({block:"start"})}}/>:<VlbBatchCardDetails key={viewed.id+":"+selectedCard.viewKey} kind={selectedCard.kind} onClose={()=>{setSelectedCard(null);document.querySelector(".vlb-active-batch-panel")?.scrollIntoView({block:"start"})}} session={session} batch={viewed} record={selectedCard} ReportSection={ReportSection}/>)}
  <VlbBatchGovernance batch={viewed} actor={actor} onManual={twoStage&&stage!=='vlb_open'&&!lockPaused?undefined:onManual} onScan={twoStage&&stage!=='vlb_open'&&!lockPaused?undefined:onScan} onRequestReopen={()=>setShowApproval(true)}/>
  {showApproval&&viewed?.closed_at&&<VlbReopenDialog key={viewed.id+':'+viewed.closure_revision} session={session} batch={viewed} onChanged={changed} onDismiss={()=>setShowApproval(false)}/>}
 </section>;
}
export function availableShifts(options,selection){
 const found=new Map();
 for(const shift of options.shifts||[]){
  if(canonicalSiteName(shift.site)!==canonicalSiteName(selection.site)||shift.sourceMissing||String(shift.status).toLowerCase()==='inactive'||(shift.effectiveFrom&&shift.effectiveFrom>selection.date)||(shift.effectiveTo&&shift.effectiveTo<selection.date))continue;
  const code=bookShiftCode(shift.shiftCode)||bookShiftCode(shift.name);if(code&&!found.has(code))found.set(code,{code,name:shift.name});
 }
 return [...found.values()];
}
function batchStageCells(batch){
 const current=['vlb_open','lmv_open','dlb_open','elb_open','closed'].indexOf(batch.stage);
 return ['VLB','LMV','DLB','ELB'].map((name,index)=>index<current?'Locked':index>current?'Waiting':batch.stageWait||name+' open');
}
export function stageLabel(stage,batch){
 if(batch?.stageWait)return `${String(stage||'').replace('_open','').toUpperCase()} waiting`;
 if(stage==='lmv_open')return 'LMV open';
 if(stage==='dlb_open')return 'DLB open';
 if(stage==='elb_open')return 'ELB open';
 if(stage==='closed'||batch?.closed_at)return 'ELB locked · Batch closed';
 if(stage==='vlb_open')return 'VLB open';
 return batch?.amendment_by?'Reopened':'Open';
}
export function StageSteps({stage,waiting}){
 return <ol className="vlb-stage-steps" aria-label="Batch stage">{[['vlb_open','1 VLB open'],['lmv_open','2 LMV open'],['dlb_open','3 DLB open'],['elb_open','4 ELB open'],['closed','5 ELB locked · Batch closed']].map(([key,label])=><li key={key} aria-current={stage===key?'step':undefined} className={stage===key?'current':undefined}>{waiting&&stage===key?label.replace('open','waiting'):label}</li>)}</ol>;
}
const shown=value=>value===0||String(value??'').trim()?String(value):'—';

const meterNumber=value=>{const text=String(value??'').trim();const number=Number(text);return text&&Number.isFinite(number)?number:'';};
// Site batches: Batch ID, Cards, the three stage columns (two-stage lists only) and Status sort; the action column does not.
const siteBatchColumns=[['name','Batch ID'],['cards','Cards'],['vlb','VLB'],['lmv','LMV'],['dlb','DLB'],['elb','ELB'],['status','Status']];
const batchStageKeys=['vlb','lmv','dlb','elb'];
function batchListStatus(batch,twoStageList){return twoStageList?stageLabel(batch.stage,batch):batch.closed_at?'SAVED · LOCKED':batch.amendment_by?'REOPENED':'OPEN'}
export function siteBatchValue(batch={},key,twoStageList){
 if(key==='name')return batch.name||'';
 if(key==='cards')return meterNumber(batch.entry_count);
 if(batchStageKeys.includes(key))return batchStageCells(batch)[batchStageKeys.indexOf(key)]||'';
 if(key==='status')return batchListStatus(batch,twoStageList);
 return '';
}
const openBatchColumns=[['site','Site'],['date','Date'],['shift','Shift'],['stage','Stage']];
export function openBatchValue(row={},key){
 if(key==='site')return displaySiteName(row.site)||'';
 if(key==='stage')return stageLabel(row.stage);
 return row[key]??'';
}
// Equipment ELB fleet: every column sorts; trips, HMR and hours by value, with "—" kept at the bottom.
// The Sr. No. column is a CSS counter, so it numbers the rows 1..n in the order shown.
const fleetColumns=[['door','Door'],['equipmentName','Equipment'],['trips','Trips'],['status','Status'],['operator','Operator'],['caliberId','Caliber ID'],['openingHmr','Opening HMR'],['closingHmr','Closing HMR'],['workingHmr','Working HMR'],['breakdownHours','BD hours'],['idleHours','Idle hours'],['availabilityHours','Availability hours'],['jobCardNo','Job card'],['remark','Remarks'],['bookDate','Date'],['location','Site'],['shift','Shift'],['bookNo','ELB entry']];
const fleetNumberKeys=['openingHmr','closingHmr','workingHmr','breakdownHours','idleHours','availabilityHours'];
export function fleetSortValue(row={},key,batch={}){
 if(key==='door')return row.door||'';
 if(key==='equipmentName')return row.equipmentName||'';
 if(key==='trips')return meterNumber(row.trips);
 const entry=fleetFrontEntry(row,batch);
 return fleetNumberKeys.includes(key)?meterNumber(entry[key]):entry[key]??'';
}
// Shared report table columns: sorted by fleetSortValue, "—" kept at the bottom both ways, and BD hours never sorts the
// list on its own when it opens (the fleet keeps the server's order until a heading is used).
const fleetReportColumns=batch=>fleetColumns.map(([key,label])=>({key,label,blanksLast:true,duration:false,
 value:row=>key==='door'?row.door:key==='equipmentName'?row.equipmentName||'—':key==='trips'?row.trips:fleetFrontEntry(row,batch)[key],
 sortValue:row=>fleetSortValue(row,key,batch)}));
const previewColumns=[['bookNo','Book number'],['tripCard','Trip card'],['vehicle','Vehicle'],['driver','Driver'],['source','Source']];
const previewReportColumns=previewColumns.map(([key,label])=>({key,label,blanksLast:true,value:record=>previewValue(record,key)}));
export function previewValue(record={},key){
 const data=record.data||{};
 if(key==='bookNo')return record.book_no||'';
 if(key==='tripCard')return data.aFormNo||'';
 if(key==='vehicle')return data.door||'';
 if(key==='driver')return data.employeeName||'';
 if(key==='source')return vlbRecordSource(record);
 return '';
}
export function fleetFrontEntry(row={},batch={}){
 const data=row.logbook||{},opening=Number(data.openingHmr),closing=Number(data.closingHmr);
 const calculated=Number.isFinite(opening)&&Number.isFinite(closing)?Math.round((closing-opening)*1000)/1000:null;
 return {status:row.saved_at&&row.shift_status?(batch.statuses?.[row.shift_status]?.label||row.shift_status):row.tripExempt?'Trip-exempt':row.skipped?'Skipped':'Not saved',operator:shown(row.shiftSummary?.operator||data.employeeName),caliberId:shown(data.caliberId),openingHmr:shown(row.shiftSummary?.openingHmr??data.openingHmr),closingHmr:shown(row.shiftSummary?.closingHmr??data.closingHmr),workingHmr:shown(row.shiftSummary?.hours??data.totalWorkingHmr??calculated),breakdownHours:shown(data.breakdownHours),idleHours:shown(data.idleHours),availabilityHours:shown(data.availabilityHours),jobCardNo:shown(data.jobCardNo),remark:shown(data.remark||data.statusReason),bookDate:shown(data.bookDate||batch.report_date),location:shown(data.location||displaySiteName(batch.site)),shift:shown(data.shiftName||batch.shift),bookNo:row.saved_at?shown(row.shiftSummary?.bookNo||row.book_no):'—'};
}
export function openVlbEntryBatches(batches,site,kind='vehicle'){
 if(!site)return [];
 return batches.filter(batch=>{
  if(batch.archived_at||batch.deleted_at||batch.stageWait||canonicalSiteName(batch.site)!==canonicalSiteName(site))return false;
  // While locking is paused (shared/batch-lock-pause.mjs) every open batch takes VLB, LMV and ELB cards.
  if(batch.twoStage===true&&batch.lockPaused&&!batch.closed_at)return true;
  if(kind==='vehicle')return !batch.closed_at&&(batch.twoStage!==true||batch.stage==='vlb_open');
  if(kind==='lmv')return !lmvExcludedFromBatch(batch)&&!batch.closed_at&&(batch.twoStage!==true||batch.stage==='lmv_open');
  return batch.twoStage!==true||batch.stage==='elb_open'||(batch.closed_at&&!batch.lmv_locked_at);
 });
}

export function preferredVlbEntryBatch(batches,remembered){
 const open=batches.filter(batch=>!batch.closed_at);
 if(open.length===1)return open[0];
 return open.find(batch=>batch.id===remembered)||null;
}

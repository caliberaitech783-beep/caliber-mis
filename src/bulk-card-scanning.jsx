import {scanReadWithRetry} from './scan-read-retry.mjs';
import {scanTripsOptional} from '../shared/scan-trip-requirement.mjs';
import {assetForSiteOnDate} from '../shared/equipment-transfer-history.mjs';
import {validVlbCardCounts} from '../shared/vlb-card-counts.mjs';
import {isScanIssueFocus,scanIssueFieldVisible,focusedScanMessages} from './scan-issue-focus.mjs';
import ScanCardAbortDialog from './scan-card-abort-dialog.jsx';
import {isAbortableScanCard,isDeletableScanCard,scanDeletionSelection,scanDeletionApproval} from './scan-card-deletion-selection.mjs';
import {activeResponseRecoveryIssues} from '../shared/scan-response-recovery.mjs';
import './log-book-readability.css';
import ApplicationErrorBoundary from './lazy-feature.jsx';
import {chooseScanEntry,rememberScanEntry,recallScanEntry,describeScanEntry,entryCancelled,scanEntryHeading} from './scan-entry-recovery.mjs';
import {uploadWithRetry} from './scan-upload-retry.mjs';
import {compactLogBookLabel,tripSerialNumber} from '../shared/log-book-labels.mjs';
import ScanUploadTimer from './scan-upload-timer.jsx';
import {SCAN_UPLOAD_CONCURRENCY,SCAN_UPLOAD_MAX_HEIGHT,SCAN_UPLOAD_MAX_WIDTH,encodeScanCanvas,prepareScanImages} from './scan-upload-image.mjs';
import {scanPdfWasmUrl,requireDecodedPdfPage,pageLooksBlank,blankPageRun,repeatedOriginal} from '../shared/scan-pdf-render.mjs';
import {validateTripEquipment} from '../shared/trip-equipment-validation.mjs';
import {vlbEntryContext,sameVlbEntryContext,withLmvEntrySite} from './vlb-entry-context.mjs';
import {MAX_SCAN_ENTRY_CARDS} from '../public/scan-entry-limit.mjs';
import ScanEquipmentReviewDialog from './scan-equipment-review-dialog.jsx';
import {fleetReviewKey,nextFleetReviewPrompt} from './scan-fleet-review-prompt.mjs';
import {scanFleetSignature} from '../shared/scan-fleet-assignment.mjs';
import {createPdfUploadSession,transferScanGroups,summarizeUploadExtraction} from './scan-upload-pipeline.mjs';
import ScanBatchMismatchDialog from './scan-batch-mismatch-dialog.jsx';
import {scanCardSaveContextBlocked,scanContextReady,scanContextSelectionChanged} from '../shared/scan-batch-context.mjs';
import {scanReviewHelp,scanReviewFieldSection} from './scan-review-layout.mjs';
import {cardMachineHint,aliasMachineHint,correctMatchingTripEquipment,tripEquipmentSelectionValue,normalizeScanEquipmentRows,resolvedMachineName,siteEquipmentOptions} from '../shared/scan-machine-rules.mjs';
import {aliasForSelection,aliasNumberNote,attachEquipmentAliases} from '../shared/equipment-alias-rules.mjs';
import ScanAliasMismatchDialog from './scan-alias-mismatch-dialog.jsx';
import {mismatchPairCount} from './scan-alias-mismatch.mjs';
import {trimScanPreview} from './scan-preview-crop.mjs';
import {createScanPreviewLoader,SCAN_PREVIEW_PREFETCH} from './scan-preview-cache.mjs';
import {transferPeriodLabel} from '../shared/log-book-transfers.mjs';
import ScanCorrectionStatus from './scan-correction-status.jsx';
import ScanExtractionStatus,{formatExtractionTime,ScanExtractionLine} from './scan-extraction-status.jsx';
import {SCAN_UPLOAD_ACCEPT,scanUploadType} from './scan-upload-file.mjs';
import {canonicalLinkedScanDoor,linkedScanEquipment,separatorDoorFields} from '../shared/scan-fleet-door.mjs';
import {idleShiftHours} from '../shared/breakdown-hours-source.mjs';
import BreakdownHoursField from './breakdown-hours-field.jsx';
import {pulseHoursRetryDelayMs,pulseHoursReviewMessage,pulseHoursSiteMismatch} from './pulse-hours-retry.mjs';
import {handoverTimeNote} from './scan-handover-review.mjs';
import ScanBatchReport from './scan-batch-report.jsx';
import {applySavedScanCard} from '../shared/scan-batch-report.mjs';
import {employeeAtLocation} from '../shared/log-book-access.mjs';
import {tripCardLocation,tripCardLocationChoices} from '../shared/scan-site-match.mjs';
import {canAutoSaveScanCard,blockingScanWarnings,awaitsSaveConfirmation} from '../shared/scan-auto-save.mjs';
import {tripEstimateNote} from '../shared/scan-trip-estimates.mjs';
import MeterFaultApproval from './meter-fault-approval.jsx';
import ScanMeterGap from './meter-gap-scan.jsx';
import ScanRequestCorrection from './scan-request-correction.jsx';
import {requestCorrectionOffered} from '../shared/request-correction.mjs';
import {completeScanTripDetails} from '../shared/scan-trip-completion.mjs';
import {CARD_GROUPS,ISSUE_CARD_GROUPS,matchesCardGroup,cardReviewGroup,reviewGroupSummary,withAutoSaveFailures} from '../shared/scan-card-groups.mjs';
import {readerOutageMessage,scanErrorReasons} from '../shared/scan-reader-outage-text.mjs';
import {scanDraftSelection} from '../shared/scan-draft-selection.mjs';
import {announceScanCardReview} from './scan-card-sidebar.mjs';
import {manualScanIssues,retainManualFields} from './scan-manual-fields.mjs';
import {withScannedDoor} from './scan-door-field.mjs';
import {manualScanTimeInput,scanTripTimeInputs} from './scan-time-input.mjs';
import {readScannerResponse} from './local-scanner-response.mjs';
import {autoSaveWithBusyRetry,isBusyAutoSaveError,busyAutoSaveStoppedMessage} from '../shared/scan-auto-save-retry.mjs';
import {nextScanReviewCard,scanReviewNeighbours} from './scan-next-card.mjs';
import {remainingScanCards,scanReviewPosition} from './scan-review-queue.mjs';
import {chooseScanCard,scanStatusLabels,scanCardStatus,scanProgressChanged,scanProgressChangedIds,mergeScanCardRefresh,mergeScanProgressStages} from './scan-reader-status.mjs';
import ScanDuplicateList,{scanUploadNotice} from './scan-duplicate-list.jsx';
import TableSmartPrint from './table-smart-print.jsx';
import SmartSelect from './smart-select.jsx';
import {advanceLogBookField} from './log-book-enter-navigation.mjs';
import {blankTrip,nextTripEntry,TRIP_CARD_ROWS,tripCardForRow} from '../shared/trip-entry.mjs';
import {saveDraftRecovery,loadDraftRecovery,mergeScanCorrections,saveScanCorrections} from '../shared/scan-draft-cache.mjs';
import {previewBookNumber,scanBookPreviewSequence} from '../shared/book-number-preview.mjs';
import {ignoreScanLoadingWithoutEquipment,shiftMeterIssues,kmrMeterReplaced,hmrMeterReplaced,manualTripShiftPatch,CARD_SHIFTS,cardShiftLabel,machineLabel,machineSummary,combineMachineSummary,machineTripTotal,machineDiscrepancies,activeWorkOrders,matchingWorkOrders,selectedMasterShift,systemBookDate,latestWorkOrder,interTripGap,tripRunGap,tripClockForShift,tripEquipmentRequired} from '../shared/trip-card-rules.mjs';
import EmployeeIdLookup from './employee-id-lookup.jsx';
import {scanFieldIssues,scanFieldState,caliberHoldMessage} from './scan-field-review.mjs';
import ScanCaliberCheckDialog from './scan-caliber-check-dialog.jsx';
import {caliberPromptDue} from './scan-caliber-prompt.mjs';
import {scanCorrectionSuggestions} from '../shared/scan-correction-suggestions.mjs';
import LocalScannerPanel from './local-scanner-panel.jsx';
import {startVisiblePoll} from './visible-poll.mjs';
import {scanRefreshRequestOptions,scanProgressRetryDelay,isTransientScanRefreshError,scanEntryOpenError,shouldRetryEntryOpen,scanEntryOpenRetryNotice,scanProgressPollError,scanScreenErrorText,SCAN_PROGRESS_ACTIVE_MS,SCAN_PARTIAL_REFRESH_MAX,SCAN_FULL_REFRESH_MAX_MS,VLB_CARD_COUNT_POLL_MS,scanProgressActive,shouldReadScanProgress} from '../shared/scan-progress-poll.mjs';
import {beginEntryOpen,endEntryOpen,openingOrOpenEntry} from './scan-entry-open.mjs';
import WorkOrderJobSelect from './work-order-job-select.jsx';
import React,{useState,useEffect,useRef,useMemo} from 'react';
import {useStepBackTarget} from './step-back-registry.mjs';
import LogBookForm from './log-book-form.jsx';
import {isMisAdministrator} from '../shared/mis-admin-access.mjs';
import {ScanLine,Check,Save,Plus,Trash2,RefreshCw,ZoomIn,ZoomOut} from 'lucide-react';
import {canonicalSiteName} from '../shared/site-location.mjs';
import './bulk-card-scanning.css';
const fields=[['employeeId','Driver / operator','employee'],['bookDate','Book date','date'],['location','Location','site'],['doorText','Door number','door'],['assetId','Linked equipment','asset'],['shiftId','Shift','shift'],['shiftHours','Shift hours','hours'],['workOrderId','Work Order','workOrder'],['cardShift','Marked shift on Trip Card','cardShift'],['openingKmr','Opening KMR','number'],['closingKmr','Closing KMR','number'],['replacementKmr','Actual distance (km) after KMR replacement','number'],['openingHmr','Opening HMR','number'],['closingHmr','Closing HMR','number'],['replacementHmr','Actual working hours after HMR meter replacement','number']];
const labels={queued:'Waiting for OCR',reading:'Reading handwriting',review:'Needs checking',approved:'Approved',rejected:'Rejected',posted:'Saved to log book',error:'OCR failed'};
const uploadedPdfName=filename=>String(filename||'').match(/^(.+?\.pdf)\s*·\s*page\s+\d+/i)?.[1]||'';
const advanceScanEntryField=event=>advanceLogBookField(event);
const aborted=()=>new DOMException('Upload aborted.','AbortError');
const openUploadPdf=async(file,signal)=>{if(signal?.aborted)throw aborted();const pdfjs=await import('pdfjs-dist'),worker=await import('pdfjs-dist/build/pdf.worker.min.mjs?url');pdfjs.GlobalWorkerOptions.workerSrc=worker.default;const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,standardFontDataUrl:'/scan-pdf-fonts/',wasmUrl:scanPdfWasmUrl()});try{const doc=await task.promise;if(signal?.aborted)throw aborted();if(doc.numPages>120)throw Error('A PDF can contain at most 120 pages per batch.');return {task,doc};}catch(error){await task.destroy();throw error;}};
async function* pages(file,signal,pdfSession){if(signal?.aborted)throw aborted();const type=scanUploadType(file);if(type==='application/pdf'){const {task,doc}=await pdfSession.take(file,signal),blankRun=blankPageRun();try{for(let i=1;i<=doc.numPages;i++){if(signal?.aborted)throw aborted();try{const page=await doc.getPage(i),unit=page.getViewport({scale:1}),scale=Math.min(2.5,SCAN_UPLOAD_MAX_WIDTH/unit.width,SCAN_UPLOAD_MAX_HEIGHT/unit.height),viewport=page.getViewport({scale}),canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);let blob;try{await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;if(signal?.aborted)throw aborted();requireDecodedPdfPage(page);blankRun(pageLooksBlank(canvas));blob=await encodeScanCanvas(canvas);}finally{page.cleanup();canvas.width=canvas.height=0}yield {blob,name:file.name+' · page '+i,rendered:true};}catch(error){if(error.name==='AbortError')throw error;throw Error('Could not render '+file.name+' · page '+i+': '+error.message,{cause:error});}}}finally{await task.destroy()}}else{yield {blob:file.type===type?file:new Blob([file],{type}),name:file.name}}}
const uploadPageCount=async(file,signal,pdfSession)=>{if(signal?.aborted)throw aborted();return scanUploadType(file)==='application/pdf'?pdfSession.count(file,signal):1;};
export default function BulkCardScanning({kind,session,ReportSection,vlbBatch,logBookKind=kind,fleetReconciliation=null}){
 const lmv=logBookKind==='lmv';
 const [savedCardEdit,setSavedCardEdit]=useState(null);
 const savedScanRecord=card=>card?.logbook_id&&card.saved_data&&Number.isInteger(card.saved_revision)&&!card.logbook_deleted_at
  ? {id:card.logbook_id,book_no:card.book_no,book_type:lmv?'lmv':kind,data:card.saved_data,revision:card.saved_revision}
  : null;
 const optionsUrl=lmv?'/api/log-books/options?scan=1&logBookKind=lmv':'/api/log-books/options?scan=1';
 const title=lmv?'LMV Trip Cards':kind==='vehicle'?'Trip Cards':'Job Cards',token=session.token;
 const [groupFilter,setGroupFilter]=useState(()=>new URLSearchParams(window.location.search).get('scanGroup')||'all'),[storage,setStorage]=useState(null),[archiveResult,setArchiveResult]=useState(null),[groupMenu,setGroupMenu]=useState(null);
 const bdFetchUnavailable=useRef(false);const autoSaveAttempts=useRef(new Set()),autoSavingRef=useRef(null);const [autoSaving,setAutoSaving]=useState(null);const [autoSaveError,setAutoSaveError]=useState(null);const autoSavePaused=useRef(false),[autoSaveWait,setAutoSaveWait]=useState(null);
 // Refused automatic saves, keyed by card id and revision. They are folded into the card
 // list as check errors so the tiles, chip, list and report agree; the cached view keeps the
 // same array identity between renders so effects keyed on `cards` do not re-run needlessly.
 const autoSaveFailures=useRef(new Map()),[failureTick,setFailureTick]=useState(0),cardsView=useRef({source:null,tick:-1,cards:[]});
 const isReview=params=>params.get('scanView')==='review'&&(kind==='vehicle'||params.get('scanGroup')==='auto-saved');
 const [reviewPage,setReviewPage]=useState(()=>isReview(new URLSearchParams(window.location.search)));
 useEffect(()=>{const sync=()=>{const params=new URLSearchParams(window.location.search);setSavedCardEdit(null);setReviewPage(isReview(params));setGroupFilter(params.get('scanGroup')||'all');setFleetOpenId(params.get('scanEquipment')||'');};window.addEventListener('popstate',sync);return()=>window.removeEventListener('popstate',sync);},[kind]);
 const navigateReview=(open,group='all')=>{const url=new URL(window.location.href);url.searchParams.delete('scanEquipment');url.searchParams.delete('scanReviewReturn');if(open){url.searchParams.set('scanView','review');url.searchParams.set('scanGroup',group);}else{url.searchParams.delete('scanView');url.searchParams.delete('scanGroup');url.searchParams.delete('card');}window.history.pushState(null,'',url.pathname+url.search+url.hash);setReviewPage(open);setGroupFilter(group);setFilter('all');setError('');};
 const showDetails=kind!=='vehicle'||reviewPage;
 const [reviewCompact,setReviewCompact]=useState(()=>{try{return localStorage.getItem('caliberVlbReviewCompact')!=='false';}catch{return true;}});
 const reviewPanel=useRef(null);
 useEffect(()=>{
  const panel=reviewPanel.current;
  if(!reviewPage||!reviewCompact||!panel||savedCardEdit)return;
  const viewport=window.visualViewport;
  const touch=window.matchMedia('(hover: none) and (pointer: coarse)');
  const fitReview=()=>{
   const left=viewport?.offsetLeft||0;
   const top=viewport?.offsetTop||0;
   const width=viewport?.width||window.innerWidth;
   const height=viewport?.height||window.innerHeight;
   panel.style.setProperty('--scan-review-left',left+'px');
   panel.style.setProperty('--scan-review-top',top+'px');
   panel.style.setProperty('--scan-review-right',Math.max(0,window.innerWidth-left-width)+'px');
   panel.style.setProperty('--scan-review-bottom',Math.max(0,window.innerHeight-top-height)+'px');
   panel.classList.toggle('scan-review-stacked',width<900||touch.matches);
  };
  fitReview();
  window.addEventListener('resize',fitReview);
  viewport?.addEventListener('resize',fitReview);
  viewport?.addEventListener('scroll',fitReview);
  touch.addEventListener('change',fitReview);
  return ()=>{
   window.removeEventListener('resize',fitReview);
   viewport?.removeEventListener('resize',fitReview);
   viewport?.removeEventListener('scroll',fitReview);
   touch.removeEventListener('change',fitReview);
  };
 },[reviewPage,reviewCompact,Boolean(savedCardEdit)]);
 const [expandedScan,setExpandedScan]=useState(false);
 const toggleReviewCompact=()=>setReviewCompact(value=>{try{localStorage.setItem('caliberVlbReviewCompact',String(!value));}catch{}return !value;});
 const [savedCardId,setSavedCardId]=useState('');
 const [showAll,setShowAll]=useState(true);const manualVisibility=useRef(null);
 const [refreshNotice,setRefreshNotice]=useState('');const [connectionError,setConnectionError]=useState('');const [reader,setReader]=useState(null);const labels=scanStatusLabels(reader?.provider);
 const [workflowTab,setWorkflowTab]=useState(()=>{const params=new URLSearchParams(window.location.search),entry=params.get('scanEntry');return kind==='vehicle'&&['scan','upload'].includes(entry)?entry:params.has('batch')?'review':''});
 const [dirty,setDirty]=useState(false);const [autosaveStatus,setAutosaveStatus]=useState(''),[saveTick,setSaveTick]=useState(0);const dirtyRef=useRef(false),draftRef=useRef({}),editRevision=useRef(null),editBaseline=useRef({}),savedCorrection=useRef(null),savingRef=useRef(false),recoverySaved=useRef(false);dirtyRef.current=dirty;
 const [bdLookupAttempt,retryBdLookup]=useState(0);
 const [previewHours,setPulseHours]=useState(null),[bdPreviewError,setPulseHoursError]=useState('');
 const [batches,setBatches]=useState([]),[batch,setBatch]=useState(null),[loadedCards,setCards]=useState([]),[duplicates,setDuplicates]=useState([]),[selected,setSelected]=useState(''),[draft,setDraft]=useState({}),[rawOptions,setOptions]=useState(null),[filter,setFilter]=useState(()=>Object.hasOwn(labels,new URLSearchParams(window.location.search).get('filter'))?new URLSearchParams(window.location.search).get('filter'):'all'),[checked,setChecked]=useState(false),[noTrips,setNoTrips]=useState(false),[busy,setBusy]=useState(false),[uploading,setUploading]=useState(false),[uploadSent,setUploadedCount]=useState(0),[progress,setProgress]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[pagesPerCard,setPagesPerCard]=useState(1),[results,setResults]=useState([]),[rotation,setRotation]=useState(0),[zoom,setZoom]=useState(1);
 const options=useMemo(()=>rawOptions?{...rawOptions,assets:(rawOptions.assets||[]).map(asset=>assetForSiteOnDate(asset,draft.location,draft.bookDate))}:null,[rawOptions,draft.location,draft.bookDate]);
 const [batchCardSummary,setBatchCardSummary]=useState(null);
 const visibleScanEntries=batches.filter(entry=>Number(entry.cards)>0).map((entry,index)=>{
  if(entry.id!==batch?.id||!loadedCards.length)return entry;
  const trips=loadedCards.reduce((sum,row)=>sum+machineTripTotal((row.saved_data||row.draft||{}).trips||[]),0);
  const heading=scanEntryHeading({...entry,name:batch.name,cards:loadedCards.length},index,trips);
  return {...entry,name:batch.name?heading.text:entry.name,tripCount:trips};
 });
 const batchCardCounts=visibleScanEntries.map((entry,index)=>({label:entry.batchNumber||'B'+(index+1),count:entry.id===batch?.id?loadedCards.length:Number(entry.cards)||0})).sort((a,b)=>Number(a.label.slice(1))-Number(b.label.slice(1))),batchCardTotal=batchCardCounts.reduce((sum,entry)=>sum+entry.count,0),batchTripTotal=visibleScanEntries.reduce((sum,entry)=>sum+(Number(entry.tripCount)||0),0);
 if(cardsView.current.source!==loadedCards||cardsView.current.tick!==failureTick)cardsView.current={source:loadedCards,tick:failureTick,cards:withAutoSaveFailures(loadedCards,autoSaveFailures.current)};
 const cards=cardsView.current.cards;const input=useRef(),selectedRevision=useRef(null),activeRef=useRef(null),uploadingRef=useRef(false),uploadController=useRef(null),uploadStarted=useRef(0),uploadAttempt=useRef(null);
 const [fleetListOpen,setFleetListOpen]=useState(false);
 // Equipment mismatch box (written machines vs Pulse): opens by itself once extraction finishes, before card 1; reopens from the review bar.
 const [aliasCheckedBatches,setAliasCheckedBatches]=useState(()=>new Set());
 const [aliasData,setAliasData]=useState(null),[aliasOpen,setAliasOpen]=useState(false),[aliasSkipped,setAliasSkipped]=useState(()=>new Set()),[aliasSkippedCategories,setAliasSkippedCategories]=useState(()=>new Set()),[aliasSettings,setAliasSettings]=useState(null),[aliasBusy,setAliasBusy]=useState(false),[aliasError,setAliasError]=useState('');const aliasAutoOpened=useRef(new Set());
 const refreshAliasMismatches=async id=>{if(!id)return null;try{const data=await api('/api/scan-batches/'+id+'/mismatches');setAliasData(data);return data;}catch(e){setAliasError(e.message);return null;}};
 const pairAlias=async(category,pair,asset)=>{setAliasBusy(true);setAliasError('');try{const result=await api('/api/scan-batches/'+batch.id+'/apply-pair',{method:'POST',body:JSON.stringify({kind:category.kind,writtenKey:pair.key,writtenText:pair.written,equipmentId:asset.id})});await load(batch.id);if(result.numberDiffers){setNotice(aliasNumberNote(pair.written,asset,category.kind)||'Applied to this batch only; not saved as a permanent mapping.');await refreshAliasMismatches(batch.id);}if(result.alias?.status==='active'){setOptions(current=>current?{...current,assets:attachEquipmentAliases(current.assets||[],[{equipment_id:result.alias.equipmentId,written_text:result.alias.writtenText,status:'active'}])}:current);setNotice('Saved alias: written '+pair.written+' now maps to '+asset.door+' on every card and batch.');await refreshAliasMismatches(batch.id);}return result;}catch(e){setAliasError(e.message);return null;}finally{setAliasBusy(false);}};
 const aliasApproved=async()=>{setAliasError('');try{setOptions(await readOptions());if(batch?.id){await load(batch.id);await refreshAliasMismatches(batch.id);}}catch(e){setAliasError(e.message);}};
 const aliasPending=mismatchPairCount(aliasData,aliasSkipped,aliasSkippedCategories);
 const [mismatchListOpen,setMismatchListOpen]=useState(false);
 useEffect(()=>setMismatchListOpen(false),[batch?.id]);
 const [fleetDismissed,setFleetDismissed]=useState(()=>new Set()),[fleetBusy,setFleetBusy]=useState(false),[fleetOpenId,setFleetOpenId]=useState(()=>new URLSearchParams(window.location.search).get('scanEquipment')||'');
 const fleetCards=cards.filter(card=>['review','approved','error'].includes(card.status)&&card.raw_fields?.fleetReview?.issues?.length>0);
 const fleetErrorCards=cards.filter(card=>['review','approved','error'].includes(card.status)&&card.raw_fields?.fleetReview?.error&&!card.raw_fields.fleetReview.issues?.length);
 const fleetDialogCard=fleetCards.find(card=>card.id===fleetOpenId);
 // A dropdown choice for a written machine that no Pulse door matches (L21 → DEMO21-00179) is saved once as an alias on that asset and applied to every later card and batch.
 const learnEquipmentAlias=async(row,assets)=>{const asset=assets.find(item=>String(item.id)===String(row.equipmentId));if(/^DC[ ._/-]*\d+$/i.test(row.originalEquipmentName||'')&&/^DEMO[ ._/-]*\d+/i.test(asset?resolvedMachineName(asset):''))return;const writtenLabel=row.originalEquipmentName||row.equipmentNotation?.original||'',numberNote=aliasNumberNote(writtenLabel,asset,'equipment');if(numberNote){setNotice(numberNote);return;}const alias=aliasForSelection(writtenLabel,asset,'equipment');if(!alias)return;try{const result=await api('/api/equipment-aliases',{method:'POST',body:JSON.stringify({...alias,site:draft.location,book:kind==='vehicle'?'vlb':'elb',batchId:batch?.id||''})});if(!result.alias)return;if(result.otpRequired){setNotice('Pair applied to this card. Approve the alias '+result.alias.writtenText+' by OTP in Equipment mapping to make it permanent.');if(batch?.id){await refreshAliasMismatches(batch.id);setAliasOpen(true);}return;}setOptions(current=>current?{...current,assets:attachEquipmentAliases(current.assets||[],[{equipment_id:result.alias.equipmentId,written_text:result.alias.writtenText,status:'active'}])}:current);if(result.created){setNotice('Saved alias: written '+result.alias.writtenText+' now maps to '+(asset?resolvedMachineName(asset):'the selected equipment')+' on every card and batch.');if(batch?.id)void load(batch.id).catch(()=>{});}}catch(error){setError(error.message)}};
 const [abortTargets,setAbortTargets]=useState(null);
 const [entryDeletion,setEntryDeletion]=useState(false);
 const [deletionTarget,setDeletionTarget]=useState(null),[deletionTargets,setDeletionTargets]=useState(null),[permanentPdfDeletion,setPermanentPdfDeletion]=useState(false),[pdfDeleteOpen,setPdfDeleteOpen]=useState(false);
 const abortReviewCards=targets=>{if((busy&&!uploading)||dirty||savingRef.current||abortTargets||!targets.length||targets.some(card=>!isAbortableScanCard(card)||card.batch_id!==batch?.id))return;setAbortTargets(targets.map(card=>({...card,draft:{...card.draft}})));setBusy(true);setError('')};
 const closeAbort=()=>{setAbortTargets(null);setBusy(uploadingRef.current)};
 const confirmSelectedAbort=async payload=>{const batchId=abortTargets[0].batch_id;const result=await api('/api/scan-batches/'+batchId+'/abort-selected',{method:'POST',body:JSON.stringify(payload)});setAbortTargets(null);try{await load(batchId);await list();setNotice(result.cancelled+' selected card(s) aborted. Uploaded scans retained; other cards continue processing.')}catch(error){setError('Cards aborted, but the card list could not refresh: '+error.message)}finally{setBusy(uploadingRef.current)}};
 const deleteReviewCards=(targets,{permanentPdf=false,entry=false}={})=>{if(busy||dirty||savingRef.current||!targets.length||targets.some(card=>card.id===autoSavingRef.current?.id||card.batch_id!==batch?.id||(permanentPdf?(Boolean(card.raw_fields?.manualDeletion)||['queued','reading'].includes(card.status)):!isDeletableScanCard(card))))return;setEntryDeletion(entry);setPermanentPdfDeletion(permanentPdf);setDeletionTargets(targets.map(card=>({...card,draft:{...card.draft}})));setBusy(true);setError('')};
 const pdfGroups=[...cards.reduce((groups,card)=>{const name=uploadedPdfName(card.filename);if(name){const group=groups.get(name)||{name,cards:[]};group.cards.push(card);groups.set(name,group)}return groups},new Map()).values()].filter(group=>group.cards.length&&group.cards.every(card=>card.batch_id===batch?.id&&!card.raw_fields?.manualDeletion&&!['queued','reading'].includes(card.status)));
 const deleteReviewCard=target=>{
  if(busy||savingRef.current||!isDeletableScanCard(target))return;
  setDeletionTarget({...target,draft:{...target.draft}});setBusy(true);setError('');
 };
 const closeDeletion=()=>{setDeletionTarget(null);setDeletionTargets(null);setPermanentPdfDeletion(false);setEntryDeletion(false);setBusy(false)};
 const confirmGroupDeletion=async payload=>{
  const batchId=deletionTargets[0].batch_id;
  const result=await api('/api/scan-batches/'+batchId+'/card-deletions/confirm',{method:'POST',body:JSON.stringify({...payload,cards:scanDeletionSelection(deletionTargets),permanent:permanentPdfDeletion,entry:entryDeletion})});
  setDeletionTargets(null);setEntryDeletion(false);setPermanentPdfDeletion(false);
  // Said at once: the lists are read again behind it.
  setNotice(entryDeletion?'Scan entry deleted · '+result.count+' cards.':result.count+' selected cards deleted.');
  try{
   selectedRevision.current=null;
   if(entryDeletion){
    activeRef.current='';setBatch(null);setCards([]);setDuplicates([]);setSelected('');setGroupFilter('all');setResults([]);setArchiveResult(null);
    const url=new URL(window.location.href);for(const key of ['batch','card','filter'])url.searchParams.delete(key);window.history.replaceState(null,'',url.pathname+url.search);
   }else await load(batchId);
   await list();setNotice(entryDeletion?'Scan entry deleted · '+result.count+' cards.':result.count+' selected cards deleted.');
  }catch(error){setError('Deletion completed, but the card list could not refresh: '+error.message)}finally{setBusy(false)}
 };
 const confirmCardDeletion=async payload=>{
   const target=deletionTarget;
   await api('/api/scan-cards/'+target.id+'/delete',{method:'POST',body:JSON.stringify(payload)});
   setDeletionTarget(null);
   try{
   const next=nextScanReviewCard(cards,target.id);
   dirtyRef.current=false;setDirty(false);selectedRevision.current=null;setFleetOpenId('');
   const remaining=await load(target.batch_id);const nextId=remaining?.find(c=>c.id===next?.id)?.id||remainingScanCards(remaining||[])[0]?.id||'';
   setSelected(nextId);const url=new URL(window.location.href);if(nextId)url.searchParams.set('card',nextId);else url.searchParams.delete('card');window.history.replaceState(null,'',url.pathname+url.search+url.hash);
   await list();setNotice('Card '+target.ordinal+' deleted.');
   }catch(e){setError('Card deleted, but the card list could not refresh: '+e.message)}finally{setBusy(false)}
 };
 const resolveFleet=async(card,action)=>{
  if(fleetBusy)return;
  if(action==='delete'){await deleteReviewCard(card);return;}
  setFleetBusy(true);setError('');setNotice('');
  try{
   const result=await api('/api/scan-cards/'+card.id+'/fleet-review',{method:'POST',signal:AbortSignal.timeout(60000),body:JSON.stringify({action,revision:card.revision})});
   for(const key of autoSaveAttempts.current)if(key.startsWith(card.id+':'))autoSaveAttempts.current.delete(key);
   if(action==='recheck'&&!result.ready){
    // The recheck already persisted the result. Keep the hold visible without waiting for a full batch read.
    setCards(rows=>rows.map(row=>row.id===card.id&&row.revision===card.revision
     ?{...row,raw_fields:{...row.raw_fields,fleetReview:result.review}}:row));
    setNotice(result.review.issues.map(issue=>issue.door+' · Pulse location: '+issue.pulseSite).join('; ')+'. Card remains on hold.');
    return;
   }
   setFleetOpenId('');
   setFleetDismissed(keys=>new Set([...keys,fleetReviewKey(card)]));
   setNotice(result.rejected?'Card '+card.ordinal+' rejected.':action==='transfer-pending'
    ?'Card held: complete the existing transfer in Pulse, then recheck.'
    :'Pulse confirms the equipment site. This card can continue.');
   const refresh=async()=>{
    if(action==='recheck')setOptions(await readOptions());
    await load(card.batch_id);
   };
   if(action==='recheck')void refresh().catch(()=>setConnectionError('The equipment review was recorded. The card list could not refresh yet.'));
   else await refresh();
  }catch(error){
   setError(error.name==='TimeoutError'?'Pulse assignment could not be confirmed in time. Try Recheck Pulse assignment again.':error.message);
  }finally{setFleetBusy(false)}
 };
 const closeFleetDialog=card=>{setFleetOpenId('');setFleetDismissed(keys=>new Set([...keys,fleetReviewKey(card)]));};
 const reviewFleetCard=card=>{setFleetDismissed(keys=>new Set([...keys,fleetReviewKey(card)]));setFleetOpenId('');setSelected(card.id);if(kind==='vehicle'){const origin=new URL(window.location.href);origin.searchParams.delete('scanEquipment');window.history.replaceState(null,'',origin.pathname+origin.search+origin.hash);navigateReview(true,'all');const url=new URL(window.location.href);url.searchParams.delete('scanEquipment');url.searchParams.set('scanReviewReturn',card.id);window.history.replaceState(null,'',url.pathname+url.search+url.hash);}};
 const backFromReview=()=>{navigateReview(false);const url=new URL(window.location.href);url.searchParams.delete('scanReviewReturn');url.searchParams.delete('scanEquipment');setFleetOpenId('');window.history.replaceState(null,'',url.pathname+url.search+url.hash);};
 useStepBackTarget(reviewPage&&!busy?(savedCardEdit?()=>setSavedCardEdit(null):backFromReview):null);
 const [expectedContext,setExpectedContext]=useState(()=>vlbBatch?vlbEntryContext(vlbBatch):{bookDate:'',location:'',cardShift:''}),[scannerBusy,setScannerBusy]=useState(false),[contextGate,setContextGate]=useState(null);const addonUploadRef=useRef(false);
 useEffect(()=>{
  if(reviewPage){if(selected&&!fleetDismissed.has(selected))setFleetDismissed(keys=>new Set([...keys,selected]));return;}
  if(fleetOpenId||busy||dirty||uploading||scannerBusy)return;
  const next=nextFleetReviewPrompt(cards,fleetDismissed);
  if(next){setFleetDismissed(keys=>new Set([...keys,fleetReviewKey(next)]));setFleetOpenId(next.id);}
 },[cards,fleetDismissed,fleetOpenId,busy,dirty,uploading,scannerBusy,reviewPage,selected]);
 const awaitingContext=Boolean(contextGate?.blocked&&!contextGate.context.cancelled);
 const canSelectSite=Boolean(options?.canSelectSite&&!vlbBatch);
 const savedLmvSite=lmv&&!canSelectSite&&!options?.accountLocation?options?.sites?.find(site=>canonicalSiteName(site)===canonicalSiteName(batch?.expected_context?.location)):'';
 const accountSite=vlbBatch?.site||savedLmvSite||(lmv&&options?.lmvEntrySite)||options?.accountLocation||'';
 useEffect(()=>{if(accountSite)setExpectedContext(current=>canSelectSite&&current.location||current.location===accountSite?current:{...current,location:accountSite})},[accountSite,canSelectSite]);
 useEffect(()=>{if(vlbBatch){setExpectedContext(vlbEntryContext(vlbBatch));return;}if(batch?.expected_context)setExpectedContext({...batch.expected_context,location:canSelectSite?batch.expected_context.location:accountSite||batch.expected_context.location});else if(batch?.id&&kind==='vehicle')setExpectedContext({bookDate:'',location:accountSite,cardShift:''})},[batch?.id]);
 const scanContext=lmv?{...expectedContext,logBookKind:'lmv'}:expectedContext;
 const contextReady=()=>scanContextReady(expectedContext)&&(canSelectSite?(options?.sites||[]).some(site=>canonicalSiteName(site)===canonicalSiteName(expectedContext.location)):Boolean(accountSite)&&canonicalSiteName(expectedContext.location)===canonicalSiteName(accountSite))&&(!vlbBatch||sameVlbEntryContext(vlbBatch,expectedContext));
 const [contextSaving,setContextSaving]=useState(false);
 const contextMissing=Boolean(kind==='vehicle'&&batch?.id&&!batch.expected_context);
 const contextChanged=scanContextSelectionChanged(batch,expectedContext);
 const contextBlocked=Boolean(scanCardSaveContextBlocked(contextGate,kind)||contextMissing||contextChanged||contextSaving);
 useEffect(()=>{
  if(!contextMissing||!scanContextReady(expectedContext)||busy||dirty||uploading||scannerBusy)return;
  const controller=new AbortController();
  const timer=setTimeout(()=>{setContextSaving(true);void api('/api/scan-batches/'+batch.id+'/context',{method:'POST',signal:controller.signal,body:JSON.stringify({expectedContext})}).then(()=>load(batch.id)).catch(error=>{if(!controller.signal.aborted)setError(error.message)}).finally(()=>setContextSaving(false));},600);
  return()=>{clearTimeout(timer);controller.abort()};
 },[batch?.id,contextMissing,expectedContext.bookDate,expectedContext.location,expectedContext.cardShift,busy,dirty,uploading,scannerBusy]);
 const mismatchPromptedCards=useRef(new Set());
 useEffect(()=>{
  if(!batch?.id||!contextGate?.mismatches.length||contextGate.context.cancelled)return;
  const key=card=>batch.id+':'+card.id;
  if(reviewPage){if(selected)mismatchPromptedCards.current.add(key({id:selected}));return;}
  if(uploading||scannerBusy||busy||dirty)return;
  const unseen=contextGate.mismatches.filter(card=>!mismatchPromptedCards.current.has(key(card)));
  if(unseen.length){for(const card of unseen)mismatchPromptedCards.current.add(key(card));setMismatchListOpen(true)}
 },[batch?.id,contextGate,uploading,scannerBusy,busy,dirty,reviewPage,selected]);
 const resolveContext=async action=>{setBusy(true);setError('');try{const result=await api('/api/scan-batches/'+batch.id+'/validate-context',{method:'POST',body:JSON.stringify({action,cards:contextGate.mismatches.map(c=>({id:c.id,revision:c.revision}))})});await load(batch.id);setNotice(result.cancelled?'Batch cancelled. No further cards will be saved.':result.removed?result.remaining===0?'Wrong cards removed. No matching cards remain; upload the correct cards.':result.removed+' wrong card(s) removed. Processing matching cards only.':'Date, site and shift matched. Processing matching cards.');}catch(e){setError(e.message)}finally{setBusy(false)}};
 const contextProceedAttempt=useRef('');
 useEffect(()=>{
  if(!batch||contextMissing||contextChanged||contextSaving||!contextGate?.blocked||contextGate.context.confirmed||contextGate.context.cancelled||(contextGate.waiting&&(kind!=='vehicle'||lmv))||contextGate.mismatches.length||uploading||scannerBusy||busy||dirty||!cards.length)return;
  const key=batch.id+':'+cards.map(card=>card.id+':'+card.revision).join(',');if(contextProceedAttempt.current===key)return;contextProceedAttempt.current=key;void resolveContext('proceed');
 },[batch?.id,contextGate,contextMissing,contextChanged,contextSaving,uploading,scannerBusy,busy,dirty,cards,kind,lmv]);
 const [uploadTotal,setUploadTotal]=useState(0);
 const [uploadStopped,setUploadStopped]=useState(false);
 const [uploadExtraction,setUploadExtraction]=useState({extracted:0,failed:0,skipped:0});
 const [pulseHoursLoading,setPulseHoursLoading]=useState(false),[pulseHoursRetrying,setPulseHoursRetrying]=useState(false);
 useEffect(()=>{if(dirty)setSavedCardId('');},[dirty]);
 useEffect(()=>setSavedCardId(''),[selected]);
 draftRef.current=draft;const selectedCardRef=useRef(selected);selectedCardRef.current=selected;
 const draftKey=id=>'caliberScanDraft:'+String(session.login||session.name||'user')+':'+kind+':'+id;
 const readOptions=async()=>{
  const masters=await api(optionsUrl);
  return lmv?withLmvEntrySite(masters,session,api):masters;
 };
 const api=(path,config={},singleRetryLayer=false)=>scanReadWithRetry(async()=>{const r=await fetch(path,{...config,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json',...config.headers}});return readScannerResponse(r,{mis:true});},{...(singleRetryLayer?{delays:[]}:{}),method:config.method||'GET',signal:config.signal,onRetry:()=>setRefreshNotice('Retrying the request automatically.')});
 // The headline is the same active saved-record count used by Create Batch.
 // Scan entry/image counts remain a separate operational breakdown.
 useEffect(()=>{
  setBatchCardSummary(null);
  if(kind!=='vehicle'||lmv||!vlbBatch?.id)return;
  const controller=new AbortController();let pending=false;
  const refresh=async()=>{if(pending)return;pending=true;try{
   const data=await api('/api/vlb-batches/'+vlbBatch.id+'/card-counts',{signal:controller.signal,cache:'no-store'});
   if(!controller.signal.aborted)setBatchCardSummary(validVlbCardCounts(data,vlbBatch.id));
  }catch{if(!controller.signal.aborted)setBatchCardSummary(null)}finally{pending=false}};
  // Saved totals change only when a card is saved, so 15 s is enough; a hidden tab stops asking.
  const stopCounts=startVisiblePoll(refresh,VLB_CARD_COUNT_POLL_MS);
  return()=>{controller.abort();stopCounts()};
 },[kind,token,vlbBatch?.id]);
 // The entry list carries each entry's trip total, so the screen no longer asks for every entry's
 // progress separately. The read below is only for an older server during a release swap.
 const [historyFrom,setHistoryFrom]=useState('');
 const [historyTo,setHistoryTo]=useState('');
 const [historyDownloading,setHistoryDownloading]=useState(false);
 const [historyError,setHistoryError]=useState('');
 const exportScanHistory=async event=>{
  event.preventDefault();
  setHistoryDownloading(true);
  setHistoryError('');
  const bookKind=lmv?'lmv':kind==='vehicle'?'vlb':'elb';
  const params=new URLSearchParams({from:historyFrom,to:historyTo,bookKind});
  try{
   const response=await fetch('/api/scan-history.csv?'+params,{headers:{Authorization:'Bearer '+token}});
   if(!response.ok)await readScannerResponse(response,{mis:true});
   const url=URL.createObjectURL(await response.blob());
   const link=document.createElement('a');
   link.href=url;
   link.download='scan-history-'+bookKind+'-'+historyFrom+'-to-'+historyTo+'.csv';
   link.click();
   setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(error){setHistoryError(error.message)}
  finally{setHistoryDownloading(false)}
 };
 const list=async()=>{const params=new URLSearchParams();
  if(lmv)params.set('logBookKind','lmv');
  if(vlbBatch?.report_date)params.set('bookDate',vlbBatch.report_date);
  const entries=[];
  let offset=0;
  do{
   params.set('offset',String(offset));
   const page=await api('/api/scan-batches?'+params);
   if(Array.isArray(page.batches))entries.push(...page.batches);
   offset=page.nextOffset;
  }while(vlbBatch&&Number.isSafeInteger(offset)&&offset>0);
  const matching=entries.filter(b=>b.kind===kind&&(!vlbBatch||sameVlbEntryContext(vlbBatch,b.expected_context))),rows=await Promise.all(matching.map(async(b,index)=>{let trips=Number.isFinite(b.trip_total)?b.trip_total:0;if(!Number.isFinite(b.trip_total))try{const detail=await api('/api/scan-batches/'+b.id+'?progress=1');trips=(detail.cards||[]).reduce((sum,card)=>sum+(Number.isFinite(card.trip_total)?card.trip_total:machineTripTotal((card.saved_data||card.draft||{}).trips||[])),0)}catch{}const heading=scanEntryHeading(b,index,trips);return {...b,batchNumber:heading.batchNumber,tripCount:trips,name:heading.text}}));setBatches(rows);return rows};
 const trackUploadExtraction=uploadTotal>0&&(uploading||uploadExtraction.extracted+uploadExtraction.failed+uploadExtraction.skipped<uploadSent);
 useEffect(()=>{
  const attempt=uploadAttempt.current;
  if(!trackUploadExtraction||!attempt)return;
  let active=true,inFlight=false;
  const controller=new AbortController();
  const refresh=async()=>{
   if(inFlight||!attempt.receipts.length)return;
   inFlight=true;
   const receipts=attempt.receipts.slice();
   try{
    const entries=await Promise.all([...new Set(receipts.map(row=>row.entryId))].map(async id=>{
     const data=await api('/api/scan-batches/'+id+'?progress=1',{signal:controller.signal});
     return data.cards||[];
    }));
    if(!active||uploadAttempt.current!==attempt)return;
    setUploadExtraction(summarizeUploadExtraction(receipts,entries.flat()));
   }catch{/* Keep the last confirmed counts and retry on the next poll. */}
   finally{inFlight=false;}
  };
  // Display only: a hidden tab stops asking and catches up when shown again.
  const stopExtraction=startVisiblePoll(refresh,SCAN_PROGRESS_ACTIVE_MS);
  return()=>{active=false;stopExtraction();controller.abort();};
 },[trackUploadExtraction,uploading,token]);
 // partialSince: when the first partial read since the last whole-entry read happened (0 = none).
 const openRef=useRef(null),[openingEntry,setOpeningEntry]=useState('');
 const loadedEntry=useRef('');const batchLoads=useRef(new Map()),autoReviewEntry=useRef(''),partialSince=useRef(0);
 // A background poll (fresh=false) reads the slim progress list. When a card, its status
 // or its fleet check differs from the cards on screen, only the changed cards are read
 // in full (?cards=) and merged; the other cards keep their last checks. The whole entry
 // is read when the screen is empty, when too many cards changed at once, once after the
 // work settles, and at least every SCAN_FULL_REFRESH_MAX_MS while partial reads continue.
 // Occasionally re-read pending checks even if progress is unchanged: the full card
 // read can requeue a check that never ran, while the slim poll cannot.
 const load=async(id,fresh=true,retryPending=false,cancel=null,afterSave=false)=>{const prior=batchLoads.current.get(id);if(prior){if(!fresh&&!afterSave)return prior;await prior.catch(()=>{});if(activeRef.current!==id)return;}fresh=fresh||loadedEntry.current!==id;const request=(async()=>{let d=await api('/api/scan-batches/'+id+(fresh?'?open=1':afterSave?'?progress=1&afterSave=1':'?progress=1'),scanRefreshRequestOptions(fresh,cancel),afterSave);if(activeRef.current!==id)return;if((d.batch.expected_context?.logBookKind==='lmv')!==lmv)throw Error('This scan entry belongs to a different log book.');if(vlbBatch&&d.batch.expected_context&&!sameVlbEntryContext(vlbBatch,d.batch.expected_context))throw Error('This scan entry belongs to another site, date or shift. Select a matching scan entry.');if(!fresh){const shown=cardsView.current.source,pendingIds=retryPending?shown.filter(row=>row.validationPending||row.raw_fields?.fleetReview?.error).map(row=>row.id):[],changed=scanProgressChanged(d.cards,shown)||pendingIds.length>0,partialAge=partialSince.current?Date.now()-partialSince.current:0;if(!changed&&!(partialSince.current&&!scanProgressActive(d.cards,{uploading:uploadingRef.current}))){setConnectionError('');setRefreshNotice('');setBatch(d.batch);setReader(current=>JSON.stringify(current?.outage||null)===JSON.stringify(d.reader?.outage||null)?current:d.reader||null);setCards(current=>mergeScanProgressStages(current,d.cards||[]));return cardsView.current.source;}const ids=changed&&shown?.length&&partialAge<SCAN_FULL_REFRESH_MAX_MS?[...new Set([...scanProgressChangedIds(d.cards,shown),...pendingIds])]:[];if(ids.length&&ids.length<=SCAN_PARTIAL_REFRESH_MAX){const part=await api('/api/scan-batches/'+id+'?cards='+ids.join(','),scanRefreshRequestOptions(true),afterSave);if(activeRef.current!==id)return;const merged=part.partial?mergeScanCardRefresh(cardsView.current.source,d.cards,part.cards,ids):null;if(merged){partialSince.current||=Date.now();setConnectionError('');setRefreshNotice('');setBatch(d.batch);setContextGate(part.contextGate||null);setReader(part.reader||null);if(Array.isArray(part.duplicates))setDuplicates(part.duplicates);setCards(current=>mergeScanCardRefresh(current,d.cards,part.cards,ids)||merged);setSelected(current=>chooseScanCard(merged,current,new URLSearchParams(window.location.search).get('card'),{dirty:dirtyRef.current}));return merged;}}d=await api('/api/scan-batches/'+id,scanRefreshRequestOptions(true),afterSave);if(activeRef.current!==id)return;}partialSince.current=0;if(loadedEntry.current!==id)setError('');loadedEntry.current=id;setConnectionError('');setRefreshNotice('');setBatch(d.batch);if(vlbBatch)rememberScanEntry(localStorage,logBookKind,vlbBatch.id,d.batch.id);setContextGate(d.contextGate||null);setStorage(d.storage||null);setReader(d.reader||null);if(Array.isArray(d.duplicates))setDuplicates(d.duplicates);if(!Array.isArray(d.cards))d.cards=[];setCards(current=>d.cards.map(c=>{const previous=current.find(v=>v.id===c.id);if(previous&&(previous.revision>c.revision||(previous.revision===c.revision&&previous.status==='posted'&&c.status!=='posted')))return previous;return c;}));setSelected(current=>chooseScanCard(d.cards,current,new URLSearchParams(window.location.search).get('card'),{dirty:dirtyRef.current}));return d.cards;})();batchLoads.current.set(id,request);try{return await request;}finally{if(batchLoads.current.get(id)===request)batchLoads.current.delete(id);}};
 // The progress poll skips its turn while a correction save is in flight, so the save is not queued behind it.
 // An open that times out while the server is busy is tried again by itself before any red line is shown.
 useEffect(()=>{
  if(!openingEntry)return;
  const count=Number(batches.find(entry=>entry.id===openingEntry)?.cards);
  const loading=count>0?'Loading '+count+' card'+(count===1?'':'s')+'…':'Loading scan cards…';
  const slow='This entry is taking longer than usual to open…';
  const timers=[[3000,'Opening scan entry…',loading],[10000,loading,slow],[30000,slow,'Still waiting for the scan entry. It will retry automatically if the request times out.']]
   .map(([ms,from,to])=>setTimeout(()=>setNotice(current=>current===from?to:current),ms));
  return ()=>timers.forEach(timer=>clearTimeout(timer));
 },[openingEntry]);
 const openEntry=async(id,signal)=>{for(let attempt=1;;attempt++)try{return await load(id,true,false,signal)}catch(e){if(signal?.aborted||activeRef.current!==id||!shouldRetryEntryOpen(e,attempt))throw e;setNotice(scanEntryOpenRetryNotice(attempt))}};
 useEffect(()=>{const initial=new URLSearchParams(window.location.search).get('batch');if(initial&&/^[a-f0-9-]{36}$/i.test(initial)){activeRef.current=initial;const open=beginEntryOpen(openRef,initial);setOpeningEntry(initial);setNotice('Opening scan entry…');void openEntry(initial,open.controller.signal).then(()=>setNotice(''),e=>{setNotice('');throw e}).catch(e=>{if(!open.controller.signal.aborted)setConnectionError(scanEntryOpenError(e))}).finally(()=>{if(endEntryOpen(openRef,open))setOpeningEntry('')})}
 // Without an entry in the address (refresh, crash recovery, server update) the
 // entry this browser last worked in for the VLB batch, or the newest entry with
 // unsaved cards, reopens on its own. Cards are never lost by reloading.
 void list().then(rows=>{if(initial||!vlbBatch||activeRef.current)return;const entry=chooseScanEntry(rows,{remembered:recallScanEntry(localStorage,logBookKind,vlbBatch.id)});if(entry)void selectBatch(entry.id);}).catch(e=>setError(e.message));void readOptions().then(setOptions).catch(e=>setError(e.message));const progressWorking=()=>scanProgressActive(cardsView.current.cards,{uploading:uploadingRef.current});let lastProgressRead=0,lastFleetRetry=0,progressFailures=0;const stopProgress=startVisiblePoll(()=>{if(!activeRef.current||savingRef.current||autoSavingRef.current||!shouldReadScanProgress({active:progressWorking(),lastReadAt:lastProgressRead,now:Date.now()}))return;lastProgressRead=Date.now();const retryPending=lastProgressRead-lastFleetRetry>=15000&&cardsView.current.source.some(row=>row.validationPending||row.raw_fields?.fleetReview?.error);if(retryPending&&!batchLoads.current.has(activeRef.current))lastFleetRetry=lastProgressRead;const pollId=activeRef.current;return load(pollId,false,retryPending).then(()=>{progressFailures=0},e=>{if(activeRef.current!==pollId)return;progressFailures++;const message=scanProgressPollError(e,progressFailures);if(isTransientScanRefreshError(e)){if(message!==null)setRefreshNotice(message);}else setConnectionError(message);});},()=>scanProgressRetryDelay(progressFailures),{keepPolling:progressWorking});return()=>{stopProgress();activeRef.current=null}},[kind,token]);
 const card=cards.find(c=>c.id===selected);
 const autoSavedReview=reviewPage&&groupFilter==='auto-saved';
 const [tripPage,setTripPage]=useState(null);
 const tripRows=draft.trips||[];
 const hasTripContinuation=tripRows.length>TRIP_CARD_ROWS;
 const activeTripPage=hasTripContinuation&&tripPage?.cardId===card?.id?tripPage?.page??0:0;
 const chooseTripPage=page=>setTripPage({cardId:card?.id,page});
 const groupSummary=reviewGroupSummary(cards,kind,options,contextGate?.context);
 // The Error tile alone does not say why; the reasons are listed below the tiles.
 const errorReasons=scanErrorReasons(cards);
 const matchedUploadCount=uploadAttempt.current?.receipts.filter(receipt=>receipt.matched).length||0;

 // All values stay visible by default (owner's rule, 15 Nov 2026); only the user's own click on "Show only fields needing input" narrows the view.
 const editableDraft=source=>{
  const original={...source.draft,scanMachineSummary:combineMachineSummary(normalizeScanEquipmentRows(source.draft,options?.assets||[]).scanMachineSummary)};
  const fallback=original.bookDateSource==='system-fallback';
  const normalized={...withScannedDoor(original,source.raw_fields,kind),
   bookDate:fallback?'':original.bookDate||'',
   bookDateSource:fallback?'scan-unreadable':original.bookDateSource||(original.bookDate?'scan':'scan-unreadable'),
   trips:scanTripTimeInputs(original.trips)};
  return kind==='vehicle'?ignoreScanLoadingWithoutEquipment(normalized):normalized;
 };
 useEffect(()=>{
  const selection=scanDraftSelection(card,selectedRevision.current,dirtyRef.current||savingRef.current);
  if(!card){selectedRevision.current=null;editRevision.current=null;editBaseline.current={};setDraft({});setChecked(false);setDirty(false);return;}
  if(!selection.restore)return;
  const saved=autoSavedReview&&savedScanRecord(card);
  const baseline=editableDraft(saved?{...card,draft:{...card.draft,...saved.data}}:card);
  let cached=null;
  if(['review','error','approved'].includes(card.status)){
   try{cached=loadDraftRecovery(localStorage,draftKey(card.id),card.revision,baseline);}catch{}
  }
  const restored=cached&&JSON.stringify(cached)!==JSON.stringify(baseline);
  setDraft(restored?{...cached,trips:scanTripTimeInputs(cached.trips),scanMachineSummary:combineMachineSummary(normalizeScanEquipmentRows(cached,options?.assets||[]).scanMachineSummary)}:baseline);
  setDirty(Boolean(restored));setChecked(false);setNoTrips(false);
  editRevision.current=card.revision;editBaseline.current=baseline;selectedRevision.current=selection.key;
  setAutosaveStatus(restored?'Restored local corrections. Saving to MIS…':'');
 },[card?.id,card?.revision,autoSavedReview,autoSavedReview?card?.saved_revision:null]);
 const persistCorrections=async(source,submitted,timeout=15000,posting=false)=>{
  const id=source.id,signal=AbortSignal.timeout(timeout);
  let result;
  try{
   result=await saveScanCorrections({
    revision:editRevision.current,baseline:editBaseline.current,draft:submitted,
    write:(revision,draft)=>api('/api/scan-cards/'+id,{method:'PUT',signal,body:JSON.stringify({draft,revision,action:'save',...(posting?{posting:true}:{})})}),
    // A refused save carries the card as MIS holds it now. Reading it from the entry instead
    // would wait behind whole entry reads, which can take longer than this save may run.
    refresh:async conflict=>{
     const latest=conflict?.latest?.id===id?{...source,...conflict.latest}:(await api('/api/scan-batches/'+source.batch_id+'?cards='+id,{signal})).cards?.find(row=>row.id===id);
     if(latest)return {...latest,draft:editableDraft(latest)};
    }
   });
  }catch(error){
   if(signal.aborted)throw Error('The draft save took too long.');
   throw error;
  }
  if(selectedCardRef.current!==id)return {...result,switched:true};
  const {saved}=result;
  const persisted=saved.draft?editableDraft({...source,draft:saved.draft}):result.draft;
  const latestInput=draftRef.current;
  const more=JSON.stringify(latestInput)!==JSON.stringify(submitted);
  const next=more?mergeScanCorrections(submitted,latestInput,persisted):persisted;
  editRevision.current=saved.revision;editBaseline.current=persisted;
  savedCorrection.current={id,revision:saved.revision,draft:JSON.stringify(persisted)};
  selectedRevision.current=id+':'+saved.revision;
  draftRef.current=next;dirtyRef.current=more;
  setDraft(next);setDirty(more);
  setCards(rows=>rows.map(row=>row.id===id&&row.revision<=saved.revision
   ?{...row,revision:saved.revision,draft:persisted,status:saved.status||'review',checks:saved.checks??row.checks,...(saved.correctionPending?{raw_fields:{...row.raw_fields,correctionPending:saved.correctionPending}}:{})}:row));
  try{
   if(more)recoverySaved.current=saveDraftRecovery(localStorage,draftKey(id),saved.revision,next,persisted);
   else localStorage.removeItem(draftKey(id));
  }catch{}
  if(more)setSaveTick(tick=>tick+1);
  return {...result,more};
 };
 useEffect(()=>{
  if(!card||!dirty)return;
  try{recoverySaved.current=saveDraftRecovery(localStorage,draftKey(card.id),editRevision.current,draft,editBaseline.current);}catch{recoverySaved.current=false;}
 },[draft,dirty,card?.id]);
 useEffect(()=>{
  if(!card||!dirty||busy||autoSaving?.id===card.id||!['review','error','approved'].includes(card.status))return;
  const timer=setTimeout(()=>{
   if(savingRef.current||autoSavingRef.current?.id===card.id)return;
   setAutosaveStatus('Saving scan corrections…');
   const saving=persistCorrections(card,draftRef.current).then(result=>{
    const {more,rebased,switched}=result;
    if(!switched)setAutosaveStatus(more?'Saving latest corrections…':rebased
     ?'Card updated. Your corrections were saved to the latest version.':'All scan corrections saved to MIS.');
    return result;
   }).catch(error=>{
    if(selectedCardRef.current===card.id)setAutosaveStatus('Draft save unconfirmed: '+error.message+
     (recoverySaved.current?' Your corrections are retained in this browser.':' Keep this page open; local recovery storage is unavailable.')+
     ' Use '+(reviewPage?'Save & next card':'Save corrections')+' to retry.');
    return null;
   }).finally(()=>{if(savingRef.current===saving)savingRef.current=false;});
   savingRef.current=saving;
  },1200);
  return()=>clearTimeout(timer);
 },[draft,dirty,busy,card?.id,card?.status,saveTick,autoSaving,reviewPage]);
 useEffect(()=>{const retry=()=>setSaveTick(n=>n+1);window.addEventListener('online',retry);return()=>window.removeEventListener('online',retry)},[]);
 const [scanPreview,setScanPreview]=useState(null),[previewAttempt,setPreviewAttempt]=useState(0);
 const currentPreview=scanPreview&&scanPreview.cardId===selected&&scanPreview.token===token?scanPreview:null;
 const {preview='',originalPreview='',error:previewError=''}=currentPreview||{};
 // Scans stay in memory across card changes and the next cards in review order are
 // downloaded ahead (src/scan-preview-cache.mjs), so moving on shows the scan at once.
 const previewLoader=useRef(null);
 if(!previewLoader.current)previewLoader.current=createScanPreviewLoader({fetch:(...args)=>fetch(...args),trim:trimScanPreview});
 useEffect(()=>()=>previewLoader.current.clear(),[]);
 useEffect(()=>{
  setScanPreview(null);setRotation(0);setZoom(1);
  if(!selected||!showDetails)return;
  const loader=previewLoader.current;loader.setToken(token);
  let active=true;
  const loadPreview=async()=>{
   try{
    const entry=await loader.load(selected);
    if(!active)return;
    setScanPreview({cardId:selected,token,originalPreview:entry.original,preview:entry.original});
    const cropped=await loader.cropped(selected);
    if(!active||!cropped||cropped===entry.original)return;
    setScanPreview({cardId:selected,token,originalPreview:entry.original,preview:cropped});
   }catch(error){if(active)setScanPreview({cardId:selected,token,error:error.message});}
  };
  void loadPreview();
  return()=>{active=false;};
 },[selected,token,showDetails,previewAttempt]);

 const refreshSavedCard=async batchId=>{
  selectedRevision.current=null;
  try{await load(batchId);await list()}catch(e){setError('The change was saved, but the scan list could not refresh: '+e.message)}
 };
 const deleteSavedLmv=async card=>{
  const record=savedScanRecord(card);
  if(busy||dirty||!record||!isMisAdministrator(session))return;
  if(!window.confirm('Delete saved LMV entry '+record.book_no+'?'))return;
  setBusy(true);setError('');
  try{
   await api('/api/log-books/lmv/'+record.id,{method:'DELETE',body:JSON.stringify({revision:record.revision})});
   setNotice('Deleted saved LMV entry '+record.book_no+'.');
   await refreshSavedCard(card.batch_id);
  }catch(e){setError(e.message)}finally{setBusy(false)}
 };
 const scanEntryReportRef=useRef(null);
 const selectBatch=async id=>{if(busy)return;const clickedAt=performance.now();if(kind==='vehicle'&&reviewPage)navigateReview(false);activeRef.current=id;const open=beginEntryOpen(openRef,id);setOpeningEntry(id||'');loadedEntry.current='';setRefreshNotice('');setCards([]);setDuplicates([]);setSelected('');setGroupFilter('all');setArchiveResult(null);setError('');setResults([]);selectedRevision.current=null;if(id)try{setNotice('Opening scan entry…');void list().catch(()=>{});const loaded=await openEntry(id,open.controller.signal);if(activeRef.current!==id)return;globalThis.misRecordPaint?.('Open scan batch',clickedAt);setNotice('');const url=new URL(window.location.href);url.searchParams.set('batch',id);url.searchParams.delete('card');window.history.replaceState(null,'',url.pathname+url.search);return loaded;}catch(e){if(activeRef.current===id&&!open.controller.signal.aborted){setNotice('');setError(scanEntryOpenError(e));setBatch(current=>current?.id===id?current:null)}}finally{if(endEntryOpen(openRef,open))setOpeningEntry('')}else{setBatch(null);const url=new URL(window.location.href);for(const key of ['batch','card','filter'])url.searchParams.delete(key);window.history.replaceState(null,'',url.pathname+url.search)}};
 const removeBatch=async()=>{if(!batch||busy||dirty)return;if(!window.confirm('Remove this unsaved scan batch and all of its uploaded cards?'))return;setBusy(true);setError('');try{await api('/api/scan-batches/'+batch.id+'/remove',{method:'POST',body:'{}'});activeRef.current='';setBatch(null);setCards([]);setSelected('');setGroupFilter('all');const url=new URL(window.location.href);for(const key of ['batch','card','filter'])url.searchParams.delete(key);window.history.replaceState(null,'',url.pathname+url.search);await list();setNotice('Scan batch removed.');}catch(e){setError(e.message)}finally{setBusy(false)}};
 const abortUpload=async()=>{uploadController.current?.abort();const id=activeRef.current;if(!id)return;try{const result=await api('/api/scan-batches/'+id+'/abort',{method:'POST',body:'{}'});setNotice('Scanning aborted. '+result.cancelled+' pending card(s) cancelled. You can upload a new PDF now.');await load(id);}catch(e){if(e.name!=='AbortError')setError(e.message)}};
 const manageScanEntry=async (entry,action)=>{
  if(busy||dirty||uploading||scannerBusy||savingRef.current||autoSavingRef.current)return;
  setBusy(true);
  let deleting=false;
  try{
   const targets=await selectBatch(entry.id);
   if(!targets||activeRef.current!==entry.id)return;
   if(action==='edit'){
    scanEntryReportRef.current?.scrollIntoView({block:'start'});
    return;
   }
   if(!targets.length||targets.some(card=>card.raw_fields?.manualDeletion||['queued','reading'].includes(card.status))){
    setError('Wait for the scan cards to finish processing before deleting this scan batch.');
    return;
   }
   setEntryDeletion(true);
   setPermanentPdfDeletion(true);
   setDeletionTargets(targets);
   deleting=true;
  }finally{if(!deleting)setBusy(false)}
 };
 const upload=async event=>{const files=[...event.target.files||[]];event.target.value='';const addon=addonUploadRef.current;addonUploadRef.current=false;if(!files.length)return;if(!contextReady()||awaitingContext||contextSaving){setError('Confirm the card date, site and shift before uploading.');return;}if(addon&&!batch?.id){setError('Select the existing batch before adding cards.');return;}if(dirty){setError('Wait for your card corrections to finish saving before uploading another batch.');return;}if(kind==='vehicle'&&reviewPage)navigateReview(false);const pdfSession=createPdfUploadSession(openUploadPdf),controller=new AbortController();uploadController.current=controller;uploadStarted.current=performance.now();const attempt={receipts:[],originals:[]};uploadAttempt.current=attempt;setUploadStopped(false);setUploadExtraction({extracted:0,failed:0,skipped:0});setUploadedCount(0);setUploadTotal(0);setUploading(true);setWorkflowTab('review');setBusy(true);uploadingRef.current=true;setError('');setNotice('');let id=addon?batch.id:null,count=0,completed=0,transferred=false,duplicateCount=0,duplicateEntries=new Set(),entryCount=addon?cards.length:0,entryOrdinal=addon?Math.max(cards.length,...[...cards,...duplicates].map(card=>Number(card.ordinal)||0)):0,entryTotal=addon?1:0,allocation=Promise.resolve();try{let totalPages=0;for(const file of files){if(file.size>100*1024*1024)throw new Error('Maximum source file size is 100 MB.');totalPages+=await uploadPageCount(file,controller.signal,pdfSession)}setUploadTotal(Math.ceil(totalPages/pagesPerCard));if(entryCount>=MAX_SCAN_ENTRY_CARDS){id=null;entryCount=0;entryOrdinal=0;entryTotal=0;}if(!id){entryTotal++;const result=await api('/api/scan-batches',{method:'POST',signal:controller.signal,body:JSON.stringify({kind,expectedContext:scanContext,name:files[0].name+(files.length>1?' + '+(files.length-1)+' files':'')})});id=result.id;activeRef.current=id;setCards([]);setDuplicates([]);setSelected('');setBatch(null);setGroupFilter('all');setFilter('all');setArchiveResult(null);setResults([]);selectedRevision.current=null;const url=new URL(window.location.href);url.searchParams.set('batch',id);url.searchParams.delete('card');url.searchParams.delete('filter');window.history.replaceState(null,'',url.pathname+url.search);}const groups=async function*(){let pending=[];for(const file of files){for await(const page of pages(file,controller.signal,pdfSession)){pending.push(page);if(pending.length===pagesPerCard){yield pending;pending=[];}}}if(pending.length)yield pending;};// Entry slots and ordinals are allocated in send order through one chained promise, so several uploads can be in flight while card order stays fixed. A skipped duplicate keeps its slot, so an entry may hold slightly fewer than the maximum.
const allocate=()=>allocation=allocation.then(async()=>{if(entryCount>=MAX_SCAN_ENTRY_CARDS){const nextEntry=await api('/api/scan-batches',{method:'POST',signal:controller.signal,body:JSON.stringify({kind,expectedContext:scanContext,name:'Continued scan entry'})});id=nextEntry.id;activeRef.current=id;entryCount=0;entryOrdinal=0;entryTotal++;const url=new URL(window.location.href);url.searchParams.set('batch',id);url.searchParams.delete('card');window.history.replaceState(null,'',url.pathname+url.search);}entryCount++;return {id,ordinal:++entryOrdinal};});await transferScanGroups(groups(),{signal:controller.signal,concurrency:SCAN_UPLOAD_CONCURRENCY,prepare:group=>group.length===1&&group[0].rendered?group[0].blob:prepareScanImages(group.map(page=>page.blob)),send:async(group,image)=>{const slot=allocate();if(controller.signal.aborted)throw aborted();if(image.size>12000000)throw Error('A rendered card exceeds 12 MB. Upload a smaller source scan.');const {id:entryId,ordinal}=await slot,next=++count,uploadKey=crypto.randomUUID(),metadata={uploadKey,ordinal,pageCount:group.length,expectedPages:pagesPerCard,entrySource:'upload',resumeInEntry:addon&&entryId===batch?.id,filename:group.map(page=>page.name).join(' / ')};setProgress((addon?'Adding':'Uploading')+' card '+next+' · card reading runs in the background');let result;try{result=await uploadWithRetry(()=>api('/api/scan-batches/'+entryId+'/cards',{method:'POST',signal:controller.signal,headers:{'Content-Type':image.type||'image/png','X-Scan-Metadata':encodeURIComponent(JSON.stringify(metadata))},body:image}),{signal:controller.signal,onRetry:({attempt})=>setProgress('Server busy or restarting · card '+next+' will be sent again (attempt '+(attempt+1)+')')});}catch(error){if(error.name==='AbortError')throw error;throw Error('Card '+next+' ('+metadata.filename+'): '+error.message,{cause:error});}if(result.duplicateSkipped){duplicateCount++;entryCount--;attempt.originals.push(result.original);duplicateEntries.add(result.original?.entryName||result.original?.bookNo||'');}attempt.receipts.push({entryId,id:result.existingCardId||result.id,skipped:result.duplicateSkipped&&!result.existingCardId,matched:Boolean(result.duplicateSkipped)});setUploadedCount(++completed);}});transferred=true;void load(id).then(()=>list()).catch(e=>setConnectionError('Upload complete. Card status could not refresh: '+e.message));setNotice(scanUploadNotice({addon,count,duplicateCount,repeated:repeatedOriginal(attempt.originals),duplicateEntries:[...duplicateEntries].filter(Boolean),entryTotal,timeTaken:'Time taken: '+formatExtractionTime((performance.now()-uploadStarted.current)/1000)+'.'}));}catch(e){setUploadStopped(!transferred);if(e.name==='AbortError')setNotice('Upload aborted after '+formatExtractionTime((performance.now()-uploadStarted.current)/1000)+'. You can upload a new PDF now.');else setError(e.message+' Cards already received are retained.');if(id){await load(id).catch(e=>setConnectionError(e.message));await list().catch(()=>{});}}finally{await pdfSession.dispose().catch(()=>{});setUploading(false);setBusy(false);uploadingRef.current=false;uploadController.current=null;setProgress('')}};
 const update=(key,value)=>{if(key==='manualBreakdownHours')bdFetchUnavailable.current=false;setDirty(true);setDraft(d=>{const next={...d,...(key!=='responseRecoveryConfirmed'&&card?.raw_fields?.responseRecoveryIssues?.length?{responseRecoveryConfirmed:false}:{}),[key]:key==='scanMachineSummary'?combineMachineSummary(normalizeScanEquipmentRows({...d,scanMachineSummary:value,machineNotationRuleVersion:1},options?.assets||[]).scanMachineSummary):key==='location'&&card?.raw_fields?.tripLocationRuleVersion===1?tripCardLocation(value):value,...(['trips','scanMachineSummary'].includes(key)?{machineNotationRuleVersion:1}:{}),...(['bookDate','assetId','doorText','location','shiftId','cardShift','shiftHours'].includes(key)?{manualBreakdownHours:''}:{}),extractionReviewFields:key==='extractionReviewFields'?value:(d.extractionReviewFields||[]).filter(k=>k!==key),meterReviewFields:key==='meterReviewFields'?value:(d.meterReviewFields||[]).filter(k=>k!==key),...(key==='scanMachineSummary'?{scanMachineSummarySource:'manual'}:{}),...(key==='doorText'?{assetId:''}:{}),...(key==='bookDate'?{bookDateSource:'manual'}:{}),...(kind==='vehicle'&&!lmv&&(key==='cardShift'||(key==='shiftId'&&card?.raw_fields?.shiftRuleVersion===1))?manualTripShiftPatch(key,value,options?.shifts||[]):{})};return kind==='vehicle'&&key==='trips'?completeScanTripDetails(next,card?.raw_fields):next;});setChecked(false)};
 // After a manual save the saved log book already describes the card, so the reviewer moves to the next
 // card at once; the full entry is re-read behind the scenes instead of holding the spinner.
 const review=async action=> {
   const clickedAt=performance.now();
   if (!card || autoSavingRef.current?.id === card.id) return;
   if (action !== "reject" && contextBlocked) {
     setError("Saving is blocked. Check Scan setup and remove mismatch cards first.");
     return;
   }
   const pendingDraft = savingRef.current;
   if (pendingDraft === true || pendingDraft && action !== "save") {
     setNotice("Corrections are being saved. Please wait a moment.");
     return;
   }
   savingRef.current = true;
   setSavedCardId("");
   setBusy(true);
   setError("");
   setProgress(action === "reject" ? "Rejecting card " + card.ordinal + "…" : "Checking card " + card.ordinal + " and saving corrections…");
   try {
     let saved;
     if (action === "save") {
       const pendingResult = pendingDraft ? await pendingDraft : null;
       if (pendingResult?.switched) return;
       // Reuse only this editor's acknowledged draft. Posting still locks and
       // validates the exact revision, and navigation still requires confirmation.
       const ack = savedCorrection.current;
       const unchanged = !dirtyRef.current && ack?.id === card.id &&
         ack.revision === editRevision.current && ack.revision === card.revision &&
         ack.draft === JSON.stringify(draftRef.current);
       const result = pendingResult && !dirtyRef.current ? pendingResult
         : unchanged ? { saved: { revision: ack.revision } }
         : await persistCorrections(card, draftRef.current, 60000, true);
       if (result.more || result.switched) return;
       saved = result.saved;
       setAutosaveStatus("Corrections saved to MIS.");
       if (result.rebased) setAutosaveStatus("Card updated. Your corrections were saved to the latest version.");
     } else saved = await api("/api/scan-cards/" + card.id, { method: "PUT", signal: AbortSignal.timeout(60000), body: JSON.stringify({ draft, revision: editRevision.current, action, checked, noTripsConfirmed: noTrips }) });
     editRevision.current = saved.revision;
     try {
       localStorage.removeItem(draftKey(card.id));
     } catch {
     }
     setDirty(false);
     dirtyRef.current = false;
     let refreshed = null, refreshNeeded = false;
     const readAfterSave = () => load(batch.id, true, false, null, true);
     const refreshBehind = (confirmed = false) => void (confirmed ? load(batch.id, false, false, null, true) : readAfterSave()).catch((e) => {
       if (activeRef.current === batch.id) setRefreshNotice((confirmed ? "Card saved. " : "") + "Card status could not refresh. Reopen the batch to update it. " + (isBusyAutoSaveError(e) ? "" : e.message));
     });
     if (action === "save") {
       setProgress("Validating card " + card.ordinal + " for the log book…");
       try {
         const result = await autoSaveWithBusyRetry(() => api("/api/scan-cards/" + card.id + "/auto-save", { method: "POST", signal: AbortSignal.timeout(60000), body: JSON.stringify({ revision: saved.revision, manualSave: true, deferArchive: true }) }), { delays: [5000, 10000], shouldContinue: () => activeRef.current === batch.id && selectedCardRef.current === card.id, onWait: () => setProgress("Checking whether the log book was saved. Please wait…") });
         if (activeRef.current !== batch.id || selectedCardRef.current !== card.id) return;
         const local = cardsView.current.cards.map((c) => c.id === card.id ? applySavedScanCard(c, result.record, result.postedRevision) : c);
         if (local.find((c) => c.id === card.id)?.status === "posted") { refreshed = local; refreshNeeded = true; }
         if (refreshNeeded) {
           setCards((rows) => rows.map((c) => c.id === card.id ? applySavedScanCard(c, result.record, result.postedRevision) : c));
           setResults((rows) => [...rows.filter((r) => String(r.id) !== String(result.record.id)), result.record]);
           if (result.archive) setArchiveResult(result.archive);
           else if(result.archiveQueued&&local.every(row=>row.status==='posted'))setArchiveResult({status:'pending',message:'Cards saved. Folder archiving was queued and will retry automatically if needed.'});
         }
       } catch (error) {
         if (activeRef.current !== batch.id || selectedCardRef.current !== card.id) return;
         if (!isBusyAutoSaveError(error)) {
           if (error.message.startsWith("Pulse BD hours unavailable")) {
             autoSaveFailures.current.set(card.id + ":" + saved.revision, error.message);
             setFailureTick(n => n + 1);
           }
           refreshBehind();
           throw Error("Corrections saved as a draft. Card still needs attention: " + error.message);
         }
       }
       // Lost or mismatched acknowledgements need a fresh read before advancing.
       if (!refreshed) {
         refreshed = await readAfterSave().catch(() => null);
         if (activeRef.current !== batch.id || selectedCardRef.current !== card.id) return;
         if (!refreshed?.some((row) => row.id === card.id && row.status === "posted")) throw Error("Corrections saved. Log book posting could not be confirmed. Check card status before trying again.");
       }
     } else {
       refreshed = await load(batch.id);
     }
     if (action === "save") {
       const next = nextScanReviewCard(filtered, card.id, refreshed, { includeRejected: groupFilter === "red", wrap: true });
       setSavedCardId(card.id);
       setAutosaveStatus("Card saved to the log book.");
       if (next) {
         selectedRevision.current = null;
         setSelected(next.id);
         const url = new URL(window.location.href);
         url.searchParams.set("card", next.id);
         window.history.replaceState(null, "", url.pathname + url.search + url.hash);
         setNotice("Card saved. " + remainingScanCards(refreshed).length + " card(s) remaining.");
       } else {
         if (reviewPage) navigateReview(false);
         setNotice("Card saved. " + (remainingScanCards(refreshed).length ? remainingScanCards(refreshed).length + " card(s) remain in other groups." : "All cards are saved. No cards remain for review."));
       }
     } else if (action === "reject") {
       if (reviewPage) navigateReview(false);
       setNotice("Selected card rejected. Other cards were not changed.");
     }
     if (action === "save") {
       globalThis.misRecordPaint?.('Save & next',clickedAt);
       if (refreshNeeded) refreshBehind(true);
     } else await list();
   } catch (e) {
     setError(e.message);
   } finally {
     savingRef.current = false;
     setBusy(false);
     setProgress("");
   }
 };
 const posted=cards.filter(c=>c.status==='posted'),pending=cards.filter(c=>['queued','reading'].includes(c.status));
 // Section 2 of the alias spec: the box opens by itself as soon as extraction finishes, before card 1.
 useEffect(()=>{
  if(!batch?.id||busy||uploading||scannerBusy||pending.length>0||!cards.length)return;
  const key=batch.id;if(aliasAutoOpened.current.has(key))return;aliasAutoOpened.current.add(key);
  void refreshAliasMismatches(key).then(data=>{if(activeRef.current!==key)return;if(data&&mismatchPairCount(data)>0)setAliasOpen(true);setAliasCheckedBatches(checked=>new Set([...checked,key]));});
 },[batch?.id,busy,uploading,scannerBusy,pending.length,cards.length]);
 useEffect(()=>{let active=true;api('/api/equipment-aliases/settings').then(data=>{if(active)setAliasSettings(data)}).catch(()=>{});return()=>{active=false}},[token]);
 const recoveryIssues=activeResponseRecoveryIssues(card?.raw_fields||{},draft);
 const scanMatchingPending=!options||card?.validationPending||['queued','reading'].includes(card?.status);
 const correctEquipment=(collection,index,id)=>{const assets=options?.assets||[],next=correctMatchingTripEquipment(draft,collection,index,id,assets);setDirty(true);setDraft(current=>{const corrected=correctMatchingTripEquipment(current,collection,index,id,assets);return {...corrected,...(card?.raw_fields?.responseRecoveryIssues?.length?{responseRecoveryConfirmed:false}:{}),machineNotationRuleVersion:1,scanMachineSummarySource:'manual',extractionReviewFields:(current.extractionReviewFields||[]).filter(key=>!['trips','scanMachineSummary'].includes(key))}});setChecked(false);setNotice('Selected machine applied to matching trip and summary rows on this card.');if(collection==='trips')void learnEquipmentAlias(next.trips[index],assets);};
 const allFieldIssues=scanFieldIssues({...draft,extractionReviewFields:[],meterReviewFields:(draft.meterReviewFields||[]).filter(key=>Boolean(draft.meterReviewMessages?.[key]))},kind,card?.raw_fields,options,lmv);
 const reviewErrors=(scanMatchingPending?[]:card?.checks?.errors||[]).filter(message=>message!=='Confirm or correct the highlighted meter readings against the original reading table before approval.');
 const remainingCards=remainingScanCards(cards),correctionQueue=reviewPage&&!autoSavedReview&&groupFilter!=='orange'&&filter!=='posted';
 const activeReview=useRef(null);
 const reviewScope=JSON.stringify([batch?.id,groupFilter,filter]);
 const wasInReview=correctionQueue&&card&&activeReview.current?.id===card.id&&activeReview.current.scope===reviewScope;
 const matchesReviewFilters=row=>(filter==='all'||row.status===filter)&&matchesCardGroup(row,groupFilter,kind,options,contextGate?.context);
 // A draft recheck can change the card's category before it is saved to the log book.
 const retainReviewCard=wasInReview&&!['posted','rejected'].includes(card.status);
 const issueFocus=retainReviewCard&&!matchesReviewFilters(card)?'all':groupFilter;
 const focusedIssue=isScanIssueFocus(issueFocus);
 const visibilityKey=kind+':'+(card?.id||'')+':'+(card?.status||'');
 const fleetFields=card?.raw_fields?.fleetReview?.signature===scanFleetSignature(draft)?Object.fromEntries((card.raw_fields.fleetReview.issues||[]).flatMap(issue=>issue.fields.map(field=>[field,'Not assigned to '+issue.selectedSite+' · Pulse: '+issue.pulseSite+'.']))):{};
 if(fleetFields.doorText)fleetFields.assetId=fleetFields.doorText;
 if(Object.keys(fleetFields).some(field=>field.startsWith('scanMachineSummary.')))fleetFields.scanMachineSummary='Equipment not assigned to the selected site; resolve the Pulse review.';
 const manualIssues=scanMatchingPending?{}:{...(card?manualScanIssues(draft,kind,card.raw_fields,options,lmv):{}),...fleetFields};
 manualVisibility.current=retainManualFields(manualVisibility.current,visibilityKey,manualIssues);
 // One-click fixes for Flash-Lite's typical misreads (door S read as 5, a fleet letter the site does not use) and the valid times beside an impossible trip time.
 const suggestions=scanMatchingPending||!card||lmv||kind!=='vehicle'||['posted','rejected'].includes(card.status)?{}:scanCorrectionSuggestions(draft,kind,options?.assets||[]);
 const fullCardView=showAll;
 const correctionView=!fullCardView&&!['approved','posted','rejected'].includes(card?.status);
 // Keep complete trip rows visible even when header fields are filtered to corrections.
 const tripContracts=activeWorkOrders(options?.workOrders||[],draft.location,draft.bookDate);
 const visibilityFields=manualVisibility.current.fields;
 const visibleField=key=>fullCardView||(focusedIssue?scanIssueFieldVisible(issueFocus,key):['doorText','assetId'].includes(key)||/^trips\.\d+\./.test(key)||!correctionView||visibilityFields.has(key)||(key==='openingKmr'&&visibilityFields.has('closingKmr')));
 const fieldIssues=Object.fromEntries(Object.entries(scanMatchingPending?{}:correctionView?manualIssues:{...allFieldIssues,...fleetFields}).filter(([key])=>scanIssueFieldVisible(issueFocus,key)));
 // Meter totals over the shift limit stay highlighted in red; since 1 November they no longer block saving (see scan-field-review.mjs).
 const meterLimitIssues=shiftMeterIssues(draft,lmv?'lmv':kind);
 // A card refused as a repeat of a saved card with the same Trip card NO may be its next sheet.
 const sheetQuestion=kind==='vehicle'&&!draft.tripCardSheet&&(card?.checks?.errors||[]).some(message=>/same Trip card NO|Trip card sheet|Card already exists in|Same card number, door and date/i.test(String(message)));
 const fieldClass=key=>{const state=scanFieldState(draft,key,fieldIssues);return (state?`scan-field-invalid scan-field-${state}`:'')+(fleetFields[key]?' scan-field-fleet':'');};
 const reviewWarnings=card?.checks?.warnings||[],blockingReviewWarnings=blockingScanWarnings(reviewWarnings);
 // A late preview cannot clear a save refusal for this card revision.
 const bdRefused=card?.autoSaveError?.startsWith('Pulse BD hours unavailable');
 const pulseHours=bdRefused?null:previewHours;
 const pulseHoursError=bdRefused?'Pulse did not provide BD hours during save':bdPreviewError;
 const retryCardHours=()=>{
  if(bdRefused){
   autoSaveFailures.current.delete(card.id+':'+card.revision);
   setFailureTick(n=>n+1);
   setError('');
  }
  retryBdLookup(n=>n+1);
 };
 const bdFallbackMissing=Boolean(pulseHoursError&&(draft.manualBreakdownHours===undefined||draft.manualBreakdownHours===null||draft.manualBreakdownHours===''));
 const reviewActionable=card&&!['queued','reading','posted','rejected'].includes(card.status);
 let reviewWorking=progress||(autoSaving?.id===card?.id&&autoSaving?'Saving card '+autoSaving.ordinal+' automatically…':'');
 if(!reviewWorking){
  if(fleetBusy)reviewWorking='Processing equipment review…';
  else if(card?.status==='queued')reviewWorking='Card queued for handwriting recognition.';
  else if(card?.status==='reading')reviewWorking='Reading handwriting and matching card values…';
  else if(card?.validationPending)reviewWorking='Verifying equipment assignment in Pulse…';
  else if(card&&!options&&!connectionError)reviewWorking='Loading matching information…';
  else if(dirty&&savingRef.current&&autosaveStatus.startsWith('Saving'))reviewWorking=autosaveStatus;
 }
 const transferAsset=rawOptions?.assets?.find(asset=>String(asset.id)===String(draft.assetId));
 const transferNote=transferAsset?.transferHistory?.length?transferPeriodLabel(transferAsset,draft,rawOptions?.shifts?.find(shift=>String(shift.id)===String(draft.shiftId))):'';
 const reviewRequired=reviewActionable?[...focusedScanMessages(reviewErrors,issueFocus),...focusedScanMessages(blockingReviewWarnings,issueFocus),...Object.entries(manualIssues).filter(([key])=>scanIssueFieldVisible(issueFocus,key)).map(([,message])=>message),...(!focusedIssue&&!bdRefused&&bdFallbackMissing?[pulseHoursReviewMessage(pulseHoursError,{retrying:pulseHoursRetrying})]:[]),...(!focusedIssue&&contextBlocked?['Resolve the scan setup or mismatch cards before saving.']:[])]:[];
 useEffect(()=>{
  if(!autoSaveError?.retryAt)return;
  const timer=setTimeout(()=>{
   autoSavePaused.current=false;
   setAutoSaveError(current=>current===autoSaveError?null:current);
   setSaveTick(n=>n+1);
  },Math.max(0,autoSaveError.retryAt-Date.now()));
  return()=>clearTimeout(timer);
 },[autoSaveError]);
 const reviewComplete=Boolean(!scanMatchingPending&&!bdFallbackMissing&&card&&options&&!Object.keys(manualIssues).length&&!reviewErrors.length&&!blockingReviewWarnings.length);
 useEffect(()=>{
  if(!options||dirty||busy||fleetBusy||connectionError||savingRef.current||uploadingRef.current||contextBlocked||autoSavingRef.current||autoSavePaused.current===activeRef.current)return;
  const queue=cards.filter(c=>c.batch_id===activeRef.current&&!c.validationPending&&
   (!reviewPage||kind==='equipment'||(kind==='vehicle'&&!lmv))&&!(showDetails&&c.id===card?.id&&bdFallbackMissing)&&canAutoSaveScanCard(c,kind,options,lmv)&&!awaitsSaveConfirmation(c)&&!autoSaveAttempts.current.has(c.id+':'+c.revision));
  if(!queue.length)return;
  autoSavingRef.current=queue[0];
  // Three workers keep large batches moving without flooding the database. Every card still
  // uses the same revision, duplicate, fleet and meter validations on the server.
  void (async()=>{try{let cursor=0;const saveNext=async()=>{while(cursor<queue.length){const next=queue[cursor++];
   if(activeRef.current!==next.batch_id)break;
   const key=next.id+':'+next.revision;
   autoSaveAttempts.current.add(key);
   autoSavingRef.current=next;
   setAutoSaving(next);
   try{
   // A busy server (503, gateway restart, dropped connection, timeout) is waited out and the
   // same card is tried again; the route answers with the existing book if it was already saved.
   const result=await autoSaveWithBusyRetry(()=>api('/api/scan-cards/'+next.id+'/auto-save',{method:'POST',signal:AbortSignal.timeout(60000),body:JSON.stringify({revision:next.revision,deferArchive:true})}),{shouldContinue:()=>activeRef.current===next.batch_id,onWait:wait=>setAutoSaveWait({ordinal:next.ordinal,batch_id:next.batch_id,seconds:Math.round(wait.delayMs/1000),nextAttempt:wait.nextAttempt,totalAttempts:wait.totalAttempts})});
   if(activeRef.current!==next.batch_id)return;
   setCards(rows=>rows.map(c=>c.id===next.id?applySavedScanCard(c,result.record,result.postedRevision):c));
   setResults(rows=>[...rows.filter(r=>String(r.id)!==String(result.record.id)),result.record]);
   if(result.archive)setArchiveResult(result.archive);
   else if(result.archiveQueued&&cardsView.current.source?.every(row=>row.id===next.id||row.status==='posted'))setArchiveResult({status:'pending',message:'Cards saved. Folder archiving was queued and will retry automatically if needed.'});
   setNotice('Card '+next.ordinal+' saved automatically as '+result.record.book_no+'.');
   }catch(e){
   if(isBusyAutoSaveError(e)){
    // Not a refusal of this card: it stays out of Needs attention and is tried again on Retry.
    autoSaveAttempts.current.delete(key);
    if(activeRef.current!==next.batch_id)return;
    autoSavePaused.current=next.batch_id;
    setAutoSaveError({ordinal:next.ordinal,batchId:next.batch_id,retryAt:Date.now()+60000,message:busyAutoSaveStoppedMessage(e.attempts||1)});
    break;
   }
   autoSaveFailures.current.set(key,e.message);
   setFailureTick(n=>n+1);
   if(activeRef.current!==next.batch_id)return;
   if(e.message.startsWith('Pulse BD hours unavailable')){
    bdFetchUnavailable.current=true;
    setNotice('Card '+next.ordinal+': '+e.message);

   }else setAutoSaveError({id:next.id,ordinal:next.ordinal,batchId:next.batch_id,message:e.message});
   }
  }};await Promise.all(Array.from({length:Math.min(3,queue.length)},saveNext));}finally{
   autoSavingRef.current=null;
   setAutoSaveWait(null);
   setAutoSaving(null);
  }})();
 },[reviewPage,showDetails,cards,kind,options,dirty,busy,fleetBusy,connectionError,saveTick,bdFallbackMissing,pulseHours?.breakdownHours,contextBlocked,autoSaving,autoSaveError]);
 useEffect(()=>{
  if(!showDetails||!card||!options||!draft.location||['queued','reading','posted','rejected'].includes(card.status)||draft.assetId)return;
  const linked=linkedScanEquipment(options.assets||[],draft.doorText,draft.location,kind);
  if(linked){setDraft(d=>({...d,doorText:canonicalLinkedScanDoor(linked,d.doorText,kind),...separatorDoorFields(linked,d.doorText,kind),assetId:String(linked.id),manualBreakdownHours:''}));setDirty(true);setChecked(false);}
 },[showDetails,options,card?.id,card?.status,draft.doorText,draft.location,draft.assetId,kind]);
 // A card scanned before 15 Nov 2026 kept the read door (V1840) beside the door it linked
 // (V-840, the slash read as 1). Put the real door in the box so the door list, the Pulse
 // site check and the reports use it.
 useEffect(()=>{
  if(!showDetails||!card||!options||!draft.location||!draft.assetId||!draft.doorText||['queued','reading','posted','rejected'].includes(card.status))return;
  const linked=(options.assets||[]).find(row=>String(row.id)===String(draft.assetId));
  const fix=linked&&linkedScanEquipment(options.assets||[],draft.doorText,draft.location,kind)?.id===linked.id?separatorDoorFields(linked,draft.doorText,kind):{};
  if(!fix.doorText)return;
  setDraft(d=>({...d,...fix}));setDirty(true);setChecked(false);
 },[showDetails,options,card?.id,card?.status,draft.doorText,draft.location,draft.assetId,kind]);
 const editableSavedCard=autoSavedReview&&card&&matchesCardGroup(card,'auto-saved',kind)?savedScanRecord(card):null;
 const readonly=!card||['queued','reading','posted'].includes(card.status);
 // Owner, 30 Nov 2026: a card whose Caliber ID the scan held opens a pop-up on the review page, once for each card
 // (src/scan-caliber-prompt.mjs). The card's own saved draft decides, not a draft still being swapped in.
 const caliberPrompted=useRef(new Set()),[caliberDialogId,setCaliberDialogId]=useState('');
 useEffect(()=>{if(caliberPromptDue({card,draft:card?.draft,prompted:caliberPrompted.current,reviewPage,otherDialog:Boolean(fleetDialogCard||aliasOpen||caliberDialogId)})){caliberPrompted.current.add(card.id);setCaliberDialogId(card.id);}},[card?.id,card?.status,card?.raw_fields?.caliberCheck?.reason,card?.draft?.employeeId,reviewPage,fleetDialogCard,aliasOpen,caliberDialogId]);
 const caliberDialogCard=caliberDialogId&&caliberDialogId===card?.id?card:null;
 const closeCaliberDialog=(focus=false)=>{setCaliberDialogId('');if(focus)setTimeout(()=>{const input=document.querySelector('.scan-page [aria-label="Employee ID or Caliber ID lookup"]');input?.scrollIntoView?.({block:'center'});input?.focus();input?.select?.();},0);};
 useEffect(()=>{if(!card||!options||!draft.bookDate||!['vehicle','equipment'].includes(kind)||(kind==='vehicle'&&!dirtyRef.current))return;const changes={};const orders=matchingWorkOrders(options.workOrders||[],draft.location,draft.bookDate);const latest=orders.find(row=>row.id===String(vlbBatch?.work_order_id))||latestWorkOrder(options.workOrders||[],draft.location,draft.bookDate);if(!draft.workOrderId&&latest)changes.workOrderId=latest.id;const shift=selectedMasterShift(options.shifts||[],draft.location,draft.cardShift,draft.bookDate);if(!lmv&&!draft.shiftId&&shift)changes.shiftId=shift.id;const hours=CARD_SHIFTS[draft.cardShift]?.hours;if(!lmv&&hours&&(kind==='vehicle'?!draft.shiftHours:Number(draft.shiftHours)!==hours))changes.shiftHours=hours;if(!draft.employeeId&&card.raw_fields?.employeeCode){const value=String(card.raw_fields.employeeCode).trim().toUpperCase();const matched=(options.employees||[]).filter(r=>[r.caliberId,r.employeeCode].some(v=>String(v||'').toUpperCase()===value));const preferred=matched.filter(r=>r.masterName==='Employee master');const candidates=preferred.length?preferred:matched;if(candidates.length===1)changes.employeeId=candidates[0].id;}if(changes.shiftId||changes.shiftHours)changes.manualBreakdownHours='';if(Object.keys(changes).length){setDraft(d=>({...d,...changes}));setDirty(true);setChecked(false);}},[options,draft.bookDate,draft.location,draft.cardShift,card?.id]);
 const difference=(a,b)=>a!==''&&b!==''&&a!=null&&b!=null&&Number.isFinite(Number(a))&&Number(b)>=Number(a)?(Number(b)-Number(a)).toFixed(2):'—';
 const equipmentValidation=validateTripEquipment(normalizeScanEquipmentRows(kind==='vehicle'?ignoreScanLoadingWithoutEquipment(draft):draft,options?.assets||[]),options?.assets||[]);
 const comparisonDraft=equipmentValidation.draft;
 const machineIssues=[...new Set([...Object.values(equipmentValidation.issues),...machineDiscrepancies(comparisonDraft.trips,comparisonDraft.scanMachineSummary)])];
 const tripEquipmentOptions=siteEquipmentOptions(options?.assets||[],draft.location);
 const loadingEquipmentLabel=asset=>[...new Set([resolvedMachineName(asset),asset.name,asset.manufacturerSerialNo,asset.chassisNo].filter(Boolean))].join(' · ');
 useEffect(()=>{let live=true,timer;setPulseHours(null);setPulseHoursError('');setPulseHoursLoading(false);setPulseHoursRetrying(false);if(!['vehicle','equipment'].includes(kind)||!draft.assetId||!draft.shiftId||!draft.bookDate||!draft.location)return;setPulseHoursLoading(true);const read=attempt=>api('/api/log-books/hours?scan=1',{method:'POST',body:JSON.stringify({assetId:draft.assetId,shiftId:draft.shiftId,bookDate:draft.bookDate,location:draft.location,shiftHours:draft.shiftHours,runningHours:draft.openingHmr!==''&&draft.closingHmr!==''?Number(draft.closingHmr)-Number(draft.openingHmr):null})}).then(r=>{if(live){setPulseHoursError('');setPulseHours(r);setPulseHoursRetrying(false);if(r.breakdownHours!==null&&r.breakdownHours!==undefined)bdFetchUnavailable.current=false;}}).catch(e=>{if(!live)return;setPulseHoursError(e.message);const wait=pulseHoursRetryDelayMs(e.message,attempt);if(wait!==null)timer=setTimeout(()=>read(attempt+1),wait);setPulseHoursRetrying(wait!==null);}).finally(()=>{if(live)setPulseHoursLoading(false)});timer=setTimeout(()=>read(0),500);return()=>{live=false;clearTimeout(timer)}},[card?.id,kind,token,draft.assetId,draft.shiftId,draft.bookDate,draft.location,draft.shiftHours,draft.openingHmr,draft.closingHmr,bdLookupAttempt]);

 const focusScanTrip=(index,root)=>{chooseTripPage(tripCardForRow(index));requestAnimationFrame(()=>root?.querySelector('[data-trip-equipment="'+index+'"]')?.focus());};
 const addScanTrip=event=>{if(tripRows.length>=300)return;update('trips',[...tripRows,blankTrip()]);focusScanTrip(tripRows.length,event.currentTarget.closest('.scan-trips'));};
 const tripIssuePages=new Set(Object.keys(fieldIssues).flatMap(key=>{const match=key.match(/^trips\.(\d+)\./);return match?[tripCardForRow(Number(match[1]))]:[];}));
 const continueScanTrip=(event,index)=>{if(event.key!=='Enter')return;event.preventDefault();if(event.repeat)return;const next=nextTripEntry(draft.trips||[],index,draft.timeMode);if(next.error){setError(next.error);return;}const root=event.currentTarget.closest('.scan-trips');update('trips',next.trips);focusScanTrip(next.nextIndex,root);};
 const choices=(type)=>type==='door'?(options?.assets||[]).filter(r=>r.kind===kind&&(!draft.location||canonicalSiteName(r.site)===canonicalSiteName(draft.location))).map(r=>{const door=String(r.door||r.registration||r.name||'');return {id:door,label:door+(r.name&&r.name!==door?' · '+r.name:'')}}):type==='cardShift'?Object.entries(CARD_SHIFTS).map(([id,row])=>({id,label:cardShiftLabel(options?.shifts||[],draft.location,id,draft.bookDate)})):type==='site'?tripCardLocationChoices(options?.sites||[],draft.location,kind==='vehicle'&&card?.raw_fields?.tripLocationRuleVersion===1).map(s=>({id:s,label:s})):type==='asset'?(options?.assets||[]).filter(r=>r.kind===kind&&(!draft.location||canonicalSiteName(r.site)===canonicalSiteName(draft.location))).map(r=>({id:r.id,label:(r.door||r.registration||r.name)+' · '+r.name})):type==='employee'?(options?.employees||[]).filter(r=>r.name&&employeeAtLocation(r,draft.location,draft.bookDate)).map(r=>({id:r.id,label:r.name+(r.caliberId?' · '+r.caliberId:'')})):type==='shift'?(options?.shifts||[]).filter(r=>lmv||!draft.location||canonicalSiteName(r.site)===canonicalSiteName(draft.location)).map(r=>({id:r.id,label:r.name+' · '+r.startTime+'–'+r.endTime})):type==='hours'?[{id:8,label:'8 Hour'},{id:12,label:'12 Hour'}]:matchingWorkOrders(options?.workOrders||[],draft.location,draft.bookDate).map(r=>({id:r.id,label:r.number}));
 const reviewCards=correctionQueue?cards.filter(c=>c.status!=='posted'&&(c.status!=='rejected'||groupFilter==='red'||filter==='rejected')):cards;
 const filtered=reviewCards.filter(c=>(retainReviewCard&&c.id===selected)||matchesReviewFilters(c));
 const scanCardReviewOpen=Boolean(showDetails&&card&&filtered.some(c=>c.id===card.id));
 useEffect(()=>{if(!scanCardReviewOpen)return;announceScanCardReview(true);return()=>announceScanCardReview(false);},[scanCardReviewOpen]);
 const numberedCards=correctionQueue&&card?.status!=='rejected'?remainingCards:filtered;
 const cardPosition=scanReviewPosition(numberedCards,card?.id);
 const reviewNeighbours=scanReviewNeighbours(filtered,selected);
 // Once the open card's scan is on screen, the next cards in review order are downloaded in the background.
 // Not while corrections are unsaved: production answers over HTTP/1.1, where the browser opens at most
 // six requests to the server at once, and scan downloads plus polls kept the save waiting in the
 // browser past its 15 s (15 Nov 2026). The downloads start once the save is through.
 const prefetchIds=(()=>{if(!selected||!showDetails||!preview||uploading||dirty)return '';const index=filtered.findIndex(row=>row.id===selected);return index<0?'':filtered.slice(index+1,index+1+SCAN_PREVIEW_PREFETCH).map(row=>row.id).join(',');})();
 useEffect(()=>{if(prefetchIds)previewLoader.current.prefetch(prefetchIds.split(','));},[prefetchIds]);
 const moveReview=id=>{if(!id||busy||dirty||savingRef.current||!filtered.some(row=>row.id===id))return;selectedRevision.current=null;setSelected(id);setError('');setNotice('');const url=new URL(window.location.href);url.searchParams.set('card',id);window.history.replaceState(null,'',url.pathname+url.search+url.hash);};
 useEffect(()=>{
  if(!correctionQueue)activeReview.current=null;
  if(dirty||busy||(!options&&groupFilter!=='red'))return;
  if(filtered.some(c=>c.id===selected)){
   if(correctionQueue)activeReview.current={id:selected,scope:reviewScope};
   return;
  }
  activeReview.current=null;
  if(wasInReview&&card.status==='posted'){
   const queue=cards.filter(row=>row.id===selected||filtered.includes(row));
   const next=nextScanReviewCard(queue,selected,queue,{includeRejected:groupFilter==='red',wrap:true});
   if(next)moveReview(next.id);
   else navigateReview(false);
   return;
  }
  setSelected(filtered[0]?.id||'');
 },[cards,contextGate?.context,reviewScope,dirty,busy,options,selected,reviewPage]);
 useEffect(()=>{
  if(kind!=='vehicle'||!batch?.id||activeRef.current!==batch.id)return;
  if(pending.length){autoReviewEntry.current='';return;}
  if(reviewPage){autoReviewEntry.current=batch.id;return;}
  if(autoReviewEntry.current===batch.id||autoSaving||!aliasCheckedBatches.has(batch.id)||busy||dirty||uploading||scannerBusy||fleetBusy||fleetDialogCard||aliasOpen||!options||contextBlocked||connectionError)return;
  if(cards.some(row=>row.validationPending||(['review','approved','error'].includes(row.status)&&!row.checks)))return;
  if(cards.some(row=>canAutoSaveScanCard(row,kind,options,lmv)&&!awaitsSaveConfirmation(row)&&!autoSaveAttempts.current.has(row.id+':'+row.revision)))return;
  const target=cards.find(row=>matchesCardGroup(row,'actionable',kind,options,contextGate?.context));
  if(!target)return;
  autoReviewEntry.current=batch.id;
  selectedRevision.current=null;
  setSelected(target.id);
  navigateReview(true,'actionable');
  const url=new URL(window.location.href);
  url.searchParams.set('card',target.id);
  window.history.replaceState(null,'',url.pathname+url.search+url.hash);
 },[kind,batch?.id,cards,pending.length,reviewPage,busy,dirty,uploading,scannerBusy,fleetBusy,fleetDialogCard,aliasOpen,aliasCheckedBatches,options,contextBlocked,connectionError,autoSaving]);
 const activeAutoSave=autoSaving?.batch_id===batch?.id?autoSaving:null;
 const waitingToRetry=autoSaveWait?.batch_id===batch?.id?autoSaveWait:null;
 const saveSummary=batch&&(groupSummary.saved>0||groupSummary.waiting>0||activeAutoSave||dirty||busy)
  ?[
   groupSummary.saved+' of '+groupSummary.total+' cards saved to the log book.',
   waitingToRetry?'Server busy. Retrying card '+waitingToRetry.ordinal+' in '+waitingToRetry.seconds+' seconds (try '+waitingToRetry.nextAttempt+' of '+waitingToRetry.totalAttempts+').'
    :activeAutoSave?'Saving card '+activeAutoSave.ordinal+' automatically…'
    :dirty?(autosaveStatus||'Saving card corrections before automatic save can continue…')
    :busy?(progress||'Batch action in progress…')
    :autoSaveError?.batchId===batch.id&&autoSaveError.retryAt?'Automatic saving will retry shortly.'
    :contextBlocked?'Complete Scan setup or resolve mismatched cards to resume saving.'
    :connectionError?'Automatic saving is waiting for a connection.'
    :!options?'Loading matching information before saving…'
    :fleetBusy?'Waiting for the equipment review to finish…'
    :groupSummary.waiting>0?groupSummary.waiting+' waiting to save.':''
  ].filter(Boolean).join(' '):'';
 const savedAutomatically=useMemo(()=>!reviewPage?cards.reduce((total,row)=>total+Number(matchesCardGroup(row,'auto-saved',kind)),0):0,[cards,kind,reviewPage]);
 const chooseGroup=id=>{if(kind==='vehicle'&&['brown','red','error',...ISSUE_CARD_GROUPS.map(group=>group.id)].includes(id)){navigateReview(true,id);return;}setGroupFilter(id);setFilter('all');setError('');};
 // Right-click on a status tile: reject every unsaved card in that group in one go so the team can enter
 // those cards by hand and the batch can move on to VLB lock. "All okay" cards save on their own, so
 // the menu is not offered there; cards already saved or rejected are never touched.
 const groupCards=id=>cards.filter(c=>!['posted','rejected','queued','reading'].includes(c.status)&&matchesCardGroup(c,id,kind,options,contextGate?.context));
 const openGroupMenu=(event,group)=>{event.preventDefault();if(busy||dirty)return;setGroupMenu({id:group.id,label:group.label,count:groupCards(group.id).length,x:event.clientX,y:event.clientY});};
 const rejectGroup=async()=>{const menu=groupMenu;if(!menu||!batch)return;const rows=groupCards(menu.id);setGroupMenu(null);if(!rows.length){setNotice('No cards to reject in "'+menu.label+'".');return;}
  if(typeof window.confirm==='function'&&!window.confirm('Reject all '+rows.length+' card(s) in "'+menu.label+'"?\nThese cards will be entered manually. Other cards are not changed.'))return;
  setBusy(true);setError('');try{const result=await api('/api/scan-batches/'+batch.id+'/reject-group',{method:'POST',body:JSON.stringify({group:menu.label,cards:rows.map(c=>({id:c.id,revision:c.revision}))})});await load(batch.id);await list();setNotice(result.rejected+' card(s) in "'+menu.label+'" rejected for manual entry. '+(result.remaining?result.remaining+' card(s) still need review.':'No cards remain for review.'));}catch(e){setError(e.message)}finally{setBusy(false)}};
 // Request correction (shared/request-correction.mjs): the id of the card under review whose earlier saved card is open for correction.
 const [correctionFor,setCorrectionFor]=useState('');
 const [correctionRevision,setCorrectionRevision]=useState(0);
 const canRequestCorrection=requestCorrectionOffered({reviewActionable,bookDate:draft?.bookDate,reviewErrors,blockingReviewWarnings,manualIssues,machineIssues,bdFallbackMissing,cardError:card?.status==='error'||card?.error||card?.context_mismatch?.length});
 const correctionOpen=Boolean(canRequestCorrection&&correctionFor===card.id);
 const originalScan=<div className="scan-source"><div className="scan-source-toolbar"><div className="scan-source-heading"><h2>{reviewPage&&reviewCompact?'Original':'Original scan'}{cardPosition?' · Card '+cardPosition:''}</h2>{reviewPage&&<button type="button" aria-label={expandedScan?'Restore split view':'Expand scan'} aria-pressed={expandedScan} onClick={()=>setExpandedScan(value=>!value)}>{expandedScan?'Restore split view':'Expand'}</button>}{preview&&<a href={originalPreview||preview} target="_blank" rel="noreferrer" aria-label="Open full-size scan">{reviewPage&&reviewCompact?'Full size':'Open full-size scan'}</a>}</div>{preview&&<div className="scan-preview-tools" role="group" aria-label="Original card zoom controls"><button type="button" aria-label="Zoom out original card" title="Zoom out" disabled={zoom<=.5} onClick={()=>setZoom(z=>Math.max(.5,z-.25))}><ZoomOut size={18}/></button><button type="button" aria-label="Reset original card zoom" title="Fit scan to page" onClick={()=>setZoom(1)}>{zoom===1?(reviewPage&&reviewCompact?'Fit':'Fit page'):Math.round(zoom*100)+'%'}</button><button type="button" aria-label="Zoom in original card" title="Zoom in" disabled={zoom>=4} onClick={()=>setZoom(z=>Math.min(4,z+.25))}><ZoomIn size={18}/></button><button type="button" title="Rotate 180°" aria-label="Rotate original card 180 degrees" onClick={()=>setRotation(r=>(r+180)%360)}>{reviewPage&&reviewCompact?'180°':'Rotate 180°'}</button></div>}</div>{preview?<><div key={selected} className={"scan-preview-viewport"+(zoom===1?" scan-preview-fit":"")} tabIndex={0} role="region" aria-label="Original card image; scroll to inspect the enlarged scan"><div className="scan-preview-image" style={{width:`${zoom*100}%`,"--scan-zoom":zoom}}><img style={{transform:`rotate(${rotation}deg)`}} src={preview} alt={'Scanned '+title+' card '+(card?.ordinal||'')}/></div></div></>:previewError?<p role="status">{previewError} <button type="button" onClick={()=>setPreviewAttempt(attempt=>attempt+1)}>Retry preview</button></p>:<p role="status">{selected?'Loading scan preview…':'Select a card to see its scan.'}</p>}</div>;
 const tripPageTabs=hasTripContinuation&&(!focusedIssue||issueFocus==='mws-ted')&&<div className="scan-trip-card-tabs" role="group" aria-label="Trip card pages">
  {[0,1].map(page=><button type="button" key={page} aria-pressed={activeTripPage===page} onClick={()=>chooseTripPage(page)}>{page===0?'Trip card 1 · Rows 1–24':'Trip card 2 · Rows 25 onward'}{tripIssuePages.has(page)?' · Check rows':''}</button>)}
 </div>;
 const fieldColourGuide=card&&Object.keys(manualIssues).length>0&&<div className="scan-field-key" aria-label="Scan field colour key"><span className="scan-key-invalid">Brown: incorrect value — correct the entry</span><span className="scan-key-missing">Red: missing value — enter manually</span></div>;
 const readerGuide=card?.status==='review'&&!card.draft?.assetId&&!card.draft?.bookDate&&<p className="scan-warning">The image was scanned successfully, but the reader could not identify the handwritten fields reliably. This is an unfilled review draft. Enter the values from the scan; no log book has been saved.</p>;
 if(savedCardEdit&&(!savedCardEdit.scanId||savedCardEdit.scanId===selected)){
  const split=Boolean(savedCardEdit.scanId);
  const next=split&&reviewNeighbours.next;
  const nextRecord=next&&savedScanRecord(next);
  const editor=<LogBookForm key={savedCardEdit.record.id} kind={savedCardEdit.record.book_type} session={session} vlbBatch={vlbBatch} initialRecord={savedCardEdit.record} inlineEdit scanEdit={split} canSaveNext={Boolean(nextRecord)} onExit={()=>setSavedCardEdit(null)} onSaved={(result,advance)=>{
  const {record,batchId}=savedCardEdit;
  setSavedCardEdit(null);
  if(activeRef.current!==batchId)return;
  selectedRevision.current=null;
  setCards(rows=>rows.map(row=>row.logbook_id===record.id&&row.saved_revision===record.revision
   ?{...row,saved_data:result.data,saved_revision:result.revision}:row));
  if(advance&&nextRecord&&!busy&&!dirty&&!savingRef.current){
   moveReview(next.id);
   setExpandedScan(false);
   setSavedCardEdit({record:nextRecord,batchId,scanId:next.id});
  }
  void refreshSavedCard(batchId);
 }}/>;
  if(!split)return editor;
  return <section ref={reviewPanel} className="scan-page scan-review-page scan-saved-edit">
   <div className={'scan-selected-card'+(expandedScan?' scan-source-expanded':'')}>
    <div className="scan-draft" key={selected}>
     <h2>Card {cardPosition} · Edit saved {kind==='vehicle'?'trip':'job'} card</h2>
     {editor}
    </div>
    {originalScan}
   </div>
  </section>;
 }
 return <section ref={reviewPanel} className={`scan-page${reviewPage?' scan-review-page':''}${reviewPage&&reviewCompact?' scan-review-compact':''}`}>{reviewPage&&<div className="scan-review-controls"><button type="button" disabled={busy} onClick={backFromReview}>{new URLSearchParams(window.location.search).has('scanReviewReturn')?'Back to equipment review':'Back to card status'}</button><button type="button" aria-expanded={!reviewCompact} aria-controls="scan-review-heading" onClick={toggleReviewCompact}>{reviewCompact?'Show heading and summary':'Hide heading and summary'}</button><><button type="button" aria-expanded={fleetListOpen} aria-controls="scan-fleet-review-list" onClick={()=>setFleetListOpen(open=>!open)}>Review ({fleetCards.length+fleetErrorCards.length})</button><button type="button" aria-expanded={mismatchListOpen} aria-controls="scan-mismatch-list" onClick={()=>setMismatchListOpen(open=>!open)}>Mismatch cards ({contextGate?.mismatches.length||0})</button></></div>}{(!reviewPage||!reviewCompact)&&<header id="scan-review-heading" className="scan-hero"><h1><ScanLine/>{reviewPage?(lmv?'LMV · ':'VLB · ')+(CARD_GROUPS.find(g=>g.id===groupFilter)?.label||'Card review'):title+' · Scan & Review'}</h1></header>}
 {!reviewPage&&<details>
  <summary>Scan History CSV</summary>
  <form onSubmit={exportScanHistory}>
   <label>From (IST)<input type="date" required value={historyFrom} onChange={event=>setHistoryFrom(event.target.value)}/></label>
   <label>Through (IST)<input type="date" required min={historyFrom||undefined} value={historyTo} onChange={event=>setHistoryTo(event.target.value)}/></label>
   <button type="submit" disabled={historyDownloading}>{historyDownloading?'Exporting…':'Export Scan History CSV'}</button>
   {historyError&&<p role="alert">{historyError}</p>}
  </form>
 </details>}
 {!reviewPage&&<section className="scan-context-selection" aria-label="Scan setup"><div className="scan-context-title"><ScanLine size={20}/><div><h2>Scan setup</h2><p>{vlbBatch?"Date, site and shift fixed by the selected VLB batch":canSelectSite?"Choose date, site and shift":accountSite?(lmv&&!options?.accountLocation?"Site filled automatically":"Site from your Pulse admin ID"):"Choose date and shift · Site from Pulse"}</p></div></div><fieldset disabled={Boolean(vlbBatch)||busy||uploading||scannerBusy||awaitingContext||contextSaving}><label>Card date<input aria-label="Card date" type="date" min="2026-11-01" required value={expectedContext.bookDate} onInput={e=>{setExpectedContext(v=>({...v,bookDate:e.target.value}))}}/></label><label className="scan-context-site">Site{canSelectSite?<SmartSelect showOverflowValue aria-label="Site" required value={expectedContext.location} onChange={e=>setExpectedContext(current=>({...current,location:e.target.value,cardShift:''}))}><option value="">Choose site</option>{(options?.sites||[]).map(site=><option key={site}>{site}</option>)}</SmartSelect>:<input aria-label="Site" readOnly value={accountSite} placeholder={options?"No site assigned in Pulse":"Loading Pulse site…"} title={accountSite||"Site is assigned to your admin ID in the Pulse user master"}/>}</label><label>Shift<SmartSelect showOverflowValue aria-label="Shift" required value={expectedContext.cardShift} onChange={e=>{setExpectedContext(v=>({...v,cardShift:e.target.value}))}}><option value="">Choose shift</option>{Object.entries(CARD_SHIFTS).map(([id,row])=><option key={id} value={id}>{['Day','Night'].includes(id)?row.label:cardShiftLabel(options?.shifts||[],expectedContext.location,id,expectedContext.bookDate)}</option>)}</SmartSelect></label><span className={"scan-selection-readiness "+(contextReady()?"ready":"waiting")} role="status">{awaitingContext?contextGate.mismatches.length?"Wrong cards blocked":!cards.length&&duplicates.length?"No new cards in this entry":"Checking card headers…":contextReady()?"Ready":"Complete required fields"}</span><button type="button" onClick={()=>{setExpectedContext(current=>({...current,bookDate:'',cardShift:''}));setWorkflowTab('review')}}>Cancel</button></fieldset></section>}
 {!reviewPage&&options&&!canSelectSite&&!accountSite&&<p className="scan-warning" role="status">No single site is assigned to this admin ID in Pulse. Update the Pulse user master to enable scanning and uploading.</p>}
 {contextMissing&&<p className="scan-warning" role="status">Choose the card date, site and shift in Scan setup before saving or downloading.{reviewPage&&<button type="button" onClick={()=>navigateReview(false)}>Open Scan setup</button>}</p>}{contextChanged&&!contextMissing&&<p className="scan-warning" role="status">Scan setup differs from this entry. Upload or scan a new entry for the selected date, site and shift.</p>}{contextSaving&&<p role="status">Checking cards against Scan setup…</p>}{mismatchListOpen&&<div id="scan-mismatch-list">{contextGate?.mismatches.length>0&&!contextGate.context.cancelled?<ScanBatchMismatchDialog gate={contextGate} busy={busy||dirty||contextGate.waiting||uploading||scannerBusy||!contextGate.mismatches.length} error={error} onDiscard={()=>resolveContext('discard')} onCancel={()=>resolveContext('cancel')}/>:<p role="status">No mismatch cards to review.</p>}</div>}
 {contextGate?.context.cancelled&&!reviewPage&&<p className="scan-warning" role="status">Batch cancelled. Start a new scan or upload.</p>}
 {fleetCards.length>0&&<section className="scan-fleet-review-banner" role="status"><strong>Equipment missing or not at this site · {fleetCards.length} card(s) on hold.</strong> Delete the card or process its pending transfer in Pulse, then recheck. <button type="button" disabled={busy||dirty} onClick={()=>setFleetOpenId((fleetCards.find(row=>row.id===selected)||fleetCards[0]).id)}>Equipment review</button></section>}

 {cards.some(card=>card.raw_fields?.fleetRejection)&&<details className="scan-fleet-rejection-details"><summary>Show fresh-upload details ({cards.filter(card=>card.raw_fields?.fleetRejection).length})</summary><section className="scan-error"><strong>Pulse fleet check: fresh upload required</strong><ul>{cards.filter(card=>card.raw_fields?.fleetRejection).map(card=><li key={card.id}>Card {card.ordinal} · {card.filename}: {card.raw_fields.fleetRejection.message}</li>)}</ul></section></details>}
 {aliasOpen&&batch&&<ScanAliasMismatchDialog session={session} batchLabel={[batch.name||batch.id.slice(0,8),contextGate?.context?.bookDate,contextGate?.context?.location,contextGate?.context?.cardShift?'Shift '+contextGate.context.cardShift:'',cards.length+' card(s)'].filter(Boolean).join(' · ')} data={aliasData} busy={aliasBusy||busy} error={aliasError} approver={aliasSettings?.approver||null} approverTelegramLinked={aliasSettings?aliasSettings.approverTelegramLinked:true} skippedPairs={aliasSkipped} skippedCategories={aliasSkippedCategories} onPair={pairAlias} onApproved={aliasApproved} onSkipPair={key=>setAliasSkipped(s=>new Set([...s,key]))} onSkipCategory={id=>setAliasSkippedCategories(s=>new Set([...s,id]))} onRefresh={()=>refreshAliasMismatches(batch.id)} onClose={()=>setAliasOpen(false)}/>}
 {caliberDialogCard&&!fleetDialogCard&&<ApplicationErrorBoundary compact resetKey={'caliber-'+caliberDialogCard.id} label="The Caliber ID check could not be displayed. The card stays without a driver until one is chosen." onDismiss={()=>closeCaliberDialog()}><ScanCaliberCheckDialog key={caliberDialogCard.id} card={caliberDialogCard} kind={kind} line={caliberHoldMessage(caliberDialogCard.raw_fields,kind,caliberDialogCard.draft?.location||draft.location)} onCheck={()=>closeCaliberDialog(true)} onClose={()=>closeCaliberDialog()}/></ApplicationErrorBoundary>}
 {fleetDialogCard&&<ApplicationErrorBoundary compact resetKey={fleetDialogCard.id} label="The equipment review could not be displayed. The card stays on hold; the Equipment review button reopens it." onDismiss={()=>{setFleetOpenId('');setFleetDismissed(keys=>new Set([...keys,fleetReviewKey(fleetDialogCard)]))}}><ScanEquipmentReviewDialog key={fleetDialogCard.id} card={fleetDialogCard} busy={fleetBusy} error={error} onClose={()=>closeFleetDialog(fleetDialogCard)} onDelete={()=>resolveFleet(fleetDialogCard,'delete')} onReject={()=>resolveFleet(fleetDialogCard,'reject')} onTransfer={()=>resolveFleet(fleetDialogCard,'transfer-pending')} onRecheck={()=>resolveFleet(fleetDialogCard,'recheck')} onReview={()=>reviewFleetCard(fleetDialogCard)}/></ApplicationErrorBoundary>}
 {!reviewPage&&<div className="scan-workflow-row"><div className="scan-review-tabs"><button type="button" aria-expanded={fleetListOpen} aria-controls="scan-fleet-review-list" onClick={()=>setFleetListOpen(open=>!open)}>Review ({fleetCards.length+fleetErrorCards.length})</button><button type="button" aria-expanded={mismatchListOpen} aria-controls="scan-mismatch-list" onClick={()=>setMismatchListOpen(open=>!open)}>Mismatch cards ({contextGate?.mismatches.length||0})</button><button type="button" disabled={!batch?.id} onClick={()=>{setAliasSkipped(new Set());setAliasSkippedCategories(new Set());void refreshAliasMismatches(batch.id);setAliasOpen(true);}}>Equipment mapping ({aliasPending})</button></div><div className="scan-workflow-actions"><nav className="scan-workflow-tabs" aria-label="Scanning workflow"><button type="button" className="scan-delete-card" disabled={busy} onClick={()=>setPdfDeleteOpen(true)}><Trash2 size={15}/>Delete PDF</button><button className={workflowTab==='scan'?'selected':''} aria-pressed={workflowTab==='scan'} disabled={busy||dirty||scannerBusy||!contextReady()||awaitingContext||contextSaving} onClick={()=>setWorkflowTab('scan')}>Scan</button>{kind==='vehicle'&&<button type="button" disabled={busy||dirty||scannerBusy||pending.length>0||!batch?.id||!contextReady()||contextBlocked||Boolean(contextGate?.context.cancelled)} title="Add cards only when card date, site and shift match this batch" onClick={()=>{addonUploadRef.current=!vlbBatch||lmv;input.current.click()}}>Addon</button>}{[['upload','Upload files'],['review','Matching cards']].map(([id,label])=><button key={id} className={workflowTab===id?'selected':''} aria-pressed={workflowTab===id} disabled={busy||dirty||scannerBusy||(id==='upload'&&(!contextReady()||awaitingContext||contextSaving))} onClick={()=>setWorkflowTab(id)}>{label}</button>)}{batch&&<button disabled={busy||dirty||pending.length>0} onClick={async()=>{setBusy(true);setError('');try{const r=await api('/api/scan-batches/'+batch.id+'/reextract',{method:'POST',body:'{}'});setNotice(r.queued+' unsaved card(s) queued for improved handwriting extraction. Existing manual corrections are retained.');await load(batch.id);}catch(e){setError(e.message)}finally{setBusy(false)}}}>Re-read unsaved cards</button>}</nav>{(uploading||pending.length>0)&&<button type="button" className="scan-abort" onClick={abortUpload}>Abort</button>}</div></div>}{pdfDeleteOpen&&<dialog open className="scan-card-deletion-dialog scan-pdf-deletion-dialog" aria-labelledby="scan-pdf-deletion-title"><header><div><small>{kind==='vehicle'?'VLB · Trip cards':'ELB · Job cards'}</small><h2 id="scan-pdf-deletion-title">Delete one uploaded PDF</h2></div><button type="button" onClick={()=>setPdfDeleteOpen(false)}>× Close</button></header><div className="scan-card-deletion-content"><p>Choose the wrong PDF. It and its saved or unsaved cards will be deleted permanently. Other PDFs stay unchanged.</p>{!pdfGroups.length&&<p role="status">No uploaded PDF is available to delete.</p>}<ul>{pdfGroups.map(group=><li key={group.name}><span><strong>{group.name}</strong><small>{group.cards.length} card{group.cards.length===1?'':'s'}</small></span><button type="button" className="scan-delete-card" onClick={()=>{setPdfDeleteOpen(false);deleteReviewCards(group.cards,{permanentPdf:true})}}>Delete permanently</button></li>)}</ul></div><footer><button type="button" onClick={()=>setPdfDeleteOpen(false)}>Cancel</button></footer></dialog>}{fleetListOpen&&<section id="scan-fleet-review-list" className="scan-fleet-review-banner" aria-label="Cards needing equipment review">{!fleetCards.length&&!fleetErrorCards.length&&<p>No equipment cards need review.</p>}<strong>Equipment site review · {fleetCards.length+fleetErrorCards.length} card(s) on hold</strong>{[...fleetCards,...fleetErrorCards].map(card=><div key={card.id}>Card {card.ordinal}: {card.raw_fields.fleetReview.error||card.raw_fields.fleetReview.issues.map(issue=>issue.door).join(', ')} · {card.raw_fields.fleetReview.decision==='transfer-pending'?'Existing transfer pending in Pulse':'Decision needed'} <button type="button" disabled={busy||dirty} onClick={()=>{setFleetListOpen(false);reviewFleetCard(card)}}>Review card</button> {card.raw_fields.fleetReview.issues.length>0&&<button disabled={busy||dirty} onClick={()=>setFleetOpenId(card.id)}>Equipment review</button>}<button disabled={busy||dirty} onClick={()=>resolveFleet(card,'recheck')}>Recheck Pulse</button><button disabled={busy||dirty} onClick={()=>resolveFleet(card,'delete')}>Delete this card</button></div>)}</section>}
 <input ref={input} type="file" accept={SCAN_UPLOAD_ACCEPT} multiple hidden onChange={upload}/>
 {!reviewPage&&<>{storage?.localDrafts&&<p className="scan-local-note">Local preview · Drafts, original scans and saved records stay on this PC. Azure upload is disabled.</p>}<div className="scan-input-panels"><div className="scan-scanner-card" inert={workflowTab!=='scan'||busy||dirty||!contextReady()||awaitingContext||contextSaving} aria-disabled={workflowTab!=='scan'||busy||dirty||!contextReady()||awaitingContext||contextSaving}><LocalScannerPanel disabled={workflowTab!=='scan'||busy||dirty||!contextReady()||awaitingContext||contextSaving} onBusyChange={setScannerBusy} expectedContext={scanContext} kind={kind} token={token} onBatch={id=>{void selectBatch(id)}} onComplete={()=>setWorkflowTab('review')}/ ></div><section className="scan-upload-panel scan-input-card" inert={workflowTab!=='upload'||busy||dirty||scannerBusy||!contextReady()||awaitingContext||contextSaving} aria-disabled={workflowTab!=='upload'||busy||dirty||scannerBusy||!contextReady()||awaitingContext||contextSaving}><div className="scan-input-copy"><h2>Upload cards</h2><p>Choose saved PDFs or card images.</p></div><button onClick={()=>input.current.click()} disabled={workflowTab!=='upload'||busy||dirty||scannerBusy||!contextReady()||awaitingContext||contextSaving}>Choose scan files</button></section></div>
 {batch&&<p aria-label="Batch name" className={uploading||pending.length>0?'scan-batch-progress-active':undefined} style={{overflowWrap:'anywhere'}}><strong>Batch name:</strong> {batch.name}</p>}
</>}
{(uploading||uploadTotal>0)&&<div className="scan-upload-status" aria-live="polite">
 {uploading&&<ScanUploadTimer started={uploadStarted.current}/>}
 <div className="scan-upload-count" role="status">
  {uploadStopped?'Upload stopped':uploading?'Uploading':'Upload complete'} · Uploaded: {uploadSent-matchedUploadCount}/{uploadTotal||'…'}
  {matchedUploadCount>0&&' · '+matchedUploadCount+' already matched'}
  {uploadTotal>0&&<> · Extracted: {uploadExtraction.extracted}/{uploadTotal}
   {uploadExtraction.failed>0&&' · '+uploadExtraction.failed+' extraction failed'}
   {uploadExtraction.skipped>0&&' · '+uploadExtraction.skipped+' skipped'}
  </>}
 </div>
 </div>}
 {!reviewPage&&!pending.length&&cards.some(row=>row.validationPending)&&<ScanCorrectionStatus working='Verifying equipment assignments in Pulse…'/>}{autoSaveError&&(!autoSaveError.batchId||autoSaveError.batchId===batch?.id)&&<div role={autoSaveError.retryAt?"status":"alert"} className="scan-error"><strong>{autoSaveError.retryAt?"Automatic saving is waiting at card ":"Not saved automatically: card "}{autoSaveError.ordinal}.</strong> {autoSaveError.message}{autoSaveError.retryAt?'':' The other cards keep saving; correct this card under Needs attention.'}{reviewPage&&autoSaveError.id&&autoSaveError.id!==selected&&filtered.some(row=>row.id===autoSaveError.id)&&<> <button disabled={busy||dirty} onClick={()=>moveReview(autoSaveError.id)}>Open card {autoSaveError.ordinal}</button></>}{autoSaveFailures.current.size>1?' · '+autoSaveFailures.current.size+' cards were refused; each one is listed under Needs attention with its reason.':''} <button disabled={busy} onClick={()=>{autoSavePaused.current=false;autoSaveAttempts.current.clear();autoSaveFailures.current.clear();setFailureTick(n=>n+1);setAutoSaveError(null);setSaveTick(n=>n+1)}}>Retry automatic save</button></div>}{reader?.outage&&readerOutageMessage(reader.outage)&&<div role="alert" className="scan-error scan-reader-outage" data-testid="scan-reader-outage"><strong>{readerOutageMessage(reader.outage)}</strong></div>}{!reviewPage&&!uploadTotal&&<ScanExtractionStatus batchId={batch?.id} pending={pending.length} total={cards.length} uploading={uploading} failed={cards.filter(card=>card.status==='error').length} reading={cards.filter(card=>card.status==='reading').length}/>}{refreshNotice&&<div role="status" className="scan-refresh-notice">{scanScreenErrorText(refreshNotice)}</div>}{connectionError&&<div role="status" className="scan-error">{scanScreenErrorText(connectionError)}</div>}{error&&<div role="alert" className="scan-error">{scanScreenErrorText(error)}</div>}{notice&&!correctionOpen&&<div role="status" className="scan-success">{notice}</div>}
 {!reviewPage&&<>
 {archiveResult&&<section className="scan-results"><h2>Scan folder archive</h2>{archiveResult.status==='saved'?<><p>Original scans and final values saved {archiveResult.target==='azure'?'on Azure':'locally'}. {archiveResult.target!=='azure'&&'Azure upload disabled.'}</p>{archiveResult.folders.map(folder=><p key={folder}>{folder}</p>)}</>:archiveResult.status==='pending'?<><p>{archiveResult.message}</p><button disabled={busy} onClick={async()=>{setBusy(true);try{setArchiveResult(await api('/api/scan-batches/'+batch.id+'/archive',{method:'POST',body:'{}'}))}catch(e){setError(e.message)}finally{setBusy(false)}}}>Retry folder archive</button></>:<p>Folder archiving is not configured.</p>}</section>}
 <div ref={scanEntryReportRef}><ApplicationErrorBoundary compact resetKey={batch?.id} label="The batch report could not be displayed. The cards are unaffected."><ScanBatchReport showEditActions={lmv} onEditSaved={lmv?target=>{const record=savedScanRecord(target);if(record)setSavedCardEdit({record,batchId:target.batch_id})}:undefined} onDeleteSaved={lmv&&isMisAdministrator(session)?deleteSavedLmv:undefined} onAbortCards={abortReviewCards} selectionDisabled={dirty||savingRef.current||(busy&&!uploading)||Boolean(abortTargets)} onAbort={abortUpload} abortDisabled={(!uploading&&!pending.length)||(!uploading&&busy)||savingRef.current} onDeleteCards={deleteReviewCards} onDeleteCard={deleteReviewCard} actionsDisabled={busy||dirty||savingRef.current||Boolean(abortTargets)} reviewDisabled={busy||dirty} onReviewCard={id=>{if(busy||dirty)return;selectedRevision.current=null;setSelected(id);const target=cards.find(row=>row.id===id);navigateReview(true,target?.status==='posted'?'orange':target?.status==='rejected'?'red':'all');const url=new URL(window.location.href);url.searchParams.set('card',id);window.history.replaceState(null,'',url.pathname+url.search+url.hash);}} contextBlocked={contextBlocked} ReportSection={ReportSection} batch={batch} cards={cards} duplicates={duplicates} token={token} options={options}/></ApplicationErrorBoundary></div>

 {!reviewPage&&vlbBatch&&kind==='vehicle'&&<p className="scan-entry-total" role="status" aria-label="Total cards in this batch"><span><strong>{lmv?'Total cards in this batch:':'Saved to log book:'}</strong> {lmv?<strong>{batchCardTotal} scan cards</strong>:batchCardSummary?<><strong>{batchCardSummary.entry_count}</strong> cards · Manual: {batchCardSummary.manual_count} · Scan/PDF: {batchCardSummary.scan_count}{batchCardTotal>0&&batchCardTotal>=batchCardSummary.scan_count?' of '+batchCardTotal+' scanned':''}</>:'Loading current batch total…'}</span></p>}
 {!reviewPage&&vlbBatch&&batchCardCounts.length>0&&<p className="scan-entry-breakdown"><span><strong>Scan entries:</strong> {batchCardCounts.map(entry=>entry.label+' ('+entry.count+')').join(' + ')} = <strong>{batchCardTotal} scan card{batchCardTotal===1?'':'s'}</strong></span><strong className="scan-entry-trip-total">Total Trips: {batchTripTotal}</strong></p>}
 </>}
 <div className={showDetails?"scan-workspace scan-workspace-groups"+(reviewPage?" scan-review-workspace":""):"scan-workspace scan-status-overview"}>{!reviewPage&&vlbBatch&&visibleScanEntries.length>0&&<div><TableSmartPrint row title={['Scan entries for this batch',vlbBatch.name].filter(Boolean).join(' · ')} rows={visibleScanEntries} columns={[{key:'entry',label:'Scan entry',value:entry=>entry.name||'—'},{key:'cards',label:'Cards',value:entry=>describeScanEntry(entry,entry.id===batch?.id&&cards.length?groupSummary:null)+(entryCancelled(entry)?' · cancelled':'')}]}/><nav className="scan-entry-list" aria-label="Scan entries for this batch"><h2>Scan entries for this batch</h2>{visibleScanEntries.map(entry=><div key={entry.id} className="scan-entry-actions"><button type="button" disabled={busy||dirty||uploading} aria-pressed={entry.id===(openingEntry||batch?.id)} aria-busy={entry.id===openingEntry} onClick={()=>{if(entry.id!==openingOrOpenEntry(openRef,batch?.id))void selectBatch(entry.id)}}><strong>{entry.name}</strong><span>{describeScanEntry(entry,entry.id===batch?.id&&cards.length?groupSummary:null)}{entryCancelled(entry)?' · cancelled':''}{entry.id===openingEntry?' · Opening…':''}</span></button>{lmv&&<><button type="button" disabled={busy||dirty||uploading||scannerBusy} aria-label={'Edit scan entry '+entry.name} onClick={()=>void manageScanEntry(entry,'edit')}>Edit</button><button type="button" className="scan-delete-entry" disabled={busy||dirty||uploading||scannerBusy} aria-label={'Delete scan batch '+entry.name} onClick={()=>void manageScanEntry(entry,'delete')}>Delete scan batch</button></>}{!lmv&&kind==='vehicle'&&<button type="button" className="scan-delete-entry" disabled={busy||dirty||uploading||scannerBusy} aria-label={'Delete sub-batch '+entry.name} onClick={()=>void manageScanEntry(entry,'delete')}>Delete sub-batch</button>}</div>)}</nav></div>}{!reviewPage&&<nav className="scan-card-groups" aria-label="Card status filters"><h2>Card status</h2>{saveSummary&&<p className="scan-save-summary" role="status">{saveSummary}{dirty&&card&&kind==='vehicle'&&<> <button type="button" disabled={busy} onClick={()=>navigateReview(true)}>Open card {card.ordinal} corrections</button></>}</p>}<button disabled={busy||dirty} aria-pressed={groupFilter==='all'} onClick={()=>chooseGroup('all')}>All cards <strong>{cards.length}/{cards.length}</strong></button>{CARD_GROUPS.map(group=><button key={group.id} className={'scan-group-button scan-group-'+group.id} disabled={busy||dirty} aria-pressed={groupFilter===group.id} title={group.id==='orange'?undefined:'Right-click to reject all cards in this group for manual entry'} onClick={()=>chooseGroup(group.id)} onContextMenu={group.id==='orange'?undefined:event=>openGroupMenu(event,group)}><span className={'scan-group-dot '+group.id} aria-hidden="true"/><span>{group.label}<strong>{groupSummary[group.id]}/{cards.length}</strong><small>{group.id==='orange'&&groupSummary.orange>0?groupSummary.saved+' saved'+(groupSummary.waiting>0?' · '+groupSummary.waiting+' waiting to save':''):group.description}</small></span></button>)}<button type="button" className="scan-group-button" disabled={busy||dirty||!savedAutomatically} onClick={()=>navigateReview(true,'auto-saved')}>Auto-saved cards<strong>{savedAutomatically}/{cards.length}</strong></button>{groupMenu&&<><div className="scan-group-menu-backdrop" onClick={()=>setGroupMenu(null)} onContextMenu={event=>{event.preventDefault();setGroupMenu(null)}}/><div className="scan-group-menu" role="menu" aria-label={'Actions for '+groupMenu.label} style={{left:groupMenu.x,top:groupMenu.y}}><button type="button" role="menuitem" className="scan-group-menu-reject" disabled={busy||!groupMenu.count} onClick={rejectGroup}>Reject all {groupMenu.count} card(s) in "{groupMenu.label}"</button><small>Rejected cards are entered manually. Saved cards are not changed.</small><button type="button" role="menuitem" onClick={()=>setGroupMenu(null)}>Cancel</button></div></>}{duplicates.length>0&&<button className="scan-group-button scan-group-duplicate" disabled={busy||dirty} aria-pressed={groupFilter==='duplicate'} onClick={()=>{setGroupFilter('duplicate');setFilter('all');setError('')}}><span className="scan-group-dot duplicate" aria-hidden="true"/><span>Duplicates<strong>{duplicates.length}/{cards.length+duplicates.length}</strong><small>Same card already in another entry · skipped</small></span></button>}{groupSummary.pending>0&&<ScanExtractionLine batchId={batch?.id} pending={groupSummary.pending} reading={cards.filter(c=>c.status==='reading').length} total={cards.length}/>}</nav>}{!reviewPage&&errorReasons.length>0&&<div className={(errorReasons.some(row=>row.account)?'scan-error':'scan-warning')+' scan-error-reasons'} role="status" data-testid="scan-error-reasons"><strong>Why {errorReasons.reduce((total,row)=>total+row.count,0)} card(s) are under Error</strong><ul>{errorReasons.map(row=><li key={row.reason}>{row.count} card(s): {row.reason}</li>)}</ul></div>}{!reviewPage&&kind==='vehicle'&&fleetReconciliation&&<details className="scan-fleet-reconciliation"><summary>Site fleet · VLB / LMV / ELB, breakdown and idle details</summary>{fleetReconciliation}</details>}{!reviewPage&&groupFilter==='duplicate'&&<ApplicationErrorBoundary compact resetKey={batch?.id} label="The duplicates list could not be displayed. Skipped cards are kept on the server." onDismiss={()=>setGroupFilter('all')}><ScanDuplicateList duplicates={duplicates} token={token} disabled={busy||dirty} onOpenOriginal={original=>{if(original.batchId&&original.batchId!==batch?.id)void selectBatch(original.batchId);}} onRestore={async row=>{setBusy(true);setError('');try{await api('/api/scan-cards/'+row.id+'/restore-duplicate',{method:'POST',body:'{}'});setNotice('Card '+row.ordinal+' will be read as a new card.');await load(batch.id);await list();if(duplicates.length<=1)setGroupFilter('all');}catch(e){setError(e.message)}finally{setBusy(false)}}}/></ApplicationErrorBoundary>}{showDetails&&<>{!reviewPage&&<div className="scan-card-list" aria-label="Cards in batch">{filtered.map(c=><button key={c.id} disabled={busy||dirty} className={c.id===selected?'selected':''} onClick={()=>{setSelected(c.id);selectedRevision.current=null;setError('')}}><strong><span className={'scan-group-dot '+cardReviewGroup(c,kind,options,contextGate?.context)} aria-hidden="true"/>Card {scanReviewPosition(numberedCards,c.id)}</strong><small>{c.filename}</small><span className={'scan-status '+c.status}>{scanCardStatus(c,reader?.provider)}</span>{c.checks?.errors?.length>0&&<small>{c.checks.errors.length} issue(s)</small>}{c.book_no&&<small>{c.book_no}</small>}</button>)}{!filtered.length&&<p>{cards.length?'No cards in this group.':'Upload a scanned PDF or images to begin.'}</p>}</div>}
 {card&&filtered.some(c=>c.id===card.id)?<div className={"scan-selected-card"+(reviewPage&&expandedScan?" scan-source-expanded":"")} aria-label="Selected card details" onKeyDown={advanceScanEntryField}>
 {correctionOpen&&<ScanRequestCorrection key={card.id} api={api} token={session.token} kind={lmv?'lmv':kind} draft={draft} messages={[...(card.checks?.errors||[]),...(card.checks?.warnings||[])]} currentLabel={cardPosition?'Card '+cardPosition:'The card under review'} scanCardId={card.id} onClose={()=>setCorrectionFor('')} onSaved={saved=>{setCorrectionFor('');setError('');setCorrectionRevision(n=>n+1);setNotice(saved.book_no+' was corrected. The checks of this card are run again.');if(batch)void load(batch.id).catch(e=>setError(e.message));}}/>}
 <div className="scan-draft" hidden={correctionOpen}><div className="scan-draft-sheet"><div className="scan-draft-heading">{cardPosition&&<h2>Card {cardPosition}</h2>}<div className="scan-review-heading-row"><h2>{card?.status==='posted'?'Saved card':reviewWorking?'Card review':reviewComplete&&!contextBlocked?(awaitsSaveConfirmation(card)?'Corrected card · check and save':'Ready for automatic saving'):correctionView?'Complete missing or flagged fields':'Review all card values'}</h2>{canRequestCorrection&&<button type="button" className="scan-request-correction-button" disabled={busy} onClick={()=>setCorrectionFor(card.id)}>Request correction</button>}{card&&<button type="button" onClick={()=>setShowAll(value=>!value)}>{showAll?'Show only fields needing input':'Show all values'}</button>}{editableSavedCard&&<button type="button" disabled={busy||dirty} onClick={()=>setSavedCardEdit({record:editableSavedCard,batchId:card.batch_id,scanId:lmv?null:card.id})}>Edit saved card</button>}</div>{fullCardView&&card?.review_note&&<details><summary>Original reader note</summary><p>{card.review_note}</p></details>}{card?.error&&<p className="scan-error">{card.error}</p>}{card?.status==='posted'&&<p className="scan-success">Saved as {card.book_no}</p>}
 {recoveryIssues.length>0&&<section className="scan-warning" data-testid="scan-response-recovery"><strong>Extraction needs checking</strong><ul>{recoveryIssues.map((issue,i)=><li key={i}>{issue}</li>)}</ul><label><input type="checkbox" disabled={readonly||busy} checked={Boolean(draft.responseRecoveryConfirmed)} onChange={e=>update('responseRecoveryConfirmed',e.target.checked)}/>I checked these issues against the original scan and corrected the affected fields and trip numbers.</label></section>}
 {transferNote&&<p className="scan-warning" role="status">{transferNote}</p>}
 {draft&&<MeterFaultApproval api={api} card={draft} bookKind={lmv?'lmv':kind} approvalId={draft.meterFaultApprovalId||''} onApproved={(id,approval)=>{update('meterFaultApprovalId',id);update('meterFaultMeters',approval?.meters||[]);}} disabled={!reviewActionable}/>}
 {draft&&card?.status!=='posted'&&<ScanMeterGap token={session.token} kind={lmv?'lmv':kind} draft={draft} update={update} key={correctionRevision} disabled={!reviewActionable}/>}
 <ScanCorrectionStatus errors={reviewRequired} warnings={reviewActionable?focusedScanMessages(reviewWarnings.filter(message=>!blockingReviewWarnings.includes(message)),groupFilter):[]} status={focusedIssue&&autosaveStatus.startsWith('Draft save unconfirmed')?'Corrections could not be saved. Full card validation still applies.':autosaveStatus} dirty={dirty} working={reviewWorking} actions={reviewActionable&&!focusedIssue&&bdFallbackMissing&&!readonly?<><button type="button" disabled={pulseHoursLoading} onClick={retryCardHours}>{pulseHoursLoading?'Checking Pulse…':'Retry Pulse lookup'}</button>{pulseHoursSiteMismatch(pulseHoursError)&&fleetCards.some(row=>row.id===card.id)&&<button type="button" disabled={busy||dirty} onClick={()=>setFleetOpenId(card.id)}>Equipment review</button>}</>:null}/>{dirty&&<p className="scan-warning">{reviewPage&&reviewCompact?'Unsaved corrections. ':'You have unsaved corrections. Save or discard them before switching cards or uploading the approved batch. '}<button disabled={Boolean(savingRef.current)} onClick={()=>{try{localStorage.removeItem(draftKey(card.id))}catch{}const baseline=editableDraft(card);editRevision.current=card.revision;editBaseline.current=baseline;selectedRevision.current=card.id+':'+card.revision;setDraft(baseline);setAutosaveStatus('');setDirty(false);setChecked(false)}}>Discard corrections</button></p>}</div>{kind==='vehicle'&&(readonly||busy||autoSaving?.id===card?.id)&&tripPageTabs}<fieldset id="scan-entry-fields" disabled={readonly||busy||autoSaving?.id===card?.id}><div className="scan-fields scan-card-fields"><div data-review-section="summary" className="scan-review-doc-meta" hidden={!reviewPage||!reviewCompact}><strong>{kind==='vehicle'?'VLB':'ELB'} · Book NO {card?.book_no?'':'(preview)'}:</strong><span>{card?.book_no||previewBookNumber(kind,draft,scanBookPreviewSequence(kind,options,cards,card,draft),options?.shifts.find(s=>s.id===String(draft.shiftId))?.name)}</span></div><label data-review-section="metadata" className="scan-doc-type" hidden={correctionView}><span>Doc type</span><input readOnly value={kind==='vehicle'?'VLB':'Equipment Log Book'}/></label><label data-review-section="metadata" className="scan-book-number" hidden={correctionView||(reviewPage&&reviewCompact)}><span>Book NO {card?.book_no?'':'(preview)'}</span><input readOnly value={card?.book_no||previewBookNumber(kind,draft,scanBookPreviewSequence(kind,options,cards,card,draft),options?.shifts.find(s=>s.id===String(draft.shiftId))?.name)}/><small>{reviewPage&&reviewCompact?'Assigned on save.':<>Preview only; final number is assigned when approved cards are saved. {kind==='vehicle'?'VLB_S/DDTH-MMMYY/{S1|S2|S3|D|N}/001':'CAL/ELB/DD-MM-YY/001'}</>}</small></label><label data-review-section="details" hidden={!visibleField('employeeId')}><span>Caliber ID</span><EmployeeIdLookup scanMode location={draft.location} bookDate={draft.bookDate||''} card={{batchId:card?.batch_id,cardId:card?.id,door:draft.doorText,cardNo:kind==='vehicle'?draft.aFormNo:draft.jobCardNo}} refreshFirst={['unknown','not-listed','left'].includes(card?.raw_fields?.caliberCheck?.reason)&&!draft.employeeId} key={card?.id} role={kind==='vehicle'?'driver':'operator'} token={token} caliberId={options?.employees.find(r=>r.id===String(draft.employeeId))?.caliberId||''} suggestedId={card?.raw_fields?.caliberCheck?.reason==='readings-differ'?'':card?.raw_fields?.employeeCode||''} aForm={kind==='vehicle'?draft.aFormNo||'':''} disabled={readonly||busy} onResolved={async employee=>{const resolvingCard=card?.id;const refreshed=await api(optionsUrl);if(!resolvingCard||selectedCardRef.current!==resolvingCard)return;setOptions(refreshed);if(String(draftRef.current.employeeId)!==String(employee.id))update('employeeId',employee.id);setNotice(employee.moved?employee.name+' · '+employee.caliberId+' moved from '+employee.moved.from+' to '+employee.moved.to+' from '+String(employee.moved.fromDate).split('-').reverse().join('-')+'. Save corrections after checking.':'Employee Master match: '+employee.name+' · '+employee.caliberId+'. Save corrections after checking.');}}/></label>{fields.filter(([k])=>k==='replacementKmr'?kind==='vehicle'&&kmrMeterReplaced(draft,lmv?'lmv':kind):k==='replacementHmr'?kind==='vehicle'&&hmrMeterReplaced(draft):kind==='vehicle'||!['openingKmr','closingKmr','cardShift'].includes(k)).map(([key,baseLabel,fieldType])=>{const type=lmv&&key==='shiftHours'?'number':fieldType;const label=key==='employeeId'?(kind==='vehicle'?'Driver':'Operator'):baseLabel;return <React.Fragment key={key}><label data-review-section={scanReviewFieldSection(key)} hidden={!(key==='replacementKmr'&&!focusedIssue)&&!visibleField(key)} data-field={key} className={fieldClass(key)} title={fieldIssues[key]||undefined}><span title={label}>{compactLogBookLabel(label)}</span>{['text','date','number'].includes(type)?<input aria-label={label} aria-invalid={Boolean(fieldIssues[key])} type={type} min={type==='number'&&!/^(opening|closing)(Hmr|Kmr)$/.test(key)?0:undefined} step={type==='number'?(lmv&&key==='shiftHours'?'any':'0.001'):undefined} value={draft[key]??''} onChange={e=>update(key,e.target.value)}/>:<SmartSelect searchable showOverflowValue={type==='shift'?true:undefined} disabled={readonly||busy||(lmv&&key==='cardShift')} aria-label={label} aria-invalid={Boolean(fieldIssues[key])} value={draft[key]??''} onChange={e=>{if(key==='location'){setDraft(d=>({...d,location:card?.raw_fields?.tripLocationRuleVersion===1?tripCardLocation(e.target.value):e.target.value,assetId:'',employeeId:'',shiftId:'',workOrderId:'',manualBreakdownHours:''}));setChecked(false);setDirty(true)}else update(key,e.target.value)}}><option value="">Select {label.toLowerCase()}</option>{choices(type).map(r=><option key={r.id} value={r.id}>{r.label}</option>)}</SmartSelect>}{key==='workOrderId'&&matchingWorkOrders(options?.workOrders||[],draft.location,draft.bookDate).length>1&&<small className="scan-field-message">Work order defaults to the latest for this location/date. Verify the selected contract.</small>}{key==='doorText'&&cardMachineHint(draft.doorText,kind)&&<small>{cardMachineHint(draft.doorText,kind)}</small>}{fieldIssues[key]&&<small className="scan-field-message" title={fieldIssues[key]}>{reviewPage&&reviewCompact?scanReviewHelp(fieldIssues[key]):fieldIssues[key]}</small>}{suggestions[key]?.value&&<button type="button" className="scan-suggestion" disabled={readonly||busy} onClick={()=>{update(key,suggestions[key].value);setNotice('Door set to '+suggestions[key].value+'. Check it against the scan, then save.');}}>Use {suggestions[key].value}<small>{suggestions[key].reason}</small></button>}</label>{key==='closingKmr'&&kind==='vehicle'&&scanIssueFieldVisible(groupFilter,'closingKmr')&&(!correctionView||meterLimitIssues.closingKmr)&&<label data-review-section="summary" data-meter-total="kmr" className={meterLimitIssues.closingKmr?'scan-meter-limit':''}><span>{reviewPage&&reviewCompact?'Total KMR':'Total KMR (closing − opening)'}</span><output>{difference(draft.openingKmr,draft.closingKmr)}</output></label>}{key==='closingHmr'&&<label data-review-section="summary" data-meter-total="hmr" hidden={!scanIssueFieldVisible(groupFilter,'closingHmr')||correctionView&&!meterLimitIssues.closingHmr} className={meterLimitIssues.closingHmr?'scan-meter-limit':''}><span>{reviewPage&&reviewCompact?'Total HMR':'Total HMR (closing − opening)'}</span><output>{difference(draft.openingHmr,draft.closingHmr)}</output></label>}</React.Fragment>})}<label data-review-section="details" hidden={!visibleField(kind==='vehicle'?'aFormNo':'jobCardNo')} className={fieldClass(kind==='vehicle'?'aFormNo':'jobCardNo')}><span>{kind==='vehicle'?'Trip card NO':'Job card NO'}</span><input aria-invalid={Boolean(fieldIssues[kind==='vehicle'?'aFormNo':'jobCardNo'])} value={(kind==='vehicle'?draft.aFormNo:draft.jobCardNo)||''} onChange={e=>update(kind==='vehicle'?'aFormNo':'jobCardNo',e.target.value)}/>{fieldIssues[kind==='vehicle'?'aFormNo':'jobCardNo']&&<small className="scan-field-message" title={fieldIssues[kind==='vehicle'?'aFormNo':'jobCardNo']}>{reviewPage&&reviewCompact?scanReviewHelp(fieldIssues[kind==='vehicle'?'aFormNo':'jobCardNo']):fieldIssues[kind==='vehicle'?'aFormNo':'jobCardNo']}</small>}</label>{kind==='vehicle'&&!lmv&&<label data-review-section="details" hidden={!visibleField('aFormNo')&&!draft.tripCardSheet&&!sheetQuestion} className={fieldClass('tripCardSheet')}><span>Trip card sheet</span><input value={draft.tripCardSheet||''} placeholder="1/1" title="NO. OF TRIP CARDS box: which sheet of this trip card this is, for example 2/2 for the second of two sheets" onChange={e=>update('tripCardSheet',e.target.value.trim())}/>{sheetQuestion&&<small className="scan-field-message">Second sheet of a saved card? Enter 2/2 (the NO. OF TRIP CARDS box) and its trips are added to that card.</small>}</label>}<label data-review-section="summary" hidden={correctionView||!reviewPage||!reviewCompact} className="scan-review-remarks"><span>Remarks</span><textarea value={draft.remark||''} onChange={e=>update('remark',e.target.value)}/></label></div>
 {kind==='vehicle'&&
  <div data-review-section="trips" hidden={!fullCardView&&focusedIssue&&issueFocus!=='mws-ted'} className={machineIssues.length>0?'scan-trips scan-trips-recheck':'scan-trips'}>
   <h3>Trip rows · Check all rows from the card</h3>
   <div className="scan-trip-tools">
    <label className="scan-time-entry"><span>Time entry</span><SmartSelect showOverflowValue value={draft.timeMode||'with'} onChange={e=>update('timeMode',e.target.value)}><option value="with">With time</option><option value="without">Without time</option></SmartSelect></label>
    {!correctionView&&draft.cardShift&&draft.trips?.length>0&&<button type="button" onClick={()=>update('trips',draft.trips.map(row=>({...row,loadingTime:tripClockForShift(row.loadingTime,draft.cardShift,options?.shifts.find(s=>String(s.id)===String(draft.shiftId))),unloadingTime:tripClockForShift(row.unloadingTime,draft.cardShift,options?.shifts.find(s=>String(s.id)===String(draft.shiftId)))})))}>Apply selected shift to trip times</button>}
   </div>
   {!readonly&&!busy&&autoSaving?.id!==card?.id&&tripPageTabs}
   {tripRows.map((r,i)=>
    <div className={'scan-trip-row scan-trip-entry'+(draft.timeMode==='without'?' scan-trip-untimed':'')+(correctionView?' scan-trip-correction':'')} key={i} hidden={tripCardForRow(i)!==activeTripPage}>
     <label className="scan-trip-serial"><span title="Printed trip serial number">Tr.Sr.No</span>{recoveryIssues.length>0?<input aria-label={'Tr.Sr.No — printed trip serial number row '+(i+1)} type="number" min="1" max="120" value={r.rowNumber??''} onChange={e=>update('trips',draft.trips.map((row,n)=>n===i?{...row,rowNumber:e.target.value}:row))}/>:<output>{tripSerialNumber(r,i)}</output>}{fieldIssues['trips.'+i+'.rowNumber']&&<small>{fieldIssues['trips.'+i+'.rowNumber']}</small>}</label>
     {[
      ['equipmentName','Loading equipment','text'],
      ...(draft.timeMode==='without'?[]:[['loadingTime','Loading time','time'],['unloadingTime','Unloading time','time']]),
      ['tripCount','Trips','number'],
      ['jobType','Job type / Work Contract','select'],
     ].map(([k,l,t])=>
      <label key={k} data-trip-field={k} className={fieldClass('trips.'+i+'.'+k)}>
       <span title={l}>{compactLogBookLabel(l)}</span>
       {k==='equipmentName'
        ?<SmartSelect
          searchable
          required={tripEquipmentRequired(r,draft.timeMode)}
          disabled={!draft.location}
          aria-invalid={Boolean(fieldIssues['trips.'+i+'.'+k])}
          aria-label={l+' row '+(i+1)}
          data-trip-equipment={i}
          value={tripEquipmentSelectionValue(r,options?.assets||[],draft.location,draft.tripBodyRuleVersion||1)}
          onChange={e=>correctEquipment('trips',i,e.target.value)}
         >
          <option value="">Select equipment registered at {draft.location||'this site'}</option>
          {tripEquipmentOptions.map(asset=>{
           const value=resolvedMachineName(asset);
           return <option key={asset.id} value={String(asset.id)} data-display-label={value}>{loadingEquipmentLabel(asset)}</option>;
          })}
         </SmartSelect>
        :k==='jobType'?<WorkOrderJobSelect row={r} contracts={tripContracts} label={l+' row '+(i+1)} disabled={readonly||busy} onChange={job=>update('trips',draft.trips.map((row,n)=>n===i?{...row,...job}:row))}/>
        :<input aria-invalid={Boolean(fieldIssues['trips.'+i+'.'+k])} aria-label={l+' row '+(i+1)} onKeyDown={k==='tripCount'?e=>continueScanTrip(e,i):undefined} type={t==='time'?'text':t} inputMode={t==='time'?'numeric':undefined} placeholder={t==='time'?'HH:MM':undefined} maxLength={t==='time'?5:undefined} autoComplete={t==='time'?'off':undefined} min={t==='number'?1:undefined} value={r[k]??''} onInput={e=>{const value=t==='time'?manualScanTimeInput(e.currentTarget.value):e.currentTarget.value;update('trips',draft.trips.map((row,n)=>n===i?{...row,[k]:value}:row));}}/>}
       {tripEstimateNote(r,k)&&<small className="scan-field-message"><mark>{tripEstimateNote(r,k)}</mark></small>}
       {k==='equipmentName'&&tripEquipmentRequired(r,draft.timeMode)&&aliasMachineHint(r)?<small className="scan-alias-note" title={aliasMachineHint(r)}>{aliasMachineHint(r)}</small>:k==='equipmentName'&&tripEquipmentRequired(r,draft.timeMode)&&!tripEquipmentSelectionValue(r,options?.assets||[],draft.location,draft.tripBodyRuleVersion||1)&&cardMachineHint(r.equipmentName,r.equipmentNotation?.resolved===r.equipmentName?'equipment':'trip-body')&&<small title={cardMachineHint(r.equipmentName,r.equipmentNotation?.resolved===r.equipmentName?'equipment':'trip-body')}>{cardMachineHint(r.equipmentName,r.equipmentNotation?.resolved===r.equipmentName?'equipment':'trip-body')}</small>}
       {fieldIssues['trips.'+i+'.'+k]&&<small className="scan-field-message" title={fieldIssues['trips.'+i+'.'+k]}>{fieldIssues['trips.'+i+'.'+k]}</small>}
       {suggestions['trips.'+i+'.'+k]?.window&&<small className="scan-time-window">{suggestions['trips.'+i+'.'+k].window.message}</small>}
       {!fieldIssues['trips.'+i+'.'+k]&&draft.timeMode!=='without'&&handoverTimeNote(r,k)&&<small className="scan-handover-note">{handoverTimeNote(r,k)}</small>}
      </label>
     )}
     {draft.timeMode!=='without'&&<label className="scan-trip-gap"><span title="Loading to unloading of this trip, then previous unloading to this loading, in minutes">GAP L→UL / UL→L (min)</span><output>{tripRunGap(r)??'—'} / {interTripGap(draft.trips,i)??'—'}</output></label>}
     <button className="scan-trip-remove" type="button" aria-label={'Remove trip '+(i+1)} onClick={()=>update('trips',draft.trips.filter((_,n)=>n!==i))}><Trash2 size={14}/></button>
    </div>
   )}
   <button type="button" className="scan-add-trip" disabled={tripRows.length===TRIP_CARD_ROWS||tripRows.length>=300} onClick={addScanTrip}><Plus size={14}/>Add trip row</button>
   <button type="button" className="scan-add-trip" disabled={tripRows.length!==TRIP_CARD_ROWS} onClick={addScanTrip}><Plus size={14}/>Add 2nd trip card</button>
   {!draft.trips?.length&&!scanTripsOptional(options?.assets?.find(asset=>String(asset.id)===String(draft.assetId))?.door||draft.doorText)&&<label className="scan-confirm"><input type="checkbox" checked={noTrips} onChange={e=>setNoTrips(e.target.checked)}/>I checked the scan: this card has no trip rows.</label>}
  </div>
 }
 {kind==='vehicle'&&<section data-review-section="summary" hidden={!visibleField('scanMachineSummary')} className={'scan-machine-summary '+fieldClass('scanMachineSummary')+(machineIssues.length?' scan-trips-recheck':'')}><details className="scan-calculated-details" open={!reviewPage||!reviewCompact}><summary>Calculated trips</summary><table hidden={correctionView}><thead><tr><th>Equipment name</th><th>Detail trips</th></tr></thead><tbody>{machineSummary(comparisonDraft.trips||[]).map(row=><tr key={row.equipmentName}><td>{row.equipmentName}</td><td>{row.tripCount}</td></tr>)}</tbody><tfoot><tr><th scope="row">Total trips</th><td>{machineTripTotal(draft.trips||[])}</td></tr></tfoot></table></details><h4>Machine-wise summary</h4>{showAll&&(draft.scanMachineSummarySource==='calculated-from-trips'||draft.trips?.some(r=>r.equipmentSource==='previous-trip-row'))&&<p>Blank equipment cells use the last clear equipment above in consecutive trip rows. Missing summary totals are calculated from those rows. Check the assignments against the original card before approval.</p>}{(draft.scanMachineSummary||[]).map((row,i)=>{
  const assets=options?.assets||[];
  const selected=tripEquipmentSelectionValue(row,assets,draft.location,draft.tripBodyRuleVersion||1);
  const field='scanMachineSummary.'+i+'.equipmentName';
  return <div className="scan-trip-row" key={i}>
   <label><span>Equipment name</span>
    <SmartSelect searchable required disabled={!draft.location}
     aria-label={'Machine-wise summary equipment row '+(i+1)} aria-invalid={Boolean(equipmentValidation.issues[field])}
     value={selected} onChange={e=>correctEquipment('scanMachineSummary',i,e.target.value)}>
     <option value="">Select equipment registered at {draft.location||'this site'}</option>
     {tripEquipmentOptions.map(asset=>{
      const value=resolvedMachineName(asset);
      return <option key={asset.id} value={String(asset.id)} data-display-label={value}>{loadingEquipmentLabel(asset)}</option>;
     })}
    </SmartSelect>
    {!selected&&row.equipmentName&&<small className="scan-field-message" title={'Equipment on draft: '+(row.originalEquipmentName||row.equipmentNotation?.original||row.equipmentName)}>Equipment on draft: {row.originalEquipmentName||row.equipmentNotation?.original||row.equipmentName}</small>}
   </label>
   <label><span>Trips</span><input aria-label={'Machine-wise summary trips row '+(i+1)} type="number" min="1" step="1" value={row.tripCount??''} onChange={e=>update('scanMachineSummary',draft.scanMachineSummary.map((item,index)=>index===i?{...item,tripCount:e.target.value}:item))}/></label>
   <button className="scan-trip-remove" type="button" disabled={readonly||busy} aria-label={'Remove machine-wise summary row '+(i+1)} onClick={()=>update('scanMachineSummary',draft.scanMachineSummary.filter((_,n)=>n!==i))}><Trash2 size={14}/></button>
  </div>;
 })}<button type="button" className="scan-add-trip scan-add-machine" disabled={readonly||busy} onClick={()=>update('scanMachineSummary',[...draft.scanMachineSummary||[],{equipmentName:'',tripCount:''}])}><Plus size={14}/>Add machine row</button>{machineIssues.map(issue=><p key={issue} className="scan-error">{issue}</p>)}</section>}
 {<section data-review-section="summary" hidden={correctionView&&!pulseHoursError&&pulseHours?.breakdownHours!==null} className="scan-machine-summary"><h3>Hours summary</h3><div className="scan-fields"><label>Availability HRS<output>{difference(draft.openingHmr,draft.closingHmr)}</output><small>Closing HMR − opening HMR</small></label><label className={fieldClass('manualBreakdownHours')}>BD HRS<BreakdownHoursField invalid={Boolean(fieldIssues.manualBreakdownHours)} pulse={pulseHours} loading={!bdRefused&&pulseHoursLoading} error={pulseHoursError} ready={Boolean(draft.assetId&&draft.shiftId&&draft.bookDate&&draft.location)} manualValue={draft.manualBreakdownHours} savedValue={card?.saved_data?.breakdownHours} shiftHours={draft.shiftHours} disabled={readonly||busy} readOnly={readonly} onChange={value=>update('manualBreakdownHours',value)}/>{fieldIssues.manualBreakdownHours&&<small className="scan-field-message">{fieldIssues.manualBreakdownHours}</small>}</label><label>Idle HRS<output>{difference(draft.openingHmr,draft.closingHmr)==='—'||![8,12].includes(Number(draft.shiftHours))?'—':idleShiftHours(draft.shiftHours,Number(draft.closingHmr)-Number(draft.openingHmr),pulseHours?.breakdownHours??(readonly?card?.saved_data?.breakdownHours:draft.manualBreakdownHours))?.toFixed(2)}</output><small>Shift hours − working HMR − recorded BD</small></label></div>{pulseHoursError&&<p className="scan-warning">Pulse BD hours unavailable: {pulseHoursError}. You can enter BD hours manually above. <button type="button" onClick={retryCardHours}>Retry Pulse lookup</button></p>}</section>}
 <label hidden={correctionView}>Remarks<textarea value={draft.remark||''} onChange={e=>update('remark',e.target.value)}/></label>{reviewComplete&&!reviewWorking&&!pulseHoursLoading&&!contextBlocked&&card?.status!=='posted'&&!(error&&!dirty)&&<p className="scan-success" role="status">All required values are complete. {awaitsSaveConfirmation(card)?'This card was corrected, so it is not saved automatically. Check the values, then choose '+(reviewPage?'Save & next card':'Save corrections / recheck')+'.':reviewPage&&(kind!=='vehicle'||lmv)?'Choose Save & next card to save and continue.':'This card will save automatically.'}</p>}</fieldset><div className="scan-actions scan-entry-footer">{error&&!dirty&&<p className="scan-error scan-save-refusal">{scanScreenErrorText(error)}</p>}{reviewPage&&<button type="button" disabled={busy||dirty||savingRef.current||!reviewNeighbours.previous} onClick={()=>moveReview(reviewNeighbours.previous?.id)}>Previous</button>}<button disabled={readonly||busy||autoSaving?.id===card?.id||contextBlocked} className={savedCardId===card?.id&&!dirty?'scan-corrections-saved':''} onClick={()=>review('save')}><Save size={15}/>{savedCardId===card?.id&&!dirty?'Corrections saved':reviewPage?'Save & next card':'Save corrections / recheck'}</button><button type="button" disabled={readonly||busy||autoSaving?.id===card?.id||savingRef.current||card?.status==='rejected'} onClick={()=>review('reject')}>Reject card</button><button type="button" className="scan-delete-card" disabled={busy||autoSaving?.id===card?.id||savingRef.current||!isDeletableScanCard(card)} onClick={()=>deleteReviewCard(card)}><Trash2 size={15}/>Delete card</button>{reviewPage&&<button type="button" disabled={busy||dirty||savingRef.current||!reviewNeighbours.next} onClick={()=>moveReview(reviewNeighbours.next?.id)}>Next</button>}</div>{card?.status==='error'&&<button disabled={busy} onClick={async()=>{setBusy(true);setError('');setProgress('Queuing card '+card.ordinal+' for another OCR check…');try{await api('/api/scan-cards/'+card.id+'/retry',{method:'POST',body:'{}'});await load(batch.id)}catch(e){setError(e.message)}finally{setBusy(false);setProgress('')}}}><RefreshCw size={15}/>Retry OCR</button>}</div></div>{originalScan}</div>:reviewPage&&(reviewWorking||pending.length>0)?<ScanCorrectionStatus working={reviewWorking||'Reading and checking '+pending.length+' pending card(s)…'}/>:<p className="scan-review-empty" role="status">{cards.length?(remainingCards.length?'No cards in this status group. Return to card status to choose another group.':'All cards are saved or rejected. No cards remain for review.'):'No cards to review. Return to card status to scan or upload cards.'}</p>}</>}</div>
 {abortTargets&&<ScanCardAbortDialog targets={abortTargets} kind={kind} batchName={batch?.name} onClose={closeAbort} onAbort={confirmSelectedAbort}/>}
 {deletionTargets&&<ScanCardDeletionDialog key={deletionTargets.map(card=>card.id+':'+card.revision).join(',')} otpRequired={permanentPdfDeletion||!batch?.openDeletion} permanent={permanentPdfDeletion} entry={entryDeletion} target={deletionTargets[0]} targets={deletionTargets} kind={kind} batchName={batch?.name} onClose={closeDeletion} onRequest={({reason,approval})=>api('/api/scan-batches/'+deletionTargets[0].batch_id+'/card-deletions/otp',{method:'POST',body:JSON.stringify({cards:scanDeletionSelection(deletionTargets),reason,approval,permanent:permanentPdfDeletion,entry:entryDeletion})})} onDelete={confirmGroupDeletion}/>}
 {deletionTarget&&<ScanCardDeletionDialog key={deletionTarget.id+':'+deletionTarget.revision} otpRequired={false} target={deletionTarget} kind={kind} batchName={batch?.name} onClose={closeDeletion} onRequest={({reason,approval})=>api('/api/scan-cards/'+deletionTarget.id+'/deletion-otp',{method:'POST',body:JSON.stringify({revision:deletionTarget.revision,reason,approval})})} onDelete={confirmCardDeletion}/>}
 </section>;
}

function ScanCardDeletionDialog({otpRequired=true,permanent=false,entry=false,target,targets,kind,batchName,onClose,onRequest,onDelete}){
 const dialog=useRef(null),pending=useRef(false);
 const [reason,setReason]=useState(''),[approved,setApproved]=useState(false),[request,setRequest]=useState(null),[otp,setOtp]=useState(''),[working,setWorking]=useState(false),[error,setError]=useState('');
 const multiple=Boolean(targets),count=targets?.length||1,savedCount=targets?.filter(card=>card.status==='posted').length||0;
 const approval=multiple?scanDeletionApproval(targets)+(entry?' · entire scan entry':''):'Approve deletion of card '+target.id+' revision '+target.revision;
 const dismiss=()=>{if(!pending.current)onClose()};
 useEffect(()=>{const node=dialog.current;if(node&&!node.open)node.showModal();return()=>{if(node?.open)node.close()}},[]);
 const send=async()=>{
  if(pending.current||!reason.trim()||!approved||request)return;
  pending.current=true;setWorking(true);setError('');
  try{const result=await onRequest({reason:reason.trim(),approval});if(!result?.requestId)throw Error('WhatsApp OTP could not be requested. No card was deleted.');setRequest(result)}catch(e){setError(e.message)}finally{pending.current=false;setWorking(false)}
 };
 // "Send the OTP again": a new request takes the place of the one before it (the server allows one a minute), so the earlier OTP no longer works.
 const resend=async()=>{
  if(pending.current||!request)return;
  pending.current=true;setWorking(true);setError('');
  try{const result=await onRequest({reason:reason.trim(),approval});if(!result?.requestId)throw Error('WhatsApp OTP could not be requested. No card was deleted.');setRequest({...result,again:true});setOtp('')}catch(e){setError(e.message)}finally{pending.current=false;setWorking(false)}
 };
 const confirm=async()=>{
  if(pending.current||!reason.trim()||!approved||(otpRequired&&(!request||!/^\d{6}$/.test(otp))))return;
  pending.current=true;setWorking(true);setError('');
  try{await onDelete(otpRequired?{requestId:request.requestId,otp,approval}:{approval,reason:reason.trim(),revision:target.revision})}catch(e){setError(e.message)}finally{pending.current=false;setWorking(false)}
 };
 return <dialog ref={dialog} className="scan-card-deletion-dialog" aria-labelledby="scan-card-deletion-title" onCancel={event=>{event.preventDefault();dismiss()}}>
  <header><div><small>{kind==='vehicle'?'VLB · Trip card':'ELB · Job card'}</small><h2 id="scan-card-deletion-title">{entry?'Delete this sub-batch ('+count+' cards)?':multiple?'Delete '+count+' selected cards?':'Delete card '+target.ordinal+'?'}</h2></div><button type="button" aria-label="Close card deletion" disabled={working} onClick={dismiss}>× Close</button></header>
  <div className="scan-card-deletion-content">
   {multiple&&<div className="scan-group-deletion-preview"><table><thead><tr><th>Card</th><th>Card ID / revision</th><th>File</th><th>Date / location / door</th></tr></thead><tbody>{targets.map(card=><tr key={card.id}><td>{card.ordinal}</td><td>{card.id} · {card.revision}</td><td>{card.filename}</td><td>{[card.draft?.bookDate,card.draft?.location,card.draft?.doorText].filter(Boolean).join(' · ')}</td></tr>)}</tbody></table></div>}
   <dl>{[['Card ID',target.id],['Revision',target.revision],['Batch',batchName||target.batch_id],['Batch ID',target.batch_id],['File',target.filename],['Date',target.draft?.bookDate],['Location',target.draft?.location],['Door',target.draft?.doorText]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'Not recorded'}</dd></div>)}</dl>
   <div className="scan-card-deletion-impact"><p><strong>Impact:</strong> {entry?'Permanently removes this scan entry and its '+count+' cards, including '+savedCount+' saved VLB record(s). Other scan entries and the operational batch stay in place.':permanent?'Permanently removes this PDF, the selected scan cards, and any VLB records saved from them. The parent batch and other scan entries stay unchanged. If PDFs were previously added to this entry with Addon, review the full card list before continuing.':multiple?'Removes only the selected unsaved cards, extracted values and access to their scans from this entry. All selected cards must still match this preview. Storage/backups may retain original scans.':'Removes this unsaved card, extracted values and original scan.'} {!permanent&&'Unsaved edits will be lost. Other cards stay unchanged.'}</p><p><strong>Recovery:</strong> No application restore. Upload the original again if needed. External backups may retain copies.</p></div>
   <label className="scan-card-deletion-field">Reason for deletion<textarea value={reason} maxLength={2000} disabled={working||Boolean(request)} onChange={event=>setReason(event.target.value)} placeholder="Explain why this card should be deleted"/></label>
   <label className="scan-card-deletion-approval"><input type="checkbox" checked={approved} disabled={working||Boolean(request)} onChange={event=>setApproved(event.target.checked)}/><span>I approve deletion of {multiple?'only the '+count+' selected cards listed above':'only card '+target.ordinal+' shown above'}, including its extracted values and original scan.</span></label>
   {request&&<div className="scan-card-deletion-otp"><p role="status">{request.again?'A new WhatsApp OTP was sent to ':'WhatsApp OTP sent to '}<strong>{request.recipient}</strong>. Valid for {request.expiresInMinutes||10} minutes.{request.again?' The earlier OTP no longer works.':''} No card has been deleted yet.</p><label className="scan-card-deletion-field">WhatsApp OTP<input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} disabled={working} onChange={event=>setOtp(event.target.value.replace(/\D/g,''))} placeholder="6-digit code"/></label><button type="button" disabled={working} onClick={resend}>Send the OTP again</button></div>}
   {error&&<p className="scan-error" role="alert">{error}</p>}
  </div>
  <footer><button type="button" disabled={working} onClick={dismiss}>Cancel</button>{!otpRequired?<button type="button" className="scan-card-deletion-confirm" disabled={working||!approved||!reason.trim()} onClick={confirm}>{working?'Deleting…':multiple?'Delete '+count+' selected cards':'Delete card'}</button>:request?<button type="button" className="scan-card-deletion-confirm" disabled={working||!approved||!/^\d{6}$/.test(otp)} onClick={confirm}>{working?'Verifying…':multiple?'Verify OTP and delete '+count+' cards':'Verify OTP and delete card'}</button>:<button type="button" className="scan-card-deletion-confirm" disabled={working||!approved||!reason.trim()} onClick={send}>{working?'Sending OTP…':'Approve and send WhatsApp OTP'}</button>}</footer>
 </dialog>;
}




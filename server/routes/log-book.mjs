import {readEntryTransfers} from '../services/log-book-transfer-history.mjs';
import {withTemporaryTransfers} from '../services/temporary-transfers.mjs';
import {activeBookReader,fewCardsReader} from '../../shared/active-log-books.mjs';
import {applySchemaMigration} from '../services/schema-migration.mjs';
import {dashboardActiveBooks as activeBatchBooks} from '../rules/dashboard-active-books.mjs';
import {validShiftHours,isJayantSecondShift,isJayantSite,elbCountedHours} from '../../shared/site-shift-hours.mjs';
import {sendJsonInChunks} from '../services/chunked-json.mjs';
import {readReportBreakdowns} from '../rules/report-pulse-breakdowns.mjs';
import {visibleForEntry,attachTransferHistory,enterableAtSiteOnDate,assetForSiteOnDate,requireEntrySiteOnDate} from '../../shared/equipment-transfer-history.mjs';
import {isManualShift,manualShiftHours,manualShiftWindow} from '../../shared/manual-shift.mjs';
import {vehicleRegisterShift} from '../../shared/vehicle-register-shift.mjs';
import {reportLane,reportKey} from '../services/report-lane.mjs';
import {isMisAdministrator} from '../../shared/mis-admin-access.mjs';
import {misPageAllowed} from '../../shared/mis-application-access.mjs';
import {registerLogBookDashboard} from './log-book-dashboard.mjs';
import {registerOtherSiteDrivers} from './other-site-drivers.mjs';
import {registerFleetReconciliation} from './fleet-reconciliation-api.mjs';
import {withEquipmentAliases,aliasOtpEnabled} from '../../shared/equipment-aliases.mjs';
import {recordMeterCorrection} from '../../shared/scan-meter-history.mjs';
import {requireOperationalDate,operationalScanSql} from '../../shared/operational-start.mjs';
import {assetBookKind,bookCategoryIssue,isLmv,isLoadingMachine,isNoTripVehicle,NO_TRIP_VEHICLE_MESSAGE} from '../../shared/equipment-kind.mjs';
import {ATTENDANCE_DAY_STORE_SCHEMA,attendanceDayStoreSweep} from '../services/attendance-day-store.mjs';
import {OPERATIONS_DAY_STORE_SCHEMA,operationsDayStoreSweep} from '../services/operations-day-store.mjs';
import {reportPrebuild} from '../services/report-prebuild.mjs';
import {createReportScopes} from '../services/report-scopes.mjs';
import {REPORT_PIECES_SCHEMA} from '../services/report-pieces.mjs';
import {REPORT_KEPT_SCHEMA} from '../services/report-kept.mjs';
import {TIMING_UNUSED_CARD_FIELDS,TIMING_UNUSED_TRIP_FIELDS,logBooksForTiming} from '../rules/timing-card-fields.mjs';
import {timingReading,readingMarks,timingDayList,timingDays} from '../services/logbook-pieces.mjs';
import {registerTimingSteps} from './timing-steps-api.mjs';
import {registerOperationsSteps} from './operations-steps-api.mjs';
export {assetBookKind} from '../../shared/equipment-kind.mjs';
import {validateTripEquipment} from '../../shared/trip-equipment-validation.mjs';
import {normalizeManualDetails} from '../../shared/manual-log-book-details.mjs';
import {cardOnShiftClock,tripTimeConflicts} from '../../shared/shift-clock.mjs';
import {withoutEstimatedTimes} from '../../shared/trip-time-estimate.mjs';
import {assertTripsFinished,addManualUnloading,openTripBefore,openTripAnswer} from '../rules/vlb-unfinished-trip.mjs';
import {assertMeterContinuity} from '../rules/vlb-meter-continuity.mjs';
import {transactionVehicleLocks} from '../../shared/vehicle-save-lock.mjs';
import {assertNoCrossCardOverlap} from '../rules/cross-card-overlap.mjs';
import {registerMeterFault,attachMeterFaultApproval} from './vlb-meter-fault.mjs';
import {registerTripExceptions,approvedExceptionRules} from './trip-exceptions.mjs';
import {registerCardCorrection} from './vlb-card-correction.mjs';
import {registerOtReview,validResolutions} from './ot-review.mjs';
import {registerOtSteps,otWarmReads} from './ot-steps-api.mjs';
import {waivedMeters} from '../../shared/meter-fault.mjs';
import {vlbBatchActor} from '../rules/vlb-batch-access.mjs';
import {registerVlbBatches} from './vlb-batches.mjs';
import {registerManpowerReports} from './manpower-report-api.mjs';
import {registerRegisterHolidays} from './register-holidays.mjs';
import {registerShiftAttendance,SHIFT_ATTENDANCE_SCHEMA} from './shift-attendance.mjs';
import {HR_ATTENDANCE_CHANGE_SCHEMA,registerSiteSheetOtpChange} from './hr-attendance-change.mjs';
import {registerBiometricAttendance} from './biometric-attendance.mjs';
import {registerAttendanceSheetCheck,readBiometricDays} from './attendance-sheet-check.mjs';
import {registerSiteSheetChecks} from './site-sheet-checks.mjs';
import {registerShiftChartCommentary} from './shift-chart-commentary.mjs';
import {createHrEmployeeSync} from '../services/hr-employee-sync.mjs';
import {zeroTripAttendance,attendanceRange,validCardDate} from '../../shared/zero-trip-attendance.mjs';
import {registerProductionReports} from './production-report-api.mjs';
import {registerMeterContinuityReport} from '../../shared/meter-continuity-report.mjs';
import {registerPreviousReadings} from '../../shared/previous-readings.mjs';
import {METER_GAP_SCHEMA,keepOpeningGaps} from '../rules/meter-gap.mjs';
import {registerMeterGapReasons} from './meter-gap-reasons.mjs';
import {registerBatchStatusReport} from './batch-status-report-api.mjs';
import {assetCapacityPair} from '../../shared/production-report.mjs';
import {VLB_BATCH_SCHEMA,assertVlbBatchWrite,lockVlbBatchWrites,lockVlbBatchScope,vlbBatchScope,vlbRecordScope,attachNewVlbRecord,syncVlbBatchRecord,isOpenBatchForDeletion,auditVlbBatch} from '../rules/vlb-batch-policy.mjs';
import {assertCombinedShiftMeters} from '../rules/log-book-shift-hmr.mjs';
import {assertSingleVlbCardPerShift} from '../rules/vlb-duplicate-card.mjs';
import {formatTripCardSheet,savedCardSheets,savedCardPages,parseTripCardSheet,tripSourceFields,tagSheetTrips,joinSheetTrips} from '../../shared/trip-card-sheet.mjs';
import {newRulesApply,newRulesApplyOn} from '../../shared/duty-date-rules.mjs';
import {dayNightEntryIssue,strictShiftIssue,lmvBatchDuty} from '../../shared/duty-shift.mjs';
import {otherSiteSameShift,otherSiteSameShiftMessage,assertOneSitePerShift} from '../rules/driver-one-site-per-shift.mjs';
import {twoStageEnabled,loaderSiteHolds,FLEET_STATUSES,NON_WORKING_STATUSES} from '../rules/vlb-two-stage.mjs';
import {assertLmvBatchWrite,assertElbBatchWrite,syncElbBatchRecord} from '../rules/vlb-batch-stages.mjs';
import {VLB_CARD_COUNTER_SCHEMA,allocateVlbCardNumber} from '../../shared/vlb-card-number.mjs';
import {registerLogBookDeletion} from '../rules/log-book-deletion.mjs';
import {manualBreakdownHours,applyBreakdownHours,prefetchBreakdownRows,lockedReadHours} from '../../shared/breakdown-hours-source.mjs';
import {TRIP_VERIFICATION_SCHEMA,enqueueTripVerification} from './pulse-trip-verification.mjs';
import {decodeScanRow} from '../rules/scan-text-storage.mjs';
import {validTripTime,validTripTimes,vlbCountedTrips,withVlbTripHandovers,withVlbTripCounts,linkVlbTripHandovers} from '../../shared/vlb-trip-handover.mjs';
import {CLOCK_TIME_RULE} from '../../shared/scan-clock.mjs';
import {VLB_TRIP_HANDOVER_SCHEMA} from '../rules/vlb-trip-handover-schema.mjs';
import {savedLogBookFilters} from '../rules/saved-log-book-filters.mjs';
import {scanImageMime} from '../rules/scan-image-format.mjs';
import {employeeIdentity} from '../../shared/employee-identity.mjs';
import {retiredEmployeeId,retiredEmployeeMessage} from '../../shared/dummy-employee-ids.mjs';
import {mirrorReadAt,readBreakdownRowsWithMirror,withPulseCopyTime} from '../services/pulse-breakdown-mirror.mjs';
import {registerElbPulseRepair} from './elb-pulse-repair.mjs';
import {logBookSiteScope,logBookAccountLocation,siteAllowed,requireLogBookSite,employeeAtLocation} from '../../shared/log-book-access.mjs';
import {hrDeputations,withDeputations,dayWorksOf} from '../../shared/hr-deputations.mjs';
import {sharedLogBookSites} from '../services/log-book-site-list.mjs';
import {activeWorkOrders,workOrderJobTypes,WORK_ORDER_MASTERS,meterRuleIssues,shiftMeterIssues,kmrMeterReplaced,hmrMeterReplaced,normalizeCardShift,CARD_SHIFTS,formatBookNumber,bookShiftCode,matchingWorkOrders,machineLabel,machineSummary,machineDiscrepancies,systemBookDate,latestWorkOrder,interTripGap,tripEquipmentRequired} from '../../shared/trip-card-rules.mjs';
import {equipmentDoorNumber} from '../../shared/equipment-door.mjs';
import {entryAssignmentWindows as assignmentWindows,logBookAssignment,applyTransferPortion} from '../../shared/log-book-transfers.mjs';
import {summarizePulseHours,scanBreakdownsAtSite} from '../rules/log-book-hours.mjs';
import {randomUUID} from 'node:crypto';
import {readSaveHandoverAnswer} from '../../shared/log-book-save-deadline.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {displaySiteName,displaySiteSelection} from '../../shared/region-scope.mjs';
import {DRILL_JOB_TYPES,DRILL_SHIFT_PERIODS,drillJobMetrics,isDrillMachine} from '../../shared/drill-log-book.mjs';
import {drillBatchShiftIssue,drillShiftEntryAllowed} from '../../shared/drill-batch-shift.mjs';
import {batchStagesFree} from '../../shared/batch-modules-together.mjs';

export const LOG_BOOK_SCHEMA=`${METER_GAP_SCHEMA}
 CREATE TABLE IF NOT EXISTS mis_log_books(
 id BIGSERIAL PRIMARY KEY,book_no TEXT UNIQUE,book_type TEXT NOT NULL CONSTRAINT mis_log_books_book_type_check CHECK(book_type IN ('vehicle','equipment','lmv','dlb')),
 book_date DATE NOT NULL,site TEXT NOT NULL,asset_id BIGINT NOT NULL,data JSONB NOT NULL,
 request_key UUID UNIQUE NOT NULL,created_by TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),revision INTEGER NOT NULL DEFAULT 1);
 DO $lmv_book_type$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='mis_log_books'::regclass
    AND conname='mis_log_books_book_type_check'
    AND (pg_get_constraintdef(oid) NOT LIKE '%''lmv''%' OR pg_get_constraintdef(oid) NOT LIKE '%''dlb''%')) THEN
    ALTER TABLE mis_log_books DROP CONSTRAINT mis_log_books_book_type_check,
      ADD CONSTRAINT mis_log_books_book_type_check CHECK(book_type IN ('vehicle','equipment','lmv','dlb'));
  END IF;
 END $lmv_book_type$;
 ALTER TABLE mis_log_books ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ; CREATE TABLE IF NOT EXISTS mis_log_book_counters(book_type TEXT NOT NULL,book_date DATE NOT NULL,last_number INTEGER NOT NULL,PRIMARY KEY(book_type,book_date)); CREATE TABLE IF NOT EXISTS mis_vlb_series_counters(book_date DATE PRIMARY KEY,last_number INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS mis_log_books_type_date ON mis_log_books(book_type,book_date DESC,id DESC);`+TRIP_VERIFICATION_SCHEMA+VLB_CARD_COUNTER_SCHEMA+VLB_BATCH_SCHEMA+VLB_TRIP_HANDOVER_SCHEMA;

const text=(value,max=200)=>String(value??'').trim().slice(0,max);
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const number=(value,label,{optional=false,integer=false,signed=false}={})=>{
 if(value===''||value===undefined||value===null){if(optional)return null;fail(`${label} is required.`)}
 const n=Number(value);if(!['string','number'].includes(typeof value)||(typeof value==='string'&&!value.trim())||!Number.isFinite(n)||(!signed&&n<0)||(integer&&!Number.isSafeInteger(n)))fail(`${label} must be a valid ${integer?'whole ':''}${signed?'':'non-negative '}number.`);return n;
};
const rounded=value=>Math.round((value+Number.EPSILON)*1000)/1000;

export function normalizeDrillLogBook(input={}){
 const bookDate=text(input.bookDate);requireOperationalDate(bookDate);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(bookDate)||!Number.isFinite(Date.parse(bookDate+'T00:00:00Z')))fail('Enter a valid book date.');
 const location=text(input.location);if(!location)fail('Select a location.');
 const assetId=number(input.assetId,'Rig number',{integer:true}),employeeId=number(input.employeeId,'Operator',{integer:true}),shiftId=number(input.shiftId,'Shift',{integer:true});
 const workOrderId=input.workOrderId?number(input.workOrderId,'Work Order',{integer:true}):null;
 const shiftPeriod=text(input.shiftPeriod).toLowerCase(),period=DRILL_SHIFT_PERIODS.find(row=>row.id===shiftPeriod);if(!period)fail('Select Day or Night for Shift Hrs.');const shiftHours=period.hours;
 const faulty=waivedMeters(input),compressorFaulty=faulty.has('CompressorHmr'),machineFaulty=faulty.has('MachineHmr');
 const compressorOpening=number(input.compressorOpening,'Compressor opening HMR',{signed:true,optional:compressorFaulty}),compressorClosing=number(input.compressorClosing,'Compressor closing HMR',{signed:true,optional:compressorFaulty});
 const machineOpening=number(input.machineOpening,'Machine opening HMR',{signed:true,optional:machineFaulty}),machineClosing=number(input.machineClosing,'Machine closing HMR',{signed:true,optional:machineFaulty});
 if(!compressorFaulty&&compressorClosing<compressorOpening)fail('Compressor closing HMR cannot be less than opening HMR.');
 if(!machineFaulty&&machineClosing<machineOpening)fail('Machine closing HMR cannot be less than opening HMR.');
 const compressorRunning=compressorFaulty?null:rounded(compressorClosing-compressorOpening),machineRunning=machineFaulty?null:rounded(machineClosing-machineOpening);
 if(!compressorFaulty&&!machineFaulty&&machineRunning<compressorRunning)fail('Machine running HMR must be greater than or equal to compressor running HMR.');
 const supplied=Array.isArray(input.jobRows)?input.jobRows:[];
 const jobs=DRILL_JOB_TYPES.map((jobType,index)=>{const row=supplied.find(item=>text(item?.jobType).toLowerCase()===jobType.toLowerCase());if(!row)fail(`The fixed drill job row ${index+1} must be ${jobType}.`);const hasHoles=text(row.holes)!=='',hasLength=text(row.holeLength)!=='';if(hasHoles!==hasLength)fail(`Enter both No. of holes and Length of hole for ${jobType}.`);const holes=hasHoles?number(row.holes,`No. of holes for ${jobType}`,{integer:true}):0,holeLength=hasLength?number(row.holeLength,`Length of hole for ${jobType}`):0;return {jobType,holes,holeLength,...drillJobMetrics({holes,holeLength},compressorRunning)};});
 const breakdowns=(Array.isArray(input.breakdowns)?input.breakdowns:[]).filter(row=>row&&Object.values(row).some(value=>text(value))).slice(0,20).map((row,index)=>{
  const startTime=text(row.startTime,8),endTime=text(row.endTime,8);if((startTime||endTime)&&(!/^\d{2}:\d{2}$/.test(startTime)||!/^\d{2}:\d{2}$/.test(endTime)))fail(`Enter both valid start and end times in breakdown row ${index+1}.`);
  return {detail:text(row.detail,500),startTime,endTime,actionTaken:text(row.actionTaken,1000),mechanic:text(row.mechanic,200),tmExecution:text(row.tmExecution,500),remark:text(row.remark,1000)};
 });
 return {docType:'DLB',batchId:text(input.batchId),bookDate,location,projectName:text(input.projectName||location,200),assetId,employeeId,shiftId,workOrderId,shiftPeriod,shiftHours,drillCardNo:text(input.drillCardNo,100),compressorOpening,compressorClosing,compressorRunning,machineOpening,machineClosing,machineRunning,...(faulty.size?{meterFaultApproval:input.meterFaultApproval}:{}),jobs,breakdowns,requestKey:text(input.requestKey||randomUUID())};
}

// Pulse errors 6-10 (owner, 30 Nov 2026): a trip time that cannot be true stops every save of a Vehicle Log Book,
// not only the scan auto-save. Times are judged on the card's shift clock (shared/shift-clock.mjs tripTimeConflicts).
export function assertTripTimesInOrder(data){
 if(!data||data.timeMode==='without')return;
 const conflicts=tripTimeConflicts(data);
 if(conflicts.length)fail(conflicts.map(row=>row.message).join(' '));
}
export function employeeCode(record={}){return text(record.employeeId||record.empId||record.employeeCode||record.empCode||record.caliberId||record.code||record.idNo);}
export function timeGapMinutes(start,end){
 const parse=value=>{const m=text(value).match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);if(!m||Number(m[1])>23||Number(m[2])>59||Number(m[3]||0)>59)fail('Loading and unloading times must be valid clock times.');return Number(m[1])*3600+Number(m[2])*60+Number(m[3]||0)};
 let seconds=parse(end)-parse(start);if(seconds<0)seconds+=86400;return rounded(seconds/60);
}
// noTrips: a Water Tanker, Diesel Tanker, Service Van, Shift Van, Bus or LMV (shared/equipment-kind.mjs isNoTripVehicle).
// Its card holds no trip rows and needs both HMR and KMR (owner, 24 Nov 2026).
// savedManualShift: the Day / Night choice the card holds now, when a saved card is saved again (shared/duty-shift.mjs).
export function normalizeLogBook(kind,input={},{manualEntry=false,noTrips=false,savedManualShift=''}={}){
 if(!['vehicle','equipment','lmv'].includes(kind))fail('Invalid log book type.');
 const vehicle=kind==='vehicle'||kind==='lmv',optionalHmr=kind==='lmv'&&!noTrips,meterKind=kind==='lmv'?'lmv':vehicle?'vehicle':'equipment';
 if(String(input.bookDateSource||'').startsWith('scan')&&!input.bookDate)fail('Enter the Book Date from the scanned card.');const bookDate=text(input.bookDate||systemBookDate());requireOperationalDate(bookDate);if(!/^\d{4}-\d{2}-\d{2}$/.test(bookDate)||!Number.isFinite(Date.parse(bookDate+'T00:00:00Z'))||new Date(bookDate+'T00:00:00Z').toISOString().slice(0,10)!==bookDate)fail('Enter a valid book date.');
 const location=text(input.location);if(!location)fail('Select a location.');
 const optionalShift=kind==='lmv'||manualEntry&&vehicle&&!input.scanCardId;
 const shiftHours=kind==='lmv'?number(input.shiftHours,'Shift hours'):optionalShift&&kind==='vehicle'&&(input.shiftHours==null||input.shiftHours==='')?(CARD_SHIFTS[normalizeCardShift(input.cardShift||input.bookShiftCode)]?.hours||8):manualEntry?manualShiftHours(input):number(input.shiftHours,'Shift hours');if(kind!=='lmv'&&!manualEntry&&!isJayantSecondShift(input)&&kind!=='vehicle'&&input.cardShift&&CARD_SHIFTS[input.cardShift]&&shiftHours!==CARD_SHIFTS[input.cardShift].hours)fail('The marked card shift requires '+CARD_SHIFTS[input.cardShift].hours+' hours.');if(kind!=='lmv'&&!manualEntry&&!validShiftHours(shiftHours,input))fail('Select an 8-hour or 12-hour shift.');
 // Every card names its shift, so its duty counts for attendance (owner, 24 Nov 2026; shared/duty-shift.mjs): an LMV
 // card needs a Shift Master entry, Day / Night or the shift marked on the card. Day and Night are 12-hour shifts on a
 // manual VLB or ELB (an LMV keeps its own hours).
 if(kind==='lmv'&&!text(input.shiftId)&&!isManualShift(input.manualShift)&&!CARD_SHIFTS[input.cardShift]&&!bookShiftCode(input.bookShiftCode))fail('Select the Shift for this LMV card. Shift is mandatory.');
 if(kind!=='lmv'&&manualEntry&&isManualShift(input.manualShift)&&!isJayantSite(input)&&Number(shiftHours)!==12)fail('Day and Night are 12-hour shifts. Select 12 Hrs.');
 // Day / Night is for LMV only from duty date 1 Dec 2026 (owner, 2 Dec 2026; shared/duty-shift.mjs); a saved card keeps its own.
 if(manualEntry){const lmvOnly=dayNightEntryIssue({kind,bookDate,choice:input.manualShift,saved:text(savedManualShift)});if(lmvOnly)fail(lmvOnly);}
 const shiftStatus=kind==='equipment'&&FLEET_STATUSES[input.shiftStatus]?input.shiftStatus:'',nonWorking=Boolean(shiftStatus)&&NON_WORKING_STATUSES.includes(shiftStatus);
 const assetId=number(input.assetId,'Door number',{integer:true}),employeeId=number(input.employeeId,vehicle?'Driver':'Operator',{integer:true,optional:nonWorking}),shiftId=number(input.shiftId,'Shift',{integer:true,optional:optionalShift});
 if(!assetId||!employeeId&&!nonWorking||!shiftId&&!optionalShift)fail('Select an asset, employee and shift from their masters.');
 const faulty=waivedMeters(input),hmrFaulty=faulty.has('Hmr'),kmrFaulty=faulty.has('Kmr');
 const openingHmr=number(input.openingHmr,'Opening HMR',{signed:true,optional:nonWorking||optionalHmr||hmrFaulty})??(optionalHmr||hmrFaulty?null:0),closingHmr=number(input.closingHmr,'Closing HMR',{signed:true,optional:nonWorking||optionalHmr||hmrFaulty})??(optionalHmr||hmrFaulty?null:openingHmr);
 // An ELB never holds a negative HMR or negative working hours (MIS, 26 Dec 2026): every ELB save comes through here
 // (ELB Manual, a scanned job card, an edit of a saved ELB, Request correction), so no path can save one. A VLB / LMV
 // is refused by shiftMeterIssues below; a meter approved as not working keeps its readings as written.
 if(kind==='equipment'&&!hmrFaulty){
  if(openingHmr!==null&&openingHmr<0)fail('Opening HMR cannot be negative. Enter the reading from the job card.');
  if(closingHmr!==null&&closingHmr<0)fail('Closing HMR cannot be negative. Enter the reading from the job card.');
  if(openingHmr!==null&&closingHmr!==null&&closingHmr<openingHmr)fail(`Closing HMR ${closingHmr} is below opening HMR ${openingHmr}. Negative working hours cannot be saved. Check both readings on the job card.`);
 }
 const handoverHmr=kind==='equipment'?number(input.handoverHmr,'Handover HMR',{optional:true}):null;
const openingKmr=vehicle?number(input.openingKmr,'Opening KMR',{signed:true,optional:kmrFaulty}):null,closingKmr=vehicle?number(input.closingKmr,'Closing KMR',{signed:true,optional:kmrFaulty}):null;
if(vehicle){const limits=Object.entries(shiftMeterIssues(input,meterKind)).filter(([key])=>!hmrFaulty||!key.toLowerCase().includes('hmr')).filter(([key])=>!kmrFaulty||!key.toLowerCase().includes('kmr')).map(([,issue])=>issue);if(limits.length)fail(limits.join(' '));}
const replacementKmr=vehicle&&kmrMeterReplaced(input,meterKind)?number(input.replacementKmr,'Actual KMR distance'):null;
const replacementHmr=vehicle&&hmrMeterReplaced(input)?number(input.replacementHmr,'Actual HMR hours'):null;
// A meter approved as not working (shared/meter-fault.mjs): its readings stay as written, the hours or km worked out
// from it are unknown, never 0 (owner, 1 Dec 2026, R2).
const timeMode=input.timeMode==='without'?'without':'with';
 if(!Array.isArray(input.trips??[]))fail('Trip details must be a list.');
 if((input.trips||[]).length>300)fail('A log book can contain up to 300 trip rows.');
 const trips=vehicle?(input.trips||[]).map((row,index)=>{
   if(!row||typeof row!=='object'||Array.isArray(row))fail('Invalid trip row.');
   row=withoutEstimatedTimes(row);
   const equipmentName=text(row.equipmentName);if(tripEquipmentRequired(row,timeMode)&&!equipmentName)fail(`Enter the loading equipment for trip row ${index+1}.`);
   const tripCount=number(row.tripCount,`Trips in row ${index+1}`,{integer:true});if(tripCount<1)fail('Each trip row must contain at least one trip.');
   const loadingTime=timeMode==='with'?text(row.loadingTime,8):'',unloadingTime=timeMode==='with'?text(row.unloadingTime,8):'';
   if(timeMode==='with')for(const [label,value] of [['loading',loadingTime],['unloading',unloadingTime]])if(value&&!validTripTime(value))fail(`Trip row ${index+1} ${label} time ${value} is invalid. ${CLOCK_TIME_RULE}`);
   if(timeMode==='with'&&!validTripTimes({loadingTime,unloadingTime}))fail('Enter at least one valid loading or unloading time for each trip.');
   return {...tripSourceFields(row),equipmentName,originalEquipmentName:text(row.originalEquipmentName||row.equipmentNotation?.original||row.equipmentName),...(row.equipmentId?{equipmentId:text(row.equipmentId)}:{}),...(row.equipmentSite?{equipmentSite:text(row.equipmentSite)}:{}),loadingTime,unloadingTime,tripCount,...(row.manualUnloading===true&&!loadingTime&&unloadingTime?{manualUnloading:true}:{}),...(row.masterJob===true?{masterJob:true}:{}),...(row.workOrderId?{workOrderId:String(number(row.workOrderId,'Trip Work Order',{integer:true}))}:{}),...(row.jobType?{jobType:text(row.jobType,500)}:{}),...(row.remark?{remark:text(row.remark,2000)}:{}),...(row.timeEstimates?{timeEstimates:row.timeEstimates}:{}),...(timeMode==='with'&&row.writtenLoadingTime?{writtenLoadingTime:text(row.writtenLoadingTime,8)}:{}),...(timeMode==='with'&&row.writtenUnloadingTime?{writtenUnloadingTime:text(row.writtenUnloadingTime,8)}:{}),...(row.equipmentProvenance&&row.equipmentName===row.equipmentProvenance.value?{equipmentSource:'previous-shift',equipmentProvenance:row.equipmentProvenance}:{}),durationMinutes:timeMode==='with'&&loadingTime&&unloadingTime?timeGapMinutes(loadingTime,unloadingTime):null};
 }):[];
 if(noTrips&&trips.length)fail(NO_TRIP_VEHICLE_MESSAGE);
 trips.forEach((row,index)=>{row.gapMinutes=timeMode==='with'?interTripGap(trips,index):null});
 const meterWorkingHmr=faulty.has('Hmr')?null:replacementHmr!==null?rounded(replacementHmr):openingHmr===null||closingHmr===null?null:rounded(closingHmr-openingHmr);
 // An ELB counts at most its fixed shift hours, whatever extra time the meter shows (shared/site-shift-hours.mjs).
 const counted=kind==='equipment'?elbCountedHours(meterWorkingHmr,{...input,shiftHours}):{hours:meterWorkingHmr},workingHmr=counted.hours;
 return {...normalizeManualDetails(input,kind),bookDate,location,...(handoverHmr!==null?{handoverHmr}:{}),...(input.bookShiftCode?{bookShiftCode:input.bookShiftCode}:{}),assetId,employeeId,shiftId,shiftHours,...(manualEntry?{manualShift:isManualShift(input.manualShift)?input.manualShift:'',manualShiftOverride:true}:{}),docType:kind==='lmv'?'LMV':vehicle?'VLB':'QLB',
   meterRuleErrors:meterRuleIssues(input,meterKind),openingKmr,closingKmr,openingHmr,closingHmr,...(replacementKmr!==null?{replacementKmr}:{}),...(replacementHmr!==null?{replacementHmr}:{}),totalRunningKmr:vehicle&&!faulty.has('Kmr')?rounded(replacementKmr??(closingKmr-openingKmr)):null,...(faulty.size?{meterFaultApproval:input.meterFaultApproval}:{}),totalWorkingHmr:workingHmr,...(counted.meterHours!==undefined?{meterWorkingHmr:counted.meterHours,workingHmrCapped:true}:{}),
   cardShift:CARD_SHIFTS[input.cardShift]?input.cardShift:'',bookDateSource:text(input.bookDateSource||'manual'),machineSummary:machineSummary(trips),scanMachineSummary:Array.isArray(input.scanMachineSummary)?input.scanMachineSummary.map(r=>({...r,equipmentName:text(r.equipmentName),tripCount:number(r.tripCount,'Machine summary trips',{integer:true})})):[],
   aFormNo:vehicle?text(input.aFormNo):'',jobCardNo:kind==='equipment'?text(input.jobCardNo):'',remark:text(input.remark,4000),timeMode,trips,shiftStatus,statusReason:kind==='equipment'?text(input.statusReason,2000):'',
   totalRecords:trips.length,openingTrips:trips.reduce((sum,row)=>sum+(row.loadingTime?row.tripCount:0),0),endingTrips:trips.reduce((sum,row)=>sum+(row.unloadingTime?row.tripCount:0),0),totalTrips:trips.reduce((sum,row)=>sum+vlbCountedTrips(row,timeMode),0),
   workOrderContract:null,manualBreakdownHours:manualBreakdownHours(input.manualBreakdownHours,shiftHours),breakdownHours:null,availabilityHours:workingHmr,runningHours:workingHmr,idleHours:workingHmr===null?null:rounded(shiftHours-workingHmr)};
}

const woNames=WORK_ORDER_MASTERS;
const woNumber=r=>text(r.workOrderNo||r.workOrderNumber||r.woNo||r.contractNo||r.number||r.code||r.name);
// assets: the Equipment master with aliases attached when the caller has already read it (a scan card
// save reads it once, from the shared master copy, before its transaction starts).
// savedManualShift: the Day / Night choice of the saved card this save belongs to, when the caller has read it (the ELB
// Manual machine entry: the machine's saved card, also for its relief card). Otherwise it is read from the edited card.
// savedShift: the shift labels and Shift Hrs of that saved card, for the strict shift rule (shared/duty-shift.mjs).
export async function resolveLogBookData(client,kind,input,{enforceEmployeeSite=false,operatorSplit,manualEntry=false,assets:knownAssets=null,transfers:knownTransfers=null,recordId:editedId=null,requestKey=null,savedManualShift,savedShift=null,gapRecordId=null,transactional=false,lap=()=>{}}={}){
 // lap: the card auto-save's step timer (server/services/auto-save-steps.mjs); it only measures.
 const lock=transactional?transactionVehicleLocks():undefined;
 requireOperationalDate(input.bookDate||systemBookDate());
 // A retried save (the same save reference) is judged as the card it already saved, never against itself (owner, 1 Dec
 // 2026: the cross-card checks below read the vehicle's and the driver's other cards).
 let recordId=editedId;
 // A meter fault approval is read from its verified record, never from the browser (owner, 1 Dec 2026, R2).
 {const {meterFaultApproval:_ignored,...rest}=input;input={...rest,meterFaultApproval:await attachMeterFaultApproval(client,{...input,bookKind:kind})};}
 if(!recordId&&requestKey)recordId=(await fewCardsReader(client).query('SELECT id FROM mis_log_books WHERE request_key=$1 AND deleted_at IS NULL LIMIT 1',[requestKey])).rows[0]?.id??null;
 // knownAssets already carry their transfer history and aliases (readSaveEquipment in the scan routes).
 const historicalAssets=knownAssets||attachTransferHistory((await client.query("SELECT id,record_data FROM master_records WHERE master_name='Equipment master'")).rows.map(r=>({...r.record_data,id:String(r.id)})),knownTransfers||await withTemporaryTransfers(client,(await client.query("SELECT record_data FROM master_records WHERE master_name='Vehicle transfers'")).rows.map(row=>row.record_data)));
 let resolved={...input};if(!resolved.workOrderId){const rows=(await client.query('SELECT id,record_data FROM master_records WHERE master_name=ANY($1::text[])',[woNames])).rows.map(r=>({...r.record_data,id:String(r.id)}));const latest=latestWorkOrder(rows,resolved.location,resolved.bookDate||systemBookDate());if(latest)resolved.workOrderId=latest.id;}input=resolved;
 if(kind==='vehicle'||kind==='lmv'){
 const assets=(knownAssets||await withEquipmentAliases(client,historicalAssets)).map(asset=>assetForSiteOnDate(asset,input.location,input.bookDate));
 const validation=validateTripEquipment(input,assets,{anySite:kind==='vehicle'&&twoStageEnabled()});
 const equipmentErrors=[...new Set(Object.values(validation.issues))];
 if(equipmentErrors.length)fail(equipmentErrors.join(' '));
 input=validation.draft;lap('check.trips');
 const differences=machineDiscrepancies(input.trips,input.scanMachineSummary);if(differences.length)fail(differences.join(' '));
 }
 const selectedAsset=historicalAssets.find(asset=>String(asset.id)===String(input.assetId));
 // Day / Night on a VLB or ELB from duty date 1 Dec 2026 stands only on a card already saved with it (shared/duty-shift.mjs).
 if(savedManualShift===undefined&&recordId&&manualEntry&&dayNightEntryIssue({kind,bookDate:input.bookDate||systemBookDate(),choice:input.manualShift}))
  savedManualShift=(await activeBookReader(client).query("SELECT data->>'manualShift' AS manual_shift FROM mis_log_books WHERE id=$1 AND deleted_at IS NULL",[recordId])).rows[0]?.manual_shift;
 // The strict shift rule (owner, 3 Dec 2026; shared/duty-shift.mjs): VLB and ELB shifts are 8 hours from duty date
 // 1 Dec 2026. A scanned card takes its batch's shift already (shared/scan-batch-context.mjs); "12" read from the paper
 // as its hours is taken as the shift's 8 in the same way, so the reader never stops a scanned card on it. Jayant keeps
 // its own hours.
 if(!manualEntry&&(kind==='vehicle'||kind==='equipment')&&newRulesApplyOn(input.bookDate||systemBookDate())&&!isJayantSite(input)&&Number(input.shiftHours)===12&&['S1','S2','S3'].includes(bookShiftCode(input.cardShift||input.bookShiftCode)))input={...input,shiftHours:8};
 const data=normalizeLogBook(kind,input,{manualEntry,savedManualShift,noTrips:kind!=='equipment'&&isNoTripVehicle(selectedAsset)});
 const jobRows=[...(data.trips||[]),...(data.jobDetails||[])];
 const tripOrderIds=[...new Set(jobRows.filter(row=>row.workOrderId).map(row=>String(number(row.workOrderId,'Job Work Order',{integer:true}))))];
 if(tripOrderIds.length){
  const {rows}=await client.query('SELECT id,record_data FROM master_records WHERE master_name=ANY($1::text[]) AND id=ANY($2::bigint[])',[woNames,tripOrderIds]);
  const contracts=new Map(activeWorkOrders(rows.map(row=>({...row.record_data,id:String(row.id)})),data.location,data.bookDate).map(row=>[row.id,row]));
  for(const trip of jobRows){
   if(!trip.workOrderId)continue;
   const contract=contracts.get(trip.workOrderId);
   if(!contract)fail('Select an active job work contract for this site and report date.');
   if(trip.masterJob&& !workOrderJobTypes(contract).includes(trip.jobType))fail('Select a job type listed on the chosen work order.');
   trip.workOrderContract=woNumber(contract);
  }
 }

 // ELB Manual may name a second operator sharing the same card hours. Resolve IDs from masters, never names from the browser.
 if(manualEntry&&kind==='equipment'&&!operatorSplit&&text(input.secondOperatorId)){
   const secondOperatorId=number(input.secondOperatorId,'Second operator',{integer:true});
   if(secondOperatorId===Number(data.employeeId))fail('Select two different operators.');
   operatorSplit={mode:'shared',secondOperatorId,totalHours:data.totalWorkingHmr};
 }
 const optionalShift=kind==='lmv'||manualEntry&&kind==='vehicle'&&!input.scanCardId;
     const masterIds=[data.assetId,data.employeeId,data.shiftId];
     if(operatorSplit)masterIds.push(operatorSplit.secondOperatorId);
     const handoverId=kind==='equipment'&&text(input.handoverToEmployeeId)?number(input.handoverToEmployeeId,'Handover to operator',{integer:true}):null;
     if(handoverId!==null)masterIds.push(handoverId);
     if(input.workOrderId)masterIds.push(number(input.workOrderId,'Work Order',{integer:true}));
     const masters=(await client.query('SELECT id,master_name,record_data FROM master_records WHERE id=ANY($1::bigint[])',[masterIds])).rows;
     const asset=masters.find(row=>String(row.id)===String(data.assetId)&&row.master_name==='Equipment master')?.record_data;
     const findEmployee=id=>masters.find(row=>String(row.id)===String(id)&&['Users & employees','C-Dir Employee master','ERP Employee master','Employee master'].includes(row.master_name))?.record_data;
     const employee=findEmployee(data.employeeId);
     if(handoverId!==null){
       const receiver=findEmployee(handoverId);
       if(!receiver||!employeeAtLocation(receiver,data.location,data.bookDate))fail('Select a handover operator assigned to this location.');
       const retiredReceiver=retiredEmployeeId(receiver);if(retiredReceiver)fail(retiredEmployeeMessage(retiredReceiver));
       data.handoverToEmployeeId=String(handoverId);
       data.handoverToName=text(receiver.employee||receiver.name||receiver.login);
       data.handoverToCaliberId=employeeCode(receiver);
     }
     if(operatorSplit){
       if(Number(operatorSplit.secondOperatorId)===Number(data.employeeId))fail('Select two different operators.');
       const secondOperator=findEmployee(operatorSplit.secondOperatorId);
       if(!secondOperator||!employeeAtLocation(secondOperator,data.location,data.bookDate))fail('Select a second operator assigned to this location.');
       const retiredSecond=retiredEmployeeId(secondOperator);if(retiredSecond)fail(retiredEmployeeMessage(retiredSecond));
       if(employeeCode(employee)&&employeeCode(employee)===employeeCode(secondOperator))fail('Select two different operators.');
       data.operatorSplit={...operatorSplit,secondOperatorName:text(secondOperator.employee||secondOperator.name||secondOperator.login),secondOperatorCaliberId:employeeCode(secondOperator)};
     }
     const baseShift=masters.find(row=>String(row.id)===String(data.shiftId)&&row.master_name==='Shift Master')?.record_data;
     const manualShifts=manualEntry&&['day','night'].includes(input.manualShift)?(await client.query("SELECT id,record_data FROM master_records WHERE master_name='Shift Master'")).rows.map(row=>({...row.record_data,id:String(row.id)})):[];
     const shift=manualEntry&&isManualShift(input.manualShift)&&baseShift?manualShiftWindow({...input,shiftHours:data.shiftHours},baseShift,manualShifts,{flexible:kind==='lmv'}):baseShift;
     const retiredId=enforceEmployeeSite&&employee&&retiredEmployeeId(employee);if(retiredId)fail(retiredEmployeeMessage(retiredId));
     if(enforceEmployeeSite&&employee&&!employeeAtLocation(employee,data.location,data.bookDate))fail('The selected employee is not assigned to this location.');
     const employeeOptional=kind==='equipment'&&NON_WORKING_STATUSES.includes(data.shiftStatus)&&!data.employeeId;
     if(!asset||!employee&&!employeeOptional||(!optionalShift||data.shiftId)&&(!baseShift||!shift))fail('An asset, employee or shift no longer exists. Refresh the masters and select again.');
     if(input.workOrderId){const wo=masters.find(row=>String(row.id)===String(input.workOrderId)&&woNames.includes(row.master_name))?.record_data;if(!wo)fail('Select a valid Work Order from its master.');const woSite=text(wo.site||wo.location);if(woSite&&canonicalSiteName(woSite)!==canonicalSiteName(data.location))fail('The Work Order belongs to a different location.');data.workOrderId=String(input.workOrderId);data.workOrderContract=woNumber(wo);}
     {const categoryIssue=bookCategoryIssue({...asset,door:text(asset.door||asset.doorNo||equipmentDoorNumber(asset))},kind);if(categoryIssue)fail(categoryIssue);}
     const assetSite=text(asset.currentLocation||asset.site||asset.location),shiftSite=text(shift?.site||shift?.siteName);
     const siteHolds=[];
     const historicalRecord=historicalAssets.find(row=>row.id===String(data.assetId));
     const historicalAsset=historicalRecord&&enterableAtSiteOnDate(historicalRecord,historicalRecord.transferHistory,data.location,data.bookDate);
     const hasExactTransfer=kind!=='lmv'&&assignmentWindows(historicalRecord||{...asset,id:data.assetId},historicalRecord?.transferHistory||[]).length>0;
     if(!hasExactTransfer&&assetSite&&canonicalSiteName(assetSite)!==canonicalSiteName(data.location)&&!historicalAsset){if(kind==='lmv'||!twoStageEnabled())fail('The selected asset is assigned to a different location.');siteHolds.push({role:kind==='vehicle'?'vlb_door':'elb_door',assetId:String(data.assetId),assetSite,label:text(asset.door||asset.doorNo||equipmentDoorNumber(asset))});}
     if(kind==='vehicle'&&twoStageEnabled())siteHolds.push(...loaderSiteHolds(data));
     data.siteHolds=siteHolds;
     if(kind!=='lmv'&&shiftSite&&canonicalSiteName(shiftSite)!==canonicalSiteName(data.location))fail('The selected shift is assigned to a different location.');
     const manualLmvShift=kind==='lmv'&&optionalShift&&!shift?input.manualShift:'';
     Object.assign(data,{door:text(asset.door||asset.doorNo||equipmentDoorNumber(asset)),assetName:text(asset.equipmentName||asset.equipment||asset.name||asset.group),registration:text(asset.registration||asset.reg),employeeName:employee?text(employee.employee||employee.name||employee.login):'',caliberId:employee?employeeCode(employee):'',shiftName:text(shift?.shiftName||shift?.name||shift?.shift||(manualLmvShift==='day'?'Day':manualLmvShift==='night'?'Night':'')),masterShiftStart:text(shift?.startTime||shift?.start)});
 if(kind==='vehicle'){data.bookShiftCode=bookShiftCode(data.cardShift)||(optionalShift?bookShiftCode(input.bookShiftCode):'')||bookShiftCode(shift?.shiftCode)||bookShiftCode(data.shiftName);if(!data.bookShiftCode)fail('Select a marked Trip Card shift (I, II, III, Day or Night) for the book number.');}
 else data.bookShiftCode=(kind==='lmv'&&manualEntry?'':bookShiftCode(input.bookShiftCode))||bookShiftCode(data.cardShift)||bookShiftCode(shift?.shiftCode)||bookShiftCode(data.shiftName)||'';
 if(kind==='vehicle'&&!data.shiftName)data.shiftName=vehicleRegisterShift(data,'',shift).name;
 // The strict shift rule (owner, 3 Dec 2026; shared/duty-shift.mjs), for every card whatever its route, by duty date
 // from 1 Dec 2026: VLB and ELB are Shift A, B or C of 8 hours, never Day, Night or 12 Hrs; an LMV is Day in a Shift A
 // batch, Night in a Shift C batch and not entered in a Shift B batch. A scanned LMV card has no Shift list, so it takes
 // the one shift its batch allows. A saved card keeps the shift it holds.
 if(kind==='lmv'&&!manualEntry&&!data.manualShift&&newRulesApply(data)){const duty=lmvBatchDuty(data.bookShiftCode||data.cardShift);if(duty)data.manualShift=duty;}
 {
  const judge=saved=>strictShiftIssue({kind,bookDate:data.bookDate,data,saved,flexibleHours:isJayantSite(data)});
  let strict=judge(savedShift);
  if(strict&&!savedShift&&recordId)strict=judge((await activeBookReader(client).query('SELECT data FROM mis_log_books WHERE id=$1 AND deleted_at IS NULL',[recordId])).rows[0]?.data??null);
  if(strict)fail(strict);
 }
 // One person, one site per date and duty shift (owner, 9 Dec 2026; server/rules/driver-one-site-per-shift.mjs).
 lap('check.masters');
 {const elsewhere=await otherSiteSameShift(client,data,recordId);if(elsewhere)fail(otherSiteSameShiftMessage(elsewhere,data));}lap('check.oneSite');
 // Trip times are saved on the shift's clock (owner, 17 Nov 2026): "12:50" written on a Shift C card is saved as 00:50,
 // and the written time stays on the row. The minutes of each row and the gap between rows follow the saved times.
 // Owner, 7 Dec 2026 (Sl. No. 8): the unloading time of the previous card's open trip, typed by MIS when it is not on
 // this card, becomes the first row (server/rules/vlb-unfinished-trip.mjs) before the times are judged.
 if(kind==='vehicle'&&await addManualUnloading(client,data,input,{recordId,lock})){
  data.trips.forEach((row,index)=>{row.gapMinutes=interTripGap(data.trips,index);});
  data.totalRecords=data.trips.length;data.endingTrips=data.trips.reduce((sum,row)=>sum+(row.unloadingTime?row.tripCount:0),0);
 }
 if(kind==='vehicle'&&data.timeMode==='with'){
  const read=cardOnShiftClock(data);
  if(read!==data){data.trips=read.trips;data.trips.forEach((row,index)=>{row.durationMinutes=row.loadingTime&&row.unloadingTime?timeGapMinutes(row.loadingTime,row.unloadingTime):null;row.gapMinutes=interTripGap(data.trips,index);});}
  assertTripTimesInOrder(data);
 }
 // Owner, 1 Dec 2026 (R2, R3): meters and the previous card's open trip are judged for every Vehicle Log Book card,
 // with or without trip times, under one lock on the vehicle.
 // Owner, 7 Dec 2026 (Sl. No. 12): an opening that does not continue from the previous card is kept on the card as a
 // difference with its reason (server/rules/meter-gap.mjs); for a VLB this is the meter continuity check itself.
 lap('check.times');
 await keepOpeningGaps(client,kind,data,input,{recordId:recordId||gapRecordId,lock});lap('check.meters');
 if(kind==='vehicle')await assertTripsFinished(client,data,{recordId,lock});lap('check.openTrip');
 await assertNoCrossCardOverlap(client,kind,data,{recordId,lock});lap('check.overlap');
 // Every book uses the same calendar decision; a transfer never shortens an overnight shift.
 requireEntrySiteOnDate(historicalRecord||{...asset,id:data.assetId},historicalRecord?.transferHistory||[],data.location,data.bookDate);
 data.chassis=text(asset.chassis||asset.chassisNo);
 const capacityPair=assetCapacityPair(asset);data.assetMake=capacityPair.make;data.assetModel=capacityPair.model;
 return data;
}
export async function insertLogBook(client,kind,data,requestKey,createdBy,batchOptions){
 requireOperationalDate(data.bookDate);
 // batchOptions.lap: the card auto-save's step timer (server/services/auto-save-steps.mjs); it only measures.
 const lap=typeof batchOptions?.lap==='function'?batchOptions.lap:()=>{};
 // Each trip of a scanned card remembers its scan, page and printed row (owner's brief, 1 Dec 2026, error 2).
 if(kind==='vehicle'&&data.scanCardId)data.trips=tagSheetTrips(data.trips,{scanCardId:data.scanCardId,sheetNo:parseTripCardSheet(data.tripCardSheet)?.sheetNo??null});
       let meterBatch=null,lockedBatch;
       if(kind==='vehicle'){const batch=await assertVlbBatchWrite(client,data,createdBy,undefined,{adding:true});lockedBatch=batch;await assertSingleVlbCardPerShift(client,data,{batch,actor:createdBy});}
       else if(kind==='equipment')meterBatch=await assertElbBatchWrite(client,data,{adding:true});
       else if(kind==='lmv'){const batch=await assertLmvBatchWrite(client,data);if(batch)data.batchId=batch.id;}
       lap('insert.batch');
       await assertCombinedShiftMeters(client,kind,data,null,meterBatch);lap('insert.meters');
       const id=(await activeBookReader(client).query("SELECT nextval(pg_get_serial_sequence('mis_log_books','id')) AS id")).rows[0].id;
       const bookNo=kind==='vehicle'?await allocateVlbCardNumber(client,data):formatBookNumber(kind,data.bookDate,(await client.query('INSERT INTO mis_log_book_counters(book_type,book_date,last_number) VALUES($1,$2,1) ON CONFLICT(book_type,book_date) DO UPDATE SET last_number=mis_log_book_counters.last_number+1 RETURNING last_number',[kind,data.bookDate])).rows[0].last_number);lap('insert.number');
       const result=await client.query('INSERT INTO mis_log_books(id,book_no,book_type,book_date,site,asset_id,data,request_key,created_by) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) RETURNING id,book_no,book_type,data,revision,created_at,updated_at',[id,bookNo,kind,data.bookDate,data.location,data.assetId,JSON.stringify(data),requestKey,createdBy]);lap('insert.row');
 await enqueueTripVerification(client,result.rows[0]);lap('insert.verify');
 if(lockedBatch&&batchOptions?.scanTransaction)await attachNewVlbRecord(client,lockedBatch,result.rows[0],createdBy,batchOptions);
 else await syncVlbBatchRecord(client,result.rows[0],createdBy,batchOptions);
 await syncElbBatchRecord(client,result.rows[0],createdBy);lap('insert.attach');
 return result.rows[0];
}
// A later sheet of a saved trip card (found by findVlbSheetTarget): its trip rows are added to that
// card, so one shift keeps one record. Both sheets carry the shift's meters; a reading on the later
// sheet widens the card's opening or closing only where it goes beyond them, so copied meters are
// counted once. The joined card then passes the same batch, duplicate and shift-limit checks as an
// edit of that card.
const sheetMeter=(values,pick)=>{const numbers=values.filter(value=>value!==null&&value!==undefined&&value!=='').map(Number).filter(Number.isFinite);return numbers.length?pick(...numbers):null;};
const summaryKey=value=>text(value).toUpperCase().replace(/[^A-Z0-9]/g,'');
export async function joinVlbCardSheet(client,target,sheetData,{actor='',applyHours=null}={}){
 const row=(await activeBookReader(client).query("SELECT id,book_no,data,revision FROM mis_log_books WHERE id=$1 AND book_type='vehicle' AND deleted_at IS NULL FOR UPDATE",[target.id])).rows[0];
 if(!row)throw Object.assign(new Error('Saved card '+target.bookNo+' is no longer available. Reload this batch.'),{status:409});
 const saved=row.data||{},sheet=target.sheet,label=formatTripCardSheet(sheet);
 if((saved.timeMode||'with')!==(sheetData.timeMode||'with'))throw Object.assign(new Error(`Sheet ${label} was read ${sheetData.timeMode==='without'?'without':'with'} trip times but ${row.book_no} was saved ${saved.timeMode==='without'?'without':'with'} them. Use the same With time / Without time choice on both sheets.`),{status:409});
 const heldNumbers=savedCardSheets(saved).map(held=>held.sheetNo),firstHeld=heldNumbers.length?Math.min(...heldNumbers):1;
 const incoming=tagSheetTrips(sheetData.trips,{scanCardId:sheetData.scanCardId,sheetNo:sheet.sheetNo});
 // From 1 December 2026, Shift A: pages in page order whatever the upload order (owner's brief, error 3).
 const trips=(newRulesApply(saved)&&joinSheetTrips(saved,incoming,sheet.sheetNo))||(sheet.sheetNo<firstHeld?[...incoming,...(saved.trips||[])]:[...(saved.trips||[]),...incoming]);
 const meters=hmrMeterReplaced(saved)?{}:{openingHmr:sheetMeter([saved.openingHmr,sheetData.openingHmr],Math.min),closingHmr:sheetMeter([saved.closingHmr,sheetData.closingHmr],Math.max)};
 if(!kmrMeterReplaced(saved))Object.assign(meters,{openingKmr:sheetMeter([saved.openingKmr,sheetData.openingKmr],Math.min),closingKmr:sheetMeter([saved.closingKmr,sheetData.closingKmr],Math.max)});
 const summary=new Map();
 for(const entry of [...(saved.scanMachineSummary||[]),...(sheetData.scanMachineSummary||[])]){const key=summaryKey(entry.equipmentName);if(!key)continue;const prior=summary.get(key);summary.set(key,{...(prior||entry),tripCount:(prior?.tripCount||0)+Number(entry.tripCount||0)});}
 const joined={sheet:label,scanCardId:sheetData.scanCardId,scanBatchId:sheetData.scanBatchId,scanCardNumber:sheetData.scanCardNumber||null,tripRows:(sheetData.trips||[]).length,totalTrips:sheetData.totalTrips??null,openingHmr:sheetData.openingHmr??null,closingHmr:sheetData.closingHmr??null,openingKmr:sheetData.openingKmr??null,closingKmr:sheetData.closingKmr??null,...(sheetData.scanSaveMode?{scanSaveMode:sheetData.scanSaveMode}:{}),joinedBy:actor,joinedAt:new Date().toISOString()};
 const normalized=normalizeLogBook('vehicle',{...saved,...meters,trips,scanMachineSummary:[...summary.values()]});
 assertTripTimesInOrder({...saved,...normalized});
 // The loading-machine holds are worked out again from the joined trips, never stacked on the saved ones,
 // so a trip the joining dropped or merged leaves no hold behind (16 Dec 2026).
 const joinedCard={...saved,...normalized};
 const loaderHolds=twoStageEnabled()?loaderSiteHolds(joinedCard):[];
 const next={...joinedCard,joinedSheets:[...(Array.isArray(saved.joinedSheets)?saved.joinedSheets:[]),joined],siteHolds:[...(saved.siteHolds||[]).filter(hold=>hold?.role!=='vlb_loader'),...loaderHolds]};
 // The first sheet saved before its box was read: with two sheets, it is sheet 1 of 2.
 if(!heldNumbers.length&&sheet.sheetTotal===2)next.tripCardSheet='1/2';
 if(applyHours)await applyHours(next);
 const batch=await assertVlbBatchWrite(client,next,actor,row.id);
 await assertSingleVlbCardPerShift(client,next,{recordId:row.id,batch,actor});
 await assertCombinedShiftMeters(client,'vehicle',next,row.id,null);
 const result=await client.query('UPDATE mis_log_books SET data=$1::jsonb,updated_at=NOW(),revision=revision+1 WHERE id=$2 AND revision=$3 AND deleted_at IS NULL RETURNING id,book_no,book_type,data,revision,created_at,updated_at',[JSON.stringify(next),row.id,row.revision]);
 if(!result.rowCount)throw Object.assign(new Error('Saved card '+row.book_no+' changed. Reload this batch and save the sheet again.'),{status:409});
 await enqueueTripVerification(client,result.rows[0]);
 await syncVlbBatchRecord(client,result.rows[0],actor);
 if(batch)await auditVlbBatch(client,batch,actor,'card_sheet_joined',{bookNo:row.book_no,door:text(saved.door),sheet:label,scanCardId:sheetData.scanCardId,tripRows:joined.tripRows});
 return result.rows[0];
}
// The card and trip fields Trip Timing & Gap and Loading Equipment-wise leave out, and the trim itself
// (server/rules/timing-card-fields.mjs, where the ready log book pieces read them too).
export {TIMING_UNUSED_CARD_FIELDS,TIMING_UNUSED_TRIP_FIELDS,logBooksForTiming};
// The full reading (every Operations report except Trip Timing & Gap and Loading Equipment-wise) builds its tables in
// src/operations-report-model.mjs, which never reads the fields above nor the breakdowns copied onto ELB cards, and reads
// a card's trip rows only to count trips. On 16 Nov 2026 one day of this reading was 32 MB (trip rows 8.8 MB, scanned
// cards 9.4 MB) and month-to-date froze the live server, so the full reading keeps of each trip row only its counts and
// of each scanned card only what the Scans report and the filter lists show
// (test/operations-reports-api.test.mjs checks these lists against the model).
export const OPERATIONS_UNUSED_CARD_FIELDS=[...TIMING_UNUSED_CARD_FIELDS,'pulseBreakdowns'];
export const OPERATIONS_TRIP_FIELDS=['completedTrips','tripCount'];
// card_shift: the shift (I, II, III, Day, Night) marked on the card's batch; most cards read no shift name of their own.
export const OPERATIONS_SCAN_CARD_FIELDS=['id','filename','status','error','logbook_id','book_no','kind','scanned_date','card_shift'];
export const OPERATIONS_SCAN_DRAFT_FIELDS=['bookDate','location','caliberId','employeeName','employeeId','shiftId','shiftName','cardShift','assetId','door','workOrderContract'];
const pick=(row,fields)=>{const kept={};for(const field of fields)if(row[field]!==undefined)kept[field]=row[field];return kept;};
export function logBooksForOperations(records){
 return records.map(record=>{
  if(!record.data||typeof record.data!=='object')return record;
  const data={...record.data};for(const field of OPERATIONS_UNUSED_CARD_FIELDS)delete data[field];
  if(Array.isArray(data.trips))data.trips=data.trips.map(trip=>trip&&typeof trip==='object'?pick(trip,OPERATIONS_TRIP_FIELDS):trip);
  return {...record,data};
 });
}
export function scanCardsForOperations(cards){
 return cards.map(card=>({...pick(card,OPERATIONS_SCAN_CARD_FIELDS),draft:card.draft&&typeof card.draft==='object'?pick(card.draft,OPERATIONS_SCAN_DRAFT_FIELDS):card.draft??null}));
}
// lane: the report lane that the heavy report readings (operations, Manpower, Batch Status) go through; tests may pass their own.
export function registerLogBooks(app,{pool,requireSession,requireAdministrator,pulseMasterSync,breakdownMirror=null,sendDeletionOtp,imageStorage,approvalOtp={},tripExceptionOtp={},batchEvents=()=>null,sheetOtpChanges=null,hrPunches=createHrEmployeeSync({pool}).biometricPunches,getSiteScope=async session=>logBookSiteScope(session),lane=reportLane}){
 let ready;
 // The sites that hold cards: one list for the whole server, read once a minute as the server and
 // filtered by each login's own scope (server/services/log-book-site-list.mjs).
 const filterLogBookSites=sharedLogBookSites(pool);
 // What the screen gets back after a VLB save: the card with its trip counts and handover links.
 // It is built after the commit, on a pooled connection. Until 23 Nov 2026 it was built inside the
 // save, before the commit, and for a site login it first listed the sites by reading every card
 // saved since 1 November (20 to 30 s on live that day) while the site, date and shift lock kept
 // every other operator of that shift waiting. The card is already saved here, so a failed read
 // never turns the save into an error: the card is answered with its own trip counts and the
 // links appear on the next reload.
 const savedCardAnswer=async(req,record)=>{
  try{return await readSaveHandoverAnswer(async()=>(await withVlbTripHandovers(pool,[record],await filterLogBookSites(pool,req.logBookScope)))[0]);}
  catch(error){console.warn('[log-book] '+record.book_no+' is saved; answered without handover links:',error?.message||error);return linkVlbTripHandovers([record])[0]||record;}
 };
 const ensure=()=>ready??=(applySchemaMigration(pool,LOG_BOOK_SCHEMA+SHIFT_ATTENDANCE_SCHEMA+HR_ATTENDANCE_CHANGE_SCHEMA+ATTENDANCE_DAY_STORE_SCHEMA+OPERATIONS_DAY_STORE_SCHEMA+REPORT_PIECES_SCHEMA+REPORT_KEPT_SCHEMA,[],{key:'schema_fingerprint:log_books'}).catch(error=>{ready=null;throw error}));
 const protect=[requireSession,requireAdministrator,async(req,res,next)=>{try{req.logBookScope=await getSiteScope(req.session);next()}catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error)}}];
 registerLogBookDashboard(app,{pool,protect,ensureBooks:ensure});
 // Dashboard Sr 9: drivers and operators of other sites who worked here (owner, 10 Dec 2026).
 registerOtherSiteDrivers(app,{pool,protect});
 registerFleetReconciliation(app,{pool,protect,ensureBooks:ensure,pulseMasterSync,breakdownMirror});
 const batchScope=protect[2];
 // Meter fault approval (owner, 1 Dec 2026, R2): registered before /api/log-books/:kind so its paths are never read as a kind.
 registerMeterFault(app,{pool,protect,pmLogins:approvalOtp.pmLogins,deliver:approvalOtp.deliver});
 registerTripExceptions(app,{pool,protect,deliver:tripExceptionOtp.deliver});
 // One-card correction in a closed batch by MIS (owner, 1 Dec 2026, R7).
 registerCardCorrection(app,{pool,protect,deliverOtp:approvalOtp.deliver||null});
 // Check and resolve for OT REVIEW rows (owner, 1 Dec 2026, R6); its routes sit under /api/reports, which Reports access opens.
 const otReview=registerOtReview(app,{pool,protect});
 const batchEditAccess=(req,res,next)=>req.query?.siteBatchEdit==='1'?next():requireAdministrator(req,res,next);
 // The public holidays the attendance register marks PH / PH-P (owner, 3 Dec 2026), as the Final Attendance Roster does.
 registerRegisterHolidays(app,{pool,protect});
 // The site lists OT, Shift-wise, the register and the HR feed are opened with; the 4 a.m. run warms those reads for each.
 const reportScopes=createReportScopes({pool});
 const manpowerReports=registerManpowerReports(app,{pool,protect,ensureBooks:ensure,withHandovers:withVlbTripHandovers,lane,scopes:reportScopes});
 // Stage 2b (4 Dec 2026): OT & Multiple Duties asks for the steps on screen (ot-steps-api.mjs); the plan of the dates is
 // read as the OT report reads it, and Date by shift reads the review resolutions (R6) of the dates at each press.
 const otSteps=registerOtSteps(app,{protect,ensure,readReading:manpowerReports.otReading,
  readResolutions:async input=>{await otReview.ensure();return validResolutions(pool,input);},noteScope:sites=>reportScopes.note(sites)});
 registerBiometricAttendance(app,{pool,protect,ensureBooks:ensure});
 registerAttendanceSheetCheck(app,{pool,protect});
 // Site Sheet vs Trip Card reads the register cut to one site and the sheet's people (6 Dec 2026, shared/site-sheet-cut.mjs).
 app.post('/api/reports/manpower/attendance-sheet/duties',...protect,manpowerReports.sheetDuties);
 // Saved checks of Site Sheet vs Trip Card (owner, 5 Dec 2026): kept with a reason on delete, never erased.
 // Undo of a Pass / Reject decision and Delete of a saved check need the OTP of Mohit Chadda (owner, 6 Dec 2026): the same delivery as the other OTPs.
 registerSiteSheetChecks(app,{pool,protect,deliverOtp:approvalOtp.deliver||null});
 // Shift Chart (All Machines): the AI commentary of a shift (owner, 9 Dec 2026). It reads no card; the screen sends its figures.
 registerShiftChartCommentary(app,{pool,protect});
 // Its ticked lines are changed in Pulse-II with one Director OTP (owner, 6 Dec 2026).
 if(sheetOtpChanges)registerSiteSheetOtpChange(app,{changes:sheetOtpChanges,protect});
 const attendanceAccess=(req,res,next)=>{
  const kind=req.method==='POST'?req.body?.kind:req.query?.kind;
  const page=kind==='vehicle'?'Vehicle Log Book':kind==='equipment'?'Equipment Log Book':'';
  if(page&&misPageAllowed(req.session,page))return next();
  return requireAdministrator(req,res,next);
 };
 registerShiftAttendance(app,{pool,protect:[requireSession,attendanceAccess,batchScope],ensureBooks:ensure});
 registerProductionReports(app,{pool,protect,ensureBooks:ensure});
 registerMeterContinuityReport(app,{pool,protect,ensureBooks:ensure});
 registerPreviousReadings(app,{pool,access:[requireSession,batchScope],ensureBooks:ensure,assertSite:(req,site)=>requireLogBookSite(req.logBookScope,site),
  // Sl. No. 8: the open trip the vehicle's previous card ends with, so the screen can ask for its unloading time.
  extra:async({kind,assetId,bookDate,shift,exclude,cardNumber})=>kind==='vehicle'?{openTrip:openTripAnswer(await openTripBefore(pool,{assetId,bookDate,bookShiftCode:shift,cardNumber,aFormNo:cardNumber,timeMode:'without'},{recordId:exclude||null}))}:{}});
 registerMeterGapReasons(app,{pool,access:[requireSession,batchScope],ensureBooks:ensure});
 registerBatchStatusReport(app,{pool,protect,ensureBooks:ensure,lane});
 const batchRecovery=registerVlbBatches(app,{pool,protect:[requireSession,batchScope],recoveryProtect:protect,ensureBooks:ensure,sendOtp:sendDeletionOtp,imageStorage,logBookOps:{readHours:input=>readHours(input),readBreakdownRows:actor=>readBreakdownRows(actor),readTransfers:(db=pool)=>readEntryTransfers(db,pulseMasterSync,undefined,{allowLocalFallback:true}),resolve:resolveLogBookData,insert:insertLogBook,applyHours:(data,actor,hours=readHours)=>applyBreakdownHours(data,{readHours:hours,actor})},approvalOtp,batchEvents});
 registerLogBookDeletion(app,{pool,protect,ensureBooks:ensure,sendOtp:sendDeletionOtp,imageStorage,permittedSites:req=>filterLogBookSites(pool,req.logBookScope),assertSite:(req,site)=>requireLogBookSite(req.logBookScope,site),allowsSite:(req,site)=>siteAllowed(req.logBookScope,site)});

 app.get('/api/reports/operations',...protect,async(req,res,next)=>{
   try{
     const {from,to}=req.query;requireOperationalDate(from);requireOperationalDate(to);
     const valid=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
     if(!valid(from)||!valid(to)||to<from||(Date.parse(to)-Date.parse(from))/86400000>365)return res.status(400).json({error:'Choose a valid date range of at most 366 days.'});
     await ensure();
     // parts=logbooks: Trip Timing & Gap and Loading Equipment-wise do not use the scanned cards, which only the Scans
     // report shows, nor the scan and entry details of each saved card (TIMING_UNUSED_CARD_FIELDS), so that reading
     // leaves them out. Any other value, or none, reads everything as before.
     const withScans=req.query.parts!=='logbooks';
     // Since 3 Dec 2026 the log-books-only reading takes each site-day's cards from its ready piece while the piece still
     // matches the cards (server/services/logbook-pieces.mjs); the answer is the same as before.
     if(!withScans){
      const reading=await timingReading(pool,{from,to,scope:req.logBookScope,login:req.session.login||req.session.name},{
       share:task=>lane.run(reportKey('operations',req,{withScans}),task),
       filterSites:scope=>filterLogBookSites(pool,scope),
       readMasters:readOperationsMasters,
       // 17 Nov 2026: the per-person live read came back empty while the ELB saves read Pulse-II's stored copy of Pulse's
       // breakdown list; the report reads the same stored copy first and the live read only when there is no copy.
       readBreakdowns:pulseMasterSync?(login,options)=>readReportBreakdowns(()=>readBreakdownRows(login),options):null});
      res.set('Cache-Control','no-store');
      // scanConnected is null when the scanned cards were not asked for, so a screen cannot read it as "not connected".
      // 6 Dec 2026: Trip Timing & Gap works its steps out in the browser again, so the approved exception times of the
      // dates (the caller's sites only) go with the cards; read at each download, never kept with the reading.
      const tripExceptions=await approvedExceptionRules(pool,{from,to,scope:req.logBookScope});
      return await sendJsonInChunks(res,{...reading,cards:[],scanConnected:null,tripExceptions});
     }
     // A month of cards with all their details, read again by everyone who opens the report: it goes through the report
     // lane with Batch Status and Manpower, so only a few heavy readings hold database connections at once, and people
     // asking for the same dates with the same site access while one is running share it.
     const body=await lane.run(reportKey('operations',req,{withScans}),async()=>{
     // The database leaves out the card fields this reading drops anyway (scan and entry details, copied breakdowns),
     // so neither Postgres nor this server moves and parses them: they were most of each card's bytes.
     const sourceRecords=(await activeBookReader(pool).query("SELECT id,book_no,book_type,data - $3::text[] AS data FROM mis_log_books WHERE deleted_at IS NULL AND book_date>=$$2026-11-01$$ AND book_date BETWEEN $1 AND $2 AND book_type IN ('vehicle','equipment') ORDER BY book_date,id",[from,to,OPERATIONS_UNUSED_CARD_FIELDS])).rows;
     const visibleRecords=sourceRecords.filter(r=>siteAllowed(req.logBookScope,r.data.location));
     const vehicleRecords=visibleRecords.filter(r=>r.book_type==='vehicle');
     // The full reading keeps only each trip row's counts, which come from the card's own rows: it skips the second
     // read of every card with a handover trip since 1 Nov and the linking across them. Trip Timing still links them.
     const linked=withVlbTripCounts(vehicleRecords);
     const records=logBooksForOperations([...linked,...visibleRecords.filter(r=>r.book_type!=='vehicle')]);
     const {assets,shifts}=await readOperationsMasters(req.logBookScope);
     // Loading Equipment-wise Report: the stage of every batch in the dates, and the site machines of those batches with no saved ELB.
     const staged=(await pool.query("SELECT to_regclass('mis_vlb_batch_fleet') AS fleet")).rows[0]?.fleet;
     const batches=staged?(await pool.query("SELECT site,book_date::text AS date,shift,CASE WHEN closed_at IS NOT NULL THEN 'closed' ELSE stage END AS stage FROM mis_vlb_batches WHERE deleted_at IS NULL AND archived_at IS NULL AND book_date>=$$2026-11-01$$ AND book_date BETWEEN $1 AND $2 ORDER BY book_date,id",[from,to])).rows.filter(r=>siteAllowed(req.logBookScope,r.site)):[];
     const fleet=staged?(await pool.query("SELECT b.site,b.book_date::text AS date,b.shift,f.asset_id::text AS \"assetId\",f.door,f.equipment_name AS name,f.equipment_group AS \"group\" FROM mis_vlb_batch_fleet f JOIN mis_vlb_batches b ON b.id=f.batch_id WHERE b.deleted_at IS NULL AND b.archived_at IS NULL AND f.logbook_id IS NULL AND b.book_date>=$$2026-11-01$$ AND b.book_date BETWEEN $1 AND $2 ORDER BY b.book_date,b.id,f.door",[from,to])).rows.filter(r=>siteAllowed(req.logBookScope,r.site)):[];
     const scans=await readOperationsScanCards({from,to},req.logBookScope);
     return {records,assets,shifts,batches,fleet,cards:scans.cards,scanConnected:scans.scanConnected};
     });
     // Only the log-books-only reading above reads the Pulse breakdowns.
     const pulse={pulseBreakdowns:null,pulseBreakdownsError:''};
     // Written in pieces so that a month of cards does not stop the server for seconds (chunked-json.mjs).
     res.set('Cache-Control','no-store');
     await sendJsonInChunks(res,{...body,...pulse});
   }catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error)}
 });
 // The step reading (owner, 18 Nov 2026, second stage): the twelve step reports get only the lines of the steps open.
 registerOperationsSteps(app,{pool,protect,ensure,lane,readMasters:readOperationsMasters,readScanCards:readOperationsScanCards});
 // 3 Dec 2026: Trip Timing & Gap and Loading (Chart) ask the server for their open steps (timing-steps-api.mjs). The
 // reading is the same log-books-only reading as /api/reports/operations?parts=logbooks, Pulse read apart per person.
 // Since the review of 3 Dec 2026 it is read by site-day (the list with fingerprints, then only the site-days the step
 // thread does not hold) and the step thread does the rest; this thread passes the bytes on.
 // readBreakdownRows is defined further down; it is called only when a report opens, after this function has run.
 const timingSteps=registerTimingSteps(app,{protect,ensure,lane,
  readMarks:({from,to,scope})=>readingMarks(pool,{from,to,scope}),
  readDayList:(req,{from,to})=>timingDayList(pool,{from,to,scope:req.logBookScope},{filterSites:scope=>filterLogBookSites(pool,scope),readMasters:readOperationsMasters}),
  readDays:(req,{days,live})=>timingDays(pool,{days,live}),
  approvedRules:({from,to,scope})=>approvedExceptionRules(pool,{from,to,scope}),
  readBreakdowns:pulseMasterSync?(login,options)=>readReportBreakdowns(()=>readBreakdownRows(login),options):null});
 // The masters both Operations readings use, inside the caller's sites.
 async function readOperationsMasters(scope){
     const masters=(await pool.query("SELECT id,master_name,record_data FROM master_records WHERE master_name=ANY($1::text[])",[['Equipment master','Shift Master']])).rows;
     const assets=masters.filter(r=>r.master_name==='Equipment master').map(({id,record_data:r})=>({id:String(id),door:equipmentDoorNumber(r),site:text(r.currentLocation||r.site||r.location),kind:assetBookKind(r),...(isLmv(r)&&isLoadingMachine(r)?{loading:true}:{}),group:text(r.group||r.equipmentGroup),name:text(r.equipmentName||r.equipment||r.name),chassis:text(r.chassisNo||r.chassis)}));
     const shifts=masters.filter(r=>r.master_name==='Shift Master').map(({id,record_data:r})=>({id:String(id),name:text(r.shiftName||r.name||r.shift),site:text(r.site||r.siteName),shiftCode:text(r.shiftCode)}));
     return {assets:assets.filter(r=>siteAllowed(scope,r.site)),shifts:shifts.filter(r=>siteAllowed(scope,r.site))};
 }
 // The scanned cards of the dates (Scan Review & Reconciliation), inside the caller's sites.
 async function readOperationsScanCards({from,to},scope){
     const exists=(await pool.query("SELECT to_regclass('mis_scan_cards') AS cards,to_regclass('mis_scan_batches') AS batches")).rows[0];
     const scanRows=exists?.cards&&exists?.batches?(await activeBookReader(pool).query(`SELECT c.id,c.filename,c.status,c.draft,c.error,c.logbook_id,l.book_no,b.kind,to_char(c.created_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS scanned_date,to_jsonb(b)->'expected_context'->>'cardShift' AS card_shift FROM mis_scan_cards c JOIN mis_scan_batches b ON b.id=c.batch_id LEFT JOIN mis_log_books l ON l.id=c.logbook_id AND l.book_date>=$$2026-11-01$$ WHERE ${operationalScanSql('c')} AND COALESCE(to_jsonb(b)->'expected_context'->>'logBookKind','')<>'lmv' AND (c.draft->>'bookDate' BETWEEN $1 AND $2 OR to_char(c.created_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') BETWEEN $1 AND $2 OR c.draft ? '__caliberUtf8JsonV1') ORDER BY c.created_at,c.ordinal`,[from,to])).rows:[];
     const cards=scanCardsForOperations(scanRows.map(decodeScanRow).filter(c=>{const date=c.draft?.bookDate||c.scanned_date;return date>=from&&date<=to&&siteAllowed(scope,c.draft?.location);}));
     return {cards,scanConnected:Boolean(exists?.cards&&exists?.batches)};
 }
 app.get(['/api/log-books/options','/api/shift-attendance'],requireSession,(req,res,next)=>req.path==='/api/shift-attendance'?attendanceAccess(req,res,next):batchEditAccess(req,res,next),batchScope,async(req,res,next)=>{
   try{await ensure();
     const batchPicker=req.path==='/api/log-books/options'&&req.query.view==='batch-picker';
     const {rows}=await pool.query("SELECT id,master_name,record_data FROM master_records WHERE master_name=ANY($1::text[]) ORDER BY id",[batchPicker?['Shift Master','Users & employees','Region master',...woNames]:['Equipment master','Vehicle transfers','Shift Master','Users & employees','Employee master','ERP Employee master','Region master','C-Dir Employee master',...woNames]]);
     const assets=[],employees=[],shifts=[],workOrders=[],regionSites=[];const hasEmployees=rows.some(r=>r.master_name==='C-Dir Employee master');
     for(const row of rows){const r=row.record_data;
       if(row.master_name==='Equipment master'){const site=text(r.currentLocation||r.site||r.location);assets.push({id:String(row.id),door:text(r.door||r.doorNo||equipmentDoorNumber(r)),registration:text(r.registration||r.reg),name:text(r.equipmentName||r.equipment||r.name||r.group),group:text(r.group||r.equipmentGroup),make:text(r.make||r.manufacturer),model:text(r.model||r.equipmentModel),kind:assetBookKind(r),category:text(r.category||r.equipmentCategory),...(r.misCategory?{misCategory:r.misCategory}:{}),lmv:isLmv(r),noTrips:isNoTripVehicle(r),...(isLmv(r)?{lmvDoor:text(r.door)||text(r.doorNo),registration:text(r.registration)||text(r.reg)||text(r.registrationNumber)}:{}),site});}
       if(row.master_name==='Employee master'||row.master_name==='ERP Employee master'||row.master_name==='C-Dir Employee master'||(!hasEmployees&&row.master_name==='Users & employees'))employees.push({id:String(row.id),name:text(r.employee||r.name||r.login),caliberId:employeeCode(r),caliberCode:employeeIdentity(r).caliberCode,employeeCode:text(r.employeeCode||r.erpEmployeeCode),masterName:row.master_name,site:text(r.site||r.location||r.currentLocation),designation:text(r.currentDesignationName)||text(r.designationName)||text(r.designation)||text(r.userGroup),department:text(r.currentDepartmentName)||text(r.departmentName)||text(r.department),status:text(r.status),...(r.hrListed===false?{hrListed:false}:{}),...(r.hrLeft===true?{hrLeft:true}:{}),...(Array.isArray(r.siteMoves)&&r.siteMoves.length?{siteMoves:r.siteMoves.map(move=>({from:move.from,to:move.to,fromDate:move.fromDate,at:move.at}))}:{}),...(Array.isArray(r.dayWorks)&&r.dayWorks.length?{dayWorks:r.dayWorks.map(d=>({number:d.number,homeSite:d.homeSite,workSite:d.workSite,from:d.from,to:d.to}))}:{})});
       if(row.master_name==='Shift Master'){const site=text(r.site||r.siteName);shifts.push({id:String(row.id),name:text(r.shiftName||r.name||r.shift),site,shiftCode:text(r.shiftCode),status:text(r.status),sourceMissing:Boolean(r.sourceMissing),effectiveFrom:text(r.effectiveFrom),effectiveTo:text(r.effectiveTo),startTime:text(r.startTime||r.start),endTime:text(r.endTime||r.end)});}
       if(woNames.includes(row.master_name)&&!r.sourceMissing)workOrders.push({id:String(row.id),number:woNumber(r),jobs:workOrderJobTypes(r),status:text(r.status),site:text(r.site||r.location),workOrderDate:text(r.workOrderDate),begin:text(r.commencementDate),end:text(r.completionDate)});
       if(row.master_name==='Region master')regionSites.push(...displaySiteSelection(r.sites));
     }
     const allowed=site=>siteAllowed(req.logBookScope,site);
     const entryTransfers=batchPicker?[]:await readEntryTransfers(pool,pulseMasterSync,rows.filter(r=>r.master_name==='Vehicle transfers').map(r=>r.record_data),{allowLocalFallback:true});
     const historyAssets=attachTransferHistory(rows.filter(r=>r.master_name==='Equipment master').map(r=>({...r.record_data,id:String(r.id)})),entryTransfers);
     const historyById=new Map(historyAssets.map(asset=>[asset.id,asset.transferHistory]));
     for(const asset of assets)asset.transferHistory=(historyById.get(asset.id)||[]).map(t=>({equipmentMasterId:asset.id,source:t.source,destination:t.destination,transferDate:t.transferDate,transferTime:t.transferTime,transferEffectiveAt:t.transferEffectiveAt,sourceApprovedAt:t.sourceApprovedAt,destinationAcceptedAt:t.destinationAcceptedAt,status:t.status}));
     const sites=displaySiteSelection(regionSites).filter(allowed).sort();
     const siteNames=new Map(sites.map(site=>[canonicalSiteName(site),site]));
     const siteLabel=site=>siteNames.get(canonicalSiteName(site))||displaySiteName(site);
     const labelSites=records=>records.map(record=>({...record,site:siteLabel(record.site)}));
     const accountLocation=siteLabel(logBookAccountLocation(req.session,req.logBookScope,rows.filter(row=>row.master_name==='Users & employees').map(row=>row.record_data)));
     if(batchPicker)return res.set('Cache-Control','no-store').json({canSelectSite:req.logBookScope.sites===null,accountLocation,sites,shifts:labelSites(shifts.filter(r=>allowed(r.site))),workOrders:labelSites(workOrders.filter(r=>allowed(r.site))),workOrderConnected:workOrders.length>0});
     if(req.path==='/api/shift-attendance'){
       return res.set('Cache-Control','private, no-store').json({
        accountLocation,
        assets:labelSites(assets.filter(r=>r.kind===req.query.kind&&allowed(r.site))),
        employees:employees.filter(r=>displaySiteSelection(r.site).some(allowed)),
        shifts:labelSites(shifts.filter(r=>allowed(r.site))),sites
       });
     }
     const counterRows=(await pool.query("SELECT 'vehicle' AS kind,book_date::text AS book_day,last_number FROM mis_vlb_series_counters WHERE book_date>=$$2026-11-01$$ UNION ALL SELECT book_type AS kind,book_date::text AS book_day,last_number FROM mis_log_book_counters WHERE book_type='equipment' AND book_date>=$$2026-11-01$$")).rows;const bookNumberCounters={vehicle:{},equipment:{}};for(const r of counterRows)bookNumberCounters[r.kind][r.book_day]=Number(r.last_number);
     const vehicleCardCounters={M:{},S:{}};for(const r of (await pool.query('SELECT book_date::text AS book_day,shift,source,last_number FROM mis_vlb_card_counters WHERE book_date>=$$2026-11-01$$')).rows)vehicleCardCounters[r.source][r.book_day+'/'+r.shift]=Number(r.last_number);
     const scanAssets=req.query.logBookKind==='lmv'
       ?assets.filter(asset=>asset.lmv||asset.kind==='equipment').map(asset=>asset.lmv?{...asset,kind:'vehicle'}:asset)
       :assets;
     // Working at another site (HR Pulse, owner 8 Dec 2026): a person working at a site of the login on an entry is in the list,
     // carrying his entries, so every card screen's employee choice offers him there on the entry's dates (employeeAtLocation).
     const visiting=withDeputations(employees,hrDeputations().filter(d=>allowed(d.workSite)));
     res.set('Cache-Control','no-store');res.json({equipmentAliasOtp:aliasOtpEnabled(),canSelectSite:req.logBookScope.sites===null,accountLocation,bookNumberCounters,vehicleCardCounters,assets:labelSites((await withEquipmentAliases(pool,scanAssets)).filter(r=>visibleForEntry(r,allowed))),employees:employees.filter(r=>req.logBookScope.sites===null||displaySiteSelection(r.site).some(allowed)||visiting.has(r)||dayWorksOf(r).some(d=>allowed(d.workSite))).map(r=>visiting.get(r)||r),shifts:labelSites(shifts.filter(r=>allowed(r.site))),sites,workOrders:labelSites(workOrders.filter(r=>allowed(r.site))),workOrderConnected:workOrders.length>0,breakdownHoursConnected:Boolean(pulseMasterSync?.status().connected)});
   }catch(error){next(error)}
 });
 // input.breakdownRows carries a feed read before the caller's advisory lock, and input.client
 // the caller's transaction connection, so a save holds no second pool connection while locked.
 // BD hours read Pulse-II's stored copy of Pulse's breakdown list first (pulse-breakdown-mirror.mjs),
 // so a slow Pulse or an old Pulse sign-in no longer holds cards; the live per-user read is the fallback.
 const readBreakdownRows=async (actor,{forSave=false}={})=>{if(!pulseMasterSync)throw new Error('Pulse breakdown connection unavailable.');return readBreakdownRowsWithMirror(breakdownMirror,()=>pulseMasterSync.readBreakdownRequests({actor}),{liveTimeoutMs:forSave?4500:undefined})};
 // Owner, 12 Dec 2026: a machine whose transfer history does not place it at the site still gets its BD hours (it read
 // as "Pulse could not provide them"): the save holds that card anyway. With no transfer history nothing changes.
 const readHours=async(input,scanSnapshot=null)=>{requireOperationalDate(input.bookDate);if(!pulseMasterSync)throw new Error('Pulse breakdown connection unavailable.');const db=input.client||pool;const assetId=number(input.assetId,'Door number',{integer:true}),shiftId=number(input.shiftId,'Shift',{integer:true});
 // A server-side scan snapshot is usable only at the same master revision. Verify
 // alongside the selected rows so a change (including a duplicate door) falls back.
 const snapshot=scanSnapshot?.masterRevision&&scanSnapshot.transfers===input.entryTransfers?scanSnapshot:null;
 const rows=(await db.query(snapshot
  ? "SELECT id,master_name,record_data,(SELECT revision::text FROM data_revisions WHERE revision_key='master-data') AS master_revision FROM master_records WHERE id=ANY($1::bigint[])"
  : 'SELECT id,master_name,record_data FROM master_records WHERE id=ANY($1::bigint[])',[[assetId,shiftId]])).rows;
 const asset=rows.find(r=>String(r.id)===String(assetId)&&r.master_name==='Equipment master')?.record_data,lmv=Boolean(asset&&isLmv(asset)),baseShift=rows.find(r=>String(r.id)===String(shiftId)&&r.master_name==='Shift Master')?.record_data,shift=input.manualEntry||input.manualShiftOverride||isManualShift(input.manualShift)?manualShiftWindow(input,baseShift,['day','night'].includes(input.manualShift)?(await db.query("SELECT id,record_data FROM master_records WHERE master_name='Shift Master'")).rows.map(row=>({...row.record_data,id:String(row.id)})):[],{flexible:lmv}):baseShift;if(!asset||!baseShift||!shift)fail('Select valid vehicle and shift masters.');let portion=null;
 const matched=snapshot&&rows[0]?.master_revision===snapshot.masterRevision
  ?snapshot.assets.find(row=>String(row.id)===String(assetId)):null;
 if(Array.isArray(matched?.transferHistory)){
  requireEntrySiteOnDate({...asset,id:String(assetId)},matched.transferHistory,input.location,input.bookDate);
 }else{const all=(await db.query("SELECT id,master_name,record_data FROM master_records WHERE master_name=ANY($1::text[])",[['Equipment master','Vehicle transfers']])).rows;const transfers=input.entryTransfers||await readEntryTransfers(db,pulseMasterSync,all.filter(r=>r.master_name==='Vehicle transfers').map(r=>r.record_data),{allowLocalFallback:true});const historical=attachTransferHistory(all.filter(r=>r.master_name==='Equipment master').map(r=>({...r.record_data,id:String(r.id)})),transfers).find(r=>r.id===String(assetId));requireEntrySiteOnDate(historical||{...asset,id:String(assetId)},historical?.transferHistory||[],input.location,input.bookDate);}if(!lmv&&canonicalSiteName(shift.site||shift.siteName)!==canonicalSiteName(input.location))fail('Vehicle and shift must belong to this location.');const breakdownRows=input.breakdownRows??await readBreakdownRows(input.actor),copyAt=mirrorReadAt(breakdownRows);const summary=summarizePulseHours({rows:snapshot&&copyAt?scanBreakdownsAtSite(breakdownRows,input.location):breakdownRows,date:input.bookDate,site:input.location,asset,shift,shiftHours:Number(input.shiftHours),runningHours:input.runningHours==null?null:Number(input.runningHours),portion,...(copyAt?{now:Math.min(copyAt,Date.now())}:{})});return copyAt?withPulseCopyTime(summary,copyAt):summary;};
  // Owner, 17 Nov 2026: ELB BD hours filled from Pulse worked out again after the machine match fix (dry run first).
  registerElbPulseRepair(app,{pool,protect,readBreakdownRows});
  // Zero-trip attendance (owner, 24 Nov 2026): the driver's biometric punch for a card entered with 0 trips
  // (shared/zero-trip-attendance.mjs). HR Pulse answers with every punch of the dates, so one answer is kept for a
  // minute and shared by every card of that date.
  const punchReads=new Map();
  const sharedPunches=range=>{const key=range.from+'|'+range.to,now=Date.now();for(const [k,v] of punchReads)if(now-v.at>60_000)punchReads.delete(k);
   const held=punchReads.get(key);if(held)return held.read;const read=hrPunches(range);read.catch(()=>punchReads.delete(key));punchReads.set(key,{at:now,read});return read;};
  app.post('/api/log-books/attendance-check',requireSession,batchEditAccess,batchScope,async(req,res)=>{try{
   const {location,bookDate,cardShift}=req.body||{};
   requireLogBookSite(req.logBookScope,location);
   if(!validCardDate(bookDate))fail('Enter a valid book date.');
   const employeeId=number(req.body?.employeeId,'Driver',{integer:true});
   const row=(await pool.query("SELECT record_data FROM master_records WHERE id=$1 AND master_name=ANY($2::text[])",[employeeId,['Users & employees','C-Dir Employee master','ERP Employee master','Employee master']])).rows[0];
   if(!row)fail('Select the driver from the employee master.');
   const r=row.record_data||{},code=employeeCode(r)||employeeIdentity(r).caliberCode;
   const read=await readBiometricDays({pool,hrPunches:sharedPunches,site:location,...attendanceRange(bookDate,cardShift),numbers:[code]});
   res.set('Cache-Control','no-store').json(zeroTripAttendance({days:read.days,code,bookDate,cardShift,machine:read.machine}));
  }catch(e){res.status(e.status||400).json({error:e.message});}});
  app.post('/api/log-books/hours',requireSession,batchEditAccess,batchScope,async(req,res)=>{try{requireLogBookSite(req.logBookScope,req.body.location);res.set('Cache-Control','no-store').json(await readHours({...req.body,client:undefined,breakdownRows:undefined,entryTransfers:undefined,actor:req.session.login||req.session.name}));}catch(e){res.status(e.status||400).json({error:e.message});}});
 app.get('/api/drill-log-books',...protect,async(req,res,next)=>{
  try{
   await ensure();
   const permittedSites=await filterLogBookSites(pool,req.logBookScope);
   const {rows}=await activeBookReader(pool).query(`SELECT id,book_no,book_type,data,revision,created_at,updated_at FROM mis_log_books WHERE deleted_at IS NULL AND book_type='dlb' AND ($1::text[] IS NULL OR site=ANY($1::text[])) ORDER BY id DESC LIMIT 100`,[permittedSites]);
   res.set('Cache-Control','no-store').json({records:rows});
  }catch(error){next(error)}
 });
 app.post('/api/drill-log-books',...protect,async(req,res,next)=>{
  let client;
  try{
   await ensure();
   const approval=await attachMeterFaultApproval(pool,{...(req.body||{}),bookKind:'dlb'});const data=normalizeDrillLogBook({...req.body,meterFaultApproval:approval});requireLogBookSite(req.logBookScope,data.location);
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.batchId))fail('Open the DLB stage from Create Batch before saving.',409);
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.requestKey))fail('Invalid save reference.');
   const ids=[data.assetId,data.employeeId,data.shiftId,...(data.workOrderId?[data.workOrderId]:[])];
   const masters=(await pool.query('SELECT id,master_name,record_data FROM master_records WHERE id=ANY($1::bigint[])',[ids])).rows;
   const assetRow=masters.find(row=>String(row.id)===String(data.assetId)&&row.master_name==='Equipment master');
   const employeeRow=masters.find(row=>String(row.id)===String(data.employeeId)&&['Users & employees','C-Dir Employee master','ERP Employee master','Employee master'].includes(row.master_name));
   const shiftRow=masters.find(row=>String(row.id)===String(data.shiftId)&&row.master_name==='Shift Master');
   const asset=assetRow?.record_data,employee=employeeRow?.record_data,shift=shiftRow?.record_data;
   if(!asset||!isDrillMachine(asset))fail('Select a drill machine from the Equipment Master.');
   // The drill's site is the one it had on the card's date, by the transfer rule every other book uses (17 Dec 2026), never
   // its site today: a drill transferred since still takes its earlier cards at the site it left. Read before the
   // transaction, with the whole master, so a door two sites share is not taken as this drill's transfer.
   {const entryMasters=(await pool.query('SELECT id,master_name,record_data FROM master_records WHERE master_name=ANY($1::text[])',[['Equipment master','Vehicle transfers']])).rows;
    const entryTransfers=await readEntryTransfers(pool,pulseMasterSync,entryMasters.filter(row=>row.master_name==='Vehicle transfers').map(row=>row.record_data),{allowLocalFallback:true});
    const dated=attachTransferHistory(entryMasters.filter(row=>row.master_name==='Equipment master').map(row=>({...row.record_data,id:String(row.id)})),entryTransfers).find(row=>row.id===String(data.assetId));
    requireEntrySiteOnDate(dated||{...asset,id:String(data.assetId)},dated?.transferHistory||[],data.location,data.bookDate);}
   if(!employee||!employeeAtLocation(employee,data.location,data.bookDate))fail('Select an operator assigned to this location.');
   if(!shift||canonicalSiteName(shift.site||shift.siteName)!==canonicalSiteName(data.location))fail('Select a shift assigned to this location.');
   let workOrder=null;
   if(data.workOrderId){const row=masters.find(item=>String(item.id)===String(data.workOrderId)&&woNames.includes(item.master_name));workOrder=row?.record_data;if(!workOrder||!matchingWorkOrders([{...workOrder,id:String(row.id)}],data.location,data.bookDate).length)fail('Select an active Work Order for this location and date.');}
   Object.assign(data,{rigNo:text(asset.door||asset.doorNo||equipmentDoorNumber(asset)),rigName:text(asset.equipmentName||asset.equipment||asset.name||asset.group),operatorName:text(employee.employee||employee.name||employee.login),caliberId:employeeCode(employee),shiftName:text(shift.shiftName||shift.name||shift.shift),workOrderContract:workOrder?woNumber(workOrder):''});
   client=await pool.connect();await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[data.requestKey]);
   const batch=(await client.query('SELECT *,book_date::text AS report_date FROM mis_vlb_batches WHERE id=$1 AND archived_at IS NULL AND deleted_at IS NULL FOR UPDATE',[data.batchId])).rows[0];
   if(!batch||batch.closed_at)fail('This batch is unavailable. Open an active batch at the DLB stage.',409);
   // The four modules of a batch are worked together (shared/batch-modules-together.mjs): DLB in every open stage.
   if(batch.stage!=='dlb_open'&&!batchStagesFree())fail('DLB entry is available only after LMV is locked and before DLB is locked.',409);
   if(canonicalSiteName(batch.site)!==canonicalSiteName(data.location)||batch.report_date!==data.bookDate)fail('The DLB must retain its batch site and date.',409);
   // DLB period and batch eligibility share the rule used by the batch detail and form.
   if(!drillShiftEntryAllowed(shift,batch.shift,data.shiftPeriod))fail('Select the shift belonging to this batch.',409);
   const periodIssue=drillBatchShiftIssue(data.shiftPeriod,batch.shift,{site:batch.site});if(periodIssue)fail(periodIssue,409);
   // One person, one site per date and shift (server/rules/driver-one-site-per-shift.mjs), for the drill operator too:
   // the shift is the batch's, or Day / Night when the Shift Master entry is named so. (The edit below cannot change
   // the operator, the shift, the date or the site, so it does not ask again.)
   await assertOneSitePerShift(client,{...data,bookShiftCode:batch.shift});
   const prior=(await activeBookReader(client).query("SELECT id,book_no,book_type,data,revision,created_at,updated_at,created_by FROM mis_log_books WHERE request_key=$1",[data.requestKey])).rows[0];
   if(prior){if(prior.created_by!==(req.session.login||req.session.name)||prior.book_type!=='dlb')fail('Save reference already used.',409);await client.query('COMMIT');client.release();client=null;return res.json(prior);}
   // A card left behind by a deleted batch (batch deletion retires VLB cards only) is not a duplicate.
   const duplicate=(await activeBookReader(client).query("SELECT l.book_no FROM mis_log_books l WHERE l.book_type='dlb' AND l.deleted_at IS NULL AND l.book_date=$1 AND l.site=$2 AND l.asset_id=$3 AND (l.data->>'shiftPeriod'=$4 OR (COALESCE(l.data->>'shiftPeriod','')='' AND l.data->>'shiftId'=$5)) AND NOT EXISTS(SELECT 1 FROM mis_dlb_batch_entries e JOIN mis_vlb_batches b ON b.id=e.batch_id WHERE e.logbook_id=l.id AND b.deleted_at IS NOT NULL) LIMIT 1",[data.bookDate,data.location,data.assetId,data.shiftPeriod,String(data.shiftId)])).rows[0];
   if(duplicate)fail(`A Drill Log Book already exists for this rig, date and drill shift: ${duplicate.book_no}.`,409);
   await keepOpeningGaps(client,'dlb',data,req.body,{});
   const counter=(await client.query("INSERT INTO mis_log_book_counters(book_type,book_date,last_number) VALUES('dlb',$1,1) ON CONFLICT(book_type,book_date) DO UPDATE SET last_number=mis_log_book_counters.last_number+1 RETURNING last_number",[data.bookDate])).rows[0].last_number;
   const [year,month,day]=data.bookDate.split('-'),bookNo=`CAL/DLB/${day}-${month}-${year.slice(-2)}/${String(counter).padStart(3,'0')}`;
   const result=(await client.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by) VALUES($1,'dlb',$2,$3,$4,$5::jsonb,$6,$7) RETURNING id,book_no,book_type,data,revision,created_at,updated_at",[bookNo,data.bookDate,data.location,data.assetId,JSON.stringify(data),data.requestKey,req.session.login||req.session.name])).rows[0];
   await client.query('INSERT INTO mis_dlb_batch_entries(batch_id,logbook_id,snapshot) VALUES($1,$2,$3::jsonb)',[batch.id,result.id,JSON.stringify(result)]);
   await client.query('COMMIT');client.release();client=null;filterLogBookSites.remember(data.location);res.status(201).json(result);
  }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});if(error.status)return res.status(error.status).json({error:error.message});next(error)}finally{client?.release()}
 });
 app.put('/api/drill-log-books/:id',...protect,async(req,res,next)=>{
  let client;
  try{
   await ensure();if(!/^\d+$/.test(req.params.id))fail('Invalid Drill Log Book.',400);
   const approval=await attachMeterFaultApproval(pool,{...(req.body||{}),bookKind:'dlb'});const data=normalizeDrillLogBook({...req.body,meterFaultApproval:approval});requireLogBookSite(req.logBookScope,data.location);
   // Every field of a saved DLB can be corrected except its batch, site and date (MIS, 26 Dec 2026). A rig, operator,
   // shift, Day / Night or Work Order that changes passes the checks a new card passes; one that stays is not judged
   // again, so a card whose drill or operator has since left the site can still be edited. The masters are read before
   // the transaction; the revision check below makes the locked card the one compared here.
   const before=(await activeBookReader(pool).query("SELECT asset_id,site,data FROM mis_log_books WHERE id=$1 AND book_type='dlb' AND deleted_at IS NULL",[req.params.id])).rows[0];
   if(!before)fail('Drill Log Book is unavailable.',404);requireLogBookSite(req.logBookScope,before.site);
   const was=before.data||{},differs=(next,old)=>String(next??'')!==String(old??'');
   const changed={asset:differs(data.assetId,before.asset_id),employee:differs(data.employeeId,was.employeeId),shift:differs(data.shiftId,was.shiftId),period:differs(data.shiftPeriod,was.shiftPeriod),workOrder:differs(data.workOrderId||'',was.workOrderId||'')};
   const names={};let newShift=null;
   if(Object.values(changed).some(Boolean)){
    if(data.bookDate!==was.bookDate||canonicalSiteName(data.location)!==canonicalSiteName(before.site))fail('The DLB must retain its batch, site and date.',409);
    const masters=(await pool.query('SELECT id,master_name,record_data FROM master_records WHERE id=ANY($1::bigint[])',[[data.assetId,data.employeeId,data.shiftId,...(data.workOrderId?[data.workOrderId]:[])]])).rows;
    if(changed.asset){
     const asset=masters.find(row=>String(row.id)===String(data.assetId)&&row.master_name==='Equipment master')?.record_data;
     if(!asset||!isDrillMachine(asset))fail('Select a drill machine from the Equipment Master.');
     const entryMasters=(await pool.query('SELECT id,master_name,record_data FROM master_records WHERE master_name=ANY($1::text[])',[['Equipment master','Vehicle transfers']])).rows;
     const entryTransfers=await readEntryTransfers(pool,pulseMasterSync,entryMasters.filter(row=>row.master_name==='Vehicle transfers').map(row=>row.record_data),{allowLocalFallback:true});
     const dated=attachTransferHistory(entryMasters.filter(row=>row.master_name==='Equipment master').map(row=>({...row.record_data,id:String(row.id)})),entryTransfers).find(row=>row.id===String(data.assetId));
     requireEntrySiteOnDate(dated||{...asset,id:String(data.assetId)},dated?.transferHistory||[],data.location,data.bookDate);
     Object.assign(names,{rigNo:text(asset.door||asset.doorNo||equipmentDoorNumber(asset)),rigName:text(asset.equipmentName||asset.equipment||asset.name||asset.group)});
    }
    if(changed.employee){
     const employee=masters.find(row=>String(row.id)===String(data.employeeId)&&['Users & employees','C-Dir Employee master','ERP Employee master','Employee master'].includes(row.master_name))?.record_data;
     if(!employee||!employeeAtLocation(employee,data.location,data.bookDate))fail('Select an operator assigned to this location.');
     Object.assign(names,{operatorName:text(employee.employee||employee.name||employee.login),caliberId:employeeCode(employee)});
    }
    if(changed.shift||changed.period){
     newShift=masters.find(row=>String(row.id)===String(data.shiftId)&&row.master_name==='Shift Master')?.record_data;
     if(!newShift||canonicalSiteName(newShift.site||newShift.siteName)!==canonicalSiteName(data.location))fail('Select a shift assigned to this location.');
     names.shiftName=text(newShift.shiftName||newShift.name||newShift.shift);
    }
    if(changed.workOrder){
     let workOrder=null;
     if(data.workOrderId){const row=masters.find(item=>String(item.id)===String(data.workOrderId)&&woNames.includes(item.master_name));workOrder=row?.record_data;if(!workOrder||!matchingWorkOrders([{...workOrder,id:String(row.id)}],data.location,data.bookDate).length)fail('Select an active Work Order for this location and date.');}
     names.workOrderContract=workOrder?woNumber(workOrder):'';
    }
   }
   client=await pool.connect();await client.query('BEGIN');await lockVlbBatchWrites(client);
   const record=(await activeBookReader(client).query("SELECT * FROM mis_log_books WHERE id=$1 AND book_type='dlb' AND deleted_at IS NULL FOR UPDATE",[req.params.id])).rows[0];
   if(!record)fail('Drill Log Book is unavailable.',404);requireLogBookSite(req.logBookScope,record.site);
   if(Number(req.body?.revision)!==Number(record.revision))fail('This Drill Log Book changed. Reload it before saving.',409);
   const batch=(await client.query("SELECT b.* FROM mis_dlb_batch_entries e JOIN mis_vlb_batches b ON b.id=e.batch_id WHERE e.logbook_id=$1 AND b.archived_at IS NULL AND b.deleted_at IS NULL FOR UPDATE OF b",[record.id])).rows[0];
   if(!batch||batch.closed_at||batch.stage!=='dlb_open'&&!batchStagesFree())fail(batchStagesFree()?'This batch is closed. Reopen it before changing DLB entries.':'DLB entries can be edited only while DLB is open.',409);
   const prior=record.data||{};
   if(String(data.batchId)!==String(batch.id)||data.bookDate!==prior.bookDate||canonicalSiteName(data.location)!==canonicalSiteName(record.site))fail('The DLB must retain its batch, site and date.',409);
   const next={...prior,...data,rigNo:prior.rigNo,rigName:prior.rigName,operatorName:prior.operatorName,caliberId:prior.caliberId,shiftName:prior.shiftName,workOrderContract:prior.workOrderContract,...names,requestKey:prior.requestKey};
   if(changed.shift||changed.period){
    if(!drillShiftEntryAllowed(newShift,batch.shift,data.shiftPeriod))fail('Select the shift belonging to this batch.',409);
    const periodIssue=drillBatchShiftIssue(data.shiftPeriod,batch.shift,{site:batch.site});if(periodIssue)fail(periodIssue,409);
   }
   // One person, one site per date and shift: asked again when the person or the shift is another one.
   if(changed.employee||changed.shift||changed.period)await assertOneSitePerShift(client,{...next,bookShiftCode:batch.shift},record.id);
   if(changed.asset||changed.shift||changed.period){
    const duplicate=(await activeBookReader(client).query("SELECT l.book_no FROM mis_log_books l WHERE l.book_type='dlb' AND l.deleted_at IS NULL AND l.id<>$6 AND l.book_date=$1 AND l.site=$2 AND l.asset_id=$3 AND (l.data->>'shiftPeriod'=$4 OR (COALESCE(l.data->>'shiftPeriod','')='' AND l.data->>'shiftId'=$5)) AND NOT EXISTS(SELECT 1 FROM mis_dlb_batch_entries e JOIN mis_vlb_batches b ON b.id=e.batch_id WHERE e.logbook_id=l.id AND b.deleted_at IS NOT NULL) LIMIT 1",[prior.bookDate,record.site,data.assetId,data.shiftPeriod,String(data.shiftId),record.id])).rows[0];
    if(duplicate)fail(`A Drill Log Book already exists for this rig, date and drill shift: ${duplicate.book_no}.`,409);
   }
   // What the card held before a rig, operator, shift or Work Order change, with who changed it and when.
   const moved=Object.entries({rigNo:changed.asset,operatorName:changed.employee,caliberId:changed.employee,shiftName:changed.shift,shiftPeriod:changed.period,workOrderContract:changed.workOrder}).filter(([,yes])=>yes).map(([key])=>key);
   if(moved.length)next.identityChanges=[...(Array.isArray(prior.identityChanges)?prior.identityChanges:[]).slice(-19),{by:req.session.login||req.session.name,at:new Date().toISOString(),from:Object.fromEntries(moved.map(key=>[key,prior[key]??''])),to:Object.fromEntries(moved.map(key=>[key,next[key]??'']))}];
   const saved=(await client.query("UPDATE mis_log_books SET data=$1::jsonb,asset_id=$3,updated_at=NOW(),revision=revision+1 WHERE id=$2 RETURNING id,book_no,book_type,data,revision,created_at,updated_at",[JSON.stringify(next),record.id,data.assetId])).rows[0];
   await client.query('UPDATE mis_dlb_batch_entries SET snapshot=$1::jsonb WHERE logbook_id=$2',[JSON.stringify(saved),record.id]);
   await client.query('COMMIT');client.release();client=null;res.json(saved);
  }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});if(error.status)return res.status(error.status).json({error:error.message});next(error)}finally{client?.release()}
 });
 app.delete('/api/drill-log-books/:id',...protect,async(req,res,next)=>{
  let client;
  try{
   await ensure();if(!/^\d+$/.test(req.params.id))fail('Invalid Drill Log Book.',400);
   const actor=await vlbBatchActor(pool,req.session);if(!isMisAdministrator(req.session)&&!actor.mis)fail('Only an MIS administrator can delete DLB entries.',403);
   client=await pool.connect();await client.query('BEGIN');await lockVlbBatchWrites(client);
   const record=(await activeBookReader(client).query("SELECT * FROM mis_log_books WHERE id=$1 AND book_type='dlb' AND deleted_at IS NULL FOR UPDATE",[req.params.id])).rows[0];
   if(!record)fail('Drill Log Book is unavailable.',404);requireLogBookSite(req.logBookScope,record.site);
   const batch=(await client.query("SELECT b.* FROM mis_dlb_batch_entries e JOIN mis_vlb_batches b ON b.id=e.batch_id WHERE e.logbook_id=$1 FOR UPDATE OF b",[record.id])).rows[0];
   if(!batch||batch.closed_at||batch.stage!=='dlb_open'&&!batchStagesFree())fail(batchStagesFree()?'This batch is closed. Reopen it before deleting DLB entries.':'DLB entries can be deleted only while DLB is open.',409);
   if(Number(req.body?.revision)!==Number(record.revision))fail('This Drill Log Book changed. Reload it before deleting.',409);
   await client.query('UPDATE mis_log_books SET deleted_at=NOW(),revision=revision+1 WHERE id=$1',[record.id]);await client.query('DELETE FROM mis_dlb_batch_entries WHERE logbook_id=$1',[record.id]);
   await client.query('COMMIT');client.release();client=null;res.json({deleted:true});
  }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});if(error.status)return res.status(error.status).json({error:error.message});next(error)}finally{client?.release()}
 });
 app.get('/api/log-books/:kind',...protect,async(req,res,next)=>{
   try{await ensure();if(!['vehicle','equipment','lmv'].includes(req.params.kind))return res.status(400).json({error:'Invalid log book type.'});
     // Exact, indexed confirmation of the caller's own new card. No historical
     // register/site scan or optional handover lookup can delay this answer.
     if(req.query.saveReference!==undefined){
      const reference=String(req.query.saveReference);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reference))return res.status(400).json({error:'Invalid save reference.'});
      const record=(await activeBookReader(pool).query(`SELECT id,book_no,book_type,data,revision,created_at,updated_at FROM mis_log_books WHERE request_key=$1 AND created_by=$2 AND book_type=$3 AND deleted_at IS NULL AND book_date>=$$2026-11-01$$`,[reference,req.session.login||req.session.name,req.params.kind])).rows[0];
      const visible=record&&siteAllowed(req.logBookScope,record.data?.location);
      if(visible&&Array.isArray(record.data?.manualAttachments))record.data={...record.data,manualAttachments:record.data.manualAttachments.map(({data,...file})=>file)};
      return res.set('Cache-Control','no-store').json({saveReference:reference,records:visible?[req.params.kind==='vehicle'?linkVlbTripHandovers([record])[0]:record]:[],nextCursor:null});
     }
     const before=String(req.query.before||'');if(before&&!/^\d+$/.test(before))return res.status(400).json({error:'Invalid page cursor.'});
     const first=req.query.first==='1',last=req.query.last==='1';
     const assetId=String(req.query.assetId??'');
     if(assetId&&!/^\d+$/.test(assetId))return res.status(400).json({error:'Invalid equipment ID.'});
     const filters=savedLogBookFilters(req.query);
     if(filters.location)requireLogBookSite(req.logBookScope,filters.location);
     const permittedSites=await filterLogBookSites(pool,filters.location?{sites:[canonicalSiteName(filters.location)]}:req.logBookScope);
     const {rows}=await activeBookReader(pool).query(`SELECT id,book_no,book_type,CASE WHEN jsonb_typeof(data->'manualAttachments')='array' THEN jsonb_set(data,'{manualAttachments}',(SELECT COALESCE(jsonb_agg(file-'data'),'[]'::jsonb) FROM jsonb_array_elements(data->'manualAttachments') file)) ELSE data END AS data,created_at,updated_at,revision FROM mis_log_books WHERE deleted_at IS NULL AND book_date>=$$2026-11-01$$ AND book_type=$1 AND ($2::bigint IS NULL OR id<$2::bigint) AND ($3::text[] IS NULL OR site=ANY($3::text[])) AND ($4::text IS NULL OR book_no ILIKE $4 OR data->>'door' ILIKE $4 OR data->>'employeeName' ILIKE $4 OR data->>'caliberId' ILIKE $4 OR data->>'aFormNo' ILIKE $4 OR data->>'jobCardNo' ILIKE $4 OR site ILIKE $4) AND ($5::date IS NULL OR book_date>=$5::date) AND ($6::date IS NULL OR book_date<=$6::date) AND ($7::bigint IS NULL OR asset_id=$7::bigint) ORDER BY id ${first?'ASC':'DESC'} LIMIT ${first||last?'1':'101'}`,[req.params.kind,before||null,permittedSites,filters.search,filters.from,filters.to,assetId||null]);
     const more=rows.length>100;const records=req.params.kind==='vehicle'?await withVlbTripHandovers(pool,rows.slice(0,100),permittedSites):rows.slice(0,100);res.set('Cache-Control','no-store').json({records,nextCursor:more?String(rows[99].id):null});
   }catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error)}
 });
 app.get('/api/log-books/:kind/:id/manual-attachments',...protect,async(req,res,next)=>{
  try{await ensure();if(!['vehicle','equipment','lmv'].includes(req.params.kind)||!/^\d+$/.test(req.params.id))return res.status(400).json({error:'Invalid log book.'});
   const record=(await activeBookReader(pool).query('SELECT site,data FROM mis_log_books WHERE id=$1 AND book_type=$2 AND deleted_at IS NULL AND book_date>=$$2026-11-01$$',[req.params.id,req.params.kind])).rows[0];
   if(!record||!siteAllowed(req.logBookScope,record.site))return res.status(404).json({error:'Log book unavailable.'});
   res.set('Cache-Control','no-store').json({attachments:record.data.manualAttachments||[]});
  }catch(error){next(error)}
 });
 // Every original page of a saved card, page 1 first (owner's brief, 1 Dec 2026, error 2): a card written on two
 // sheets shows both, in page order, whichever was saved first. Pages whose scan is no longer posted to the record
 // are left out.
 app.get('/api/log-books/:kind/:id/source-pages',...protect,async(req,res,next)=>{
   try{
     await ensure();if(!['vehicle','equipment','lmv'].includes(req.params.kind)||!/^\d+$/.test(req.params.id))return res.status(400).json({error:'Invalid saved log book.'});
     const record=(await activeBookReader(pool).query('SELECT id,site,data FROM mis_log_books WHERE id=$1 AND book_type=$2 AND deleted_at IS NULL AND book_date>=$$2026-11-01$$',[req.params.id,req.params.kind])).rows[0];
     if(!record||!siteAllowed(req.logBookScope,record.site))return res.status(404).json({error:'Saved scan is unavailable.'});
     const pages=savedCardPages(record.data);
     const posted=pages.length?new Set((await pool.query('SELECT id::text AS id FROM mis_scan_cards WHERE id=ANY($1::uuid[]) AND logbook_id=$2',[pages.map(row=>row.scanCardId),record.id])).rows.map(row=>row.id)):new Set();
     res.set('Cache-Control','no-store').json({pages:pages.filter(row=>posted.has(row.scanCardId)).map(({page,pages:count,sheetNo,sheetTotal,label})=>({page,pages:count,sheetNo:sheetNo??null,sheetTotal:sheetTotal??null,label}))});
   }catch(error){next(error)}
 });
 app.get('/api/log-books/:kind/:id/source-image',...protect,async(req,res,next)=>{
   try{
     await ensure();if(!['vehicle','equipment','lmv'].includes(req.params.kind)||!/^\d+$/.test(req.params.id))return res.status(400).json({error:'Invalid saved log book.'});
     const record=(await activeBookReader(pool).query('SELECT id,site,data FROM mis_log_books WHERE id=$1 AND book_type=$2 AND deleted_at IS NULL AND book_date>=$$2026-11-01$$',[req.params.id,req.params.kind])).rows[0];
     if(!record||!siteAllowed(req.logBookScope,record.site))return res.status(404).json({error:'Saved scan is unavailable.'});
     if(!/^[a-f0-9-]{36}$/i.test(record.data.scanCardId||''))return res.status(404).json({error:'This record has no source scan.'});
     // ?page=N is the card's Nth page in page order (savedCardPages); without it, page 1. A page is served only
     // while its scan is posted to this record.
     const pages=savedCardPages(record.data),wanted=req.query.page===undefined?1:Number(req.query.page),page=pages.find(row=>row.page===wanted);
     if(!page)return res.status(404).json({error:'This page of the source scan is unavailable.'});
     const card=(await pool.query('SELECT image,image_blob_key,image_hash FROM mis_scan_cards WHERE id=$1 AND logbook_id=$2',[page.scanCardId,record.id])).rows[0];
     if(!card)return res.status(404).json({error:'Source scan is unavailable.'});
     if(card.image_blob_key){
       if(!imageStorage)return res.status(503).json({error:'Source scan storage is unavailable.'});
       await imageStorage.hydrate(card);
     }
     if(!card.image?.length)return res.status(404).json({error:'Source scan is unavailable.'});
     res.set('Cache-Control','no-store').type(scanImageMime(card.image)).send(card.image);
   }catch(error){next(error)}
 });
 async function save(req,res,next){
   let client;
   const started=performance.now(),timings={};let last=started;
   const mark=name=>{const now=performance.now();timings[name]=Math.round((now-last)*10)/10;last=now;};
   const finish=()=>{
    res.set('Server-Timing',Object.entries(timings).map(([name,ms])=>`${name};dur=${ms}`).join(', '));
    const durationMs=Math.round(performance.now()-started);
    if(durationMs>=1000)console.info(JSON.stringify({event:'log_book_save_timing',kind:req.params.kind,updating:Boolean(req.params.id),durationMs,stages:timings}));
   };
   try{
     requireOperationalDate(req.body?.bookDate||systemBookDate());await ensure();const kind=req.params.kind,updating=Boolean(req.params.id);
     requireLogBookSite(req.logBookScope,text(req.body?.location));
     const requestKey=text(req.body.requestKey||randomUUID());if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestKey))fail('Invalid save reference.');
     if(updating&&!/^\d+$/.test(req.params.id))fail('Invalid log book ID.');
     // Pulse is read before any lock, so the remote call never runs while other users queue.
     mark('prepare');
     const actor=req.session.login||req.session.name,prefetched=await prefetchBreakdownRows(readBreakdownRows,actor);mark('breakdown_feed');
     const entryTransfers=await readEntryTransfers(pool,pulseMasterSync,undefined,{allowLocalFallback:true});
     client=await pool.connect();mark('connection');await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock_shared(709224102)');mark('transaction_lock');
     const data=await resolveLogBookData(client,kind,req.body,{enforceEmployeeSite:true,manualEntry:true,transfers:entryTransfers,recordId:updating?req.params.id:null,requestKey:updating?null:requestKey});
     mark('validation');
     // The site, date and shift scope is locked before the record row, the same order the
     // batch routes use, so a batch action and a card edit never wait on each other.
     await lockVlbBatchScope(client,vlbRecordScope(data));
     if(updating){const prior=await activeBookReader(client).query('SELECT site FROM mis_log_books WHERE id=$1 AND book_type=$2 AND book_date>=$$2026-11-01$$ FOR UPDATE',[req.params.id,kind]);if(prior.rows[0])requireLogBookSite(req.logBookScope,prior.rows[0].site);}
     mark('batch_lock');
     await applyBreakdownHours(data,{readHours:lockedReadHours(input=>readHours({...input,client,entryTransfers}),prefetched),actor});
     mark('breakdown_hours');

     if(!updating)await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[requestKey]);
     let result;
     let meterBatch=null;
     if(updating){
       const prior=(await activeBookReader(client).query('SELECT data FROM mis_log_books WHERE id=$1 AND book_type=$2 AND deleted_at IS NULL AND book_date>=$$2026-11-01$$',[req.params.id,kind])).rows[0]?.data;if(!prior)fail('This log book changed or is unavailable. Reload it before saving.',409);if(req.query?.siteBatchEdit==='1'){
         const batch=(await client.query('SELECT id,site,book_date::text AS day,shift FROM mis_vlb_batches WHERE id::text=$1 AND archived_at IS NULL AND closed_at IS NULL AND deleted_at IS NULL',[req.query.batchId||''])).rows[0];
         if(!batch||!prior||!siteAllowed(req.logBookScope,batch.site))fail('Open site batch unavailable.',403);
         const scope=vlbBatchScope({site:batch.site,bookDate:batch.day,shift:batch.shift});
         if([prior,data].some(card=>vlbBatchScope(vlbRecordScope(card))!==scope))fail('Card belongs to another batch.',403);
         if(kind==='vehicle'||kind==='equipment'){
           const table=kind==='vehicle'?'mis_vlb_batch_entries':'mis_elb_batch_entries';
           if(!(await client.query('SELECT 1 FROM '+table+' WHERE batch_id=$1 AND logbook_id=$2',[batch.id,req.params.id])).rows.length)fail('Card belongs to another batch.',403);
         }
       }
       if(kind==='equipment'&&prior?.entrySource==='batch-fleet'&&req.query?.siteBatchEdit!=='1'&&!isMisAdministrator(req.session)&&!(await vlbBatchActor(client,req.session)).mis)fail('Only an MIS user or MIS administrator can edit a saved manual ELB.',403);if(kind==='equipment'&&prior?.operatorSplit&&prior.operatorSplit.mode!=='shared')fail('Open ELB Manual for this batch to edit the Surface Miner operator split.',409);if(prior?.scanCardId){for(const key of ['scanCardId','scanBatchId','scanEntrySource','reviewedBy','reviewedAt','meterCorrectionHistory'])data[key]=prior[key];data.scanCardNumber=String(kind==='equipment'?data.jobCardNo:data.aFormNo).toUpperCase().replace(/[^A-Z0-9]/g,'')||null;}if(prior)for(const key of ['tripCardSheet','joinedSheets'])if(prior[key]!==undefined)data[key]=prior[key];if(prior)data.meterCorrectionHistory=recordMeterCorrection(prior.meterCorrectionHistory,prior,data,kind==='lmv'?'vehicle':kind,req.session.login||req.session.name);
       if(kind==='equipment'&&prior&&req.body.handoverToEmployeeId===undefined)for(const key of ['handoverToEmployeeId','handoverToName','handoverToCaliberId'])if(prior[key]!==undefined)data[key]=prior[key];
       if(kind==='equipment'&&prior&&req.body.handoverHmr===undefined&&prior.handoverHmr!==undefined)data.handoverHmr=prior.handoverHmr;
       if(kind==='vehicle'&&!data.scanCardId)data.duplicateReason=text(req.body.duplicateReason)||text(prior?.duplicateReason);
       if(kind==='vehicle'){const batch=await assertVlbBatchWrite(client,data,req.session.login||req.session.name,req.params.id);await assertSingleVlbCardPerShift(client,data,{recordId:req.params.id,batch,actor:req.session.login||req.session.name});}
       else if(kind==='lmv'){
         if(twoStageEnabled()&&prior&&vlbBatchScope(vlbRecordScope(prior))!==vlbBatchScope(vlbRecordScope(data)))fail('An existing LMV must stay in its original batch.',409);
         const batch=await assertLmvBatchWrite(client,data);
         if(batch&&prior?.batchId&&String(prior.batchId)!==String(batch.id))fail('An existing LMV must stay in its original batch.',409);
         if(batch)data.batchId=batch.id;
       }else if(kind==='equipment'){
         const priorBatch=prior&&await assertElbBatchWrite(client,prior);
         const batch=await assertElbBatchWrite(client,data);meterBatch=batch;
         if(priorBatch&&batch&&priorBatch.id!==batch.id)fail('An existing ELB must stay in its original batch.',409);
         if(prior?.entrySource==='batch-fleet'){
           for(const key of ['entrySource','batchId','shiftStatus','statusReason','fleetTrips'])data[key]=prior[key];
           if(batch&&String(prior.assetId)!==String(data.assetId)){
             const fleet=await client.query('SELECT trips FROM mis_vlb_batch_fleet WHERE batch_id=$1 AND asset_id=$2',[batch.id,data.assetId]);
             data.fleetTrips=fleet.rows[0]?.trips??0;
           }
         }
       }
       await assertCombinedShiftMeters(client,kind,data,req.params.id,meterBatch);
       const revision=number(req.body.revision,'Revision',{integer:true});
       result=await client.query('UPDATE mis_log_books SET book_date=$1,site=$2,asset_id=$3,data=$4::jsonb,updated_at=NOW(),revision=revision+1 WHERE id=$5 AND book_type=$6 AND revision=$7 AND deleted_at IS NULL AND book_date>=$$2026-11-01$$ RETURNING id,book_no,book_type,data,revision,created_at,updated_at',[data.bookDate,data.location,data.assetId,JSON.stringify(data),req.params.id,kind,revision]);
       if(!result.rowCount)throw Object.assign(new Error('This log book changed or is unavailable. Reload it before saving.'),{status:409});
     }else{
       const previous=(await activeBookReader(client).query('SELECT id,book_no,book_type,data,revision,created_at,updated_at,created_by FROM mis_log_books WHERE request_key=$1 AND book_date>=$$2026-11-01$$',[requestKey])).rows[0];
       if(previous){requireLogBookSite(req.logBookScope,previous.data.location);if(previous.created_by!==(req.session.login||req.session.name)||previous.book_type!==kind)throw Object.assign(new Error('Save reference already used.'),{status:409});await client.query('COMMIT');client.release();client=null;return res.json(kind==='vehicle'?await savedCardAnswer(req,previous):previous);}
       if(kind==='vehicle')data.duplicateReason=text(req.body.duplicateReason);
       result={rows:[await insertLogBook(client,kind,data,requestKey,req.session.login||req.session.name)]};
     }
     if(updating){await enqueueTripVerification(client,result.rows[0]);await syncVlbBatchRecord(client,result.rows[0],req.session.login||req.session.name);await syncElbBatchRecord(client,result.rows[0],req.session.login||req.session.name);}
     mark('persist_and_batch');
     await client.query('COMMIT');mark('commit');
     // The card is saved. Its connection, and with it the site, date and shift lock, is given back
     // before the answer is built, so nothing is read for the screen while other operators wait.
     client.release();client=null;
     const saved=result.rows[0];filterLogBookSites.remember(saved.data?.location);
     const response=kind==='vehicle'?await savedCardAnswer(req,saved):saved;mark('handovers');finish();res.status(updating?200:201).json(response);
   }catch(error){mark('failed');finish();if(client)await client.query('ROLLBACK').catch(()=>{});if(error.status)return res.status(error.status).json({error:error.message,...(error.details||{})});next(error)}finally{client?.release();}
 }
 // Only the three actual book kinds belong to the generic save route. Keep named
 // endpoints such as employee-lookup, employee-refresh and employee-site-move
 // out of this handler even if registration order changes during a deployment.
 const requireSaveKind=(req,_res,next)=>['vehicle','equipment','lmv'].includes(req.params.kind)?next():next('route');
 app.post('/api/log-books/:kind',requireSaveKind,...protect,save);
 app.put('/api/log-books/:kind/:id',requireSession,batchEditAccess,batchScope,save);
 const authorizeBatchDeletion=async(req,res,next)=>{
   try{
     if(isMisAdministrator(req.session)||(await vlbBatchActor(pool,req.session)).mis)return next();
     return requireAdministrator(req,res,next);
   }catch(error){next(error);}
 };
 app.delete('/api/log-books/:kind/:id',requireSession,authorizeBatchDeletion,batchScope,async(req,res,next)=>{
   let client;
   try{
     const {kind,id}=req.params;
     if(!['vehicle','equipment','lmv'].includes(kind)||!/^\d+$/.test(id))fail('Invalid log book.');
     await ensure();
     client=await pool.connect();
     await client.query('BEGIN');
     const links=kind==='vehicle'?'mis_vlb_batch_entries':'mis_elb_batch_entries';
     let lockedBatch;
     if(kind==='lmv'){
       await client.query('SELECT pg_advisory_xact_lock(709224102)');
       await lockVlbBatchWrites(client);
     }else{
       // Match the save path's lock order. Only this shift needs to wait for trip recalculation.
       await client.query('SELECT pg_advisory_xact_lock_shared(709224102)');
       lockedBatch=(await client.query('SELECT b.id,b.site,b.book_date::text AS day,b.shift FROM '+links+' e JOIN mis_vlb_batches b ON b.id=e.batch_id WHERE e.logbook_id=$1',[id])).rows[0];
       if(!lockedBatch)fail('Use Deletion to review and verify deletion of records outside the open batch stage.',403);
       await lockVlbBatchScope(client,{site:lockedBatch.site,bookDate:lockedBatch.day,shift:lockedBatch.shift});
     }
     const record=(await activeBookReader(client).query('SELECT * FROM mis_log_books WHERE id=$1 AND book_type=$2 AND deleted_at IS NULL AND book_date>=$$2026-11-01$$ FOR UPDATE',[id,kind])).rows[0];
     if(!record)fail('Log book is unavailable.',404);
     requireLogBookSite(req.logBookScope,record.site);
     const actor=req.session.login||req.session.name;
     if(kind==='lmv'){
       // MIS users and administrators share VLB card deletion access.
       const batch=await assertLmvBatchWrite(client,record.data);
       if(record.revision!==req.body?.revision)fail('This log book changed. Reload it before deleting.',409);
       await client.query('UPDATE mis_log_books SET deleted_at=NOW(),revision=revision+1 WHERE id=$1',[id]);
       const scanTable=(await client.query("SELECT to_regclass('mis_scan_cards') AS name")).rows[0].name;
       if(scanTable)await client.query("UPDATE mis_scan_cards SET review_note='Card deleted manually by user through LMV Log Book',revision=revision+1 WHERE logbook_id=$1",[id]);
       if(batch)await auditVlbBatch(client,batch,actor,'card_deleted',{kind,logbookId:id,revision:record.revision});
       await client.query('COMMIT');
       return res.json({deleted:true});
     }

     // A batch could have changed while we waited. Recheck membership and scope under the lock.
     const batch=(await client.query('SELECT b.* FROM '+links+' e JOIN mis_vlb_batches b ON b.id=e.batch_id WHERE e.logbook_id=$1 AND b.id=$2 AND b.site=$3 AND b.book_date=$4 AND b.shift=$5',[id,lockedBatch.id,lockedBatch.site,lockedBatch.day,lockedBatch.shift])).rows[0];
     if(!await isOpenBatchForDeletion(client,batch,kind,actor,{savedCard:true}))
       fail('Use Deletion to review and verify deletion of records outside the open batch stage.',403);
     if(record.revision!==req.body?.revision)fail('This log book changed. Reload it before deleting.',409);
     await client.query('UPDATE mis_log_books SET deleted_at=NOW(),revision=revision+1 WHERE id=$1',[id]);
     await client.query('DELETE FROM '+links+' WHERE logbook_id=$1',[id]);
     if(kind==='equipment')await client.query(`UPDATE mis_vlb_batch_fleet SET (logbook_id,shift_status,saved_at,saved_by)=(
      SELECT l.id,COALESCE(NULLIF(l.data->>'shiftStatus',''),'working'),l.updated_at,l.created_by
      FROM mis_elb_batch_entries e JOIN mis_log_books l ON l.id=e.logbook_id
      WHERE e.batch_id=$1 AND l.asset_id=$3 AND l.deleted_at IS NULL ORDER BY l.id DESC LIMIT 1
     ) WHERE batch_id=$1 AND logbook_id=$2`,[batch.id,id,record.asset_id]);
     if(kind==='vehicle'&&twoStageEnabled()&&['lmv_open','dlb_open','elb_open'].includes(batch.stage)){
       const {refreshLateVlbTrips}=await import('../rules/vlb-batch-stages.mjs');
       await refreshLateVlbTrips(client,batch);
     }
     await client.query('DELETE FROM mis_pulse_trip_verifications WHERE logbook_id=$1',[id]);
     await auditVlbBatch(client,batch,actor,'card_deleted',{kind,logbookId:id,revision:record.revision});
     await client.query('COMMIT');
     res.json({deleted:true});
   }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});if(error.status)return res.status(error.status).json({error:error.message});next(error)}finally{client?.release();}
 });
 // Stored locked days for the attendance register; server.mjs starts the sweep.
 const attendanceDayStore=attendanceDayStoreSweep({pool,ensure});
 const operationsDayStore=operationsDayStoreSweep({pool,ensure});
 // The 4 a.m. run of the log book pieces and the day-time catch-up (report-prebuild.mjs); server.mjs starts it. The
 // catch-up waits while people are waiting in the report lane. After the default days it warms the Manpower reads of
 // every site list in use (Stage 2), and again once an hour in the day while the lane is idle. After the every-site OT warm
 // the OT step thread joins that reading (otWarmReads, Stage 2b), so the first OT press of the morning is held.
 const reportPrebuildRun=reportPrebuild({pool,ensure,runner:timingSteps,busy:()=>{const s=lane.stats?.();return Boolean(s&&(s.waiting>0||s.active>=s.slots));},scopes:reportScopes,warmReads:otWarmReads(manpowerReports.warm,otSteps),kept:manpowerReports.kept});
 // hrFeedDays: what the HR feed signs now, for the nightly check of HR Pulse's saved days (hr-attendance-day-watch.mjs).
 return {initializeBatchPages:batchRecovery.initialize,stopBatchRetention:batchRecovery.stop,initialize:ensure,readHours,readBreakdownRows,attendanceDayStore,operationsDayStore,hrFeedDays:manpowerReports.hrFeedDays,
  // attendanceRead: the register's answer for a read the server makes itself (the Final Attendance Roster).
  attendanceRead:manpowerReports.attendanceRead,
  // timingSteps.prime: the 4 a.m. run reads the Trip Timing & Gap reading of the ten days before anyone opens it.
  // otSteps.stats: the OT step reading on the health page (performance.otSteps).
  timingSteps,otSteps,reportPrebuild:reportPrebuildRun};
}





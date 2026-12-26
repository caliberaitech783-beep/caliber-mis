import {normalizeScannedMeter,recoverScannedMeterDecimals} from './scan-meter-text.mjs';
import {identifyCardMachine,normalizeScanEquipmentRows,correctHourGluedMachines,compactScanEquipmentReferences} from '../../shared/scan-machine-rules.mjs';
import {judgeCaliberId} from '../../shared/caliber-id-check.mjs';
import {linkedScanEquipment,separatorDoorFields} from '../../shared/scan-fleet-door.mjs';
import {resolveTripGrid} from '../services/trip-row-vision.mjs';
import {matchScannedSite,hasDchLocation,tripCardLocation} from '../../shared/scan-site-match.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {assetBookKind} from '../routes/log-book.mjs';
import {assetForSiteOnDate} from '../../shared/equipment-transfer-history.mjs';
import {loadingMachines} from '../../shared/equipment-kind.mjs';
import {formatScannedDoor} from '../../shared/scan-door-text.mjs';
import {normalizeScannedEmployeeCode} from '../../shared/scan-employee-code.mjs';
import {CARD_SHIFTS,normalizeCardShift,markedShiftEvidence,matchingWorkOrders,selectedMasterShift,tripClockForShift,latestWorkOrder} from '../../shared/trip-card-rules.mjs';
import {formatTripCardSheet,parseTripCardSheet} from '../../shared/trip-card-sheet.mjs';
const key=s=>String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const one=(rows,predicate)=>{const found=rows.filter(predicate);return found.length===1?found[0]:null};
// The driver or operator the scan may put on a card by itself, or null when the Caliber ID is in doubt
// (shared/caliber-id-check.mjs). Only the number is used: a card whose number could not be read is never
// matched on the name written on it (owner, 22 Nov 2026).
// aForm: the FORM A box of a trip card, the second proof of the Caliber ID through A Form Master (owner, 23 Nov 2026).
// date: the card's book date. A worker moved to another site by an approved move is judged by the site of that
// date (shared/employee-site-moves.mjs).
function matchScanEmployee(masters,raw,location,aForm='',date=''){
 return judgeCaliberId(masters,{read:raw.employeeCode,readings:raw.caliberReadings,location,aForm,date}).employee;
}
// The verdict on a card's Caliber ID once the card has been read (twice where it is). location is the site the
// card is saved under: the batch's site when the batch has one. Sets or clears the driver on the draft and keeps
// the reason a held card waits for a person in raw.caliberCheck, which the review screen turns into its message.
// A trip card's FORM A box (draft.aFormNo; a job card has none) is read with it. When that box gave the driver, what
// the scan read and the A Form no. are kept in raw.caliberAForm, so it can always be seen why this person is on the card.
export function applyCaliberCheck(extracted,masters,location=extracted.draft.location,date=extracted.draft.bookDate){
 const verdict=judgeCaliberId(masters,{read:extracted.raw.employeeCode,readings:extracted.raw.caliberReadings,location,aForm:extracted.draft.aFormNo,date});
 extracted.draft.employeeId=verdict.employee?String(verdict.employee.id):'';
 if(verdict.check)extracted.raw.caliberCheck=verdict.check;else delete extracted.raw.caliberCheck;
 if(verdict.aForm)extracted.raw.caliberAForm=verdict.aForm;else delete extracted.raw.caliberAForm;
 return extracted;
}

// histories: Equipment master id to its vehicle transfers (the list the save check uses). 13 Dec 2026 (E58 at
// Gauri Pauni, card of 3 Dec, after it left for Sasti and Majri on 12 Dec): a machine that was at the card's site on
// the card's date is linked as that site's machine, as the door list offers it. Nothing else changes: a machine not
// at the site on that date keeps the site the master holds.
export function matchScanDraft(draft,raw,kind,masters,{histories=null,linksOnly=false}={}){
 if(!draft.location)return draft;
 const changes={};
 if(!draft.assetId&&draft.doorText){
  const assets=masters.filter(row=>row.master_name==='Equipment master'&&assetBookKind(row.record_data)===kind)
   .map(row=>({...row.record_data,id:String(row.id),kind,site:row.record_data.currentLocation||row.record_data.site||row.record_data.location||''}))
   .map(asset=>{
    const transferHistory=draft.bookDate&&histories?.get(asset.id);
    if(!transferHistory?.length||canonicalSiteName(asset.site)===canonicalSiteName(draft.location))return asset;
    const dated=assetForSiteOnDate({...asset,transferHistory},draft.location,draft.bookDate);
    return canonicalSiteName(dated.site)===canonicalSiteName(draft.location)?{...asset,site:draft.location,currentLocation:draft.location,location:draft.location}:asset;
   });
  const asset=linkedScanEquipment(assets,draft.doorText,draft.location,kind);
  if(asset)Object.assign(changes,{assetId:asset.id},separatorDoorFields(asset,draft.doorText,kind));
 }
 if(!draft.employeeId){
  const employee=matchScanEmployee(masters,raw,draft.location,kind==='vehicle'?draft.aFormNo:'',draft.bookDate);
  if(employee)changes.employeeId=String(employee.id);
 }
 if(linksOnly)return {...draft,...changes};
 if(draft.bookDate){
  if(!draft.shiftId){
   const shift=selectedMasterShift(masters.filter(row=>row.master_name==='Shift Master').map(row=>({...row.record_data,id:String(row.id)})),draft.location,draft.cardShift,draft.bookDate);
   if(shift)changes.shiftId=shift.id;
  }
  if(!draft.workOrderId){
   const order=latestWorkOrder(masters.filter(row=>row.master_name==='Work Order master').map(row=>({...row.record_data,id:String(row.id)})),draft.location,draft.bookDate);
   if(order)changes.workOrderId=order.id;
  }
 }
 if(!draft.shiftHours&&CARD_SHIFTS[draft.cardShift])changes.shiftHours=CARD_SHIFTS[draft.cardShift].hours;
 return Object.keys(changes).length?{...draft,...changes}:draft;
}

// Trip rows as read: first put back a machine number that swallowed its loading hour, then match every row to the master.
export const readTripMachines=(draft,masters)=>{const equipment=scanEquipmentMasters(masters);return normalizeScanEquipmentRows(correctHourGluedMachines(draft,equipment),equipment);};
export const scanEquipmentMasters=masters=>loadingMachines(masters.filter(r=>r.master_name==='Equipment master').map(r=>({...r.record_data,id:String(r.id),site:r.record_data.currentLocation||r.record_data.site||r.record_data.location||''}))).map(r=>({...r,kind:'equipment'}));
export function extractScanResult(result,kind,masters,{lmv=false}={}){
 const extracted=extractCard(result.text,kind,masters,result,{lmv}),data=result.extraction||result.hybrid;
 if(result.firstScanReadRecovery)extracted.raw.firstScanReadRecovery=result.firstScanReadRecovery;
 if(data){
  extracted.raw[result.extraction?'gemini':'hybrid']=data;
  extracted.raw.tripGridIssues=data.issues;
  extracted.draft.trips=data.rows;
  extracted.draft.scanMachineSummary=data.summary;
  extracted.draft.timeMode=data.rows.some(row=>row.loadingTime||row.unloadingTime)?'with':'without';
  if(kind==='vehicle'){
   extracted.draft.extractionReviewFields.push('trips','scanMachineSummary');
   extracted.draft=readTripMachines(extracted.draft,masters);
  }else{
   extracted.draft.openingKmr='';extracted.draft.closingKmr='';
   extracted.draft.shiftHours=result.handwrittenFields?.shiftHours||'';
  }
 }
 return extracted;
}
export function extractCard(text,kind,masters=[],hints={},{lmv=false}={}){
 text=String(text||'');const pick=pattern=>{const m=text.match(new RegExp('(?:^|\\n|\\b)(?:'+pattern+')[ \t]*(?:[:=#][ \t]*|[ \t]+)([^\\n]+)','i'));return m?.[1]?.split(/\b(?:CALIBER\s*ID|FORM\s*A|TRIP\s+CARD|DRIVER\s*NAME|DOOR\s*NO\.?)\b/i)[0]?.trim()||'';};
 const numeric=pattern=>{const raw=normalizeScannedMeter(pick(pattern).replaceAll(',',''));return /^\d+(?:\.\d+)?$/.test(raw)?raw:''};
 const rawDate=(hints.handwritingCandidates?.bookDate?.conflict||(hints.provider==='paddleocr'&&hints.handwritingCandidates?.bookDate&&!hints.handwrittenFields?.bookDate))?'':hints.handwrittenFields?.bookDate||pick('book date|date'),m=rawDate.match(/^(\d{1,2})[-/.\s]+(\d{1,2})[-/.\s]+(\d{4}|\d{2})\b/);
 const parsed=/^\d{4}-\d{2}-\d{2}$/.test(rawDate)?rawDate:m?`${m[3].length===2?'20'+m[3]:m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`:'';
 const validDate=parsed&&Number.isFinite(Date.parse(parsed+'T00:00:00Z'))&&new Date(parsed+'T00:00:00Z').toISOString().slice(0,10)===parsed,bookDate=validDate?parsed:'';
 const raw={door:pick('door(?:\\s*(?:no\\.?|number))?|vehicle(?:\\s*(?:no\\.?|number))?|equipment(?:\\s*(?:no\\.?|number))?'),location:pick('location|site'),employee:pick('driver(?: name)?|operator(?: name)?'),employeeCode:hints.employeeCode||pick('caliber id|c\\.?\\s*id|employee id|emp(?:loyee)? code'),shift:pick('shift'),workOrder:pick('wo\\.?\\s*cont\\.?|work order(?: no\\.?)?|contract'),cardNo:pick('form a|a form(?: no\\.?)?')||pick('trip card(?: no\\.?)?|job card(?: no\\.?)?|card(?: no\\.?)?|a form(?: no\\.?)?|form a')};
 // Employee IDs are identifiers. A slash-like pen stroke inside their numeric
 // portion represents 1; never discard it and silently shorten the ID.
 raw.employeeCode=normalizeScannedEmployeeCode(raw.employeeCode);
 if(!raw.employeeCode&&/^(?:(?:CMPL|CMLL)[\s/-]*)?\d+$/i.test(raw.employee||''))raw.employeeCode=String(raw.employee).trim().toUpperCase();
 if(hints.cardNumber)raw.cardNo=String(hints.cardNumber);
 if(/\b(?:S\.?\s*N|INT|JNT)\b/i.test(raw.cardNo)||!/^[-A-Z0-9/]{1,40}$/i.test(raw.cardNo))raw.cardNo='';
 for(const field of ['door','location'])if(hints.handwrittenFields?.[field])raw[field]=hints.handwrittenFields[field];
 if(/^\s*5\s*[:.]?\s*1\s*\d{2,5}\s*$/.test(raw.door))raw.door=formatScannedDoor(raw.door,kind);
 const locationReadings=[raw.location,hints.handwritingCandidates?.location?.text,hints.handwritingCandidates?.location?.alternateText].filter(Boolean);
 const matchedSite=matchScannedSite(locationReadings,masters.map(r=>r.record_data.currentLocation||r.record_data.site||r.record_data.location||''));
 const locationNeedsReview=!matchedSite&&(hasDchLocation(locationReadings)||Boolean(hints.handwritingCandidates?.location&&!hints.handwritingCandidates.location.value));
 if(matchedSite)raw.location=matchedSite;
 const assets=masters.filter(r=>r.master_name==='Equipment master'&&assetBookKind(r.record_data)===kind);
 const doorAssets=locationNeedsReview?[]:raw.location?assets.filter(r=>{const site=r.record_data.currentLocation||r.record_data.site||r.record_data.location;return !site||canonicalSiteName(site)===canonicalSiteName(raw.location)}):assets;
 const linked=linkedScanEquipment(doorAssets.map(r=>({...r.record_data,id:r.id,kind,site:r.record_data.currentLocation||r.record_data.site||r.record_data.location||''})),raw.door,'',kind);const asset=linked?doorAssets.find(r=>r.id===linked.id):null;
 const assetSite=asset?.record_data.currentLocation||asset?.record_data.site||asset?.record_data.location||'';const knownSite=masters.map(r=>r.record_data.currentLocation||r.record_data.site||r.record_data.location||'').find(s=>raw.location&&canonicalSiteName(s)===canonicalSiteName(raw.location));const location=locationNeedsReview?'':raw.location?(assetSite&&canonicalSiteName(assetSite)===canonicalSiteName(raw.location)?assetSite:knownSite||raw.location):assetSite;
 const employee=matchScanEmployee(masters,raw,location,kind==='vehicle'?raw.cardNo:'',bookDate);
 const shiftEvidence=markedShiftEvidence(text),textShift=shiftEvidence.value,hintShift=normalizeCardShift(hints.cardShift),shiftUnclear=(kind==='vehicle'&&(shiftEvidence.status==='unclear'||(hints.shiftSelectionStatus&&hints.shiftSelectionStatus!=='clear')))||Boolean(hintShift&&textShift&&hintShift!==textShift),cardShift=shiftUnclear?'':hintShift||textShift,mapped=selectedMasterShift(masters.filter(r=>r.master_name==='Shift Master').map(r=>({...r.record_data,id:r.id})),location,cardShift,bookDate);
 const shift=mapped?mapped:!cardShift&&raw.shift?one(masters,r=>r.master_name==='Shift Master'&&canonicalSiteName(r.record_data.site||r.record_data.siteName)===canonicalSiteName(location)&&key(r.record_data.shiftName||r.record_data.name||r.record_data.shift)===key(raw.shift)):null;
 const orders=masters.filter(r=>['Work Order master','Work order master','Work Order Master','WO master'].includes(r.master_name)).map(r=>({...r.record_data,id:r.id}));const eligible=matchingWorkOrders(orders,location,bookDate),wo=raw.workOrder?one(eligible,r=>key(r.workOrderNo)===key(raw.workOrder)):latestWorkOrder(orders,location,bookDate);
 const [detailText,summaryText='']=text.split(/MACHINE[ -]*WISE\s+SUMMARY/i);const trips=[];
 for(const originalLine of detailText.split('\n')){const line=compactScanEquipmentReferences(originalLine).replace(/(\b\d{1,2}\s+)([A-Z]{1,5})\s+(\d+)(?=\s+\d{1,2}[ \t]*[:.][ \t]*\d{1,2})/gi,'$1$2$3');let found=false;for(const m of line.matchAll(/(?:^|\s)(\d{1,2})\s+([A-Z]*-?\d+)\s+(\d{1,2}[ \t]*[:.][ \t]*\d{1,2})\s+(\d{1,2}[ \t]*[:.][ \t]*\d{1,2})(?=\s|$)/gi)){const clock=s=>tripClockForShift(s,cardShift,mapped||shift?.record_data);trips.push({rowNumber:Number(m[1]),equipmentName:String(m[2]).trim().toUpperCase(),loadingTime:clock(m[3]),unloadingTime:clock(m[4]),tripCount:1});found=true;}if(!found){const after=line.match(/^\s*(\d{1,2})\s+(\d{1,2}[ \t]*[:.][ \t]*\d{1,2})\s+(\d{1,2}[ \t]*[:.][ \t]*\d{1,2})\s+([A-Z]{1,5})\s*-?\s*(\d+)(?:\s+(\d+))?\s*$/i);if(after){trips.push({rowNumber:Number(after[1]),equipmentName:(after[4]+after[5]).toUpperCase(),loadingTime:tripClockForShift(after[2],cardShift,mapped||shift?.record_data),unloadingTime:tripClockForShift(after[3],cardShift,mapped||shift?.record_data),tripCount:after[6]?Number(after[6]):1});found=true;}}if(!found){const m=line.match(/^\s*([A-Z][A-Z0-9-]{1,24})\s+(\d{1,2}[ \t]*[:.][ \t]*\d{1,2})\s+(\d{1,2}[ \t]*[:.][ \t]*\d{1,2})\s+(\d+)\s*$/i);if(m)trips.push({equipmentName:String(m[1]).trim().toUpperCase(),loadingTime:tripClockForShift(m[2],cardShift,mapped||shift?.record_data),unloadingTime:tripClockForShift(m[3],cardShift,mapped||shift?.record_data),tripCount:Number(m[4])})}}
 const hasTimes=detailText.split('\n').some(line=>/^\s*\d{1,2}\s/.test(line)&&/\b\d{1,2}[ \t]*[:.][ \t]*\d{1,2}\b/.test(line));
 if(!trips.length){for(const line of detailText.split('\n')){const m=compactScanEquipmentReferences(line).match(/^\s*(\d{1,2})\s+([A-Z]{1,5})\s*(?:-\s*)?(\d+)\s*(\d+)?\s*$/i);if(m)trips.push({rowNumber:Number(m[1]),equipmentName:(m[2]+m[3]).toUpperCase(),loadingTime:'',unloadingTime:'',tripCount:m[4]?Number(m[4]):1});}}
 const timeMode=trips.some(r=>r.loadingTime||r.unloadingTime)?'with':hasTimes?'with':'without';
 trips.sort((a,b)=>(a.rowNumber||0)-(b.rowNumber||0));
 const scanMachineSummary=[];for(const summaryLine of summaryText.split(/SUPERVISOR|DRIVER SIGN|KM per Trip/i)[0].split('\n'))for(const m of compactScanEquipmentReferences(summaryLine).replace(/(\b[1-6]\s+)([A-Z]{1,5})\s+(\d+)(?=\s+\d+)/gi,'$1$2$3').matchAll(/(?:^|\s)([1-6])\s+([A-Z]*-?\d+)\s+(\d+)(?=\s|$)/gi))scanMachineSummary.push({equipmentName:String(m[2]).trim().toUpperCase(),tripCount:Number(m[3])});
 const tableMeter=type=>{const line=detailText.match(new RegExp('(?:^|\\n)\\s*'+type+'\\s*(?:\\([^)]*\\))?\\s*[:|]?\\s*(\\d+(?:[.,:：]\\d+)?)\\s+[|]?\\s*(\\d+(?:[.,:：]\\d+)?)','i'));return line?[normalizeScannedMeter(line[1].replace(',','.')),normalizeScannedMeter(line[2].replace(',','.'))]:['','']};const km=tableMeter('KMR'),hm=tableMeter('(?:HMR|HMT)');
 const out={raw:{...raw,provider:hints.provider||'local',model:hints.model||'TrOCR small handwritten',handwritingCandidates:hints.handwritingCandidates||{},extractionWarning:hints.extractionWarning||'',cardShift,shiftDetection:hints.shiftDetection||'OCR marked text',meterReadings:hints.meterReadings||{},dateSource:validDate?'scan':'scan-unreadable'},draft:{doorText:raw.door||'',...(asset?separatorDoorFields(asset.record_data,raw.door,kind):{}),meterReviewFields:Object.keys(hints.meterReadings||{}),docType:kind==='vehicle'?'VLB':'ELB',bookDate,bookDateSource:validDate?'scan':'scan-unreadable',location,assetId:asset?String(asset.id):'',employeeId:employee?String(employee.id):'',shiftId:shift?String(shift.id):'',cardShift,workOrderId:wo?String(wo.id):'',shiftHours:CARD_SHIFTS[cardShift]?.hours||(/^12\s*(?:hours?|hrs?)?$/i.test(pick('shift hours?|shift hrs?'))?12:/^8\s*(?:hours?|hrs?)?$/i.test(pick('shift hours?|shift hrs?'))?8:''),openingKmr:hints.meterReadings?.openingKmr?.value||km[0]||numeric('opening (?:reading[ (]*)?(?:kmr|km)\\)?|opening kmr'),closingKmr:hints.meterReadings?.closingKmr?.value||km[1]||numeric('closing (?:reading[ (]*)?(?:kmr|km)\\)?|closing kmr'),openingHmr:hints.meterReadings?.openingHmr?.value||hm[0]||numeric('opening (?:reading[ (]*)?(?:hmr|hour|hours)\\)?|opening hmr'),closingHmr:hints.meterReadings?.closingHmr?.value||hm[1]||numeric('closing (?:reading[ (]*)?(?:hmr|hour|hours)\\)?|closing hmr'),aFormNo:kind==='vehicle'?raw.cardNo:'',jobCardNo:kind==='equipment'?raw.cardNo:'',remark:pick('remarks?'),timeMode,trips,scanMachineSummary}};
 for(const key of ['openingKmr','closingKmr','openingHmr','closingHmr'])out.draft[key]=normalizeScannedMeter(out.draft[key]);
 out.draft=recoverScannedMeterDecimals(out.draft,kind);
 for(const key of ['openingKmr','closingKmr','openingHmr','closingHmr'])if(hints.handwritingCandidates?.[key]&&!hints.handwritingCandidates[key].value)out.draft[key]='';
 out.draft.extractionReviewFields=[];for(const [source,target]of [['bookDate','bookDate'],['door','assetId'],['employeeCode','employeeId'],['location','location']])if(hints.handwrittenFields?.[source])out.draft.extractionReviewFields.push(target);
 if(hints.cardNumber&&hints.provider==='paddleocr')out.draft.extractionReviewFields.push(kind==='vehicle'?'aFormNo':'jobCardNo');
 if(hints.tripGrid){const grid=resolveTripGrid(hints.tripGrid,cardShift);out.draft.trips=grid.trips;out.draft.scanMachineSummary=grid.scanMachineSummary;out.draft.timeMode=grid.timeMode;out.raw.tripGrid=hints.tripGrid;out.raw.tripGridIssues=grid.issues;out.draft.extractionReviewFields.push('trips','scanMachineSummary');}
 out.draft.meterReviewMessages=Object.fromEntries(Object.entries(hints.handwritingCandidates||{}).filter(([k,c])=>c.conflict).map(([k,c])=>[k,'Handwriting passes disagree: '+(c.alternatives||[]).join(' / ')+'. Check the original scan.']));
 out.raw.locationReadings=locationReadings;
 // The NO. OF TRIP CARDS box ("2/2" on the second sheet of one card); blank when not read.
 if(kind==='vehicle'){const sheet=parseTripCardSheet(hints.tripCardSheet);if(sheet)out.draft.tripCardSheet=formatTripCardSheet(sheet);}
 if(locationNeedsReview){out.raw.locationMatchIssue='Location needs checking: confirm East/West and the matching Location Master entry.';out.draft.extractionReviewFields.push('location');}
 out.raw.responseRecoveryIssues=hints.responseRecoveryIssues||[];
 out.raw.machineNotation={version:1,header:identifyCardMachine(raw.door,kind),headerMatchedAssetId:asset?String(asset.id):null};
 out.draft.machineNotationRuleVersion=1;
 if(kind==='vehicle'){out.draft.tripBodyRuleVersion=2;out.raw.tripBodyRuleVersion=2;}
 if(kind==='vehicle'){
  out.draft=readTripMachines(out.draft,masters);
  out.draft.location=tripCardLocation(out.draft.location);
  out.draft.tripLocationRuleVersion=1;
  out.raw.shiftRuleVersion=1;
  out.draft.shiftRuleVersion=1;
  const readHours=lmv?/^\s*(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)?\s*$/i.exec(hints.handwrittenFields?.shiftHours??pick('shift hours?|shift hrs?'))?.[1]:'';
  out.draft.shiftHours=readHours||CARD_SHIFTS[cardShift]?.hours||'';
  if(!cardShift){out.draft.shiftId='';out.draft.extractionReviewFields.push('cardShift','shiftHours');}
  out.raw.shiftSelectionStatus=cardShift?'clear':shiftUnclear?'unclear':'missing';
  out.raw.tripLocationRuleVersion=1;
 }
 return out;
}

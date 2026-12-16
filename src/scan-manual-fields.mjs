import {meterRuleIssues,shiftMeterIssues} from '../shared/trip-card-rules.mjs';
import {matchCardMachine,normalizeScanEquipmentRows,scanEquipmentMatchIssues} from '../shared/scan-machine-rules.mjs';
import {isBlankHandoverIssue} from './scan-handover-review.mjs';
import {scanFieldIssues} from './scan-field-review.mjs';
import {machineDiscrepancies,machineTripTotal,tripEquipmentRequired,ignoreScanLoadingWithoutEquipment} from '../shared/trip-card-rules.mjs';
import {scanTripTimeInputs} from './scan-time-input.mjs';
import {withScannedDoor} from './scan-door-field.mjs';
import {assetForSiteOnDate} from '../shared/equipment-transfer-history.mjs';

// 16 Dec 2026 (V-746 at DCH East, 08-12-2026, since moved to Jayant): the door and loading machine checks below
// judged each machine by the site it holds today, so a card of a vehicle that has since left the site was refused
// ("The door number must uniquely match the linked vehicle …") while the save check, judged by the card's date,
// took it. A machine with transfer history is placed at its site on the card's date, as the save check places it.
// The list is kept per master list, site and date, so a screen of many cards builds it once.
const datedLists=new WeakMap();
export function assetsOnCardDate(assets,site,bookDate){
 if(!Array.isArray(assets)||!site||!/^\d{4}-\d{2}-\d{2}$/.test(String(bookDate||''))||!assets.some(asset=>asset?.transferHistory?.length))return assets;
 let byKey=datedLists.get(assets);if(!byKey){byKey=new Map();datedLists.set(assets,byKey);}
 const key=site+'\0'+bookDate;
 if(!byKey.has(key)){if(byKey.size>50)byKey.clear();byKey.set(key,assets.map(asset=>asset?.transferHistory?.length?assetForSiteOnDate(asset,site,bookDate):asset));}
 return byKey.get(key);
}

export function manualScanIssues(input={},kind='vehicle',raw={},options=null,lmv=false){
 if(options&&Array.isArray(options.assets))options={...options,assets:assetsOnCardDate(options.assets,input.location,input.bookDate)};
 if(kind==='vehicle')input=ignoreScanLoadingWithoutEquipment(input);
 const draft=normalizeScanEquipmentRows({...withScannedDoor(input,raw,kind),...(raw?.machineNotation?.version===1?{machineNotationRuleVersion:1}:{}),trips:scanTripTimeInputs(input.trips)},options?.assets||[]);
 // A generic "check extracted handwriting" marker does not mean a value needs
 // typing. Keep actual missing/invalid values and specific conflicts visible.
 const issues=scanFieldIssues({...draft,extractionReviewFields:[],meterReviewFields:[]},kind,raw,options,lmv);
 if(!String(draft.doorText||'').trim())issues.doorText='Enter the door number from the card.';
 if(kind==='vehicle'&&!lmv&&Array.isArray(options?.assets)&&draft.doorText&&draft.assetId){
  const {match,status}=matchCardMachine(options.assets,draft.doorText,draft.location,kind);
  if(!['matched','separator'].includes(status)||String(match.id)!==String(draft.assetId))issues.doorText||='The door number must uniquely match the linked vehicle in Equipment Master for this site.';
 }
 for(const key of draft.meterReviewFields||[])if(draft.meterReviewMessages?.[key])issues[key]=draft.meterReviewMessages[key];
 if(options)for(const [key,collection,label]of [['assetId','assets','Linked equipment'],['employeeId','employees','Driver / operator'],['shiftId','shifts','Shift']]){
  if(draft[key]&&Array.isArray(options[collection])&&!options[collection].some(row=>String(row.id)===String(draft[key])))issues[key]=label+' is not available in the current master list.';
 }
 if(kind==='vehicle'){
  if(options)Object.assign(issues,scanEquipmentMatchIssues(draft,options.assets||[]));
  const summary=draft.scanMachineSummary||[];
  if(!summary.length&&machineTripTotal(draft.trips||[])>0||summary.some(r=>!String(r.equipmentName||'').trim()||!Number.isSafeInteger(Number(r.tripCount))||Number(r.tripCount)<1))issues.scanMachineSummary='Check the printed machine summary.';
  if(machineDiscrepancies(draft.trips||[],summary).length){issues.scanMachineSummary='Detail trips conflict with the printed summary.';for(const [i,row]of draft.trips.entries())if(tripEquipmentRequired(row,draft.timeMode))issues[`trips.${i}.equipmentName`]='Check the machine assignment against the summary.';}
  if((draft.extractionReviewFields||[]).includes('trips'))for(const reason of raw.tripGridIssues||[]){
   const number=reason.match(/^Trip (\d+):/),i=number?draft.trips.findIndex((r,index)=>(r.rowNumber||index+1)===Number(number[1])):-1;
   if(i>=0){if(draft.trips[i].equipmentSource==='previous-trip-row'&&/ambiguous or unreadable machine/.test(reason))continue;const row=draft.trips[i],key=/loading\/unloading/i.test(reason)?(!String(row.loadingTime??'').trim()&&String(row.unloadingTime??'').trim()?'loadingTime':'unloadingTime'):/unloading/i.test(reason)?'unloadingTime':/loading/i.test(reason)?'loadingTime':'equipmentName';if(key==='equipmentName'&&!tripEquipmentRequired(draft.trips[i],draft.timeMode)||isBlankHandoverIssue(draft.trips[i],i,key,raw,reason))continue;issues[`trips.${i}.${key}`]=reason;}
  }
 }
 for(const key of Object.keys(meterRuleIssues(draft,kind)))delete issues[key];
 if(kind==='vehicle')Object.assign(issues,shiftMeterIssues(draft,lmv?'lmv':kind));
 if(lmv){
  delete issues.openingHmr;
  delete issues.closingHmr;
 }
 return issues;
}

// Visibility is separate from the complete draft sent to the existing save API.
// Retain visible fields during edits/autosave so inputs do not vanish mid-entry.
export function retainManualFields(previous,key,issues){
 const fields=previous?.key===key?new Set(previous.fields):new Set();
 for(const name of Object.keys(issues))fields.add(name);
 return {key,fields};
}


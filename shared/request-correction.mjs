// Request correction from the card status screen (development request, 8 Dec 2026).
// A scan card with an issue is opened from its issue box; Request correction then opens the SAVED card that issue
// points at (the machine's previous card, or the card a warning names) beside the scan of the card under review, and
// an MIS user corrects named fields of that saved card from its paper (server/routes/vlb-card-correction.mjs).
// This file holds what the screen and the tests share: where the button is offered, which saved cards a warning
// names, and the changes a filled form asks for.

// Issue boxes always offer correction on eligible cards. General review can also reach a named previous card.
export const REQUEST_CORRECTION_GROUPS=Object.freeze(['brown','red','error','wrong-door','wrong-caliber','wrong-hmr','wrong-kmr','mws-ted']);
export const REQUEST_CORRECTION_REVIEW_FROM='2026-12-02';
export const requestCorrectionReviewAllowed=date=>/^\d{4}-\d{2}-\d{2}$/.test(String(date||''))&&date>=REQUEST_CORRECTION_REVIEW_FROM;
export function requestCorrectionOffered(group,card){
 if(!card||['queued','reading','posted'].includes(card.status)||!requestCorrectionReviewAllowed(card.draft?.bookDate))return false;
 if(REQUEST_CORRECTION_GROUPS.includes(group))return true;
 if(!['all','actionable',''].includes(group))return false;
 const {errors=[],warnings=[]}=card.checks||{};
 return [...errors,...warnings].some(message=>/\b(?:HMR|KMR)\b/i.test(message)&&/\bprevious card\b/i.test(message)&&mentionedBooks(message).length>0);
}

// The fields of each book, with the labels the form shows.
export const CORRECTION_METER_FIELDS=Object.freeze({
 vehicle:[['openingHmr','Opening HMR'],['closingHmr','Closing HMR'],['openingKmr','Opening KMR'],['closingKmr','Closing KMR']],
 lmv:[['openingHmr','Opening HMR'],['closingHmr','Closing HMR'],['openingKmr','Opening KMR'],['closingKmr','Closing KMR']],
 equipment:[['openingHmr','Opening HMR'],['closingHmr','Closing HMR']],
 dlb:[['machineOpening','Machine opening HMR'],['machineClosing','Machine closing HMR'],['compressorOpening','Compressor opening HMR'],['compressorClosing','Compressor closing HMR']]
});
export const CORRECTION_BOOK_LABELS=Object.freeze({vehicle:'VLB',lmv:'LMV',equipment:'ELB',dlb:'DLB'});
export const correctionHasTrips=kind=>kind==='vehicle'||kind==='lmv';

// Book numbers written in a card's warnings ("overlaps VLB VLB_S/30TH-NOV26/S3/812 trip 12", "on CAL/ELB/011226/0007"),
// in the order they are named. A warning that names a saved card opens that exact card.
const BOOK_NUMBER=/\b(?:(?:VLB|LMV|ELB|QLB|DLB)_[A-Z0-9]+|CAL\/[A-Z]{3})\/[A-Za-z0-9]+(?:[/-][A-Za-z0-9]+)*/g;
export function mentionedBooks(messages){
 const found=[];
 for(const message of Array.isArray(messages)?messages:[messages])for(const book of String(message??'').match(BOOK_NUMBER)||[])if(!found.includes(book))found.push(book);
 return found.slice(0,6);
}

const text=value=>String(value??'').trim();
const clock=value=>text(value).slice(0,5);
const tripRow=(row,index)=>({index,removed:false,equipmentName:text(row?.equipmentName),loadingTime:clock(row?.loadingTime),unloadingTime:clock(row?.unloadingTime),tripCount:text(row?.tripCount??1)});
const summaryRow=(row,index)=>({index,removed:false,equipmentName:text(row?.equipmentName),tripCount:text(row?.tripCount)});
export const blankCorrectionTrip=()=>({index:null,removed:false,equipmentName:'',loadingTime:'',unloadingTime:'',tripCount:'1'});
export const blankCorrectionSummary=()=>({index:null,removed:false,equipmentName:'',tripCount:''});

// The form of a saved card: its readings, its trip rows and its machine-wise summary, as saved.
export function correctionForm(record){
 const kind=record?.book_type,data=record?.data||{};
 return {
  meters:Object.fromEntries((CORRECTION_METER_FIELDS[kind]||[]).map(([key])=>[key,text(data[key])])),
  trips:correctionHasTrips(kind)?(data.trips||[]).map(tripRow):[],
  summary:correctionHasTrips(kind)?(data.scanMachineSummary||[]).map(summaryRow):[]
 };
}

// What the form changes on the saved card, as the correction route takes it: a field with its new value, a row taken
// out (value null), a row added after the last one. A field left as saved is not named.
export function correctionChanges(record,form){
 const kind=record?.book_type,data=record?.data||{},changes=[];
 for(const [key] of CORRECTION_METER_FIELDS[kind]||[]){const value=text(form?.meters?.[key]);if(value!==text(data[key]))changes.push({field:key,value});}
 if(!correctionHasTrips(kind))return changes;
 const without=data.timeMode==='without';
 const rows=(list,saved,prefix,keys,original,isBlank)=>{
  const added=[];
  for(const row of list||[]){
   if(row.index===null){if(!row.removed&&!isBlank(row))added.push(row);continue;}
   if(row.removed){changes.push({field:prefix+'.'+row.index,value:null});continue;}
   const before=original(saved[row.index],row.index);
   for(const key of keys)if(text(row[key])!==before[key])changes.push({field:prefix+'.'+row.index+'.'+key,value:text(row[key])});
  }
  added.forEach((row,offset)=>changes.push({field:prefix+'.'+(saved.length+offset),value:Object.fromEntries(keys.map(key=>[key,text(row[key])]))}));
 };
 rows(form?.trips,data.trips||[],'trips',without?['equipmentName','tripCount']:['equipmentName','loadingTime','unloadingTime','tripCount'],tripRow,row=>!text(row.equipmentName)&&!text(row.loadingTime)&&!text(row.unloadingTime));
 rows(form?.summary,data.scanMachineSummary||[],'scanMachineSummary',['equipmentName','tripCount'],summaryRow,row=>!text(row.equipmentName)&&!text(row.tripCount));
 return changes;
}

// The shift of a saved card as the screen names it.
export const correctionCardShift=data=>text(data?.bookShiftCode)||text(data?.cardShift)||text(data?.manualShift)||text(data?.shiftName)||text(data?.shiftPeriod);
export const correctionCardDate=value=>{const match=text(value).match(/^(\d{4})-(\d{2})-(\d{2})/);return match?`${match[3]}-${match[2]}-${match[1].slice(2)}`:text(value);};

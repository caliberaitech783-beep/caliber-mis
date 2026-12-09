// Request correction from the card status screen (development request, 8 Dec 2026).
// A scan card with an issue is opened from its issue box; Request correction then opens the SAVED card that issue
// points at (the machine's previous card, or the card a warning names) beside the scan of the card under review, and
// an MIS user corrects named fields of that saved card from its paper (server/routes/vlb-card-correction.mjs).
// This file holds what the screen and the tests share: where the button is offered, which saved cards a warning
// names, and the changes a filled form asks for.

// The boxes of Card status that offer the button. A card opened from All cards or All okay never shows it, even when
// the same card is also in one of these boxes: the box that was clicked decides, not the card.
export const REQUEST_CORRECTION_GROUPS=Object.freeze(['brown','red','error','wrong-door','wrong-caliber','wrong-hmr','wrong-kmr','mws-ted']);
// The review that opens by itself once the cards are read lists only the cards that need action ('actionable': every
// card of the issue boxes together, never an All okay card), so it is an issue route too. 8 Dec 2026, the day it went
// live: the button was missing there, and that is how most cards reach the review.
export const REQUEST_CORRECTION_ROUTES=Object.freeze([...REQUEST_CORRECTION_GROUPS,'actionable']);
// User, 9 Dec 2026 ("Correction option should come from 2 December Only", then "Option B"): the chain of readings starts
// at the 1 December Shift 3 closing (METER_CONTINUITY_FROM in shared/meter-gap.mjs), so
// - the button is offered only on a card under review dated 2 December 2026 or later, and
// - the saved card it edits must be dated 1 December 2026 or later; a November card is never edited by this panel.
// A card whose date is not read yet still shows the button: the server decides with the date it is sent.
export const REQUEST_CORRECTION_REVIEW_FROM='2026-12-02';
export const REQUEST_CORRECTION_CARDS_FROM='2026-12-01';
const isoDate=value=>{const text=String(value??'').trim().slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(text)?text:'';};
export const requestCorrectionReviewAllowed=date=>{const day=isoDate(date);return !day||day>=REQUEST_CORRECTION_REVIEW_FROM;};
export const requestCorrectionCardAllowed=date=>isoDate(date)>=REQUEST_CORRECTION_CARDS_FROM;
export const requestCorrectionOffered=(group,card)=>Boolean(card)&&REQUEST_CORRECTION_ROUTES.includes(group)&&!['queued','reading','posted'].includes(card.status)&&requestCorrectionReviewAllowed(card.draft?.bookDate);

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

// Owner, 8 Dec 2026: beside each opening and closing pair the panel shows what they make, the total working hours of
// an HMR pair and the total KM of the KMR pair, worked out from the values on the screen as they are typed. It is
// blank while either reading is blank or not a number; a closing below its opening shows the minus figure.
export const CORRECTION_TOTAL_LABELS=Object.freeze({closingHmr:'Total working hours',closingKmr:'Total KM',machineClosing:'Machine working hours',compressorClosing:'Compressor working hours'});
export const CORRECTION_TOTAL_OPENINGS=Object.freeze({closingHmr:'openingHmr',closingKmr:'openingKmr',machineClosing:'machineOpening',compressorClosing:'compressorOpening'});
export const correctionTotal=(opening,closing)=>{const a=String(opening??'').trim(),b=String(closing??'').trim();if(!a||!b||!Number.isFinite(Number(a))||!Number.isFinite(Number(b)))return '';return String(Math.round((Number(b)-Number(a))*1000)/1000);};
// Owner, 8 Dec 2026: the panel asks no remark. The reason and the source of a correction made here are written by the
// screen, so Save is ready as soon as one value is changed; who, when and the old and new values are kept as before.
export const REQUEST_CORRECTION_REASON='Request correction from the card review';
export const requestCorrectionSource=scanned=>scanned?'Original scan of the saved card, compared on screen':'Paper card (the saved card has no scan)';

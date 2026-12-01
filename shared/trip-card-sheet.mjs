// The "NO. OF TRIP CARDS" box on a VLB trip card. A driver who runs more than
// 24 trips in a shift fills a second sheet of the same card: the same Form A
// number, door, driver and meters, written "1 / 2" on the first sheet and
// "2 / 2" on the second. Both sheets are one shift record.
const MAX_SHEETS=9;

// "2/2", "2 / 2", "2 of 2" or "2-2" → {sheetNo:2,sheetTotal:2}; anything else → null.
export function parseTripCardSheet(value){
 if(value&&typeof value==='object'){const sheetNo=Number(value.sheetNo),sheetTotal=Number(value.sheetTotal);return validSheet(sheetNo,sheetTotal)?{sheetNo,sheetTotal}:null;}
 const match=String(value??'').trim().match(/^(\d{1,2})\s*(?:\/|\\|-|of|OF|Of)\s*(\d{1,2})$/);
 if(!match)return null;
 const sheetNo=Number(match[1]),sheetTotal=Number(match[2]);
 return validSheet(sheetNo,sheetTotal)?{sheetNo,sheetTotal}:null;
}
const validSheet=(sheetNo,sheetTotal)=>Number.isInteger(sheetNo)&&Number.isInteger(sheetTotal)&&sheetNo>=1&&sheetTotal>=1&&sheetNo<=sheetTotal&&sheetTotal<=MAX_SHEETS;

export const formatTripCardSheet=sheet=>sheet?sheet.sheetNo+'/'+sheet.sheetTotal:'';

// A sheet of a card written on more than one sheet.
export const isMultiSheet=value=>(parseTripCardSheet(value)?.sheetTotal||0)>1;

// Every sheet already held by a saved card: its own box and the sheets joined to it.
export function savedCardSheets(data={}){
 return [data.tripCardSheet,...(Array.isArray(data.joinedSheets)?data.joinedSheets.map(row=>row?.sheet):[])].map(parseTripCardSheet).filter(Boolean);
}

// Owner's brief "MIS - five errors and prevention rules" (1 Dec 2026), errors 2 and 3.
// Each trip of a scanned VLB card keeps where it was written: sourceScanId (the original scan), sourceSheet (its
// page, the NO. OF TRIP CARDS box) and sourceRow (its printed row). A trip without them is not linked to a row;
// the viewer says so ("Unverified") instead of guessing.
const SCAN_ID=/^[a-f0-9-]{36}$/i;
export function tripSourceFields(row={}){
 const sheet=Number(row.sourceSheet),printed=Number(row.sourceRow??row.rowNumber),scan=String(row.sourceScanId??'').trim();
 return {...(SCAN_ID.test(scan)?{sourceScanId:scan}:{}),...(Number.isInteger(sheet)&&sheet>=1&&sheet<=MAX_SHEETS?{sourceSheet:sheet}:{}),...(Number.isInteger(printed)&&printed>=1&&printed<=99?{sourceRow:printed}:{})};
}
// Trips read from one scan: every row names that scan and, when its box was read, that page.
export function tagSheetTrips(trips,{scanCardId='',sheetNo=null}={}){
 return (Array.isArray(trips)?trips:[]).map(trip=>trip&&typeof trip==='object'?{...trip,...tripSourceFields({...trip,sourceScanId:trip.sourceScanId||scanCardId,sourceSheet:trip.sourceSheet??sheetNo})}:trip);
}
// The pages of a saved card in page order, page 1 first, whatever order they were uploaded or saved in. A page whose
// box was never read keeps its saved place after the numbered ones.
export function savedCardPages(data={}){
 const pages=[{scanCardId:data.scanCardId,sheet:data.tripCardSheet},...(Array.isArray(data.joinedSheets)?data.joinedSheets:[]).map(row=>({scanCardId:row?.scanCardId,sheet:row?.sheet}))]
  .filter(page=>SCAN_ID.test(String(page.scanCardId||'')))
  .map((page,saved)=>({scanCardId:String(page.scanCardId),...(parseTripCardSheet(page.sheet)||{}),saved}));
 const seen=new Set();
 return pages.filter(page=>!seen.has(page.scanCardId)&&seen.add(page.scanCardId))
  .sort((a,b)=>(a.sheetNo??99)-(b.sheetNo??99)||a.saved-b.saved)
  .map(({saved,...page},index,list)=>({...page,page:index+1,pages:list.length,label:list.length>1?`Page ${page.sheetNo??index+1} of ${page.sheetTotal??list.length}`:'Original scan'}));
}
// From 1 December 2026, Shift A (the card's duty date): a later sheet joins its saved card in page order. Trips stay
// grouped by their sheet, sheets go in page order and rows keep their written order inside each sheet, so uploading
// 1, 3, 2 gives the same trips as 1, 2, 3 before the chronology and overlap checks run. Returns null when the saved
// trips cannot be placed on their pages (several pages held and some trips untagged, as on cards joined before this
// rule): the caller then joins as before.
export function joinSheetTrips(saved={},incomingTrips=[],sheetNo){
 const held=savedCardSheets(saved).map(row=>row.sheetNo);
 const untaggedSheet=held.length===1?held[0]:held.length?null:1;
 const placed=(saved.trips||[]).map(trip=>({...trip,sourceSheet:trip.sourceSheet??untaggedSheet}));
 if(placed.some(trip=>!trip.sourceSheet))return null;
 const all=[...placed,...(incomingTrips||[]).map(trip=>({...trip,sourceSheet:sheetNo}))];
 return all.map((trip,index)=>({trip,index})).sort((a,b)=>a.trip.sourceSheet-b.trip.sourceSheet||a.index-b.index).map(({trip})=>trip);
}

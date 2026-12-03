// Parts of a saved card that only the scan and entry screens use. Trip Timing & Gap and Loading Equipment-wise never read
// them, yet on 5 Nov 2026 they were 41% of a day's reading (7.4 of 18 MB, hoursSource alone 4.5 MB). The log-books-only
// reading (parts=logbooks) leaves them out; every other reading still sends the whole card. A field may join this list
// only after checking that no file behind those two reports reads it (test/trip-timing-reading.test.mjs checks the list).
// Moved here from server/routes/log-book.mjs on 3 Dec 2026 so the ready log book pieces (server/services/logbook-pieces.mjs)
// can use them; the route still exports them. Changing the card list makes every stored piece be built again.
export const TIMING_UNUSED_CARD_FIELDS=['hoursSource','scanMachineSummary','meterCorrectionHistory','machineSummary','meterRuleErrors','autoSavedBy','autoSavedAt','scanSaveMode','scanBatchId','siteHolds'];
export const TIMING_UNUSED_TRIP_FIELDS=['handoverLinks'];
export function logBooksForTiming(records){
 const drop=(row,fields)=>{const kept={...row};for(const field of fields)delete kept[field];return kept;};
 return records.map(record=>{
  if(!record.data||typeof record.data!=='object')return record;
  const data=drop(record.data,TIMING_UNUSED_CARD_FIELDS);
  if(Array.isArray(data.trips))data.trips=data.trips.map(trip=>trip&&typeof trip==='object'?drop(trip,TIMING_UNUSED_TRIP_FIELDS):trip);
  return {...record,data};
 });
}

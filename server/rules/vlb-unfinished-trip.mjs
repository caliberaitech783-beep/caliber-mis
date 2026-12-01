// The unfinished-trip rules at save (shared/vlb-trip-handover.mjs, owner 30 Nov 2026, Pulse errors 6-10). Since the owner's
// 1 December brief (R8) they apply by the card's book date from 1 December 2026 (shared/duty-date-rules.mjs), not by
// when it was saved: a November card, uploaded or edited in December, is not held to them, and an open trip on a November
// card never holds up a December card (its unknown unloading stays a November question).
import {previousScanShift} from '../../shared/scan-trip-estimates.mjs';
import {unfinishedTripIssues,openLastTrip,startsWithUnloading} from '../../shared/vlb-trip-handover.mjs';
import {newRulesApply,NEW_RULES_FROM_BOOK_DATE} from '../../shared/duty-date-rules.mjs';

const fail=message=>{throw Object.assign(new Error(message),{status:400});};
const shiftLabel=shift=>'Shift '+({I:'A',II:'B',III:'C'}[shift]||shift);
const ddmmyy=date=>/^\d{4}-\d{2}-\d{2}$/.test(String(date))?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):String(date||'');
export const PREVIOUS_SHIFT_CARD_SQL=`SELECT id,book_no,data FROM mis_log_books WHERE book_type='vehicle' AND deleted_at IS NULL
 AND book_date>=$$2026-11-01$$ AND asset_id=$1 AND book_date=$2 AND data->>'cardShift'=$3 AND book_date>=$4::date
 AND ($5::bigint IS NULL OR id<>$5) ORDER BY id`;

export async function assertTripsFinished(client,data,{recordId=null}={}){
 if(!data||data.timeMode==='without')return;
 if(!newRulesApply(data))return;
 const own=Object.values(unfinishedTripIssues(data));
 if(own.length)fail(own.join(' '));
 const previous=previousScanShift(data);
 if(!previous||!data.assetId||startsWithUnloading(data))return;
 const rows=(await client.query(PREVIOUS_SHIFT_CARD_SQL,[data.assetId,previous.bookDate,previous.cardShift,NEW_RULES_FROM_BOOK_DATE,recordId])).rows;
 for(const card of rows){
  const open=openLastTrip(card.data);
  if(!open)continue;
  fail(`${card.book_no} (${ddmmyy(previous.bookDate)}, ${shiftLabel(previous.cardShift)}) ends with trip ${open.index+1} loaded at ${String(open.row.loadingTime).trim()} and never unloaded. This card must begin with that trip's unloading: a first row with the unloading time only, before any new loading. If that trip was unloaded in the earlier shift, correct ${card.book_no} first.`);
 }
}

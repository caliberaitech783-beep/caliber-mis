import {activeBookReader,fewCardsReader} from '../../shared/active-log-books.mjs';
// The difference from the previous card and its reason, at save (shared/meter-gap.mjs; owner, 7 Dec 2026, Sl. No. 12).
// VLB: the meter continuity check (vlb-meter-continuity.mjs) lets a difference up to the limit pass with a reason;
// above the limit it is refused as before (correct the cards, or the meter fault OTP).
// LMV, ELB, DLB: a new card of a duty date from GAP_BOOKS_FROM whose opening does not continue from the machine's
// previous card needs a reason. Above the limit the reason is still taken and the line is marked overLimit: these
// three books have no meter fault OTP yet, so nothing may be left with no way to save. A saved card saved again
// keeps what it holds: among the cards of one date and shift a later card cannot be told from an earlier one.
import {PREVIOUS_READINGS_SQL,previousReadings,readingShift,readingCardNumber} from '../../shared/previous-readings.mjs';
import {GAP_BOOKS_FROM,cleanGapReasons,savedGapReasons,cleanReasonList,openingGaps,gapReasonIssue,gapRecord} from '../../shared/meter-gap.mjs';
import {assertMeterContinuity} from './vlb-meter-continuity.mjs';
import {waivedMeters} from '../../shared/meter-fault.mjs';

export const METER_GAP_SCHEMA=`CREATE TABLE IF NOT EXISTS mis_meter_gap_reasons(id SMALLINT PRIMARY KEY DEFAULT 1 CHECK(id=1),reasons JSONB NOT NULL,updated_by TEXT,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`;
const fail=message=>{throw Object.assign(new Error(message),{status:400});};

export async function readGapReasonList(client){
 // A server whose table is not made yet reads the starting list (a failed query would end the save's transaction).
 if(!(await client.query("SELECT to_regclass('mis_meter_gap_reasons') AS t")).rows[0]?.t)return cleanReasonList(null).reasons;
 const row=(await client.query('SELECT reasons FROM mis_meter_gap_reasons WHERE id=1')).rows[0];
 return cleanReasonList(row?.reasons).reasons;
}

// Judges the card's openings and answers the lines to keep on it (data.meterGaps). Throws when a reason is missing.
export async function openingGapRecords(client,kind,data,input,{recordId=null,lock}={}){
 const saved=recordId?(await activeBookReader(client).query('SELECT data->\'meterGaps\' AS gaps FROM mis_log_books WHERE id=$1',[recordId])).rows[0]?.gaps:null;
 const kept=savedGapReasons(saved),reasons={...kept,...cleanGapReasons(input?.meterGapReasons)};
 // A reason the card already holds stays valid after the list is edited.
 const list=[...await readGapReasonList(client),...Object.values(kept).map(entry=>entry.reason)];
 if(kind==='vehicle')return assertMeterContinuity(client,data,{recordId,reasons,list,lock});
 if(recordId)return Array.isArray(saved)?saved:[];
 if(!data?.assetId||String(data.bookDate||'')<GAP_BOOKS_FROM)return [];
 if(kind==='equipment'&&data.shiftStatus&&data.shiftStatus!=='working')return [];
 const {rows}=await fewCardsReader(client).query(PREVIOUS_READINGS_SQL,[kind,data.assetId,data.bookDate,null]);
 const waived=waivedMeters(data);
 const gaps=openingGaps(kind,data,previousReadings({kind,bookDate:data.bookDate,shift:readingShift(data,kind),cardNumber:readingCardNumber(data,kind),assetId:data.assetId},rows).previous).filter(gap=>!waived.has(gap.meter));
 const issues=gaps.map(gap=>gapReasonIssue(gap,reasons[gap.meter],list)).filter(Boolean);
 if(issues.length)fail(issues.join(' ')+' Choose it under Previous readings, or correct the opening reading if it was typed wrong.');
 return gaps.map(gap=>gapRecord(gap,reasons[gap.meter]));
}
export async function keepOpeningGaps(client,kind,data,input,options){
 const gaps=await openingGapRecords(client,kind,data,input,options);
 if(gaps?.length)data.meterGaps=gaps;else delete data.meterGaps;
}

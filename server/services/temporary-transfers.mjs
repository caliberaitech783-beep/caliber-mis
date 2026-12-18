// Temporary Transfer master (owner, 18 Dec 2026).
//
// A machine lent to another site for a few days: the site, the first date and the last date. On the dates between them
// the machine leaves its own site's roster and joins the other site's; after the last date it is back at its own site
// with no return transfer to record. The Vehicle Master and the recorded transfers are never changed by it.
//
// An approved temporary transfer travels to every entry check as one more row of the transfer list, marked
// temporary (shared/equipment-transfer-history.mjs reads it). A request waiting for its OTP, or a cancelled one,
// changes nothing.
import {canonicalSiteName} from '../../shared/site-location.mjs';

export const TEMPORARY_TRANSFER_MAX_DAYS=30;
export const TEMPORARY_TRANSFER_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_temporary_transfers(
  id UUID PRIMARY KEY,transfer_no TEXT UNIQUE NOT NULL,asset_id BIGINT NOT NULL,door TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,destination TEXT NOT NULL,from_date DATE NOT NULL,to_date DATE NOT NULL,reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'awaiting_otp' CHECK(status IN ('awaiting_otp','active','cancelled')),
  requested_by TEXT NOT NULL,requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),approved_by TEXT,approved_at TIMESTAMPTZ,
  cancelled_by TEXT,cancelled_at TIMESTAMPTZ,cancel_reason TEXT,history JSONB NOT NULL DEFAULT '[]'::jsonb,
  CHECK(from_date<=to_date));
 CREATE INDEX IF NOT EXISTS mis_temporary_transfers_asset ON mis_temporary_transfers(asset_id) WHERE status<>'cancelled';
 CREATE TABLE IF NOT EXISTS mis_temporary_transfer_otps(
  id UUID PRIMARY KEY,transfer_id UUID NOT NULL REFERENCES mis_temporary_transfers(id),purpose TEXT NOT NULL CHECK(purpose IN ('create','extend')),
  new_to_date DATE,requested_by TEXT NOT NULL,requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),sent_to TEXT[] NOT NULL,channels TEXT[] NOT NULL DEFAULT '{}',
  otp_hash TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'sent' CHECK(status IN ('sent','used','expired','cancelled')),used_at TIMESTAMPTZ,approved_by TEXT);
 CREATE UNIQUE INDEX IF NOT EXISTS mis_temporary_transfer_one_live_otp ON mis_temporary_transfer_otps(transfer_id) WHERE status='sent';`;

const day=value=>value instanceof Date?new Date(value.getTime()+19800000).toISOString().slice(0,10):String(value||'').slice(0,10);
// The row as the entry rules read it.
export const temporaryTransferRule=row=>({temporary:true,status:'Temporary',transferNo:row.transfer_no,equipmentMasterId:String(row.asset_id),door:row.door,
 source:row.source,destination:row.destination,fromDate:day(row.from_date),toDate:day(row.to_date)});

// Whether the table is there is asked once per connection: a failed query would end a save's transaction, and a
// server whose table is not made yet simply has no temporary transfers.
const known=new WeakMap();
async function tableReady(client){
 if(!client||typeof client.query!=='function')return false;
 if(known.get(client))return true;
 // to_regclass never fails on a real database, so nothing here can end a save's transaction; a reader that cannot
 // answer it (a read-only stand-in) has no temporary transfers.
 let found=false;
 try{found=Boolean((await client.query("SELECT to_regclass('mis_temporary_transfers') AS t"))?.rows?.[0]?.t);}catch{return false;}
 if(found)known.set(client,true);
 return found;
}
export const ACTIVE_TEMPORARY_SQL="SELECT transfer_no,asset_id,door,source,destination,from_date::text AS from_date,to_date::text AS to_date FROM mis_temporary_transfers WHERE status='active'";
export async function activeTemporaryTransfers(client){
 if(!await tableReady(client))return [];
 return ((await client.query(ACTIVE_TEMPORARY_SQL))?.rows||[]).map(temporaryTransferRule);
}
/** The transfer list of an entry check, with the approved temporary transfers added once. */
export async function withTemporaryTransfers(client,transfers=[]){
 const loans=await activeTemporaryTransfers(client);
 return loans.length?[...transfers.filter(transfer=>transfer?.temporary!==true),...loans]:transfers;
}

const stamp=value=>Date.parse(value+'T00:00:00Z');
export const temporaryTransferDays=(fromDate,toDate)=>Math.round((stamp(toDate)-stamp(fromDate))/86400000)+1;
const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''))&&Number.isFinite(stamp(value))&&new Date(stamp(value)).toISOString().slice(0,10)===value;
/** The first thing wrong with the dates and sites of a temporary transfer, or ''. */
export function temporaryTransferIssue({source,destination,fromDate,toDate}){
 if(!canonicalSiteName(source))return 'The machine has no site in the Equipment master.';
 if(!canonicalSiteName(destination))return 'Select the site the machine is sent to.';
 if(canonicalSiteName(source)===canonicalSiteName(destination))return 'The machine is already at this site. Select another site.';
 if(!validDate(fromDate)||!validDate(toDate))return 'Enter both dates: from and to.';
 if(fromDate>toDate)return 'The To date cannot be before the From date.';
 if(temporaryTransferDays(fromDate,toDate)>TEMPORARY_TRANSFER_MAX_DAYS)return `A temporary transfer is for at most ${TEMPORARY_TRANSFER_MAX_DAYS} days. For longer, raise a Vehicle transfer.`;
 return '';
}
export const temporaryTransfersOverlap=(a,b)=>a.fromDate<=b.toDate&&b.fromDate<=a.toDate;

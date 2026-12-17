import {assetCoverageKind} from '../../shared/batch-fleet-coverage.mjs';
import {assetForSiteOnDate,attachTransferHistory} from '../../shared/equipment-transfer-history.mjs';
import {readEntryTransfers} from '../services/log-book-transfer-history.mjs';

// The machines placed at their site on the batch's date: vehicles (13 Dec 2026) and drills (17 Dec 2026), so Lock DLB and
// Close ask for a drill at the site whose Drill Log Book takes it on that date.
const DATED_BOOKS=new Set(['vehicle','dlb']);

// Resolve against the entire master, even for a single answer. A door repeated
// across sites must not become unique just because one row was selected.
export async function batchVehicles(client,batch,assets,transfers){
 if(!assets){
  const {rows}=await client.query("SELECT id,record_data FROM master_records WHERE master_name='Equipment master'");
  assets=rows.map(row=>({...row.record_data,id:String(row.id)}));
 }
 if(!batch.report_date||batch.closed_at)return assets;
 transfers??=await readEntryTransfers(client);
 return attachTransferHistory(assets,transfers).map(asset=>
  DATED_BOOKS.has(assetCoverageKind(asset))?assetForSiteOnDate(asset,batch.site,batch.report_date):asset);
}

import {assetForSiteOnDate,attachTransferHistory} from '../../shared/equipment-transfer-history.mjs';
import {readEntryTransfers} from '../services/log-book-transfer-history.mjs';

// Every machine is placed at its site on the batch's date: vehicles (13 Dec 2026), drills, ELB and LMV (17 Dec 2026), so the
// locks and Close ask for a machine at the site whose card takes it on that date. The site the master gives it today stays
// on the record as transferCurrentSite. A closed batch reads the master as it is.
// Resolve against the entire master, even for a single answer. A door repeated
// across sites must not become unique just because one row was selected.
export async function batchVehicles(client,batch,assets,transfers){
 if(!assets){
  const {rows}=await client.query("SELECT id,record_data FROM master_records WHERE master_name='Equipment master'");
  assets=rows.map(row=>({...row.record_data,id:String(row.id)}));
 }
 if(!batch.report_date||batch.closed_at)return assets;
 transfers??=await readEntryTransfers(client);
 return attachTransferHistory(assets,transfers).map(asset=>assetForSiteOnDate(asset,batch.site,batch.report_date));
}

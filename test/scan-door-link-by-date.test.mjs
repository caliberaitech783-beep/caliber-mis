import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {matchScanDraft} from '../server/rules/scan-extraction.mjs';
import {attachTransferHistory} from '../shared/equipment-transfer-history.mjs';

// 13 Dec 2026, Gauri Pauni, 3 Dec Shift C, card "E/58": E58 left for Sasti and Majri on 12 Dec, so the
// reader no longer linked its door at Gauri Pauni and the card waited with "Door number is missing".
const site='Gauri Pauni OB (2nd)',sasti='Sasti OC',majri='Majri OC';
const row=(id,door,currentLocation)=>({id,master_name:'Equipment master',record_data:{door,category:'Vehicle',group:'Tipper',currentLocation}});
const masters=[row(58,'E58-MH34BZ5697',majri),row(60,'E60-MH34BZ0001',site),row(61,'E61-MH34BZ0002',majri)];
const move=(from,to,transferDate)=>({equipmentMasterId:'58',source:from,destination:to,transferDate,status:'Completed'});
const transfers=[move(site,sasti,'2026-12-12'),move(sasti,majri,'2026-12-12')];
const histories=new Map(attachTransferHistory(masters.map(r=>({...r.record_data,id:String(r.id)})),transfers).map(a=>[a.id,a.transferHistory]));
const link=(doorText,bookDate,location=site,options={histories})=>matchScanDraft({doorText,location,bookDate,employeeId:'1',shiftId:'1',workOrderId:'1'},{},'vehicle',masters,options).assetId;

test('a scanned door is linked for a vehicle that was at the site on the card date',()=>{
 assert.equal(link('E/60','2026-12-03'),'60');
 for(const date of ['2026-12-03','2026-12-12'])assert.equal(link('E/58',date),'58',date);
 // After the transfer date it is no longer this site's machine, and without the history nothing changes.
 assert.equal(link('E/58','2026-12-13'),link('E/58','2026-12-13',site,{}));
 assert.equal(link('E/58','2026-12-03',site,{}),link('E/61','2026-12-03'));
 // A machine with no transfer history is linked exactly as before.
 assert.equal(link('E/61','2026-12-03'),link('E/61','2026-12-03',site,{}));
 // The destination takes it from the transfer date.
 assert.equal(link('E/58','2026-12-12',sasti),'58');
});
test('the entry read hands the transfer history to the door link',()=>{
 const code=readFileSync(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');
 assert.match(code,/matchScanDraft\(applyScanContext\(batch\.expected_context,row\.draft\),row\.raw_fields,batch\.kind,matchingMasters,\{histories:/);
});

import {withTemporaryTransfers} from './temporary-transfers.mjs';
// The remote read does not import, approve or update any production record.
// Every answer carries the approved temporary transfers (server/services/temporary-transfers.mjs).
export const ENTRY_TRANSFER_WAIT_MS=6000;
// 12 Dec 2026: a Pulse copy up to 5 minutes old answers the saves and lists at once while it is refreshed
// behind; the stored transfers they fall back to are up to an hour old, so this copy is still the fresher one.
export const ENTRY_TRANSFER_STALE_MS=5*60_000;
// Owner, 11 Dec 2026: the lists and the manual save use the stored transfers when Pulse refuses or is slow.
const within=(read,ms)=>{let timer;return Promise.race([read,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Pulse transfer history took too long.')),ms);})]).finally(()=>clearTimeout(timer));};
export async function readEntryTransfers(client,pulseMasterSync,localTransfers,options){
 return withTemporaryTransfers(client,await readRecordedTransfers(client,pulseMasterSync,localTransfers,options));
}
async function readRecordedTransfers(client,pulseMasterSync,localTransfers,{allowLocalFallback=false,waitMs=ENTRY_TRANSFER_WAIT_MS,staleMs=ENTRY_TRANSFER_STALE_MS}={}){
 const local=localTransfers??(await client.query("SELECT record_data FROM master_records WHERE master_name='Vehicle transfers'")).rows.map(row=>row.record_data);
 if(!pulseMasterSync?.readTransferHistory||!pulseMasterSync.status().connected)return local;
 let remote;
 try{const read=pulseMasterSync.readTransferHistory(allowLocalFallback?{staleMs}:undefined);remote=await (allowLocalFallback?within(read,waitMs):read);}
 catch(error){
  if(allowLocalFallback)return local;
  throw error;
 }
 const byNumber=new Map(remote.filter(t=>t.transferNo).map(t=>[t.transferNo,t]));
 return [...local.filter(t=>!t.transferNo||!byNumber.has(t.transferNo)),...remote];
}

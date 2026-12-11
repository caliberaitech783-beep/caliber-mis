// The remote read does not import, approve or update any production record.
export const ENTRY_TRANSFER_WAIT_MS=6000;
// A list may be shown from the stored transfers, so it never waits long for Pulse. A save does not pass allowLocalFallback.
const within=(read,ms)=>{let timer;return Promise.race([read,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Pulse transfer history took too long.')),ms);})]).finally(()=>clearTimeout(timer));};
export async function readEntryTransfers(client,pulseMasterSync,localTransfers,{allowLocalFallback=false,waitMs=ENTRY_TRANSFER_WAIT_MS}={}){
 const local=localTransfers??(await client.query("SELECT record_data FROM master_records WHERE master_name='Vehicle transfers'")).rows.map(row=>row.record_data);
 if(!pulseMasterSync?.readTransferHistory||!pulseMasterSync.status().connected)return local;
 let remote;
 try{const read=pulseMasterSync.readTransferHistory();remote=await (allowLocalFallback?within(read,waitMs):read);}
 catch(error){
  if(allowLocalFallback)return local;
  throw error;
 }
 const byNumber=new Map(remote.filter(t=>t.transferNo).map(t=>[t.transferNo,t]));
 return [...local.filter(t=>!t.transferNo||!byNumber.has(t.transferNo)),...remote];
}

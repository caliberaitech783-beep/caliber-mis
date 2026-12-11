// The remote read does not import, approve or update any production record.
export async function readEntryTransfers(client,pulseMasterSync,localTransfers){
 const local=localTransfers??(await client.query("SELECT record_data FROM master_records WHERE master_name='Vehicle transfers'")).rows.map(row=>row.record_data);
 if(!pulseMasterSync?.readTransferHistory||!pulseMasterSync.status().connected)return local;
 const remote=await pulseMasterSync.readTransferHistory();
 const byNumber=new Map(remote.filter(t=>t.transferNo).map(t=>[t.transferNo,t]));
 return [...local.filter(t=>!t.transferNo||!byNumber.has(t.transferNo)),...remote];
}

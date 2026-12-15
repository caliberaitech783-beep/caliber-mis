// One lock per vehicle while a Vehicle Log Book card is judged and saved (owner, 1 Dec 2026, R1-R3): the meter, open
// trip and overlap checks read the vehicle's other cards, so two saves for one vehicle wait for each other and cannot
// both pass on the same old picture. Its own first key keeps it apart from the batch and scope locks.
export const VEHICLE_SAVE_LOCK_KEY=709224300;
export const VEHICLE_SAVE_LOCK_SQL='SELECT pg_advisory_xact_lock($1::int,hashtext($2))';
export const lockVehicleForSave=(client,assetId)=>client.query(VEHICLE_SAVE_LOCK_SQL,[VEHICLE_SAVE_LOCK_KEY,'vlb-vehicle:'+String(assetId)]);

// Only for one validation inside an explicit transaction. A transaction-scoped
// advisory lock remains held until COMMIT/ROLLBACK. Never reuse across saves.
export function transactionVehicleLocks(){
 const held=new Set();
 return async (client,id)=>{
  const key=String(id);
  if(held.has(key))return;
  await lockVehicleForSave(client,id);
  held.add(key);
 };
}

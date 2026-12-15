import {assetForSiteOnDate} from '../../shared/equipment-transfer-history.mjs';

// Owned by one entry read, never by the process or the master-data cache. A batch's
// cards share the dated equipment array, so the existing WeakMap match indexes
// are built once too. Saving still builds and validates its own current snapshot.
export function scanEquipmentSnapshot(masters,{project=assetForSiteOnDate}={}){
 const dated=new Map();
 return {...masters,forSite(site,date){
  const key=JSON.stringify([site,date]);
  if(!dated.has(key))dated.set(key,{
   equipment:masters.equipment.map(asset=>project(asset,site,date)),
   assets:masters.assets.map(asset=>project(asset,site,date)),
  });
  return dated.get(key);
 }};
}

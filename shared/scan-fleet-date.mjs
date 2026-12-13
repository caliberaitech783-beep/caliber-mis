import {canonicalSiteName} from './site-location.mjs';
import {assetForSiteOnDate} from './equipment-transfer-history.mjs';
import {equipmentDoorNumber} from './equipment-door.mjs';
import {fleetDoorKey} from './scan-fleet-door.mjs';
const label=row=>row.door||row.doorNo||row.equipmentDoorNo||equipmentDoorNumber(row)||'';
const exact=value=>String(value).toUpperCase().replace(/[^A-Z0-9]/g,'');
// Retain Pulse identities and duplicate detection; project only an unambiguous linked asset.
export function scanFleetForEntryDate(fleet,assets,draft){
 const byFull=new Map(),byDoor=new Map();
 for(const asset of assets){for(const [map,key] of [[byFull,exact(label(asset))],[byDoor,fleetDoorKey(label(asset))]]){if(key)map.set(key,[...(map.get(key)||[]),asset]);}}
 const projected=fleet.map(row=>{
  const full=byFull.get(exact(label(row)))||[];
  const key=fleetDoorKey(label(row));
  const matches=full.length?full:(byDoor.get(key)||[]).filter(asset=>exact(label(row))===exact(key)||exact(label(asset))===exact(key));
  const current=row.currentLocation||row.location||row.site||'';
  // Recorded transfer chains start from the live master. Keep confirmed legacy history
  // on a local record when no transfer rows exist (for example the Jayant VPC machines).
  const projections=matches.map(asset=>assetForSiteOnDate({...asset,...(asset.transferHistory?.length?{currentLocation:current,transferCurrentSite:current}:{})},draft.location,draft.bookDate));
  const eligible=projections.filter(asset=>canonicalSiteName(asset.currentLocation||asset.site||asset.location)===canonicalSiteName(draft.location));
  const dated=eligible.length===1?eligible[0]:matches.length===1?projections[0]:null;
  if(!dated)return row;
  return {...row,currentLocation:dated.currentLocation,location:dated.location,site:dated.site};
 });
 // 13 Dec 2026 (E51, E57, E58 left Gauri Pauni for Sasti and Majri): the fleet Pulse gives for a site can
 // leave out a vehicle that has since moved on, and the gate then read it as not registered while the
 // manual save took its card. Such a machine is judged by its transfer dates, like the manual save: it is
 // added only when it has transfer history, was at this site on the book date, and no fleet row carries
 // its door. A fleet row always answers by itself.
 const site=canonicalSiteName(draft.location);
 if(!site||!draft.bookDate)return projected;
 const listed=new Set(fleet.flatMap(row=>[exact(label(row)),fleetDoorKey(label(row))]).filter(Boolean));
 const added=[];
 for(const asset of assets){
  if(!asset.transferHistory?.length||!label(asset)||listed.has(exact(label(asset)))||listed.has(fleetDoorKey(label(asset))))continue;
  const dated=assetForSiteOnDate(asset,draft.location,draft.bookDate);
  if(canonicalSiteName(dated.currentLocation)===site)added.push(dated);
 }
 return added.length?[...projected,...added]:projected;
}

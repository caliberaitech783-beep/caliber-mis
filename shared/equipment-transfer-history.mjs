import {canonicalSiteName} from './site-location.mjs';

const clean=value=>String(value??'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
const currentSite=asset=>asset.transferCurrentSite||asset.currentLocation||asset.site||asset.location||'';
const date=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''))?String(value):'';

// Confirmed operational history (20 Nov 2026): these two Jayant machines were
// transferred to Dudhichua only after the 17 Nov log-book date. Their short
// machine numbers are duplicated in the master, so the generic door fallback
// cannot safely attach the transfer row to either record.
const confirmedSiteHistory=[
 {doors:new Set(['VPC52','VPC53']),site:'Jayant OB',through:'2026-11-17'},
];
const confirmedSiteOnDate=(asset,site,bookDate)=>{
 const machine=String(asset.door||asset.doorNo||'').trim().toUpperCase().match(/\b(VPC\s*0?(?:52|53))\b/)?.[1]?.replace(/\s+/g,'');
 if(!machine)return null;
 const rule=confirmedSiteHistory.find(item=>item.doors.has(machine));
 const current=canonicalSiteName(currentSite(asset));
 if(!rule||current!==canonicalSiteName('Dudhichua OB')||!date(bookDate)||bookDate>rule.through)return null;
 return canonicalSiteName(site)===canonicalSiteName(rule.site);
};

// Prefer stable identifiers. A name is deliberately not enough to associate a transfer.
export function transferForAsset(transfer={},asset={}){
 const transferId=String(transfer.equipmentMasterId||''),assetId=String(asset.id||'');
 if(transferId)return Boolean(assetId&&transferId===assetId);
 const oracle=clean(transfer.oracleEquipmentTno),assetOracle=clean(asset.oracleEquipmentTno);
 if(oracle&&assetOracle)return oracle===assetOracle;
 const candidates=[transfer.equipment,transfer.door].map(clean).filter(Boolean);
 return [asset.door,asset.doorNo].map(clean).filter(Boolean).some(value=>candidates.includes(value));
}

const PENDING=new Set(['Awaiting source approval','Awaiting destination MIS verification','Awaiting destination PM acceptance']);

// A transfer waiting for its approvals (often about three days, 16 Nov 2026) leaves the Vehicle
// Master at the source site while the machine already works at the destination. Such a transfer
// lets its destination enter from the transfer date; the source ends on that date too.
export function pendingTransfers(asset={},transfers=[]){
 const current=canonicalSiteName(currentSite(asset));
 if(!current)return [];
 return transfers.filter(t=>transferForAsset(t,asset)&&PENDING.has(String(t.status||'').trim())&&date(t.transferDate)
  &&canonicalSiteName(t.source)===current&&canonicalSiteName(t.destination)&&canonicalSiteName(t.destination)!==current);
}

// Walk backwards from the present assignment; only a continuous, completed transfer
// chain is evidence. On the transfer date both sites can have valid cards.
export function assetAtSiteOnDate(asset={},transfers=[],site='',bookDate=''){
 const target=canonicalSiteName(site),day=date(bookDate);
 if(!target||!day)return false;
 const confirmed=confirmedSiteOnDate(asset,site,day);
 if(confirmed!==null)return confirmed;
 let current=canonicalSiteName(currentSite(asset));
 if(!current)return false;
 const pending=pendingTransfers(asset,transfers).sort((a,b)=>a.transferDate.localeCompare(b.transferDate))[0];
 if(pending&&day>=pending.transferDate)return target===canonicalSiteName(pending.destination)||(day===pending.transferDate&&target===current);
 const history=transfers.filter(t=>transferForAsset(t,asset)&&(!t.status||t.status==='Completed')&&date(t.transferDate)&&canonicalSiteName(t.source)&&canonicalSiteName(t.destination))
  .sort((a,b)=>b.transferDate.localeCompare(a.transferDate));
 for(const transfer of history){
  const source=canonicalSiteName(transfer.source),destination=canonicalSiteName(transfer.destination);
  if(destination!==current)return false;
  if(day>transfer.transferDate)return target===current;
  if(day===transfer.transferDate)return target===current||target===source;
  current=source;
 }
 return target===current;
}

// Owner, 11 Dec 2026 (VPC82, TPC80, V642-V644 at Jayant): the Vehicle Master can show a machine at
// a site its latest completed transfer left, when it came back with no transfer. Both sites then
// take cards from that transfer's date, so such a machine is never hidden everywhere.
export function unrecordedReturn(asset={},transfers=[]){
 const current=canonicalSiteName(currentSite(asset));
 if(!current||pendingTransfers(asset,transfers).length)return null;
 const last=transfers.filter(t=>transferForAsset(t,asset)&&(!t.status||t.status==='Completed')&&date(t.transferDate)&&canonicalSiteName(t.source)&&canonicalSiteName(t.destination))
  .sort((a,b)=>b.transferDate.localeCompare(a.transferDate))[0];
 return last&&canonicalSiteName(last.destination)!==current?{current,destination:last.destination,transferDate:last.transferDate}:null;
}

export function enterableAtSiteOnDate(asset={},transfers=[],site='',bookDate=''){
 if(assetAtSiteOnDate(asset,transfers,site,bookDate))return true;
 const target=canonicalSiteName(site),day=date(bookDate),gap=unrecordedReturn(asset,transfers);
 if(!target||!day||!gap||confirmedSiteOnDate(asset,site,day)!==null)return false;
 if(day>=gap.transferDate)return target===gap.current||target===canonicalSiteName(gap.destination);
 return assetAtSiteOnDate({...asset,transferCurrentSite:gap.destination},transfers,site,day);
}

export function assetForSiteOnDate(asset,site,bookDate){
 if(!date(bookDate)||!canonicalSiteName(site))return asset;
 const masterSite=currentSite(asset);
 const eligible=enterableAtSiteOnDate(asset,asset.transferHistory||[],site,bookDate);
 const location=eligible?site:canonicalSiteName(masterSite)===canonicalSiteName(site)?'Unassigned':masterSite;
 // Retain the original master assignment so applying the date projection twice is safe.
 return {...asset,transferCurrentSite:masterSite,site:location,currentLocation:location,location};
}

export function attachTransferHistory(assets=[],transfers=[]){
 const histories=new Map(assets.map(asset=>[String(asset.id),[]]));
 const ids=new Map(),oracles=new Map(),doors=new Map();
 const add=(map,key,asset)=>{if(!key)return;const list=map.get(key)||[];list.push(asset);map.set(key,list);};
 for(const asset of assets){add(ids,String(asset.id||''),asset);add(oracles,clean(asset.oracleEquipmentTno),asset);for(const key of new Set([asset.door,asset.doorNo].map(clean).filter(Boolean)))add(doors,key,asset);}
 for(const transfer of transfers){
  const id=String(transfer.equipmentMasterId||''),oracle=clean(transfer.oracleEquipmentTno);
  const matches=id?(ids.get(id)||[]):oracle&&oracles.has(oracle)?oracles.get(oracle):[...new Set([transfer.equipment,transfer.door].map(clean).filter(Boolean).flatMap(key=>doors.get(key)||[]))];
  if(matches.length===1)histories.get(String(matches[0].id)).push(transfer);
 }
 return assets.map(asset=>({...asset,transferHistory:histories.get(String(asset.id))||[]}));
}

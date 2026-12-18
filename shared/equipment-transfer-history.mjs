import {canonicalSiteName} from './site-location.mjs';

const clean=value=>String(value??'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
const currentSite=asset=>asset.transferCurrentSite||asset.currentLocation||asset.site||asset.location||'';
const ddmmyyyy=value=>String(value).split('-').reverse().join('-');
const date=value=>{const text=String(value||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(text))return '';const stamp=Date.parse(text+'T00:00:00Z');return Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===text?text:'';};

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

// Temporary transfers (owner, 18 Dec 2026): a machine lent to another site from one date to another, after which it is
// back at its own site with no return transfer. They travel in the same list as the transfers, marked temporary, and
// never change where the Vehicle Master or a recorded transfer puts the machine: only the entry dates below.
export const isTemporaryTransfer=transfer=>transfer?.temporary===true;
export function temporaryTransfersFor(asset={},transfers=[]){
 return transfers.filter(t=>isTemporaryTransfer(t)&&matchesAsset(t,asset)&&date(t.fromDate)&&date(t.toDate)&&t.fromDate<=t.toDate
  &&canonicalSiteName(t.source)&&canonicalSiteName(t.destination)&&canonicalSiteName(t.source)!==canonicalSiteName(t.destination));
}
// Prefer stable identifiers. A name is deliberately not enough to associate a transfer.
// A temporary transfer is not a move of the machine: every reading of the recorded moves leaves it out.
export function transferForAsset(transfer={},asset={}){return !isTemporaryTransfer(transfer)&&matchesAsset(transfer,asset);}
function matchesAsset(transfer={},asset={}){
 const transferId=String(transfer.equipmentMasterId||''),assetId=String(asset.id||'');
 if(transferId)return Boolean(assetId&&transferId===assetId);
 const oracle=clean(transfer.oracleEquipmentTno),assetOracle=clean(asset.oracleEquipmentTno);
 if(oracle&&assetOracle)return oracle===assetOracle;
 const candidates=[transfer.equipment,transfer.door].map(clean).filter(Boolean);
 return [asset.door,asset.doorNo].map(clean).filter(Boolean).some(value=>candidates.includes(value));
}

// E57 / E58, 12 Dec 2026: Lalpeth to Majri and Majri to Gauri Pauni were both dated 12 Nov. Sorted by
// date alone they were read the wrong way round, so Gauri Pauni got no entry dates at all. Transfers
// of one date are ordered as a chain: each starts where the one before it ended.
export function transfersInOrder(transfers=[],dayOf=t=>t.transferDate){
 const done=t=>String(t.destinationAcceptedAt||t.sourceApprovedAt||'');
 const sorted=[...transfers].sort((a,b)=>dayOf(a)<dayOf(b)?-1:dayOf(a)>dayOf(b)?1:0);
 const out=[];
 for(let i=0;i<sorted.length;){
  let j=i+1;
  while(j<sorted.length&&dayOf(sorted[j])===dayOf(sorted[i]))j++;
  const left=sorted.slice(i,j).sort((a,b)=>done(a).localeCompare(done(b)));
  let here=out.length?canonicalSiteName(out.at(-1).destination):'';
  while(left.length){
   let at=here?left.findIndex(t=>canonicalSiteName(t.source)===here):-1;
   // No transfer continues from here: begin with one that no other transfer of the date leads to.
   if(at<0)at=left.findIndex(t=>!left.some(o=>o!==t&&canonicalSiteName(o.destination)===canonicalSiteName(t.source)));
   const [next]=left.splice(Math.max(at,0),1);
   out.push(next);
   here=canonicalSiteName(next.destination);
  }
  i=j;
 }
 return out;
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
 // 16 Dec 2026: a transfer still waiting for its approvals while the Vehicle Master already holds the machine at its
 // destination. The source keeps its cards through the transfer date; before it the walk goes on from the source.
 // It only adds the source's dates: every other answer is the one given before.
 if(!pending&&target!==current){
  const early=transfers.filter(t=>transferForAsset(t,asset)&&PENDING.has(String(t.status||'').trim())&&date(t.transferDate)
   &&canonicalSiteName(t.destination)===current&&canonicalSiteName(t.source)&&canonicalSiteName(t.source)!==current)
   .sort((a,b)=>b.transferDate.localeCompare(a.transferDate))[0];
  // Read as if the master still held it at the source: the waiting transfer is then an ordinary pending one.
  if(early&&day<=early.transferDate&&assetAtSiteOnDate({...asset,transferCurrentSite:early.source},transfers,site,day))return true;
 }
 const history=transfersInOrder(transfers.filter(t=>transferForAsset(t,asset)&&(!t.status||t.status==='Completed')&&date(t.transferDate)&&canonicalSiteName(t.source)&&canonicalSiteName(t.destination))).reverse();
 for(const transfer of history){
  const source=canonicalSiteName(transfer.source),destination=canonicalSiteName(transfer.destination);
  if(destination!==current)return false;
  if(day>transfer.transferDate)return target===current;
  // Two transfers of one date (E57: Gauri Pauni to Sasti to Majri on 12 Dec 2026): every site of that
  // date's chain may enter the date, as the save's entry windows allow, so the walk goes on to the source.
  if(day===transfer.transferDate&&(target===current||target===source))return true;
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
 const last=transfersInOrder(transfers.filter(t=>transferForAsset(t,asset)&&(!t.status||t.status==='Completed')&&date(t.transferDate)&&canonicalSiteName(t.source)&&canonicalSiteName(t.destination))).at(-1);
 return last&&canonicalSiteName(last.destination)!==current?{current,destination:last.destination,transferDate:last.transferDate}:null;
}

// One calendar policy for selectors, scan review, validation, saves and BD hours.
// An outgoing source gets the whole transfer month through its transfer date, even
// when another transfer brought it to that source later in the same month.
export function entryAssignmentPeriods(asset={},transfers=[]){
 const active=t=>(!t.status||t.status==='Completed'||PENDING.has(String(t.status).trim()));
 const moves=transfersInOrder(transfers.filter(t=>transferForAsset(t,asset)&&active(t)&&date(t.transferDate)&&canonicalSiteName(t.source)&&canonicalSiteName(t.destination)&&canonicalSiteName(t.source)!==canonicalSiteName(t.destination)));
 const periods=[];let start=null;
 for(const move of moves){
  const month=move.transferDate.slice(0,7)+'-01';
  periods.push({site:move.source,start:start===null?null:start<month?start:month,end:move.transferDate});
  start=move.transferDate;
 }
 if(moves.length)periods.push({site:moves.at(-1).destination,start,end:null});
 else if(currentSite(asset))periods.push({site:currentSite(asset),start:null,end:null});
 const confirmed=confirmedSiteHistory.find(rule=>confirmedSiteOnDate(asset,rule.site,rule.through)===true);
 if(confirmed){
  const after=new Date(Date.parse(confirmed.through+'T00:00:00Z')+86400000).toISOString().slice(0,10);
  for(const period of periods)if(canonicalSiteName(period.site)!==canonicalSiteName(confirmed.site)&&(period.start===null||period.start<after))period.start=after;
  periods.push({site:confirmed.site,start:null,end:confirmed.through});
 }
 // A temporary transfer opens its destination from the first to the last date, both included, and closes the site that
 // lent the machine on the dates strictly between them: on the two end dates the machine may have worked at either site.
 let dated=periods;
 for(const loan of temporaryTransfersFor(asset,transfers)){
  const lender=canonicalSiteName(loan.source),next=[];
  for(const period of dated){
   const apart=canonicalSiteName(period.site)!==lender||(period.end!==null&&period.end<=loan.fromDate)||(period.start!==null&&period.start>=loan.toDate);
   if(apart)next.push(period);else next.push({...period,end:loan.fromDate},{...period,start:loan.toDate});
  }
  next.push({site:loan.destination,start:loan.fromDate,end:loan.toDate,temporary:true});
  dated=next;
 }
 return dated.filter(period=>period.start===null||period.end===null||period.start<=period.end);
}
export function entryDateEligibility(asset={},transfers=[],site='',bookDate=''){
 const target=canonicalSiteName(site),day=date(bookDate);
 if(!target||!day)return {eligible:false,code:'ENTRY_DATE_REQUIRED',message:'Select a valid site and entry date.'};
 const historyIssue=transfers.some(t=>transferForAsset(t,asset)&&(!t.status||t.status==='Completed'||PENDING.has(String(t.status).trim()))&&(!date(t.transferDate)||!canonicalSiteName(t.source)||!canonicalSiteName(t.destination)));
 if(historyIssue)return {eligible:false,code:'TRANSFER_HISTORY_REQUIRED',message:'Transfer history needs checking: a transfer date, source or destination is missing or invalid.'};
 const eligible=entryAssignmentPeriods(asset,transfers).some(period=>canonicalSiteName(period.site)===target&&(period.start===null||period.start<=day)&&(period.end===null||day<=period.end));
 const away=eligible?null:temporaryTransfersFor(asset,transfers).find(loan=>canonicalSiteName(loan.source)===target&&loan.fromDate<day&&day<loan.toDate);
 if(away)return {eligible:false,code:'TEMPORARY_TRANSFER_AWAY',message:`This machine is on temporary transfer to ${away.destination} from ${ddmmyyyy(away.fromDate)} to ${ddmmyyyy(away.toDate)}. Its cards between those dates are entered at ${away.destination}.`};
 if(!eligible&&target===canonicalSiteName(currentSite(asset))&&unrecordedReturn(asset,transfers))return {eligible:false,code:'TRANSFER_HISTORY_REQUIRED',message:'Transfer history needs checking: the current master site has no recorded return transfer for this entry date.'};
 return eligible?{eligible:true,code:'ENTRY_SITE_ALLOWED',message:''}:{eligible:false,code:'ASSET_ENTRY_DATE_SITE',message:'This asset was not assigned to this site on the selected entry date. The source may enter from the 1st of the transfer month through the transfer date; the destination from that date onward.'};
}
export function requireEntrySiteOnDate(asset,transfers,site,bookDate){
 const decision=entryDateEligibility(asset,transfers,site,bookDate);
 if(!decision.eligible)throw Object.assign(new Error(decision.message),{status:400,code:decision.code});
 return decision;
}
export function enterableAtSiteOnDate(asset={},transfers=[],site='',bookDate=''){
 return entryDateEligibility(asset,transfers,site,bookDate).eligible;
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

// Keep eligible doors in the options response even if the latest transfer
// reached Pulse before the equipment master. The picker and save check the date.
export function visibleForEntry(asset,allowed){
 const history=asset.transferHistory||[];
 return allowed(currentSite(asset))||
  temporaryTransfersFor(asset,history).some(loan=>allowed(loan.destination))||
  history.some(t=>(!t.status||t.status==='Completed')&&
   ((t.source&&allowed(t.source))||(date(t.transferDate)&&t.destination&&allowed(t.destination))))||
  pendingTransfers(asset,history).some(t=>allowed(t.destination));
}

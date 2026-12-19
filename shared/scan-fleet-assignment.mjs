import {fleetDoorKey} from './scan-fleet-door.mjs';
import {cardMachineKey,separatorCorrectedKey} from './scan-machine-rules.mjs';
import {canonicalSiteName} from './site-location.mjs';
import {tripCardLocation} from './scan-site-match.mjs';
import {equipmentDoorNumber} from './equipment-door.mjs';
import {tripEquipmentRequired} from './trip-card-rules.mjs';
export function scanFleetAssignment(rows,draft={},raw={},localDoor='',kind='vehicle',fieldLabel='Door NO'){
 if(!Array.isArray(rows)||!rows.length)throw Error('Pulse fleet verification unavailable. The scan is retained; reconnect Pulse and retry.');
 const door=String(draft.doorText||localDoor||raw.door||'').trim();
 const site=String(draft.location||'').trim();
 if(!door||!site||!/[0-9]/.test(door))throw Error('Enter a readable machine door number and site before Pulse fleet verification. The scan is retained.');
 const key=fleetDoorKey(door,kind);
 // An approved card alias on the Pulse record answers for the written label in either notation.
 const aliasKeys=row=>(Array.isArray(row.cardAliases)?row.cardAliases:[]).flatMap(alias=>[fleetDoorKey(alias,kind),cardMachineKey(alias,'equipment')]).filter(Boolean);
 const identifiers=row=>[row.door,row.doorNo,row.equipmentDoorNo,equipmentDoorNumber(row),...(Array.isArray(row.cardAliases)?row.cardAliases:[])].filter(Boolean);
 const exactKey=value=>String(value||'').trim().toUpperCase().replace(/\b(?:TATA|TA|T)\s*(?=\d)/,'TPC').replace(/\s+/g,'').replace(/[·–—(/]/g,'-').replace(/-+/g,'-');
 const eligibleRows=rows.filter(row=>{
  const category=String(row.category||row.equipmentCategory||row.kind||'').trim().toLowerCase();
  // V29 on a trip can mean VPC29, but a V29 vehicle is a separate asset.
  if(kind==='equipment'&&['vehicle','vehicles'].includes(category))return false;
  return true;
 });
 // A literal Equipment Master door always wins over a learned alias. This keeps
 // distinct machines such as DEMO19 and DEMO25 separate even if DEMO19 carries
 // an obsolete DE25 alias.
 const realMatches=eligibleRows.filter(row=>fleetDoorKey(row.door||row.doorNo||row.equipmentDoorNo||equipmentDoorNumber(row),kind)===key);
 const writtenMatches=realMatches.length?realMatches:eligibleRows.filter(row=>aliasKeys(row).includes(key));
 // A vehicle door whose slash was read as 1 (V/840 read as V1840): when Pulse has no
 // V1840 and exactly one V840, the card means V840, as matchCardMachine links it.
 const corrected=kind==='vehicle'&&!writtenMatches.length?separatorCorrectedKey(door,kind):'';
 const separatorMatches=corrected?eligibleRows.filter(row=>fleetDoorKey(row.door||row.doorNo||row.equipmentDoorNo||equipmentDoorNumber(row),kind)===corrected):[];
 const broadMatches=separatorMatches.length===1?separatorMatches:writtenMatches;
 const requestedExact=exactKey(door),hasSuffix=/^[A-Z]+\d+-[^-]+$/.test(requestedExact);
 const exactMatches=hasSuffix?broadMatches.filter(row=>identifiers(row).some(value=>exactKey(value)===requestedExact)):[];
 const candidates=hasSuffix?exactMatches:broadMatches;
 const currentLocation=row=>row.currentLocation||row.location||row.site||'';
 const selectedSite=canonicalSiteName(tripCardLocation(site));
 const isAtSite=row=>canonicalSiteName(tripCardLocation(currentLocation(row)))===selectedSite;
 // Short equipment numbers can be reused at different mines.
 const siteMatches=kind==='equipment'?candidates.filter(isAtSite):[];
 const matches=siteMatches.length?siteMatches:candidates;
 if(matches.length>1){
  const records=matches.map(row=>{
   const identifier=row.door||row.doorNo||row.equipmentDoorNo||equipmentDoorNumber(row)||'No door number';
   const location=row.currentLocation||row.location||row.site||'Unassigned';
   return identifier+' ('+location+(row.id!=null?', record '+row.id:'')+')';
  });
  throw Error('Pulse duplicate identifier: '+fieldLabel+' contains '+door+', which matches '+matches.length+' Equipment Master records: '+records.join(', ')+'. Select the correct full equipment identifier or correct the matching records in Pulse, then recheck. The scan is retained.');
 }
 if(matches.length&&isAtSite(matches[0]))return null;
 const current=matches.length?currentLocation(matches[0]):'';
 return {door,selectedSite:site,pulseSite:matches.length?current||'Unassigned':'Not registered',reason:matches.length?'transfer-required':'unknown-machine',message:'Card kept for review: machine '+door+' is '+(matches.length?'assigned in Pulse to '+(current||'no site'):'not registered in Pulse')+'; selected mine: '+site+'. '+(matches.length?'Complete its transfer':'Register the machine and assign it')+' in Pulse, then recheck this card. The original scan and draft are retained.'};
}

// Include the full label so a correction to the serial triggers a new check.
const fleetReviewLabel=value=>String(value||'').trim().toUpperCase();
// Version 6 (12 Dec 2026): holds stored while two transfers of one date were read the wrong way round
// (E57, E58 at Gauri Pauni) are judged again by themselves.
// Version 7 (13 Dec 2026): holds stored for vehicles the site's Pulse fleet no longer lists (E51, E57, E58
// after they left Gauri Pauni) are judged again by their transfer dates.
export function scanFleetSignature(draft={}){return JSON.stringify([8,draft.bookDate||'',fleetReviewLabel(draft.doorText),canonicalSiteName(tripCardLocation(draft.location||'')),(draft.trips||[]).map(row=>tripEquipmentRequired(row,draft.timeMode)?fleetReviewLabel(row.equipmentName):null),(draft.scanMachineSummary||[]).map(row=>fleetReviewLabel(row.equipmentName))]);}
export function scanFleetIssues(rows,draft={},raw={},localDoor=''){
 const entries=[{door:draft.doorText||localDoor||raw.door,field:'doorText',kind:'vehicle',label:'Door NO'},...(draft.trips||[]).flatMap((row,i)=>tripEquipmentRequired(row,draft.timeMode)?[{door:row.equipmentName,field:'trips.'+i+'.equipmentName',kind:'equipment',label:'Trip Details, row '+(i+1)+' (Equipment name)'}]:[]),...(draft.scanMachineSummary||[]).map((row,i)=>({door:row.equipmentName,field:'scanMachineSummary.'+i+'.equipmentName',kind:'equipment',label:'Machine-wise summary, row '+(i+1)+' (Equipment name)'}))];
 // A loader can appear on every trip and again in the machine summary.
 // Share only identical written labels on this card; keep every issue field.
 const issues=new Map(),checked=new Map();
 for(const entry of entries){
  const written=String(entry.door||'').trim();
  if(!written)continue;
  const identity=entry.kind+':'+written;
  if(!checked.has(identity))checked.set(identity,scanFleetAssignment(rows,{doorText:entry.door,location:draft.location},{},'',entry.kind,entry.label));
  const issue=checked.get(identity);
  if(!issue)continue;
  const key=fleetDoorKey(entry.door,entry.kind);if(!issues.has(key))issues.set(key,{...issue,key,fields:[]});issues.get(key).fields.push(entry.field);}
 return [...issues.values()];
}
// A failed connection is not a permanent fact about the card. Retain successful
// checks and assignment issues; retry failed reads at a bounded rate.
// A hold (machine not at the site) is checked again once it is HOLD_RECHECK_MS old (16 Dec 2026): it was never
// checked again by itself, so a card held while its vehicle's transfer was waiting, or not yet recorded, stayed
// held after the transfer was completed, its values all read, until someone pressed Recheck Pulse.
export const HOLD_RECHECK_MS=10*60000;
export function scanFleetReviewNeedsRefresh(card,actor,now=Date.now()){
 const review=card.raw_fields?.fleetReview;
 if(!review||review.signature!==scanFleetSignature(card.draft))return true;
 if(!review.error){
  if(!review.issues?.length)return false;
  const held=Date.parse(review.checkedAt);
  return !Number.isFinite(held)||now-held>=HOLD_RECHECK_MS;
 }
 if(review.actor&&String(review.actor).toLowerCase()!==String(actor||'').toLowerCase())return true;
 const checked=Date.parse(review.checkedAt);
 return !Number.isFinite(checked)||now-checked>=30000;
}
export function scanFleetBlockingMessage(card){
 const review=card.raw_fields?.fleetReview;
 if(!review||review.signature!==scanFleetSignature(card.draft))return 'Pulse equipment site verification pending.';
 if(review.error)return review.error;
 return review.issues?.length?'Equipment not assigned to this site: '+review.issues.map(issue=>issue.door).join(', ')+'. Resolve the equipment review before saving.':'';
}


import {isSurfaceMiner} from './surface-miner-hmr.mjs';
import {isDrillMachine} from './drill-log-book.mjs';

// Shared classification for raw masters and the typed options sent to forms.
const text=value=>String(value??'').trim().slice(0,200);
// Category transfer (owner, 7 Dec 2026): a machine moved to another book in the MIS carries misCategory on its
// Equipment master record. It wins over Pulse's Equipment category here; Pulse's own category is never changed.
export const MIS_CATEGORIES=Object.freeze(['vehicle','equipment','lmv','dlb']);
export const misCategory=asset=>MIS_CATEGORIES.includes(asset?.misCategory)?asset.misCategory:'';
// Drills are entered in the Drill Log Book only (9 Dec 2026: "Remove all drill machines from the ELB section"). A machine
// that reads as a drill (isDrillMachine: its group, name, make or model) belongs to DLB by itself, with no transfer, when
// Pulse keeps it as Equipment or with no category. A drill Pulse keeps as Vehicle or LMV stays in that book, and a
// transfer on Machine Roster (misCategory) still wins, so a machine taken for a drill by its name is moved back there.
// `kind:'dlb'` is how the server marks such a machine in the options it sends to the forms.
const pulseCategory=asset=>{
 const category=text(asset?.category||asset?.equipmentCategory).toLowerCase();
 if(category==='lmv'||asset?.lmv===true)return 'lmv';
 if(category==='equipment')return 'equipment';
 if(['vehicle','vehicles'].includes(category))return 'vehicle';
 return '';
};
export const isDrillByItself=asset=>Boolean(asset)&&!misCategory(asset)&&!['vehicle','lmv'].includes(pulseCategory(asset))&&(asset.kind==='dlb'||isDrillMachine(asset));
// The book the MIS decides ahead of Pulse's category: a transfer, else DLB for a drill.
export const misBook=asset=>misCategory(asset)||(isDrillByItself(asset)?'dlb':'');
export const isLmv=asset=>misCategory(asset)?asset.misCategory==='lmv':text(asset.category||asset.equipmentCategory).toLowerCase()==='lmv';
const assetTypeText=asset=>[
 asset?.equipmentGroup,asset?.group,asset?.vehicleType,asset?.type,asset?.equipmentName,asset?.equipment,asset?.name
].map(text).filter(Boolean).join(' ');
// Owner, 24 Nov 2026: Water Tanker, Diesel Tanker, Service Van, Shift Van, Bus and LMV (LMV driver) carry no trips.
// Their card is always 0 trips: no trip rows, only the meters, and both HMR and KMR are written on it.
// (Until 24 Nov 2026 the two tankers and the service van were KMR only, with HMR left blank.)
export const NO_TRIP_VEHICLE_TYPES=Object.freeze(['Water Tanker','Diesel Tanker','Service Van','Shift Van','Bus','LMV']);
export const isNoTripVehicle=asset=>Boolean(asset)&&(isLmv(asset)||(asset.lmv===true&&!misCategory(asset))||
 /\b(?:diesel\s+tanker|water\s+tanker|service\s+van|shift\s+van|bus(?:es)?)\b/i.test(assetTypeText(asset)));
export const NO_TRIP_VEHICLE_MESSAGE='Water Tanker, Diesel Tanker, Service Van, Shift Van, Bus and LMV carry no trips: remove the trip rows and save the card with 0 trips, with opening and closing HMR and KMR.';
// Owner, 24 Nov 2026: a VLB, ELB or LMV card, scanned or entered by hand, takes only a machine whose Equipment
// category in the Equipment master is that book's: VLB a Vehicle, ELB an Equipment, LMV an LMV. A machine of another
// category is an error that names both, never a guess. (From 9 Nov 2026 an LMV was accepted in every book.)
// The category is read as Pulse keeps it; a record with no category of the three is judged by its group and name, as before.
export const BOOK_LABELS=Object.freeze({vehicle:'VLB',equipment:'ELB',lmv:'LMV'});
const CATEGORY_LABELS={vehicle:'Vehicle',equipment:'Equipment',lmv:'LMV'};
const onCard=kind=>(kind==='vehicle'?'a ':'an ')+BOOK_LABELS[kind]+' card';
export function masterCategory(asset={}){
 return misBook(asset)||pulseCategory(asset);
}
const assetLabel=asset=>text(asset?.door||asset?.doorNo||asset?.lmvDoor||asset?.registration||asset?.name||asset?.equipmentName)||'This machine';
// The error for a book given a machine of another category, '' when it fits.
export function bookCategoryIssue(asset,kind){
 if(!asset||!BOOK_LABELS[kind])return '';
 const category=masterCategory(asset),label=assetLabel(asset);
 const moved=misCategory(asset);
 if(moved){
  if(moved===kind)return '';
  return label+' was transferred to '+(BOOK_LABELS[moved]||'DLB')+' in the MIS, so it cannot be on '+onCard(kind)+'. Enter it '+(moved==='dlb'?'in the Drill Log Book':'on the '+BOOK_LABELS[moved]+' card')+', or transfer it in Machine Roster.';
 }
 if(isDrillByItself(asset))return label+' is a drill machine, so it cannot be on '+onCard(kind)+'. Enter it in the Drill Log Book (DLB). If it is not a drill, transfer it in Machine Roster.';
 if(category){
  if(category===kind)return '';
  return label+' is '+CATEGORY_LABELS[category]+' in the Equipment Master, so it cannot be on '+onCard(kind)+' ('+BOOK_LABELS[kind]+' takes '+CATEGORY_LABELS[kind]+' only). Enter it on the '+BOOK_LABELS[category]+' card, or correct the category in Pulse.';
 }
 if(kind==='lmv')return label+' is not LMV in the Equipment Master. An LMV card takes only an LMV machine.';
 const guessed=assetBookKind(asset);
 return guessed===kind?'':label+' has no Equipment category in the Equipment Master and its group reads as '+CATEGORY_LABELS[guessed]+', so it cannot be on '+onCard(kind)+'. Set its category in Pulse.';
}
export const allowsLogBookKind=(asset,kind)=>!bookCategoryIssue(asset,kind);
export function assetBookKind(asset={}){
 // An LMV reads as a vehicle here, as a Pulse LMV does. A drill, or a machine transferred to DLB, is in neither list.
 const moved=misBook(asset);
 if(moved)return moved==='lmv'?'vehicle':moved;
 const category=text(asset.category||asset.equipmentCategory||asset.kind).toLowerCase();
 if(category==='equipment')return 'equipment';if(['vehicle','vehicles'].includes(category))return 'vehicle';
 if(isSurfaceMiner({equipmentGroup:asset.group||asset.equipmentGroup||asset.category,equipmentName:asset.equipmentName||asset.equipment||asset.name,door:asset.door||asset.doorNo}))return 'equipment';
 return /excavator|dozer|grader|loader|drill|shovel|crane|equipment/i.test(text(asset.group||asset.equipmentGroup||asset.equipmentName))?'equipment':'vehicle';
}

// A loader whose hours are written in LMV (12 hours) still loads the tippers (10 Dec 2026: the tippers of PL82 at
// Dudhichua were refused and their trips not counted). The loading machine of a trip is an Equipment, or an LMV-book
// machine that was Equipment before it was moved there on Machine Roster, or one that reads as a loading machine. It
// stays an LMV in every other way. `loading:true` is how the server marks it where the category is not sent.
const LOADER_TEXT=/\b(?:\w*loader|excavator|shovel|surface[\s-]*min[eo]r)\b/i;
export function isLoadingMachine(asset){
 if(!asset)return false;
 if(asset.loading===true)return true;
 const category=masterCategory(asset)||assetBookKind(asset);
 if(category!=='lmv')return category==='equipment';
 const {misCategory:_moved,kind:_kind,lmv:_lmv,...own}=asset;
 return (pulseCategory(own)||assetBookKind(own))==='equipment'||LOADER_TEXT.test(assetTypeText(asset));
}
// The loading machines of a master list, each read as an Equipment by the trip matching. Kept per list, so the
// matching indexes built on it are reused.
const loadingLists=new WeakMap();
export function loadingMachines(assets=[]){
 let list=loadingLists.get(assets);
 if(list)return list;
 list=assets.filter(isLoadingMachine).map(asset=>asset.loading!==true&&masterCategory(asset)!=='lmv'?asset
  :{...asset,misCategory:undefined,category:'Equipment',equipmentCategory:'Equipment',lmv:false,kind:'equipment'});
 loadingLists.set(assets,list);loadingLists.set(list,list);
 return list;
}

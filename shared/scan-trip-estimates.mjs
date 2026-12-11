import {activeBookReader} from './active-log-books.mjs';
import {operationalDate} from './operational-start.mjs';
import {validScannedTime,normalizeScannedTime} from './scan-clock.mjs';
import {ignoreScanLoadingWithoutEquipment,isUnloadingOnlyTrip} from './trip-card-rules.mjs';
import {identifyCardMachine} from './scan-machine-rules.mjs';
import {estimatedTime} from './trip-time-estimate.mjs';

const empty=value=>value==null||String(value).trim()==='';
// Owner, 30 Nov 2026 (Pulse errors 6-10): the 22-minute estimate is a hint on the review screen only. The time field
// stays blank (an estimate filled in by an older draft is cleared) and `timeEstimates[field].hint` holds the suggestion.
export function estimateMissingTripTimes(input={},raw={}){
 if(input.timeMode==='without'||!input.trips?.length)return input;
 return {...input,trips:(input.trips||[]).map((original,index)=>{
  const row={...original};
  for(const key of ['loadingTime','unloadingTime'])if(estimatedTime(row,key)){row[key]='';const {[key]:_,...rest}=row.timeEstimates;row.timeEstimates=rest;}
  for(const [missing,known,sign] of [['loadingTime','unloadingTime',-1],['unloadingTime','loadingTime',1]]){
   if(!empty(row[missing])||!validScannedTime(row[known]))continue;
   const number=row.rowNumber||index+1,cell=raw.tripGrid?.rows?.find(r=>r.rowNumber===number)?.[missing==='loadingTime'?'loading':'unloading'];
   const literal=(raw.gemini||raw.hybrid)?.trips?.r?.find(r=>r[0]===number);
   if(cell?.present&&!cell.value||literal?.[missing==='loadingTime'?2:3]===null)continue;
   const time=normalizeScannedTime(row[known]),[h,m]=time.split(':').map(Number),minutes=(h*60+m+sign*22+1440)%1440;
   const value=String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
   row.timeEstimates={...row.timeEstimates,[missing]:{value,minutes:22,anchorField:known,anchorValue:row[known],dayOffset:Math.floor((h*60+m+sign*22)/1440),hint:true}};
  }
  return row;
 })};
}

export function previousScanShift(input={}){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(input.bookDate||''))return null;
 const previous={I:['III',-1],II:['I',0],III:['II',0],Day:['Night',-1],Night:['Day',0]}[input.cardShift];
 if(!previous)return null;
 const date=new Date(input.bookDate+'T00:00:00Z');if(!Number.isFinite(date.getTime()))return null;
 date.setUTCDate(date.getUTCDate()+previous[1]);
 return {bookDate:date.toISOString().slice(0,10),cardShift:previous[0]};
}

export function completePreviousShiftMachines(input={},records=[]){
 const previous=previousScanShift(input);if(!previous)return input;
 const sources=records.filter(r=>r.data?.bookDate===previous.bookDate&&r.data?.cardShift===previous.cardShift);
 // A shift can have multiple cards. Conflicting terminal machines require review.
 const candidates=sources.map(record=>({record,row:(record.data.trips||[]).filter(r=>r.loadingTime||r.unloadingTime).at(-1)})).filter(item=>item.row?.equipmentName&&!item.row.equipmentSource&&!item.row.equipmentProvenance);
 if(!candidates.length)return input;
 return {...input,trips:(input.trips||[]).map(row=>{
  if(row.equipmentSource==='master-selection'||isUnloadingOnlyTrip(row))return row;
  const machine=identifyCardMachine(row.equipmentName,'equipment',{allowSuffix:true});
  if(!empty(row.equipmentName)&&(!machine||machine.hasNumber)||!row.loadingTime&&!row.unloadingTime)return row;
  const matching=candidates.filter(item=>{
   const source=identifyCardMachine(item.row.equipmentName,'equipment',{allowSuffix:true});
   return source?.hasNumber&&(!machine||source.code===machine.code);
  });
  const names=new Set(matching.map(item=>identifyCardMachine(item.row.equipmentName,'equipment',{allowSuffix:true}).key));
  if(names.size!==1)return row;
  const {record,row:source}=matching[0];
  return {...row,equipmentName:source.equipmentName,equipmentSource:'previous-shift',equipmentNotation:{original:row.equipmentName||'',resolved:source.equipmentName},equipmentProvenance:{value:source.equipmentName,bookNo:record.book_no||'',logBookId:String(record.id),date:previous.bookDate,shift:previous.cardShift}};
 })};
}

export async function fillScanTripEstimates(client,input={},raw={},{readRecords=(sql,args)=>activeBookReader(client).query(sql,args)}={}){
 if(raw.responseRecoveryIssues?.length)return input;
 const openingOnly={openingOnly:true};
 const next=ignoreScanLoadingWithoutEquipment(estimateMissingTripTimes(ignoreScanLoadingWithoutEquipment(input,openingOnly),raw),openingOnly);
 const needsMachine=(next.trips||[]).some(row=>!isUnloadingOnlyTrip(row)&&(row.loadingTime||row.unloadingTime)&&(empty(row.equipmentName)||identifyCardMachine(row.equipmentName,'equipment',{allowSuffix:true})?.hasNumber===false));
 const previous=previousScanShift(next);
 if(!needsMachine||!previous||!operationalDate(previous.bookDate)||!next.assetId||!next.location)return next;
 const records=(await readRecords(PREVIOUS_SHIFT_RECORDS_SQL,[next.assetId,next.location,previous.bookDate,previous.cardShift])).rows;
 return completePreviousShiftMachines(next,records);
}
export const PREVIOUS_SHIFT_RECORDS_SQL=`SELECT id,book_no,data FROM mis_log_books WHERE book_type='vehicle' AND deleted_at IS NULL AND book_date>=$$2026-11-01$$ AND asset_id=$1 AND site=$2 AND book_date=$3 AND data->>'cardShift'=$4 ORDER BY id DESC`;

// On 15 Nov 2026 card-fill took 0.8 s on average and up to 4.3 s for a 40-card entry read, because
// each card asked PREVIOUS_SHIFT_RECORDS_SQL on its own (and again on every read, since the fill memo
// re-asks it to see whether the answer changed). The cards of one entry share their site and shift,
// so the first question loads the previous-shift log books of every vehicle in the entry at once and
// each card's question is answered from them with the same rows, in the same order. A vehicle that
// was not in the entry's list, or any other query, goes to the database as before.
export function previousShiftRecordReader(query,assetIds=[]){
 const assets=[...new Set(assetIds.map(id=>String(id??'')).filter(id=>/^\d+$/.test(id)))];
 const loads=new Map();
 return async(sql,args=[])=>{
  const [assetId,site,bookDate,cardShift]=args;
  if(sql!==PREVIOUS_SHIFT_RECORDS_SQL||!assets.includes(String(assetId)))return (await query(sql,args)).rows;
  const key=JSON.stringify([site,bookDate,cardShift]);
  if(!loads.has(key))loads.set(key,query(PREVIOUS_SHIFT_RECORDS_SQL.replace('AND asset_id=$1 ','AND asset_id=ANY($1::bigint[]) ').replace('SELECT id,book_no,data ','SELECT id,book_no,data,asset_id::text AS preload_asset_id '),[assets,site,bookDate,cardShift]).then(result=>result.rows).catch(error=>{loads.delete(key);throw error;}));
  return (await loads.get(key)).filter(row=>row.preload_asset_id===String(assetId)).map(({preload_asset_id,...row})=>row);
 };
}

export function tripEstimateNote(row,key){
 const estimate=row.timeEstimates?.[key];
 if(estimate&&estimate.hint&&!String(row[key]??'').trim()&&row[estimate.anchorField]===estimate.anchorValue)return 'Not read from the card. A 22-minute trip would '+(key==='loadingTime'?'load at':'unload at')+' about '+estimate.value+', but that is not saved: type a time only if the card shows one.';
 if(estimatedTime(row,key))return 'Estimated 22 minutes, not from the card: it will not be saved. Type the time the card shows, or clear it.';
 const source=row.equipmentProvenance;
 if(key==='equipmentName'&&source&&row.equipmentName===source.value)return 'Taken from previous shift · '+source.date+' · '+source.shift+(source.bookNo?' · '+source.bookNo:'')+'.';
 return '';
}

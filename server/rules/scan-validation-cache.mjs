import {METER_NEIGHBOUR_SQL,VEHICLE_METER_HISTORY_SQL} from './vlb-meter-continuity.mjs';
import {VEHICLE_SAVE_LOCK_SQL} from '../../shared/vehicle-save-lock.mjs';
import {PERSON_HOLD_SQL,OTHER_CARDS_SQL,OTHER_CARDS_KEYED_SQL,OTHER_CARD_PEOPLE_COLUMNS} from './driver-one-site-per-shift.mjs';
import {OVERLAP_CANDIDATES_SQL,OVERLAP_CANDIDATES_KEYED_SQL,OVERLAP_KEYS_ONE,OVERLAP_KEYS_MANY} from './cross-card-overlap.mjs';
import {employeeNumber} from '../../shared/hr-employee-master.mjs';

// Opening a scan entry checks every card. On 11 Dec 2026 each card asked the database ten questions of its own
// (424 for a 40-card entry): its master lines, two reads of other saved cards, the meter gap reason list twice, and
// five save locks. On a busy server every question waits its turn, so one open took 24 s on average and 2 minutes at
// worst. With `preview` the entry asks each of these once for all its cards and every card is answered from that one
// read, by the same comparisons the per-card question makes. Nothing is remembered after the entry read ends.
//  - A card the shared read does not cover is asked on its own, exactly as before: the shared read is only ever a
//    faster way to the same rows.
//  - Save locks are not taken: the preview holds no transaction, so each lock was let go the moment it was taken.
//    Saving a card never comes through here; it locks and reads inside its own transaction.
const MASTERS_BY_ID_SQL='SELECT id,master_name,record_data FROM master_records WHERE id=ANY($1::bigint[])';
const ENTRY_READS=new Set(["SELECT to_regclass('mis_meter_gap_reasons') AS t",'SELECT reasons FROM mis_meter_gap_reasons WHERE id=1']);
const tailOf=sql=>sql.slice(sql.indexOf('mis_log_books')+'mis_log_books'.length);
// Each rule asks one of two forms of its question: reading the cards of the date, or (once mis_log_book_people is
// ready, server/services/log-book-people.mjs) only the cards its index names. Both are shared the same way.
const OTHER_HEAD='SELECT id,book_no,book_type,data FROM ',OTHER_TAILS=[tailOf(OTHER_CARDS_SQL),tailOf(OTHER_CARDS_KEYED_SQL)],OTHER_LIMIT=' LIMIT 200',OTHER_GROUP_LIMIT=5000;
const OVERLAP_HEAD='SELECT id,book_no,book_type,asset_id::text AS asset_id,data FROM ',OVERLAP_TAILS=[tailOf(OVERLAP_CANDIDATES_SQL),tailOf(OVERLAP_CANDIDATES_KEYED_SQL)];
const OVERLAP_ONE="AND (asset_id=NULLIF($2,'')::bigint OR ($3::text<>'' AND data->>'employeeId'=$3))";
const OVERLAP_MANY="AND (asset_id=ANY($2::bigint[]) OR data->>'employeeId'=ANY($3::text[]))";
// The shared reads are built by editing the rule's own SQL. If a rule's SQL changes shape these stop matching and
// every card is simply asked on its own again; test/scan-entry-grouped-reads.test.mjs then fails on the query count.
export const GROUPED_READS_READY=OTHER_TAILS.every(tail=>tail.endsWith(OTHER_LIMIT))&&OVERLAP_TAILS.every(tail=>tail.includes(OVERLAP_ONE))&&OVERLAP_TAILS[1].includes(OVERLAP_KEYS_ONE);

const wholeNumber=value=>{
 const text=typeof value==='number'||typeof value==='bigint'?String(value):typeof value==='string'?value:null;
 return text!==null&&/^\d{1,18}$/.test(text)?String(BigInt(text)):null;
};
const text=value=>String(value??'').trim();
const answer=rows=>({rows,rowCount:rows.length});
const without=(row,...keys)=>{const copy=structuredClone(row);for(const key of keys)delete copy[key];return copy;};

// Read-only master and equipment alias lookups share one result during a single batch validation.
// Do not cache card checks, permissions, writes, or results across requests.
export function scanValidationClient(client,{assetIds=[],preview=null}={}){
 const reads=new Map();
 const assets=[...new Set(assetIds.map(String).filter(id=>/^[1-9]\d*$/.test(id)))];
 const meterTails=[METER_NEIGHBOUR_SQL,VEHICLE_METER_HISTORY_SQL].map(tailOf);
 const read=(key,sql,args)=>{
  if(!reads.has(key)){
   const pending=Promise.resolve().then(()=>client.query(sql,args)).catch(error=>{reads.delete(key);throw error;});
   reads.set(key,pending);
  }
  return reads.get(key);
 };
 const grouped=Boolean(preview)&&GROUPED_READS_READY;
 const stats={shared:0,alone:0,locks:0};
 // The cards of the entry as they are now (a draft filled during this read is seen by the next shared read).
 const drafts=()=>(preview?.cards?.()||[]).filter(Boolean);

 // 1. Master lines by id: one read for the vehicles, people and shifts of every card, kept by id for this entry read.
 const masterRows=new Map();let masterQueue=Promise.resolve();
 const loadMasters=ids=>masterQueue=masterQueue.catch(()=>{}).then(async()=>{
  const wanted=new Set(ids);
  for(const draft of drafts())for(const id of [draft.assetId,draft.employeeId,draft.shiftId]){const key=wholeNumber(typeof id==='string'?id.trim():id);if(key)wanted.add(key);}
  const need=[...wanted].filter(id=>!masterRows.has(id));
  if(!need.length)return;
  const {rows}=await client.query(MASTERS_BY_ID_SQL,[need]);
  for(const id of need)masterRows.set(id,null);
  for(const row of rows)masterRows.set(String(row.id),row);
 });
 const mastersById=async(sql,args)=>{
  const asked=args[0],ids=[];
  if(!Array.isArray(asked))return client.query(sql,args);
  for(const value of asked){
   if(value===null||value===undefined)continue;
   const id=wholeNumber(value);
   // Anything PostgreSQL might read differently, or refuse, is left to PostgreSQL.
   if(id===null){stats.alone++;return client.query(sql,args);}
   ids.push(id);
  }
  const unique=[...new Set(ids)];
  if(unique.some(id=>!masterRows.has(id)))await loadMasters(unique);
  stats.shared++;
  return answer(unique.map(id=>masterRows.get(id)).filter(Boolean).map(row=>structuredClone(row)));
 };

 // 2. "Is this person on a saved card of another site in this shift": one read for the people of every card.
 const people=async extra=>{
  const ids=new Set(extra.ids),codes=new Set(extra.codes),numbers=new Set(extra.numbers);
  const employees=drafts().map(draft=>text(draft.employeeId)).filter(Boolean);
  const keys=employees.map(wholeNumber).filter(Boolean);
  if(keys.some(id=>!masterRows.has(id)))await loadMasters(keys);
  for(const id of employees){
   ids.add(id);
   const record=masterRows.get(wholeNumber(id)||'')?.record_data;
   const code=record?text(preview.employeeCode?.(record)).toUpperCase():'';
   if(code){codes.add(code);const number=employeeNumber(code);if(number)numbers.add(number);}
  }
  return {ids:[...ids],codes:[...codes],numbers:[...numbers]};
 };
 const otherGroups=new Map();
 const otherCards=async(sql,args)=>{
  const [date,recordId,ids,codes,numbers]=args;
  const plain=[ids,codes,numbers].every(list=>Array.isArray(list)&&list.every(value=>typeof value==='string'));
  if(typeof date!=='string'||(recordId!==null&&recordId!==undefined)||!plain){stats.alone++;return client.query(sql,args);}
  const covers=group=>group&&!group.full&&ids.every(v=>group.ids.has(v))&&codes.every(v=>group.codes.has(v))&&numbers.every(v=>group.numbers.has(v));
  let group=await otherGroups.get(date);
  if(!covers(group)){
   const pending=(async()=>{
    const all=await people({ids,codes,numbers});
    const many=sql.replace(OTHER_HEAD,OTHER_HEAD.replace(' FROM ',','+OTHER_CARD_PEOPLE_COLUMNS+' FROM ')).replace(new RegExp(OTHER_LIMIT+'$'),' LIMIT '+OTHER_GROUP_LIMIT);
    const {rows}=await client.query(many,[date,null,all.ids,all.codes,all.numbers]);
    return {rows,full:rows.length>=OTHER_GROUP_LIMIT,ids:new Set(all.ids),codes:new Set(all.codes),numbers:new Set(all.numbers)};
   })();
   otherGroups.set(date,pending.catch(()=>null));
   group=await pending;
  }
  if(!covers(group)){stats.alone++;return client.query(sql,args);}
  stats.shared++;
  const mine=group.rows.filter(row=>ids.includes(row.__e1)||codes.includes(row.__c1)||ids.includes(row.__e2)||codes.includes(row.__c2)||numbers.includes(row.__n1)||numbers.includes(row.__n2)).slice(0,200);
  return answer(mine.map(row=>without(row,'__e1','__c1','__e2','__c2','__n1','__n2')));
 };

 // 3. "Which saved cards of this vehicle or this person lie within a day of this card": one read for every card.
 const overlapGroups=new Map();
 const overlapCards=async(sql,args)=>{
  const [date,asset,person,recordId]=args;
  const assetId=asset===''?'':wholeNumber(asset);
  if(typeof date!=='string'||typeof asset!=='string'||typeof person!=='string'||assetId===null||(recordId!==null&&recordId!==undefined)){stats.alone++;return client.query(sql,args);}
  const covers=group=>group&&(assetId===''||group.assets.has(assetId))&&(person===''||group.persons.has(person));
  let group=await overlapGroups.get(date);
  if(!covers(group)){
   const pending=(async()=>{
    const assetsOf=new Set(assetId?[assetId]:[]),persons=new Set(person?[person]:[]);
    for(const draft of drafts()){const id=wholeNumber(text(draft.assetId));if(id)assetsOf.add(id);const who=text(draft.employeeId);if(who)persons.add(who);}
    const many=sql.replace(OVERLAP_HEAD,OVERLAP_HEAD.replace(' FROM ',",data->>'employeeId' AS __person FROM ")).replace(OVERLAP_ONE,OVERLAP_MANY).replace(OVERLAP_KEYS_ONE,OVERLAP_KEYS_MANY);
    const {rows}=await client.query(many,[date,[...assetsOf],[...persons],null]);
    return {rows,assets:assetsOf,persons};
   })();
   overlapGroups.set(date,pending.catch(()=>null));
   group=await pending;
  }
  if(!covers(group)){stats.alone++;return client.query(sql,args);}
  stats.shared++;
  return answer(group.rows.filter(row=>(assetId!==''&&String(row.asset_id)===assetId)||(person!==''&&row.__person===person)).map(row=>without(row,'__person')));
 };

 return {stats:()=>({...stats}),query(sql,args=[]){
  // Entry previews share one history read for the vehicles in this entry. Both the
  // unfinished-trip and meter checks ask the same question; keep the caller's SQL
  // (including its active-book filter and permissions), date and excluded card.
  // Save routes do not pass assetIds and continue to query their transaction directly.
  if(assets.includes(String(args[0]))&&args.length===3&&sql.startsWith('SELECT id,book_no,data FROM ')&&meterTails.some(tail=>sql.endsWith(tail))){
   const grouped=sql.replace('SELECT id,book_no,data FROM ','SELECT id,book_no,data,asset_id AS __scan_asset_id FROM ').replace('asset_id=$1','asset_id=ANY($1::bigint[])');
   const result=read(grouped+'\\0'+JSON.stringify(args.slice(1)),grouped,[assets,...args.slice(1)]);
   return result.then(answer=>{
    const rows=answer.rows.filter(row=>String(row.__scan_asset_id)===String(args[0])).map(({__scan_asset_id,...row})=>structuredClone(row));
    return {...answer,rows,rowCount:rows.length};
   });
  }
  if(grouped&&typeof sql==='string'){
   if(sql===VEHICLE_SAVE_LOCK_SQL){stats.locks++;return Promise.resolve(answer([{pg_advisory_xact_lock:''}]));}
   if(sql===PERSON_HOLD_SQL){stats.locks++;return Promise.resolve(answer([{held:true}]));}
   if(sql===MASTERS_BY_ID_SQL&&args.length===1)return mastersById(sql,args);
   if(ENTRY_READS.has(sql)&&!args.length)return read(sql,sql,args).then(result=>({...result,rows:structuredClone(result.rows)}));
   if(args.length===5&&sql.startsWith(OTHER_HEAD)&&OTHER_TAILS.some(tail=>sql.endsWith(tail)))return otherCards(sql,args);
   if(args.length===4&&sql.startsWith(OVERLAP_HEAD)&&OVERLAP_TAILS.some(tail=>sql.endsWith(tail)))return overlapCards(sql,args);
  }
  const masterRead=/\bFROM\s+master_records\b/i.test(sql);
  const aliasRead=/^SELECT a\.\*,.* FROM mis_equipment_aliases a /i.test(sql)
   || /^SELECT to_regclass\('(?:mis_equipment_aliases|pulse_master_links)'\) IS NOT NULL AS present$/i.test(sql);
  if(!/^\s*SELECT\b/i.test(sql)||!(masterRead||aliasRead)||/\bFOR\s+(?:UPDATE|SHARE)\b/i.test(sql))return client.query(sql,args);
  const key=sql+'\\0'+JSON.stringify(args);
  if(!reads.has(key))reads.set(key,Promise.resolve().then(()=>client.query(sql,args)));
  return reads.get(key);
 }};
}

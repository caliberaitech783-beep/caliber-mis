import {METER_NEIGHBOUR_SQL} from './vlb-meter-continuity.mjs';
// Read-only master and equipment alias lookups share one result during a single batch validation.
// Do not cache card checks, permissions, writes, or results across requests.
export function scanValidationClient(client,{assetIds=[]}={}){
 const reads=new Map();
 const assets=[...new Set(assetIds.map(String).filter(id=>/^[1-9]\d*$/.test(id)))];
 const meterTail=METER_NEIGHBOUR_SQL.slice(METER_NEIGHBOUR_SQL.indexOf(' WHERE book_type='));
 const read=(key,sql,args)=>{
  if(!reads.has(key)){
   const pending=Promise.resolve().then(()=>client.query(sql,args)).catch(error=>{reads.delete(key);throw error;});
   reads.set(key,pending);
  }
  return reads.get(key);
 };
 return {query(sql,args=[]){
  // Entry previews share one history read for the vehicles in this entry. Both the
  // unfinished-trip and meter checks ask the same question; keep the caller's SQL
  // (including its active-book filter and permissions), date and excluded card.
  // Save routes do not pass assetIds and continue to query their transaction directly.
  if(assets.includes(String(args[0]))&&args.length===3&&sql.startsWith('SELECT id,book_no,data FROM ')&&sql.endsWith(meterTail)){
   const grouped=sql.replace('SELECT id,book_no,data FROM ','SELECT id,book_no,data,asset_id AS __scan_asset_id FROM ').replace('asset_id=$1','asset_id=ANY($1::bigint[])');
   const result=read(grouped+'\\0'+JSON.stringify(args.slice(1)),grouped,[assets,...args.slice(1)]);
   return result.then(answer=>{
    const rows=answer.rows.filter(row=>String(row.__scan_asset_id)===String(args[0])).map(({__scan_asset_id,...row})=>structuredClone(row));
    return {...answer,rows,rowCount:rows.length};
   });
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

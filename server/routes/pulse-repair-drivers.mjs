import {fewCardsReader} from '../../shared/active-log-books.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {normalizedSiteSql,siteSqlSpellings} from '../../shared/site-location-sql.mjs';
import {cardDutyShift} from '../../shared/duty-shift.mjs';
import {reportLane} from '../services/report-lane.mjs';

// Read just the most recent duty day with a name per linked machine. Include all
// shifts that day so a late entry for shift I cannot displace shift III.
export async function latestRepairDrivers(pool,ids,sites){
 // Each lateral probe stops at one machine's latest named day. Check the
 // indexed batch links of those cards instead of building all historical
 // ownership sets. Expand shift fields only for the winning day's cards.
 const {rows}=await fewCardsReader(pool).query(`
   SELECT p.source_id AS id,c.card,c.day,c.name,s.*
   FROM pulse_master_links p
   CROSS JOIN LATERAL (
     SELECT l.id AS card,l.book_date::text AS day,trim(l.data->>'employeeName') AS name,
       l.data
     FROM mis_log_books l
     WHERE l.asset_id=p.local_id AND l.deleted_at IS NULL AND l.book_type IN ('vehicle','equipment')
       AND l.book_date <= (now() AT TIME ZONE 'Asia/Kolkata')::date
       AND trim(l.data->>'employeeName') <> ''
       AND ${normalizedSiteSql('l.site')}=ANY($2::text[])
     ORDER BY l.book_date DESC FETCH FIRST 1 ROW WITH TIES
   ) c
   CROSS JOIN LATERAL jsonb_to_record(c.data) AS s("bookShiftCode" text,"cardShift" text,"manualShift" text,"shiftName" text)
   WHERE p.master_name='Equipment master' AND p.source_id=ANY($1::text[])`,[ids,siteSqlSpellings(sites)]);
 const best=new Map();
 for(const row of rows){
   const rank=({S1:1,D:1,S2:2,N:3,S3:3})[cardDutyShift(row).code]||0;
   const previous=best.get(row.id);
   if(!previous||row.day>previous.day||row.day===previous.day&&
     (rank>previous.rank||rank===previous.rank&&BigInt(row.card)>BigInt(previous.card)))
     best.set(row.id,{...row,rank});
 }
 return [...best.values()].map(({id,name})=>({id,name}));
}

export function repairDriverHandler({pool,fetchImpl=fetch,lane=reportLane,read=latestRepairDrivers}){
 return async(req,res)=>{
   res.set('Cache-Control','private, no-store');
   const grant=req.body?.grant;
   if(typeof grant!=='string'||!/^[-\w]{43}$/.test(grant))return res.status(401).end();
   try{
     const answer=await fetchImpl('https://pulse.cmll.in/api/integrations/mis/repair-drivers/redeem',{
       method:'POST',redirect:'error',signal:AbortSignal.timeout(6000),
       headers:{'Content-Type':'application/json'},body:JSON.stringify({grant})
     });
     if(!answer.ok)return res.status(answer.status===401?401:503).end();
     const {ids,sites}=await answer.json();
     if(!Array.isArray(ids)||!ids.length||ids.some(id=>!/^\d+$/.test(id))||
        !Array.isArray(sites)||!sites.length||sites.some(site=>!canonicalSiteName(site)))return res.status(403).end();
     const allowed=[...new Set(sites.map(canonicalSiteName))].sort();
     req.securitySession={login:'pulse-repair-drivers'};
     req.logBookScope={sites:allowed};
     const key=JSON.stringify(['repair-drivers',ids,allowed]);
     res.json(await lane.run(key,()=>read(pool,ids,allowed)));
   }catch{return res.status(503).json({error:'Pulse-II drivers are unavailable.'});}
 };
}

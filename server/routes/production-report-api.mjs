import {activeBookReader} from '../../shared/active-log-books.mjs';
import {siteChoices} from '../../shared/report-filter-options.mjs';
import {fleetCapacitySeed,fleetPopulationReports} from '../../shared/fleet-population.mjs';
import {buildProductionReport,productionFilters,productionShifts,validateCapacity,assetCapacityPair,capacityKey,pairKey} from '../../shared/production-report.mjs';
import {withEquipmentAliases} from '../../shared/equipment-aliases.mjs';
import {siteAllowed,requireLogBookSite} from '../../shared/log-book-access.mjs';
import {canonicalSiteName,equipmentSiteName} from '../../shared/site-location.mjs';
import {isMisAdministrator} from '../../shared/mis-admin-access.mjs';
import {linkVlbTripHandovers} from '../../shared/vlb-trip-handover.mjs';
import {assetBookKind} from '../../shared/equipment-kind.mjs';
import {REGION_DATA,displaySiteSelection} from '../../shared/region-scope.mjs';

export const PRODUCTION_REPORT_SCHEMA=`CREATE TABLE IF NOT EXISTS mis_fleet_capacities(
 make_key TEXT NOT NULL,model_key TEXT NOT NULL,make TEXT NOT NULL,model TEXT NOT NULL,
 bucket_capacity NUMERIC(10,3) NOT NULL CHECK(bucket_capacity>=0),
 daily_capacity NUMERIC(12,3) NOT NULL CHECK(daily_capacity>=0),PRIMARY KEY(make_key,model_key));
 CREATE TABLE IF NOT EXISTS mis_capacity_versions(
 id BIGSERIAL PRIMARY KEY,make TEXT NOT NULL,model TEXT NOT NULL,make_key TEXT NOT NULL,model_key TEXT NOT NULL,
 capacity NUMERIC(10,3) NOT NULL CHECK(capacity>0 AND capacity<=1000),effective_from DATE NOT NULL CHECK(effective_from>='2026-11-01'),
 reason TEXT NOT NULL,created_by TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 ALTER TABLE mis_capacity_versions ADD COLUMN IF NOT EXISTS location TEXT;
 ALTER TABLE mis_capacity_versions ADD COLUMN IF NOT EXISTS location_key TEXT;
 ALTER TABLE mis_capacity_versions ADD COLUMN IF NOT EXISTS job_type TEXT;
 ALTER TABLE mis_capacity_versions ADD COLUMN IF NOT EXISTS job_type_key TEXT;
 ALTER TABLE mis_capacity_versions ADD COLUMN IF NOT EXISTS average_dala_factor NUMERIC(10,3);
 ALTER TABLE mis_capacity_versions DROP CONSTRAINT IF EXISTS mis_capacity_versions_make_key_model_key_effective_from_key;
 CREATE UNIQUE INDEX IF NOT EXISTS mis_capacity_versions_scope_effective_key ON mis_capacity_versions(location_key,job_type_key,make_key,model_key,effective_from);`;
const versionSelect='id,location,job_type AS "jobType",make,model,capacity,average_dala_factor AS "averageDalaFactor",effective_from::text AS "effectiveFrom",reason,created_by AS "createdBy",created_at AS "createdAt"';
const invalid=(message,status=400)=>Object.assign(new Error(message),{status});
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const masterRows=async client=>(await client.query("SELECT id,master_name,record_data FROM master_records WHERE master_name=ANY($1::text[]) ORDER BY id",[['Equipment master','Shift Master','Region master']])).rows;
const masterList=(rows,name)=>rows.filter(r=>r.master_name===name).map(r=>({...r.record_data,id:String(r.id)}));
const capacityAssets=rows=>masterList(rows,'Equipment master').filter(a=>assetBookKind(a)==='vehicle'&&!a.sourceMissing);
export const capacityRegionLocations=rows=>[...new Map([...REGION_DATA,...masterList(rows,'Region master')].flatMap(region=>displaySiteSelection(region.sites)).map(location=>[canonicalSiteName(location),location])).values()].sort((a,b)=>a.localeCompare(b));
export function registerProductionReports(app,{pool,protect,ensureBooks}){
 let ready;const ensure=async()=>{await ensureBooks();await(ready??=(pool.query(PRODUCTION_REPORT_SCHEMA).then(()=>pool.query(
  'INSERT INTO mis_fleet_capacities SELECT make_key,model_key,make,model,bucket,daily FROM jsonb_to_recordset($1::jsonb) AS seed(make_key text,model_key text,make text,model text,bucket numeric,daily numeric) ON CONFLICT DO NOTHING',
  [JSON.stringify(fleetCapacitySeed.map(([make,model,bucket,daily])=>({make_key:capacityKey(make),model_key:capacityKey(model),make,model,bucket,daily})))])).catch(e=>{ready=null;throw e;})));};
 const admin=(req,res,next)=>isMisAdministrator(req.session)?next():res.status(403).json({error:'Capacity approvals require an authorized administrator.'});
 const fleetColumns='make,model,bucket_capacity::float8 AS "bucketCapacity",daily_capacity::float8 AS "dailyCapacity"';
 const fleetRows=async()=>{await ensure();return (await pool.query('SELECT '+fleetColumns+' FROM mis_fleet_capacities ORDER BY make_key,model_key')).rows};
 app.get('/api/capacity-master/fleet',...protect,admin,async(req,res,next)=>{
  try{res.set('Cache-Control','private, no-store').json({rows:await fleetRows()})}catch(e){next(e)}
 });
 app.put('/api/capacity-master/fleet',...protect,admin,async(req,res,next)=>{
  const {make,model,bucketCapacity,dailyCapacity}=req.body||{};
  if(![make,model].every(v=>typeof v==='string'&&v.trim()&&v.trim().length<=100)||
   ![[bucketCapacity,9999999],[dailyCapacity,999999999]].every(([v,max])=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max)){
   return res.status(400).json({error:'Enter a make, model and valid non-negative capacities.'});
  }
  try{
   await ensure();
   const [makeKey,modelKey]=[make,model].map(capacityKey);
   await pool.query(`INSERT INTO mis_fleet_capacities VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(make_key,model_key) DO UPDATE SET make=EXCLUDED.make,model=EXCLUDED.model,bucket_capacity=EXCLUDED.bucket_capacity,daily_capacity=EXCLUDED.daily_capacity`,
    [makeKey,modelKey,make.trim(),model.trim(),bucketCapacity,dailyCapacity]);
   res.json({rows:await fleetRows()});
  }catch(e){next(e)}
 });
 app.get('/api/reports/fleet-population',...protect,async(req,res,next)=>{
  try{
   const capacities=await fleetRows();
   const rows=await masterRows(pool),assets=masterList(rows,'Equipment master');
   const locations=[...new Map([...capacityRegionLocations(rows),...assets.map(a=>equipmentSiteName(a)||a.siteName)]
    .filter(site=>site&&siteAllowed(req.logBookScope,site)).map(site=>[canonicalSiteName(site),site])).values()];
   res.set('Cache-Control','private, no-store').json(fleetPopulationReports({assets,locations,capacities}));
  }catch(e){next(e)}
 });
 app.get('/api/capacity-master',...protect,admin,async(req,res,next)=>{
  try{await ensure();const rows=await masterRows(pool),locations=capacityRegionLocations(rows),pairs=new Map();for(const a of capacityAssets(rows)){const p=assetCapacityPair(a),assetLocation=String(a.currentLocation||a.site||a.siteName||a.location||'').trim(),location=locations.find(site=>canonicalSiteName(site)===canonicalSiteName(assetLocation));if(location&&p.make&&p.model&&!/^\d+$/.test(p.make)){const k=canonicalSiteName(location)+'|'+pairKey(p);if(!pairs.has(k))pairs.set(k,{...p,location,vehicles:0});pairs.get(k).vehicles++;}}
   res.set('Cache-Control','private, no-store').json({locations,pairs:[...pairs.values()].sort((a,b)=>(a.location+' '+a.make+' '+a.model).localeCompare(b.location+' '+b.make+' '+b.model)),versions:(await activeBookReader(pool).query(`SELECT ${versionSelect} FROM mis_capacity_versions ORDER BY location_key,job_type_key,make_key,model_key,effective_from DESC`)).rows});
  }catch(e){next(e);}
 });
 app.post('/api/capacity-master',...protect,admin,async(req,res,next)=>{
  let client;try{
   const v=validateCapacity(req.body||{});await ensure();client=await pool.connect();await client.query('BEGIN');
   await client.query("SELECT pg_advisory_xact_lock(hashtext('mis_capacity_versions'))");
   const rows=await masterRows(client),locations=capacityRegionLocations(rows);
   if(!locations.some(location=>canonicalSiteName(location)===canonicalSiteName(v.location)))throw invalid('Select a location from Region master.');
   const assets=capacityAssets(rows);if(!assets.some(a=>canonicalSiteName(a.currentLocation||a.site||a.siteName||a.location)===canonicalSiteName(v.location)&&pairKey(assetCapacityPair(a))===pairKey(v)))throw invalid('This vehicle make/model pair is not available at the selected location in Equipment master. Sync or correct the equipment master first.');
   const prior=(await client.query('SELECT location,effective_from::text AS date FROM mis_capacity_versions WHERE job_type_key=$1 AND make_key=$2 AND model_key=$3 ORDER BY effective_from DESC',[v.jobTypeKey,v.makeKey,v.modelKey])).rows.find(row=>canonicalSiteName(row.location)===v.locationKey);
   if(prior){const latestClosed=(await client.query('SELECT max(book_date)::text AS date FROM mis_vlb_batches WHERE closed_at IS NOT NULL AND deleted_at IS NULL AND archived_at IS NULL')).rows[0]?.date;
    if(v.effectiveFrom<=prior.date||v.effectiveFrom<=today()||latestClosed&&v.effectiveFrom<=latestClosed)throw invalid('Existing approvals are immutable. Add a new version effective after today, the previous version and all processed batch dates. Historical corrections require a reviewed data correction.',409);
   }
   const saved=(await client.query(`INSERT INTO mis_capacity_versions(location,location_key,job_type,job_type_key,make,model,make_key,model_key,capacity,average_dala_factor,effective_from,reason,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING ${versionSelect}`,[v.location,v.locationKey,v.jobType,v.jobTypeKey,v.make,v.model,v.makeKey,v.modelKey,v.capacity,v.averageDalaFactor,v.effectiveFrom,v.reason,String(req.session.login||req.session.username||req.session.user?.login||'administrator')])).rows[0];
   await client.query('COMMIT');res.status(201).set('Cache-Control','private, no-store').json(saved);
  }catch(e){if(client)await client.query('ROLLBACK').catch(()=>{});if(e.status||e.code==='23505')return res.status(e.status||409).json({error:e.status?e.message:'An approved version already exists for that make, model and effective date.'});next(e);}finally{client?.release();}
 });
 app.get('/api/reports/production/options',...protect,async(req,res,next)=>{
  try{await ensure();const masters=await masterRows(pool),shifts=masterList(masters,'Shift Master').filter(s=>siteAllowed(req.logBookScope,s.site||s.siteName));
   const sites=siteChoices([...shifts,...masterList(masters,'Equipment master')].map(r=>r.currentLocation||r.site||r.siteName||r.location).filter(site=>site&&siteAllowed(req.logBookScope,site)));
   res.set('Cache-Control','private, no-store').json({sites,shifts:shifts.map(s=>({site:s.site||s.siteName,shiftCode:s.shiftCode,shiftName:s.shiftName,startTime:s.startTime,endTime:s.endTime,effectiveFrom:s.effectiveFrom,effectiveTo:s.effectiveTo,status:s.status,sourceMissing:s.sourceMissing}))});
  }catch(e){next(e);}
 });
 app.get('/api/reports/production',...protect,async(req,res,next)=>{
  let client;try{
   const filters=productionFilters(req.query);requireLogBookSite(req.logBookScope,filters.site);await ensure();client=await pool.connect();await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   const sites=(await activeBookReader(client).query('SELECT DISTINCT site FROM mis_log_books WHERE book_date>=$$2026-11-01$$ UNION SELECT DISTINCT site FROM mis_vlb_batches WHERE book_date>=$$2026-11-01$$')).rows.map(r=>r.site).filter(s=>siteAllowed(req.logBookScope,s)&&canonicalSiteName(s)===canonicalSiteName(filters.site));
   const records=(await activeBookReader(client).query(`SELECT l.id,l.book_no,l.book_type,l.book_date::text,l.site,l.asset_id,l.revision,l.data-'manualAttachments' AS data,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'site',b.site,'report_date',b.book_date::text,'shift',b.shift,'closed_at',b.closed_at,'snapshotRevision',e.snapshot->>'revision')) FROM mis_vlb_batch_entries e JOIN mis_vlb_batches b ON b.id=e.batch_id WHERE e.logbook_id=l.id AND b.deleted_at IS NULL AND b.archived_at IS NULL),'[]'::jsonb) AS batches
    FROM mis_log_books l WHERE l.deleted_at IS NULL AND l.book_date>=$$2026-11-01$$ AND l.site=ANY($1::text[])
    AND (l.book_date=$2 OR l.book_type='vehicle' AND EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(l.data->'trips','[]'::jsonb)) t WHERE (COALESCE(t->>'loadingTime','')='')<>(COALESCE(t->>'unloadingTime','')='')))
    ORDER BY l.book_date,l.id LIMIT 50001`,[sites,filters.date])).rows;
   if(records.length>50000)throw invalid('Too many cards or unresolved handovers for one report. Review the outstanding trip links first.');
   const masters=await masterRows(client),batches=(await client.query('SELECT id,name,site,book_date::text AS report_date,shift,closed_at,closure_revision FROM mis_vlb_batches WHERE deleted_at IS NULL AND archived_at IS NULL AND site=ANY($1::text[]) AND book_date=$2',[sites,filters.date])).rows;
   const capacities=(await activeBookReader(client).query(`SELECT ${versionSelect} FROM mis_capacity_versions WHERE effective_from<=$1`,[filters.date])).rows;
   const linked=linkVlbTripHandovers(records.filter(r=>r.book_type==='vehicle'));
   const report=buildProductionReport({filters,records:[...linked,...records.filter(r=>r.book_type==='equipment')],assets:await withEquipmentAliases(client,masterList(masters,'Equipment master')),shifts:masterList(masters,'Shift Master'),batches,capacities});
   await client.query('COMMIT');res.set('Cache-Control','private, no-store').json({...report,generatedAt:new Date().toISOString()});
  }catch(e){if(client)await client.query('ROLLBACK').catch(()=>{});if(e.status)return res.status(e.status).json({error:e.message});next(e);}finally{client?.release();}
 });
}

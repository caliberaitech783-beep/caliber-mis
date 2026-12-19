import {employeeAtLocation,requireLogBookSite} from '../../shared/log-book-access.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {requireOperationalDate} from '../../shared/operational-start.mjs';
import {assetBookKind} from '../../shared/equipment-kind.mjs';
import {bookShiftCode} from '../../shared/trip-card-rules.mjs';
import {ZERO_TRIP_REASONS} from '../../shared/zero-trip-reasons.mjs';
import {VTC_TRAINING_REASON,TRAINING_SHIFT,TRAINING_MAX_PEOPLE,trainingDays} from '../../shared/vtc-training.mjs';

export const SHIFT_ATTENDANCE_SCHEMA = `
 CREATE TABLE IF NOT EXISTS mis_shift_attendance (
   book_date DATE NOT NULL, site TEXT NOT NULL, shift TEXT NOT NULL,
   employee_id BIGINT NOT NULL, asset_id BIGINT, kind TEXT NOT NULL,
   reason TEXT NOT NULL, remarks TEXT NOT NULL, recorded_by TEXT NOT NULL,
   PRIMARY KEY (book_date, site, shift, employee_id)
 );
 CREATE TABLE IF NOT EXISTS mis_shift_attendance_removed (
   id BIGSERIAL PRIMARY KEY, book_date DATE NOT NULL, site TEXT NOT NULL, shift TEXT NOT NULL,
   employee_id BIGINT NOT NULL, asset_id BIGINT, kind TEXT NOT NULL,
   reason TEXT NOT NULL, remarks TEXT NOT NULL, recorded_by TEXT NOT NULL,
   removed_by TEXT NOT NULL, removed_reason TEXT NOT NULL, removed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
 );`;

// A Present — 0 trips entry is deleted with a written reason of at least this many letters.
export const ZERO_TRIP_DELETE_REASON_MIN = 5;
// One statement: the entry leaves mis_shift_attendance and is kept, whole, with who removed it and why.
const DELETE_ZERO_TRIP_SQL = `WITH gone AS (
  DELETE FROM mis_shift_attendance WHERE book_date=$1::date AND site=ANY($2::text[]) AND shift=$3 AND employee_id=$4::bigint AND kind=$5 AND reason=ANY($6::text[])
  RETURNING book_date,site,shift,employee_id,asset_id,kind,reason,remarks,recorded_by)
 INSERT INTO mis_shift_attendance_removed (book_date,site,shift,employee_id,asset_id,kind,reason,remarks,recorded_by,removed_by,removed_reason)
 SELECT book_date,site,shift,employee_id,asset_id,kind,reason,remarks,recorded_by,$7,$8 FROM gone RETURNING id`;

const employeeMasters = ['Users & employees','C-Dir Employee master','ERP Employee master','Employee master'];
const masterId = value => /^[1-9]\d{0,17}$/.test(String(value ?? ''));

// Two entries share this table: "Present — 0 trips" (a reason from ZERO_TRIP_REASONS, a shift, and its machine)
// and "VTC Training" (shared/vtc-training.mjs: From and To date, no shift, no machine, where it was held in remarks).
// One person has one entry per date, site and shift; saving the other kind for the same shift replaces it.
export function registerShiftAttendance(app,{pool,protect,ensureBooks,today}){
 // VTC Training: every day From to To for every chosen person at once (owner, 25 Nov 2026: "bulk"), each day in
 // TRAINING_SHIFT, with the same site and employee checks. employeeIds (or one employeeId): up to TRAINING_MAX_PEOPLE.
 const saveTraining=async(req,res,next)=>{
  try{
   const {kind,fromDate,toDate,location,remarks=''}=req.body||{};
   const asked=Array.isArray(req.body?.employeeIds)?req.body.employeeIds:req.body?.employeeId!=null?[req.body.employeeId]:[];
   const employeeIds=[...new Set(asked.map(String))];
   const note=typeof remarks==='string'?remarks.trim():null;
   if(!['vehicle','equipment'].includes(kind)||typeof location!=='string'||!canonicalSiteName(location)||
      !employeeIds.length||!employeeIds.every(masterId)||req.body?.assetId||!note||note.length>2000){
    return res.status(400).json({error:'Select a valid site and at least one employee, and write where the VTC training was held.'});
   }
   if(employeeIds.length>TRAINING_MAX_PEOPLE)return res.status(400).json({error:`Select up to ${TRAINING_MAX_PEOPLE} people at a time.`});
   const range=trainingDays(fromDate,toDate,today?{today:today()}:{});
   if(range.error)return res.status(400).json({error:range.error});
   requireLogBookSite(req.logBookScope,location);
   const site=canonicalSiteName(location);
   await ensureBooks();
   const {rows}=await pool.query('SELECT id,master_name,record_data FROM master_records WHERE id=ANY($1::bigint[])',[employeeIds]);
   const refused=employeeIds.filter(id=>{const e=rows.find(r=>String(r.id)===id&&employeeMasters.includes(r.master_name))?.record_data;return !e||!employeeAtLocation(e,site);});
   if(refused.length)return res.status(400).json({error:refused.length===employeeIds.length&&refused.length===1?'Select an employee assigned to this site.':
    `${refused.length} of the chosen people are not assigned to this site. Nothing was saved; remove them and save again.`,refused});
   // One statement, so every person and every day is saved, or none of it.
   await pool.query(`INSERT INTO mis_shift_attendance (book_date,site,shift,employee_id,asset_id,kind,reason,remarks,recorded_by)
    SELECT d::date,$2,$3,e::bigint,NULL,$5,$6,$7,$8 FROM unnest($1::date[]) AS d CROSS JOIN unnest($4::bigint[]) AS e
    ON CONFLICT (book_date,site,shift,employee_id) DO UPDATE SET
    asset_id=EXCLUDED.asset_id,kind=EXCLUDED.kind,reason=EXCLUDED.reason,remarks=EXCLUDED.remarks,recorded_by=EXCLUDED.recorded_by`,
   [range.days,site,TRAINING_SHIFT,employeeIds,kind,VTC_TRAINING_REASON,note,req.session.login||req.session.name||'']);
   res.json({present:true,training:true,people:employeeIds.length,days:range.days.length,from:range.days[0],to:range.days.at(-1)});
  }catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}
 };
 const save=training=>async(req,res,next)=>{
  try{
   const {kind,bookDate,location,shiftId,shiftCode,employeeId,remarks=''}=req.body||{};
   const assetId=training?null:req.body?.assetId,reason=training?VTC_TRAINING_REASON:req.body?.reason;
   requireOperationalDate(bookDate);
   const standaloneShift=shiftId==null&&(shiftCode==='D'||shiftCode==='N');
   const note=typeof remarks==='string'?remarks.trim():null;
   if(!['vehicle','equipment'].includes(kind)||typeof location!=='string'||!canonicalSiteName(location)||
      !(standaloneShift||(shiftCode==null&&masterId(shiftId)))||!masterId(employeeId)||!masterId(assetId)||
      note===null||note.length>2000||(training
       ?(!note||req.body?.assetId)
       :(!ZERO_TRIP_REASONS.includes(reason)||!note))){
    return res.status(400).json({error:training
     ?'Select a valid site, employee and shift, and write where the VTC training was held.'
     :'Select a valid site, employee, shift, vehicle or equipment, and reason. Remarks are required.'});
   }
   requireLogBookSite(req.logBookScope,location);
   const site=canonicalSiteName(location);
   await ensureBooks();
   const {rows}=await pool.query('SELECT id,master_name,record_data FROM master_records WHERE id=ANY($1::bigint[])',[[employeeId,...(shiftId?[shiftId]:[]),...(assetId?[assetId]:[])]]);
   const employee=rows.find(r=>String(r.id)===String(employeeId)&&employeeMasters.includes(r.master_name))?.record_data;
   const shift=rows.find(r=>String(r.id)===String(shiftId)&&r.master_name==='Shift Master')?.record_data;
   const asset=rows.find(r=>String(r.id)===String(assetId)&&r.master_name==='Equipment master')?.record_data;
   const code=standaloneShift?shiftCode:bookShiftCode(shift?.shiftCode)||bookShiftCode(shift?.shiftName||shift?.name||shift?.shift);
   if(!employee||!employeeAtLocation(employee,site)||!code||(!standaloneShift&&(canonicalSiteName(shift.site||shift.siteName)!==site||
      shift.sourceMissing||String(shift.status).trim().toLowerCase()==='inactive'||
      (shift.effectiveFrom&&bookDate<shift.effectiveFrom)||(shift.effectiveTo&&bookDate>shift.effectiveTo)))||
      (assetId&&(!asset||assetBookKind(asset)!==kind||canonicalSiteName(asset.currentLocation||asset.site||asset.location)!==site))){
    return res.status(400).json({error:training?'Select an employee and an effective shift of this site.':'Select an employee, effective shift and optional asset assigned to this site.'});
   }
   await pool.query(`INSERT INTO mis_shift_attendance (book_date,site,shift,employee_id,asset_id,kind,reason,remarks,recorded_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
    ON CONFLICT (book_date,site,shift,employee_id) DO UPDATE SET
    asset_id=EXCLUDED.asset_id,kind=EXCLUDED.kind,reason=EXCLUDED.reason,remarks=EXCLUDED.remarks,recorded_by=EXCLUDED.recorded_by`,
   [bookDate,site,code,employeeId,assetId,kind,reason,note,req.session.login||req.session.name||'']);
   res.json(training?{present:true,training:true}:{present:true,trips:0});
  }catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}
 };
 app.post('/api/shift-attendance',...protect,save(false));
 app.post('/api/training-attendance',...protect,saveTraining);
 // Delete one Present — 0 trips entry (asked on 19 Dec 2026: "how to delete 0 trip entry", "Haan, bana do"). The
 // people who may save one, for a site of their login, with a written reason. Only a zero-trip entry: VTC Training,
 // OD and a Present marked by HR Pulse are never deleted here. The entry is kept in mis_shift_attendance_removed.
 // A day frozen by attendance approval refuses it in the database (SQLSTATE CA423, answered 423).
 app.post('/api/shift-attendance/delete',...protect,async(req,res,next)=>{
  try{
   const {kind,bookDate,location,shift,employeeId}=req.body||{};
   const why=typeof req.body?.reason==='string'?req.body.reason.trim():'';
   if(!['vehicle','equipment'].includes(kind)||!/^\d{4}-\d{2}-\d{2}$/.test(String(bookDate??''))||typeof location!=='string'||!canonicalSiteName(location)||
      typeof shift!=='string'||!shift.trim()||shift.length>40||!masterId(employeeId)){
    return res.status(400).json({error:'Choose the Present — 0 trips entry to delete.'});
   }
   if(why.replace(/[^\p{L}]/gu,'').length<ZERO_TRIP_DELETE_REASON_MIN||why.length>500){
    return res.status(400).json({error:`Write why the entry is deleted (at least ${ZERO_TRIP_DELETE_REASON_MIN} letters).`});
   }
   requireLogBookSite(req.logBookScope,location);
   const site=canonicalSiteName(location);
   await ensureBooks();
   const {rows}=await pool.query(DELETE_ZERO_TRIP_SQL,[bookDate,[...new Set([site,location.trim()])],shift.trim(),employeeId,kind,ZERO_TRIP_REASONS,req.session.login||req.session.name||'',why]);
   if(!rows.length)return res.status(404).json({error:'This Present — 0 trips entry was not found. It may have been deleted or changed already.'});
   req.audit={eventType:'Master data',module:'Present — 0 trips',action:'Delete a Present — 0 trips entry',targetType:'Present — 0 trips entry',
    targetReference:`${site} ${bookDate} ${shift.trim()} employee #${employeeId}`,reason:why};
   res.json({deleted:true});
  }catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}
 });
}

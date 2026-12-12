// C-Dir against HR Pulse: the comparison that changes nothing (owner, 5 Dec 2026; rule: shared/cdir-hr-compare.mjs).
//  GET /api/employee-master/cdir-compare   administrators only; the path is under Employee Master, so an MIS login that
//                                           may open Employee Master may read it (shared/mis-application-access.mjs).
// Reads the C-Dir Employee and Contact masters and the Employee Master lines HR Pulse's copy fills. No old ERP list is read.
import {compareCdirWithHr,cdirHrPeople,CDIR_COMPARE_MASTERS} from '../../shared/cdir-hr-compare.mjs';
import {CDIR_MASTERS} from '../../shared/cdir-masters.mjs';

// Only the fields the comparison reads, so 14,000 Employee Master lines stay a small read.
export const CDIR_COMPARE_MASTER_SQL=`SELECT jsonb_build_object('caliberId',record_data->'caliberId','employeeId',record_data->'employeeId','caliberCode',record_data->'caliberCode',
  'name',record_data->'name','employee',record_data->'employee','site',record_data->'site','currentLocation',record_data->'currentLocation','location',record_data->'location',
  'currentDepartmentName',record_data->'currentDepartmentName','departmentName',record_data->'departmentName','currentDesignationName',record_data->'currentDesignationName',
  'designationName',record_data->'designationName','hrCategory',record_data->'hrCategory','hrReportingTo',record_data->'hrReportingTo','hrContact',record_data->'hrContact',
  'hrListed',record_data->'hrListed','hrLeft',record_data->'hrLeft') AS record
 FROM master_records WHERE master_name='Employee master'`;

export async function readCdirHrCompare(pool){
 const [cdir,master]=await Promise.all([
  pool.query('SELECT master_name,record_data FROM master_records WHERE master_name=ANY($1::text[]) ORDER BY created_at ASC,id ASC',[[...CDIR_COMPARE_MASTERS]]),
  pool.query(CDIR_COMPARE_MASTER_SQL)]);
 const of=name=>cdir.rows.filter(row=>row.master_name===name).map(row=>row.record_data||{});
 return {...compareCdirWithHr({employees:of(CDIR_MASTERS.employee),contacts:of(CDIR_MASTERS.contact),master:master.rows.map(row=>row.record||{})}),at:new Date().toISOString()};
}

export function registerCdirHrCompare(app,{pool,requireSession,requireAdministrator}){
 app.get('/api/employee-master/cdir-compare',requireSession,requireAdministrator,async(req,res,next)=>{
  try{req.audit=false;res.set('Cache-Control','no-store').json(await readCdirHrCompare(pool));}catch(error){next(error);}
 });
}

// C-Dir's second sub-tab, "All employees (HR Pulse)" (owner, 5 Dec 2026; rule: cdirHrPeople in shared/cdir-hr-compare.mjs):
// every working person HR Pulse holds, read from HR Pulse's copy in Employee Master. It only reads; no old ERP list.
//  GET /api/cdir/hr-people   every signed-in C-Dir viewer, as the directory itself. Mobile numbers are masked unless
//                            canViewContacts(req) says yes (the caller passes C-Dir's own contacts rule).
export async function readCdirHrPeople(pool){
 const [sites,master]=await Promise.all([
  pool.query('SELECT record_data FROM master_records WHERE master_name=$1',[CDIR_MASTERS.site]),
  pool.query(CDIR_COMPARE_MASTER_SQL)]);
 return cdirHrPeople({master:master.rows.map(row=>row.record||{}),siteLabels:sites.rows.map(row=>row.record_data?.name||'')});
}
export function registerCdirHrPeople(app,{pool,requireSession,canViewContacts}){
 app.get('/api/cdir/hr-people',requireSession,async(req,res,next)=>{
  try{
   req.audit=false;
   const [result,contacts]=await Promise.all([readCdirHrPeople(pool),canViewContacts(req)]);
   if(!contacts)for(const person of result.people)if(person.mobile)person.mobile='**********';
   res.set('Cache-Control','no-store').json({...result,contacts:Boolean(contacts),at:new Date().toISOString()});
  }catch(error){next(error);}
 });
}

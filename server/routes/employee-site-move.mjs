// Fetch from Pulse-II with OTP: the one way a worker's site changes (shared/employee-site-moves.mjs).
//
// A card for one site carries a driver or operator of another site. The person at the card asks for the move;
// a six-digit OTP goes to the Project Manager of the site the worker is leaving (the same rule as a vehicle
// transfer: the site that releases approves). On the OTP the worker's site changes from the card's date, the
// site is locked, and one line goes into the register of moves that HR reads.
//
// Two choices at the Fetch box (owner, 9 Dec 2026): "Transferred here permanently" is the move above (mode 'move').
// "Working here on this date only" (mode 'day') asks the same Project Manager for an OTP, but on the OTP the person's
// site does NOT change: one entry of the card's date is kept on the person (dayWorks) and in mis_employee_day_works, so
// the card saves at this site and the Final Attendance Roster counts the duty at his own site
// (shared/hr-deputations.mjs). Every further date at the other site needs a new OTP; going back needs none.
import {randomUUID} from 'node:crypto';
import {logBookSiteScope,requireLogBookSite,employeeAtLocation,employeeOnHrList} from '../../shared/log-book-access.mjs';
import {employeeIdentity,employeeReferenceVariants} from '../../shared/employee-identity.mjs';
import {displaySiteName} from '../../shared/region-scope.mjs';
import {employeeSiteOn,planSiteMove,isBookDate} from '../../shared/employee-site-moves.mjs';
import {hrSiteName} from '../../shared/hr-employee-master.mjs';
import {employeeDesignation,employeeLeft} from '../../shared/caliber-id-check.mjs';
import {generateOtp,hashOtp,otpExpiresAt,checkOtpAttempt,resendTooSoon,otpFail,OTP_TTL_MINUTES} from '../../shared/otp-approval.mjs';
import {EMPLOYEE_FIND_SQL,fetchedEmployee} from './erp-employee-source.mjs';
// The outbox table for HR Pulse is made with the tables above (the same statement as HR_SITE_MOVE_OUTBOX_SCHEMA in that file).
import {QUEUE_SITE_MOVE_SQL,siteMovePayload} from '../services/hr-site-move-outbox.mjs';
import {dayWorkEntry,dayWorksOf,cleanDeputations,ONE_DAY_OTP_HEAD} from '../../shared/hr-deputations.mjs';
import {recordNumber} from '../../shared/hr-employee-master.mjs';

export const EMPLOYEE_SITE_MOVE_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_employee_site_move_otps(
  id UUID PRIMARY KEY,employee_id BIGINT NOT NULL,employee_ref TEXT NOT NULL,employee_name TEXT NOT NULL DEFAULT '',
  from_site TEXT NOT NULL,to_site TEXT NOT NULL,from_date TEXT NOT NULL,card JSONB NOT NULL DEFAULT '{}',
  requested_by TEXT NOT NULL,requested_name TEXT NOT NULL DEFAULT '',requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_to TEXT[] NOT NULL,channels TEXT[] NOT NULL DEFAULT '{}',otp_hash TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'sent' CHECK(status IN ('sent','used','expired','cancelled')),used_at TIMESTAMPTZ);
 CREATE INDEX IF NOT EXISTS mis_employee_site_move_live_otp ON mis_employee_site_move_otps(employee_id) WHERE status='sent';
 CREATE TABLE IF NOT EXISTS mis_employee_site_moves(
  id BIGSERIAL PRIMARY KEY,employee_id BIGINT NOT NULL,employee_ref TEXT NOT NULL,employee_name TEXT NOT NULL DEFAULT '',designation TEXT NOT NULL DEFAULT '',
  from_site TEXT NOT NULL,to_site TEXT NOT NULL,from_date TEXT NOT NULL,requested_by TEXT NOT NULL,requested_name TEXT NOT NULL DEFAULT '',
  approved_by TEXT[] NOT NULL,approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),card JSONB NOT NULL DEFAULT '{}',otp_id UUID);
 CREATE INDEX IF NOT EXISTS mis_employee_site_moves_recent ON mis_employee_site_moves(approved_at DESC);
 CREATE TABLE IF NOT EXISTS mis_hr_site_move_outbox(
 move_id BIGINT PRIMARY KEY,payload JSONB NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),tries INTEGER NOT NULL DEFAULT 0,
 last_try_at TIMESTAMPTZ,sent_at TIMESTAMPTZ,outcome TEXT NOT NULL DEFAULT '',detail TEXT NOT NULL DEFAULT '');
 ALTER TABLE mis_employee_site_move_otps ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'move';
 CREATE TABLE IF NOT EXISTS mis_employee_day_works(
  id BIGSERIAL PRIMARY KEY,employee_id BIGINT NOT NULL,employee_number TEXT NOT NULL,employee_ref TEXT NOT NULL,employee_name TEXT NOT NULL DEFAULT '',designation TEXT NOT NULL DEFAULT '',
  home_site TEXT NOT NULL,work_site TEXT NOT NULL,work_date TEXT NOT NULL,requested_by TEXT NOT NULL,requested_name TEXT NOT NULL DEFAULT '',
  approved_by TEXT[] NOT NULL,approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),card JSONB NOT NULL DEFAULT '{}',otp_id UUID,
  UNIQUE(employee_id,work_site,work_date));
 CREATE INDEX IF NOT EXISTS mis_employee_day_works_date ON mis_employee_day_works(work_date);`;

const text=value=>String(value??'').trim();
const uuid=value=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value||'');
const formatDate=value=>{const m=String(value||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);return m?`${m[3]}-${m[2]}-${m[1]}`:String(value||'')};
const siteName=site=>displaySiteName(site)||text(site);
// What the card says about itself, kept with the OTP and the register line. Nothing here is trusted for a check.
const cardOf=input=>Object.fromEntries(['batchId','cardId','door','cardNo','book'].map(key=>[key,text(input?.[key]).slice(0,80)]).filter(([,value])=>value));

export function siteMoveMessage({employeeId,name,designation,from,to,fromDate,requestedBy,door,otp}){
 return [
  'Caliber Pulse: site change of a driver / operator',
  `${employeeId} ${name}${designation?' ('+designation+')':''} is on a card at ${siteName(to)} but belongs to ${siteName(from)}.`,
  `Move: ${siteName(from)} -> ${siteName(to)}, from ${formatDate(fromDate)} (the card's date)${door?', vehicle / machine '+door:''}.`,
  `Requested by ${requestedBy}.`,
  `OTP ${otp}, valid ${OTP_TTL_MINUTES} minutes. Share it only if this person has moved to ${siteName(to)}.`,
  'On the OTP the site changes for salary and every record, and it does not change back by itself.',
 ].join('\n');
}

export function dayWorkMessage({employeeId,name,designation,from,to,date,requestedBy,door,otp}){
 return [
  'Caliber Pulse: working at another site for one date',
  `${employeeId} ${name}${designation?' ('+designation+')':''} of ${siteName(from)} is on a card at ${siteName(to)}.`,
  `Working at ${siteName(to)} on ${formatDate(date)} only (the card's date)${door?', vehicle / machine '+door:''}.`,
  `Requested by ${requestedBy}.`,
  `OTP ${otp}, valid ${OTP_TTL_MINUTES} minutes. Share it only if this person was sent to ${siteName(to)} on that date.`,
  `This OTP went to the Project Manager of ${siteName(from)} and to ${ONE_DAY_OTP_HEAD.name} (${ONE_DAY_OTP_HEAD.title}). Either of them can give it.`,
  `The site does not change: this person stays with ${siteName(from)}, and the duty of that date is counted at ${siteName(from)}. Another date needs another OTP.`,
 ].join('\n');
}

const UPDATE_EMPLOYEE_SQL="UPDATE master_records SET record_data=record_data||$2::jsonb||jsonb_build_object('employeeMasterRevision',COALESCE((record_data->>'employeeMasterRevision')::bigint,0)+1,'updatedAt',$3::text) WHERE id=$1 AND master_name='Employee master' RETURNING id,record_data";
const INSERT_MOVE_SQL='INSERT INTO mis_employee_site_moves(employee_id,employee_ref,employee_name,designation,from_site,to_site,from_date,requested_by,requested_name,approved_by,approved_at,card,otp_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13) RETURNING id';
const INSERT_OTP_SQL='INSERT INTO mis_employee_site_move_otps(id,employee_id,employee_ref,employee_name,from_site,to_site,from_date,card,requested_by,requested_name,sent_to,channels,otp_hash,expires_at,mode) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14,$15) RETURNING *';
const LIVE_OTP_SQL="SELECT * FROM mis_employee_site_move_otps WHERE employee_id=$1 AND to_site=$2 AND from_date=$3 AND status='sent' ORDER BY requested_at DESC LIMIT 1";
const INSERT_DAY_WORK_SQL='INSERT INTO mis_employee_day_works(employee_id,employee_number,employee_ref,employee_name,designation,home_site,work_site,work_date,requested_by,requested_name,approved_by,approved_at,card,otp_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14) ON CONFLICT(employee_id,work_site,work_date) DO NOTHING RETURNING id';
const DAY_WORKS_SQL='SELECT id,employee_number,employee_ref,employee_name,designation,home_site,work_site,work_date,requested_by,requested_name,approved_by,approved_at,card FROM mis_employee_day_works ORDER BY work_date DESC,id DESC LIMIT 5000';
const REGISTER_SQL='SELECT id,employee_ref,employee_name,designation,from_site,to_site,from_date,requested_by,requested_name,approved_by,approved_at,card FROM mis_employee_site_moves ORDER BY approved_at DESC,id DESC LIMIT 5000';

// Moves the worker inside the caller's transaction. Returns the updated employee row and the move, or the row
// alone when the worker already belongs to that site on that date (nothing is written then).
export async function applyEmployeeSiteMove(client,{employeeId,to,fromDate,requestedBy,requestedName='',approvedBy=[],card={},otpId=null,at=new Date().toISOString()}){
 const row=(await client.query("SELECT id,record_data FROM master_records WHERE id=$1 AND master_name='Employee master' FOR UPDATE",[employeeId])).rows[0];
 if(!row)otpFail('This employee is no longer in Employee Master.',404);
 const plan=planSiteMove(row.record_data,{to,fromDate,at,by:requestedBy,approvedBy,card});
 if(!plan)return {row,move:null};
 const identity=employeeIdentity(row.record_data);
 const updated=(await client.query(UPDATE_EMPLOYEE_SQL,[row.id,JSON.stringify(plan.patch),at])).rows[0];
 const registerId=(await client.query(INSERT_MOVE_SQL,[row.id,identity.employeeId,text(row.record_data.name||row.record_data.employee),employeeDesignation(row.record_data),plan.move.from,plan.move.to,fromDate,text(requestedBy),text(requestedName),approvedBy,at,JSON.stringify(card||{}),otpId])).rows[0].id;
 // Two-way (owner, 23 Nov 2026): a move made in Pulse-II that changes the site held today is told to HR Pulse
 // (server/services/hr-site-move-outbox.mjs). A move that came from HR Pulse, or one that only fills in history, is not.
 if(plan.latest&&!/^hr-/i.test(text(requestedBy)))await client.query(QUEUE_SITE_MOVE_SQL,[registerId,JSON.stringify(siteMovePayload({moveId:registerId,employeeId:identity.employeeId,name:row.record_data.name||row.record_data.employee,
  from:plan.move.from,to:plan.move.to,fromDate,requestedBy,requestedName,approvedBy,card}))]);
 return {row:updated,move:{...plan.move,id:String(registerId),latest:plan.latest}};
}

// Is the one-date entry whole: his own site and the card's site are two different single sites the roster knows?
const wholeDayWork=(record,home,to,date)=>{const known=hrSiteName(siteName(home))||hrSiteName(home);return Boolean(known)&&cleanDeputations([dayWorkEntry({number:recordNumber(record),homeSite:known,workSite:to,date})]).length===1;};

// Working here on this date only, inside the caller's transaction. The site is not touched. Returns the employee row
// and the entry, or the row alone when the person already stands at that site on that date (nothing is written then).
export async function applyOneDayWork(client,{employeeId,to,date,requestedBy,requestedName='',approvedBy=[],card={},otpId=null,at=new Date().toISOString()}){
 const row=(await client.query("SELECT id,record_data FROM master_records WHERE id=$1 AND master_name='Employee master' FOR UPDATE",[employeeId])).rows[0];
 if(!row)otpFail('This employee is no longer in Employee Master.',404);
 if(!isBookDate(date))otpFail('The card date is needed to work at another site for one date.');
 const target=hrSiteName(to);
 if(!target)otpFail('Choose the site of the card.');
 const record=row.record_data;
 if(employeeAtLocation(record,target,date))return {row,work:null};
 const home=employeeSiteOn(record,date);
 if(!home)otpFail('This person has no site in Employee Master yet. Give the site on Employee Master first.',409);
 if(!wholeDayWork(record,home,target,date))otpFail('The own site of this person in Employee Master is not one single site. Ask HR to correct the site first.',409);
 const identity=employeeIdentity(record),name=text(record.name||record.employee);
 const entry={...dayWorkEntry({number:recordNumber(record),employeeCode:identity.employeeId,name,homeSite:siteName(home),workSite:target,date}),at,by:text(requestedBy),approvedBy:[...approvedBy]};
 if(!entry.number)otpFail('This employee has no number Pulse-II can read. Check Employee Master.',409);
 const dayWorks=[...(Array.isArray(record.dayWorks)?record.dayWorks:[]),entry];
 const updated=(await client.query(UPDATE_EMPLOYEE_SQL,[row.id,JSON.stringify({dayWorks}),at])).rows[0];
 await client.query(INSERT_DAY_WORK_SQL,[row.id,entry.number,identity.employeeId,name,employeeDesignation(record),entry.homeSite,target,date,text(requestedBy),text(requestedName),approvedBy,at,JSON.stringify(card||{}),otpId]);
 return {row:updated,work:{from:entry.homeSite,to:target,date}};
}

// The one-date entries in the shape of HR Pulse's list, for the Final Attendance Roster. Before the table exists: none.
export async function readOneDayWorks(pool){
 try{
  const {rows}=await pool.query('SELECT employee_number,employee_ref,employee_name,home_site,work_site,work_date FROM mis_employee_day_works');
  return cleanDeputations(rows.map(r=>dayWorkEntry({number:r.employee_number,employeeCode:r.employee_ref,name:r.employee_name,homeSite:r.home_site,workSite:r.work_site,date:r.work_date})));
 }catch(error){if(error?.code==='42P01')return [];throw error;}
}

// afterMove: called once a move is saved, to send it to HR Pulse without waiting for the next minute.
export function registerEmployeeSiteMoves(app,{pool,requireSession,requireAdministrator,getSiteScope=async session=>logBookSiteScope(session),pmLogins,deliver,afterMove=null,headLogins=async()=>[]}){
 let schema=null;
 const ensureSchema=()=>schema??=pool.query(EMPLOYEE_SITE_MOVE_SCHEMA).catch(error=>{schema=null;throw error;});
 const transaction=async fn=>{const client=await pool.connect();try{await client.query('BEGIN');const result=await fn(client);await client.query('COMMIT');return result}catch(e){await client.query('ROLLBACK').catch(()=>{});throw e}finally{client.release()}};
 const wrap=fn=>async(req,res,next)=>{try{await ensureSchema();res.set('Cache-Control','no-store');await fn(req,res)}catch(e){if(e.status)return res.status(e.status).json({error:e.message});next(e)}};
 const login=req=>text(req.session?.login||req.session?.name).toLowerCase();
 const publicOtp=row=>({id:row.id,expiresAt:row.expires_at,sentTo:row.sent_to,channels:row.channels,attempts:row.attempts,status:row.status});
 const protect=[requireSession,requireAdministrator];

 // Ask for the OTP. Nothing about the worker changes here.
 // mode 'move' (…/employee-site-move): the permanent transfer. mode 'day' (…/employee-day-work): this date only. The
 // two have their own addresses, so a server instance of the release before, still answering during a release, can
 // never take a one-date request or OTP for a transfer: it does not know the address and answers 404.
 const askFor=mode=>wrap(async(req,res)=>{
  if(typeof pmLogins!=='function'||typeof deliver!=='function')otpFail('OTP delivery is not set up on this server.',503);
  const scope=await getSiteScope(req.session),location=text(req.body?.location),bookDate=text(req.body?.bookDate);
  if(!hrSiteName(location))otpFail('Choose the site of the card.');
  requireLogBookSite(scope,location);
  if(!isBookDate(bookDate))otpFail('The card date is needed to move a worker to another site.');
  const reference=text(req.body?.caliberId).toUpperCase();
  if(!/^[A-Z0-9-]{1,40}$/.test(reference))otpFail('Enter a valid Employee ID or Caliber ID.');
  const listed=(await pool.query(EMPLOYEE_FIND_SQL,[employeeReferenceVariants(reference)])).rows.filter(row=>employeeOnHrList(row.record_data));
  if(!listed.length)otpFail("No employee on HR's list has this number. Check the card.",404);
  if(listed.length>1)otpFail('More than one employee has this number. Check Employee Master.',409);
  const row=listed[0],record=row.record_data,identity=employeeIdentity(record),name=text(record.name||record.employee),to=siteName(location);
  if(employeeLeft(record))otpFail('Employee Master says this person has left. Check the number on the card.',409);
  if(employeeAtLocation(record,location,bookDate))otpFail(`${name} already belongs to ${to} on this date. Press Fetch again.`,409);
  const from=employeeSiteOn(record,bookDate);
  if(!from)otpFail('This person has no site in Employee Master yet. Give the site on Employee Master first.',409);
  // The duty of the date is counted at his own site, so that site must be one site the roster knows.
  if(mode==='day'&&!wholeDayWork(record,from,to,bookDate))otpFail(`${name}'s own site in Employee Master (${siteName(from)}) is not one single site, so a date at another site cannot be counted there. Ask HR to correct the site first.`,409);
  const live=(await pool.query(LIVE_OTP_SQL,[row.id,to,bookDate])).rows[0];
  if(live&&resendTooSoon(live.requested_at))otpFail('An OTP was sent less than a minute ago. Wait before asking again.',429);
  // The one-date OTP goes to the Project Manager of his own site AND the MIS head, and either gives it (owner, 9 Dec 2026);
  // with no Project Manager it still goes to the MIS head. The permanent transfer goes to the Project Manager alone.
  const pms=await pmLogins(pool,from),heads=mode==='day'?await Promise.resolve(headLogins(pool)).catch(()=>[]):[];
  const logins=[...new Set([...pms,...heads])];
  if(!logins.length)otpFail(`No Project Manager is assigned to ${siteName(from)}, so the OTP cannot be sent. Ask HR to correct the site in HR's master Excel.`,409);
  const id=randomUUID(),otp=generateOtp(),card=cardOf(req.body?.card),requestedName=text(req.session?.name||req.session?.login);
  const said={employeeId:identity.employeeId,name,designation:employeeDesignation(record),from,to,requestedBy:requestedName||login(req),door:card.door,otp};
  const message=mode==='day'?dayWorkMessage({...said,date:bookDate}):siteMoveMessage({...said,fromDate:bookDate});
  const delivery=await deliver({logins,message,otp,eventKey:`employee-move-otp:${id}`});
  const noOne=mode==='day'?`Neither the Project Manager of ${siteName(from)} nor ${ONE_DAY_OTP_HEAD.name} has a Telegram or mobile registered, so the OTP could not be sent.`:`The Project Manager of ${siteName(from)} has no Telegram or mobile registered.`;
  if(!delivery.sentTo.length)otpFail(`${noOne} ${(delivery.failures||[]).join(' ')}`.trim(),409);
  if(live)await pool.query("UPDATE mis_employee_site_move_otps SET status='cancelled' WHERE id=$1 AND status='sent'",[live.id]);
  const saved=(await pool.query(INSERT_OTP_SQL,[id,row.id,identity.employeeId,name,siteName(from),to,bookDate,JSON.stringify(card),login(req),requestedName,delivery.sentTo,delivery.channels,hashOtp(id,otp),otpExpiresAt(),mode])).rows[0];
  req.audit={eventType:'Master data',module:'Employee master',action:mode==='day'?'Ask for one-date work OTP':'Ask for site move OTP',targetType:'Employee',targetReference:identity.employeeId,details:{from:siteName(from),to,fromDate:bookDate,sentTo:delivery.sentTo,channels:delivery.channels,card,mode}};
  res.status(201).json({otp:publicOtp(saved),move:{employeeId:identity.employeeId,name,designation:employeeDesignation(record),from:siteName(from),to,fromDate:bookDate},mode});
 });
 app.post('/api/log-books/employee-site-move',...protect,askFor('move'));
 app.post('/api/log-books/employee-day-work',...protect,askFor('day'));

 // Enter the OTP. A wrong code is counted and kept (the count is saved before the answer goes out).
 const verifyFor=mode=>wrap(async(req,res)=>{
  if(!uuid(req.params.otpId))otpFail('Invalid OTP reference.');
  const scope=await getSiteScope(req.session);
  const result=await transaction(async client=>{
   const row=(await client.query('SELECT * FROM mis_employee_site_move_otps WHERE id=$1 FOR UPDATE',[req.params.otpId])).rows[0];
   if(row)requireLogBookSite(scope,row.to_site);
   // An OTP asked for one choice is never used for the other.
   if(row&&(row.mode||'move')!==mode)return {refused:'This OTP was sent for the other choice. Ask for the OTP again.'};
   const check=checkOtpAttempt(row,req.body?.otp);
   if(!check.ok){
    if(row&&check.status!=='missing'&&(check.status!==row.status||(check.attempts??row.attempts)!==row.attempts))await client.query('UPDATE mis_employee_site_move_otps SET status=$2,attempts=$3 WHERE id=$1',[row.id,check.status,check.attempts??row.attempts]);
    return {refused:check.message};
   }
   if(row.mode==='day'){
    const day=await applyOneDayWork(client,{employeeId:row.employee_id,to:row.to_site,date:row.from_date,requestedBy:row.requested_by,requestedName:row.requested_name,approvedBy:row.sent_to,card:row.card||{},otpId:row.id});
    await client.query("UPDATE mis_employee_site_move_otps SET status='used',used_at=NOW() WHERE id=$1",[row.id]);
    return {row,day};
   }
   const outcome=await applyEmployeeSiteMove(client,{employeeId:row.employee_id,to:row.to_site,fromDate:row.from_date,requestedBy:row.requested_by,requestedName:row.requested_name,approvedBy:row.sent_to,card:row.card||{},otpId:row.id});
   await client.query("UPDATE mis_employee_site_move_otps SET status='used',used_at=NOW() WHERE id=$1",[row.id]);
   return {row,outcome};
  });
  if(result.refused)otpFail(result.refused,400);
  if(result.day){
   const {row,day}=result;
   req.audit={eventType:'Master data',module:'Employee master',action:'Work at another site for one date by OTP',targetType:'Employee',targetReference:row.employee_ref,
    details:{from:row.from_site,to:row.to_site,date:row.from_date,approvedBy:row.sent_to,requestedBy:row.requested_by,card:row.card||{},alreadyThere:!day.work,siteChanged:false}};
   return res.json({...fetchedEmployee(day.row),moved:null,dayWork:{from:row.from_site,to:row.to_site,date:row.from_date},dayWorks:dayWorksOf(day.row.record_data)});
  }
  const {row,outcome}=result;
  if(outcome.move&&afterMove)void Promise.resolve().then(()=>afterMove()).catch(()=>{});
  req.audit={eventType:'Master data',module:'Employee master',action:'Move employee to another site by OTP',targetType:'Employee',targetReference:row.employee_ref,
   changedFields:outcome.move?[{field:'Site',before:outcome.move.from,after:outcome.move.to}]:[],details:{from:row.from_site,to:row.to_site,fromDate:row.from_date,approvedBy:row.sent_to,requestedBy:row.requested_by,card:row.card||{},alreadyThere:!outcome.move}};
  res.json({...fetchedEmployee(outcome.row),moved:outcome.move?{from:outcome.move.from,to:outcome.move.to,fromDate:outcome.move.fromDate,latest:outcome.move.latest}:null});
 });
 app.post('/api/log-books/employee-site-move/:otpId/verify',...protect,verifyFor('move'));
 app.post('/api/log-books/employee-day-work/:otpId/verify',...protect,verifyFor('day'));

 // The register of moves for HR.
 app.get('/api/employee-master/site-moves',...protect,wrap(async(req,res)=>{
  const {rows}=await pool.query(REGISTER_SQL);
  const days=(await pool.query(DAY_WORKS_SQL)).rows;
  res.json({dayWorks:days.map(row=>({id:String(row.id),employeeId:row.employee_ref,name:row.employee_name,designation:row.designation,from:row.home_site,to:row.work_site,date:row.work_date,requestedBy:row.requested_name||row.requested_by,approvedBy:row.approved_by||[],approvedAt:row.approved_at,card:row.card||{}})),moves:rows.map(row=>({id:String(row.id),employeeId:row.employee_ref,name:row.employee_name,designation:row.designation,from:row.from_site,to:row.to_site,fromDate:row.from_date,requestedBy:row.requested_name||row.requested_by,approvedBy:row.approved_by||[],approvedAt:row.approved_at,card:row.card||{}}))});
 }));
}

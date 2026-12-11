// Meter fault approval routes (owner, 1 Dec 2026, R2; rules in shared/meter-fault.mjs).
//   GET  /api/log-books/meter-fault/approvers?site=   the eligible approvers for the card's site
//   POST /api/log-books/meter-fault                   ask one chosen approver: an OTP goes to them on Telegram
//   POST /api/log-books/meter-fault/:id/verify        the OTP they read out; the approval can then save its card
// One OTP from one eligible approver: the people named for both regions, the people named for the site's region
// (NCL: Jayant, Dudhichua; WCL: the other sites) or the PM of that site. The OTP is single use, hashed, ten minutes,
// five tries (shared/otp-approval.mjs). The approval is tied to the site, vehicle, book date, shift, named meter(s)
// and the four meter readings (a fingerprint): any change needs a new approval. It is used only by the save
// (attachMeterFaultApproval), never as a way round another check, and never to repair an old card.
import {createHash,randomUUID} from 'node:crypto';
import {generateOtp,hashOtp,otpExpiresAt,checkOtpAttempt,resendTooSoon,OTP_TTL_MINUTES} from '../../shared/otp-approval.mjs';
import {FAULT_METERS,FAULT_METERS_BY_BOOK,LMV_METER_FAULT_APPROVAL_DAYS,METER_FAULT_APPROVAL_HOURS,namedApprovers,siteRegionCode} from '../../shared/meter-fault.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {displaySiteName} from '../../shared/region-scope.mjs';
import {requireLogBookSite} from '../../shared/log-book-access.mjs';
import {newRulesApply,NEW_RULES_FROM_LABEL} from '../../shared/duty-date-rules.mjs';

export const METER_FAULT_SCHEMA=`CREATE TABLE IF NOT EXISTS mis_meter_fault_approvals(id UUID PRIMARY KEY,site TEXT NOT NULL,asset_id TEXT NOT NULL,
 door TEXT NOT NULL DEFAULT '',book_date DATE NOT NULL,card_shift TEXT NOT NULL DEFAULT '',meters JSONB NOT NULL,reason TEXT NOT NULL,fingerprint TEXT NOT NULL,
 readings JSONB NOT NULL DEFAULT '{}'::jsonb,requested_by TEXT NOT NULL,requested_name TEXT,approver_login TEXT NOT NULL,approver_name TEXT,approver_group TEXT,
 sent_to TEXT[] NOT NULL DEFAULT '{}',channels TEXT[] NOT NULL DEFAULT '{}',otp_hash TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,
 status TEXT NOT NULL DEFAULT 'sent',requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),verified_at TIMESTAMPTZ,verified_by TEXT);
 ALTER TABLE mis_meter_fault_approvals ADD COLUMN IF NOT EXISTS book_kind TEXT NOT NULL DEFAULT 'vehicle';
 CREATE INDEX IF NOT EXISTS mis_meter_fault_approvals_card ON mis_meter_fault_approvals(asset_id,book_date,requested_at DESC);`;

const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const clean=(value,max=500)=>String(value??'').trim().slice(0,max);
const lower=value=>clean(value).toLowerCase();
const ddmmyy=date=>/^\d{4}-\d{2}-\d{2}$/.test(String(date))?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):String(date||'');
const shiftLabel=shift=>({I:'Shift A',II:'Shift B',III:'Shift C',Day:'Day',Night:'Night'})[shift]||shift||'shift not recorded';
const READINGS=['openingHmr','closingHmr','openingKmr','closingKmr'];
const DLB_READINGS=['compressorOpening','compressorClosing','machineOpening','machineClosing'];
const reading=value=>value===null||value===undefined||String(value).trim()===''?'':String(Number(value));

// The fingerprint an approval is tied to: site, vehicle, date, shift, named meters and the four readings.
export function meterFaultFingerprint(card={},meters=[]){
 const readings=meters.some(meter=>meter==='CompressorHmr'||meter==='MachineHmr')?DLB_READINGS:READINGS;
 return createHash('sha256').update(JSON.stringify([canonicalSiteName(card.location||card.site),String(card.assetId??''),String(card.bookDate||''),String(card.cardShift||card.shiftPeriod||''),
  [...new Set(meters)].sort(),readings.map(key=>reading(card[key]))])).digest('hex');
}
const faultMeters=(value,bookKind)=>{const list=[...new Set((Array.isArray(value)?value:[]).map(String))],allowed=FAULT_METERS_BY_BOOK[bookKind]||[];return list.length&&list.every(meter=>allowed.includes(meter))?list.sort():null;};

// Every eligible approver for the site: [{name, login, group}], and the named people not mapped to one login.
export async function meterFaultApprovers(client,site,{pmLogins}={}){
 const users=(await client.query("SELECT record_data FROM master_records WHERE master_name='Users & employees'")).rows.map(row=>row.record_data||{});
 const {approvers,unmapped}=namedApprovers(users,site);
 const pms=typeof pmLogins==='function'?await pmLogins(client,site):[];
 const nameOf=login=>{const user=users.find(row=>lower(row.login)===login);return clean(user?.employee||user?.name||login,80);};
 for(const login of pms.map(lower))if(login&&!approvers.some(row=>row.login===login))approvers.push({name:nameOf(login),login,group:'PM of '+displaySiteName(site)});
 return {approvers,unmapped};
}

// Which readings differ from the ones the approver saw, so the user knows what to look at (11 Dec 2026).
const READING_LABELS={openingHmr:'Opening HMR',closingHmr:'Closing HMR',openingKmr:'Opening KMR',closingKmr:'Closing KMR',compressorOpening:'Opening compressor HMR',compressorClosing:'Closing compressor HMR',machineOpening:'Opening machine HMR',machineClosing:'Closing machine HMR'};
function changedReadings(row,input){
 const changed=Object.entries(row.readings||{}).filter(([key,value])=>READING_LABELS[key]&&reading(input?.[key])!==value)
  .map(([key,value])=>`${READING_LABELS[key]} was ${value||'blank'}, now ${reading(input?.[key])||'blank'}`);
 return changed.length?` ${changed.join('; ')}.`:'';
}

// The verified approval for a card being saved, as kept on the card (meterFaultApproval), or null. Throws when the
// card names an approval that is not verified, has lapsed, or no longer matches the card.
export async function attachMeterFaultApproval(client,input,{now=()=>Date.now()}={}){
 const id=clean(input?.meterFaultApprovalId,64);
 if(!id)return null;
 if(!/^[0-9a-f-]{36}$/i.test(id))fail('The meter fault approval reference is not valid. Ask for a new approval.');
 const row=(await client.query('SELECT * FROM mis_meter_fault_approvals WHERE id=$1',[id])).rows[0];
 if(!row||row.status!=='approved')fail('The meter fault approval on this card is not approved yet. Enter the OTP from the approver, or ask for a new approval.');
 const age=now()-new Date(row.verified_at).getTime(),lmv=row.book_kind==='lmv';
 if(lmv){
  if(clean(input?.bookKind,20)!=='lmv'||String(input?.assetId??'')!==String(row.asset_id))fail('This 30-day LMV meter approval belongs to another door number. Ask for a new approval.');
  if(age>LMV_METER_FAULT_APPROVAL_DAYS*86400000)fail('The LMV meter fault approval has completed its 30 days. Ask for a new approval.');
 }else{
  if(age>METER_FAULT_APPROVAL_HOURS*3600000)fail('The meter fault approval on this card has lapsed ('+METER_FAULT_APPROVAL_HOURS+' hours). Ask for a new approval.');
  if(meterFaultFingerprint(input,row.meters)!==row.fingerprint)fail('The meter fault approval no longer matches this card: its vehicle, date, shift or meter readings changed after approval.'+changedReadings(row,input)+' Press Remove beside the approval. Ask for a new approval only if a meter really does not work.');
 }
 return {id:row.id,meters:row.meters,reason:row.reason,requestedBy:row.requested_by,approvedBy:row.verified_by||row.approver_login,approverName:row.approver_name||'',approverGroup:row.approver_group||'',verifiedAt:new Date(row.verified_at).toISOString(),...(lmv?{validUntil:new Date(new Date(row.verified_at).getTime()+LMV_METER_FAULT_APPROVAL_DAYS*86400000).toISOString(),reusableForLmvDoor:true}:{})};
}

export function meterFaultOtpMessage({site,door,bookDate,cardShift,meters,reason,requestedBy,otp,minutes,bookKind}){
 const use=bookKind==='lmv'?`Once approved, this exact LMV door may use the approved ${meters.map(meter=>FAULT_METERS[meter]).join(' and ')} fault for ${LMV_METER_FAULT_APPROVAL_DAYS} days without another OTP.`:`It lets this one card through the ${meters.map(meter=>FAULT_METERS[meter]).join(' and ')} continuity check only; every other check still applies.`;
 return `🔧 Meter fault approval\nSite: ${site} (${siteRegionCode(site)||'region not set'})\nVehicle: ${door||'(selected)'}\nCard: ${ddmmyy(bookDate)}, ${shiftLabel(cardShift)}\nMeter not working: ${meters.map(meter=>FAULT_METERS[meter]).join(' and ')}\nReason: ${reason}\nAsked by: ${requestedBy}\n\nOTP: ${otp}\nValid for ${minutes} minutes. Share it only if the meter is really not working. ${use}`;
}

export function registerMeterFault(app,{pool,protect,pmLogins,deliver,now=()=>Date.now()}){
 let ready=null;
 const ensure=()=>ready??=pool.query(METER_FAULT_SCHEMA).catch(error=>{ready=null;throw error;});
 const wrap=fn=>async(req,res,next)=>{try{await ensure();await fn(req,res);}catch(error){next(error);}};
 app.get('/api/log-books/meter-fault/approvers',...protect,wrap(async(req,res)=>{
  const site=clean(req.query.site,200);if(!site)fail('Choose the card site first.');
  requireLogBookSite(req.logBookScope,site);
  res.set('Cache-Control','no-store').json({site,region:siteRegionCode(site),...await meterFaultApprovers(pool,site,{pmLogins})});
 }));
 app.post('/api/log-books/meter-fault',...protect,wrap(async(req,res)=>{
  const body=req.body||{},site=clean(body.location||body.site,200),assetId=clean(body.assetId,40),bookDate=clean(body.bookDate,10),bookKind=clean(body.bookKind||'vehicle',20);
  const meters=faultMeters(body.meters,bookKind),reason=clean(body.reason,500),approver=lower(body.approver);
  if(!site||!assetId||!/^\d{4}-\d{2}-\d{2}$/.test(bookDate))fail('Choose the card site, vehicle and date first.');
  requireLogBookSite(req.logBookScope,site);
  if(!newRulesApply({bookDate}))fail('Meter fault approval is for cards dated '+NEW_RULES_FROM_LABEL+'. Earlier cards, 30 November Shift C included, follow the earlier rules.');
  if(!meters)fail('Choose the meter that is not working: HMR, KMR or both.');
  if(reason.length<5)fail('Write why the meter is not working (at least 5 characters).');
  const login=lower(req.session?.login||req.session?.name),name=clean(req.session?.name||login,80);
  // LMV only: reuse the original verified approval for this exact Equipment Master door and meter(s).
  // Its verified_at is never moved, so repeated cards cannot extend the 30-day window.
  if(bookKind==='lmv'){
   const cutoff=new Date(now()-LMV_METER_FAULT_APPROVAL_DAYS*86400000).toISOString();
   const reusable=(await pool.query(`SELECT * FROM mis_meter_fault_approvals WHERE book_kind='lmv' AND asset_id=$1 AND status='approved' AND verified_at >= $2::timestamptz AND meters @> $3::jsonb ORDER BY verified_at DESC LIMIT 1`,[assetId,cutoff,JSON.stringify(meters)])).rows[0];
   if(reusable){const approval=await attachMeterFaultApproval(pool,{...body,bookKind:'lmv',meterFaultApprovalId:reusable.id},{now});return res.json({approval,reused:true});}
  }
  const {approvers}=await meterFaultApprovers(pool,site,{pmLogins});
  const chosen=approvers.find(row=>row.login===approver);
  if(!chosen)fail('Choose an approver from the list for this site.',403);
  const last=(await pool.query('SELECT requested_at FROM mis_meter_fault_approvals WHERE asset_id=$1 AND book_date=$2::date AND requested_by=$3 ORDER BY requested_at DESC LIMIT 1',[assetId,bookDate,login])).rows[0];
  if(last&&resendTooSoon(last.requested_at,{now:now()}))fail('Wait a minute before asking again.',429);
  const readingKeys=bookKind==='dlb'?DLB_READINGS:READINGS;
  const card={location:site,assetId,bookDate,cardShift:clean(body.cardShift||body.shiftPeriod,10),...Object.fromEntries(readingKeys.map(key=>[key,body[key]]))};
  const id=randomUUID(),otp=generateOtp(),door=clean(body.door||body.doorText,40);
  const message=meterFaultOtpMessage({site,door,bookDate,cardShift:card.cardShift,meters,reason,requestedBy:name,otp,minutes:OTP_TTL_MINUTES,bookKind});
  const delivery=await deliver({logins:[chosen.login],message,otp,eventKey:'meter-fault-otp:'+id});
  if(!delivery?.sentTo?.length)fail(`The OTP could not reach ${chosen.name}: they have not connected Telegram or a mobile number. Choose another approver.`,409);
  await pool.query("UPDATE mis_meter_fault_approvals SET status='cancelled' WHERE asset_id=$1 AND book_date=$2::date AND requested_by=$3 AND status='sent'",[assetId,bookDate,login]);
  await pool.query(`INSERT INTO mis_meter_fault_approvals(id,site,asset_id,door,book_date,card_shift,meters,reason,fingerprint,readings,requested_by,requested_name,approver_login,approver_name,approver_group,sent_to,channels,otp_hash,expires_at,requested_at,book_kind)
   VALUES($1,$2,$3,$4,$5::date,$6,$7::jsonb,$8,$9,$10::jsonb,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
   [id,site,assetId,door,bookDate,card.cardShift,JSON.stringify(meters),reason,meterFaultFingerprint(card,meters),JSON.stringify(Object.fromEntries(readingKeys.map(key=>[key,reading(card[key])]))),
    login,name,chosen.login,chosen.name,chosen.group,delivery.sentTo,delivery.channels||[],hashOtp(id,otp),otpExpiresAt(now()),new Date(now()).toISOString(),bookKind]);
  res.json({id,approver:{name:chosen.name,group:chosen.group},expiresInMinutes:OTP_TTL_MINUTES});
 }));
 app.post('/api/log-books/meter-fault/:id/verify',...protect,wrap(async(req,res)=>{
  const id=clean(req.params.id,64);if(!/^[0-9a-f-]{36}$/i.test(id))fail('This approval request is no longer available. Ask for a new OTP.',404);
  const client=await pool.connect();
  try{
   await client.query('BEGIN');
   const row=(await client.query('SELECT * FROM mis_meter_fault_approvals WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(row)requireLogBookSite(req.logBookScope,row.site);
   const check=checkOtpAttempt(row,req.body?.otp,{now:now()});
   if(!check.ok){
    if(row&&check.status!=='missing')await client.query('UPDATE mis_meter_fault_approvals SET status=$2,attempts=$3 WHERE id=$1',[id,check.status,check.attempts??row.attempts]);
    await client.query('COMMIT');fail(check.message);
   }
   const at=new Date(now()).toISOString();
   await client.query("UPDATE mis_meter_fault_approvals SET status='approved',verified_at=$2,verified_by=$3,attempts=$4 WHERE id=$1",[id,at,row.approver_login,check.attempts]);
   await client.query('COMMIT');
   res.json({approval:{id,meters:row.meters,approverName:row.approver_name,approverGroup:row.approver_group,verifiedAt:at,...(row.book_kind==='lmv'?{validUntil:new Date(new Date(at).getTime()+LMV_METER_FAULT_APPROVAL_DAYS*86400000).toISOString(),reusableForLmvDoor:true}:{})}});
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}
 }));
 return {ensure};
}

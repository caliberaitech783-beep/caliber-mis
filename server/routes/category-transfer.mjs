// Category transfer (owner, 7 Dec 2026): Masters › Machine Roster. A machine in the wrong book is moved to VLB, ELB,
// LMV or DLB after an OTP. The OTP goes to the OTP number of the machine's site (owner's list, 8 Dec 2026,
// server/rules/category-transfer-otp-routing.mjs): on Telegram to the MIS login registered with that number, else on
// WhatsApp to the number. A site not on the list keeps one approver, by Telegram only. The transfer is kept in the MIS:
// misCategory on the machine's Equipment master record (read by shared/equipment-kind.mjs) and one line per machine in
// mis_category_transfers. Pulse's Equipment category is not changed and nothing is sent to Pulse, HR Pulse or ERP.
// The screens and messages never name who gets the OTP (owner, 7 Dec 2026: just say the OTP was sent).
import {randomUUID} from 'node:crypto';
import {generateOtp,hashOtp,otpExpiresAt,checkOtpAttempt,resendTooSoon,OTP_TTL_MINUTES} from '../../shared/otp-approval.mjs';
import {transferCategory,transferRequestIssue} from '../../shared/category-transfer.mjs';
import {activeAsset,assetCoverageKind,assetSite,assetDoor,assetName} from '../../shared/batch-fleet-coverage.mjs';
import {siteAllowed} from '../../shared/log-book-access.mjs';
import {displaySiteName} from '../../shared/region-scope.mjs';
import {categoryTransferRecipient} from '../rules/category-transfer-otp-routing.mjs';
import {automationOnForEventKey} from '../services/automation-switches.mjs';

export const categoryTransferApprover=(env=process.env)=>String(env.CATEGORY_TRANSFER_APPROVER||'nitish').trim().toLowerCase();

const SCHEMA=`
CREATE TABLE IF NOT EXISTS mis_category_transfer_requests(
 id UUID PRIMARY KEY,items JSONB NOT NULL,to_category TEXT NOT NULL,reason TEXT NOT NULL,remark TEXT NOT NULL DEFAULT '',
 requested_by TEXT NOT NULL,sent_to TEXT NOT NULL,otp_hash TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'sent',
 attempts INTEGER NOT NULL DEFAULT 0,requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),expires_at TIMESTAMPTZ NOT NULL);
CREATE TABLE IF NOT EXISTS mis_category_transfers(
 id BIGSERIAL PRIMARY KEY,request_id UUID NOT NULL,asset_id BIGINT NOT NULL,site TEXT NOT NULL,door TEXT NOT NULL,
 name TEXT NOT NULL DEFAULT '',from_category TEXT NOT NULL,to_category TEXT NOT NULL,reason TEXT NOT NULL,
 remark TEXT NOT NULL DEFAULT '',requested_by TEXT NOT NULL,approved_by TEXT NOT NULL,
 transferred_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
-- Several things rewrite an Equipment master record (Pulse copy, ERP refresh, imports). None of them knows the MIS
-- category, so a rewrite that leaves it out keeps it.
CREATE OR REPLACE FUNCTION mis_keep_category_transfer() RETURNS trigger LANGUAGE plpgsql AS $keep$
BEGIN
 IF OLD.master_name='Equipment master' AND OLD.record_data->>'misCategory' IS NOT NULL AND NEW.record_data->>'misCategory' IS NULL THEN
  NEW.record_data := NEW.record_data || jsonb_build_object('misCategory',OLD.record_data->>'misCategory');
 END IF;
 RETURN NEW;
END $keep$;
DO $once$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='mis_keep_category_transfer' AND tgrelid='master_records'::regclass) THEN
  CREATE TRIGGER mis_keep_category_transfer BEFORE UPDATE ON master_records FOR EACH ROW EXECUTE FUNCTION mis_keep_category_transfer();
 END IF;
END $once$;`;

const text=value=>String(value??'').trim();
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const code=key=>transferCategory(key)?.code||key;

export function transferOtpMessage({otp,items,to,reason,remark,requestedBy}){
 const target=transferCategory(to);
 return ['Caliber Pulse-II MIS: category transfer approval',
  `OTP: ${otp}`,
  `Valid ${OTP_TTL_MINUTES} minutes. Share it only if you approve.`,'',
  `Move to ${target.code} (${target.hours} Hrs):`,
  ...items.slice(0,30).map((item,i)=>`${i+1}. ${item.door}${item.name&&item.name!==item.door?' · '+item.name:''} · ${item.site} · from ${code(item.from)}`),
  ...(items.length>30?[`… and ${items.length-30} more`]:[]),'',
  `Reason: ${reason}${remark?' · '+remark:''}`,
  `Asked by: ${requestedBy}`].join('\n');
}

export function registerCategoryTransfer(app,{pool,requireSession,getSiteScope,telegram,whatsapp=null,audit=()=>{},approver=categoryTransferApprover}){
 let ready=null;const ensure=()=>ready??=pool.query(SCHEMA).catch(error=>{ready=null;throw error;});
 const handle=fn=>async(req,res)=>{
  try{res.set('Cache-Control','no-store');await ensure();await fn(req,res);}
  catch(error){if(!error.status)console.error('category transfer',error);res.status(error.status||500).json({error:error.status?error.message:'The category transfer could not be completed. Please retry.'});}
 };
 const actorOf=req=>text(req.session?.login||req.session?.name).toLowerCase();
 const inTransaction=async fn=>{
  const client=await pool.connect();
  try{await client.query('BEGIN');const result=await fn(client);await client.query('COMMIT');return result;}
  catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client.release();}
 };

 // The machines as they stand now, each checked for the login's sites and the target book.
 async function readMachines(client,assetIds,to,scope,{lock=false}={}){
  const {rows}=await client.query(`SELECT id,record_data FROM master_records WHERE master_name='Equipment master' AND id=ANY($1::bigint[]) ORDER BY id${lock?' FOR UPDATE':''}`,[assetIds]);
  if(rows.length!==assetIds.length)fail('A selected machine is no longer in the Equipment Master. Refresh the roster.',409);
  return rows.map(({id,record_data:asset})=>{
   const door=assetDoor(asset)||String(id),rawSite=assetSite(asset);
   if(!siteAllowed(scope,rawSite))fail(`${door} is not at a site of your login.`,403);
   if(!activeAsset(asset))fail(`${door} is not active in the Equipment Master.`,409);
   const from=assetCoverageKind(asset);
   if(from===to)fail(`${door} is already in ${code(to)}.`,409);
   return {assetId:String(id),door,name:assetName(asset),site:displaySiteName(rawSite)||rawSite,rawSite,from};
  });
 }

 // Sends the code and says where it went, or '' when nothing could be sent. A Telegram bot cannot write to a bare
 // number, so the number is looked up among the MIS logins.
 async function deliver(client,{mobile,message,otp,eventKey}){
  if(!mobile){
   const login=approver();
   return telegram&&await telegram.send(login,message,eventKey)?login:'';
  }
  const {rows}=await client.query(`SELECT DISTINCT lower(trim(record_data->>'login')) AS login FROM master_records
   WHERE master_name='Users & employees' AND coalesce(trim(record_data->>'login'),'')<>''
    AND EXISTS(SELECT 1 FROM unnest(ARRAY['whatsapp','mobile','phone','contact']) AS field
     WHERE right(regexp_replace(coalesce(record_data->>field,''),'[^0-9]','','g'),10)=$1) ORDER BY 1`,[mobile]);
  const sentTo=[];
  for(const {login} of rows){
   try{if(telegram&&await telegram.send(login,message,`${eventKey}:${login}`))sentTo.push(login);}catch(error){console.error('category transfer OTP on Telegram',error.message);}
  }
  if(sentTo.length)return sentTo.join(', ');
  if(!whatsapp||!await automationOnForEventKey(eventKey))return '';
  try{return await whatsapp.send(mobile,otp)?`WhatsApp, number ending ${mobile.slice(-4)}`:'';}
  catch(error){console.error('category transfer OTP on WhatsApp',error.message);return '';}
 }

 app.get('/api/caliber-recheck/category-transfers',requireSession,handle(async(req,res)=>{
  const scope=await getSiteScope(req.session);
  const {rows}=await pool.query('SELECT * FROM mis_category_transfers ORDER BY transferred_at DESC,id DESC LIMIT 2000');
  res.json({transfers:rows.filter(row=>siteAllowed(scope,row.site)).map(row=>({id:String(row.id),assetId:String(row.asset_id),site:displaySiteName(row.site)||row.site,door:row.door,name:row.name,
   from:row.from_category,to:row.to_category,reason:row.reason,remark:row.remark,requestedBy:row.requested_by,at:row.transferred_at}))});
 }));

 // Step 1: check the machines and send the OTP. Asking again cancels the earlier code (one a minute).
 app.post('/api/caliber-recheck/category-transfers/otp',requireSession,handle(async(req,res)=>{
  const body=req.body||{},actor=actorOf(req);
  const assetIds=[...new Set((Array.isArray(body.assetIds)?body.assetIds:[]).map(text))];
  const to=text(body.to),reason=text(body.reason),remark=text(body.remark).slice(0,300);
  const issue=transferRequestIssue({assetIds,to,reason,remark});
  if(issue)fail(issue);
  if(!assetIds.every(id=>/^\d{1,18}$/.test(id)))fail('Select machines from the roster.');
  const scope=await getSiteScope(req.session);
  const request=await inTransaction(async client=>{
   // One request at a time per login, so two clicks cannot send two live codes.
   await client.query('SELECT pg_advisory_xact_lock(783,hashtext($1))',['category-transfer:'+actor]);
   const items=await readMachines(client,assetIds,to,scope);
   const last=(await client.query("SELECT requested_at FROM mis_category_transfer_requests WHERE requested_by=$1 AND status='sent' ORDER BY requested_at DESC LIMIT 1",[actor])).rows[0];
   if(last&&resendTooSoon(last.requested_at))fail('An OTP was sent less than a minute ago. Wait before asking again.',429);
   const id=randomUUID(),otp=generateOtp(),expiresAt=otpExpiresAt();
   const mobile=categoryTransferRecipient(items.map(item=>item.rawSite));
   const target=await deliver(client,{mobile,otp,eventKey:`category-transfer-otp:${id}`,
    message:transferOtpMessage({otp,items,to,reason,remark,requestedBy:text(req.session?.name)||actor})});
   if(!target)fail(mobile?'The OTP could not be sent: the OTP number of this site has not connected Telegram to the MIS, and WhatsApp could not send it. Ask the MIS administrator.'
    :'The OTP could not be sent: the approver’s Telegram is not connected to the MIS. Ask the MIS administrator.',409);
   await client.query("UPDATE mis_category_transfer_requests SET status='cancelled' WHERE requested_by=$1 AND status='sent'",[actor]);
   await client.query('INSERT INTO mis_category_transfer_requests(id,items,to_category,reason,remark,requested_by,sent_to,otp_hash,expires_at) VALUES($1,$2::jsonb,$3,$4,$5,$6,$7,$8,$9)',
    [id,JSON.stringify(items),to,reason,remark,actor,target,hashOtp(id,otp),expiresAt]);
   return {id,expiresAt,items};
  });
  audit(req,{action:'Category transfer OTP sent',reference:request.items.map(item=>item.door).join(', ').slice(0,200),details:{to:code(to),reason,machines:request.items.length}});
  res.json({requestId:request.id,expiresAt:request.expiresAt,message:'OTP sent.'});
 }));

 // Step 2: the OTP. A right code moves every machine of the request, or none.
 app.post('/api/caliber-recheck/category-transfers/verify',requireSession,handle(async(req,res)=>{
  const requestId=text(req.body?.requestId),otp=text(req.body?.otp),actor=actorOf(req);
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId))fail('Ask for an OTP first.');
  const scope=await getSiteScope(req.session);
  const result=await inTransaction(async client=>{
   const row=(await client.query('SELECT * FROM mis_category_transfer_requests WHERE id=$1 AND requested_by=$2 FOR UPDATE',[requestId,actor])).rows[0];
   const check=checkOtpAttempt(row,otp);
   if(!check.ok){
    // A wrong try is counted even though the transfer is refused.
    if(row&&row.status==='sent')await client.query('UPDATE mis_category_transfer_requests SET status=$2,attempts=$3 WHERE id=$1',[requestId,check.status,check.attempts??row.attempts]);
    return {refused:check.message};
   }
   const asked=row.items,to=row.to_category;
   const items=await readMachines(client,asked.map(item=>item.assetId),to,scope,{lock:true});
   const was=new Map(asked.map(item=>[item.assetId,item.from]));
   const changed=items.find(item=>item.from!==was.get(item.assetId));
   if(changed)fail(`${changed.door} has changed category since the OTP was sent. Start the transfer again.`,409);
   await client.query("UPDATE master_records SET record_data=record_data||jsonb_build_object('misCategory',$2::text) WHERE master_name='Equipment master' AND id=ANY($1::bigint[])",[items.map(item=>item.assetId),to]);
   for(const item of items)await client.query('INSERT INTO mis_category_transfers(request_id,asset_id,site,door,name,from_category,to_category,reason,remark,requested_by,approved_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [requestId,item.assetId,item.rawSite,item.door,item.name,item.from,to,row.reason,row.remark,actor,row.sent_to]);
   await client.query("UPDATE mis_category_transfer_requests SET status='used' WHERE id=$1",[requestId]);
   return {items,to,reason:row.reason};
  });
  if(result.refused)fail(result.refused,409);
  audit(req,{action:'Category transfer',reference:result.items.map(item=>item.door).join(', ').slice(0,200),
   details:{to:code(result.to),from:[...new Set(result.items.map(item=>code(item.from)))].join(', '),reason:result.reason,machines:result.items.length}});
  res.json({transferred:result.items.length,to:result.to});
 }));
}

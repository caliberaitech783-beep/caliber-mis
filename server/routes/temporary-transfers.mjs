// Temporary Transfer master: the requests, their OTP and the list (owner, 18 Dec 2026).
// The rule itself is in server/services/temporary-transfers.mjs and shared/equipment-transfer-history.mjs.
//
// - An MIS User or MIS Manager asks, for a machine of the sites of their own login only (owner, 18 Dec 2026: the machine
//   list shows "only those vehicles and equipments of his own site"). An administrator with no site given has every site.
//   Both sites see the transfer once it is raised.
// - The asking is by the lending site. The Project Manager of the site that lends the machine approves by
//   OTP, as for an express transfer. Nothing changes until the OTP is entered.
// - The To date can be brought forward, or the transfer cancelled, without an OTP; a later To date needs the OTP again.
// - Dates on which a card of the machine is already saved are protected: the request names the cards instead of
//   leaving them at a site the machine is no longer entered at.
import {randomUUID} from 'node:crypto';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {displaySiteName,reportScopeIncludesSite} from '../../shared/region-scope.mjs';
import {generateOtp,hashOtp,otpExpiresAt,checkOtpAttempt,resendTooSoon,otpFail,OTP_TTL_MINUTES} from '../../shared/otp-approval.mjs';
import {attachTransferHistory,entryDateEligibility} from '../../shared/equipment-transfer-history.mjs';
import {equipmentDoorNumber} from '../../shared/equipment-door.mjs';
import {activeBookReader} from '../../shared/active-log-books.mjs';
import {readEntryTransfers} from '../services/log-book-transfer-history.mjs';
import {TEMPORARY_TRANSFER_SCHEMA,temporaryTransferIssue,temporaryTransferRule,temporaryTransfersOverlap,temporaryTransferDays} from '../services/temporary-transfers.mjs';

const text=value=>String(value??'').trim();
const uuid=value=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value||'');
const ddmmyyyy=value=>String(value||'').slice(0,10).split('-').reverse().join('-');
const COLUMNS="id,transfer_no,asset_id::text AS asset_id,door,source,destination,from_date::text AS from_date,to_date::text AS to_date,reason,status,requested_by,requested_at,approved_by,approved_at,cancelled_by,cancelled_at,cancel_reason,history";

export function temporaryTransferMessage({row,purpose,newToDate,requestedBy,otp}){
 const machine=row.door||'Machine '+row.asset_id;
 return [
  'Caliber Pulse: temporary transfer approval',
  purpose==='extend'
   ?`${machine}: temporary transfer ${row.transfer_no} to ${displaySiteName(row.destination)} is to be extended from ${ddmmyyyy(row.to_date)} to ${ddmmyyyy(newToDate)}.`
   :`${machine} is to go from ${displaySiteName(row.source)} to ${displaySiteName(row.destination)} from ${ddmmyyyy(row.from_date)} to ${ddmmyyyy(row.to_date)} (${row.transfer_no}).`,
  `Between these dates its cards are entered at ${displaySiteName(row.destination)}, and it is not asked for in the ${displaySiteName(row.source)} roster. It returns by itself after the last date.`,
  `Requested by ${requestedBy}`,
  `OTP ${otp}, valid ${OTP_TTL_MINUTES} minutes. Share it only if you agree.`,
 ].join('\n');
}

// The saved cards of the machine at one site on the given dates (both included); [] when from > to.
export async function savedCardsAt(client,assetId,site,from,to){
 if(!from||!to||from>to)return [];
 const {rows}=await activeBookReader(client).query("SELECT book_no,book_date::text AS book_date,site,data->>'location' AS location FROM mis_log_books WHERE asset_id=$1 AND deleted_at IS NULL AND book_date BETWEEN $2::date AND $3::date ORDER BY book_date,id LIMIT 200",[assetId,from,to]);
 return rows.filter(row=>canonicalSiteName(row.location||row.site)===canonicalSiteName(site)).map(row=>({bookNo:row.book_no,bookDate:row.book_date}));
}
const shift=(value,days)=>new Date(Date.parse(value+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
const cardList=cards=>cards.slice(0,6).map(card=>`${card.bookNo} (${ddmmyyyy(card.bookDate)})`).join(', ')+(cards.length>6?` and ${cards.length-6} more`:'');

export function registerTemporaryTransfers(app,{pool,requireSession,accessContext,pmLogins,deliver,siteOptions=async()=>[],siteScope=null,pulseMasterSync=null,auditEvent=()=>{}}){
 let schema;
 const ensureSchema=()=>schema||=pool.query(TEMPORARY_TRANSFER_SCHEMA).catch(error=>{schema=null;throw error;});
 const transaction=async fn=>{const client=await pool.connect();try{await client.query('BEGIN');const result=await fn(client);await client.query('COMMIT');return result}catch(e){await client.query('ROLLBACK').catch(()=>{});throw e}finally{client.release()}};
 const wrap=fn=>async(req,res,next)=>{try{await ensureSchema();res.set('Cache-Control','no-store');await fn(req,res)}catch(e){if(e.status)return res.status(e.status).json({error:e.message,...(e.extra||{})});next(e)}};
 const login=req=>text(req.session.login||req.session.name).toLowerCase();
 // The sites of the login itself: the scope its cards are entered under (siteScope), else the scope of its role.
 const ownSites=async(req,context)=>{
  const scope=siteScope?await siteScope(req.session):context.scope;
  return context.administrator&&!scope?.sites?.length?{sites:null}:scope;
 };
 const inScope=(context,row)=>context.administrator||[row.source,row.destination].some(site=>reportScopeIncludesSite(context.scope,site));
 const view=row=>({id:row.id,transferNo:row.transfer_no,assetId:row.asset_id,door:row.door,source:row.source,destination:row.destination,fromDate:row.from_date,toDate:row.to_date,
  days:temporaryTransferDays(row.from_date,row.to_date),reason:row.reason,status:row.status,requestedBy:row.requested_by,requestedAt:row.requested_at,approvedBy:row.approved_by,approvedAt:row.approved_at,
  cancelledBy:row.cancelled_by,cancelledAt:row.cancelled_at,cancelReason:row.cancel_reason,history:row.history||[]});
 const publicOtp=row=>row?{id:row.id,purpose:row.purpose,newToDate:row.new_to_date,expiresAt:row.expires_at,sentTo:row.sent_to,channels:row.channels,attempts:row.attempts,status:row.status}:null;
 const readRow=async(client,id,lock=false)=>{if(!uuid(id))otpFail('Invalid temporary transfer.');const row=(await client.query(`SELECT ${COLUMNS} FROM mis_temporary_transfers WHERE id=$1${lock?' FOR UPDATE':''}`,[id])).rows[0];if(!row)otpFail('Temporary transfer not found.',404);return row;};
 const submitter=async req=>{const context=await accessContext(req.session,pool);if(!context.canSubmit&&!context.administrator)otpFail('Only an MIS User, MIS Manager or administrator can raise or change a temporary transfer.',403);return context;};

 // Sends an OTP for the row to the Project Manager of the site that lends the machine.
 async function sendOtp(client,req,row,{purpose,newToDate=null}){
  const live=(await client.query("SELECT * FROM mis_temporary_transfer_otps WHERE transfer_id=$1 AND status='sent' FOR UPDATE",[row.id])).rows[0];
  if(live&&resendTooSoon(live.requested_at))otpFail('An OTP was sent less than a minute ago. Wait before requesting again.',429);
  if(live)await client.query("UPDATE mis_temporary_transfer_otps SET status='cancelled' WHERE id=$1",[live.id]);
  const logins=await pmLogins(client,row.source);
  if(!logins.length)otpFail(`No Project Manager is assigned to ${displaySiteName(row.source)}, so nobody can approve this temporary transfer.`,409);
  const id=randomUUID(),otp=generateOtp();
  const delivery=await deliver({logins,message:temporaryTransferMessage({row,purpose,newToDate,requestedBy:req.session.name||login(req),otp}),otp,eventKey:`temporary-transfer-otp:${id}`});
  if(!delivery.sentTo.length)otpFail(`${displaySiteName(row.source)} PM has no Telegram or mobile registered. ${(delivery.failures||[]).join(' ')}`.trim(),409);
  return (await client.query('INSERT INTO mis_temporary_transfer_otps(id,transfer_id,purpose,new_to_date,requested_by,sent_to,channels,otp_hash,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',
   [id,row.id,purpose,newToDate,login(req),delivery.sentTo,delivery.channels,hashOtp(id,otp),otpExpiresAt()])).rows[0];
 }
 // No other temporary transfer of the machine may share a date with these.
 async function refuseOverlap(client,row,range){
  const others=(await client.query(`SELECT ${COLUMNS} FROM mis_temporary_transfers WHERE asset_id=$1 AND status<>'cancelled' AND id<>$2`,[row.asset_id,row.id])).rows;
  const clash=others.find(other=>temporaryTransfersOverlap(range,{fromDate:other.from_date,toDate:other.to_date}));
  if(clash)otpFail(`${row.door||'This machine'} already has temporary transfer ${clash.transfer_no} to ${displaySiteName(clash.destination)} from ${ddmmyyyy(clash.from_date)} to ${ddmmyyyy(clash.to_date)}${clash.status==='awaiting_otp'?' (waiting for its OTP)':''}. Change or cancel it first.`,409);
 }

 app.get('/api/temporary-transfers',requireSession,wrap(async(req,res)=>{
  const context=await accessContext(req.session,pool);
  if(!context.canView)otpFail('Only MIS users, MIS managers, assigned Project or Production Managers, and administrators can view temporary transfers.',403);
  const own=await ownSites(req,context);
  const [{rows},{rows:otps},{rows:equipment},sites]=await Promise.all([
   pool.query(`SELECT ${COLUMNS} FROM mis_temporary_transfers ORDER BY requested_at DESC LIMIT 500`),
   pool.query("SELECT * FROM mis_temporary_transfer_otps WHERE status='sent' AND expires_at>NOW()"),
   pool.query("SELECT id,record_data FROM master_records WHERE master_name='Equipment master' ORDER BY id"),
   siteOptions(),
  ]);
  const live=new Map(otps.map(row=>[row.transfer_id,row]));
  const machines=equipment.map(row=>{const data=row.record_data||{};return {id:String(row.id),door:text(data.door||data.doorNo||equipmentDoorNumber(data)||data.equipmentName),site:displaySiteName(data.currentLocation||data.location||data.site||''),group:text(data.group||data.itemName)};})
   .filter(machine=>machine.door&&machine.site&&(context.administrator||context.canSubmit)&&reportScopeIncludesSite(own,machine.site));
  res.json({records:rows.filter(row=>inScope(context,row)).map(row=>({...view(row),otp:publicOtp(live.get(row.id))})),machines,sites,canSubmit:Boolean(context.canSubmit||context.administrator),maxDays:30});
 }));

 app.post('/api/temporary-transfers',requireSession,wrap(async(req,res)=>{
  const context=await submitter(req);
  const assetId=Number(req.body?.assetId);if(!Number.isInteger(assetId)||assetId<=0)otpFail('Select the machine.');
  const fromDate=text(req.body?.fromDate),toDate=text(req.body?.toDate),reason=text(req.body?.reason).slice(0,300);
  const result=await transaction(async client=>{
   const equipmentRow=(await client.query("SELECT id,record_data FROM master_records WHERE master_name='Equipment master' AND id=$1 FOR UPDATE",[assetId])).rows[0];
   if(!equipmentRow)otpFail('The machine is no longer in the Equipment master.',404);
   const equipment={...equipmentRow.record_data,id:String(equipmentRow.id)};
   const source=displaySiteName(equipment.currentLocation||equipment.location||equipment.site||''),destination=displaySiteName(text(req.body?.destination));
   const issue=temporaryTransferIssue({source,destination,fromDate,toDate});if(issue)otpFail(issue);
   const known=await siteOptions(client);
   if(known.length&&!known.some(site=>canonicalSiteName(site)===canonicalSiteName(destination)))otpFail('Select the destination site from the list.');
   const row={id:randomUUID(),transfer_no:`TT-${Date.now()}-${randomUUID().slice(0,4).toUpperCase()}`,asset_id:String(assetId),door:text(equipment.door||equipment.doorNo||equipmentDoorNumber(equipment)||equipment.equipmentName),source,destination,from_date:fromDate,to_date:toDate,reason};
   if(!reportScopeIncludesSite(await ownSites(req,context),source))otpFail(`${row.door} belongs to ${source}, which is not a site of your login. A temporary transfer is raised by the machine's own site.`,403);
   // The machine must be the lending site's on both end dates, by the same rule its cards are judged with.
   const transfers=await readEntryTransfers(client,pulseMasterSync,undefined,{allowLocalFallback:true});
   const [dated]=attachTransferHistory([equipment],transfers);
   for(const date of [fromDate,toDate]){
    const entry=entryDateEligibility(dated,dated.transferHistory,source,date);
    if(!entry.eligible)otpFail(`${row.door} is not at ${source} on ${ddmmyyyy(date)}: ${entry.message}`,409);
   }
   await refuseOverlap(client,row,{fromDate,toDate});
   // Cards already saved at the lending site on the dates in between would be left at a site that no longer enters them.
   const stranded=await savedCardsAt(client,assetId,source,shift(fromDate,1),shift(toDate,-1));
   if(stranded.length)otpFail(`${row.door} already has cards saved at ${source} between these dates: ${cardList(stranded)}. Choose dates after them, or delete those cards first.`,409);
   await client.query('INSERT INTO mis_temporary_transfers(id,transfer_no,asset_id,door,source,destination,from_date,to_date,reason,requested_by,history) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)',
    [row.id,row.transfer_no,assetId,row.door,source,destination,fromDate,toDate,reason,login(req),JSON.stringify([{at:new Date().toISOString(),by:login(req),action:'Requested',fromDate,toDate}])]);
   const otp=await sendOtp(client,req,row,{purpose:'create'});
   auditEvent(req,{action:'Request temporary transfer OTP',reference:row.transfer_no,details:{door:row.door,source,destination,fromDate,toDate,sentTo:otp.sent_to,channels:otp.channels}});
   return {record:{...view(await readRow(client,row.id)),otp:publicOtp(otp)}};
  });
  res.status(201).json(result);
 }));

 // A new OTP for a request still waiting (the first one expired or was lost).
 app.post('/api/temporary-transfers/:id/otp',requireSession,wrap(async(req,res)=>{
  const context=await submitter(req);
  res.json(await transaction(async client=>{
   const row=await readRow(client,req.params.id,true);
   if(!inScope(context,row))otpFail('This temporary transfer is not of your sites.',403);
   if(row.status!=='awaiting_otp')otpFail('This temporary transfer is not waiting for an OTP.',409);
   const otp=await sendOtp(client,req,row,{purpose:'create'});
   return {record:{...view(row),otp:publicOtp(otp)}};
  }));
 }));

 // Enter the OTP. A wrong code is counted and kept, so the refusal is handed back instead of thrown.
 app.post('/api/temporary-transfers/:id/verify',requireSession,wrap(async(req,res)=>{
  const context=await submitter(req);
  const result=await transaction(async client=>{
   const row=await readRow(client,req.params.id,true);
   if(!inScope(context,row))otpFail('This temporary transfer is not of your sites.',403);
   const otp=(await client.query("SELECT o.*,o.new_to_date::text AS new_to FROM mis_temporary_transfer_otps o WHERE o.transfer_id=$1 ORDER BY o.requested_at DESC LIMIT 1 FOR UPDATE",[row.id])).rows[0];
   const check=checkOtpAttempt(otp,req.body?.otp);
   if(!check.ok){
    if(otp&&check.status!=='missing'&&(check.status!==otp.status||(check.attempts??otp.attempts)!==otp.attempts))await client.query('UPDATE mis_temporary_transfer_otps SET status=$2,attempts=$3 WHERE id=$1',[otp.id,check.status,check.attempts??otp.attempts]);
    return {refused:check.message};
   }
   const at=new Date().toISOString(),approvedBy=otp.sent_to.join(', ');
   const newToDate=otp.purpose==='extend'?otp.new_to:row.to_date;
   if(otp.purpose==='extend'){
    if(row.status!=='active')return {refused:'This temporary transfer is no longer active.'};
    await refuseOverlap(client,row,{fromDate:row.from_date,toDate:newToDate});
   }else if(row.status!=='awaiting_otp')return {refused:'This temporary transfer is no longer waiting for an OTP.'};
   const history=[...(row.history||[]),{at,by:login(req),action:otp.purpose==='extend'?'Extended':'Approved',approvedBy,toDate:newToDate}];
   await client.query("UPDATE mis_temporary_transfers SET status='active',to_date=$2,approved_by=$3,approved_at=COALESCE(approved_at,$4),history=$5::jsonb WHERE id=$1",[row.id,newToDate,approvedBy,at,JSON.stringify(history)]);
   await client.query("UPDATE mis_temporary_transfer_otps SET status='used',used_at=NOW(),approved_by=$2 WHERE id=$1",[otp.id,approvedBy]);
   auditEvent(req,{action:otp.purpose==='extend'?'Extend temporary transfer by OTP':'Approve temporary transfer by OTP',reference:row.transfer_no,details:{door:row.door,source:row.source,destination:row.destination,fromDate:row.from_date,toDate:newToDate,approvedBy}});
   return {record:view(await readRow(client,row.id))};
  });
  if(result.refused)otpFail(result.refused,400);
  res.json(result);
 }));

 // Change the To date. Earlier: at once. Later: the lending site's PM approves by OTP first.
 app.post('/api/temporary-transfers/:id/to-date',requireSession,wrap(async(req,res)=>{
  const context=await submitter(req);
  const toDate=text(req.body?.toDate);
  res.json(await transaction(async client=>{
   const row=await readRow(client,req.params.id,true);
   if(!inScope(context,row))otpFail('This temporary transfer is not of your sites.',403);
   if(row.status!=='active')otpFail('Only an approved temporary transfer can change its To date.',409);
   const issue=temporaryTransferIssue({source:row.source,destination:row.destination,fromDate:row.from_date,toDate});if(issue)otpFail(issue);
   if(toDate===row.to_date)otpFail('This is already the To date.');
   if(toDate>row.to_date){
    await refuseOverlap(client,row,{fromDate:row.from_date,toDate});
    const stranded=await savedCardsAt(client,row.asset_id,row.source,row.to_date,shift(toDate,-1));
    if(stranded.length)otpFail(`${row.door} already has cards saved at ${row.source} on the added dates: ${cardList(stranded)}.`,409);
    const otp=await sendOtp(client,req,row,{purpose:'extend',newToDate:toDate});
    auditEvent(req,{action:'Request temporary transfer extension OTP',reference:row.transfer_no,details:{door:row.door,toDate:row.to_date,newToDate:toDate,sentTo:otp.sent_to}});
    return {record:{...view(row),otp:publicOtp(otp)},needsOtp:true};
   }
   // Brought forward: the destination must not hold cards on the dates it gives up.
   const stranded=await savedCardsAt(client,row.asset_id,row.destination,shift(toDate,1),row.to_date);
   if(stranded.length)otpFail(`${row.door} already has cards saved at ${row.destination} after ${ddmmyyyy(toDate)}: ${cardList(stranded)}. Keep the To date on or after the last of them.`,409);
   const history=[...(row.history||[]),{at:new Date().toISOString(),by:login(req),action:'To date brought forward',from:row.to_date,toDate}];
   await client.query('UPDATE mis_temporary_transfers SET to_date=$2,history=$3::jsonb WHERE id=$1',[row.id,toDate,JSON.stringify(history)]);
   auditEvent(req,{action:'Bring temporary transfer To date forward',reference:row.transfer_no,details:{door:row.door,before:row.to_date,after:toDate}});
   return {record:view(await readRow(client,row.id))};
  }));
 }));

 app.post('/api/temporary-transfers/:id/cancel',requireSession,wrap(async(req,res)=>{
  const context=await submitter(req);
  const reason=text(req.body?.reason).slice(0,300);
  res.json(await transaction(async client=>{
   const row=await readRow(client,req.params.id,true);
   if(!inScope(context,row))otpFail('This temporary transfer is not of your sites.',403);
   if(row.status==='cancelled')otpFail('This temporary transfer is already cancelled.',409);
   if(row.status==='active'){
    if(!reason)otpFail('Write why the temporary transfer is cancelled.');
    const stranded=await savedCardsAt(client,row.asset_id,row.destination,row.from_date,row.to_date);
    if(stranded.length)otpFail(`${row.door} already has cards saved at ${row.destination} under this temporary transfer: ${cardList(stranded)}. Bring the To date forward instead, or delete those cards first.`,409);
   }
   await client.query("UPDATE mis_temporary_transfer_otps SET status='cancelled' WHERE transfer_id=$1 AND status='sent'",[row.id]);
   const history=[...(row.history||[]),{at:new Date().toISOString(),by:login(req),action:'Cancelled',reason}];
   await client.query("UPDATE mis_temporary_transfers SET status='cancelled',cancelled_by=$2,cancelled_at=NOW(),cancel_reason=$3,history=$4::jsonb WHERE id=$1",[row.id,login(req),reason,JSON.stringify(history)]);
   auditEvent(req,{action:'Cancel temporary transfer',reference:row.transfer_no,details:{door:row.door,source:row.source,destination:row.destination,fromDate:row.from_date,toDate:row.to_date,reason}});
   return {record:view(await readRow(client,row.id))};
  }));
 }));
 return {ensureSchema,rule:temporaryTransferRule};
}

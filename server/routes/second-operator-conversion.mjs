// One person, one ELB card: converting the old cards (owner, 5 Dec 2026: "Approved, build it").
// The rule and its reasons: server/rules/second-operator-conversion.mjs.
//   GET  /api/admin/second-operator-conversion?from=&to=[&site=]   dry run: every saved ELB with a second operator in the
//        dates, what its conversion would write (old and new, both people) or why it is not converted. Writes nothing.
//   POST /api/admin/second-operator-conversion {ids}               converts the cards listed (by id) that may still be
//        converted, and says why each of the others was left.
// MIS administrators only, from a login that sees every site (the second operator's cards at other sites decide), and
// nothing is converted without the list of cards. Like the BD hours repair (elb-pulse-repair.mjs) it writes the cards
// directly: the normal ELB save refuses a closed batch, and these cards are in closed batches. Each card is one
// transaction, so a card is converted whole or not at all:
//  - the old card keeps its book number and first operator, closes at the handover HMR, loses the second operator,
//    keeps its old values under data.secondOperatorConversion.previous and gets a new revision;
//  - the relief card is a new ELB of the same machine, date, shift and batch in the second operator's name, with the
//    next ELB book number of that date, and names the card it came from;
//  - the batch holds both cards (its copy of each is the card as it now is), the machine's line points to the newest
//    card of the machine, as after Add relief card and after a card is deleted, and the batch history names who did it.
// Batches are not reopened, relocked or re-approved by this: their stage, lock count and attendance approval stay.
// A day frozen by attendance approval is not touched: the database refuses it (server/routes/attendance-approval.mjs),
// and the list says so up front. Only a Director reopens such a day, with an OTP.
import {isMisAdministrator} from '../../shared/mis-admin-access.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {formatBookNumber} from '../../shared/trip-card-rules.mjs';
import {planSecondOperatorConversion,conversionRequestKey,personNumber,samePersonId} from '../rules/second-operator-conversion.mjs';
import {lockVlbBatchScope,vlbRecordScope,auditVlbBatch,batchLogin} from '../rules/vlb-batch-policy.mjs';

const DATE=/^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS=93,MAX_IDS=200;
const text=value=>String(value??'').trim();
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const EMPLOYEE_MASTERS=['Users & employees','C-Dir Employee master','ERP Employee master','Employee master'];
const CARD='id,book_no,book_type,book_date::text AS date,site,asset_id::text AS asset_id,revision,data';
const HAS_SECOND="COALESCE(data->'operatorSplit'->>'secondOperatorId','')<>''";
// What the rule reads of the other cards: never their trips, attachments or scan text.
const READINGS="jsonb_build_object('openingHmr',data->'openingHmr','closingHmr',data->'closingHmr')";
const PERSON="jsonb_build_object('employeeId',data->'employeeId','caliberId',data->'caliberId','secondOperatorId',data->'operatorSplit'->'secondOperatorId','secondOperatorCaliberId',data->'operatorSplit'->'secondOperatorCaliberId',"
 +"'manualShift',data->'manualShift','shiftHours',data->'shiftHours','bookShiftCode',data->'bookShiftCode','cardShift',data->'cardShift','shiftName',data->'shiftName')";
// The number of a written ID, as personNumber of the rule reads it: CMPL6770, CMLL6770, "cmll 6770" and 6770 are one person.
const PERSON_NUMBER=field=>`NULLIF(substring(regexp_replace(upper(COALESCE(${field},'')),'[[:space:]/-]','','g') from '^(?:CMPL|CMLL)?0*([1-9][0-9]{0,8})$'),'')`;
const dayFrom=(date,days)=>{const at=new Date(date+'T00:00:00Z');at.setUTCDate(at.getUTCDate()+days);return at.toISOString().slice(0,10);};
const hasTable=async(db,name)=>Boolean((await db.query('SELECT to_regclass($1) IS NOT NULL AS has',[name])).rows[0]?.has);
const frozenKey=card=>text(card.site).toLowerCase()+'|'+card.date;
const frozenReason=card=>'Attendance of '+text(card.site)+' on '+card.date.split('-').reverse().join('-')+' is frozen by attendance approval (Site HR approved it). A Director reopens the day with an OTP before this card can be converted.';

// The other things a card is judged against, read once for all the cards asked: the machine's other ELB cards of the
// date; every card that names the second operator on the date, the day before or the day after (any log book, any site,
// under any form of his ID); and the site-days frozen by attendance approval.
async function readContext(db,cards){
 if(!cards.length)return {machine:[],person:[],frozen:new Set()};
 const dates=[...new Set(cards.map(card=>card.date))],assets=[...new Set(cards.map(card=>text(card.asset_id)))];
 const seconds=cards.map(card=>card.data?.operatorSplit||{});
 const ids=[...new Set(seconds.map(split=>text(split.secondOperatorId)).filter(Boolean))];
 const codes=[...new Set(seconds.map(split=>text(split.secondOperatorCaliberId).toUpperCase()).filter(Boolean))];
 const numbers=[...new Set(seconds.map(split=>personNumber(split.secondOperatorCaliberId)).filter(Boolean))];
 const machine=(await db.query(`SELECT id::text AS id,book_no,asset_id::text AS asset_id,book_date::text AS date,${READINGS} AS data FROM mis_log_books
  WHERE deleted_at IS NULL AND book_type='equipment' AND book_date=ANY($1::date[]) AND asset_id=ANY($2::bigint[])`,[dates,assets])).rows;
 const first="data->>'caliberId'",second="data->'operatorSplit'->>'secondOperatorCaliberId'";
 const person=(await db.query(`SELECT id::text AS id,book_no,book_type,book_date::text AS date,${PERSON} AS data FROM mis_log_books
  WHERE deleted_at IS NULL AND book_date=ANY($1::date[]) AND (data->>'employeeId'=ANY($2::text[]) OR data->'operatorSplit'->>'secondOperatorId'=ANY($2::text[])
   OR UPPER(TRIM(${first}))=ANY($3::text[]) OR UPPER(TRIM(${second}))=ANY($3::text[]) OR ${PERSON_NUMBER(first)}=ANY($4::text[]) OR ${PERSON_NUMBER(second)}=ANY($4::text[]))`,
  [[...new Set(dates.flatMap(date=>[dayFrom(date,-1),date,dayFrom(date,1)]))],ids,codes,numbers])).rows;
 // The raw site spellings of an approved day, lower case, as the database trigger compares them.
 const frozen=await hasTable(db,'mis_attendance_locked_sites')
  ?new Set((await db.query('SELECT site,book_date::text AS date FROM mis_attendance_locked_sites WHERE book_date=ANY($1::date[])',[dates])).rows.map(row=>text(row.site).toLowerCase()+'|'+row.date)):new Set();
 return {machine,person,frozen};
}
function planCard(card,context,stamp){
 const split=card.data?.operatorSplit||{},id=text(split.secondOperatorId),code=text(split.secondOperatorCaliberId);
 const machineCards=context.machine.filter(other=>other.asset_id===text(card.asset_id)&&other.date===card.date&&other.id!==text(card.id));
 const names=other=>Boolean(id)&&(text(other.data?.employeeId)===id||text(other.data?.secondOperatorId)===id)||samePersonId(code,other.data?.caliberId)||samePersonId(code,other.data?.secondOperatorCaliberId);
 const near=[dayFrom(card.date,-1),card.date,dayFrom(card.date,1)];
 const personCards=context.person.filter(other=>near.includes(other.date)&&other.id!==text(card.id)&&names(other));
 return planSecondOperatorConversion(card,{machineCards,personCards,...stamp});
}
// Everything that decides whether one card converts, the same for the dry run and for the conversion.
// Returns {skip} (with `change` and `frozen` when only the freeze stops it) or the plan with its batch.
async function judge(db,card,context,stamp){
 const plan=planCard(card,context,stamp);
 if(plan.skip)return plan;
 const batch=(await db.query('SELECT id,name,closed_at FROM mis_vlb_batches WHERE id::text=$1 AND deleted_at IS NULL AND archived_at IS NULL',[text(card.data.batchId)])).rows[0];
 const linked=batch&&(await db.query('SELECT 1 FROM mis_elb_batch_entries WHERE batch_id=$1 AND logbook_id=$2',[batch.id,card.id])).rows[0];
 if(!batch||!linked)return {skip:'The batch of this card is not available, or the card is not in it.'};
 if(!batch.closed_at)return {skip:'The batch of this card is not closed. In an open batch the site changes the card itself: Single operator up to the handover HMR, then Add relief card.'};
 const known=(await db.query('SELECT 1 FROM master_records WHERE id=$1 AND master_name=ANY($2::text[])',[plan.relief.data.employeeId,EMPLOYEE_MASTERS])).rows[0];
 if(!known)return {skip:'The second operator is no longer in the employee master.'};
 const prior=(await db.query('SELECT book_no FROM mis_log_books WHERE request_key=$1',[conversionRequestKey(card.id)])).rows[0];
 if(prior)return {skip:'A relief card ('+text(prior.book_no)+') was already made from this card.'};
 if(context.frozen.has(frozenKey(card)))return {skip:frozenReason(card),frozen:true,change:plan.change};
 return {...plan,batch};
}
const line=(card,plan)=>({id:text(card.id),bookNo:card.book_no,site:text(card.data?.location||card.site),...(plan.change||{door:text(card.data?.door),date:card.date,shift:text(card.data?.shiftName||card.data?.bookShiftCode),
 first:{name:text(card.data?.employeeName),caliberId:text(card.data?.caliberId)},relief:{name:text(card.data?.operatorSplit?.secondOperatorName),caliberId:text(card.data?.operatorSplit?.secondOperatorCaliberId)}}),
 ...(plan.skip?{skip:plan.skip}:{}),...(plan.frozen?{frozen:true}:{})});

// One card converted inside the caller's transaction. Returns {skip} when the card is not there, {card,plan} with
// plan.skip when it is left (nothing written), or the two cards.
async function convertCard(client,id,actor){
 const read=lock=>client.query(`SELECT ${CARD} FROM mis_log_books WHERE id=$1 AND book_type='equipment' AND deleted_at IS NULL${lock?' FOR UPDATE':''}`,[id]).then(result=>result.rows[0]);
 let card=await read(false);
 if(!card)return {skip:'This ELB card was not found.'};
 if(!text(card.data?.operatorSplit?.secondOperatorId))return {card,plan:{skip:'The card has no second operator.'}};
 // The lock every save of this site, date and shift takes, so a save in the same batch and this conversion wait for each other.
 await lockVlbBatchScope(client,vlbRecordScope(card.data));
 card=await read(true);
 if(!card)return {skip:'This ELB card was not found.'};
 const stamp={at:new Date().toISOString(),by:batchLogin(actor)};
 const plan=await judge(client,card,await readContext(client,[card]),stamp);
 if(plan.skip)return {card,plan};
 const {batch}=plan;
 // The relief card: the next ELB book number of the card's date, as insertLogBook gives one.
 const reliefId=(await client.query("SELECT nextval(pg_get_serial_sequence('mis_log_books','id')) AS id")).rows[0].id;
 const counter=(await client.query('INSERT INTO mis_log_book_counters(book_type,book_date,last_number) VALUES($1,$2,1) ON CONFLICT(book_type,book_date) DO UPDATE SET last_number=mis_log_book_counters.last_number+1 RETURNING last_number',['equipment',card.date])).rows[0].last_number;
 const returning='id,book_no,book_type,book_date::text,site,asset_id,data,revision,created_at,updated_at';
 const relief=(await client.query(`INSERT INTO mis_log_books(id,book_no,book_type,book_date,site,asset_id,data,request_key,created_by) VALUES($1,$2,'equipment',$3,$4,$5,$6::jsonb,$7,$8) RETURNING ${returning}`,
  [reliefId,formatBookNumber('equipment',card.date,counter),card.date,card.site,card.asset_id,JSON.stringify(plan.relief.data),conversionRequestKey(card.id),stamp.by])).rows[0];
 const patch={...plan.first.patch,secondOperatorConversion:{...plan.first.patch.secondOperatorConversion,relief:{id:text(relief.id),bookNo:relief.book_no}}};
 const first=(await client.query(`UPDATE mis_log_books SET data=(data-$3::text[])||$1::jsonb,updated_at=NOW(),revision=revision+1 WHERE id=$2 AND deleted_at IS NULL RETURNING ${returning}`,[JSON.stringify(patch),card.id,plan.first.remove])).rows[0];
 if(!first)throw fail('The card changed while it was being converted. Nothing was written; try again.',409);
 await client.query('INSERT INTO mis_elb_batch_entries(batch_id,logbook_id,snapshot) VALUES($1,$2,$3::jsonb)',[batch.id,relief.id,JSON.stringify(relief)]);
 await client.query('UPDATE mis_elb_batch_entries SET snapshot=$2::jsonb WHERE logbook_id=$1',[first.id,JSON.stringify(first)]);
 await client.query('UPDATE mis_vlb_batch_fleet SET logbook_id=$3 WHERE batch_id=$1 AND asset_id=$2',[batch.id,card.asset_id,relief.id]);
 await auditVlbBatch(client,batch,actor,'second_operator_converted',{logbookId:text(first.id),bookNo:first.book_no,reliefLogbookId:text(relief.id),reliefBookNo:relief.book_no,...plan.change});
 return {card,plan,relief};
}

export function registerSecondOperatorConversion(app,{pool,protect}){
 const guard=(req,res,next)=>{
  if(!isMisAdministrator(req.session))return res.status(403).json({error:'Only an MIS administrator can convert ELB cards with a second operator.'});
  // Whether a card converts depends on the second operator's cards at every site; a login limited to some sites is not shown them.
  if(req.logBookScope?.sites!==null)return res.status(409).json({error:'Open this from an MIS administrator login that sees every site: the second operator\'s cards at the other sites decide whether a card is converted.'});
  next();
 };
 app.get('/api/admin/second-operator-conversion',...protect,guard,async(req,res)=>{
  try{
   const from=text(req.query.from),to=text(req.query.to),site=text(req.query.site),days=(Date.parse(to)-Date.parse(from))/86400000;
   if(!DATE.test(from)||!DATE.test(to)||!(days>=0))throw fail('Choose real dates, From on or before To.');
   if(days>MAX_DAYS)throw fail(`Choose at most ${MAX_DAYS} days at a time.`);
   const all=(await pool.query(`SELECT ${CARD} FROM mis_log_books WHERE deleted_at IS NULL AND book_type='equipment' AND book_date BETWEEN $1 AND $2 AND ${HAS_SECOND} ORDER BY book_date,id`,[from,to])).rows;
   const cards=site?all.filter(card=>canonicalSiteName(card.site)===canonicalSiteName(site)):all;
   const context=await readContext(pool,cards),stamp={at:new Date().toISOString(),by:batchLogin(req.session.login||req.session.name)};
   const changes=[],skippedCards=[];
   for(const card of cards){const plan=await judge(pool,card,context,stamp);(plan.skip?skippedCards:changes).push(line(card,plan));}
   const sum=pick=>Math.round(changes.reduce((total,change)=>total+pick(change),0)*100)/100;
   res.set('Cache-Control','no-store').json({dryRun:true,from,to,site,cards:cards.length,toConvert:changes.length,notConverted:skippedCards.length,frozen:skippedCards.filter(card=>card.frozen).length,
    hours:{firstOperators:sum(change=>change.first.hours[1]),reliefCards:sum(change=>change.relief.hours)},changes,skippedCards});
  }catch(error){res.status(error.status||500).json({error:error.message});}
 });
 app.post('/api/admin/second-operator-conversion',...protect,guard,async(req,res)=>{
  try{
   const ids=[...new Set((Array.isArray(req.body?.ids)?req.body.ids:[]).map(text).filter(id=>/^\d{1,15}$/.test(id)))];
   if(!ids.length)throw fail('List the cards to convert (ids from the dry run).');
   if(ids.length>MAX_IDS)throw fail(`List at most ${MAX_IDS} cards at a time.`);
   const actor=req.session.login||req.session.name,changes=[],skippedCards=[];
   // One card, one transaction: a fault leaves that card as it was, and the cards already converted stay converted.
   for(const id of ids){
    const client=await pool.connect();
    try{
     await client.query('BEGIN');
     const done=await convertCard(client,id,actor);
     if(done.skip||done.plan.skip){await client.query('ROLLBACK');skippedCards.push(done.card?line(done.card,done.plan):{id,skip:done.skip});}
     else{await client.query('COMMIT');changes.push({...line(done.card,done.plan),reliefId:text(done.relief.id),reliefBookNo:done.relief.book_no});}
    }catch(error){
     await client.query('ROLLBACK').catch(()=>{});
     skippedCards.push({id,skip:'Not converted, nothing written: '+(error?.message||'the card could not be written.')});
    }finally{client.release();}
   }
   res.json({asked:ids.length,converted:changes.length,changes,skippedCards});
  }catch(error){res.status(error.status||500).json({error:error.message});}
 });
}

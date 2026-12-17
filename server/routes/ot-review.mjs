import {activeBookReader} from '../../shared/active-log-books.mjs';
// Check and resolve for OT REVIEW rows (owner, 1 Dec 2026, R6).
//   POST /api/reports/ot-review/check        {dutyKey, books}  the linked cards side by side, and the checks run again now
//   POST /api/reports/ot-review/resolve      {dutyKey, books, revisions, reason, evidence}  verify genuinely separate duties
//   GET  /api/reports/ot-review/resolutions  ?from&to          the resolutions still valid for the report
// A brown REVIEW row leads to a task the team can finish: open every linked duty of that driver (the base duty too, which
// an OT-only export leaves out) with its source photo, see what is wrong, correct the card (a waiting scan in scan review,
// a saved card with MIS Correct), then run the checks again here.
// - Resolving records that the duties were checked against the source and are genuinely separate. It is refused while
//   any two of the linked cards overlap in time for the same vehicle or driver, or repeat the same paper: those must be
//   corrected, never marked valid. There is no "ignore" and no blanket "mark correct".
// - A resolution holds the revision of every card it checked; if any of them changes afterwards, the resolution stops
//   counting and the row is REVIEW again until it is checked again.
// - Only duties dated 1 December 2026, Shift A onward, can be resolved (shared/duty-date-rules.mjs). Earlier REVIEW rows
//   open read-only, with the MIS Correct action on each card; their figures never change here.
// - Resolving changes no card, no OT colour and no pay rule: the row stays brown, marked "resolved", outside the count
//   of unresolved REVIEW rows. Who resolved it, when, why and from what source are kept.
import {crossCardConflicts} from '../rules/cross-card-overlap.mjs';
import {newRulesApplyOn,NEW_RULES_FROM_LABEL} from '../../shared/duty-date-rules.mjs';
import {siteAllowed} from '../../shared/log-book-access.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {vlbRecordShift} from '../../shared/vlb-batch-format.mjs';
import {vlbBatchActor} from '../rules/vlb-batch-access.mjs';
import {isMisAdministrator} from '../../shared/mis-admin-access.mjs';

export const OT_REVIEW_SCHEMA=`CREATE TABLE IF NOT EXISTS mis_ot_review_resolutions(duty_key TEXT PRIMARY KEY,duty_date DATE NOT NULL,site_key TEXT NOT NULL,
 cards JSONB NOT NULL,outcome TEXT NOT NULL,reason TEXT NOT NULL,evidence TEXT NOT NULL,resolved_by TEXT NOT NULL,resolved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 history JSONB NOT NULL DEFAULT '[]'::jsonb);
 CREATE INDEX IF NOT EXISTS mis_ot_review_resolutions_date ON mis_ot_review_resolutions(duty_date,site_key);`;

const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const clean=(value,max=500)=>String(value??'').trim().slice(0,max);
const shiftWord={S1:'Shift A',S2:'Shift B',S3:'Shift C',D:'Day',N:'Night'};
const cardNumber=data=>String(data?.scanCardNumber||data?.aFormNo||data?.jobCardNo||data?.drillCardNo||'').toUpperCase().replace(/[^A-Z0-9]/g,'');

// A REVIEW row's duty key: JSON [employeeKey, siteKey, date, shift] as the OT report writes it (server/rules/manpower-report.mjs).
export function parseDutyKey(value){
 let parts;try{parts=JSON.parse(String(value||''));}catch{parts=null;}
 if(!Array.isArray(parts)||parts.length!==4||!/^\d{4}-\d{2}-\d{2}$/.test(String(parts[2]))||!parts[0]||!parts[1])fail('This REVIEW row cannot be checked: reload the report.');
 return {employeeKey:String(parts[0]),siteKey:String(parts[1]),date:String(parts[2]),shift:String(parts[3]||'')};
}
const bookList=value=>[...new Set((Array.isArray(value)?value:[]).flatMap(book=>String(book??'').split(/;\s*/)).map(book=>book.trim()).filter(Boolean))].slice(0,30);

// What the team sees of a card: enough to compare it with its paper.
export function cardView(row){
 // A Drill Log Book card writes its rig, operator and meter under its own names (server/rules/manpower-report.mjs reads it so).
 const raw=row.data||{},d=row.book_type==='dlb'?{...raw,door:raw.door||raw.rigNo,employeeName:raw.employeeName||raw.operatorName,openingHmr:raw.openingHmr??raw.machineOpening,closingHmr:raw.closingHmr??raw.machineClosing,shiftName:raw.shiftName||raw.shiftPeriod}:raw,trips=(d.trips||[]).filter(t=>t&&(t.loadingTime||t.unloadingTime));
 return {id:String(row.id),bookNo:row.book_no,kind:row.book_type,revision:row.revision,date:d.bookDate,shift:shiftWord[vlbRecordShift(d)]||d.shiftName||'',
  site:d.location||row.site,door:d.door||'',driver:d.employeeName||'',caliberId:d.caliberId||'',timeMode:d.timeMode||'with',
  firstTime:trips[0]?.loadingTime||trips[0]?.unloadingTime||'',lastTime:trips.at(-1)?.unloadingTime||trips.at(-1)?.loadingTime||'',trips:trips.length,
  jobs:(d.jobDetails||[]).length,openingHmr:d.openingHmr??null,closingHmr:d.closingHmr??null,openingKmr:d.openingKmr??null,closingKmr:d.closingKmr??null,
  photo:Boolean(d.scanCardId),corrections:Array.isArray(d.correctionHistory)?d.correctionHistory.length:0,
  // A VLB card carries its data so MIS can open Correct on it from here (server/routes/vlb-card-correction.mjs).
  ...(row.book_type==='vehicle'?{data:d}:{})};
}

// The problems among the linked cards that stop a resolution: time overlaps (same vehicle or same driver) and the same
// paper saved twice (same printed card number, door and date).
export function linkedCardProblems(rows){
 const out=[];
 for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
  const a=rows[i],b=rows[j];
  for(const conflict of crossCardConflicts(a.book_type,a.data||{},[{...b,asset_id:b.asset_id??b.data?.assetId}]))out.push(`${a.book_no}: ${conflict.message}`);
  const number=cardNumber(a.data);
  if(number&&number===cardNumber(b.data)&&a.data?.bookDate===b.data?.bookDate&&String(a.data?.door||a.data?.rigNo||'')===String(b.data?.door||b.data?.rigNo||''))
   out.push(`${a.book_no} and ${b.book_no} carry the same card number ${number}, door and date: the same paper saved twice. Reject the repeat; it cannot be marked valid.`);
 }
 return [...new Set(out)];
}

async function linkedCards(client,{books,scope}){
 const list=bookList(books);if(!list.length)fail('No saved card is linked to this row.');
 const rows=(await activeBookReader(client).query("SELECT id,book_no,book_type,site,asset_id::text AS asset_id,revision,data FROM mis_log_books WHERE book_no=ANY($1::text[]) AND deleted_at IS NULL AND book_type IN ('vehicle','equipment','lmv','dlb') ORDER BY book_date,id",[list])).rows;
 for(const row of rows)if(!siteAllowed(scope,row.site))fail('A linked card belongs to a site not assigned to your login.',403);
 return rows;
}

// The resolutions of the duties dated from … to, for the caller's sites (scope): a resolution with a card at another site
// is left out; `valid` is true while every card it checked is unchanged. The OT steps (server/routes/ot-steps-api.mjs) read
// the same list for Date by shift.
export async function validResolutions(pool,{from,to,scope}){
 const rows=(await pool.query('SELECT duty_key,duty_date::text AS duty_date,site_key,cards,outcome,reason,evidence,resolved_by,resolved_at FROM mis_ot_review_resolutions WHERE duty_date BETWEEN $1::date AND $2::date',[from,to])).rows;
 const ids=[...new Set(rows.flatMap(row=>(row.cards||[]).map(card=>card.id)))];
 const now=new Map(ids.length?(await activeBookReader(pool).query('SELECT id::text AS id,revision,site FROM mis_log_books WHERE id=ANY($1::bigint[]) AND deleted_at IS NULL',[ids])).rows.map(row=>[row.id,row]):[]);
 const out=[];
 for(const row of rows){
  const cards=row.cards||[];
  if(cards.some(card=>{const live=now.get(String(card.id));return live&&!siteAllowed(scope,live.site);}))continue;
  const valid=cards.length>0&&cards.every(card=>now.get(String(card.id))?.revision===card.revision);
  out.push({dutyKey:row.duty_key,date:row.duty_date,valid,outcome:row.outcome,reason:row.reason,evidence:row.evidence,by:row.resolved_by,at:row.resolved_at});
 }
 return out;
}

export function registerOtReview(app,{pool,protect}){
 let ready=null;
 const ensure=()=>ready??=pool.query(OT_REVIEW_SCHEMA).catch(error=>{ready=null;throw error;});
 const wrap=fn=>async(req,res,next)=>{try{await ensure();await fn(req,res);}catch(error){next(error);}};
 app.post('/api/reports/ot-review/check',...protect,wrap(async(req,res)=>{
  const duty=parseDutyKey(req.body?.dutyKey),rows=await linkedCards(pool,{books:req.body?.books,scope:req.logBookScope});
  const problems=linkedCardProblems(rows),resolvable=newRulesApplyOn(duty.date);
  const saved=(await pool.query('SELECT outcome,reason,evidence,resolved_by,resolved_at,cards FROM mis_ot_review_resolutions WHERE duty_key=$1',[req.body.dutyKey])).rows[0]||null;
  res.set('Cache-Control','no-store').json({duty,cards:rows.map(cardView),problems,resolvable,
   note:resolvable?'':`Duties before ${NEW_RULES_FROM_LABEL} are shown read-only; a card can still be corrected with MIS Correct.`,resolution:saved});
 }));
 app.post('/api/reports/ot-review/resolve',...protect,wrap(async(req,res)=>{
  const body=req.body||{},duty=parseDutyKey(body.dutyKey),reason=clean(body.reason,1000),evidence=clean(body.evidence,1000);
  if(!newRulesApplyOn(duty.date))fail(`Only duties dated ${NEW_RULES_FROM_LABEL} can be resolved here. Earlier REVIEW rows stay as they are.`,409);
  if(reason.length<10)fail('Write what was checked and why the duties are separate (at least 10 characters).');
  if(evidence.length<5)fail('Name the source checked: the original papers, their photos, the roster.');
  const client=await pool.connect();
  try{
   const actor=await vlbBatchActor(client,req.session);
   if(!actor.mis&&!isMisAdministrator(req.session))fail('Only MIS resolves a REVIEW row.',403);
   await client.query('BEGIN');
   const rows=await linkedCards(client,{books:body.books,scope:req.logBookScope});
   if(rows.length<2)fail('A REVIEW row needs at least two linked saved cards to check against each other.');
   await activeBookReader(client).query('SELECT id FROM mis_log_books WHERE id=ANY($1::bigint[]) FOR UPDATE',[rows.map(row=>row.id)]);
   const seen=body.revisions&&typeof body.revisions==='object'?body.revisions:{};
   const stale=rows.filter(row=>Number(seen[String(row.id)])!==Number(row.revision));
   if(stale.length)fail(`${stale.map(row=>row.book_no).join(', ')} changed since the check was opened. Run the check again.`,409);
   const problems=linkedCardProblems(rows);
   if(problems.length)fail('These duties cannot be marked valid: '+problems.join(' '));
   const at=new Date().toISOString(),cards=rows.map(row=>({id:String(row.id),bookNo:row.book_no,revision:row.revision}));
   const entry={outcome:'separate-duties-verified',reason,evidence,by:actor.login,at,cards};
   await client.query(`INSERT INTO mis_ot_review_resolutions(duty_key,duty_date,site_key,cards,outcome,reason,evidence,resolved_by,resolved_at,history)
    VALUES($1,$2::date,$3,$4::jsonb,$5,$6,$7,$8,$9,$10::jsonb)
    ON CONFLICT(duty_key) DO UPDATE SET cards=EXCLUDED.cards,outcome=EXCLUDED.outcome,reason=EXCLUDED.reason,evidence=EXCLUDED.evidence,resolved_by=EXCLUDED.resolved_by,
     resolved_at=EXCLUDED.resolved_at,history=mis_ot_review_resolutions.history||EXCLUDED.history`,
    [body.dutyKey,duty.date,canonicalSiteName(duty.siteKey)||duty.siteKey,JSON.stringify(cards),entry.outcome,reason,evidence,actor.login,at,JSON.stringify([entry])]);
   await client.query('COMMIT');
   res.json({dutyKey:body.dutyKey,...entry});
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}
 }));
 app.get('/api/reports/ot-review/resolutions',...protect,wrap(async(req,res)=>{
  const from=clean(req.query.from,10),to=clean(req.query.to,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to))fail('Choose the report dates.');
  res.set('Cache-Control','no-store').json({resolutions:await validResolutions(pool,{from,to,scope:req.logBookScope})});
 }));
 return {ensure};
}

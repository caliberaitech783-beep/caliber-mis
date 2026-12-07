// The list of reasons for a reading that does not continue from the previous card (shared/meter-gap.mjs).
// Everyone who enters cards reads it; only an MIS administrator changes it (owner, 7 Dec 2026: "Start list, editable").
import {isMisAdministrator} from '../../shared/mis-admin-access.mjs';
import {GAP_LIMIT,GAP_BOOKS_FROM,OTHER_REASON,GAP_REASON_MAX,cleanReasonList} from '../../shared/meter-gap.mjs';
import {readGapReasonList} from '../rules/meter-gap.mjs';

export function registerMeterGapReasons(app,{pool,access,ensureBooks}){
 const answer=async req=>({reasons:await readGapReasonList(pool),other:OTHER_REASON,limit:GAP_LIMIT,booksFrom:GAP_BOOKS_FROM,max:GAP_REASON_MAX,canEdit:isMisAdministrator(req.session)});
 app.get('/api/log-book-meter-gap-reasons',...access,async(req,res,next)=>{
  try{await ensureBooks();res.set('Cache-Control','private, no-store').json(await answer(req));}catch(error){next(error)}
 });
 app.put('/api/log-book-meter-gap-reasons',...access,async(req,res,next)=>{
  try{
   if(!isMisAdministrator(req.session))return res.status(403).json({error:'Only an MIS administrator can change the list of reasons.'});
   const sent=req.body?.reasons;
   if(!Array.isArray(sent)||!sent.length)return res.status(400).json({error:'Enter at least one reason.'});
   const {reasons,issue}=cleanReasonList(sent);
   if(issue)return res.status(400).json({error:issue});
   await ensureBooks();
   await pool.query('INSERT INTO mis_meter_gap_reasons(id,reasons,updated_by,updated_at) VALUES(1,$1::jsonb,$2,NOW()) ON CONFLICT(id) DO UPDATE SET reasons=EXCLUDED.reasons,updated_by=EXCLUDED.updated_by,updated_at=NOW()',[JSON.stringify(reasons),String(req.session?.login||'')]);
   res.json(await answer(req));
  }catch(error){next(error)}
 });
}

// Shift Chart (All Machines): the AI commentary of a shift (owner, 9 Dec 2026: "whenever we click a shift, we need AI
// commentary also"; shared/shift-chart-report.mjs).
//  POST /api/reports/shift-chart/commentary  {site,date,shift,digest,fresh}
//   digest: the figures of the shift as the caller's screen worked them out (shiftDigest). No card is read here.
//   Answer: {commentary,writtenAt,writtenBy,kept}. A commentary is kept by the SHA-256 of its digest: the same figures
//   get the kept one at no cost, changed figures (a card saved since) get a new one. fresh: write it again.
//  Allowed to a login with the Reports page (shared/mis-application-access.mjs, the rule for /api/report…).
import {createHash} from 'node:crypto';
import {COMMENTARY_PER_HOUR,commentaryIssue} from '../../shared/shift-chart-report.mjs';
import {shiftCommentatorFromEnvironment} from '../services/shift-chart-commentary.mjs';

export const SHIFT_CHART_COMMENTARY_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_shift_chart_commentary(digest_hash TEXT PRIMARY KEY,site TEXT NOT NULL,book_date TEXT NOT NULL,shift TEXT NOT NULL,
  commentary JSONB NOT NULL,model TEXT NOT NULL DEFAULT '',written_by TEXT NOT NULL DEFAULT '',written_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE INDEX IF NOT EXISTS mis_shift_chart_commentary_shift ON mis_shift_chart_commentary(site,book_date,shift);`;

const fail=(status,message)=>Object.assign(new Error(message),{status});
const clean=(value,max)=>String(value??'').replace(/\s+/g,' ').trim().slice(0,max);

export function createShiftChartCommentary({pool,now=()=>Date.now(),commentator=null}){
 let ready=commentator,schema=null;
 const ensure=()=>schema??=pool.query(SHIFT_CHART_COMMENTARY_SCHEMA).catch(error=>{schema=null;throw error;});
 // written: {login: [times]} of the commentaries newly written; writing: the ones on their way, by digest.
 const written=new Map(),writing=new Map();
 const shape=(row,kept)=>({commentary:row.commentary,writtenAt:new Date(row.written_at).toISOString(),writtenBy:row.written_by,kept});
 return {
  async commentary({session,site,date,shift,digest,fresh=false}){
   const issue=commentaryIssue({site,date,shift,digest});if(issue)throw fail(400,issue);
   await ensure();
   const hash=createHash('sha256').update(digest).digest('hex');
   if(!fresh){const {rows}=await pool.query('SELECT commentary,written_by,written_at FROM mis_shift_chart_commentary WHERE digest_hash=$1',[hash]);if(rows[0])return shape(rows[0],true);}
   // Two people opening the same shift together wait for one writing.
   if(writing.has(hash))return writing.get(hash);
   const login=clean(session?.login||session?.name,80).toLowerCase(),name=clean(session?.name||session?.login,80),hour=now()-3600000,times=(written.get(login)||[]).filter(at=>at>hour);
   if(times.length>=COMMENTARY_PER_HOUR)throw fail(429,`Up to ${COMMENTARY_PER_HOUR} new commentaries an hour for one login. The chart and the ranking are complete without it.`);
   written.set(login,[...times,now()]);
   const task=(async()=>{
    ready??=shiftCommentatorFromEnvironment();
    const writer=await ready,commentary=await writer.write({digest});
    const {rows}=await pool.query(`INSERT INTO mis_shift_chart_commentary(digest_hash,site,book_date,shift,commentary,model,written_by,written_at) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8)
      ON CONFLICT(digest_hash) DO UPDATE SET commentary=EXCLUDED.commentary,model=EXCLUDED.model,written_by=EXCLUDED.written_by,written_at=EXCLUDED.written_at
      RETURNING commentary,written_by,written_at`,[hash,clean(site,120),date,clean(shift,60),JSON.stringify(commentary),writer.model,name,new Date(now()).toISOString()]);
    return shape(rows[0],false);
   })().finally(()=>writing.delete(hash));
   writing.set(hash,task);
   return task;
  },
 };
}

export function registerShiftChartCommentary(app,{pool,protect,now,commentator=null}){
 const service=createShiftChartCommentary({pool,now,commentator});
 app.post('/api/reports/shift-chart/commentary',...protect,async(req,res,next)=>{
  try{
   const done=await service.commentary({session:req.session,site:req.body?.site,date:req.body?.date,shift:req.body?.shift,digest:req.body?.digest,fresh:req.body?.fresh===true});
   // The Audit Trail keeps who had a commentary written and for which shift, never its words or the figures. A kept one is a read.
   if(done.kept)req.audit=false;
   else{req.audit={eventType:'Integration',module:'Shift Chart (All Machines)',action:'Write AI commentary of a shift',targetType:'Shift',targetReference:`${clean(req.body?.site,120)} ${req.body?.date} ${clean(req.body?.shift,60)}`,details:{again:req.body?.fresh===true}};req.audit.changedFields=[];}
   res.set('Cache-Control','private, no-store').json(done);
  }catch(error){if(error.status){req.audit=false;return res.status(error.status).json({error:error.message});}next(error);}
 });
 return service;
}

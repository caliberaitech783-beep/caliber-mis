// GET /api/integrations/hr/attendance/batches?from=&to=   {batches:{<card number>:<batch name>}}
// The batch each card of the dates is in, for HR Pulse's "Trip card and logbook" page (owner, 12 Dec 2026: "in which
// batch his attendance is there"). The HR attendance feed names one batch per site, date and shift only, and a shift can
// have several; its duty lines carry the card numbers, so HR Pulse reads each person's batch from here. It is a small
// read of its own: the attendance feed, its day signatures and its kept answers are not touched.
import {activeBookReader} from '../../shared/active-log-books.mjs';

const DAY=86_400_000;
const validDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;

export async function readCardBatches(client,{from,to,sites=null}){
 const held=new Map();
 for(const table of ['mis_vlb_batch_entries','mis_dlb_batch_entries']){
  try{
   const {rows}=await activeBookReader(client).query(`SELECT l.book_no,b.name
    FROM ${table} e JOIN mis_vlb_batches b ON b.id=e.batch_id JOIN mis_log_books l ON l.id=e.logbook_id
    WHERE b.archived_at IS NULL AND b.deleted_at IS NULL AND l.deleted_at IS NULL AND l.book_date BETWEEN $1 AND $2
     AND ($3::text[] IS NULL OR l.site=ANY($3::text[]))
    ORDER BY l.book_no,b.id`,[from,to,sites]);
   for(const row of rows){
    if(!row.book_no||!row.name)continue;
    const names=held.get(row.book_no)||[];
    if(!names.includes(row.name))held.set(row.book_no,[...names,row.name]);
   }
  // A database from before the DLB log book has no table for its batches.
  }catch(error){if(table!=='mis_dlb_batch_entries'||error.code!=='42P01')throw error;}
 }
 return Object.fromEntries([...held].map(([card,names])=>[card,names.join('; ')]));
}

// guard: requireHrAttendance (sets req.logBookScope); filterSites: the log book site names of that scope.
export function registerHrCardBatches(app,{pool,guard,filterSites}){
 app.get('/api/integrations/hr/attendance/batches',guard,async(req,res,next)=>{
  const {from,to}=req.query;
  if(!validDay(from)||!validDay(to)||from>to||Date.parse(to)-Date.parse(from)>30*DAY)return res.status(400).json({error:'Choose up to 31 days.'});
  let client;
  try{
   client=await pool.connect();
   res.json({batches:await readCardBatches(client,{from,to,sites:await filterSites(client,req.logBookScope)})});
  }catch(error){next(error);}
  finally{client?.release();}
 });
}

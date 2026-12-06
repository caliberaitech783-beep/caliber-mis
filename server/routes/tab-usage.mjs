import {usageTarget,USAGE_WINDOWS} from '../../shared/tab-usage.mjs';

// Tab Usage (owner, 6 Dec 2026). One line a day for each tab or subtab, holding how many times it was opened: no name
// of a person and nothing of what was done on the page. The Audit Trail drops page openings (event type Activity), so
// before this nothing said which tab was in use.
const INDIA_TODAY=`(NOW() AT TIME ZONE 'Asia/Kolkata')::date`;

export async function initializeTabUsage(pool){
 await pool.query(`
  CREATE TABLE IF NOT EXISTS mis_tab_usage (
   day DATE NOT NULL, page TEXT NOT NULL, sub TEXT NOT NULL DEFAULT '',
   opens INTEGER NOT NULL DEFAULT 0, last_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
   PRIMARY KEY (day,page,sub)
  );
  INSERT INTO app_metadata (key,value) VALUES ('tab_usage_since',${INDIA_TODAY}::text) ON CONFLICT (key) DO NOTHING;
 `);
}

export function registerTabUsageRoutes(app,{pool,requireSession,requireAdministrator}){
 // The table is made on the first request, once; a failed try is tried again on the next request.
 let made=null;
 const ready=()=>made||(made=initializeTabUsage(pool).catch(error=>{made=null;throw error;}));
 // Every signed-in login reports the tab it opened. It answers nothing and is kept out of the Audit Trail.
 app.post('/api/tab-usage',requireSession,async(req,res,next)=>{
  try{
   req.audit=false;
   const {page,sub}=usageTarget(req.body?.page,req.body?.sub);
   if(page){await ready();await pool.query(`INSERT INTO mis_tab_usage (day,page,sub,opens,last_at) VALUES (${INDIA_TODAY},$1,$2,1,NOW())
    ON CONFLICT (day,page,sub) DO UPDATE SET opens=mis_tab_usage.opens+1,last_at=NOW()`,[page,sub]);}
   res.status(204).end();
  }catch(error){next(error);}
 });
 app.get('/api/tab-usage',requireSession,requireAdministrator,async(req,res,next)=>{
  try{
   await ready();
   const [{rows:[now]},{rows:days},{rows:last}]=await Promise.all([
    pool.query(`SELECT ${INDIA_TODAY}::text AS today,(SELECT value FROM app_metadata WHERE key='tab_usage_since') AS since`),
    pool.query(`SELECT day::text AS day,page,sub,opens FROM mis_tab_usage WHERE day>${INDIA_TODAY}-$1::int ORDER BY day,page,sub`,[USAGE_WINDOWS.at(-1)]),
    pool.query(`SELECT page,sub,MAX(day)::text AS day FROM mis_tab_usage GROUP BY page,sub`),
   ]);
   res.set('Cache-Control','no-store').json({today:now.today,since:now.since||now.today,days,last});
  }catch(error){next(error);}
 });
}

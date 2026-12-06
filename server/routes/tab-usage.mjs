import {usageTarget,innerItems,USAGE_WINDOWS} from '../../shared/tab-usage.mjs';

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
  CREATE TABLE IF NOT EXISTS mis_tab_usage_inner (
   day DATE NOT NULL, page TEXT NOT NULL, sub TEXT NOT NULL DEFAULT '', inner_name TEXT NOT NULL,
   opens INTEGER NOT NULL DEFAULT 0, last_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
   PRIMARY KEY (day,page,sub,inner_name)
  );
  CREATE TABLE IF NOT EXISTS mis_tab_usage_seen (
   page TEXT NOT NULL, sub TEXT NOT NULL DEFAULT '', inner_name TEXT NOT NULL,
   first_day DATE NOT NULL, last_day DATE NOT NULL,
   PRIMARY KEY (page,sub,inner_name)
  );
  INSERT INTO app_metadata (key,value) VALUES ('tab_usage_inner_since',${INDIA_TODAY}::text) ON CONFLICT (key) DO NOTHING;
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
   // The subtabs a page shows (owner, 6 Dec 2026): each is noted as shown today, and counted when it was opened.
   if(page&&Array.isArray(req.body?.inner)){
    const items=innerItems(req.body.inner);
    if(items.length){await ready();await pool.query(`WITH items AS (SELECT * FROM unnest($3::text[],$4::boolean[]) AS item(inner_name,opened)),
     shown AS (INSERT INTO mis_tab_usage_seen (page,sub,inner_name,first_day,last_day) SELECT $1,$2,inner_name,${INDIA_TODAY},${INDIA_TODAY} FROM items
      ON CONFLICT (page,sub,inner_name) DO UPDATE SET last_day=EXCLUDED.last_day)
     INSERT INTO mis_tab_usage_inner (day,page,sub,inner_name,opens,last_at) SELECT ${INDIA_TODAY},$1,$2,inner_name,1,NOW() FROM items WHERE opened
      ON CONFLICT (day,page,sub,inner_name) DO UPDATE SET opens=mis_tab_usage_inner.opens+1,last_at=NOW()`,[page,sub,items.map(item=>item.name),items.map(item=>item.opened)]);}
    return res.status(204).end();
   }
   if(page){await ready();await pool.query(`INSERT INTO mis_tab_usage (day,page,sub,opens,last_at) VALUES (${INDIA_TODAY},$1,$2,1,NOW())
    ON CONFLICT (day,page,sub) DO UPDATE SET opens=mis_tab_usage.opens+1,last_at=NOW()`,[page,sub]);}
   res.status(204).end();
  }catch(error){next(error);}
 });
 app.get('/api/tab-usage',requireSession,requireAdministrator,async(req,res,next)=>{
  try{
   await ready();
   const [{rows:[now]},{rows:days},{rows:last},{rows:innerDays},{rows:innerLast},{rows:seen}]=await Promise.all([
    pool.query(`SELECT ${INDIA_TODAY}::text AS today,(SELECT value FROM app_metadata WHERE key='tab_usage_since') AS since,
     (SELECT value FROM app_metadata WHERE key='tab_usage_inner_since') AS inner_since`),
    pool.query(`SELECT day::text AS day,page,sub,opens FROM mis_tab_usage WHERE day>${INDIA_TODAY}-$1::int ORDER BY day,page,sub`,[USAGE_WINDOWS.at(-1)]),
    pool.query(`SELECT page,sub,MAX(day)::text AS day FROM mis_tab_usage GROUP BY page,sub`),
    pool.query(`SELECT day::text AS day,page,sub,inner_name AS name,opens FROM mis_tab_usage_inner WHERE day>${INDIA_TODAY}-$1::int ORDER BY day,page,sub,inner_name`,[USAGE_WINDOWS.at(-1)]),
    pool.query(`SELECT page,sub,inner_name AS name,MAX(day)::text AS day FROM mis_tab_usage_inner GROUP BY page,sub,inner_name`),
    // A subtab no page has shown for 30 days is taken to be gone and leaves the list.
    pool.query(`SELECT page,sub,inner_name AS name FROM mis_tab_usage_seen WHERE last_day>${INDIA_TODAY}-$1::int ORDER BY page,sub,inner_name`,[USAGE_WINDOWS.at(-1)]),
   ]);
   res.set('Cache-Control','no-store').json({today:now.today,since:now.since||now.today,days,last,
    inner:{since:now.inner_since||now.today,days:innerDays,last:innerLast,seen}});
  }catch(error){next(error);}
 });
}

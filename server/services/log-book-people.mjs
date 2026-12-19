// Who and which vehicle each saved log book names, kept beside the card so the save checks can find the few cards of a
// person or a vehicle without reading every card of the date (17 Dec 2026, owner: "fix the slow batch open and card
// auto-save").
//
// Why a side table and not an index on the card: the live mis_log_books has row security, FORCEd for the owner
// (server/services/row-security.mjs). Under row security PostgreSQL may use only leakproof operators to search an index
// before the site policy is checked, and `data->>'employeeId'`, `upper(...)` and the array operators are not leakproof,
// so an expression index on the card is never searched (the earlier card-number indexes of scan-duplicates.mjs met the
// same wall). Measured on live on 18 Dec 2026, a quiet morning: "is this driver on a card of another site in this
// shift" read all 3,212 cards of the date (28,762 pages, 47 ms; 240 ms on average under load), and "does this card
// overlap another card of the vehicle or the driver" read the 3,992 cards of three days (40,895 pages, 67 ms; 166 ms
// under load). Both run on every card save and every scan entry check. Given the ids of the few cards that matter, the
// same questions read 2,847 and 3,605 pages, about 20 ms, most of it the shared filter of deleted batches.
//
// mis_log_book_people has no row security of its own and holds no card data: a card id, its date and a key. The checks
// only take card ids from it; the card itself is still read from mis_log_books with its row security and every one of
// the rule's own comparisons. So a key too many can never let a wrong card through, and a key may never be missing:
// - A trigger on mis_log_books rewrites the keys of every row written, whatever code path writes it.
// - The rows saved before the trigger are filled after it exists (creating the trigger waits for saves in progress).
// - The index is built only after the fill, and the checks use the table only once that index is valid and the trigger
//   is there. Until then they read the cards exactly as before.
// Keys: e:<employeeId>, c:<CALIBERID upper>, n:<employee number> of the driver / operator and of an ELB's second
// operator, a:<asset id>. Raw values as the rules' SQL compares them; an empty value names nobody and has no key (no
// caller ever asks for an empty one).

export const PEOPLE_TABLE='mis_log_book_people';
export const PEOPLE_INDEX='mis_log_book_people_key_date';
const PEOPLE_TRIGGER='mis_log_book_people_fill';
const PEOPLE_TRUNCATE_TRIGGER='mis_log_book_people_truncate';
// The employee number of a code as SQL, as server/rules/driver-one-site-per-shift.mjs writes it.
export const numberSql=field=>`regexp_replace(regexp_replace(upper(coalesce(${field},'')),'[[:space:]/-]','','g'),'^(CMPL|CMLL)?0*','')`;
export const PEOPLE_KEYS_FUNCTION=`CREATE OR REPLACE FUNCTION mis_log_book_people_keys(card jsonb, asset bigint)
 RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $people$
 SELECT COALESCE(array_agg(DISTINCT key ORDER BY key) FILTER (WHERE key IS NOT NULL),'{}'::text[]) FROM unnest(ARRAY[
  'e:'||NULLIF(card->>'employeeId',''),
  'c:'||NULLIF(upper(card->>'caliberId'),''),
  'n:'||NULLIF(${numberSql("card->>'caliberId'")},''),
  'e:'||NULLIF(card->'operatorSplit'->>'secondOperatorId',''),
  'c:'||NULLIF(upper(card->'operatorSplit'->>'secondOperatorCaliberId'),''),
  'n:'||NULLIF(${numberSql("card->'operatorSplit'->>'secondOperatorCaliberId'")},''),
  'a:'||asset::text]) AS key
$people$`;
export const PEOPLE_SCHEMA=`CREATE TABLE IF NOT EXISTS ${PEOPLE_TABLE}(logbook_id BIGINT NOT NULL,book_date DATE,key TEXT NOT NULL,PRIMARY KEY(logbook_id,key))`;
// Only live cards have keys: every check reads live cards only, and a card brought back gets its keys again.
// An autosave that changes neither the people, the vehicle, the date nor deleted / live writes nothing here.
export const PEOPLE_TRIGGER_FUNCTION=`CREATE OR REPLACE FUNCTION ${PEOPLE_TRIGGER}() RETURNS trigger LANGUAGE plpgsql AS $fill$
DECLARE wanted text[];
BEGIN
 IF TG_OP='UPDATE' AND NEW.id=OLD.id AND NEW.book_date IS NOT DISTINCT FROM OLD.book_date
  AND (NEW.deleted_at IS NULL)=(OLD.deleted_at IS NULL)
  AND mis_log_book_people_keys(NEW.data,NEW.asset_id)=mis_log_book_people_keys(OLD.data,OLD.asset_id) THEN RETURN NULL; END IF;
 IF TG_OP<>'INSERT' THEN DELETE FROM ${PEOPLE_TABLE} WHERE logbook_id=OLD.id; END IF;
 IF TG_OP<>'DELETE' AND NEW.deleted_at IS NULL THEN
  wanted:=mis_log_book_people_keys(NEW.data,NEW.asset_id);
  IF cardinality(wanted)>0 THEN
   INSERT INTO ${PEOPLE_TABLE}(logbook_id,book_date,key) SELECT NEW.id,NEW.book_date,k FROM unnest(wanted) AS k ON CONFLICT DO NOTHING;
  END IF;
 END IF;
 RETURN NULL;
END $fill$`;
export const PEOPLE_TRUNCATE_FUNCTION=`CREATE OR REPLACE FUNCTION ${PEOPLE_TRUNCATE_TRIGGER}() RETURNS trigger LANGUAGE plpgsql AS $empty$
BEGIN TRUNCATE ${PEOPLE_TABLE}; RETURN NULL; END $empty$`;
const FILL_SQL=`INSERT INTO ${PEOPLE_TABLE}(logbook_id,book_date,key)
 SELECT l.id,l.book_date,k FROM mis_log_books l CROSS JOIN LATERAL unnest(mis_log_book_people_keys(l.data,l.asset_id)) AS k
 WHERE l.id>$1 AND l.id<=$2 AND l.deleted_at IS NULL ON CONFLICT DO NOTHING`;

// Ready: the trigger is on mis_log_books and the index is valid. Never fails (it is asked inside a card save's
// transaction, where an error would abort the save), whatever tables the database has.
export const PEOPLE_READY_SQL=`SELECT EXISTS(SELECT 1 FROM pg_class c JOIN pg_index i ON i.indexrelid=c.oid WHERE c.relname='${PEOPLE_INDEX}' AND i.indisvalid)
 AND EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgname='${PEOPLE_TRIGGER}' AND t.tgrelid=to_regclass('mis_log_books') AND t.tgenabled<>'D') AS ready`;
const READY_RECHECK_MS=60000;
const readiness={ready:false,checkedAt:0};
/** Whether the save checks may take card ids from mis_log_book_people. Asked at most once a minute until it is ready. */
export async function peopleKeysReady(client){
 if(readiness.ready)return true;
 const at=Date.now();
 if(at-readiness.checkedAt<READY_RECHECK_MS)return false;
 readiness.checkedAt=at;
 try{readiness.ready=(await client.query(PEOPLE_READY_SQL)).rows?.[0]?.ready===true;}catch{readiness.ready=false;}
 return readiness.ready;
}
/** Tests: forget what was learnt, or set it. */
export function resetPeopleKeysReady(ready=false){readiness.ready=ready;readiness.checkedAt=ready?Date.now():0;}

const PEOPLE_LOCK=709224191;
const state={state:'not-started'};
export const logBookPeopleState=()=>({...state});
const changedRows=result=>Number(result?.rowCount??result?.affectedRows??0);
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const INDEX_STATE_SQL='SELECT i.indisvalid AS valid FROM pg_class c JOIN pg_index i ON i.indexrelid=c.oid WHERE c.relname=$1';

/**
 * Makes the table, the trigger and the index, and fills the cards saved before the trigger. Run by the app server at
 * start; every slot and instance may start it, only the one holding PEOPLE_LOCK changes anything. Answers 'busy' when
 * another server is at it or the table lock was not given within 5 s (try again later), true when it built, false when
 * everything was already there. /api/health shows the outcome.
 */
export async function ensureLogBookPeople(pool,{log=console,now=()=>Date.now(),fillRows=2000,fillPauseMs=100}={}){
 const client=typeof pool.connect==='function'?await pool.connect():pool;
 let locked=false;
 const mark=(name,extra={})=>Object.assign(state,{state:name,...extra,checkedAt:new Date(now()).toISOString()});
 try{
  const index=async()=>(await client.query(INDEX_STATE_SQL,[PEOPLE_INDEX])).rows[0];
  const ready=async()=>(await client.query(PEOPLE_READY_SQL)).rows?.[0]?.ready===true;
  if(await ready()){mark('valid');readiness.ready=true;return false;}
  locked=(await client.query('SELECT pg_try_advisory_lock($1) AS locked',[PEOPLE_LOCK])).rows[0].locked;
  if(!locked){mark('building-elsewhere');return 'busy';}
  if(await ready()){mark('valid');readiness.ready=true;return false;}
  const started=now();
  mark('preparing',{startedAt:new Date(started).toISOString()});
  await client.query(PEOPLE_KEYS_FUNCTION);
  await client.query(PEOPLE_SCHEMA);
  await client.query(PEOPLE_TRIGGER_FUNCTION);
  await client.query(PEOPLE_TRUNCATE_FUNCTION);
  const triggers=(await client.query("SELECT tgname FROM pg_trigger WHERE tgrelid='mis_log_books'::regclass AND tgname=ANY($1::text[])",[[PEOPLE_TRIGGER,PEOPLE_TRUNCATE_TRIGGER]])).rows.map(row=>row.tgname);
  if(triggers.length<2){
   // A trigger takes a short lock on the whole table. It waits at most 5 s for it, so card saves never queue behind a
   // long read; the server tries again 10 minutes later.
   try{
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout='5s'");
    if(!triggers.includes(PEOPLE_TRIGGER))await client.query(`CREATE TRIGGER ${PEOPLE_TRIGGER} AFTER INSERT OR UPDATE OR DELETE ON mis_log_books FOR EACH ROW EXECUTE FUNCTION ${PEOPLE_TRIGGER}()`);
    if(!triggers.includes(PEOPLE_TRUNCATE_TRIGGER))await client.query(`CREATE TRIGGER ${PEOPLE_TRUNCATE_TRIGGER} AFTER TRUNCATE ON mis_log_books FOR EACH STATEMENT EXECUTE FUNCTION ${PEOPLE_TRUNCATE_TRIGGER}()`);
    await client.query('COMMIT');
   }catch(error){
    await client.query('ROLLBACK').catch(()=>{});
    if(error?.code==='55P03'){mark('waiting-for-table-lock');return 'busy';}
    throw error;
   }
  }
  // Fill the cards saved before the trigger, a few thousand ids at a time with a pause between, so saves and reads keep
  // going. A key already there is kept (ON CONFLICT), so a fill that stopped half way simply runs again. Every id above
  // lastId was written after the trigger existed and got its keys from it.
  const lastId=Number((await client.query('SELECT COALESCE(max(id),0)::bigint AS last FROM mis_log_books')).rows[0].last);
  let filled=0;
  mark('filling',{filled,filledUpTo:0,lastId});
  for(let from=0;from<lastId;from+=fillRows){
   filled+=changedRows(await client.query(FILL_SQL,[from,from+fillRows]));
   Object.assign(state,{filled,filledUpTo:Math.min(from+fillRows,lastId)});
   if(fillPauseMs)await pause(fillPauseMs);
  }
  mark('building',{filled,filledUpTo:lastId,lastId});
  const existing=await index();
  if(existing&&!existing.valid)await client.query(`DROP INDEX CONCURRENTLY IF EXISTS ${PEOPLE_INDEX}`);
  await client.query(`CREATE INDEX CONCURRENTLY IF NOT EXISTS ${PEOPLE_INDEX} ON ${PEOPLE_TABLE}(key,book_date)`);
  await client.query(`ANALYZE ${PEOPLE_TABLE}`);
  state.buildMs=now()-started;
  log.log?.(`Log book people keys built in ${state.buildMs} ms (${filled} keys filled).`);
  readiness.ready=await ready();
  delete state.error;
  mark(readiness.ready?'valid':'not-ready');
  return true;
 }catch(error){
  mark('failed',{error:String(error?.message||error).slice(0,200)});
  throw error;
 }finally{
  if(locked)await client.query('SELECT pg_advisory_unlock($1)',[PEOPLE_LOCK]).catch(()=>{});
  if(client!==pool)client.release?.();
 }
}

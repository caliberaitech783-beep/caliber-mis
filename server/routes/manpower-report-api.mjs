import {activeBookReader} from '../../shared/active-log-books.mjs';
import {waitForRegister} from '../services/register-wait.mjs';
import {promisify} from 'node:util';
import {gzip} from 'node:zlib';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {manpowerFilters,buildManpowerReport,attendanceWindows,MANPOWER_VIEWS,lockedSiteDays,nextReportDate,otHistoryWindows,otHistorySummary,otYearWindows,otDriverTally,OT_HISTORY_DAYS,ATTENDANCE_WINDOW_DAYS,clockMark} from '../rules/manpower-report.mjs';
import {vlbRecordShift} from '../../shared/vlb-batch-format.mjs';
import {createKeptPieces} from '../services/report-kept.mjs';
import {codeVersion} from '../services/report-rules-version.mjs';
import {reportPrebuildEnabled} from '../services/report-pieces.mjs';
import {siteAllowed,requireLogBookSite} from '../../shared/log-book-access.mjs';
import {sharedLogBookSites} from '../services/log-book-site-list.mjs';
import {directLane,reportKey} from '../services/report-lane.mjs';
import {sheetCut} from '../../shared/site-sheet-cut.mjs';
import {sheetLoginCut} from '../rules/site-sheet-login.mjs';
import {OT_STEP_FIELDS} from '../../shared/ot-steps.mjs';
import {OTHER_SITE_PEOPLE_FIELDS} from '../../shared/other-site-duties.mjs';
import {hrDeputations} from '../../shared/hr-deputations.mjs';
import {withoutRowSecurityRequest} from '../services/row-security.mjs';
import {SHEET_MAX_PEOPLE} from '../../shared/attendance-sheet-check.mjs';
import {buildReportInWorker} from '../services/report-build-pool.mjs';
import {requireHrAttendance} from './hr-attendance-access.mjs';
import {readHrAbsences,readHrTimes} from './hr-attendance-change.mjs';
import {createAttendancePunches,punchKeysBetween} from '../services/attendance-punches.mjs';
import {sheetWeekMark} from '../rules/site-sheet-week.mjs';
import {createHrEmployeeSync} from '../services/hr-employee-sync.mjs';
import {attendanceAnswerCache,attendanceReadyAnswers,attendanceDayPieces,attendanceWeekPeople,otDayCards,OT_DAY_KEEP_MS,fingerprint,ATTENDANCE_WEEK_KEEP_MS,ATTENDANCE_RECENT_KEEP_MS,ATTENDANCE_DAY_KEEP_MS,ATTENDANCE_PEOPLE_KEEP_MS} from '../services/attendance-answer-cache.mjs';
import {attendanceReadTimes,otWeekReadTimes} from '../services/attendance-read-times.mjs';
import {HISTORY_CARD_FIELDS,ATTENDANCE_CARD_FIELDS,ATTENDANCE_BATCH_COLUMNS,attendanceDayStoreEnabled,cardSignatures,lockedDayCards,lockedSignedDays,dayCardBatchesText} from '../services/attendance-day-store.mjs';

// The version of the code whose output is kept in mis_report_kept (review, 4 Dec 2026): the worker's build code with every
// file it imports, this route (the card reads it slims, the cutting of pieces) and the card reads of attendance-day-store.mjs.
// What a key holds as data (punches, HR changes, the masters) changes the key by itself.
export const MANPOWER_RULES=codeVersion({follow:[new URL('../services/report-builds.mjs',import.meta.url)],
 plain:[import.meta.url,new URL('../services/attendance-day-store.mjs',import.meta.url)],root:new URL('../../',import.meta.url)});
const todayIst=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
// Slim read for OT look-backs: only the card fields that decide a duty, from all three log books.
// withBatches adds each card's batches (for the Source batches column and the batch filter).
const REPORT_BATCH_LINKS=`(SELECT batch_id,logbook_id FROM mis_vlb_batch_entries UNION SELECT batch_id,logbook_id FROM mis_elb_batch_entries UNION SELECT batch_id,logbook_id FROM mis_dlb_batch_entries)`;
// The log books an OT read takes (owner, 17 Dec 2026: Drill OT in OT & Multiple Duties): VLB, ELB, LMV and DLB, the same
// cards the attendance reads and the card signatures hold. The other Manpower views keep to VLB, ELB and LMV.
const REPORT_BOOK_TYPES="'vehicle','equipment','lmv'",OT_BOOK_TYPES=REPORT_BOOK_TYPES+",'dlb'";
const CARD_BATCHES=`COALESCE((SELECT jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'closed_at',b.closed_at))
     FROM ${REPORT_BATCH_LINKS} e JOIN mis_vlb_batches b ON b.id=e.batch_id
     WHERE e.logbook_id=l.id AND b.archived_at IS NULL AND b.deleted_at IS NULL),'[]'::jsonb)`;
// Batch deletion marks the VLB cards deleted. ELB cards can still be saved under that deleted parent.
const REPORT_CARD_VISIBLE=`l.deleted_at IS NULL AND NOT EXISTS (
 SELECT 1 FROM mis_elb_batch_entries e JOIN mis_vlb_batches b ON b.id=e.batch_id
 WHERE l.book_type='equipment' AND e.logbook_id=l.id AND b.deleted_at IS NOT NULL)`;
// Older LMV saves resolve their parent by site, duty date and shift, without storing a parent ID.
// Use the batch's lifetime so cards saved for a later replacement at the same scope stay visible.
export async function deletedLmvReportCards(client,{contextFrom,contextTo},sites){
 const {rows}=await client.query(`SELECT DISTINCT l.id::text,l.book_date::text AS date,l.site,
  l.data->>'batchId' AS parent_id,l.data->>'bookShiftCode' AS "bookShiftCode",l.data->>'cardShift' AS "cardShift",
  l.data->>'shiftName' AS "shiftName",b.site AS batch_site,b.shift AS batch_shift
  FROM mis_vlb_batches b JOIN mis_log_books l ON l.book_date=b.book_date
  WHERE b.deleted_at IS NOT NULL AND b.book_date BETWEEN $1 AND $2
   AND l.book_type='lmv' AND l.deleted_at IS NULL AND ($3::text[] IS NULL OR l.site=ANY($3::text[]))
   AND CASE WHEN NULLIF(l.data->>'batchId','') IS NOT NULL THEN b.id::text=l.data->>'batchId'
            ELSE l.created_at BETWEEN b.created_at AND b.deleted_at END
  ORDER BY date,id`,[contextFrom,contextTo,sites]);
 return rows.filter(row=>row.parent_id||(canonicalSiteName(row.site)===canonicalSiteName(row.batch_site)&&vlbRecordShift(row)===row.batch_shift));
}
export async function slimCards(client,range,sites,fields=HISTORY_CARD_FIELDS,{withBatches=false,asText=false,drill=false,tooLarge='Earlier duty history is too large to read for this selection. Open one site and try again.'}={}){
 const sql=`SELECT l.id${asText?'::text AS id':''},l.book_no,l.book_type,l.book_date::text${asText?' AS book_date':''},l.site,l.asset_id${asText?'::text AS asset_id':''},
  (SELECT COALESCE(jsonb_object_agg(field.key,field.value),'{}'::jsonb) FROM jsonb_each(l.data) AS field WHERE field.key=ANY($4::text[])) AS data,
  ${withBatches?CARD_BATCHES:"'[]'::jsonb"} AS batches
  FROM mis_log_books l WHERE l.book_type IN (${drill?OT_BOOK_TYPES:REPORT_BOOK_TYPES}) AND ${REPORT_CARD_VISIBLE} AND l.book_date>=DATE '2026-11-01'
  AND l.book_date BETWEEN $1 AND $2 AND ($3::text[] IS NULL OR l.site=ANY($3::text[]))
  ORDER BY l.book_date,l.id LIMIT 50001`;
 // Keep large card JSON opaque on the HTTP thread. Parsing and stringifying
 // tens of thousands of trip grids here stalled every request during reports.
 const {rows}=await activeBookReader(client).query(asText?`SELECT count(*)::int AS card_count,COALESCE(json_agg(c ORDER BY c.book_date,c.id::bigint),'[]'::json)::text AS cards_json FROM (${sql}) c`:sql,[range.contextFrom,range.contextTo,sites,fields]);
 if((asText?rows[0].card_count:rows.length)>50000)throw Object.assign(new Error(tooLarge),{status:400});
 return asText?rows[0].cards_json:rows;
}
// The full report also shows a card's remark (Manpower by Category list).
const REPORT_CARD_FIELDS=[...ATTENDANCE_CARD_FIELDS,'remark'];
export const MASTER_NAMES=['Equipment master','Shift Master','Employee master','ERP Employee master','C-Dir Employee master','Users & employees'];
// The master fields the report builds read (traced 4 Dec 2026 through server/rules/manpower-report.mjs identityIndex,
// shared/employee-identity.mjs, shared/equipment-door.mjs, shared/equipment-kind.mjs, shared/surface-miner-hmr.mjs and
// fleetAssetKind / assetIdentity in server/rules/fleet-reconciliation.mjs). A line's id and its list (sourceMaster) come from
// the row itself. The Shift Master is read whole. A field a build starts to read must be added here: otherwise, after an edit
// of other fields only, every read would build from the text read before that edit, and a kept piece would stay. The test
// "a master field outside the report lists changes no answer" scrambles all the others. REPORT_PREBUILD=0 reads every edit.
export const REPORT_EMPLOYEE_FIELDS=['trialId','caliberId','employeeId','caliberCode','empId','employeeCode','idNo','erpEmployeeCode','empCode','code',
 'name','employee','login','currentDesignationName','designationName','designation'];
export const REPORT_ASSET_FIELDS=['door','doorNo','lmvDoor','reg','registration','registrationNumber','chassisNo','chassis','manufacturerSerialNo','engineNo',
 'equipmentName','equipment','name','model','modelNo','modelName','itemName','group','equipmentGroup','category','equipmentCategory','kind','lmv',
 'make','makeName','currentLocation','site','location','sourceMissing'];
// One hash per list (4 Dec 2026). HR Pulse's minute copy (hr-employee-minute-copy.mjs) writes hrCopiedAt and a new
// employeeMasterRevision on every person it copies, so a key made of the whole text changed with every HR edit and no kept
// OT or register piece was found again. Each line here is its row id and only the fields above, as canonical jsonb text
// (Shift Master: the whole line), joined in id order. Param: [MASTER_NAMES]; rows {master_name, hash} in a fixed order.
// Each field is its jsonb text, or '' when the line lacks it (no jsonb text is empty, so a missing field and a null differ),
// separated by chr(31), which jsonb text always writes escaped.
// Each line is fetched once: a line over about 2 KB is stored apart from its row (TOAST), and every record_data->'field'
// fetched it again (16 times an employee line). record_data||'{}' hands back one fetched copy (OFFSET 0 keeps it a step of
// its own), and the fields are picked from that. Measured on 21,000 generated employee lines of about 2.5 KB, as on live:
// 670 ms, against 1,400 ms picking from the stored line and 1,130 ms for the whole text read on the same machine
// (live adds sending that text, 3 to 10 s). On lines of 900 bytes: 100 ms.
const fieldTexts=fields=>fields.map(field=>{
 if(!/^[A-Za-z]+$/.test(field))throw new Error('master field name '+field+' cannot go into the key query');
 return `COALESCE((line->'${field}')::text,'')`;
}).join('||chr(31)||');
export const MASTERS_KEY_SQL=`SELECT master_name,md5(string_agg(id::text||':'||CASE
  WHEN master_name='Shift Master' OR jsonb_typeof(line) IS DISTINCT FROM 'object' THEN COALESCE(line::text,'null')
  WHEN master_name='Equipment master' THEN ${fieldTexts(REPORT_ASSET_FIELDS)}
  ELSE ${fieldTexts(REPORT_EMPLOYEE_FIELDS)} END,E'\\n' ORDER BY id)) AS hash
 FROM (SELECT id,master_name,record_data||'{}'::jsonb AS line FROM master_records WHERE master_name=ANY($1::text[]) OFFSET 0) lines
 GROUP BY master_name ORDER BY master_name COLLATE "C"`;
export async function reportMasters(client){
 const masters=(await client.query("SELECT id,master_name,record_data FROM master_records WHERE master_name=ANY($1::text[]) ORDER BY id",[MASTER_NAMES])).rows;
 const fromMaster=names=>masters.filter(r=>names.includes(r.master_name)).map(r=>({...r.record_data,id:String(r.id)}));
 // sourceMaster: Employee Master decides an ambiguous ID before the other lists (identityIndex in the report rules).
 const employees=masters.filter(r=>MASTER_NAMES.slice(2).includes(r.master_name)).map(r=>({...r.record_data,id:String(r.id),sourceMaster:r.master_name}));
 return {assets:fromMaster(['Equipment master']),employees,shifts:fromMaster(['Shift Master'])};
}
// The same masters as one JSON text for a report worker, built by Postgres (24 Nov 2026): the Employee master alone is about
// 21,000 lines, and unpacking it on every attendance read held the main thread. Each line is its record with id = the row
// id as text, as reportMasters gives it. The Shift Master is also read as rows: the main thread needs it for the locked days.
const MASTER_LINES=`COALESCE(json_agg(record_data||jsonb_build_object('id',id::text) ORDER BY id) FILTER (WHERE master_name=ANY($1::text[])),'[]'::json)`;
// Employee lines also name their list (sourceMaster), as in reportMasters: the report rules let Employee Master decide an ambiguous ID.
const EMPLOYEE_LINES=`COALESCE(json_agg(record_data||jsonb_build_object('id',id::text,'sourceMaster',master_name) ORDER BY id) FILTER (WHERE master_name=ANY($1::text[])),'[]'::json)`;
export async function reportMastersText(client){
 const {rows:[row]}=await activeBookReader(client).query(`SELECT json_build_object('assets',${MASTER_LINES.replace('$1','$2')},'employees',${EMPLOYEE_LINES.replace('$1','$3')},'shifts',${MASTER_LINES.replace('$1','$4')})::text AS masters
  FROM master_records WHERE master_name=ANY($1::text[])`,[MASTER_NAMES,['Equipment master'],MASTER_NAMES.slice(2),['Shift Master']]);
 const shifts=(await client.query("SELECT id,record_data FROM master_records WHERE master_name='Shift Master' ORDER BY id")).rows.map(r=>({...r.record_data,id:String(r.id)}));
 return {shifts,mastersJson:row?.masters||'{"assets":[],"employees":[],"shifts":[]}'};
}

// Built days of the HR feed (owner, 28 Nov 2026: "Yes, build it"; server/rules/attendance-read.mjs, sliceAttendanceDay).
// HR Pulse's roster asks one day at a time, each with the day before and after, so a month built the work of 84 days.
// Every read of the HR feed is now put together from one piece per date. A piece is kept by a key made of everything its
// lines come from (the cards and batches of its date and the day on either side, its zero-trip entries, punches, HR
// changes, the masters and the sites), so it is used again only while all of that is unchanged, by whichever read needs
// that date: the roster's day reads, the saved-days check (only=days) and the nightly check.
// A read builds only the dates it does not find. When the dates missing are the last of a short read, it builds on ahead
// to HR_BUILD_DAYS dates in all (the size of one read's build before), so the roster's next two days find theirs ready
// and a read never builds more than it did. Two reads that need the same date at the same moment share one build.
export const HR_BUILD_DAYS=3,HR_AHEAD_MAX_ASK=7;
// The key of one date's piece. Every list goes in in one fixed order, whatever order the database gave it in.
// 29 Nov 2026, measured on live an hour after the pieces went out: every read still built all three of its dates
// ("found 0, built 3"; 9 pieces kept, 0 found again). The sites and the signed days were put into the key in the order the
// database returned them, and it returns them in another order for another range of dates (those two queries have no
// ORDER BY), so the same date had a different key in each read. No figure was wrong; the dates were only built again.
// The tests used a made-up database that always answers in one order, which is why they did not see it; the test of this
// function and the route test with a database that answers in a changing order are there for that now.
const inOrder=list=>list.map(item=>typeof item==='string'?item:JSON.stringify(item)).sort();
// clock: the date's clock mark (clockMark), so a piece of yesterday or today is used only until one of its shifts ends.
export const hrDayKey=({sites,range,mastersKey,siteNames,batches,signed,entries,punched,changes,clock=[]})=>
 fingerprint('attendance-day',sites??null,range,mastersKey,inOrder(siteNames),inOrder(batches),inOrder(signed.map(d=>[d.site,d.date,d.signature])),inOrder(entries),inOrder(punched),inOrder(changes),clock);
// The master lists kept until one of them changes (28 Nov 2026, owner: "plz make the MIS read faster also").
// Every Attendance read asked the database to write all six lists out again (the Employee master alone is about 21,000
// lines), also when the answer was already kept: measured on live, 3 to 5 seconds went before a kept answer was sent.
// Now the read first asks one small question: how many lines the lists hold, and a mark made of every line's id and the
// number of the change that last wrote it (xmin, which PostgreSQL gives every line and moves on every insert and update).
// While the count and the mark are the same, the lists are the same lines unchanged, and the text read before is used.
// Any line added, edited or removed gives a new mark, and the lists are read again. The question is asked inside the
// read's own snapshot, so the text always matches what that read would have read itself.
export const MASTERS_MARK_SQL=`SELECT count(*)::int AS n,md5(COALESCE(string_agg(id::text||':'||xmin::text,',' ORDER BY id),'')) AS mark
 FROM master_records WHERE master_name=ANY($1::text[])`;
// 4 Dec 2026: when the mark moves, the list hashes (MASTERS_KEY_SQL) are asked next, in the same snapshot. If they are the
// same, only fields the reports do not read changed (HR's copy marks, contacts, passwords): the held text, shifts and key are
// used, and the text is not read. If they moved, the text is read again and the key is made from the hashes, so it stays the
// same across servers and restarts while the read fields are unchanged. A database that gives no hashes keys by the text.
// changed: the lists whose hash moved ([] when kept). stats(): marks moved, of them with the same key, text reads, last change.
// narrow:false (REPORT_PREBUILD=0, the way back if a list ever misses a field the reports read): the hashes are not asked,
// every mark move reads the text again and the key is the text's fingerprint, as before 4 Dec 2026.
// 6 Dec 2026: the key in two parts as well, for the register's weeks (server/rules/attendance-week-people.mjs). peopleKey is
// the four employee lists, restKey the Equipment master and the Shift Master. A week is keyed by restKey and by the people
// it names, so an edit of anybody else in the employee lists leaves it kept. Both are given only when the database gives
// the list hashes; without them (and with REPORT_PREBUILD=0) a week is keyed by mastersKey, as before.
export const EMPLOYEE_LISTS=MASTER_NAMES.slice(2);
const partKey=(name,hashes,lists)=>fingerprint(name,lists.map(list=>[list,hashes[list]??null]));
const listHashes=(rows,lines)=>{
 if(!Array.isArray(rows)||!rows.every(r=>typeof r?.master_name==='string'&&/^[0-9a-f]{32}$/.test(r?.hash??'')))return null;
 // A database that answers the mark but not the hash question gives no rows although the mark counts lines.
 return rows.length||!lines?Object.fromEntries(rows.map(r=>[r.master_name,r.hash])):null;
};
export function createKeptMasters({read=reportMastersText,narrow=true}={}){
 let held=null;
 const stats={marks:0,sameKey:0,reads:0,lastChange:null};
 const keep=async client=>{
  const row=(await activeBookReader(client).query(MASTERS_MARK_SQL,[MASTER_NAMES])).rows[0];
  // No mark (a database that does not answer the question): read every time, as before.
  const mark=row&&typeof row.mark==='string'&&row.mark?row.n+':'+row.mark:'';
  if(mark&&held?.mark===mark)return {...held.value,kept:true,changed:[]};
  if(mark)stats.marks++;
  const hashes=mark&&narrow?listHashes((await activeBookReader(client).query(MASTERS_KEY_SQL,[MASTER_NAMES])).rows,Number(row.n)>0):null;
  const hashKey=hashes?fingerprint('masters',Object.entries(hashes).sort(([a],[b])=>a<b?-1:a>b?1:0)):null;
  if(hashKey&&held?.hashKey===hashKey){stats.sameKey++;held.mark=mark;return {...held.value,kept:true,changed:[]};}
  const {shifts,mastersJson}=await read(client),value={shifts,mastersJson,mastersKey:hashKey??fingerprint(mastersJson),
   ...(hashes?{peopleKey:partKey('masters-people',hashes,EMPLOYEE_LISTS),restKey:partKey('masters-rest',hashes,MASTER_NAMES.slice(0,2))}:{})};
  stats.reads++;
  const changed=held?.hashes&&hashes?[...new Set([...Object.keys(held.hashes),...Object.keys(hashes)])].filter(name=>held.hashes[name]!==hashes[name]).sort():[];
  if(changed.length)stats.lastChange={at:new Date().toISOString(),lists:changed};
  held=mark?{mark,hashKey,hashes,value}:null;
  return {...value,kept:false,changed};
 };
 keep.stats=()=>({...stats});
 return keep;
}

// OT & Multiple Duties kept date by date (29 Nov 2026).
//
// Measured on live that morning: dashboard Sr 3 for 1 to 29 Nov of every site took 240 s on the server, and Azure ends any
// request at 230 s, so the page got an empty answer ("Unexpected end of JSON input"). Every open read and built every week
// of the month again. The read then kept its finished weeks, and that afternoon packed them (server/rules/packed-json.mjs).
// Measured again the same afternoon: a second open of the month still took 72 s against 93 s, with two of its four
// finished weeks found. A kept week was one text for every site and seven dates, thrown away when one card of nine days
// was saved or corrected at any site or one batch was locked again; sites were scanning the cards of 27 and 28 Nov all day.
// Now every date is kept as its own piece (server/rules/manpower-week.mjs, sliceOtDay), packed, by a key made of
// everything its lines come from: the login's sites and the sites read, the date and the filters, the masters, and of the
// date and the day on either side: the batches, the fingerprint of every saved site-day (count, ids and revisions of its
// cards, with its batches' lock counts), the batches each of those cards sits in (CARD_BATCH_MARKS_SQL) and what HR Pulse
// marked absent; and the date's own zero-trip entries. A card saved or edited, a batch locked, reopened or renamed, a card
// moved to another batch builds the three dates beside it again; a master changed builds every date again.
// Dates that are missing and lie next to each other are built together, at most a week at a time, each build with a day
// on either side; their cards come from the kept site-days below, so only the site-days that changed are read.
// 4 Dec 2026 (Stage 2 of "every report ready at 4 a.m."): yesterday and today were never kept, because a build looks at the
// clock (a shift with no batch turns from "not due" to missing when its Shift Master time ends). Their key now holds the
// date's clock mark (clockMark in server/rules/manpower-report.mjs) and the build is given the read's time, so they are kept
// too, until one of their shifts ends. The dates and the site-days' cards are also kept in the database (mis_report_kept,
// server/services/report-kept.mjs): after a release, or on the other server, they are read from there, not built.
export const OT_DATE_KEEP_MS=3*60*60_000;
export const CARD_BATCH_MARKS_SQL=`SELECT l.site,l.book_date::text AS date,
 md5(string_agg(e.logbook_id::text||':'||b.id::text||':'||COALESCE(b.closed_at::text,'')||':'||md5(COALESCE(b.name::text,'')),',' ORDER BY e.logbook_id,b.id)) AS mark
 FROM mis_log_books l JOIN ${REPORT_BATCH_LINKS} e ON e.logbook_id=l.id JOIN mis_vlb_batches b ON b.id=e.batch_id
 WHERE l.book_type IN (${OT_BOOK_TYPES}) AND ${REPORT_CARD_VISIBLE} AND l.book_date>=DATE '2026-11-01' AND l.book_date BETWEEN $1 AND $2
 AND ($3::text[] IS NULL OR l.site=ANY($3::text[])) AND b.archived_at IS NULL AND b.deleted_at IS NULL
 GROUP BY l.site,l.book_date`;
// The weeks of an OT read: whole weeks up to the day before keepBefore (those can be kept), then the days from keepBefore.
// The cards of the listed site-days (card site as written) with their batches, one JSON text per site-day: the same lines
// slimCards gives with asText and withBatches, so a week can be put together from kept site-days and the changed ones.
export const OT_DAY_CARDS_SQL=`SELECT c.site,c.book_date AS date,count(*)::int AS n,json_agg(c ORDER BY c.id::bigint)::text AS cards FROM (
 SELECT l.id::text AS id,l.book_no,l.book_type,l.book_date::text AS book_date,l.site,l.asset_id::text AS asset_id,
  (SELECT COALESCE(jsonb_object_agg(field.key,field.value),'{}'::jsonb) FROM jsonb_each(l.data) AS field WHERE field.key=ANY($5::text[])) AS data,
  ${CARD_BATCHES} AS batches
  FROM mis_log_books l WHERE l.book_type IN (${OT_BOOK_TYPES}) AND ${REPORT_CARD_VISIBLE} AND l.book_date>=DATE '2026-11-01'
  AND l.book_date BETWEEN $3 AND $4 AND (l.site,l.book_date) IN (SELECT want.site,want.book_date FROM unnest($1::text[],$2::date[]) AS want(site,book_date))
 ) c GROUP BY c.site,c.book_date`;
const gzipAsync=promisify(gzip);
// The packed cards of a week's site-days (days: cardSignatures lines): kept site-days from the store, the rest read in one
// query and kept. A site-day is used again only while its card fingerprint and its batch links (marks) are the same. Packing
// runs off the main thread (zlib's own threads); the report worker unpacks.
export const otDayKey=(day,mark,fields)=>fingerprint('ot-day-cards',day.site,day.date,day.signature,mark||'',fields);
// A store that keeps its pieces in the database too (createKeptPieces) is asked for the site-days it does not hold first;
// a site-day's piece is written with its card site, so only a login that may see that site reads it.
export const otDaySlot=(day,fields)=>fingerprint('ot-day-cards-slot',day.site,day.date,fields);
export async function otWeekCards(client,days,{store,marks,fields=ATTENDANCE_CARD_FIELDS,keepMs=OT_DAY_KEEP_MS,tooLarge='One week of saved cards is too large to read. Open one site and try again.'}){
 const keyOf=day=>otDayKey(day,marks.get(day.site+'\u0000'+day.date),fields),pieces=new Map(),missing=[];
 if(store.load)await store.load(client,days.map(keyOf));
 for(const day of days){const kept=store.get(keyOf(day));if(kept)pieces.set(day,kept);else missing.push(day);}
 if(missing.length){
  const dates=missing.map(d=>d.date).sort();
  const {rows}=await activeBookReader(client).query(OT_DAY_CARDS_SQL,[missing.map(d=>d.site),missing.map(d=>d.date),dates[0],dates.at(-1),fields]);
  if(rows.reduce((n,r)=>n+r.n,0)>50000)throw Object.assign(new Error(tooLarge),{status:400});
  const read=new Map(rows.map(r=>[r.site+'\u0000'+r.date,r.cards]));
  await Promise.all(missing.map(async day=>{const packed=await gzipAsync(read.get(day.site+'\u0000'+day.date)||'[]',{level:1});store.set(keyOf(day),packed,keepMs,{slot:otDaySlot(day,fields),date:day.date,sites:[day.site]});pieces.set(day,packed);}));
 }
 return {pieces:days.map(day=>pieces.get(day)),read:missing.length,kept:days.length-missing.length};
}
// Up to this many builds of one OT read run at once: the report pool has two workers, and the cards a build waits with are
// packed, so the main thread holds little.
export const OT_BUILDS_AT_ONCE=2;
const sortedSites=list=>Array.isArray(list)?[...list].sort():list??null;
// clock: the date's clock mark (clockMark), so a piece of yesterday or today is used only until one of its shifts ends.
export const otDateKey=({scopeSites,sites,range,mastersKey,batches,days,entries,changes,clock=[]})=>
 fingerprint('manpower-ot-date',sortedSites(scopeSites),sortedSites(sites),range,mastersKey,inOrder(batches),inOrder(days),inOrder(entries),inOrder(changes),clock);
// Why a kept date was built again (owner, 29 Nov 2026: one finished week was built again on two opens 90 seconds apart and
// nothing outside the server could say why). The parts of a date's key are remembered, small, and when the date is not
// found the next time, the parts that differ are named with the read's times (performance.otReads on the health page).
// No site is named there: the date and how many sites.
export const otKeyParts=({mastersKey,batches,days,entries,changes,clock=[]})=>({masters:mastersKey,clock:JSON.stringify(clock),batches:fingerprint(inOrder(batches)),entries:fingerprint(inOrder(entries)),changes:fingerprint(inOrder(changes)),
 days:Object.fromEntries(days.map(([site,date,signature,mark])=>[date+'|'+site,[String(signature).split('|')[0],String(signature).split('|').slice(1).join('|'),mark||'']]))});
export function otKeyChange(before,now){
 const why=[];
 if(before.masters!==now.masters)why.push('a master changed');
 if(before.clock!==now.clock)why.push('a shift ended or the date turned');
 const sitesOn=new Map(),note=(what,date)=>{const k=what+' '+date;sitesOn.set(k,(sitesOn.get(k)||0)+1);};
 for(const k of new Set([...Object.keys(before.days),...Object.keys(now.days)])){
  const a=before.days[k],b=now.days[k],date=k.slice(0,10);
  if(!a||!b||a[0]!==b[0])note('cards saved or corrected',date);
  else{if(a[1]!==b[1])note('a batch locked or reopened',date);if(a[2]!==b[2])note('cards moved between batches',date);}
 }
 for(const [k,n] of sitesOn)why.push(k+' ('+n+(n===1?' site)':' sites)'));
 if(before.batches!==now.batches&&![...sitesOn.keys()].some(k=>k.startsWith('a batch')))why.push('a batch changed');
 if(before.entries!==now.entries)why.push('zero-trip entries changed');
 if(before.changes!==now.changes)why.push('HR Pulse absences changed');
 return why.length?why:['no longer kept (time or room)'];
}

// readPunches: ({from,to}) => who punched the biometric machine ("number|siteKey|date"; server/services/attendance-punches.mjs).
// A card left out for an ID mix-up counts when its Caliber ID punched (owner, 24 Nov 2026, "Card + punch").
export function registerManpowerReports(app,{pool,protect,ensureBooks,withHandovers=async(_,rows)=>rows,today=todayIst,lane=directLane,useDayStore=attendanceDayStoreEnabled(),buildInWorker=buildReportInWorker,answerCache=attendanceAnswerCache,
 // readyAnswers: the store of the finished answers (its own on the server; a test that gives one store uses it for both).
 readyAnswers=answerCache===attendanceAnswerCache?attendanceReadyAnswers:answerCache,
 // dayPieces: the store of the HR feed's built days, packed (29 Nov 2026: its own, so a month read for the roster cannot
 // push out the weeks the attendance screens keep). The same rule for a test that gives one store.
 dayPieces=answerCache===attendanceAnswerCache?attendanceDayPieces:answerCache,
 // weekPeople: the store of the questions of the kept weeks (6 Dec 2026; server/rules/attendance-week-people.mjs).
 weekPeople=answerCache===attendanceAnswerCache?attendanceWeekPeople:answerCache,keptMasters=null,readTimes=attendanceReadTimes,otDates=answerCache,otDays=answerCache===attendanceAnswerCache?otDayCards:null,otTimes=otWeekReadTimes,readPunches=createAttendancePunches({pool,hrPunches:createHrEmployeeSync({pool}).biometricPunches}),
 // prebuild: Stage 2 on (REPORT_PREBUILD, default on). Off, the reads are those of before Stage 2: the database tier is off,
 // yesterday and today are built at every open and the views keep no week (the way back if a key ever misses something).
 // keep: the database tier of the stores below (mis_report_kept). clock: the time of a read.
 // viewWeeks: the store of the four Manpower views' weeks (Stage 2, 4 Dec 2026).
 // scopes: where each open notes the site list it was made with (server/services/report-scopes.mjs), for the 4 a.m. warm.
 // weekWaitMs: how long a read waits for a week another read is building before it builds the week itself (buildingWeeks).
  // asServer: runs a read outside the caller's login (row security), for the every-site read of Duties at another site;
 // otherSiteDeputations: HR Pulse's "Working at another site" entries the server holds.
 prebuild=reportPrebuildEnabled(),keep=prebuild,clock=Date.now,viewWeeks=prebuild?answerCache:null,scopes=null,rulesVersion=MANPOWER_RULES.version,weekWaitMs=90_000,asServer=withoutRowSecurityRequest,otherSiteDeputations=async()=>hrDeputations()}){
 // The master lists, narrowed to the fields the reports read only while Stage 2 is on (createKeptMasters).
 keptMasters??=createKeptMasters({narrow:prebuild});
 // A date (or a week ending on it) kept in memory: every date with Stage 2 on; with it off, only those before yesterday.
 const keepsDate=date=>prebuild||date<nextReportDate(today(),-1);
 // The database keeps the plain reads (dates and site lists). A read narrowed by shift, batch, employee or asset keeps its
 // pieces in memory only (review, 4 Dec 2026): each filter tried would add a piece per date to mis_report_kept.
 const toDatabase=(filters,meta)=>filters?.shift||filters?.batch||filters?.employee||filters?.asset?undefined:meta;
 // The server's one list of sites that hold cards (server/services/log-book-site-list.mjs).
 const filterLogBookSites=sharedLogBookSites(pool);
 // The dates of the HR feed being built now, by piece key: a second read that needs one waits for it instead of building it too.
 const buildingDays=new Map();
 // The key parts of the OT dates last seen (see otKeyChange); the oldest leave when there are many.
 // The OT dates and the site-days' cards, kept in the database behind the memory stores (Stage 2, 4 Dec 2026).
 const keptOt=otDates?createKeptPieces({pool,memory:otDates,family:'ot',keepMs:OT_DATE_KEEP_MS,enabled:keep,version:rulesVersion}):null;
 const keptOtCards=otDays?createKeptPieces({pool,memory:otDays,family:'ot-cards',keepMs:OT_DAY_KEEP_MS,enabled:keep,version:rulesVersion}):null;
 // The register's weeks and the HR feed's days, the same way.
 const keptWeeks=answerCache?createKeptPieces({pool,memory:answerCache,family:'attendance-week',keepMs:ATTENDANCE_WEEK_KEEP_MS,enabled:keep,version:rulesVersion}):null;
 const keptDays=dayPieces?createKeptPieces({pool,memory:dayPieces,family:'attendance-day',keepMs:ATTENDANCE_DAY_KEEP_MS,enabled:keep,version:rulesVersion}):null;
 // Who each kept week of the register asks the Employee master for, kept the same way (6 Dec 2026), and the mark of the
 // answers last worked out for a week (by the week's base key, with the employee lists it was worked out against), so a
 // read asks a worker for the marks again only after an employee list changed.
 const keptPeople=answerCache&&weekPeople?createKeptPieces({pool,memory:weekPeople,family:'attendance-week-people',keepMs:ATTENDANCE_PEOPLE_KEEP_MS,enabled:keep,version:rulesVersion}):null;
 const peopleMarks=new Map(),rememberMark=(base,people,mark)=>{peopleMarks.delete(base);peopleMarks.set(base,{people,mark});if(peopleMarks.size>4000)peopleMarks.delete(peopleMarks.keys().next().value);};
 const peopleStats={checked:0,same:0,moved:0,outside:0,failed:0};
 // The register's weeks being built right now, by everything they are built from (owner, 6 Dec 2026: "Same read asked
 // twice is built once", "Yes, build all"). The lane already shares one read between identical requests; these are the
 // different requests that need the same week at the same moment (two Site Sheet checks, a check and the register): on
 // live each built it again, 8 to 17 seconds a week. A read that finds its week here waits for that build and takes its
 // text; nothing else is shared, and the week it gets is the one its own key names.
 const buildingWeeks=new Map(),weekFlights={shared:0,failed:0};let waitingWeeks=0;
 const claimWeek=key=>{
  let done,fail;const flight=new Promise((resolve,reject)=>{done=resolve;fail=reject;});
  flight.catch(()=>{});
  buildingWeeks.set(key,flight);
  const clear=()=>{if(buildingWeeks.get(key)===flight)buildingWeeks.delete(key);};
  void flight.then(clear,clear);
  return {done,fail};
 };
 // The week another read is building: its {key,json}; nothing when that build failed or did not end within weekWaitMs
 // (it is then forgotten, so no later read waits for it either).
 const sharedWeek=async(key,flying)=>{
  let timer;waitingWeeks++;
  const got=await Promise.race([flying.catch(()=>null),new Promise(resolve=>{timer=setTimeout(resolve,weekWaitMs,null);})]).finally(()=>{clearTimeout(timer);waitingWeeks--;});
  if(got)return got;
  weekFlights.failed++;
  if(buildingWeeks.get(key)===flying)buildingWeeks.delete(key);
  return null;
 };
 // The Manpower views' weeks (see readWeeks), one family per view (manpower-category, manpower-performance, ...).
 const keptViews=viewWeeks?new Map(Object.keys(MANPOWER_VIEWS).map(view=>[view,createKeptPieces({pool,memory:viewWeeks,family:'manpower-'+view,keepMs:ATTENDANCE_WEEK_KEEP_MS,enabled:keep,version:rulesVersion})])):null;
 const keptStores=[keptOt,keptOtCards,keptWeeks,keptDays,keptPeople,...(keptViews?keptViews.values():[])].filter(Boolean);
 const otSeen=new Map(),rememberOt=(slot,parts)=>{otSeen.delete(slot);otSeen.set(slot,parts);if(otSeen.size>4000)otSeen.delete(otSeen.keys().next().value);};
 // The order the OT readings began in (see readOtWeeks): the step thread never replaces a reading with an older one.
 let otReadingSeq=0;
 app.get('/api/reports/manpower',...protect,async(req,res,next)=>{
  try{
   const filters=manpowerFilters(req.query);
   if(filters.site)requireLogBookSite(req.logBookScope,filters.site);
   await ensureBooks();
   if(req.query.view==='ot'||Object.hasOwn(MANPOWER_VIEWS,req.query.view))scopes?.note(req.logBookScope?.sites??null);
   // The Category card list is one day's cards, read when a date is opened; a longer list is the old 38 MB read.
   if(req.query.view==='category-cards'&&filters.from!==filters.to)return res.status(400).json({error:'The saved card list is read one day at a time. Open a date first.'});
   if(req.query.view==='ot'){
    // parts=steps (owner, 6 Dec 2026: "do the same old way ... and all the connected report"): the reading the OT &
    // Multiple Duties screen downloads once and works every step out from, in the browser (src/ot-steps-browser.mjs).
    // It is the same joined answer with only what the steps read (OT_STEP_FIELDS): about half the size.
    // fresh=1 (Refresh on that screen): read again now, taking neither the answer the lane kept (15 s) nor a read already
    // running, either of which may be from before a card was saved. The lane key leaves `fresh` out, so the answer read
    // now takes the kept one's place and the next open of the same dates gets it.
    const forSteps=req.query.parts==='steps',fresh=forSteps&&req.query.fresh==='1';
    const {fresh:asked,...query}=req.query;
    const timing={},body=await readOtWeeks(fresh?{query,logBookScope:req.logBookScope}:req,filters,timing,{forSteps,fresh});
    if(timing.header)res.set('Server-Timing',timing.header);
    return res.set('Cache-Control','private, no-store').type('application/json').send(body);
   }
   if(Object.hasOwn(MANPOWER_VIEWS,req.query.view))return res.set('Cache-Control','private, no-store').type('application/json').send(await readWeeks(req,filters,req.query.view));
   const body=await lane.run(reportKey('manpower',req),async()=>{
   let client;
   try{
   client=await pool.connect();
   await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   let sites=await filterLogBookSites(client,req.logBookScope);
   if(filters.site){if(sites===null)sites=(await activeBookReader(client).query('SELECT DISTINCT site FROM mis_log_books WHERE book_date BETWEEN $1 AND $2',[filters.contextFrom,filters.contextTo])).rows.map(r=>r.site);sites=sites.filter(site=>canonicalSiteName(site)===canonicalSiteName(filters.site));}
   const {rows}=await activeBookReader(client).query(`SELECT l.id,l.book_no,l.book_type,l.book_date::text,l.site,l.asset_id,
    l.data-'manualAttachments' AS data,
    ${CARD_BATCHES} AS batches
    FROM mis_log_books l WHERE l.book_type IN ('vehicle','equipment','lmv') AND ${REPORT_CARD_VISIBLE} AND l.book_date>=DATE '2026-11-01'
    AND l.book_date BETWEEN $1 AND $2 AND ($3::text[] IS NULL OR l.site=ANY($3::text[]))
    ORDER BY l.book_date,l.id LIMIT 50001`,[filters.contextFrom,filters.contextTo,sites]);
   if(rows.length>50000)throw Object.assign(new Error('This range contains too many saved cards. Select a shorter date range.'),{status:400});
   const visible=rows.filter(r=>siteAllowed(req.logBookScope,r.site));
   const {rows:attendance}=await client.query(`SELECT book_date::text AS date,site,shift,employee_id,asset_id,reason,remarks,recorded_by
    FROM mis_shift_attendance WHERE book_date BETWEEN $1 AND $2 AND ($3::text[] IS NULL OR site=ANY($3::text[]))
    ORDER BY book_date,site,shift,employee_id LIMIT 50001`,
   [filters.from,filters.to,filters.site?[canonicalSiteName(filters.site)]:req.logBookScope.sites]);
   if(attendance.length>50000)throw Object.assign(new Error('This range contains too many attendance entries. Select a shorter date range.'),{status:400});
   const linked=await withHandovers(client,visible.filter(r=>r.book_type==='vehicle'),sites);
   // What HR Pulse marked absent with an OTP: the card stays, its attendance is not counted (shared/hr-attendance-change.mjs).
   const hrChanges=(await readHrAbsences(client,{from:filters.contextFrom,to:filters.contextTo})).filter(c=>siteAllowed(req.logBookScope,c.siteKey));
   const masters=(await client.query("SELECT id,master_name,record_data FROM master_records WHERE master_name=ANY($1::text[]) ORDER BY id",[['Equipment master','Shift Master','Employee master','ERP Employee master','C-Dir Employee master','Users & employees']])).rows;
   const fromMaster=names=>masters.filter(r=>names.includes(r.master_name)).map(r=>({...r.record_data,id:String(r.id)}));
   const batches=(await client.query(`SELECT id,name,site,book_date::text AS report_date,closed_at,shift,stage FROM mis_vlb_batches
    WHERE deleted_at IS NULL AND archived_at IS NULL AND book_date BETWEEN $1 AND $2`,[filters.from,filters.to])).rows.filter(b=>siteAllowed(req.logBookScope,b.site));
   await client.query('COMMIT');
   // The connection goes back to the pool before the report is put together.
   client.release();client=null;
   const report=buildManpowerReport({records:[...linked,...visible.filter(r=>r.book_type!=='vehicle')],attendance:attendance.filter(r=>siteAllowed(req.logBookScope,r.site)),assets:fromMaster(['Equipment master']),employees:fromMaster(['Employee master','ERP Employee master','C-Dir Employee master','Users & employees']),shifts:fromMaster(['Shift Master']),batches,filters,hrChanges});
   const fleetSites=new Set(report.otSites.filter(s=>siteAllowed(req.logBookScope,s.site)).map(s=>s.siteKey));
   return {...report,fleet:report.fleet.filter(m=>fleetSites.has(m.siteKey)),fleetWork:report.fleetWork.filter(w=>fleetSites.has(w.siteKey)),otSites:report.otSites.filter(s=>siteAllowed(req.logBookScope,s.site)),attendanceSites:report.attendanceSites.filter(s=>siteAllowed(req.logBookScope,s.site)),attendanceShifts:report.attendanceShifts.filter(s=>siteAllowed(req.logBookScope,s.siteKey)),generatedAt:new Date().toISOString()};
   }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});throw error;}
   finally{client?.release();}
   });
   res.set('Cache-Control','private, no-store').json(body);
  }catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}
 });
 // OT & Multiple Duties (its tab and dashboard Sr 5), Manpower by Category, its Reconciliation, Shift Performance and Shift
 // Attendance Equipment Wise: one week of cards at a time from one snapshot, each week with its adjoining days, so a month of
 // every site stays under the card read limit. Only the card fields the report uses are read, with each card's batches.
 // Every saved card counts, as before; open batches are not left out here. Trip counts come from each card's own trip rows.
 // OT & Multiple Duties: read with ATTENDANCE_CARD_FIELDS and kept date by date (see OT_DATE_KEEP_MS above).
 // timing gets the Server-Timing header of the read that built the answer.
 // piecesOnly (the 4 a.m. warm): builds and keeps the dates that are missing and puts no answer together; its own lane key,
 // so it never hands its result to a person's read or takes theirs.
 // reading (the OT step presses, Stage 2b, 4 Dec 2026; server/routes/ot-steps-api.mjs): puts no answer together either and
 // gives the plan of the dates, {key, slot, seq, days:[{date, json}], filters, scope}, which the OT step thread joins and
 // keeps by its key: the keys of its dates, so any change to a date gives a new key. Every date gets its key, kept or not.
 // The plan is kept 15 s on the lane, so the step presses of one open read the database once; fresh (Refresh) reads it
 // again and the presses after it use that plan. Its lane key holds the filters (the press's are in its body).
 // forSteps (view=ot&parts=steps): the answer with only the fields the OT steps read, for a browser that works them out.
 // fresh with forSteps (Refresh on the screen): the lane reads again and keeps this answer in place of the one it held.
 // otherSite ({sites, extra}; Duties at another site, 26 Dec 2026): the dates are read for every site (the caller hands a
 // request of every site and runs it as the server) and the answer is only the other-site duties, cut on the worker to
 // `sites`, the login's own list, which is part of the lane key so two logins share an answer only with the same sites.
 const readOtWeeks=(req,filters,timing={},{piecesOnly=false,reading=false,fresh=false,forSteps=false,otherSite=null}={})=>lane.run(reportKey(otherSite?'manpower-ot-other-site':reading?'manpower-ot-reading':piecesOnly?'manpower-ot-pieces':forSteps?'manpower-ot-steps':'manpower-ot',req,otherSite?{filters,cut:otherSite.sites}:{filters}),async()=>{
  let client;const builds=[];const seq=++otReadingSeq;
  const watch=otTimes.start(),about={days:Math.round((Date.parse(filters.to)-Date.parse(filters.from))/86400000)+1};
  try{
   client=await pool.connect();
   await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   const now=clock();
   let sites=await filterLogBookSites(client,req.logBookScope);
   if(filters.site){if(sites===null)sites=(await activeBookReader(client).query('SELECT DISTINCT site FROM mis_log_books WHERE book_date BETWEEN $1 AND $2',[filters.contextFrom,filters.contextTo])).rows.map(r=>r.site);sites=sites.filter(site=>canonicalSiteName(site)===canonicalSiteName(filters.site));}
   const {rows:attendance}=await client.query(`SELECT book_date::text AS date,site,shift,employee_id,asset_id,reason,remarks,recorded_by
    FROM mis_shift_attendance WHERE book_date BETWEEN $1 AND $2 AND ($3::text[] IS NULL OR site=ANY($3::text[]))
    ORDER BY book_date,site,shift,employee_id LIMIT 50001`,
   [filters.from,filters.to,filters.site?[canonicalSiteName(filters.site)]:req.logBookScope.sites]);
   if(attendance.length>50000)throw Object.assign(new Error('This range contains too many attendance entries. Select a shorter date range.'),{status:400});
   watch.mark('entries');
   const {shifts,mastersJson,mastersKey,kept:mastersKept}=await keptMasters(client);
   watch.mark('masters');
   const hrAbsent=(await readHrAbsences(client,{from:filters.contextFrom,to:filters.contextTo})).filter(c=>siteAllowed(req.logBookScope,c.siteKey));
   // Each week is given the batches of its own dates and the day on either side (it lists only its own dates' batches).
   const batches=(await activeBookReader(client).query(`SELECT ${ATTENDANCE_BATCH_COLUMNS} FROM mis_vlb_batches
    WHERE deleted_at IS NULL AND archived_at IS NULL AND book_date BETWEEN $1 AND $2`,[filters.contextFrom,filters.contextTo])).rows.filter(b=>siteAllowed(req.logBookScope,b.site));
   watch.mark('batches');
   const signed=Boolean(otDates||otDays),signatures=signed?await cardSignatures(client,{from:filters.contextFrom,to:filters.contextTo},sites,batches):new Map();
   const marks=new Map(signed?(await activeBookReader(client).query(CARD_BATCH_MARKS_SQL,[filters.contextFrom,filters.contextTo,sites])).rows.map(r=>[r.site+'\u0000'+r.date,r.mark]):[]);
   const hiddenLmv=forSteps||otherSite?await deletedLmvReportCards(client,filters,sites):[];
   const hiddenIdsNear=near=>[...new Set(hiddenLmv.filter(row=>near(row.date)).map(row=>row.id))];
   watch.mark('signatures');
   const present=attendance.filter(r=>siteAllowed(req.logBookScope,r.site)),scope={sites:req.logBookScope?.sites??null};
   const dates=[];for(let date=filters.from;date<=filters.to;date=nextReportDate(date))dates.push(date);
   const signedDays=[...signatures.values()];
   const plans=dates.map(date=>{
    const plan={date,kept:Boolean(otDates)&&keepsDate(date)};
    if(plan.kept||reading){
     const range=manpowerFilters({...filters,from:date,to:date}),near=value=>value>=range.contextFrom&&value<=range.contextTo;
     const parts={mastersKey,batches:batches.filter(b=>near(b.report_date)),entries:present.filter(r=>r.date===date),changes:hrAbsent.filter(c=>near(c.date)),
      days:signedDays.filter(d=>near(d.date)).map(d=>[d.site,d.date,d.signature,marks.get(d.site+'\u0000'+d.date)||'']),clock:clockMark(shifts,[date],now)};
     plan.key=otDateKey({scopeSites:scope.sites,sites,range,...parts});
     plan.slot=fingerprint('manpower-ot-slot',sortedSites(scope.sites),sortedSites(sites),range);plan.parts=otKeyParts(parts);
     const hiddenIds=hiddenIdsNear(near);
     if(hiddenIds.length){
      plan.key=fingerprint(plan.key,hiddenIds);
      plan.slot=fingerprint(plan.slot,'hide-deleted-lmv-duties');
     }
    }
    return plan;
   });
   watch.mark('keys');
   // Each date: kept (in memory, or in the database), or missing. Why a date kept before is missing now is noted (otKeyChange).
   if(keptOt)await keptOt.load(client,plans.filter(plan=>plan.kept).map(plan=>plan.key));
   const pieces=new Map(),missing=[],why=new Set();
   for(const plan of plans){
    const kept=plan.kept?keptOt.get(plan.key):null;
    if(kept)pieces.set(plan.date,kept);
    else{missing.push(plan);const before=plan.kept?otSeen.get(plan.slot):null;if(before)for(const reason of otKeyChange(before,plan.parts))why.add(reason);}
    if(plan.kept)rememberOt(plan.slot,plan.parts);
   }
   // Missing dates next to each other are built together, at most a week at a time.
   const runs=[];
   for(const plan of missing){const run=runs.at(-1);if(run&&run.length<ATTENDANCE_WINDOW_DAYS&&nextReportDate(run.at(-1).date)===plan.date)run.push(plan);else runs.push([plan]);}
   let daysRead=0,daysKept=0;const inFlight=new Set();
   for(const run of runs){
    const range=manpowerFilters({...filters,from:run[0].date,to:run.at(-1).date}),near=value=>value>=range.contextFrom&&value<=range.contextTo;
    const input={scope,attendance:present.filter(r=>r.date>=range.from&&r.date<=range.to),mastersJson,batches:batches.filter(b=>near(b.report_date)),filters:range,hrChanges:hrAbsent.filter(c=>near(c.date)),days:run.map(plan=>plan.date),now};
    input.hiddenLmvIds=hiddenIdsNear(near);
    // The run's cards: with the day store, only the site-days that changed since they were last read; else one read.
    if(otDays){
     const days=signedDays.filter(d=>near(d.date)).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:a.site<b.site?-1:a.site>b.site?1:0);
     const cards=await otWeekCards(client,days,{store:keptOtCards,marks});
     input.rowsPieces=cards.pieces;daysRead+=cards.read;daysKept+=cards.kept;
    }else input.rowsJson=await slimCards(client,range,sites,ATTENDANCE_CARD_FIELDS,{withBatches:true,asText:true,drill:true,tooLarge:'One week of saved cards is too large to read. Open one site and try again.'});
    watch.mark('cards');
    // The runs build on the report workers while the next one is read, up to OT_BUILDS_AT_ONCE at a time.
    while(inFlight.size>=OT_BUILDS_AT_ONCE)await Promise.race(inFlight);
    watch.mark('build');
    const building=buildInWorker('manpower-ot-days',input).then(built=>{for(const plan of run){
     const packed=built?.[plan.date];
     if(!(packed instanceof Uint8Array))throw new Error('The OT build left out '+plan.date+'.');
     if(plan.kept)keptOt.set(plan.key,packed,OT_DATE_KEEP_MS,toDatabase(filters,{slot:plan.slot,date:plan.date,sites:scope.sites}));
     pieces.set(plan.date,packed);
    }});
    // A build that fails while the next run is read is reported when it is awaited, not as an unhandled error.
    const settled=building.then(()=>{},()=>{}).then(()=>inFlight.delete(settled));
    inFlight.add(settled);
    builds.push(building);
   }
   await client.query('COMMIT');
   client.release();client=null;
   await Promise.all(builds);
   watch.mark('build');
   if(piecesOnly)return {dates:plans.length,built:missing.length};
   const text=reading?null:otherSite?await buildInWorker('manpower-other-site',{days:dates.map(date=>({date,json:pieces.get(date)})),filters,sites:otherSite.sites,...await otherSite.extra()})
    :await buildInWorker('manpower-ot-answer',{days:dates.map(date=>({date,json:pieces.get(date)})),filters,scope,...(forSteps?{fields:OT_STEP_FIELDS}:{})});
   if(!reading)watch.mark('answer');
   const steps=watch.done({...about,from:missing.length?'build':'kept dates',dates:plans.length,datesKept:plans.length-missing.length,datesBuilt:missing.length,builds:runs.length,
    ...(why.size?{builtAgain:[...why].sort().slice(0,12)}:{}),mastersKept,...(otDays?{daysRead,daysKept}:{}),...(reading?{reading:true}:{})});
   timing.header=steps.header;
   if(reading)return {key:fingerprint('ot-reading',plans.map(plan=>plan.key)),slot:fingerprint('ot-reading-slot',sortedSites(scope.sites),sortedSites(sites),filters),seq,
    days:dates.map(date=>({date,json:pieces.get(date)})),filters,scope,stats:{dates:plans.length,datesBuilt:missing.length}};
   return text;
  }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});await Promise.allSettled(builds);throw error;}
  finally{client?.release();}
 },reading||forSteps||otherSite?{refresh:fresh}:{});
 // The plan of the OT dates for the step presses (see readOtWeeks), within the caller's sites. It is read for every site of
 // the caller, as the OT screen read the report (site ''): a site chosen narrows the steps (shared/ot-steps.mjs), so a
 // driver's duty at another site still makes his two-site case and shows in Step 3, Step 6, the review dialog and Dhruv-2.
 const otReading=(req,filters,{fresh=false}={})=>{
  if(filters.site)requireLogBookSite(req.logBookScope,filters.site);
  return readOtWeeks(req,{...filters,site:''},{},{reading:true,fresh});
 };
 // 4 Dec 2026 (Stage 2): each week of a view is kept (in memory, and in the database for a fresh server) by a key made of
 // everything it is built from: the view, the login's sites and the sites read, the week's dates and filters, the masters,
 // the batches of the week and the day on either side, the site names of every batch of the dates asked (the build names
 // each site by them), the fingerprint of every site-day's cards and of their batch links, the zero-trip entries, HR's
 // changes, and the clock mark of the week's dates (a shift that ends changes which shifts are missing their batch). A
 // repeat open builds no week; a saved card or a locked batch builds only its week again. The weeks are joined on a worker.
 // piecesOnly (the 4 a.m. warm): builds and keeps the missing weeks and puts no answer together, on its own lane key.
 const readWeeks=(req,filters,view,{piecesOnly=false}={})=>lane.run(reportKey('manpower-'+view+(piecesOnly?'-pieces':''),req),async()=>{
  let client;const keptView=keptViews?.get(view)??null;
  try{
   client=await pool.connect();
   await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   const now=clock();
   let sites=await filterLogBookSites(client,req.logBookScope);
   if(filters.site){if(sites===null)sites=(await activeBookReader(client).query('SELECT DISTINCT site FROM mis_log_books WHERE book_date BETWEEN $1 AND $2',[filters.contextFrom,filters.contextTo])).rows.map(r=>r.site);sites=sites.filter(site=>canonicalSiteName(site)===canonicalSiteName(filters.site));}
   const {rows:attendance}=await client.query(`SELECT book_date::text AS date,site,shift,employee_id,asset_id,reason,remarks,recorded_by
    FROM mis_shift_attendance WHERE book_date BETWEEN $1 AND $2 AND ($3::text[] IS NULL OR site=ANY($3::text[]))
    ORDER BY book_date,site,shift,employee_id LIMIT 50001`,
   [filters.from,filters.to,filters.site?[canonicalSiteName(filters.site)]:req.logBookScope.sites]);
   if(attendance.length>50000)throw Object.assign(new Error('This range contains too many attendance entries. Select a shorter date range.'),{status:400});
   const {shifts,mastersJson,mastersKey}=await keptMasters(client);
   const hrAbsent=(await readHrAbsences(client,{from:filters.contextFrom,to:filters.contextTo})).filter(c=>siteAllowed(req.logBookScope,c.siteKey));
   const batches=(await client.query(`SELECT id,name,site,book_date::text AS report_date,closed_at,shift,stage FROM mis_vlb_batches
    WHERE deleted_at IS NULL AND archived_at IS NULL AND book_date BETWEEN $1 AND $2`,[filters.from,filters.to])).rows.filter(b=>siteAllowed(req.logBookScope,b.site));
   const present=attendance.filter(r=>siteAllowed(req.logBookScope,r.site)),scope={sites:req.logBookScope?.sites??null};
   const signedDays=keptView?[...(await cardSignatures(client,{from:filters.contextFrom,to:filters.contextTo},sites,[])).values()]:[];
   const marks=new Map(keptView?(await activeBookReader(client).query(CARD_BATCH_MARKS_SQL,[filters.contextFrom,filters.contextTo,sites])).rows.map(r=>[r.site+'\u0000'+r.date,r.mark]):[]);
   const batchSites=[...new Set(batches.map(b=>String(b.site??'')))].sort();
   const plans=attendanceWindows(filters.from,filters.to).map(window=>{
    const range=manpowerFilters({...filters,...window}),near=value=>value>=range.contextFrom&&value<=range.contextTo;
    // Every week is still given the batches of all the dates asked, as before.
    const plan={window,range,input:{scope,attendance:present.filter(r=>r.date>=window.from&&r.date<=window.to),mastersJson,batches,filters:range,view,hrChanges:hrAbsent.filter(c=>near(c.date)),now}};
    if(keptView){
     const weekDates=[];for(let date=window.from;date<=window.to;date=nextReportDate(date))weekDates.push(date);
     plan.key=fingerprint('manpower-view-week',view,sortedSites(scope.sites),sortedSites(sites),range,mastersKey,inOrder(batches.filter(b=>near(b.report_date))),batchSites,
      inOrder(signedDays.filter(d=>near(d.date)).map(d=>[d.site,d.date,d.signature,marks.get(d.site+'\u0000'+d.date)||''])),inOrder(plan.input.attendance),inOrder(plan.input.hrChanges),clockMark(shifts,weekDates,now));
     plan.slot=fingerprint('manpower-view-slot',view,sortedSites(scope.sites),sortedSites(sites),range);
    }
    return plan;
   });
   if(keptView)await keptView.load(client,plans.map(plan=>plan.key));
   const weeks=[];let built=0;
   for(const plan of plans){
    const kept=keptView?keptView.get(plan.key):null;
    if(kept){weeks.push({window:plan.window,json:kept});continue;}
    built+=1;
    const rowsJson=await slimCards(client,plan.range,sites,REPORT_CARD_FIELDS,{withBatches:true,asText:true,tooLarge:'One week of saved cards is too large to read. Open one site and try again.'});
    // The week is built on a worker thread (buildManpowerWeek), so card saving is not frozen while a month is read;
    // the cards and masters go over as JSON text, the cheapest hand-over for the main thread.
    const packed=await buildInWorker('manpower-view-week',{...plan.input,rowsJson});
    if(keptView)keptView.set(plan.key,packed,ATTENDANCE_WEEK_KEEP_MS,toDatabase(filters,{slot:plan.slot,date:plan.window.to,sites:scope.sites}));
    weeks.push({window:plan.window,json:packed});
   }
   await client.query('COMMIT');
   client.release();client=null;
   if(piecesOnly)return {weeks:plans.length,built};
   // The weeks are joined, the Category counts of every card worked out (about 1.3 s for a month of every site) and the
   // answer cut to the login's sites on the worker too.
   return await buildInWorker('manpower-view-answer',{weeks,filters,view,scope});
  }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client?.release();}
 });
 // Attendance Batch-wise and Month-wise: the same duties as the full report, without the card data, batch list per card,
 // trip-handover links and tables those two screens never show. Trip counts come from each card's own trip rows, as in
 // the full report; handover links between cards do not change them.
 const readAttendance=hr=>async(req,res,next)=>{
  try{
   const filters=manpowerFilters({from:req.query.from,to:req.query.to});
   // HR Pulse asks only=days to check its saved days against the signatures (shared/hr-attendance-change.mjs).
   const only=hr&&req.query.only==='days'?'days':'';
   // HR Pulse's roster shows one site and asks for that site only: cut=site&site=<HR's name of it> (shared/hr-site-cut.mjs).
   // Without cut=site the answer holds every site of the login, as before (an HR Pulse from before 28 Nov 2026 sends site alone).
   const cutSite=hr&&!only&&req.query.cut==='site'&&typeof req.query.site==='string'&&req.query.site.trim()&&req.query.site.length<=200?req.query.site.trim():'';
   // MIS-HR OT Report, Payroll tab (28 Nov 2026): with=ot-pay adds Shift Master times, HR's corrected duty times and the
   // locked day before the dates to the register answer (server/rules/attendance-read.mjs attendanceAnswer otPay).
   const otPay=!hr&&req.query.with==='ot-pay';
   // Site Sheet vs Trip Card (6 Dec 2026): the answer cut to one site and the sheet's people (shared/site-sheet-cut.mjs).
   // The weeks read and kept are the register's own; only the answer put together from them is smaller.
   const sheet=!hr&&!otPay&&req.sheetCut?req.sheetCut:null;
   await ensureBooks();
   // The register's site list is noted for the 4 a.m. warm; the warm's own reads (req.warm) and HR Pulse's are not.
   if(!hr&&!req.warm&&!req.quiet)scopes?.note(req.logBookScope?.sites??null);
   // steps: where this read's time went (server/services/attendance-read-times.mjs); none when another read's answer is shared.
   let steps=null;
   const wait=!hr&&!sheet&&!otPay&&!req.fresh&&req.headers?.['x-register-wait'];
   const polling=wait==='start'||wait==='continue';
   const queued=polling?readTimes.start():null;
   const job=lane.run(sheet?reportKey('manpower-attendance',req,{sheet}):reportKey(hr?'hr-attendance':'manpower-attendance',req),async()=>{
   const watch=queued||readTimes.start();
   queued?.mark('queue');
   // claims: the dates of the HR feed this read has taken on to build (see buildingDays); a read that fails gives them up.
   // flights: the weeks of the register this read has taken on to build (see buildingWeeks); given up if it fails.
   let client,building=null,claims=[];const flights=[];
   const about={feed:hr?'hr':'register',days:Math.round((Date.parse(filters.to)-Date.parse(filters.from))/86400000)+1,cut:Boolean(cutSite),only:Boolean(only)};
   try{
   // Who punched (machine and imported), read once for the whole range before a database connection is held (HR Pulse
   // is waited for at most a few seconds); a failed read counts no punch.
   // A short read of the HR feed may build up to two dates ahead (see HR_BUILD_DAYS): their punches are read here too.
   const punched=await readPunches({from:filters.contextFrom,to:hr&&about.days<=HR_AHEAD_MAX_ASK?nextReportDate(filters.contextTo,HR_BUILD_DAYS-1):filters.contextTo}).catch(()=>[]);
   watch.mark('punches');
   client=await pool.connect();
   await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   const now=clock();
   const sites=await filterLogBookSites(client,req.logBookScope);
   const {rows:attendance}=await client.query(`SELECT book_date::text AS date,site,shift,employee_id,asset_id,reason,remarks,recorded_by
    FROM mis_shift_attendance WHERE book_date BETWEEN $1 AND $2 AND ($3::text[] IS NULL OR site=ANY($3::text[]))
    ORDER BY book_date,site,shift,employee_id LIMIT 50001`,[filters.from,filters.to,req.logBookScope.sites]);
   if(attendance.length>50000)throw Object.assign(new Error('This range contains too many attendance entries. Select a shorter date range.'),{status:400});
   watch.mark('entries');
   const {shifts,mastersJson,mastersKey,peopleKey,restKey,kept:mastersKept}=await keptMasters(client);
   watch.mark('masters');
   const batches=(await activeBookReader(client).query(`SELECT ${ATTENDANCE_BATCH_COLUMNS} FROM mis_vlb_batches
    WHERE deleted_at IS NULL AND archived_at IS NULL AND book_date BETWEEN $1 AND $2`,[filters.contextFrom,filters.contextTo])).rows.filter(b=>siteAllowed(req.logBookScope,b.site));
   const present=attendance.filter(r=>siteAllowed(req.logBookScope,r.site)),scope={sites:req.logBookScope?.sites};
   // What HR Pulse marked absent with an OTP; a change makes a new key, so no kept week or answer outlives it.
   const hrAbsent=(await readHrAbsences(client,{from:filters.contextFrom,to:filters.contextTo})).filter(c=>siteAllowed(req.logBookScope,c.siteKey));
   // The duty times HR Pulse corrected with an OTP (28 Nov 2026): only the HR feed sends them; they are put on the duties
   // when the answer is written, so a times change makes a new answer key and moves the day's signature.
   const hrTimes=hr||otPay?(await readHrTimes(client,{from:filters.contextFrom,to:filters.contextTo})).filter(c=>siteAllowed(req.logBookScope,c.siteKey)):[];
   // Only locked site-days are read (the rest is left out of the report anyway): from the stored locked days where a
   // stored day still matches its cards and batches, the rest live. See server/services/attendance-day-store.mjs.
   watch.mark('batches');
   const locked=lockedSiteDays(shifts,batches),signatures=await cardSignatures(client,{from:filters.contextFrom,to:filters.contextTo},sites,batches,{includeIds:!hr});
   watch.mark('signatures');
   // One week of cards at a time from the same snapshot (each with its adjoining days), so a month of every site
   // neither reaches the card read limit nor sits in memory at once. Every week sees the whole range's batches,
   // so a site is listed in each week even when it saved nothing in that week.
   // 24 Nov 2026: the cards come as JSON text and each week is built on a report worker (server/rules/attendance-read.mjs)
   // while the next week is read; the main thread no longer unpacks or builds anything.
   // Repeat opens (server/services/attendance-answer-cache.mjs): each week gets a key from everything it is built from,
   // and the answer a key from its weeks. An unchanged answer is sent at once; an unchanged week is not read or built again.
   // 4 Dec 2026 (Stage 2): weeks and dates of yesterday and today are kept too: their keys hold their dates' clock marks, so
   // they are built again when one of their shifts ends; and they are kept in the database (mis_report_kept), so a fresh
   // server finds them. keepBefore now only decides how long a finished answer stays in memory.
   const siteNames=[...new Set(batches.map(b=>b.site))],keepBefore=nextReportDate(today(),-1);
   if(hr){
    // The HR feed: one piece per date (see the note at HR_BUILD_DAYS above).
    const dates=[];for(let date=filters.from;date<=filters.to;date=nextReportDate(date))dates.push(date);
    // A date's key: everything its lines come from. data: what was read for the dates (or for the wider dates built ahead).
    const dayPlan=(date,data)=>{
     const range=manpowerFilters({from:date,to:date}),near=value=>value>=range.contextFrom&&value<=range.contextTo;
     return {date,kept:Boolean(dayPieces)&&keepsDate(date),slot:fingerprint('attendance-day-slot',scope.sites??null,range),key:hrDayKey({sites:scope.sites,range,mastersKey,siteNames:data.siteNames,batches:data.batches.filter(b=>near(b.report_date)),
      signed:lockedSignedDays(data.signatures,{from:range.contextFrom,to:range.contextTo},data.locked),entries:data.present.filter(r=>r.date===date),punched:punchKeysBetween(punched,range.contextFrom,range.contextTo),changes:data.hrAbsent.filter(c=>near(c.date)),clock:clockMark(shifts,[date],now)})};
    };
    let data={present,batches,hrAbsent,signatures,locked,siteNames};
    const plans=dates.map(date=>dayPlan(date,data));
    const answerKey=fingerprint('attendance-answer','days',scope.sites??null,filters,plans.map(p=>p.key),[...locked].sort(),only,cutSite,hrTimes);
    watch.mark('keys');
    const ready=readyAnswers?.get(answerKey);
    if(ready){await client.query('COMMIT');client.release();client=null;steps=watch.done({...about,from:'kept answer',mastersKept});return ready;}
    // Each date: kept (in memory, or in the database), being built by another read right now, or missing. A piece is the
    // date's JSON, packed.
    if(keptDays)await keptDays.load(client,plans.map(plan=>plan.key));
    const pieces=new Map(),missing=[];
    for(const plan of plans){
     const packed=plan.kept?keptDays.get(plan.key):null,running=packed?null:buildingDays.get(plan.key);
     if(packed)pieces.set(plan.date,Promise.resolve(packed));else if(running)pieces.set(plan.date,running);else missing.push(plan);
    }
    // The missing dates are claimed here, before anything more is read, so a read that arrives meanwhile waits for them
    // instead of building them too. The piece is handed over when its build ends, or the claim is given up if it fails.
    const claim=plan=>{
     let done,fail;const piece=new Promise((resolve,reject)=>{done=resolve;fail=reject;});
     piece.catch(()=>{});
     buildingDays.set(plan.key,piece);
     void piece.then(()=>{},()=>{}).then(()=>{if(buildingDays.get(plan.key)===piece)buildingDays.delete(plan.key);});
     return {plan,piece,done,fail};
    };
    claims=missing.map(claim);
    for(const taken of claims)pieces.set(taken.plan.date,taken.piece);
    let ahead=0;
    if(missing.length){
     // Building ahead: only when the dates missing are the last of a short read, never past today, and only while the
     // sites are the same (a wider site list would change the lines of the dates asked).
     let tail=0;for(let i=plans.length-1;i>=0&&missing.includes(plans[i]);i--)tail++;
     const more=[];
     if(dayPieces&&dates.length<=HR_AHEAD_MAX_ASK&&tail>0)for(let date=nextReportDate(filters.to);tail+more.length<HR_BUILD_DAYS&&date<=today()&&keepsDate(date);date=nextReportDate(date))more.push(date);
     let wider=null;
     if(more.length)try{wider=manpowerFilters({from:filters.from,to:more.at(-1)});}catch{wider=null;}
     if(wider){
      const entries=(await client.query(`SELECT book_date::text AS date,site,shift,employee_id,asset_id,reason,remarks,recorded_by
       FROM mis_shift_attendance WHERE book_date BETWEEN $1 AND $2 AND ($3::text[] IS NULL OR site=ANY($3::text[]))
       ORDER BY book_date,site,shift,employee_id LIMIT 50001`,[wider.from,wider.to,req.logBookScope.sites])).rows;
      const wideBatches=(await activeBookReader(client).query(`SELECT ${ATTENDANCE_BATCH_COLUMNS} FROM mis_vlb_batches
       WHERE deleted_at IS NULL AND archived_at IS NULL AND book_date BETWEEN $1 AND $2`,[wider.contextFrom,wider.contextTo])).rows.filter(b=>siteAllowed(req.logBookScope,b.site));
      const wideNames=[...new Set(wideBatches.map(b=>b.site))];
      if(entries.length<=50000&&wideNames.length===siteNames.length&&wideNames.every(name=>siteNames.includes(name))){
       data={present:entries.filter(r=>siteAllowed(req.logBookScope,r.site)),batches:wideBatches,siteNames,locked:lockedSiteDays(shifts,wideBatches),
        hrAbsent:(await readHrAbsences(client,{from:wider.contextFrom,to:wider.contextTo})).filter(c=>siteAllowed(req.logBookScope,c.siteKey)),
        signatures:await cardSignatures(client,{from:wider.contextFrom,to:wider.contextTo},sites,wideBatches)};
       const next=[];
       // A date already kept or being built ends the run: nothing beyond it is built from here.
       const aheadPlans=more.map(date=>dayPlan(date,data));
       if(keptDays)await keptDays.load(client,aheadPlans.map(plan=>plan.key));
       for(const plan of aheadPlans){if((plan.kept&&keptDays.get(plan.key))||buildingDays.has(plan.key))break;next.push(claim(plan));}
       claims.push(...next);ahead=next.length;
      }
      watch.mark('signatures');
     }
     // Dates next to each other are built together, at most a week at a time, each build with a day on either side.
     const runs=[];
     for(const taken of claims){const run=runs.at(-1);if(run&&run.length<ATTENDANCE_WINDOW_DAYS&&nextReportDate(run.at(-1).plan.date)===taken.plan.date)run.push(taken);else runs.push([taken]);}
     for(const run of runs){
      const range=manpowerFilters({from:run[0].plan.date,to:run.at(-1).plan.date}),near=value=>value>=range.contextFrom&&value<=range.contextTo;
      const read=await lockedDayCards(client,{from:range.contextFrom,to:range.contextTo},{sites,locked:data.locked,signatures:data.signatures,useStore:useDayStore,asText:true});
      watch.mark('cards');
      if(building)await building;
      watch.mark('build');
      const whole=building=buildInWorker('attendance-days',{cardsJson:read.cardsJson,linksJson:null,mastersJson,attendance:data.present.filter(r=>r.date>=range.from&&r.date<=range.to),batches:data.batches,filters:range,hr:true,scope,
       punched:punchKeysBetween(punched,range.contextFrom,range.contextTo),hrChanges:data.hrAbsent.filter(c=>near(c.date)),days:run.map(taken=>taken.plan.date),now});
      // Each date's piece is kept (when it is old enough) and handed to every read waiting for it; a failed build gives
      // its dates up, and the read that awaits one reports it.
      void whole.then(built=>{
       for(const {plan,done,fail} of run){
        const packed=built?.[plan.date];
        if(!(packed instanceof Uint8Array)){fail(new Error('The attendance build left out '+plan.date+'.'));continue;}
        if(plan.kept)keptDays.set(plan.key,packed,ATTENDANCE_DAY_KEEP_MS,{slot:plan.slot,date:plan.date,sites:scope.sites});
        done(packed);
       }
      },error=>{for(const taken of run)taken.fail(error);});
     }
    }
    await client.query('COMMIT');
    client.release();client=null;
    const built=await Promise.all(dates.map(async date=>({window:{from:date,to:date},json:await pieces.get(date)})));
    building=null;
    watch.mark('build');
    const text=await buildInWorker('attendance-answer',{weeks:built,filters,hr:true,scope,locked:[...locked],only,otPay:false,site:cutSite,hrTimes});
    readyAnswers?.set(answerKey,text,plans.every(p=>p.date<keepBefore)?ATTENDANCE_WEEK_KEEP_MS:ATTENDANCE_RECENT_KEEP_MS);
    watch.mark('answer');
    steps=watch.done({...about,from:missing.length?'build':'kept days',dates:plans.length,datesFound:plans.length-missing.length,datesBuilt:claims.length,ahead,mastersKept});
    return text;
   }
   const byPeople=Boolean(keptPeople&&peopleKey&&restKey),weekKey=(base,mark)=>fingerprint('attendance-week',base,mark);
   const plans=attendanceWindows(filters.from,filters.to).map(window=>{const range=manpowerFilters(window);
    return {window,range,days:lockedSignedDays(signatures,{from:range.contextFrom,to:range.contextTo},locked),attendance:present.filter(r=>r.date>=window.from&&r.date<=window.to),punched:punchKeysBetween(punched,range.contextFrom,range.contextTo),hrChanges:hrAbsent.filter(c=>c.date>=range.contextFrom&&c.date<=range.contextTo),kept:Boolean(answerCache)&&keepsDate(window.to),old:window.to<keepBefore};});
   for(const plan of plans){
    plan.linksJson=hr?null:await dayCardBatchesText(client,plan.days);
    const weekBatches=batches.filter(b=>b.report_date>=plan.range.contextFrom&&b.report_date<=plan.range.contextTo).sort((a,b)=>String(a.id).localeCompare(String(b.id)));
    const weekDates=[];for(let date=plan.window.from;date<=plan.window.to;date=nextReportDate(date))weekDates.push(date);
    // Every list in one fixed order (review, 4 Dec 2026): rows that come back in another order give the same key.
    const parts=[inOrder(siteNames),weekBatches,inOrder(plan.days.map(d=>[d.site,d.date,d.signature])),plan.linksJson,
     inOrder(plan.attendance),inOrder(plan.punched),inOrder(plan.hrChanges),clockMark(shifts,weekDates,now)];
    plan.slot=fingerprint('attendance-week-slot',hr,scope.sites??null,plan.range);
    // 6 Dec 2026 (owner: "make the month read faster also"): a kept week is keyed by everything above, by the Equipment and
    // Shift masters (restKey) and by the people it names (server/rules/attendance-week-people.mjs), not by the whole employee
    // lists: on live every edit of anybody in them (several an hour) had every week of every date built again, 41 s a month.
    // base: the key without the people; the week's questions are kept under it, and the mark of their answers completes the
    // key below. Without the list hashes, or for a week that is not kept, the whole masters key as before.
    if(byPeople&&plan.kept){plan.base=fingerprint('attendance-week-base',hr,scope.sites??null,plan.range,restKey,...parts);plan.people=fingerprint('attendance-week-people',plan.base);}
    else plan.key=fingerprint('attendance-week',hr,scope.sites??null,plan.range,mastersKey,...parts);
   }
   watch.mark('keys');
   // The mark of each week's people: remembered while the employee lists are the same; after an edit of them one worker
   // build works the marks out again against the lists as they are now (the main thread never unpacks the masters).
   const based=plans.filter(plan=>plan.base);
   if(based.length){
    await keptPeople.load(client,based.map(plan=>plan.people));
    const ask=[];
    for(const plan of based){
     plan.questions=keptPeople.get(plan.people);
     if(!plan.questions)continue;
     const held=peopleMarks.get(plan.base);
     if(held?.people===peopleKey)plan.key=weekKey(plan.base,held.mark);else ask.push([plan,held?.mark]);
    }
    if(ask.length){
     // A check that fails (a kept list that cannot be read) never fails the read: such a week is built, as one with no
     // list kept, and its list is kept again. It is counted for /api/health.
     const marks=await buildInWorker('attendance-people',{mastersJson,lists:ask.map(([plan])=>plan.questions)}).catch(()=>null);
     ask.forEach(([plan,before],i)=>{
      if(typeof marks?.[i]!=='string'||!marks[i]){peopleStats.failed++;plan.questions=null;return;}
      peopleStats.checked++;if(before)peopleStats[before===marks[i]?'same':'moved']++;
      rememberMark(plan.base,peopleKey,marks[i]);plan.key=weekKey(plan.base,marks[i]);
     });
    }
    watch.mark('people');
   }
   // A week whose questions are not kept yet has no key until it is built; no finished answer can hold it.
   const answerKeyOf=()=>fingerprint(otPay?'attendance-answer-ot-pay':'attendance-answer',hr,scope.sites??null,filters,plans.map(p=>p.key),[...locked].sort(),only,cutSite,hrTimes,...(sheet?[sheet]:[]));
   const ready=plans.every(plan=>plan.key)?readyAnswers?.get(answerKeyOf()):null;
   if(ready){await client.query('COMMIT');client.release();client=null;steps=watch.done({...about,from:'kept answer',mastersKept});return ready;}
   if(keptWeeks)await keptWeeks.load(client,plans.filter(plan=>plan.kept&&plan.key).map(plan=>plan.key));
   // Site Sheet vs Trip Card (owner, 6 Dec 2026: "Site Sheet vs Trip Card builds only its own site", "Yes, build all"): a
   // week the register keeps is used as it is; a week it does not keep is built for the sheet's own site and people only
   // (server/rules/site-sheet-week.mjs; the same answer line for line, test/site-sheet-week.test.mjs). Such a week holds
   // that check's lines alone, so it is kept in memory only, under the week's key and the sheet's mark, and never where
   // the register, the HR feed or another sheet could take it (attendanceAnswer refuses it to any other read).
   const sheetMark=sheet?sheetWeekMark(sheet):'',sheetKeyOf=key=>fingerprint('attendance-week-sheet',key,sheetMark);
   const weeks=[];let weeksKept=0,weeksShared=0,sheetWeeks=0;
   for(const plan of plans){
    const kept=plan.kept&&plan.key?keptWeeks.get(plan.key)||(sheet?keptWeeks.get(sheetKeyOf(plan.key)):null):null;
    if(kept){weeksKept++;weeks.push(Promise.resolve({window:plan.window,json:kept}));continue;}
    // The week by what it is built from: its key, or, while its people are not known, its base and the employee lists.
    // Only a week that is kept is shared (with Stage 2 off, yesterday and today are built at every open, as before).
    // A sheet's week is shared only with a read of the same sheet; a read of a sheet also takes the register's week.
    const flightKey=!plan.kept?null:plan.base?fingerprint('attendance-week-flight',plan.base,peopleKey):plan.key;
    const ownFlight=flightKey&&sheet?fingerprint('attendance-week-flight-sheet',flightKey,sheetMark):flightKey;
    // Another read is building this very week: wait for it instead of building it too. A build that fails there is not
    // this read's failure: the week is then built here, as before.
    let shared=null;
    for(let tries=0;flightKey&&!shared&&tries<3;tries++){
     const key=buildingWeeks.has(flightKey)?flightKey:ownFlight,flying=buildingWeeks.get(key);if(!flying)break;
     shared=await sharedWeek(key,flying);
     watch.mark('shared');
    }
    if(shared){plan.key=shared.key;weeksShared++;weekFlights.shared++;weeks.push(Promise.resolve({window:plan.window,json:shared.json}));continue;}
    // Taken on here, before the cards are read, so a read that arrives meanwhile waits for it.
    const flight=ownFlight?claimWeek(ownFlight):null;if(flight)flights.push(flight);
    if(sheet)sheetWeeks++;
    const read=await lockedDayCards(client,{from:plan.range.contextFrom,to:plan.range.contextTo},{sites,locked,signatures,useStore:useDayStore,asText:true});
    watch.mark('cards');
    // One week is built at a time, so a month of cards is never held at once.
    if(building)await building;
    watch.mark('build');
    building=buildInWorker('attendance-week',{cardsJson:read.cardsJson,linksJson:plan.linksJson,mastersJson,attendance:plan.attendance,batches,filters:plan.range,hr,scope,punched:plan.punched,hrChanges:plan.hrChanges,now,...(plan.base?{people:true}:{}),...(sheet?{sheet}:{})})
     .then(built=>{
      const json=typeof built==='string'?built:built.json;
      if(plan.base){
       // The build names its people and the mark of their answers: the week is kept by that mark, and its questions under
       // its base key. A build that asked for somebody outside its list (none does) keeps no list: its week is built at
       // every read, as a week that is not kept, and counted for /api/health.
       const people=typeof built==='string'?null:built.people;
       if(people?.digest&&typeof people.questions==='string'){
        plan.key=weekKey(plan.base,people.digest);rememberMark(plan.base,peopleKey,people.digest);
        if(!plan.questions)keptPeople.set(plan.people,people.questions,ATTENDANCE_PEOPLE_KEEP_MS,{slot:fingerprint('attendance-week-people-slot',plan.slot),date:plan.window.to,sites:scope.sites});
       }else{peopleStats.outside++;plan.key=fingerprint('attendance-week',plan.base,'every employee line',peopleKey);}
      }
      if(plan.kept&&sheet)keptWeeks.set(sheetKeyOf(plan.key),json,ATTENDANCE_WEEK_KEEP_MS);
      else if(plan.kept)keptWeeks.set(plan.key,json,ATTENDANCE_WEEK_KEEP_MS,{slot:plan.slot,date:plan.window.to,sites:scope.sites});
      flight?.done({key:plan.key,json});
      return {window:plan.window,json};
     });
    // A build that fails while the next week is read is reported when it is awaited, not as an unhandled error; the
    // reads waiting for it build the week themselves.
    building.catch(error=>{flight?.fail(error);});
    weeks.push(building);
   }
   await client.query('COMMIT');
   client.release();client=null;
   const built=await Promise.all(weeks);
   building=null;
   watch.mark('build');
   // The weeks are joined and the answer written as JSON text on the worker too; it is sent as it is.
   const text=await buildInWorker('attendance-answer',{weeks:built,filters,hr,scope,locked:[...locked],only,otPay,site:cutSite,hrTimes,sheet});
   readyAnswers?.set(answerKeyOf(),text,plans.every(p=>p.old)?ATTENDANCE_WEEK_KEEP_MS:ATTENDANCE_RECENT_KEEP_MS);
   watch.mark('answer');
   steps=watch.done({...about,from:weeksKept===plans.length?'kept weeks':'build',weeks:plans.length,weeksKept,weeksShared,...(sheet?{sheetWeeks}:{}),mastersKept,byPeople});
   return text;
   }catch(error){
    // Dates this read had claimed and not built are given up, so no other read waits for them.
    for(const taken of claims)taken.fail(error);
    for(const flight of flights)flight.fail(error);
    if(client)await client.query('ROLLBACK').catch(()=>{});await building?.catch(()=>{});throw error;}
   finally{client?.release();}
   // fresh (Site Sheet vs Trip Card right after an OTP change, 6 Dec 2026): the lane keeps a finished answer 15 seconds and
   // lets the same request join a read already running. Such an answer was read before the change and would put the
   // changed line back on the screen. A fresh read does neither, and its answer takes their place.
   },req.fresh?{refresh:true}:polling?{priority:filters.from===filters.to,joinOnly:wait==='continue'}:undefined);
   const body=polling?await waitForRegister(job):await job;
   if(polling&&body===null)return res.set('Cache-Control','private, no-store').status(202).json({pending:true});
   if(steps?.header)res.set('Server-Timing',steps.header);
   res.set('Cache-Control','private, no-store').type('application/json').send(body);
  }catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}
 };
 app.get('/api/reports/manpower/attendance',...protect,readAttendance(false));
 // Site Sheet vs Trip Card: the register of the sheet's dates for one site and the sheet's people ({site,from,to,ids}).
 // POST /api/reports/manpower/attendance-sheet/duties, registered beside the other routes of that screen (log-book.mjs).
 const sheetDuties=(req,res,next)=>{
  const site=String(req.body?.site??'').trim(),ids=req.body?.ids;
  if(!site||site.length>200)return res.status(400).json({error:'Select the site of this attendance sheet.'});
  if(!siteAllowed(req.logBookScope,site))return res.status(403).json({error:'This location is not assigned to your login.'});
  if(!Array.isArray(ids)||ids.length>SHEET_MAX_PEOPLE)return res.status(400).json({error:`Check up to ${SHEET_MAX_PEOPLE} employees at a time.`});
  // fresh: asked right after an OTP change of that screen (see the lane note in readAttendance).
  const cut=sheetCut(site,ids),ask={query:{from:req.body?.from,to:req.body?.to},sheetCut:cut,fresh:req.body?.fresh===true};
  if(req.logBookScope?.sites===null)return readAttendance(false)({...ask,logBookScope:req.logBookScope},res,next);
  // A login of some sites (owner, 17 Dec 2026: "Yes, show them"): read as for every site, so a sheet person's duty at a
  // site the login does not have turns purple, not orange; then cut to the login (limitSheetAnswerToLogin in
  // shared/site-sheet-cut.mjs): of such a site only the date, site, shift and kind of log book of the sheet's own people.
  // quiet: this read is not a site list the login uses, so the 4 a.m. warm does not take it up.
  return readAttendance(false)({...ask,logBookScope:{sites:null},quiet:true},sheetLoginCut(res,next,cut,name=>siteAllowed(req.logBookScope,name)),next);
 };
 app.get('/api/integrations/hr/attendance',requireHrAttendance(),readAttendance(true));
 // What the HR feed signs now for every site, at most 31 days, asked by this server itself (no request, so every site):
 // exactly the answer HR Pulse gets for only=days. The nightly check sets HR Pulse's saved days against it
 // (server/services/hr-attendance-day-watch.mjs).
 const hrFeedDays=({from,to})=>new Promise((resolve,reject)=>{
  const refused=(status,body)=>reject(Object.assign(new Error(body?.error||'The attendance feed could not be read.'),{status}));
  const res={set(){return res;},type(){return res;},status(code){return {json:body=>refused(code,body)};},
   send(body){try{const days=JSON.parse(body).days;resolve(Array.isArray(days)?days:[]);}catch(error){reject(error);}}};
  void readAttendance(true)({query:{from,to,only:'days'},logBookScope:{sites:null}},res,reject).catch(reject);
 });
 // The register's own answer (the same as GET /api/reports/manpower/attendance) for a read the server makes itself: the Final
 // Attendance Roster reads one site's month through it (server/routes/final-roster.mjs), so both always count the same duties.
 // scope: the site access of the read ({sites:[canonical site names]} or {sites:null}); at most 31 days.
 // warm (the 4 a.m. warm): the answer is made and kept as for a person, but not read back here, and no site list is noted.
 const attendanceRead=({from,to,scope,warm=false})=>new Promise((resolve,reject)=>{
  const refused=(status,body)=>reject(Object.assign(new Error(body?.error||'The attendance could not be read.'),{status}));
  const res={set(){return res;},type(){return res;},status(code){return {json:body=>refused(code,body)};},
   send(body){if(warm)return resolve(true);try{resolve(JSON.parse(body));}catch(error){reject(error);}}};
  void readAttendance(false)({query:{from,to},logBookScope:{sites:scope?.sites??null},warm},res,reject).catch(reject);
 });
 // The 4 a.m. warm (server/services/report-scopes.mjs): the reads people make, for a site list (null: every site), as the
 // dashboard's Sr 3 OT & Multiple Duties, Sr 6 Attendance Shift-wise (the Equipment Wise view) and Sr 5 / the menu's
 // attendance register make them, and the HR feed as HR Pulse reads it. What is missing is built and kept under the same
 // keys; OT and Shift-wise put no answer together, the register keeps its answer in memory for the first open here.
 const warmRequest=sites=>({query:{},logBookScope:{sites},warm:true});
 const warm={
  ot:({from,to,sites=null})=>readOtWeeks(warmRequest(sites),manpowerFilters({from,to}),{},{piecesOnly:true}),
  shiftWise:({from,to,sites=null})=>readWeeks(warmRequest(sites),manpowerFilters({from,to}),'equipment',{piecesOnly:true}),
  register:({from,to,sites=null})=>attendanceRead({from,to,scope:{sites},warm:true}),
  hrFeed:({from,to})=>hrFeedDays({from,to}).then(days=>days.length),
 };
 // Earlier red / orange repeats per driver, read only when someone asks for them.
 // Only the card fields that decide a duty are read, one week at a time, from all three log books.
 app.get('/api/reports/manpower/ot-history',...protect,async(req,res,next)=>{
  let client;
  try{
   const filters=manpowerFilters(req.query),windows=otHistoryWindows(filters.from);
   if(filters.site)requireLogBookSite(req.logBookScope,filters.site);
   const period={historyFrom:windows[0]?.from||null,historyTo:windows.at(-1)?.to||null,historyDays:OT_HISTORY_DAYS};
   if(!windows.length)return res.set('Cache-Control','private, no-store').json({...period,drivers:[]});
   await ensureBooks();
   const body=await lane.run(reportKey('ot-history',req),async()=>{
   try{
   client=await pool.connect();
   await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   let sites=await filterLogBookSites(client,req.logBookScope);
   if(filters.site){if(sites===null)sites=(await activeBookReader(client).query('SELECT DISTINCT site FROM mis_log_books WHERE book_date BETWEEN $1 AND $2',[period.historyFrom,filters.from])).rows.map(r=>r.site);sites=sites.filter(site=>canonicalSiteName(site)===canonicalSiteName(filters.site));}
   const masters=await reportMasters(client),events=[];
   for(const window of windows){
    const range=manpowerFilters({...window,site:filters.site}),rows=await slimCards(client,range,sites,HISTORY_CARD_FIELDS,{drill:true});
    events.push(...buildManpowerReport({records:rows.filter(r=>siteAllowed(req.logBookScope,r.site)),...masters,filters:range}).ot);
   }
   await client.query('COMMIT');
   return {...period,drivers:otHistorySummary(events,filters.from)};
   }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});throw error;}
   finally{client?.release();client=null;}
   });
   res.set('Cache-Control','private, no-store').json(body);
  }catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}
 });
 // OT & Multiple Duties › Duties at another site (MIS, 26 Dec 2026, "Point 01 - Other Site OT Details in MIS"; rules in
 // shared/other-site-duties.mjs): every duty of the dates on a card of a site other than the person's own site, with its
 // shift, trips, hours and what allowed it, for the login's sites (the person's own site or the site worked at).
 // The cards are read for EVERY site, as the server (withoutRowSecurityRequest): under row security a read made as a
 // one-site login returns that site's cards only, which is exactly what this list must get past. Nothing of another site
 // leaves the worker but those duties (otherSiteDutiesJson). The dates' pieces are the ones an all-sites login's OT
 // screen keeps, so they are shared with it. It is not noted for the 4 a.m. warm. fresh=1: Refresh on the screen.
 const OTHER_SITE_PEOPLE_SQL=`SELECT COALESCE(json_agg(json_build_object(${OTHER_SITE_PEOPLE_FIELDS.map(field=>`'${field}',record_data->'${field}'`).join(',')}) ORDER BY id),'[]'::json)::text AS people
  FROM master_records WHERE master_name='Employee master'`;
 const otherSiteExtra=(filters,deputations)=>async()=>{
  const peopleJson=(await pool.query(OTHER_SITE_PEOPLE_SQL)).rows[0]?.people||'[]';
  // Before the first one-date OTP the register does not exist yet: no line, not a fault.
  let dayWorks=[];
  try{dayWorks=(await pool.query('SELECT employee_number,employee_ref,work_site,work_date::text AS work_date,approved_by FROM mis_employee_day_works WHERE work_date BETWEEN $1 AND $2 ORDER BY work_date,id',[filters.from,filters.to])).rows;}
  catch(error){if(error?.code!=='42P01')throw error;}
  return {peopleJson,dayWorks,deputations:await deputations()};
 };
 app.get('/api/reports/manpower/other-site-duties',...protect,async(req,res,next)=>{
  try{
   const filters=manpowerFilters({from:req.query.from,to:req.query.to});
   await ensureBooks();
   const sites=req.logBookScope?.sites??null,fresh=req.query.fresh==='1';
   const every={query:{from:filters.from,to:filters.to},logBookScope:{sites:null}};
   const body=await asServer(()=>readOtWeeks(every,filters,{},{otherSite:{sites,extra:otherSiteExtra(filters,otherSiteDeputations)},fresh}));
   res.set('Cache-Control','private, no-store').type('application/json').send(body);
  }catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}
 });
 // OT counts per driver for the month and the calendar year of the report's To date, with each driver's
 // flagged duties for that year. One site at a time, one month per read, no long transaction.
 app.get('/api/reports/manpower/ot-drivers',...protect,async(req,res,next)=>{
  let client;
  try{
   const site=typeof req.query.site==='string'?req.query.site.trim():'',range=typeof req.query.to==='string'?otYearWindows(req.query.to,today()):null;
   if(!range||!site||site.length>200)return res.status(400).json({error:'Open a site and choose a valid date to see month and year OT counts.'});
   requireLogBookSite(req.logBookScope,site);
   const {windows,...period}=range;
   if(!windows.length)return res.set('Cache-Control','private, no-store').json({...period,drivers:[]});
   await ensureBooks();
   const body=await lane.run(reportKey('ot-drivers',req),async()=>{
   try{
   client=await pool.connect();
   let sites=await filterLogBookSites(client,req.logBookScope);
   if(sites===null)sites=(await activeBookReader(client).query('SELECT DISTINCT site FROM mis_log_books WHERE book_date BETWEEN $1 AND $2',[period.yearFrom,period.yearTo])).rows.map(r=>r.site);
   sites=sites.filter(name=>canonicalSiteName(name)===canonicalSiteName(site));
   const masters=await reportMasters(client),events=[],duties=[];
   for(const window of windows){
    const filters=manpowerFilters({...window,site}),rows=await slimCards(client,filters,sites,HISTORY_CARD_FIELDS,{drill:true});
    const report=buildManpowerReport({records:rows.filter(r=>siteAllowed(req.logBookScope,r.site)),...masters,filters});
    events.push(...report.ot);
    // Actual duties from the same read: one per driver, date and shift, on saved VLB and ELB cards.
    for(const r of report.attendanceEquipment)if(r.actual)duties.push({employeeKey:r.employeeKey,siteKey:r.siteKey,date:r.date});
   }
   return {...period,drivers:otDriverTally(events,period,duties)};
   }finally{client?.release();client=null;}
   });
   res.set('Cache-Control','private, no-store').json(body);
  }catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}
 });
 // kept: the database tier of the stores (flush: every write queued so far made; stats: per store).
 return {hrFeedDays,attendanceRead,sheetDuties,warm,otReading,kept:{flush:()=>Promise.all(keptStores.map(store=>store.flush())),stats:()=>keptStores.map(store=>store.stats()),masters:()=>keptMasters.stats?.()??null,people:()=>({...peopleStats}),flights:()=>({...weekFlights,building:buildingWeeks.size,waiting:waitingWeeks})}};
}

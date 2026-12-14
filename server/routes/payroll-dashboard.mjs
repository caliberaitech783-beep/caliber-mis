import {idLabel} from '../../shared/trial-id.mjs';
import {activeBookReader} from '../../shared/active-log-books.mjs';
// Payroll Dashboard (owner, 2 Dec 2026): a page of its own, Sr No wise. Sr 1 · Salary status, site-wise is the table
// of his photo read live: one line per site with the days locked and waiting, the roster, the salary sheets and the
// salary master's counts (shared/payroll-dashboard.mjs).
// Reads only. It never calls the Salary master screen's read (that one saves the lines it builds), never waits for
// HR Pulse, and no bank detail or amount leaves it. The answer of all sites is worked out once and kept for a minute;
// each login gets the sites whose salary it may see (Office HR, RHR, Director of the site, or an MIS administrator).
// "Waiting with" (owner, 2 Dec 2026: "add waiting with column in Sr 1") is never worked out here: it is the Salary
// Tracker's own line of the site (tracker.places), so Sr 1 and Sr 2 cannot say different things.
// Owner, 3 Dec 2026: "give me drill down option till the end and give me all the details step wise and also give me a
// note serial no wise where are we making some exceptions". A date of Sr 1 opens its approvals (day), the people on
// duty (dayPeople) and one person's cards (cards); Sr 3 lists every exception of the month, site-wise (exceptions,
// exceptionsOf). People on duty and the cards are the attendance register's own answer (attendanceRead, the read the
// Final Attendance Roster uses): they are the one place where the dashboard may wait for HR Pulse, as the register
// does for the biometric punches. Every other read here still never waits for it.
import {isMisAdministrator} from '../../shared/mis-admin-access.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {REGION_DATA} from '../../shared/region-scope.mjs';
import {validMonth,monthLabel,lineNumber} from '../../shared/final-roster.mjs';
import {rosterHistory,rosterPeople,personDays,personHead,sheetLines,sheetHistory,peopleLines,PEOPLE_LISTS} from '../../shared/payroll-steps.mjs';
import {siteLine,totalLine,dayBoxes,dayHolders,monthDates,PAYROLL_LISTS,SCHEME_SHORT} from '../../shared/payroll-dashboard.mjs';
import {dayTrailLines,dayWords,dutyLines,cardLines,cardReviews,monthExceptions,exceptionCounts,exceptionTotal,groupOfKind,standingExceptions,EXCEPTION_GROUPS,SALARY_EXCEPTION_ACTIONS} from '../../shared/payroll-exceptions.mjs';
import {lockedSiteDays} from '../rules/manpower-report.mjs';

const SITES=REGION_DATA.flatMap(region=>region.sites);
// Payroll in Pulse-II starts with November 2026: no date before it is opened.
const PAYROLL_FIRST_DATE='2026-11-01';
export const PAYROLL_DASHBOARD_KEEP_MS=60_000;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const lower=value=>String(value||'').trim().toLowerCase();

export const WAITING_UNREAD='"Waiting with" could not be read just now; the other columns are as they stand. Press Refresh in a minute.';

// tracker: the Salary Tracker ({places({month,sites}) → its Step 1 line of each site}); without one the column stays empty.
// attendanceRead: ({from,to,scope}) → the attendance register's answer (server/routes/manpower-report-api.mjs); without
// one, People on duty and the cards cannot be opened.
export function createPayrollDashboard({pool,approval,roster,salary,tracker=null,attendanceRead=null,now=()=>Date.now(),keepMs=PAYROLL_DASHBOARD_KEEP_MS}){
 const kept=new Map();
 // One reading serves everybody for keepMs; a failed one is not kept.
 const keep=(key,read)=>{
  const held=kept.get(key);
  if(held&&now()-held.at<keepMs)return held.answer;
  for(const [old,one] of kept)if(now()-one.at>=keepMs)kept.delete(old);
  const answer=Promise.resolve().then(read);
  kept.set(key,{at:now(),answer});
  answer.catch(()=>{if(kept.get(key)?.answer===answer)kept.delete(key);});
  return answer;
 };
 async function rosters(month){
  await roster.ensure();
  const {rows}=await pool.query('SELECT site_key,roster1,roster2,locked_at,locked_by,locked_name,trail FROM mis_final_roster_months WHERE month=$1',[month]);
  return new Map(rows.map(row=>[row.site_key,{roster1:row.roster1||null,roster2:row.roster2||null,lockedAt:row.locked_at||null,lockedBy:row.locked_name||row.locked_by||'',trail:row.trail||[]}]));
 }
 // The rows of a read; none when the table is not made yet (a payroll screen nobody has opened on this server).
 const rowsOf=async(sql,params=[])=>{
  try{return (await activeBookReader(pool).query(sql,params)).rows;}
  catch(error){if(error?.code==='42P01'||/relation .* does not exist/i.test(String(error?.message)))return null;throw error;}
 };
 // The site's dates the attendance register holds ("siteKey|date"), by the register's own rule (lockedSiteDays: every
 // batch closed and the closed shifts make the whole day). null when the batches could not be read: nothing is guessed.
 async function registerDays(from,until){
  const batches=await rowsOf('SELECT site,book_date::text AS report_date,shift,closed_at FROM mis_vlb_batches WHERE deleted_at IS NULL AND archived_at IS NULL AND book_date BETWEEN $1::date AND $2::date',[from,until]);
  if(!batches)return null;
  const shifts=(await rowsOf("SELECT id,record_data FROM master_records WHERE master_name='Shift Master' ORDER BY id")||[]).map(row=>({...row.record_data,id:String(row.id)}));
  return lockedSiteDays(shifts,batches);
 }
 // Everything of one month for every site. One group of reads after another, so no more than two connections are held.
 const facts=month=>keep('month:'+month,async()=>{
  const attendance=await approval.overview({login:'',admin:true});
  const [rosterOf,runs]=await Promise.all([rosters(month),salary.monthRuns({month})]);
  const master=await keep('master',()=>salary.masterGlance());
  const waits=await waiting(month);
  const register=await registerDays(attendance.from,attendance.until);
  return {at:new Date(now()).toISOString(),attendance,rosterOf,runs,masterOf:new Map(master.sites.map(one=>[one.siteKey,one])),hrWarning:master.hrWarning||'',waitingOf:waits.of,waitingWarning:waits.warning,registerDays:register};
 });
 // The tracker's line of every site, after the other reads (its queries run one after the other). A tracker read that
 // fails must not take Sr 1 down: the column is left empty and the page says so.
 async function waiting(month){
  if(!tracker)return {of:new Map(),warning:''};
  try{return {of:new Map((await tracker.places({month,sites:SITES})).map(line=>[canonicalSiteName(line.site),line])),warning:''};}
  catch(error){console.error('[payroll-dashboard] "Waiting with" was not read:',error?.message||error);return {of:new Map(),warning:WAITING_UNREAD};}
 }
 const siteFacts=(all,site,month)=>{
  const siteKey=canonicalSiteName(site);
  return {site,siteKey,month,from:all.attendance.from,until:all.attendance.until,days:all.attendance.days.filter(day=>day.siteKey===siteKey),noBatch:all.attendance.noBatch.filter(one=>one.siteKey===siteKey),
   roster:all.rosterOf.get(siteKey)||null,runs:all.runs.filter(run=>run.siteKey===siteKey),master:all.masterOf.get(siteKey)||null,tracker:all.waitingOf.get(siteKey)||null,registerDays:all.registerDays||null};
 };
 const month_=value=>{if(!validMonth(value))throw fail(400,'Choose a month from November 2026.');return value;};

 // Sr 1 · Step 1: the lines of the login's sites and their total.
 async function status({month,user}){
  month_(month);
  const [roles,all]=await Promise.all([salary.rolesFor(user),facts(month)]);
  const lines=SITES.filter(site=>roles(site).view).map(site=>siteLine(siteFacts(all,site,month)));
  const {from,until}=all.attendance,dates=monthDates(month);
  return {month,monthLabel:monthLabel(month),asOf:all.at,window:{from,until,daysInMonth:dates.length,daysInWindow:dates.filter(date=>date>=from&&date<=until).length},
   hrWarning:all.hrWarning,waitingWarning:all.waitingWarning,sites:lines,total:lines.length>1?totalLine(lines):null};
 }
 // Sr 1 · Step 2: what is behind a figure of one site.
 async function site({site:asked,month,list,user}){
  month_(month);
  const name=SITES.find(one=>canonicalSiteName(one)===canonicalSiteName(asked));
  if(!name)throw fail(400,'Choose a site.');
  if(!PAYROLL_LISTS.includes(list))throw fail(400,'Choose what to open: days, roster, salary sheets, people, not on master, or no bank details.');
  if(!(await salary.rolesFor(user))(name).view)throw fail(403,`Salary of ${name} is not given to your login.`);
  const one=siteFacts(await facts(month),name,month),head={site:name,month,monthLabel:monthLabel(month),list};
  if(list==='days'){
   const names=await approval.loginNames();
   return {...head,boxes:dayBoxes(one),registerRead:Boolean(one.registerDays),holders:dayHolders(one).map(({logins,...holder})=>({...holder,names:logins.map(login=>names.get(lower(login))||login)}))};
  }
  // The roster's history: its two final marks, each lock and each unlocking, as the Final Attendance Roster kept them.
  if(list==='roster')return {...head,locked:Boolean(one.roster?.lockedAt),history:rosterHistory(one.roster)};
  if(list==='sheets')return {...head,sheets:await sheetsOf(one)};
  const people=peopleLines(one.master?.lines,list);
  // The two older lists keep their own columns (what is missing; nothing more for no bank details), with the number a line opens by.
  if(list==='not-on-master'||list==='no-bank')return {...head,people:people.map(({scheme,onMaster,bank,...line})=>line)};
  return {...head,listLabel:PEOPLE_LISTS[list],rosterLocked:Boolean(one.roster?.lockedAt),people};
 }
 // The live sheets of one site and month with who saved each, how many employees it holds (the count only), its RHR
 // pass and approval, the holds that stand and its bank file. Named columns only: no line, total or amount is read.
 async function sheetsOf(one){
  if(!one.runs.length)return [];
  const numbers=one.runs.map(run=>run.calcNo),at=[one.siteKey,one.month,numbers];
  const saved=await rowsOf('SELECT calc_no AS "calcNo",COALESCE(NULLIF(saved_name,\'\'),saved_by) AS "savedBy",saved_at AS "savedAt",jsonb_array_length(lines) AS employees FROM mis_salary_runs WHERE site_key=$1 AND month=$2 AND calc_no=ANY($3::text[])',at)||[];
  const trail=await rowsOf('SELECT calc_no AS "calcNo",action,COALESCE(NULLIF(by_name,\'\'),by_login) AS by,at FROM mis_salary_trail WHERE site_key=$1 AND month=$2 AND calc_no=ANY($3::text[]) AND action=ANY($4::text[])',[...at,['rhr-passed','approved','sent-back','reopened','re-run-reopened']])||[];
  const holds=await rowsOf('SELECT calc_no AS "calcNo" FROM mis_salary_holds WHERE site_key=$1 AND month=$2 AND calc_no=ANY($3::text[]) AND ended_at IS NULL',at)||[];
  const files=await rowsOf('SELECT calc_no AS "calcNo",file_no AS "fileNo",exported_at AS "exportedAt",COALESCE(NULLIF(exported_name,\'\'),exported_by) AS "exportedBy" FROM mis_salary_bank_files WHERE site_key=$1 AND month=$2 AND calc_no=ANY($3::text[]) AND kind=\'main\'',at)||[];
  return sheetLines({site:one.site,month:one.month,liveLock:one.roster?.lockedAt||null,runs:one.runs,saved,trail,holds,files});
 }
 // Sr 1 · the people of the roster as it was locked: the stored roster's salary lines (days only, no amount).
 async function rosterPeopleOf({site:asked,month,user}){
  month_(month);
  const name=await siteOf(asked,user),siteKey=canonicalSiteName(name);
  const row=(await rowsOf('SELECT locked_at,COALESCE(NULLIF(locked_name,\'\'),locked_by) AS locked_by,snapshot->\'salary\' AS salary FROM mis_final_roster_months WHERE site_key=$1 AND month=$2',[siteKey,month])||[])[0];
  const head={site:name,siteKey,month,monthLabel:monthLabel(month)};
  if(!row?.locked_at)return {...head,locked:false,lines:[],total:null};
  return {...head,locked:true,lockedAt:row.locked_at,lockedBy:row.locked_by||'',...rosterPeople(row.salary)};
 }
 // One person of the stored roster, day by day: the mark and the note the roster wrote on each date.
 async function person({site:asked,month,employee,user}){
  month_(month);
  const number=String(employee||'').trim();
  if(!/^[1-9]\d{0,8}$/.test(number))throw fail(400,'Choose a person.');
  const name=await siteOf(asked,user),siteKey=canonicalSiteName(name),head={site:name,siteKey,month,monthLabel:monthLabel(month),number,employeeId:idLabel('CMPL',number)};
  const state=(await rowsOf('SELECT locked_at FROM mis_final_roster_months WHERE site_key=$1 AND month=$2',[siteKey,month])||[])[0];
  if(!state?.locked_at)return {...head,locked:false,found:false,days:[]};
  const row=(await rowsOf('SELECT p AS person FROM mis_final_roster_months m CROSS JOIN LATERAL jsonb_array_elements(m.snapshot->\'people\') AS p WHERE m.site_key=$1 AND m.month=$2 AND m.locked_at IS NOT NULL AND p->>\'number\'=$3 LIMIT 1',[siteKey,month,number])||[])[0];
  if(!row?.person)return {...head,locked:true,found:false,days:[]};
  return {...head,locked:true,found:true,...personHead(row.person),days:personDays(row.person,month)};
 }
 // The history of one salary sheet: every step the salary screens kept for it, in their own words. No amount: a
 // trail entry's details are never read.
 async function sheet({site:asked,month,calc,user}){
  month_(month);
  const calcNo=String(calc||'').trim();
  if(!/^[A-Za-z0-9-]{1,40}$/.test(calcNo))throw fail(400,'Choose a salary sheet.');
  const name=await siteOf(asked,user),siteKey=canonicalSiteName(name);
  const run=(await rowsOf('SELECT calc_no AS "calcNo",scheme,status,COALESCE(NULLIF(saved_name,\'\'),saved_by) AS "savedBy",saved_at AS "savedAt" FROM mis_salary_runs WHERE site_key=$1 AND month=$2 AND calc_no=$3',[siteKey,month,calcNo])||[])[0];
  if(!run)throw fail(404,'This salary sheet is not of this site and month.');
  const trail=await rowsOf('SELECT action,role,COALESCE(NULLIF(by_name,\'\'),by_login) AS by,at,employee_number AS "employeeNumber",employee_name AS "employeeName",remark FROM mis_salary_trail WHERE site_key=$1 AND month=$2 AND calc_no=$3 ORDER BY at,id',[siteKey,month,calcNo])||[];
  return {site:name,siteKey,month,monthLabel:monthLabel(month),calcNo,scheme:SCHEME_SHORT[run.scheme]||run.scheme,history:sheetHistory({run,trail})};
 }
 // A real date of the calendar (31 November is none), from the first date of payroll here.
 const validDate=date=>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(date)))return false;
  const at=new Date(date+'T00:00:00Z');
  // Not a date still to come (a day's margin for IST): nothing can be on duty then, and the register is not asked.
  return !Number.isNaN(at.getTime())&&at.toISOString().slice(0,10)===date&&date>=PAYROLL_FIRST_DATE&&date<=new Date(now()+2*86400000).toISOString().slice(0,10);
 };
 // The site asked for, by its name here, once the login may see its salary.
 async function siteOf(asked,user){
  const name=SITES.find(one=>canonicalSiteName(one)===canonicalSiteName(asked));
  if(!name)throw fail(400,'Choose a site.');
  if(!(await salary.rolesFor(user))(name).view)throw fail(403,`Salary of ${name} is not given to your login.`);
  return name;
 }
 const dated=date=>{if(!validDate(date))throw fail(400,'Choose a date from 1 November 2026.');return date;};

 // Sr 1 · Step 3 · Approvals of one date: the day's own history (who, when, from where, why), its batches and cards.
 // The trail is the one Step 2 was drawn from; a date that left the approval screen's list (a "No work at site" mark
 // reopened with an OTP) is read from its saved line, so its history is not lost.
 async function day({site:asked,date,user}){
  dated(date);
  const name=await siteOf(asked,user),siteKey=canonicalSiteName(name),month=date.slice(0,7);
  const one=siteFacts(await facts(month_(month)),name,month),listed=one.days.find(line=>line.date===date)||null,box=dayBoxes(one).find(line=>line.date===date)||null;
  const saved=listed?null:(await rowsOf('SELECT trail FROM mis_attendance_days WHERE site_key=$1 AND book_date=$2::date',[siteKey,date])||[])[0]||null;
  const marks=(await rowsOf('SELECT reason,marked_by,marked_name,marked_at,removed_at,removed_by,removed_reason FROM mis_attendance_no_work WHERE site_key=$1 AND book_date=$2::date ORDER BY marked_at',[siteKey,date])||[])
   .map(row=>({reason:row.reason,by:row.marked_name||row.marked_by,at:row.marked_at,removedAt:row.removed_at||null,removedBy:row.removed_by||'',removedReason:row.removed_reason||''}));
  // The approval screen's own words for the day. It knows only a date of its window that has a batch or a mark.
  let detail=null;
  if(listed)try{detail=await approval.dayDetail({site:name,date});}catch(error){if(error?.status!==404)throw error;}
  const names=detail?.batches?.length?await approval.loginNames():new Map();
  const closed=detail?.batches?.length?new Map((await rowsOf('SELECT id::text AS id,closed_at FROM mis_vlb_batches WHERE id::text=ANY($1::text[])',[detail.batches.map(batch=>String(batch.id))])||[]).map(row=>[row.id,row.closed_at])):new Map();
  const batches=(detail?.batches||[]).map(batch=>({shift:batch.shift,closed:Boolean(batch.closed),closedAt:closed.get(String(batch.id))||null,createdBy:names.get(lower(batch.createdBy))||batch.createdBy||''}));
  return {site:name,siteKey,date,stands:box?.label||'',state:box?.state||'',counted:box?.counted||'',countedLabel:box?.countedLabel||'',lockedAt:box?.lockedAt||null,lockedBy:box?.lockedBy||'',
   trail:dayTrailLines(listed?listed.trail:saved?.trail),batches,summary:detail?.summary||null,marks,words:dayWords({stands:box?.label||'',batches,summary:detail?.summary||null,marks})};
 }
 // The attendance register's answer for one site and date, kept for a minute. It is the register's own read: it asks
 // who punched (HR Pulse is waited for a few seconds at most, as the register waits) and takes its place in the lane.
 const registerOf=(siteKey,date)=>{
  if(!attendanceRead)throw fail(503,'The attendance register cannot be read from this page just now.');
  return keep('people:'+siteKey+'|'+date,()=>attendanceRead({from:date,to:date,scope:{sites:[siteKey]}}));
 };
 // The register's lines of one site and date. A date the register does not hold has nobody on duty: nothing is
 // worked out for it here, whatever the answer carries.
 const peopleOf=async(siteKey,date)=>{
  const answer=await registerOf(siteKey,date),counted=(answer.lockedDays||[]).includes(siteKey+'|'+date);
  return {answer,counted,lines:counted?dutyLines(answer,{siteKey,date}):[]};
 };
 // Sr 1 · Step 4 · People on duty of one date: exactly the register's duties and presence, and what it left out.
 async function dayPeople({site:asked,date,user}){
  dated(date);
  const name=await siteOf(asked,user),siteKey=canonicalSiteName(name),{counted,lines}=await peopleOf(siteKey,date);
  const month=date.slice(0,7),box=validMonth(month)?dayBoxes(siteFacts(await facts(month),name,month)).find(line=>line.date===date)||null:null;
  return {site:name,siteKey,date,counted,reason:counted?'':box?.countedLabel&&box.counted!=='yes'?box.countedLabel:'This date is not in the attendance register: it counts a date only when every batch is closed and the closed shifts make the whole day.',
   lines:lines.map(({books,employeeKey,onCard,doors,...line})=>({...line,cards:books.join('; ')})),duties:lines.filter(line=>line.counted).length,people:new Set(lines.filter(line=>line.counted).map(line=>line.open)).size};
 }
 // Sr 1 · Step 5 · the cards of one person on one date: the saved cards behind the register's duties, read only.
 async function cards({site:asked,date,employee,user}){
  dated(date);
  const key=String(employee||'').trim();
  if(!key||key.length>120)throw fail(400,'Choose a person.');
  const name=await siteOf(asked,user),siteKey=canonicalSiteName(name),{answer,lines}=await peopleOf(siteKey,date);
  // From a day of the roster the person is known by the employee number ("n:812"), as the roster knows its people.
  const byNumber=/^n:[1-9]\d{0,8}$/.test(key)?key.slice(2):'';
  const mine=lines.filter(line=>byNumber?lineNumber({employeeId:line.employeeId})===byNumber:line.open===key);
  if(!mine.length)throw fail(404,'This person has no duty on this date at this site.');
  // A presence line that came from a card (a second operator, a card saved with 0 trips) keeps no card number in the
  // register's answer: its cards are the saved cards of its machine on the date, of its shift where the card says one.
  for(const line of mine.filter(one=>one.onCard&&!one.books.length&&one.doors?.length)){
   const onDate=(await rowsOf('SELECT book_no,site,data FROM mis_log_books WHERE deleted_at IS NULL AND book_date=$1::date ORDER BY book_no',[date])||[])
    .filter(row=>canonicalSiteName(row.site)===siteKey&&line.doors.includes(String(row.data?.door||row.data?.rigNo||'').trim()));
   const shiftOf=row=>String(row.data?.manualShift||row.data?.shift||row.data?.shiftPeriod||row.data?.shiftName||'').trim(),sameShift=onDate.filter(row=>shiftOf(row)===line.shift);
   line.books=(sameShift.length?sameShift:onDate).map(row=>String(row.book_no));
  }
  const numbers=[...new Set(mine.flatMap(line=>line.books))];
  const saved=numbers.length?(await rowsOf('SELECT book_no,book_type,site,data,created_by,created_at,updated_at,revision FROM mis_log_books WHERE deleted_at IS NULL AND book_date=$1::date AND book_no=ANY($2::text[]) ORDER BY book_no',[date,numbers])||[]).filter(row=>canonicalSiteName(row.site)===siteKey):[];
  const made=cardLines({duties:mine,saved,reviews:cardReviews(answer,{siteKey,date})}),names=made.cards.some(card=>card.savedBy)?await approval.loginNames():new Map();
  return {site:name,siteKey,date,employeeId:mine[0].employeeId,employeeName:mine[0].employeeName,cards:made.cards.map(card=>({...card,savedBy:names.get(lower(card.savedBy))||card.savedBy})),entries:made.entries};
 }

 // Sr 3 · Exceptions: every row of the month the payroll screens kept about something done differently, all sites,
 // read once and kept for a minute. Named columns only: no sheet line, total, amount or bank detail is read.
 const exceptionFacts=month=>keep('exceptions:'+month,async()=>{
  const all=await facts(month),dates=monthDates(month),first=dates[0],last=dates.at(-1),none=rows=>rows||[];
  const days=none(await rowsOf('SELECT site_key AS "siteKey",book_date::text AS date,level,status,trail,locked_at AS "lockedAt" FROM mis_attendance_days WHERE book_date BETWEEN $1::date AND $2::date',[first,last]));
  const noWorkLive=new Set(none(await rowsOf('SELECT site_key,book_date::text AS date FROM mis_attendance_no_work WHERE removed_at IS NULL AND book_date BETWEEN $1::date AND $2::date',[first,last])).map(row=>row.site_key+'|'+row.date));
  const hrChanges=none(await rowsOf(`SELECT site_key AS "siteKey",book_date::text AS date,shift,employee_id AS "employeeId",employee_name AS "employeeName",mark,reason,COALESCE(NULLIF(requested_name,''),requested_by) AS by,used_at AS at,start_time AS start,end_time AS "end"
   FROM mis_hr_attendance_changes WHERE status='used' AND book_date BETWEEN $1::date AND $2::date`,[first,last]));
  const punches=none(await rowsOf(`SELECT site_key AS "siteKey",book_date::text AS date,employee_number AS "employeeNumber",employee_name AS "employeeName",decision,reason,COALESCE(NULLIF(decided_name,''),decided_by) AS by,decided_at AS at
   FROM mis_roster_punch_sanctions WHERE book_date BETWEEN $1::date AND $2::date`,[first,last]));
  const staffOt=none(await rowsOf(`SELECT site_key AS "siteKey",employee_number AS "employeeNumber",employee_name AS "employeeName",ot_days AS "otDays",reason,COALESCE(NULLIF(entered_name,''),entered_by) AS by,entered_at AS at
   FROM mis_roster_staff_ot WHERE month=$1`,[month]));
  const replacedRuns=none(await rowsOf('SELECT site_key AS "siteKey",calc_no AS "calcNo",scheme,replaced_at AS "replacedAt",replaced_by AS "replacedBy" FROM mis_salary_runs WHERE month=$1 AND replaced_at IS NOT NULL AND calc_no IS NOT NULL',[month]))
   .map(row=>({...row,schemeLabel:SCHEME_SHORT[row.scheme]||''}));
  const salaryTrail=none(await rowsOf(`SELECT site_key AS "siteKey",calc_no AS "calcNo",action,COALESCE(NULLIF(by_name,''),by_login) AS by,at,employee_number AS "employeeNumber",employee_name AS "employeeName",remark
   FROM mis_salary_trail WHERE month=$1 AND action=ANY($2::text[])`,[month,[...SALARY_EXCEPTION_ACTIONS]]));
  const rosters=[...all.rosterOf].map(([siteKey,one])=>({siteKey,trail:one.trail}));
  // Where a row kept only the login, the line says the person's name (the same names the approval screens show).
  const names=await approval.loginNames();
  return {at:new Date(now()).toISOString(),from:all.attendance.from,until:all.attendance.until,
   lines:monthExceptions({days,noWorkLive,registerDays:all.registerDays,hrChanges,punches,staffOt,rosters,replacedRuns,salaryTrail}).map(line=>({...line,by:names.get(lower(line.by))||line.by}))};
 });
 // Sr 3 · Step 1: one line per site of the login, the number of exception lines in each column, and the line of all.
 async function exceptions({month,user}){
  month_(month);
  const [roles,all]=await Promise.all([salary.rolesFor(user),exceptionFacts(month)]);
  const sites=SITES.filter(site=>roles(site).view).map(site=>{const siteKey=canonicalSiteName(site);return {site,siteKey,counts:exceptionCounts(all.lines.filter(line=>line.siteKey===siteKey))};});
  return {month,monthLabel:monthLabel(month),asOf:all.at,groups:EXCEPTION_GROUPS.map(({key,label})=>({key,label})),standing:standingExceptions({month,from:all.from,until:all.until}),sites,total:sites.length>1?exceptionTotal(sites):null};
 }
 // Sr 3 · Step 2: the numbered lines of one site, all of them or those of one column.
 async function exceptionsOf({site:asked,month,group='',user}){
  month_(month);
  if(group&&!EXCEPTION_GROUPS.some(one=>one.key===group))throw fail(400,'Choose a column of the exceptions.');
  const name=await siteOf(asked,user),siteKey=canonicalSiteName(name),all=await exceptionFacts(month);
  return {site:name,siteKey,month,monthLabel:monthLabel(month),group,groupLabel:EXCEPTION_GROUPS.find(one=>one.key===group)?.label||'',
   lines:all.lines.filter(line=>line.siteKey===siteKey&&(!group||groupOfKind(line.kind)===group)).map(({siteKey:_,...line})=>line)};
 }
 // Sr 4 · Trip Card OT vs Final Roster (owner, 9 Dec 2026: "i need this report to be in dashboard in HR"): the sites whose
 // salary the login may see, and one site's differences (roster.otDifference, shared/ot-roster-difference.mjs). Reads only.
 async function otSites({user}){const roles=await salary.rolesFor(user);return {sites:SITES.filter(name=>roles(name).view)};}
 async function otDifference({site:asked,month,user}){month_(month);const name=await siteOf(asked,user);return roster.otDifference({site:name,month});}
 return {status,site,day,dayPeople,cards,exceptions,exceptionsOf,rosterPeople:rosterPeopleOf,person,sheet,otSites,otDifference};
}

export function registerPayrollDashboard(app,{dashboard,requireSession,isAdministrator=session=>isMisAdministrator(session)}){
 const wrap=fn=>async(req,res,next)=>{try{res.set('Cache-Control','no-store');await fn(req,res);}catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}};
 const user=req=>({login:lower(req.session?.login||req.session?.name),name:String(req.session?.name||req.session?.login||'').trim(),administrator:isAdministrator(req.session)});
 app.get('/api/payroll-dashboard/status',requireSession,wrap(async(req,res)=>{res.json(await dashboard.status({month:String(req.query.month||''),user:user(req)}));}));
 app.get('/api/payroll-dashboard/site',requireSession,wrap(async(req,res)=>{res.json(await dashboard.site({site:req.query.site,month:String(req.query.month||''),list:String(req.query.list||''),user:user(req)}));}));
 const text=value=>typeof value==='string'?value:'';
 app.get('/api/payroll-dashboard/day',requireSession,wrap(async(req,res)=>{res.json(await dashboard.day({site:text(req.query.site),date:text(req.query.date),user:user(req)}));}));
 app.get('/api/payroll-dashboard/day-people',requireSession,wrap(async(req,res)=>{res.json(await dashboard.dayPeople({site:text(req.query.site),date:text(req.query.date),user:user(req)}));}));
 app.get('/api/payroll-dashboard/cards',requireSession,wrap(async(req,res)=>{res.json(await dashboard.cards({site:text(req.query.site),date:text(req.query.date),employee:text(req.query.employee),user:user(req)}));}));
 app.get('/api/payroll-dashboard/roster-people',requireSession,wrap(async(req,res)=>{res.json(await dashboard.rosterPeople({site:text(req.query.site),month:text(req.query.month),user:user(req)}));}));
 app.get('/api/payroll-dashboard/person',requireSession,wrap(async(req,res)=>{res.json(await dashboard.person({site:text(req.query.site),month:text(req.query.month),employee:text(req.query.employee),user:user(req)}));}));
 app.get('/api/payroll-dashboard/sheet',requireSession,wrap(async(req,res)=>{res.json(await dashboard.sheet({site:text(req.query.site),month:text(req.query.month),calc:text(req.query.calc),user:user(req)}));}));
 app.get('/api/payroll-dashboard/exceptions',requireSession,wrap(async(req,res)=>{res.json(await dashboard.exceptions({month:text(req.query.month),user:user(req)}));}));
 app.get('/api/payroll-dashboard/ot-difference/sites',requireSession,wrap(async(req,res)=>{res.json(await dashboard.otSites({user:user(req)}));}));
 app.get('/api/payroll-dashboard/ot-difference',requireSession,wrap(async(req,res)=>{res.json(await dashboard.otDifference({site:text(req.query.site),month:text(req.query.month),user:user(req)}));}));
 app.get('/api/payroll-dashboard/exceptions/site',requireSession,wrap(async(req,res)=>{res.json(await dashboard.exceptionsOf({site:text(req.query.site),month:text(req.query.month),group:text(req.query.group),user:user(req)}));}));
 // The dashboard it was given, so the server can put the same one (and its kept readings) on HR Pulse's address too.
 return dashboard;
}

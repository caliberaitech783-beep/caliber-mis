// One week of a weekly Manpower read (OT, Category, Reconciliation, Shift Performance, Equipment Wise): link the VLB trip
// handovers, build the week and keep only what its tab and the join use. It runs on a worker thread (report-build-pool.mjs)
// so a month of every site does not freeze card saving on the server's main thread; the result is the same either way.
// The cards and the masters may come as JSON text (rowsJson, mastersJson): handing one string to a worker costs the main
// thread about a third of copying 30,000 card objects (17 Nov 2026 measurement: 140 ms against 420 ms a week).
import {buildManpowerReport,trimManpowerWeek,manpowerCategoryCells,joinOtReports} from './manpower-report.mjs';
import {linkVlbTripHandovers} from '../../shared/vlb-trip-handover.mjs';
import {siteAllowed} from '../../shared/log-book-access.mjs';
import {packJson,unpackJson} from './packed-json.mjs';

// rowsPieces: the cards as one packed (or plain) JSON array per site-day, put in the order one read of the week gives
// (date, then card id), so the build is the same as from rowsJson.
export const joinCardPieces=pieces=>pieces.flatMap(piece=>JSON.parse(unpackJson(piece)))
 .sort((a,b)=>a.book_date<b.book_date?-1:a.book_date>b.book_date?1:Number(a.id)-Number(b.id));
export function buildManpowerWeek({rows,rowsJson,rowsPieces,masters,mastersJson,attendance,batches,filters,view,hrChanges=[],scope}){
 rows??=rowsPieces?joinCardPieces(rowsPieces):JSON.parse(rowsJson);masters??=JSON.parse(mastersJson);
 if(scope)rows=rows.filter(row=>siteAllowed(scope,row.site));
 const vehicles=linkVlbTripHandovers(rows.filter(r=>r.book_type==='vehicle'));
 const report=buildManpowerReport({records:[...vehicles,...rows.filter(r=>r.book_type!=='vehicle')],attendance,...masters,batches,filters,hrChanges,parts:view==='ot'?'ot':'all'});
 return view==='ot'?report:trimManpowerWeek(report,view);
}
// OT & Multiple Duties (29 Nov 2026, owner: "build it, and make it live with otp"): one week as JSON text, so a finished
// week can be kept and used again (server/routes/manpower-report-api.mjs, readOtWeeks), and the answer joined from the week
// texts on the worker too, with the login's sites, written as the JSON text that is sent. The main thread unpacks nothing.
export const otWeekJson=input=>JSON.stringify(buildManpowerWeek({...input,view:'ot'}));
// The same day, a few hours on: one open of 1 to 29 Nov of every site left three week texts of about 35 MB each in the
// weeks' store (104 of its 130 MB), so the four finished weeks of a month never all fitted and the attendance screens'
// weeks had no room. The worker now hands a week over packed (server/rules/packed-json.mjs) and unpacks the weeks it joins.
export const otWeekPacked=input=>packJson(otWeekJson(input));
export function otAnswerJson({weeks,filters,scope,generatedAt=new Date().toISOString()}){
 const report=joinOtReports(weeks.map(({window,json})=>({window,report:JSON.parse(unpackJson(json))})),filters),allowed=site=>siteAllowed(scope,site);
 return JSON.stringify({...report,otSites:report.otSites.filter(s=>allowed(s.site)),attendanceSites:report.attendanceSites.filter(s=>allowed(s.site)),attendanceShifts:report.attendanceShifts.filter(s=>allowed(s.siteKey)),generatedAt});
}
// The Manpower by Category counts of a month's card keys (JSON text of the joined weeks' details lines).
export const manpowerCellsOf=detailsJson=>manpowerCategoryCells(typeof detailsJson==='string'?JSON.parse(detailsJson):detailsJson);

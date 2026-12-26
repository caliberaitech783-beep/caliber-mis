// One week of a weekly Manpower read (OT, Category, Reconciliation, Shift Performance, Equipment Wise): link the VLB trip
// handovers, build the week and keep only what its tab and the join use. It runs on a worker thread (report-build-pool.mjs)
// so a month of every site does not freeze card saving on the server's main thread; the result is the same either way.
// The cards and the masters may come as JSON text (rowsJson, mastersJson): handing one string to a worker costs the main
// thread about a third of copying 30,000 card objects (17 Nov 2026 measurement: 140 ms against 420 ms a week).
import {buildManpowerReport,trimManpowerWeek,manpowerCategoryCells,joinOtDays,joinManpowerReports,MANPOWER_VIEWS,nextReportDate} from './manpower-report.mjs';
import {sliceAttendanceDay} from './attendance-read.mjs';
import {linkVlbTripHandovers} from '../../shared/vlb-trip-handover.mjs';
import {siteAllowed} from '../../shared/log-book-access.mjs';
import {packJson,unpackJson} from './packed-json.mjs';
import {otherSiteDuties} from '../../shared/other-site-duties.mjs';

// rowsPieces: the cards as one packed (or plain) JSON array per site-day, put in the order one read of the week gives
// (date, then card id), so the build is the same as from rowsJson.
export const joinCardPieces=pieces=>pieces.flatMap(piece=>JSON.parse(unpackJson(piece)))
 .sort((a,b)=>a.book_date<b.book_date?-1:a.book_date>b.book_date?1:Number(a.id)-Number(b.id));
// now: the time of the read that keyed the week (report-kept: a kept piece is built for the moment of its key); none, the
// time the week is built.
export function buildManpowerWeek({rows,rowsJson,rowsPieces,masters,mastersJson,attendance,batches,filters,view,hrChanges=[],scope,dayOptions=false,now,hiddenLmvIds=[]}){
 rows??=rowsPieces?joinCardPieces(rowsPieces):JSON.parse(rowsJson);masters??=JSON.parse(mastersJson);
 if(scope)rows=rows.filter(row=>siteAllowed(scope,row.site));
 if(view==='ot'&&hiddenLmvIds.length){
  const hidden=new Set(hiddenLmvIds);
  rows=rows.filter(row=>row.book_type!=='lmv'||!hidden.has(String(row.id)));
 }
 const vehicles=linkVlbTripHandovers(rows.filter(r=>r.book_type==='vehicle'));
 const report=buildManpowerReport({records:[...vehicles,...rows.filter(r=>r.book_type!=='vehicle')],attendance,...masters,batches,filters,hrChanges,parts:view==='ot'?'ot':'all',dayOptions,now});
 return view==='ot'?report:trimManpowerWeek(report,view);
}
// OT & Multiple Duties kept date by date (29 Nov 2026).
//
// That morning the read began keeping its finished weeks (owner: "build it, and make it live with otp"), and that
// afternoon the weeks were packed. Measured on live the same afternoon: a second open of 1 to 29 Nov of every site still
// took 72 s against 93 s, because only two of its four finished weeks were found. A kept week is one text for every site
// and seven dates, and it is thrown away when one card of those dates or of the day on either side is saved or corrected
// at any site, or one batch is locked again. All 1,400 cards scanned that day were for 27 and 28 Nov, so the week of 22 to
// 27 Nov was new every few seconds; 176 of the 189 batches of 14 to 22 Nov had been locked more than once.
// (owner: "Yes, build it".) A build of several dates is now cut into one piece per date, as the HR feed's is
// (sliceAttendanceDay in attendance-read.mjs, where the reason a date's piece is the same whichever dates it was built
// with is written down), and each piece is kept by a key of its own date and the day on either side. A saved card now
// builds three dates again, not nine days. The piece carries the date's own filter lists and those of the cards of the
// day before and after; test/ot-day-pieces.test.mjs holds the pieces against one build of the dates asked.
// Two lists come in another order than one build gives them, with the same lines: the review notes date by date, and OT
// cases of one person on the same dates in one fixed order. The filter lists hold the same values, in the order of the
// dates they first appear on.
const NO_OPTIONS={sites:[],shifts:[],assets:[],employees:[],batches:[]};
export function sliceOtDay(report,date){
 const lists=report.optionsByDate||{};
 return {...sliceAttendanceDay(report,date),options:lists[date]?.own||NO_OPTIONS,optionsBefore:lists[nextReportDate(date,-1)]?.rows||NO_OPTIONS,optionsAfter:lists[nextReportDate(date)]?.rows||NO_OPTIONS};
}
// The worker build: the dates of input.days, each as its piece's JSON text, packed ({date: bytes}).
export const otDaysJson=({days,...input})=>{
 const report=buildManpowerWeek({...input,view:'ot',dayOptions:true});
 return Object.fromEntries(days.map(date=>[date,JSON.stringify(sliceOtDay(report,date))]));
};
export const otDaysPacked=input=>Object.fromEntries(Object.entries(otDaysJson(input)).map(([date,text])=>[date,packJson(text)]));
// The answer, joined from the pieces on the worker too, with the login's sites: the object (the OT step thread keeps it,
// server/services/ot-steps-engine.mjs) and the JSON text that is sent whole (MIS-HR OT (Live)).
export function otAnswerOf({days,filters,scope,generatedAt=new Date().toISOString()}){
 const report=joinOtDays(days.map(({date,json})=>({window:{from:date,to:date},report:JSON.parse(unpackJson(json))})),filters),allowed=site=>siteAllowed(scope,site);
 return {...report,otSites:report.otSites.filter(s=>allowed(s.site)),attendanceSites:report.attendanceSites.filter(s=>allowed(s.site)),attendanceShifts:report.attendanceShifts.filter(s=>allowed(s.siteKey)),generatedAt};
}
// fields (the reading a browser works the OT steps out from, view=ot&parts=steps): only those fields of the answer are
// written, in that order; without it the whole answer, as before.
export const otAnswerJson=({fields,...input})=>{
 const answer=otAnswerOf(input);
 return JSON.stringify(Array.isArray(fields)?Object.fromEntries(fields.filter(field=>field in answer).map(field=>[field,answer[field]])):answer);
};
// OT & Multiple Duties › Duties at another site (26 Dec 2026; shared/other-site-duties.mjs): the dates joined for every
// site on the worker, then only the duties on a card of a site other than the person's own, cut to the login's sites
// (sites: its list, or null for every site). The whole answer of every site never leaves the worker.
export function otherSiteDutiesJson({days,filters,peopleJson,dayWorks=[],deputations=[],sites=null,generatedAt=new Date().toISOString()}){
 const answer=otAnswerOf({days,filters,scope:{sites:null},generatedAt}),scope={sites};
 const result=otherSiteDuties({lines:answer.otDuties,people:JSON.parse(peopleJson||'[]'),dayWorks,deputations,allowed:site=>siteAllowed(scope,site)});
 return JSON.stringify({from:filters.from,to:filters.to,...result,generatedAt});
}
// The Manpower by Category counts of a month's card keys (JSON text of the joined weeks' details lines).
export const manpowerCellsOf=detailsJson=>manpowerCategoryCells(typeof detailsJson==='string'?JSON.parse(detailsJson):detailsJson);
// The four Manpower views kept a week at a time (Stage 2 of "every report ready at 4 a.m.", 4 Dec 2026): a week is built
// for its key (server/routes/manpower-report-api.mjs readWeeks) and kept as its JSON text, packed.
export const manpowerViewWeekPacked=input=>packJson(JSON.stringify(buildManpowerWeek(input)));
// The answer of a view, joined from its weeks (packed or plain JSON text) on the worker, with the Category counts when the
// view shows them, cut to the login's sites, as the JSON text that is sent.
export function manpowerViewsAnswerJson({weeks,filters,view,scope,generatedAt=new Date().toISOString()}){
 const parts=weeks.map(({window,json})=>({window,report:JSON.parse(unpackJson(json))})),allowed=site=>siteAllowed(scope,site);
 const cells=MANPOWER_VIEWS[view].includes('cells')?manpowerCategoryCells(parts.flatMap(({report})=>report.details||[])):undefined;
 const report=joinManpowerReports(parts,filters,view,{cells}),fleetSites=new Set(report.otSites.filter(s=>allowed(s.site)).map(s=>s.siteKey));
 return JSON.stringify({...report,...(report.fleet?{fleet:report.fleet.filter(m=>fleetSites.has(m.siteKey)),fleetWork:report.fleetWork.filter(w=>fleetSites.has(w.siteKey))}:{}),
  ...(report.attendanceShifts?{attendanceShifts:report.attendanceShifts.filter(s=>allowed(s.siteKey))}:{}),
  otSites:report.otSites.filter(s=>allowed(s.site)),attendanceSites:report.attendanceSites.filter(s=>allowed(s.site)),generatedAt});
}

// The figures of one locked batch for the Shift wise report summary (shared/shift-report-summary.mjs), worked out on a
// report worker thread (report-builds.mjs) so the cards and the Employee Master are never unpacked on the main thread.
//  - Cards and trips: the batch's saved Vehicle Log Books, as the batch's HR approval request counts them.
//  - OT: OT & Multiple Duties' own rules (buildManpowerReport, parts 'ot') on the site's cards of the batch date, the
//    previous date and a day on either side. A driver counts when his duty in this shift is the red, orange or brown one.
//    Only the site's own cards are read, so a second shift worked at another site (yellow, not OT for HR) is not here.
//  - 30+ minutes: Trip Timing & Gap's own bands (tripEntries, the vehicle's own breakdown in Pulse and the approved
//    exception time taken out).
import {buildManpowerWeek} from './manpower-week.mjs';
import {manpowerFilters} from './manpower-report.mjs';
import {normalise} from '../../src/operations-report-model.mjs';
import {tripEntries,withExceptionTime,withBreakdownTime} from '../../shared/trip-timing-report.mjs';
import {vlbRecordTrips} from '../../shared/vlb-batch-format.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';

const OT_FLAGS=['red','orange','review'],LIST_LIMIT=200;
const text=value=>String(value??'').trim();

// `breakdowns`: Pulse's breakdown list for the site and dates (null when it could not be read): a vehicle's own
// breakdown is taken out of its trips and gaps first (29 Dec 2026).
function timingOf(rows,assets,rules,breakdowns=null){
 const entries=withExceptionTime(withBreakdownTime(tripEntries(normalise(rows),{assets}),breakdowns,{assets}),rules||[]);
 const late=[];let longest=null;
 for(const e of entries){
  for(const [mode,kind] of [['load-unload','Trip'],['unload-load','Gap']]){
   const m=e[mode];if(!m?.counted||!m.band)continue;
   if(mode==='load-unload'&&(longest===null||m.minutes>longest))longest=m.minutes;
   if(m.band==='b3')late.push({kind,driver:e.driver,caliberId:e.caliberId,door:e.door,machine:e.machine,book:e.book,sr:e.sr,
    from:mode==='load-unload'?e.loadingTime:e.previousUnloadingTime,to:mode==='load-unload'?e.unloadingTime:e.loadingTime,minutes:m.minutes});
  }
 }
 late.sort((a,b)=>b.minutes-a.minutes);
 return {trips:late.filter(l=>l.kind==='Trip').length,gaps:late.filter(l=>l.kind==='Gap').length,longest,list:late.slice(0,LIST_LIMIT)};
}
function otOf(lines,siteKey,date,shift){
 const mine=lines.filter(l=>l.siteKey===siteKey&&l.date===date&&l.shift===shift&&OT_FLAGS.includes(l.flag));
 const people=new Map();
 for(const l of mine){const key=l.employeeKey||l.employeeId||l.employeeName;if(!people.has(key))people.set(key,l);}
 const list=[...people.values()],count=flag=>list.filter(l=>l.flag===flag).length;
 return {drivers:list.length,red:count('red'),orange:count('orange'),review:count('review'),
  list:list.slice(0,LIST_LIMIT).map(l=>({flag:l.flag,name:l.employeeName,id:l.caliberCode||l.employeeId||'',doors:l.doors,trips:l.trips??'',hours:l.hours??'',others:l.others||'',why:text(l.flagLabel).slice(0,200)}))};
}

// input: {site,date,shift ('S1'...),previousDate,rowsJson (slim cards of the site, previousDate-1 .. date+1),mastersJson,
//  current:{rows,changed}, previous:{rows,changed}|null, rules}
export function shiftReportFigures({site,date,shift,previousDate,rowsJson,mastersJson,current,previous=null,rules=[],breakdowns=null}){
 const masters=JSON.parse(mastersJson),siteKey=canonicalSiteName(site);
 const report=buildManpowerWeek({rowsJson,masters,attendance:[],batches:[],filters:manpowerFilters({from:previous?previousDate:date,to:date}),view:'ot'});
 const lines=report.otDuties||[];
 const one=(batch,day)=>({cards:batch.rows.length,trips:batch.rows.reduce((sum,row)=>sum+(Number(vlbRecordTrips(row))||0),0),changed:Number(batch.changed)||0,
  ot:otOf(lines,siteKey,day,shift),late:timingOf(batch.rows,masters.assets||[],rules,breakdowns)});
 return {current:one(current,date),previous:previous?one(previous,previousDate):null};
}

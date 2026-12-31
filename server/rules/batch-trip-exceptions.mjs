import {createHash} from 'node:crypto';
import {activeBookReader} from '../../shared/active-log-books.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {normalizeCardShift} from '../../shared/trip-card-rules.mjs';
import {tripEntries,withBreakdownTime,withExceptionTime} from '../../shared/trip-timing-report.mjs';
import {commonGaps,resolveTripDecision} from '../../shared/batch-trip-exceptions.mjs';
import {normalise} from '../../src/operations-report-model.mjs';
import {reportBreakdowns} from './report-pulse-breakdowns.mjs';
import {ACTIVE_VLB_ENTRY_FROM,ACTIVE_VLB_ENTRY_FILTER} from './vlb-card-counts.mjs';
import {batchFail} from './vlb-batch-policy.mjs';

export async function batchGapPlan(client,batch,{assets,pulseRows,rules}){
 const site=canonicalSiteName(batch.site),date=batch.report_date;
 const cards=(await activeBookReader(client).query(`SELECT l.id,l.book_no,l.book_type,l.revision,l.data
  FROM ${ACTIVE_VLB_ENTRY_FROM} WHERE e.batch_id=$1 AND ${ACTIVE_VLB_ENTRY_FILTER} ORDER BY e.logbook_id`,[batch.id])).rows;
 const entries=tripEntries(normalise(cards),{assets}).filter(e=>canonicalSiteName(e.site)===site&&e.date===date&&e.shiftCode===normalizeCardShift(batch.shift));
 const breakdowns=reportBreakdowns(pulseRows?.rows,{from:date,to:date,siteAllowed:s=>canonicalSiteName(s)===site});
 const plan=commonGaps(withExceptionTime(withBreakdownTime(entries,breakdowns,{assets}),rules,{keepParts:true}));
 plan.breakdownsUnavailable=!Array.isArray(pulseRows?.rows);
 if(plan.breakdownsUnavailable)for(const group of plan.groups)group.reviewNeeded=true;
 // A decision applies only to the evidence MIS saw, including the revision on reopen.
 const stamp=createHash('sha256').update(JSON.stringify([batch.id,batch.closure_revision,cards.map(c=>[c.id,c.revision]),plan])).digest('hex');
 return {...plan,stamp};
}

export async function saveTripDecision(client,batch,actor,plan,input){
 if(!input||input.stamp!==plan.stamp)batchFail('Trip Exception Time needs a fresh check. Cancel and click Close batch again.');
 const decision=resolveTripDecision(plan,input);
 const site=canonicalSiteName(batch.site),date=batch.report_date,shift=normalizeCardShift(batch.shift);
 const rule={kind:'vehicle',site,date,shift,approverName:actor,events:decision.events,matches:decision.matches.filter(m=>m.minutes>0)};
 await client.query(`INSERT INTO mis_batch_trip_decisions(batch_id,revision,site,book_date,shift,actor,review,rule)
  VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)`,[batch.id,Number(batch.closure_revision)+1,site,date,shift,actor,
  JSON.stringify({plan,answer:decision.answer,decisions:decision.decisions,matches:decision.matches}),JSON.stringify(rule)]);
 return {answer:decision.answer,events:decision.events,total:plan.total,matched:new Set(rule.matches.map(m=>m.vehicle)).size,
  minutes:Math.round(decision.matches.reduce((sum,m)=>sum+m.minutes,0)*10)/10};
}

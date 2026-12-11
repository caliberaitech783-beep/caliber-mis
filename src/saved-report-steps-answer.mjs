// One press of an Operations step report, worked out from a reading of the dates. The same lines for both who work them
// out: the browser (owner, 6 Dec 2026: "do the same old way ... and all the connected report": the reading is downloaded
// once and every step opens at once, src/operations-reports.jsx) and the server's step thread
// (server/services/operations-steps-engine.mjs: dates longer than the browser keeps).
//
// reading: {all, assets, shifts, cards, scanConnected}; `all` is normalise() of the step records of the dates.
import {filterRecords,reportRecords,buildOperationReport,effectiveOperationFilters,operationFilterOptions} from './operations-report-model.mjs';
import {stepItems,stepLevels} from './saved-report-steps-model.mjs';

// One report with one set of filters, built once per reading: the presses of Step 1 to Step 4 only narrow it.
export function stepReport(reading,id,filters,monthly=false){
 const effective=effectiveOperationFilters(id,filters),data={assets:reading.assets,shifts:reading.shifts,cards:reading.cards};
 const selected=reportRecords(id,filterRecords(reading.all,effective));
 const report=buildOperationReport(id,selected,{...data,filters:effective,monthly});
 const items=stepItems(id,{records:selected,cards:reading.cards,report,assets:reading.assets,shifts:reading.shifts});
 const build=opened=>buildOperationReport(id,id==='scans'?selected:opened,{...data,...(id==='scans'?{cards:opened}:{}),filters:effective,monthly});
 return {selected,report,items,build};
}

// What is open, as the lines are worked out for it: site (a site key or '*'), slot ({key, siteKey} or null) and the
// category's key. The screen keeps a label beside each; only the keys decide the lines.
export const stepOpening=(open={})=>({site:String(open.site||''),slot:open.slot?.key?{key:String(open.slot.key),siteKey:String(open.slot.siteKey||'')}:null,
 category:String(typeof open.category==='string'?open.category:open.category?.key||'')});

// The answer to one press: the totals, the note, the filter choices when asked, and the lines of the open steps.
export function stepAnswer(reading,built,{id,filters,open={},options=false}){
 const {selected,report,items,build}=built;
 return {
  totals:{logbooks:selected.length,assets:new Set(selected.map(r=>r.assetId)).size,trips:selected.reduce((s,r)=>s+r.tripsTotal,0),reportRows:report.rows.length},
  note:report.note||'',scanConnected:reading.scanConnected,
  ...(options?{options:operationFilterOptions(reading.all,{cards:reading.cards,assets:reading.assets,shifts:reading.shifts},filters)}:{}),
  levels:stepLevels(id,{items,report,build},open)};
}

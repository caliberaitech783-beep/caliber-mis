import {withLogbookTotals} from '../src/day-logbook-export.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {transformWithOxc} from 'vite';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {savedReportKey,sanitizeTableView,serializeTableView} from '../src/saved-reports.mjs';
import {primaryRecordDateColumn} from '../src/record-date-range.mjs';
import {encodeDateRange,parseDateRange,matchesDateRange} from '../src/date-range-filter.mjs';
import {cellMatchesFilterValues} from '../src/multi-value-filter.mjs';
import {isDurationColumn,defaultDurationSort,compareDurationValues} from '../src/duration-sort.mjs';
import {ensureJobReferenceVisibleKeys} from '../src/table-actions-model.mjs';
import {sameReportView} from '../src/report-portal-target.mjs';
import {matchesSmartSearch} from '../shared/smart-search.mjs';
import {reportTime12} from '../shared/report-time-format.mjs';
import {SERIAL_COLUMN_KEY,SERIAL_COLUMN_LABEL,serialTone} from '../shared/serial-column.mjs';
import {sortingSource} from './helpers/sorting-source.mjs';

import * as dateRanges from '../src/date-range-filter.mjs';
import * as multiFilters from '../src/multi-value-filter.mjs';
import {twoLineHeading,columnWidthStyle} from '../src/report-column-widths.mjs';
const main=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');
const nodes=(tree,type)=>{
 const result=[];const walk=node=>{if(Array.isArray(node))return node.forEach(walk);if(!React.isValidElement(node))return;if(node.type===type)result.push(node);walk(node.props.children);};walk(tree);return result;
};
function hooks(){
 const slots=[];let cursor=0,effects=[];
 return {useState:initial=>{const index=cursor++;if(!(index in slots))slots[index]=typeof initial==='function'?initial():initial;return [slots[index],value=>{slots[index]=typeof value==='function'?value(slots[index]):value;}];},
 useRef:value=>{const index=cursor++;return slots[index]??(slots[index]={current:value});},useMemo:fn=>fn(),useDeferredValue:value=>value,useEffect:fn=>effects.push(fn),
 render:(fn,props)=>{cursor=0;effects=[];return fn(props);},commit:()=>{const queue=effects;effects=[];queue.forEach(fn=>fn());}};
}
async function compile(source,name,scope){
 const {code}=await transformWithOxc(source.replaceAll('export default function','function').replaceAll('export function','function').replaceAll('export const','const'),'controls.jsx',{jsx:{runtime:'classic'}});
 return new Function(...Object.keys(scope),code+';return '+name)(...Object.values(scope));
}

test('only ELB enables column dropdowns; detail rows and columns survive with vehicle and equipment totals',async()=>{
 const text=readFileSync(new URL('../src/saved-report-steps.jsx',import.meta.url),'utf8');
 const Section=()=>null,empty={rows:[],total:null};
 const Steps=await compile(text.slice(text.indexOf('const day=')),'SavedReportSteps',{React,withLogbookTotals,StepBackButton:()=>null,DateShiftGrid:()=>null,dateShiftGrid:()=>({}),dateShiftExport:()=>empty,dateLine:()=>{},siteDateLine:()=>{},EVERY:'*',countLabel:()=> 'Log books'});
 for(const id of ['equipment','vehicle','daily','lmv']){
  const columns=['Site','Employee','Trips','Remarks'],rows=[['Jayant OC','Operator',27,'Waiting']];
  const open={site:'*',slot:{key:'*'},category:{key:'*',label:'All categories'}};
  const tree=Steps({id,title:'Register',period:'November',levels:{sites:empty,slots:empty,categories:empty,table:{columns,rows}},answered:open,open,onOpen:()=>{},ReportSection:Section});
  const sections=nodes(tree,Section),detail=sections.at(-1);
  assert.equal(detail.props.stepColumnFilters,id==='equipment',id);
  assert.deepEqual(detail.props.rows,['vehicle','equipment'].includes(id)?withLogbookTotals({columns,rows},'Total (selection)').rows:rows);assert.deepEqual(detail.props.columns.map(c=>c.label),columns);
  assert.deepEqual(rows,[['Jayant OC','Operator',27,'Waiting']],'rendering totals never changes the detail source');
  assert.ok(sections.slice(0,-1).every(s=>!s.props.stepColumnFilters));
 }
});

test('ELB filters combine across columns; clearing one retains the others and exports match',async()=>{
 const h=hooks(),Header=()=>null;let exported;
 const scope={React,...h,SERIAL_COLUMN_KEY,SERIAL_COLUMN_LABEL,serialTone,primaryRecordDateColumn,encodeDateRange,parseDateRange,matchesDateRange,cellMatchesFilterValues,isDurationColumn,defaultDurationSort,compareDurationValues,ensureJobReferenceVisibleKeys,sameReportView,matchesSmartSearch,reportTime12,
 useRequestShiftData:()=>({shifts:[]}),requestShiftColumns:c=>c,useColumnPreferences:(_t,_c,v)=>[v,()=>{}],useColumnWidths:()=>[{},()=>{},()=>{}],columnWidthStyle:()=>undefined,unbrokenColumnKeys:()=>new Set(),mobileTablePageSize:()=>0,useTableLayouts:()=>({layouts:[]}),exportCellText:String,FilterableHeader:Header,RecordDateRange:()=>null,SavedReportsPanel:()=>null,TableLayoutSelect:()=>null,ReportActionsMenu:()=>null,SmartSelect:'select',ListFilter:'i',TableParameterFilter:()=>null,ReportColumnSelector:()=>null,ReportSortDialog:()=>null,ChevronLeft:'i',ChevronRight:'i',createPortal:t=>t};
 const filtering=main.slice(main.indexOf('const EMPTY_TABLE_FILTER_VALUE ='),main.indexOf('function TableParameterFilter('));
 const table=main.slice(main.indexOf('function ReportTable('),main.indexOf('function parseCsv('));
 const Table=await compile(sortingSource()+filtering+table,'ReportTable',scope);
 const columns=['Site','Shift','Trips','Remarks'].map(label=>({key:label,label,stepColumnFilter:true,value:r=>r[label]}));
 const rows=[{Site:'Jayant OC',Shift:'Shift A',Trips:0,Remarks:'Waiting'},{Site:'Jayant OC',Shift:'Shift B',Trips:27,Remarks:''},{Site:'Sasti OC',Shift:'Shift A',Trips:4,Remarks:'Working'}];
 const props={columns,rows,stepLook:true,quickSort:true,visibleColumnKeys:columns.map(c=>c.key),onExportViewChange:v=>{exported=v;}};
 const render=()=>{const t=h.render(Table,props);h.commit();return t;},header=(tree,key)=>nodes(tree,Header).find(n=>n.props.sortKey===key);
 let tree=render();assert.ok(nodes(tree,Header).every(n=>n.props.quickSort===false));
 header(tree,'Site').props.onFilterChange('Jayant OC');tree=render();assert.equal(exported.rows.length,2);
 header(tree,'Shift').props.onFilterChange('Shift A');tree=render();assert.deepEqual(exported.rows,[rows[0]]);
 header(tree,'Site').props.onFilterChange('');tree=render();assert.deepEqual(exported.rows,[rows[0],rows[2]]);
 header(tree,'Shift').props.onFilterChange('');tree=render();assert.equal(exported.rows.length,3);
 header(tree,'Trips').props.onSort('Trips','desc');tree=render();assert.deepEqual(exported.rows.map(r=>r.Trips),[27,4,0]);
});

test('Site popup searches its values and offers the same sort, clear and All values controls',async()=>{
 const h=hooks(),events=[];
 const source=main.slice(main.indexOf('function FilterableHeader('),main.indexOf('const EMPTY_TABLE_FILTER_VALUE ='));
 const Header=await compile(source,'FilterableHeader',{React,...h,...dateRanges,...multiFilters,twoLineHeading,columnWidthStyle,isDurationColumn,matchesSmartSearch,reportPortalTarget:()=>({}),createPortal:t=>t,EMPTY_TABLE_FILTER_VALUE:'__empty_table_filter_value__',...Object.fromEntries(['ArrowUp','ArrowDown','ArrowUpDown','X','Search','ListFilter'].map(k=>[k,()=>null]))});
 const props={label:'Site',sortKey:'site',sort:{},open:true,values:['Jayant OC','Sasti OC'],onFilterChange:v=>events.push(v),onSort:()=>{},onToggle:()=>{}};
 let tree=h.render(Header,props);
 assert.ok(nodes(tree,'button').some(n=>n.props.title==='Sort ascending'));
 assert.ok(nodes(tree,'button').some(n=>n.props.title==='Sort descending'));
 nodes(tree,'input')[0].props.onChange({target:{value:'jaya'}});tree=h.render(Header,props);
 const choices=nodes(nodes(tree,'div').find(n=>n.props.className==='column-filter-values'),'button');
 assert.equal(choices.length,1);assert.match(JSON.stringify(choices[0].props.children),/Jayant OC/);
 choices[0].props.onClick();assert.equal(events.length,1);
 nodes(tree,'button').find(n=>String(n.props.className||'').includes('column-filter-all')).props.onClick();assert.equal(events.at(-1),'');
});

// Real table/header components, synthetic rows, no application or production API.
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {createServer} from 'node:http';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const main=readFileSync('src/main.jsx','utf8');
const header=main.slice(main.indexOf('function visibleViewportBounds('),main.indexOf('const EMPTY_TABLE_FILTER_VALUE ='));
const filtering=main.slice(main.indexOf('const EMPTY_TABLE_FILTER_VALUE ='),main.indexOf('function TableParameterFilter('));
const table=main.slice(main.indexOf('function unbrokenColumnKeys('),main.indexOf('function parseCsv('));
const fixture=`
import React,{useState,useEffect,useRef,useMemo,useDeferredValue} from 'react';
import {createRoot} from 'react-dom/client';import {createPortal} from 'react-dom';
import {ArrowUp,ArrowDown,ArrowUpDown,Search,X,ListFilter,ChevronLeft,ChevronRight} from 'lucide-react';
import {SortableHeader,useSortableRows,sortCollator} from './src/sortable-table.jsx';
import SharedActionsTable from './src/shared-actions-table.jsx';
import {matchesSmartSearch} from './shared/smart-search.mjs';
import {reportPortalTarget,sameReportView} from './src/report-portal-target.mjs';
import {twoLineHeading,columnWidthStyle} from './src/report-column-widths.mjs';
import {primaryRecordDateColumn} from './src/record-date-range.mjs';
import {isDurationColumn,defaultDurationSort} from './src/duration-sort.mjs';
import {parseDateRange,encodeDateRange,matchesDateRange,looksLikeDateColumn} from './src/date-range-filter.mjs';
import {parseFilterValues,describeFilterValues,filterValueSelected,toggleFilterValue,cellMatchesFilterValues} from './src/multi-value-filter.mjs';
import {ensureJobReferenceVisibleKeys} from './src/table-actions-model.mjs';
import {reportTime12} from './shared/report-time-format.mjs';
import {SERIAL_COLUMN_KEY,SERIAL_COLUMN_LABEL,serialTone} from './shared/serial-column.mjs';
const Nothing=()=>null,DateInput=props=><input type="date" {...props}/>;
const useRequestShiftData=()=>({shifts:[]}),requestShiftColumns=c=>c,useColumnPreferences=(_key,_cols,visible)=>[visible,()=>{}],useColumnWidths=()=>[{},()=>{},()=>{}],useTableLayouts=()=>({layouts:[]}),mobileTablePageSize=()=>0;
const SavedReportsPanel=Nothing,RecordDateRange=Nothing,TableLayoutSelect=Nothing,ReportActionsMenu=Nothing,TableParameterFilter=Nothing,ReportColumnSelector=Nothing,ReportSortDialog=Nothing,SmartSelect='select',exportCellText=String,openSmartPrint=()=>{},printTableReport=()=>{};
${header}
${filtering}
${table}
const columns=[['batch','Batch ID'],['site','Site'],['status','Status'],['cards','Cards'],['date','Date'],['hours','Time taken']].map(([key,label])=>({key,label,value:r=>r[key]}));
const rows=[{batch:'B01',site:'Jayant OC',status:'Open',cards:27,date:'2026-12-01',hours:'2h'},{batch:'B02',site:'Jayant OC',status:'Closed',cards:0,date:'2026-12-02',hours:'1h'},{batch:'B03',site:'Sasti OC',status:'Open',cards:4,date:'2026-12-03',hours:'3h'}];
function HandTable(){const [sorted,sort,onSort]=useSortableRows(rows);return <table><thead><tr>{columns.map(c=><SortableHeader key={c.key} label={c.label} sortKey={c.key} sort={sort} onSort={onSort}/>)}</tr></thead><tbody>{sorted.map(r=><tr key={r.batch}>{columns.map(c=><td key={c.key}>{c.value(r)}</td>)}</tr>)}</tbody></table>}
const mode=new URLSearchParams(location.search).get('mode')||'report';
function App(){return <section className="generated-report-section" data-step-look={mode==='step'?'true':undefined}><h1>Column heading menus</h1><div className="reports-detail-table">{mode==='hand'?<HandTable/>:mode==='actions'?<SharedActionsTable FilterableHeader={FilterableHeader} Menu={Nothing} ColumnsDialog={Nothing} SortDialog={Nothing} FilterDialog={Nothing} recordDateFilter={false} preserveColumnOrder><thead><tr>{columns.map(c=><th key={c.key}>{c.label}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.batch}>{columns.map(c=><td key={c.key}>{c.value(r)}</td>)}</tr>)}</tbody></SharedActionsTable>:<ReportTable columns={columns} rows={rows} visibleColumnKeys={columns.map(c=>c.key)} recordDateFilter={false} stepLook={mode==='step'} quickSort={mode==='step'} title="Site batches" onExportViewChange={view=>{window.exported=view.rows.map(r=>r.batch)}}/>}</div></section>}
createRoot(document.getElementById('root')).render(<App/>);
`;
const bundle=await build({stdin:{contents:fixture,loader:'jsx',resolveDir:process.cwd()},bundle:true,write:false,format:'iife',define:{'process.env.NODE_ENV':'"production"'},loader:{'.css':'empty'}});
const css=['src/sortable-table.css','src/report-step-style.css','src/table-actions.css'].map(p=>readFileSync(p,'utf8')).join('\n');
const html=`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:14px Arial;margin:24px}table{border-collapse:collapse;width:100%}td,th{padding:12px;text-align:left;border-bottom:1px solid #eee}${css}</style><div id="root"></div><script>${bundle.outputFiles[0].text}</script>`;
const server=createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end(html);});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
 browser=await chromium.launch({headless:true,...(process.env.HEADING_BROWSER_CHANNEL?{channel:process.env.HEADING_BROWSER_CHANNEL}:{})});mkdirSync('output/heading-column-filters',{recursive:true});
 for(const mode of ['report','step','hand','actions']){
  const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/?mode='+mode);await page.waitForSelector('tbody tr');
  assert.equal(await page.locator('button.column-filter-trigger,button.header-filter-icon').count(),0,mode+' has no separate filter button');
  await page.getByTitle('Filter and sort Batch ID',{exact:true}).click();
  let menu=page.getByRole('dialog',{name:'Batch ID filter'});await menu.waitFor();
  await menu.locator('input').fill('B02');await menu.getByRole('button',{name:'B02',exact:true}).click();
  assert.equal(await page.locator('tbody tr').count(),1,mode+' filters by batch');assert.match(await page.locator('tbody').innerText(),/B02/);
  await menu.getByRole('button',{name:'All values',exact:true}).click();assert.equal(await page.locator('tbody tr').count(),3);
  await page.getByTitle('Filter and sort Site',{exact:true}).click();menu=page.getByRole('dialog',{name:'Site filter'});await menu.getByRole('button',{name:'Jayant OC',exact:true}).click();
  await page.getByTitle('Filter and sort Status',{exact:true}).click();menu=page.getByRole('dialog',{name:'Status filter'});await menu.getByRole('button',{name:'Open',exact:true}).click();
  assert.equal(await page.locator('tbody tr').count(),1,mode+' combines filters');assert.match(await page.locator('tbody').innerText(),/B01/);
  await menu.getByRole('button',{name:'All values',exact:true}).click();assert.equal(await page.locator('tbody tr').count(),2);
  await page.getByTitle('Filter and sort Site',{exact:true}).click();menu=page.getByRole('dialog',{name:'Site filter'});await menu.getByRole('button',{name:'All values',exact:true}).click();
  await page.getByTitle('Filter and sort Cards',{exact:true}).click();menu=page.getByRole('dialog',{name:'Cards filter'});await menu.getByTitle('Sort descending',{exact:true}).click();assert.match(await page.locator('tbody tr').first().innerText(),/B01/);
  await menu.getByRole('button',{name:'0',exact:true}).click();assert.equal(await page.locator('tbody tr').count(),1);assert.match(await page.locator('tbody').innerText(),/B02/);
  if(mode==='report'||mode==='step')assert.deepEqual(await page.evaluate(()=>window.exported),['B02']);
  await menu.getByRole('button',{name:'All values',exact:true}).click();await page.keyboard.press('Escape');assert.equal(await page.getByRole('dialog').count(),0);
  if(mode==='report'||mode==='step'){
   await page.getByTitle('Filter and sort Date',{exact:true}).click();menu=page.getByRole('dialog',{name:'Date filter'});await menu.getByLabel('From',{exact:true}).fill('2026-12-02');assert.equal(await page.locator('tbody tr').count(),2);
  }
  await page.screenshot({path:'output/heading-column-filters/'+mode+'.png'});assert.deepEqual(errors,[],mode+' has no browser errors');await page.close();console.log(mode+': heading search, combined filters, sorting and clearing passed');
 }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}

// Owner, 6 Dec 2026: custom sort (first by one column, then by another, up to three) on every shared table and every
// report step, and a text size (Normal, Big, Extra big) for Smart Print and the PDF, on A3 with the columns fitted.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sortRows,sortLevels,sortFromLevels,sortLevelsLabel,nextSort,SORT_LEVEL_MAX} from '../src/sort-rows.mjs';
import {serializeTableView,sanitizeTableView} from '../src/saved-reports.mjs';
import {PRINT_FONT_SIZES,printFont,printFontScale,loadPrintFont,savePrintFont} from '../src/smart-print.mjs';
import {buildTableExportPdf,tableExportFontScale} from '../server/services/table-export-pdf.mjs';

const rows=[
  {site:'Majri OC',date:'05-11-2026',result:'MISMATCH',people:'12'},
  {site:'Dhoptala',date:'29-11-2026',result:'NO MISMATCH',people:'1,200'},
  {site:'Majri OC',date:'29-11-2026',result:'NO MISMATCH',people:'—'},
  {site:'Dhoptala',date:'05-11-2026',result:'MISMATCH',people:'90'},
  {site:'Majri OC',date:'05-11-2026',result:'ALL SORTED',people:'7'},
];
const order=(sort)=>sortRows(rows,sort).map(row=>rows.indexOf(row));

test('one column sorts exactly as before',()=>{
  assert.deepEqual(order({key:'site',direction:'asc'}),[1,3,0,2,4]);
  assert.deepEqual(order({key:'site',direction:'asc',then:[]}),[1,3,0,2,4]);
  assert.equal(sortRows(rows,{key:'',direction:'asc',then:[{key:'site',direction:'asc'}]}),rows);
});

test('first by site, then by date newest first, then by result',()=>{
  assert.deepEqual(order({key:'site',direction:'asc',then:[{key:'date',direction:'desc'}]}),[1,3,2,0,4]);
  assert.deepEqual(order({key:'site',direction:'desc',then:[{key:'date',direction:'asc'},{key:'result',direction:'asc'}]}),[4,0,2,3,1]);
});

test('each column of a custom sort is read as it is alone: dates as dates, figures as figures, blanks last',()=>{
  // Result first; inside MISMATCH the people as numbers (12 before 90), inside NO MISMATCH the blank last both ways.
  assert.deepEqual(order({key:'result',direction:'desc',then:[{key:'people',direction:'asc'}]}),[1,2,0,3,4]);
  assert.deepEqual(order({key:'result',direction:'desc',then:[{key:'people',direction:'desc'}]}),[1,2,3,0,4]);
});

test('at most three columns, a column only once, and a heading click goes back to one column',()=>{
  assert.equal(SORT_LEVEL_MAX,3);
  const sort=sortFromLevels([{key:'a',direction:'desc'},{key:'b'},{key:'a'},{key:'c',direction:'desc'},{key:'d'}]);
  assert.deepEqual(sort,{key:'a',direction:'desc',then:[{key:'b',direction:'asc'},{key:'c',direction:'desc'}]});
  assert.deepEqual(sortFromLevels([{key:'a',direction:'asc'}]),{key:'a',direction:'asc'});
  assert.deepEqual(sortFromLevels([]),{key:'',direction:'asc'});
  assert.equal(sortLevels(sort).length,3);
  assert.equal(sortLevelsLabel(sort,key=>key.toUpperCase()),'A Z→A, then B A→Z, then C Z→A');
  assert.deepEqual(nextSort(sort,'b',{}),{key:'b',direction:'asc'});
  assert.deepEqual(nextSort(sort,'a',{}),{key:'',direction:'asc'});
});

test('a saved report keeps the second and third column, and drops one the table no longer has',()=>{
  const view=serializeTableView({sort:{key:'site',direction:'asc',then:[{key:'date',direction:'desc'},{key:'gone',direction:'asc'}]}});
  assert.deepEqual(view.sort,{key:'site',direction:'asc',then:[{key:'date',direction:'desc'},{key:'gone',direction:'asc'}]});
  assert.deepEqual(sanitizeTableView(view,[{key:'site'},{key:'date'}]).sort,{key:'site',direction:'asc',then:[{key:'date',direction:'desc'}]});
  assert.deepEqual(serializeTableView({sort:{key:'site',direction:'desc'}}).sort,{key:'site',direction:'desc'});
  assert.deepEqual(sanitizeTableView(view,[{key:'date'}]).sort,{key:'',direction:'asc'});
});

test('the sort box and the step Sort button are on the shared tables',()=>{
  const main=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8'),shared=readFileSync(new URL('../src/shared-actions-table.jsx',import.meta.url),'utf8');
  assert.match(main,/Sort first by/);assert.match(main,/Then by/);
  assert.match(main,/onApply\(levels\[0\]\.key, levels\[0\]\.direction, levels\.slice\(1\)\)/);
  assert.match(main,/stepLook && toolbarTarget && displayedColumns\.length > 1 && sortedRows\.length > 1 && createPortal\(<StepSortButton sort=\{sort\} columns=\{columns\} onOpen=/);
  // The step keeps its rule: no Rows, record count or Actions above it.
  assert.match(main,/\{stepLook \? null : toolbarTarget \? createPortal\(reportTableToolbar, toolbarTarget\)/);
  assert.match(shared,/const applySort = \(key, direction, then\) =>/);
  assert.match(shared,/multi=\{!columns\.some\(\(column\) => column\.header\.props\.onSort\)\}/);
  assert.match(readFileSync(new URL('../src/sortable-table.css',import.meta.url),'utf8'),/@media print\{\.step-custom-sort\{display:none!important\}\}/);
});

test('text size: Normal, Big, Extra big, remembered on the PC, anything else is Normal',()=>{
  assert.deepEqual(PRINT_FONT_SIZES.map(size=>[size.value,size.scale]),[['normal',1],['big',1.25],['extra',1.5]]);
  assert.equal(printFont('BIG').value,'big');assert.equal(printFont('huge').value,'normal');assert.equal(printFontScale('extra'),1.5);
  const kept=new Map(),storage={getItem:key=>kept.get(key)??null,setItem:(key,value)=>kept.set(key,value)};
  assert.equal(loadPrintFont(storage),'normal');savePrintFont('extra',storage);assert.equal(loadPrintFont(storage),'extra');
  savePrintFont('nonsense',storage);assert.equal(loadPrintFont(storage),'normal');
  assert.equal(loadPrintFont({getItem(){throw new Error('blocked')}}),'normal');
  assert.equal(tableExportFontScale('big'),1.25);assert.equal(tableExportFontScale('Extra'),1.5);assert.equal(tableExportFontScale('9'),1);assert.equal(tableExportFontScale(undefined),1);
});

test('the PDF draws a bigger text and is unchanged at Normal',async()=>{
  const columns=[{label:'Site'},{label:'Remark'}],table=Array.from({length:60},(_,index)=>['Majri OC','A long remark that wraps when the text is bigger, line '+index]);
  const sizes=pdf=>[...pdf.toString('latin1').matchAll(/\/F\d+ ([\d.]+) Tf/g)].map(match=>Number(match[1]));
  const normal=await buildTableExportPdf({title:'Check',columns,rows:table}),same=await buildTableExportPdf({title:'Check',columns,rows:table,fontScale:1});
  const big=await buildTableExportPdf({title:'Check',columns,rows:table,fontScale:1.5}),wild=await buildTableExportPdf({title:'Check',columns,rows:table,fontScale:40});
  assert.deepEqual(sizes(normal),sizes(same));
  assert.ok(sizes(normal).includes(10)&&!sizes(normal).includes(15));
  assert.ok(sizes(big).includes(15),'cells at 10 pt become 15 pt');
  assert.ok(Math.max(...sizes(wild))<=16,'a scale outside the three sizes is held at Extra big');
  const pages=pdf=>(pdf.toString('latin1').match(/\/Type \/Page\b/g)||[]).length;
  assert.ok(pages(big)>=pages(normal));
});

test('Smart Print sends the text size to print and to the PDF',()=>{
  const main=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8'),print=readFileSync(new URL('../src/smart-print.mjs',import.meta.url),'utf8'),server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
  assert.match(print,/Text size \(print and PDF\)/);
  assert.match(print,/onPrint\(\{title:reportTitle,columns:chosen,rows,highlightRow,reportGrouping,appendices,pageSize,printOptions,font\}\)/);
  assert.match(print,/appendices,font\}\)\)/);
  assert.equal((main.match(/font: printFont\(font\)\.value/g)||[]).length,4);
  assert.ok(server.includes("const fontScale=({big:1.25,extra:1.5})[String(req.body?.font??'').trim().toLowerCase()]||1;"));
  assert.equal((server.match(/pageSize,fontScale\}\)/g)||[]).length,2);
});

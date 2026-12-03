// Owner's rule, 15 Nov 2026: every report is drawn like the OT Multiple Duties Step 1 / Step 2 / Step 3 tables, and a
// drill-down keeps its steps one below the other. Only the drawing changes; the rows and columns stay as they are.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {transformWithOxc} from 'vite';

const read=path=>fs.readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('every report step uses the step look: the stylesheet is loaded and report tables carry the coloured Sr. No. column',()=>{
 const main=read('src/main.jsx');
 assert.match(main,/import "\.\/report-step-style\.css";/);
 const section=main.slice(main.indexOf('function ReportSection('),main.indexOf('function withStageGapHighlights('));
 // Owner, 17 Nov 2026: every report, its steps too, numbers its lines: Sr. No. 1-5 red, 6-10 orange, then green.
 assert.doesNotMatch(section,/serialColumn=\{false\}/,'report steps carry the Sr. No. column');
 assert.match(section,/<ReportTable[\s\S]*figuresRight/,'figures stay on the right in report steps');
 const table=main.slice(main.indexOf('function ReportTable('),main.indexOf('function parseCsv('));
 assert.match(table,/serialColumn = true/,'other tables keep their Sr. No.');
 assert.match(table,/report-figure-cell/,'figures sit on the right');
 const css=read('src/report-step-style.css');
 for(const rule of ['.reports-detail-table','max-height: none','report-figure-cell','border-radius: 8px','report-row-picked','.tt-total'])assert.ok(css.includes(rule),rule);
});

test('a step that opens below the screen is brought into view',()=>{
 const main=read('src/main.jsx');
 const section=main.slice(main.indexOf('function ReportSection('),main.indexOf('function withStageGapHighlights('));
 assert.match(section,/\/\^Step \(\\d\+\)\/[^\n]*> 1;/);
 // Since 19 Nov 2026 the step's own ref (column headings, step-table-heads.js) calls it for a later step.
 assert.match(section,/useStepTableHeads\(stepLook, laterStep \? showOpenedStep : null\)/);
 assert.match(section,/ref=\{stepLook \? stepRef : undefined\}/);
 const show=main.slice(main.indexOf('function showOpenedStep('),main.indexOf('function ReportSection('));
 assert.match(show,/scrollIntoView\(\{ block: "start" \}\)/,'no smooth scrolling: the app has no motion');
});

// Owner, 16 Nov 2026: pressing a site in Step 1 of Loading Equipment-wise opened Step 2 and Step 3 together and the
// page landed on Step 3. Only the first step opened by one press is brought into view.
test('one press that opens two steps stops at the first of them',async()=>{
 const main=read('src/main.jsx');
 const code=main.slice(main.indexOf('let stepOpenedInThisPress'),main.indexOf('function ReportSection('));
 const window={innerHeight:800};
 const show=new Function('window',code+'\nreturn showOpenedStep;')(window);
 const scrolled=[];
 const step=(name,top)=>({getBoundingClientRect:()=>({top}),scrollIntoView:()=>scrolled.push(name)});
 show(step('Step 2',900));show(step('Step 3',1600));
 assert.deepEqual(scrolled,['Step 2']);
 await new Promise(done=>setTimeout(done,5));
 show(step('Step 4',1200));
 assert.deepEqual(scrolled,['Step 2','Step 4'],'the next press brings its own step into view');
});

// Owner's rule, 15 Nov 2026 (second note, with the sample of Step 1, Step 2 date by shift and Step 3 one below the other):
// every report step shows only its title and Smart Print, no search box, record count, Rows or Actions, and every line.
test('a report step has no search box, record count, Rows or Actions, and shows every line',()=>{
 const main=read('src/main.jsx');
 const section=main.slice(main.indexOf('function ReportSection('),main.indexOf('function withStageGapHighlights('));
 assert.match(section,/const stepLook = \/\^Step \\d\/\.test\(String\(title\)\);/);
 assert.match(section,/const searchShown = showSearch && !stepLook;/);
 assert.match(section,/stepLook=\{stepLook\}/);
 assert.match(section,/data-step-look=\{stepLook \? "true" : undefined\}/);
 const table=main.slice(main.indexOf('function ReportTable('),main.indexOf('function parseCsv('));
 assert.match(table,/\{stepLook \? null : toolbarTarget \? createPortal\(reportTableToolbar, toolbarTarget\)/,'no Rows, record count or Actions above a step');
 assert.match(table,/useState\(\(\) => stepLook \? 1000 : mobileTablePageSize\(\) \|\| 50\)/,'every line of a step on screen');
 assert.match(table,/\(!stepLook \|\| pageCount > 1\) && <div className="report-table-pagination">/);
 const css=read('src/report-step-style.css');
 for(const rule of ['[data-step-look] .report-filter-table thead th .sort-header { min-width: 0; }','.dsg-table','.dsg-cell','report-unbroken-cell'])assert.ok(css.includes(rule),rule);
});

test('Step 2 of every drill-down report is the date by shift table',()=>{
 for(const file of ['src/trip-timing-report.jsx','src/loading-machine-report.jsx','src/batch-status-report.jsx','src/manpower-reports.jsx','src/vlb-batch-reports.jsx','src/elb-batch-reports.jsx']){
  const screen=read(file);
  assert.match(screen,/from '\.\/date-shift-grid\.jsx'/,file);
  assert.match(screen,/<DateShiftGrid grid=\{shiftGrid\}/,file);
  assert.match(screen,/'Step 2 · [^\n]*' · date by shift · '/,file);
 }
});

test('the date by shift table puts the dates down the side, the shifts across and adds up each day, shift and every date',async()=>{
 const source=read('src/date-shift-grid.jsx');
 const {code}=await transformWithOxc(source.replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,''),'date-shift-grid.jsx',{jsx:{runtime:'classic'}});
 const {dateShiftGrid,dateShiftExport}=new Function('React',code+';return {dateShiftGrid,dateShiftExport};')({createElement:()=>null,Fragment:'f'});
 const rows=[{key:'a',date:'2026-11-05',shift:'Shift B',timed:10,b1:2},{key:'b',date:'2026-11-04',shift:'Shift A',timed:8,b1:1},{key:'c',date:'2026-11-05',shift:'Shift A',timed:6,b1:0}];
 const grid=dateShiftGrid(rows,{sumKeys:['timed','b1']});
 assert.deepEqual(grid.shifts,['Shift A','Shift B']);
 assert.deepEqual(grid.lines.map(l=>[l.label,l.sub,l.day.timed,l.day.b1]),[['04-11-26','WED',8,1],['05-11-26','THU',16,2]]);
 assert.equal(grid.lines[1].cells['Shift A'][0].key,'c');
 assert.deepEqual(grid.shiftTotals['Shift A'],{timed:14,b1:1});
 assert.deepEqual(grid.all,{timed:24,b1:3});
 const flat=dateShiftExport(grid,{count:r=>r.timed,countLabel:'trips timed',boxes:[{key:'b1',label:'15 to 20 min'}],dayColumns:[{key:'timed',label:'Day trips',value:t=>t.timed}]});
 assert.deepEqual(flat.columns.map(c=>c.label),['Date','Shift A trips timed','Shift A 15 to 20 min','Shift B trips timed','Shift B 15 to 20 min','Day trips']);
 assert.deepEqual(flat.columns.map(c=>c.value(flat.rows[0])),['04-11-26',8,1,0,0,8]);
 assert.deepEqual(flat.columns.map(c=>c.value(flat.rows.at(-1))),['All dates',14,1,10,2,24],'the printed table ends with the All dates line');
});

test('All sites: one line per date and site, whatever spelling each shift box kept (owner, 22 Nov 2026)',async()=>{
 const {canonicalSiteName}=await import('../shared/site-location.mjs');
 const {displaySiteName}=await import('../shared/region-scope.mjs');
 const source=read('src/date-shift-grid.jsx');
 const {code}=await transformWithOxc(source.replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,''),'date-shift-grid.jsx',{jsx:{runtime:'classic'}});
 const {dateShiftGrid,siteDateLine}=new Function('React','canonicalSiteName','displaySiteName',code+';return {dateShiftGrid,siteDateLine};')({createElement:()=>null,Fragment:'f'},canonicalSiteName,displaySiteName);
 // The live picture: Jayant OB on 01-11-26 split into a Day / Night line (23) and a Shift A / B / C line (736).
 const rows=[['Day',14,'JAYANT OB'],['Night',3,'JAYANT OB'],['Shift not recorded',6,'Jayant OB 2nd'],['Shift A',256,'Jayant OB'],['Shift B',231,'Jayant OB'],['Shift C',249,'Jayant OC'],['Shift A',40,'Sasti OB']]
  .map(([shift,count,site])=>({date:'2026-11-01',shift,count,site}));
 const grid=dateShiftGrid(rows,{sumKeys:['count'],lineOf:siteDateLine});
 assert.deepEqual(grid.lines.map(l=>[l.label,l.day.count]),[['01-11-26 · Jayant OC',759],['01-11-26 · Sasti OC',40]]);
 const jayant=grid.lines[0];
 assert.deepEqual(['Day','Night','Shift A','Shift B','Shift C','Shift not recorded'].map(s=>jayant.cells[s]?.[0]?.count),[14,3,256,231,249,6]);
 assert.equal(jayant.sub,'SUN');
 for(const file of ['src/saved-report-steps.jsx','src/bd-hours-report.jsx','src/loading-machine-report.jsx','src/batch-status-report.jsx']){
  const screen=read(file);
  assert.match(screen,/siteDateLine/,file+' keys All sites lines by the site, not its spelling');
  assert.doesNotMatch(screen,/key:r\.date\+'\|'\+r\.site/,file);
 }
});

test('the drill-down reports keep every step on screen, one below the other',()=>{
 for(const file of ['src/trip-timing-report.jsx','src/loading-machine-report.jsx','src/batch-status-report.jsx']){
  const screen=read(file);
  assert.doesNotMatch(screen,/level===[1-5]&&/,file+' must not replace one step with the next');
  assert.match(screen,/level>=2&&/,file);
  assert.match(screen,/report-row-picked/,file+' marks the line that opened the step below');
 }
});

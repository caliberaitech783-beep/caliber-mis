import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const main=read('main.jsx');
const menu=main.slice(main.indexOf('function ExportMenu('),main.indexOf('function ReportColumnSelector('));

test('one menu named Smart Print with the three items in the owner\'s order',()=>{
  assert.match(menu,/label = "Smart Print"/);
  const pdf=menu.indexOf('Export PDF (A3)</button>'),excel=menu.indexOf('<FileSpreadsheet /> Export Excel</button>'),print=menu.indexOf('<Printer /> Smart Print</button>}{extraItems.map(');
  assert.ok(pdf>0&&excel>pdf&&print>excel,'Export PDF (A3), then Export Excel, then Smart Print');
  // A screen may add its own downloads after the three (OT & Multiple Duties Step 2: Dhruv-1 and Dhruv-2, 29 Nov 2026).
  assert.ok(menu.includes('extraItems.map((item) => <button key={item.label} type="button" role="menuitem" onClick={() => runExtra(item)}'),'extra downloads come after Smart Print');
  assert.doesNotMatch(menu,/smartLabels|Smart PDF|Smart Excel/);
  // Every report heading and every shared table names it the same way.
  assert.match(main,/exportLabel = "Smart Print"/);
  assert.doesNotMatch(read('shared-actions-table.jsx'),/label="Generate"/);
  for(const file of ['saved-log-books.jsx','elb-batch-reports.jsx','vlb-batch-report.jsx'])assert.doesNotMatch(read(file),/exportLabel=/,file+' keeps the one name');
  assert.match(read('iboss-accounts.jsx'),/"Smart Print \(loaded rows\)":"Smart Print"/);
  assert.match(read('iboss-chat.jsx'),/'Smart Print \(loaded rows\)':'Smart Print'/);
  // Screens that had two buttons (a print button and an export menu) now have the one menu.
  assert.equal((read('vlb-fleet-stepper.jsx').match(/<ExportMenu /g)||[]).length,1);
  assert.doesNotMatch(read('erp-masters.jsx'),/<PrintButton /);
});

test('Export PDF and Excel use direct browser downloads without a fragile Save As handoff',()=>{
  const pdf=menu.slice(menu.indexOf('const downloadPdf = () => {'),menu.indexOf('const printReport = () => {'));
  assert.doesNotMatch(pdf,/openSmartPrint/,'no column window before the PDF');
  assert.match(pdf,/smartPrintReportParts\(\{ title, columns: model\.columns, rows: model\.rows, formatCell: exportCellText \}\)/,'the columns on screen, with the Daily Updates journal as its own section');
  assert.doesNotMatch(pdf,/pageSize/,'the server default, A3, is used');
  assert.match(readFileSync(new URL('../server.mjs',import.meta.url),'utf8'),/===\'A4\'\?\'A4\':\'A3\'/);
  const excel=menu.slice(menu.indexOf('const downloadExcel = async () => {'),menu.indexOf('const downloadPdf = () => {'));
  assert.doesNotMatch(excel,/chooseSaveTarget|saveToTarget/);
  assert.match(excel,/downloadExportFile\(buildXlsxWorkbook\(title, model\.columns, exportRows, highlightedRows, model\.rows\), fileName\)/);
  // The Excel made from inside the Smart Print window uses the same direct download.
  assert.match(main,/downloadExportFile\(buildXlsxWorkbook\(title, columns, exportRows, highlightedRows, rows\), fileName\)/);
});

test('a table drawn by hand reaches the same menu and is read from the screen at the click',()=>{
  assert.match(main,/registerSmartPrintMenu\(ExportMenu\);/);
  assert.match(menu,/const model = source\(triggerRef\.current\);\s*if \(!model\?\.columns\?\.length\) \{ alert\(/);
  const table=read('table-smart-print.jsx');
  assert.match(table,/source=\{trigger=>readDomTable\(table\?\.current\|\|nearestPrintTable\(trigger\)\)\}/);
  assert.match(table,/<div className="smart-print-row" data-print-hide="">/);
  assert.match(read('sortable-table.css'),/\.smart-print-row\{display:flex;justify-content:flex-end/);
});

test('Dashboard: the card pop-ups, the last 6, 12 and 24 hours table, and each list a figure opens have the menu',()=>{
  const dashboard=read('log-book-dashboard.jsx'),recent=read('log-book-recent-activity.jsx');
  assert.match(dashboard,/function Dialog\(\{title,close,children,actions=null\}\)/);
  assert.match(dashboard,/<span className="lb-dialog-tools">\{actions\}<button autoFocus/);
  // Since 1 Dec 2026 both pop-up lists are Actions tables: the Actions and Smart Print menus come with the table.
  assert.match(dashboard,/const printTitle=title\+' · '\+period\+\(state\.cursor\?' · first '/,'VLB and ELB saved cards, saying when only the first cards are loaded');
  assert.match(dashboard,/<ActionsTable exportTitle=\{printTitle\} printTitle=\{printTitle\} preserveColumnOrder><thead><tr>\{recordColumns/);
  assert.match(dashboard,/<th data-smart-print-skip="">Original<\/th>/,'the Download scan column stays off paper');
  assert.match(dashboard,/<Dialog title="Sites with saved entries" close=\{\(\)=>setSelection\(null\)\}>/);
  assert.match(dashboard,/<ActionsTable exportTitle=\{'Sites with saved entries · '/);
  assert.ok(!dashboard.includes('Site comparison ·'),'the site comparison left the dashboard on 18 Nov 2026');
  assert.match(recent,/<span className="lb-recent-print" data-print-hide=""><TableSmartPrint title=\{'Completed in the last 6, 12 and 24 hours · as of '\+timeLabel\(recent\.asOf\)\}\/>/);
  assert.match(recent,/<Dialog title=\{openLabel\} close=\{\(\)=>setOpen\(null\)\} actions=\{\(timed\?stages\.length>0:!empty\)&&<TableSmartPrint title=\{openLabel\+' · as of '/,'one menu serves every list and the VLB / LMV / ELB time; none when there is nothing to print');
});

test('Reports: the tables that had no print option now have the menu',()=>{
  const manpower=read('manpower-reports.jsx');
  // Since 1 Dec 2026 the driver history is an Actions table: the Actions and Smart Print menus come with it.
  assert.match(manpower,/<ActionsTable exportTitle=\{driver\.employeeName\+' · history '\+year\+' · month by month'\} printTitle=/,'driver history, in Shift Attendance and in OT');
  // Shift Attendance (16 Nov 2026): every table is now a Step ReportSection, which carries Smart Print itself.
  assert.match(manpower,/<ReportSection key=\{'att-sites-'\+query\} title=\{'Step 1 · All sites · '\+dateLabel\+' · actual duties'\}/);
  assert.match(manpower,/title=\{'Step 3 · '\+heading\+' · by equipment'\}/);
  const mismatch=read('equipment-pulse-mismatch.jsx');
  // Since 1 Dec 2026 both check tables are Actions tables: the Actions and Smart Print menus come with them.
  assert.match(mismatch,/<h3>Where the counts differ<\/h3><ActionsTable exportTitle="Equipment list check · Where the counts differ"/);
  assert.match(mismatch,/<h3>Machines that differ<\/h3><ActionsTable exportTitle="Equipment list check · Machines that differ"/);
  assert.match(read('vlb-batch-report.jsx'),/<TableSmartPrint row title="ELB -- Machine-wise shift report"\/>/);
  assert.match(read('scan-batch-report.jsx'),/<TableSmartPrint row title=\{report\.title\+' · All cards · '\+report\.name\}\/><table aria-label="Scanned card summary">/);
  assert.match(read('elb-trip-cards.jsx'),/<ActionsTable className="logbook-table" exportTitle=\{'Related VLB trip card'/);
  // Request lifecycle: PDF and Excel of its steps; Smart Print keeps the pop-up's own print layout.
  assert.match(main,/includes\("request-timeline-modal"\) && <ExportMenu [^>]*source=\{\(\) => readDomTable\(dialogRef\.current\?\.querySelector\("\.request-timeline-steps"\)\)\} onSmartPrint=\{\(\) => \{/);
  assert.match(menu,/if \(onSmartPrint\) \{ onSmartPrint\(\); return; \}/);
});

// Part 2: the lists on the other pages. Each file keeps at least the menus counted here; a list that is removed
// takes its line out of this table, and a new hand-drawn list should add one.
const OTHER_PAGES={
  // Masters
  // (pulse-master-sync and pulse-pending became Actions tables on 1 Dec 2026; the alias letter rules, the organisation
  // detail pop-up and the Directory and Project Manager lists too: see ACTIONS_TABLE_PAGES below.)
  'equipment-alias-admin.jsx':1,'vehicle-transfer-workflow.jsx':1,'organisation-chart.jsx':4,
  // MIS: batches, log books, scanning, ELB
  // (vlb-create-batch, vlb-batch-holds, vlb-batch-deletion, vlb-batch-governance, vlb-fleet-stepper and previous-elb-entries
  // became Actions tables on 1 Dec 2026: see ACTIONS_TABLE_PAGES below.)
  'vlb-batch-approvals.jsx':1,
  'log-book-form.jsx':2,'fleet-reconciliation.jsx':1,'scan-batch-report.jsx':2,'bulk-card-scanning.jsx':1,
  'scan-duplicate-list.jsx':1,
  // Deletion and backup
  // (scan-card-backup, backup-administration, mis-telegram, telegram-site-groups, oem-email-delivery-status and
  // diagnostics-page became Actions tables on 1 Dec 2026: see ACTIONS_TABLE_PAGES below.)
  'log-book-deletion.jsx':2,'log-book-deletion-manifest.jsx':5,
  // Telegram, automation, admin (Automation Centre keeps its menu on the people list; its three tables are Actions tables)
  'automation-centre.jsx':1,
  'storage-management-page.jsx':1,'request-corrections.jsx':1,'daily-updates-list.jsx':1,'equipment-pulse-mismatch.jsx':1,
  // Accounts and directory
  'iboss-bank-reconciliation.jsx':1,'iboss-account-ledger.jsx':1,'iboss-drill-panel.jsx':1,'caliber-directory-page.jsx':2,
};

const ACTIONS_TABLE_PAGES={
  'vlb-create-batch.jsx':2,'vlb-batch-holds.jsx':1,'vlb-batch-deletion.jsx':1,'vlb-batch-governance.jsx':1,'vlb-fleet-stepper.jsx':1,
  'previous-elb-entries.jsx':1,'log-book-form.jsx':1,'log-book-dashboard.jsx':2,'elb-trip-cards.jsx':1,'saved-log-books.jsx':1,
  'vlb-manual-form.jsx':1,'drill-log-book.jsx':1,'elb-batch-reports.jsx':1,'vlb-batch-report.jsx':2,
  'scan-card-backup.jsx':1,'backup-administration.jsx':2,'mis-telegram.jsx':2,'automation-centre.jsx':3,'telegram-site-groups.jsx':2,
  'oem-email-delivery-status.jsx':1,'diagnostics-page.jsx':2,'download-history.jsx':1,
  'pulse-master-sync.jsx':1,'pulse-pending.jsx':1,'pulse-trip-verification.jsx':1,'equipment-alias-admin.jsx':1,'organisation-chart.jsx':1,
  'equipment-pulse-mismatch.jsx':2,'caliber-directory-page.jsx':2,
};

test('other pages: every list of records drawn by hand has the Smart Print menu',()=>{
  for(const [file,least] of Object.entries(OTHER_PAGES)){
    const source=read(file);
    assert.match(source,/import TableSmartPrint from ['"]\.\/table-smart-print\.jsx['"];/,file+' imports the menu');
    assert.ok((source.match(/<TableSmartPrint /g)||[]).length>=least,file+' keeps its '+least+' Smart Print menu(s)');
  }
  // Lists that are Actions tables (1 Dec 2026) carry the Actions and Smart Print menus themselves, so no second menu.
  for(const [file,least] of Object.entries(ACTIONS_TABLE_PAGES)){
    const source=read(file);
    assert.match(source,/import ActionsTable from ['"]\.\/actions-table\.jsx['"];/,file+' imports the Actions table');
    assert.ok((source.match(/<ActionsTable /g)||[]).length>=least,file+' keeps its '+least+' Actions table(s)');
  }
  // Shared tables in the main file get the menu by having a title.
  for(const title of ['exportTitle={type}','exportTitle="WhatsApp alert history"','exportTitle={`User Sessions · ${status}`}','exportTitle="Admin locks · Triggering CRM tickets"','exportTitle={`${name} · request ageing`}'])
    assert.ok(main.includes('<ActionsTable ')&&main.includes(title),title);
});

test('menus stay out of places where they would only be clutter or a risk',()=>{
  // The daily updates journal sits in every row of the maintenance tables: only a pop-up that passes a title gets a menu.
  const updates=read('daily-updates-list.jsx');
  assert.match(updates,/\{printTitle && <TableSmartPrint row title=\{printTitle\} rows=\{updates\} columns=\{printColumns\} \/>\}/);
  assert.doesNotMatch(updates.slice(updates.indexOf('export default function DailyUpdatesList')),/printTitle/,'the table cell passes no title');
  assert.match(main,/<DailyUpdatesPanel remarks=\{history\}[^>]*printTitle=\{/);
  // A typed OTP, a recovery file link and delete buttons never go to paper.
  assert.match(read('vlb-batch-holds.jsx'),/data-smart-print-skip/);
  assert.match(read('backup-administration.jsx'),/<th data-smart-print-skip="">Recovery file<\/th><th data-smart-print-skip="">Delete<\/th>/);
  // The mismatch notice is the top layer of the app; its menu opens above it from the stylesheet, not an inline style.
  assert.doesNotMatch(read('equipment-pulse-mismatch.jsx'),/<style>/);
  assert.match(readFileSync(new URL('../src/equipment-pulse-mismatch.css',import.meta.url),'utf8'),/\.export-menu-popover\.equipment-mismatch-print-layer[^{]*\{z-index:11910\}/);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { REQUEST_ACCEPTANCE_DELAY_MS, requestAcceptedLate, requestAwaitingAcceptance, arrivalRedFlagEligible, arrivalRedFlagRequired, hasArrivalRedFlagReason } from "../src/lib/request-acceptance.mjs";

test("unaccepted requests are highlighted one hour after production timing", () => {
  const start = "2026-09-07 10:00";
  const productionEpoch = Date.parse("2026-09-07T10:00:00+05:30");
  assert.equal(requestAwaitingAcceptance({ start, status: "Open", acceptanceRequired: true }, productionEpoch + REQUEST_ACCEPTANCE_DELAY_MS - 1), false);
  assert.equal(requestAwaitingAcceptance({ start, status: "Open", acceptanceRequired: true }, productionEpoch + REQUEST_ACCEPTANCE_DELAY_MS), true);
  assert.equal(requestAwaitingAcceptance({ start, status: "Open", acceptanceRequired: true, acceptedAt: "2026-09-07 11:00" }, productionEpoch + REQUEST_ACCEPTANCE_DELAY_MS * 2), false);
  assert.equal(requestAwaitingAcceptance({ start, status: "Closed", acceptanceRequired: true }, productionEpoch + REQUEST_ACCEPTANCE_DELAY_MS * 2), false);
  assert.equal(requestAwaitingAcceptance({ start, status: "Open" }, productionEpoch + REQUEST_ACCEPTANCE_DELAY_MS * 2), false);
});

test("a complete arrival red flag is mandatory for active overdue or accepted-late requests", () => {
  const pending = {start:"2026-09-08 10:00:00",acceptanceRequired:true,status:"Open"};
  const deadline = Date.parse("2026-09-08T11:00:00+05:30");
  assert.equal(arrivalRedFlagRequired(pending,deadline-1),false);
  assert.equal(arrivalRedFlagRequired(pending,deadline),true);
  const late = {...pending,acceptedAt:"2026-09-08 11:00:01"};
  assert.equal(arrivalRedFlagRequired({...late,acceptedAt:"2026-09-08 11:00:00"},deadline),false);
  assert.equal(arrivalRedFlagRequired(late,deadline),true);
  assert.equal(arrivalRedFlagRequired({...late,arrivalFlaggedAt:"2026-09-08 11:02:00",arrivalFlagRemark:"  "},deadline),true);
  assert.equal(hasArrivalRedFlagReason({...late,arrivalFlagRemark:"Recovery crane delayed"}),false);
  const complete = {...late,arrivalFlaggedAt:"2026-09-08 11:02:00",arrivalFlagRemark:"Recovery crane delayed"};
  assert.equal(arrivalRedFlagEligible(complete,deadline),true);
  assert.equal(arrivalRedFlagRequired(complete,deadline),false);
  for (const historical of [{...late,verifiedAt:"2026-09-09 12:00:00"},...['Closed','Idle','Ideal'].map(status=>({...late,status}))]) {
    assert.equal(arrivalRedFlagEligible(historical,deadline),false);
    assert.equal(arrivalRedFlagRequired(historical,deadline),false);
  }
  assert.equal(arrivalRedFlagRequired({start:'invalid',acceptanceRequired:true},deadline),false);
});

test("Maintenance acceptance is server timed and shared by every request view", () => {
  const client = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
  const workflowCss = readFileSync(new URL("../src/mobile-workflow.css", import.meta.url), "utf8");
  const server = readFileSync(new URL("../server.mjs", import.meta.url), "utf8");
  const editForm = client.slice(client.indexOf("function RequestEditForm"), client.indexOf("function CloseRequestForm"));
  assert.match(client, /request\.acceptanceRequired \? "Production timing" : "Timing"/);
  assert.match(client, /request\.acceptanceRequired && <label>Acceptance timing/);
  assert.match(client, /const acceptingRequest = !request\.acceptedAt/);
  assert.match(client, /acceptingRequest \? "Accept vehicle" : "Save changes"/);
  assert.match(client, /acceptRequest: acceptingRequest/);
  assert.match(client, /value=\{normalizeEquipmentGroup\(request\.equipmentGroup\) \|\| request\.equipment \|\| ""\} readOnly/);
  for (const field of ["door", "chassis", "site"]) assert.match(client, new RegExp(`value=\\{request\\.${field}[^>]+readOnly`));
  assert.doesNotMatch(editForm, /name="(?:equipment|door|chassis|site)"/);
  assert.match(client, /!row\.acceptanceRequired \|\| row\.acceptedAt/);
  assert.equal(client.match(/className=\{requestAwaitingAcceptance\(/g)?.length, 2);
  assert.match(workflowCss, /\.request-awaiting-acceptance > td \{\s*background: #f8caca !important;/);
  assert.match(workflowCss, /\.request-awaiting-acceptance > td:first-child \{\s*box-shadow: inset 4px 0 #d92f45;/);
  assert.match(server, /ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ/);
  assert.match(server, /ADD COLUMN IF NOT EXISTS acceptance_required BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(server, /started_at,acceptance_required,status/);
  assert.match(server, /const explicitAcceptance=req\.body\?\.acceptRequest===true/);
  assert.match(server, /const accepting=!before\.acceptedAt&&\(before\.acceptanceRequired\|\|explicitAcceptance\)/);
  assert.match(server, /accepted_at=CASE WHEN accepted_at IS NULL AND \(acceptance_required OR \$11::boolean\) THEN NOW\(\) ELSE accepted_at END/);
  const editRoute = server.slice(server.indexOf("app.patch('/api/requests/:reference'"), server.indexOf("app.patch('/api/requests/:reference/close'"));
  assert.doesNotMatch(editRoute, /equipment_name=|door_number=|registration_number=|chassis_number=|site=|started_at=/);
  assert.match(server, /AS "acceptedAt"/);
});

test("requests accepted more than one hour after production timing are highlighted red in close form and closed history", () => {
  const start = "2026-09-07 10:00";
  assert.equal(requestAcceptedLate({ start, acceptedAt: "2026-09-07 11:00" }), false);
  assert.equal(requestAcceptedLate({ start, acceptedAt: "2026-09-07 11:01" }), true);
  assert.equal(requestAcceptedLate({ start, acceptedAt: "2026-09-08 09:59", status: "Closed" }), true);
  assert.equal(requestAcceptedLate({ start }), false);
  assert.equal(requestAcceptedLate({}), false);
  const client = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
  const workflowCss = readFileSync(new URL("../src/mobile-workflow.css", import.meta.url), "utf8");
  assert.match(client, /highlightLateAcceptance && requestAcceptedLate\(row\) \? "request-accepted-late"/);
  assert.match(client, /exportTitle=\{workspaceReportTitles\.close\} showAcceptedTime highlightLateAcceptance/);
  assert.match(client, /rows=\{historyRows\} exportTitle=\{workspaceReportTitles\.history\}(?: showStatusFilter=\{false\})? highlightLateAcceptance/);
  assert.match(client, /rows=\{activeRequests\} exportTitle=\{workspaceReportTitles\.requests\} highlightLateAcceptance showMakeModel/);
  assert.match(workflowCss, /\.request-accepted-late > td \{\s*background: #f8caca !important;/);
  assert.match(workflowCss, /\.request-accepted-late > td:first-child \{\s*box-shadow: inset 4px 0 #d92f45;/);
});

test("late acceptance red rows are carried into print, PDF and Excel exports", () => {
  const client = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
  const server = readFileSync(new URL("../server.mjs", import.meta.url), "utf8");
  const pdfSource = readFileSync(new URL("../server/services/table-export-pdf.mjs", import.meta.url), "utf8");
  assert.match(client, /const lateAcceptanceHighlight = highlightLateAcceptance \? requestAcceptedLate : undefined;/);
  assert.match(client, /<ExportMenu title=\{exportTitle\} columns=\{filterColumns\} rows=\{sortedRows\} highlightRow=\{lateAcceptanceHighlight\} \/>/);
  assert.match(client, /smartPrintColumns = columns, smartPrintRows = rows/);
  assert.match(client, /openSmartPrint\(\{ title, columns: model\.smartPrintColumns, rows: model\.smartPrintRows, highlightRow/);
  assert.match(client, /const highlightedRows = new Set\(rows\.flatMap\(\(row, index\) => highlightRow\?\.\(row\) \? \[index\] : \[\]\)\);/);
  assert.match(client, /<tr\$\{highlightRow\?\.\(rows\[index\]\) \? ' class="highlight-row"' : ""\}>/);
  assert.match(client, /tr\.highlight-row td\{background:#f8caca\}/);
  assert.match(client, /print-color-adjust:exact/);
  assert.match(client, /buildXlsxWorkbook\(title, columns, exportRows, highlightedRows, rows\)/);
  assert.match(client, /highlightedRows\.has\(rowIndex - firstDataRow\) \? 2 : \(rowIndex - firstDataRow\) % 2 === 0 \? 6 : 1/);
  assert.match(client, /<alignment wrapText="1" vertical="top"\/>/);
  assert.match(client, /<fgColor rgb="FFF8CACA"\/>/);
  assert.match(client, /xl\/styles\.xml/);
  assert.match(client, /rows: exportRows, highlights: \[\.\.\.highlightedRows\]/);
  assert.match(server, /const highlights=\(Array\.isArray\(input\?\.highlights\)\?input\.highlights:\[\]\)/);
  assert.match(server, /buildTableExportPdf\(\{title,columns,rows,highlights,pageSize,fontScale\}\)/);
  assert.match(pdfSource, /highlight:'#f8caca'/);
  assert.match(pdfSource, /highlighted\.has\(rowIndex\)\?COLORS\.highlight:/);
});

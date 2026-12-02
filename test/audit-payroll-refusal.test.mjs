// Refused payroll requests in the audit trail (Salary Tracker, owner 2 Dec 2026: "Are they facing any issues?").
// The payroll routes answer a refusal without naming an event type, so it fell under the hidden type "Activity" and was
// never stored: the tracker's Problems list had nothing to read. A refusal of a signed-in person is now recorded under
// the same event type as the work it refused, with what was asked, and the same refusal only once in ten minutes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { AUDIT_HIDDEN_EVENT_TYPES, auditPayrollRefusal, auditRepeatGate, auditRouteDetails, auditShouldRecord } from "../server/rules/audit-trail.mjs";
import { PAYROLL_PATHS } from "../shared/salary-tracker.mjs";

const server = readFileSync(new URL("../server.mjs", import.meta.url), "utf8");
const signedIn = true;

test("a payroll route has no event type of its own: its refusal passes the first gate and then falls under the hidden Activity", () => {
  for (const [method, path] of [["POST", "/api/salary/save"], ["POST", "/api/final-roster/lock"], ["POST", "/api/attendance-approval/act"], ["GET", "/api/salary/calculate"]]) {
    assert.equal(auditShouldRecord(method, path, {statusCode: 409}), true, path);
    assert.equal(auditRouteDetails(method, path).eventType, "Activity", path);
  }
  assert.ok(AUDIT_HIDDEN_EVENT_TYPES.has("Activity"));
});

test("a refused payroll save is recorded as a visible Payroll event, in plain words, with what was sent", () => {
  const refusal = auditPayrollRefusal("POST", "/api/salary/save", {statusCode: 409, signedIn, body: {site: "Majri OC", month: "2026-11", scheme: "FIX"}});
  assert.deepEqual(refusal, {eventType: "Payroll", module: "Salary processing", action: "Save the salary calculation",
    changedFields: [{field: "site", before: "", after: "Majri OC"}, {field: "month", before: "", after: "2026-11"}, {field: "scheme", before: "", after: "FIX"}]});
  assert.ok(!AUDIT_HIDDEN_EVENT_TYPES.has(refusal.eventType));
});

test("a refused payroll read keeps the site it asked for: a read sends it in the address, not in a body", () => {
  const refusal = auditPayrollRefusal("GET", "/api/salary/calculate/", {statusCode: 409, signedIn, query: {site: "Sasti OC", month: "2026-11", scheme: "HPC"}, body: undefined});
  assert.equal(refusal.action, "Calculate the salary");
  assert.deepEqual(refusal.changedFields.map((entry) => [entry.field, entry.after]), [["site", "Sasti OC"], ["month", "2026-11"], ["scheme", "HPC"]]);
});

test("each payroll family is recorded under the event type its own work uses, for every refusal and failure from 400 up", () => {
  const type = (method, path, statusCode) => auditPayrollRefusal(method, path, {statusCode, signedIn})?.eventType;
  assert.deepEqual([type("POST", "/api/attendance-approval/act", 403), type("POST", "/api/final-roster/lock", 409), type("POST", "/api/salary/review/approve", 409), type("GET", "/api/salary/tracker/site", 403)],
    ["Approval", "Attendance", "Payroll", "Payroll"]);
  assert.deepEqual([auditPayrollRefusal("POST", "/api/attendance-approval/act", {statusCode: 403, signedIn}).module, auditPayrollRefusal("POST", "/api/final-roster/lock", {statusCode: 409, signedIn}).module],
    ["Attendance approval", "Final Attendance Roster"]);
  for (const path of PAYROLL_PATHS) for (const statusCode of [400, 403, 404, 409, 500, 503]) {
    const refusal = auditPayrollRefusal("POST", path + "/anything", {statusCode, signedIn});
    assert.ok(refusal && !AUDIT_HIDDEN_EVENT_TYPES.has(refusal.eventType), `${path} ${statusCode}`);
    assert.ok(auditPayrollRefusal("GET", path, {statusCode, signedIn}), `${path} itself ${statusCode}`);
  }
});

// Owner, 2 Dec 2026: "record dashboard refusals too".
test("a refused read of the Payroll Dashboard is recorded too, in plain words, with the site it asked for", () => {
  assert.equal(auditShouldRecord("GET", "/api/payroll-dashboard/site", {statusCode: 403}), true);
  const refusal = auditPayrollRefusal("GET", "/api/payroll-dashboard/site", {statusCode: 403, signedIn, query: {site: "Majri OC", month: "2026-11", list: "days"}});
  assert.deepEqual([refusal.eventType, refusal.module, refusal.action], ["Payroll", "Payroll Dashboard", "Open a site on the Payroll Dashboard"]);
  assert.deepEqual(refusal.changedFields.map((entry) => [entry.field, entry.after]), [["site", "Majri OC"], ["month", "2026-11"], ["list", "days"]]);
  // Every refusal from 400 up, as for the other payroll screens: a month or a list that cannot be opened is one too.
  assert.equal(auditPayrollRefusal("GET", "/api/payroll-dashboard/status", {statusCode: 400, signedIn, query: {month: "2026-10"}}).action, "Open the Payroll Dashboard");
  // A login with no site gets an empty list, which is no refusal.
  assert.equal(auditPayrollRefusal("GET", "/api/payroll-dashboard/status", {statusCode: 200, signedIn, query: {month: "2026-11"}}), null);
  // Kept in the audit trail only. The Salary Tracker's Problems are the requests of the three families where payroll
  // work is done; a refused look at the dashboard (or at the tracker itself) is not a problem met while doing it.
  assert.deepEqual(PAYROLL_PATHS, ["/api/attendance-approval", "/api/final-roster", "/api/salary"]);
});

test("a one-time password or a password a refused request carried is never kept", () => {
  const refusal = auditPayrollRefusal("POST", "/api/salary/review/otp/verify", {statusCode: 400, signedIn, body: {site: "Majri OC", otp: "482913", code: "482913"}});
  assert.deepEqual(refusal.changedFields.map((entry) => [entry.field, entry.after]), [["site", "Majri OC"], ["otp", "[protected]"], ["code", "[protected]"]]);
});

test("not a payroll refusal: a request that went through, nobody signed in, another module, a look-alike path, a handler that named its event type", () => {
  const body = {site: "Majri OC"};
  assert.equal(auditPayrollRefusal("POST", "/api/salary/save", {statusCode: 201, signedIn, body}), null);
  assert.equal(auditPayrollRefusal("GET", "/api/salary", {statusCode: 304, signedIn}), null);
  assert.equal(auditPayrollRefusal("POST", "/api/salary/save", {statusCode: 401, signedIn: false, body}), null, "a signed-out browser is not a person facing a payroll issue");
  assert.equal(auditPayrollRefusal("POST", "/api/vlb-batches", {statusCode: 500, signedIn, body}), null);
  assert.equal(auditPayrollRefusal("GET", "/api/salary-slips", {statusCode: 403, signedIn}), null);
  assert.equal(auditPayrollRefusal("GET", "/api/payroll-dashboards", {statusCode: 403, signedIn}), null);
  assert.equal(auditPayrollRefusal("POST", "/api/salary/save", {statusCode: 409, signedIn, eventType: "Payroll", body}), null, "the handler's own record stands");
  assert.equal(auditPayrollRefusal("POST", "/api/salary/save"), null);
});

test("the same refusal is recorded once in ten minutes; another person, site or message is recorded at once", () => {
  const fresh = auditRepeatGate(), start = Date.parse("2026-12-02T10:00:00.000Z"), minute = 60000;
  assert.equal(fresh("office.hr|POST|/api/salary/save|409|Majri OC|Complete the salary master first.", start), true);
  assert.equal(fresh("office.hr|POST|/api/salary/save|409|Majri OC|Complete the salary master first.", start + minute), false);
  assert.equal(fresh("office.hr|POST|/api/salary/save|409|Majri OC|Complete the salary master first.", start + 9 * minute), false);
  assert.equal(fresh("office.hr|POST|/api/salary/save|409|Sasti OC|Complete the salary master first.", start + minute), true);
  assert.equal(fresh("rhr.wcl|POST|/api/salary/save|409|Majri OC|Complete the salary master first.", start + minute), true);
  assert.equal(fresh("office.hr|POST|/api/salary/save|409|Majri OC|Lock the roster first.", start + minute), true);
  assert.equal(fresh("office.hr|POST|/api/salary/save|409|Majri OC|Complete the salary master first.", start + 10 * minute + 1), true, "ten minutes on, it is told again");
});

test("the gate never grows without end: past its limit the oldest refusals are forgotten first", () => {
  const fresh = auditRepeatGate({windowMs: 600000, limit: 3}), start = Date.parse("2026-12-02T10:00:00.000Z");
  for (const [index, key] of ["a", "b", "c", "d"].entries()) assert.equal(fresh(key, start + index), true);
  assert.equal(fresh("d", start + 10), false);
  assert.equal(fresh("a", start + 11), true, "the oldest was forgotten to make room");
});

test("the audit middleware records the refusal with the rule's event type, words and fields, behind the ten-minute gate", () => {
  assert.match(server, /import \{AUDIT_HIDDEN_EVENT_TYPES,[^}]*\bauditPayrollRefusal\b[^}]*\bauditRepeatGate\b[^}]*\} from '\.\/server\/rules\/audit-trail\.mjs';/);
  assert.match(server, /const payrollRefusalFresh=auditRepeatGate\(\);/);
  assert.match(server, /const refusal=auditPayrollRefusal\(req\.method,req\.path,\{statusCode:res\.statusCode,signedIn:Boolean\(req\.session\?\.login\),eventType:req\.audit\?\.eventType,query:req\.query,body:req\.body\}\);/);
  assert.match(server, /if\(refusal&&!payrollRefusalFresh\(\[req\.session\.login,req\.method,req\.path,res\.statusCode,req\.auditResponseError,JSON\.stringify\(refusal\.changedFields\)\]\.join\('\|'\)\)\)return;/);
  assert.match(server, /\.\.\.\(req\.audit\|\|\{\}\),\s*\.\.\.\(refusal\|\|\{\}\),\s*outcome,/);
});

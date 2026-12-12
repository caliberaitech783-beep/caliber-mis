import { createHash } from "node:crypto";
import { requestWords } from "../../shared/salary-tracker.mjs";

const SENSITIVE_FIELD = /(password|hash|token|secret|otp|audio|image|attachment|complaintMedia|file_data|accessToken|authorization|cookie|^code$|recovery|totp|credential|connectionString|apiKey|privateKey)/i;

export function auditIndiaDateKey(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone:"Asia/Kolkata", year:"numeric", month:"2-digit", day:"2-digit",
  }).formatToParts(date).map((part) => [part.type,part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function validDateKey(value) {
  const text = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [year,month,day] = text.split("-").map(Number);
  const date = new Date(Date.UTC(year,month - 1,day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function auditDateRange(query = {}, now = new Date()) {
  if (String(query.allDates).toLowerCase() === "true" && !query.fromDate && !query.toDate) return {fromDate:null,toDate:null};
  const today = auditIndiaDateKey(now);
  const fromDate = String(query.fromDate || today).trim();
  const toDate = String(query.toDate || today).trim();
  if (!validDateKey(fromDate) || !validDateKey(toDate)) throw Object.assign(new Error("Select valid From and To dates."), {status:400});
  if (fromDate > toDate) throw Object.assign(new Error("From date cannot be after To date."), {status:400});
  return {fromDate,toDate};
}

const auditText = (value, limit = 240) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, limit);

function auditObject(value, depth = 0) {
  if (depth > 3) return "[truncated]";
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => auditObject(item, depth + 1));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).slice(0, 40).map(([field, item]) => [
    field,
    SENSITIVE_FIELD.test(field) ? "[protected]" : auditObject(item, depth + 1),
  ]));
}

function auditValue(field, value) {
  if (SENSITIVE_FIELD.test(String(field))) return value === undefined || value === null || value === "" ? "" : "[protected]";
  if (Array.isArray(value) || (value && typeof value === "object")) return auditText(JSON.stringify(auditObject(value)));
  return auditText(value);
}

export function auditChangedFields(before = {}, after = {}) {
  const previous = before && typeof before === "object" && !Array.isArray(before) ? before : {};
  const next = after && typeof after === "object" && !Array.isArray(after) ? after : {};
  return [...new Set([...Object.keys(previous), ...Object.keys(next)])]
    .filter((field) => JSON.stringify(previous[field] ?? null) !== JSON.stringify(next[field] ?? null))
    .slice(0, 40)
    .map((field) => ({ field: auditText(field, 80), before: auditValue(field, previous[field]), after: auditValue(field, next[field]) }));
}

// The salary screens (owner, 6 Dec 2026, "Yes, build both", part 2). Until then "Changes" copied what such a screen sent:
// the amounts of other income and deductions, and of a salary master line its fixed salary, other income, PAN, UAN and
// bank. Now a request of these addresses keeps who (the line's user), the site, month, sheet no., employee no., remark and
// reason, and what kind of step it was; every other field it sent is named with "[not recorded]". Lines written before
// stay as they are.
const PAYROLL_BODY_PATHS = Object.freeze(["/api/salary", "/api/integrations/hr/salary-hold", "/api/integrations/hr/salary-processing"]);
export const PAYROLL_BODY_FIELDS = Object.freeze([
  "site", "sites", "month", "scheme", "calcNo", "fileNo", "arNo", "number", "employeeId", "id", "holdId", "deleteId", "request",
  "reason", "remark", "source", "purpose", "kind", "action", "apply", "confirmation", "from", "to", "date", "payDate", "arrearDate",
]);
export const AUDIT_NOT_RECORDED = "[not recorded]";
const PAYROLL_FIELD_SET = new Set(PAYROLL_BODY_FIELDS);
export function auditPayrollPath(path = "") {
  const route = String(path).replace(/\/+$/, "");
  return PAYROLL_BODY_PATHS.some((base) => route === base || route.startsWith(base + "/"));
}

// The fields a request sent, for "Changes". path: the request's address (a salary screen keeps only PAYROLL_BODY_FIELDS).
export function auditSubmittedFields(body = {}, {path = ""} = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return [];
  const payroll = auditPayrollPath(path);
  return Object.keys(body).slice(0, 40).map((field) => ({
    field: auditText(field, 80),
    before: "",
    after: payroll && !SENSITIVE_FIELD.test(field) && !PAYROLL_FIELD_SET.has(field)
      ? (body[field] === undefined || body[field] === null || body[field] === "" ? "" : AUDIT_NOT_RECORDED)
      : auditValue(field, body[field]),
  }));
}

export function auditSafeError(error = {}) {
  const code = auditText(error?.code || error?.type || error?.name || "Error", 80);
  const message = auditText(error?.message || "Unexpected server error", 320)
    .replace(/([a-z][a-z0-9+.-]*:\/\/[^:\s/]+:)[^@\s/]+@/gi, '$1[protected]@')
    .replace(/(bearer\s+)[^\s,;]+/gi, "$1[protected]")
    .replace(/((?:password|token|secret|otp|authorization|recoveryCode|apiKey|privateKey)["']?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi, "$1[protected]");
  return { code, message };
}

export function auditRouteDetails(method = "", path = "") {
  const verb = String(method).toUpperCase();
  const route = String(path);
  if (route === "/api/login") return { module: "Authentication", eventType: "Security", action: "Login" };
  if (route === "/api/logout") return { module: "Authentication", eventType: "Security", action: "Logout" };
  if (route.includes("password-reset")) return { module: "Authentication", eventType: "Security", action: route.endsWith("/request") ? "Request password reset" : "Complete password reset" };
  if (route.includes("change-initial-password")) return { module: "Authentication", eventType: "Security", action: "Change initial password" };
  if (route.includes("/password")) return { module: "Users & employees", eventType: "Security", action: "Administrator password change" };
  if (route.startsWith("/api/masters/")) return { module: decodeURIComponent(route.split("/")[3] || "Masters"), eventType: "Master data", action: verb === "POST" ? "Create or import records" : verb === "PUT" || verb === "PATCH" ? "Edit record" : verb === "DELETE" ? "Delete record" : "View records" };
  if (route.startsWith("/api/vehicle-transfers")) {
    const action = route.endsWith("/source-approval") ? "Release vehicle from source"
      : route.endsWith("/destination-verification") ? "Verify vehicle at destination"
      : route.endsWith("/destination-acceptance") ? "Accept vehicle at destination"
      : verb === "POST" ? "Submit vehicle transfer" : "View vehicle transfers";
    return {module:"Vehicle transfers",eventType:"Vehicle transfer",action};
  }
  if (route.startsWith("/api/requests")) {
    const action = verb === "DELETE" ? "Delete request"
      : route.endsWith("/verify") ? "Verify request"
      : route.endsWith("/close") ? "Close request"
      : route.endsWith("/daily-remarks") ? "Add daily remark"
      : route.endsWith("/arrival-flag") ? "Update arrival red flag"
      : route.endsWith("/mis-flag") ? "Update MIS red flag"
      : route.endsWith("/ideal-onroad") ? "Approve idle vehicle on road"
      : route.endsWith("/idle-cancel") ? "Cancel idle vehicle request"
      : route.endsWith("/bulk-delete") ? "Delete requests"
      : verb === "POST" ? "Create request"
      : ["PUT", "PATCH"].includes(verb) ? "Edit request"
      : "View requests";
    return { module: "Maintenance requests", eventType: "Workflow", action };
  }
  if (route.startsWith("/api/tickets")) return { module: "Tickets", eventType: "CRM", action: verb === "POST" ? "Create ticket" : ["PUT", "PATCH"].includes(verb) ? "Resolve ticket" : "View tickets" };
  if (route.startsWith("/api/notifications")) return { module: "Notifications", eventType: "Activity", action: verb === "PATCH" ? "Mark notifications read" : "View notifications" };
  if (route.startsWith("/api/info-pulse")) return { module: "Info Pulse", eventType: "Activity", action: "View Info Pulse" };
  if (route.includes("report-schedule")) return { module: "Reports", eventType: "Configuration", action: verb === "GET" ? "View report schedules" : "Update report schedules" };
  if (route.startsWith("/api/whatsapp-alert-history")) return { module: "WhatsApp Integration", eventType: "Integration", action: verb === "POST" ? "Create WhatsApp alert record" : "View WhatsApp alert history" };
  if (route.startsWith("/api/whatsapp")) return { module: "WhatsApp Integration", eventType: "Integration", action: verb === "PUT" ? "Update Meta settings" : verb === "POST" ? "Send or register WhatsApp message" : "View WhatsApp settings" };
  if (route.includes("navigation-settings")) return { module: "Access control", eventType: "Configuration", action: verb === "GET" ? "View navigation settings" : "Update navigation settings" };
  if (route.includes("admin-locks")) return { module: "Authentication", eventType: "Security", action: verb === "GET" ? "View administrator locks" : "Unlock administrator accounts" };
  if (route.startsWith("/api/user-sessions")) return { module: "User sessions", eventType: "Security", action: verb === "DELETE" ? "Force close session" : "View user sessions" };
  if (route.startsWith("/api/user-activity")) return { module: "User activity", eventType: "Activity", action: "Record user activity" };
  // Prints and downloads (owner, 7 Dec 2026: "Yes, record them"; shared/print-download-log.mjs). The route names its own line.
  if (route === "/api/print-download-log") return { module: "Prints and downloads", eventType: "Report", action: "Print or download" };
  if (route.startsWith("/api/backups")) {
    const action = verb === "DELETE" && !route.includes("/pc-keys") ? "Delete backup"
      : route.endsWith("/settings") ? (verb === "GET" ? "View backup schedule" : "Update backup schedule")
      : route.endsWith("/run") ? "Create stored backup"
      : route.endsWith("/export") ? "Export full backup"
      : route.endsWith("/import/inspect") ? "Inspect imported backup"
      : route.endsWith("/import/restore") ? "Restore imported backup"
      : route.includes("/pc-download/") ? "Copy backup to PC"
      : route.includes("/pc-keys") ? (verb === "POST" ? "Create PC backup key" : verb === "DELETE" ? "Revoke PC backup key" : "View PC backup keys")
      : route.endsWith("/download") ? "Download stored backup"
      : "View backup history";
    return {module:"Backup",eventType:"Administration",action};
  }
  if (route.startsWith("/api/oracle")) return { module: "Oracle synchronization", eventType: "Integration", action: verb === "GET" ? "View Oracle data" : "Synchronize master data" };
  // A report Pulse-II sent as a link, opened or refused (owner, 7 Dec 2026: "SIGN-IN"; shared/report-link.mjs).
  // Whatever the letter case after /api/: a try by another spelling of the address opens nothing, and is written as a
  // refused try and not dropped as an Activity event.
  if (/^\/api\/reports\/links\//i.test(route)) return { module: "Report links", eventType: "Report", action: "Open a report link" };
  if (route.startsWith("/api/exports")) return { module: "Reports", eventType: "Report", action: "Generate report" };
  if (route.startsWith("/api/reports")) return { module: "Reports", eventType: "Report", action: verb === "GET" ? "View report data" : "Generate or send report" };
  const segment = decodeURIComponent(route.split("/")[2] || "Application").replace(/[-_]+/g, " ");
  const action = verb === "POST" ? "Create or run" : verb === "PUT" || verb === "PATCH" ? "Edit or update" : verb === "DELETE" ? "Delete" : "View";
  return { module: segment.replace(/\b\w/g, (letter) => letter.toUpperCase()), eventType: "Activity", action: `${action}: ${route}` };
}

// Event types kept out of the audit trail; the Audit log screen hides them too.
export const AUDIT_HIDDEN_EVENT_TYPES = new Set(["Activity", "Workflow", "Workflow timeline"]);

// eventType is the one a handler set on req.audit. A visible one is recorded even
// when the route's default is Activity, so tagged admin actions are not dropped.
export function auditShouldRecord(method = "", path = "", {statusCode = 0, eventType = ""} = {}) {
  const verb = String(method).toUpperCase();
  const route = String(path).replace(/\/+$/, "") || "/";
  const mutating = ["POST", "PUT", "PATCH", "DELETE"].includes(verb);
  const failed = Number(statusCode) >= 400;

  if (route === "/api/session-heartbeat" || route === "/api/session-location") return false;
  if (!failed && (route === "/api/login" || route === "/api/logout")) return false;
  if (!failed && route.startsWith("/api/requests")) return false;
  if (failed) return route.startsWith("/api/");
  const explicitType = String(eventType || "").trim();
  if (explicitType) return !AUDIT_HIDDEN_EVENT_TYPES.has(explicitType) && route.startsWith("/api/");
  if (auditRouteDetails(verb, route).eventType === "Activity") return false;
  if (mutating) return route.startsWith("/api/");
  if (verb === "GET" && /^\/api\/(?:exports|reports|backups)\/.+\/(?:download|export)$/.test(route)) return true;
  if (verb === "GET" && /^\/api\/backups\/[^/]+\/download$/.test(route)) return true;
  return false;
}

// A refused or failed payroll request of a signed-in person (Salary Tracker, owner 2 Dec 2026: "Are they facing any
// issues?"). The payroll routes answer a refusal without naming an event type, so it fell under the hidden "Activity" and
// was never stored. It is recorded under the event type the same work uses when it goes through, in plain words, with
// what was asked: a read sends its site in the address, a write in its body. Every one of PAYROLL_PATHS of
// shared/salary-tracker.mjs is here (a test holds that), and the Payroll Dashboard beside them.
const PAYROLL_REFUSALS = Object.freeze([
  ["/api/attendance-approval", "Approval", "Attendance approval"],
  ["/api/final-roster", "Attendance", "Final Attendance Roster"],
  ["/api/daily-mapping", "Attendance", "Daily mapping"],
  ["/api/salary", "Payroll", "Salary processing"],
  // Owner, 2 Dec 2026: "record dashboard refusals too". Kept in the audit trail only: the dashboard only shows, so its
  // refusals are not among PAYROLL_PATHS, the requests the Salary Tracker counts as problems met while doing payroll.
  ["/api/payroll-dashboard", "Payroll", "Payroll Dashboard"],
]);
const plainObject = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});

export function auditPayrollRefusal(method = "", path = "", {statusCode = 0, signedIn = false, eventType = "", query = {}, body = {}} = {}) {
  if (!signedIn || Number(statusCode) < 400 || String(eventType || "").trim()) return null;
  const route = String(path).replace(/\/+$/, "") || "/";
  const family = PAYROLL_REFUSALS.find(([base]) => route === base || route.startsWith(base + "/"));
  if (!family) return null;
  return {eventType: family[1], module: family[2], action: requestWords(method, route), changedFields: auditSubmittedFields({...plainObject(query), ...plainObject(body)}, {path: route})};
}

// The same refusal met again and again (a person pressing Save five times) is recorded once in ten minutes. The gate
// answers true when the key was not seen inside the window; it keeps a short fingerprint of each key, at most `limit`.
export function auditRepeatGate({windowMs = 10 * 60 * 1000, limit = 2000} = {}) {
  const seen = new Map();
  return (key, at = Date.now()) => {
    const print = createHash("sha256").update(String(key)).digest("base64");
    const last = seen.get(print);
    if (last !== undefined && at - last <= windowMs) return false;
    seen.delete(print);
    seen.set(print, at);
    for (const [old, time] of seen) {
      if (seen.size <= limit && at - time <= windowMs) break;
      seen.delete(old);
    }
    return true;
  };
}

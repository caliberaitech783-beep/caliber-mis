import ScanEquipmentDateCheck from './scan-equipment-date-check.jsx';
import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, CircleOff, Database, Gauge, HardDrive, Mail, MessageCircle, RefreshCw, Send, Server, Stethoscope, XCircle, Cable } from "lucide-react";
import ActionsTable from "./actions-table.jsx";
import { SortableHeader, sortRows, nextSort } from "./sortable-table.jsx";
import "./diagnostics-page.css";

const CHECK_ICONS = { app: Server, database: Database, backups: HardDrive, oracle: Cable, telegram: Send, whatsapp: MessageCircle, performance: Gauge, email: Mail };
const istTime = (value) => new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour12: true });
const STATE_LABELS = { ok: "Working", warn: "Needs attention", fail: "Not working", off: "Not set up" };
const STATE_ICONS = { ok: CheckCircle2, warn: AlertTriangle, fail: XCircle, off: CircleOff };
const OVERALL = {
  ok: "Everything Caliber Pulse depends on is working.",
  warn: "Caliber Pulse is working, but some items need attention.",
  fail: "Some services Caliber Pulse depends on are not working.",
};
// Heading sorting (owner, 30 Nov 2026, sorting audit): times as milliseconds, counts as numbers,
// a freeze by its time; a freeze with nothing recorded stays at the bottom of "What was running".
const freezeRunning = (freeze) => [...freeze.jobs, ...freeze.requests].join("; ");
const timeValue = (value) => { const time = Date.parse(value || ""); return Number.isNaN(time) ? null : time; };
const freezeValue = (freeze, key) => key === "at" ? timeValue(freeze.at) : key === "running" ? freezeRunning(freeze) : freeze[key];
const routeValue = (row, key) => row[key];

// Admin > Database > Diagnostics: one health check of the app server, database,
// backups, Oracle, Telegram, WhatsApp and email, run on demand.
export default function DiagnosticsPage({ token }) {
  const [report, setReport] = useState(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [performance, setPerformance] = useState(null);
  const run = async () => {
    setRunning(true);
    setError("");
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [response, speed] = await Promise.all([
        fetch("/api/diagnostics", { cache: "no-store", headers }),
        fetch("/api/diagnostics/performance", { cache: "no-store", headers }).then((reply) => (reply.ok ? reply.json() : null)).catch(() => null),
      ]);
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Diagnostics could not run.");
      setReport(result);
      setPerformance(speed);
    } catch (runError) {
      setError(runError.message || "Diagnostics could not run.");
    } finally {
      setRunning(false);
    }
  };
  useEffect(() => { run(); }, []);
  return <section className="panel pagepanel generic diagnostics-page">
    <header>
      <div><h1><Stethoscope aria-hidden="true" /> Diagnostics</h1><p>Health check of every service Caliber Pulse depends on</p></div>
      <button type="button" className="primary" onClick={run} disabled={running}>
        <RefreshCw className={running ? "spin" : ""} aria-hidden="true" />{running ? "Checking…" : "Run checks again"}
      </button>
    </header>
    <ScanEquipmentDateCheck token={token} />
    {error && <div className="diagnostics-error" role="alert"><XCircle aria-hidden="true" />{error}</div>}
    {report && <>
      <div className={`diagnostics-overall ${report.overall}`} role="status">
        <strong>{OVERALL[report.overall]}</strong>
        <span>{report.summary.ok} working · {report.summary.warn} need attention · {report.summary.fail} not working · {report.summary.off} not set up</span>
        <small>Checked {istTime(report.checkedAt)}</small>
      </div>
      <div className="diagnostics-grid">
        {report.checks.map((check) => {
          const Icon = CHECK_ICONS[check.key] || Server;
          const StateIcon = STATE_ICONS[check.status] || AlertTriangle;
          return <article key={check.key} className={`diagnostics-card ${check.status}`}>
            <header>
              <span className="diagnostics-card-icon" aria-hidden="true"><Icon /></span>
              <h2>{check.label}</h2>
              <span className={`diagnostics-state ${check.status}`}><StateIcon aria-hidden="true" />{STATE_LABELS[check.status]}</span>
            </header>
            <p>{check.detail}</p>
            {check.facts.length > 0 && <dl>{check.facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
            <small>Checked in {check.ms < 1000 ? `${check.ms} ms` : `${(check.ms / 1000).toFixed(1)} s`}</small>
          </article>;
        })}
      </div>
      {performance && <PerformanceDetails performance={performance} />}
    </>}
    {!report && !error && <p className="diagnostics-loading"><RefreshCw className="spin" aria-hidden="true" /> Running checks…</p>}
  </section>;
}

// Freezes and slow pages measured since the server last started.
function PerformanceDetails({ performance }) {
  const { recentFreezes, slowestRoutes, busiestRoutes } = performance;
  const [freezeSort, setFreezeSort] = useState({ key: "", direction: "asc" });
  const changeFreezeSort = (key) => setFreezeSort((current) => nextSort(current, key));
  return <section className="diagnostics-performance">
    <h2><Gauge aria-hidden="true" /> Speed details</h2>
    <p>Measured since {istTime(performance.measuredSince)} (numbers reset when the server restarts). A freeze means the server could not answer anyone for that long.</p>
    <h3>Recent server freezes</h3>
    {recentFreezes.length ? <><div className="diagnostics-table"><ActionsTable exportTitle="Diagnostics · Recent server freezes" printTitle="Diagnostics · Recent server freezes" preserveColumnOrder>
      <thead><tr><SortableHeader label="When" sortKey="at" sort={freezeSort} onSort={changeFreezeSort} filterIcon={false} /><SortableHeader label="Frozen for at least" sortKey="blockedMs" sort={freezeSort} onSort={changeFreezeSort} filterIcon={false} /><SortableHeader label="What was running" sortKey="running" sort={freezeSort} onSort={changeFreezeSort} filterIcon={false} /></tr></thead>
      <tbody>{sortRows(recentFreezes, freezeSort, freezeValue, false).map((freeze) => <tr key={freeze.at + freeze.blockedMs}>
        <td>{istTime(freeze.at)}</td><td>{freeze.blockedMs} ms</td><td>{freezeRunning(freeze) || "Nothing recorded"}</td>
      </tr>)}</tbody>
    </ActionsTable></div></> : <p>No freezes recorded.</p>}
    <h3>Slowest pages and actions</h3>
    <RouteTable rows={slowestRoutes} title="Diagnostics · Slowest pages and actions" />
    <h3>Pages using the most server time</h3>
    <RouteTable rows={busiestRoutes} title="Diagnostics · Pages using the most server time" />
  </section>;
}

function RouteTable({ rows, title }) {
  const [routeSort, setRouteSort] = useState({ key: "", direction: "asc" });
  const changeRouteSort = (key) => setRouteSort((current) => nextSort(current, key));
  if (!rows.length) return <p>No requests recorded yet.</p>;
  return <><div className="diagnostics-table"><ActionsTable exportTitle={title} printTitle={title} preserveColumnOrder recordDateFilter={false}>
    <thead><tr><SortableHeader label="Request" sortKey="route" sort={routeSort} onSort={changeRouteSort} filterIcon={false} /><SortableHeader label="Count" sortKey="count" sort={routeSort} onSort={changeRouteSort} filterIcon={false} /><SortableHeader label="Average" sortKey="averageMs" sort={routeSort} onSort={changeRouteSort} filterIcon={false} /><SortableHeader label="95% within" sortKey="p95Ms" sort={routeSort} onSort={changeRouteSort} filterIcon={false} />
      <SortableHeader label="Slowest" sortKey="maxMs" sort={routeSort} onSort={changeRouteSort} filterIcon={false} /><SortableHeader label="Over 1 s" sortKey="slow" sort={routeSort} onSort={changeRouteSort} filterIcon={false} /><SortableHeader label="Total time" sortKey="totalSeconds" sort={routeSort} onSort={changeRouteSort} filterIcon={false} /></tr></thead>
    <tbody>{sortRows(rows, routeSort, routeValue, false).map((row) => <tr key={row.route}>
      <td>{row.route}</td><td>{row.count}</td><td>{row.averageMs} ms</td><td>{row.p95Ms} ms</td><td>{row.maxMs} ms</td><td>{row.slow}</td><td>{row.totalSeconds} s</td>
    </tr>)}</tbody>
  </ActionsTable></div></>;
}

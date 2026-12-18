// Temporary Transfer master (owner, 18 Dec 2026): a machine lent to another site from one date to another.
// The rule is the server's (server/routes/temporary-transfers.mjs); this screen asks, shows and enters the OTP.
import React, {useEffect, useMemo, useState} from 'react';
import {ArrowRightLeft, CalendarRange, CheckCircle2, Clock, Plus, RefreshCw, Search, Send, ShieldCheck, Truck, X} from 'lucide-react';
import {formatDisplayDate, formatDisplayDateTime} from '../shared/date-time-format.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import SmartSelect from './smart-select.jsx';
import SearchableSelect from './searchable-select.jsx';
import DateInput from './date-input.mjs';
import './vehicle-transfer-workflow.css';

const STATUS_LABEL = {awaiting_otp: 'Waiting for PM OTP', active: 'Approved', cancelled: 'Cancelled'};
const indiaToday = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const daysBetween = (from, to) => from && to && from <= to ? Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000) + 1 : 0;
// Where the transfer stands today, for the word shown beside an approved one.
export function temporaryTransferPhase(record, today = indiaToday()) {
  if (record.status !== 'active') return STATUS_LABEL[record.status] || record.status;
  if (today < record.fromDate) return 'Approved · starts ' + formatDisplayDate(record.fromDate);
  if (today > record.toDate) return 'Completed · machine back at ' + record.source;
  return 'Running · at ' + record.destination;
}

function TemporaryTransferForm({Dialog, machines, sites, maxDays, send, onClose, onSaved}) {
  const [machineId, setMachineId] = useState('');
  const [fromDate, setFromDate] = useState(indiaToday());
  const [toDate, setToDate] = useState(indiaToday());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const selected = machines.find((machine) => machine.id === machineId);
  const destinations = sites.filter((site) => canonicalSiteName(site) !== canonicalSiteName(selected?.site));
  const options = useMemo(() => machines.map((machine) => ({value: machine.id, label: machine.door, description: [machine.site, machine.group].filter(Boolean).join(' · '), keywords: [machine.door, machine.site, machine.group]})), [machines]);
  const days = daysBetween(fromDate, toDate);
  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    setSaving(true); setError('');
    try {
      onSaved(await send('', {assetId: Number(machineId), destination: data.get('destination'), fromDate, toDate, reason: data.get('reason')}));
      onClose();
    } catch (failure) { setError(failure.message); } finally { setSaving(false); }
  };
  return <Dialog title="New temporary transfer" close={onClose} className="vehicle-transfer-form-modal">
    <form className="vehicle-transfer-form" onSubmit={submit}>
      <div className="vehicle-transfer-form-intro"><CalendarRange /><span><b>Lend a machine to another site for a few days</b><small>Between the two dates the machine leaves its own site's roster and joins the other site's. After the To date it is back at its own site by itself. The Project Manager of its own site approves by OTP.</small></span></div>
      <div className="formgrid">
        <SearchableSelect label="Vehicle / equipment" name="assetId" options={options} value={machineId} onChange={setMachineId} required placeholder="Search door number or site" emptyText="No matching vehicle or equipment found." />
        <label>Its own site (from)<input value={selected?.site || ''} readOnly placeholder="Select a machine" /></label>
        <label>Sent to site *
          <SmartSelect name="destination" required defaultValue="" disabled={!selected}>
            <option value="" disabled>Select site</option>
            {destinations.map((site) => <option key={site}>{site}</option>)}
          </SmartSelect>
        </label>
        <label>From date *<DateInput name="fromDate" required value={fromDate} onChange={(event) => setFromDate(event.target.value)} /></label>
        <label>To date *<DateInput name="toDate" required value={toDate} min={fromDate} onChange={(event) => setToDate(event.target.value)} /></label>
        <label>Days<input readOnly value={days ? `${days} day${days === 1 ? '' : 's'}${days > maxDays ? ` · more than ${maxDays}` : ''}` : '—'} /></label>
        <label className="full">Reason<textarea name="reason" rows="2" maxLength="300" placeholder="Why the machine is sent" /></label>
      </div>
      {error && <div className="temporary-transfer-error" role="alert"><X /> {error}</div>}
      <footer><button type="button" onClick={onClose}>Cancel</button><button className="primary" disabled={saving || !selected || !days || days > maxDays}><Send /> {saving ? 'Sending…' : 'Send OTP to PM'}</button></footer>
    </form>
  </Dialog>;
}

function TemporaryTransferRow({record, canSubmit, send, onChanged}) {
  const [otp, setOtp] = useState('');
  const [toDate, setToDate] = useState(record.toDate);
  const [editing, setEditing] = useState(false);
  const [working, setWorking] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { setToDate(record.toDate); }, [record.toDate]);
  const run = async (name, path, body, message) => {
    if (working) return;
    setWorking(name); setError('');
    try { const result = await send(`/${record.id}/${path}`, body); setOtp(''); setEditing(false); onChanged(typeof message === 'function' ? message(result) : message); }
    catch (failure) { setError(failure.message); } finally { setWorking(''); }
  };
  const waiting = record.status === 'awaiting_otp' || Boolean(record.otp);
  const cancel = () => {
    const reason = record.status === 'active' ? window.prompt('Why is this temporary transfer cancelled?') : 'Not approved';
    if (reason === null) return;
    void run('cancel', 'cancel', {reason}, `Temporary transfer ${record.transferNo} cancelled.`);
  };
  return <article className={`vehicle-transfer-row temporary-transfer-row ${record.status}`}>
    <div className="vehicle-transfer-summary">
      <div className="vehicle-transfer-id"><Truck /><span><b>{record.door || `Machine ${record.assetId}`}</b><small>{record.transferNo}</small></span></div>
      <div className="vehicle-transfer-route"><span><small>OWN SITE</small><b>{record.source}</b></span><ArrowRightLeft /><span><small>SENT TO</small><b>{record.destination}</b></span></div>
      <div><span className={`temporary-transfer-status ${record.status}`}>{record.status === 'active' ? <CheckCircle2 /> : record.status === 'cancelled' ? <X /> : <Clock />}{temporaryTransferPhase(record)}</span><small className="temporary-transfer-dates">{formatDisplayDate(record.fromDate)} to {formatDisplayDate(record.toDate)} · {record.days} day{record.days === 1 ? '' : 's'}</small></div>
    </div>
    <div className="vehicle-transfer-meta">
      <span>Requested: <b>{record.requestedBy}</b>{record.requestedAt ? ` · ${formatDisplayDateTime(record.requestedAt)}` : ''}</span>
      {record.approvedBy && <span className="master-updated"><CheckCircle2 /> PM OTP: {record.approvedBy}{record.approvedAt ? ` · ${formatDisplayDateTime(record.approvedAt)}` : ''}</span>}
      {record.reason && <span>Reason: <b>{record.reason}</b></span>}
      {record.status === 'cancelled' && <span>Cancelled: <b>{record.cancelledBy}</b>{record.cancelReason ? ` · ${record.cancelReason}` : ''}</span>}
    </div>
    {canSubmit && record.status !== 'cancelled' && <div className="vehicle-transfer-actions temporary-transfer-actions">
      {waiting && <>
        <span className="temporary-transfer-otp-note"><ShieldCheck /> {record.otp?.purpose === 'extend' ? `OTP sent to extend up to ${formatDisplayDate(record.otp.newToDate)}` : `OTP sent to the ${record.source} PM`}{record.otp?.sentTo?.length ? ` (${record.otp.sentTo.join(', ')})` : ''}</span>
        <input aria-label="OTP" inputMode="numeric" maxLength="6" placeholder="6-digit OTP" value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, ''))} />
        <button type="button" className="primary" disabled={otp.length !== 6 || Boolean(working)} onClick={() => run('verify', 'verify', {otp}, `Temporary transfer ${record.transferNo} approved.`)}><CheckCircle2 /> {working === 'verify' ? 'Checking…' : 'Confirm OTP'}</button>
        {record.status === 'awaiting_otp' && <button type="button" disabled={Boolean(working)} onClick={() => run('otp', 'otp', {}, 'A new OTP was sent to the PM.')}><Send /> Send OTP again</button>}
      </>}
      {record.status === 'active' && !editing && <button type="button" disabled={Boolean(working)} onClick={() => setEditing(true)}><CalendarRange /> Change To date</button>}
      {record.status === 'active' && editing && <>
        <label className="temporary-transfer-to">To date<DateInput value={toDate} min={record.fromDate} onChange={(event) => setToDate(event.target.value)} /></label>
        <button type="button" className="primary" disabled={Boolean(working) || !toDate || toDate === record.toDate} onClick={() => run('to-date', 'to-date', {toDate}, (result) => result.needsOtp ? 'A later To date needs the PM\'s OTP. It was sent; enter it on this row.' : `To date changed to ${formatDisplayDate(toDate)}.`)}>{working === 'to-date' ? 'Saving…' : toDate > record.toDate ? 'Send OTP to extend' : 'Save To date'}</button>
        <button type="button" onClick={() => { setEditing(false); setToDate(record.toDate); }}>Keep {formatDisplayDate(record.toDate)}</button>
      </>}
      <button type="button" className="danger" disabled={Boolean(working)} onClick={cancel}><X /> {record.status === 'active' ? 'Cancel transfer' : 'Withdraw request'}</button>
    </div>}
    {error && <div className="temporary-transfer-error" role="alert"><X /> {error}</div>}
  </article>;
}

export default function TemporaryTransfers({session, Dialog}) {
  const [state, setState] = useState({records: [], machines: [], sites: [], canSubmit: false, maxDays: 30, loading: true, error: ''});
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [notice, setNotice] = useState('');
  const token = session?.token || localStorage.getItem('nerveCenterToken') || '';
  const load = async () => {
    setState((current) => ({...current, loading: true, error: ''}));
    try {
      const response = await fetch(`/api/temporary-transfers?t=${Date.now()}`, {cache: 'no-store', headers: {Authorization: `Bearer ${token}`}});
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'Could not load temporary transfers.');
      setState({records: body.records || [], machines: body.machines || [], sites: body.sites || [], canSubmit: Boolean(body.canSubmit), maxDays: body.maxDays || 30, loading: false, error: ''});
    } catch (error) { setState((current) => ({...current, loading: false, error: error.message})); }
  };
  useEffect(() => { void load(); }, []);
  const send = async (path, payload) => {
    const response = await fetch('/api/temporary-transfers' + path, {method: 'POST', headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'}, body: JSON.stringify(payload || {})});
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Could not save the temporary transfer.');
    return body;
  };
  const records = useMemo(() => state.records.filter((record) => JSON.stringify(record).toLowerCase().includes(query.trim().toLowerCase())), [state.records, query]);
  const today = indiaToday();
  const counts = state.records.reduce((sum, record) => {
    if (record.status === 'awaiting_otp') sum.waiting += 1;
    else if (record.status === 'active' && today >= record.fromDate && today <= record.toDate) sum.running += 1;
    else if (record.status === 'active' && today < record.fromDate) sum.coming += 1;
    return sum;
  }, {waiting: 0, running: 0, coming: 0});
  const changed = (message) => { setNotice(message || ''); void load(); };
  return <>
    <header className="vehicle-transfer-heading"><div><span>MACHINE LENT FOR A FEW DAYS</span><h1>Temporary transfers</h1><p>Send a machine to another site from one date to another. It leaves its own site's roster for those days, joins the other site's, and returns by itself.</p></div><div><button type="button" className="secondary" onClick={load} disabled={state.loading}><RefreshCw /> Refresh</button>{state.canSubmit && <button type="button" className="primary" onClick={() => setShowForm(true)}><Plus /> New temporary transfer</button>}</div></header>
    <div className="vehicle-transfer-kpis temporary-transfer-kpis">
      <article className="source"><Clock /><span>Waiting for PM OTP</span><b>{counts.waiting}</b></article>
      <article className="mis"><ArrowRightLeft /><span>Running today</span><b>{counts.running}</b></article>
      <article className="destination"><CalendarRange /><span>Approved, yet to start</span><b>{counts.coming}</b></article>
    </div>
    {notice && <div className="vehicle-transfer-notice" role="status"><CheckCircle2 /><span>{notice}</span><button type="button" aria-label="Dismiss" onClick={() => setNotice('')}><X /></button></div>}
    <div className="vehicle-transfer-guide"><ShieldCheck /><p><b>How the dates work:</b> on the From and To dates both sites can enter the machine's card. On the dates between them only the site it is sent to can, and its own site's batch does not ask for it. The Vehicle Master site does not change.</p></div>
    <div className="vehicle-transfer-toolbar"><label><Search /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search machine, site or transfer number" /></label><span>{records.length} visible</span></div>
    {state.error ? <div className="vehicle-transfer-empty"><X /><b>{state.error}</b><button type="button" onClick={load}>Try again</button></div>
      : state.loading && !state.records.length ? <div className="vehicle-transfer-empty"><RefreshCw className="spin" /><b>Loading temporary transfers…</b></div>
      : <div className="vehicle-transfer-list">{records.length ? records.map((record) => <TemporaryTransferRow key={record.id} record={record} canSubmit={state.canSubmit} send={send} onChanged={changed} />) : <div className="vehicle-transfer-empty"><Search /><b>{state.records.length ? 'No temporary transfer matches this search.' : 'No temporary transfer has been raised yet.'}</b></div>}</div>}
    {showForm && Dialog && <TemporaryTransferForm Dialog={Dialog} machines={state.machines} sites={state.sites} maxDays={state.maxDays} send={send} onClose={() => setShowForm(false)} onSaved={() => changed('Request saved. The OTP was sent to the Project Manager of the machine\'s own site; enter it on the row to approve.')} />}
  </>;
}

import { BANDS, BAND_LABELS, DELAY_LIMIT, entryRemark, siteLabels, tripEntries } from './trip-timing-report.mjs';
import { SLACK_BEFORE, shiftPosition, shiftWindowOf } from './shift-clock.mjs';
import { normalizeCardShift } from './trip-card-rules.mjs';
import { canonicalSiteName } from './site-location.mjs';

const TRIP = 'load-unload';
const GAP = 'unload-load';
const MAX_TRIP_MINUTES = 120;
const SHIFTS = new Map([['I', 'Shift A'], ['II', 'Shift B'], ['III', 'Shift C'], ['Day', 'Day'], ['Night', 'Night']]);
const names = new Intl.Collator('en', { numeric: true });
const text = value => String(value ?? '').trim();
const compare = (a, b) => names.compare(text(a), text(b));
const shiftName = card => SHIFTS.get(normalizeCardShift(card.cardShift) ||
  normalizeCardShift(card.bookShiftCode) || normalizeCardShift(card.shiftName)) || 'Unassigned';
const valueOf = (timing, status) => status === 'Timed' ? timing.minutes : null;
const bandOf = (timing, status) => status === 'Timed' ? BAND_LABELS[timing.band] : '';

const SUMMARY_COLUMNS = [
  'Saved VLB cards', 'Trip rows', 'Trips timed', 'Within 15 min', '>15–20 min', '>20–30 min', '>30 min',
  'Trips >15 min', '% of timed trips >15 min', 'Trip rows not judged', 'Duplicate rows',
  'Gaps timed', 'Gaps >15 min', 'Gap rows not judged', 'Longest trip (min)', 'Longest gap (min)',
];

const DETAIL_COLUMNS = [
  'Shift', 'Site', 'Card ID', 'Book no.', 'Vehicle', 'Driver', 'Employee ID', 'Loading equipment',
  'Loader ID', 'Printed row', 'Source scan ID', 'Trip row index', 'Trips on row', 'Saved loading',
  'Saved unloading', 'Read loading', 'Read unloading', 'Previous unload', 'Trip status', 'Trip minutes',
  'Trip band', 'Trip reason', 'Gap status', 'Gap minutes', 'Gap band', 'Gap reason', 'Evidence', 'Form A no.',
];

function clockOfHalfDay(value) {
  const match = text(value).match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59 || Number(match[3] || 0) > 59) {
    return null;
  }
  return (Number(match[1]) % 12) * 3600 + Number(match[2]) * 60 + Number(match[3] || 0);
}

function scanKey(card) {
  const hashes = card.scanHashes ?? card.scan_hashes;
  if (Array.isArray(hashes) && hashes.length && hashes.every(hash => /^[a-f0-9]{64}$/i.test(text(hash)))) {
    return JSON.stringify(['hashes', [...new Set(hashes.map(hash => text(hash).toLowerCase()))].sort()]);
  }
  // A joined entry can have another page set even with the same primary scan.
  if (!card.scanCardId || card.joinedSheets?.length) return '';
  return JSON.stringify(['scan', text(card.scanCardId)]);
}

function sameScanCards(cards) {
  const groups = new Map();
  for (const card of cards) {
    const key = scanKey(card);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(card);
  }
  const duplicates = new Map();
  const review = new Map();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const signatures = new Set(group.map(card => JSON.stringify([
      card.bookDate, card.location, shiftName(card), card.masterShiftStart, card.shiftHours,
      card.assetId, card.door, card.caliberId, card.employeeId, card.employeeName, card.aFormNo, card.workOrderContract,
      card.timeMode, (card.trips || []).map(row => [
        row.loadingTime, row.unloadingTime, row.writtenLoadingTime, row.writtenUnloadingTime,
        row.equipmentId, row.equipmentName, row.tripCount, row.timeEstimates,
      ]),
    ])));
    group.sort((a, b) => compare(a.id, b.id));
    const ids = group.map(card => text(card.id));
    if (signatures.size === 1) {
      for (const id of ids.slice(1)) duplicates.set(id, 'Identical saved rows from the same original scan. Retained card ' + ids[0]);
      continue;
    }
    for (const id of ids) {
      review.set(id, 'Same source scan is linked to conflicting saved cards. Compare with card ' +
        ids.filter(other => other !== id).join(', '));
    }
  }
  return { duplicates, review };
}

function markRepeatedCards(cards, decisions) {
  const groups = new Map();
  for (const card of cards) {
    const id = text(card.id);
    if (decisions.duplicates.has(id) || decisions.review.has(id) || !text(card.aFormNo) ||
      !text(card.assetId) || !text(card.caliberId)) continue;
    const ordered = (card.trips || []).map(row => {
      const load = clockOfHalfDay(row.loadingTime);
      const unload = clockOfHalfDay(row.unloadingTime);
      return load === null || unload === null ? '' : load + '/' + unload;
    });
    if (ordered.filter(Boolean).length < 4) continue;
    const key = JSON.stringify([card.bookDate, card.assetId, canonicalSiteName(card.location), card.aFormNo,
      text(card.caliberId).replace(/^(?:CMLL|CMPL)[\s-]*/i, '')]);
    const meters = [card.openingHmr, card.closingHmr, card.openingKmr, card.closingKmr].map(text);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ id, ordered, meters, sequence: JSON.stringify(ordered) });
  }
  for (const group of groups.values()) {
    const matches = new Map();
    for (const [index, left] of group.entries()) {
      for (const right of group.slice(index + 1)) {
        if (left.ordered.length !== right.ordered.length) continue;
        const sameMeters = left.meters.every((value, index) => value && value === right.meters[index]);
        const sameRows = left.ordered.filter((value, index) => value && value === right.ordered[index]).length;
        if (left.sequence !== right.sequence && !(sameMeters && sameRows >= Math.max(4, left.ordered.length * 0.8))) continue;
        if (!matches.has(left.id)) matches.set(left.id, []);
        if (!matches.has(right.id)) matches.set(right.id, []);
        matches.get(left.id).push(right.id);
        matches.get(right.id).push(left.id);
      }
    }
    for (const [id, others] of matches) {
      decisions.review.set(id, 'Repeated same-day trip clocks, vehicle, Employee ID and Form A. Compare with card ' + others.join(', '));
    }
  }
}

export function workbookCardDecisions(records) {
  const cards = records.filter(card => card.kind === 'vehicle');
  const decisions = sameScanCards(cards);
  markRepeatedCards(cards, decisions);
  return decisions;
}

function absoluteClock(card, window, clock) {
  if (!window) return null;
  const offset = shiftPosition(clock, window);
  const day = Date.parse(text(card.bookDate).slice(0, 10) + 'T00:00:00Z');
  return offset === null || !Number.isFinite(day) ? null : day / 60000 + window.start - SLACK_BEFORE + offset;
}

function tripBlock(entry, window, decision) {
  if (decision.duplicate || decision.review) return decision.duplicate || decision.review;
  const timing = entry[TRIP];
  if (!timing.band) return entryRemark({ ...entry, overlaps: [] }) || 'Both trip times need verification';
  if (!window || !entry.span) return 'Trip times cannot be placed on the saved shift clock';
  if (timing.minutes <= 0) return 'Loading and unloading share the same recorded time';
  if (timing.minutes > MAX_TRIP_MINUTES) return 'Trip over 120 minutes needs paper verification';
  return '';
}

function groupLoads(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (row.tripReason || !row.entry.vehicleKey) continue;
    const key = row.entry.vehicleKey;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  for (const group of groups.values()) group.sort((a, b) => a.entry.span[0] - b.entry.span[0]);
  return groups;
}

function interveningLoad(loads, start, stop, cardId) {
  let left = 0;
  let right = loads.length;
  while (left < right) {
    const mid = (left + right) >>> 1;
    if (loads[mid].entry.span[0] < start) left = mid + 1;
    else right = mid;
  }
  for (let index = left; index < loads.length && loads[index].entry.span[0] < stop; index++) {
    if (loads[index].entry.recordId !== cardId) return loads[index].entry;
  }
  return null;
}

function gapBlock(row, previous, loads) {
  const { entry, decision, card, window } = row;
  if (decision.duplicate || decision.review) return decision.duplicate || decision.review;
  if (decision.overlap || previous?.decision.overlap) return 'A trip at this gap has an unresolved cross-card overlap';
  const timing = entry[GAP];
  if (!timing.band) return entryRemark(entry) || 'The preceding unloading and this loading need verification';
  if (!previous || Number(previous.entry.trips) > 1 || Number(entry.trips) > 1) {
    return 'A row at this gap combines trips, so the first loading or last unloading needs verification';
  }
  const start = absoluteClock(card, window, entry.previousUnloadingTime);
  const finish = absoluteClock(card, window, entry.loadingTime);
  if (start === null || finish === null || finish < start) return 'Gap times disagree with the saved shift clock';
  const other = interveningLoad(loads.get(entry.vehicleKey) || [], start, finish, entry.recordId);
  return other ? 'Same vehicle loaded at ' + other.loadingTime + ' on card ' + other.recordId + ' row ' + other.sr +
    ' before this loading. Check both cards.' : '';
}

function totals() {
  return { cards: 0, rows: 0, timed: 0, bands: { ok: 0, b1: 0, b2: 0, b3: 0 },
    tripReview: 0, copies: 0, gaps: 0, delayedGaps: 0, gapReview: 0, tripMax: null, gapMax: null };
}

function addRow(out, row) {
  const trip = row.entry[TRIP], gap = row.entry[GAP];
  out.rows++;
  if (row.tripStatus === 'Duplicate') out.copies++;
  if (row.tripStatus === 'Not judged') out.tripReview++;
  if (row.gapStatus === 'Not judged') out.gapReview++;
  if (row.tripStatus === 'Timed') {
    out.timed++;
    out.bands[trip.band]++;
    out.tripMax = Math.max(out.tripMax ?? 0, trip.minutes);
  }
  if (row.gapStatus === 'Timed') {
    out.gaps++;
    if (gap.minutes > DELAY_LIMIT) out.delayedGaps++;
    out.gapMax = Math.max(out.gapMax ?? 0, gap.minutes);
  }
}

function summaryValues(out) {
  const over = BANDS.reduce((sum, band) => sum + out.bands[band.key], 0);
  return [out.cards, out.rows, out.timed, out.bands.ok, ...BANDS.map(band => out.bands[band.key]), over,
    out.timed ? Math.round(over / out.timed * 1000) / 10 : null,
    out.tripReview, out.copies, out.gaps, out.delayedGaps, out.gapReview, out.tripMax, out.gapMax];
}

function* detailRows(rows) {
  for (const row of rows) {
    const { entry, card, saved, shift, tripStatus, gapStatus, tripReason, gapReason } = row;
    const trip = entry[TRIP], gap = entry[GAP];
    yield [shift, entry.site, entry.recordId, entry.book, entry.door, entry.driver, entry.caliberId, entry.machine,
      saved.equipmentId, saved.sourceRow ?? saved.rowNumber, saved.sourceScanId || card.scanCardId,
      row.index + 1, Number.isFinite(Number(saved.tripCount)) && text(saved.tripCount) ? Number(saved.tripCount) : null,
      saved.loadingTime, saved.unloadingTime,
      entry.loadingTime, entry.unloadingTime, entry.previousUnloadingTime,
      tripStatus, valueOf(trip, tripStatus), bandOf(trip, tripStatus), tripReason,
      gapStatus, valueOf(gap, gapStatus), bandOf(gap, gapStatus), gapReason, entry.clockNote, card.aFormNo];
  }
}

export function timingWorkbookDay({ date, records = [], context = [], options = {}, filters = {} }) {
  const dayCards = records.filter(card => card.kind === 'vehicle' && text(card.bookDate).slice(0, 10) === date);
  const cardsById = new Map([...context, ...dayCards].filter(card => card.kind === 'vehicle')
    .map(card => [text(card.id), card]));
  const cards = [...cardsById.values()];
  const selection = new Set(dayCards.map(card => text(card.id)));
  const decisions = workbookCardDecisions(cards);
  const windows = new Map(cards.map(card => [text(card.id), shiftWindowOf(card)]));
  const recordsByRow = new Map();
  const rows = tripEntries(cards, { assets: options.assets || [] }).map(entry => {
    const { recordId } = entry;
    const card = cardsById.get(recordId);
    const index = Number(entry.id.slice(recordId.length + 1));
    const window = windows.get(recordId);
    const decision = { duplicate: decisions.duplicates.get(recordId), review: decisions.review.get(recordId) };
    const tripReason = tripBlock(entry, window, decision);
    const row = { entry, card, index, window, decision, tripReason, shift: shiftName(card), saved: card.trips[index] };
    recordsByRow.set(entry.id, row);
    return row;
  });
  // Model overlaps can include a long or repeated card that this export has held.
  // Neither of those can establish an overlap for a different trip.
  const overlaps = new Map();
  for (const row of rows) {
    if (row.tripReason) continue;
    const other = row.entry.overlaps?.find(candidate => recordsByRow.get(candidate.id)?.tripReason === '');
    if (other) overlaps.set(row, other);
  }
  for (const [row, other] of overlaps) {
    row.decision.overlap = other;
    row.tripReason = 'Cross-card overlap with card ' + other.recordId + ' row ' + other.sr + ' (' + other.minutes + ' min)';
  }
  const loads = groupLoads(rows);
  const loading = text(filters.loading);
  const selected = rows.filter(row => selection.has(row.entry.recordId) && (!loading || row.entry.machine === loading));
  const labels = siteLabels(cards);
  const dayTotal = totals(), shifts = new Map([...SHIFTS.values()].slice(0, 3).map(shift => [shift, totals()]));
  const siteShifts = new Map();
  const getSummary = (shift, site) => {
    if (!shifts.has(shift)) shifts.set(shift, totals());
    const key = JSON.stringify([shift, site]);
    if (!siteShifts.has(key)) siteShifts.set(key, { shift, site, totals: totals() });
    return [dayTotal, shifts.get(shift), siteShifts.get(key).totals];
  };
  const selectedIds = new Set(selected.map(row => row.entry.recordId));
  const selectedCards = loading ? dayCards.filter(card => selectedIds.has(text(card.id))) : dayCards;
  for (const card of selectedCards) {
    for (const summary of getSummary(shiftName(card), labels(card.location))) summary.cards++;
  }
  for (const row of selected) {
    const { entry, decision, tripReason, index } = row;
    const previous = recordsByRow.get(entry.recordId + '-' + (index - 1));
    const gapReason = decision.duplicate || (entry[GAP].counted ? gapBlock(row, previous, loads) : '');
    row.tripStatus = decision.duplicate ? 'Duplicate' : tripReason ? 'Not judged' : 'Timed';
    row.gapStatus = decision.duplicate ? 'Duplicate' : !entry[GAP].counted ? 'Not applicable' : gapReason ? 'Not judged' : 'Timed';
    row.gapReason = gapReason;
    for (const summary of getSummary(row.shift, entry.site)) addRow(summary, row);
  }
  const order = [...SHIFTS.values(), 'Unassigned'];
  selected.sort((a, b) => order.indexOf(a.shift) - order.indexOf(b.shift) ||
    compare(a.entry.site, b.entry.site) || compare(a.entry.book, b.entry.book) ||
    compare(a.entry.recordId, b.entry.recordId) || a.index - b.index);
  const siteRows = [...siteShifts.values()].sort((a, b) => order.indexOf(a.shift) - order.indexOf(b.shift) || compare(a.site, b.site));
  return {
    summary: { columns: SUMMARY_COLUMNS, values: summaryValues(dayTotal) },
    sections: [
      { title: 'Shift totals', columns: ['Shift', ...SUMMARY_COLUMNS],
        rows: [['All shifts', ...summaryValues(dayTotal)], ...[...shifts].map(([shift, total]) => [shift, ...summaryValues(total)])] },
      { title: 'Site and shift totals', columns: ['Shift', 'Site', ...SUMMARY_COLUMNS],
        rows: siteRows.map(row => [row.shift, row.site, ...summaryValues(row.totals)]) },
      { title: 'Trip and gap detail', columns: DETAIL_COLUMNS, rows: detailRows(selected), filter: true },
    ],
  };
}

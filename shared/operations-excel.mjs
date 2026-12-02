import {createDailyReportWorkbook} from './daily-report-xlsx.mjs';
import {timingWorkbookDay} from './timing-workbook.mjs';
import {equipmentWorkbookDay} from './equipment-workbook.mjs';
import {vlbRecordShift} from './vlb-batch-format.mjs';

const dayMs = 86400000;
const builders = {timing: timingWorkbookDay, loading: equipmentWorkbookDay};

export function operationsExcelDates({from, to}) {
  const first = Date.parse(from), last = Date.parse(to);
  if (!Number.isFinite(first) || !Number.isFinite(last) || last < first || last - first > 365 * dayMs) {
    throw new Error('Choose a valid date range of at most 366 days.');
  }
  return Array.from({length: (last - first) / dayMs + 1}, (_, index) => new Date(first + index * dayMs).toISOString().slice(0, 10));
}

function meterIncreased(record, type) {
  const opening = record['opening' + type], closing = record['closing' + type];
  return opening != null && closing != null && String(opening).trim() !== '' && String(closing).trim() !== '' &&
    Number.isFinite(Number(opening)) && Number.isFinite(Number(closing)) && Number(closing) > Number(opening);
}

function dailyCoverage(date, records) {
  const groups = new Map();
  for (const record of records) {
    if (record.kind !== 'vehicle') continue;
    const site = record.location || 'Unassigned';
    const shift = record.shiftName || vlbRecordShift(record) || 'Unassigned';
    const key = JSON.stringify([site, shift]);
    if (!groups.has(key)) groups.set(key, [date, site, shift, 0, 0, 0, 0]);
    const row = groups.get(key), trips = record.trips?.length || 0;
    row[3]++;
    row[4] += trips;
    if (!trips) {
      row[5]++;
      if (meterIncreased(record, 'Hmr') || meterIncreased(record, 'Kmr')) row[6]++;
    }
  }
  const rows = [...groups.values()];
  return rows.length ? rows.sort((a, b) => a[1].localeCompare(b[1]) || a[2].localeCompare(b[2])) : [[date, '', '', 0, 0, 0, 0]];
}

function periodTotal(columns, rows) {
  const series = columns.map((_, index) => rows.map(row => row[index + 1]).filter(Number.isFinite));
  const sums = series.map(values => values.length ? values.reduce((sum, value) => sum + value, 0) : null);
  const share = (numerator, denominator) => {
    const n = sums[columns.indexOf(numerator)], d = sums[columns.indexOf(denominator)];
    return d && n !== null ? Math.round(n / d * 10000) / 100 : null;
  };
  return ['Period total', ...columns.map((label, index) => {
    if (label.startsWith('Longest')) return series[index].length ? Math.max(...series[index]) : null;
    if (label === '% of timed trips >15 min') return share('Trips >15 min', 'Trips timed');
    if (label === 'Shift worked %') return share('ELB worked HMR', 'ELB shift hours');
    if (label === 'Breakdown source') return 'See each date';
    return sums[index] === null ? null : Math.round(sums[index] * 100) / 100;
  })];
}

export function createOperationsExcel({id, title, filters, options, filterLabels = {}}) {
  const buildDay = builders[id];
  if (!buildDay) throw new Error('This report does not have a daily Excel export.');
  const dates = operationsExcelDates(filters);
  const workbook = createDailyReportWorkbook(), summaries = [], coverage = [];
  let columns;
  const scope = filters.site ? (filterLabels.site || filters.site) : 'All accessible sites';
  const note = `${scope} · ${filters.from} to ${filters.to}`;
  async function appendDay({date, records, context}) {
    if (date !== dates[summaries.length]) throw new Error('The export received an unexpected report date.');
    const result = buildDay({date, records, context, options, filters});
    columns = result.summary.columns;
    summaries.push([date, ...result.summary.values]);
    coverage.push(...dailyCoverage(date, records));
    await workbook.append(date, {title: `${title} · ${date}`, notes: [note], sections: result.sections, freeze: true});
  }
  async function finish() {
    if (summaries.length !== dates.length) throw new Error('The daily Excel export is incomplete.');
    const chartIndex = id === 'loading' ? columns.findIndex(label => /^(counted trips|trips loaded)$/i.test(label)) : -1;
    const chart = chartIndex < 0 ? null : {
      categories: dates,
      values: summaries.map(row => Number(row[chartIndex + 1]) || 0),
      firstRow: 5,
      column: chartIndex + 2,
      anchorColumn: columns.length + 3,
      label: columns[chartIndex],
    };
    await workbook.append('Period summary', {
      title, notes: [note],
      sections: [{columns: ['Book date', ...columns], rows: [...summaries, periodTotal(columns, summaries)], filter: true}],
      links: dates.map((date, index) => [`A${index + 5}`, `'${date}'!A1`]),
      drawing: Boolean(chart),
    });
    const labels = {site:'Site', shift:'Shift', asset:'Vehicle / equipment', employee:'Driver / operator', workOrder:'Work order', loading:'Loading equipment'};
    await workbook.append('Source and checks', {
      title: 'Source and checks',
      notes: ['Saved operational logbooks for the selected report filters.'],
      sections: [
        {title: 'Selection and method', columns: ['Item', 'Value'], rows: [
          ['Book dates', `${filters.from} to ${filters.to}`],
          ...Object.entries(labels).map(([key, label]) => [label, filterLabels[key] || filters[key] || (key === 'site' ? scope : 'All')]),
          ['Timing checks', id === 'timing'
            ? 'Measures loading to unloading and unloading to next loading. Review rows are shown apart from timed figures.'
            : 'Measures successive loading starts for the same loader. See the breakdown source and review reason in the detail.'],
          ['Scope of review', 'Automatic checks use saved records. Original-card adjustments require independently verified evidence.'],
          ['Adjacent shifts', 'The previous and next available book dates are checked for overlaps. Their records do not add to the selected period totals.'],
          ['Blank vehicle cards', 'These counts cover saved cards matching the report filters. A blank trip list can indicate missing coverage. Meter increases cannot establish trip count or timing.'],
        ]},
        {title: 'Daily source coverage', columns: ['Book date', 'Site', 'Shift', 'Saved vehicle cards', 'Saved trip rows', 'Cards without trips', 'Blank cards with meter increase'], rows: coverage, filter: true},
      ],
    });
    return workbook.finish(chart);
  }
  return {dates, appendDay, finish};
}

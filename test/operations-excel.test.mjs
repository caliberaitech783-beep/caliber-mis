import assert from 'node:assert/strict';
import test from 'node:test';
import unzipper from 'unzipper';
import {createOperationsExcel} from '../shared/operations-excel.mjs';
import {filterRecords} from '../src/operations-report-model.mjs';

const fixtureDate = '2026-11-01';
const loader = { id: '11', door: 'TPC11', site: 'Jayant OC', kind: 'equipment', group: 'Excavator' };
const record = (id, overrides = {}) => ({
  id, kind: 'vehicle', book: 'VLB-' + id, bookDate: fixtureDate, location: 'Jayant OC',
  door: 'V' + id, assetId: id, employeeId: id, employeeName: '=driver ' + id,
  shiftName: 'Shift A', bookShiftCode: 'S1', masterShiftStart: '05:00', shiftHours: 8,
  trips: [{ equipmentName: 'TPC11', equipmentId: '11', loadingTime: '06:00', unloadingTime: '06:12', tripCount: 1 }],
  ...overrides,
});

async function exportFixture(id, overrides = {}) {
  const fit = record('00301');
  const wrongSite = record('other-site', {location:'Sasti OC'});
  const later = record('other-date', {bookDate:'2026-11-03'});
  const all = [fit, wrongSite, later, ...(overrides.extra || [])];
  const filters = {from:fixtureDate, to:'2026-11-02', site:'Jayant OB', ...overrides.filters};
  const workbook = createOperationsExcel({
    id, title:'November operational records', filters, options:{assets:[loader]},
  });
  assert.deepEqual(workbook.dates, [fixtureDate, '2026-11-02']);
  for (const date of workbook.dates) {
    const records = filterRecords(all, {...filters, from:date, to:date});
    await workbook.appendDay({date, records, context:all});
  }
  const blob = await workbook.finish();
  assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const zip = await unzipper.Open.buffer(Buffer.from(await blob.arrayBuffer()));
  return new Map(await Promise.all(zip.files.map(async file => [file.path, (await file.buffer()).toString('utf8')])));
}

test('Sr 2 Excel lists each selected book date, scoped records and typed timing figures', async () => {
  const files = await exportFixture('timing');
  const workbook = files.get('xl/workbook.xml');
  for (const name of ['2026-11-01','2026-11-02','Period summary','Source and checks']) {
    assert.ok(workbook.includes('name="' + name + '"'));
  }
  const day = files.get('xl/worksheets/sheet1.xml');
  assert.match(day,/Trip and gap detail/);
  assert.match(day,/<v>12<\/v>/);
  assert.match(day,/t="inlineStr"><is><t xml:space="preserve">=driver 00301/);
  assert.doesNotMatch(day,/<f>|VLB-other-site|VLB-other-date/);
  assert.match(day,/<autoFilter[^>]+\/><hyperlinks>/);
  assert.match(files.get('xl/worksheets/sheet2.xml'),/No matching records/);
  assert.match(files.get('xl/worksheets/sheet3.xml'),/Period total/);
  assert.match(files.get('xl/worksheets/sheet4.xml'),/Blank cards with meter increase/);
});

test('Sr 4 Excel retains other vehicles as timing context without exporting their rows, and includes a chart', async () => {
  const other = record('00302', {trips:[{equipmentName:'TPC11',equipmentId:'11',loadingTime:'05:41',unloadingTime:'05:59',tripCount:1}]});
  const files = await exportFixture('loading', { filters:{asset:'00301'}, extra:[other] });
  const day = files.get('xl/worksheets/sheet1.xml');
  assert.match(day,/VLB-00301/);
  assert.match(day,/VLB-00302/); // The previous loading reference, separate from the selected record.
  assert.doesNotMatch(day,/=driver 00302|VLB-other-site|VLB-other-date/);
  assert.match(day,/<v>19<\/v>/);
  assert.match(files.get('xl/charts/chart1.xml'),/Trips loaded/);
  assert.match(files.get('xl/worksheets/sheet3.xml'),/<drawing r:id="rId1"\/>/);
});

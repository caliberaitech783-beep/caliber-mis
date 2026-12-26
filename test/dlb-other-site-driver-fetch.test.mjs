// Owner, 14 Dec 2026: "add driver of another site field in DLB also same like in LMV and VLB". The Fetch box of the
// manual VLB / LMV form (test/manual-vlb-driver-fetch.test.mjs), on the Drill Log Book.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../src/drill-log-book.jsx',import.meta.url),'utf8');
const field=source.match(/<div className="dlb-field dlb-other-site-driver">[\s\S]*?<\/div>/)?.[0]||'';

test('the Drill Log Book has the Fetch box for a driver of another site',()=>{
 assert.ok(field,'the field is on the DLB form');
 assert.match(field,/<span>Driver of another site<\/span>/);
 assert.match(field,/<EmployeeIdLookup/);
 assert.match(field,/role="driver"/);
 assert.match(field,/location=\{form\.location\}/,'the card site decides');
 assert.match(field,/bookDate=\{form\.bookDate\}/,'the one-date OTP is for the card date');
 assert.doesNotMatch(field,/scanMode/,'a manual card is not judged as a scan');
 // A saved card's operator can be changed since 26 Dec 2026 (test/dlb-full-edit.test.mjs), so the Fetch box is open on an edit, as the drop-down is.
 assert.match(field,/disabled=\{saving\|\|!form\.location/,'open on a saved card too, as the drop-down is');
});

test('the fetched person is put on the card only when the site list of that date carries him',()=>{
 assert.match(field,/api\('\/api\/log-books\/options'\)/,'the list is read again only after a fetch');
 assert.match(field,/logBookEmployees\(refreshed\?\.employees,form\.location,form\.bookDate\)/);
 assert.match(field,/update\('employeeId',String\(resolved\.id\)\)/);
 assert.match(field,/resolved\.dayWork/,'"working here on this date only" is said to the user');
 assert.match(field,/resolved\.moved/,'and so is a permanent transfer');
});

test('the drop-down of the site people and the page load stay as they were',()=>{
 assert.match(source,/<Field label="Employee ID \/ Caliber ID"><SmartSelect searchable showOverflowValue name="employeeId"/);
 assert.equal(source.match(/api\('\/api\/log-books\/options'\)/g).length,2,'one read when the page opens, one after a fetch; none added to the load');
 assert.match(source,/Promise\.all\(\[api\('\/api\/log-books\/options'\),api\('\/api\/drill-log-books'\),api\('\/api\/vlb-batches\/'/);
});

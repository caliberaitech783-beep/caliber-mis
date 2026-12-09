// Change request of 9 Dec 2026 (CALIBER PULSE 2, System Development, Point 2): "In the VLB Scan section, after entering
// the Driver ID, a Fetch option is available. However, the Fetch option is not available in the Manual Entry section ...
// Provide the Fetch option in Manual Entry, similar to the VLB Scan section, so that a driver from another site can be
// fetched and the OTP for that day can be requested."
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../src/log-book-form.jsx',import.meta.url),'utf8');
const field=source.match(/\{vehicle&&<Field label="Driver of another site"[\s\S]*?<\/Field>\}/)?.[0]||'';

test('manual VLB and LMV entry has the Fetch box for a driver of another site',()=>{
 assert.ok(field,'the field is on the VLB / LMV manual form');
 assert.match(field,/<EmployeeIdLookup/);
 assert.match(field,/role="driver"/);
 assert.match(field,/location=\{form\.location\}/,'the card site decides');
 assert.match(field,/bookDate=\{form\.bookDate\}/,'the one-date OTP is for the card date');
 assert.doesNotMatch(field,/scanMode/,'a manual card is not judged as a scan');
 assert.match(field,/skipEnter/,'Enter still walks the same fields');
});

test('the fetched driver is put on the card only when the site list of that date carries him',()=>{
 assert.match(field,/api\('\/api\/log-books\/options'\)/,'the driver list is read again after the OTP');
 assert.match(field,/logBookEmployees\(refreshed\?\.employees,form\.location,form\.bookDate\)/);
 assert.match(field,/update\('employeeId',String\(resolved\.id\)\)/);
 assert.match(field,/resolved\.dayWork/,'"working here on this date only" is said to the user');
 assert.match(field,/resolved\.moved/,'and so is a permanent transfer');
});

test('the drop-down of the site drivers stays as it was',()=>{
 const first=source.match(/<Field label="Employee ID \/ Caliber ID"[\s\S]*?<\/Field>/)?.[0]||'';
 assert.match(first,/vehicle\?<SmartSelect/);
});

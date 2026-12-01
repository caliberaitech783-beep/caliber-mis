import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../src/log-book-form.jsx',import.meta.url),'utf8');

test('manual ELB can fetch an operator and request the dated OTP site move',()=>{
 const field=source.match(/<Field label="Employee ID \/ Caliber ID"[\s\S]*?<\/Field>/)?.[0]||'';
 assert.match(field,/vehicle\?<SmartSelect/,'VLB keeps its existing filtered selector');
 assert.match(field,/<EmployeeIdLookup/,'ELB exposes the approved employee lookup flow');
 assert.match(field,/bookDate=\{form\.bookDate\}/,'the move uses the ELB card date');
 assert.match(field,/role="operator"/);
 assert.match(field,/resolved\.moved/,'the completed move is reported to the user');
});

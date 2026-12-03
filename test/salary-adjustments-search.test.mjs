import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../src/salary-adjustments.jsx',import.meta.url),'utf8');

test('other income entry has smart department and employee search',()=>{
 assert.match(source,/import SmartSelect from '\.\/smart-select\.jsx'/);
 assert.match(source,/<SmartSelect searchable aria-label="Search department" value=\{department\}/);
 assert.match(source,/<SmartSelect searchable aria-label="Search employee name or ID" required value=\{form\.number\}/);
 assert.match(source,/setDepartment\(event\.target\.value\);select\(''\);/,'changing department clears an employee outside the new filter');
 assert.match(source,/const options=\(people\|\|\[\]\)\.filter\(person=>!department\|\|person\.department===department\)/,'the employee search remains department-wise');
 assert.match(source,/\{person\.name\} · \{person\.employeeId\}/,'employee search includes name and employee ID');
});

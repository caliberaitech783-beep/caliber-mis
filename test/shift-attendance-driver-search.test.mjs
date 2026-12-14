import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source=fs.readFileSync(new URL('../src/shift-attendance.jsx',import.meta.url),'utf8');

test('zero-trip attendance driver supports employee ID smart search and Enter selection',()=>{
 assert.match(source,/import SmartSelect from '\.\/smart-select\.jsx'/);
 assert.match(source,/<SmartSelect searchable required aria-label=\{vehicle\?'Driver':'Operator'\}/);
 assert.match(source,/\{row\.name\} · \{row\.caliberId\|\|row\.employeeCode\}/);
});

test('VLB and ELB zero-trip attendance require the machine and remarks',()=>{
 assert.match(source,/<select required value=\{assetId\}/);
 assert.match(source,/<label className="logbook-field">Remarks \*<input required/);
 assert.match(source,/site&&date&&selectedShift&&employeeId&&assetId&&reason&&remarks\.trim\(\)/);
 assert.doesNotMatch(source,/Vehicle':'Equipment'\} \(optional\)/);
});

test('every mandatory zero-trip label shows an asterisk',()=>{
 for(const label of ['Book date *','Shift *','Reason *','Remarks *'])assert.ok(source.includes(label),label);
 assert.match(source,/Site\{training\?'':' \*'\}/);
 assert.match(source,/vehicle\?'Driver \*':'Operator \*'/);
 assert.match(source,/vehicle\?'Vehicle \*':'Equipment \*'/);
});

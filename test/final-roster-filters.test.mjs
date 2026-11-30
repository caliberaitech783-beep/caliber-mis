import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const read=path=>readFile(new URL(path,import.meta.url),'utf8');

test('Final Attendance Roster person by date has smart search and column filters',async()=>{
 const roster=await read('../src/final-roster.jsx');
 const main=await read('../src/main.jsx');
 assert.match(roster,/reportKey="Final Attendance Roster people"[\s\S]*?stepSearch stepColumnFilters/);
 assert.match(main,/const stepSearchShown = showSearch && stepLook && stepSearch;/);
 assert.match(main,/quickSort=\{quickSort \|\| stepLook\} columnFiltersEnabled=\{stepColumnFilters\}/);
 assert.match(main,/if\(columnFiltersEnabled\)quickSort=false;/);
});

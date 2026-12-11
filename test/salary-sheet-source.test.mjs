import test from 'node:test';
import assert from 'node:assert/strict';
import {loadSalarySheet} from '../src/salary-sheet-source.mjs';

test('an unsaved salary sheet keeps the live preview',async()=>{
 const asked=[];
 const sheet=await loadSalarySheet(async url=>{asked.push(url);return {lines:[{number:'1'}],totals:{employees:1},saved:null};},'/calculate');
 assert.deepEqual(asked,['/calculate']);
 assert.deepEqual([sheet.sheetSource,sheet.lines.length,sheet.totals.employees],['preview',1,1]);
});

test('a saved salary sheet always uses its authoritative saved employees and totals',async()=>{
 const asked=[];
 const ask=async url=>{
  asked.push(url);
  if(url==='/calculate')return {lines:[{number:'live-343'}],totals:{employees:343},saved:{calcNo:'SC-0350',stage:'Office HR'}};
  return {calcNo:'SC-0350',lines:[{number:'saved-1'},{number:'saved-2'}],totals:{employees:345},savedBy:'Office HR'};
 };
 const sheet=await loadSalarySheet(ask,'/calculate');
 assert.deepEqual(asked,['/calculate','/api/salary/run?calcNo=SC-0350']);
 assert.deepEqual([sheet.sheetSource,sheet.sheetVersion,sheet.lines.map(line=>line.number),sheet.totals.employees],
  ['saved','SC-0350',['saved-1','saved-2'],345]);
});

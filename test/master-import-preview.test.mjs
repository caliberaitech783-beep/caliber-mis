import test from 'node:test';
import assert from 'node:assert/strict';
import { previewImportRows, defaultImportSelection, filterImportPreview, importPreviewCounts, selectedImportRecords } from '../src/master-import-preview.mjs';

const fields=[['name','Name'],['site','Site']];
const existing=[{name:'Dumper 12',site:'Sasti'}];
const rows=[{name:'Dumper 12',site:'Sasti'},{name:'Dozer 4',site:'Majri'},{name:'',site:'Sasti'},{name:'dozer  4',site:'Majri'},{name:'Shovel 2',site:'Ballarpur'}];

test('import preview marks new, existing, empty and repeated rows', () => {
  const preview=previewImportRows(rows,existing,fields);
  assert.deepEqual(preview.map(item=>item.status),['existing','new','problem','problem','new']);
  assert.match(preview[2].reason,/Name is empty/);
  assert.match(preview[3].reason,/Repeats row 2/);
  assert.deepEqual(importPreviewCounts(preview),{all:5,new:2,existing:1,problem:2});
});

test('only new rows are ticked at first and problem rows are never imported', () => {
  const preview=previewImportRows(rows,existing,fields);
  const selected=defaultImportSelection(preview);
  assert.deepEqual([...selected],[2,5]);
  selected.add(1);selected.add(3);
  assert.deepEqual(selectedImportRecords(preview,selected).map(record=>record.name),['Dumper 12','Dozer 4','Shovel 2']);
});

test('import preview filters by status and searches every field', () => {
  const preview=previewImportRows(rows,existing,fields);
  assert.deepEqual(filterImportPreview(preview,'new','',fields).map(item=>item.row),[2,5]);
  assert.deepEqual(filterImportPreview(preview,'all','majri',fields).map(item=>item.row),[2,4]);
  assert.deepEqual(filterImportPreview(preview,'problem','repeats',fields).map(item=>item.row),[4]);
});

test('a heading marked data-smart-print-skip is left out of the shared table export', async () => {
  const React=(await import('react')).default;
  const {tableModel,tableExportModel}=await import('../src/table-actions-model.mjs');
  const h=React.createElement;
  const children=[h('thead',{key:'h'},h('tr',null,h('th',null,'Name'),h('th',{'data-smart-print-skip':''},'Open'))),h('tbody',{key:'b'},h('tr',null,h('td',null,'A'),h('td',null,h('button',null,'Open'))))];
  const {columns}=tableModel(children);
  const model=tableExportModel([],columns,columns.map(column=>column.key));
  assert.deepEqual(model.columns.map(column=>column.label),['Name']);
});

test('an ERP-style import marks rows already in the master as problems and keys on the chosen field', () => {
  const erpFields=[['site','Location'],['workOrderNo','W.O. no.']];
  const preview=previewImportRows([{site:'Sasti',workOrderNo:'WO-1'},{site:'Majri',workOrderNo:'WO-2'},{site:'Majri',workOrderNo:''}],[{workOrderNo:'wo-1'}],erpFields,{idKey:'workOrderNo',existingIsProblem:true});
  assert.deepEqual(preview.map(item=>item.status),['problem','new','problem']);
  assert.match(preview[0].reason,/W\.O\. no\. is already in the master/);
  assert.match(preview[2].reason,/W\.O\. no\. is empty/);
});

test('an update-style import uses the IDs the server knows and ticks rows that will update', () => {
  const preview=previewImportRows([{caliberId:'cmpl1',name:'A'},{caliberId:'CMPL2',name:'B'}],[],[['employeeCode','Code'],['caliberId','Employee ID']],{idKey:'caliberId',existingIds:['CMPL1']});
  assert.deepEqual(preview.map(item=>item.status),['existing','new']);
  assert.deepEqual([...defaultImportSelection(preview,{tickExisting:true})],[1,2]);
  assert.deepEqual([...defaultImportSelection(preview)],[2]);
});

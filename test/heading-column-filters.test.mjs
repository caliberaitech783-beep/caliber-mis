import test from 'node:test';
import assert from 'node:assert/strict';
import {sortRows,nextSort,tableView,tableColumnValues,columnFilterRequest,columnSortRequest,addSortColumn,sortLevels} from '../src/sort-rows.mjs';
const rows=[{site:'Jayant OC',shift:'Shift A',trips:0},{site:'Jayant OC',shift:'Shift B',trips:27},{site:'Sasti OC',shift:'Shift A',trips:4},{site:'',shift:'Shift A',trips:null}];
const handlers=[(current,key)=>nextSort(current,key),(current,key)=>({key,direction:current.key===key&&current.direction==='asc'?'desc':'asc'})];

test('both existing hand-table handlers combine and clear column filters without modifying rows',()=>{
 for(const handle of handlers){
  let sort={key:'',direction:'asc'};assert.equal(sortRows(rows,sort),rows);
  assert.deepEqual(tableColumnValues(sort,'site'),['','Jayant OC','Sasti OC']);
  sort=handle(sort,columnFilterRequest(sort,'site','Jayant OC'));
  assert.deepEqual(sortRows(rows,sort),rows.slice(0,2));
  // The menu still offers all source values, including those filtered out.
  assert.deepEqual(tableColumnValues(sort,'site'),['','Jayant OC','Sasti OC']);
  sort=handle(sort,columnFilterRequest(sort,'shift','Shift A'));assert.deepEqual(sortRows(rows,sort),[rows[0]]);
  sort=handle(sort,columnFilterRequest(sort,'site',''));assert.deepEqual(sortRows(rows,sort),[rows[0],rows[2],rows[3]]);
  sort=handle(sort,columnFilterRequest(sort,'shift',''));assert.deepEqual(sortRows(rows,sort),rows);
 }
 assert.deepEqual(rows.map(r=>r.trips),[0,27,4,null]);
});

test('explicit sort choices and additional sort columns preserve active filters',()=>{
 for(const handle of handlers){
  let sort=handle({},columnFilterRequest({},'shift','Shift A'));
  sort=handle(sort,columnSortRequest(sort,'site','asc'));
  assert.deepEqual(sortRows(rows,sort),[rows[0],rows[2],rows[3]]);
  sort=handle(sort,addSortColumn(sort,'trips'));
  assert.deepEqual(sortLevels(sort),[{key:'site',direction:'asc'},{key:'trips',direction:'asc'}]);
  assert.equal(tableView(sort).filters.shift,'Shift A');
  sort=handle(sort,columnSortRequest(sort,'trips','desc'));
  assert.deepEqual(sortRows(rows,sort).map(r=>r.trips),[4,0,null]);
 }
});

test('zero, blanks, multiple selected values and custom accessors filter precisely',()=>{
 let sort={key:columnFilterRequest({},'trips','0'),direction:'asc'};assert.deepEqual(sortRows(rows,sort),[rows[0]]);
 sort={key:columnFilterRequest({},'site','__empty_table_filter_value__'),direction:'asc'};assert.deepEqual(sortRows(rows,sort),[rows[3]]);
 sort={key:columnFilterRequest({},'site','__any__:["Jayant OC","Sasti OC"]'),direction:'asc'};assert.deepEqual(sortRows(rows,sort),rows.slice(0,3));
 const wrapped=rows.map(data=>({data})),read=(r,key)=>r.data[key];
 assert.deepEqual(sortRows(wrapped,sort,read),wrapped.slice(0,3));assert.deepEqual(tableColumnValues(sort,'trips'),['','0','4','27']);
 const other={key:'',direction:'asc'};sortRows([{site:'Another table'}],other);assert.deepEqual(tableColumnValues(other,'site'),['Another table']);assert.deepEqual(tableColumnValues(sort,'site'),['','Jayant OC','Sasti OC']);
});

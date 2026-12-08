// Owner, 6 Dec 2026 ("Yes, add it"): the tables drawn by hand take the custom sort too (first, then, then), from their
// headings. Such a table keeps { key, direction } and its handler takes only a key, so the second and third column
// travel inside the key (packSort) and sortRows reads them; no screen's own handler had to change.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {sortRows,sortLevels,nextSort,packSort,isPackedSort,addSortColumn,sortLevelsLabel} from '../src/sort-rows.mjs';

const rows=[
  {site:'Majri OC',date:'05-11-2026',people:'12'},
  {site:'Dhoptala',date:'29-11-2026',people:'1,200'},
  {site:'Majri OC',date:'29-11-2026',people:'—'},
  {site:'Dhoptala',date:'05-11-2026',people:'90'},
  {site:'Majri OC',date:'05-11-2026',people:'7'},
];
const order=sort=>sortRows(rows,sort).map(row=>rows.indexOf(row));
// The two handlers the hand-drawn screens use: the shared rule, and the older two-state one.
const shared=(current,key)=>nextSort(current,key);
const twoState=(current,key)=>({key,direction:current.key===key&&current.direction==='asc'?'desc':'asc'});

test('the "+" of a heading adds the column as second, then third, and no fourth',()=>{
  for(const handler of [shared,twoState]){
    let sort=handler({key:'',direction:'asc'},'site');
    assert.deepEqual(order(sort),[1,3,0,2,4]);
    assert.equal(addSortColumn({key:'',direction:'asc'},'date'),null,'nothing to add to while no column is sorted');
    sort=handler(sort,addSortColumn(sort,'date'));
    assert.ok(isPackedSort(sort.key));
    assert.deepEqual(sortLevels(sort),[{key:'site',direction:'asc'},{key:'date',direction:'asc'}]);
    assert.deepEqual(order(sort),[3,1,0,4,2]);
    sort=handler(sort,addSortColumn(sort,'people'));
    assert.deepEqual(order(sort),[3,1,4,0,2],'inside one site and date the people as figures: 7 before 12');
    assert.equal(addSortColumn(sort,'other'),null,'three columns at most');
    assert.equal(sortLevelsLabel(sort,key=>key),'site A→Z, then date A→Z, then people A→Z');
  }
});

test('the first column keeps its direction; a second column turns round, then leaves the sort',()=>{
  let sort={key:'site',direction:'desc'};
  sort=twoState(sort,addSortColumn(sort,'date'));
  assert.deepEqual(sortLevels(sort),[{key:'site',direction:'desc'},{key:'date',direction:'asc'}],'whatever direction the handler writes');
  assert.deepEqual(order(sort),[0,4,2,3,1]);
  sort=shared(sort,addSortColumn(sort,'date'));
  assert.deepEqual(sortLevels(sort),[{key:'site',direction:'desc'},{key:'date',direction:'desc'}]);
  assert.deepEqual(order(sort),[2,0,4,1,3]);
  sort=shared(sort,addSortColumn(sort,'date'));
  assert.deepEqual(sortLevels(sort),[{key:'site',direction:'desc'}]);
  assert.deepEqual(order(sort),order({key:'site',direction:'desc'}),'one packed column sorts as that column alone');
  assert.equal(addSortColumn(sort,'site'),null,'the first column is changed from its heading');
});

test('a plain heading click goes back to one column, and a blank stays last in every column',()=>{
  const custom={key:packSort([{key:'site',direction:'asc'},{key:'people',direction:'desc'}]),direction:'asc'};
  assert.deepEqual(order(custom),[1,3,0,4,2],'Majri: 12, 7, then the blank');
  assert.deepEqual(shared(custom,'date'),{key:'date',direction:'asc'});
  assert.deepEqual(twoState(custom,'site'),{key:'site',direction:'asc'});
  assert.deepEqual(order({key:'site',direction:'asc',then:[{key:'people',direction:'desc'}]}),order(custom),'the same order as the sort box gives');
});

test('the heading draws the "+", the numbers and the turn-round button, and never prints them',()=>{
  const header=readFileSync(new URL('../src/sortable-table.jsx',import.meta.url),'utf8'),css=readFileSync(new URL('../src/sortable-table.css',import.meta.url),'utf8');
  assert.match(header,/const add = \(\) => \{ const key = addSortColumn\(sort, sortKey\); if \(key\) onSort\(key\); \};/);
  assert.match(header,/title=\{`Then sort by \$\{name\}`\}/);
  assert.match(header,/event\.shiftKey && multi && levels\.length && level !== 0\)add\(\)/);
  assert.match(header,/title=\{`Filter and sort \$\{name\}`\}/,'the heading itself keeps its name');
  assert.match(header,/data-level=\{level \+ 1\}/,'the number is drawn by the style sheet, so a heading read as text stays its label');
  assert.match(css,/\.sort-level::before\{content:attr\(data-level\)\}/);
  assert.match(css,/@media print\{\.sort-then,\.sort-level\{display:none!important\}\}/);
});

test('every screen that draws its own sortable headings sorts through the shared function',()=>{
  const dir=new URL('../src/',import.meta.url),left=[];
  for(const name of readdirSync(dir).filter(name=>name.endsWith('.jsx')&&!['sortable-table.jsx','main.jsx','shared-actions-table.jsx'].includes(name))){
    const source=readFileSync(new URL(name,dir),'utf8');
    if(/<SortableHeader\b/.test(source)&&!/\b(?:sortRows|sortRowsBlanksLast|useSortableRows)\(/.test(source))left.push(name);
  }
  assert.deepEqual(left,[],'a table that sorts another way must give its headings multi={false}');
});

test('the headings as drawn: no mark while unsorted, "+" on the others once sorted, numbers on a custom sort',async()=>{
  const React=(await import('react')).default,{renderToStaticMarkup}=await import('react-dom/server'),{transformWithOxc}=await import('vite');
  const rules=await import('../src/sort-rows.mjs');
  const source=readFileSync(new URL('../src/sortable-table.jsx',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export \{[^}]*\} from .*;\r?\n/gm,'').replaceAll('export function','function');
  const {code}=await transformWithOxc(source,'sortable-table.jsx',{jsx:{runtime:'classic'}});
  const icon=name=>()=>React.createElement('i',{'data-icon':name});
  const SortableHeader=new Function('useRef','tableView','tableColumnValues','columnFilterRequest','columnSortRequest','HeadingFilterMenu','React','useMemo','useState','ArrowDown','ArrowUp','ArrowUpDown','ListFilter','Plus','X','nextSort','sortRows','sortLevels','addSortColumn','LEVEL_MAX',code+'\nreturn SortableHeader;')(React.useRef,rules.tableView,rules.tableColumnValues,rules.columnFilterRequest,rules.columnSortRequest,()=>null,React,React.useMemo,React.useState,icon('down'),icon('up'),icon('both'),icon('filter'),icon('plus'),icon('x'),rules.nextSort,rules.sortRows,rules.sortLevels,rules.addSortColumn,rules.SORT_LEVEL_MAX);
  const asked=[],draw=(sort,extra={})=>renderToStaticMarkup(React.createElement('table',null,React.createElement('thead',null,React.createElement('tr',null,['site','date','result','file'].map(key=>React.createElement(SortableHeader,{key,label:key.toUpperCase(),sortKey:key,sort,onSort:value=>asked.push(value),...extra}))))));
  const count=(html,text)=>html.split(text).length-1;
  assert.equal(count(draw({key:'',direction:'asc'}),'sort-then'),0);
  const one=draw({key:'site',direction:'asc'});
  assert.equal(count(one,'title="Then sort by'),3,'every heading but the sorted one');
  assert.equal(count(one,'sort-level'),0,'one column needs no number');
  assert.equal(count(draw({key:'site',direction:'asc'},{multi:false}),'sort-then'),0);
  const three=draw({key:rules.packSort([{key:'site',direction:'desc'},{key:'date',direction:'asc'},{key:'result',direction:'desc'}]),direction:'asc'});
  assert.deepEqual([...three.matchAll(/data-level="(\d)"/g)].map(match=>match[1]),['1','2','3']);
  assert.equal(count(three,'title="Then sort by'),0,'three columns at most');
  assert.match(three,/title="Turn DATE round \(high to low\)"/);
  assert.match(three,/title="Take RESULT out of the sort"/);
  assert.equal(count(three,'aria-sort="descending"'),2);assert.equal(count(three,'aria-sort="none"'),1);
  assert.doesNotMatch(three.replace(/<[^>]*>/g,''),/\d/,'read as text, a heading is still only its label');
});

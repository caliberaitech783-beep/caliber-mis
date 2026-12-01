import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {masterState,inMasterState,masterGroupValue,masterTiles,masterGroups,masterGroupTotal,filterMaster} from '../shared/salary-master-drill.mjs';

const person=(name,designation,master,problem='',bankProblem='')=>({number:name,name,designation,master,problem,bankProblem});
const PEOPLE=[
 person('A','TIPPER DRIVER',{scheme:'HPC',skill:'C',origin:'hr'},'','Bank account no. or IFSC is missing in the salary master.'),
 person('B','TIPPER DRIVER',null,'Missing: Scheme, Skill'),
 person('C','TYRE HELPER',{scheme:'FIX',skill:'',fixedSalary:0,origin:'rule'},'Missing: Skill, Fixed Salary (Non-HPC)'),
 person('D','',{scheme:'HPC',skill:'A',origin:'manual',accountNo:'1',ifsc:'X'}),
 person('E','TIPPER DRIVER',{scheme:'HPC',skill:'C',origin:'hr',accountNo:'1',ifsc:'X'}),
];

test('each person is complete, missing salary details or without bank details, and the missing pieces are read',()=>{
 assert.deepEqual(PEOPLE.map(masterState),['noBank','missing','missing','complete','complete']);
 assert.ok(inMasterState(PEOPLE[1],'noScheme')&&inMasterState(PEOPLE[1],'noSkill')&&!inMasterState(PEOPLE[1],'noFixed'));
 assert.ok(inMasterState(PEOPLE[2],'noFixed')&&!inMasterState(PEOPLE[2],'noScheme'));
 assert.ok(inMasterState(PEOPLE[0],''));
});

test('the tiles add up: people = complete + missing + without bank',()=>{
 const t=masterTiles(PEOPLE);
 assert.deepEqual({people:t.people,complete:t.complete,missing:t.missing,noBank:t.noBank,noScheme:t.noScheme,noSkill:t.noSkill,noFixed:t.noFixed},
  {people:5,complete:2,missing:2,noBank:1,noScheme:1,noSkill:2,noFixed:1});
 assert.equal(t.people,t.complete+t.missing+t.noBank);
});

test('groups by designation (most people first, blanks last), skill, scheme and source',()=>{
 assert.deepEqual(masterGroups(PEOPLE,'designation').map(r=>[r.value,r.people,r.missing]),[['TIPPER DRIVER',3,1],['TYRE HELPER',1,1],['No designation',1,0]]);
 assert.deepEqual(masterGroups(PEOPLE,'skill').map(r=>[r.value,r.people]),[['Skill A',1],['Skill C',2],['Non-HPC (no skill)',1],['No skill',1]]);
 assert.deepEqual(masterGroups(PEOPLE,'scheme').map(r=>r.value),['HPC Rate','Non-HPC (Fixed salary)','No scheme']);
 assert.deepEqual(masterGroups(PEOPLE,'origin').map(r=>r.value).at(-1),'Not built');
 const total=masterGroupTotal(masterGroups(PEOPLE,'designation'));
 assert.equal(total.total,true);assert.equal(total.people,5);assert.equal(total.missing,2);assert.match(total.value,/3 groups/);
});

test('the drill narrows the people: a group, a figure, or both',()=>{
 assert.deepEqual(filterMaster(PEOPLE,{by:'designation',group:'TIPPER DRIVER',state:''}).map(p=>p.name),['A','B','E']);
 assert.deepEqual(filterMaster(PEOPLE,{by:'designation',group:'TIPPER DRIVER',state:'missing'}).map(p=>p.name),['B']);
 assert.deepEqual(filterMaster(PEOPLE,{by:'skill',group:'No skill',state:''}).map(p=>p.name),['B']);
 assert.deepEqual(filterMaster(PEOPLE,{state:'noBank'}).map(p=>p.name),['A']);
 assert.equal(filterMaster(PEOPLE,{}).length,5);
});

test('Salary master screen: big tiles, Group by with Designation and Skill A–D, figures that narrow the list, no rule editor',()=>{
 const page=readFileSync(new URL('../src/salary-processing.jsx',import.meta.url),'utf8'),css=readFileSync(new URL('../src/final-roster.css',import.meta.url),'utf8');
 assert.match(page,/className="sp-tiles"/);
 assert.match(page,/rows=\{shownPeople\}/,'the people list shows the chosen group and figure');
 assert.match(page,/Step 2 · Salary master by/);assert.match(page,/Step 3 · Salary master/);
 assert.match(css,/\.sp-tile strong\{font-size:39px;[^}]*font-weight:800/,'three times the old 13px, bold');
 assert.doesNotMatch(page,/DesignationRules|Fill every/);
});

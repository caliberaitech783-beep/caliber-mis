import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {cdirHrPeople} from '../shared/cdir-hr-compare.mjs';

const line=(id,name,site,more={})=>({caliberId:id,name,site,hrListed:true,hrLeft:false,...more});

test('every working person of HR Pulse once, with sites folded and the boss named',()=>{
  const result=cdirHrPeople({siteLabels:['Jayant OC'],master:[
    line('CMPL1517','VIVEK','JAYANT OB',{hrCategory:'High Skilled',hrContact:'9000000001'}),
    line('CMPL20','RAM','Jayant OB',{hrCategory:'SKILLED',hrReportingTo:'CMPL1517',currentDesignationName:'DRIVER'}),
    line('CMLL20','RAM AGAIN','Jayant OB'),
    line('CMPL30','SITA','sasti ob',{hrReportingTo:'Director Sir'}),
    line('CMPL31','GITA','SASTI OB'),line('CMPL32','MITA','SASTI OB'),
    line('CMPL40','GONE','SASTI OB',{hrLeft:true}),
    {caliberId:'CMPL50',name:'NOT LISTED',site:'SASTI OB'},
  ]});
  assert.equal(result.people.length,5);
  assert.deepEqual(result.sites.map(site=>[site.label,site.people]),[['Jayant OC',2],['SASTI OB',3]]);
  const ram=result.people.find(person=>person.empId==='CMPL20');
  assert.equal(ram.reportingTo,'VIVEK (CMPL1517)');
  assert.equal(ram.site,'Jayant OC');
  assert.equal(ram.designation,'DRIVER');
  assert.equal(result.people.find(person=>person.empId==='CMPL30').reportingTo,'Director Sir');
  assert.deepEqual(result.categories.map(c=>[c.category,c.people]),[['(no category)',3],['HIGH SKILLED',1],['SKILLED',1]]);
});

test('C-Dir has the two sub-tabs and the HR Pulse one only reads',()=>{
  const page=fs.readFileSync(new URL('../src/caliber-directory-page.jsx',import.meta.url),'utf8');
  const tab=fs.readFileSync(new URL('../src/cdir-hr-people.jsx',import.meta.url),'utf8');
  const route=fs.readFileSync(new URL('../server/routes/cdir-hr-compare.mjs',import.meta.url),'utf8');
  assert.match(page,/Staff by category \(A, B …\)/);
  assert.match(page,/All employees \(HR Pulse\)/);
  assert.match(tab,/\/api\/cdir\/hr-people/);
  assert.doesNotMatch(tab,/method:/);
  assert.doesNotMatch(route,/app\.(post|put|patch|delete)\(/);
  assert.doesNotMatch(route,/UPDATE|INSERT|DELETE/);
  assert.match(route,/person\.mobile='\*{10}'/);
});

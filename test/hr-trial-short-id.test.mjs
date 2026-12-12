import test from 'node:test';
import assert from 'node:assert/strict';
import {trialWritten} from '../shared/trial-id.mjs';
import {judgeCaliberId} from '../shared/caliber-id-check.mjs';
import {normalizeScannedEmployeeCode} from '../shared/scan-employee-code.mjs';

const SITE='Majri OC';
const person=(id,no,name)=>({id,master_name:'Employee master',record_data:{caliberId:no,employeeId:no,name,designation:'DRIVER (TRIAL)',site:SITE,hrEmployee:true}});

test('TF-14 and its other spellings are the form number of the card\'s financial year',()=>{
 for(const written of ['TF-14','tf14','TF 14','TF/14','TF-014'])assert.deepEqual(trialWritten(written,'2026-12-12'),['TF/2026-27/014','TF/2025-26/014']);
 assert.equal(trialWritten('TF-14','2027-03-31')[0],'TF/2026-27/014');
 assert.equal(trialWritten('TF-14','2027-04-01')[0],'TF/2027-28/014');
 assert.deepEqual(trialWritten('TF202627014'),['TF/2026-27/014']);
 for(const other of ['14','CMPL14','TF','TF-0','TF202629014','CMLL926000014'])assert.deepEqual(trialWritten(other),[]);
});

test('the scan puts the trial driver on the card from TF-14 or the whole number',()=>{
 const masters=[person(1,'TF/2026-27/014','Ramesh'),person(2,'CMPL22501','Suresh')];
 for(const written of ['TF-14','TF/2026-27/014']){
  const read=normalizeScannedEmployeeCode(written);
  const verdict=judgeCaliberId(masters,{read,readings:{first:read,second:read},location:SITE,date:'2026-12-12'});
  assert.equal(verdict.check,null,written);
  assert.equal(verdict.employee.id,1);
 }
});

test('a form of the year before is still found, and a number nobody has is named as a form number',()=>{
 const masters=[person(1,'TF/2026-27/014','Ramesh')];
 assert.equal(judgeCaliberId(masters,{read:'TF14',location:SITE,date:'2027-04-05'}).employee.id,1);
 const none=judgeCaliberId(masters,{read:'TF99',location:SITE,date:'2026-12-12'});
 assert.equal(none.check.reason,'unknown');
 assert.equal(none.check.read,'TF/2026-27/099');
});

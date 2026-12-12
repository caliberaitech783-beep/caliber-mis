// Owner, 12 Dec 2026: a candidate the Driver Trainer passed comes from HR Pulse as TRIAL. They are marked on the
// designation, can be put on a card, and their salary is held until the Directors approve.
import test from 'node:test';
import assert from 'node:assert/strict';
import {planHrChanges} from '../shared/hr-employee-changes.mjs';
import {employeeStatusLabel} from '../shared/hr-employee-master.mjs';
import {logBookEmployees} from '../shared/log-book-employees.mjs';
import {designationKey} from '../shared/salary-calc.mjs';
import {trialLines} from '../shared/salary-approval.mjs';

const line=(status,extra={})=>({employeeId:'CMLL22501',name:'Trial Man',region:'WCL',site:'Sasti OB',department:'Driver',designation:'Driver',status,...extra});

test('a TRIAL line is added with the mark, offered on cards, and loses the mark once approved',()=>{
 const added=planHrChanges([],['22501'],[line('TRIAL')]).inserts[0];
 assert.equal(added.hrTrial,true);
 assert.equal(added.currentDesignationName,'Driver (TRIAL)');
 assert.equal(employeeStatusLabel(added),'TRIAL (not approved yet)');
 const offered=logBookEmployees([{...added,id:'1'}],added.site,'2026-12-12');
 assert.match(offered[0].lookupLabel,/Driver \(TRIAL\)/);
 assert.equal(designationKey(added.currentDesignationName),designationKey('Driver'));

 const saved=[{id:'1',master_name:'Employee master',record_data:added}];
 const approved=planHrChanges(saved,['22501'],[line('')]).updates[0].patch;
 assert.equal(approved.hrTrial,false);
 assert.equal(approved.currentDesignationName,'Driver');
});

test('a rejected trial is switched off, and an ordinary employee gets no trial field',()=>{
 const added=planHrChanges([],['22501'],[line('TRIAL')]).inserts[0];
 assert.deepEqual(planHrChanges([{id:'1',master_name:'Employee master',record_data:added}],['22501'],[]).offIds,['1']);
 assert.equal('hrTrial' in planHrChanges([],['22501'],[line('ACTIVE')]).inserts[0],false);
});

test('only trial people not already held are held by the system',()=>{
 const lines=[{number:'22501'},{number:'22502'},{number:'100'}];
 assert.deepEqual(trialLines(lines,[{number:'22502'}],new Set(['22501','22502'])),[{number:'22501'}]);
});

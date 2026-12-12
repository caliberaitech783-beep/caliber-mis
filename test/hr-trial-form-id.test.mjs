import test from 'node:test';
import assert from 'node:assert/strict';
import {idLabel,trialFormNo,trialKey} from '../shared/trial-id.mjs';
import {employeeNumber,markTrial} from '../shared/hr-employee-master.mjs';
import {planHrChanges} from '../shared/hr-employee-changes.mjs';
import {employeeIdentity,matchesSamePerson,employeeReferenceVariants} from '../shared/employee-identity.mjs';

const TF='TF/2026-27/014',line={employeeId:TF,name:'Sample Driver',site:'Sasti OB',designation:'Driver',status:'TRIAL'};

test('a trial form number is read as its own number and shown as the form number',()=>{
 assert.equal(trialKey(TF),'926000014');assert.equal(employeeNumber(TF),'926000014');assert.equal(employeeNumber('CMLL14'),'14');
 assert.equal(trialFormNo('926000014'),TF);assert.equal(idLabel('CMPL','926000014'),TF);assert.equal(idLabel('CMPL','22600'),'CMPL22600');
 assert.equal(employeeIdentity({caliberId:TF}).caliberCode,TF);
 assert.ok(employeeReferenceVariants(TF).includes(TF));
});

test('HR Pulse sends a trial person: added under the form number with the TRIAL mark, not held for the slash',()=>{
 const plan=planHrChanges([],['926000014'],[line]);
 assert.equal(plan.held.length,0);
 const [added]=plan.inserts;
 assert.equal(added.caliberId,TF);assert.equal(added.caliberCode,TF);assert.equal(added.currentDesignationName,'Driver (TRIAL)');
});

test('joining renames the same record, so cards filled under the form number stay with the person',()=>{
 const saved=planHrChanges([],['926000014'],[line]).inserts[0];
 const existing=[{id:'7',master_name:'Employee master',record_data:saved}];
 const joined={employeeId:'CMLL22600',name:'Sample Driver',site:'Sasti OB',designation:'Driver',status:'',trialId:TF};
 const plan=planHrChanges(existing,['926000014','22600'],[joined]);
 assert.equal(plan.inserts.length,0);assert.deepEqual(plan.offIds,[]);
 assert.deepEqual(plan.renames,[{from:'926000014',to:'22600'}]);
 const [{id,patch}]=plan.updates;
 assert.equal(id,'7');assert.equal(patch.caliberId,'CMPL22600');assert.equal(patch.trialId,TF);assert.equal(patch.currentDesignationName,'Driver');
 const after={...saved,...patch};
 assert.ok(matchesSamePerson(after,TF),'an old card still matches');
 assert.ok(matchesSamePerson(after,'CMPL22600'));
 // Read again after the rename: nothing more changes.
 const again=planHrChanges([{id:'7',master_name:'Employee master',record_data:after}],['926000014','22600'],[joined]);
 assert.deepEqual(again.renames,[]);assert.equal(again.inserts.length,0);assert.deepEqual(again.offIds,[]);
});

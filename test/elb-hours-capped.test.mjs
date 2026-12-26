// MIS, 26 Dec 2026, point 2: "It should not show more than fixed hours if person works for extra time." An ELB whose
// meter shows more than its shift hours is saved with its readings as written and its hours held at the shift hours.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeLogBook} from '../server/routes/log-book.mjs';
import {validateFleetEntry} from '../server/rules/vlb-two-stage.mjs';
import {elbCountedHours,elbHourLimit} from '../shared/site-shift-hours.mjs';
import {cardWorkingHmr} from '../shared/log-book-shared-shift.mjs';

const elb=more=>normalizeLogBook('equipment',{bookDate:'2026-12-08',location:'Sasti OB',assetId:1,employeeId:2,shiftId:3,shiftHours:8,openingHmr:100,closingHmr:106,...more});

test('an ELB inside its shift hours is saved exactly as before',()=>{
 const card=elb();
 assert.equal(card.totalWorkingHmr,6);assert.equal(card.runningHours,6);assert.equal(card.idleHours,2);
 assert.equal('meterWorkingHmr' in card,false);assert.equal('workingHmrCapped' in card,false);
 assert.equal(elb({closingHmr:108}).totalWorkingHmr,8);assert.equal('workingHmrCapped' in elb({closingHmr:108}),false);
});

test('extra time is held at the shift hours and the readings stay as written',()=>{
 const card=elb({closingHmr:110.5});
 assert.equal(card.openingHmr,100);assert.equal(card.closingHmr,110.5);
 assert.equal(card.totalWorkingHmr,8);assert.equal(card.availabilityHours,8);assert.equal(card.runningHours,8);assert.equal(card.idleHours,0);
 assert.equal(card.meterWorkingHmr,10.5);assert.equal(card.workingHmrCapped,true);
 assert.equal(cardWorkingHmr(card),8,'every reader of the card hours gets the shift hours');
 assert.equal(elb({shiftHours:12,closingHmr:115}).totalWorkingHmr,12);
});

test('Jayant keeps its own hours: Shift B nine, Shift A as its Shift Master says',()=>{
 assert.equal(elbHourLimit({location:'Jayant OB',bookShiftCode:'S2',shiftHours:8}),9);
 assert.equal(elbHourLimit({location:'Jayant OB',bookShiftCode:'S1',shiftHours:7}),7);
 assert.deepEqual(elbCountedHours(8.5,{location:'Jayant OB',bookShiftCode:'S2',shiftHours:9}),{hours:8.5});
 assert.deepEqual(elbCountedHours(11,{location:'Jayant OB',bookShiftCode:'S2',shiftHours:9}),{hours:9,meterHours:11});
 assert.deepEqual(elbCountedHours(null,{shiftHours:8}),{hours:null});
 assert.deepEqual(elbCountedHours(20,{}),{hours:20},'no shift hours, nothing to hold the hours at');
});

test('a VLB and an LMV are not touched by the ELB rule',()=>{
 assert.throws(()=>normalizeLogBook('vehicle',{bookDate:'2026-12-08',location:'Sasti OB',assetId:1,employeeId:2,shiftId:3,shiftHours:8,cardShift:'I',openingHmr:100,closingHmr:110,openingKmr:10,closingKmr:20,timeMode:'without',trips:[]}),/maximum for an 8-hour shift/);
});

test('ELB Manual accepts the extra time, and its screen says what is counted',()=>{
 const entry=validateFleetEntry({shiftStatus:'working',employeeId:'7',openingHmr:100,closingHmr:111},{trips:2,shiftHours:8});
 assert.deepEqual(entry.errors,{});
 // A closing below the opening and a working machine with no hours are still refused.
 assert.ok(validateFleetEntry({shiftStatus:'working',employeeId:'7',openingHmr:100,closingHmr:99},{trips:2,shiftHours:8}).errors.closingHmr);
 const stages=readFileSync(new URL('../server/rules/vlb-batch-stages.mjs',import.meta.url),'utf8');
 assert.match(stages,/data\.totalWorkingHmr=Math\.min\(workingHours,Number\(scheduled\)\)/);
 const screen=readFileSync(new URL('../src/vlb-fleet-stepper.jsx',import.meta.url),'utf8');
 assert.match(screen,/Hours counted: '\+countedHours\+' \(the shift hours\)\. The meter shows '\+hours/);
 assert.match(screen,/fleetIdleHours\(scheduledHours,countedHours,pulse\.breakdownHours\)/);
});

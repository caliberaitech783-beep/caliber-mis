// Uptime errors 6-10 (owner, 30 Nov 2026), case 8: Jayant V239, 3 Nov Shift C, record 14705.
// Opening 18535, closing read 1854.2: saved as -16680.8 hours. Negative HMR never saves now.
import test from 'node:test';
import assert from 'node:assert/strict';
import {shiftMeterIssues,meterRuleIssues,hmrMeterReplaced,hmrMisreadReadings} from '../shared/trip-card-rules.mjs';
import {normalizeLogBook} from '../server/routes/log-book.mjs';
import {scanFieldIssues} from '../src/scan-field-review.mjs';

const base={bookDate:'2026-12-30',location:'Sasti OC',assetId:1,employeeId:2,shiftId:3,shiftHours:8,openingHmr:18535,closingHmr:18542,openingKmr:1000,closingKmr:1050,trips:[],aFormNo:'123'};

test('a closing HMR with a misplaced decimal is stopped with the likely reading, not saved as negative hours',()=>{
 const card={...base,closingHmr:1854.2};
 assert.equal(hmrMisreadReadings(card)[0],'18542');
 assert.equal(hmrMeterReplaced(card),false);
 assert.match(shiftMeterIssues(card).closingHmr,/18542 \(7 hours\)/);
 assert.match(scanFieldIssues(card).closingHmr,/not a meter replacement/);
 assert.throws(()=>normalizeLogBook('vehicle',card),/Closing HMR 1854\.2 is below opening HMR 18535/);
});

test('a closing HMR missing one digit is a misread, not a replacement',()=>{
 const card={...base,closingHmr:1842};
 assert.ok(hmrMisreadReadings(card).includes('18542'));
 assert.throws(()=>normalizeLogBook('vehicle',card),/misread/);
});

test('any other closing HMR below opening is stopped, on every shift length',()=>{
 for(const shiftHours of [8,12,10]){
  const card={...base,shiftHours,closingHmr:18000};
  assert.match(shiftMeterIssues(card).closingHmr,/Negative working hours cannot be saved/);
  assert.equal(meterRuleIssues(card).closingHmr,shiftMeterIssues(card).closingHmr);
 }
 assert.throws(()=>normalizeLogBook('vehicle',{...base,closingHmr:18000}),/Negative working hours/);
});

test('a new HMR meter asks for the actual hours, capped at the shift, and those hours are saved',()=>{
 const card={...base,closingHmr:3.5};
 assert.equal(hmrMeterReplaced(card),true);
 assert.match(shiftMeterIssues(card).replacementHmr,/actual working hours/);
 assert.match(scanFieldIssues(card).replacementHmr,/actual working hours/);
 assert.equal(scanFieldIssues(card).closingHmr,undefined);
 assert.throws(()=>normalizeLogBook('vehicle',card),/actual working hours/);
 assert.throws(()=>normalizeLogBook('vehicle',{...card,replacementHmr:8.5}),/maximum for an 8-hour shift/);
 const saved=normalizeLogBook('vehicle',{...card,replacementHmr:6});
 assert.deepEqual([saved.openingHmr,saved.closingHmr,saved.replacementHmr,saved.totalWorkingHmr,saved.runningHours],[18535,3.5,6,6,6]);
});

test('normal readings, decimals on small meters and empty LMV HMR still save',()=>{
 assert.deepEqual(shiftMeterIssues(base),{});
 assert.equal(normalizeLogBook('vehicle',base).totalWorkingHmr,7);
 assert.deepEqual(shiftMeterIssues({...base,openingHmr:230.61,closingHmr:230.68}),{});
 assert.equal(shiftMeterIssues({...base,openingHmr:'',closingHmr:''},'lmv').closingHmr,undefined);
 assert.equal(shiftMeterIssues({...base,closingHmr:18000},'equipment').closingHmr,undefined);
});

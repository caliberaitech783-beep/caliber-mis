import test from 'node:test';
import assert from 'node:assert/strict';
import {secondOperatorEntryIssue,secondOperatorOf,cardOperatorsLabel,secondOperatorFields,secondOperatorNote,conversionFields,RELIEF_CARD_HINT} from '../shared/one-elb-card-per-person.mjs';

// One person, one ELB card (owner, 4 Dec 2026: "One card per person").
const oldSplit={secondOperatorId:8,secondOperatorName:'RUDAL KUMAR',secondOperatorCaliberId:'CMPL6770',handoverHmr:4433,firstHours:2.3,secondHours:3,totalHours:5.3};

test('a new ELB cannot take a second operator; the relief card is the way',()=>{
 assert.match(secondOperatorEntryIssue({secondOperatorId:'8',handoverHmr:'4433'}),/One person, one ELB card/);
 assert.match(secondOperatorEntryIssue({secondOperatorId:'8',handoverHmr:'4433'}),/Add relief card/);
 assert.match(secondOperatorEntryIssue({handoverHmr:'4433'}),/One person, one ELB card/,'a handover reading alone is a second operator too');
});

test('a relief card is for one operator only',()=>{
 assert.match(secondOperatorEntryIssue({secondOperatorId:'8',handoverHmr:'4433',additionalCard:true,saved:oldSplit}),/One person, one ELB card/);
});

test('a saved card with no second operator cannot be given one on an edit',()=>{
 assert.match(secondOperatorEntryIssue({secondOperatorId:'8',handoverHmr:'4433',saved:null}),/One person, one ELB card/);
});

test('an old card keeps its own second operator when it is saved again, but cannot change to another person',()=>{
 assert.equal(secondOperatorEntryIssue({secondOperatorId:'8',handoverHmr:'4433',saved:oldSplit}),'');
 assert.equal(secondOperatorEntryIssue({secondOperatorId:8,handoverHmr:4434,saved:oldSplit}),'','the handover reading of the old card may be corrected');
 assert.match(secondOperatorEntryIssue({secondOperatorId:'9',handoverHmr:'4433',saved:oldSplit}),/One person, one ELB card/);
});

test('one operator, or taking the old second operator off, is always allowed',()=>{
 assert.equal(secondOperatorEntryIssue({}),'');
 assert.equal(secondOperatorEntryIssue({secondOperatorId:'',handoverHmr:''}),'');
 assert.equal(secondOperatorEntryIssue({secondOperatorId:'',handoverHmr:'',saved:oldSplit}),'');
});

test('the old second operator is shown wherever the card is shown',()=>{
 const data={employeeName:'MONU KUMAR',caliberId:'CMPL6734',operatorSplit:oldSplit};
 assert.equal(secondOperatorOf({employeeName:'MONU KUMAR'}),null);
 assert.equal(secondOperatorOf(data).name,'RUDAL KUMAR');
 assert.equal(cardOperatorsLabel(data),'MONU KUMAR + RUDAL KUMAR (second operator)');
 assert.equal(cardOperatorsLabel({employeeName:'MONU KUMAR'}),'MONU KUMAR');
 assert.deepEqual(secondOperatorFields(data),[
  ['Second operator (old entry)','RUDAL KUMAR · CMPL6770'],
  ['Handover HMR',4433],
  ['Hours each','First operator 2.30 h · Second operator 3.00 h'],
 ]);
 assert.deepEqual(secondOperatorFields({employeeName:'MONU KUMAR'}),[]);
});

test('a Present that comes from someone else\'s card names that card',()=>{
 assert.equal(secondOperatorNote({book:'CAL/ELB/06-11-26/034',employeeName:'MONU KUMAR'}),'Second operator on CAL/ELB/06-11-26/034 (first operator MONU KUMAR)');
 assert.equal(secondOperatorNote({book:'',employeeName:''}),'Second operator on another person\'s ELB');
});

test('the entry screen tells the user to add a relief card',()=>{
 assert.match(RELIEF_CARD_HINT,/Add relief card/);
});

// The conversion of the old cards (owner, 5 Dec 2026; server/rules/second-operator-conversion.mjs): both cards say so.
test("a converted card shows its relief card and what it held before; the relief card shows the card it came from",()=>{
 const at='2026-12-05T10:00:00.000Z';
 const first={employeeName:'MONU KUMAR',closingHmr:4434,totalWorkingHmr:3.3,secondOperatorConversion:{at,by:'mohitchadda',relief:{id:'900',bookNo:'CAL/ELB/06-11-26/951'},
  previous:{closingHmr:4436,totalWorkingHmr:5.3,operatorSplit:{secondOperatorId:8,secondOperatorName:'RUDAL KUMAR',secondOperatorCaliberId:'CMPL6770',handoverHmr:4434}}}};
 assert.deepEqual(conversionFields(first),[
  ['Relief card (second operator)','CAL/ELB/06-11-26/951 · RUDAL KUMAR · CMPL6770'],
  ['Before conversion','Closing HMR 4436 · 5.30 h on this card, with the second operator from HMR 4434'],
  ['Converted','05 Dec 2026, 15:30 IST by mohitchadda'],
 ]);
 const relief={employeeName:'RUDAL KUMAR',secondOperatorConversion:{at,by:'mohitchadda',from:{id:'34',bookNo:'CAL/ELB/06-11-26/034',firstOperator:'MONU KUMAR',firstOperatorCaliberId:'CMPL6734'}}};
 assert.deepEqual(conversionFields(relief),[
  ['Relief card of','CAL/ELB/06-11-26/034 (first operator MONU KUMAR)'],
  ['Converted','05 Dec 2026, 15:30 IST by mohitchadda'],
 ]);
 assert.deepEqual(conversionFields({employeeName:'MONU KUMAR'}),[]);
 assert.deepEqual(conversionFields(),[]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {secondOperatorEntryIssue,secondOperatorOf,cardOperatorsLabel,secondOperatorFields,secondOperatorNote,RELIEF_CARD_HINT} from '../shared/one-elb-card-per-person.mjs';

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

test('shared ELB Manual entries show both operators and one shared HMR total',()=>{
 const data={employeeName:'FIRST',operatorSplit:{mode:'shared',secondOperatorId:8,secondOperatorName:'SECOND',secondOperatorCaliberId:'CM-2',totalHours:6.5}};
 assert.equal(cardOperatorsLabel(data),'FIRST + SECOND (second operator)');
 assert.deepEqual(secondOperatorFields(data).slice(0,2),[['Second operator','SECOND · CM-2'],['Shared card hours',6.5]]);
});

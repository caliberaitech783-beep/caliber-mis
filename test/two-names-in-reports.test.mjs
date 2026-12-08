// "If 2 drivers are in the same vehicle then both names should be show on the report" (owner, 8 Dec 2026).
// Two drivers on one vehicle have a card each; an old ELB (5 Nov to 4 Dec 2026) can hold both operators on one card.
import test from 'node:test';
import assert from 'node:assert/strict';
import {normalise,buildOperationReport} from '../src/operations-report-model.mjs';
import {operationsStepRecords} from '../server/services/operations-day-store.mjs';
import {cardCaliberIdsLabel} from '../shared/one-elb-card-per-person.mjs';

const card=(id,type,extra={})=>({id,book_no:'B'+id,book_type:type,data:{bookDate:'2026-11-06',location:'Sasti OC',shiftName:'Shift A',shiftId:'1',assetId:type==='vehicle'?'1':'2',door:type==='vehicle'?'V38':'SM1',
 caliberId:'CMPL1',employeeName:'FIRST PERSON',employeeId:'1',openingHmr:10,closingHmr:16,shiftHours:8,trips:[],...extra}});
const split={secondOperatorId:2,secondOperatorName:'SECOND PERSON',secondOperatorCaliberId:'CMPL2',handoverHmr:13,firstHours:3,secondHours:3};
const named=(report,column)=>report.rows.map(row=>row[report.columns.indexOf(column)]);
const FILTERS={from:'2026-11-06',to:'2026-11-06',site:'',shift:'',asset:'',employee:'',workOrder:''};

test('an old two-operator ELB names both people in the Operations reports, also from the cut-down step records',()=>{
 const rows=[card(1,'equipment',{operatorSplit:split})];
 for(const records of [normalise(rows),normalise(operationsStepRecords(rows))]){
  const register=buildOperationReport('equipment',records,{filters:FILTERS});
  assert.deepEqual(named(register,'Employee'),['FIRST PERSON + SECOND PERSON (second operator)']);
  assert.deepEqual(named(register,'Caliber ID'),['CMPL1 + CMPL2']);
  const fleet=buildOperationReport('utilisation',records,{filters:FILTERS});
  assert.deepEqual(named(fleet,'Employee'),['FIRST PERSON, SECOND PERSON']);
  assert.deepEqual(named(fleet,'Caliber ID'),['CMPL1, CMPL2']);
  assert.equal(fleet.rows[0][fleet.columns.length-6],1,'the card is still counted once');
 }
});

test('two drivers on one vehicle, each with a card, are both named',()=>{
 const records=normalise([card(1,'vehicle'),card(2,'vehicle',{caliberId:'CMPL2',employeeName:'SECOND PERSON',employeeId:'2'})]);
 const trips=buildOperationReport('vehicle-trips',records,{filters:FILTERS});
 assert.deepEqual(named(trips,'Employee'),['FIRST PERSON, SECOND PERSON']);
 assert.deepEqual(named(buildOperationReport('vehicle',records,{filters:FILTERS}),'Employee'),['FIRST PERSON','SECOND PERSON']);
});

test('a card of one person reads as it was saved',()=>{
 const register=buildOperationReport('equipment',normalise([card(1,'equipment')]),{filters:FILTERS});
 assert.deepEqual(named(register,'Employee'),['FIRST PERSON']);
 assert.deepEqual(named(register,'Caliber ID'),['CMPL1']);
 assert.equal(cardCaliberIdsLabel({caliberId:'CMPL1'}),'CMPL1');
 assert.equal(cardCaliberIdsLabel({}),undefined);
});

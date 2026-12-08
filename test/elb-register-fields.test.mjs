import test from 'node:test';
import assert from 'node:assert/strict';
import {normalise,buildOperationReport} from '../src/operations-report-model.mjs';
import {operationsStepRecord,OPERATIONS_RECORD_FIELDS} from '../server/services/operations-day-store.mjs';
const card=(data={},kind='equipment')=>({id:537,book_no:'CAL/ELB/30-11-26/537',book_type:kind,data:{bookDate:'2026-11-30',location:'Jayant OC',openingHmr:20570,closingHmr:20575,fleetTrips:27,totalTrips:0,completedTrips:0,remark:'',statusReason:'Waiting for loading',...data}});
test('ELB register reads fleet trips and status remarks from full and stored records',()=>{
 const source=card();
 for(const record of [source,operationsStepRecord(source)]){
  const row=buildOperationReport('equipment',normalise([record])).rows[0];
  assert.deepEqual(row.slice(-3),[5,27,'Waiting for loading']);
 }
 assert.ok(OPERATIONS_RECORD_FIELDS.includes('fleetTrips'));
 assert.ok(OPERATIONS_RECORD_FIELDS.includes('statusReason'));
});
test('ELB preserves explicit zero trips and typed remarks, with legacy trip fallback',()=>{
 assert.equal(normalise([card({fleetTrips:0,totalTrips:9,remark:'Operator note'})])[0].tripsTotal,0);
 assert.equal(normalise([card({remark:'Operator note'})])[0].remark,'Operator note');
 assert.equal(normalise([card({fleetTrips:undefined,completedTrips:undefined,totalTrips:9})])[0].tripsTotal,9);
 assert.equal(normalise([card({remark:'  '})])[0].remark,'Waiting for loading');
});
test('vehicle completion and remarks keep their existing meaning',()=>{
 const source=card({completedTrips:3,remark:'Driver note'},'vehicle');
 for(const record of [source,operationsStepRecord(source)]){
  const row=normalise([record])[0];assert.equal(row.tripsTotal,3);assert.equal(row.remark,'Driver note');
 }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {VLB_TRIP_HANDOVER_SCHEMA} from '../server/rules/vlb-trip-handover-schema.mjs';
test('open-trip lookup has an index on location and door',()=>{
 assert.match(VLB_TRIP_HANDOVER_SCHEMA,/mis_log_books_vlb_handover_door[\s\S]*mis_vlb_has_handover_trip\(data\)/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {savedCardMessage} from '../src/meter-continuity-warning.mjs';

test('the save message carries any November meter warning',()=>{
 assert.equal(savedCardMessage({book_no:'VLB/1',data:{}}),'VLB/1 saved successfully.');
 assert.equal(savedCardMessage({book_no:'VLB/2',data:{meterContinuityWarnings:[{message:'Saved with a warning (November card): Opening KMR 39704 ...'}]}}),
  'VLB/2 saved successfully. Saved with a warning (November card): Opening KMR 39704 ...');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {loadEquipmentAliases} from '../shared/equipment-aliases.mjs';

test('alias table checks are asked side by side and answers are unchanged',async()=>{
 const asked=[];let open=0,maxOpen=0;
 const pool={async query(sql){asked.push(sql);if(/to_regclass/.test(sql)){open++;maxOpen=Math.max(maxOpen,open);await new Promise(r=>setTimeout(r,5));open--;return {rows:[{present:true}]};}return {rows:[{id:1,status:'active'}]};}};
 const rows=await loadEquipmentAliases(pool);
 assert.equal(maxOpen,2);
 assert.equal(rows.length,1);
 assert.match(asked.at(-1),/pulse_master_links/);
 const none=await loadEquipmentAliases({async query(){return {rows:[{present:false}]};}});
 assert.deepEqual(none,[]);
});

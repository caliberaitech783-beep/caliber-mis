import test from 'node:test';
import assert from 'node:assert/strict';
import {loadEquipmentAliases} from '../shared/equipment-aliases.mjs';

test('a table once seen is not asked about again, an absent one is',async()=>{
 let asked=0,present=false;
 const pool={query:async sql=>{if(sql.includes('to_regclass')){asked++;return {rows:[{present}]};}return {rows:[]};}};
 assert.deepEqual(await loadEquipmentAliases(pool),[]);
 assert.equal(asked,1);
 present=true;
 await loadEquipmentAliases(pool);
 assert.equal(asked,3);
 await loadEquipmentAliases(pool);
 await loadEquipmentAliases(pool);
 assert.equal(asked,3);
});

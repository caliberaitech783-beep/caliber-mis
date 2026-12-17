import test from 'node:test';
import assert from 'node:assert/strict';
import {configureStagingCapacity} from '../scripts/configure-staging-capacity.mjs';
test('staging gets a sticky four-connection budget without writing production settings',()=>{
 const calls=[];let sticky=false;
 const az=args=>{calls.push(args);if(args.includes('set')){sticky=true;assert.equal(args[args.indexOf('--slot')+1],'staging');assert.ok(args.includes('--slot-settings'));assert.ok(args.includes('MIS_DATABASE_POOL_MAX=4'));return '';}
 return JSON.stringify([{name:'MIS_DATABASE_POOL_MAX',value:args.includes('--slot')?'4':'30',slotSetting:sticky}]);};
 configureStagingCapacity({slot:'staging',az});assert.equal(calls.filter(c=>c.includes('set')).length,1);
 assert.throws(()=>configureStagingCapacity({slot:'production',az}),/non-production/);
 assert.throws(()=>configureStagingCapacity({slot:'staging',az:args=>args.includes('set')?'':JSON.stringify([{value:args.includes('--slot')?'30':'30',slotSetting:false}])}),/slot-specific/);
});

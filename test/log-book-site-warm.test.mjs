import test from 'node:test';
import assert from 'node:assert/strict';
import {createLogBookSiteCache} from '../shared/log-book-access.mjs';

test('warm reads the site list once so the first caller does not run its own read',async()=>{
 let pooled=0,own=0;
 const pool={query:async()=>{pooled++;return {rows:[{site:'A'}]};}};
 const permitted=createLogBookSiteCache({pool,trusted:fn=>fn()});
 permitted.warm();permitted.warm();
 await new Promise(r=>setTimeout(r,10));
 const client={query:async()=>{own++;return {rows:[{site:'A'}]};}};
 await permitted(client,{sites:['A']});
 assert.equal(pooled,1);
 assert.equal(own,0);
});

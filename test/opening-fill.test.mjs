import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openingFills} from '../shared/opening-fill.mjs';

test('a blank opening is filled with the previous closing',()=>{
 const result=openingFills({openingHmr:{value:100},openingKmr:{value:2500.5}},{openingHmr:'',openingKmr:''},{});
 assert.deepEqual(result.write,{openingHmr:'100',openingKmr:'2500.5'});
 assert.deepEqual(result.filled,{openingHmr:'100',openingKmr:'2500.5'});
});

test('another door number replaces the opening filled for the first door',()=>{
 const first=openingFills({openingHmr:{value:100}},{openingHmr:''},{});
 const second=openingFills({openingHmr:{value:740}},{openingHmr:'100'},first.filled);
 assert.deepEqual(second.write,{openingHmr:'740'});
 assert.deepEqual(second.filled,{openingHmr:'740'});
});

test('a door number with no earlier card empties the opening filled for the first door',()=>{
 const second=openingFills({},{openingHmr:'100',openingKmr:'2500.500'},{openingHmr:'100',openingKmr:'2500.5'});
 assert.deepEqual(second.write,{openingHmr:'',openingKmr:''});
 assert.deepEqual(second.filled,{});
});

test('an opening the user typed is left alone',()=>{
 const second=openingFills({openingHmr:{value:740}},{openingHmr:'101'},{openingHmr:'100'});
 assert.deepEqual(second.write,{});
 assert.deepEqual(second.filled,{});
 assert.deepEqual(openingFills({openingHmr:{value:740}},{openingHmr:'55'},{}).write,{});
});

test('the same previous closing writes nothing again',()=>{
 const second=openingFills({openingHmr:{value:100}},{openingHmr:'100'},{openingHmr:'100'});
 assert.deepEqual(second.write,{});
 assert.deepEqual(second.filled,{openingHmr:'100'});
});

test('the manual screens fill openings through openingFills',()=>{
 const source=readFileSync(new URL('../src/previous-readings.jsx',import.meta.url),'utf8');
 assert.match(source,/openingFills\(result\.previous,values,filled\.current\)/);
});

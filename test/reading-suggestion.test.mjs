// "MIS Discussion Points & Solutions", Sl. No. 3 (7 Dec 2026): KMR / HMR read wrongly from the card (last digit taken
// as decimal, leading digit dropped). The reading the same digits give, once they meet the previous card's closing,
// is offered with one button; nothing is changed by itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readingSuggestion,SUGGEST_TOLERANCE,SUGGEST_RUN_LIMIT} from '../shared/reading-suggestion.mjs';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');

test('Dhoptala, trip card 233: the last digit taken as a decimal',()=>{
 const found=readingSuggestion({meter:'Kmr',opening:'32136.7',closing:'32143.5',previousClosing:'321367'});
 assert.deepEqual(found,{opening:'321367',closing:'321435',how:'the decimal point moved'});
 // within the 2 km the continuity rule allows
 assert.equal(readingSuggestion({meter:'Kmr',opening:'32136.7',closing:'32143.5',previousClosing:321366}).opening,'321367');
});

test('Dudhichua West, V633: the leading digit dropped',()=>{
 const found=readingSuggestion({meter:'Kmr',opening:'12126.7',closing:'12136.5',previousClosing:'112126.7'});
 assert.deepEqual(found,{opening:'112126.7',closing:'112136.5',how:'the leading 1 of the previous closing put back'});
});

test('both together, and HMR',()=>{
 assert.deepEqual(readingSuggestion({meter:'Kmr',opening:'2136.7',closing:'2143.5',previousClosing:'321367'}),{opening:'321367',closing:'321435',how:'the leading 3 of the previous closing put back and the decimal point moved'});
 // HMR must be the same reading
 assert.deepEqual(readingSuggestion({meter:'Hmr',opening:'1987.0',closing:'1988.6',previousClosing:'19870'}),{opening:'19870',closing:'19886',how:'the decimal point moved'});
 assert.equal(readingSuggestion({meter:'Hmr',opening:'1988.0',closing:'1988.6',previousClosing:'19870'}),null,'HMR 19880 is not 19870');
});

test('the closing is left alone when it already makes a sensible run',()=>{
 assert.deepEqual(readingSuggestion({meter:'Kmr',opening:'32136.7',closing:'321435',previousClosing:'321367'}),{opening:'321367',closing:null,how:'the decimal point moved'});
 assert.deepEqual(readingSuggestion({meter:'Kmr',opening:'32136.7',closing:'',previousClosing:'321367'}),{opening:'321367',closing:null,how:'the decimal point moved'});
 // a closing the same change cannot make sensible is not touched
 assert.equal(readingSuggestion({meter:'Kmr',opening:'32136.7',closing:'9',previousClosing:'321367'}).closing,null);
});

test('nothing is offered without the anchor or when the digits do not meet it',()=>{
 assert.equal(readingSuggestion({meter:'Kmr',opening:'321367',closing:'321435',previousClosing:'321367'}),null,'the reading continues');
 assert.equal(readingSuggestion({meter:'Kmr',opening:'321368',closing:'321435',previousClosing:'321367'}),null,'within 2 km');
 assert.equal(readingSuggestion({meter:'Kmr',opening:'32136.7',closing:'32143.5',previousClosing:''}),null,'no previous card');
 assert.equal(readingSuggestion({meter:'Kmr',opening:'32136.7',closing:'32143.5',previousClosing:'400000'}),null,'other digits');
 assert.equal(readingSuggestion({meter:'Kmr',opening:'321467',closing:'321535',previousClosing:'321367'}),null,'a real difference of 100 km is for the reason list');
 assert.equal(readingSuggestion({meter:'Kmr',opening:'-5',closing:'3',previousClosing:'321367'}),null);
 assert.equal(readingSuggestion({meter:'Trips',opening:'1',previousClosing:'10'}),null);
 assert.deepEqual({...SUGGEST_TOLERANCE},{Hmr:0,Kmr:2});assert.deepEqual({...SUGGEST_RUN_LIMIT},{Hmr:24,Kmr:250});
});

test('the Previous readings panel offers it with one button, on the manual forms and the scan review',()=>{
 const panel=read('src/previous-readings.jsx');
 assert.match(panel,/readingSuggestion\(\{meter:meter\.opening\.slice\(7\),opening:own,closing:values\[meter\.closing\],previousClosing:previous\.value\}\)/);
 assert.match(panel,/Possibly read wrongly from the card/);
 assert.match(panel,/onUse\(meter\.opening,read\.opening\);if\(read\.closing\)onUse\(meter\.closing,read\.closing\);/);
 assert.match(read('src/meter-gap-scan.jsx'),/<PreviousReadings result=\{result\}/);
});

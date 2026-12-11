import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {savedReadingJump} from '../shared/reading-jump.mjs';

const card=(bookNo,openingKmr,closingKmr,openingHmr,closingHmr)=>({bookNo,readings:{openingKmr,closingKmr,openingHmr,closingHmr}});
// Jayant OC, V793, as the panel showed it on 11 Dec 2026.
const cards=[card('S1/3358',99166.6,99279.2,2950,2956),card('S3/889',99104.2,99166.6,2944,2950),card('S2/753',48973.5,49104.2,2936,2944)];

test('the card in hand continues from before a jump in the saved readings: the saved card is named',()=>{
 const jump=savedReadingJump({meter:'Kmr',opening:'49279.2',cards});
 assert.equal(jump.card.bookNo,'S3/889');
 assert.equal(jump.before.bookNo,'S2/753');
 assert.deepEqual([jump.from,jump.to],[49104.2,99104.2]);
});

test('nothing is said without that proof',()=>{
 assert.equal(savedReadingJump({meter:'Kmr',opening:'99279.2',cards}),null,'the opening continues');
 assert.equal(savedReadingJump({meter:'Kmr',opening:'39279.2',cards}),null,'the figures before the jump do not lead to it');
 assert.equal(savedReadingJump({meter:'Hmr',opening:'2957',cards}),null,'a difference within the limit');
 assert.equal(savedReadingJump({meter:'Kmr',opening:'49279.2',cards:cards.slice(0,1)}),null,'one saved card');
 assert.equal(savedReadingJump({meter:'Kmr',opening:'49279.2',cards:[cards[0],card('x','','',2944,2950),cards[2]]}),null,'a blank reading');
 assert.equal(savedReadingJump({meter:'Kmr',opening:'',cards}),null);
});

test('the panel offers no button that would copy the wrong saved reading',()=>{
 const view=readFileSync(new URL('../src/previous-readings.jsx',import.meta.url),'utf8');
 assert.ok(view.includes('{!match&&!jump&&!disabled&&<button'));
 assert.ok(view.includes('||jump?null:readingSuggestion('));
});

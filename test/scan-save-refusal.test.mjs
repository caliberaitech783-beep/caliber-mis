import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// A refused Save & next card (a repeat of a saved card) was said only in the
// banner at the top of the page, out of sight of the button, while the line
// beside the button still read "All required values are complete".
const source=readFileSync(new URL('../src/bulk-card-scanning.jsx',import.meta.url),'utf8');

test('a refused save is said beside the Save button',()=>{
 assert.match(source,/<div className="scan-actions scan-entry-footer">\{error&&!dirty&&<p className="scan-error scan-save-refusal">\{scanScreenErrorText\(error\)\}<\/p>\}/);
});

test('the card is not called complete while its save stands refused',()=>{
 assert.match(source,/!\(error&&!dirty\)&&<p className="scan-success" role="status">All required values are complete\./);
});

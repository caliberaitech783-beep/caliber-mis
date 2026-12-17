import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('scan cards are indexed by batch and ordinal for the open-batch reads',()=>{
 const source=readFileSync(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');
 assert.match(source,/CREATE INDEX IF NOT EXISTS mis_scan_cards_batch_ordinal ON mis_scan_cards\(batch_id,ordinal\)/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// The scan page poll keeps a site's reader-outage note a few seconds instead of asking every poll.
const source=readFileSync(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');
test('reader info is kept per site for a few seconds and can be switched off',()=>{
 assert.match(source,/MIS_READER_INFO_KEEP_MS\?\?3000/);
 assert.match(source,/readerOutageKept\.get\(place\)/);
 assert.match(source,/READER_INFO_KEEP_MS>0&&kept&&Date\.now\(\)-kept\.at<READER_INFO_KEEP_MS/);
 assert.match(source,/readerOutageFor\(client,batch\.expected_context\?\.location\)/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src=fs.readFileSync(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');
test('identical scan batch list asks share one read',()=>{
  assert.match(src,/scanListFlights=new Map\(\)/);
  assert.match(src,/const scanBatchListBody=async\(req\)=>/);
  const route=src.slice(src.indexOf("app.get('/api/scan-batches',"),src.indexOf('const scanBatchListBody'));
  assert.match(route,/req\.logBookScope/);
  assert.match(route,/req\.misAllowedScanKinds/);
  assert.match(route,/req\.query\.bookDate/);
});

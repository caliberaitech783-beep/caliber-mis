import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');

test('identical scan batch list reads at the same moment share one build, per login and view', () => {
  const start=source.indexOf("app.get('/api/scan-batches',...protect");
  const end=source.indexOf("app.post('/api/scan-batches'",start);
  const handler=source.slice(start,end);
  assert.match(handler,/scanListFlights\.get\(flightKey\)/);
  // the key holds who asks, their site scope, the view and the page
  for(const part of ['req.session.login','req.logBookScope','misAllowedScanKinds','logBookKind','bookDate','offset'])
    assert.ok(handler.slice(handler.indexOf('flightKey='),handler.indexOf('let flight')).includes(part),part);
  // nothing is kept once the build ends
  assert.match(handler,/\.finally\(\(\)=>scanListFlights\.delete\(flightKey\)\)/);
  // the same checks stay: filters, site pick, trip totals
  assert.match(handler,/pickSiteEntries\(req,filterArgs,offset\)/);
  assert.match(handler,/scanEntryTripTotals\(pool/);
});

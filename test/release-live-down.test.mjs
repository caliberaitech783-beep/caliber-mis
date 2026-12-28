import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const release=readFileSync(new URL('../.github/workflows/main_caliber-mis-783.yml',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const step=name=>{const at=release.indexOf('      - name: '+name+'\n');assert.ok(at>=0,name);const end=release.indexOf('\n      - name: ',at+1);return release.slice(at,end<0?undefined:end)};

test('a release still ships when Pulse-II is not answering',()=>{
 const note=step('Note the version Pulse-II serves before this release');
 assert.match(note,/for attempt in 1 2 3 4 5 6; do/);
 assert.match(note,/if \[ -z "\$PREVIOUS_COMMIT" \]; then\n\s+echo "LIVE_DOWN=true" >> "\$GITHUB_ENV"/);
 // Only the three steps that need a live answer are skipped.
 const skipped=release.split('\n      - name: ').filter(part=>part.includes("env.LIVE_DOWN != 'true'")).map(part=>part.split('\n')[0]);
 assert.deepEqual(skipped,['Compare isolated shift against the live revision','Require production connection headroom before warmup','Recheck database headroom after sync']);
 for(const name of ['Wait until the staging slot serves the release','Swap the release into production','Verify Pulse-II release health','Verify recovery after old instance drains'])assert.doesNotMatch(step(name),/LIVE_DOWN/);
});

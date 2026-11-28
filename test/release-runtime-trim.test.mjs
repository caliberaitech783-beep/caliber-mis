import test from 'node:test';
import assert from 'node:assert/strict';
import {access, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {UNUSED_PATHS, devPackagePaths, trimReleaseRuntime} from '../scripts/trim-release-runtime.mjs';

const root = new URL('..', import.meta.url);
const read = file => readFile(new URL(file, root), 'utf8').then(text => text.replace(/\r\n/g, '\n'));
const exists = file => access(file).then(() => true, () => false);

async function sources(directory) {
 const found = [];
 for (const entry of await readdir(new URL(directory, root), {withFileTypes: true, recursive: true})) {
  if (entry.isFile() && /\.(?:mjs|js|cjs)$/.test(entry.name)) found.push(path.join(entry.parentPath ?? entry.path, entry.name));
 }
 return found;
}

test('only lockfile packages marked dev are left out, never one the server needs', async () => {
 const lock = JSON.parse(await read('package-lock.json'));
 const dev = devPackagePaths(lock);
 assert.ok(dev.includes('node_modules/embedded-postgres'));
 assert.ok(dev.includes('node_modules/@electric-sql/pglite'));
 for (const name of Object.keys(JSON.parse(await read('package.json')).dependencies)) {
  assert.ok(!dev.includes('node_modules/' + name), name + ' is a runtime dependency');
 }
 assert.deepEqual(devPackagePaths({packages: {'': {dev: true}, 'node_modules/a': {dev: true}, 'node_modules/b': {devOptional: true}, 'node_modules/../x': {dev: true}}}), ['node_modules/a']);
});

test('the server never imports a test-only package', async () => {
 const lock = JSON.parse(await read('package-lock.json'));
 const names = devPackagePaths(lock).map(key => key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length));
 const files = [fileURLToPath(new URL('server.mjs', root)), ...await sources('server/'), ...await sources('shared/'), ...await sources('public/')];
 for (const file of files) {
  const text = await readFile(file, 'utf8');
  for (const name of names) {
   const quoted = name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
   assert.doesNotMatch(text, new RegExp(`(?:from\\s*|import\\s*\\(\\s*|require\\s*\\(\\s*)['"]${quoted}(?:/[^'"]*)?['"]`), file + ' imports ' + name);
  }
 }
});

test('the server serves the built copy of downloads and user guides, never the raw public folders', async () => {
 const server = await read('server.mjs');
 assert.match(server, /app\.use\(express\.static\(staticRoot===root\?path\.join\(root,'public'\):staticRoot\)\)/);
 for (const file of [fileURLToPath(new URL('server.mjs', root)), ...await sources('server/'), ...await sources('shared/')]) {
  const text = await readFile(file, 'utf8');
  assert.doesNotMatch(text, /public['"\/,\s]+(?:downloads|user-guides)\b/, file);
 }
 assert.deepEqual(UNUSED_PATHS, ['public/downloads', 'public/user-guides', 'test']);
});

test('trimming removes only the listed paths of the staged copy and refuses any other folder', async t => {
 const base = await mkdtemp(path.join(os.tmpdir(), 'mis-trim-'));
 t.after(() => rm(base, {recursive: true, force: true}));
 const runtime = path.join(base, 'pulse-runtime');
 const files = ['server.mjs', 'public/downloads/x.zip', 'public/user-guides/a.mp4', 'public/pulse-logo.png', 'test/a.test.mjs',
  'dist/downloads/x.zip', 'node_modules/embedded-postgres/index.js', 'node_modules/express/index.js', 'node_modules/.bin/keep'];
 for (const file of files) { await mkdir(path.dirname(path.join(runtime, file)), {recursive: true}); await writeFile(path.join(runtime, file), file); }
 await writeFile(path.join(runtime, 'package-lock.json'), JSON.stringify({packages: {'': {}, 'node_modules/embedded-postgres': {dev: true}, 'node_modules/express': {}}}));
 let linked = true;
 try { await symlink('../embedded-postgres/index.js', path.join(runtime, 'node_modules/.bin/pg-dev')); } catch { linked = false; }
 const saved = process.env.RUNNER_TEMP; delete process.env.RUNNER_TEMP;
 t.after(() => { if (saved !== undefined) process.env.RUNNER_TEMP = saved; });
 const result = await trimReleaseRuntime(runtime);
 assert.deepEqual(result.removed, ['public/downloads', 'public/user-guides', 'test', 'node_modules/embedded-postgres']);
 for (const kept of ['server.mjs', 'public/pulse-logo.png', 'dist/downloads/x.zip', 'node_modules/express/index.js', 'node_modules/.bin/keep']) assert.ok(await exists(path.join(runtime, kept)), kept);
 for (const gone of ['public/downloads', 'public/user-guides', 'test', 'node_modules/embedded-postgres']) assert.equal(await exists(path.join(runtime, gone)), false, gone);
 if (linked) { assert.equal(result.links, 1); assert.equal(await exists(path.join(runtime, 'node_modules/.bin/pg-dev')), false); }
 await mkdir(path.join(base, 'checkout'));
 await assert.rejects(trimReleaseRuntime(path.join(base, 'checkout')), /Only the staged release copy/);
 process.env.RUNNER_TEMP = path.join(base, 'elsewhere');
 await assert.rejects(trimReleaseRuntime(runtime), /Only the staged release copy/);
});

test('the release trims and checks the staged copy, packs it inside the 90 second settle after the slot starts', async () => {
 const workflow = await read('.github/workflows/main_caliber-mis-783.yml');
 const release = workflow.slice(workflow.indexOf('  release:'));
 const order = ["rsync -a --exclude='/.git' ./ \"$RUNNER_TEMP/pulse-runtime/\"", 'Leave out files the server never reads', 'Verify the trimmed runtime starts',
  'Start the staging slot', 'Pack the release', 'Deploy to the staging slot', 'Swap the release into production'].map(text => release.indexOf('- name: ' + text) >= 0 ? release.indexOf('- name: ' + text) : release.indexOf(text));
 assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), JSON.stringify(order));
 assert.match(release, /run: node scripts\/trim-release-runtime\.mjs "\$RUNNER_TEMP\/pulse-runtime"/);
 const check = release.slice(release.indexOf('- name: Verify the trimmed runtime starts'), release.indexOf('- name: Enable staging container logs'));
 assert.match(check, /working-directory: \$\{\{ runner\.temp \}\}\/pulse-runtime/);
 assert.match(check, /node scripts\/verify-server-start\.mjs/);
 assert.match(check, /RELEASE_CHECK_DATABASE_URL: postgres:\/\/release_check/);
 const start = release.slice(release.indexOf('- name: Start the staging slot'), release.indexOf('- name: Pack the release'));
 assert.match(start, /SLOT_STARTED_AT=\$\(date \+%s\)" >> "\$GITHUB_ENV"/);
 const pack = release.slice(release.indexOf('- name: Pack the release'), release.indexOf('- name: Refresh Azure sign-in before staging upload'));
 assert.match(pack, /zip -qry "\$RUNNER_TEMP\/pulse-runtime\.zip" \./);
 const deploy = release.slice(release.indexOf('- name: Deploy to the staging slot'), release.indexOf('- name: Wait until the staging slot serves the release'));
 assert.match(deploy, /wait_s=\$\(\( started \+ 90 - \$\(date \+%s\) \)\)/);
 assert.doesNotMatch(deploy, /zip -qry/, 'the package is made while the slot settles, not in the upload step');
 assert.doesNotMatch(deploy, /\n\s+sleep 90\n/);
 // A pack that fails after the slot started still stops the slot.
 assert.match(release, /- name: Stop staging if validation failed before the swap\n\s+if: failure\(\) && steps\.start-slot\.outcome == 'success' && steps\.swap-slot\.outcome == 'skipped'/);
});

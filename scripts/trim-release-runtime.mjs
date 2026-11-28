import {lstat, readFile, readdir, readlink, rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// The staged copy of the checkout (rsync of ./ into $RUNNER_TEMP/pulse-runtime) is zipped and unpacked on
// Azure file by file, so every file the server never reads costs release time (28 Nov 2026: about 7 minutes
// of unpacking). This removes from that copy only, never from the checkout or a server:
//  - the raw public/downloads and public/user-guides folders: the build copies public/ into dist/, and the
//    server serves dist/ (server.mjs, express.static(staticRoot)), so these 258 MB went up twice;
//  - test/, which only the checks before the release run;
//  - packages package-lock.json marks "dev": true (embedded-postgres with its Postgres binaries, pglite):
//    they are needed only by tests and local tools, and the server never imports them
//    (test/release-runtime-trim.test.mjs checks that), plus node_modules/.bin links into them.
export const UNUSED_PATHS = ['public/downloads', 'public/user-guides', 'test'];

export function devPackagePaths(lock) {
 return Object.entries(lock?.packages ?? {})
  .filter(([key, entry]) => key.startsWith('node_modules/') && entry?.dev === true)
  .map(([key]) => key)
  .filter(key => !key.split('/').some(part => part === '..' || part === '.'));
}

export async function trimReleaseRuntime(runtime) {
 const root = path.resolve(runtime);
 const temp = process.env.RUNNER_TEMP ? path.resolve(process.env.RUNNER_TEMP) : '';
 if (path.basename(root) !== 'pulse-runtime' || (temp && path.dirname(root) !== temp)) {
  throw Error('Only the staged release copy ($RUNNER_TEMP/pulse-runtime) can be trimmed, not ' + root);
 }
 const lock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'));
 const devPaths = devPackagePaths(lock);
 const removed = [];
 for (const relative of [...UNUSED_PATHS, ...devPaths]) {
  const target = path.join(root, relative);
  if (!target.startsWith(root + path.sep)) continue;
  try { await lstat(target); } catch { continue; }
  await rm(target, {recursive: true, force: true});
  removed.push(relative);
 }
 // A command link of a removed package would point at nothing on the server.
 const bin = path.join(root, 'node_modules', '.bin');
 const gone = devPaths.map(relative => path.join(root, relative) + path.sep);
 let links = 0;
 for (const name of await readdir(bin).catch(() => [])) {
  const link = path.join(bin, name);
  let target;
  try { target = path.resolve(bin, await readlink(link)); } catch { continue; }
  if (gone.some(prefix => (target + path.sep).startsWith(prefix))) { await rm(link, {force: true}); links++; }
 }
 return {removed, links};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
 const {removed, links} = await trimReleaseRuntime(process.argv[2] || '');
 console.log('Left out of the release package: ' + (removed.join(', ') || 'nothing') + (links ? '; ' + links + ' command links of test-only packages' : '') + '.');
}

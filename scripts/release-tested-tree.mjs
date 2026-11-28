import {execFileSync} from 'node:child_process';
import {appendFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// A Telegram-approved release used to run the whole test suite again (about 5 minutes) on code the pull
// request's checks had just passed. When the pull request checks ("MIS validation", .github/workflows/ci.yml)
// passed on exactly the files being released, the release reuses that result: the checks record the Git
// tree they tested as an artifact named tested-tree-<tree> (job "Record the code these checks passed").
// A tree is the exact content of every file, so the same tree means the same code; any other pull request
// merged in between gives another tree and the full tests run as before.
// Only a finished, successful pull_request run of ci.yml from a branch of this repository counts (never a
// fork). Any doubt, error or missing record answers "not tested", which keeps the full tests.
export const ARTIFACT_PREFIX = 'tested-tree-';
export const CHECKS_WORKFLOW = '.github/workflows/ci.yml';

export async function findTestedRun({tree, repository, api}) {
 if (!/^[0-9a-f]{40}$/.test(tree || '') || !/^[\w.-]+\/[\w.-]+$/.test(repository || '')) return null;
 const listed = await api(`/repos/${repository}/actions/artifacts?name=${ARTIFACT_PREFIX}${tree}&per_page=30`);
 for (const artifact of listed?.artifacts ?? []) {
  if (artifact?.name !== ARTIFACT_PREFIX + tree || artifact.expired) continue;
  const runRef = artifact.workflow_run;
  if (!runRef?.id || runRef.repository_id !== runRef.head_repository_id) continue;
  const run = await api(`/repos/${repository}/actions/runs/${runRef.id}`);
  if (run?.path === CHECKS_WORKFLOW && run.event === 'pull_request' && run.status === 'completed' && run.conclusion === 'success'
   && run.repository?.id === run.head_repository?.id) return run;
 }
 return null;
}

async function main() {
 const token = process.env.GH_TOKEN || '';
 const repository = process.env.GITHUB_REPOSITORY || '';
 const output = process.env.GITHUB_OUTPUT;
 let run = null;
 try {
  const tree = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], {encoding: 'utf8'}).trim();
  const api = async route => {
   const response = await fetch('https://api.github.com' + route, {
    headers: {Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'},
    signal: AbortSignal.timeout(20_000),
   });
   if (!response.ok) throw Error('GitHub answered ' + response.status + ' for ' + route.split('?')[0]);
   return response.json();
  };
  run = await findTestedRun({tree, repository, api});
  if (run) console.log('The pull request checks passed on exactly this code (' + run.html_url + '), so the full tests are not run again.');
  else console.log('No pull request checks passed on exactly this code (tree ' + tree + '); the full tests run.');
 } catch (error) {
  console.log('Could not read the pull request checks (' + error.message + '); the full tests run.');
  run = null;
 }
 if (output) await appendFile(output, 'tested=' + (run ? 'true' : 'false') + '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

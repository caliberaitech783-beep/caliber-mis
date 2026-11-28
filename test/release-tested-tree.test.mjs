import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ARTIFACT_PREFIX, CHECKS_WORKFLOW, findTestedRun} from '../scripts/release-tested-tree.mjs';

const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8').then(text => text.replace(/\r\n/g, '\n'));
const tree = 'a'.repeat(40);
const repository = 'owner/repo';
const goodRun = {id: 7, path: CHECKS_WORKFLOW, event: 'pull_request', status: 'completed', conclusion: 'success', repository: {id: 1}, head_repository: {id: 1}, html_url: 'https://github.com/owner/repo/actions/runs/7'};
const artifact = (over = {}) => ({name: ARTIFACT_PREFIX + tree, expired: false, workflow_run: {id: 7, repository_id: 1, head_repository_id: 1}, ...over});
const fakeApi = ({artifacts = [artifact()], run = goodRun} = {}) => {
 const asked = [];
 const api = async route => {
  asked.push(route);
  if (route.startsWith(`/repos/${repository}/actions/artifacts?`)) return {artifacts};
  if (route === `/repos/${repository}/actions/runs/7`) return run;
  throw Error('unexpected ' + route);
 };
 return {api, asked};
};

test('a successful pull request check of the same repository on exactly this tree is reused', async () => {
 const {api, asked} = fakeApi();
 assert.equal(await findTestedRun({tree, repository, api}), goodRun);
 assert.equal(asked[0], `/repos/${repository}/actions/artifacts?name=${ARTIFACT_PREFIX}${tree}&per_page=30`);
});

test('anything else keeps the full tests', async () => {
 const cases = [
  {artifacts: []},
  {artifacts: [artifact({name: ARTIFACT_PREFIX + 'b'.repeat(40)})]},
  {artifacts: [artifact({expired: true})]},
  {artifacts: [artifact({workflow_run: {id: 7, repository_id: 1, head_repository_id: 2}})]},
  {run: {...goodRun, head_repository: {id: 2}}},
  {run: {...goodRun, path: '.github/workflows/other.yml'}},
  {run: {...goodRun, event: 'workflow_dispatch'}},
  {run: {...goodRun, status: 'in_progress', conclusion: null}},
  {run: {...goodRun, conclusion: 'failure'}},
 ];
 for (const setup of cases) assert.equal(await findTestedRun({tree, repository, ...fakeApi(setup)}), null, JSON.stringify(setup));
 assert.equal(await findTestedRun({tree: 'not-a-tree', repository, ...fakeApi()}), null);
 assert.equal(await findTestedRun({tree, repository: 'bad repo', ...fakeApi()}), null);
});

test('the pull request checks build first, test, and then record the tree they passed', async () => {
 const ci = await read('.github/workflows/ci.yml');
 const build = ci.slice(ci.indexOf('  build:'), ci.indexOf('  logbook-layout:'));
 assert.ok(build.indexOf('run: npm run build') > 0 && build.indexOf('run: npm run build') < build.indexOf('run: npm test'), 'tests see the built UI, as the release tests do');
 const record = ci.slice(ci.indexOf('  record-tested-code:'));
 assert.match(record, /needs: \[build, logbook-layout\]/);
 assert.match(record, /if: github\.event_name == 'pull_request' && needs\.build\.result == 'success' && needs\.logbook-layout\.result == 'success'/);
 assert.match(record, /git rev-parse 'HEAD\^\{tree\}'/);
 assert.match(record, /name: tested-tree-\$\{\{ steps\.tree\.outputs\.tree \}\}/);
});

test('the release reuses the checks only in place of the full lane and the gate accepts it', async () => {
 const workflow = await read('.github/workflows/main_caliber-mis-783.yml');
 const plan = workflow.slice(workflow.indexOf('  plan:'), workflow.indexOf('  full_tests:'));
 assert.match(plan, /permissions:\n\s+contents: read\n[\s\S]*?actions: read\n/);
 assert.match(plan, /lane: \$\{\{ \(steps\.test-plan\.outputs\.lane == 'full' && steps\.tested\.outputs\.tested == 'true'\) && 'tested' \|\| steps\.test-plan\.outputs\.lane \}\}/);
 const step = plan.slice(plan.indexOf('Reuse the pull request checks of this exact code'));
 assert.match(step, /if: steps\.window\.outputs\.deploy == 'true' && steps\.test-plan\.outputs\.lane == 'full'/);
 assert.match(step, /GH_TOKEN: \$\{\{ github\.token \}\}\n\s+run: node scripts\/release-tested-tree\.mjs/);
 assert.ok(plan.indexOf('Select safe release test lane') < plan.indexOf('Reuse the pull request checks of this exact code'));
 const release = workflow.slice(workflow.indexOf('  release:'));
 assert.match(release, /- name: Run focused tests for approved UI\/report changes\n\s+if: steps\.test-plan\.outputs\.lane == 'fast'/, 'the tested lane runs no focused test list');
});

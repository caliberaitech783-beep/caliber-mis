import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {AUTOMATIONS} from '../server/rules/automation-catalogue.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

// 23 Dec 2026: the speed auto-fix (Fix it and Autopilot A35) was removed. In 11 days it opened 15 pull requests and
// none was merged. These checks fail if a part of it comes back without the rest.
const at=path=>new URL('../'+path,import.meta.url);
const text=path=>readFileSync(at(path),'utf8');

test('the speed fix agent, its workflow and its routes are gone',()=>{
 for(const path of ['.github/workflows/speed-fix-agent.yml','scripts/speed-fix-agent.mjs','server/routes/speed-fix.mjs','server/services/speed-fix-people.mjs','shared/speed-fix-steps.mjs'])
  assert.equal(existsSync(at(path)),false,path+' is back');
 assert.doesNotMatch(text('server.mjs'),/speed-fix|registerSpeedFix|speedFixAgentIdentity/);
 assert.equal(AUTOMATIONS.some(a=>a.key==='speed-fix'||a.code==='A35'),false,'A35 is back in the Automation Centre');
});

test('no change reaches the batch approval as approved without a tap',()=>{
 const approval=text('server/routes/batch-change-approval.mjs');
 assert.doesNotMatch(approval,/autopilot|verifyAgentIdentity/i);
});

test('the Speed report keeps its figures and has no Fix it',()=>{
 const screen=text('src/speed-report.jsx');
 assert.doesNotMatch(screen,/Fix it|speed-fix|AI fix|AI speed fixes/);
 assert.match(screen,/Speed report · every 2 hours/);
 assert.match(screen,/Hour by hour/);
 assert.doesNotMatch(text('src/automation-centre.jsx'),/Fix it people/);
});

test('an MIS administrator is refused the old Fix it addresses',()=>{
 const admin={role:'super',permissions:{separateMisCredentials:true,misDesktopAccess:['Users & employees','Dashboard']}};
 assert.equal(misRequestAllowed(admin,{method:'GET',path:'/api/automation-centre/health-report/people'}),true,'the session is an MIS administrator');
 for(const [method,path] of [['POST','/api/speed-fix/request'],['GET','/api/speed-fix/requests'],['GET','/api/automation-centre/speed-fix/people']])
  assert.equal(Boolean(misRequestAllowed(admin,{method,path,originalUrl:path,url:path,query:{},body:{}})),false,path);
});

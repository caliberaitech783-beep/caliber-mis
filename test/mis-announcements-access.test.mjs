// Announcements and an administrator's direct message reach MIS logins (owner, 7 Dec 2026: "Yes, fix it").
// Every login of Pulse-II is an MIS login, and a second list decides each of its requests (misRequestAllowed). The screen's
// message box reads /api/session-messages and /api/announcements/pending together; the list named only /api/announcements,
// so the second read was refused and the box showed nothing at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {inboxDismissPath} from '../server/rules/announcement.mjs';

const main=(await readFile(new URL('../src/main.jsx',import.meta.url),'utf8')).replace(/\r\n/g,'\n');
const server=(await readFile(new URL('../server.mjs',import.meta.url),'utf8')).replace(/\r\n/g,'\n');
const mis=(pages=['Dashboard'])=>({role:'super',login:'site.mis',permissions:{separateMisCredentials:true,adminLevel:'Admin',misDesktopAccess:pages,misMobileAccess:[]}});
const ask=(session,method,path)=>misRequestAllowed(session,{method,path,query:{},params:{}});
const siteLogin=mis(),noPages=mis([]),administrator=mis(['Dashboard','Users & employees']);

test('an MIS login reads the announcements it has not closed and its own direct messages', ()=>{
  for(const session of [siteLogin,noPages,administrator]){
    assert.equal(ask(session,'GET','/api/session-messages'),true);
    assert.equal(ask(session,'GET','/api/announcements/pending'),true);
    assert.equal(ask(session,'GET','/api/announcements/41/image'),true);
  }
  assert.equal(ask(siteLogin,'POST','/api/announcements/pending'),false);
  assert.equal(ask(siteLogin,'PATCH','/api/announcements/41/image'),false);
});

test('an MIS login closes an announcement and a direct message, and nothing else is opened by that', ()=>{
  for(const session of [siteLogin,noPages,administrator]){
    assert.equal(ask(session,'PATCH','/api/announcements/41/acknowledge'),true);
    assert.equal(ask(session,'PATCH','/api/session-messages/7/dismiss'),true);
  }
  assert.equal(ask(siteLogin,'GET','/api/announcements/41/acknowledge'),false);
  assert.equal(ask(siteLogin,'POST','/api/session-messages/7/dismiss'),false);
  // Only a number names an announcement or a message.
  for(const id of ['','x','41/../7','4a','1'.repeat(19)]){
    assert.equal(ask(siteLogin,'PATCH',`/api/announcements/${id}/acknowledge`),false,id);
    assert.equal(ask(siteLogin,'PATCH',`/api/session-messages/${id}/dismiss`),false,id);
    assert.equal(ask(siteLogin,'GET',`/api/announcements/${id}/image`),false,id);
  }
  // The history list has no button on the MIS screen: it stays closed. The administrators' list is not a site login's.
  assert.equal(ask(siteLogin,'GET','/api/announcements/history'),false);
  assert.equal(ask(siteLogin,'GET','/api/announcements'),false);
  assert.equal(ask(administrator,'GET','/api/announcements'),true);
});

test('a site MIS login sends nothing: no announcement, no withdrawal, no message to a session', ()=>{
  assert.equal(ask(siteLogin,'POST','/api/announcements'),false);
  assert.equal(ask(siteLogin,'PATCH','/api/announcements/41/withdraw'),false);
  assert.equal(ask(siteLogin,'POST','/api/user-sessions/0b1c2d3e-0000-4000-8000-000000000001/messages'),false);
  assert.equal(ask(siteLogin,'POST','/api/user-sessions/0b1c2d3e-0000-4000-8000-000000000001/assistance'),false);
});

test('every address the message box asks for is one an MIS login may ask', ()=>{
  const inbox=main.slice(main.indexOf('function SessionMessageInbox('),main.indexOf('function UserSessionsPage('));
  const reads=[...inbox.matchAll(/fetch\('(\/api\/[^']+)'/g)].map(match=>match[1]);
  assert.deepEqual(reads,['/api/session-messages','/api/announcements/pending']);
  for(const path of reads)assert.equal(ask(siteLogin,'GET',path),true,path);
  for(const item of [{kind:'announcement',id:41},{kind:'message',id:7}]){
    const path=inboxDismissPath(item);
    assert.match(inbox,new RegExp(path.replace(/\d+/,'\\$\\{encodeURIComponent\\(current\\.id\\)\\}').replace(/\//g,'\\/')),'the screen closes it at the address the rule names');
    assert.equal(ask(siteLogin,'PATCH',path),true,path);
  }
  const image=main.slice(main.indexOf('function AnnouncementImage('),main.indexOf('function AnnouncementComposer('));
  assert.match(image,/fetch\(`\/api\/announcements\/\$\{encodeURIComponent\(id\)\}\/image`/);
  // The routes behind them take any signed-in login and give it only its own.
  assert.match(server,/app\.get\('\/api\/announcements\/pending',requireSession,/);
  assert.match(server,/app\.get\('\/api\/announcements\/:announcementId\/image',requireSession,/);
  assert.match(server,/app\.patch\('\/api\/announcements\/:announcementId\/acknowledge',requireSession,/);
  assert.match(server,/app\.patch\('\/api\/session-messages\/:messageId\/dismiss',requireSession,/);
  assert.match(server,/WHERE id=\$1 AND target_session_public_id=\$2 AND dismissed_at IS NULL RETURNING id/);
});

test('an MIS screen does not ask for what an MIS login is always refused', ()=>{
  assert.equal(ask(siteLogin,'GET','/api/remote-assistance/current'),false);
  assert.equal(ask(siteLogin,'GET','/api/request-corrections/returned'),false);
  const services=main.slice(main.indexOf('const AppBackgroundServices = React.memo'),main.indexOf('(previous, next) => previous.session === next.session'));
  assert.match(services,/<SessionMessageInbox session=\{session\} \/>/,'the message box is on every screen');
  assert.match(services,/\{!session\?\.permissions\?\.separateMisCredentials&&<ReturnedCorrectionGate key=\{token\} token=\{token\} \/>\}/);
  assert.match(services,/\{!session\?\.permissions\?\.separateMisCredentials&&<RemoteAssistanceAgent session=\{session\} \/>\}/);
});

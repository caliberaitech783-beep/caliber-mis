import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {contentDeletionBlocked,enforceContentDeletionPolicy} from '../server/rules/content-deletion-policy.mjs';
test('legacy content deletions, purges, destructive restores and alternate C-Dir approvals fail closed',()=>{
 for(const [method,url]of [['DELETE','/api/saved-reports/1'],['DELETE','/api/masters/Equipment/1'],['DELETE','/api/backups/1'],['POST','/api/requests/bulk-delete'],['POST','/api/data-housekeeping/purge'],['POST','/api/log-retention/run'],['PUT','/api/log-retention'],['POST','/api/backups/import/restore'],['PATCH','/API/CDIR/deletion-requests/1/APPROVE/']])assert.equal(contentDeletionBlocked(method,url),true,method+' '+url);
 for(const [method,url]of [['GET','/api/scan-backups'],['POST','/api/scan-backups'],['POST','/api/log-book-deletions'],['POST','/api/log-book-deletions/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/otp'],['POST','/api/log-book-deletions/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/confirm'],['PATCH','/api/cdir/deletion-requests/1/reject']])assert.equal(contentDeletionBlocked(method,url),false,method+' '+url);
 for(const url of ['/api/salary/other-adjustments/delete','/api/salary/other-adjustments/delete-site']){
  assert.equal(contentDeletionBlocked('POST',url),false,'payroll adjustment deletion is intentionally exempt: '+url);
  assert.equal(contentDeletionBlocked('POST',url+'?site=Majri%20OC'),false,'query string does not change payroll exemption: '+url);
  assert.equal(contentDeletionBlocked('DELETE',url),true,'only the exact POST workflow is exempt: '+url);
 }
});
test('an actual legacy deletion handler never runs, even when approval-shaped headers are supplied',async()=>{
 const app=express();let invoked=false;app.use(enforceContentDeletionPolicy);app.delete('/api/saved-reports/:id',(_req,res)=>{invoked=true;res.sendStatus(204)});
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));try{const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/saved-reports/1',{method:'DELETE',headers:{'X-Deletion-Approved':'true','X-OTP':'123456'}});assert.equal(r.status,403);assert.equal(invoked,false);assert.equal((await r.json()).code,'DELETION_APPROVAL_REQUIRED');}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test('only the authorized single scan-card POST delete bypasses the global OTP rule',()=>{
 const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',path='/api/scan-cards/'+id+'/delete';
 assert.equal(contentDeletionBlocked('POST',path),false);
 assert.equal(contentDeletionBlocked('POST',path+'?x=1'),false);
 assert.equal(contentDeletionBlocked('POST',path.toUpperCase()+'/'),false);
 for(const [method,url] of [['DELETE',path],['PUT',path],['PATCH',path],['POST','/api/scan-cards/bulk-delete'],['POST',path+'/all'],['POST','/api/scan-cards/not-an-id/delete'],['POST','/api/scan-batches/'+id+'/delete'],['POST','/api/log-books/'+id+'/delete']])assert.equal(contentDeletionBlocked(method,url),true,method+' '+url);
});

// Owner, 6 Dec 2026: a saved Site Sheet vs Trip Card check is deleted only with the OTP of Mohit Chadda. The guard
// stopped that Delete on the live site from 5 Dec 2026 (its first address, /:id/delete), though the screen's own tests
// passed: they called the rules and never went through the server. Found by running the server before the release.
test('a saved Site Sheet vs Trip Card check is deleted only through its two OTP addresses',async()=>{
 const base='/api/reports/manpower/site-sheet-checks';
 for(const path of [base+'/delete',base+'/delete/verify']){
  assert.equal(contentDeletionBlocked('POST',path),false,path);
  assert.equal(contentDeletionBlocked('POST',path+'?x=1'),false,'a query string changes nothing: '+path);
  assert.equal(contentDeletionBlocked('POST',path.toUpperCase()+'/'),false,'nor capitals or a closing slash: '+path);
  for(const method of ['DELETE','PUT','PATCH'])assert.equal(contentDeletionBlocked(method,path),true,method+' '+path);
 }
 // The address of 5 Dec 2026 (one check, a reason, no OTP) stays stopped, and so does every other shape.
 for(const path of [base+'/12/delete',base+'/12/delete/verify',base+'/delete/all',base+'/delete/verify/12',base+'/bulk-delete','/api/reports/manpower/delete','/api/reports/manpower/site-sheet-changes/delete'])assert.equal(contentDeletionBlocked('POST',path),true,path);
 const app=express();let asked=0,old=0;
 app.use(enforceContentDeletionPolicy);
 app.post(base+'/delete',(_req,res)=>{asked++;res.json({request:{id:'x'}});});
 app.post(base+'/:id/delete',(_req,res)=>{old++;res.json({});});
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 try{
  const origin='http://127.0.0.1:'+server.address().port;
  assert.equal((await fetch(origin+base+'/delete',{method:'POST'})).status,200);
  assert.equal(asked,1,'the OTP request reaches its handler');
  const refused=await fetch(origin+base+'/12/delete',{method:'POST'});
  assert.equal(refused.status,403);assert.equal((await refused.json()).code,'DELETION_APPROVAL_REQUIRED');
  assert.equal(old,0,'an address without the OTP never runs');
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

// Owner, 6 Dec 2026, asked "Should I make those two buttons work as they were designed?": "Yes, make both work".
// Delete salary for given month (Salary Processing, 30 Nov 2026) and Clear answer (machine roster, 26 Nov 2026) were
// stopped here from the day they were built, while their own tests passed.
test('Delete salary for given month and Clear answer of the machine roster reach their handlers, and nothing near them does',()=>{
 const batch='/api/vlb-batches/6f1c1d1e-0000-4000-8000-000000000001';
 for(const path of ['/api/salary/delete',batch+'/machines/answers/clear']){
  assert.equal(contentDeletionBlocked('POST',path),false,path);
  assert.equal(contentDeletionBlocked('POST',path+'?x=1'),false,'a query string changes nothing: '+path);
  assert.equal(contentDeletionBlocked('POST',path.toUpperCase()+'/'),false,'nor capitals or a closing slash: '+path);
  for(const method of ['DELETE','PUT','PATCH'])assert.equal(contentDeletionBlocked(method,path),true,method+' '+path);
 }
 for(const path of ['/api/salary/delete/all','/api/salary/delete-site','/api/salary/run/delete','/api/salary/master/delete','/api/salary/bulk-delete','/api/salary/arrears/delete',
  '/api/vlb-batches/7/machines/answers/clear','/api/vlb-batches/not-a-batch/machines/answers/clear',batch+'/machines/answers/clear/all',batch+'/machines/clear',batch+'/answers/clear',
  batch+'/clear',batch+'/cards/clear',batch+'/delete','/api/vlb-batches/clear'])assert.equal(contentDeletionBlocked('POST',path),true,path);
 // The address of one machine has no screen: it stays stopped.
 assert.equal(contentDeletionBlocked('DELETE',batch+'/machines/7/answer'),true);
 // Other income and deductions keep their own two addresses.
 for(const path of ['/api/salary/other-adjustments/delete','/api/salary/other-adjustments/delete-site'])assert.equal(contentDeletionBlocked('POST',path),false,path);
});

// Owner, 6 Dec 2026. Given the list of buttons the guard still stopped although a screen sends them, and asked "Should
// I open 1 to 6 and keep 7 stopped?", he answered: "Yes, open 1 to 6". 1 PH Master › Remove a holiday; 2 Caliber
// Re-check › Undo and the two take-backs; 3 A Form Master › remove a line; 4 Automation Centre › unlink a channel;
// 5 Employee Transfer › remove a draft or an attached file; 6 User Sessions › force close, Backups › revoke a PC key,
// profile › disconnect my Telegram. Item 7 stays stopped: Requests and Request corrections › delete, Audit Trail and
// login history › clear.
test('the six groups of buttons the owner opened reach their handlers by their exact address only, and item 7 stays stopped',async()=>{
 const id='0b8f6c1e-2a4d-4c3b-9e7f-1a2b3c4d5e6f';
 const opened=['/api/final-roster/holidays/7','/api/caliber-recheck/correction/7','/api/caliber-recheck/confirm/7','/api/caliber-recheck/pick/7','/api/employee-master/a-form/line/7',
  '/api/automation-centre/channel','/api/cdir/employee-transfers/drafts/7','/api/cdir/employee-transfers/files/7','/api/user-sessions/'+id,'/api/backups/pc-keys/'+id,'/api/telegram/link'];
 assert.equal(opened.length,11);
 for(const path of opened){
  assert.equal(contentDeletionBlocked('DELETE',path),false,path);
  assert.equal(contentDeletionBlocked('DELETE',path+'?key=scan-batch-report'),false,'a query string changes nothing: '+path);
  assert.equal(contentDeletionBlocked('DELETE',path.toUpperCase()+'/'),false,'nor capitals or a closing slash: '+path);
 }
 // A number as long as the database can hold, and nothing longer.
 assert.equal(contentDeletionBlocked('DELETE','/api/final-roster/holidays/'+'9'.repeat(18)),false);
 assert.equal(contentDeletionBlocked('DELETE','/api/final-roster/holidays/'+'9'.repeat(19)),true);
 // Nothing near them: another kind of id, one part more or less, the whole list, a word in place of the id.
 for(const path of ['/api/final-roster/holidays','/api/final-roster/holidays/all','/api/final-roster/holidays/7/8','/api/final-roster/holidays/'+id,'/api/final-roster/holidays/7a','/api/final-roster/7',
  '/api/final-roster/corrections/7','/api/final-roster/pay-lists/7','/api/final-roster/sanctions/7','/api/final-roster',
  '/api/caliber-recheck','/api/caliber-recheck/correction','/api/caliber-recheck/correction/all','/api/caliber-recheck/correction/7/8','/api/caliber-recheck/apply/7','/api/caliber-recheck/shift/7','/api/caliber-recheck/record/7',
  '/api/caliber-recheck/7','/api/caliber-recheck/confirm/'+id,'/api/caliber-recheck/pick/-7',
  '/api/employee-master/a-form/line','/api/employee-master/a-form/line/all','/api/employee-master/a-form/7','/api/employee-master/a-form','/api/employee-master/7','/api/employee-master/a-form/line/7/8','/api/employee-master/location/7',
  '/api/erp-employees/7','/api/automation-centre','/api/automation-centre/channel/7','/api/automation-centre/channel/code','/api/automation-centre/channel/test','/api/automation-centre/switch',
  '/api/cdir/employee-transfers','/api/cdir/employee-transfers/7','/api/cdir/employee-transfers/drafts','/api/cdir/employee-transfers/drafts/all','/api/cdir/employee-transfers/files/7/8','/api/cdir/employee-transfers/drafts/'+id,
  '/api/cdir/employee-transfers/employee/7','/api/cdir/employees/7','/api/cdir/deletion-requests/7',
  '/api/user-sessions','/api/user-sessions/7','/api/user-sessions/all','/api/user-sessions/'+id+'/messages','/api/user-sessions/'+id+'/'+id,'/api/user-sessions/'+id.slice(0,-1),'/api/user-login-history/'+id,'/api/announcements/'+id,
  '/api/backups/pc-keys','/api/backups/pc-keys/7','/api/backups/pc-keys/all','/api/backups/'+id,'/api/backups/pc-keys/'+id+'/'+id,'/api/backups/pc-download/'+id,
  '/api/telegram','/api/telegram/links','/api/telegram/link/7','/api/telegram/link/all','/api/mis-telegram/link','/api/mis-telegram/links','/api/telegram/me'])assert.equal(contentDeletionBlocked('DELETE',path),true,path);
 // Only the DELETE the screen sends: no other way of writing to these addresses is opened by this rule.
 // (A POST, PUT or PATCH without delete, clear or purge in its address was never the guard's business.)
 for(const path of ['/api/caliber-recheck/correction/7/delete','/api/employee-master/a-form/line/7/delete','/api/user-sessions/'+id+'/delete','/api/backups/pc-keys/'+id+'/delete','/api/final-roster/holidays/7/delete','/api/user-sessions/clear','/api/final-roster/holidays/clear'])
  assert.equal(contentDeletionBlocked('POST',path),true,path);
 // Item 7 of the list the owner was given stays stopped, and so does everything stopped on purpose or with no screen.
 for(const path of ['/api/requests/REQ-7','/api/request-corrections/7','/api/audit-events','/api/user-login-history',
  '/api/saved-reports/7','/api/masters/Equipment%20master/7','/api/masters/A%20Form%20master/7','/api/backups/7','/api/attendance-masters/7','/api/leave-master/7','/api/vlb-batches/'+id+'/machines/7/answer'])assert.equal(contentDeletionBlocked('DELETE',path),true,path);
 // Through the middleware the server uses: an opened address runs its handler, the address beside it never does.
 const app=express(),ran=[];
 app.use(enforceContentDeletionPolicy);
 app.delete('/api/user-sessions/:sessionId',(req,res)=>{ran.push('session '+req.params.sessionId);res.status(204).end();});
 app.delete('/api/backups/pc-keys/:keyId',(req,res)=>{ran.push('key '+req.params.keyId);res.status(204).end();});
 app.delete('/api/backups/:backupId',(req,res)=>{ran.push('backup '+req.params.backupId);res.status(204).end();});
 app.delete('/api/telegram/link',(_req,res)=>{ran.push('telegram');res.json({linked:false});});
 app.delete('/api/audit-events',(_req,res)=>{ran.push('audit');res.status(204).end();});
 app.delete('/api/user-login-history',(_req,res)=>{ran.push('history');res.status(204).end();});
 app.delete('/api/requests/:reference',(_req,res)=>{ran.push('request');res.status(204).end();});
 app.delete('/api/request-corrections/:id',(_req,res)=>{ran.push('correction');res.status(204).end();});
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 try{
  const origin='http://127.0.0.1:'+server.address().port,ask=path=>fetch(origin+path,{method:'DELETE'});
  assert.equal((await ask('/api/user-sessions/'+id)).status,204);
  assert.equal((await ask('/api/backups/pc-keys/'+id)).status,204);
  assert.equal((await ask('/api/telegram/link')).status,200);
  assert.deepEqual(ran,['session '+id,'key '+id,'telegram']);
  for(const path of ['/api/user-sessions/7','/api/backups/'+id,'/api/backups/pc-keys/7','/api/audit-events','/api/user-login-history','/api/requests/REQ-7','/api/request-corrections/7']){
   const refused=await ask(path);
   assert.equal(refused.status,403,path);assert.equal((await refused.json()).code,'DELETION_APPROVAL_REQUIRED',path);
  }
  assert.equal(ran.length,3,'a stopped address never runs its handler');
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test('saved LMV deletion reaches only the guarded numeric record route',()=>{
 assert.equal(contentDeletionBlocked('DELETE','/api/log-books/lmv/42'),false);
 assert.equal(contentDeletionBlocked('DELETE','/api/log-books/lmv/all'),true);
});

test('saved DLB deletion reaches its guarded handler while bulk and nested deletion stay blocked',async()=>{
 const path='/api/drill-log-books/42';
 assert.equal(contentDeletionBlocked('DELETE',path),false);
 for(const url of ['/api/drill-log-books/all','/api/drill-log-books/42/history','/api/drill-log-books/42/43'])assert.equal(contentDeletionBlocked('DELETE',url),true,url);
 const app=express();let invoked=false;
 app.use(enforceContentDeletionPolicy);
 app.delete('/api/drill-log-books/:id',(_req,res)=>{invoked=true;res.status(409).json({error:'DLB entries can be deleted only while DLB is open.'});});
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 try{
  const response=await fetch('http://127.0.0.1:'+server.address().port+path,{method:'DELETE'});
  assert.equal(invoked,true);assert.equal(response.status,409);
  assert.equal((await response.json()).error,'DLB entries can be deleted only while DLB is open.');
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test('single equipment alias revocation reaches its guarded route without allowing equipment deletion',()=>{
 const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 assert.equal(contentDeletionBlocked('DELETE','/api/equipment-aliases/'+id),false);
 for(const path of ['/api/equipment-aliases/all','/api/equipment-aliases/'+id+'/history','/api/masters/Equipment/1']){
  assert.equal(contentDeletionBlocked('DELETE',path),true,path);
 }
});

// The guard runs before every route of the server (app.use(enforceContentDeletionPolicy) in server.mjs). An address it
// stops answers 403 "Deletion is blocked here..." on live whatever its handler and its own tests say: route tests mount
// the routes on a bare app and never meet the guard. Three buttons were dead on live that way until 6 Dec 2026 (Delete
// of a saved Site Sheet vs Trip Card check, Delete salary for given month, Clear answer of the machine roster).
// So every address the server registers is put through the guard here, and an address it stops must be on one of the
// three lists below. A new one fails this test until its exact address is named in the guard (the owner allows each
// deletion) with a test above, or it is listed here as staying stopped.
const STOPPED_ON_PURPOSE=[
 // The first test of this file names them: legacy content deletions, purges and destructive restores.
 'DELETE /api/saved-reports/:reportId','DELETE /api/masters/:master/:id','DELETE /api/masters/:master/all','DELETE /api/masters/:master/selected',
 'DELETE /api/backups/:backupId','POST /api/requests/bulk-delete','POST /api/data-housekeeping/purge','POST /api/log-retention/run','PUT /api/log-retention',
 'POST /api/backups/import/restore',
];
// Stopped although a screen still calls them: the button answers "Deletion is blocked here..." on live. The owner was
// given the list of these on 6 Dec 2026, fifteen addresses in seven groups, and opened groups 1 to 6 ("Yes, open 1 to
// 6": OPENED_ON_6_DEC below). These four are group 7, which he kept stopped. Each is opened in the guard only on his
// word; then it leaves this list.
const STOPPED_WITH_A_SCREEN={
 'DELETE /api/request-corrections/:id':'Request corrections: delete a correction',
 'DELETE /api/requests/:reference':'Requests: delete a request',
 'DELETE /api/audit-events':'Audit Trail: clear the audit events',
 'DELETE /api/user-login-history':'User login history: clear it',
};
// Opened on the owner's word of 6 Dec 2026 ("Yes, open 1 to 6"): the address the server registers for each button.
const OPENED_ON_6_DEC={
 'DELETE /api/final-roster/holidays/:id':'1 · Final Attendance Roster, PH Master: Remove a holiday (asks the OTP of Mohit / Manish Chadda)',
 'DELETE /api/caliber-recheck/correction/:id':'2 · Caliber ID Re-check, Caliber Punch Re-check and Trip cards: Undo a correction',
 'DELETE /api/caliber-recheck/confirm/:logbookId':'2 · Caliber ID Re-check: take back "This card is right"',
 'DELETE /api/caliber-recheck/pick/:logbookId':'2 · Caliber ID Re-check: take back a chosen driver',
 'DELETE /api/employee-master/a-form/line/:id':'3 · A Form Master: remove a line',
 'DELETE /api/automation-centre/channel':'4 · Automation Centre: unlink the Telegram channel of an automation',
 'DELETE /api/cdir/employee-transfers/drafts/:id':'5 · Employee Transfer: remove a saved draft',
 'DELETE /api/cdir/employee-transfers/files/:id':'5 · Employee Transfer: remove an attached transfer order',
 'DELETE /api/user-sessions/:sessionId':'6 · User Sessions: force close a session',
 'DELETE /api/backups/pc-keys/:keyId':'6 · Backups: revoke a PC key',
 'DELETE /api/telegram/link':'6 · Profile: disconnect my Telegram',
};
// Stopped, and no screen calls them.
const STOPPED_NO_SCREEN=[
 'DELETE /api/attendance-masters/:id','DELETE /api/leave-master/:id','DELETE /api/vlb-batches/:id/machines/:assetId/answer',
];
const SAMPLES=['7','0b8f6c1e-2a4d-4c3b-9e7f-1a2b3c4d5e6f','vehicle'];
// Every way to fill the :parameters of an address with a number, an id and a word.
function filled(address){
 let made=[''];
 for(const segment of address.split('/').slice(1)){
  const values=segment.startsWith(':')||segment.includes('${')?SAMPLES:[segment];
  made=made.flatMap(start=>values.map(value=>start+'/'+value));
 }
 return made;
}
// The addresses a file of the server registers: app.post('/api/...'), app.post(base+'/...') with const base='/api/...' in the
// same file, app.get(['/api/a','/api/b']) and a template address (its ${...} parts are filled like :parameters).
function registered(text){
 const found=[];
 const constant=name=>new RegExp('\\bconst\\s+'+name.replace(/\$/g,'\\$')+'\\s*=\\s*([\'"`])(/[^\'"`\\n$]*)\\1').exec(text)?.[2];
 for(const call of text.matchAll(/\bapp\.(get|post|put|patch|delete|all)\(\s*/g)){
  const rest=text.slice(call.index+call[0].length,call.index+call[0].length+600),line=text.slice(0,call.index).split('\n').length;
  const literal=/^(['"`])([^'"`\n]*)\1/.exec(rest),built=/^([A-Za-z_$][\w$]*)\s*(?:\+\s*(['"`])([^'"`\n]*)\2)?\s*[,)]/.exec(rest),list=/^\[([^\]]*)\]/.exec(rest);
  let addresses=[];
  if(literal)addresses=[literal[2]];
  else if(built&&constant(built[1])!==undefined)addresses=[constant(built[1])+(built[3]||'')];
  else if(list)addresses=[...list[1].matchAll(/(['"`])([^'"`\n]*)\1/g)].map(match=>match[2]);
  const verbs=call[1]==='all'?['POST','PUT','PATCH','DELETE']:[call[1].toUpperCase()];
  for(const address of addresses)if(address.startsWith('/api/'))for(const method of verbs)found.push({method,address,line});
 }
 return found;
}
test('every address of the server that the deletion guard stops is on a known list',t=>{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),files=['server.mjs'];
 const walk=dir=>{for(const entry of fs.readdirSync(path.join(root,dir),{withFileTypes:true})){const rel=dir+'/'+entry.name;if(entry.isDirectory())walk(rel);else if(entry.name.endsWith('.mjs'))files.push(rel);}};
 // shared/ too: two of its files register addresses of the server (equipment aliases, the meter continuity report).
 walk('server');walk('shared');
 const stopped=new Map(),reaches=new Set();let count=0;
 for(const file of files)for(const {method,address,line} of registered(fs.readFileSync(path.join(root,file),'utf8'))){
  count++;
  const key=method+' '+address;
  // Stopped = no way of filling its parameters gets past the guard. An address the guard opens for one kind of id
  // only (a saved card by its number, a scan card or a batch by its id) is not stopped.
  if(filled(address).every(url=>contentDeletionBlocked(method,url)))stopped.set(key,file+':'+line);else reaches.add(key);
 }
 assert.ok(count>400,'the server files were read: '+count+' addresses');
 // The scan sees what this file already proves by hand, both ways.
 for(const key of ['POST /api/salary/delete','POST /api/vlb-batches/:id/machines/answers/clear','POST /api/reports/manpower/site-sheet-checks/delete','POST /api/reports/manpower/site-sheet-checks/delete/verify','POST /api/salary/other-adjustments/delete','POST /api/scan-cards/:id/delete','DELETE /api/log-books/:kind/:id','DELETE /api/drill-log-books/:id'])assert.ok(reaches.has(key)&&!stopped.has(key),key+' is registered and reaches its handler');
 // The eleven addresses of "Yes, open 1 to 6": each is still registered by the server and now reaches its handler.
 assert.equal(Object.keys(OPENED_ON_6_DEC).length,11);
 for(const key of Object.keys(OPENED_ON_6_DEC))assert.ok(reaches.has(key)&&!stopped.has(key),key+' ('+OPENED_ON_6_DEC[key]+') is registered and reaches its handler');
 // Every DELETE address of the server that gets past the guard is one the guard names for a reason written in it.
 const deletesThrough=[...reaches].filter(key=>key.startsWith('DELETE ')).sort();
 assert.deepEqual(deletesThrough,[...Object.keys(OPENED_ON_6_DEC),'DELETE /api/log-books/:kind/:id','DELETE /api/drill-log-books/:id','DELETE /api/equipment-aliases/:id'].sort(),'no other DELETE address of the server gets past the guard');
 const listed=new Map([...STOPPED_ON_PURPOSE.map(key=>[key,'stopped on purpose']),...Object.keys(STOPPED_WITH_A_SCREEN).map(key=>[key,'stopped, a screen calls it']),...STOPPED_NO_SCREEN.map(key=>[key,'stopped, no screen'])]);
 assert.equal(listed.size,STOPPED_ON_PURPOSE.length+Object.keys(STOPPED_WITH_A_SCREEN).length+STOPPED_NO_SCREEN.length,'an address is on one list only');
 const fresh=[...stopped].filter(([key])=>!listed.has(key)).map(([key,at])=>key+'  ('+at+')');
 assert.deepEqual(fresh,[],'The deletion guard of the server stops these addresses, so they answer 403 "Deletion is blocked here" on live whatever their own tests say. '+
  'Name the exact address in server/rules/content-deletion-policy.mjs (on the owner\'s word, with a test in this file and a route test that goes through enforceContentDeletionPolicy), or add it to a list above as staying stopped.');
 // An address taken off the guard leaves its list here, so the lists stay what is stopped on live.
 const opened=[...listed.keys()].filter(key=>reaches.has(key));
 assert.deepEqual(opened,[],'These addresses now get past the guard: take them off the lists of stopped addresses above.');
 const gone=[...listed.keys()].filter(key=>!stopped.has(key)&&!reaches.has(key));
 if(gone.length)t.diagnostic('Listed as stopped, no longer registered by the server (take off the list): '+gone.join(', '));
});

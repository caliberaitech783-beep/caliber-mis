import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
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

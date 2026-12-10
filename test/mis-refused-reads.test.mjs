// The two addresses an MIS login was refused at every page opening (owner, 7 Dec 2026: "look into the two refused
// requests and fix them"): the activity note POST /api/user-activity and GET /api/me/profile. The screen no longer
// asks them for an MIS login; the list of what an MIS login may ask is not made wider.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {misProfilePermissions} from '../shared/mis-permissions.mjs';
import {AUDIT_HIDDEN_EVENT_TYPES,auditRouteDetails} from '../server/rules/audit-trail.mjs';

const client=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const misSession=pages=>({role:'super',login:'sitemis',name:'Site MIS',permissions:misProfilePermissions({misDesktopAccess:pages,misMobileAccess:[]})});

// The note's own function, as the screen has it, run with a stand-in for fetch.
function activityNote({token,mis}){
  const source=client.match(/const recordUserActivity = [\s\S]*?\n};\n/)?.[0];
  assert.ok(source,'recordUserActivity is in src/main.jsx');
  const sent=[];
  const fetch=(url,init)=>{sent.push({url,method:init?.method,body:JSON.parse(init?.body||'{}')});return Promise.resolve({ok:true});};
  // A print or a download of a report leaves this function for the Audit Trail (test/print-download-log.test.mjs).
  const outputs=[];
  const record=new Function('authToken','currentMisLogin','fetch','recordReportOutput','pageOnScreen',`${source};return recordUserActivity;`)(token,mis,fetch,note=>outputs.push(note),'');
  return {record,sent,outputs};
}

test('an MIS login sends no activity note; a login of the older screen still does',()=>{
  const mis=activityNote({token:'t',mis:true});
  mis.record({module:'Navigation',action:'Open page',targetReference:'Reports'});
  mis.record({module:'Reports',action:'Print report',targetReference:'Batch Status',reason:'12 records'});
  assert.deepEqual(mis.sent,[]);
  assert.deepEqual(mis.outputs,[{action:'Print report',targetReference:'Batch Status',reason:'12 records'}]);
  const other=activityNote({token:'t',mis:false});
  other.record({module:'Navigation',action:'Open page',targetReference:'Reports'});
  assert.deepEqual(other.sent,[{url:'/api/user-activity',method:'POST',body:{module:'Navigation',action:'Open page',targetReference:'Reports',reason:''}}]);
  const signedOut=activityNote({token:'',mis:false});
  signedOut.record({});
  assert.deepEqual(signedOut.sent,[]);
});

test('the screen knows an MIS login from the session it holds, however the session arrived',()=>{
  // The page loaded with a saved session, a sign-in on the page, the shared sign-in, and sign-out.
  assert.match(client,/let currentMisLogin = storedSession\?\.permissions\?\.separateMisCredentials === true;/);
  assert.match(client,/authToken = data\.token;\n    currentMisLogin = data\.permissions\?\.separateMisCredentials === true;/);
  assert.match(client,/authToken=value\.token;currentMisLogin=value\.permissions\?\.separateMisCredentials===true;/);
  assert.match(client,/authToken = "";\n  currentMisLogin = false;/);
  // No other place sets the token without the mark.
  assert.equal(client.match(/\bauthToken\s*=\s*(?!=)/g).length,client.match(/\bcurrentMisLogin\s*=\s*(?!=)/g).length);
});

test('nothing is lost by not sending the note: the server writes no line of it for any login',()=>{
  assert.equal(auditRouteDetails('POST','/api/user-activity').eventType,'Activity');
  assert.ok(AUDIT_HIDDEN_EVENT_TYPES.has('Activity'));
  // The route records the note as an Activity event, and an Activity event is dropped before the INSERT.
  assert.match(server,/app\.post\('\/api\/user-activity',requireSession[\s\S]{0,700}appendAuditEvent\(req,\{eventType:'Activity'/);
  assert.match(server,/function auditEventHidden\(eventType='',action=''\)\{\n  const cleanEvent=auditClean\(eventType,80\);\n  if\(AUDIT_HIDDEN_EVENT_TYPES\.has\(cleanEvent\)\)return true;/);
  const append=server.slice(server.indexOf('async function appendAuditEvent('));
  assert.ok(append.indexOf('if(auditEventHidden(eventType,action))return;')>0&&append.indexOf('if(auditEventHidden(eventType,action))return;')<append.indexOf('INSERT INTO audit_events'));
});

test('the screen does not ask an MIS login for the profile of the older screen',()=>{
  const asks=[...client.matchAll(/fetch\(([^\n]*?"\/api\/me\/profile")/g)];
  assert.equal(asks.length,3);
  for(const ask of asks){
    const before=client.slice(Math.max(0,ask.index-420),ask.index);
    // The ticket form asks the MIS address in its place; the other two leave before the request.
    assert.ok(ask[1].includes('separateMisCredentials?"/api/mis-ticket-sites":')||/if \((?:!session\?\.token \|\| )?session\?\.permissions\?\.separateMisCredentials\) return undefined;\n    let active(?:Request)? = true;\n    $/.test(before),ask[1]);
  }
});

test('the list of what an MIS login may ask is not made wider by this',()=>{
  for(const session of [misSession(['Reports','Tickets']),misSession(['Users & employees','Reports'])]){
    assert.equal(misRequestAllowed(session,{path:'/api/user-activity',method:'POST'}),false);
    assert.equal(misRequestAllowed(session,{path:'/api/me/profile',method:'GET'}),false);
    // What takes their place for an MIS login stays open.
    assert.equal(misRequestAllowed(session,{path:'/api/tab-usage',method:'POST'}),true);
    assert.equal(misRequestAllowed(session,{path:'/api/mis-ticket-sites',method:'GET'}),true);
  }
});

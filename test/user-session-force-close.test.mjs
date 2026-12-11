// Force close on User Sessions for MIS administrators (owner, 6 Dec 2026: asked "Should MIS administrators get the Force
// close button on User Sessions?", he answered "Yes, add it").
// The request is run as the server runs it: the deletion guard, then requireSuper with the MIS login list, then
// requireAdministrator, then the handler, each taken from the server's own source.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {readFileSync} from 'node:fs';
import {enforceContentDeletionPolicy} from '../server/rules/content-deletion-policy.mjs';
import {authorizeMisRequest,misPageAllowed,misRequestAllowed} from '../shared/mis-application-access.mjs';
import {canForceCloseUserSessions,canViewUserSessions,isSessionViewOnlyUser} from '../shared/user-session-access.mjs';
import {isMisAdministrator} from '../shared/mis-admin-access.mjs';
import {misProfilePermissions} from '../shared/mis-permissions.mjs';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const server=read('server.mjs'),screen=read('src/main.jsx');
// A function or a route exactly as server.mjs holds it, from its first line to the line that closes it.
const piece=(start,end)=>{const a=server.indexOf(start);assert.ok(a>=0,'not found: '+start);const b=server.indexOf(end,a);assert.ok(b>a,'not closed: '+start);return server.slice(a,b+end.length);};
const READ_SESSION=piece('async function readSession(req){','\n}\n');
const REQUIRE_SUPER=piece('async function requireSuper(req,res,next){','\n}\n');
const REQUIRE_ADMINISTRATOR=piece('function requireAdministrator(req,res,next){','\n}\n');
const FORCE_CLOSE=piece("app.delete('/api/user-sessions/:sessionId',",'\n});\n');

// An MIS login as Pulse issues it: the permissions are built by the repo's own builder from the pages ticked in Login Details.
const misLogin=(login,pages)=>({role:'super',name:login.toUpperCase(),login,userType:'Super User',assignedRole:'',permissions:misProfilePermissions({misDesktopAccess:pages,misMobileAccess:[]})});
const coreLogin=(login,adminLevel)=>({role:'super',name:login.toUpperCase(),login,userType:'Super User',assignedRole:'',permissions:{adminLevel}});
const TOKENS={
 administrator:'11111111-1111-4111-8111-111111111111',administratorOtherPc:'11111111-1111-4111-8111-222222222222',
 site:'22222222-2222-4222-8222-222222222222',viewOnly:'33333333-3333-4333-8333-333333333333',
 coreAdmin:'44444444-4444-4444-8444-444444444444',coreManager:'55555555-5555-4555-8555-555555555555',
 driverClerk:'66666666-6666-4666-8666-666666666666',director:'77777777-7777-4777-8777-777777777777',
};
const publicId=name=>TOKENS[name].replace(/^.{8}/,'aaaaaaaa');
function world({listSlips=false}={}){
 const sessions=new Map([
  ['administrator',misLogin('misadmin',['Dashboard','Users & employees','Reports'])],
  ['administratorOtherPc',misLogin('misadmin',['Dashboard','Users & employees','Reports'])],
  ['site',misLogin('sitemis',['Dashboard','Vehicle Log Book','Trip Card Bulk Scan','Reports'])],
  ['viewOnly',misLogin('mahakdudani',['Dashboard','Users & employees'])],
  ['coreAdmin',coreLogin('coreadmin','Admin')],
  ['coreManager',coreLogin('coremanager','Manager')],
  ['driverClerk',misLogin('clerk',['Vehicle Log Book'])],
  ['director',misLogin('director',['Dashboard','Users & employees','Reports'])],
 ].map(([name,profile])=>[TOKENS[name],{...profile,sessionId:publicId(name)}]));
 const ended=[];
 const byPublicId=id=>[...sessions].find(([,row])=>row.sessionId===id);
 const pool={query:async(sql,values=[])=>{
  const text=String(sql).replace(/\s+/g,' ').trim();
  if(text.startsWith('SELECT token,employee_name AS name,login_name AS login FROM auth_sessions WHERE session_public_id=$1')){const found=byPublicId(values[0]);return {rows:found?[{token:found[0],name:found[1].name,login:found[1].login}]:[]};}
  if(text.startsWith("UPDATE remote_assistance_sessions SET status='Ended'")){ended.push(values[0]);return {rows:[]};}
  if(text==='DELETE FROM auth_sessions WHERE session_public_id=$1'){const found=byPublicId(values[0]);if(found)sessions.delete(found[0]);return {rows:[]};}
  throw new Error('a statement this test does not expect: '+text.slice(0,120));
 }};
 const sessionStore={get:async token=>sessions.get(token)||null};
 const unexpected=name=>()=>{throw new Error(name+' is not on this path');};
 const app=express(),audits=[],ran=[];
 app.use(enforceContentDeletionPolicy);
 app.use((req,res,next)=>{res.on('finish',()=>audits.push({status:res.statusCode,audit:req.audit,reason:req.get('X-Audit-Reason')||''}));next();});
 const scope={app,pool,sessionStore,process:{env:{MIS_SSO_MODE:'client'}},
  // "The list slips": a later change to the MIS login list that lets this address through for every MIS login.
  authorizeMisRequest:listSlips?async()=>true:authorizeMisRequest,
  isSessionViewOnlyUser,canForceCloseUserSessions,REMOTE_ASSISTANCE_LIVE_STATUSES:['Pending','Approved','Active'],
  isCdirMaster:unexpected('isCdirMaster'),masterAccessAllows:unexpected('masterAccessAllows'),accessAllows:unexpected('accessAllows')};
 const gates=new Function(...Object.keys(scope),READ_SESSION+REQUIRE_SUPER+REQUIRE_ADMINISTRATOR+FORCE_CLOSE+'\nreturn {requireSuper,requireAdministrator};')(...Object.values(scope));
 // The other buttons of the page, behind the same two gates as the server gives them: they must never run for an MIS login.
 for(const [verb,address,name] of [['post','/api/user-sessions/:sessionId/messages','message'],['post','/api/user-sessions/:sessionId/assistance','assistance'],
  ['delete','/api/user-login-history','clear login history'],['post','/api/announcements','announce']])
  app[verb](address,gates.requireSuper,gates.requireAdministrator,(_req,res)=>{ran.push(name);res.status(201).json({});});
 app.use((error,_req,res,_next)=>res.status(500).json({error:error.message}));
 return {app,sessions,audits,ran,ended};
}
async function serve(app,run){
 const listener=app.listen(0,'127.0.0.1');await new Promise(resolve=>listener.once('listening',resolve));
 const origin='http://127.0.0.1:'+listener.address().port;
 const ask=async(who,method,address,reason='')=>{
  const response=await fetch(origin+address,{method,headers:{...(who?{Authorization:'Bearer '+TOKENS[who]}:{}),...(reason?{'X-Audit-Reason':reason}:{}),'Content-Type':'application/json'},body:method==='POST'?'{}':undefined});
  return {status:response.status,body:await response.json().catch(()=>({}))};
 };
 try{await run(ask);}finally{await new Promise(resolve=>listener.close(resolve));}
}

test('who may force close: an Admin or Super Admin, and an MIS login only as an MIS administrator',()=>{
 const administrator=misLogin('misadmin',['Dashboard','Users & employees']),site=misLogin('sitemis',['Vehicle Log Book','Reports']);
 // The Admin label every MIS login carries is not what decides.
 assert.equal(site.permissions.adminLevel,'Admin');assert.equal(administrator.permissions.adminLevel,'Admin');
 assert.equal(isMisAdministrator(administrator),true);assert.equal(isMisAdministrator(site),false);
 assert.equal(canForceCloseUserSessions(administrator),true);
 assert.equal(canForceCloseUserSessions(site),false);
 // Login Details ticked on the mobile side only is an MIS administrator too, as everywhere else.
 assert.equal(canForceCloseUserSessions({role:'super',login:'m',permissions:misProfilePermissions({misDesktopAccess:[],misMobileAccess:['Users & employees']})}),true);
 // An MIS login whose role is not super is never an administrator.
 assert.equal(canForceCloseUserSessions({...administrator,role:'normal'}),false);
 for(const adminLevel of ['Admin','Super Admin','admin',' Super Admin '])assert.equal(canForceCloseUserSessions(coreLogin('core',adminLevel)),true,adminLevel);
 for(const adminLevel of ['Manager','','User'])assert.equal(canForceCloseUserSessions(coreLogin('core',adminLevel)),false,adminLevel);
 assert.equal(canForceCloseUserSessions({role:'normal',permissions:{adminLevel:'Admin'}}),false);
 // The view-only login stays view only, whichever way it signed in.
 for(const login of ['mahakdudani','MAHAKDUDANI',' MahakDudani ']){
  assert.equal(canForceCloseUserSessions(coreLogin(login,'Super Admin')),false,login);
  assert.equal(canForceCloseUserSessions(misLogin(login,['Users & employees'])),false,login);
 }
 for(const nobody of [null,undefined,{},{permissions:{}}])assert.equal(canForceCloseUserSessions(nobody),false);
 // Whoever may force close may open the page; the page is not opened to anyone new by this.
 for(const session of [administrator,coreLogin('core','Admin')])assert.equal(canViewUserSessions(session),true);
 assert.equal(canViewUserSessions(site),false);assert.equal(misPageAllowed(site,'User Sessions'),false);assert.equal(misPageAllowed(administrator,'User Sessions'),true);
});

test('the MIS login list lets an MIS administrator send the Force close address; Message and Announce have their own rule',()=>{
 const administrator=misLogin('misadmin',['Dashboard','Users & employees']),site=misLogin('sitemis',['Dashboard','Vehicle Log Book','Reports']);
 const allowed=(session,method,path)=>misRequestAllowed(session,{method,path});
 const id=publicId('driverClerk');
 assert.equal(allowed(administrator,'DELETE','/api/user-sessions/'+id),true);
 assert.equal(allowed(site,'DELETE','/api/user-sessions/'+id),false);
 // The list of sessions was already read by MIS administrators only.
 assert.equal(allowed(administrator,'GET','/api/user-sessions'),true);assert.equal(allowed(site,'GET','/api/user-sessions'),false);
 for(const [method,path] of [
  ['GET','/api/user-sessions/'+id],['POST','/api/user-sessions/'+id],['PUT','/api/user-sessions/'+id],['PATCH','/api/user-sessions/'+id],
  ['POST','/api/user-sessions/'+id+'/assistance'],['DELETE','/api/user-sessions/'+id+'/messages'],
  ['DELETE','/api/user-sessions'],['DELETE','/api/user-sessions/'],['DELETE','/api/user-sessions/'+id+'/'],['DELETE','/api/user-sessions/'+id.toUpperCase()],
  ['DELETE','/api/user-sessions/all'],['DELETE','/api/user-sessions/'+id.slice(0,-1)],['DELETE','/api/user-sessions/'+id+'0'],['DELETE','/api/user-sessions/x/'+id],
  ['DELETE','/api/user-login-history'],['DELETE','/api/audit-events'],['POST','/api/remote-assistance/'+id+'/respond'],
 ]){
  assert.equal(allowed(administrator,method,path),false,'MIS administrator '+method+' '+path);
  assert.equal(allowed(site,method,path),false,'site MIS login '+method+' '+path);
 }
 // Message and Announce to all users (owner, 7 Dec 2026: "MIS administrators"): test/user-session-messages.test.mjs.
 for(const [method,path] of [['POST','/api/user-sessions/'+id+'/messages'],['POST','/api/announcements']]){
  assert.equal(allowed(administrator,method,path),true,'MIS administrator '+method+' '+path);
  assert.equal(allowed(site,method,path),false,'site MIS login '+method+' '+path);
 }
});

test('behind the guard and both gates: an MIS administrator force closes a session, a site MIS login does not',async()=>{
 const {app,sessions,audits,ran,ended}=world();
 await serve(app,async ask=>{
  const target=publicId('driverClerk');
  assert.deepEqual(await ask('','DELETE','/api/user-sessions/'+target),{status:401,body:{error:'Your sign-in has expired. Please sign in again.'}});
  // A site MIS login is stopped by the MIS login list.
  assert.deepEqual(await ask('site','DELETE','/api/user-sessions/'+target,'no reason at all'),{status:403,body:{error:'This MIS menu is not assigned to your login.'}});
  assert.equal(sessions.has(TOKENS.driverClerk),true);
  // An MIS administrator: never the session the request comes from.
  assert.deepEqual(await ask('administrator','DELETE','/api/user-sessions/'+publicId('administrator'),'closing my own'),{status:400,body:{error:'Your current session cannot be force closed from this page. Use Sign out instead.'}});
  assert.equal(sessions.has(TOKENS.administrator),true);
  // A session that is gone.
  assert.deepEqual(await ask('administrator','DELETE','/api/user-sessions/aaaaaaaa-0000-4000-8000-000000000000','gone'),{status:404,body:{error:'This session is no longer active.'}});
  // The session of another login is closed, its remote assistance ended, and the Audit Trail line carries who and why.
  const closed=await ask('administrator','DELETE','/api/user-sessions/'+target,'Left the PC unlocked at the weighbridge');
  assert.equal(closed.status,204);assert.equal(sessions.has(TOKENS.driverClerk),false);assert.deepEqual(ended,[target]);
  const line=audits.at(-1);
  assert.deepEqual(line.audit,{eventType:'Security',module:'User sessions',action:'Force close session',targetType:'User session',targetReference:'clerk',changedFields:[]});
  assert.equal(line.reason,'Left the PC unlocked at the weighbridge');
  assert.equal((await ask('administrator','DELETE','/api/user-sessions/'+target,'again')).status,404);
  // The same login on another PC, and another administrator's or a Director's session, close as any other: only the own session is protected.
  assert.equal((await ask('administrator','DELETE','/api/user-sessions/'+publicId('administratorOtherPc'),'my old PC')).status,204);
  assert.equal((await ask('administrator','DELETE','/api/user-sessions/'+publicId('director'),'asked by him on the phone')).status,204);
  assert.equal(sessions.has(TOKENS.administratorOtherPc),false);assert.equal(sessions.has(TOKENS.director),false);
  // The view-only login stays view only although its MIS login is an administrator.
  assert.deepEqual(await ask('viewOnly','DELETE','/api/user-sessions/'+publicId('site'),'x'),{status:403,body:{error:'Your User Sessions access is view only.'}});
  assert.equal(sessions.has(TOKENS.site),true);
  // Remote assistance is not opened to an MIS administrator; a site MIS login sends no message and no announcement.
  assert.deepEqual(await ask('administrator','POST','/api/user-sessions/'+publicId('site')+'/assistance'),{status:403,body:{error:'This MIS menu is not assigned to your login.'}});
  for(const [method,address] of [['POST','/api/user-sessions/'+publicId('administrator')+'/messages'],['POST','/api/user-sessions/'+publicId('administrator')+'/assistance'],['POST','/api/announcements']])
   assert.deepEqual(await ask('site',method,address),{status:403,body:{error:'This MIS menu is not assigned to your login.'}},'site '+method+' '+address);
  // Clearing the login history and an address that is not one session's id never get past the deletion guard.
  for(const address of ['/api/user-login-history','/api/user-sessions','/api/user-sessions/all','/api/user-sessions/'+publicId('site')+'/messages'])
   assert.equal((await ask('administrator','DELETE',address,'x')).body.code,'DELETION_APPROVAL_REQUIRED',address);
  // The guard reads an address without its letter case or a closing slash; the MIS login list takes the id only as the screen sends it.
  for(const address of ['/api/user-sessions/'+publicId('site').toUpperCase(),'/api/user-sessions/'+publicId('site')+'/'])
   assert.deepEqual(await ask('administrator','DELETE',address,'x'),{status:403,body:{error:'This MIS menu is not assigned to your login.'}},address);
  assert.deepEqual(ran,[]);assert.equal(sessions.has(TOKENS.site),true);
  // A login that is not an MIS login keeps the rule it had: Admin or Super Admin.
  assert.deepEqual(await ask('coreManager','DELETE','/api/user-sessions/'+publicId('site'),'x'),{status:403,body:{error:'Only an Admin or Super Admin can use this administration feature.'}});
  assert.equal((await ask('coreAdmin','DELETE','/api/user-sessions/'+publicId('site'),'Session stuck')).status,204);
  assert.equal(sessions.has(TOKENS.site),false);
  assert.equal(audits.filter(entry=>entry.status===204).length,4);
 });
});

test('the handler asks the rule again: a slip in the MIS login list does not hand a site login another session',async()=>{
 const {app,sessions}=world({listSlips:true});
 await serve(app,async ask=>{
  const target=publicId('driverClerk');
  assert.deepEqual(await ask('site','DELETE','/api/user-sessions/'+target,'x'),{status:403,body:{error:'Only an MIS administrator can force close a session.'}});
  assert.equal(sessions.has(TOKENS.driverClerk),true);
  assert.equal((await ask('administrator','DELETE','/api/user-sessions/'+target,'Session stuck')).status,204);
  assert.equal(sessions.has(TOKENS.driverClerk),false);
 });
});

test('the screen draws Force close by that rule; Request access and Delete old activity stay view only for an MIS login',()=>{
 const page=screen.slice(screen.indexOf('function UserSessionsPage({session}) {'),screen.indexOf('\n}\n',screen.indexOf('function UserSessionsPage({session}) {')));
 assert.ok(screen.includes('import {canForceCloseUserSessions,canMessageUsers,canViewUserSessions,isSessionViewOnlyUser} from "../shared/user-session-access.mjs";'));
 assert.ok(page.includes('const viewOnly=isSessionViewOnlyUser(session)||Boolean(session?.permissions?.separateMisCredentials);'));
 assert.ok(page.includes('const canForceClose=canForceCloseUserSessions(session);'));
 // The Action column: the button for whoever the rule allows, the own session protected, "View only" for everyone else.
 assert.ok(page.includes(`<td>{!canForceClose?<span>View only</span>:row.current?<span className="current-session-label"><ShieldCheck /> Protected</span>:<button type="button" className="force-close-session" onClick={()=>forceClose(row)}`));
 assert.equal(page.match(/\bcanForceClose\b/g).length,2,'the rule decides the Action column and nothing else');
 // Request access and Delete old activity are as they were; Message and Announce follow canMessageUsers (7 Dec 2026).
 assert.ok(page.includes('<td>{!canMessage?"View only":<button type="button" className="session-message-button"'));
 assert.ok(page.includes(`{row.application==='Tender'?<span>BDMS workspace only</span>:viewOnly?"View only":<RemoteAssistanceAction`));
 assert.ok(page.includes('{canMessage&&<button type="button" className="primary" onClick={()=>setAnnouncing(true)}'));
 assert.ok(page.includes('{!viewOnly&&<button type="button" className="secondary danger"'));
 // The button still asks why and sends the reason for the Audit Trail.
 assert.ok(page.includes(`'X-Audit-Reason':reason.trim()`));assert.ok(page.includes("A reason is required for the Audit Trail."));
 // The server: the same two gates in front, and the rule asked again inside.
 assert.ok(FORCE_CLOSE.startsWith("app.delete('/api/user-sessions/:sessionId',requireSuper,requireAdministrator,async(req,res,next)=>{"));
 assert.ok(FORCE_CLOSE.includes("if(!canForceCloseUserSessions(req.session))return res.status(403).json({error:'Only an MIS administrator can force close a session.'});"));
 assert.ok(FORCE_CLOSE.indexOf('canForceCloseUserSessions(req.session)')<FORCE_CLOSE.indexOf('FROM auth_sessions'),'asked before anything is read');
});

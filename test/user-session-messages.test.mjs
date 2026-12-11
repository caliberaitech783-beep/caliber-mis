// Announce to all users and Message on User Sessions for MIS administrators, and every MIS login receiving them.
// Owner, 7 Dec 2026: "Yes, fix it" (announcements and administrators' messages never reached an MIS login), then, told
// that every login of Pulse-II is an MIS login and nobody could send one, "MIS administrators".
// The requests are run as the server runs them: requireSession / requireSuper with the MIS login list, requireAdministrator,
// then the handlers, each taken from the server's own source, on a small stand-in for the three tables.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {readFileSync} from 'node:fs';
import {authorizeMisRequest,misRequestAllowed} from '../shared/mis-application-access.mjs';
import {canForceCloseUserSessions,canMessageUsers,isSessionViewOnlyUser} from '../shared/user-session-access.mjs';
import {misProfilePermissions} from '../shared/mis-permissions.mjs';
import {ANNOUNCEMENT_ACTIVE_DAYS,announcementImageError,announcementReaderKey,announcementReaderKeys,announcementValidationError,normalizeAnnouncement} from '../server/rules/announcement.mjs';
import {normalizeSessionMessage,sessionMessagePayloadValidationError} from '../server/rules/session-message.mjs';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const server=read('server.mjs'),screen=read('src/main.jsx');
const piece=(start,end='\n});\n')=>{const a=server.indexOf(start);assert.ok(a>=0,'not found: '+start);const b=server.indexOf(end,a);assert.ok(b>a,'not closed: '+start);return server.slice(a,b+end.length);};
const SOURCE=[
 piece('async function readSession(req){','\n}\n'),piece('async function requireSession(req,res,next){','\n}\n'),
 piece('async function requireSuper(req,res,next){','\n}\n'),piece('function requireAdministrator(req,res,next){','\n}\n'),
 piece("app.get('/api/session-messages',"),piece("app.patch('/api/session-messages/:messageId/dismiss',"),
 piece("app.get('/api/announcements/pending',"),piece("app.patch('/api/announcements/:announcementId/acknowledge',"),
 piece("app.post('/api/announcements',"),piece("app.patch('/api/announcements/:announcementId/withdraw',"),
 piece("app.post('/api/user-sessions/:sessionId/messages',"),
].join('\n');

const misLogin=(login,pages)=>({role:'super',name:login.toUpperCase(),login,userType:'Super User',assignedRole:'',permissions:misProfilePermissions({misDesktopAccess:pages,misMobileAccess:[]})});
const coreLogin=(login,adminLevel)=>({role:'super',name:login.toUpperCase(),login,userType:'Super User',assignedRole:'',permissions:{adminLevel}});
const TOKENS={administrator:'11111111-1111-4111-8111-111111111111',site:'22222222-2222-4222-8222-222222222222',siteOtherPc:'22222222-2222-4222-8222-333333333333',
 clerk:'66666666-6666-4666-8666-666666666666',viewOnly:'33333333-3333-4333-8333-333333333333',coreAdmin:'44444444-4444-4444-8444-444444444444'};
const publicId=name=>TOKENS[name].replace(/^.{8}/,'aaaaaaaa');

function world({listSlips=false}={}){
 const sessions=new Map([
  ['administrator',misLogin('misadmin',['Dashboard','Users & employees','Reports'])],
  ['site',misLogin('sitemis',['Dashboard','Vehicle Log Book','Reports'])],
  ['siteOtherPc',misLogin('sitemis',['Dashboard','Vehicle Log Book','Reports'])],
  ['clerk',misLogin('clerk',[])],
  ['viewOnly',misLogin('mahakdudani',['Dashboard','Users & employees'])],
  ['coreAdmin',coreLogin('coreadmin','Admin')],
 ].map(([name,profile])=>[TOKENS[name],{...profile,sessionId:publicId(name)}]));
 const announcements=[],closed=[],messages=[];
 const pool={query:async(sql,values=[])=>{
  const text=String(sql).replace(/\s+/g,' ').trim();
  if(text.startsWith('INSERT INTO announcements (message,sender_login,sender_name,image_data)')){
   const row={id:announcements.length+1,message:values[0],senderLogin:values[1],senderName:values[2],image:values[3],createdAt:new Date(),withdrawn:null};announcements.push(row);
   return {rows:[{id:row.id,createdAt:row.createdAt}]};}
  if(text.startsWith('SELECT a.id,a.message,a.sender_name AS "senderName",a.sender_login AS "senderLogin",a.created_at AS "createdAt", (a.image_data<>\'\') AS "hasImage" FROM announcements a WHERE a.withdrawn_at IS NULL')){
   assert.equal(values[1],ANNOUNCEMENT_ACTIVE_DAYS);
   return {rows:announcements.filter(row=>!row.withdrawn&&!closed.some(mark=>mark.id===row.id&&values[0].includes(mark.key))).map(({id,message,senderName,senderLogin,createdAt,image})=>({id,message,senderName,senderLogin,createdAt,hasImage:image!==''}))};}
  if(text==='SELECT id FROM announcements WHERE id=$1 AND withdrawn_at IS NULL'){const found=announcements.filter(row=>row.id===values[0]&&!row.withdrawn);return {rows:found,rowCount:found.length};}
  if(text.startsWith('INSERT INTO announcement_acknowledgements (announcement_id,reader_key,reader_name)')){if(!closed.some(mark=>mark.id===values[0]&&mark.key===values[1]))closed.push({id:values[0],key:values[1]});return {rows:[]};}
  if(text.startsWith('UPDATE announcements SET withdrawn_at=NOW(),withdrawn_by=$2 WHERE id=$1 AND withdrawn_at IS NULL')){const row=announcements.find(item=>item.id===values[0]&&!item.withdrawn);if(row)row.withdrawn=values[1];return {rows:row?[{id:row.id}]:[],rowCount:row?1:0};}
  if(text.startsWith('SELECT session_public_id AS "sessionId",employee_name AS "name",login_name AS "login", last_seen_at>NOW()-INTERVAL \'2 minutes\' AS online FROM auth_sessions WHERE session_public_id=$1')){
   const found=[...sessions.values()].find(row=>row.sessionId===values[0]);return {rows:found?[{sessionId:found.sessionId,name:found.name,login:found.login,online:true}]:[]};}
  if(text.startsWith('INSERT INTO session_messages (target_session_public_id,target_login,target_name,sender_login,sender_name,message,audio_data)')){
   const row={id:messages.length+1,target:values[0],senderLogin:values[3],senderName:values[4],message:values[5],audioData:values[6],createdAt:new Date(),dismissed:false};messages.push(row);return {rows:[{id:row.id,createdAt:row.createdAt}]};}
  if(text.startsWith('SELECT id,message,audio_data AS "audioData",sender_name AS "senderName",sender_login AS "senderLogin",created_at AS "createdAt" FROM session_messages WHERE target_session_public_id=$1 AND dismissed_at IS NULL'))
   return {rows:messages.filter(row=>row.target===values[0]&&!row.dismissed).map(({id,message,audioData,senderName,senderLogin,createdAt})=>({id,message,audioData,senderName,senderLogin,createdAt}))};
  if(text.startsWith('UPDATE session_messages SET dismissed_at=NOW() WHERE id=$1 AND target_session_public_id=$2 AND dismissed_at IS NULL')){
   const row=messages.find(item=>item.id===values[0]&&item.target===values[1]&&!item.dismissed);if(row)row.dismissed=true;return {rows:row?[{id:row.id}]:[],rowCount:row?1:0};}
  throw new Error('a statement this test does not expect: '+text.slice(0,140));
 }};
 const app=express(),audits=[];
 app.use(express.json());
 app.use((req,res,next)=>{res.on('finish',()=>{if(req.audit)audits.push({status:res.statusCode,by:req.session?.login,...req.audit});});next();});
 const scope={app,pool,sessionStore:{get:async token=>sessions.get(token)||null},process:{env:{MIS_SSO_MODE:'client'}},console,
  // "The list slips": a later change to the MIS login list that lets every address through for every MIS login.
  authorizeMisRequest:listSlips?async()=>true:authorizeMisRequest,isSessionViewOnlyUser,canMessageUsers,
  ANNOUNCEMENT_ACTIVE_DAYS,announcementImageError,announcementReaderKey,announcementReaderKeys,announcementValidationError,normalizeAnnouncement,
  normalizeSessionMessage,sessionMessagePayloadValidationError,generalUserCanAccessMenu:()=>true};
 new Function(...Object.keys(scope),SOURCE)(...Object.values(scope));
 app.use((error,_req,res,_next)=>res.status(500).json({error:error.message}));
 return {app,announcements,messages,audits};
}
async function serve(app,run){
 const listener=app.listen(0,'127.0.0.1');await new Promise(resolve=>listener.once('listening',resolve));
 const origin='http://127.0.0.1:'+listener.address().port;
 const ask=async(who,method,address,body)=>{
  const response=await fetch(origin+address,{method,headers:{...(who?{Authorization:'Bearer '+TOKENS[who]}:{}),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  return {status:response.status,body:await response.json().catch(()=>({}))};
 };
 try{await run(ask);}finally{await new Promise(resolve=>listener.close(resolve));}
}
const REFUSED={status:403,body:{error:'This MIS menu is not assigned to your login.'}};

test('who may send: the people of Force close, an MIS login only as an MIS administrator',()=>{
 const administrator=misLogin('misadmin',['Dashboard','Users & employees']),site=misLogin('sitemis',['Vehicle Log Book','Reports']);
 assert.equal(canMessageUsers(administrator),true);assert.equal(canMessageUsers(site),false);
 assert.equal(canMessageUsers(misLogin('m',[])),false,'the Admin label every MIS login carries gives nothing');
 assert.equal(canMessageUsers(coreLogin('core','Super Admin')),true);assert.equal(canMessageUsers(coreLogin('core','Manager')),false);
 assert.equal(canMessageUsers(misLogin('mahakdudani',['Users & employees'])),false,'the view-only login stays view only');
 for(const session of [administrator,site,coreLogin('core','Admin'),misLogin('mahakdudani',['Users & employees']),null,{}])assert.equal(canMessageUsers(session),canForceCloseUserSessions(session));
});

test('the MIS login list: an MIS administrator sends, every MIS login reads and closes, nothing else is opened',()=>{
 const administrator=misLogin('misadmin',['Dashboard','Users & employees']),site=misLogin('sitemis',['Dashboard','Vehicle Log Book','Reports']);
 const allowed=(session,method,path)=>misRequestAllowed(session,{method,path,query:{},params:{}});
 const id=publicId('site');
 for(const [method,path] of [['POST','/api/announcements'],['PATCH','/api/announcements/3/withdraw'],['POST','/api/user-sessions/'+id+'/messages']]){
  assert.equal(allowed(administrator,method,path),true,'MIS administrator '+method+' '+path);
  assert.equal(allowed(site,method,path),false,'site MIS login '+method+' '+path);
 }
 // The administrators' own list of the last announcements (the Announce window reads it) is theirs alone.
 assert.equal(allowed(administrator,'GET','/api/announcements'),true);assert.equal(allowed(site,'GET','/api/announcements'),false);
 for(const [method,path] of [
  ['PUT','/api/announcements'],['PATCH','/api/announcements'],['DELETE','/api/announcements'],['POST','/api/announcements/3/withdraw'],['PATCH','/api/announcements/x/withdraw'],
  ['PATCH','/api/announcements/3/withdraw/'],['GET','/api/user-sessions/'+id+'/messages'],['PATCH','/api/user-sessions/'+id+'/messages'],['POST','/api/user-sessions/all/messages'],
  ['POST','/api/user-sessions/'+id.toUpperCase()+'/messages'],['POST','/api/user-sessions/'+id+'/messages/'],['POST','/api/user-sessions/'+id+'/assistance'],
  ['GET','/api/remote-assistance/current'],['PATCH','/api/remote-assistance/'+id+'/respond'],['DELETE','/api/user-login-history'],
 ])assert.equal(allowed(administrator,method,path),false,'MIS administrator '+method+' '+path);
});

test('an announcement: sent by an MIS administrator, shown to every MIS login until that login closes it, withdrawn by an administrator',async()=>{
 const {app,announcements,audits}=world();
 await serve(app,async ask=>{
  assert.equal((await ask('','GET','/api/announcements/pending')).status,401);
  assert.deepEqual((await ask('site','GET','/api/announcements/pending')).body,{announcements:[]});
  // A site MIS login and a login with no page at all send nothing.
  for(const who of ['site','clerk'])assert.deepEqual(await ask(who,'POST','/api/announcements',{message:'x'}),REFUSED,who);
  assert.deepEqual(await ask('viewOnly','POST','/api/announcements',{message:'x'}),{status:403,body:{error:'Your User Sessions access is view only.'}});
  assert.equal(announcements.length,0);
  assert.equal((await ask('administrator','POST','/api/announcements',{message:'   '})).status,400);
  const sent=await ask('administrator','POST','/api/announcements',{message:'Lock VLB of Shift A before 2 pm today.'});
  assert.equal(sent.status,201);assert.equal(announcements[0].senderLogin,'misadmin');
  // Every MIS login reads it, the sender too, on every PC of the login.
  for(const who of ['site','siteOtherPc','clerk','administrator']){
   const pending=(await ask(who,'GET','/api/announcements/pending')).body.announcements;
   assert.equal(pending.length,1,who);assert.equal(pending[0].message,'Lock VLB of Shift A before 2 pm today.');assert.equal(pending[0].senderName,'MISADMIN');
  }
  // Closing it is kept by login: it is gone on the login's other PC and stays for everyone else.
  assert.equal((await ask('site','PATCH','/api/announcements/1/acknowledge')).status,204);
  assert.equal((await ask('site','PATCH','/api/announcements/1/acknowledge')).status,204,'closing twice is harmless');
  for(const who of ['site','siteOtherPc'])assert.deepEqual((await ask(who,'GET','/api/announcements/pending')).body,{announcements:[]},who);
  assert.equal((await ask('clerk','GET','/api/announcements/pending')).body.announcements.length,1);
  // Withdrawn: only by an administrator; then nobody is shown it and it cannot be closed.
  assert.deepEqual(await ask('site','PATCH','/api/announcements/1/withdraw'),REFUSED);
  assert.equal((await ask('administrator','PATCH','/api/announcements/1/withdraw')).status,204);
  assert.equal((await ask('administrator','PATCH','/api/announcements/1/withdraw')).status,404);
  assert.deepEqual((await ask('clerk','GET','/api/announcements/pending')).body,{announcements:[]});
  assert.equal((await ask('clerk','PATCH','/api/announcements/1/acknowledge')).status,404);
  // A login that is not an MIS login keeps the rule it had.
  assert.equal((await ask('coreAdmin','POST','/api/announcements',{message:'From a Pulse administrator'})).status,201);
  assert.deepEqual(audits.map(line=>[line.by,line.action,line.status]),[
   ['misadmin','Send announcement',201],['sitemis','Close announcement',204],['sitemis','Close announcement',204],
   ['misadmin','Withdraw announcement',204],['coreadmin','Send announcement',201]]);
 });
});

test('a direct message: sent by an MIS administrator to one session, read and closed only by that session',async()=>{
 const {app,messages,audits}=world();
 await serve(app,async ask=>{
  const target=publicId('site');
  for(const who of ['site','clerk'])assert.deepEqual(await ask(who,'POST','/api/user-sessions/'+publicId('administrator')+'/messages',{message:'x'}),REFUSED,who);
  assert.deepEqual(await ask('viewOnly','POST','/api/user-sessions/'+target+'/messages',{message:'x'}),{status:403,body:{error:'Your User Sessions access is view only.'}});
  assert.equal((await ask('administrator','POST','/api/user-sessions/'+target+'/messages',{message:''})).status,400);
  assert.equal((await ask('administrator','POST','/api/user-sessions/aaaaaaaa-0000-4000-8000-000000000000/messages',{message:'x'})).status,404);
  assert.equal(messages.length,0);
  assert.equal((await ask('administrator','POST','/api/user-sessions/'+target+'/messages',{message:'Please call the office about batch 3.'})).status,201);
  // Only the session it was sent to: not the login's other PC, not another login.
  const inbox=(await ask('site','GET','/api/session-messages')).body.messages;
  assert.equal(inbox.length,1);assert.equal(inbox[0].message,'Please call the office about batch 3.');assert.equal(inbox[0].senderName,'MISADMIN');
  for(const who of ['siteOtherPc','clerk','administrator'])assert.deepEqual((await ask(who,'GET','/api/session-messages')).body,{messages:[]},who);
  assert.equal((await ask('clerk','PATCH','/api/session-messages/1/dismiss')).status,404,'another session cannot close it');
  assert.equal((await ask('site','PATCH','/api/session-messages/1/dismiss')).status,204);
  assert.deepEqual((await ask('site','GET','/api/session-messages')).body,{messages:[]});
  assert.equal((await ask('site','PATCH','/api/session-messages/1/dismiss')).status,404);
  assert.deepEqual(audits.map(line=>[line.by,line.action,line.targetReference]),[['misadmin','Send session message','sitemis'],['sitemis','Close session message','1']]);
 });
});

test('the handlers ask the rule again: a slip in the MIS login list does not let a site login send',async()=>{
 const {app,announcements,messages}=world({listSlips:true});
 const refusal={status:403,body:{error:'Only an MIS administrator can send a message or an announcement.'}};
 await serve(app,async ask=>{
  assert.equal((await ask('administrator','POST','/api/announcements',{message:'One'})).status,201);
  assert.deepEqual(await ask('site','POST','/api/announcements',{message:'x'}),refusal);
  assert.deepEqual(await ask('site','PATCH','/api/announcements/1/withdraw'),refusal);
  assert.deepEqual(await ask('site','POST','/api/user-sessions/'+publicId('clerk')+'/messages',{message:'x'}),refusal);
  assert.equal(announcements.length,1);assert.equal(announcements[0].withdrawn,null);assert.equal(messages.length,0);
 });
});

test('the screen: Announce and Message by that rule; Request access and Delete old activity stay view only for an MIS login',()=>{
 const page=screen.slice(screen.indexOf('function UserSessionsPage({session}) {'),screen.indexOf('\n}\n',screen.indexOf('function UserSessionsPage({session}) {')));
 assert.ok(page.includes('const canMessage=canMessageUsers(session);'));
 assert.ok(page.includes('{canMessage&&<button type="button" className="primary" onClick={()=>setAnnouncing(true)}><MessageCircle /> Announce to all users</button>}'));
 assert.ok(page.includes('<td>{!canMessage?"View only":<button type="button" className="session-message-button" onClick={()=>setMessageTarget(row)} disabled={!row.online||row.current}>'));
 assert.equal(page.match(/\bcanMessage\b/g).length,3,'the rule decides the two buttons and nothing else');
 assert.ok(page.includes(`{row.application==='Tender'?<span>BDMS workspace only</span>:viewOnly?"View only":<RemoteAssistanceAction`));
 assert.ok(page.includes('{!viewOnly&&<button type="button" className="secondary danger"'));
 // The server: the same gates in front of the three sending routes, and the rule asked again inside each.
 for(const start of ["app.post('/api/announcements',requireSuper,requireAdministrator,async(req,res,next)=>{","app.patch('/api/announcements/:announcementId/withdraw',requireSuper,requireAdministrator,async(req,res,next)=>{","app.post('/api/user-sessions/:sessionId/messages',requireSuper,requireAdministrator,async(req,res,next)=>{"])
  assert.ok(server.includes(start+"\n  try{\n    if(!canMessageUsers(req.session))return res.status(403).json({error:'Only an MIS administrator can send a message or an announcement.'});"),start);
});

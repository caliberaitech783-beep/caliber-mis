// Report links ask for the sign-in (owner, 7 Dec 2026). He was shown that a report Pulse-II sends as a link (the Audit
// Trail export, the timed ticket and fleet reports, the Director report bundle) opened for anybody who held the link, with
// no session and no line in the Audit Trail, and was asked "Which way should report links be protected?" with SIGN-IN,
// CLOSE and ATTACH. He answered "SIGN-IN".
//
// This file fails if a report link opens without a session again. The requests are sent as the server takes them: the
// audit middleware and its writer, the browser session middleware, requireSession and requireSuper with the MIS login
// list, and the routes, each taken from the server's own source. The stored files and the Audit Trail sit in a real
// PostgreSQL (PGlite) made from the server's own table definitions.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {transformWithOxc} from 'vite';
import {matchClose} from './helpers/audit-lines.mjs';
import {browserSessionMiddleware,SESSION_COOKIE} from '../server/middleware/browser-session-security.mjs';
import {AUDIT_HIDDEN_EVENT_TYPES,auditPayrollRefusal,auditRepeatGate,auditRouteDetails,auditShouldRecord,auditSubmittedFields} from '../server/rules/audit-trail.mjs';
import {siteReportFilename} from '../server/rules/site-consolidated-report.mjs';
import {accessAllows} from '../shared/admin-access.mjs';
import {auditDetailsRecord} from '../shared/audit-details.mjs';
import {directorReportFilename} from '../shared/director-report-bundle.mjs';
import {isMisAdministrator,requireMisAdministrator} from '../shared/mis-admin-access.mjs';
import {authorizeMisRequest,misRequestAllowed} from '../shared/mis-application-access.mjs';
import {misProfilePermissions} from '../shared/mis-permissions.mjs';
import {generalUserCanAccessMenu} from '../shared/mobile-access.mjs';
import {REPORT_LINK_WORDS,hasReportsMenu,mayOpenReportLink,reportLinkDownload,reportLinkFileName,reportLinkId,reportLinkKind,reportLinkPage,reportLinkRefusal} from '../shared/report-link.mjs';
import {PENDING_REPORT,REPORT_LINK_UNREACHABLE,fetchReportLink,forgetReportLink,keepReportLink,pendingReportLink,reportFileName} from '../src/report-link.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const server=read('server.mjs'),screen=read('src/main.jsx'),box=read('src/report-link.jsx');
// A function or a route exactly as server.mjs holds it, from its first line to the line that closes it.
const piece=(start,end)=>{const a=server.indexOf(start);assert.ok(a>=0,'not found: '+start);const b=server.indexOf(end,a);assert.ok(b>a,'not closed: '+start);return server.slice(a,b+end.length);};
const READ_SESSION=piece('async function readSession(req){','\n}\n');
const REQUIRE_SESSION=piece('async function requireSession(req,res,next){','\n}\n');
const REQUIRE_SUPER=piece('async function requireSuper(req,res,next){','\n}\n');
const LINK=piece("app.get(['/reports/published/:id','/r/:id'],",'\n});\n');
const DOWNLOAD=piece("app.get('/api/reports/links/:id/download',",'\n});\n');
const SEND_WHATSAPP=piece("app.post('/api/reports/director/send-test',",'\n});\n');
const SEND_EMAIL=piece("app.post('/api/reports/director/send-email-test',",'\n});\n');
// The Audit Trail writer and the middleware that calls it, as test/audit-details.test.mjs takes them.
const WRITER=server.slice(server.indexOf('const auditClean='),server.indexOf('async function appendScheduledBackupAudit('));
const useAt=server.indexOf("app.use((req,res,next)=>{\n  if(!req.path.startsWith('/api/')||['/api/health'");
assert.ok(useAt>=0&&WRITER.includes('async function appendAuditEvent(req,event={}){'),'the writer and the audit middleware of server.mjs');
const AUDIT_USE=server.slice(useAt,matchClose(server,useAt+'app.use'.length)+1)+';\n';
const header=name=>new RegExp(`const ${name}='([^']+)';`).exec(server)[1];
// The three tables as server.mjs makes them.
const TABLES=[
 piece('CREATE TABLE IF NOT EXISTS audit_events (','CREATE INDEX IF NOT EXISTS audit_events_outcome_idx ON audit_events (outcome, occurred_at DESC);'),
 piece('CREATE TABLE IF NOT EXISTS audit_log_export_runs (','\n    );'),
 piece('CREATE TABLE IF NOT EXISTS published_reports (','ON published_reports (expires_at);'),
];

const XLSX='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',PDF='application/pdf';
// One stored file of every kind a publisher makes, each with bytes of its own that must never reach the wrong hands.
const FILES=Object.fromEntries(Object.entries({
 audit:{code:'a1b2c3d4e5f60718',name:'Caliber Pulse-Audit-Trail-2026-12-07.xlsx',type:XLSX,days:30},
 activity:{code:'b1b2c3d4e5f60718',name:'Caliber Pulse-User-Activity-2026-12-07.xlsx',type:XLSX,days:30},
 tickets:{code:'c1c2c3d4e5',name:siteReportFilename('CRM','Majri OC','2026-12-07-09','pdf'),type:PDF,days:14},
 fleet:{code:'d1d2c3d4e5f60718',name:siteReportFilename('Fleet','Sasti OC','2026-12-07-09','xlsx'),type:XLSX,days:14},
 director:{code:'e1e2c3d4e5',name:directorReportFilename('Fleet availability','pdf','2026-12-07'),type:PDF,days:14},
 bundle:{code:'f1f2c3d4e5',name:'caliber-pulse-director-reports-2026-12-07.zip',type:'application/zip',days:14},
 // An Audit Trail export whose name says nothing: its code stands on an export run.
 renamed:{code:'9a9b9c9d9e9f0a0b',name:'Old export.xlsx',type:XLSX,days:30},
 // A name no publisher gives.
 stray:{code:'0a0b0c0d0e',name:'salary-register.xlsx',type:XLSX,days:14},
 // Past their days: the files stay stored, the links are refused.
 old:{code:'1a1b1c1d1e',name:siteReportFilename('Fleet','Majri OC','2026-11-01-09','pdf'),type:PDF,days:-3},
 oldAudit:{code:'2a2b2c2d2e2f3a3b',name:'Caliber Pulse-Audit-Trail-2026-10-01.xlsx',type:XLSX,days:-5},
}).map(([key,file])=>[key,{...file,key,id:randomUUID(),bytes:Buffer.from('STORED-FILE:'+key+':'+randomUUID())}]));
const download=key=>reportLinkDownload(FILES[key]?.code||key);

// An MIS login as Pulse issues it (every login of live Pulse-II), and logins of the older Pulse screen.
const misLogin=(login,pages)=>({role:'super',name:login.toUpperCase(),login,userType:'Super User',assignedRole:'',permissions:misProfilePermissions({misDesktopAccess:pages,misMobileAccess:[]})});
const coreLogin=(login,adminLevel,more={})=>({role:'super',name:login.toUpperCase(),login,userType:'Super User',assignedRole:'',permissions:{adminLevel,...more}});
const PEOPLE={
 administrator:misLogin('misadmin',['Dashboard','Users & employees']),             // an MIS administrator without the Reports page
 site:misLogin('sitemis',['Dashboard','Vehicle Log Book','Reports']),               // a site login with the Reports page
 clerk:misLogin('clerk',['Vehicle Log Book']),                                      // a login without the Reports page
 coreAdmin:coreLogin('coreadmin','Admin'),
 coreManager:coreLogin('coremanager','Manager'),                                    // no tab list saved: every tab
 coreManagerNoReports:coreLogin('nomanager','Manager',{tabAccess:['Requests'],mobileTabAccess:['Requests']}),
 general:{role:'normal',name:'GENERAL',login:'general',userType:'Normal User',assignedRole:'General User',permissions:{desktopUserMenuAccess:['Reports']}},
 generalNoReports:{role:'normal',name:'GENERAL2',login:'general2',userType:'Normal User',assignedRole:'General User',permissions:{}},
 fitter:{role:'normal',name:'FITTER',login:'fitter',userType:'Normal User',assignedRole:'Maintenance User',permissions:{}},
};
const TOKENS=Object.fromEntries(Object.keys(PEOPLE).map((name,index)=>[name,`${String(index+1).repeat(8)}-1111-4111-8111-${String(index+1).repeat(12)}`]));
const STRANGER='99999999-9999-4999-8999-999999999999';

async function world(t,{listSlips=false}={}){
 const db=new PGlite();
 for(const sql of TABLES)await db.exec(sql);
 for(const file of Object.values(FILES))
  await db.query(`INSERT INTO published_reports (id,short_code,filename,content_type,file_data,expires_at) VALUES ($1,$2,$3,$4,$5,NOW()+($6||' days')::interval)`,
   [file.id,file.code,file.name,file.type,file.bytes,String(file.days)]);
 await db.query(`INSERT INTO audit_log_export_runs (slot_key,status,audit_report_short_code,user_activity_report_short_code) VALUES ('2026-12-07','Sent',$1,$2),('2026-12-05','Sent',$3,'')`,
  [FILES.audit.code,FILES.activity.code,FILES.renamed.code]);
 const asked=[];
 const pool={query:async(sql,params)=>{
  asked.push(String(sql).replace(/\s+/g,' ').trim());
  const result=await db.query(sql,params);
  // node-postgres hands a bytea column over as a Buffer.
  return {...result,rows:result.rows.map(row=>row.file_data instanceof Uint8Array?{...row,file_data:Buffer.from(row.file_data)}:row)};
 }};
 const sessions=new Map(Object.entries(PEOPLE).map(([name,profile])=>[TOKENS[name],{...profile,sessionId:'public-'+name}]));
 const sessionStore={get:async token=>sessions.get(token)||null};
 const app=express(),sent=[];
 const failures=[],original=console.error;
 console.error=(...args)=>{failures.push(args.join(' '));};
 const scope={app,pool,sessionStore,process:{env:{MIS_SSO_MODE:'client'}},createHash,randomUUID,
  auditRouteDetails,AUDIT_HIDDEN_EVENT_TYPES,auditSubmittedFields,auditRepeatGate,auditShouldRecord,auditPayrollRefusal,auditDetailsRecord,
  AUDIT_REASON_HEADER:header('AUDIT_REASON_HEADER'),AUDIT_DEVICE_ID_HEADER:header('AUDIT_DEVICE_ID_HEADER'),
  // Live runs with the cookie session: the browser session middleware stands where server.mjs puts it, after the audit middleware.
  browserSession:browserSessionMiddleware({enabled:true,env:{}}),jsonBody:express.json(),
  // "The list slips": a later change to the MIS login list that lets these addresses through for every MIS login.
  authorizeMisRequest:listSlips?async()=>true:authorizeMisRequest,
  generalUserCanAccessMenu,accessAllows,isCdirMaster:()=>false,masterAccessAllows:()=>true,requireMisAdministrator,
  reportLinkId,reportLinkPage,reportLinkDownload,reportLinkKind,reportLinkFileName,mayOpenReportLink,reportLinkRefusal,REPORT_LINK_WORDS,
  // The Director bundle's own work is a stand-in that only notes it was reached: it would store report files of every site.
  sendDirectorReportBundle:async()=>{sent.push('whatsapp');return {status:'Sent',links:[]};},
  publicBaseUrl:()=>'https://pulse.test',directorReportWindow:()=>({slotKey:'2026-12-07'}),
  publishDirectorReportFiles:async()=>{sent.push('files');return {links:[],files:[]};},
  publishDirectorReportArchive:async()=>{sent.push('zip');return null;},
  sendDirectorReportEmail:async()=>({sent:true,accepted:[],attachmentCount:0}),
 };
 const {AUDIT_EVENT_PROJECTION}=new Function(...Object.keys(scope),
  WRITER+'\n'+AUDIT_USE+'app.use(browserSession);app.use(jsonBody);\n'+READ_SESSION+REQUIRE_SESSION+REQUIRE_SUPER+LINK+DOWNLOAD+SEND_WHATSAPP+SEND_EMAIL+'\nreturn {AUDIT_EVENT_PROJECTION};')(...Object.values(scope));
 app.use((error,_req,res,_next)=>res.status(500).json({error:error.message}));
 const listener=app.listen(0,'127.0.0.1');await new Promise(resolve=>listener.once('listening',resolve));
 t.after(async()=>{console.error=original;await new Promise(resolve=>{listener.close(resolve);listener.closeAllConnections?.();});await db.close();});
 const origin='http://127.0.0.1:'+listener.address().port;
 const ask=async(who,address,{method='GET',token=who?TOKENS[who]:'',cookie='',body}={})=>{
  const response=await fetch(origin+address,{method,redirect:'manual',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  const bytes=Buffer.from(await response.arrayBuffer());
  let json=null;try{json=JSON.parse(bytes.toString('utf8'));}catch{/* a file or a page, not JSON */}
  return {status:response.status,headers:response.headers,bytes,json,location:response.headers.get('location')||''};
 };
 // The lines of the Audit Trail (those `pick` keeps), once `count` of them are written.
 const lines=async(count,pick=()=>true)=>{
  for(let tries=0;tries<300;tries++){
   const rows=(await db.query(`SELECT ${AUDIT_EVENT_PROJECTION} FROM audit_events ORDER BY id`)).rows.filter(pick);
   if(rows.length>=count)return rows;
   await new Promise(resolve=>setTimeout(resolve,10));
  }
  throw new Error('The Audit Trail line was not written. '+failures.join(' '));
 };
 const storeReads=()=>asked.filter(text=>text.includes('published_reports'));
 const byteReads=()=>asked.filter(text=>text.includes('file_data'));
 return {ask,lines,asked,storeReads,byteReads,sent,db};
}
// No answer to a request may carry the bytes of any stored file but the one that was allowed.
const holdsAnyFile=(bytes,except='')=>Object.values(FILES).some(file=>file.key!==except&&bytes.includes(file.bytes));
const refusal=(status,error)=>({status,json:{error}});
const answer=result=>({status:result.status,json:result.json});
const SIGN_IN='Your sign-in has expired. Please sign in again.',NOT_ASSIGNED='This MIS menu is not assigned to your login.';

test('which stored file is what: every name a publisher gives is known, and a name nobody gives is the strictest kind',()=>{
 for(const key of ['audit','activity','renamed','oldAudit'])assert.equal(reportLinkKind(FILES[key].name,{auditExport:key==='renamed'}),'audit',key);
 for(const key of ['tickets','fleet','director','bundle','old'])assert.equal(reportLinkKind(FILES[key].name),'report',key);
 assert.equal(reportLinkKind(FILES.stray.name),'other');
 // A code on an Audit Trail export run makes the file an audit file whatever it is called.
 assert.equal(reportLinkKind(FILES.fleet.name,{auditExport:true}),'audit');
 for(const name of ['',null,undefined,'report.pdf','Caliber-Pulse-Salary-Majri-2026.xlsx','director.pdf','Caliber-Pulse-Fleet-x.exe','x/Caliber-Pulse-Fleet-a-b.pdf','caliber-pulse-director-reports-.zip.exe'])
  assert.equal(reportLinkKind(name),'other',String(name));
 assert.equal(reportLinkKind('caliber pulse-audit-trail-2026.xlsx'),'audit','the letter case of a name never widens it');
 assert.equal(reportLinkKind('Caliber-Pulse-Audit-Trail-2026.xlsx'),'audit');
 // The publishers of server.mjs: five places store a report file, with these names. A sixth place, or another name,
 // fails here until its kind is decided in shared/report-link.mjs (an undecided name opens for MIS administrators only).
 assert.equal(server.split('INSERT INTO published_reports').length-1,5,'the places that store a report file');
 for(const name of ["siteReportFilename('CRM',scopeLabel,slotKey,'pdf')","pdfFilename.replace(/\\.pdf$/i,'.xlsx')","siteReportFilename('Fleet',site,slotKey,'pdf'),xlsxFilename=siteReportFilename('Fleet',site,slotKey,'xlsx')",
  "directorReportFilename(table.title,'pdf',slotKey)","directorReportFilename(table.title,'xlsx',slotKey)","const filename=`caliber-pulse-director-reports-${slotKey}.zip`;",
  "filename:`Caliber Pulse-Audit-Trail-${slotKey}.xlsx`","filename:`Caliber Pulse-User-Activity-${slotKey}.xlsx`"])
  assert.ok(server.includes(name),'the file name of a publisher: '+name);
 // The messages are as they were: they still carry the short address.
 assert.equal(server.split('${baseUrl}/r/${').length-1,7);assert.ok(server.includes('return `${publicBaseUrl()}/r/${shortCode}`;'));
});

test('who may open which file: Audit Trail and User Activity only an MIS administrator, fleet and ticket reports a login with the Reports menu',()=>{
 const {administrator,site,clerk,coreAdmin,coreManager,coreManagerNoReports,general,generalNoReports,fitter}=PEOPLE;
 // The Admin label every MIS login carries is not what decides.
 assert.equal(site.permissions.adminLevel,'Admin');assert.equal(isMisAdministrator(site),false);assert.equal(isMisAdministrator(administrator),true);
 const may=session=>['audit','report','other'].map(kind=>mayOpenReportLink(session,kind));
 assert.deepEqual(may(administrator),[true,true,true],'an MIS administrator opens every stored report file, also without the Reports page');
 assert.deepEqual(may(site),[false,true,false]);
 assert.deepEqual(may(clerk),[false,false,false]);
 assert.deepEqual(may(coreAdmin),[true,true,true]);
 assert.deepEqual(may(coreManager),[false,true,false]);
 assert.deepEqual(may(coreManagerNoReports),[false,false,false]);
 assert.deepEqual(may(general),[false,true,false]);
 assert.deepEqual(may(generalNoReports),[false,false,false]);
 assert.deepEqual(may(fitter),[false,false,false]);
 for(const nobody of [null,undefined,{},{permissions:{}},{role:'normal'},{role:'normal',assignedRole:'General User'}])assert.deepEqual(may(nobody),[false,false,false]);
 // A Super User of the older screen whose tab list was never saved has every tab there, the Reports tab too.
 assert.deepEqual(may({role:'super'}),[false,true,false]);
 assert.deepEqual([site,clerk,administrator].map(hasReportsMenu),[true,false,false]);
 // The Reports page ticked on the mobile side only counts too, as everywhere else.
 assert.equal(hasReportsMenu({role:'super',permissions:misProfilePermissions({misDesktopAccess:[],misMobileAccess:['Reports']})}),true);
 assert.equal(reportLinkRefusal('report'),REPORT_LINK_WORDS.reports);
 for(const kind of ['audit','other','',undefined])assert.equal(reportLinkRefusal(kind),REPORT_LINK_WORDS.administrators);
 // The code of a link, and the two addresses made from it.
 for(const good of ['a1b2c3d4e5','A1B2C3D4E5F60718',FILES.fleet.id])assert.equal(reportLinkId(' '+good+' '),good);
 for(const bad of ['','abc12','a'.repeat(37),'a1b2c3d4e5/..','a1b2 c3d4e5','a1b2c3d4e5?x=1','../../etc/passwd',null,undefined,{}])assert.equal(reportLinkId(bad),'',String(bad));
 assert.equal(reportLinkPage('a1b2c3d4e5'),'/?report=a1b2c3d4e5');assert.equal(reportLinkDownload('a1b2c3d4e5'),'/api/reports/links/a1b2c3d4e5/download');
 assert.equal(reportLinkFileName('a"b\r\nSet-Cookie: x=1/..\\d é.xlsx'),'ab-Set-Cookie: x=1..d -.xlsx');assert.equal(reportLinkFileName(''),'report');
});

test('the MIS login list: the file only by a read of its own address, and the Director bundle only for an MIS administrator',()=>{
 const {administrator,site,clerk}=PEOPLE;
 const allowed=(session,method,path)=>misRequestAllowed(session,{method,path});
 const address=download('fleet');
 // Every signed-in MIS login may ask at the file address, and the handler decides who gets which file. The list refuses a
 // request before the session is attached to it, so a login refused here would be written in the Audit Trail without its
 // name: "every refused try is written" means who tried and which file.
 for(const method of ['GET','HEAD'])for(const session of [site,administrator,clerk])assert.equal(allowed(session,method,address),true,method);
 assert.equal(allowed(clerk,'GET',reportLinkDownload(FILES.fleet.id)),true,'by the file id too');
 // Only as it is written, in small letters: the server matches an address whatever its letter case, the Audit Trail does not.
 for(const path of ['/API/reports/links/a1b2c3d4e5/download','/Api/reports/links/a1b2c3d4e5/download','/api/Reports/links/a1b2c3d4e5/download','/api/reports/Links/a1b2c3d4e5/download',
  '/api/reports/links/a1b2c3d4e5/Download','/API/REPORTS/LINKS/A1B2C3D4E5/DOWNLOAD'])
  for(const session of [administrator,site,clerk])assert.equal(allowed(session,'GET',path),false,path);
 assert.equal(allowed(site,'GET','/api/reports/links/A1B2C3D4E5F60718/download'),true,'the code alone may hold capitals');
 for(const method of ['POST','PUT','PATCH','DELETE'])for(const session of [administrator,site,clerk])assert.equal(allowed(session,method,address),false,method);
 // Nothing else under this address is open, to an MIS administrator either.
 for(const path of ['/api/reports/links','/api/reports/links/','/api/reports/links/a1b2c3d4e5','/api/reports/links/a1b2c3d4e5/','/api/reports/links/a1b2c3d4e5/download/',
  '/api/reports/links/a1b2c3d4e5/download/x','/api/reports/links/abc12/download','/api/reports/links/a1b2c3d4e5/delete','/api/reports/links/all/download/all','/api/reports/linksx/a1b2c3d4e5/download'])
  for(const session of [administrator,site,clerk])assert.equal(allowed(session,'GET',path),false,path);
 // The Director report bundle: until 7 Dec 2026 the rule for every address beginning /api/report let a Reports login send it.
 for(const path of ['/api/reports/director/send-test','/api/reports/director/send-email-test','/api/reports/director/send-test/','/api/reports/director/send-anything']){
  assert.equal(allowed(administrator,'POST',path),true,path);
  for(const session of [site,clerk])assert.equal(allowed(session,'POST',path),false,path);
  for(const session of [administrator,site,clerk])assert.equal(allowed(session,'GET',path),false,'GET '+path);
 }
 // Its timing line is read as before, by a login with the Reports page.
 assert.equal(allowed(site,'GET','/api/reports/director/timing'),true);assert.equal(allowed(clerk,'GET','/api/reports/director/timing'),false);
});

test('no session, no file: the address in a message hands out nothing, and the file address answers 401',async t=>{
 const {ask,storeReads,byteReads,lines}=await world(t);
 for(const file of Object.values(FILES)){
  // The address a message carries, by its short code and by the file id: it only opens the app, which asks for the sign-in.
  for(const [address,code] of [['/r/'+file.code,file.code],['/reports/published/'+file.id,file.id],['/r/'+file.id,file.id],['/reports/published/'+file.code,file.code]]){
   const link=await ask('',address);
   assert.equal(link.status,302,address);assert.equal(link.location,'/?report='+code);assert.equal(link.headers.get('cache-control'),'no-store');
   assert.equal(holdsAnyFile(link.bytes),false,address);
   assert.equal(link.headers.get('content-disposition'),null);
  }
  // The one address that hands out a file: no session, no file.
  const file401=await ask('',download(file.key));
  assert.deepEqual(answer(file401),refusal(401,SIGN_IN),file.key);assert.equal(holdsAnyFile(file401.bytes),false);
  assert.deepEqual(answer(await ask('',reportLinkDownload(file.id))),refusal(401,SIGN_IN));
 }
 // A sign-in that is not one: a token nobody holds, a cookie nobody holds, the browser's marker with no cookie behind it.
 assert.deepEqual(answer(await ask('',download('fleet'),{token:STRANGER})),refusal(401,SIGN_IN));
 assert.deepEqual(answer(await ask('',download('fleet'),{cookie:`${SESSION_COOKIE}_AAAAAAAAAAAAAAAA=${STRANGER}`})),refusal(401,SIGN_IN));
 const MARKER='Your sign-in has expired. Sign in through Pulse again.';
 assert.deepEqual(answer(await ask('',download('fleet'),{token:'browser-session.AAAAAAAAAAAAAAAA'})),refusal(401,MARKER));
 // A signed-in session changes nothing on the address of the message: it never hands out a file, to anybody.
 for(const who of ['administrator','site']){
  const link=await ask(who,'/r/'+FILES.fleet.code);assert.equal(link.status,302);assert.equal(holdsAnyFile(link.bytes),false);
  const withCookie=await ask('','/r/'+FILES.audit.code,{cookie:`${SESSION_COOKIE}_AAAAAAAAAAAAAAAA=${TOKENS[who]}`});
  assert.equal(withCookie.status,302);assert.equal(holdsAnyFile(withCookie.bytes),false);
 }
 // What is not a code is not a link.
 for(const address of ['/r/abc12','/r/'+'a'.repeat(37),'/r/a1b2c3d4e5%2F..','/reports/published/a1b2%20c3d4e5']){
  const link=await ask('',address);assert.equal(link.status,404,address);assert.equal(link.bytes.toString(),'Report not found');
 }
 // Through all of it the store of report files was never read, and not one byte of a file left it.
 assert.deepEqual(storeReads(),[]);assert.deepEqual(byteReads(),[]);
 // The address of the message writes no Audit Trail line (it hands out nothing); each refused file request did.
 const written=await lines(Object.keys(FILES).length*2+3);
 assert.equal(written.length,Object.keys(FILES).length*2+3);
 for(const line of written)assert.deepEqual([line.outcome,line.statusCode,line.module,line.action,line.actorLogin],['Failed',401,'Report links','Open a report link','']);
 assert.deepEqual([...new Set(written.map(line=>line.reason))].sort(),[SIGN_IN,MARKER].sort());assert.equal(written.filter(line=>line.reason===MARKER).length,1);
});

test('signed in: the file for the login that may open it, a refusal in plain words for every other, the bytes read only after that',async t=>{
 const {ask,byteReads}=await world(t);
 const open=(who,key,more)=>ask(who,download(key),more);
 let handed=0;
 const given=async(who,key,result)=>{
  result||=await open(who,key);handed++;
  const file=FILES[key];
  assert.equal(result.status,200,who+' '+key);assert.ok(result.bytes.equals(file.bytes),who+' gets '+key);
  assert.equal(result.headers.get('content-type'),file.type);
  assert.equal(result.headers.get('content-disposition'),`attachment; filename="${file.name}"`);
  assert.equal(result.headers.get('cache-control'),'private, no-store','never kept by a browser or a proxy');
  assert.equal(result.headers.get('x-content-type-options'),'nosniff');
  assert.equal(byteReads().length,handed,'the bytes are read once for a file handed over');
 };
 const refused=async(who,key,status,error,result)=>{
  result||=await open(who,key);
  assert.deepEqual(answer(result),refusal(status,error),who+' '+key);assert.equal(holdsAnyFile(result.bytes),false);
  assert.equal(byteReads().length,handed,'no bytes are read for a refused request: '+who+' '+key);
 };
 // A site login with the Reports page: the fleet and ticket reports, never the Audit Trail or User Activity.
 for(const key of ['tickets','fleet','director','bundle'])await given('site',key);
 for(const key of ['audit','activity','renamed','stray'])await refused('site',key,403,REPORT_LINK_WORDS.administrators);
 // A login without the Reports page: no file of any kind, told so in the report's own words.
 for(const key of ['tickets','fleet','director','bundle'])await refused('clerk',key,403,REPORT_LINK_WORDS.reports);
 for(const key of ['audit','activity','renamed','stray'])await refused('clerk',key,403,REPORT_LINK_WORDS.administrators);
 // An MIS administrator: every file, also without the Reports page.
 for(const key of ['audit','activity','renamed','stray','tickets','fleet','director','bundle'])await given('administrator',key);
 // By the file id as by the short code.
 await given('site','fleet',await ask('site',reportLinkDownload(FILES.fleet.id)));
 await refused('site','audit',403,REPORT_LINK_WORDS.administrators,await ask('site',reportLinkDownload(FILES.audit.id)));
 // The cookie of a signed-in browser, as live sends it, is a session like any other.
 const cookie=who=>({token:'',cookie:`${SESSION_COOKIE}_AAAAAAAAAAAAAAAA=${TOKENS[who]}`});
 await given('site','tickets',await open('',  'tickets',cookie('site')));
 await refused('site','audit',403,REPORT_LINK_WORDS.administrators,await open('','audit',cookie('site')));
 await given('administrator','audit',await open('','audit',cookie('administrator')));
 // A link past its days is refused and its file stays stored; a login that may not open the file is not told even that.
 await refused('site','old',410,REPORT_LINK_WORDS.expired);await refused('administrator','old',410,REPORT_LINK_WORDS.expired);
 await refused('administrator','oldAudit',410,REPORT_LINK_WORDS.expired);await refused('site','oldAudit',403,REPORT_LINK_WORDS.administrators);
 await refused('clerk','old',403,REPORT_LINK_WORDS.reports);await refused('clerk','oldAudit',403,REPORT_LINK_WORDS.administrators);
 // A code nobody stored.
 for(const who of ['site','administrator'])await refused(who,'zzzzzzzzzz',404,REPORT_LINK_WORDS.unknown);
 await refused('site','unknown',404,REPORT_LINK_WORDS.unknown,await ask('site',reportLinkDownload(randomUUID())));
 // Logins of the older Pulse screen keep the same rule: an Admin every file, a login with the Reports menu the reports.
 for(const key of ['audit','stray','fleet'])await given('coreAdmin',key);
 await given('coreManager','fleet');await refused('coreManager','audit',403,REPORT_LINK_WORDS.administrators);
 await refused('coreManagerNoReports','fleet',403,REPORT_LINK_WORDS.reports);
 await given('general','bundle');await refused('general','activity',403,REPORT_LINK_WORDS.administrators);
 await refused('generalNoReports','fleet',403,'You do not have access to Reports.');
 await refused('fitter','fleet',403,REPORT_LINK_WORDS.reports);
});

test('the handler alone decides: with the MIS login list letting every address through, nobody gets a file they may not open',async t=>{
 const {ask,byteReads}=await world(t,{listSlips:true});
 for(const key of ['tickets','fleet','director','bundle']){
  const result=await ask('clerk',download(key));
  assert.deepEqual(answer(result),refusal(403,REPORT_LINK_WORDS.reports),key);assert.equal(holdsAnyFile(result.bytes),false);
 }
 for(const who of ['clerk','site'])for(const key of ['audit','activity','renamed','stray']){
  const result=await ask(who,download(key));
  assert.deepEqual(answer(result),refusal(403,REPORT_LINK_WORDS.administrators),who+' '+key);assert.equal(holdsAnyFile(result.bytes),false);
 }
 assert.deepEqual(byteReads(),[]);
 assert.deepEqual(answer(await ask('',download('fleet'))),refusal(401,SIGN_IN),'and no session is still no file');
});

test('every opening and every refused try is a line in the Audit Trail: who, which file, the outcome, and nothing of the file',async t=>{
 const {ask,lines}=await world(t);
 const steps=[
  ['','/r/'+FILES.fleet.code,null],
  ['',download('fleet'),{outcome:'Failed',statusCode:401,actorLogin:'',targetReference:FILES.fleet.code,reason:SIGN_IN}],
  // A signed-in login that may not open the file: written with its name and the file's name.
  ['clerk',download('fleet'),{outcome:'Failed',statusCode:403,actorLogin:'clerk',targetReference:FILES.fleet.name,reason:REPORT_LINK_WORDS.reports}],
  ['clerk',download('audit'),{outcome:'Failed',statusCode:403,actorLogin:'clerk',targetReference:FILES.audit.name,reason:REPORT_LINK_WORDS.administrators}],
  ['site',download('audit'),{outcome:'Failed',statusCode:403,actorLogin:'sitemis',targetReference:FILES.audit.name,reason:REPORT_LINK_WORDS.administrators}],
  ['site',download('old'),{outcome:'Failed',statusCode:410,actorLogin:'sitemis',targetReference:FILES.old.name,reason:REPORT_LINK_WORDS.expired}],
  ['site',download('zzzzzzzzzz'),{outcome:'Failed',statusCode:404,actorLogin:'sitemis',targetReference:'zzzzzzzzzz',reason:REPORT_LINK_WORDS.unknown}],
  ['site',download('fleet'),{outcome:'Success',statusCode:200,actorLogin:'sitemis',targetReference:FILES.fleet.name,reason:''}],
  ['administrator',download('audit'),{outcome:'Success',statusCode:200,actorLogin:'misadmin',targetReference:FILES.audit.name,reason:''}],
 ];
 let expected=0;
 for(const [who,address,line] of steps){
  await ask(who,address);
  if(line)expected++;
  const written=await lines(expected);
  assert.equal(written.length,expected,'after '+address);
  if(!line)continue;
  const last=written.at(-1);
  assert.deepEqual({eventType:last.eventType,module:last.module,action:last.action,requestMethod:last.requestMethod,requestPath:last.requestPath},
   {eventType:'Report',module:'Report links',action:'Open a report link',requestMethod:'GET',requestPath:address});
  for(const [name,value] of Object.entries(line))assert.equal(last[name],value,address+' '+name);
  assert.deepEqual(last.changedFields,[]);assert.ok(last.details==null||Object.keys(last.details).length===0,'no detail of the file is kept');
 }
 const everyLine=await lines(expected),all=JSON.stringify(everyLine);
 for(const file of Object.values(FILES))assert.equal(all.includes(file.bytes.toString()),false,'no byte of '+file.key+' is in the Audit Trail');
 // Only a try with no sign-in is a line without a name: every signed-in try, refused or not, says who.
 for(const line of everyLine)assert.equal(line.actorLogin==='',line.statusCode===401,line.requestPath+' '+line.statusCode);
 // The Audit Trail records a successful read of this address by its own rule, also if the handler named no event type.
 assert.equal(auditShouldRecord('GET',download('fleet'),{statusCode:200}),true);
 assert.deepEqual(auditRouteDetails('GET',download('fleet')),{module:'Report links',eventType:'Report',action:'Open a report link'});
 assert.equal(AUDIT_HIDDEN_EVENT_TYPES.has('Report'),false);
});

test('only the address as it is written: another spelling opens nothing, so no file leaves without a line in the Audit Trail',async t=>{
 // The server matches an address whatever its letter case, and with a slash at its end. The Audit Trail (and the cookie
 // session) know only /api/ as written. Found on the private copy on 7 Dec 2026: an administrator asking
 // /API/reports/links/<code>/download with a session token got the whole file and the Audit Trail got no line.
 const {ask,byteReads,lines}=await world(t);
 const code=FILES.fleet.code;
 const spellings=['/API/reports/links/'+code+'/download','/Api/reports/links/'+code+'/download','/API/REPORTS/LINKS/'+code+'/DOWNLOAD','/aPi/reports/links/'+code+'/download',
  '/api/Reports/links/'+code+'/download','/api/reports/LINKS/'+code+'/download','/api/reports/links/'+code+'/Download','/api/reports/links/'+code+'/download/','/api/reports/links/'+code.toUpperCase()+'/download'];
 // Each of these may open this file at the address as written: an MIS administrator, a site login with the Reports page,
 // and an Admin and a Manager of the older screen, for whom the MIS login list decides nothing.
 const people=['administrator','site','coreAdmin','coreManager'];
 for(const who of people)for(const address of spellings){
  const result=await ask(who,address);
  assert.notEqual(result.status,200,who+' '+address);assert.equal(holdsAnyFile(result.bytes),false,who+' '+address);
 }
 assert.deepEqual(byteReads(),[],'no byte of a file is read for another spelling');
 // A refused try is written too: every spelling that begins /api/ in small letters left a Failed line of Report links
 // for each of the four, and none of them a Success line. (A spelling that does not begin /api/ as written is not seen
 // by the Audit Trail at all; it opened nothing.)
 const seen=spellings.filter(address=>address.startsWith('/api/'));
 const tries=await lines(seen.length*people.length,line=>line.outcome==='Failed');
 assert.equal(tries.length,seen.length*people.length);
 for(const address of seen){
  const written=tries.filter(line=>line.requestPath===address);
  assert.equal(written.length,people.length,address);
  for(const line of written)assert.deepEqual([line.module,line.action,line.eventType,line.statusCode>=400],['Report links','Open a report link','Report',true],address);
 }
 assert.deepEqual(auditRouteDetails('GET','/api/Reports/Links/'+code+'/Download'),{module:'Report links',eventType:'Report',action:'Open a report link'});
 // At the address as written each of them gets the file, and every file that left has its line: as many Success lines
 // as files handed over, each at the address as written, with the login's name.
 for(const who of people){const result=await ask(who,download('fleet'));assert.equal(result.status,200,who);assert.ok(result.bytes.equals(FILES.fleet.bytes));}
 const opened=await lines(people.length,line=>line.outcome==='Success');
 assert.equal(byteReads().length,people.length);assert.equal(opened.length,people.length,'as many Success lines as files handed over');
 for(const line of opened)assert.deepEqual([line.requestPath,line.targetReference,line.actorLogin!==''],[download('fleet'),FILES.fleet.name,true]);
 assert.equal((await lines(0)).some(line=>line.outcome==='Success'&&line.requestPath!==download('fleet')),false);
 // In the source: the handler compares the address before it reads anything.
 const compareAt=DOWNLOAD.indexOf('if(!id||req.path!==reportLinkDownload(id))return res.status(404)'),firstRead=DOWNLOAD.indexOf('pool.query(');
 assert.ok(compareAt>0&&firstRead>compareAt,'the address is compared before the store is read');
});

test('the Director report bundle is started only by an MIS administrator, and nothing is stored for anyone else',async t=>{
 const body={recipientPhone:'910000000000',recipientEmail:'nobody@example.invalid'};
 const routes=['/api/reports/director/send-test','/api/reports/director/send-email-test'];
 const {ask,sent}=await world(t);
 for(const address of routes){
  assert.deepEqual(answer(await ask('',address,{method:'POST',body})),refusal(401,SIGN_IN));
  for(const who of ['site','clerk'])assert.deepEqual(answer(await ask(who,address,{method:'POST',body})),refusal(403,NOT_ASSIGNED),who+' '+address);
  for(const who of ['coreManager','coreManagerNoReports'])assert.deepEqual(answer(await ask(who,address,{method:'POST',body})),refusal(403,'Only an authorized MIS administrator can use this feature.'),who);
  for(const who of ['general','fitter'])assert.equal((await ask(who,address,{method:'POST',body})).status,403,who);
 }
 assert.deepEqual(sent,[],'nothing was stored or sent for a login that is not an MIS administrator');
 assert.equal((await ask('administrator',routes[0],{method:'POST',body})).status,200);assert.deepEqual(sent,['whatsapp']);
 assert.equal((await ask('administrator',routes[1],{method:'POST',body})).status,200);assert.deepEqual(sent,['whatsapp','files','zip']);
 assert.equal((await ask('coreAdmin',routes[0],{method:'POST',body})).status,200);
 // The handler asks again: with the MIS login list slipping, a site login with the Reports page is still refused.
 const slipped=await world(t,{listSlips:true});
 for(const address of routes)for(const who of ['site','clerk'])
  assert.deepEqual(answer(await slipped.ask(who,address,{method:'POST',body})),refusal(403,'Only an authorized MIS administrator can use this feature.'),who+' '+address);
 assert.deepEqual(slipped.sent,[]);
 // In the source: the administrator check stands before the handler of both routes.
 assert.ok(SEND_WHATSAPP.startsWith("app.post('/api/reports/director/send-test',requireSuper,requireMisAdministrator,async(req,res,next)=>{"));
 assert.ok(SEND_EMAIL.startsWith("app.post('/api/reports/director/send-email-test',requireSuper,requireMisAdministrator,async(req,res,next)=>{"));
 // No other route of the server stores a report file: the publishers are called by these two routes and by the timers only.
 const routesCalling=[...server.matchAll(/\napp\.(?:get|post|put|patch|delete)\((['"\[][^\n]*)/g)].filter(match=>{
  const end=server.indexOf('\n});\n',match.index);
  return /publish(?:DirectorReportFiles|DirectorReportArchive|CrmReportFiles|AuditWorkbook)\(|sendDirectorReportBundle\(/.test(server.slice(match.index,end));
 }).map(match=>match[1].split(',')[0]);
 assert.deepEqual(routesCalling,["'/api/reports/director/send-test'","'/api/reports/director/send-email-test'"]);
});

test('in the source: one signed-in address reads a stored report file, and the address of a message reads nothing',()=>{
 // The address of the message: no database, no file, only the way into the app.
 assert.ok(LINK.startsWith("app.get(['/reports/published/:id','/r/:id'],(req,res)=>{"));
 for(const word of ['pool','await','file_data','published_reports','res.send(rows','sendFile'])assert.equal(LINK.includes(word),false,'the link address uses '+word);
 assert.ok(LINK.includes('res.redirect(302,reportLinkPage(id));'));
 // The file address: behind requireSession, the rule asked before the bytes are read.
 assert.ok(DOWNLOAD.startsWith("app.get('/api/reports/links/:id/download',requireSession,async(req,res,next)=>{"));
 const ruleAt=DOWNLOAD.indexOf('if(!mayOpenReportLink(req.session,kind))return res.status(403)'),bytesAt=DOWNLOAD.indexOf('SELECT file_data FROM published_reports');
 assert.ok(ruleAt>0&&bytesAt>ruleAt,'the rule is asked before the bytes are read');
 assert.equal(DOWNLOAD.split('file_data').length-1,2,'the bytes are named once in a statement and once when they are sent');
 assert.ok(DOWNLOAD.includes("res.set('Cache-Control','private, no-store');"));assert.equal(/max-age|inline;/.test(DOWNLOAD),false);
 // Nothing stored is changed by opening a link.
 assert.equal(/\b(?:UPDATE|DELETE|INSERT)\b/.test(DOWNLOAD),false);
 // Every statement of the server that reads the report store sits in that one route.
 const readsAt=[...server.matchAll(/FROM published_reports/g)].map(match=>match.index),from=server.indexOf(DOWNLOAD);
 assert.equal(readsAt.length,2);for(const at of readsAt)assert.ok(at>from&&at<from+DOWNLOAD.length,'a read of the report store outside the signed-in route');
 assert.equal(server.split('file_data FROM published_reports').length-1,1);
 assert.equal(/UPDATE published_reports|DELETE FROM published_reports/.test(server),false,'no stored report file is changed or deleted');
 // No other file of the server reads it.
 const files=[];
 const walk=folder=>{for(const name of readdirSync(folder)){const full=path.join(folder,name);if(statSync(full).isDirectory())walk(full);else if(/\.m?js$/.test(name))files.push(full);}};
 walk(path.join(root,'server'));walk(path.join(root,'shared'));
 assert.ok(files.length>100);
 for(const file of files){
  const text=readFileSync(file,'utf8');
  assert.equal(/(?:FROM|INTO|UPDATE)\s+published_reports/i.test(text),false,path.relative(root,file)+' reads or writes the report store');
 }
 // No other address of the server is served outside /api/ with a code in it.
 assert.equal(server.split("'/r/:id'").length-1,1);assert.equal(server.split("/reports/published/").length-1,1);
});

// ---- The screen ----

const memory=()=>{const values=new Map();return {values,getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};};
const broken={getItem(){throw Error('off');},setItem(){throw Error('off');},removeItem(){throw Error('off');}};
const tab=(search,pathname='/')=>{
 const location={pathname,search,hash:''},moves=[];
 const history={state:null,replaceState:(_state,_title,address)=>{moves.push(address);const url=new URL(address,'http://pulse.test');location.pathname=url.pathname;location.search=url.search;location.hash=url.hash;}};
 return {location,history,moves};
};

test('the screen: the code of a link leaves the address at once, stays in the tab through the sign-in, and is gone after the file',async()=>{
 // At page load: out of the address, into the tab. The rest of the address stays.
 const store=memory(),page=tab('?report=a1b2c3d4e5&page=salary-processing');
 assert.equal(keepReportLink({...page,store}),'a1b2c3d4e5');
 assert.equal(page.location.search,'?page=salary-processing');assert.equal(store.getItem(PENDING_REPORT),'a1b2c3d4e5');
 assert.equal(pendingReportLink({location:page.location,store}),'a1b2c3d4e5');
 // The Pulse sign-in leaves the tab and comes back to '/': its own kept page uses another key, and the code is still there.
 const signin=read('src/mis-shared-signin.jsx').replace(/^import .*;\n/gm,'').replaceAll('export function','function');
 const {code}=await transformWithOxc(signin,'shared-signin.jsx',{jsx:{runtime:'classic'}});
 const {rememberReturnPage,returnAddress}=new Function('React','useState','useEffect',code+';return {rememberReturnPage,returnAddress};')({},()=>[],()=>{});
 rememberReturnPage(page.location.search,store);
 assert.equal(returnAddress(store),'/?page=salary-processing');
 const back=tab('?misCredentialReady=1');
 assert.equal(keepReportLink({...back,store}),'','a page with no link in its address');assert.deepEqual(back.moves,[],'and its address is not touched');
 assert.equal(pendingReportLink({location:back.location,store}),'a1b2c3d4e5');
 // The file was handed over, or the box closed: nothing waits, so a reload downloads nothing again.
 forgetReportLink({...back,store});
 assert.equal(pendingReportLink({location:back.location,store}),'');assert.equal(store.values.size,0);
 // Only a code is kept. Anything else leaves the address and is dropped.
 for(const search of ['?report=https://evil.example/x','?report=../../x','?report=abc12','?report='+'a'.repeat(37),'?report=','?report=a1b2c3d4e5%2F..']){
  const other=memory(),bad=tab(search);
  assert.equal(keepReportLink({...bad,store:other}),'',search);assert.equal(other.values.size,0);assert.equal(bad.location.search,'',search);
  assert.equal(pendingReportLink({location:bad.location,store:other}),'');
 }
 // A tab that can keep nothing: the address is left as it is and the box reads the code from there.
 const off=tab('?report=a1b2c3d4e5');
 assert.equal(keepReportLink({...off,store:broken}),'');assert.equal(off.location.search,'?report=a1b2c3d4e5');
 assert.equal(pendingReportLink({location:off.location,store:broken}),'a1b2c3d4e5');
 forgetReportLink({...off,store:broken});assert.equal(off.location.search,'');
 // No window at all (a test, a worker): nothing breaks.
 assert.equal(keepReportLink({location:undefined,history:undefined,store:memory()}),'');
});

test('the screen asks for the file only with the session, at the signed-in address, and shows the server\'s own words',async()=>{
 const calls=[];
 const fetcher=answerWith=>async(address,init)=>{calls.push({address,init});return answerWith();};
 const file=await fetchReportLink('a1b2c3d4e5','browser-session.AAAAAAAAAAAAAAAA',{fetcher:fetcher(()=>new Response(new Blob(['bytes']),{status:200,headers:{'Content-Disposition':'attachment; filename="Caliber-Pulse-Fleet-Sasti-OC-2026-12-07-09.xlsx"'}}))});
 assert.deepEqual(calls,[{address:'/api/reports/links/a1b2c3d4e5/download',init:{cache:'no-store',headers:{Authorization:'Bearer browser-session.AAAAAAAAAAAAAAAA'}}}]);
 assert.equal(file.ok,true);assert.equal(file.name,'Caliber-Pulse-Fleet-Sasti-OC-2026-12-07-09.xlsx');assert.equal(await file.blob.text(),'bytes');
 for(const [status,error] of [[403,REPORT_LINK_WORDS.administrators],[403,REPORT_LINK_WORDS.reports],[410,REPORT_LINK_WORDS.expired],[404,REPORT_LINK_WORDS.unknown],[403,NOT_ASSIGNED],[401,SIGN_IN]])
  assert.deepEqual(await fetchReportLink('a1b2c3d4e5','t',{fetcher:fetcher(()=>new Response(JSON.stringify({error}),{status}))}),{ok:false,status,message:error});
 assert.deepEqual(await fetchReportLink('a1b2c3d4e5','t',{fetcher:fetcher(()=>new Response('<html>',{status:502}))}),{ok:false,status:502,message:'The report could not be opened (HTTP 502).'});
 assert.deepEqual(await fetchReportLink('a1b2c3d4e5','t',{fetcher:async()=>{throw new TypeError('network');}}),{ok:false,status:0,message:REPORT_LINK_UNREACHABLE});
 assert.equal(reportFileName(new Response('',{headers:{}})),'report');
 // The page keeps the code before anything else reads or changes the address, and draws the box only with the signed-in helpers.
 const keepAt=screen.indexOf('\nkeepReportLink();\n'),sessionAt=screen.indexOf('\nconst storedSession = (() => {');
 assert.ok(keepAt>0&&keepAt<sessionAt,'the code is kept at page load, before the stored session is read');
 assert.equal(screen.split('keepReportLink(').length-1,1);
 const services=screen.slice(screen.indexOf('const AppBackgroundServices = React.memo'),screen.indexOf('(previous, next) => previous.session === next.session'));
 assert.ok(services.includes("<ReportLinkOpener key={'report-link-'+token} session={session} />"));
 assert.equal(screen.split('<ReportLinkOpener').length-1,1,'drawn nowhere else: not on the sign-in page, not before the account and location checks');
 // The box: nothing without a session, the file only through fetchReportLink, no address of its own.
 await transformWithOxc(box,'report-link.jsx',{jsx:{runtime:'classic'}});
 assert.ok(box.includes('if (!id || !token) return null;'));
 assert.ok(box.includes('const result = await fetchReportLink(id, token);'));
 for(const word of ['fetch(','window.open','href=','/r/','/api/'])assert.equal(box.includes(word),false,'the box uses '+word);
 assert.ok(box.includes('{state.message}'),'a refusal is shown in the server\'s words');
});

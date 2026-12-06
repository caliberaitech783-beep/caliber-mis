// Saved checks of Site Sheet vs Trip Card (owner, 5 Dec 2026): every Check is saved with its site, log book, dates and
// time; a saved check is opened again, its mismatches ticked sorted, and deleted with a reason (kept, never erased).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {PGlite} from '@electric-sql/pglite';
import {createSiteSheetChecks,registerSiteSheetChecks,storedSheet,storedCounts} from '../server/routes/site-sheet-checks.mjs';
import {DELETE_MAX,siteWise,DELETE_REASON_MIN,DECISION_KEY,DECISION_REMARK_MIN,SAVED_BOOKS,SAVED_COUNTS,SORTED_KEY,cardDecisionKey,checkCounts,checkVerdict,decisionWords,fixDecisionKey,lineSortKey,namesNotRead,otherCorrections,resultSheet} from '../shared/site-sheet-saved.mjs';
import {dmy,parseAttendanceSheet} from '../shared/attendance-sheet-check.mjs';
import {sheetTabName} from '../shared/site-sheet-days.mjs';
import {formatDisplayDateTime} from '../shared/date-time-format.mjs';
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

const read=name=>fs.readFileSync(new URL(name,import.meta.url),'utf8');
const DATES=['2026-11-01','2026-11-02','2026-11-03'];
const SHEET={sheetName:'ALL PRESENT',headerRow:3,dates:DATES,filledDates:DATES,missingDates:[],noId:[],
 people:[{row:4,sr:'1',id:'CMPL901001',number:'x',name:'RAM KUMAR',designation:'TIPPER DRIVER',marks:['P','A','P'],salary:42270,bank:'123456'},
  {row:5,sr:'2',id:'cmll 901002',name:'SHYAM LAL',designation:'PC OPERATOR',marks:['P','P','PL']}],wageRate:[1387]};
const everySite={sites:null},sasti={sites:['sasti ob'],label:'Sasti OC'},majri={sites:['majri ob'],label:'Majri OC'};
const user=(login,name=login)=>({login,name,role:'user',permissions:{}});
const admin={login:'mis.admin',name:'MIS Admin',role:'super',permissions:{adminLevel:'admin'}};
const body=(extra={})=>({site:'sasti ob',logBook:'ALL',from:'2026-11-01',to:'2026-11-03',fileName:'manual SASTI.xlsx',sheet:SHEET,counts:{people:2,judged:2,mismatches:3,open:3,card:1,noCard:2,salary:99,datesCompared:3},...extra});

const fixture=()=>{
 const db=new PGlite();
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const clock={now:Date.parse('2026-12-05T13:30:00Z')};
 // sent: every OTP message asked for; nobody: no Director can be reached.
 const sent=[],otp={nobody:false};
 const deliverOtp=async request=>{if(otp.nobody)return {sentTo:[],failures:['No Telegram.']};sent.push(request);return {sentTo:['mohitchadda','manishchadda'],channels:['telegram'],failures:[]};};
 return {clock,sent,otp,query,checks:createSiteSheetChecks({pool:{query},deliverOtp,now:()=>clock.now})};
};
const mohit={login:'mohitchadda',name:'Mohit Chadda',role:'user',permissions:{}};
// Delete as the tests of the other rules need it: done from Mohit Chadda's own login, which needs no OTP.
const wipe=(checks,id,reason='Wrong file uploaded')=>checks.removeAsk({scope:everySite,session:mohit,ids:[id],reason}).then(done=>done.deleted[0]);
const refused=(promise,status,words)=>assert.rejects(promise,error=>error.status===status&&words.test(error.message));

test('only the IDs, names, designations and marks of the sheet are stored',()=>{
 const stored=storedSheet(SHEET);
 assert.deepEqual(Object.keys(stored).sort(),['dates','filledDates','headerRow','missingDates','noId','people','sheetName']);
 assert.deepEqual(stored.people[0],{row:4,sr:'1',id:'CMPL901001',number:'901001',name:'RAM KUMAR',designation:'TIPPER DRIVER',marks:['P','A','P']},'salary and bank are dropped, the number is worked out here');
 assert.equal(stored.people[1].number,'901002');
 assert.throws(()=>storedSheet({...SHEET,people:[]}),/no employee line/);
 assert.throws(()=>storedSheet({...SHEET,people:[{...SHEET.people[0],marks:['P']}]}),/could not be read/,'a line must have one mark per date');
 assert.throws(()=>storedSheet({...SHEET,dates:['01-11-2026']}),/dates of this sheet/);
 assert.throws(()=>storedSheet({...SHEET,people:Array.from({length:5001},()=>SHEET.people[0])}),/up to 5000/);
 assert.deepEqual(Object.keys(storedCounts({people:2,salary:99,open:-1,card:'x'})),SAVED_COUNTS);
 assert.deepEqual([storedCounts({people:2}).people,storedCounts({salary:99}).salary,storedCounts({open:-1}).open,storedCounts({card:'x'}).card],[2,undefined,0,0]);
});

test('a check is saved with its site, log book, dates and time, and listed for the logins of its site',async()=>{
 const {checks,clock}=fixture();
 const saved=await checks.save({scope:sasti,session:user('site.hr','Site HR'),body:body()});
 assert.deepEqual([saved.site,saved.logBook,saved.from,saved.to,saved.fileName,saved.people,saved.by,saved.sorted,saved.deleted,saved.canDelete],
  ['Sasti OC','ALL','2026-11-01','2026-11-03','manual SASTI.xlsx',2,'Site HR',0,null,true]);
 assert.equal(new Date(saved.at).toISOString(),'2026-12-05T13:30:00.000Z');
 assert.deepEqual([saved.counts.mismatches,saved.counts.noCard,saved.counts.salary],[3,2,undefined]);
 assert.equal((await checks.list({scope:sasti,session:user('site.hr')})).length,1);
 assert.equal((await checks.list({scope:everySite,session:admin})).length,1);
 assert.equal((await checks.list({scope:majri,session:user('majri.hr')})).length,0,'another site does not see it');
 const other=(await checks.list({scope:sasti,session:user('other.hr')}))[0];
 assert.equal(other.canDelete,true,'any login of the site may ask to delete it: the OTP is the control');
 assert.equal((await checks.list({scope:everySite,session:admin}))[0].canDelete,true);
 clock.now+=60000;
 const second=await checks.save({scope:everySite,session:admin,body:body({logBook:'VLB'})});
 assert.deepEqual((await checks.list({scope:everySite,session:admin})).map(c=>c.id),[second.id,saved.id],'newest first');
 const opened=await checks.open({scope:sasti,session:user('other.hr'),id:saved.id});
 assert.deepEqual([opened.sheet.people.length,opened.sheet.people[0].salary,opened.sheet.wageRate,opened.sortedLines],[2,undefined,undefined,{}]);
});

test('what cannot be saved or opened is refused',async()=>{
 const {checks}=fixture(),by=user('site.hr');
 await refused(checks.save({scope:sasti,session:by,body:body({site:'Nowhere'})}),400,/Select the site/);
 await refused(checks.save({scope:majri,session:by,body:body()}),403,/not assigned to your login/);
 await refused(checks.save({scope:sasti,session:by,body:body({logBook:'XYZ'})}),400,/log book/);
 await refused(checks.save({scope:sasti,session:by,body:body({from:'2026-11-05',to:'2026-11-01'})}),400,/From and To/);
 await refused(checks.save({scope:sasti,session:by,body:body({sheet:null})}),400,/no employee line/);
 await refused(checks.save({scope:sasti,session:{},body:body()}),401,/Sign in again/);
 const saved=await checks.save({scope:sasti,session:by,body:body()});
 await refused(checks.open({scope:majri,session:user('majri.hr'),id:saved.id}),404,/not found/);
 await refused(checks.open({scope:sasti,session:by,id:'999'}),404,/not found/);
 await refused(checks.open({scope:sasti,session:by,id:'1; DROP'}),404,/not found/);
});

test('a mismatch is ticked sorted with a remark and the tick is taken off again',async()=>{
 const {checks}=fixture(),by=user('site.hr','Site HR');
 const saved=await checks.save({scope:sasti,session:by,body:body()});
 const key=lineSortKey({id:'cmpl 901001',date:'2026-11-02',shift:'A',kind:'card'});
 assert.equal(key,'CMPL901001|2026-11-02|A|card');
 const ticked=await checks.sort({scope:sasti,session:user('other.hr','Other HR'),id:saved.id,key,sorted:true,remark:'  Sheet corrected\n to P '});
 assert.deepEqual([ticked.sortedLines[key].by,ticked.sortedLines[key].remark],['Other HR','Sheet corrected to P']);
 const missing=lineSortKey({id:'CMPL901002',date:'2026-11-03',shift:'zz-not-in-sheet',kind:'noCard'});
 await checks.sort({scope:sasti,session:by,id:saved.id,key:missing,sorted:true,remark:''});
 assert.equal((await checks.list({scope:sasti,session:by}))[0].sorted,2);
 assert.deepEqual(Object.keys((await checks.open({scope:sasti,session:by,id:saved.id})).sortedLines).sort(),[key,missing].sort());
 const off=await checks.sort({scope:sasti,session:by,id:saved.id,key,sorted:false});
 assert.deepEqual(Object.keys(off.sortedLines),[missing]);
 await refused(checks.sort({scope:sasti,session:by,id:saved.id,key:'<script>',sorted:true}),400,/could not be ticked/);
 await refused(checks.sort({scope:majri,session:user('majri.hr'),id:saved.id,key,sorted:true}),404,/not found/);
});

test('comparing again keeps the new counts and the time; the ticks stay',async()=>{
 const {checks,clock}=fixture(),by=user('site.hr','Site HR');
 const saved=await checks.save({scope:sasti,session:by,body:body()});
 await checks.sort({scope:sasti,session:by,id:saved.id,key:'CMPL901001|2026-11-02|A|card',sorted:true,remark:'done'});
 clock.now+=3600000;
 const again=await checks.checked({scope:sasti,session:user('other.hr','Other HR'),id:saved.id,counts:{people:2,judged:2,mismatches:1,open:0,noCard:1,datesCompared:3}});
 assert.deepEqual([again.counts.mismatches,again.counts.open,again.checkedBy,again.by,again.sorted],[1,0,'Other HR','Site HR',1]);
 assert.equal(new Date(again.checkedAt).toISOString(),'2026-12-05T14:30:00.000Z');
 assert.equal(new Date(again.at).toISOString(),'2026-12-05T13:30:00.000Z','when it was saved does not move');
});

test('Delete needs the OTP of Mohit / Manish Chadda and keeps the check with who, when and why',async()=>{
 const {checks,sent,clock}=fixture(),by=user('site.hr','Site HR');
 const saved=await checks.save({scope:sasti,session:by,body:body()});
 await refused(checks.removeAsk({scope:sasti,session:by,ids:[saved.id],reason:'ok 12'}),400,/at least 5 letters/);
 await refused(checks.removeAsk({scope:sasti,session:by,ids:[],reason:'All corrected'}),400,/Tick at least one/);
 await refused(checks.removeAsk({scope:majri,session:user('majri.hr'),ids:[saved.id],reason:'All corrected'}),404,/not found/);
 // The login that ran the check, and an MIS administrator, delete nothing without the OTP.
 for(const session of [by,admin]){
  const asked=await checks.removeAsk({scope:everySite,session,ids:[saved.id],reason:'All corrected in Pulse-II'});
  assert.equal(asked.deleted,undefined);assert.deepEqual([asked.request.checks,asked.request.sentTo,asked.request.minutes],[1,'Mohit Chadda / Manish Chadda',60]);
  assert.equal((await checks.list({scope:sasti,session:by})).length,1,'nothing is deleted before the OTP');
  clock.now+=61000;
 }
 assert.deepEqual(sent.at(-1).logins,['mohitchadda','manishchadda']);
 assert.match(sent.at(-1).message,/OTP to DELETE 1 saved check: \d{6}\nAsked by: MIS Admin\nReason: All corrected in Pulse-II\n\n1\. Sasti OC · ALL · 01-11-2026 to 03-11-2026 · saved by Site HR/);
 await checks.removeAsk({scope:everySite,session:admin,ids:[saved.id],reason:'All corrected in Pulse-II'});
 await refused(checks.removeAsk({scope:everySite,session:admin,ids:[saved.id],reason:'All corrected in Pulse-II'}),429,/less than a minute ago/);
 const mine=await (async()=>{clock.now+=61000;return (await checks.removeAsk({scope:sasti,session:by,ids:[saved.id],reason:'All corrected in Pulse-II'})).request;})();
 const code=sent.at(-1).otp,wrong=code==='111111'?'222222':'111111';
 await refused(checks.removeVerify({scope:sasti,session:by,id:mine.id,otp:wrong}),400,/Wrong OTP\. 4 attempts left/);
 await refused(checks.removeVerify({scope:majri,session:user('majri.hr'),id:mine.id,otp:code}),403,/outside your assigned access/);
 const done=await checks.removeVerify({scope:sasti,session:by,id:mine.id,otp:code}),gone=done.deleted[0];
 assert.deepEqual([done.otpFrom,gone.deleted.by,gone.deleted.reason,gone.deleted.otpFrom,gone.canDelete],['Mohit Chadda / Manish Chadda','Site HR','All corrected in Pulse-II','Mohit Chadda / Manish Chadda',false]);
 await refused(checks.removeVerify({scope:sasti,session:by,id:mine.id,otp:code}),400,/already used/);
 assert.equal((await checks.list({scope:sasti,session:by})).length,0,'gone from the list');
 const shown=await checks.list({scope:sasti,session:by,deleted:true});
 assert.deepEqual([shown.length,shown[0].deleted.reason],[1,'All corrected in Pulse-II'],'kept under Show deleted');
 await refused(checks.open({scope:sasti,session:by,id:saved.id}),409,/was deleted by Site HR/);
 await refused(checks.sort({scope:sasti,session:by,id:saved.id,key:'CMPL901001|2026-11-02|A|card',sorted:true}),409,/was deleted/);
 await refused(checks.checked({scope:sasti,session:by,id:saved.id,counts:{}}),409,/was deleted/);
 await refused(checks.removeAsk({scope:sasti,session:by,ids:[saved.id],reason:'All corrected in Pulse-II'}),409,/was deleted/);
});

test('Mohit Chadda and Manish Chadda delete from their own login; several checks go under one OTP; an OTP ends',async()=>{
 const {checks,sent,otp,clock}=fixture(),by=user('site.hr','Site HR');
 const ids=[];
 for(let i=0;i<3;i++)ids.push((await checks.save({scope:sasti,session:by,body:body()})).id);
 // Their own login: the reason alone, no OTP is sent.
 const own=await checks.removeAsk({scope:everySite,session:mohit,ids:[ids[0]],reason:'Wrong file uploaded'});
 assert.deepEqual([own.deleted.length,own.deleted[0].deleted.by,own.deleted[0].deleted.otpFrom,sent.length],[1,'Mohit Chadda','',0]);
 await refused(checks.removeAsk({scope:everySite,session:{...mohit,login:'manishchadda'},ids:[ids[1]],reason:'ok'}),400,/at least 5 letters/);
 // Nobody to send the OTP to: nothing is asked and nothing deleted.
 otp.nobody=true;
 await refused(checks.removeAsk({scope:sasti,session:by,ids:[ids[1],ids[2]],reason:'Both were test uploads'}),409,/have no Telegram or mobile registered/);
 otp.nobody=false;
 // Two checks, one OTP.
 const asked=(await checks.removeAsk({scope:sasti,session:by,ids:[ids[1],ids[2],ids[1]],reason:'Both were test uploads'})).request;
 assert.equal(asked.checks,2);assert.equal(sent.length,1);assert.match(sent[0].message,/OTP to DELETE 2 saved checks: /);
 const done=await checks.removeVerify({scope:sasti,session:by,id:asked.id,otp:sent[0].otp});
 assert.deepEqual(done.deleted.map(c=>c.id).sort(),[ids[1],ids[2]].sort());
 assert.equal((await checks.list({scope:sasti,session:by})).length,0);
 assert.equal((await checks.list({scope:sasti,session:by,deleted:true})).length,3,'all kept under Show deleted');
 // A new OTP replaces the one before; five wrong attempts end it; it lapses after 60 minutes.
 const fourth=(await checks.save({scope:sasti,session:by,body:body()})).id;
 clock.now+=61000;const first=(await checks.removeAsk({scope:sasti,session:by,ids:[fourth],reason:'Test upload again'})).request,firstOtp=sent.at(-1).otp;
 clock.now+=61000;const next=(await checks.removeAsk({scope:sasti,session:by,ids:[fourth],reason:'Test upload again'})).request,code=sent.at(-1).otp;
 await refused(checks.removeVerify({scope:sasti,session:by,id:first.id,otp:firstOtp}),400,/cancelled/);
 const wrong=code==='111111'?'222222':'111111';
 for(let i=0;i<4;i++)await refused(checks.removeVerify({scope:sasti,session:by,id:next.id,otp:wrong}),400,/Wrong OTP/);
 await refused(checks.removeVerify({scope:sasti,session:by,id:next.id,otp:wrong}),400,/Too many wrong attempts/);
 await refused(checks.removeVerify({scope:sasti,session:by,id:next.id,otp:code}),400,/cancelled/);
 clock.now+=61000;const late=(await checks.removeAsk({scope:sasti,session:by,ids:[fourth],reason:'Test upload again'})).request;
 clock.now+=61*60000;
 await refused(checks.removeVerify({scope:sasti,session:by,id:late.id,otp:sent.at(-1).otp}),400,/expired/);
 assert.equal((await checks.list({scope:sasti,session:by})).length,1,'the check is still there');
 const none=createSiteSheetChecks({pool:{query:fixture().query}});
 const lone=await none.save({scope:sasti,session:by,body:body()});
 await refused(none.removeAsk({scope:sasti,session:by,ids:[lone.id],reason:'Test upload again'}),503,/OTP delivery is not set up/);
});

test('the routes sit under Reports and are registered with the log book routes',()=>{
 const routes=[];
 const app={get:(path,...h)=>routes.push('GET '+path),post:(path,...h)=>routes.push('POST '+path)};
 registerSiteSheetChecks(app,{pool:{query:async()=>({rows:[]})},protect:[]});
 const base='/api/reports/manpower/site-sheet-checks';
 assert.deepEqual(routes,['GET '+base,'POST '+base,'GET '+base+'/:id','POST '+base+'/:id/checked','POST '+base+'/:id/sorted','POST '+base+'/:id/decided'].flatMap(r=>r==='POST '+base?['POST '+base+'/delete','POST '+base+'/delete/verify',r]:[r]));
 const session=allowed=>({permissions:{separateMisCredentials:true,misDesktopAccess:allowed,misMobileAccess:[]}});
 for(const [path,method] of [[base,'GET'],[base,'POST'],[base+'/7/sorted','POST'],[base+'/7/decided','POST'],[base+'/delete','POST'],[base+'/delete/verify','POST']]){
  assert.equal(misRequestAllowed(session(['Reports']),{path,method}),true,path);
  assert.equal(misRequestAllowed(session(['Dashboard']),{path,method}),false,path);
 }
 const book=read('../server/routes/log-book.mjs');
 assert.match(book,/registerSiteSheetChecks\(app,\{pool,protect,deliverOtp:approvalOtp\.deliver\|\|null\}\);/,'Delete sends its OTP as every Director OTP is sent');
 assert.doesNotMatch(read('../server/routes/site-sheet-checks.mjs'),/\/:id\/delete|isMisAdministrator/,'no route deletes without the OTP rule');
});

// ---- The verdict and the RESULT sheet --------------------------------------------------------------------------------
const view=(lines,{other=0,attention=0,names=true,pending=[]}={})=>({sheetBook:'',allLines:lines,summary:{ok:5,attention},
 result:{site:'Sasti OC',rows:[{name:names?'RAM KUMAR':''},{name:''}],listedOnly:[{},{}],counts:{'no-duty':lines.filter(l=>l.kind==='noCard').length,duty:lines.filter(l=>l.kind==='card').length,'name-other':other},
  totals:{people:10,judged:6,notJudged:4,corrections:lines.length+other},dates:{judged:DATES,pending,compared:DATES}}});
const LINES=[{id:'CMPL901001',date:'2026-11-02',shift:'A',kind:'card'},{id:'CMPL901002',date:'2026-11-03',shift:'zz-not-in-sheet',kind:'noCard'}];

test('the verdict is said first: no mismatch, mismatch with what is open, or all sorted',()=>{
 const clean=checkCounts(view([]));
 assert.deepEqual([clean.mismatches,clean.open,clean.other,clean.judged,clean.notJudged,clean.datesCompared,clean.cardsOk],[0,0,0,6,4,3,5]);
 assert.deepEqual(checkVerdict(clean),{tone:'ok',left:0,text:'NO MISMATCH: every compared day of the 6 drivers and operators agrees with the trip cards and log books.'});
 const open=checkCounts(view(LINES,{other:2}));
 assert.deepEqual([open.mismatches,open.sorted,open.open,open.card,open.noCard,open.other,open.corrections],[2,0,2,1,1,2,4]);
 assert.deepEqual(checkVerdict(open),{tone:'bad',left:4,text:'MISMATCH: 4 problems left · 2 mismatches (one person on one date) · 0 sorted · 2 open · 2 other corrections (EMP. ID, name, site or mark)'});
 const ticks=Object.fromEntries(LINES.map(line=>[lineSortKey(line),{by:'Site HR'}]));
 const half=checkCounts(view(LINES),{[lineSortKey(LINES[0])]:{by:'Site HR'}});
 assert.deepEqual([half.sorted,half.open,checkVerdict(half).tone],[1,1,'bad']);
 assert.deepEqual(checkVerdict(checkCounts(view(LINES),ticks)),{tone:'done',left:0,text:'ALL SORTED: 0 problems left · 2 mismatches (one person on one date) · 2 sorted · 0 open'});
 assert.equal(checkVerdict(checkCounts(view([],{attention:1}))).tone,'bad','a trip card that needs attention is not "no mismatch"');
 assert.equal(checkVerdict({...clean,datesCompared:0}).tone,'none','no locked date: not compared, never "no mismatch"');
 for(const line of LINES)assert.match(lineSortKey(line),SORTED_KEY);
 assert.deepEqual(SAVED_BOOKS,['VLB','ELB','LMV','DLB','ALL']);
 assert.deepEqual([namesNotRead(view([]).result),namesNotRead(view([],{names:false}).result),namesNotRead({rows:[]})],[false,true,false]);
});

test('the RESULT sheet opens the Excel with the verdict and every check with its count',()=>{
 const sheet=resultSheet(view(LINES,{names:false,pending:['2026-11-04']}),{fileName:'site.xlsx',checkedAt:'x'});
 assert.deepEqual([sheet.name,sheet.plainSerial,sheet.headerFills,sheet.columns.map(c=>c.label)],['RESULT',true,{1:'bad'},['Check','Count','Result','Open the sheet']]);
 assert.match(sheet.headerRows[0],/Sasti OC · All log books · Site sheet against trip cards · RESULT · 01-11-2026 to 03-11-2026 · file: site\.xlsx · checked x/);
 assert.match(sheet.headerRows[1],/^MISMATCH: 2 problems left · 2 mismatches/);
 const row=label=>sheet.rows.find(r=>r[0].startsWith(label));
 assert.deepEqual(row('Trip card present, sheet not P'),['Trip card present, sheet not P','1','To correct','Trip card, sheet not P']);
 assert.deepEqual(row('Sheet P, no trip card'),['Sheet P, no trip card','1','To correct','Sheet P, no trip card']);
 assert.deepEqual(row('Sheet P, trip card at another site').slice(1,3),['0','OK · none']);
 assert.deepEqual(row('NOT compared day by day').slice(1,3),['4','Not checked: Pulse-II has no trip card attendance for them']);
 assert.deepEqual(row('Dates NOT compared').slice(1,3),['1','Not checked: lock the dates and check again']);
 assert.deepEqual(row('In Pulse-II Employee Master at this site, not in the sheet').slice(1,2),['2']);
 assert.match(row('Names')[2],/Not checked: no NAME column/);
 assert.ok(sheet.rows.every((r,i)=>sheet.highlightedRows.has(i)===(r[2]==='To correct')));
 const ok=resultSheet(view([]));
 assert.deepEqual([ok.headerFills,ok.highlightedRows.size,ok.rows.some(r=>r[0]==='Names')],[{1:'ok'},0,false]);
 assert.match(ok.headerRows[1],/^NO MISMATCH/);
});

test('EMPLOYEE\'S NAME is read as the name column (Dhoptala, 5 Dec 2026)',()=>{
 const rows=[['EMPLOYEE\'S SALARY SHEET'],['SL. No','Emp Id','EMPLOYEE\'S NAME','DESIGNATION',new Date(Date.UTC(2026,10,1)),new Date(Date.UTC(2026,10,2))],[1,'CMPL901001','RAM KUMAR','TIPPER DRIVER','P','A']];
 const sheet=parseAttendanceSheet(rows);
 assert.deepEqual([sheet.people[0].name,sheet.people[0].designation,sheet.people[0].marks],['RAM KUMAR','TIPPER DRIVER',['P','A']]);
});

test('the screen saves every Check, lists the saved checks first and says the verdict before the steps',()=>{
 const page=read('../src/site-sheet-trip-card.jsx'),list=read('../src/site-sheet-saved.jsx'),run=read('../src/site-sheet-run.mjs');
 const savedAt=page.indexOf('<SavedChecks '),tabs=page.indexOf('<div className="ssc-book-tabs" role="tablist"'),verdict=page.indexOf('<VerdictLine '),steps=page.indexOf("'Step 1 · '");
 assert.ok(savedAt>0&&savedAt<tabs,'the saved checks come before the upload');
 // Owner, 6 Dec 2026: two sub tabs above the page's text. Upload opens first; Saved data site wise holds the list.
 const panes=page.indexOf('<div className="ssc-panes" role="tablist"'),intro=page.indexOf('<p className="asc-intro">');
 assert.ok(panes>0&&panes<intro,'the sub tabs are above the text of the page');
 assert.match(page,/useState\('upload'\)/);
 assert.match(page,/aria-selected=\{pane==='upload'\} onClick=\{\(\)=>setPane\('upload'\)\}>Upload<\/button>\s*<button type="button" role="tab" aria-selected=\{pane==='saved'\} onClick=\{\(\)=>setPane\('saved'\)\}>Saved data site wise/);
 assert.match(page,/\{pane==='saved'&&<SavedChecks /);assert.match(page,/\{pane==='upload'&&<><section className="ssc-books"/);
 assert.ok(page.indexOf('</div></>}')<page.indexOf('{run.error&&'),'the result and its steps are under both sub tabs');
 assert.ok(verdict>tabs&&verdict<steps,'the verdict is said before Step 1');
 assert.match(page,/savedChecksApi\.save\(session,\{site:at,logBook:key,from,to,fileName:held\.file\.name,sheet:held\.file\.sheet,counts:checkCounts\(first\)\}\)/);
 assert.match(page,/siteSheetWorkbook\(first,\{fileName:held\.file\.name,resultFirst:true\}\)/,'the downloaded Excel opens on RESULT');
 assert.match(page,/siteSheetWorkbook\(view,\{fileName:file\.name,resultFirst:true,sortedLines,decisions\}\)/);
 assert.match(page,/label:'Sorted out'/);
 assert.doesNotMatch(page,/window\.(prompt|confirm)\(/,'the reason and the remark are asked in the page\'s own window');
 assert.match(page,/\{deleting&&<DeleteDialog key=\{'delete-'\+deleting\.map\(r=>r\.id\)\.join\('-'\)\} session=\{session\} rows=\{deleting\} needsOtp=\{saved\.otp\} /);
 assert.doesNotMatch(page+list,/savedChecksApi\.remove\(|\/delete',\{reason\}/,'no delete without the OTP rule is left on the screen');
 assert.match(page,/<ReasonDialog key=\{'sorted-'\+ask\.key\} title="Mark this mismatch sorted\?"/);
 assert.match(page,/if\(has\)return sendTick\(\{key,sorted:false,remark:'',tabKey,id\}\)/,'taking a tick off asks nothing');
 assert.match(list,/export function ReasonDialog\(/);assert.match(list,/role="dialog" aria-modal="true" aria-label=\{title\}/);
 assert.match(list,/disabled=\{busy\|\|short\}/,'Delete stays off until the reason is long enough');
 assert.match(page,/A check changes nothing in Pulse-II: a ticked line of Step 3 is made Present or Absent only with the OTP/);
 assert.match(list,/Show deleted/);assert.match(list,/title="Saved data site wise · Site Sheet vs Trip Card"/);
 assert.match(run,/const sheets=resultFirst\?\[resultSheet\(view,\{sortedLines,decisions,fileName,checkedAt\}\),\.\.\.detail\.map\(sheet=>\(\{\.\.\.sheet,backTo:'RESULT'\}\)\)\]:detail;/,'without resultFirst the workbook is as before');
});

// Owner, 5 Dec 2026: "I click on that, it should drill down". The names on RESULT open their sheets, and each sheet goes back.
const stored=async blob=>{
 const buffer=Buffer.from(await blob.arrayBuffer()),files=new Map();let offset=0;
 while(buffer.readUInt32LE(offset)===0x04034b50){
  const size=buffer.readUInt32LE(offset+18),nameLength=buffer.readUInt16LE(offset+26),extra=buffer.readUInt16LE(offset+28),start=offset+30+nameLength+extra;
  files.set(buffer.subarray(offset+30,offset+30+nameLength).toString('utf8'),buffer.subarray(start,start+size).toString('utf8'));offset=start+size;
 }
 return files;
};
test('the names on RESULT are links to their sheets and every sheet has a line back to RESULT',async()=>{
 const result=resultSheet(view(LINES),{fileName:'site.xlsx',checkedAt:'x'});
 const card=result.links.find(link=>link.sheet==='Trip card, sheet not P');
 assert.deepEqual([card.column,result.rows[card.row][0]],[3,'Trip card present, sheet not P']);
 assert.ok(result.links.every(link=>link.column===3&&result.rows[link.row][3]===link.sheet));
 assert.match(result.headerRows[2],/Click a name under "Open the sheet"/);
 const plain=name=>({name,title:name,plainSerial:true,columns:[{label:'Date'},{label:'EMP. ID'}],rows:[['01-11-2026','CMPL901001']]});
 const detail=['Attendance check','Trip card, sheet not P','Sheet P, no trip card','Date x shift','Summary'].map(plain);
 const files=await stored(buildXlsxSheetsWorkbook('Check',[result,...detail.map(sheet=>({...sheet,backTo:'RESULT'}))]));
 const first=files.get('xl/worksheets/sheet1.xml'),second=files.get('xl/worksheets/sheet3.xml');
 // RESULT has three lines above its headings, so its first check is on row 5; after the Sr. No. column "Open the sheet" is column E.
 assert.match(first,new RegExp('<hyperlinks>.*<hyperlink ref="E'+(5+card.row)+'" location="&#0?39;Trip card, sheet not P&#0?39;!A1" display="Trip card, sheet not P"/>.*</hyperlinks><printOptions','s'));
 assert.doesNotMatch(first,/location="[^"]*Corrections/,'a sheet this workbook does not hold gets no link');
 assert.doesNotMatch(first,/Back to RESULT/,'RESULT does not link to itself');
 assert.match(second,/&lt;&lt; Back to RESULT \(click here\)/);
 assert.match(second,/<mergeCell ref="A3:C3"\/><\/mergeCells><hyperlinks><hyperlink ref="A3" location="&#0?39;RESULT&#0?39;!A1" display="RESULT"\/><\/hyperlinks><printOptions/);
 assert.match(second,/<pane ySplit="4" topLeftCell="A5"/,'the back line is one more frozen line above the headings');
 // A workbook that asks for nothing is written exactly as before.
 const before=await stored(buildXlsxSheetsWorkbook('Check',[plain('Only')]));
 assert.doesNotMatch(before.get('xl/worksheets/sheet1.xml'),/hyperlink|Back to/);
 const lost=await stored(buildXlsxSheetsWorkbook('Check',[{...plain('Alone'),backTo:'RESULT',links:[{row:0,column:1,sheet:'Nowhere'},{row:9,column:0,sheet:'Alone'}]}]));
 assert.doesNotMatch(lost.get('xl/worksheets/sheet1.xml'),/hyperlink|Back to/,'links to a missing sheet, a missing row or the sheet itself are left out');
});

// Draws the real saved list and the real reason window, with a stand-in for the app's ReportSection that keeps its rule:
// children are drawn IN PLACE OF the table. On 5 Dec 2026 the Show deleted tick was handed over as children, so the live
// page showed the heading and the tick and no list at all, with 8 checks saved that nobody could see or open.
async function savedScreen(){
 const source=read('../src/site-sheet-saved.jsx').replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'');
 const {code}=await transformWithOxc(source,'site-sheet-saved.jsx',{jsx:{runtime:'classic'}});
 const env={React,dmy,sheetTabName,checkVerdict,decisionWords,siteWise,DELETE_MAX,CORRECTION_OTP_NAME:'Mohit Chadda / Manish Chadda',DELETE_REASON_MIN,DECISION_REMARK_MIN,formatDisplayDateTime,sheetApi:async()=>({})};
 const parts=new Function(...Object.keys(env),code+'\n;return {SavedChecks,DeleteDialog,ReasonDialog,DecisionDialog,DecisionButton,VerdictLine};')(...Object.values(env));
 const h=React.createElement;
 const ReportSection=({title,rows=[],columns=[],controls=null,emptyMessage,children})=>h('section',{'data-title':title},h('h2',null,title),controls,
  children||h('table',null,h('tbody',null,rows.length?rows.map((row,index)=>h('tr',{key:index},columns.map(column=>h('td',{key:column.key},column.render?column.render(row):String(column.value(row)))))):h('tr',null,h('td',null,emptyMessage)))));
 const draw=(saved,more={})=>renderToStaticMarkup(h(parts.SavedChecks,{ReportSection,saved:{error:'',showDeleted:false,busy:'',...saved},openId:'',busy:'',onOpen(){},onDelete(){},onShowDeleted(){},...more}));
 return {draw,parts,ask:props=>renderToStaticMarkup(h(parts.ReasonDialog,{onConfirm(){},onCancel(){},...props}))};
}
test('the saved list is drawn as a table under its Show deleted tick, never in place of it',async()=>{
 const {draw,ask,parts}=await savedScreen(),h=React.createElement;
 assert.match(read('../src/main.jsx'),/\{children \|\| \(\s*<TableViewport className="reports-detail-table emptytable">/,'the app\'s ReportSection draws its children in place of its table: the stand-in here does the same');
 assert.doesNotMatch(read('../src/site-sheet-saved.jsx'),/<\/ReportSection>/,'so the saved list hands it no children');
 const check={id:'8',site:'Sasti OC',logBook:'ALL',from:'2026-11-01',to:'2026-11-30',fileName:'manual SASTI.xlsx',people:577,
  counts:{people:577,judged:577,mismatches:5,open:5,card:4,noCard:1,datesCompared:30},sorted:0,by:'SITE CLERK',at:'2026-12-05T15:06:42.581Z',checkedBy:'SITE CLERK',checkedAt:'2026-12-05T15:06:42.581Z',deleted:null,canDelete:true};
 const listed=draw({list:[check]});
 assert.match(listed,/<table>/,'the list is on the page');
 for(const text of ['Sasti OC','manual SASTI.xlsx','SITE CLERK','577',dmy('2026-11-01')+' to '+dmy('2026-11-30'),'MISMATCH: 5 problems left · 5 mismatches'])assert.ok(listed.includes(text),text+' is in the list');
 assert.match(listed,/<button type="button" class="ssc-saved-open"[^>]*>Open<\/button>/);
 assert.match(listed,/<button type="button" class="ssc-saved-delete"[^>]*>Delete<\/button>/);
 assert.match(listed,/class="ssc-saved-result ssc-verdict-bad"/);
 assert.ok(listed.indexOf('Show deleted')>0&&listed.indexOf('Show deleted')<listed.indexOf('<table>'),'the tick is above the list');
 assert.doesNotMatch(listed,/<input type="checkbox"[^>]*checked/);
 // A deleted check stays in the list under Show deleted, with who and why, and is neither opened nor deleted again.
 const gone=draw({list:[{...check,id:'9',deleted:{by:'MIS ADMIN',at:'2026-12-05T16:00:00.000Z',reason:'Wrong sheet'},canDelete:false}],showDeleted:true});
 assert.ok(gone.includes('Deleted by MIS ADMIN')&&gone.includes('Wrong sheet'));
 assert.doesNotMatch(gone,/ssc-saved-open|ssc-saved-delete/);
 assert.match(gone,/<input type="checkbox"[^>]*checked/);
 // Owner, 6 Dec 2026: the list opens site wise, the newest first inside a site; ticked checks are deleted with one OTP.
 const three=[{...check,id:'1',site:'Sasti OC',at:'2026-12-05T10:00:00.000Z'},{...check,id:'2',site:'Dhoptala OC (2nd)',at:'2026-12-05T09:00:00.000Z'},{...check,id:'3',site:'Sasti OC',at:'2026-12-06T10:00:00.000Z'}];
 assert.deepEqual(siteWise(three).map(c=>c.id),['2','3','1']);
 const ticks=draw({list:three},{ticked:{2:true,3:true},onTick(){}});
 assert.ok(ticks.indexOf('Dhoptala OC (2nd)')<ticks.indexOf('Sasti OC'),'site wise');
 assert.equal((ticks.match(/<input type="checkbox" aria-label="Tick the check of /g)||[]).length,3);
 assert.ok(ticks.includes('2 saved checks ticked'));
 assert.match(ticks,/<button type="button" class="ssc-ask-danger">Delete ticked · 2 \(OTP\)<\/button>/);
 assert.ok(ticks.includes('One OTP of Mohit Chadda / Manish Chadda deletes every ticked check.'));
 assert.ok(ticks.indexOf('<table>')<ticks.indexOf('Delete ticked'),'the bar is under the list, never in place of it');
 assert.match(draw({list:three},{ticked:{},onTick(){}}),/class="ssc-ask-danger" disabled="">Delete ticked \(OTP\)/);
 assert.match(draw({list:three},{ticked:{1:true},onTick(){},needsOtp:false}),/>Delete ticked · 1<\/button>/,'Mohit / Manish Chadda need no OTP');
 const otpGone=draw({list:[{...check,deleted:{by:'SITE CLERK',at:'2026-12-06T08:00:00.000Z',reason:'Wrong sheet',otpFrom:'Mohit Chadda'},canDelete:false}],showDeleted:true});
 assert.ok(otpGone.includes('Deleted by SITE CLERK · OTP of Mohit Chadda · '));
 // The delete window: the reason first, then the OTP is sent; Mohit / Manish Chadda delete with the reason alone.
 const rowsOf=list=>list.map(c=>({...c,book:'VLB + ELB + LMV + DLB',period:'01-11-2026 to 30-11-2026',savedAt:'x'}));
 const win=props=>renderToStaticMarkup(h(parts.DeleteDialog,{session:{},rows:rowsOf(three),onDone(){},onCancel(){},...props}));
 assert.match(win({}),/<h3>Delete 3 saved checks\?<\/h3>/);
 assert.match(win({}),/class="ssc-ask-danger" disabled="">Send OTP to Mohit Chadda \/ Manish Chadda<\/button>/,'off until the reason is written');
 assert.match(win({needsOtp:false,rows:rowsOf([check])}),/<h3>Delete this saved check\?<\/h3>[\s\S]*class="ssc-ask-danger" disabled="">Delete the check<\/button>/);
 assert.doesNotMatch(win({}),/OTP \(6 digits\)/,'the OTP box comes only after it is sent');
 // Nothing saved, the list still being read, and a list that could not be read.
 assert.ok(draw({list:[]}).includes('No check is saved yet'),'an empty list says so');
 assert.ok(draw({list:null}).includes('Reading the saved checks'),'and so does a list still being read');
 const failed=draw({list:[check],error:'The saved checks could not be read'});
 assert.ok(failed.includes('The saved checks could not be read')&&failed.includes('<table>'),'an error is said above the list, which stays');
 // The reason window: Delete stays off until the reason is written; a Sorted remark is not compulsory.
 const reason=ask({title:'Delete this saved check?',about:'Sasti OC',label:'Reason',min:DELETE_REASON_MIN,confirmLabel:'Delete',danger:true});
 assert.match(reason,/role="dialog" aria-modal="true"/);
 assert.match(reason,/class="ssc-ask-danger" disabled=""[^>]*>Delete<\/button>/);
 assert.ok(reason.includes('Write at least '+DELETE_REASON_MIN+' letters (0 so far).'));
 const remark=ask({title:'Mark this mismatch sorted?',label:'Remark',confirmLabel:'Mark sorted'});
 assert.match(remark,/class="ssc-saved-open"[^>]*>Mark sorted<\/button>/);
 assert.doesNotMatch(remark,/class="ssc-saved-open"[^>]*disabled/,'the remark may be left empty');
});

// ---- Pass / Reject (owner, 6 Dec 2026) --------------------------------------------------------------------------------
// "clicking on that problem, I will write the description, and if required, I will pass. If required, I will reject ...
// it has to show me how many mismatches are left. Once the mismatch are zero, make everything green. In a bold, double the size."
const CARDS=[{number:'8812',date:'2026-11-02',shift:'S1',ok:false},{number:'8812',date:'2026-11-03',shift:'S1',ok:false},{number:'77',date:'2026-11-02',shift:'S2',ok:true}];
const FIXES=[{kind:'not-in-sheet',row:'',id:'cmpl 8812',date:'02-11-2026 to 03-11-2026'},{kind:'name-other',row:7,id:'CMPL901001',date:''},{kind:'duty',row:7,id:'CMPL901001',date:'2026-11-02'}];
const decidedView=()=>{const made=view([],{other:2,attention:2});return {...made,judged:CARDS,result:{...made.result,corrections:FIXES}};};

test('a problem is passed or rejected: a passed one is no longer left, a rejected one stays left',()=>{
 const made=decidedView(),cards=CARDS.filter(c=>!c.ok).map(cardDecisionKey),fixes=otherCorrections(made.result).map(fixDecisionKey);
 assert.deepEqual(cards,['card|8812|2026-11-02|S1','card|8812|2026-11-03|S1']);
 assert.deepEqual(fixes,['fix|not-in-sheet|CMPL8812|','fix|name-other|ROW7|'],'a correction of one person on one date is a mismatch line, not listed here');
 for(const key of [...cards,...fixes,'fix|no-column||2026-11-04','fix|mark|ROW3|2026-11-02'])assert.match(key,DECISION_KEY);
 for(const key of ['<script>','card|x|2026-11-02|A','fix|Name|ROW1|','CMPL901001|2026-11-02|A|card'])assert.doesNotMatch(key,DECISION_KEY);
 const none=checkCounts(made);
 assert.deepEqual([none.left,none.cardsPassed,none.otherPassed,checkVerdict(none).text],[4,0,0,'MISMATCH: 4 problems left · 0 mismatches (one person on one date) · 0 sorted · 0 open · 2 other corrections (EMP. ID, name, site or mark) · 2 trip cards need attention']);
 const some=checkCounts(made,{},{[cards[0]]:{decision:'pass'},[cards[1]]:{decision:'reject'},[fixes[0]]:{decision:'pass'},'card|1|2026-11-02|S1':{decision:'pass'}});
 assert.deepEqual([some.left,some.cardsPassed,some.cardsRejected,some.otherPassed,some.otherRejected],[2,1,1,1,0],'a decision of a problem that is gone counts nowhere');
 assert.deepEqual(checkVerdict(some),{tone:'bad',left:2,text:'MISMATCH: 2 problems left · 0 mismatches (one person on one date) · 0 sorted · 0 open · 2 other corrections (EMP. ID, name, site or mark), 1 passed · 2 trip cards need attention, 1 passed, 1 rejected'});
 const all=checkCounts(made,{},Object.fromEntries([...cards,...fixes].map(key=>[key,{decision:'pass'}])));
 assert.deepEqual(checkVerdict(all),{tone:'done',left:0,text:'ALL SORTED: 0 problems left · 0 mismatches (one person on one date) · 0 sorted · 0 open · 2 other corrections (EMP. ID, name, site or mark), 2 passed · 2 trip cards need attention, 2 passed'});
 // An open mismatch line of Step 3 keeps the check open whatever is passed.
 const withLine={...made,allLines:LINES.slice(0,1)};
 assert.equal(checkVerdict(checkCounts(withLine,{},Object.fromEntries([...cards,...fixes].map(key=>[key,{decision:'pass'}])))).left,1);
 // The counts kept for the list say the same when read back, and an older saved check (no such counts) reads as before.
 assert.equal(checkVerdict(storedCounts(all)).tone,'done');
 assert.equal(checkVerdict(storedCounts({mismatches:0,open:0,other:2,cardsAttention:6,datesCompared:30})).left,8);
 const sheet=resultSheet(made,{decisions:{[cards[0]]:{decision:'pass'},[cards[1]]:{decision:'reject'}}});
 assert.deepEqual(sheet.rows[0].slice(1,3),['3','To correct']);assert.match(sheet.rows[0][0],/^PROBLEMS LEFT/);
 assert.deepEqual([sheet.rows.find(r=>r[0].startsWith('· passed on screen'))[1],sheet.rows.find(r=>r[0].startsWith('· rejected on screen'))[1]],['1','1']);
 assert.equal(decisionWords({decision:'reject',by:'MOHIT CHADDA',remark:'Card of another person'}),'Rejected by MOHIT CHADDA · Card of another person');
});

test('a decision is kept with who, when and the description; it needs a description and is cleared again',async()=>{
 const {checks}=fixture(),by=user('mohitchadda','MOHIT CHADDA');
 const saved=await checks.save({scope:sasti,session:user('site.hr','Site HR'),body:body()});
 const key='card|8812|2026-11-02|S1';
 await refused(checks.decide({scope:sasti,session:by,id:saved.id,key,decision:'pass',remark:'ok 1'}),400,/description \(at least 5 letters\)/);
 await refused(checks.decide({scope:sasti,session:by,id:saved.id,key,decision:'maybe',remark:'Checked with the site'}),400,/Pass or Reject/);
 await refused(checks.decide({scope:sasti,session:by,id:saved.id,key:'<script>',decision:'pass',remark:'Checked with the site'}),400,/could not be decided/);
 await refused(checks.decide({scope:majri,session:user('majri.hr'),id:saved.id,key,decision:'pass',remark:'Checked with the site'}),404,/not found/);
 const passed=await checks.decide({scope:sasti,session:by,id:saved.id,key,decision:'pass',remark:'  Contract driver,\n not on the sheet ',counts:{mismatches:0,open:0,cardsAttention:1,cardsPassed:1,left:0,datesCompared:3,salary:9}});
 assert.deepEqual([passed.decisions[key].decision,passed.decisions[key].by,passed.decisions[key].remark,passed.decisions[key].at],['pass','MOHIT CHADDA','Contract driver, not on the sheet','2026-12-05T13:30:00.000Z']);
 const listed=(await checks.list({scope:sasti,session:by}))[0];
 assert.deepEqual([listed.counts.cardsPassed,listed.counts.left,listed.counts.salary],[1,0,undefined],'the counts for the list go with the decision');
 assert.equal(checkVerdict(listed.counts).tone,'done');
 const rejected=await checks.decide({scope:sasti,session:by,id:saved.id,key,decision:'reject',remark:'Wrong Caliber ID on the card'});
 assert.deepEqual([rejected.decisions[key].decision,Object.keys(rejected.decisions).length],['reject',1],'a second decision replaces the first');
 assert.equal((await checks.list({scope:sasti,session:by}))[0].counts.cardsPassed,1,'without counts the kept counts stay');
 assert.deepEqual((await checks.open({scope:sasti,session:by,id:saved.id})).decisions[key].remark,'Wrong Caliber ID on the card');
 // Undo: the decision is taken off, the problem is undecided (left) again, and what was undone is told for the audit line.
 const undone=await checks.decide({scope:sasti,session:by,id:saved.id,key,decision:'',counts:{mismatches:0,open:0,cardsAttention:1,cardsPassed:0,left:1,datesCompared:3}});
 assert.deepEqual([undone.decisions,undone.held,undone.undone.decision,undone.undone.remark],[{},null,'reject','Wrong Caliber ID on the card']);
 const after=(await checks.list({scope:sasti,session:by}))[0];
 assert.deepEqual([after.counts.cardsPassed,after.counts.left,checkVerdict(after.counts).tone],[0,1,'bad'],'the saved list counts it as left again');
 assert.deepEqual((await checks.decide({scope:sasti,session:by,id:saved.id,key,decision:''})).undone,null,'undoing twice changes nothing');
 await wipe(checks,saved.id);
 await refused(checks.decide({scope:sasti,session:by,id:saved.id,key,decision:'pass',remark:'Checked with the site'}),409,/was deleted/);
});

test('the Pass / Reject window, the button and the green verdict as drawn',async()=>{
 const {parts}=await savedScreen(),h=React.createElement,draw=(part,props)=>renderToStaticMarkup(h(part,props));
 const fresh=draw(parts.DecisionDialog,{about:'CMPL8812 · RAM · 02-11-2026',problem:'Person not in the site sheet',onDecide(){},onCancel(){}});
 assert.match(fresh,/role="dialog" aria-modal="true" aria-label="Pass or reject this problem"/);
 assert.match(fresh,/<button type="button" class="ssc-ask-pass" disabled="">Pass<\/button><button type="button" class="ssc-ask-danger" disabled="">Reject<\/button>/,'Pass and Reject stay off until the description is written');
 assert.ok(fresh.includes('Write at least '+DECISION_REMARK_MIN+' letters (0 so far).')&&fresh.includes('Person not in the site sheet'));
 assert.doesNotMatch(fresh,/Undo/,'nothing to undo before a decision');
 const held={decision:'reject',by:'MOHIT CHADDA',at:'2026-12-06T07:00:00Z',remark:'Wrong Caliber ID on the card'};
 const again=draw(parts.DecisionDialog,{about:'x',held,onDecide(){},onCancel(){}});
 assert.ok(again.includes('Rejected by MOHIT CHADDA · Wrong Caliber ID on the card')&&again.includes('↶ Undo this rejection'));
 assert.ok(draw(parts.DecisionDialog,{about:'x',held:{...held,decision:'pass'},onDecide(){},onCancel(){}}).includes('↶ Undo this pass'));
 assert.match(again,/<button type="button" class="ssc-ask-pass">Pass<\/button>/,'the description written before is there, so it can be passed at once');
 assert.match(draw(parts.DecisionButton,{held:null,onOpen(){}}),/class="ssc-decide"[^>]*>Pass \/ Reject</);
 assert.match(draw(parts.DecisionButton,{held:{...held,decision:'pass'},onOpen(){}}),/class="ssc-decide ssc-decide-pass"[^>]*>✓ Passed</);
 assert.match(draw(parts.DecisionButton,{held,onOpen(){}}),/class="ssc-decide ssc-decide-reject"[^>]*>✗ Rejected</);
 // Owner, 6 Dec 2026: "give a undo button in approve and reject both". Undo sits beside Passed and beside Rejected, never
 // beside an undecided problem, and asks nothing.
 const undoPassed=draw(parts.DecisionButton,{held:{...held,decision:'pass'},onOpen(){},onUndo(){}}),undoRejected=draw(parts.DecisionButton,{held,onOpen(){},onUndo(){}});
 assert.match(undoPassed,/<span class="ssc-decide-set"><button type="button" class="ssc-decide ssc-decide-pass"[^>]*>✓ Passed<\/button><button type="button" class="ssc-undo" title="Undo: take this pass off\.[^"]*counts as left\.">↶ Undo<\/button><\/span>/);
 assert.match(undoRejected,/<button type="button" class="ssc-decide ssc-decide-reject"[^>]*>✗ Rejected<\/button><button type="button" class="ssc-undo" title="Undo: take this rejection off\.[^"]*">↶ Undo<\/button>/);
 assert.doesNotMatch(draw(parts.DecisionButton,{held:null,onOpen(){},onUndo(){}}),/Undo/);
 assert.match(draw(parts.DecisionButton,{held,busy:true,onOpen(){},onUndo(){}}),/class="ssc-undo" disabled=""[^>]*>Undoing…</);
 const screen=read('../src/site-sheet-trip-card.jsx');
 assert.match(screen,/savedChecksApi\.decide\(session,id,\{key,decision:'',remark:'',counts:checkCounts\(view,sortedLines,next\)\}\)/,'Undo takes the decision off and sends the counts without it');
 assert.match(screen,/<DecisionButton held=\{r\.decision\} busy=\{undoing===keyOf\(r\)\} onOpen=\{\(\)=>open\(r\)\} onUndo=\{\(\)=>undoDecision\(keyOf\(r\)\)\}\/>/);
 assert.match(screen,/decideColumn\(openCard,cardDecisionKey\)/);assert.match(screen,/decideColumn\(openFix,fix=>fix\.decisionKey\)/,'on trip cards and on other corrections alike');
 assert.match(draw(parts.VerdictLine,{verdict:{tone:'done',left:0,text:'ALL SORTED: 0 problems left'},saved:null}),/class="ssc-verdict ssc-verdict-done"[^>]*><strong>ALL SORTED: 0 problems left<\/strong>/);
 const css=read('../src/site-sheet-trip-card.css'),page=read('../src/site-sheet-trip-card.jsx'),cards=read('../src/trip-card-verdict.jsx');
 assert.match(css,/\.ssc-verdict\{[^}]*font-size:17px/);
 assert.match(css,/\.ssc-verdict\.ssc-verdict-ok strong,\.ssc-verdict\.ssc-verdict-done strong\{font-size:34px;font-weight:800/,'nothing left: bold and double the size');
 assert.match(css,/\.ssc-verdict\.ssc-verdict-ok,\.ssc-verdict\.ssc-verdict-done\{border-color:#15803d;background:#dff5e7/);
 assert.match(css,/\.ssc-all-green \.tcv,\.ssc-all-green \.asc-result\{border:2px solid #15803d/);
 assert.match(page,/className=\{'asc-page ssc-page'\+\(allGreen\?' ssc-all-green':''\)\}/);
 assert.match(page,/decide=\{cardDecide\}/);assert.match(page,/const cardDecide=savedNow\?/,'only a saved check is decided');
 assert.match(page,/savedChecksApi\.decide\(session,id,\{key,decision,remark,counts:checkCounts\(view,sortedLines,next\)\}\)/);
 assert.match(page,/title=\{'Other corrections \(EMP\. ID, name, site or mark\) · '\+fixRows\.length\+' · '\+fixLeft\+' left'\}/);
 assert.match(cards,/\(decide\?' · '\+left\+' left':''\)/);assert.match(cards,/onRowClick=\{decide\?r=>decide\.onOpen\(r\):undefined\}/,'pressing the problem opens the window');
 assert.match(cards,/className=\{'tcv-tile '\+\(decide&&!left\?'ok':'bad'\)\}/,'the tile of what is left turns green at zero');
});

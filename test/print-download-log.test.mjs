// Prints and downloads in the Audit Trail (owner, 7 Dec 2026: "Yes, record them"; shared/print-download-log.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import express from 'express';
import {OUTPUT_LOG_LIMITS,OUTPUT_LOG_MODULE,OUTPUT_LOG_PATH,outputFileKind,outputLogLine} from '../shared/print-download-log.mjs';
import {registerPrintDownloadLog} from '../server/routes/print-download-log.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {misProfilePermissions} from '../shared/mis-permissions.mjs';
import {AUDIT_HIDDEN_EVENT_TYPES,auditRouteDetails,auditShouldRecord} from '../server/rules/audit-trail.mjs';
import {auditDetailsRecord,auditDetailsText} from '../shared/audit-details.mjs';
import {contentDeletionBlocked} from '../server/rules/content-deletion-policy.mjs';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const client=read('src/main.jsx'),server=read('server.mjs');

test('the line of a print and of a download, in the words the Audit Trail shows',()=>{
  assert.deepEqual(outputLogLine({kind:'print',title:'Batch Status',what:'224 records · A3 · Office printer'}),
    {action:'Print report',targetType:'Report',targetReference:'Batch Status',details:{output:'224 records · A3 · Office printer'}});
  assert.deepEqual(outputLogLine({kind:'print',screen:true,title:'Vehicle Log Book'}),
    {action:'Print screen',targetType:'Screen',targetReference:'Vehicle Log Book',details:{}});
  assert.deepEqual(outputLogLine({kind:'download',file:'user-sessions-07-12-26.xlsx',title:'User Sessions',what:'31 records'}),
    {action:'Download Excel file',targetType:'Report',targetReference:'User Sessions',details:{file:'user-sessions-07-12-26.xlsx',output:'31 records'}});
  // A file with no title is named by the file itself.
  assert.deepEqual(outputLogLine({kind:'download',file:'ECR-MAJRI-2026-11.txt'}),
    {action:'Download text file',targetType:'File',targetReference:'ECR-MAJRI-2026-11.txt',details:{file:'ECR-MAJRI-2026-11.txt'}});
  assert.equal(outputLogLine({kind:'download',file:'report.pdf'}).action,'Download PDF file');
  assert.equal(outputLogLine({kind:'download',file:'list.csv'}).action,'Download CSV file');
  assert.equal(outputLogLine({kind:'download',file:'override.crt'}).action,'Download file');
  assert.equal(outputFileKind('A.XLSX'),'Excel');
});

test('anything that is not a print or a download makes no line, and nothing long or with a folder is kept',()=>{
  for(const body of [undefined,null,{},{kind:'print'},{kind:'print',title:'   '},{kind:'download'},{kind:'download',title:'No file'},{kind:'Open page',title:'x'},{action:'Delete backup',title:'x'}])
    assert.equal(outputLogLine(body),null);
  const long=outputLogLine({kind:'download',file:'C:\\Users\\someone\\Downloads\\'+'a'.repeat(400)+'.xlsx',title:'t'.repeat(400),what:'w'.repeat(400)});
  assert.equal(long.details.file.length,OUTPUT_LOG_LIMITS.file);
  assert.ok(!long.details.file.includes('\\')&&!long.details.file.includes('someone'));
  assert.equal(long.targetReference.length,OUTPUT_LOG_LIMITS.title);
  assert.equal(long.details.output.length,OUTPUT_LOG_LIMITS.what);
  assert.equal(outputLogLine({kind:'print',title:'a\n\tb'}).targetReference,'a b');
});

test('the address writes its line through the request\'s own audit record, and only for a print or a download',async()=>{
  const app=express();app.use(express.json());
  const seen=[];
  app.use((req,res,next)=>{res.on('finish',()=>seen.push({status:res.statusCode,audit:req.audit}));next();});
  const refused=[];
  registerPrintDownloadLog(app,{requireSession:(req,res,next)=>{if(req.get('authorization')!=='Bearer ok'){refused.push(req.path);return res.status(401).json({error:'Sign in.'});}req.session={login:'sitemis'};next();}});
  const listener=app.listen(0,'127.0.0.1');await new Promise(done=>listener.once('listening',done));
  const post=(body,token='ok')=>fetch(`http://127.0.0.1:${listener.address().port}${OUTPUT_LOG_PATH}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body)});
  try{
    assert.equal((await post({kind:'download',file:'batch-status-07-12-26.xlsx',title:'Batch Status',what:'12 records'})).status,204);
    assert.equal((await post({kind:'print',title:'Batch Status',what:'12 records'})).status,204);
    assert.equal((await post({kind:'Open page',title:'Reports'})).status,400);
    assert.equal((await post({kind:'print',title:'x'},'no')).status,401);
  }finally{await new Promise(done=>listener.close(done));}
  assert.deepEqual(seen[0],{status:204,audit:{eventType:'Report',module:OUTPUT_LOG_MODULE,action:'Download Excel file',targetType:'Report',targetReference:'Batch Status',changedFields:[],
    details:{file:'batch-status-07-12-26.xlsx',output:'12 records'}}});
  assert.equal(seen[1].audit.action,'Print report');
  // A print has no file: the empty name is not stored.
  assert.deepEqual(auditDetailsRecord(seen[1].audit.details,{module:seen[1].audit.module,action:seen[1].audit.action}),{output:'12 records'});
  assert.equal(seen[1].audit.module,OUTPUT_LOG_MODULE);
  // A request that is neither writes no line at all.
  assert.deepEqual(seen[2],{status:400,audit:false});
  assert.deepEqual(refused,[OUTPUT_LOG_PATH]);
  // The real server registers it behind the session.
  assert.match(server,/registerPrintDownloadLog\(app,\{requireSession\}\);/);
});

test('the server records the line: a visible Report event, with the file and what was said of it kept',()=>{
  assert.deepEqual(auditRouteDetails('POST',OUTPUT_LOG_PATH),{module:OUTPUT_LOG_MODULE,eventType:'Report',action:'Print or download'});
  assert.ok(!AUDIT_HIDDEN_EVENT_TYPES.has('Report'));
  assert.equal(auditShouldRecord('POST',OUTPUT_LOG_PATH,{statusCode:204,eventType:'Report'}),true);
  const kept=auditDetailsRecord({file:'batch-status-07-12-26.xlsx',output:'12 records · A3',somethingElse:'x'},{module:OUTPUT_LOG_MODULE,action:'Download Excel file'});
  assert.deepEqual(kept,{file:'batch-status-07-12-26.xlsx',output:'12 records · A3'});
  assert.match(auditDetailsText(kept,OUTPUT_LOG_MODULE),/File: batch-status-07-12-26\.xlsx/);
  // A long number in a file's name (a mobile, an account) is hidden like in every other kept detail.
  assert.ok(!JSON.stringify(auditDetailsRecord({file:'statement-9876543210123.pdf'},{module:OUTPUT_LOG_MODULE})).includes('9876543210123'));
});

test('every MIS login may send it, nobody reads it, and the deletion guard lets it through',()=>{
  const session=pages=>({role:'super',login:'sitemis',name:'Site MIS',permissions:misProfilePermissions({misDesktopAccess:pages,misMobileAccess:[]})});
  for(const pages of [['Dashboard'],['Vehicle Log Book'],['Dashboard','Users & employees','Reports']]){
    assert.equal(misRequestAllowed(session(pages),{method:'POST',path:OUTPUT_LOG_PATH}),true);
    assert.equal(misRequestAllowed(session(pages),{method:'GET',path:OUTPUT_LOG_PATH}),false);
  }
  assert.ok(!contentDeletionBlocked('POST',OUTPUT_LOG_PATH));
});

// The screen's side, run with stand-ins for the page.
async function screen(){
  const log=await import('../src/print-download-log.mjs?'+Math.random());
  const sent=[];
  log.setOutputLog({sender:body=>sent.push(body),pageName:()=>'Vehicle Log Book'});
  return {log,sent};
}
function fakeWindow(){
  const clicks=[],listeners={},docListeners={};
  class Anchor{
    constructor(){this.attributes={};}
    hasAttribute(name){return name in this.attributes;}
    getAttribute(name){return this.attributes[name]??null;}
    set download(value){this.attributes.download=String(value);}
    get download(){return this.attributes.download||'';}
    click(){clicks.push(this.download);}
  }
  const win={HTMLAnchorElement:Anchor,addEventListener:(name,fn)=>{listeners[name]=fn;},document:{addEventListener:(name,fn)=>{docListeners[name]=fn;}}};
  return {win,Anchor,clicks,listeners,docListeners};
}

test('a file handed to the browser is noted once, with what the screen said of it before',async()=>{
  const {log,sent}=await screen(),page=fakeWindow();
  log.watchOutputs(page.win);log.watchOutputs(page.win);
  // The shared menu says first what the file will be; the hand-over of the file of that name carries it.
  log.expectDownload({file:'batch-status-07-12-26.xlsx',title:'Batch Status',what:'12 records'});
  // downloadBlob adds the title it holds; the first word on a file stays.
  log.expectDownload({file:'batch-status-07-12-26.xlsx',title:'another title'});
  const link=new page.Anchor();link.download='batch-status-07-12-26.xlsx';link.click();
  assert.deepEqual(sent,[{kind:'download',file:'batch-status-07-12-26.xlsx',title:'Batch Status',what:'12 records'}]);
  assert.deepEqual(page.clicks,['batch-status-07-12-26.xlsx']);
  // The same file saved again says no more than its name: what was said is used once.
  link.click();
  assert.deepEqual(sent[1],{kind:'download',file:'batch-status-07-12-26.xlsx',title:'',what:''});
  // A screen's own link, with nothing said before.
  const own=new page.Anchor();own.download='ECR-MAJRI-2026-11.txt';own.click();
  assert.deepEqual(sent[2],{kind:'download',file:'ECR-MAJRI-2026-11.txt',title:'',what:''});
  // A link with no download name is not a file (an ordinary link the code opens).
  new page.Anchor().click();
  assert.equal(sent.length,3);
  // A link the person clicks is seen once; the code's own click on a link is not seen a second time here.
  const attachment={getAttribute:()=>'photo.jpg'};
  page.docListeners.click({isTrusted:true,target:{closest:selector=>selector==='a[download]'?attachment:null}});
  page.docListeners.click({isTrusted:false,target:{closest:()=>attachment}});
  page.docListeners.click({isTrusted:true,target:{closest:()=>null}});
  assert.deepEqual(sent.slice(3),[{kind:'download',file:'photo.jpg',title:'',what:''}]);
});

test('what was said of a file is not used for another file, nor after ten minutes',async()=>{
  const {log,sent}=await screen();
  const start=1_000_000;
  log.expectDownload({file:'a.xlsx',title:'A',what:'1 records'},start);
  log.noteDownload({file:'b.xlsx'},start+1000);
  log.noteDownload({file:'a.xlsx'},start+11*60*1000);
  assert.deepEqual(sent,[{kind:'download',file:'b.xlsx',title:'',what:''},{kind:'download',file:'a.xlsx',title:'',what:''}]);
  log.noteDownload({file:''});log.expectDownload({title:'no file'});
  assert.equal(sent.length,2);
});

test('a print is noted: a report by the code that prints it, the page itself from the browser',async()=>{
  const {log,sent}=await screen(),page=fakeWindow();
  log.watchOutputs(page.win);
  log.notePrint({title:'Batch Status',what:'12 records · A3 · Office printer'});
  log.notePrint({title:''});
  page.listeners.beforeprint();
  // The browser raising it twice for one print makes one line.
  page.listeners.beforeprint();
  assert.deepEqual(sent,[{kind:'print',title:'Batch Status',what:'12 records · A3 · Office printer'},{kind:'print',screen:true,title:'Vehicle Log Book'}]);
});

test('a note never stops a file or a print, and nothing is sent with no sender',async()=>{
  const log=await import('../src/print-download-log.mjs?'+Math.random());
  log.notePrint({title:'x'});log.noteDownload({file:'x.pdf'});
  log.setOutputLog({sender:()=>{throw new Error('offline');}});
  const page=fakeWindow();log.watchOutputs(page.win);
  const link=new page.Anchor();link.download='x.pdf';link.click();
  assert.deepEqual(page.clicks,['x.pdf']);
  page.listeners.beforeprint();
});

test('the screen: prints and downloads of the shared menu go to the Audit Trail for every login, MIS or not',()=>{
  const source=client.match(/const recordReportOutput = [\s\S]*?\n};\n[\s\S]*?const recordUserActivity = [\s\S]*?\n};\n/)?.[0];
  assert.ok(source,'recordReportOutput and recordUserActivity are in src/main.jsx');
  for(const mis of [true,false]){
    const prints=[],expected=[],fetched=[];
    const record=new Function('authToken','currentMisLogin','fetch','notePrint','expectDownload','exportFileName','pageOnScreen',`${source};return recordUserActivity;`)(
      't',mis,(url)=>{fetched.push(url);return Promise.resolve({ok:true});},note=>prints.push(note),note=>expected.push(note),(title,ext)=>title.toLowerCase().replace(/ /g,'-')+'.'+ext,'');
    record({module:'Reports',action:'Print report',targetReference:'Batch Status',reason:'12 records · A3'});
    record({module:'Reports',action:'Download Excel report',targetReference:'Batch Status',reason:'12 records'});
    record({module:'Reports',action:'Download PDF report',targetReference:'Batch Status',reason:'12 records'});
    // A further download a screen adds is named at its hand-over, by downloadBlob's own title.
    record({module:'Reports',action:'Download Dhruv-1',targetReference:'OT',reason:'Dhruv-1'});
    assert.deepEqual(prints,[{title:'Batch Status',what:'12 records · A3'}]);
    assert.deepEqual(expected,[{file:'batch-status.xlsx',title:'Batch Status',what:'12 records'},{file:'batch-status.pdf',title:'Batch Status',what:'12 records'}]);
    // None of them goes to the older address, which stores nothing.
    assert.deepEqual(fetched,[]);
  }
  // The sender posts to the one address with the signed-in session, and the page is watched once at load.
  assert.match(client,/setOutputLog\(\{\n  sender: \(body\) => \{\n    if \(!authToken\) return;\n    void fetch\(OUTPUT_LOG_PATH, \{method: "POST"/);
  assert.match(client,/pageName: \(\) => pageOnScreen,\n\}\);\nif \(typeof window !== "undefined"\) watchOutputs\(window\);/);
  // The file names the shared menu saves under are the names it said before.
  assert.match(client,/const fileName = exportFileName\(title, "xlsx"\);\n    recordUserActivity\(\{module:"Reports",action:"Download Excel report",targetReference:title,/);
  assert.match(client,/downloadExportFile\(await response\.blob\(\), exportFileName\(title, "pdf"\)\);/);
  assert.match(client,/downloadDashboardPdf\(triggerRef\.current\?\.closest\("\.mine-dashboard, \.manager-dashboard"\), exportFileName\(title, "pdf"\)\);/);
});

test('every screen that prints in a frame of its own says so, and the shared file saver passes its title',()=>{
  for(const [file,call] of [
    ['src/dashboard-pdf.mjs','notePrint({title, what: "Dashboard as shown on screen · browser print window"});\n    frame.contentWindow.print();'],
    ['src/fleet-reconciliation-print.mjs',"notePrint({title:doc.title,what:'browser print window'});"],
    ['src/request-timeline-print.mjs',"notePrint({title, what: 'browser print window'});\n    frame.contentWindow.print();"],
    ['src/loading-machine-report.jsx',"notePrint({title,what:'browser print window'});win.print();"],
    ['src/saved-log-books.jsx',"notePrint({title:'Saved '+code,what:'browser print window'});printFrame.current?.contentWindow?.print();"],
  ]){
    const text=read(file);
    assert.ok(text.includes(call),file+' notes its print');
    assert.match(text,/import \{notePrint\} from ["']\.\/print-download-log\.mjs["'];/);
  }
  // No other file of the screen prints a frame or a window without a note. The page's own print (window.print) is seen
  // from the browser's beforeprint; the shared table's browser print notes "Print report" where it starts.
  assert.match(client,/function printTableReportInBrowser\([\s\S]{0,1200}recordUserActivity\(\{module:"Reports",action:"Print report"/);
  assert.match(read('src/download-history.mjs'),/if\(title\)expectDownload\(\{file:name,title\}\);\n  doc\.body\.appendChild\(link\);link\.click\(\);/);
});

test('a PDF the server builds names its report in the Audit Trail',()=>{
  assert.match(server,/app\.post\('\/api\/exports\/pdf',requireSession[\s\S]{0,600}req\.audit=\{targetType:'Report',targetReference:title\.slice\(0,160\)\};/);
  assert.deepEqual(auditRouteDetails('POST','/api/exports/pdf'),{module:'Reports',eventType:'Report',action:'Generate report'});
});

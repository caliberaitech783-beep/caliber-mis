// Send a PDF on the MIS bot (owner, 5 Dec 2026: "send a pdf to all on telegram what is made and how it will operate in
// detail"): Mohit or Manish Chadda pick people who have connected Telegram and attach one PDF; each person gets it from
// the MIS bot. Made-up people.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import express from 'express';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {PGlite} from '@electric-sql/pglite';
import {SortableHeader,sortRows,nextSort} from './helpers/sortable-table-stub.mjs';
import {createTelegramSendPdf,registerTelegramSendPdf,pdfFileName,pdfCaption,decodePdf,SEND_PDF_LOGINS,SEND_PDF_MAX_BYTES} from '../server/routes/telegram-send-pdf.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

const pdf=Buffer.from('%PDF-1.4 made up guide');
const base64=buffer=>buffer.toString('base64');
const approvers=[
 {level:1,scope:'Majri OC',login:'site.hr'},{level:2,scope:'Majri OC',login:'office.hr'},{level:3,scope:'Majri OC',login:'rhr.one'},{level:3,scope:'Sasti OC',login:'rhr.one'},
 {level:4,scope:'Majri OC',login:'mohitchadda'},{level:4,scope:'Majri OC',login:'manishchadda'},{level:4,scope:'Majri OC',login:'director.two'},
];

async function setup(t,{now=()=>Date.parse('2026-12-05T04:00:00Z')}={}){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE TABLE mis_telegram_links(login_name TEXT PRIMARY KEY,chat_id TEXT NOT NULL,linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
  CREATE TABLE master_records(id SERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);
  INSERT INTO mis_telegram_links(login_name,chat_id) VALUES('mohitchadda','1'),('manishchadda','2'),('site.hr','3'),('office.hr','4'),('rhr.one','5'),('director.two','6'),('pm.one','7');
  INSERT INTO master_records(master_name,record_data) VALUES('Users & employees','{"login":"Site.HR","employee":"SITE HR PERSON"}'),('Users & employees','{"login":"rhr.one","employee":"RHR PERSON"}');`);
 const sent=[];
 const sender=createTelegramSendPdf({pool:db,approvers:async()=>approvers,now,sendPdf:async request=>{sent.push(request);return request.logins;}});
 return {db,sent,sender};
}

test('the people list: everyone who has connected Telegram, with their name and approval levels, Site HR first',async t=>{
 const {sender}=await setup(t);
 const people=await sender.people();
 assert.deepEqual(people.map(p=>[p.login,p.name,p.levels,p.sites]),[
  ['site.hr','SITE HR PERSON',[1],['Majri OC']],['office.hr','',[2],['Majri OC']],['rhr.one','RHR PERSON',[3],['Majri OC','Sasti OC']],
  ['director.two','',[4],['Majri OC']],['manishchadda','',[4],['Majri OC']],['mohitchadda','',[4],['Majri OC']],['pm.one','',[],[]],
 ],'not in Masters › Attendance Approval = no level, last');
});

test('sending: only Mohit or Manish Chadda; a real PDF; people who have not connected Telegram are named, not sent to',async t=>{
 let clock=Date.parse('2026-12-05T04:00:00Z');
 const {sent,sender}=await setup(t,{now:()=>clock});
 assert.deepEqual([...SEND_PDF_LOGINS],['mohitchadda','manishchadda']);
 const ask=extra=>sender.send({login:'mohitchadda',logins:['site.hr','RHR.ONE','rhr.one','nobody.here'],caption:'',fileName:'What is made.pdf',pdf:base64(pdf),...extra});
 await assert.rejects(ask({login:'site.hr'}),{status:403,message:'Only Mohit Chadda or Manish Chadda can send a PDF on Telegram.'});
 await assert.rejects(ask({logins:[]}),{status:400,message:'Pick at least one person.'});
 await assert.rejects(ask({pdf:''}),{status:400,message:'Attach a PDF file.'});
 await assert.rejects(ask({pdf:base64(Buffer.from('not a pdf at all'))}),{status:400,message:'This file is not a PDF. Attach a PDF file.'});
 await assert.rejects(ask({pdf:base64(Buffer.concat([pdf,Buffer.alloc(SEND_PDF_MAX_BYTES)]))}),{status:400,message:'The PDF is larger than 5 MB. Send a smaller PDF.'});
 await assert.rejects(ask({caption:'x'.repeat(901)}),{status:400,message:'The message is 901 characters; Telegram shows at most 900 with a PDF.'});
 await assert.rejects(ask({logins:['nobody.here']}),{status:409,message:'None of the people picked has connected Telegram, so the PDF was not sent.'});
 assert.equal(sent.length,0,'nothing went out for a refused send');

 const result=await ask({pdf:'data:application/pdf;base64,'+base64(pdf)});
 assert.deepEqual([result.fileName,result.caption,result.sentTo,result.notLinked,result.notSent,result.bytes],['What is made.pdf','What is made',['site.hr','rhr.one'],['nobody.here'],[],pdf.length]);
 assert.equal(sent.length,1);
 assert.deepEqual(sent[0].logins,['site.hr','rhr.one'],'one copy each, the same person typed twice counts once');
 assert.ok(sent[0].buffer.equals(pdf));
 assert.match(sent[0].eventKey,/^send-pdf:[0-9a-f-]{36}$/);
 assert.equal(sent[0].eventKey,'send-pdf:'+result.id);
 assert.equal(sent[0].caption,'What is made');

 clock+=10_000;
 await assert.rejects(sender.send({login:'manishchadda',logins:['site.hr'],pdf:base64(pdf),fileName:'a.pdf'}).then(()=>sender.send({login:'manishchadda',logins:['site.hr'],pdf:base64(pdf),fileName:'a.pdf'})),
  {status:429,message:'A PDF was sent less than 30 seconds ago. Wait a moment, then send again.'},'Manish has his own wait');
 await assert.rejects(ask({}),{status:429},'10 seconds after Mohit sent');
 clock+=21_000;
 const again=await ask({caption:'  Line one\r\n\r\n\r\n\r\nLine two\u0007  '});
 assert.equal(again.caption,'Line one\n\nLine two');
 assert.notEqual(again.id,result.id,'every send is its own Telegram message');
});

test('the file name and message as Telegram shows them',()=>{
 assert.equal(pdfFileName('C:\\Users\\me\\Critical OTP guide (English).PDF'),'Critical OTP guide-English.pdf');
 assert.equal(pdfFileName('../../etc/passwd'),'passwd.pdf');
 assert.equal(pdfFileName('गाइड हिंदी.pdf'),'गाइड हिंदी.pdf','Hindi names stay');
 assert.equal(pdfFileName(''),'Pulse-II.pdf');
 assert.equal(pdfFileName('a'.repeat(300)+'.pdf').length,114);
 assert.equal(pdfCaption('','Guide.pdf'),'Guide');
 assert.equal(pdfCaption('Hello',''),'Hello');
 assert.throws(()=>decodePdf('***'),/could not be read/);
});

test('the routes: the people list and Send answer only Mohit and Manish Chadda; Send is recorded in the audit list',async t=>{
 const {sender}=await setup(t);
 const app=express();app.use(express.json({limit:'20mb'}));
 const audits=[];
 app.use((req,res,next)=>{req.session={login:req.get('X-Login')||''};res.on('finish',()=>{if(req.audit)audits.push(req.audit);});next();});
 registerTelegramSendPdf(app,{sender,requireSession:(req,res,next)=>next()});
 const server=app.listen(0);t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port;
 const call=(path,login,body)=>fetch(url+path,{method:body?'POST':'GET',headers:{'X-Login':login,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.equal((await call('/api/telegram-pdf/people','site.hr')).status,403);
 const list=await call('/api/telegram-pdf/people','ManishChadda');
 assert.equal(list.status,200);
 const read=await list.json();
 assert.equal(read.people.length,7);
 assert.deepEqual(read.limits,{maxBytes:5242880,maxPeople:200,captionMax:900,waitSeconds:30});
 assert.equal((await call('/api/telegram-pdf/send','office.hr',{logins:['site.hr'],pdf:base64(pdf),fileName:'x.pdf'})).status,403);
 const done=await call('/api/telegram-pdf/send','mohitchadda',{logins:['site.hr','office.hr'],pdf:base64(pdf),fileName:'Guide.pdf',caption:'Please read'});
 assert.equal(done.status,200);
 const answer=await done.json();
 assert.deepEqual(answer.sentTo,['site.hr','office.hr']);
 assert.deepEqual(audits.map(a=>[a.action,a.targetReference,a.reason]),[['PDF sent on Telegram',answer.id,'Guide.pdf to 2 people']]);
});

test('the MIS allow-list lets a separate MIS login reach both routes; the route itself checks the person',()=>{
 const login={permissions:{separateMisCredentials:true,misDesktopAccess:['Reports'],misAccess:['Reports'],misMobileAccess:[]}};
 assert.equal(misRequestAllowed(login,{path:'/api/telegram-pdf/people',method:'GET'}),true);
 assert.equal(misRequestAllowed(login,{path:'/api/telegram-pdf/people',method:'POST'}),false);
 assert.equal(misRequestAllowed(login,{path:'/api/telegram-pdf/send',method:'POST'}),true);
 assert.equal(misRequestAllowed(login,{path:'/api/telegram-pdf/send',method:'GET'}),false);
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(server,/registerTelegramSendPdf\(app,\{sender:createTelegramSendPdf\(\{pool,approvers:\(\)=>attendanceApproval\.approvers\(\),sendPdf:sendSanctionResultPdf\}\),requireSession\}\);/);
 assert.ok(server.indexOf('registerTelegramSendPdf(app')>server.indexOf('async function sendSanctionResultPdf'),'registered after the sender it uses');
});

// The panel, drawn with a people list already loaded.
async function compilePanel(){
 const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
 const source=read('telegram-send-pdf.jsx').replace(/^import .*;\r?\n/gm,'').replace('export default function','function').replace(/^export (function|const)/gm,'$1');
 const {code}=await transformWithOxc(source,'telegram-send-pdf.jsx',{jsx:{runtime:'classic'}});
 return {read,code};
}
test('the panel on Telegram Integration: only for Mohit and Manish Chadda; whole levels in one tap; the send button names the count',async()=>{
 const {read,code}=await compilePanel();
 const page=read('mis-telegram.jsx');
 assert.match(page,/import SendPdfOnTelegram,\{canSendPdfOnTelegram\} from '\.\/telegram-send-pdf\.jsx';/);
 assert.match(page,/\{canSendPdfOnTelegram\(session\)&&<SendPdfOnTelegram session=\{session\}\/>\}/);
 const people=[{login:'site.hr',name:'SITE HR PERSON',levels:[1],sites:['Majri OC']},{login:'rhr.one',name:'',levels:[3],sites:['Majri OC','Sasti OC']},{login:'pm.one',name:'',levels:[],sites:[]}];
 let nulls=0;
 const useState=initial=>React.useState(initial===null&&nulls++===0?{people,limits:{maxBytes:5242880,maxPeople:200,captionMax:900,waitSeconds:30}}:initial);
 const scope={React,useState,useEffect:()=>{},useMemo:React.useMemo,SortableHeader,sortRows,nextSort,CORRECTION_OTP_LOGINS:['mohitchadda','manishchadda']};
 const made=new Function(...Object.keys(scope),code+';return {SendPdfOnTelegram,canSendPdfOnTelegram,levelText,sendPersonValue};')(...Object.values(scope));
 assert.equal(made.canSendPdfOnTelegram({login:' MohitChadda '}),true);
 assert.equal(made.canSendPdfOnTelegram({login:'site.hr'}),false);
 assert.equal(made.canSendPdfOnTelegram(null),false);
 assert.equal(made.levelText(people[1]),'L3 RHR');
 assert.equal(made.levelText(people[2]),'—');
 assert.deepEqual(sortRows(people,{key:'levels',direction:'desc'},made.sendPersonValue,false).map(p=>p.login),['pm.one','rhr.one','site.hr'],'no level sorts after every level');
 const html=renderToStaticMarkup(React.createElement(made.SendPdfOnTelegram,{session:{token:'t',login:'mohitchadda'}}));
 for(const text of ['Send a PDF on Telegram','PDF file (at most 5.0 MB)','All (3)','Add L1 Site HR (1)','Add L3 RHR (1)','Add L4 Director / owner (0)','Send to 0 people','SITE HR PERSON','Majri OC, Sasti OC','Only Mohit Chadda and Manish Chadda can send.'])
  assert.ok(html.includes(text),text);
 assert.match(html,/accept="application\/pdf,\.pdf"/);
});

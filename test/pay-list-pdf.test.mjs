// A PDF for every list OTP that passes (owner, 5 Dec 2026, after the Mess exemption list of Majri OC was sanctioned:
// "also give me a PDF of 403 and like wise for every such OTP passed"), and from 5 Dec 2026 the result goes to more people:
// "OTP to Mohit and Manish only", the result to them, Rohit Karade and the site's Site HR, Office HR and RHR
// (shared/sanction-results.mjs). Made-up people.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {createPayLists} from '../server/routes/pay-lists.mjs';
import {buildPayListPdf} from '../server/services/pay-list-pdf.mjs';
import {registerMisTelegram} from '../server/routes/mis-telegram.mjs';
import {telegramOutboxSender} from '../server/services/otp-delivery.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {PAY_LISTS,payListRecord,payListPdfName,payListPdfCaption} from '../shared/pay-lists.mjs';

const pdfText=async buffer=>{
 const task=getDocument({data:new Uint8Array(buffer),isEvalSupported:false,verbosity:0,standardFontDataUrl:fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/',import.meta.url))+'/'});
 const pdf=await task.promise,pages=[];
 for(let n=1;n<=pdf.numPages;n++)pages.push((await (await pdf.getPage(n)).getTextContent()).items.map(item=>item.str).join(' '));
 await task.destroy();return pages;
};

// A used request as mis_pay_list_requests keeps it, and who the OTP really added and removed.
const usedRow={id:'0b3f6a52-6f1c-4d3e-9a51-1c2d3e4f5a6b',kind:'mess-exempt',site:'Majri OC',people:[{number:'1023',name:'Ram Dayal'},{number:'39',name:'Akshay F'},{number:'512',name:'Sita Devi'}],
 requested_by:'hr.one',requested_name:'HR One',requested_at:'2026-12-04T19:24:00.000Z',sent_to:['mohitchadda'],status:'used',used_at:'2026-12-04T19:25:56.727Z',used_by:'mohitchadda'};

test('the record of a sanctioned change: every person after it, who was added, who left, who asked and who sanctioned',()=>{
 assert.deepEqual(PAY_LIST_KINDS_OTP(),[['no-ph','owner','Mohit Chadda / Manish Chadda'],['mess-exempt','owner','Mohit Chadda / Manish Chadda']],'both lists: the OTP of Mohit or Manish Chadda');
 const record=payListRecord(usedRow,{added:['1023','39'],removed:[{number:'7',name:'Left Person'}]});
 assert.deepEqual(record.people.map(p=>[p.employeeId,p.name,p.change]),[['CMPL39','Akshay F','Added'],['CMPL512','Sita Devi','Already on the list'],['CMPL1023','Ram Dayal','Added']],'Employee ID order');
 assert.deepEqual([record.label,record.site,record.total,record.addedCount,record.removedCount,record.removed.map(p=>p.employeeId)],['Mess exemption list','Majri OC',3,2,1,['CMPL7']]);
 assert.deepEqual([record.sanctionedBy,record.askedBy,record.enteredBy,record.sentTo,record.requestId],['Mohit Chadda','HR One','mohitchadda',['mohitchadda'],usedRow.id],'sent before 5 Dec 2026: Mohit Chadda only');
 assert.equal(payListRecord({...usedRow,sent_to:['mohitchadda','manishchadda']},{added:[],removed:[]}).sanctionedBy,'Mohit Chadda / Manish Chadda');
 assert.equal(payListRecord({...usedRow,kind:'no-ph',sent_to:['viratsingh']},{added:[],removed:[]}).sanctionedBy,'RHR (viratsingh)','sent before 5 Dec 2026: the RHR only');
 assert.equal(payListRecord({...usedRow,kind:'no-ph',sent_to:['viratsingh','mohitchadda']},{added:[],removed:[]}).sanctionedBy,'RHR (viratsingh) / Mohit Chadda','the Majri OC No-PH list of 5 Dec 2026');
 assert.equal(payListPdfName(record),'Mess-exemption-list-Majri-OC-2026-12-05-0055.pdf');
 const caption=payListPdfCaption(record);
 assert.match(caption,/^Pulse-II Mess exemption list · Majri OC\nSanctioned by the OTP of Mohit Chadda on 05-12-26 12:55:56 AM\n3 people on the list · 2 added, 1 removed\nAsked by HR One/);
 assert.match(caption,/\nFor information: the work is done\.$/);
 assert.ok(caption.length<=1024);
 assert.throws(()=>payListRecord({...usedRow,status:'sent'}),/not sanctioned/);
});
function PAY_LIST_KINDS_OTP(){return Object.entries(PAY_LISTS).map(([kind,list])=>[kind,list.otp,list.otpName]);}

test('the PDF: one page heading with the sanction, then every person; 400 people stay small enough for Telegram',async()=>{
 const record=payListRecord(usedRow,{added:['1023','39'],removed:[{number:'7',name:'Left Person'}]});
 const pdf=await buildPayListPdf(record);
 assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
 const [page]=await pdfText(pdf);
 for(const text of ['Mess exemption list','Majri OC','Sanctioned by','Mohit Chadda','HR One','CMPL1023','Ram Dayal','Added','Already on the list','Removed from the list','CMPL7','Left Person','no mess is deducted'])assert.ok(page.includes(text),text);
 const many=Array.from({length:403},(_,i)=>({number:String(1000+i),name:'PERSON NUMBER '+(1000+i)+' KUMAR SINGH'}));
 const big=await buildPayListPdf(payListRecord({...usedRow,people:many},{added:many.map(p=>p.number),removed:[]}));
 const pages=await pdfText(big);
 assert.ok(big.length<400*1024,`403 people make ${big.length} bytes`);
 assert.ok(pages.length>=8&&pages.length<=14,`${pages.length} pages`);
 assert.ok(pages.at(-1).includes('CMPL1402'),'the last person is on the last page');
 assert.ok(pages.every((text,i)=>text.includes(`Page ${i+1} of ${pages.length}`)),'page numbers');
});

// Masters › Attendance Approval (Trip Cards): hr.one is the Site HR of Majri OC and asks; office.hr its Office HR; rhr.wcl
// the RHR of the region; site.sasti the Site HR of another site; all.hr an "All sites" Level 1 line; a Director at Level 4.
const APPROVERS=[{level:1,scope:'Majri OC',login:'hr.one'},{level:2,scope:'Majri OC',login:'office.hr'},{level:3,scope:'WCL',login:'rhr.wcl'},
 {level:1,scope:'Sasti OC',login:'site.sasti'},{level:1,scope:'*',login:'all.hr'},{level:4,scope:'*',login:'rahulchadda'}];
const RESULT_TO=['mohitchadda','manishchadda','rohitkarade','office.hr','rhr.wcl'];

const fixture=async({sendPdf}={})=>{
 const db=new PGlite();
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const clock={now:Date.parse('2026-12-04T19:20:00Z')},otps=[],pdfs=[];
 const person=(number,name)=>[number,[{number,name,designation:'Helper',master:'Employee master',listed:true,siteKeys:['majri ob']}]];
 const lists=createPayLists({pool,now:()=>clock.now,
  readIndex:async()=>({byNumber:new Map([person('101','Ram Kumar'),person('102','Sita Devi'),person('103','Anil Yadav')])}),
  approvers:async()=>APPROVERS,
  deliverOtp:async request=>{otps.push(request);return {sentTo:request.logins,channels:['telegram'],failures:[]};},
  sendPdf:sendPdf||(async request=>{pdfs.push(request);return request.logins;})});
 return {db,lists,clock,otps,pdfs,hr:{login:'hr.one',name:'HR One'}};
};

test('every OTP that passes sends the result PDF to the OTP people, Rohit Karade and the site HR heads; the screen lists the sanctioned changes',async t=>{
 const {db,lists,clock,otps,pdfs,hr}=await fixture();
 t.after(()=>db.close());
 const first=(await lists.request({kind:'mess-exempt',site:'Majri OC',people:[{number:'101'},{number:'102'}],...hr})).waiting;
 assert.deepEqual([otps[0].logins,first.sentTo],[['mohitchadda','manishchadda'],['mohitchadda','manishchadda']],'the OTP: Mohit and Manish Chadda only');
 assert.equal(pdfs.length,0,'asking sends no PDF');
 const done=await lists.verify({id:first.id,otp:otps[0].otp,login:'manishchadda',name:'Manish Chadda'});
 assert.deepEqual([done.pdfSentTo,pdfs.length],[RESULT_TO,1],'not the asker, not another site, not an All sites line, not Level 4');
 assert.deepEqual([pdfs[0].logins,pdfs[0].eventKey,pdfs[0].filename],[RESULT_TO,'pay-list-result:'+first.id,'Mess-exemption-list-Majri-OC-2026-12-05-0050.pdf']);
 assert.equal(pdfs[0].buffer.subarray(0,5).toString(),'%PDF-');
 assert.match(pdfs[0].caption,/Mess exemption list · Majri OC\nSanctioned by the OTP of Mohit Chadda \/ Manish Chadda[\s\S]*2 people on the list · 2 added, 0 removed[\s\S]*For information: the work is done\.$/);
 // The No-PH list: the same OTP people and the same result people.
 clock.now+=61_000;
 const second=(await lists.request({kind:'no-ph',site:'Majri OC',people:[{number:'103'}],...hr})).waiting;
 assert.deepEqual(otps[1].logins,['mohitchadda','manishchadda'],'the RHR no longer gets the No-PH OTP');
 await lists.verify({id:second.id,otp:otps[1].otp,login:'mohitchadda',name:'Mohit Chadda'});
 assert.deepEqual([pdfs[1].logins,(await pdfText(pdfs[1].buffer))[0].includes('Mohit Chadda / Manish Chadda')],[RESULT_TO,true]);
 // The next Mess file removes 101 and adds 103: the PDF names who left.
 clock.now+=61_000;
 const third=(await lists.request({kind:'mess-exempt',site:'Majri OC',people:[{number:'102'},{number:'103'}],...hr})).waiting;
 await lists.verify({id:third.id,otp:otps[2].otp,...hr});
 const page=(await pdfText(pdfs[2].buffer))[0];
 assert.ok(page.includes('Removed from the list')&&page.includes('CMPL101')&&page.includes('CMPL103'),'removed and added are both in the PDF');
 const state=await lists.read({site:'Majri OC',login:'hr.one'});
 const both='Mohit Chadda / Manish Chadda';
 assert.deepEqual(state.done.map(d=>[d.id,d.kind,d.total,d.added,d.removed,d.sanctionedBy,Boolean(d.resultSentAt)]),[[third.id,'mess-exempt',2,1,1,both,true],[second.id,'no-ph',1,1,0,both,true],[first.id,'mess-exempt',2,2,0,both,true]]);
 assert.equal(state.canSendResult,false,'the Site HR sees no Send result button');
 assert.equal((await lists.read({site:'Majri OC',login:'ManishChadda'})).canSendResult,true);
 const again=await lists.pdf({id:first.id});
 assert.deepEqual([again.site,again.filename,again.buffer.subarray(0,5).toString()],['Majri OC','Mess-exemption-list-Majri-OC-2026-12-05-0050.pdf','%PDF-']);
 assert.ok((await pdfText(again.buffer))[0].includes('CMPL101'),'the first PDF still shows the list as it was sanctioned then');
 await assert.rejects(lists.pdf({id:'not-an-id'}),error=>error.status===400);
 await assert.rejects(lists.pdf({id:'0b3f6a52-6f1c-4d3e-9a51-1c2d3e4f5a6b'}),error=>error.status===404);
});

test('Send result: only Mohit or Manish Chadda, once a minute, to the people of the result as Masters holds them now',async t=>{
 const {db,lists,clock,otps,pdfs,hr}=await fixture();
 t.after(()=>db.close());
 const asked=(await lists.request({kind:'mess-exempt',site:'Majri OC',people:[{number:'101'}],...hr})).waiting;
 await lists.verify({id:asked.id,otp:otps[0].otp,...hr});
 assert.equal(pdfs.length,1);
 await assert.rejects(lists.sendResult({id:asked.id,login:'hr.one'}),error=>error.status===403&&/Only Mohit Chadda \/ Manish Chadda/.test(error.message));
 await assert.rejects(lists.sendResult({id:asked.id,login:'rohitkarade'}),error=>error.status===403,'Rohit Karade gets the result but does not resend it');
 await assert.rejects(lists.sendResult({id:asked.id,login:'mohitchadda'}),error=>error.status===429,'the PDF went less than a minute ago');
 clock.now+=61_000;
 const sent=await lists.sendResult({id:asked.id,login:'MohitChadda'});
 assert.deepEqual([sent.id,sent.label,sent.site,sent.sentTo],[asked.id,'Mess exemption list','Majri OC',RESULT_TO]);
 assert.equal(pdfs.length,2);
 assert.match(pdfs[1].eventKey,new RegExp('^pay-list-result:'+asked.id+':\\d+$'),'a new event key, so the outbox sends it once more');
 assert.equal(pdfs[1].filename,pdfs[0].filename,'the same PDF');
 await assert.rejects(lists.sendResult({id:asked.id,login:'manishchadda'}),error=>error.status===429);
 await assert.rejects(lists.sendResult({id:'0b3f6a52-6f1c-4d3e-9a51-1c2d3e4f5a6b',login:'mohitchadda'}),error=>error.status===404);
 // A list still waiting for its OTP has no result to send.
 clock.now+=61_000;
 const waiting=(await lists.request({kind:'no-ph',site:'Majri OC',people:[{number:'102'}],...hr})).waiting;
 await assert.rejects(lists.sendResult({id:waiting.id,login:'mohitchadda'}),error=>error.status>=400&&error.status<500);
});

test('a PDF that cannot be sent never undoes the sanction; Send result then says it was not sent',async t=>{
 const {db,lists,clock,otps,hr}=await fixture({sendPdf:async()=>{throw new Error('Telegram is down');}});
 t.after(()=>db.close());
 const asked=(await lists.request({kind:'mess-exempt',site:'Majri OC',people:[{number:'101'}],...hr})).waiting;
 const done=await lists.verify({id:asked.id,otp:otps[0].otp,...hr});
 assert.deepEqual([done.total,done.pdfSentTo],[1,[]]);
 assert.deepEqual([...(await lists.forSite('Majri OC')).messExempt],['101']);
 clock.now+=61_000;
 await assert.rejects(lists.sendResult({id:asked.id,login:'mohitchadda'}),error=>error.status===409);
 assert.deepEqual([...(await lists.forSite('Majri OC')).messExempt],['101'],'still sanctioned');
});

// The MIS bot sends the queued PDF as a Telegram document with the caption; a refused document is tried again later.
test('the MIS Telegram outbox sends a PDF as a document',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 const pool={query:(...args)=>args[0].includes('CREATE TABLE')?db.exec(args[0]):db.query(...args)};
 const calls=[];let refuse=false;
 const service=registerMisTelegram(express(),{pool,store:{read:async()=>({enabled:true,webhookReady:true,botToken:'1:x'})},requireSession:(q,r,n)=>n(),
  fetchImpl:async(url,options)=>{const method=url.split('/').at(-1);
   let body=options.body;
   if(Buffer.isBuffer(body)){const form=await new Response(body,{headers:{'Content-Type':options.headers['Content-Type']}}).formData();body=Object.fromEntries([...form.entries()].map(([k,v])=>[k,typeof v==='string'?v.replace(/\r\n/g,'\n'):{type:v.type,name:v.name,size:v.size}]));}
   else body=JSON.parse(body);
   calls.push({method,body});const ok=!(method==='sendDocument'&&refuse);return {ok,status:ok?200:400,json:async()=>({ok,result:true})};}});
 await service.initialize();t.after(()=>service.stop());
 await db.query("INSERT INTO mis_telegram_links(login_name,chat_id) VALUES('mohitchadda','42')");
 const sender=telegramOutboxSender(pool),pdf=Buffer.from('%PDF-1.3 made up');
 assert.equal(await sender.send('mohitchadda','Pulse-II Mess exemption list · Majri OC','pay-list-result:1:mohitchadda',{document:{buffer:pdf,filename:'List.pdf'}}),true);
 await service.drain();
 assert.deepEqual(calls,[{method:'sendDocument',body:{chat_id:'42',caption:'Pulse-II Mess exemption list · Majri OC',document:{type:'application/pdf',name:'List.pdf',size:pdf.length}}}]);
 refuse=true;calls.length=0;
 await sender.send('mohitchadda','Second','pay-list-result:2:mohitchadda',{document:{buffer:pdf,filename:'Second.pdf'}});
 await service.drain();
 assert.deepEqual(calls.map(c=>c.method),['sendDocument'],'no text in place of the PDF');
 assert.deepEqual((await db.query("SELECT status FROM mis_telegram_outbox WHERE event_key='pay-list-result:2:mohitchadda'")).rows,[{status:'pending'}],'tried again later');
});

test('the PDF can be downloaded by the same people as the lists; Send result is a POST of the same people; the panel has both',()=>{
 const user=access=>({permissions:{separateMisCredentials:true,misDesktopAccess:[access],misAccess:[access],misMobileAccess:[]}});
 assert.equal(misRequestAllowed(user('Employee master'),{path:'/api/final-roster/pay-lists/pdf',method:'GET'}),true);
 assert.equal(misRequestAllowed(user('Employee master'),{path:'/api/final-roster/pay-lists/pdf',method:'POST'}),false);
 assert.equal(misRequestAllowed(user('Reports'),{path:'/api/final-roster/pay-lists/pdf',method:'GET'}),false);
 assert.equal(misRequestAllowed(user('Employee master'),{path:'/api/final-roster/pay-lists/result',method:'POST'}),true);
 assert.equal(misRequestAllowed(user('Employee master'),{path:'/api/final-roster/pay-lists/result',method:'GET'}),false);
 assert.equal(misRequestAllowed(user('Reports'),{path:'/api/final-roster/pay-lists/result',method:'POST'}),false);
 const panel=readFileSync(new URL('../src/pay-lists.jsx',import.meta.url),'utf8'),page=readFileSync(new URL('../src/final-roster.jsx',import.meta.url),'utf8');
 assert.match(panel,/Sanctioned changes/);assert.match(panel,/\/api\/final-roster\/pay-lists\/pdf\?id=/);assert.match(panel,/downloadBlob\(/);
 assert.match(panel,/\/api\/final-roster\/pay-lists\/result/);assert.match(panel,/data\.canSendResult&&/);assert.match(panel,/'Send result'/);
 assert.match(page,/<PayLists ask=\{ask\} askFile=\{askFile\}/);
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.equal((server.match(/sendPdf:sendSanctionResultPdf/g)||[]).length,5,'pay lists, the roster (holidays and Absent to Present), HR Pulse changes, Send a PDF on Telegram and the salary re-run (5 Dec 2026)');
});

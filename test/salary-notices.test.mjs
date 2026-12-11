// Payroll change 2 (owner, 30 Nov 2026), from the gap check of his 13-step deck:
//   - "Telegram notice at each approval stage": one summary per person and site, to the person whose turn it is
//     (saved → RHR, passed → Directors, approved → Finance, sent back → that person, released → Finance, reopened →
//     Directors), never copied above, never to the one who did it; after a 10-minute quiet wait (30 at most);
//   - "Search box on the review sheet and the ledger" (deck: "Search employee ID or name");
//   - Maharashtra Professional Tax for women: up to ₹25,000 a month nil; above it ₹200, ₹300 in February, ₹2,500 a year.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {NOTICE_KINDS,noticeRecipients,noticeMessage,returnKind} from '../shared/salary-notices.mjs';
import {professionalTax,isWoman,salaryLine,PT_WOMEN_EXEMPT_UPTO} from '../shared/salary-calc.mjs';
import {personMatches} from '../src/person-search.mjs';
import {createSalaryNotices} from '../server/routes/salary-notices.mjs';
import {createSalary} from '../server/routes/salary.mjs';
import {createSalaryApproval} from '../server/routes/salary-approval.mjs';
import {createSalaryBank} from '../server/routes/salary-bank.mjs';
import {AUTOMATIONS} from '../server/rules/automation-catalogue.mjs';
import {automationForEventKey} from '../server/services/automation-switches.mjs';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const APPROVERS=[{level:2,scope:'Majri OC',login:'office.hr'},{level:3,scope:'WCL',login:'rhr.wcl'},{level:3,scope:'NCL',login:'rhr.ncl'},{level:4,scope:'*',login:'director.one'},{level:4,scope:'*',login:'director.two'}];
const FINANCE=[{scope:'WCL',login:'finance.wcl'},{scope:'Jayant OC',login:'finance.jayant'}];

test('who is told at each stage: the person whose turn it is, nobody above, never the one who did it',()=>{
 const to=(kind,actor='')=>noticeRecipients(kind,{approvers:APPROVERS,finance:FINANCE,site:'Majri OC',actor});
 assert.deepEqual(to('saved','office.hr'),['rhr.wcl'],'RHR of the region; not the Directors');
 assert.deepEqual(to('passed','rhr.wcl'),['director.one','director.two']);
 assert.deepEqual(to('approved','director.one'),['finance.wcl'],'Finance of the site, not of Jayant');
 assert.deepEqual(to(returnKind('returned'),'director.one'),['office.hr']);
 assert.deepEqual(to(returnKind('saved'),'director.one'),['rhr.wcl'],'sent back to RHR');
 assert.deepEqual(to('released','rhr.wcl'),['finance.wcl']);
 assert.deepEqual(to('reopened','director.one'),['director.two'],'the Director who entered the OTP is not told');
 assert.deepEqual(to('nothing'),[]);
 assert.deepEqual(Object.keys(NOTICE_KINDS),['saved','passed','approved','returned-office','returned-rhr','released','reopened']);
});

test('the summary: the site on top, one line per sheet, and the tab to open',()=>{
 const text=noticeMessage({site:'Majri OC',items:[
  {kind:'saved',month:'2026-11',calcNo:'SC-0003',details:{by:'Office <HR>',employees:112,toPay:3842610}},
  {kind:'returned-rhr',month:'2026-11',calcNo:'SC-0003',details:{by:'Director One',role:'Director',remark:'Two advances entered twice'}}]});
 assert.match(text,/^<blockquote>💰 <b>PULSE-II · SALARY<\/b>\nWaiting for you<\/blockquote>\n📍 <b>MAJRI OC<\/b>\n/);
 assert.match(text,/• <b>SC-0003 · November 2026<\/b>: saved by Office &lt;HR&gt; · 112 employees · to pay ₹38,42,610\. Waiting for your review/);
 assert.match(text,/sent back to you by Director One \(Director\): “Two advances entered twice”\. Review it again\./);
 assert.match(text,/Open: Masters › Salary Processing › Review and approval$/);
});

test('a sheet saved again by a re-run says so, with the reason',()=>{
 const text=noticeMessage({site:'Majri OC',items:[{kind:'saved',month:'2026-11',calcNo:'SC-0004',details:{by:'Office HR',rerun:true,reason:'OT hard rule',employees:112,toPay:3842610}}]});
 assert.match(text,/saved again by the re-run of the month \(OT hard rule\) · 112 employees · to pay ₹38,42,610\. Waiting for your review/);
});

const PEOPLE=[{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator',gender:'Male'},{number:'2602',name:'Anita Wankhede',designation:'Store keeper',gender:'Female'},
 {number:'3301',name:'Prakash Rao',designation:'Supervisor',gender:'M'},{number:'4410',name:'Sunita Meshram',designation:'Clerk',gender:''}];
const MASTER=[{employeeId:'CMPL8812',scheme:'FIX',skill:'C',fixedSalary:42270,ptState:'Maharashtra',bankName:'SBI',accountNo:'38200114567',ifsc:'SBIN0010455'},
 {employeeId:'CMPL2602',scheme:'FIX',skill:'B',fixedSalary:24000,ptState:'Maharashtra',bankName:'Axis Bank',accountNo:'921010045518812',ifsc:'UTIB0001720'},
 {employeeId:'CMPL3301',scheme:'FIX',skill:'D',fixedSalary:60000,ptState:'Maharashtra',bankName:'ICICI Bank',accountNo:'012301508877',ifsc:'ICIC0000123'},
 {employeeId:'CMPL4410',scheme:'FIX',skill:'A',fixedSalary:24000,ptState:'Maharashtra',bankName:'Bank of India',accountNo:'960110110004455',ifsc:'BKID0009601'}];
const fixture=async({live=true}={})=>{
 const db=new PGlite();
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const clock={now:Date.parse('2026-12-02T06:00:00Z')},otps=[],sent=[];
 const people=PEOPLE.map(p=>({employeeId:'CMPL'+p.number,number:p.number,name:p.name,designation:p.designation,category:'staff',payableDays:30,otDays:0,phWorkedDays:0}));
 const roster={monthLocked:async()=>'locked',siteRoster:async({site,month})=>({site,month,locked:true,lockedAt:'2026-12-01T10:00:00.000Z',salary:people})};
 const approvers=async()=>APPROVERS;
 let bank=null;
 const notices=createSalaryNotices({pool,approvers,finance:()=>bank.financeList(),now:()=>clock.now,live,log:()=>{},send:async(login,text,eventKey)=>{sent.push({login,text,eventKey});return true;}});
 const salary=createSalary({pool,roster,approvers,finance:()=>bank.financeList(),notices,now:()=>clock.now,
  readIndex:async()=>({byNumber:new Map(PEOPLE.map(p=>[p.number,[{...p,master:'Employee master',listed:true,siteKeys:['majri ob']}]]))})});
 bank=createSalaryBank({pool,salary,approvers,now:()=>clock.now,loginNames:async()=>new Map([['finance.wcl','Finance West']])});
 const approval=createSalaryApproval({pool,salary,roster,approvers,bank,notices,now:()=>clock.now,deliverOtp:async({logins,message,otp})=>{otps.push({logins,message,otp});return {sentTo:logins,channels:['telegram'],failures:[]};}});
 const user=(login,name,administrator=false)=>({login,name,administrator});
 const who={office:user('office.hr','Office HR'),rhr:user('rhr.wcl','RHR West'),d1:user('director.one','Director One'),admin:user('mis.admin','Admin',true)};
 const at={site:'Majri OC',month:'2026-11',scheme:'FIX'};
 await salary.masterSave({site:'Majri OC',lines:MASTER,user:who.office});
 await bank.financeSave({list:[{scope:'WCL',login:'finance.wcl'}],user:who.admin});
 const tick=minutes=>{clock.now+=minutes*60000;};
 const flush=async()=>{const before=sent.length;await notices.sendDue();return sent.slice(before);};
 return {db,salary,approval,bank,notices,clock,otps,sent,who,at,tick,flush};
};

test('each stage tells the next person once, as one summary after a 10-minute quiet wait',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 const {calcNo}=await f.salary.save({...f.at,payDate:'2026-12-02',user:f.who.office});
 assert.deepEqual(await f.flush(),[],'nothing before 10 quiet minutes');
 f.tick(9);assert.deepEqual(await f.flush(),[]);
 f.tick(2);
 const [toRhr,...more]=await f.flush();
 assert.equal(more.length,0);
 assert.equal(toRhr.login,'rhr.wcl');assert.match(toRhr.eventKey,/^salary-stage:rhr\.wcl:\d+$/);
 assert.match(toRhr.text,new RegExp(`${calcNo} · Non-HPC \\(Fixed\\) · November 2026</b>: saved by Office HR · 4 employees`));
 assert.deepEqual(await f.flush(),[],'sent once');
 // RHR holds Anita and passes: both Directors, RHR not again.
 await f.approval.hold({...f.at,calcNo,number:'2602',remark:'Attendance query',user:f.who.rhr});
 await f.approval.pass({...f.at,calcNo,user:f.who.rhr});
 f.tick(11);
 const passed=await f.flush();
 assert.deepEqual(passed.map(m=>m.login).sort(),['director.one','director.two']);
 assert.match(passed[0].text,/passed by RHR RHR West · 3 to pay ₹[\d,]+ · 1 on hold ₹[\d,]+\. Waiting for your approval\./);
 // The Director approves: Finance only (the other Director is not told).
 await f.approval.approve({...f.at,calcNo,user:f.who.d1});
 f.tick(11);
 const approved=await f.flush();
 assert.deepEqual(approved.map(m=>m.login),['finance.wcl']);
 assert.match(approved[0].text,/approved by Director One\. Bank file ready: 3 salaries · ₹[\d,]+\. Export it on the Bank file tab\.[\s\S]*Open: Masters › Salary Processing › Bank file/);
 // A held salary released from the ledger with a Director's OTP: Finance again.
 const request=await f.approval.requestOtp({...f.at,calcNo,purpose:'ledger',number:'2602',user:f.who.rhr});
 await f.approval.verifyOtp({id:request.id,otp:f.otps.at(-1).otp,user:f.who.d1});
 f.tick(11);
 const released=await f.flush();
 assert.deepEqual(released.map(m=>m.login),['finance.wcl']);
 assert.match(released[0].text,/held salary of Anita Wankhede released with a Director's OTP · ₹[\d,]+\. It waits for the release file\.[\s\S]*Released hold salaries/);
 const rows=(await f.db.query('SELECT kind,login,outcome FROM mis_salary_notices ORDER BY id')).rows;
 assert.deepEqual(rows.map(r=>[r.kind,r.login,r.outcome]),[['saved','rhr.wcl','sent'],['passed','director.one','sent'],['passed','director.two','sent'],['approved','finance.wcl','sent'],['released','finance.wcl','sent']]);
});

test('sent back: Office HR is told, then RHR when it is saved again; close stages share one message',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 const first=(await f.salary.save({...f.at,payDate:'2026-12-02',user:f.who.office})).calcNo;
 await f.approval.sendBack({...f.at,calcNo:first,to:'office',remark:'Two advances entered twice',user:f.who.rhr});
 f.tick(11);
 const [toOffice,...rest]=await f.flush();
 // RHR's "saved" waited 11 minutes too, so it goes now: one message to RHR, one to Office HR.
 assert.deepEqual([toOffice.login,...rest.map(m=>m.login)].sort(),['office.hr','rhr.wcl']);
 const office=[toOffice,...rest].find(m=>m.login==='office.hr');
 assert.match(office.text,/sent back to you by RHR West \(RHR\): “Two advances entered twice”\. Correct it and save the calculation again\.[\s\S]*Salary sheet/);
 // Saved again: RHR is told; two stages for one person close together come in one message.
 const second=(await f.salary.save({...f.at,payDate:'2026-12-02',user:f.who.office})).calcNo;
 f.tick(3);
 await f.notices.queue(f.db,{site:'Majri OC',siteKey:'majri ob',month:'2026-11',calcNo:second,kind:'returned-rhr',details:{by:'Director One',role:'Director',remark:'Check OT of Ramesh'}});
 f.tick(9);assert.deepEqual(await f.flush(),[],'the second line restarted the quiet wait');
 f.tick(2);
 const merged=await f.flush();
 assert.deepEqual(merged.map(m=>m.login),['rhr.wcl']);
 assert.equal(merged[0].text.split('\n• ').length,3,'both lines in one message');
});

test('the wait is 30 minutes at most, and only the live server sends',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 for(let i=0;i<7;i++){await f.notices.queue(f.db,{site:'Majri OC',siteKey:'majri ob',month:'2026-11',calcNo:'SC-000'+i,kind:'saved',details:{by:'Office HR',employees:1,toPay:100}});f.tick(5);}
 const sent=await f.flush();
 assert.equal(sent.length,1,'the first line has waited 30 minutes although new ones keep coming');
 assert.equal(sent[0].text.split('\n• ').length,8);
 const test=await fixture({live:false});t.after(()=>test.db.close());
 await test.salary.save({...test.at,payDate:'2026-12-02',user:test.who.office});
 test.tick(40);
 assert.deepEqual(await test.notices.sendDue(),{sent:0});
 assert.equal(test.sent.length,0,'the test slot tells nobody');
});

test('Automation Centre line A30 switches it, and it is wired in the server',()=>{
 const line=AUTOMATIONS.find(item=>item.code==='A30');
 assert.equal(line.key,'salary-stage');assert.equal(line.channel,undefined,'never in a channel: salary figures are personal');
 assert.equal(automationForEventKey('salary-stage:rhr.wcl:12'),'salary-stage');
 assert.deepEqual(line.count,{outbox:['salary-stage']});
 const server=source('server.mjs');
 assert.match(server,/const salaryNotices=createSalaryNotices\(\{pool,approvers:\(\)=>attendanceApproval\.approvers\(\),finance:\(\)=>salaryBank\.financeList\(\),live:isLiveSlot\(\),/);
 assert.match(server,/send:\(login,message,eventKey\)=>salaryNoticeTelegram\.send\(login,message,eventKey,\{html:true\}\)/);
 assert.match(server,/salaryNotices:\{running:isLiveSlot\(\)\}/);
});

test('search on the review sheet and the ledger: by employee ID, number or name',()=>{
 const row={employeeId:'CMPL8812',number:'8812',name:'Ramesh Kumar Yadav'};
 for(const query of ['','cmpl88','8812','812','ramesh','KUMAR y','  yadav '])assert.equal(personMatches(row,query),true,query);
 for(const query of ['8813','suresh','CMPL9'])assert.equal(personMatches(row,query),false,query);
 for(const file of ['src/salary-approval.jsx','src/salary-bank.jsx']){
  const screen=source(file);
  assert.match(screen,/<PersonSearch query=\{query\} setQuery=\{setQuery\} shown=\{shown\.length\} total=\{rows\.length\}\/>/,file);
  assert.match(screen,/shown=rows\.filter\(row=>personMatches\(row,query\)\)/,file);
 }
 assert.match(source('src/salary-approval.jsx'),/Save and pass \$\{s\.passing\}/,'Save and pass still counts the whole sheet');
});

test('Maharashtra Professional Tax for women: nil up to ₹25,000, then ₹200 and ₹300 in February, ₹2,500 a year at most',()=>{
 assert.equal(PT_WOMEN_EXEMPT_UPTO,25000);
 for(const value of ['Female','female','F','f',' FEMALE'])assert.equal(isWoman(value),true,value);
 for(const value of ['Male','M','','Transgender',null])assert.equal(isWoman(value),false,String(value));
 assert.deepEqual([24000,25000,25001,40000].map(g=>professionalTax('Maharashtra',g,'2026-11','Female')),[0,0,200,200]);
 assert.equal(professionalTax('Maharashtra',30000,'2027-02','Female'),300);
 assert.deepEqual([7500,9000,24000,25000].map(g=>professionalTax('Maharashtra',g,'2026-11','Male')),[0,175,200,200],'men keep the general slab');
 assert.deepEqual([7500,24000].map(g=>professionalTax('Maharashtra',g,'2026-11','')),[0,200],'a blank gender takes the general slab');
 assert.deepEqual([30000,40000].map(g=>professionalTax('Madhya Pradesh',g,'2026-11','Female')),[167,208],'Madhya Pradesh has no slab of its own for women');
 const year=['2026-04','2026-05','2026-06','2026-07','2026-08','2026-09','2026-10','2026-11','2026-12','2027-01','2027-02','2027-03'];
 assert.equal(year.reduce((sum,month)=>sum+professionalTax('Maharashtra',30000,month,'Female'),0),2500);
 const master={scheme:'FIX',skill:'A',fixedSalary:24000,ptState:'Maharashtra',pfApplicable:true};
 const woman=salaryLine({master,roster:{payableDays:30},month:'2026-11',gender:'Female'}),man=salaryLine({master,roster:{payableDays:30},month:'2026-11',gender:'Male'});
 assert.deepEqual([woman.pt,woman.ptWomen,man.pt,man.ptWomen,woman.net-man.net],[0,true,200,false,200]);
});

test('the salary sheet reads the gender from Employee Master and lists Maharashtra PT people with none',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 const sheet=await f.salary.calculate({...f.at,user:f.who.office});
 const line=number=>sheet.lines.find(l=>l.number===number);
 assert.deepEqual([line('2602').gender,line('2602').pt,line('2602').ptWomen],['Female',0,true],'Anita: ₹24,000, a woman: no PT');
 assert.deepEqual([line('4410').gender,line('4410').pt,line('4410').ptWomen],['',200,false],'Sunita: no gender in Employee Master, general slab');
 assert.deepEqual([line('3301').pt,line('8812').pt],[200,200]);
 assert.deepEqual(sheet.noGender,[{employeeId:'CMPL4410',name:'Sunita Meshram'}]);
 assert.match(source('src/salary-processing.jsx'),/sheet\.noGender\?\.length>0&&/);
});

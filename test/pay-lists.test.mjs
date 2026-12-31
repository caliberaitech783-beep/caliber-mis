// The No-PH list and the Mess exemption list, site-wise (owner, 4 Dec 2026, points 2 and 3 of "PH MASTER MODULE"); from
// 5 Dec 2026 both are sanctioned by the OTP of Mohit Chadda / Manish Chadda ("OTP to Mohit and Manish only"). Made-up people.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {createPayLists} from '../server/routes/pay-lists.mjs';
import {salaryLine} from '../shared/salary-calc.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {PAY_LISTS,PAY_LIST_KINDS,PAY_LIST_OTP_MINUTES,PAY_LIST_HEADINGS,payListExpiresAt,readPayListSheet,payListChange,payListOtpText} from '../shared/pay-lists.mjs';

test('the rule: two lists, both sanctioned by the OTP of Mohit or Manish Chadda, 60 minutes; the sheet and the change',()=>{
 assert.deepEqual([[...PAY_LIST_KINDS],PAY_LISTS['no-ph'].otp,PAY_LISTS['mess-exempt'].otp,PAY_LISTS['no-ph'].otpName,PAY_LISTS['mess-exempt'].otpName,PAY_LIST_OTP_MINUTES],[['no-ph','mess-exempt'],'owner','owner','Mohit Chadda / Manish Chadda','Mohit Chadda / Manish Chadda',60]);
 assert.equal(payListExpiresAt(Date.parse('2026-12-04T10:00:00Z')),'2026-12-04T11:00:00.000Z');
 const sheet=readPayListSheet([['No-PH list, Majri OC'],[...PAY_LIST_HEADINGS],['CMPL101','Ram Kumar'],['cmll-0102','Sita Devi'],[103,''],['',''],['ABC','Nobody'],['CMPL101','Ram again']]);
 assert.equal(sheet.found,true);
 assert.deepEqual(sheet.people.map(p=>[p.row,p.number,p.employeeId,p.name]),[[3,'101','CMPL101','Ram Kumar'],[4,'102','CMPL102','Sita Devi'],[5,'103','CMPL103','']]);
 assert.deepEqual(sheet.problems.map(p=>[p.row,p.why]),[[7,'Employee ID not understood.'],[8,'This Employee ID is twice in the file.']]);
 assert.deepEqual(readPayListSheet([['Name','Place'],['Ram','Majri']]),{people:[],problems:[],found:false});
 assert.deepEqual(readPayListSheet([['Emp Code']]).people,[],'headings and no people: an empty list');
 const change=payListChange([{number:'101',name:'Ram'},{number:'102',name:'Sita'}],[{number:'102',name:'Sita'},{number:'103',name:'Anil'}]);
 assert.deepEqual([change.added.map(p=>p.number),change.removed.map(p=>p.number),change.kept.map(p=>p.number)],[['103'],['101'],['102']]);
 const message=payListOtpText({kind:'no-ph',site:'Majri OC',requestedBy:'HR One',added:change.added,removed:change.removed,total:2,otp:'123456'});
 assert.match(message,/Pulse-II No-PH list\nMajri OC · 2 people after this change\nFor these people no public holiday is paid\.[\s\S]*Added: 1\n\+ CMPL103 Anil\nRemoved: 1\n− CMPL101 Ram[\s\S]*OTP: 123456\nValid 60 minutes/);
 for(const [method,path] of [['GET','/api/final-roster/pay-lists'],['POST','/api/final-roster/pay-lists'],['POST','/api/final-roster/pay-lists/remove'],['POST','/api/final-roster/pay-lists/verify'],['POST','/api/final-roster/pay-lists/result']]){
  assert.equal(misRequestAllowed({permissions:{separateMisCredentials:true,misDesktopAccess:['Employee master'],misAccess:['Employee master'],misMobileAccess:[]}},{path,method}),true,path);
  assert.equal(misRequestAllowed({permissions:{separateMisCredentials:true,misDesktopAccess:['Reports'],misAccess:['Reports'],misMobileAccess:[]}},{path,method}),false,path);
 }
});

test('salary: on the No-PH list a PH-P is a normal salary day with no ex-gratia (8 Dec 2026); a person on the Mess exemption list pays no mess',()=>{
 const master={scheme:'FIX',skill:'',fixedSalary:30000,ptState:'None',messUnit:'day',messAmount:100,pfApplicable:false};
 // November: 22 days worked, the PH paid by the roster (PH-P): 23 payable days. Usually the PH-P is paid as ex-gratia,
 // not in the salary (owner, 7 Dec 2026); on the No-PH list it is one day of the salary and takes no mess.
 const roster={payableDays:23,phPaid:1,phWorkedDays:0},usual=salaryLine({master,roster,month:'2026-11'}),noPh=salaryLine({master,roster,month:'2026-11',noPh:true});
 assert.deepEqual([usual.payableDays,usual.phDays,usual.phPaidDays,usual.earning,usual.exGratia,usual.noPh],[22,1,1,22000,1000,undefined]);
 assert.deepEqual([noPh.payableDays,noPh.phDays,noPh.phNotPaid,noPh.earning,noPh.exGratia,noPh.mess,noPh.noPh],[23,0,0,23000,0,2200,true],'the PH-P is in the salary, no ex-gratia, no mess for it');
 // A holiday worked: one day for the work, and no ex-gratia for a person on the list.
 const worked={payableDays:23,phPaid:0,phWorkedDays:1},paid=salaryLine({master,roster:worked,month:'2026-11'}),listed=salaryLine({master,roster:worked,month:'2026-11',noPh:true});
 assert.deepEqual([paid.phWorkedDays,paid.exGratia>0,listed.phWorkedDays,listed.exGratia,listed.payableDays],[1,true,0,0,23]);
 const exempt=salaryLine({master,roster,month:'2026-11',messExempt:true});
 assert.deepEqual([usual.mess,exempt.mess,exempt.messExempt,usual.messExempt,exempt.net-usual.net],[2200,0,true,undefined,2200]);
 const wiring=readFileSync(new URL('../server/routes/salary.mjs',import.meta.url),'utf8');
 assert.match(wiring,/noPh:listed\.noPh\.has\(String\(person\.number\)\),messExempt:listed\.messExempt\.has\(String\(person\.number\)\)/);
 assert.match(readFileSync(new URL('../server.mjs',import.meta.url),'utf8'),/hrLoans:salaryHrLoans,hrIncrements:salaryHrIncrements,hrHeadcount:salaryHrHeadcount,payLists,hrBanks:/);
});

const fixture=async({deliver=true,rhr=true,left=new Set()}={})=>{
 const db=new PGlite();
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const clock={now:Date.parse('2026-12-04T06:00:00Z')},otps=[];
 const person=(number,name,siteKey,listed=true)=>[number,[{number,name,designation:'Helper',master:'Employee master',listed:listed&&!left.has(number),siteKeys:[siteKey]}]];
 const lists=createPayLists({pool,now:()=>clock.now,
  readIndex:async()=>({byNumber:new Map([person('101','Ram Kumar','majri ob'),person('102','Sita Devi','majri ob'),person('103','Anil Yadav','majri ob'),person('201','Other Site','sasti ob'),person('104','Left Person','majri ob',false)])}),
  approvers:async()=>rhr?[{level:3,scope:'WCL',login:'rhr.wcl'},{level:4,scope:'*',login:'director.one'},{level:3,scope:'NCL',login:'rhr.ncl'}]:[],
  deliverOtp:deliver?async request=>{otps.push(request);return {sentTo:request.logins,channels:['telegram'],failures:[]};}:async()=>({sentTo:[],failures:['Not connected.']})});
 return {db,lists,clock,otps,hr:{login:'hr.one',name:'HR One'}};
};
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(pattern)assert.match(error.message,pattern);return true;});
const numbers=list=>list.map(p=>p.number);

test('the No-PH list: checked against Employee Master, the OTP to Mohit and Manish Chadda, and the list changes only with the OTP',async t=>{
 const {db,lists,clock,otps,hr}=await fixture();
 t.after(()=>db.close());
 await refused(lists.request({kind:'other',site:'Majri OC',people:[{number:'101'}],...hr}),400,/No-PH list or the Mess exemption list/);
 await refused(lists.request({kind:'no-ph',site:'Nowhere',people:[{number:'101'}],...hr}),400,/Choose a site/);
 const bad=await lists.request({kind:'no-ph',site:'Majri OC',people:[{number:'101'},{number:'201'},{number:'999'},{number:'104'},{employeeId:'ABC'}],...hr}).catch(error=>error);
 assert.equal(bad.status,400);
 assert.match(bad.message,/4 lines are not on the Employee Master list of Majri OC: CMPL201 \(Not at Majri OC in Employee Master\.\), CMPL999 \(Not in Employee Master\.\)/);
 assert.deepEqual(bad.problems.map(p=>p.employeeId),['CMPL201','CMPL999','CMPL104','ABC']);
 assert.equal(otps.length,0,'a file with a wrong line sends nothing');
 const {waiting}=await lists.request({kind:'no-ph',site:'majri ob',people:[{number:'CMPL101'},{number:'102'},{number:'101'}],...hr});
 assert.deepEqual([waiting.kind,waiting.site,waiting.total,numbers(waiting.added),waiting.added[0].name,waiting.removed,waiting.sentTo,new Date(waiting.expiresAt).toISOString()],['no-ph','Majri OC',2,['101','102'],'Ram Kumar',[],['mohitchadda','manishchadda'],'2026-12-04T07:00:00.000Z']);
 // Owner, 5 Dec 2026: "OTP to Mohit and Manish only": one OTP, either may give it; not the RHR, not the Directors.
 assert.deepEqual([otps[0].logins,otps[0].eventKey],[['mohitchadda','manishchadda'],'pay-list-otp:'+waiting.id]);
 let state=await lists.read({site:'Majri OC'});
 assert.deepEqual([state.lists['no-ph'],state.waiting.map(w=>w.id)],[[],[waiting.id]],'asked is not sanctioned');
 assert.deepEqual([...(await lists.forSite('Majri OC')).noPh],[]);
 await refused(lists.verify({id:waiting.id,otp:otps[0].otp,login:'someone.else'}),403);
 await refused(lists.verify({id:waiting.id,otp:otps[0].otp,login:'rhr.wcl'}),403,/Only the person who asked/);
 const wrong=otps[0].otp==='000000'?'111111':'000000';
 await refused(lists.verify({id:waiting.id,otp:wrong,...hr}),400,/Wrong OTP\. 4 attempts left/);
 const done=await lists.verify({id:waiting.id,otp:otps[0].otp,login:'manishchadda',name:'Manish Chadda'});
 assert.deepEqual([done.label,done.site,done.total,done.added,done.removed,done.enteredBy],['No-PH list','Majri OC',2,2,0,'Manish Chadda']);
 state=await lists.read({site:'Majri OC'});
 assert.deepEqual([numbers(state.lists['no-ph']),state.lists['no-ph'][0].sanctionedBy,state.lists['no-ph'][0].by,state.lists['mess-exempt'],state.waiting],[['101','102'],'Mohit Chadda / Manish Chadda','HR One',[],[]]);
 assert.deepEqual([[...(await lists.forSite('Majri OC')).noPh],[...(await lists.forSite('Sasti OC')).noPh]],[['101','102'],[]]);
 // The next file is the whole list again: 101 is not in it and goes, 103 is new.
 clock.now+=61_000;
 await refused(lists.request({kind:'no-ph',site:'Majri OC',people:[{number:'102'},{number:'101'}],...hr}),409,/already the same as this file/);
 const next=(await lists.request({kind:'no-ph',site:'Majri OC',people:[{number:'102'},{number:'103'}],...hr})).waiting;
 assert.deepEqual([numbers(next.added),numbers(next.removed),next.total],[['103'],['101'],2]);
 assert.match(otps[1].message,/Added: 1\n\+ CMPL103 Anil Yadav\nRemoved: 1\n− CMPL101 Ram Kumar/);
 await lists.verify({id:next.id,otp:otps[1].otp,login:'mohitchadda',name:'Mohit Chadda'});
 assert.deepEqual([...(await lists.forSite('Majri OC')).noPh],['102','103'],'Mohit Chadda may give it as well as Manish Chadda');
 const kept=(await db.query("SELECT employee_number,removed_request FROM mis_pay_list_people WHERE removed_at IS NOT NULL")).rows;
 assert.deepEqual(kept.map(r=>[r.employee_number,r.removed_request]),[['101',next.id]],'who was removed, and by which request, is kept');
});

// One person off a list: the Delete button beside their row (owner's office, 7 Dec 2026). The same OTP and the same
// record as an Excel of the whole list without them; a person who has left the company can still be taken off.
test('Delete beside a row: one person off the list, with the same OTP',async t=>{
 const left=new Set(),{db,lists,clock,otps,hr}=await fixture({left});
 t.after(()=>db.close());
 const all=(await lists.request({kind:'no-ph',site:'Majri OC',people:[{number:'101'},{number:'102'},{number:'103'}],...hr})).waiting;
 await lists.verify({id:all.id,otp:otps[0].otp,login:'mohitchadda',name:'Mohit Chadda'});
 assert.deepEqual([...(await lists.forSite('Majri OC')).noPh],['101','102','103']);
 clock.now+=61_000;
 await refused(lists.removeOne({kind:'no-ph',site:'Majri OC',number:'ABC',...hr}),400,/Employee ID not understood/);
 await refused(lists.removeOne({kind:'no-ph',site:'Majri OC',number:'201',...hr}),404,/CMPL201 is not on the No-PH list of Majri OC/);
 await refused(lists.removeOne({kind:'no-ph',site:'Sasti OC',number:'101',...hr}),404,/not on the No-PH list of Sasti OC/);
 await refused(lists.removeOne({kind:'no-ph',site:'Nowhere',number:'101',...hr}),400,/Choose a site/);
 await refused(lists.removeOne({kind:'other',site:'Majri OC',number:'101',...hr}),400,/No-PH list or the Mess exemption list/);
 // CMPL103 has left the company, so an Excel of the whole list is refused for him; the Delete button still works.
 left.add('103');
 await refused(lists.request({kind:'no-ph',site:'Majri OC',people:[{number:'101'},{number:'102'},{number:'103'}],...hr}),400,/CMPL103 \(Not in Employee Master\.\)/);
 const one=await lists.removeOne({kind:'no-ph',site:'Majri OC',number:'CMPL103',...hr});
 assert.deepEqual([one.removing.employeeId,one.removing.name,one.waiting.label,one.waiting.total,numbers(one.waiting.added),numbers(one.waiting.removed),one.waiting.sentTo],
  ['CMPL103','Anil Yadav','No-PH list',2,[],['103'],['mohitchadda','manishchadda']]);
 assert.match(otps.at(-1).message,/Majri OC · 2 people after this change[\s\S]*Added: 0\nRemoved: 1\n− CMPL103 Anil Yadav/);
 assert.deepEqual([...(await lists.forSite('Majri OC')).noPh],['101','102','103'],'asked is not sanctioned: he is still on the list');
 const done=await lists.verify({id:one.waiting.id,otp:otps.at(-1).otp,login:'manishchadda',name:'Manish Chadda'});
 assert.deepEqual([done.label,done.site,done.total,done.added,done.removed],['No-PH list','Majri OC',2,0,1]);
 assert.deepEqual([...(await lists.forSite('Majri OC')).noPh],['101','102']);
 const state=await lists.read({site:'Majri OC'});
 assert.deepEqual([numbers(state.lists['no-ph']),state.waiting,state.done.map(d=>[d.removed,d.sanctionedBy])],[['101','102'],[],[[1,'Mohit Chadda / Manish Chadda'],[0,'Mohit Chadda / Manish Chadda']]]);
 const off=(await db.query('SELECT employee_number,removed_request FROM mis_pay_list_people WHERE removed_at IS NOT NULL')).rows;
 assert.deepEqual(off.map(r=>[r.employee_number,r.removed_request]),[['103',one.waiting.id]],'who was taken off, and by which request, is kept');
});

test('the Mess exemption list goes only to Mohit and Manish Chadda; a newer file replaces the one waiting; the OTP lasts 60 minutes',async t=>{
 const {db,lists,clock,otps,hr}=await fixture();
 t.after(()=>db.close());
 const first=(await lists.request({kind:'mess-exempt',site:'Majri OC',people:[{number:'101'}],...hr})).waiting;
 assert.deepEqual([otps[0].logins,first.sentTo],[['mohitchadda','manishchadda'],['mohitchadda','manishchadda']]);
 await refused(lists.request({kind:'mess-exempt',site:'Majri OC',people:[{number:'101'},{number:'102'}],...hr}),429,/less than a minute ago/);
 clock.now+=61_000;
 const second=(await lists.request({kind:'mess-exempt',site:'Majri OC',people:[{number:'101'},{number:'102'}],...hr})).waiting;
 await refused(lists.verify({id:first.id,otp:otps[0].otp,...hr}),400,/cancelled/);
 assert.deepEqual((await lists.read({site:'Majri OC'})).waiting.map(w=>w.id),[second.id]);
 clock.now+=61*60_000;
 await refused(lists.verify({id:second.id,otp:otps[1].otp,...hr}),400,/expired/);
 assert.equal((await lists.read({site:'Majri OC'})).waiting.length,0);
 const third=(await lists.request({kind:'mess-exempt',site:'Majri OC',people:[{number:'102'}],...hr})).waiting;
 await lists.verify({id:third.id,otp:otps[2].otp,login:'mohitchadda',name:'Mohit Chadda'});
 const flags=await lists.forSite('Majri OC');
 assert.deepEqual([[...flags.messExempt],[...flags.noPh],(await lists.read({site:'Majri OC'})).lists['mess-exempt'][0].sanctionedBy],[['102'],[],'Mohit Chadda / Manish Chadda']);
 // Everybody off the list: a file with the headings and no people, with the OTP again.
 clock.now+=61_000;
 const empty=(await lists.request({kind:'mess-exempt',site:'Majri OC',people:[],...hr})).waiting;
 assert.deepEqual([empty.total,numbers(empty.removed)],[0,['102']]);
 await lists.verify({id:empty.id,otp:otps[3].otp,...hr});
 assert.deepEqual([...(await lists.forSite('Majri OC')).messExempt],[]);
});

test('no RHR set for the site still asks (the OTP is not the RHR\'s); nobody reachable: nothing is asked',async t=>{
 const none=await fixture({rhr:false});
 t.after(()=>none.db.close());
 assert.deepEqual((await none.lists.request({kind:'no-ph',site:'Majri OC',people:[{number:'101'}],...none.hr})).waiting.sentTo,['mohitchadda','manishchadda']);
 const silent=await fixture({deliver:false});
 t.after(()=>silent.db.close());
 await refused(silent.lists.request({kind:'mess-exempt',site:'Majri OC',people:[{number:'101'}],...silent.hr}),409,/Mohit Chadda \/ Manish Chadda have no Telegram or mobile registered/);
 await refused(silent.lists.request({kind:'no-ph',site:'Majri OC',people:[{number:'101'}],...silent.hr}),409,/Mohit Chadda \/ Manish Chadda have no Telegram or mobile registered/);
 assert.equal((await silent.lists.read({site:'Majri OC'})).waiting.length,0);
});

test('the screens: the lists panel on the roster page, and the salary sheet says who is on a list',()=>{
 const page=readFileSync(new URL('../src/final-roster.jsx',import.meta.url),'utf8'),panel=readFileSync(new URL('../src/pay-lists.jsx',import.meta.url),'utf8'),sheet=readFileSync(new URL('../src/salary-processing.jsx',import.meta.url),'utf8');
 assert.match(page,/No-PH list · Mess exemption list/);assert.match(page,/<PayLists ask=\{ask\}/);
 assert.match(panel,/\/api\/final-roster\/pay-lists\/verify/);assert.match(panel,/Send OTP to \$\{list\.otpName\}/);
 assert.match(panel,/\/api\/final-roster\/pay-lists\/remove/);assert.match(panel,/fr-paylists-delete[\s\S]*'Sending…':'Delete'/,'a Delete button beside every row');
 assert.match(readFileSync(new URL('../server/routes/pay-lists.mjs',import.meta.url),'utf8'),/app\.post\('\/api\/final-roster\/pay-lists\/remove'/);
 assert.match(sheet,/Mess exemption list/);assert.match(sheet,/No-PH list/);
});

// Owner, 7 Dec 2026: every OTP box can send its OTP again, and says the tentative profit or loss of the decision.
test('a pay list request: the tentative amount from the salary master, and the OTP sent again',async t=>{
 const {db,lists,clock,otps,hr}=await fixture();
 t.after(()=>db.close());
 await db.exec(`CREATE TABLE mis_salary_master(employee_number TEXT PRIMARY KEY,scheme TEXT,skill TEXT,fixed_salary NUMERIC,mess_unit TEXT,mess_amount NUMERIC);
  INSERT INTO mis_salary_master VALUES('101','HPC','A',0,'month',2500),('102','FIX','',31000,'day',100);`);
 const {waiting}=await lists.request({kind:'no-ph',site:'Majri OC',people:[{number:'101'},{number:'102'},{number:'103'}],...hr});
 assert.deepEqual(waiting.money,{added:{people:2,amount:1341+1000,unknown:1},removed:{people:0,amount:0,unknown:0}});
 assert.match(otps[0].message,/For each public holiday: tentative profit ₹2,341 \(added: 2\) · 1 person with no salary line, not counted/);
 await refused(lists.resend({id:waiting.id,login:'hr.one'}),429);
 clock.now+=61_000;
 await refused(lists.resend({id:waiting.id,login:'someone.else'}),403);
 const again=await lists.resend({id:waiting.id,login:'hr.one'});
 assert.match(otps[1].message,/OTP SENT AGAIN/);assert.match(otps[1].message,/tentative profit ₹2,341/);
 assert.notEqual(otps[1].eventKey,otps[0].eventKey);
 assert.equal(again.waiting.id,waiting.id);
 if(otps[0].otp!==otps[1].otp)await refused(lists.verify({id:waiting.id,otp:otps[0].otp,...hr}),400,/Wrong OTP/);
 const done=await lists.verify({id:waiting.id,otp:otps[1].otp,...hr});
 assert.equal(done.total,3);
 // Mess exemption: the mess of a full month; added is a loss.
 clock.now+=61_000;
 const mess=await lists.request({kind:'mess-exempt',site:'Majri OC',people:[{number:'101'},{number:'102'}],...hr});
 assert.deepEqual(mess.waiting.money.added,{people:2,amount:2500+100*31,unknown:0});
 assert.match(otps[2].message,/For each month: tentative loss ₹5,600 \(added: 2\)/);
 assert.equal(misRequestAllowed({permissions:{separateMisCredentials:true,misDesktopAccess:['Employee master'],misAccess:['Employee master'],misMobileAccess:[]}},{path:'/api/final-roster/pay-lists/resend',method:'POST'}),true);
});

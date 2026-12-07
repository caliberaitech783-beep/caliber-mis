// The tentative profit or loss beside every decision that changes pay (owner, 7 Dec 2026), and the result written beside
// the OTP box on the remaining screens. Words: shared/decision-money.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {holidayMoneyWords,payListMoneyWords,dayMoneyWords,moneyRupees} from '../shared/decision-money.mjs';
import {holidayOtpText} from '../shared/ph-master.mjs';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');

test('the words: a holiday is an upper figure, a loss when added and a profit when removed',()=>{
 assert.equal(moneyRupees(249597),'₹2,49,597');
 assert.equal(holidayMoneyWords('add',null),'');
 assert.equal(holidayMoneyWords('add',{people:0,amount:0,unknown:0,siteStaff:0}),'','nobody read: no figure, never ₹0');
 assert.equal(holidayMoneyWords('add',{people:320,amount:412500,unknown:4,siteStaff:12}),"Tentative loss to the company, at most ₹4,12,500: one day's pay of 320 people at these sites · 12 Site Staff people get no public holiday, not counted · 4 people with no salary line, not counted");
 assert.match(holidayMoneyWords('remove',{people:1,amount:1341,unknown:0,siteStaff:0}),/^Tentative profit to the company, at most ₹1,341: one day's pay of 1 person at the site$/);
 const text=holidayOtpText({action:'add',name:'Diwali',items:[{scope:'Majri OC',date:'2026-12-08'}],requestedBy:'HR One',otp:'123456',money:holidayMoneyWords('add',{people:2,amount:2341,unknown:0,siteStaff:0})});
 assert.match(text,/Tentative loss to the company, at most ₹2,341/);
 assert.equal(text.includes('OTP SENT AGAIN'),false);
});

test('the words: the No-PH list is a profit when a person is added, the Mess exemption list a loss',()=>{
 const money={added:{people:2,amount:2341,unknown:1},removed:{people:1,amount:1000,unknown:0}};
 assert.equal(payListMoneyWords('no-ph',money),'For each public holiday: tentative profit ₹2,341 (added: 2) · tentative loss ₹1,000 (removed: 1) · 1 person with no salary line, not counted');
 assert.equal(payListMoneyWords('mess-exempt',money),'For each month: tentative loss ₹2,341 (added: 2) · tentative profit ₹1,000 (removed: 1) · 1 person with no mess amount on the salary master, not counted');
 assert.equal(payListMoneyWords('no-ph',null),'');
 assert.equal(dayMoneyWords(true,1341,2),'Tentative profit to the company: ₹2,682 for 2 days');
 assert.equal(dayMoneyWords(false,0),'');
});

test('the screens: the amount before the decision, send again, and the result where the OTP box was',()=>{
 const roster=read('src/final-roster.jsx'),lists=read('src/pay-lists.jsx');
 assert.equal(roster.split('<DecisionMoney ').length-1,4,'one person, many people by date, many people by Excel, single punch');
 assert.ok(roster.includes("Kept Absent: no cost to the company."));
 assert.ok(roster.includes("'/api/final-roster/holidays/resend'")&&roster.includes('holidayMoneyWords(w.action,w.money)'));
 assert.ok(lists.includes("'/api/final-roster/pay-lists/resend'")&&lists.includes('payListMoneyWords(w.kind,w.money)'));
 assert.ok(roster.includes('setOtp(\'\');setRequest(null);setUnlocked(text);onChanged(text);'),'roster unlock: the result stands where the box was');
 assert.ok(roster.includes('{!request&&!unlocked&&<>'));
 assert.ok(read('src/attendance-approval.jsx').includes('selectedFrozen.length===0&&reopened&&'),'several dates reopened: the result is written where the box was');
 const scan=read('src/bulk-card-scanning.jsx');
 assert.ok(scan.indexOf("setNotice(entryDeletion?'Scan entry deleted")<scan.indexOf('selectedRevision.current=null;\n   if(entryDeletion){')||scan.indexOf("setNotice(entryDeletion?'Scan entry deleted")<scan.indexOf('selectedRevision.current=null;\r\n   if(entryDeletion){'),'group deletion: said before the lists are read again');
 // The amounts are for every login of the site: no salary-view check on the two rate routes.
 assert.equal(/salaryRole/.test(read('server/routes/hr-attendance-change.mjs')),false);
 assert.equal(/salaryRole/.test(read('server/routes/final-roster.mjs')),false);
});

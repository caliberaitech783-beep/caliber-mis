// TDS fixed by the owner, deducted every month from November 2026 (6 Dec 2026: CMPL7855 ₹1,820; 7 Dec 2026: his sheet of
// five people, "hard coded to be deducted monthly"). Everyone else and the months before keep the year-to-date rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import {salaryLine,fixedTds,FIXED_TDS} from '../shared/salary-calc.mjs';

const master={scheme:'FIX',skill:'D',fixedSalary:160000,ptState:'',pfApplicable:true};
const line=(month,number)=>salaryLine({month,master,roster:{payableDays:30},number});
const SHEET={CMPL18114:3120,CMPL7855:1820,CMPL19310:3900,CMPL14119:23907,CMPL8445:39650,CMPL5028:3900};

test('the six people of the owner\'s sheet pay their fixed TDS every month from November 2026', () => {
 assert.equal(Object.keys(FIXED_TDS).length,7);
 for(const [code,amount] of Object.entries(SHEET)) for(const month of ['2026-11','2026-12','2027-01','2027-03','2027-04']){
  const l=line(month,code);
  assert.equal(l.tds,amount,`${code} ${month}`);
  assert.equal(l.tdsFixed,true);
  assert.equal(l.tax.deductedToDate,l.tax.deductedBefore+amount);
  assert.equal(l.net,Math.round((l.gross-l.deductions)*100)/100);
 }
});

test('CMPL = CMLL = leading zeros find the same person', () => {
 for(const number of ['CMPL7855','CMLL7855','7855','CMPL07855']) assert.equal(line('2026-11',number).tds,1820,number);
 for(const number of ['CMLL8445','08445']) assert.equal(fixedTds('2026-12',number),39650,number);
});

test('another person and the months before November 2026 keep the year-to-date rule', () => {
 const rule=line('2026-12','CMPL9999');
 assert.equal(rule.tdsFixed,undefined);
 assert.notEqual(line('2026-11','CMPL7856').tds,1820);
 assert.equal(fixedTds('2026-10','CMPL7855'),null);
 assert.equal(fixedTds('2026-10','CMPL8445'),null);
 assert.equal(fixedTds('2026-11',''),null);
 assert.equal(fixedTds('','CMPL7855'),null);
});

test('CMPL19935 Lalit Prajapati, a new joining: no TDS from November 2026 to March 2027, then the rule again', () => {
 for(const month of ['2026-11','2026-12','2027-01','2027-02','2027-03']) for(const number of ['CMPL19935','CMLL19935','19935']){
  const l=line(month,number);
  assert.equal(l.tds,0,number+' '+month);
  assert.equal(l.tdsFixed,true);
 }
 assert.ok(line('2026-12','CMPL9999').tds>0,'the same salary pays TDS by the rule');
 assert.equal(fixedTds('2027-04','CMPL19935'),null);
 assert.equal(line('2027-04','CMPL19935').tds,line('2027-04','CMPL9999').tds);
 assert.equal(fixedTds('2026-10','CMPL19935'),null);
 assert.equal(fixedTds('2027-04','CMPL8445'),39650,'the others have no end month');
});

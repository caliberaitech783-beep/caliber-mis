// TDS fixed by the owner for one person and month (6 Dec 2026: "make this user hard code for TDS THIS MONTH 1820 RS FOR
// CMPL7855", November 2026 salary). Only that person and month; everyone else and every other month keep the rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import {salaryLine,fixedTds} from '../shared/salary-calc.mjs';

const master={scheme:'FIX',skill:'D',fixedSalary:160000,ptState:'',pfApplicable:true};
const line=(month,number)=>salaryLine({month,master,roster:{payableDays:30},number});

test('CMPL7855 pays ₹1,820 TDS in the November 2026 salary, whatever the rule gives', () => {
 for(const number of ['CMPL7855','CMLL7855','7855','CMPL07855']){
  const l=line('2026-11',number);
  assert.equal(l.tds,1820,number);
  assert.equal(l.tdsFixed,true);
  assert.equal(l.tax.deductedToDate,l.tax.deductedBefore+1820);
  assert.equal(l.net,Math.round((l.gross-l.deductions)*100)/100);
 }
 assert.notEqual(line('2026-11','CMPL7856').tds,1820,'another person keeps the rule');
});

test('other months of CMPL7855 keep the year-to-date rule', () => {
 const rule=line('2026-12','CMPL9999');
 assert.equal(line('2026-12','CMPL7855').tds,rule.tds);
 assert.equal(line('2026-12','CMPL7855').tdsFixed,undefined);
 assert.equal(fixedTds('2026-10','CMPL7855'),null);
 assert.equal(fixedTds('2026-11',''),null);
});

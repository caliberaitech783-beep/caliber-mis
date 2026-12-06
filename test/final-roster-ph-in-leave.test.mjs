// A public holiday inside paid leave is PL (hard rule, owner, 5 Dec 2026, on PL 1 to 10 with the PH on the 8th): "in this
// scenario it should not be in PH in any case ... the PH day should be calculated in user PL day ... all 10 days should be
// calculated in PL of user, no PH should be consider in this case".
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoster,holidayInLeave} from '../shared/final-roster.mjs';
import {leaveAccount} from '../shared/leave-master.mjs';

const people=[{number:'5001',name:'Staff One',designation:'CLERK'}];
// These tests check the holiday inside the leave under the Leave Master and the 10 PL days a month; the PL balance is on
// from November 2026 by default (test/final-roster-pl-balance.test.mjs), so it is switched off here.
const env={FINAL_ROSTER_PRESENT_UNTIL:'off',FINAL_ROSTER_CLOSE_ON:'off',FINAL_ROSTER_PL_BALANCE_FROM:'off'};
const holidays=[{date:'2026-11-08',name:'Diwali',scope:'*'}];
const hrLeave=(from,to,extra={})=>({id:'hr:1',number:'5001',from,to,reason:'HR Pulse',source:'hr',paid:'Yes',asWorking:true,...extra});
const roster=(extra={})=>buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-05',people,holidays,env,...extra}).people[0];
const range=(from,to)=>{const out=[];for(let d=from;d<=to;d++)out.push('2026-11-'+String(d).padStart(2,'0'));return out;};

test('PL 1 to 10 with the PH on the 8th: all 10 days PL, no PH, paid 10',()=>{
 const row=roster({leaves:[hrLeave('2026-11-01','2026-11-10')]});
 assert.deepEqual(range(1,10).map(d=>row.days[d].mark),Array(10).fill('L'));
 const eighth=row.days['2026-11-08'];
 assert.equal(eighth.holidayInLeave,true);
 assert.match(eighth.note,/Diwali: not worked · public holiday inside paid leave \(HR Pulse\): counted as PL/);
 assert.equal(row.counts.L,10);
 assert.equal(row.counts.PH||0,0);
 assert.equal(row.counts['PH-P']||0,0);
 assert.equal(row.payableDays,10);
 assert.deepEqual([row.workingDays,row.phDays,row.totalDays],[10,0,10]);
});

test('HR Pulse locked the day as PH before the rule: Pulse-II still makes it PL',()=>{
 const finalAttendance=range(1,10).map(date=>({number:'5001',date,status:date==='2026-11-08'?'PH':'PL'}));
 const row=roster({leaves:[hrLeave('2026-11-01','2026-11-10')],finalAttendance});
 assert.deepEqual(range(1,10).map(d=>row.days[d].mark),Array(10).fill('L'));
 assert.equal(row.days['2026-11-08'].holidayInLeave,true);
});

test('the holiday on the first or last day of the leave is inside it',()=>{
 assert.equal(roster({leaves:[hrLeave('2026-11-08','2026-11-10')]}).days['2026-11-08'].mark,'L');
 assert.equal(roster({leaves:[hrLeave('2026-11-05','2026-11-08')]}).days['2026-11-08'].mark,'L');
});

test('worked on the holiday inside the leave: the PH worked stays',()=>{
 const finalAttendance=[{number:'5001',date:'2026-11-08',status:'P'}];
 assert.equal(roster({leaves:[hrLeave('2026-11-01','2026-11-10')],finalAttendance}).days['2026-11-08'].mark,'PH-W');
});

test('leave that is not paid leaves the PH as it was',()=>{
 for(const extra of [{pending:true,paid:'No',asWorking:false},{paid:'No',asWorking:false},{compOff:true},{halfDay:true}]){
  const row=roster({leaves:[hrLeave('2026-11-01','2026-11-10',extra)]});
  assert.notEqual(row.days['2026-11-08'].mark,'L',JSON.stringify(extra));
  assert.equal(row.days['2026-11-08'].holidayInLeave,undefined,JSON.stringify(extra));
 }
});

test('no PL balance: the holiday inside the leave is A (owner, 5 Dec 2026)',()=>{
 // Example 4: leave 6 to 10 Nov, holiday on the 8th, balance 1 when it starts.
 const opening=new Map([['5001',{earnedDays:7.3,paidTaken:0,spellPaid:{}}]]);
 const holidays8=[{date:'2026-11-08',name:'Diwali',scope:'*'}];
 const row=roster({holidays:holidays8,leaveRule:{perYear:50,maxAtOnce:12},leaveOpening:opening,leaves:[{id:7,number:'5001',from:'2026-11-06',to:'2026-11-10',reason:'Village'}]});
 assert.deepEqual(range(6,10).map(d=>row.days[d].mark),['L','LWP','A','LWP','LWP']);
 assert.equal(row.days['2026-11-08'].holidayInLeave,true);
 assert.match(row.days['2026-11-08'].note,/no PL balance left for the holiday: A, not paid/);
 assert.equal(row.leave.monthPaid,1);
 assert.equal(row.leave.monthUnpaid,4,'the holiday is a leave day of the account, not paid');
 // Nothing at all in the balance: every day unpaid, the holiday A.
 const none=roster({leaveRule:{perYear:50,maxAtOnce:12},leaveOpening:new Map([['5001',{earnedDays:0,paidTaken:0,spellPaid:{}}]]),leaves:[{id:7,number:'5001',from:'2026-11-07',to:'2026-11-09',reason:'Village'}]});
 assert.deepEqual(['2026-11-07','2026-11-08','2026-11-09'].map(d=>none.days[d].mark),['LWP','A','LWP']);
});

test('with balance the holiday is PL and uses the balance like any leave day (owner, 5 Dec 2026, evening)',()=>{
 // Balance 3, leave 6 to 10 Nov, holiday on the 8th: 6, 7 and the holiday from the balance, 9 and 10 unpaid.
 const opening=new Map([['5001',{earnedDays:3*7.3,paidTaken:0,spellPaid:{}}]]);
 const row=roster({leaveRule:{perYear:50,maxAtOnce:12},leaveOpening:opening,leaves:[{id:7,number:'5001',from:'2026-11-06',to:'2026-11-10',reason:'Village'}]});
 assert.deepEqual(range(6,10).map(d=>row.days[d].mark),['L','L','L','LWP','LWP']);
 assert.equal(row.days['2026-11-08'].holidayInLeave,true);
 assert.equal(row.leave.monthPaid,3,'the holiday is taken from the balance');
});

test('the holiday counts in the 10 PL days of the month: PL 1 to 11 with the PH on the 8th is 10 PL, the 11th A',()=>{
 // Owner, 5 Dec 2026, evening: "agar koi employee 10 din PL me hai aur 8th day is PH to 8 tarik bhi us ke PL me aana
 // chahiye ... 1-10 tak ka tha to 11 din add nahi hona chahiye".
 const row=roster({leaves:[hrLeave('2026-11-01','2026-11-11')]});
 assert.deepEqual(range(1,11).map(d=>row.days[d].mark),[...Array(10).fill('L'),'A']);
 assert.equal(row.days['2026-11-08'].mark,'L');
 assert.match(row.days['2026-11-11'].note,/beyond 10 days of PL in the month/);
 assert.equal(row.counts.L,10);
 assert.equal(row.payableDays,10);
 // PL 1 to 10: exactly 10, nothing A.
 assert.deepEqual(range(1,10).map(d=>roster({leaves:[hrLeave('2026-11-01','2026-11-10')]}).days[d].mark),Array(10).fill('L'));
});

test('HR Pulse locked the holiday as PL itself: it counts in the 10 PL days too',()=>{
 const finalAttendance=range(1,11).map(date=>({number:'5001',date,status:'PL'}));
 const row=roster({finalAttendance,leaves:[hrLeave('2026-11-01','2026-11-11')]});
 assert.deepEqual(range(1,11).map(d=>row.days[d].mark),[...Array(10).fill('L'),'A']);
 assert.equal(row.days['2026-11-08'].holidayInLeave,true);
 assert.equal(row.payableDays,10);
});

test('a holiday outside the leave is unchanged (paid next to the leave, PH-P)',()=>{
 const row=roster({leaves:[hrLeave('2026-11-01','2026-11-07')]});
 assert.equal(row.days['2026-11-08'].mark,'PH-P');
 assert.deepEqual([row.workingDays,row.phDays,row.totalDays],[7,1,8]);
});

test('holidayInLeave on its own',()=>{
 const account=leaveAccount({perYear:50,maxAtOnce:12},{earnedDays:365,paidTaken:0,spellPaid:{}});
 assert.equal(holidayInLeave(null,account),null);
 assert.equal(holidayInLeave(hrLeave('2026-11-01','2026-11-10'),null),null);
 assert.equal(holidayInLeave(hrLeave('2026-11-01','2026-11-10'),account).mark,'L');
 assert.equal(holidayInLeave(hrLeave('2026-11-01','2026-11-10',{pending:true}),account),null);
 const empty=leaveAccount({perYear:50,maxAtOnce:12});
 const unpaid=holidayInLeave({id:7,number:'5001',from:'2026-11-07',to:'2026-11-09'},empty);
 assert.deepEqual([unpaid.mark,unpaid.beyond],['A',true]);
 assert.equal(holidayInLeave({id:8,number:'5001',from:'2026-11-07',to:'2026-11-09'},account).mark,'L');
 assert.equal(account.closing().monthPaid,1,'a holiday paid inside a Leave Master leave is taken from the balance');
});

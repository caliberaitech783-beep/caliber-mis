// PL balance instead of the 10 PL days a month (owner, 5 Dec 2026): "if he has 15 paid leaves, he is allowed to take
// complete 15. And if he goes to 17 leaves, then his payment will go for 2 absent"; asked, he chose the balance HR keeps in
// HR Pulse Leave Allocation, the 10-day limit kept until the balances are loaded (FINAL_ROSTER_PL_BALANCE_FROM), the
// holiday inside the leave free of the balance, and no "at one time" limit.
// Start month (owner, 5 Dec 2026, night): "We had removed the 10 days PL monthly lock so the maximum PL balance available
// can be utilized"; asked "start the PL balance rule from November 2026 instead of December?", he answered "Yes, from
// November". HR Pulse held no usable balance that night, so in November a person with no balance keeps the 10 PL days;
// "no balance = A" stays from December, as he chose for the December start.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoster,plBalanceFrom} from '../shared/final-roster.mjs';
import {plBalanceAccount} from '../shared/leave-master.mjs';

const people=[{number:'5001',name:'Staff One',designation:'CLERK'}];
const OFF={FINAL_ROSTER_PRESENT_UNTIL:'off',FINAL_ROSTER_CLOSE_ON:'off',FINAL_ROSTER_PL_BALANCE_FROM:'off'};
const ON={...OFF,FINAL_ROSTER_PL_BALANCE_FROM:'2026-11'};
const hrLeave=(from,to,extra={})=>({id:'hr:1',number:'5001',from,to,reason:'HR Pulse',source:'hr',paid:'Yes',asWorking:true,...extra});
const balance=allocated=>new Map([['5001',{allocated,type:'PL Paid Leave',period:'LEAVE YEAR 2026'}]]);
const roster=(extra={})=>buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-05',people,holidays:[],env:ON,...extra}).people[0];
const range=(from,to,month='2026-11')=>{const out=[];for(let d=from;d<=to;d++)out.push(month+'-'+String(d).padStart(2,'0'));return out;};
const marks=(row,from,to,month)=>range(from,to,month).map(d=>row.days[d].mark);

test('switched off: the 10 PL days a month stay, whatever balance HR Pulse holds',()=>{
 const row=roster({env:OFF,plBalances:balance(15),leaves:[hrLeave('2026-11-01','2026-11-12')]});
 assert.deepEqual(marks(row,1,12),[...Array(10).fill('L'),'A','A']);
 assert.match(row.days['2026-11-11'].note,/beyond 10 days of PL in the month/);
 assert.equal(row.leave.plBalance,undefined,'the Leave Master account as before');
});

test('balance 15, 12 days taken: all 12 paid, 3 left (the 10-day limit is gone)',()=>{
 const row=roster({plBalances:balance(15),leaves:[hrLeave('2026-11-01','2026-11-12')]});
 assert.deepEqual(marks(row,1,12),Array(12).fill('L'));
 assert.match(row.days['2026-11-12'].note,/paid from the PL balance; 3 left/);
 assert.deepEqual(row.leave,{plBalance:true,allocated:15,paidTaken:12,balance:3,monthPaid:12,monthUnpaid:0});
});

test('balance 15, 17 days taken: 15 paid, the last 2 A',()=>{
 const row=roster({plBalances:balance(15),leaves:[hrLeave('2026-11-01','2026-11-17')]});
 assert.deepEqual(marks(row,1,17),[...Array(15).fill('L'),'A','A']);
 assert.equal(row.days['2026-11-16'].plBeyond,true);
 assert.match(row.days['2026-11-16'].note,/beyond the PL balance \(15 in HR Pulse Leave Allocation\): A, not paid/);
 assert.equal(row.leave.balance,0);
 assert.equal(row.leave.monthUnpaid,2);
});

test('the holiday inside the leave uses the balance like any leave day; with nothing left it is A',()=>{
 const deepawali=[{date:'2026-11-09',name:'Deepawali',scope:'*'}];
 // Balance 10, PL 2 to 12 with Deepawali on the 9th: 10 days from the balance (the holiday one of them), 12 Nov A.
 const enough=roster({holidays:deepawali,plBalances:balance(10),leaves:[hrLeave('2026-11-02','2026-11-12')]});
 assert.deepEqual(marks(enough,2,12),[...Array(10).fill('L'),'A']);
 assert.equal(enough.days['2026-11-09'].holidayInLeave,true);
 assert.deepEqual([enough.leave.paidTaken,enough.leave.balance],[10,0]);
 // Balance 5: 2 to 6 Nov paid, then A; the holiday on the 9th finds nothing left: A.
 const short=roster({holidays:deepawali,plBalances:balance(5),leaves:[hrLeave('2026-11-02','2026-11-12')]});
 assert.deepEqual(marks(short,2,12),['L','L','L','L','L','A','A','A','A','A','A']);
 assert.match(short.days['2026-11-09'].note,/no PL balance left for the holiday: A, not paid/);
 assert.equal(short.days['2026-11-09'].plBeyond,true);
});

test('PL that HR Pulse locked is paid from the balance too, its holiday as well',()=>{
 const deepawali=[{date:'2026-11-09',name:'Deepawali',scope:'*'}];
 const finalAttendance=range(7,12).map(date=>({number:'5001',date,status:'PL'}));
 const row=roster({holidays:deepawali,finalAttendance,plBalances:balance(3)});
 // 7, 8 and the holiday on the 9th from the balance (3), 10 to 12 beyond it.
 assert.deepEqual(marks(row,7,12),['L','L','L','A','A','A']);
 assert.equal(row.days['2026-11-09'].holidayInLeave,true);
 assert.equal(row.days['2026-11-10'].plBeyond,true);
});

test('the balance carries to the next month of the leave year',()=>{
 const december=(opening)=>buildRoster({site:'Majri OC',month:'2026-12',today:'2027-01-05',people,holidays:[],env:ON,plBalances:balance(15),
  leaveOpening:new Map([['5001',opening]]),leaves:[hrLeave('2026-12-02','2026-12-06')]}).people[0];
 // 12 taken in November under the rule: 3 left for December.
 assert.deepEqual(marks(december({plBalance:true,allocated:15,paidTaken:12,balance:3}),2,6,'2026-12'),['L','L','L','A','A']);
 // November was under the Leave Master (rule not on yet): December starts from the balance HR Pulse holds.
 assert.deepEqual(marks(december({earnedDays:10,paidTaken:1,spellPaid:{}}),2,6,'2026-12'),Array(5).fill('L'));
});

const decemberRow=(extra={})=>buildRoster({site:'Majri OC',month:'2026-12',today:'2027-01-05',people,holidays:[],env:ON,...extra}).people[0];

test('from December 2026, other staff with no balance in HR Pulse: every paid leave day A (owner, 5 Dec 2026)',()=>{
 const none=decemberRow({plBalances:new Map(),leaves:[hrLeave('2026-12-01','2026-12-03')]});
 assert.deepEqual(marks(none,1,3,'2026-12'),['A','A','A']);
 assert.match(none.days['2026-12-01'].note,/no PL balance in HR Pulse Leave Allocation: A, not paid/);
 assert.deepEqual([none.leave.plBalance,none.leave.allocated,none.leave.monthUnpaid],[true,0,3]);
 // The holiday inside the leave finds no balance: A. A comp off is still paid.
 const holiday=[{date:'2026-12-02',name:'Holiday',scope:'*'}];
 assert.equal(decemberRow({holidays:holiday,plBalances:new Map(),leaves:[hrLeave('2026-12-01','2026-12-03')]}).days['2026-12-02'].mark,'A');
 assert.deepEqual(marks(decemberRow({plBalances:new Map(),leaves:[hrLeave('2026-12-01','2026-12-02',{compOff:true})]}),1,2,'2026-12'),['L','L']);
});

test('November 2026, no balance in HR Pulse yet: the person keeps the 10 PL days, nobody is made A for it',()=>{
 const none=roster({plBalances:new Map(),leaves:[hrLeave('2026-11-01','2026-11-12')]});
 assert.deepEqual(marks(none,1,12),[...Array(10).fill('L'),'A','A']);
 assert.match(none.days['2026-11-11'].note,/beyond 10 days of PL in the month/);
 assert.equal(none.leave.plBalance,undefined,'the Leave Master account, as before the rule');
 assert.doesNotMatch(none.days['2026-11-01'].note,/no PL balance/);
 // The person beside him whose balance HR has loaded is on the balance in the same month.
 const two=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-05',holidays:[],env:ON,plBalances:balance(15),
  people:[...people,{number:'5002',name:'Staff Two',designation:'CLERK'}],
  leaves:[hrLeave('2026-11-01','2026-11-12'),{...hrLeave('2026-11-01','2026-11-12'),id:'hr:2',number:'5002'}]}).people;
 const loaded=two.find(p=>p.number==='5001'),notLoaded=two.find(p=>p.number==='5002');
 assert.deepEqual(marks(loaded,1,12),Array(12).fill('L'));
 assert.deepEqual(marks(notLoaded,1,12),[...Array(10).fill('L'),'A','A']);
});

test('a balance HR entered as 0 is a balance: every paid leave day A, in November too',()=>{
 const zero=roster({plBalances:balance(0),leaves:[hrLeave('2026-11-01','2026-11-03')]});
 assert.deepEqual(marks(zero,1,3),['A','A','A']);
 assert.match(zero.days['2026-11-01'].note,/beyond the PL balance/);
});

test('HR Pulse feed not read: nobody is made A for a missing balance (the 10-day limit applies)',()=>{
 const row=roster({plBalances:new Map(),plBalancesRead:false,leaves:[hrLeave('2026-11-01','2026-11-12')]});
 assert.deepEqual(marks(row,1,12),[...Array(10).fill('L'),'A','A']);
 assert.equal(row.leave.plBalance,undefined);
});

test('months before the rule keep the 10-day limit',()=>{
 const before=roster({env:{...OFF,FINAL_ROSTER_PL_BALANCE_FROM:'2026-12'},plBalances:balance(15),leaves:[hrLeave('2026-11-01','2026-11-12')]});
 assert.deepEqual(marks(before,11,12),['A','A']);
});

test('no "at one time" limit: a Leave Master leave of 14 days with 15 in the balance is paid in full',()=>{
 const row=roster({plBalances:balance(15),leaveRule:{perYear:50,maxAtOnce:12},leaves:[{id:7,number:'5001',from:'2026-11-01',to:'2026-11-14',reason:'Village'}]});
 assert.deepEqual(marks(row,1,14),Array(14).fill('L'));
});

test('a comp off and a leave not paid do not touch the balance',()=>{
 const row=roster({plBalances:balance(2),leaves:[hrLeave('2026-11-02','2026-11-03',{compOff:true}),{...hrLeave('2026-11-05','2026-11-06',{pending:true,paid:'No',asWorking:false}),id:'hr:2'}]});
 assert.deepEqual(marks(row,2,3),['L','L']);
 assert.deepEqual(marks(row,5,6),['LWP','LWP']);
 assert.equal(row.leave.paidTaken,0);
});

test('plBalanceAccount and plBalanceFrom on their own',()=>{
 const account=plBalanceAccount(2.5);
 assert.equal(account.wouldPay(),true);
 assert.equal(account.decide().mark,'L');
 assert.equal(account.decide().mark,'L');
 assert.equal(account.wouldPay(),false,'half a day is not a whole day');
 assert.equal(account.decide().mark,'A');
 assert.deepEqual(account.closing(),{plBalance:true,allocated:2.5,paidTaken:2,balance:0.5,monthPaid:2,monthUnpaid:1});
 assert.equal(plBalanceAccount(10,{plBalance:true,paidTaken:4}).closing().balance,6);
 assert.equal(plBalanceAccount(10,{earnedDays:30,paidTaken:4}).closing().balance,10,'a Leave Master opening is not this rule');
 assert.equal(plBalanceFrom({}),'2026-11','on from November 2026 by default');
 assert.equal(plBalanceFrom({FINAL_ROSTER_PL_BALANCE_FROM:''}),'');
 assert.equal(plBalanceFrom({FINAL_ROSTER_PL_BALANCE_FROM:'off'}),'');
 assert.equal(plBalanceFrom({FINAL_ROSTER_PL_BALANCE_FROM:'2026-13'}),'');
 assert.equal(plBalanceFrom({FINAL_ROSTER_PL_BALANCE_FROM:'2026-12'}),'2026-12');
});

test('by default: November and December are paid from the balance; no balance keeps 10 days in November and is A from December',()=>{
 const base={FINAL_ROSTER_PRESENT_UNTIL:'off',FINAL_ROSTER_CLOSE_ON:'off'};
 const nov=extra=>roster({env:base,leaves:[hrLeave('2026-11-01','2026-11-12')],...extra});
 assert.deepEqual(marks(nov({plBalances:balance(15)}),1,12),Array(12).fill('L'),'November: the 10-day limit is gone for a person with a balance');
 assert.deepEqual(marks(nov({plBalances:balance(11)}),1,12),[...Array(11).fill('L'),'A']);
 assert.deepEqual(marks(nov({plBalances:new Map()}),1,12),[...Array(10).fill('L'),'A','A'],'November, no balance loaded: 10 days as before');
 const dec=extra=>buildRoster({site:'Majri OC',month:'2026-12',today:'2027-01-05',people,holidays:[],env:base,leaves:[hrLeave('2026-12-01','2026-12-03')],...extra}).people[0];
 assert.deepEqual(marks(dec({plBalances:new Map()}),1,3,'2026-12'),['A','A','A']);
 assert.deepEqual(marks(dec({plBalances:balance(2)}),1,3,'2026-12'),['L','L','A']);
 // November taken under the balance carries into December.
 const carried=dec({plBalances:balance(15),leaveOpening:new Map([['5001',nov({plBalances:balance(15)}).leave]])});
 assert.deepEqual(marks(carried,1,3,'2026-12'),['L','L','L']);
 assert.equal(carried.leave.balance,0,'15 - 12 in November - 3 in December');
});

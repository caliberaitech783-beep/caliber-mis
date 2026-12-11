// Owner, 4 Dec 2026: "WE HAVE TO ASSUME THAT PEOPLE WHO HAVE BEEN IMPORTED FROM EXCEL, SHOW THEIR JOINING DATE AS 1ST NOV,
// IF THERE IS NO JOINING DATE IN THE EXCEL IMPORTED FROM THE ERP SOFTWARE." Later the same day, after HR Pulse's Employee
// Master was matched with the ERP's Excel: "Pulse-II uses all employee master data including joining date only from HR
// Pulse". The joining date: HR Pulse's, else 1 Nov 2026 assumed (shared/joining-date.mjs). Pulse-II's own Date Of Joining
// (the old ERP's) is never read.
import test from 'node:test';
import assert from 'node:assert/strict';
import {ASSUMED_JOINING,JOINED_FROM,readJoiningDate,joiningOf,latestJoinings,earlierJoinings} from '../shared/joining-date.mjs';
import {buildAFormPeople} from '../shared/a-form-people.mjs';
import {buildRoster} from '../shared/final-roster.mjs';
import {buildAttendanceRegister} from '../src/attendance-register-model.mjs';
import {createRegisterHolidays,joiningsOfScope} from '../server/routes/register-holidays.mjs';

const nov=[];for(let d=1;d<=30;d++)nov.push('2026-11-'+String(d).padStart(2,'0'));
const env={FINAL_ROSTER_PRESENT_UNTIL:'off',FINAL_ROSTER_CLOSE_ON:'off'};
const diwali=[{date:'2026-11-08',name:'Diwali',scope:'Majri OC'}];
const worked=nov.slice(8); // 9 to 30 Nov
const staff=(extra={})=>buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-04',people:[{number:'21365',name:'Clerk one',designation:'Clerk'}],
 punches:worked.map(date=>({caliberCode:'CMPL21365',date,inTime:'08:00',outTime:'17:00'})),holidays:diwali,env,...extra}).people[0];

test('a joining date is read as HR Pulse may send it; anything else is no date',()=>{
 for(const value of ['2026-11-09','2026-11-09T00:00:00.000Z','09-11-2026','09/11/2026','9.11.2026','9-Nov-2026','09 November 2026','46335','46335.0',new Date(Date.UTC(2026,10,9))])
  assert.equal(readJoiningDate(value),'2026-11-09',String(value));
 for(const value of ['','  ','NA','31-02-2026','2026-13-01','09/11/26','1849-01-01','12345678',null,undefined,new Date('x')])
  assert.equal(readJoiningDate(value),'',String(value));
});

test('the order: HR Pulse, else 1 Nov 2026 assumed; there is no ERP source',()=>{
 assert.equal(ASSUMED_JOINING,'2026-11-01');
 assert.deepEqual(Object.keys(JOINED_FROM).sort(),['assumed','earlier','hr']);
 assert.deepEqual(joiningOf({hr:'2026-11-02'}),{date:'2026-11-02',from:'hr',label:JOINED_FROM.hr});
 assert.deepEqual(joiningOf({hr:'',erp:'09-11-2026'}),{date:'2026-11-01',from:'assumed',label:JOINED_FROM.assumed},'an ERP date passed anyway is not read');
 assert.deepEqual(joiningOf({hr:'bad'}),{date:'2026-11-01',from:'assumed',label:JOINED_FROM.assumed});
 assert.deepEqual(joiningOf(),{date:'2026-11-01',from:'assumed',label:JOINED_FROM.assumed});
 assert.deepEqual([...latestJoinings([{number:'7',date:'2019-02-01'},{number:'7',date:'09-11-2026'},{number:'',date:'2026-11-09'},{number:'8',date:'x'}])],[['7','2026-11-09']]);
});

test("Pulse-II's employee lines carry no joining date: the Date Of Joining on them is the old ERP's",()=>{
 const people=buildAFormPeople([
  {id:1,master_name:'Employee master',record_data:{caliberId:'CMLL21365',name:'Joined late',site:'Majri OB',dateOfJoining:'2026-11-09'}},
  {id:3,master_name:'C-Dir Employee master',record_data:{caliberId:'CMLL500',name:'Staff dir',site:'Majri OB',dateOfJoining:'15-11-2026'}}]);
 for(const number of ['21365','500'])assert.equal(Object.hasOwn(people.byNumber.get(number)[0],'joinedOn'),false,number);
});

test('the roster: HR Pulse says joined 9 Nov: the 8 Nov Diwali is not paid, 22 days',()=>{
 const p=staff({joinings:[{number:'21365',date:'2026-11-09'}]});
 assert.deepEqual([p.days['2026-11-08'].mark,p.payableDays,p.joinedOn,p.joinedFrom],['A',22,'2026-11-09','hr']);
 assert.match(p.days['2026-11-08'].note,/before the first working day 2026-11-09 \(joined 2026-11-09, HR Pulse\): not paid/);
});

test('the roster: no date in HR Pulse: joined 1 Nov 2026 assumed, shown, and Diwali paid by the day after (23)',()=>{
 const p=staff();
 assert.deepEqual([p.days['2026-11-08'].mark,p.payableDays,p.joinedOn,p.joinedFrom],['PH-P',23,'2026-11-01','assumed']);
 const driver=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-04',people:[],env,holidays:diwali,locked:new Set(nov),
  duties:[{caliberCode:'CMPL8812',date:'2026-11-09',shift:'S1',site:'Majri OC',siteKey:'majri ob',trips:5,hours:8,logBook:'VLB'}]}).people[0];
 assert.deepEqual([driver.joinedOn,driver.joinedFrom],['2026-11-01','assumed'],'a driver of another site, in no list here, is assumed too');
});

test('the roster takes no other joining list: an old ERP list passed in is not read',()=>{
 const p=staff({masterJoinings:[{number:'21365',date:'2026-11-20'}]});
 assert.deepEqual([p.days['2026-11-08'].mark,p.joinedOn,p.joinedFrom],['PH-P','2026-11-01','assumed']);
});

test("the register: HR Pulse's date stops the holiday as in the roster; none known is 1 Nov assumed",()=>{
 const dates=['2026-11-07','2026-11-08','2026-11-09'],MAJRI='majri ob';
 const duty=who=>({id:who,date:'2026-11-09',shift:'S1',site:'Majri OC',siteKey:MAJRI,employeeKey:'CMLL'+who,employeeId:'CMLL'+who,caliberCode:'CMLL'+who,
  employeeName:'Driver '+who,category:'Tipper Driver',equipment:'Tipper',doors:'T-'+who,logBook:'VLB',flag:'normal',flagLabel:'Normal duty',hours:8,trips:10,km:50,books:'B'});
 const register=extra=>buildAttendanceRegister({duties:[duty('21365'),duty('7')],sites:[{siteKey:MAJRI,site:'Majri OC'}],from:dates[0],to:dates.at(-1),today:'2026-12-03',
  lockedDays:dates.map(d=>MAJRI+'|'+d),holidays:diwali,...extra}).register(MAJRI);
 const codes=(rows,who)=>rows.find(p=>p.caliberCode==='CMLL'+who).cells.map(c=>c.code).join(' ');
 const rows=register({joinings:[{number:'21365',date:'2026-11-09'}]});
 assert.equal(codes(rows,'21365'),'A A P1','a holiday not paid shows A (owner, 6 Dec 2026)');
 assert.equal(codes(rows,'7'),'A PH-P P1','no joining date known: 1 Nov assumed, Rule 2 as before');
 assert.equal(codes(register({erpJoinings:[{number:'21365',date:'2026-11-09'}]}),'21365'),'A PH-P P1','an ERP list passed in is not read');
});

test("the register's read sends HR Pulse's joining dates only, for the login's sites",async()=>{
 const pool={query:async sql=>/to_regclass/.test(sql)?{rows:[{ok:false}]}:{rows:[]}};
 const reader=createRegisterHolidays({pool,hrLeaveOd:async()=>({holidays:[],joinings:[{number:'CMPL21365',date:'2026-11-09',site:'Majri OB'},{number:'30',date:'2026-11-12',site:'Jayant OB'}],joinedEarlier:['40']})});
 const answer=await reader.read({from:'2026-11-01',to:'2026-11-30'});
 assert.equal(Object.hasOwn(answer,'erpJoinings'),false,'no ERP dates are sent');
 assert.deepEqual(answer.joinings,[{number:'21365',date:'2026-11-09',site:'Majri OB'},{number:'30',date:'2026-11-12',site:'Jayant OB'},{number:'40',date:'2026-11-01',earlier:true}]);
 assert.deepEqual(joiningsOfScope(answer.joinings,{sites:['majri ob']}),[{number:'21365',date:'2026-11-09'},{number:'40',date:'2026-11-01',earlier:true}]);
});

// Owner, 4 Dec 2026: "since the employee master is in HR, we will upload there and then MIS will autofetch it from HR".
test('hard rule (owner, 5 Dec 2026): an HR Pulse joining date before the month is shown as HR Pulse holds it, never as 1 Nov',()=>{
 const digits=value=>String(value??'').replace(/\D/g,'');
 const lines=earlierJoinings(['CMPL21365','CMPL30','CMPL40'],'2026-11-01',digits,[{number:'21365',date:'2023-03-14',site:'Majri OB'},{number:'30',date:'2026-11-01'},
  {number:'50',date:'2026-11-09'},{number:'60',date:'14/03/23'}]);
 assert.deepEqual(lines,[{number:'21365',date:'2023-03-14',exact:true},{number:'30',date:'2026-11-01',exact:true},{number:'40',date:'2026-11-01',earlier:true}],
  'a real date wins over the number alone; a date after the first date asked, or one that cannot be read, is not taken here');
 const p=staff({joinings:lines});
 assert.deepEqual([p.days['2026-11-08'].mark,p.payableDays,p.joinedOn,p.joinedFrom],['PH-P',23,'2023-03-14','hr'],'the same pay as before, with the real date');
 assert.deepEqual(joiningsOfScope(lines,{sites:['sasti ob']}),[{number:'21365',date:'2023-03-14'},{number:'30',date:'2026-11-01'},{number:'40',date:'2026-11-01',earlier:true}]);
 assert.deepEqual(earlierJoinings(['21365'],'2026-11-01'),[{number:'21365',date:'2026-11-01',earlier:true}],'an HR Pulse that sends no dates yet reads as before');
});

test('HR Pulse holds an earlier joining date (joinedEarlier): the first date asked stands in, Diwali is paid',()=>{
 assert.deepEqual(earlierJoinings(['CMPL21365','21365','',null],'2026-11-01',value=>String(value??'').replace(/\D/g,'')),[{number:'21365',date:'2026-11-01',earlier:true}]);
 assert.deepEqual(earlierJoinings(['21365'],'bad'),[]);
 assert.deepEqual(joiningOf({hr:'2026-11-01',earlier:true}),{date:'2026-11-01',from:'earlier',label:JOINED_FROM.earlier});
 assert.equal(joiningOf({hr:'',earlier:true}).from,'assumed','the flag alone, with no date, is no date');
 const p=staff({joinings:[{number:'21365',date:'2026-11-01',earlier:true}]});
 assert.deepEqual([p.days['2026-11-08'].mark,p.payableDays,p.joinedOn,p.joinedFrom],['PH-P',23,'2026-11-01','earlier']);
 assert.deepEqual(joiningsOfScope([{number:'21365',date:'2026-11-01',earlier:true},{number:'1',date:'2026-11-09',site:''}],{sites:['majri ob']}),[{number:'21365',date:'2026-11-01',earlier:true}]);
});

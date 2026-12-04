// Owner, 4 Dec 2026: "WE HAVE TO ASSUME THAT PEOPLE WHO HAVE BEEN IMPORTED FROM EXCEL, SHOW THEIR JOINING DATE AS 1ST NOV,
// IF THERE IS NO JOINING DATE IN THE EXCEL IMPORTED FROM THE ERP SOFTWARE." The joining date: HR Pulse's joining form, else
// Employee Master's Date Of Joining (the ERP's Excel), else 1 Nov 2026 assumed (shared/joining-date.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {ASSUMED_JOINING,JOINED_FROM,readJoiningDate,joiningOf,latestJoinings,earlierJoinings} from '../shared/joining-date.mjs';
import {buildAFormPeople,employeeJoinings} from '../shared/a-form-people.mjs';
import {buildRoster} from '../shared/final-roster.mjs';
import {buildAttendanceRegister} from '../src/attendance-register-model.mjs';
import {createRegisterHolidays,joiningsOfScope} from '../server/routes/register-holidays.mjs';

const nov=[];for(let d=1;d<=30;d++)nov.push('2026-11-'+String(d).padStart(2,'0'));
const env={FINAL_ROSTER_PRESENT_UNTIL:'off',FINAL_ROSTER_CLOSE_ON:'off'};
const diwali=[{date:'2026-11-08',name:'Diwali',scope:'Majri OC'}];
const worked=nov.slice(8); // 9 to 30 Nov
const staff=(extra={})=>buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-04',people:[{number:'21365',name:'Clerk one',designation:'Clerk'}],
 punches:worked.map(date=>({caliberCode:'CMPL21365',date,inTime:'08:00',outTime:'17:00'})),holidays:diwali,env,...extra}).people[0];

test('the ERP Excel date is read as Employee Master may hold it; anything else is no date',()=>{
 for(const value of ['2026-11-09','2026-11-09T00:00:00.000Z','09-11-2026','09/11/2026','9.11.2026','9-Nov-2026','09 November 2026','46335','46335.0',new Date(Date.UTC(2026,10,9))])
  assert.equal(readJoiningDate(value),'2026-11-09',String(value));
 for(const value of ['','  ','NA','31-02-2026','2026-13-01','09/11/26','1849-01-01','12345678',null,undefined,new Date('x')])
  assert.equal(readJoiningDate(value),'',String(value));
});

test('the order: HR Pulse joining form, else the ERP Excel, else 1 Nov 2026 assumed',()=>{
 assert.equal(ASSUMED_JOINING,'2026-11-01');
 assert.deepEqual(joiningOf({hr:'2026-11-02',erp:'2026-11-09'}),{date:'2026-11-02',from:'hr',label:JOINED_FROM.hr});
 assert.deepEqual(joiningOf({hr:'',erp:'09-11-2026'}),{date:'2026-11-09',from:'erp',label:JOINED_FROM.erp});
 assert.deepEqual(joiningOf({hr:'bad',erp:''}),{date:'2026-11-01',from:'assumed',label:JOINED_FROM.assumed});
 assert.deepEqual(joiningOf(),{date:'2026-11-01',from:'assumed',label:JOINED_FROM.assumed});
 assert.deepEqual([...latestJoinings([{number:'7',date:'2019-02-01'},{number:'7',date:'09-11-2026'},{number:'',date:'2026-11-09'},{number:'8',date:'x'}])],[['7','2026-11-09']]);
});

test('Employee Master lines carry the ERP Excel date; Employee Master\'s line is read first, the latest when lines differ',()=>{
 const people=buildAFormPeople([
  {id:1,master_name:'Employee master',record_data:{caliberId:'CMLL21365',name:'Joined late',site:'Majri OB',dateOfJoining:'2026-11-09'}},
  {id:2,master_name:'ERP Employee master',record_data:{caliberId:'CMLL21365',name:'Joined late',site:'Majri OB',dateOfJoining:'2019-01-01'}},
  {id:3,master_name:'C-Dir Employee master',record_data:{caliberId:'CMLL500',name:'Staff dir',site:'Majri OB',dateOfJoining:'15-11-2026'}},
  {id:4,master_name:'Employee master',record_data:{caliberId:'CMLL600',name:'No date',site:'Majri OB',dateOfJoining:''}},
  {id:5,master_name:'Employee master',record_data:{caliberId:'CMLL700',name:'Rejoin',site:'Majri OB',dateOfJoining:'2018-05-05'}},
  {id:6,master_name:'Employee master',record_data:{caliberId:'CMLL700',name:'Rejoin',site:'Majri OB',dateOfJoining:'2026-11-12'}}]);
 assert.equal(people.byNumber.get('21365').find(p=>p.master==='Employee master').joinedOn,'2026-11-09');
 assert.equal(Object.hasOwn(people.byNumber.get('600')[0],'joinedOn'),false,'no date: nothing kept');
 assert.deepEqual(employeeJoinings(people,['21365','500','600','700','999']),
  [{number:'21365',date:'2026-11-09'},{number:'500',date:'2026-11-15'},{number:'700',date:'2026-11-12'}]);
});

test('the roster: the ERP Excel says joined 9 Nov, HR Pulse holds nothing: the 8 Nov Diwali is not paid, 22 days',()=>{
 const p=staff({masterJoinings:[{number:'21365',date:'2026-11-09'}]});
 assert.deepEqual([p.days['2026-11-08'].mark,p.payableDays,p.joinedOn,p.joinedFrom],['PH',22,'2026-11-09','erp']);
 assert.match(p.days['2026-11-08'].note,/before the first working day 2026-11-09 \(joined 2026-11-09, ERP Excel \(Employee Master\)\): not paid/);
});

test('the roster: no date in HR Pulse or the ERP Excel: joined 1 Nov 2026 assumed, shown, and Diwali paid by the day after (23)',()=>{
 const p=staff();
 assert.deepEqual([p.days['2026-11-08'].mark,p.payableDays,p.joinedOn,p.joinedFrom],['PH-P',23,'2026-11-01','assumed']);
 const driver=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-04',people:[],env,holidays:diwali,locked:new Set(nov),
  duties:[{caliberCode:'CMPL8812',date:'2026-11-09',shift:'S1',site:'Majri OC',siteKey:'majri ob',trips:5,hours:8,logBook:'VLB'}]}).people[0];
 assert.deepEqual([driver.joinedOn,driver.joinedFrom],['2026-11-01','assumed'],'a driver of another site, in no list here, is assumed too');
});

test('the roster: HR Pulse\'s joining form wins over the ERP Excel',()=>{
 const p=staff({joinings:[{number:'21365',date:'2026-11-02'}],masterJoinings:[{number:'21365',date:'2026-11-20'}]});
 assert.deepEqual([p.days['2026-11-08'].mark,p.joinedOn,p.joinedFrom],['PH-P','2026-11-02','hr']);
});

test('the register: the ERP Excel date stops the holiday as in the roster; none known is 1 Nov assumed',()=>{
 const dates=['2026-11-07','2026-11-08','2026-11-09'],MAJRI='majri ob';
 const duty=who=>({id:who,date:'2026-11-09',shift:'S1',site:'Majri OC',siteKey:MAJRI,employeeKey:'CMLL'+who,employeeId:'CMLL'+who,caliberCode:'CMLL'+who,
  employeeName:'Driver '+who,category:'Tipper Driver',equipment:'Tipper',doors:'T-'+who,logBook:'VLB',flag:'normal',flagLabel:'Normal duty',hours:8,trips:10,km:50,books:'B'});
 const rows=buildAttendanceRegister({duties:[duty('21365'),duty('7')],sites:[{siteKey:MAJRI,site:'Majri OC'}],from:dates[0],to:dates.at(-1),today:'2026-12-03',
  lockedDays:dates.map(d=>MAJRI+'|'+d),holidays:diwali,erpJoinings:[{number:'21365',date:'2026-11-09'}]}).register(MAJRI);
 const codes=who=>rows.find(p=>p.caliberCode==='CMLL'+who).cells.map(c=>c.code).join(' ');
 assert.equal(codes('21365'),'A PH P1');
 assert.equal(codes('7'),'A PH-P P1','no joining date known: 1 Nov assumed, Rule 2 as before');
});

test('the register\'s read sends the ERP Excel dates after the first date, of people on HR\'s list, for the login\'s sites',async()=>{
 const pool={query:async sql=>/to_regclass/.test(sql)?{rows:[{ok:false}]}:{rows:[]}};
 const line=(joinedOn,site,listed=true,master='Employee master')=>({master,listed,siteKeys:[site],...(joinedOn?{joinedOn}:{})});
 const index={byNumber:new Map([['21365',[line('2026-11-09','majri ob')]],['20',[line('2019-01-01','majri ob')]],['30',[line('2026-11-12','jayant ob')]],
  ['40',[line('2026-11-15','majri ob',false)]],['50',[line('','majri ob')]],['60',[line('2026-10-31','majri ob')]]])};
 const reader=createRegisterHolidays({pool,hrLeaveOd:async()=>({holidays:[],joinings:[]}),readIndex:async()=>index});
 const answer=await reader.read({from:'2026-11-01',to:'2026-11-30'});
 assert.deepEqual(answer.erpJoinings,[{number:'21365',date:'2026-11-09',site:'majri ob'},{number:'30',date:'2026-11-12',site:'jayant ob'}]);
 assert.deepEqual(joiningsOfScope(answer.erpJoinings,{sites:['majri ob']}),[{number:'21365',date:'2026-11-09'}]);
 const broken=createRegisterHolidays({pool,hrLeaveOd:async()=>({holidays:[],joinings:[]}),readIndex:async()=>{throw new Error('lists not read');}});
 assert.deepEqual((await broken.read({from:'2026-11-01',to:'2026-11-30'})).erpJoinings,[],'the lists not read only leaves the ERP dates out');
});

// Owner, 4 Dec 2026: "since the employee master is in HR, we will upload there and then MIS will autofetch it from HR".
test('HR Pulse holds an earlier joining date (joinedEarlier): the later date of the ERP Excel is not used, Diwali is paid',()=>{
 assert.deepEqual(earlierJoinings(['CMPL21365','21365','',null],'2026-11-01',value=>String(value??'').replace(/\D/g,'')),[{number:'21365',date:'2026-11-01',earlier:true}]);
 assert.deepEqual(earlierJoinings(['21365'],'bad'),[]);
 assert.deepEqual(joiningOf({hr:'2026-11-01',erp:'2026-11-09',earlier:true}),{date:'2026-11-01',from:'earlier',label:JOINED_FROM.earlier});
 assert.equal(joiningOf({hr:'',erp:'2026-11-09',earlier:true}).from,'erp','the flag alone, with no date, changes nothing');
 const p=staff({joinings:[{number:'21365',date:'2026-11-01',earlier:true}],masterJoinings:[{number:'21365',date:'2026-11-09'}]});
 assert.deepEqual([p.days['2026-11-08'].mark,p.payableDays,p.joinedOn,p.joinedFrom],['PH-P',23,'2026-11-01','earlier']);
 assert.deepEqual(joiningsOfScope([{number:'21365',date:'2026-11-01',earlier:true},{number:'1',date:'2026-11-09',site:''}],{sites:['majri ob']}),[{number:'21365',date:'2026-11-01',earlier:true}]);
});

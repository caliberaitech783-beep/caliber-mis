// The salary master as Salary Processing would judge it, for the people given, with nothing written (Salary Tracker,
// owner 2 Dec 2026). The tracker asks this for the people with work in a locked roster, so that it never says a scheme
// can be saved, or is stopped, when Salary Processing itself would say otherwise.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {createSalary} from '../server/routes/salary.mjs';

const PEOPLE=[{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator'},{number:2602,name:'Anita Wankhede',designation:'Store keeper'},{number:'3301',name:'Prakash Rao',designation:'Supervisor'},
 {number:'9999',name:'New Joiner',designation:'Helper'},{number:'4410',name:'Saved By Hand',designation:'Clerk'}];
const ACCOUNT='38200114567',IFSC='SBIN0010455';
const HR=[{number:'8812',scheme:'HPC',skill:'C',accountNo:ACCOUNT,ifsc:IFSC,bankName:'SBI',pan:'ABCDE1234F'},{number:'2602',scheme:'FIX',fixedSalary:28000},{number:'3301',scheme:'HPC'}];
const fixture=async()=>{
 const db=new PGlite(),calls={hr:0};
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const salary=createSalary({pool,roster:{},now:()=>Date.parse('2026-12-02T14:12:00Z'),hrDetails:async()=>{calls.hr++;return {people:HR};},readIndex:async()=>({byNumber:new Map()})});
 await salary.ensure();
 const count=async table=>Number((await db.query(`SELECT COUNT(*)::int AS n FROM ${table}`)).rows[0].n);
 return {db,salary,calls,count,settle:()=>new Promise(resolve=>setTimeout(resolve,20))};
};
const byNumber=answer=>Object.fromEntries(answer.people.map(person=>[person.number,[person.scheme,person.problem,person.noBank]]));

test('each person is judged as Salary Processing would judge them now: saved line, or the line a visit to the screen would build',async()=>{
 const {db,salary,count,settle}=await fixture();
 // 4410 was entered by Office HR by hand: Non-HPC with a fixed salary and no bank details.
 await db.query("INSERT INTO mis_salary_master(employee_number,employee_name,scheme,skill,fixed_salary,updated_by) VALUES('4410','Saved By Hand','FIX','',31000,'office.hr')");
 // A server that has not read HR Pulse yet does not wait for it: it judges what is saved and says so.
 const first=await salary.masterPeek(PEOPLE,'Majri OC');
 assert.match(first.hrWarning,/being read/);
 assert.deepEqual(byNumber(first),{8812:['NONE',true,false],2602:['NONE',true,false],3301:['NONE',true,false],9999:['NONE',true,false],4410:['FIX',false,true]});
 await settle();
 const peek=await salary.masterPeek(PEOPLE,'Majri OC');
 assert.equal(peek.hrWarning,'');
 // 8812 and 2602 can be built from HR Pulse; 3301 has a scheme there but no skill; 9999 is nowhere: no scheme.
 assert.deepEqual(byNumber(peek),{8812:['HPC',false,false],2602:['FIX',false,true],3301:['HPC',true,true],9999:['NONE',true,false],4410:['FIX',false,true]});
 assert.deepEqual(peek.people.map(person=>person.number),['8812','2602','3301','9999','4410'],'in the order given, numbers as text');
 assert.deepEqual(Object.keys(peek.people[0]).sort(),['noBank','number','problem','scheme'],'a yes or no for each person and nothing else');
 const text=JSON.stringify(peek);assert.ok(!text.includes(ACCOUNT)&&!text.includes(IFSC)&&!text.includes('28000')&&!text.includes('31000'),'no bank detail and no salary figure in the answer');
 assert.deepEqual([await count('mis_salary_master'),await count('mis_salary_master_log')],[1,0],'nothing is written: only the line entered by hand is there');
});

test('nobody asked: nothing read, nothing told',async()=>{
 const {salary,count}=await fixture();
 assert.deepEqual((await salary.masterPeek([],'Majri OC')).people,[]);
 assert.equal(await count('mis_salary_master'),0);
});

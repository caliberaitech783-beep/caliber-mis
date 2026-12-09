// HR Pulse's salary increment arrears in Salary Processing (owner, 9 Dec 2026): an increment approved by the Director in
// HR Pulse › Salary Increment is paid in the Arrear column of its arrear pay month, with its EPF.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {incrementArrearsByNumber,withHrIncrementArrear} from '../shared/salary-hr-increments.mjs';
import {createSalary} from '../server/routes/salary.mjs';
import {createSalaryHrIncrements} from '../server/routes/salary-hr-increments.mjs';

const FEED={month:'2026-11',arrears:[
 {id:'a0000000-0000-4000-8000-000000000001',number:'CMPL8812',no:'INC/26-27/000001',amount:1800,pf:216,arrearFrom:'2026-09-01',effectiveMonth:'2026-11'},
 {id:'a0000000-0000-4000-8000-000000000004',number:'08812',no:'INC/26-27/000004',amount:200.5,pf:24.06,arrearFrom:'2026-10-01',effectiveMonth:'2026-11'},
 {id:'a0000000-0000-4000-8000-000000000002',number:'2602',no:'INC/26-27/000002',amount:0,pf:0},
 {number:'3301',no:'no id: not paid here',amount:700},
 {id:'a0000000-0000-4000-8000-000000000003',number:'',no:'x',amount:500}]};

test('the arrears by number, two increments of one person added; they become the month\'s arrear',()=>{
 const due=incrementArrearsByNumber(FEED);
 assert.deepEqual([...due.keys()],['8812']);
 assert.deepEqual([due.get('8812').amount,due.get('8812').pf,due.get('8812').lines.length],[2000.5,240.06,2]);
 const adjust=withHrIncrementArrear({otherIncome:500},due.get('8812'));
 assert.deepEqual([adjust.otherIncome,adjust.arrear,adjust.arrearEpf],[500,2000.5,240.06]);
 assert.equal(adjust.arrearMonths,'HR Pulse › Salary Increment INC/26-27/000001, INC/26-27/000004');
 // An arrear prepared here for the same month is not paid as well, and the line says so.
 const both=withHrIncrementArrear({arrear:900,arrearEpf:108,arrearMonths:'Oct 2026'},due.get('8812'));
 assert.deepEqual([both.arrear,both.arrearEpf],[2000.5,240.06]);
 assert.match(both.arrearMonths,/arrear prepared here \(Oct 2026\) not paid/);
 assert.deepEqual(withHrIncrementArrear({arrear:900},undefined),{arrear:900});
});

const PEOPLE=[{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator'},{number:'3301',name:'Prakash Rao',designation:'Supervisor'}];
const MASTER=[{employeeId:'CMPL8812',scheme:'FIX',skill:'C',fixedSalary:30000,ptState:'Maharashtra',bankName:'SBI',accountNo:'38200114567',ifsc:'SBIN0010455'},
 {employeeId:'CMPL3301',scheme:'FIX',skill:'D',fixedSalary:60000,ptState:'Maharashtra',bankName:'ICICI Bank',accountNo:'012301508877',ifsc:'ICIC0000123'}];

test('the sheet pays the arrear and its EPF; HR Pulse not answering stops the save',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const now=()=>Date.parse('2026-12-02T06:00:00Z'),hr={down:false,asked:[]};
 const people=PEOPLE.map(p=>({employeeId:'CMPL'+p.number,number:p.number,name:p.name,designation:p.designation,category:'staff',payableDays:30,otDays:0,phWorkedDays:0}));
 const roster={monthLocked:async()=>'locked',siteRoster:async({site,month})=>({site,month,locked:true,lockedAt:'2026-12-01T10:00:00.000Z',salary:people})};
 const claims=[],paidInHr=new Set();
const hrIncrements=createSalaryHrIncrements({now,cacheMs:0,hr:{configured:()=>true,incrementArrears:async month=>{hr.asked.push(month);if(hr.down)throw new Error('HR Pulse did not answer.');return {...FEED,month};},
  claimIncrementArrears:async body=>{claims.push(body);if(hr.claimDown)throw new Error('HR Pulse did not answer.');if(body.action==='release')return {released:1};const refused=body.ids.filter(id=>paidInHr.has(id)).map(id=>({id,number:'8812',reason:'paid in HR Pulse payslip PSL/2026-11/CMPL8812'}));return {taken:refused.length?[]:body.ids,refused};}}});
 const approvers=async()=>[{level:2,scope:'Majri OC',login:'office.hr'},{level:3,scope:'WCL',login:'rhr.wcl'},{level:4,scope:'*',login:'director.one'}];
 const readIndex=async()=>({byNumber:new Map(PEOPLE.map(p=>[p.number,[{...p,master:'Employee master',listed:true,siteKeys:['majri ob']}]]))});
 // A save that breaks after the claim (its notice cannot be queued, so the transaction rolls back).
 const notices={queue:async()=>{if(hr.breakSave)throw new Error('The notice could not be queued.');}};
 const salary=createSalary({pool,roster,approvers,now,readIndex,hrIncrements,notices});
 const office={login:'office.hr',name:'Office HR',administrator:false},at={site:'Majri OC',month:'2026-11',scheme:'FIX'};
 await salary.masterSave({site:'Majri OC',lines:MASTER,user:office});
 const before=await salary.calculate({...at,user:office});
 const line=number=>before.lines.find(l=>l.number===number);
 assert.deepEqual(hr.asked.at(-1),'2026-11');
 assert.equal(line('8812').arrear,2001); // the sheet pays whole rupees
 assert.equal(line('8812').arrearEpf,240);
 assert.equal(line('8812').hrIncrements.length,2);
 assert.match(line('8812').arrearMonths,/HR Pulse › Salary Increment INC\/26-27\/000001/);
 assert.equal(line('3301').arrear,0);
 assert.ok(!('hrIncrements' in line('3301')));
 // The arrear is earned in the month: in gross, and its EPF in the EPF.
 const plain=await createSalary({pool,roster,approvers,now,readIndex}).calculate({...at,user:office});
 const was=plain.lines.find(l=>l.number==='8812');
 assert.equal(Math.round((line('8812').gross-was.gross)*100)/100,2001);
 assert.equal(Math.round((line('8812').epf-was.epf)*100)/100,240);
 assert.deepEqual(before.hrIncrements,{connected:true,problem:'',people:1});
 hr.down=true;
 assert.match((await salary.calculate({...at,user:office})).hrIncrements.problem,/increment arrears of HR Pulse › Salary Increment could not be read/);
 await assert.rejects(salary.save({...at,payDate:'2026-12-02',user:office}),error=>error.status===503&&/Save again in a minute/.test(error.message));
 hr.down=false;
 // HR Pulse not answering the feed takes nothing.
 assert.equal(claims.length,0);
 // Paid once (owner, 9 Dec 2026): saving takes the exact lines it pays in HR Pulse, then frees the sheet's others.
 const ids=['a0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000004'],ref='Majri OC 2026-11 FIX';
 const {calcNo}=await salary.save({...at,payDate:'2026-12-02',user:office});
 assert.ok(calcNo);
 assert.deepEqual(claims.slice(-2),[{action:'claim',calcNo:ref,month:'2026-11',ids},{action:'release',calcNo:ref,month:'2026-11',keep:ids}]);
 // Deleting the sheet frees all of its lines.
 await salary.remove({...at,reason:'Wrong pay date chosen',user:office});
 assert.deepEqual(claims.at(-1),{action:'release',calcNo:ref,month:'2026-11',keep:[]});
 // A line an HR Pulse payslip paid in between refuses the claim (nothing taken) and stops the save.
 paidInHr.add(ids[1]);
 const n=claims.length;
 await assert.rejects(salary.save({...at,payDate:'2026-12-02',user:office}),error=>error.status===409&&/changed in HR Pulse › Salary Increment just now: CMPL8812 .paid in HR Pulse payslip/.test(error.message));
 assert.deepEqual(claims.slice(n).map(c=>c.action),['claim']);
 paidInHr.clear();
 // HR Pulse not answering the claim: nothing is saved.
 hr.claimDown=true;
 await assert.rejects(salary.save({...at,payDate:'2026-12-02',user:office}),error=>error.status===503&&/could not be taken/.test(error.message));
 hr.claimDown=false;
 assert.equal((await salary.calculate({...at,user:office})).saved,null);
 // Taken, then the save fails: with no live sheet, every line it took is freed again.
 hr.breakSave=true;
 let k=claims.length;
 await assert.rejects(salary.save({...at,payDate:'2026-12-02',user:office}),/notice could not be queued/);
 assert.deepEqual(claims.slice(k),[{action:'claim',calcNo:ref,month:'2026-11',ids},{action:'release',calcNo:ref,month:'2026-11',ids}]);
 assert.equal((await salary.calculate({...at,user:office})).saved,null);
 // With a live sheet that pays them, a failed save again frees nothing: the live sheet keeps its lines.
 hr.breakSave=false;
 const live=await salary.save({...at,payDate:'2026-12-02',user:office});
 hr.breakSave=true;
 k=claims.length;
 await assert.rejects(salary.save({...at,payDate:'2026-12-03',user:office}),/notice could not be queued/);
 assert.deepEqual(claims.slice(k).map(c=>c.action),['claim']);
 assert.equal((await salary.calculate({...at,user:office})).saved.calcNo,live.calcNo);
 hr.breakSave=false;
});

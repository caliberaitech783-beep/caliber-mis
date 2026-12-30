// The headcount stop of Salary Processing (owner, 30 Dec 2026): a site's salary sheet is saved only once its headcount is
// passed in HR Pulse › Salary Headcount Reconciliation. The sheet still opens; a site HR Pulse does not reconcile, a month
// before its first month, HR Pulse not connected and the switch off are never stopped.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {headcountSiteCode,headcountLine,headcountStop} from '../shared/salary-hr-headcount.mjs';
import {createSalary} from '../server/routes/salary.mjs';
import {createSalaryHrHeadcount} from '../server/routes/salary-hr-headcount.mjs';

const feed=(status,more={})=>({month:'2026-12',sites:[{code:'WCL-MAJRI',site:'Majri OB',status,needed:true,passed:status==='PASSED',passedBy:status==='PASSED'?'viratsingh':'',...more},{code:'WCL-SASTI',site:'Sasti OB',status:'PASSED',needed:true,passed:true}]});

test('a site is found by its mine; only a needed, not passed site is stopped',()=>{
 assert.deepEqual(['Majri OC','Majri OB','Dudhichua OC','Dudhichua East OC','Gauri Pauni OC (2nd)','Jayant OB','Nagpur Corporate Office',''].map(headcountSiteCode),['WCL-MAJRI','WCL-MAJRI','NCL-DUDW','NCL-DUDE','WCL-GAURI','NCL-JAYANT','','']);
 assert.equal(headcountLine(feed('OPEN'),'Majri OC').status,'OPEN');
 assert.equal(headcountLine(feed('OPEN'),'Nagpur Corporate Office'),null);
 assert.equal(headcountLine({},'Majri OC'),null);
 assert.match(headcountStop(headcountLine(feed('OPEN'),'Majri OC'),'Majri OC','Dec 2026'),/salary of Majri OC for Dec 2026 is stopped.*Site HR has not cleared/);
 assert.match(headcountStop(headcountLine(feed('SENT'),'Majri OC'),'Majri OC','Dec 2026'),/waits for the RHR/);
 assert.equal(headcountStop(headcountLine(feed('PASSED'),'Majri OC'),'Majri OC','Dec 2026'),'');
 assert.equal(headcountStop(headcountLine(feed('OPEN',{needed:false,passed:true}),'Majri OC'),'Majri OC','Nov 2026'),'');
 assert.equal(headcountStop(null,'Nagpur Corporate Office','Dec 2026'),'');
});

test('HR Pulse is asked once for a month within the keep time; not connected or switched off asks nothing',async()=>{
 let asked=0,at=0;
 const hr={configured:()=>true,salaryReconciliation:async()=>{asked++;return feed('OPEN');}};
 const stop=createSalaryHrHeadcount({hr,now:()=>at,cacheMs:20_000});
 assert.equal((await stop.status('Majri OC','2026-12')).status,'OPEN');
 assert.equal((await stop.status('Sasti OC','2026-12')).passed,true);
 assert.equal(asked,1);
 at=21_000;await stop.status('Majri OC','2026-12');assert.equal(asked,2);
 // An office is not asked about.
 assert.equal(await stop.status('Nagpur Corporate Office','2026-12'),null);assert.equal(asked,2);
 assert.equal(await createSalaryHrHeadcount({hr,enabled:()=>false}).status('Majri OC','2026-12'),null);
 assert.equal(await createSalaryHrHeadcount({hr:{configured:()=>false}}).status('Majri OC','2026-12'),null);
 assert.equal(asked,2);
});

const PEOPLE=[{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator'}];
const MASTER=[{employeeId:'CMPL8812',scheme:'FIX',skill:'C',fixedSalary:30000,ptState:'Maharashtra',bankName:'SBI',accountNo:'38200114567',ifsc:'SBIN0010455'}];

test('the sheet opens but is not saved until the RHR has passed the site; HR Pulse not answering makes the save wait',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const now=()=>Date.parse('2027-01-04T06:00:00Z'),hr={status:'OPEN',down:false,asked:[]};
 const people=PEOPLE.map(p=>({employeeId:'CMPL'+p.number,number:p.number,name:p.name,designation:p.designation,category:'staff',payableDays:31,otDays:0,phWorkedDays:0}));
 const roster={monthLocked:async()=>'locked',siteRoster:async({site,month})=>({site,month,locked:true,lockedAt:'2027-01-02T10:00:00.000Z',salary:people})};
 const hrHeadcount=createSalaryHrHeadcount({now,cacheMs:0,enabled:()=>true,hr:{configured:()=>true,salaryReconciliation:async month=>{hr.asked.push(month);if(hr.down)throw new Error('HR did not answer.');return {...feed(hr.status),month};}}});
 const approvers=async()=>[{level:2,scope:'Majri OC',login:'office.hr'},{level:3,scope:'WCL',login:'rhr.wcl'},{level:4,scope:'*',login:'director.one'}];
 const readIndex=async()=>({byNumber:new Map(PEOPLE.map(p=>[p.number,[{...p,master:'Employee master',listed:true,siteKeys:['majri ob']}]]))});
 const salary=createSalary({pool,roster,approvers,now,readIndex,hrHeadcount});
 const office={login:'office.hr',name:'Office HR',administrator:false},at={site:'Majri OC',month:'2026-12',scheme:'FIX'};
 await salary.masterSave({site:'Majri OC',lines:MASTER,user:office});
 // The sheet is worked out and says why it cannot be saved.
 const sheet=await salary.calculate({...at,user:office});
 assert.equal(sheet.lines.length,1);
 assert.match(sheet.hrHeadcount.stop,/is stopped: its headcount is not reconciled in HR Pulse › Payroll Management › Salary Headcount Reconciliation/);
 assert.deepEqual(hr.asked,['2026-12']);
 assert.match((await salary.readiness({site:'Majri OC',month:'2026-12',user:office})).hrHeadcount.stop,/is stopped/);
 await assert.rejects(salary.save({...at,payDate:'2027-01-04',user:office}),error=>error.status===409&&/headcount is not reconciled/.test(error.message));
 hr.status='SENT';
 await assert.rejects(salary.save({...at,payDate:'2027-01-04',user:office}),error=>error.status===409&&/waits for the RHR/.test(error.message));
 // HR Pulse not answering: the save waits, it is not let through.
 hr.down=true;
 assert.match((await salary.calculate({...at,user:office})).hrHeadcount.problem,/could not be read/);
 await assert.rejects(salary.save({...at,payDate:'2027-01-04',user:office}),error=>error.status===503&&/Save again in a minute/.test(error.message));
 hr.down=false;hr.status='PASSED';
 const saved=await salary.save({...at,payDate:'2027-01-04',user:office});
 assert.match(saved.calcNo,/^SC-/);
 // Without the connection nothing is stopped, as before.
 const plain=await createSalary({pool,roster,approvers,now,readIndex}).calculate({...at,user:office});
 assert.deepEqual(plain.hrHeadcount,{connected:false,problem:'',stop:'',status:''});
});

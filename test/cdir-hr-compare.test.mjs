// C-Dir against HR Pulse: the comparison that changes nothing (owner, 5 Dec 2026). Made-up people.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {compareCdirWithHr,hrSide,CDIR_HR_FIELDS,ONLY_CDIR_REASONS} from '../shared/cdir-hr-compare.mjs';
import {readCdirHrCompare,CDIR_COMPARE_MASTER_SQL} from '../server/routes/cdir-hr-compare.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

const hr=(id,name,more={})=>({caliberId:'CMPL'+id,caliberCode:'CMLL'+id,name,site:'Sasti OC',currentDepartmentName:'MINING',currentDesignationName:'SUPERVISOR',hrCategory:'STAFF',hrReportingTo:'A BOSS',hrContact:'9876543210',hrListed:true,hrLeft:false,...more});
const cd=(id,name,more={})=>({empId:id?'CMLL'+id:'',name,site:'SASTI OB',category:'STAFF',designation:'Supervisor',department:'Mining',reportingTo:'a boss',status:'ACTIVE',...more});
const master=[hr(101,'RAVI KUMAR'),hr(102,'SUNIL  DAS',{currentDesignationName:'SR SUPERVISOR',hrReportingTo:'',hrContact:''}),hr(103,'LEFT MAN',{hrLeft:true}),
 {caliberId:'CMPL104',name:'OLD ERP MAN',site:'Sasti OC',status:'Active',hrListed:false},{caliberId:'CMPL105',name:'NEVER TOUCHED',site:'Lalpeth OC'},
 hr(106,'ONLY HR ONE',{hrCategory:'DRIVER'}),hr(107,'ONLY HR TWO',{hrCategory:'DRIVER',site:'Majri OC'}),hr(108,'GONE IN CDIR')];
const employees=[cd(101,'Ravi Kumar'),cd(102,'Sunil Das'),cd(103,'Left Man'),cd(104,'Old Erp Man'),cd(105,'Never Touched'),cd(999,'Nobody Known'),cd('', 'No Id Man'),
 cd('', '', {status:'VACANT'}),cd(108,'Gone In Cdir',{status:'RESIGNED'}),cd(110,'Resigned Both',{status:'RESIGNED'})];
const contacts=[{empId:'CMPL101',name:'RAVI KUMAR',contact:'+91 98765 43210'},{empId:'CMPL102',name:'SUNIL DAS',contact:'9000000002'}];

test('a person is found by the number of the Employee ID and each lands in one group',()=>{
 const out=compareCdirWithHr({employees,contacts,master});
 assert.deepEqual(out.matched.map(p=>p.empId),['CMLL101'],'capitals, spaces, the site alias and +91 make no difference');
 assert.deepEqual(out.different.map(p=>p.empId),['CMLL102','CMLL108']);
 const sunil=out.different[0].differences;
 assert.deepEqual(sunil.map(d=>[d.field,d.hrBlank]),[['designation',false],['reportingTo',true],['mobile',true]]);
 assert.deepEqual(out.different[1].differences,[{field:'status',label:'Status',cdir:'RESIGNED',hr:'Working',hrBlank:false}]);
 assert.deepEqual(out.onlyCdir.map(p=>[p.name,p.why]),[['Left Man',ONLY_CDIR_REASONS.left],['Old Erp Man',ONLY_CDIR_REASONS.notListed],['Never Touched',ONLY_CDIR_REASONS.notListed],
  ['Nobody Known',ONLY_CDIR_REASONS.notInMaster],['No Id Man',ONLY_CDIR_REASONS.noId]]);
 assert.deepEqual(out.onlyHr.map(p=>p.empId),['CMPL106','CMPL107'],'a person HR Pulse marks LEFT or does not list is not "only in HR Pulse"');
 const s=out.summary;
 assert.deepEqual([s.cdirLines,s.cdirPeople,s.hrPeople,s.matched,s.different,s.onlyCdir,s.onlyHr,s.vacant,s.resigned],[10,7,5,1,2,5,2,1,2]);
 assert.deepEqual(s.onlyHrByCategory,{DRIVER:2});
 assert.deepEqual(out.fields.designation,{different:1,hrBlank:0});
 assert.deepEqual(out.fields.mobile,{different:0,hrBlank:1});
 assert.deepEqual(out.sites.map(l=>[l.site,l.matched,l.different,l.onlyCdir,l.onlyHr,l.vacant,l.resigned]),[['Majri OC',0,0,0,1,0,0],['SASTI OB',1,2,5,0,1,2],['Sasti OC',0,0,0,1,0,0]]);
});

test('the same Emp ID on two C-Dir lines is counted, and nothing of the old ERP is read',()=>{
 const out=compareCdirWithHr({employees:[cd(101,'Ravi Kumar'),cd(101,'Ravi Kumar',{site:'Majri OC'})],contacts,master});
 assert.equal(out.summary.repeatedIds,1);
 assert.deepEqual(out.different.map(p=>p.differences.map(d=>d.field)),[['site']]);
 assert.deepEqual(hrSide({name:'X',dateOfJoining:'2002-01-01',employeeCode:'E1'}),{name:'X',site:'',department:'',designation:'',category:'',reportingTo:'',mobile:''});
 assert.equal(CDIR_HR_FIELDS.length,7);
 for(const file of ['../shared/cdir-hr-compare.mjs','../server/routes/cdir-hr-compare.mjs','../src/cdir-hr-compare.jsx']){
  const code=readFileSync(new URL(file,import.meta.url),'utf8').split('\n').filter(line=>!line.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(code,/ERP Employee master|erp-employee|employeeCode|dateOfJoining/,file+' reads nothing of the old ERP');
  assert.doesNotMatch(code,/method:\s*'(POST|PUT|DELETE)'|INSERT |UPDATE |DELETE /,file+' changes nothing');
 }
});

test('the read: from the masters as stored, administrators only, open to an MIS login that has Employee Master',async()=>{
 const db=new PGlite();
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT NOT NULL,record_data JSONB NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
 const put=(name,list)=>Promise.all(list.map(record=>db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2::jsonb)',[name,JSON.stringify(record)])));
 await put('Employee master',master);await put('C-Dir Employee master',employees);await put('C-Dir Contact master',contacts);
 await put('ERP Employee master',[hr(999,'NOBODY KNOWN')]);
 const out=await readCdirHrCompare(db);
 assert.deepEqual([out.summary.matched,out.summary.different,out.summary.onlyCdir,out.summary.onlyHr],[1,2,5,2]);
 assert.equal(out.onlyCdir.find(p=>p.name==='Nobody Known').why,ONLY_CDIR_REASONS.notInMaster,'a line of the old ERP list does not count');
 assert.match(out.at,/^\d{4}-\d\d-\d\dT/);
 assert.match(CDIR_COMPARE_MASTER_SQL,/master_name='Employee master'/);
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(server,/registerCdirHrCompare\(app,\{pool,requireSession,requireAdministrator\}\);\nregisterEmployeeMaster\(/);
 const session=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages,misMobileAccess:[]}});
 const ask=(method='GET')=>({path:'/api/employee-master/cdir-compare',method});
 assert.equal(misRequestAllowed(session(['Employee master']),ask()),true);
 assert.equal(misRequestAllowed(session(['Reports']),ask()),false);
 await db.close();
});

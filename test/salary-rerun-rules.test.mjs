import test from 'node:test';
import assert from 'node:assert/strict';
import {personChanges,schemeAction,siteDecision,leftOffSheets,namedPeople,rerunOtpText,rerunResultCaption,rerunResultFileName,rerunSignatureInput,RERUN_OTP_LOGINS,RERUN_REASON_MIN,RERUN_PREVIEW_MINUTES} from '../shared/salary-rerun.mjs';

test('constants',()=>{
 assert.equal(RERUN_REASON_MIN,10);assert.equal(RERUN_PREVIEW_MINUTES,30);assert.deepEqual([...RERUN_OTP_LOGINS],['mohitchadda','manishchadda']);
});
test('personChanges: changed, added, removed',()=>{
 const out=personChanges([{number:'8812',name:'Ramesh',otDays:0,toPay:30000},{number:'1721',name:'Gopal',toPay:20000}],[{number:'8812',name:'Ramesh',otDays:3,toPay:33000},{number:'2602',name:'Anita',toPay:25000}]);
 assert.deepEqual(out.map(p=>[p.number,p.change]),[['2602','added'],['1721','removed'],['8812','changed']]);
 assert.deepEqual(out.find(p=>p.number==='8812').fields,[{field:'otDays',from:0,to:3},{field:'toPay',from:30000,to:33000}]);
 assert.deepEqual(out.find(p=>p.number==='2602').fields,[{field:'toPay',from:null,to:25000}]);
});
test('personChanges: under half a paisa is no change',()=>{
 assert.deepEqual(personChanges([{number:'1',name:'A',toPay:30000}],[{number:'1',name:'A',toPay:30000.004}]),[]);
});
const lines=[{number:'1',name:'A',toPay:100}],moved=[{number:'1',name:'A',toPay:120}];
test('schemeAction',()=>{
 assert.equal(schemeAction({run:null,newLines:moved,problems:0,hrLoansProblem:''}).action,'none');
 const s=schemeAction({run:{status:'saved',calcNo:'SC-1',lines},newLines:moved,problems:2,hrLoansProblem:''});
 assert.equal(s.action,'stop');assert.match(s.reason,/2 employees .* salary master/);
 assert.equal(schemeAction({run:{status:'saved',calcNo:'SC-1',lines},newLines:moved,problems:0,hrLoansProblem:'HR Pulse did not answer'}).action,'stop');
 assert.equal(schemeAction({run:{status:'saved',calcNo:'SC-1',lines},newLines:[],problems:0,hrLoansProblem:''}).action,'stop');
 assert.equal(schemeAction({run:{status:'saved',calcNo:'SC-1',lines},newLines:lines,problems:0,hrLoansProblem:''}).action,'keep');
 const a=schemeAction({run:{status:'approved',calcNo:'SC-1',lines},newLines:moved,problems:0,hrLoansProblem:''});
 assert.equal(a.action,'replace');assert.equal(a.takeBack,true);
 assert.equal(schemeAction({run:{status:'rhr_passed',calcNo:'SC-1',lines},newLines:moved,problems:0,hrLoansProblem:''}).takeBack,false);
});
test('siteDecision order',()=>{
 const base={locked:true,refusal:'',exported:'',combined:'',rosterChanged:false,schemes:[{scheme:'HPC',action:'keep'}]};
 assert.equal(siteDecision({...base,locked:false}).action,'not-locked');
 const e=siteDecision({...base,exported:'BF-0004'});assert.equal(e.action,'skip');assert.match(e.reason,/BF-0004/);
 const c=siteDecision({...base,combined:'SC-0002'});assert.equal(c.action,'skip');assert.match(c.reason,/Delete the combined sheet/);
 assert.equal(siteDecision({...base,refusal:'Roster 2 has a miss punch'}).action,'skip');
 const s=siteDecision({...base,schemes:[{scheme:'FIX',action:'stop',reason:'no usable salary master line'}]});
 assert.equal(s.action,'skip');assert.match(s.reason,/Non-HPC \(Fixed\): no usable/);
 assert.equal(siteDecision(base).action,'no-change');
 assert.equal(siteDecision({...base,schemes:[{scheme:'HPC',action:'none'}]}).action,'no-change');
 assert.equal(siteDecision({...base,rosterChanged:true,schemes:[{scheme:'HPC',action:'none'}]}).action,'rerun');
 assert.equal(siteDecision({...base,schemes:[{scheme:'HPC',action:'replace'}]}).action,'rerun');
});
test('OTP text and result caption',()=>{
 const t=rerunOtpText({month:'Nov 2026',sites:['Majri OC','Sasti OC'],people:412,difference:-1500,requestedBy:'Mohit',reason:'Rules changed on 5 Dec',otp:'123456',minutes:10});
 for(const s of ['Re-run salary','Nov 2026','Majri OC','Sasti OC','412 people','123456','10 minutes','Rules changed on 5 Dec'])assert.ok(t.includes(s),s);
 assert.ok(rerunOtpText({month:'2026-11',sites:['A'],people:1,difference:0,requestedBy:'M',reason:'r',otp:'1'}).includes('November 2026'));
 const d=rerunOtpText({month:'2026-11',sites:['A'],people:1,difference:0,requestedBy:'M',reason:'r',otp:'1'});
 assert.ok(d.includes('Valid 10 minutes'));assert.ok(d.includes('1 person changes'));
 const record={month:'2026-11',sites:['Majri OC'],people:3,difference:10,askedBy:'Mohit',sanctionedAt:'2026-12-05T01:34:00Z',sanctionedBy:'Mohit Chadda'};
 assert.ok(rerunResultCaption(record).endsWith('For information: the work is done.'));
 assert.equal(rerunResultFileName(record),'Salary-re-run-2026-11-2026-12-05-0704.pdf');
});
test('the signature of a site: the old lock, each live run and each scheme\'s new figures, the same whatever the order or the time format',()=>{
 const sheets={HPC:[{number:'4404',name:'X',otDays:1,toPay:100,gross:90}],FIX:[{number:'2602',name:'A',toPay:200}]};
 const one=rerunSignatureInput({lockedAt:'2026-12-01T10:00:00.000Z',runs:[{scheme:'FIX',calc_no:'SC-0002',status:'saved'},{scheme:'HPC',calc_no:'SC-0001',status:'approved'}],sheets});
 assert.deepEqual(one.runs,[['FIX','SC-0002','saved'],['HPC','SC-0001','approved']]);
 assert.equal(one.oldLockedAt,'2026-12-01T10:00:00.000Z');
 assert.equal(one.lines.HPC[0][0],'4404');assert.equal(one.lines.HPC[0].length,1+15);
 const two=rerunSignatureInput({lockedAt:new Date('2026-12-01T10:00:00Z'),runs:[{scheme:'HPC',calc_no:'SC-0001',status:'approved'},{scheme:'FIX',calc_no:'SC-0002',status:'saved'}],sheets:{FIX:sheets.FIX,HPC:sheets.HPC}});
 assert.equal(JSON.stringify(two),JSON.stringify(one));
 const moved=rerunSignatureInput({lockedAt:'2026-12-01T10:00:00.000Z',runs:[],sheets:{...sheets,FIX:[{number:'2602',name:'A',toPay:201}]}});
 assert.notEqual(JSON.stringify(moved.lines),JSON.stringify(one.lines));
});

// C2: nobody on an old live sheet with payable days is left on no new sheet; a hold never loses its person to another scheme.
test('leftOffSheets: a mover to a scheme with no saved sheet, a scheme no longer set, a held mover; a mover between two saved sheets is fine',()=>{
 const p=(number,name)=>({number,employeeId:'CMPL'+number,name});
 const runs=[{scheme:'FIX',lines:[p('1','Asha'),p('2','Bala'),p('3','Chand'),p('4','Dev'),p('9','Idle')]},{scheme:'HPC',lines:[p('5','Esha')]}];
 const sheets={FIX:{lines:[p('1','Asha'),p('5','Esha')],noScheme:[p('3','Chand')]},HPC:{lines:[p('2','Bala')],noScheme:[p('3','Chand')]},SITE:{lines:[p('4','Dev')],noScheme:[p('3','Chand')]}};
 const out=leftOffSheets({runs,sheets,holds:[{scheme:'HPC',employee_number:'5'},{scheme:'FIX',employee_number:'1'},{scheme:'FIX',employee_number:'4'}]});
 assert.deepEqual(out.orphans,[{employeeId:'CMPL3',name:'Chand',why:'scheme not set'},{employeeId:'CMPL4',name:'Dev',why:'now Site Staff, no sheet saved for that scheme'}]);
 assert.deepEqual(out.held,[{employeeId:'CMPL5',name:'Esha'}],'2 moved between two saved sheets with no hold; 9 has no payable days; 4 is an orphan already');
 assert.deepEqual(leftOffSheets({runs,sheets:{FIX:{lines:runs[0].lines},HPC:{lines:runs[1].lines}},holds:[{scheme:'FIX',employee_number:'1'}]}),{orphans:[],held:[]});
});
test('leftOffSheets: a mover whose new master line has a problem, to a scheme with no saved sheet, is named too',()=>{
 const p=(number,name)=>({number,employeeId:'CMPL'+number,name});
 const out=leftOffSheets({runs:[{scheme:'HPC',lines:[p('1','Asha'),p('2','Bala')]}],sheets:{HPC:{lines:[p('2','Bala')]},FIX:{lines:[],problems:[p('1','Asha')]}},holds:[]});
 assert.deepEqual(out.orphans,[{employeeId:'CMPL1',name:'Asha',why:'now Non-HPC (Fixed), no sheet saved for that scheme'}]);
});
test('personChanges: To pay is compared even when the old line never carried it',()=>{
 const out=personChanges([{number:'1',employeeId:'CMPL1',name:'Asha'}],[{number:'1',employeeId:'CMPL1',name:'Asha',toPay:100}]);
 assert.equal(out.length,1);
});
test('namedPeople: the first five, then "and N more"',()=>{
 const list=[1,2,3,4,5,6,7].map(n=>({employeeId:'CMPL'+n,name:'P'+n,why:'scheme not set'}));
 assert.equal(namedPeople(list.slice(0,2)),'CMPL1 P1 (scheme not set), CMPL2 P2 (scheme not set)');
 assert.equal(namedPeople(list.map(({why,...x})=>x)),'CMPL1 P1, CMPL2 P2, CMPL3 P3, CMPL4 P4, CMPL5 P5 and 2 more');
});
test('siteDecision: people left on no sheet, or a held salary that moves scheme, stop the site and are named',()=>{
 const schemes=[{scheme:'FIX',action:'replace'}];
 const orphan=siteDecision({locked:true,rosterChanged:true,schemes,orphans:[{employeeId:'CMPL00001',name:'Ramesh Kumar',why:'now Site Staff, no sheet saved for that scheme'}]});
 assert.deepEqual([orphan.action,orphan.reason],['skip','Would be left on no sheet: CMPL00001 Ramesh Kumar (now Site Staff, no sheet saved for that scheme). Save that scheme\'s sheet or correct the scheme in HR Pulse, then preview again.']);
 const held=siteDecision({locked:true,rosterChanged:true,schemes,held:[{employeeId:'CMPL2',name:'Bala'}]});
 assert.deepEqual([held.action,held.reason],['skip','Held salary: CMPL2 Bala moves scheme. Release or re-enter the hold after the move.']);
 assert.match(siteDecision({locked:true,schemes,held:[{employeeId:'CMPL2',name:'Bala'},{employeeId:'CMPL3',name:'Chand'}]}).reason,/^Held salary: CMPL2 Bala, CMPL3 Chand move scheme\./);
 assert.equal(siteDecision({locked:true,schemes:[{scheme:'FIX',action:'stop',reason:'x'}],orphans:[{employeeId:'A',name:'B',why:'scheme not set'}]}).reason,'Non-HPC (Fixed): x','a scheme that cannot be worked out is said first');
});
// I3: a sheet saved before a figure existed does not read as changed.
test('personChanges: a figure missing on the old line is not counted; missing on the new line while the old has it is',()=>{
 const old=[{number:'1',name:'Asha',payableDays:30,toPay:1000}],now=[{number:'1',name:'Asha',payableDays:30,phDays:0,toPay:1000}];
 assert.deepEqual(personChanges(old,now),[]);
 assert.deepEqual(personChanges([{...old[0],phDays:null}],now),[]);
 assert.equal(schemeAction({run:{calcNo:'SC-1',status:'approved',lines:old},newLines:now}).action,'keep','an unchanged approved sheet is not taken back');
 assert.deepEqual(personChanges(now,old).map(c=>c.fields),[[{field:'phDays',from:0,to:null}]]);
 assert.deepEqual(personChanges(old,[{...now[0],phDays:2,toPay:1200}]).map(c=>c.fields),[[{field:'toPay',from:1000,to:1200}]],'only the figures both lines carry');
});
test('the trail names the re-run\'s take-back in its own words, and every reader of a reopening counts it',async()=>{
 const {TRAIL}=await import('../shared/salary-approval.mjs');
 assert.equal(TRAIL['re-run-reopened'],'Approved sheet taken back by the re-run of the month\'s salary (OTP of Mohit / Manish Chadda)');
 assert.equal(TRAIL.reopened,'Approved sheet opened again with a Director\'s OTP');
 const {SALARY_EXCEPTION_ACTIONS,monthExceptions}=await import('../shared/payroll-exceptions.mjs');
 assert.ok(SALARY_EXCEPTION_ACTIONS.includes('re-run-reopened'));
 const lines=monthExceptions({salaryTrail:[{siteKey:'majri ob',calcNo:'SC-0001',action:'re-run-reopened',by:'Office HR',at:'2026-12-02T06:00:00Z',remark:'x'}]});
 assert.deepEqual(lines.map(l=>[l.kind,l.what]),[[12,'Approved sheet taken back by the re-run of the month\'s salary (OTP of Mohit / Manish Chadda) · SC-0001']]);
 const read=file=>import('node:fs').then(fs=>fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'));
 assert.ok((await read('shared/payroll-steps.mjs')).includes("new Set(['sent-back','reopened','re-run-reopened'])"));
 assert.ok((await read('server/routes/payroll-dashboard.mjs')).includes("'reopened','re-run-reopened']"));
 assert.ok((await read('server/routes/salary-approval.mjs')).includes("action:'re-run-reopened',role:'Re-run OTP'"));
});

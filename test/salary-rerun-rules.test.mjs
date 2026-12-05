import test from 'node:test';
import assert from 'node:assert/strict';
import {personChanges,schemeAction,siteDecision,rerunOtpText,rerunResultCaption,rerunResultFileName,rerunSignatureInput,RERUN_OTP_LOGINS,RERUN_REASON_MIN,RERUN_PREVIEW_MINUTES} from '../shared/salary-rerun.mjs';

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

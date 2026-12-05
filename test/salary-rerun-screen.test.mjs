// Re-run salary for the month with one OTP (owner, 5 Dec 2026): the screens. Salary Processing carries the button and the
// panel (src/salary-rerun.jsx: preview, OTP to Mohit / Manish Chadda, the run and its result); a locked Final Attendance
// Roster lists the fixes waiting for the re-run and still offers them. Source checks, as test/salary-approval.test.mjs does.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');

test('Salary Processing has the Re-run salary for the month button and mounts the panel',()=>{
 const page=source('src/salary-processing.jsx');
 assert.ok(page.includes('<SalaryRerun '),'the panel is mounted');
 assert.ok(page.includes('Re-run salary for the month'),'the button');
 assert.ok(page.includes("import SalaryRerun from './salary-rerun.jsx'"));
});

test('the panel previews, asks the OTP of Mohit / Manish Chadda, runs and names later months',()=>{
 const panel=source('src/salary-rerun.jsx');
 for(const text of ['Preview re-run','Send OTP to Mohit / Manish Chadda','/api/salary/rerun/preview','/api/salary/rerun/otp/verify','re-run it next'])assert.ok(panel.includes(text),text);
 assert.ok(panel.includes('/api/salary/rerun?month='),'reads the month\'s re-run once on opening');
 assert.ok(panel.includes('/api/salary/rerun/otp\''),'asks for the OTP');
 assert.ok(panel.includes('The preview is more than {previewMinutes} minutes old. Preview again.'),'the minutes come from the answer or the one constant');
 assert.ok(!/30 minutes/.test(panel),'no typed 30 minutes');
 assert.ok(panel.includes('const previewMinutes=data?.previewMinutes||RERUN_PREVIEW_MINUTES'));
 assert.match(panel,/\['previewing','running'\]\.includes/,'polls only while previewing or running');
 for(const step of ['Step 1 · Re-run · Sites','Step 2 · Re-run · People of','Step 3 · Re-run · What the re-run cannot fix'])assert.ok(panel.includes(step),step);
 assert.ok(!/console\.log/.test(panel),'never logs');
});

test('one tone helper colours both tables; a site not re-run shows its saved pay; the PDF note stops promising',()=>{
 const panel=source('src/salary-rerun.jsx');
 assert.ok(panel.includes('const tone=key=>'),'the tone helper');
 assert.equal((panel.match(/className=\{tone\(r\.(action|outcome)\)\}/g)||[]).length,2,'both tables use it');
 assert.ok(!/fr-state '\+\(r\./.test(panel),'no second colour mapping');
 assert.match(panel,/skipped:'cr-said-bad'/,'skipped is red');
 assert.match(panel,/failed:'cr-said-bad'/,'failed is red');
 for(const text of ['Not applied:','Check Telegram for the result PDF.','This OTP has expired. Send a new OTP.','these changes are NOT applied'])assert.ok(panel.includes(text),text);
 assert.ok(panel.includes('data?.id&&data.requestedBy&&'),'the who line waits for requestedBy');
});

test('a locked Final Attendance Roster lists Waiting for re-run and offers the fixes that wait',()=>{
 const page=source('src/final-roster.jsx');
 assert.ok(page.includes('waitingHeading((roster.waiting||[]).length,roster.waitingPaid)'),'Waiting for re-run (N), or Not re-run before the bank file (N)');
 assert.ok(page.includes('They were not re-run before the bank file of this month went to the bank, so they are NOT in the pay of this month.'));
 assert.ok(page.includes('The change is saved now and reaches pay only when Mohit / Manish Chadda re-run the month\'s salary with an OTP.'));
 assert.ok(page.includes('In a month locked for salary the holiday waits for the re-run of the month\'s salary.'));
 assert.ok(!page.includes('Nothing changes in a month that is locked for salary.'));
 assert.ok(!page.includes('{staff&&!locked&&single.length>0&&'),'the single-punch form is offered on a locked roster');
 assert.ok(page.includes('{STAFF_OT_PAID&&staff&&!locked&&'),'staff OT stays closed on a locked roster');
});

test('final fix wave: the OTP box stays while a sent OTP is valid, the result names later months and sites not reached, a stopped run says its PDF, the red badge has a night colour',()=>{
 const panel=source('src/salary-rerun.jsx');
 assert.ok(panel.includes('const otpLive=Boolean(freshOtp)&&!otpExpired'));
 assert.ok(panel.includes(':!data.previewFresh&&!otpLive?'),'an old preview hides the box only when no sent OTP is still valid');
 assert.ok(panel.includes('{data.previewFresh&&<button type="button" disabled={Boolean(busy)} onClick={()=>void send("otp"'),'a new OTP is offered only on a fresh preview');
 assert.ok(panel.includes("r.outcome==='done'?laterMonthsNote(r.laterMonths):''"),'Step 4 names the later months to re-run next');
 assert.ok(panel.includes("'not-reached':'Not reached'"));
 assert.ok(panel.includes("data.status==='stopped'&&(data.result.pdfSentTo||data.result.pdfError)"),'a stopped run that sent a PDF says so');
 assert.ok(source('src/caliber-recheck.css').includes(':root[data-theme="dark"] .caliber-recheck .fr-state.cr-said-bad{background:#4a1616;color:#ffd0d0}'));
});

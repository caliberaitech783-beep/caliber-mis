// Payroll Dashboard, the screens of the drill-down and of Sr 3 · Exceptions (owner, 3 Dec 2026: "give me drill down
// option till the end and give me all the details step wise and also give me a note serial no wise where are we
// making some exceptions"). The reads are in test/payroll-drill-routes.test.mjs, the words in test/payroll-exceptions.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {PAYROLL_PANELS,monthChoices,defaultMonth,siteLine,dayBoxes} from '../shared/payroll-dashboard.mjs';
import {EXCEPTION_GROUPS,exceptionCounts,exceptionTotal} from '../shared/payroll-exceptions.mjs';
import {monthLabel} from '../shared/final-roster.mjs';
import {istTime} from '../shared/attendance-approval.mjs';

const read=file=>fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
const h=React.createElement;
// A screen file without its imports, given what it imports by name.
async function load(file,given,wanted){
 const source=read(file).replace(/^import .*;\r?\n/gm,'').replace(/^export default /gm,'').replace(/^export /gm,'');
 const {code}=await transformWithOxc(source,file.split('/').at(-1),{jsx:{runtime:'classic'}});
 return new Function(...Object.keys(given),`${code};return {${wanted}};`)(...Object.values(given));
}
const hooks={React,useEffect,useMemo,useRef,useState};
const daySteps=()=>load('src/payroll-day-steps.jsx',{...hooks,istTime},'DayStepsView,DaySteps,payrollReader');
const DayStepsStandIn=props=>h('div',{'data-day-steps':[props.site,props.date,'from Step '+props.first,'refresh '+props.refresh].join(' | ')});
const exceptions=()=>load('src/payroll-exceptions.jsx',{...hooks,monthLabel,istTime,DaySteps:DayStepsStandIn,payrollReader:()=>async()=>({})},'ExceptionsView,ExceptionsPanel,lineId');
const dashboard=()=>load('src/payroll-dashboard.jsx',{...hooks,PAYROLL_PANELS,monthChoices,defaultMonth,monthLabel,istTime,SalaryTracker:()=>null,DaySteps:DayStepsStandIn,ExceptionsPanel:props=>h('div',{'data-exceptions':props.month+' | on screen: '+props.active}),MoreSteps:()=>null,PersonDays:()=>null,MORE_LISTS:['roster','sheets','people','with-scheme']},'SalaryStatusView,PayrollDashboard');
// A plain table in place of the shared report step: its title, its words, its headings and every line.
const Section=({title,description,rows,columns,rowKey,rowClassName,isTotalRow,onRowClick,emptyMessage})=>h('section',{'data-title':title},h('h2',null,title),h('p',{className:'words'},description),
 rows.length?h('table',null,h('thead',null,h('tr',null,columns.map(c=>h('th',{key:c.key},c.label)))),
  h('tbody',null,rows.map(row=>h('tr',{key:rowKey(row),'data-press':onRowClick?'yes':undefined,className:[rowClassName?.(row)||'',isTotalRow?.(row)?'is-total':''].join(' ').trim()||undefined},columns.map(c=>h('td',{key:c.key},c.render?c.render(row):c.value(row))))))):h('p',{className:'empty'},emptyMessage));
const text=html=>html.replace(/<[^>]+>/g,' ').replace(/&#x27;/g,"'").replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
const cells=(html,row)=>[...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)].map(m=>[...m[1].matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/gs)].map(c=>text(c[1])))[row];
const step=(html,title)=>{const from=html.indexOf('data-title="'+title);assert.ok(from>=0,title);const end=html.indexOf('</section>',from);return html.slice(from,end);};
const titles=html=>[...html.matchAll(/data-title="([^"]+)"/g)].map(m=>m[1]);

const at=(day,hour,minute=0)=>new Date(Date.UTC(2026,10,day,hour,minute)-330*60000).toISOString();
const month='2026-11',range={from:'2026-11-01',until:'2026-11-20'};
const approved=(level,day,hour,name)=>({level,action:'approved',name,at:at(day,hour),source:'Telegram'});
const straight=[approved(1,28,10,'SITE HR'),approved(2,28,12,'OFFICE HR'),approved(3,29,9,'RHR ONE'),approved(4,29,18,'DIRECTOR ONE')];
const reopened=[...straight,{level:5,action:'unlocked',name:'OFFICE HR',at:at(29,19),source:'OTP from a Director',reason:'wrong driver on a card'},{level:1,action:'batch_reopened',at:at(29,19,10)},{level:1,action:'batches_changed',at:at(29,19,40)},...straight];
const locked=(number,more={})=>({siteKey:'majri ob',date:`2026-11-${String(number).padStart(2,'0')}`,level:5,status:'locked',batches:3,open:0,shifts:['Shift B','Shift A','Shift C'],noWork:null,trail:straight,lockedAt:at(29,18),...more});
const days=[locked(8,{trail:reopened,lockedAt:at(30,11)}),locked(9,{batches:1,shifts:['Shift A']}),locked(15,{batches:0,shifts:[],noWork:{reason:'rain'},trail:[{level:1,action:'no_work_marked',name:'SITE HR',at:at(28,8),source:'MIS',reason:'rain'},...straight]})];
const majri=siteLine({site:'Majri OC',siteKey:'majri ob',month,...range,days,master:{lines:[],missing:0,noBank:0}});
const data={month,monthLabel:'November 2026',asOf:'2026-12-03T05:00:00Z',window:{...range,daysInMonth:30,daysInWindow:20},hrWarning:'',sites:[majri],total:null};
const boxes=dayBoxes({month,...range,days,registerDays:new Set(['majri ob|2026-11-08'])});

test('Step 2 · Days: a date says what it holds, and pressing it opens its steps under Step 2',async()=>{
 const {SalaryStatusView}=await dashboard(),pick={site:'Majri OC',siteKey:'majri ob',list:'days'};
 const draw=props=>renderToStaticMarkup(h(SalaryStatusView,{ReportSection:Section,month,data,pick,detail:{boxes,holders:[],registerRead:true},onOpen(){},onRefresh(){},...props}));
 let html=draw({}),table=step(html,'Step 2 · Days of Majri OC · November 2026');
 assert.deepEqual(cells(table,0),['Date','Day','Stands at','Who can approve','Batches','Locked on','Locked by','Counted in attendance','Done differently']);
 assert.deepEqual(cells(table,8),['08-11-26','Sun','Locked','','3 · Shift A, Shift B, Shift C','30-11 11:00','DIRECTOR ONE','Yes','Reopened by OTP once']);
 assert.deepEqual(cells(table,9),['09-11-26','Mon','Locked','','1 · Shift A','29-11 18:00','DIRECTOR ONE','No: its shifts do not make the whole day','']);
 assert.deepEqual(cells(table,15),['15-11-26','Sun','Locked · No work at site','','','29-11 18:00','DIRECTOR ONE','No work at site','No work at site']);
 assert.deepEqual(cells(table,21),['21-11-26','Sat','Outside the approval window','','','','','','']);
 // Counted is green, left out is red, no work is grey: the colours the page already uses.
 assert.match(table,/<span class="pd-state pd-done">Yes<\/span>/);
 assert.match(table,/<span class="pd-state pd-day-sent_back">No: its shifts do not make the whole day<\/span>/);
 assert.match(table,/<span class="pd-state pd-day-none">No work at site<\/span>/);
 assert.match(text(table),/No day of this site waits at an approval level\. Press a date for its approvals, the people on duty and their cards\./);
 assert.equal([...table.matchAll(/data-press="yes"/g)].length,30,'every date can be pressed');
 assert.doesNotMatch(html,/data-day-steps/,'no date is open yet');
 // A date is open: its line is marked, and its steps are drawn under Step 2, with Step 1 and Step 2 still on screen.
 html=draw({dayPick:'2026-11-08',daySteps:h(DayStepsStandIn,{site:'Majri OC',date:'2026-11-08',first:3,refresh:0})});
 assert.deepEqual(titles(html),['Step 1 · Sites · salary status · November 2026','Step 2 · Days of Majri OC · November 2026']);
 assert.match(step(html,'Step 2 · Days'),/<tr data-press="yes" class="report-row-picked"><td>08-11-26<\/td>/);
 assert.ok(html.indexOf('data-day-steps="Majri OC | 2026-11-08 | from Step 3 | refresh 0"')>html.indexOf('data-title="Step 2'));
 // The register's dates were not read: the page says so instead of leaving the column to be misread.
 assert.match(text(draw({detail:{boxes:dayBoxes({month,...range,days}),holders:[],registerRead:false}})),/"Counted in attendance" could not be read just now\./);
 // Another list of the site has no date to open.
 assert.doesNotMatch(draw({pick:{...pick,list:'no-bank'},detail:{people:[]},dayPick:'2026-11-08',daySteps:h(DayStepsStandIn,{site:'Majri OC',date:'2026-11-08',first:3,refresh:0})}),/data-day-steps/);
});

const day={site:'Majri OC',siteKey:'majri ob',date:'2026-11-08',stands:'Locked',state:'locked',counted:'yes',countedLabel:'Yes',lockedAt:at(30,11),lockedBy:'DIRECTOR ONE',
 trail:[{level:'Site HR',what:'Approved',by:'SITE HR',at:at(28,10),from:'Telegram',reason:''},{level:'Locked day',what:'Reopened with an OTP',by:'OFFICE HR',at:at(29,19),from:'OTP from a Director',reason:'wrong driver on a card'},
  {level:'Site HR',what:'Batch reopened or added at the site',by:'at the site (name not kept)',at:at(29,19,10),from:'',reason:''}],
 batches:[],summary:null,marks:[],words:['Batches: Shift A (closed 09-11 06:10, made by MAKER ONE).','Cards: 212 (VLB 150, ELB 50, LMV 12) · duties present 214 · people 198 · VTC Training 1 · On Duty (OD) 0.']};
const people={site:'Majri OC',siteKey:'majri ob',date:'2026-11-08',counted:true,reason:'',duties:3,people:3,lines:[
 {key:'d|k1',open:'e8812',employeeId:'CMPL8812',employeeName:'RAM KUMAR',shift:'Shift A',cameFrom:'VLB card',machine:'D-14 · BEML BH60',trips:14,hours:7.5,entered:'Scanned',batch:'Majri Shift A',note:'',counted:true,cards:'VLB-0811-0001; VLB-0811-0002'},
 {key:'d|k2',open:'e8812',employeeId:'CMPL8812',employeeName:'RAM KUMAR',shift:'Shift B',cameFrom:'VLB card',machine:'D-14 · BEML BH60',trips:9,hours:8,entered:'Manual',batch:'Majri Shift B',note:'ORANGE — two shifts back to back',counted:true,cards:'VLB-0811-0031'},
 {key:'p|e3040|Shift A|D-20',open:'e3040',employeeId:'CMPL3040',employeeName:'MOHAN DAS',shift:'Shift A',cameFrom:'Present — 0 trips',machine:'D-20',trips:0,hours:null,entered:'Manual',batch:'',note:'',counted:true,cards:''},
 {key:'x|VLB-0811-0044',open:'card:VLB-0811-0044',employeeId:'CMPL9090',employeeName:'GOPAL RAO',shift:'Shift C',cameFrom:'Card VLB-0811-0044',machine:'D-31',trips:null,hours:null,entered:'',batch:'Majri Shift C',note:'Not counted: Attendance not counted: marked absent in HR Pulse with OTP by HR ONE.',counted:false,cards:'VLB-0811-0044'}]};
const cards={site:'Majri OC',date:'2026-11-08',employeeId:'CMPL8812',employeeName:'RAM KUMAR',entries:[],cards:[
 {cardNo:'VLB-0811-0001',book:'VLB',shift:'Shift A',machine:'D-14',openingHmr:1200.5,closingHmr:1204,openingKmr:8000,closingKmr:8061,trips:8,entered:'Scanned',savedBy:'MAKER ONE',savedAt:at(9,5),changedAt:null,revision:1,batch:'Majri Shift A',review:'Equipment master match is missing.'},
 {cardNo:'VLB-0811-0002',book:'VLB',shift:'Shift A',machine:'D-14',openingHmr:1204,closingHmr:1208,openingKmr:null,closingKmr:null,trips:6,entered:'Manual',savedBy:'maker.two',savedAt:at(9,5),changedAt:at(9,5,30),revision:3,batch:'Majri Shift A',review:''}]};

test('a date opens to the end: Step 3 its approvals, Step 4 the people on duty, Step 5 one person\'s cards',async()=>{
 const {DayStepsView}=await daySteps();
 const draw=props=>renderToStaticMarkup(h(DayStepsView,{ReportSection:Section,site:'Majri OC',date:'2026-11-08',onOpenPerson(){},...props}));
 // Nothing read yet, then the approvals alone while the register is being read.
 assert.equal(text(draw({})),'Reading the approvals of Majri OC · 08-11-26…');
 let html=draw({day,peopleReading:true});
 assert.deepEqual(titles(html),['Step 3 · Majri OC · 08-11-26 · Approvals']);
 assert.match(text(html),/Reading the attendance register for Majri OC · 08-11-26… It may wait a few seconds for the biometric punches\./);
 const approvals=step(html,'Step 3');
 assert.equal(text(approvals.slice(approvals.indexOf('<p class="words">'),approvals.indexOf('</p>'))),'Stands at: Locked (30-11 11:00, DIRECTOR ONE). Counted in attendance: Yes. Batches: Shift A (closed 09-11 06:10, made by MAKER ONE). Cards: 212 (VLB 150, ELB 50, LMV 12) · duties present 214 · people 198 · VTC Training 1 · On Duty (OD) 0.');
 assert.deepEqual(cells(approvals,0),['Level','What was done','By','When','From','Reason']);
 assert.deepEqual(cells(approvals,1),['Site HR','Approved','SITE HR','28-11 10:00','Telegram','']);
 assert.deepEqual(cells(approvals,2),['Locked day','Reopened with an OTP','OFFICE HR','29-11 19:00','OTP from a Director','wrong driver on a card']);
 assert.deepEqual(cells(approvals,3),['Site HR','Batch reopened or added at the site','at the site (name not kept)','29-11 19:10','','']);
 // The people on duty, as the register holds them; then the card it left out, marked.
 html=draw({day,people});
 assert.deepEqual(titles(html),['Step 3 · Majri OC · 08-11-26 · Approvals','Step 4 · Majri OC · 08-11-26 · People on duty']);
 const duty=step(html,'Step 4');
 assert.match(text(duty),/3 duties of 3 people counted in attendance, exactly as the attendance register holds them\. 1 card the register did not count is listed after them, with its reason\. Press a line for the cards\./);
 assert.deepEqual(cells(duty,0),['Emp. ID','Employee','Shift','Came from','Machine','Trips','Hours','Entered','Batch','Cards','Counted','Note']);
 assert.deepEqual(cells(duty,1),['CMPL8812','RAM KUMAR','Shift A','VLB card','D-14 · BEML BH60','14','7.5','Scanned','Majri Shift A','VLB-0811-0001; VLB-0811-0002','Yes','']);
 assert.deepEqual(cells(duty,3),['CMPL3040','MOHAN DAS','Shift A','Present — 0 trips','D-20','0','','Manual','','','Yes','']);
 assert.deepEqual(cells(duty,4),['CMPL9090','GOPAL RAO','Shift C','Card VLB-0811-0044','D-31','','','','Majri Shift C','VLB-0811-0044','No','Not counted: Attendance not counted: marked absent in HR Pulse with OTP by HR ONE.']);
 assert.match(duty,/<tr data-press="yes" class="pd-left">/);
 // A person pressed: every line of that person is marked, and the cards open under the people, as they are saved.
 const person=people.lines[0];
 html=draw({day,people,person});
 assert.match(text(html),/Reading the cards of CMPL8812 RAM KUMAR · 08-11-26…/);
 html=draw({day,people,person,cards});
 assert.deepEqual(titles(html),['Step 3 · Majri OC · 08-11-26 · Approvals','Step 4 · Majri OC · 08-11-26 · People on duty','Step 5 · CMPL8812 RAM KUMAR · 08-11-26 · Cards']);
 assert.equal([...step(html,'Step 4').matchAll(/class="report-row-picked"/g)].length,2);
 const card=step(html,'Step 5');
 assert.match(text(card),/2 cards behind this person's duties on the date, each as it is saved\. This is the last step\./);
 assert.deepEqual(cells(card,0),['Card no.','Book','Shift','Machine','Opening HMR','Closing HMR','Opening KMR','Closing KMR','Trips','Entered','Saved by','Saved on','Changed on','Saved (times)','Batch','To review']);
 assert.deepEqual(cells(card,1),['VLB-0811-0001','VLB','Shift A','D-14','1,200.5','1,204','8,000','8,061','8','Scanned','MAKER ONE','09-11 05:00','','1','Majri Shift A','Equipment master match is missing.']);
 assert.deepEqual(cells(card,2),['VLB-0811-0002','VLB','Shift A','D-14','1,204','1,208','','','6','Manual','maker.two','09-11 05:00','09-11 05:30','3','Majri Shift A','']);
 assert.doesNotMatch(card,/data-press/,'the card is the end: nothing opens under it');
});

test('what the steps say when there is nothing: a date not counted, an entry with no card, a read that failed',async()=>{
 const {DayStepsView}=await daySteps();
 const draw=props=>renderToStaticMarkup(h(DayStepsView,{ReportSection:Section,site:'Majri OC',date:'2026-11-09',onOpenPerson(){},...props}));
 // Locked, but the register leaves the date out: nobody, with the reason.
 let html=draw({day:{...day,date:'2026-11-09',countedLabel:'No: its shifts do not make the whole day',trail:[],words:[]},people:{counted:false,reason:'No: its shifts do not make the whole day',lines:[],duties:0,people:0}});
 assert.match(text(step(html,'Step 4 · Majri OC · 09-11-26 · People on duty')),/Nobody is counted for this date\. No: its shifts do not make the whole day Nobody is counted for this date\./);
 assert.match(text(step(html,'Step 3')),/Nothing has been done to this date yet: no approval, no send-back, no reopening\./);
 // A date with nothing behind it: the words of the read, and no step for people.
 html=draw({day:{site:'Majri OC',date:'2026-11-25',stands:'Outside the approval window',state:'outside',countedLabel:'',trail:[],words:['Outside the approval window: nothing is kept for this date yet.']}});
 assert.deepEqual(titles(html),['Step 3 · Majri OC · 09-11-26 · Approvals']);
 assert.match(text(html),/Stands at: Outside the approval window\. Outside the approval window: nothing is kept for this date yet\./);
 assert.doesNotMatch(html,/Reading the attendance register/);
 // A zero-trip entry has no card.
 html=draw({day,people,person:people.lines[2],cards:{cards:[],entries:[{what:'Present — 0 trips',shift:'Shift A',machine:'D-20',note:''}]}});
 const card=step(html,'Step 5 · CMPL3040 MOHAN DAS · 09-11-26 · Cards');
 assert.match(text(card),/Without a card: Present — 0 trips, Shift A, D-20\./);
 assert.match(text(card),/This duty has no card: it is an entry made without one\./);
 // A refusal is shown in the server's words, in the place of the step it belongs to.
 assert.match(draw({dayError:'Salary of Majri OC is not given to your login.'}),/<p class="cr-error" role="alert">Salary of Majri OC is not given to your login\.<\/p>/);
 html=draw({day,peopleError:'The attendance register cannot be read from this page just now.'});
 assert.deepEqual(titles(html),['Step 3 · Majri OC · 09-11-26 · Approvals']);
 assert.match(html,/<p class="cr-error" role="alert">The attendance register cannot be read from this page just now\.<\/p>/);
 assert.match(draw({day,people,person:people.lines[0],cardsError:'This person has no duty on this date at this site.'}),/role="alert">This person has no duty on this date at this site\./);
});

const line=(kind,more)=>({kind,date:null,payrollSr:'1',what:'',employee:'',by:'',at:null,reason:'',opensDay:false,...more});
const majriLines=[line(1,{date:'2026-11-15',what:'Locked as "No work at site" (no batch)',by:'SITE HR',at:at(28,8),reason:'mine closed, heavy rain',opensDay:true}),
 line(2,{date:'2026-11-08',what:'Day reopened with an OTP from a Director · then the batch was reopened 29-11 19:10 and closed again 29-11 19:40',by:'OFFICE HR',at:at(29,19),reason:'wrong driver on a card',opensDay:true}),
 line(7,{payrollSr:'2',what:'OT days of other staff entered by HR: 2',employee:'3040 MOHAN DAS',by:'HR TWO',at:at(30,12,30),reason:'two extra shifts'}),
 line(13,{payrollSr:'9, 10',what:'Salary put on hold · SC-0003',employee:'8812 RAM KUMAR',by:'RHR ONE',at:at(30,19,30),reason:'left without notice'})];
const sites=[{site:'Majri OC',siteKey:'majri ob',counts:exceptionCounts(majriLines)},{site:'Sasti OC',siteKey:'sasti ob',counts:exceptionCounts([line(3,{})])}];
const shown={month,monthLabel:'November 2026',asOf:'2026-12-03T05:00:00Z',groups:EXCEPTION_GROUPS.map(({key,label})=>({key,label})),sites,total:exceptionTotal(sites),
 standing:['Days are approved for 01-11-26 to 20-11-26 only. The other dates of the month are in no count, and salary still divides by the month\'s 30 days.','OT is not calculated at present: everybody has 0 OT days.']};

test('Sr 3 · Step 1: one line per site, a column for each kind of exception, then the line of all sites',async()=>{
 const {ExceptionsView}=await exceptions();
 const draw=props=>renderToStaticMarkup(h(ExceptionsView,{ReportSection:Section,month,data:shown,onOpen(){},onOpenDay(){},onRefresh(){},...props}));
 const html=draw({pick:{site:'Majri OC',siteKey:'majri ob',group:'holds'}}),table=step(html,'Step 1 · Sites · exceptions · November 2026');
 assert.deepEqual(cells(table,0),['Site','No work at site','Reopened by OTP','Sent back or taken back','Batches changed after approval','Locked, not counted','Changed from HR Pulse','Punch and OT decided by HR','Roster taken back or unlocked','Sheets saved again, sent back, reopened','Holds put and taken off','All']);
 assert.deepEqual(cells(table,1),['Majri OC','1','1','0','0','0','0','1','0','0','1','4']);
 assert.deepEqual(cells(table,2),['Sasti OC','0','0','1','0','0','0','0','0','0','0','1']);
 assert.deepEqual(cells(table,3),['All 2 sites','1','1','1','0','0','0','1','0','0','1','5']);
 assert.match(table,/<tr data-press="yes" class="tt-total is-total">/);
 // A figure opens its kind; a zero and the line of all sites are plain figures.
 const buttons=[...table.matchAll(/<button type="button" class="pd-open" aria-pressed="(true|false)" aria-label="([^"]+)"/g)].map(m=>[text(m[2]),m[1]]);
 assert.deepEqual(buttons,[['Open "No work at site" of Majri OC','false'],['Open "Reopened by OTP" of Majri OC','false'],['Open "Punch and OT decided by HR" of Majri OC','false'],['Open "Holds put and taken off" of Majri OC','true'],['Open every exception of Majri OC','false'],
  ['Open "Sent back or taken back" of Sasti OC','false'],['Open every exception of Sasti OC','false']]);
 assert.match(table,/<tr data-press="yes" class="report-row-picked"><td>Majri OC<\/td>/);
 // What always runs differently is said above the table, as the server words it.
 assert.deepEqual([...html.matchAll(/<p class="am-note" role="note">([^<]+)<\/p>/g)].map(m=>text(m[1])),shown.standing);
 assert.match(text(html),/As of 03-12 10:30 · read when opened and on Refresh/);
 assert.match(text(html),/Reading the exceptions of Majri OC…/);
 // Before the figures arrive, a read that failed, and a login with no site.
 assert.match(text(draw({data:null,busy:true})),/Reading the exceptions…/);
 assert.match(draw({data:null,error:'The Payroll Dashboard is unavailable.'}),/<p class="cr-error" role="alert">The Payroll Dashboard is unavailable\.<\/p>/);
 assert.match(text(draw({data:{...shown,sites:[],total:null}})),/No site's salary is given to your login\./);
});

test('Sr 3 · Step 2: the numbered lines of a site with who, when and why; a line with a date opens that date to the end',async()=>{
 const {ExceptionsView,lineId}=await exceptions();
 const pick={site:'Majri OC',siteKey:'majri ob',group:''},detail={site:'Majri OC',group:'',lines:majriLines};
 const draw=props=>renderToStaticMarkup(h(ExceptionsView,{ReportSection:Section,month,data:shown,pick,detail,onOpen(){},onOpenDay(){},onRefresh(){},...props}));
 let html=draw({}),table=step(html,'Step 2 · Exceptions of Majri OC · November 2026');
 assert.deepEqual(cells(table,0),['Date','Payroll Sr','What was done differently','Employee','By','When','Reason']);
 assert.deepEqual(cells(table,1),['15-11-26','1','Locked as "No work at site" (no batch)','','SITE HR','28-11 08:00','mine closed, heavy rain']);
 assert.deepEqual(cells(table,2),['08-11-26','1','Day reopened with an OTP from a Director · then the batch was reopened 29-11 19:10 and closed again 29-11 19:40','','OFFICE HR','29-11 19:00','wrong driver on a card']);
 assert.deepEqual(cells(table,3),['','2','OT days of other staff entered by HR: 2','3040 MOHAN DAS','HR TWO','30-11 12:30','two extra shifts']);
 assert.deepEqual(cells(table,4),['','9, 10','Salary put on hold · SC-0003','8812 RAM KUMAR','RHR ONE','30-11 19:30','left without notice']);
 assert.match(text(table),/Oldest first, numbered\. "Payroll Sr" is the step of the Salary Tracker \(Sr 1 to 13\) the line belongs to\./);
 assert.deepEqual(titles(html),['Step 1 · Sites · exceptions · November 2026','Step 2 · Exceptions of Majri OC · November 2026']);
 // The date of the second line is open: the line is marked and the date's steps are under Step 2, from Step 3.
 const dayLine={...majriLines[1],n:2,id:lineId(majriLines[1])};
 html=draw({dayLine,daySteps:h(DayStepsStandIn,{site:'Majri OC',date:dayLine.date,first:3,refresh:0})});
 assert.equal([...step(html,'Step 2').matchAll(/class="report-row-picked"/g)].length,1);
 assert.match(step(html,'Step 2'),/class="report-row-picked"><td>08-11-26<\/td>/);
 assert.ok(html.indexOf('data-day-steps="Majri OC | 2026-11-08 | from Step 3 | refresh 0"')>html.indexOf('data-title="Step 2'));
 // One kind of a site names the kind in the title; none of it says so.
 html=draw({pick:{...pick,group:'holds'},detail:{lines:[majriLines[3]]}});
 assert.deepEqual(titles(html)[1],'Step 2 · Exceptions of Majri OC · Holds put and taken off · November 2026');
 assert.match(text(draw({pick:{...pick,group:'roster'},detail:{lines:[]}})),/No exception of this kind at Majri OC in November 2026\./);
 assert.match(text(draw({detail:{lines:[]}})),/Nothing was done differently at Majri OC in November 2026\./);
 assert.match(draw({detail:null,detailError:'Salary of Majri OC is not given to your login.'}),/role="alert">Salary of Majri OC is not given to your login\./);
});

test('Sr 3 is the third Sr No of the page, drawn only when it is opened',async()=>{
 const {PayrollDashboard}=await dashboard();
 let html=renderToStaticMarkup(h(PayrollDashboard,{session:{token:'t'},ReportSection:Section,today:'2026-12-03'}));
 assert.match(html,/<button type="button" role="tab" id="pd-sr-tab-3" aria-selected="false" aria-controls="pd-sr-3"><b>Sr 3<\/b><span>Exceptions, site-wise<\/span>/);
 assert.doesNotMatch(html,/data-exceptions/,'Sr 3 is not drawn, so it is not read, until it is opened');
 html=renderToStaticMarkup(h(PayrollDashboard,{session:{token:'t'},ReportSection:Section,today:'2026-12-03',initialSr:3}));
 assert.match(html,/<div class="pd-sr" role="tabpanel" id="pd-sr-3" aria-labelledby="pd-sr-tab-3"><div data-exceptions="2026-11 \| on screen: true"><\/div><\/div>/);
 assert.equal([...html.matchAll(/role="tabpanel"/g)].length,1);
});

test('the new screens only read: their own routes, nothing sent, and the register asked only for a date that has a day',()=>{
 const steps=read('src/payroll-day-steps.jsx'),sr3=read('src/payroll-exceptions.jsx'),routes=source=>[...new Set([...source.matchAll(/\/api\/[a-z-]+\/[a-z-]+(?:\/[a-z-]+)?/g)].map(m=>m[0]))];
 assert.deepEqual(routes(steps),['/api/payroll-dashboard/cards','/api/payroll-dashboard/day','/api/payroll-dashboard/day-people']);
 assert.deepEqual(routes(sr3),['/api/payroll-dashboard/exceptions','/api/payroll-dashboard/exceptions/site']);
 for(const source of [steps,sr3])assert.doesNotMatch(source,/method:|POST|PUT|DELETE|localStorage|sessionStorage/,'it changes nothing and keeps nothing');
 // The approvals first; the register only for a date with a day behind it; nothing read by itself.
 assert.ok(steps.indexOf("ask('/api/payroll-dashboard/day?'+where)")<steps.indexOf("ask('/api/payroll-dashboard/day-people?'+where)"));
 assert.match(steps,/if\(NO_DAY\.has\(answer\.state\|\|''\)\)\{setPeople\(null\);return;\}/);
 for(const source of [steps,sr3])assert.doesNotMatch(source,/setInterval|setTimeout|visibilitychange/);
 assert.match(sr3,/if\(!active\|\|readMonth\.current===month\)return;/);
 // The page's 5-minute reading leaves the open date alone; only the Refresh button reads its steps again.
 const page=read('src/payroll-dashboard.jsx');
 assert.match(page,/again\.current=reread;/);
 assert.match(page,/const refresh=\(\)=>\{reread\(\);setRefreshed\(value=>value\+1\);\};/);
 // Each step is a report step under the one before: its title starts with its number.
 for(const title of ['`Step ${first} · ${on} · Approvals`','`Step ${first+1} · ${on} · People on duty`','`Step ${first+2} · ${who} · ${shortDate(date)} · Cards`'])assert.ok(steps.includes(title),title);
 for(const title of ['`Step 1 · Sites · exceptions · ${label}`',"`Step 2 · Exceptions of ${pick.site}${pick.group?' · '+groupLabel(pick.group):''} · ${label}`"])assert.ok(sr3.includes(title),title);
});

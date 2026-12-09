// Payroll Dashboard, the screen (owner, 2 Dec 2026): Sr No wise; Sr 1 is the site-wise table of his photo, drawn in the
// report steps, Step 2 under it. The reads and the counting are in test/payroll-dashboard.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {PAYROLL_PANELS,monthChoices,defaultMonth,siteLine,totalLine,dayBoxes} from '../shared/payroll-dashboard.mjs';
import {monthLabel} from '../shared/final-roster.mjs';
import {istTime} from '../shared/attendance-approval.mjs';

const read=file=>fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
const h=React.createElement;
async function screen(){
 const source=read('src/payroll-dashboard.jsx').replace(/^import .*;\r?\n/gm,'').replace(/^export default /gm,'').replace(/^export /gm,'');
 const {code}=await transformWithOxc(source,'payroll-dashboard.jsx',{jsx:{runtime:'classic'}});
 return new Function('React','useEffect','useMemo','useRef','useState','PAYROLL_PANELS','monthChoices','defaultMonth','monthLabel','istTime','SalaryTracker','DaySteps','ExceptionsPanel','MoreSteps','PersonDays','MORE_LISTS',code+';return {SalaryStatusView,PayrollDashboard,PAYROLL_REFRESH_MS};')(React,useEffect,useMemo,useRef,useState,PAYROLL_PANELS,monthChoices,defaultMonth,monthLabel,istTime,TrackerStandIn,DayStepsStandIn,ExceptionsStandIn,()=>null,()=>null,['roster','sheets','people','with-scheme']);
}
// In place of the Salary Tracker (Sr 2; its own screen is tested in test/salary-tracker.test.mjs): what the page hands it.
const TrackerStandIn=props=>h('div',{'data-tracker':[props.embedded===true?'embedded':'own page',props.month,props.session?.token,typeof props.fetcher,typeof props.ReportSection,'on screen: '+props.active].join(' | ')});
// In place of a date's steps and of Sr 3 (their own screens are tested in test/payroll-drill-screen.test.mjs).
const DayStepsStandIn=props=>h('div',{'data-day-steps':[props.site,props.date,'from Step '+props.first].join(' | ')});
const ExceptionsStandIn=props=>h('div',{'data-exceptions':[props.month,props.session?.token,typeof props.fetcher,typeof props.ReportSection,'on screen: '+props.active].join(' | ')});
// A plain table in place of the shared report step: its title, its headings and every line as the step would draw it.
const Section=({title,description,rows,columns,rowKey,rowClassName,isTotalRow,emptyMessage})=>h('section',{'data-title':title},h('h2',null,title),h('p',null,description),
 rows.length?h('table',null,h('thead',null,h('tr',null,columns.map(c=>h('th',{key:c.key},c.label)))),
  h('tbody',null,rows.map(row=>h('tr',{key:rowKey(row),className:[rowClassName?.(row)||'',isTotalRow?.(row)?'is-total':''].join(' ').trim()||undefined},columns.map(c=>h('td',{key:c.key},c.render?c.render(row):c.value(row))))))):h('p',{className:'empty'},emptyMessage));
const text=html=>html.replace(/<[^>]+>/g,' ').replace(/&#x27;/g,"'").replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
const cells=(html,row)=>[...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)].map(m=>[...m[1].matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/gs)].map(c=>text(c[1])))[row];

const range={from:'2026-11-01',until:'2026-11-20'},month='2026-11';
const day=(number,level,status='pending')=>({date:`2026-11-${String(number).padStart(2,'0')}`,level,status,approvers:{1:['hr.sasti'],4:['director.one']}});
const sastiDays=[...Array.from({length:17},(_,i)=>day(i+1,1)),...[18,19,20].map(n=>day(n,4))];
// tracker: the Salary Tracker's line of the site, as the server hands it over; Sr 1 shows its "waiting with" words as given.
const sasti=siteLine({site:'Sasti OC',siteKey:'sasti oc',month,...range,days:sastiDays,master:{lines:Array(120).fill({}),missing:7,noBank:3},tracker:{waitingWith:'Site HR 17 days · Directors 3 days'}});
const majri=siteLine({site:'Majri OC',siteKey:'majri oc',month,...range,days:Array.from({length:20},(_,i)=>day(i+1,5,'locked')),
 roster:{roster1:{},roster2:{},lockedAt:'2026-11-30T11:01:00Z',lockedBy:'ANOOP PAUL',trail:[]},runs:[{calcNo:'SC-0002',scheme:'HPC',stage:'With RHR for review',rosterLockedAt:'2026-11-30T11:01:00Z'}],master:{lines:Array(80).fill({}),missing:0,noBank:0},tracker:{waitingWith:'RHR'}});
const data={month,monthLabel:'November 2026',asOf:'2026-12-02T08:35:00Z',window:{...range,daysInMonth:30,daysInWindow:20},hrWarning:'',sites:[sasti,majri],total:totalLine([sasti,majri])};
const draw=async props=>{const {SalaryStatusView}=await screen();return renderToStaticMarkup(h(SalaryStatusView,{ReportSection:Section,month,onOpen(){},onRefresh(){},...props}));};

test('Sr 1 · Step 1 is the table of the photo: one line per site in his columns, then the line of all sites',async()=>{
 const html=await draw({data});
 assert.match(html,/data-title="Step 1 · Sites · salary status · November 2026"/);
 // "Waiting with" is the last column (owner, 2 Dec 2026: "add waiting with column in Sr 1"): the Salary Tracker's words.
 assert.deepEqual(cells(html,0),['Site','Days locked (of 20)','Days waiting','November roster','November salary','People','With scheme','Not on master','No bank details','Waiting with']);
 assert.deepEqual(cells(html,1),['Sasti OC','0','17 at Site HR, 3 at Directors','not final','not saved','120','113','7','3','Site HR 17 days · Directors 3 days']);
 assert.deepEqual(cells(html,2),['Majri OC','20','none','locked for salary 30-11 16:31 · ANOOP PAUL','SC-0002 HPC · With RHR for review','80','80','0','0','RHR']);
 assert.deepEqual(cells(html,3),['All 2 sites','20 of 40','20 waiting','1 locked','1 sheet, 1 site','200','193','7','3',''],'the line of all sites waits with nobody in particular');
 assert.match(text(html),/who the site waits with now \(the Salary Tracker's words, Sr 2\)/);
 assert.match(html,/<tr class="tt-total is-total">/,'the line of all sites is a total line: no Sr. No., kept at the bottom');
 assert.match(text(html),/As of 02-12 14:05 · read again by itself every 5 minutes while this page is on screen/);
 assert.match(text(html),/Days are counted for 01-11-26 to 20-11-26 only: the attendance approval open at present \(20 of the month's 30 dates\)/);
});

test('a figure that has people behind it is a button that opens Step 2; a zero and the total line are plain figures',async()=>{
 const html=await draw({data,pick:{site:'Sasti OC',siteKey:'sasti oc',list:'not-on-master'}});
 const buttons=[...html.matchAll(/<button type="button" class="pd-open" aria-pressed="(true|false)" aria-label="([^"]+)"/g)].map(m=>[m[2],m[1]]);
 // Owner, 3 Dec 2026: the roster, the salary and the people figures open too (test/payroll-more-steps.test.mjs).
 const newer=/^Open the (roster|salary sheets|people|people with a scheme) of /;
 assert.ok(buttons.some(([label])=>label==='Open the roster of Sasti OC')&&buttons.some(([label])=>label==='Open the salary sheets of Majri OC'));
 assert.deepEqual(buttons.filter(([label])=>!newer.test(label)),[['Open the days of Sasti OC','false'],['Open the people not on the salary master of Sasti OC','true'],['Open the people without bank details of Sasti OC','false'],['Open the days of Majri OC','false']]);
 assert.match(html,/<tr class="report-row-picked">/,'the line that opened Step 2 is marked');
 assert.match(text(html),/Reading the people not on the salary master of Sasti OC…/);
});

test('Step 2 · Days: one line per date with where it stands and who can approve it',async()=>{
 const pick={site:'Sasti OC',siteKey:'sasti oc',list:'days'};
 const detail={boxes:dayBoxes({month,...range,days:sastiDays}),holders:[{level:1,label:'Site HR',days:17,names:['Asha Rao']},{level:4,label:'Directors',days:3,names:['Mohit Chadda','Anup Shah']}]};
 const html=await draw({data,pick,detail}),step=html.slice(html.indexOf('data-title="Step 2'));
 assert.match(step,/^data-title="Step 2 · Days of Sasti OC · November 2026"/);
 assert.match(text(step),/Waiting: 17 at Site HR \(Asha Rao\); 3 at Directors \(Mohit Chadda, Anup Shah\)\./);
 // Owner, 3 Dec 2026: five more columns say what the date holds (test/payroll-drill-screen.test.mjs fills them).
 assert.deepEqual(cells(step,0),['Date','Day','Stands at','Who can approve','Batches','Locked on','Locked by','Counted in attendance','Done differently']);
 assert.deepEqual(cells(step,1),['01-11-26','Sun','With Site HR','Asha Rao','','','','','']);
 assert.deepEqual(cells(step,18).slice(0,4),['18-11-26','Wed','With Directors','Mohit Chadda, Anup Shah']);
 assert.deepEqual(cells(step,21).slice(0,4),['21-11-26','Sat','Outside the approval window','']);
 assert.equal([...step.matchAll(/<tr/g)].length,31,'the heading and every date of the month');
 assert.ok(html.indexOf('data-title="Step 1')<html.indexOf('data-title="Step 2'),'Step 1 stays on screen, Step 2 under it');
});

// Owner, 2 Dec 2026: "Yes, show apart": a day reopened by OTP is not counted at Site HR, on the column or behind it.
test('days reopened by OTP are shown apart: on "Days waiting", in Step 2\'s heading and on their lines',async()=>{
 const days=[...Array.from({length:15},(_,i)=>day(i+1,1,'unlocked')),...[16,17,18,19,20].map(n=>day(n,1))];
 const dudhichua=siteLine({site:'Dudhichua OC',siteKey:'dudhichua oc',month,...range,days,master:{lines:Array(10).fill({}),missing:0,noBank:0},tracker:{waitingWith:'Site (cards and batches) 15 days · Site HR 5 days'}});
 const shown={...data,sites:[dudhichua,majri],total:totalLine([dudhichua,majri])},pick={site:'Dudhichua OC',siteKey:'dudhichua oc',list:'days'};
 const detail={boxes:dayBoxes({month,...range,days}),holders:[{level:1,label:'Site HR',days:5,names:['Asha Rao']}]};
 const html=await draw({data:shown,pick,detail}),step=html.slice(html.indexOf('data-title="Step 2'));
 assert.deepEqual(cells(html,1).slice(0,3),['Dudhichua OC','0','5 at Site HR, 15 reopened by OTP']);
 assert.equal(cells(html,1).at(-1),'Site (cards and batches) 15 days · Site HR 5 days');
 assert.match(text(step),/Waiting: 5 at Site HR \(Asha Rao\); 15 reopened by OTP, for a correction at the site\./);
 assert.deepEqual(cells(step,1).slice(0,4),['01-11-26','Sun','Reopened by OTP · for a correction at the site',''],'nobody can approve a reopened day until the site has corrected it');
 assert.match(step,/<span class="pd-state pd-day-reopened">Reopened by OTP · for a correction at the site<\/span>/);
 assert.deepEqual(cells(step,16).slice(0,4),['16-11-26','Mon','With Site HR','Asha Rao']);
 // Every waiting day reopened: no level holds a day, and the heading still says where the days are.
 const all=await draw({data:shown,pick,detail:{boxes:dayBoxes({month,...range,days:days.slice(0,15)}),holders:[]}});
 assert.match(text(all.slice(all.indexOf('data-title="Step 2'))),/Waiting: 15 reopened by OTP, for a correction at the site\./);
 // One reopened day reads the same way; no day waiting at all keeps the old words.
 const one=await draw({data:shown,pick,detail:{boxes:dayBoxes({month,...range,days:days.slice(0,1)}),holders:[]}});
 assert.match(text(one.slice(one.indexOf('data-title="Step 2'))),/Waiting: 1 reopened by OTP, for a correction at the site\./);
 const none=await draw({data:shown,pick,detail:{boxes:dayBoxes({month,...range,days:[]}),holders:[]}});
 assert.match(text(none.slice(none.indexOf('data-title="Step 2'))),/No day of this site waits at an approval level\./);
 // The colour of a reopened day is the colour of a day sent back, in the light and the dark theme.
 const css=read('src/payroll-dashboard.css');
 assert.equal([...css.matchAll(/\.pd-day-sent_back,\.pd-day-no_batch,\.pd-day-reopened\)/g)].length,2);
});

test('Step 2 · the people not on the salary master, and the people without bank details',async()=>{
 const people=[{employeeId:'CMLL1001',name:'RAM KUMAR',designation:'Tipper Driver',department:'Operations',missing:'Missing: Scheme, Skill'}];
 let html=await draw({data,pick:{site:'Sasti OC',siteKey:'sasti oc',list:'not-on-master'},detail:{people}}),step=html.slice(html.indexOf('data-title="Step 2'));
 assert.match(step,/^data-title="Step 2 · Not on the salary master · Sasti OC"/);
 assert.deepEqual(cells(step,0),['Emp. ID','Employee','Designation','Department','What is missing']);
 assert.deepEqual(cells(step,1),['CMLL1001','RAM KUMAR','Tipper Driver','Operations','Missing: Scheme, Skill']);
 html=await draw({data,pick:{site:'Sasti OC',siteKey:'sasti oc',list:'no-bank'},detail:{people:[{employeeId:'CMLL1002',name:'SITA DEVI',designation:'Clerk',department:'HR'}]}});step=html.slice(html.indexOf('data-title="Step 2'));
 assert.match(step,/^data-title="Step 2 · No bank details · Sasti OC"/);
 assert.deepEqual(cells(step,0),['Emp. ID','Employee','Designation','Department'],'no bank detail is shown, only who lacks it');
 assert.doesNotMatch(html,/accountNo|account_no|d{9,}/i);
});

test('what the page says before the figures arrive, when a read fails, and to a login with no site',async()=>{
 assert.match(text(await draw({data:null,busy:true})),/Reading the salary status…/);
 assert.match(await draw({data:null,error:'The Payroll Dashboard is unavailable.'}),/<p class="cr-error" role="alert">The Payroll Dashboard is unavailable\.<\/p>/);
 assert.match(text(await draw({data:{...data,sites:[],total:null}})),/No site's salary is given to your login\./);
 assert.match(text(await draw({data:{...data,hrWarning:'HR Pulse\'s salary details are being read.'}})),/HR Pulse's salary details are being read\./);
 // The Salary Tracker could not be read: the column is empty, the page says so, and the other columns are still drawn.
 const unread=await draw({data:{...data,waitingWarning:'"Waiting with" could not be read just now; the other columns are as they stand. Press Refresh in a minute.',sites:data.sites.map(line=>({...line,waitingWith:''}))}});
 assert.match(unread,/<p class="am-note" role="note">&quot;Waiting with&quot; could not be read just now; the other columns are as they stand\. Press Refresh in a minute\.<\/p>/);
 assert.deepEqual(cells(unread,1),['Sasti OC','0','17 at Site HR, 3 at Directors','not final','not saved','120','113','7','3','']);
 assert.doesNotMatch(await draw({data}),/could not be read just now/);
});

test('the page opens on the month that ended, with its Sr No strip; only the Sr No on screen is drawn',async()=>{
 const {PayrollDashboard,PAYROLL_REFRESH_MS}=await screen();
 const html=renderToStaticMarkup(h(PayrollDashboard,{session:{token:'t'},ReportSection:Section,today:'2026-12-02'}));
 assert.match(html,/<h1>Payroll Dashboard<\/h1>/);
 assert.deepEqual([...html.matchAll(/<option value="([^"]+)"( selected="")?>([^<]+)<\/option>/g)].map(m=>[m[1],Boolean(m[2]),m[3]]),[['2026-12',false,'December 2026'],['2026-11',true,'November 2026']]);
 const tabs=[...html.matchAll(/<button type="button" role="tab" id="pd-sr-tab-(\d+)" aria-selected="(true|false)" aria-controls="pd-sr-\d+"><b>Sr \d+<\/b><span>([^<]+)<\/span>/g)].map(m=>[Number(m[1]),m[2],m[3]]);
 assert.deepEqual(tabs,PAYROLL_PANELS.map((panel,index)=>[panel.sr,index?'false':'true',panel.name]));
 assert.equal([...html.matchAll(/role="tabpanel"/g)].length,1,'a Sr No is drawn only once it is opened');
 assert.equal(PAYROLL_REFRESH_MS,300000);
});

test('Sr 2 is the Salary Tracker, drawn inside the page: the page\'s heading, month and reader, none of its own',async()=>{
 const {PayrollDashboard}=await screen();
 const html=renderToStaticMarkup(h(PayrollDashboard,{session:{token:'t'},ReportSection:Section,today:'2026-12-02',initialSr:2,fetcher:()=>{}}));
 assert.match(html,/<button type="button" role="tab" id="pd-sr-tab-2" aria-selected="true" aria-controls="pd-sr-2"><b>Sr 2<\/b><span>Salary Tracker<\/span>/);
 assert.match(html,/<div class="pd-sr" role="tabpanel" id="pd-sr-2" aria-labelledby="pd-sr-tab-2"><div data-tracker="embedded \| 2026-11 \| t \| function \| function \| on screen: true"><\/div><\/div>/);
 assert.equal([...html.matchAll(/role="tabpanel"/g)].length,1,'Sr 1 is not drawn, so it is not read, until it is opened');
 const page=read('src/payroll-dashboard.jsx');
 assert.match(page,/^import SalaryTracker from '\.\/salary-tracker\.jsx';$/m);
 assert.doesNotMatch(page,/\/api\/salary\/tracker/,'the reads of Sr 2 stay in its own file');
});

test('the page reads only its own two routes, by itself only while Sr 1 is on screen and in front',()=>{
 const page=read('src/payroll-dashboard.jsx');
 assert.deepEqual([...new Set([...page.matchAll(/\/api\/[a-z-]+\/[a-z-]+/g)].map(m=>m[0]))],['/api/payroll-dashboard/status','/api/payroll-dashboard/site','/api/payroll-dashboard/ot-difference'],'Sr 4 hands its own read to its screen, which reads only on Check (test/ot-roster-difference.test.mjs)');
 assert.doesNotMatch(page,/method:|POST|PUT|DELETE/,'it changes nothing');
 assert.match(page,/if\(!active\)return undefined;/);
 assert.match(page,/document\.visibilityState==='visible'&&readAt\.current&&Date\.now\(\)-readAt\.current>=PAYROLL_REFRESH_MS/);
 assert.doesNotMatch(page,/list===[^&|]*&&<ReportSection[^>]*Step 1/,'Step 1 is never replaced by Step 2');
 for(const title of ['`Step 1 · Sites · salary status · ${monthLabel(month)}`','`Step 2 · Days of ${pick.site} · ${monthLabel(month)}`','`Step 2 · Not on the salary master · ${pick.site}`','`Step 2 · No bank details · ${pick.site}`'])assert.ok(page.includes(title),title);
});

test('the page is opened by its address from HR Pulse: no Pulse-II sidebar entry, every signed-in login, MIS logins too',async()=>{
 const main=read('src/main.jsx'),nav=read('src/mis-navigation.mjs');
 assert.match(nav,/'payroll-dashboard':'Payroll Dashboard'/);
 assert.match(main,/const PayrollDashboard=createLazyFeature\(\(\)=>import\("\.\/payroll-dashboard\.jsx"\)/);
 assert.match(main,/if\(name==='Payroll Dashboard'\)return Boolean\(session\?\.token\);/);
 assert.match(main,/renderedActive==='Payroll Dashboard' \? \(<PayrollDashboard session=\{session\} ReportSection=\{ReportSection\}\/>\)/);
 assert.equal(main.match(/'Payroll Dashboard'/g).length,2,'named in the open rule and the page switch only: not in the sidebar');
 const {requestedMisPage,misPageUrl}=await import('../src/mis-navigation.mjs');
 assert.equal(requestedMisPage('?page=payroll-dashboard'),'Payroll Dashboard');
 assert.equal(misPageUrl('https://pulse-ll.cmll.in/','Payroll Dashboard'),'/?page=payroll-dashboard');
 const {misPageAllowed}=await import('../shared/mis-application-access.mjs');
 assert.equal(misPageAllowed({permissions:{separateMisCredentials:true,misDesktopAccess:[]}},'Payroll Dashboard','desktop'),true);
});

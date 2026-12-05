// Trip Exception Time page (Task 7, spec 2026-12-03 5.4 and 5.7): who opens it, what it sends, what it says.
// No test DOM exists, so the page is compiled the way test/timing-steps-screens.test.mjs does (stub React state), its pure helpers
// are called directly, and the wiring in main.jsx is checked from source.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as ReactModule from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {misPageAllowed,canAskTripException} from '../shared/mis-application-access.mjs';
import {requestedMisPage,misPageUrl} from '../src/mis-navigation.mjs';

const React=ReactModule.default;
const read=path=>fs.readFileSync(new URL(path,import.meta.url),'utf8');
const session=pages=>({role:'user',permissions:{separateMisCredentials:true,misDesktopAccess:pages,misMobileAccess:[]}});

let fed={};
const fedState=(name,initial)=>[Object.hasOwn(fed,name)?fed[name]:(typeof initial==='function'?initial():initial),()=>{}];
const stubReact={...ReactModule,default:React,useState:initial=>[typeof initial==='function'?initial():initial,()=>{}],useEffect:()=>{},useLayoutEffect:()=>{},useMemo:fn=>fn(),useRef:value=>({current:value}),useCallback:fn=>fn};
async function load(file,modules,names){
 const source=read('../src/'+file)
  .replace(/^import\s+'[^']+';\r?\n/gm,'')
  .replace(/^import\s+([\s\S]*?)\s+from\s+'([^']+)';/gm,(_,what,from)=>{
   const named=what.match(/\{([\s\S]*)\}/),plain=what.replace(/\{[\s\S]*\}/,'').replace(/,/g,'').trim();
   return (plain?`const ${plain}=__module(${JSON.stringify(from)}).default;`:'')+(named?`const {${named[1].replace(/\s+as\s+/g,':')}}=__module(${JSON.stringify(from)});`:'');
  })
  .replace(/\[(\w+),(set\w+)\]=useState\(/g,(_,name,setter)=>`[${name},${setter}]=__state(${JSON.stringify(name)},`)
  .replace(/^export default function/gm,'function').replace(/^export (function|const)/gm,'$1');
 const {code}=await transformWithOxc(source,file,{jsx:{runtime:'classic'}});
 const module=from=>{if(!Object.hasOwn(modules,from))throw new Error(file+' imports '+from+' with no stand-in');return modules[from];};
 return new Function('__module','__state',code+'\n;return {'+names.join(',')+'};')(module,fedState);
}
const ReportSection=({title,rows=[],columns=[],children,controls})=>React.createElement('section',{'data-title':title},React.createElement('h2',null,title),controls||null,children||
 React.createElement('table',null,React.createElement('tbody',null,rows.map((r,i)=>React.createElement('tr',{key:i},columns.map(c=>React.createElement('td',{key:c.key},c.render?c.render(r):String(c.value?.(r)??''))))))));
let page=null;
async function loadPage(){
 if(page)return page;
 const shared=async path=>import(new URL(path,import.meta.url));
 page=await load('trip-exception-time.jsx',{react:stubReact,'../shared/trip-exception-rules.mjs':await shared('../shared/trip-exception-rules.mjs'),'../shared/region-scope.mjs':await shared('../shared/region-scope.mjs')},
  ['default:TripExceptionTime','dateChoices','dayText','blankStop','breakfastRows','sheetRows','dayBody','breakfastBody','waitingText','sendRequest','verifyCode','sendAgainLeft','statusName','historyRows','windowText','waitingSentAt','sendAgainBody','daySheetRows']);
 return page;
}
const answerOf=(status,body)=>({ok:status<400,status,json:async()=>body});

test('who opens the page: Vehicle Log Book, Trip Card Bulk Scan or Reports, not Equipment Log Book alone',()=>{
 for(const right of ['Vehicle Log Book','Trip Card Bulk Scan','Reports'])assert.equal(misPageAllowed(session([right]),'Trip Exception Time'),true,right);
 assert.equal(misPageAllowed(session(['Equipment Log Book']),'Trip Exception Time'),false);
 assert.equal(misPageAllowed(session([]),'Trip Exception Time'),false);
 assert.equal(misPageAllowed({permissions:{}},'Trip Exception Time'),false);
 const main=read('../src/main.jsx');
 assert.match(main,/name==='Trip Exception Time'\)return canAskTripException\(/,'canOpenAdminPage has the same rule');
 assert.match(main,/createLazyFeature\(\(\)=>import\("\.\/trip-exception-time\.jsx"\)/,'the lazy import');
 assert.match(main,/renderedActive==='Trip Exception Time' \? \(<TripExceptionTime session=\{session\} ReportSection=\{ReportSection\}\/>\)/,'the render branch');
 assert.match(main,/\{label:'Trip Exception Time',page:'Trip Exception Time'\}/,'the MIS menu entry');
 assert.equal(requestedMisPage('?page=trip-exception-time'),'Trip Exception Time');
 assert.equal(misPageUrl('https://pulse-ll.cmll.in/','Trip Exception Time'),'/?page=trip-exception-time');
});

test('the Trip Timing link follows the same rule as the page',()=>{
 for(const right of ['Vehicle Log Book','Trip Card Bulk Scan','Reports'])assert.equal(canAskTripException(session([right])),true,right);
 assert.equal(canAskTripException(session(['Equipment Log Book'])),false);
 assert.equal(canAskTripException(null),false);
 // A Uptime administrator (no separate MIS credentials) may open the pages the routes serve to administrators.
 assert.equal(canAskTripException({role:'super',permissions:{adminLevel:'Admin'}}),true);
 assert.equal(canAskTripException({role:'super',permissions:{adminLevel:'Manager'}}),false);
 assert.equal(canAskTripException({role:'user',permissions:{adminLevel:'Admin'}}),false);
 // Uptime logins without separate MIS credentials: a Manager and an HR User get neither the page nor the link (every call would be a 403).
 const pulse=(role,adminLevel,assignedRole)=>({role,assignedRole,permissions:{adminLevel}});
 for(const [name,login] of [['Manager',pulse('super','Manager')],['HR User',pulse('user','Admin','HR User')],['HR Manager',pulse('super','Manager','HR Manager')]]){
  assert.equal(canAskTripException(login),false,name+' link');assert.equal(canAskTripException(login,'desktop'),false,name+' page');assert.equal(misPageAllowed(login,'Trip Exception Time'),false,name);
 }
 assert.equal(canAskTripException(pulse('super','Super Admin'),'mobile'),true,'a Uptime Super Admin');
 // One rule for the menu, the link and the page, on the view the login is on: desktop-only rights do not open the page on a phone.
 const desktopOnly={role:'user',permissions:{separateMisCredentials:true,misDesktopAccess:['Reports'],misMobileAccess:[]}};
 assert.equal(canAskTripException(desktopOnly,'desktop'),true);assert.equal(canAskTripException(desktopOnly,'mobile'),false);
 const main=read('../src/main.jsx');
 assert.match(main,/name==='Trip Exception Time'\)return canAskTripException\(session,responsiveMobile\?'mobile':'desktop'\)/,'the menu uses the shared rule on the current view');
 const reports=read('../src/operations-reports.jsx');
 assert.match(reports,/canAskException=\{canAskTripException\(session,misView\(\)\)\}/,'the reports screen hands the Trip Timing screen one boolean, for the current view');
 const timing=read('../src/trip-timing-report.jsx');
 assert.match(timing,/canAskException=false/,'the link is off unless the login may use the page');
 assert.match(timing,/\{canAskException&&<a className="tt-exception-link"/);
});

test('dates: today back to 30 days, nothing older, nothing in the future',async()=>{
 const {dateChoices,dayText}=await loadPage();
 const choices=dateChoices('2026-12-04');
 assert.equal(choices.length,31);
 assert.equal(choices[0],'2026-12-04');assert.equal(choices.at(-1),'2026-11-04');
 assert.equal(choices.includes('2026-11-03'),false);assert.equal(choices.includes('2026-12-05'),false);
 assert.equal(dayText('2026-12-04'),'04-12-26');
});

test('Send OTP sends the whole day sheet, and the breakfast form sends A, B and C with its from date',async()=>{
 const {dayBody,breakfastBody,blankStop,sendRequest}=await loadPage();
 const rows=[{shift:'II',from:'13:10',to:'13:40',reason:'Blasting',note:''},{shift:'III',from:'22:00',to:'23:30',reason:'Strike',note:'union meeting'},blankStop('I')];
 const body=dayBody({site:'Majri OC',date:'2026-12-03',items:rows});
 assert.deepEqual(body,{kind:'day',site:'Majri OC',date:'2026-12-03',items:[
  {shift:'II',from:'13:10',to:'13:40',reason:'Blasting',note:''},{shift:'III',from:'22:00',to:'23:30',reason:'Strike',note:'union meeting'}]},'every typed row, a blank row is not a stop');
 assert.deepEqual(dayBody({site:'Majri OC',date:'2026-12-03',items:[blankStop('I')]}).items,[],'a sheet with no stops is a sheet with no stops');
 const set=breakfastBody({site:'Majri OC',effectiveFrom:'2026-12-01',items:[{shift:'I',from:'09:00',to:'09:30'},{shift:'II',from:'16:00',to:'16:30'},{shift:'III',from:'',to:''}]});
 assert.deepEqual(set,{kind:'breakfast',site:'Majri OC',effectiveFrom:'2026-12-01',items:[{shift:'I',from:'09:00',to:'09:30',reason:'Breakfast',note:''},{shift:'II',from:'16:00',to:'16:30',reason:'Breakfast',note:''}]});
 const calls=[];
 const fetchFn=async(url,init)=>{calls.push({url,init});return answerOf(200,{id:'abc',sentTo:['Dhruv','Mohit'],expiresInMinutes:10,note:''});};
 const sent=await sendRequest({fetchFn,token:'T',body});
 assert.equal(sent.id,'abc');
 assert.equal(calls[0].url,'/api/log-books/trip-exceptions');
 assert.equal(calls[0].init.method,'POST');
 assert.equal(calls[0].init.headers.Authorization,'Bearer T');
 assert.deepEqual(JSON.parse(calls[0].init.body),body);
});

test('the code box posts to /verify; the server\'s words come back as they are',async()=>{
 const {verifyCode,sendRequest}=await loadPage();
 const calls=[];
 const ok=async(url,init)=>{calls.push({url,init});return answerOf(200,{approved:{id:'abc',approverName:'Dhruv',verifiedAt:'2026-12-04T08:30:00.000Z'}});};
 const done=await verifyCode({fetchFn:ok,token:'T',id:'abc',otp:' 123456 '});
 assert.equal(calls[0].url,'/api/log-books/trip-exceptions/abc/verify');
 assert.deepEqual(JSON.parse(calls[0].init.body),{otp:'123456'});
 assert.equal(done.approved.approverName,'Dhruv');
 const refuse=(status,error)=>async()=>answerOf(status,{error});
 await assert.rejects(verifyCode({fetchFn:refuse(400,'That code is not right. 3 tries left.'),token:'T',id:'abc',otp:'000000'}),{message:'That code is not right. 3 tries left.'});
 await assert.rejects(sendRequest({fetchFn:refuse(429,'Wait a minute before asking again.'),token:'T',body:{}}),{message:'Wait a minute before asking again.'});
 await assert.rejects(sendRequest({fetchFn:refuse(409,'The OTP could not reach Dhruv or Mohit: neither has connected Telegram.'),token:'T',body:{}}),{message:'The OTP could not reach Dhruv or Mohit: neither has connected Telegram.'});
 await assert.rejects(sendRequest({fetchFn:async()=>({ok:false,status:502,json:async()=>{throw new Error('not json');}}),token:'T',body:{}}),/could not be reached|unavailable|try again/i);
});

test('the waiting status says who was asked, when, and the note when one approver was skipped',async()=>{
 const {waitingText,sendAgainLeft,waitingSentAt}=await loadPage();
 const waiting={id:'abc',sentTo:['Dhruv','Mohit'],expiresAt:'2026-12-04T08:40:00.000Z'};
 assert.equal(waitingText(waiting),'Waiting for OTP — sent to Dhruv, Mohit at 14:00 (valid till 14:10)','times on the IST clock');
 assert.equal(waitingText({...waiting,sentTo:['Mohit']},'OTP sent to Mohit only (Dhruv has not connected Telegram)'),
  'Waiting for OTP — sent to Mohit at 14:00 (valid till 14:10). OTP sent to Mohit only (Dhruv has not connected Telegram)');
 assert.equal(sendAgainLeft(1000,1000),60);
 assert.equal(sendAgainLeft(1000,31000),30);
 assert.equal(sendAgainLeft(1000,61000),0);
 assert.equal(sendAgainLeft(0,10**9),0,'nothing sent by this page: the hold comes from the waiting request');
 // A request seen after a reload or a date switch: its sent time is read from its expiry, so Send again stays held for 60 s.
 const sent=Date.parse('2026-12-04T08:30:00.000Z'),waitingAt=at=>({id:'w',sentTo:['Dhruv'],expiresAt:new Date(at+10*60000).toISOString()});
 assert.equal(waitingSentAt(waitingAt(sent)),sent);
 assert.equal(sendAgainLeft(waitingSentAt(waitingAt(sent)),sent+20000),40,'sent 20 s ago, known only from expiresAt: 40 s left');
 assert.equal(sendAgainLeft(waitingSentAt(waitingAt(sent)),sent+61000),0);
 assert.equal(waitingSentAt({expiresAt:'nonsense'}),0);assert.equal(waitingSentAt(null),0);
});

test('each shift shows its Shift Master window, and a shift without one says so',async()=>{
 const {windowText,breakfastRows,sheetRows}=await loadPage();
 assert.equal(windowText('I',{start:'06:00',end:'14:00',minutes:480}),'Shift A · 06:00–14:00');
 assert.equal(windowText('III',null),'Shift C · no Shift Master time');
 assert.deepEqual(breakfastRows(null).map(r=>[r.shift,r.from,r.to]),[['I','',''],['II','',''],['III','','']]);
 assert.deepEqual(breakfastRows({items:[{shift:'II',from:'16:00',to:'16:30'}]}).map(r=>[r.shift,r.from,r.to]),[['I','',''],['II','16:00','16:30'],['III','','']]);
 assert.deepEqual(sheetRows({items:[{shift:'II',from:'13:10',to:'13:40',reason:'Blasting',note:''}]}),[{shift:'II',from:'13:10',to:'13:40',reason:'Blasting',note:''}]);
 assert.equal(sheetRows(null).length,0);
});

test('history rows: the spec\'s columns and the five statuses',async()=>{
 const {historyRows,statusName}=await loadPage();
 assert.deepEqual(['sent','approved','replaced','expired','cancelled'].map(statusName),['Waiting','Approved','Replaced','Expired','Cancelled']);
 const rows=historyRows([
  {id:'1',kind:'day',date:'2026-12-03',items:[{},{}],status:'approved',requestedName:'Site MIS',approverName:'Dhruv',verifiedAt:'2026-12-03T08:32:00.000Z'},
  {id:'2',kind:'breakfast',date:'2026-12-01',items:[{}],status:'sent',requestedName:'Site MIS',approverName:'',verifiedAt:null},
  {id:'3',kind:'day',date:'2026-12-02',items:[{}],status:'replaced',requestedName:'Site MIS',approverName:'Mohit',verifiedAt:'2026-12-02T08:00:00.000Z'}]);
 assert.deepEqual(rows[0],{id:'1',date:'2026-12-03',dateText:'03-12-26',what:'Day sheet (2 stops)',status:'Approved',askedBy:'Site MIS',approvedBy:'Dhruv',when:'03-12-26 14:02',whenIso:'2026-12-03 14:02'});
 assert.equal(rows[1].what,'Breakfast from 01-12-26');assert.equal(rows[1].status,'Waiting');assert.equal(rows[1].approvedBy,'—');assert.equal(rows[1].when,'—');
 assert.equal(rows[2].what,'Day sheet (1 stop)');
});

test('the page draws the three Steps, the windows, the code box and the history',async()=>{
 const {default:Page}=await loadPage();
 const windows={I:{start:'06:00',end:'14:00',minutes:480},II:{start:'14:00',end:'22:00',minutes:480},III:null};
 const data={site:'majri oc',siteLabel:'Majri OC',date:'2026-12-03',windows,
  breakfast:{current:{id:'b',items:[{shift:'I',from:'09:00',to:'09:30',reason:'Breakfast',note:''}],approverName:'Mohit',verifiedAt:'2026-12-01T05:00:00.000Z',effectiveFrom:'2026-12-01'},versions:[],waiting:null},
  day:{approved:null,waiting:{id:'w1',sentTo:['Dhruv','Mohit'],expiresAt:'2026-12-04T08:40:00.000Z'}},
  history:[{id:'1',kind:'day',date:'2026-12-03',items:[{}],status:'approved',requestedName:'Site MIS',approverName:'Dhruv',verifiedAt:'2026-12-03T08:32:00.000Z'}]};
 const {dateChoices}=await loadPage();
 const istToday=new Date(Date.now()+330*60000).toISOString().slice(0,10),offered=dateChoices(istToday);
 const tooOld=new Date(offered.at(-1)+'T00:00:00Z');tooOld.setUTCDate(tooOld.getUTCDate()-1);
 fed={sites:['Majri OC','Sasti OC'],sitesLoading:false,site:'Majri OC',date:istToday,data,rows:[{shift:'II',from:'13:10',to:'13:40',reason:'Blasting',note:''}]};
 const html=renderToStaticMarkup(React.createElement(Page,{session:{token:'T'},ReportSection}));
 for(const text of ['Trip Exception Time','Step 1 · Breakfast','Step 2 · Daily stops','Step 3 · History','Majri OC','Shift A · 06:00–14:00','Shift C · no Shift Master time','Waiting for OTP — sent to Dhruv, Mohit','Send OTP','Approve','Send again','Change breakfast','Add stop','Day sheet (1 stop)'])
  assert.ok(html.includes(text),text+' on the page');
 assert.equal(html.includes('value="'+tooOld.toISOString().slice(0,10)+'"'),false,'no date older than 30 days is offered');
 assert.ok(html.includes('value="'+offered.at(-1)+'"'),'the 30th day back is');
 assert.ok(html.includes('value="'+istToday+'"'),'today is');
 assert.match(html,/Blasting/);
 assert.equal(html.includes('Sasti OC</option>')&&html.includes('Majri OC</option>'),true,'the login\'s sites are in the picker');
 fed={sites:[],sitesLoading:false,site:'',data:null};
 assert.match(renderToStaticMarkup(React.createElement(Page,{session:{token:'T'},ReportSection})),/No site is open to this login/);
});

test('source: errors shown as worded, Send again is held for 60 s, history is sortable and prints',()=>{
 const view=read('../src/trip-exception-time.jsx');
 assert.match(view,/role="alert"/,'the server\'s error is shown');
 assert.match(view,/sendAgainLeft/);
 assert.match(view,/reportKey="Trip exception history"/);
 assert.match(view,/title=\{'Step 3 · History/);
 assert.match(view,/displaySiteName/,'sites by OC name');
 assert.equal(/localStorage|sessionStorage/.test(view),false,'nothing kept in the browser');
 assert.equal(/\bOTP\b[^\n]*(console\.|JSON\.stringify\(otp)/.test(view),false);
 assert.match(view,/waitingSentAt\(waiting\)/,'Send again reads its hold from the waiting request too');
});

test('the page\'s CSS styles only its own boxes: no bare button, label, select or input under the page',()=>{
 const css=read('../src/trip-exception-time.css').replace(/\/\*[\s\S]*?\*\//g,'');
 for(const rule of css.split('}').map(part=>part.split('{')[0].trim()).filter(Boolean))for(const selector of rule.split(',')){
  assert.equal(/^\.trip-exception-time\s+(button|label|select|input)\b/.test(selector.trim()),false,'bare element selector: '+selector.trim());
 }
 assert.match(css,/:is\(\.te-form,\.te-code,\.te-actions\) button/,'the buttons are scoped to the page\'s own boxes');
});

test('Send again posts the waiting request\'s own content, not the editor (I2)',async()=>{
 const {sendAgainBody}=await loadPage();
 const waitingDay={id:'w',sentTo:['Dhruv'],expiresAt:'2026-12-04T08:40:00.000Z',items:[{shift:'II',from:'16:00',to:'16:30',reason:'Blasting',note:''}]};
 assert.deepEqual(sendAgainBody('day',{site:'Majri OC',date:'2026-12-03',waiting:waitingDay}),{kind:'day',site:'Majri OC',date:'2026-12-03',items:waitingDay.items});
 const waitingBreakfast={id:'b',sentTo:['Mohit'],expiresAt:'2026-12-04T08:40:00.000Z',effectiveFrom:'2026-11-20',items:[{shift:'I',from:'09:00',to:'09:30',reason:'Breakfast',note:''}]};
 assert.deepEqual(sendAgainBody('breakfast',{site:'Majri OC',date:'2026-12-03',waiting:waitingBreakfast}),{kind:'breakfast',site:'Majri OC',effectiveFrom:'2026-11-20',items:waitingBreakfast.items},'the waiting from date, not today');
 const view=read('../src/trip-exception-time.jsx');
 assert.match(view,/send\('day',\{again:true\}\)/);assert.match(view,/send\('breakfast',\{again:true\}\)/);
 assert.match(view,/again\?sendAgainBody\(/,'Send again builds its body from waiting');
});

test('a Step 2 date change does not wipe an unsent breakfast form (I2)',()=>{
 const view=read('../src/trip-exception-time.jsx');
 assert.match(view,/mode!=='day'\|\|!bfOpenRef\.current/,'the day load leaves open breakfast lines alone');
 assert.match(view,/void load\(siteChanged\?'site':'day'\)/);
 assert.match(view,/if\(siteChanged\)\{setBfNote\(''\);setBfSentAt\(0\);setBfOpen\(false\);setBfFrom\(today\)/,'only a site switch resets breakfast');
});

test('history When sorts on the ISO value and shows the asked time for a row that was not approved (M10)',async()=>{
 const {historyRows}=await loadPage();
 const rows=historyRows([
  {id:'1',kind:'day',date:'2026-12-03',items:[{}],status:'approved',requestedName:'S',approverName:'Dhruv',verifiedAt:'2026-12-03T08:32:00.000Z',requestedAt:'2026-12-03T08:20:00.000Z'},
  {id:'2',kind:'day',date:'2026-12-02',items:[{}],status:'expired',requestedName:'S',approverName:'',verifiedAt:null,requestedAt:'2026-12-02T04:00:00.000Z'},
  {id:'3',kind:'day',date:'2026-11-30',items:[{}],status:'sent',requestedName:'S',approverName:'',verifiedAt:null,requestedAt:'2026-11-30T04:00:00.000Z'}]);
 assert.equal(rows[1].when,'02-12-26 09:30');assert.equal(rows[1].whenIso,'2026-12-02 09:30');
 assert.deepEqual([...rows].sort((a,b)=>a.whenIso.localeCompare(b.whenIso)).map(r=>r.id),['3','2','1'],'dd-mm-yy text would sort 02-12 before 30-11');
 const view=read('../src/trip-exception-time.jsx');
 assert.match(view,/\{key:'when',label:'When',value:r=>r\.whenIso,render:r=>r\.when\}/);
});

test('Step 2 prints the approved day sheet (M8) and a refusal shows in the section that acted (M7)',async()=>{
 const {daySheetRows,default:Page}=await loadPage();
 assert.deepEqual(daySheetRows({approverName:'Dhruv',items:[{shift:'II',from:'13:10',to:'13:40',reason:'Other',note:'pump'}]},'Majri OC'),
  [{id:0,site:'Majri OC',shift:'Shift B',from:'13:10',to:'13:40',reason:'Other',note:'pump',approvedBy:'Dhruv'}]);
 const view=read('../src/trip-exception-time.jsx');
 assert.match(view,/rows=\{daySheet\} columns=\{daySheetColumns\}/,'Step 2 hands its rows to Smart Print');
 const data={site:'majri oc',siteLabel:'Majri OC',date:'2026-12-03',windows:{I:null,II:null,III:null},breakfast:{current:null,versions:[],waiting:null},day:{approved:null,waiting:null},history:[]};
 const base={sites:['Majri OC'],sitesLoading:false,site:'Majri OC',date:'2026-12-03',data,rows:[]};
 const where=html=>{const sections=html.split('<section data-title=').slice(1);return sections.map(part=>/role="alert"/.test(part)?part.slice(1,12):'').filter(Boolean);};
 fed={...base,errors:{day:'Shift A: 25:00 is wrong'}};
 let html=renderToStaticMarkup(React.createElement(Page,{session:{token:'T'},ReportSection}));
 assert.ok(html.includes('Shift A: 25:00 is wrong'));assert.deepEqual(where(html),['Step 2 · Da']);
 fed={...base,errors:{breakfast:'Enter at least one breakfast time.'}};
 html=renderToStaticMarkup(React.createElement(Page,{session:{token:'T'},ReportSection}));
 assert.deepEqual(where(html),['Step 1 · Br']);
 fed={...base,errors:{page:'The server could not be reached. Try again.'}};
 html=renderToStaticMarkup(React.createElement(Page,{session:{token:'T'},ReportSection}));
 assert.ok(html.includes('The server could not be reached'));assert.deepEqual(where(html),[]);
 assert.match(view,/last '\+HISTORY_DAYS\+' days'\}/);
 assert.equal(view.includes('in the last 60 days'),false,'the empty history text uses HISTORY_DAYS');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';
import {tabUsageSheets,menuCatalogue,tabUsageReport,usageTarget,usageKey,USAGE_WINDOWS,FEW_CLICKS,tabLabel,innerTabName,stripSkipped,innerItems,innerKey,INNER_LIMIT} from '../shared/tab-usage.mjs';
import {trackInnerTabs,isStrip,isSelected} from '../src/tab-usage-inner.mjs';
import {registerTabUsageRoutes} from '../server/routes/tab-usage.mjs';
import {misRequestAllowed,misPageAllowed} from '../shared/mis-application-access.mjs';

const groups=[
 {name:'Masters',pages:['Users & employees',{label:'Sync all masters',page:'Pulse Master Sync'}]},
 {name:'MIS',pages:[{label:'Vehicle Log Book (VLB)',page:'Vehicle Log Book Options',activePages:['Vehicle Log Book','Trip Card Bulk Scan']}]},
 {name:'Reports',pages:['VLB Reports',{label:'Production',children:[{label:'Trip report',page:'Reports',reportCategory:'operations-trip'}]}]},
 {name:'Tickets',direct:true,pages:['Tickets']},
];
const label=name=>name==='Users & employees'?'Login Details':name==='Vehicle Log Book'?'VLB Manual':name;

test('the catalogue lists every tab and subtab of the menu once, with the menu path that leads to it',()=>{
 const list=menuCatalogue(groups,label);
 assert.deepEqual(list.map(entry=>[entry.key,entry.place.join(' › ')]),[
  ['Dashboard','Dashboard'],['Fleet reconciliation','Fleet reconciliation'],
  ['Users & employees','Masters › Login Details'],['Pulse Master Sync','Masters › Sync all masters'],
  ['Vehicle Log Book Options','MIS › Vehicle Log Book (VLB)'],['Vehicle Log Book','MIS › Vehicle Log Book (VLB) › VLB Manual'],
  ['Trip Card Bulk Scan','MIS › Vehicle Log Book (VLB) › Trip Card Bulk Scan'],
  ['VLB Reports','Reports › VLB Reports'],['Reports|operations-trip','Reports › Production › Trip report'],['Tickets','Tickets']]);
 assert.equal(menuCatalogue([...groups,...groups],label).length,list.length,'a page named twice is one line');
});

test('only the Reports page carries the report chosen inside it',()=>{
 assert.deepEqual(usageTarget('Reports','operations-trip'),{page:'Reports',sub:'operations-trip'});
 assert.deepEqual(usageTarget('Tickets','operations-trip'),{page:'Tickets',sub:''});
 assert.equal(usageTarget('x'.repeat(500)).page.length,120);
 assert.equal(usageKey('Reports','operations-trip'),'Reports|operations-trip');
});

test('the report: not used in 10, 20 and 30 days, and used but clicked less than 20 times',()=>{
 const catalogue=menuCatalogue(groups,label),today='2026-12-31';
 const days=[
  {day:'2026-12-31',page:'Dashboard',sub:'',opens:40},              // busy today
  {day:'2026-12-25',page:'Tickets',sub:'',opens:3},                 // 6 days ago: used, few clicks, in every window
  {day:'2026-12-17',page:'VLB Reports',sub:'',opens:19},            // 14 days ago: not in 10, few in 20 and 30
  {day:'2026-12-06',page:'Reports',sub:'operations-trip',opens:25}, // 25 days ago: not in 10 or 20, 25 clicks in 30
  {day:'2026-12-02',page:'Users & employees',sub:'',opens:2},       // 29 days ago: the last day of the 30
  {day:'2026-12-01',page:'Pulse Master Sync',sub:'',opens:9},       // 30 days ago: outside every window
  {day:'2026-12-30',page:'Salary Tracker',sub:'',opens:1},          // opened by an address, not in the menu
 ];
 const last=[...days.map(({day,page,sub})=>({day,page,sub})),{day:'2026-10-01',page:'Vehicle Log Book',sub:''}];
 const report=tabUsageReport({catalogue,days,last,today,since:'2026-09-01'});
 const keys=id=>report.lines.find(line=>line.id===id).tabs.map(tab=>tab.key).sort();
 assert.deepEqual(report.lines.map(line=>line.id),['unused-10','unused-20','unused-30','few-10','few-20','few-30','all']);
 assert.ok(report.lines.every(line=>!line.partial));
 const never=['Fleet reconciliation','Trip Card Bulk Scan','Vehicle Log Book','Vehicle Log Book Options'];
 assert.deepEqual(keys('unused-30'),[...never,'Pulse Master Sync'].sort());
 assert.deepEqual(keys('unused-20'),[...never,'Pulse Master Sync','Reports|operations-trip','Users & employees'].sort());
 assert.deepEqual(keys('unused-10'),[...never,'Pulse Master Sync','Reports|operations-trip','Users & employees','VLB Reports'].sort());
 assert.deepEqual(keys('few-10'),['Salary Tracker','Tickets']);
 assert.deepEqual(keys('few-20'),['Salary Tracker','Tickets','VLB Reports']);
 assert.deepEqual(keys('few-30'),['Salary Tracker','Tickets','Users & employees','VLB Reports'],`${FEW_CLICKS} clicks or more is not few`);
 assert.equal(report.tabs.length,catalogue.length+1);
 const by=key=>report.tabs.find(tab=>tab.key===key);
 assert.deepEqual(by('Reports|operations-trip'),{key:'Reports|operations-trip',menu:'Reports',tab:'Production',subtab:'Trip report',inside:'',lastOpened:'2026-12-06',daysSince:25,clicks:{10:0,20:0,30:25}});
 assert.deepEqual([by('Vehicle Log Book').lastOpened,by('Vehicle Log Book').daysSince,by('Vehicle Log Book').subtab],['2026-10-01',91,'VLB Manual']);
 assert.deepEqual([by('Fleet reconciliation').lastOpened,by('Fleet reconciliation').daysSince],['',null]);
 assert.deepEqual([by('Salary Tracker').menu,by('Salary Tracker').tab],['Not in the menu','Salary Tracker']);
 assert.deepEqual(USAGE_WINDOWS,[10,20,30]);
});

test('a window longer than the days counted so far is marked, never passed off as complete',()=>{
 const report=tabUsageReport({catalogue:menuCatalogue(groups,label),days:[],last:[],today:'2026-12-20',since:'2026-12-06'});
 assert.equal(report.counted,15);
 assert.deepEqual(report.lines.map(line=>line.partial),[false,true,true,false,true,true,false]);
});

function routes(pool){
 const held={};
 const guard=name=>Object.assign(()=>{}, {guard:name});
 const app={post:(path,...h)=>{held['POST '+path]=h;},get:(path,...h)=>{held['GET '+path]=h;}};
 const session=guard('session'),administrator=guard('administrator');
 registerTabUsageRoutes(app,{pool,requireSession:session,requireAdministrator:administrator});
 const call=async(key,req={})=>{let status=200,body,ended=false;const res={status(code){status=code;return res;},json(value){body=value;return res;},set(){return res;},end(){ended=true;return res;}};
  await held[key].at(-1)(req,res,error=>{throw error;});return {status,body,ended,req};};
 return {held,call};
}

test('an opening adds one to the day\'s count of that tab and writes no audit line; the table is made once',async()=>{
 const queries=[];
 const {held,call}=routes({query:async(sql,values)=>{queries.push([sql,values]);return {rows:[]};}});
 assert.deepEqual(held['POST /api/tab-usage'].slice(0,-1).map(g=>g.guard),['session'],'every signed-in login reports its tabs');
 assert.deepEqual(held['GET /api/tab-usage'].slice(0,-1).map(g=>g.guard),['session','administrator']);
 const first=await call('POST /api/tab-usage',{body:{page:' Reports ',sub:'operations-trip'}});
 assert.deepEqual([first.status,first.ended,first.req.audit],[204,true,false]);
 await call('POST /api/tab-usage',{body:{page:'Tickets',sub:'ignored outside Reports'}});
 const empty=await call('POST /api/tab-usage',{body:{}});
 assert.equal(empty.status,204);
 assert.equal(queries.filter(([sql])=>/CREATE TABLE IF NOT EXISTS mis_tab_usage/.test(sql)).length,1);
 const writes=queries.filter(([sql])=>/^INSERT INTO mis_tab_usage/.test(sql));
 assert.deepEqual(writes.map(([,values])=>values),[['Reports','operations-trip'],['Tickets','']]);
 assert.match(writes[0][0],/ON CONFLICT \(day,page,sub\) DO UPDATE SET opens=mis_tab_usage\.opens\+1/);
 assert.match(writes[0][0],/Asia\/Kolkata/,'a day is an India day');
});

test('the read gives today, the day counting began, the last 30 days and the latest day of every tab',async()=>{
 const {call}=routes({query:async sql=>/AS today/.test(sql)?{rows:[{today:'2026-12-31',since:'2026-12-06'}]}:/FROM mis_tab_usage GROUP BY page,sub/.test(sql)?{rows:[{page:'Tickets',sub:'',day:'2026-12-25'}]}:/FROM mis_tab_usage WHERE day>/.test(sql)?{rows:[{day:'2026-12-25',page:'Tickets',sub:'',opens:3}]}:{rows:[]}});
 const answer=await call('GET /api/tab-usage');
 assert.deepEqual(answer.body,{today:'2026-12-31',since:'2026-12-06',days:[{day:'2026-12-25',page:'Tickets',sub:'',opens:3}],last:[{page:'Tickets',sub:'',day:'2026-12-25'}],inner:{since:'2026-12-31',days:[],last:[],seen:[]}});
});

test('PostgreSQL: openings are added up by India day, and the read leaves out a day older than 30 days',async t=>{
 const {PGlite}=await import('@electric-sql/pglite');
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE app_metadata (key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
 const {call}=routes({query:(sql,values)=>values?db.query(sql,values):db.exec(sql).then(results=>results.at(-1))});
 for(const page of ['Tickets','Tickets','Reports'])await call('POST /api/tab-usage',{body:{page,sub:'operations-trip'}});
 await db.exec(`INSERT INTO mis_tab_usage (day,page,sub,opens) VALUES ((NOW() AT TIME ZONE 'Asia/Kolkata')::date-29,'Old edge','',4),((NOW() AT TIME ZONE 'Asia/Kolkata')::date-30,'Too old','',7)`);
 const {body}=await call('GET /api/tab-usage');
 assert.match(body.today,/^\d{4}-\d{2}-\d{2}$/);assert.equal(body.since,body.today);
 assert.deepEqual(body.days.map(row=>[row.page,row.sub,row.opens]).sort(),[['Old edge','',4],['Reports','operations-trip',1],['Tickets','',2]]);
 assert.deepEqual(body.last.map(row=>row.page).sort(),['Old edge','Reports','Tickets','Too old']);
 const report=tabUsageReport({catalogue:menuCatalogue(groups,label),...body});
 assert.deepEqual(report.tabs.find(tab=>tab.key==='Tickets').clicks,{10:2,20:2,30:2});
 assert.deepEqual([report.tabs.find(tab=>tab.key==='Too old').daysSince,report.tabs.find(tab=>tab.key==='Old edge').clicks[30]],[30,4]);
});

test('a site MIS login may report its tabs but not read the report; an MIS administrator opens the page',()=>{
 const user={role:'super',permissions:{separateMisCredentials:true,misDesktopAccess:['Vehicle Log Book']}};
 const admin={role:'super',permissions:{separateMisCredentials:true,misDesktopAccess:['Users & employees']}};
 const allowed=(session,method)=>misRequestAllowed(session,{path:'/api/tab-usage',method});
 assert.deepEqual([allowed(user,'POST'),allowed(user,'GET'),allowed(admin,'GET'),allowed(admin,'POST')],[true,false,true,true]);
 assert.deepEqual([misPageAllowed(user,'Tab Usage'),misPageAllowed(admin,'Tab Usage')],[false,true]);
});

test('the app counts each tab opening, and the report page gets the whole menu',()=>{
 const main=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');
 assert.match(main,/fetch\("\/api\/tab-usage", \{method:"POST"/);
 assert.match(main,/\}, \[active,activeReportCategory,session\?\.token\]\);/,'a report chosen inside Reports is counted too');
 assert.match(main,/groups=\{erpMenuGroups\(canOpenAdminPage\)\.filter\(group=>group\.pages\.length\|\|group\.keepEmpty\)\}/,'the sidebar and the report read one list');
 assert.match(main,/catalogue=\{menuCatalogue\(erpMenuGroups\(\(\)=>true\),navigationLabel\)\}/,'every tab, also those this login may not open');
 const screen=readFileSync(new URL('../src/tab-usage.jsx',import.meta.url),'utf8');
 assert.match(screen,/title="Step 1 · Tab usage"/);assert.match(screen,/title=\{`Step 2 · \$\{line\.label\}`\}/);
});

test('the screen: Step 1 the seven lines, Step 2 the tabs of the line pressed, and a note while 30 days are not yet counted',async()=>{
 const [{default:React},{renderToStaticMarkup},{transformWithOxc}]=await Promise.all([import('react'),import('react-dom/server'),import('vite')]);
 const h=React.createElement;
 const source=readFileSync(new URL('../src/tab-usage.jsx',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export default /gm,'');
 const {code}=await transformWithOxc(source,'tab-usage.jsx',{jsx:{runtime:'classic'}});
 const data={today:'2026-12-20',since:'2026-12-06',days:[{day:'2026-12-19',page:'Tickets',sub:'',opens:3}],last:[{day:'2026-12-19',page:'Tickets',sub:''}]};
 // The page's four states in the order it asks for them: what was read, the error, reading, the line pressed.
 const draw=pick=>{const states=[data,'',false,pick];let at=0;
  const TabUsage=new Function('React','useEffect','useMemo','useState','tabUsageReport','USAGE_WINDOWS','FEW_CLICKS',code+';return TabUsage;')(React,()=>{},make=>make(),()=>[states[at++],()=>{}],tabUsageReport,USAGE_WINDOWS,FEW_CLICKS);
  const Section=({title,rows,columns,rowKey})=>h('section',{'data-title':title},h('table',null,h('thead',null,h('tr',null,columns.map(c=>h('th',{key:c.key},c.label)))),h('tbody',null,rows.map(row=>h('tr',{key:rowKey(row)},columns.map(c=>h('td',{key:c.key},String(c.value(row)))))))));
  return renderToStaticMarkup(h(()=>TabUsage({token:'t',ReportSection:Section,catalogue:menuCatalogue(groups,label)})));};
 const lines=html=>[...html.matchAll(/<tr>(.*?)<\/tr>/gs)].map(m=>[...m[1].matchAll(/<t[hd]>(.*?)<\/t[hd]>/gs)].map(c=>c[1].replace(/&#x27;/g,"'")));
 const first=draw('');
 assert.match(first,/Counting began on 06-12-2026 · 15 days counted · 10 tabs and subtabs/);
 assert.match(first,/Tab openings were not kept before 06-12-2026/);
 assert.doesNotMatch(first,/Step 2/);
 assert.deepEqual(lines(first),[['Report','Tabs and subtabs','Note'],
  ['Not used in the last 10 days','9',''],['Not used in the last 20 days','9','Counted for 15 of 20 days so far'],['Not used in the last 30 days or more','9','Counted for 15 of 30 days so far'],
  ['Used in the last 10 days, clicked less than 20 times','1',''],['Used in the last 20 days, clicked less than 20 times','1','Counted for 15 of 20 days so far'],['Used in the last 30 days, clicked less than 20 times','1','Counted for 15 of 30 days so far'],
  ['All tabs and subtabs','10','']]);
 const second=draw('few-10');
 assert.match(second,/data-title="Step 2 · Used in the last 10 days, clicked less than 20 times"/);
 assert.deepEqual(lines(second).slice(-2),[['Menu','Tab','Subtab','Subtab inside the page','Last opened','Days since last opened','Clicks in last 10 days','Clicks in last 20 days','Clicks in last 30 days'],['Tickets','','','','19-12-2026','1','3','3','3']]);
 assert.deepEqual(lines(draw('unused-10')).at(-1).slice(0,6),['Reports','Production','Trip report','','Not opened since counting began','']);
});

// ---- Subtabs inside a page (owner, 6 Dec 2026: "also count the subtabs inside each page") ----

test('a subtab is named by its strip and its words; a count at the end is not part of the name; filters are left out',()=>{
 assert.deepEqual(['Pending (3)','All 12','Sr 1 · Salary status','All shifts 5',' VLB  Manual ','Last 24 hours','12'].map(tabLabel),['Pending','All','Sr 1 · Salary status','All shifts','VLB Manual','Last 24 hours','']);
 assert.equal(innerTabName('Salary sections','Master 5'),'Salary sections › Master');
 assert.equal(innerTabName('','All'),'All');assert.equal(innerTabName('Stage','7'),'');
 assert.deepEqual(['Batch sites','Sites','Assigned sites','Chart records by region','Hierarchy site regions','Shift Master filter','Region choices','Login options'].map(stripSkipped),Array(8).fill(true));
 assert.deepEqual(['Site Sheet vs Trip Card','Salary sections','Report view','Log book of the sheet',''].map(stripSkipped),Array(5).fill(false));
 assert.deepEqual(innerItems([{name:' A ',opened:false},{name:'A',opened:true},{name:''},{name:'B'},'x']),[{name:'A',opened:true},{name:'B',opened:false}]);
 assert.equal(innerItems(Array.from({length:200},(_,i)=>({name:'T'+i}))).length,INNER_LIMIT);
});

test('the report lists a subtab under its tab once a page has shown it, with its own clicks',()=>{
 const catalogue=menuCatalogue(groups,label),today='2026-12-31';
 const inner={since:'2026-09-01',
  seen:[{page:'Tickets',sub:'',name:'Ticket status › Open'},{page:'Tickets',sub:'',name:'Ticket status › Closed'},{page:'Reports',sub:'operations-trip',name:'Report view › Overlaps'},{page:'Salary Tracker',sub:'',name:'Steps'}],
  days:[{day:'2026-12-30',page:'Tickets',sub:'',name:'Ticket status › Open',opens:5},{day:'2026-12-10',page:'Tickets',sub:'',name:'Ticket status › Old',opens:30}],
  last:[{page:'Tickets',sub:'',name:'Ticket status › Open',day:'2026-12-30'},{page:'Tickets',sub:'',name:'Ticket status › Old',day:'2026-12-10'}]};
 const report=tabUsageReport({catalogue,days:[{day:'2026-12-30',page:'Tickets',sub:'',opens:50}],last:[{day:'2026-12-30',page:'Tickets',sub:''}],today,since:'2026-09-01',inner});
 const by=key=>report.tabs.find(tab=>tab.key===key);
 assert.deepEqual(by(innerKey('Tickets','','Ticket status › Open')),{key:'Tickets#Ticket status › Open',menu:'Tickets',tab:'',subtab:'',inside:'Ticket status › Open',lastOpened:'2026-12-30',daysSince:1,clicks:{10:5,20:5,30:5}});
 assert.deepEqual(report.tabs.slice(report.tabs.findIndex(tab=>tab.key==='Tickets')).map(tab=>tab.inside).slice(0,4),['','Ticket status › Closed','Ticket status › Old','Ticket status › Open'],'a tab, then its subtabs by name');
 const keys=id=>report.lines.find(line=>line.id===id).tabs.map(tab=>tab.key);
 assert.ok(keys('unused-30').includes('Tickets#Ticket status › Closed'),'shown but never opened');
 assert.ok(keys('unused-20').includes('Tickets#Ticket status › Old')&&!keys('unused-30').includes('Tickets#Ticket status › Old'));
 assert.ok(keys('few-10').includes('Tickets#Ticket status › Open')&&!keys('few-10').includes('Tickets'));
 assert.deepEqual([by('Reports|operations-trip#Report view › Overlaps').subtab,by('Reports|operations-trip#Report view › Overlaps').inside],['Trip report','Report view › Overlaps']);
 assert.deepEqual([by('Salary Tracker#Steps').menu,by('Salary Tracker').menu],['Not in the menu','Not in the menu'],'a page only its subtabs name is listed too');
});

test('the days counted are those of whichever counting began later',()=>{
 const report=tabUsageReport({catalogue:[],today:'2026-12-31',since:'2026-12-06',inner:{since:'2026-12-20',days:[],last:[],seen:[]}});
 assert.deepEqual([report.since,report.innerSince,report.counted],['2026-12-20','2026-12-20',12]);
 assert.equal(tabUsageReport({catalogue:[],today:'2026-12-31',since:'2026-12-06',inner:{since:'2026-12-06',days:[],last:[],seen:[]}}).counted,26);
});

// A screen of plain objects, enough for what the watcher asks of the page.
function fakeScreen(){
 const matches=(node,selector)=>selector.split(',').some(part=>{part=part.trim();
  if(part==='button')return node.tag==='button';
  if(part==='#admin-primary-navigation')return node.attrs.id==='admin-primary-navigation';
  const attribute=part.match(/^\[([a-z-]+)(\*)?="([^"]*)"\]$/);
  if(attribute)return attribute[2]?String(node.attrs[attribute[1]]||'').includes(attribute[3]):node.attrs[attribute[1]]===attribute[3];
  throw Error('selector not known to the test: '+part);});
 const make=(tag,attrs={},children=[])=>{const node={tag,attrs:{...attrs},children:[],parentElement:null,
  getAttribute:name=>node.attrs[name]??null,hasAttribute:name=>name in node.attrs,
  get textContent(){return node.text??node.children.map(child=>child.textContent).join(' ');},
  closest:selector=>{for(let at=node;at;at=at.parentElement)if(matches(at,selector))return at;return null;},
  querySelectorAll:selector=>{const found=[];const walk=from=>from.children.forEach(child=>{if(matches(child,selector))found.push(child);walk(child);});walk(node);return found;},
  append:(...more)=>{more.forEach(child=>{child.parentElement=node;node.children.push(child);});return node;}};
  node.append(...children);return node;};
 const button=(text,attrs={})=>Object.assign(make('button',attrs),{text});
 const listeners=[];
 const root=make('body');root.addEventListener=(type,handler)=>listeners.push(handler);root.removeEventListener=(type,handler)=>listeners.splice(listeners.indexOf(handler),1);
 return {root,make,button,press:node=>listeners.forEach(handler=>handler({target:node})),listeners};
}

test('the watcher tells which subtabs the page shows, counts the one it opens on once a visit and every one pressed',()=>{
 const {root,make,button,press,listeners}=fakeScreen();
 const open=button('Open 4',{role:'tab','aria-selected':'true'}),closed=button('Closed',{role:'tab','aria-selected':'false'});
 const data=button('Data report',{class:'selected','aria-pressed':'true'}),cards=button('Cards'),remove=button('Delete PDF',{'data-tab-usage':'off'});
 root.append(
  make('aside',{id:'admin-primary-navigation'},[make('div',{role:'tablist'},[button('Menu entry')])]),
  make('div',{role:'tablist','aria-label':'Ticket status'},[open,closed]),
  make('nav',{class:'scan-workflow-tabs'},[remove,data,make('span',{},[cards])]),
  make('div',{role:'tablist','aria-label':'Batch sites'},[button('Majri OC',{'aria-selected':'true'})]),
  make('div',{role:'tablist','data-tab-usage':'off'},[button('Sheet1',{'aria-selected':'true'})]),
  make('div',{class:'tab-usage tabstrip'},[button('Not a strip')]));
 assert.deepEqual([isStrip(open.parentElement),isStrip(root.children.at(-1)),isSelected(open),isSelected(closed),isSelected(data)],[true,false,true,false,true]);
 const sent=[];let on={page:'Tickets',sub:''},day='Mon';
 const timers=[];const realSet=globalThis.setTimeout,realClear=globalThis.clearTimeout;
 globalThis.setTimeout=fn=>{timers.push(fn);return timers.length;};globalThis.clearTimeout=()=>{};
 try{
  const stop=trackInnerTabs({target:()=>on,send:(target,items)=>sent.push([usageKey(target.page,target.sub),items.map(item=>item.name+(item.opened?' +1':''))]),root,today:()=>day});
  const scan=()=>timers.at(-1)();
  scan();
  assert.deepEqual(sent,[['Tickets',['Ticket status › Open +1','Ticket status › Closed','Data report +1','Cards']]],'the sidebar, the site strip, the strip and the button switched off are not subtabs');
  sent.length=0;scan();assert.deepEqual(sent,[],'nothing new on the same visit');
  press(closed);press(closed.parentElement);press(remove);press(root.children[0].children[0].children[0]);press(root.children[3].children[0]);
  assert.deepEqual(sent,[['Tickets',['Ticket status › Closed +1']]],'a press of a subtab is one opening; nothing else is');
  sent.length=0;on={page:'Reports',sub:'operations-trip'};scan();
  assert.deepEqual(sent,[['Reports|operations-trip',['Ticket status › Open +1','Ticket status › Closed','Data report +1','Cards']]],'another page: its own subtabs, the one it opens on counted again');
  sent.length=0;on={page:'Tickets',sub:''};scan();
  assert.deepEqual(sent,[['Tickets',['Ticket status › Open +1','Data report +1']]],'a visit again counts the opening, and tells nothing twice in a day');
  sent.length=0;day='Tue';scan();
  assert.deepEqual(sent,[['Tickets',['Ticket status › Open','Ticket status › Closed','Data report','Cards']]],'the next day the subtabs are told as shown again, with no opening');
  sent.length=0;on=null;scan();press(closed);assert.deepEqual(sent,[],'nothing is counted outside the menu shell');
  stop();assert.equal(listeners.length,0);
 }finally{globalThis.setTimeout=realSet;globalThis.clearTimeout=realClear;}
});

test('PostgreSQL: subtabs are noted as shown and counted when opened; the read gives them',async t=>{
 const {PGlite}=await import('@electric-sql/pglite');
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE app_metadata (key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
 const {call}=routes({query:(sql,values)=>values?db.query(sql,values):db.exec(sql).then(results=>results.at(-1))});
 const post=inner=>call('POST /api/tab-usage',{body:{page:'Tickets',sub:'',inner}});
 const first=await post([{name:'Ticket status › Open',opened:true},{name:'Ticket status › Closed',opened:false},{name:'Ticket status › Open',opened:false}]);
 assert.deepEqual([first.status,first.req.audit],[204,false]);
 await post([{name:'Ticket status › Open',opened:true}]);await post([]);
 await db.exec(`INSERT INTO mis_tab_usage_seen VALUES ('Tickets','','Gone',(NOW() AT TIME ZONE 'Asia/Kolkata')::date-90,(NOW() AT TIME ZONE 'Asia/Kolkata')::date-30)`);
 const {body}=await call('GET /api/tab-usage');
 assert.deepEqual(body.days,[],'a subtab is not an opening of the page');
 assert.equal(body.inner.since,body.today);
 assert.deepEqual(body.inner.days.map(row=>[row.page,row.name,row.opens]),[['Tickets','Ticket status › Open',2]]);
 assert.deepEqual(body.inner.last.map(row=>[row.name,row.day]),[['Ticket status › Open',body.today]]);
 assert.deepEqual(body.inner.seen.map(row=>row.name),['Ticket status › Closed','Ticket status › Open'],'one not shown for 30 days has left the list');
 const report=tabUsageReport({catalogue:menuCatalogue(groups,label),...body});
 assert.deepEqual(report.tabs.filter(tab=>tab.inside).map(tab=>[tab.menu,tab.inside,tab.clicks[10]]),[['Tickets','Ticket status › Closed',0],['Tickets','Ticket status › Open',2]]);
});

test('the app watches the page on screen for its subtabs',()=>{
 const main=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');
 assert.match(main,/usageTarget\(renderedActive, activeReportCategory\) : null;/,'the page drawn, not the one just pressed');
 assert.match(main,/trackInnerTabs\(\{target:\(\)=>tabOnScreen\.current,send:/);
 assert.match(readFileSync(new URL('../src/download-history.jsx',import.meta.url),'utf8'),/role="tablist" data-tab-usage="off"/,'the sheets of a downloaded file are not subtabs');
});

test('Download Excel gives the whole report: the lines, then a sheet for each',()=>{
 const report=tabUsageReport({catalogue:menuCatalogue(groups,label),today:'2026-12-08',since:'2026-12-06',
  days:[{day:'2026-12-07',page:'VLB Reports',sub:'',opens:3}],last:[{page:'VLB Reports',sub:'',day:'2026-12-07'}]});
 const sheets=tabUsageSheets(report);
 assert.deepEqual(sheets.map(sheet=>sheet.name),['Summary','Not used 10 days','Not used 20 days','Not used 30 days','Few clicks 10 days','Few clicks 20 days','Few clicks 30 days','All tabs and subtabs']);
 assert.ok(sheets.every(sheet=>sheet.name.length<=31),'Excel allows 31 letters in a sheet name');
 assert.deepEqual(sheets[0].rows[0],['Not used in the last 10 days',report.tabs.length-1,'Counted for 3 of 10 days so far']);
 assert.equal(sheets[0].rows.at(-1)[2],'','the line of all tabs is never partial');
 assert.deepEqual(sheets[4].rows,[['Reports','VLB Reports','','','07-12-2026',1,3,3,3]]);
 assert.equal(sheets.at(-1).rows.length,report.tabs.length);
 assert.ok(sheets.at(-1).rows.some(row=>row[4]==='Not opened since counting began'));
 assert.ok(buildXlsxSheetsWorkbook('Tab Usage',sheets).size>1000,'the workbook is built');
 assert.deepEqual(tabUsageSheets(null),[]);
 assert.match(readFileSync(new URL('../src/tab-usage.jsx',import.meta.url),'utf8'),/tabUsageSheets\(report\)\),`Tab-Usage-\$\{report\.today\}\.xlsx`.*>Download Excel<\/button>/);
});

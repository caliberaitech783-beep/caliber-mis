// Sorting audit, group C (owner, 30 Nov 2026: every table sorts on one click): the Automation Centre lists, the
// backup tables, Diagnostics speed tables, Download History, Telegram Integration, the Organisation chart pop-up and
// the Telegram site groups. Each heading of a data column sorts; buttons, switches, actions and Sr. No. stay plain.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {SortableHeader,sortRows,nextSort} from './helpers/sortable-table-stub.mjs';
import {ActionsTable} from './helpers/smart-print-stub.mjs';
import {ORGANISATION_PAGES,ROLE_LABELS,organisationDetail} from '../src/organisation-chart.mjs';

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const literal=text=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const Icon=()=>null;

// Compiles a screen without its imports, hands it the names it uses and returns the inner names asked for.
async function compile(file,names,bindings={}){
 const source=read(file).replace(/^import .*;\r?\n/gm,'').replace('export default function','function').replace(/^export function/gm,'function');
 const {code}=await transformWithOxc(source,file,{jsx:{runtime:'classic'}});
 const scope={React,useState:React.useState,useEffect:React.useEffect,useMemo:React.useMemo,useCallback:React.useCallback,SortableHeader,sortRows,nextSort,TableSmartPrint:()=>null,ActionsTable,...bindings};
 return new Function(...Object.keys(scope),code+';return {'+names.join(',')+'};')(...Object.values(scope));
}
// A useState whose heading sort opens as given, so the order on the screen can be read without a click.
const openSorted=sort=>initial=>React.useState(initial&&typeof initial==='object'&&initial.key===''&&initial.direction==='asc'?sort:initial);
const order=(rows,sort,value)=>sortRows(rows,sort,value,false);

// [file, table (owner's audit number), the sort state of that table, [heading, sort key] of every sortable column]
const TABLES=[
 ['automation-centre.jsx','7 Automations','overviewSort',[['#','code'],['Automation','name'],['Category','category'],['Telegram','telegram'],['WhatsApp','whatsapp'],['Pop-up','popup'],['Email','email'],['Sent to date','sent'],['People','people']]],
 ['automation-centre.jsx','8 Rules','rulesSort',[['#','code'],['Automation','name'],['Rule','rule'],['When it runs','trigger'],['Message format','format'],['People','people'],['Switched on / off in','controlledIn']]],
 ['automation-centre.jsx','9 Messages sent','sentSort',[['#','code'],['Automation','name'],['Telegram','sentTelegram'],['WhatsApp','sentWhatsApp'],['Email','sentEmail'],['Total to date','sent'],['Counted from','countedFrom'],['Last sent','lastSentAt']]],
 ['backup-administration.jsx','10 PC backup copies','keySort',[['PC','label'],['Key ends','hint'],['Created','createdAt'],['Last copy','lastUsedAt']]],
 ['backup-administration.jsx','11 Backup history','historySort',[['Date & time','when'],['Backup file','fileName'],['Type','triggerType'],['Status','status'],['Size','size'],['Created by','createdBy']]],
 ['diagnostics-page.jsx','15 Freezes','freezeSort',[['When','at'],['Frozen for at least','blockedMs'],['What was running','running']]],
 ['diagnostics-page.jsx','16 Requests','routeSort',[['Request','route'],['Count','count'],['Average','averageMs'],['95% within','p95Ms'],['Slowest','maxMs'],['Over 1 s','slow'],['Total time','totalSeconds']]],
 ['download-history.jsx','17 Files downloaded','fileSort',[['File','name'],['Type','kind'],['Downloaded on','savedAt'],['Saved in','where'],['Size','size']]],
 ['mis-telegram.jsx','37 Connected people','peopleSort',[['Name','name'],['Login','login'],['Connected on','linkedAt']]],
 ['mis-telegram.jsx','38 VLB batch alerts','alertSort',[['Site','site'],['Date','date'],['Shift','shift'],['Alert','type'],['Sent','sent_count'],['Last sent','last_sent_at'],['Recipients','recipients'],['Note','last_error']]],
 ['telegram-site-groups.jsx','45 People','deliverySort',[['User','name'],['Login','login'],['Delivery','status'],['Review','reason']]],
 ['telegram-site-groups.jsx','46 Sites','groupSort',[['Site','site'],['Group','title'],['Connected site users','linkedUsers']]],
];

test('every listed table sorts from its headings, with the keys chosen for it',()=>{
 for(const [file,table,state,columns] of TABLES){
  const source=read(file);
  assert.match(source,/import \{ ?SortableHeader, ?sortRows, ?nextSort ?\} from ["']\.\/sortable-table\.jsx["'];/,file+' takes the shared heading');
  assert.match(source,new RegExp('useState\\(\\{ ?key: ?(\'\'|"") ?, ?direction: ?(\'asc\'|"asc") ?\\}\\)'),file+' opens unsorted');
  for(const [label,key] of columns)
   assert.match(source,new RegExp('<SortableHeader label="'+literal(label)+'"(?: labelText="[^"]*")? sortKey="'+key+'" sort=\\{'+state+'\\}'),table+': '+label+' sorts by '+key);
  assert.match(source,new RegExp('sortRows\\([^;]*?'+state+','),table+' draws its rows in the chosen order');
 }
 // 39: the Organisation chart pop-up has a different set of columns for each box, so every column it has sorts.
 const chart=read('organisation-chart.jsx');
 assert.match(chart,/<SortableHeader key=\{key\} scope="col" label=\{label\} sortKey=\{key\} sort=\{detailSort\} onSort=\{changeDetailSort\} filterIcon=\{false\} \/>/);
 assert.match(chart,/sortRows\(detail\.rows, detailSort, detailValue, false\)/);
 assert.match(chart,/<DetailTable key=\{detail\.kind \+ "\|" \+ detail\.title\} detail=\{detail\}/,'a new box opens unsorted');
});

test('switches, buttons, actions and Sr. No. keep plain headings; the total line stays last',()=>{
 const automation=read('automation-centre.jsx');
 assert.match(automation,/sortKey="category" sort=\{overviewSort\} onSort=\{changeOverviewSort\} filterIcon=\{false\}\/><th>Switch<\/th>/,'the ON / OFF switch column does not sort');
 assert.equal((automation.match(/<td>\{row\.number\}<\/td>/g)||[]).length,3,'"#" still shows the automation\'s own number on its line');
 // Since 1 Dec 2026 the table is an Actions table: the Total line sits in its own <tfoot>, so sorting and filtering leave it last.
 assert.match(automation,/sortRows\(rows,sentSort,automationValue,false\)\.map\([\s\S]*?\)\}<\/tbody>\r?\n\s*<tfoot><tr className="automation-total-row">/,'Total is drawn after the sorted lines');
 const backup=read('backup-administration.jsx');
 assert.match(backup,/<thead><tr><th>Sr\. No\.<\/th><SortableHeader label="Date & time"/);
 assert.match(backup,/history\.map\(\(row,index\)=><tr key=\{row\.id\}><td>\{index\+1\}<\/td>/,'Sr. No. counts 1..n in the order shown');
 assert.match(backup,/<th data-smart-print-skip="">Recovery file<\/th><th data-smart-print-skip="">Delete<\/th>/);
 assert.match(backup,/sortKey="lastUsedAt" sort=\{keySort\} onSort=\{changeKeySort\} filterIcon=\{false\} \/><th \/><\/tr>/,'the Revoke column does not sort');
 const downloads=read('download-history.jsx');
 assert.match(downloads,/<thead><tr><th>Sr\. No\.<\/th><SortableHeader label="File"/);
 assert.match(downloads,/sortKey="size" sort=\{fileSort\} onSort=\{changeFileSort\} filterIcon=\{false\}\/><th>Actions<\/th>/);
 assert.match(downloads,/\.map\(\(row,i\)=><tr key=\{row\.id\}><td>\{i\+1\}<\/td>/);
 assert.match(read('telegram-site-groups.jsx'),/sortKey="linkedUsers" sort=\{groupSort\} onSort=\{changeGroupSort\} filterIcon=\{false\}\/><th>Setup \/ invitations<\/th>/);
});

test('Automation Centre: "#" by the code, channels by their word, counts and times low to high with blanks last',async()=>{
 const {automationValue}=await compile('automation-centre.jsx',['automationValue']);
 const rows=[
  {code:'A10',name:'Ticket',channels:{telegram:'off',whatsapp:null},sent:40,lastSentAt:'2026-11-29T10:00:00.000Z',countedFrom:'2026-11-01'},
  {code:'A02',name:'Batch',channels:{telegram:null,whatsapp:'on'},sent:null,lastSentAt:null,countedFrom:'2026-10-05'},
  {code:'A30',name:'Salary',channels:{telegram:'on',whatsapp:'off'},sent:7,lastSentAt:'2026-11-30T04:30:00.000Z',countedFrom:'2026-11-30'},
 ];
 const codes=(sort)=>order(rows,sort,automationValue).map(row=>row.code);
 assert.deepEqual(codes({key:'code',direction:'asc'}),['A02','A10','A30']);
 assert.deepEqual(codes({key:'code',direction:'desc'}),['A30','A10','A02']);
 assert.deepEqual(codes({key:'telegram',direction:'asc'}),['A02','A10','A30'],'Not used, OFF, ON');
 assert.deepEqual(codes({key:'sent',direction:'asc'}),['A30','A10','A02'],'7, 40, then no count');
 assert.deepEqual(codes({key:'sent',direction:'desc'}),['A10','A30','A02'],'no count stays last both ways');
 assert.deepEqual(codes({key:'lastSentAt',direction:'asc'}),['A10','A30','A02']);
 assert.deepEqual(codes({key:'countedFrom',direction:'asc'}),['A02','A10','A30']);
});

test('Backup history: Size sorts by bytes, runs with no file stay at the bottom, Sr. No. counts in the order shown',async()=>{
 const {BackupHistory}=await compile('backup-administration.jsx',['BackupHistory'],{Download:Icon,Trash2:Icon});
 const history=[
  {id:'1',fileName:'five-mb.gz',status:'Completed',sizeBytes:5*1024*1024,completedAt:'2026-11-28T20:30:00Z',triggerType:'Scheduled'},
  {id:'2',fileName:'failed.gz',status:'Failed',sizeBytes:0,startedAt:'2026-11-29T20:30:00Z',triggerType:'Scheduled',errorMessage:'disk'},
  {id:'3',fileName:'one-kb.gz',status:'Completed',sizeBytes:1024,completedAt:'2026-11-27T20:30:00Z',triggerType:'Manual'},
  {id:'4',fileName:'running.gz',status:'Running',sizeBytes:0,startedAt:'2026-11-30T05:00:00Z',triggerType:'Manual'},
  {id:'5',fileName:'small.gz',status:'Exported',sizeBytes:300,completedAt:'2026-11-26T20:30:00Z',triggerType:'Export'},
 ];
 const props={history,onDownload(){},onDelete(){},busy:false};
 const lines=(html)=>({files:[...html.matchAll(/<b>([^<]+)<\/b><small/g)].map(match=>match[1]),serials:[...html.matchAll(/<tr><td>(\d+)<\/td>/g)].map(match=>Number(match[1]))});
 const render=async(sort)=>{const {BackupHistory:Sorted}=await compile('backup-administration.jsx',['BackupHistory'],{Download:Icon,Trash2:Icon,useState:openSorted(sort)});return lines(renderToStaticMarkup(React.createElement(Sorted,props)));};
 const opening=renderToStaticMarkup(React.createElement(BackupHistory,props));
 assert.deepEqual(lines(opening).files,['five-mb.gz','failed.gz','one-kb.gz','running.gz','small.gz'],'opens in the order the server sent');
 assert.ok(opening.includes('<th>Sr. No.</th><th aria-sort="none"><button type="button" class="sort-header" data-sort-key="when">Date &amp; time</button></th>'));
 const up=await render({key:'size',direction:'asc'});
 assert.deepEqual(up.files,['small.gz','one-kb.gz','five-mb.gz','failed.gz','running.gz']);
 assert.deepEqual(up.serials,[1,2,3,4,5]);
 assert.deepEqual((await render({key:'size',direction:'desc'})).files,['five-mb.gz','one-kb.gz','small.gz','failed.gz','running.gz']);
 assert.deepEqual((await render({key:'when',direction:'asc'})).files,['small.gz','one-kb.gz','five-mb.gz','failed.gz','running.gz'],'oldest first');
});

test('Diagnostics: requests sort by their milliseconds and freezes by their time',async()=>{
 const icons=Object.fromEntries(['AlertTriangle','CheckCircle2','CircleOff','Database','Gauge','HardDrive','Mail','MessageCircle','RefreshCw','Send','Server','Stethoscope','XCircle','Cable'].map(name=>[name,Icon]));
 const rows=[{route:'GET /api/a',count:12,averageMs:40,p95Ms:90,maxMs:1500,slow:2,totalSeconds:0.5},{route:'GET /api/b',count:3,averageMs:900,p95Ms:2000,maxMs:250,slow:0,totalSeconds:2.7},{route:'POST /api/c',count:100,averageMs:12,p95Ms:30,maxMs:9800,slow:1,totalSeconds:1.2}];
 const routes=async(sort)=>{const {RouteTable}=await compile('diagnostics-page.jsx',['RouteTable'],{...icons,useState:openSorted(sort)});return [...renderToStaticMarkup(React.createElement(RouteTable,{rows,title:'Slowest'})).matchAll(/<tr><td>([^<]+)<\/td>/g)].map(match=>match[1]);};
 assert.deepEqual(await routes({key:'maxMs',direction:'asc'}),['GET /api/b','GET /api/a','POST /api/c'],'250 ms, 1,500 ms, 9,800 ms');
 assert.deepEqual(await routes({key:'totalSeconds',direction:'desc'}),['GET /api/b','POST /api/c','GET /api/a']);
 const {freezeValue}=await compile('diagnostics-page.jsx',['freezeValue'],icons);
 const freezes=[{at:'2026-11-30T05:10:00.000Z',blockedMs:800,jobs:[],requests:['GET /api/x']},{at:'2026-11-30T04:59:00.000Z',blockedMs:2100,jobs:[],requests:[]},{at:'2026-11-30T05:01:00.000Z',blockedMs:640,jobs:['Uptime BD copy'],requests:[]}];
 assert.deepEqual(order(freezes,{key:'at',direction:'asc'},freezeValue).map(freeze=>freeze.blockedMs),[2100,640,800]);
 assert.deepEqual(order(freezes,{key:'blockedMs',direction:'asc'},freezeValue).map(freeze=>freeze.blockedMs),[640,800,2100]);
 assert.deepEqual(order(freezes,{key:'running',direction:'desc'},freezeValue).map(freeze=>freeze.blockedMs),[640,800,2100],'nothing recorded stays last');
});

test('Download History, Telegram Integration and site groups read sizes, times and counts as numbers',async()=>{
 const {downloadValue}=await compile('download-history.jsx',['downloadValue'],{createPortal:node=>node});
 const files=[{name:'b.xlsx',size:2*1048576,savedAt:'2026-11-30T05:00:00.000Z',where:'folder'},{name:'a.pdf',size:900,savedAt:'2026-11-29T05:00:00.000Z',where:'downloads'},{name:'c.csv',size:40960,savedAt:'2026-11-30T06:00:00.000Z',where:'downloads'}];
 assert.deepEqual(order(files,{key:'size',direction:'asc'},downloadValue).map(file=>file.name),['a.pdf','c.csv','b.xlsx']);
 assert.deepEqual(order(files,{key:'savedAt',direction:'desc'},downloadValue).map(file=>file.name),['c.csv','b.xlsx','a.pdf']);
 assert.deepEqual(order(files,{key:'where',direction:'asc'},downloadValue).map(file=>file.name),['a.pdf','c.csv','b.xlsx'],'Downloads folder before Folder you chose');

 const {personValue,alertValue}=await compile('mis-telegram.jsx',['personValue','alertValue']);
 const people=[{login:'ravi',name:'Ravi',linkedAt:'2026-11-20T09:00:00Z'},{login:'anoop',name:'',linkedAt:null},{login:'mohit',name:'Mohit',linkedAt:'2026-11-02T09:00:00Z'}];
 assert.deepEqual(order(people,{key:'linkedAt',direction:'asc'},personValue).map(person=>person.login),['mohit','ravi','anoop']);
 assert.deepEqual(order(people,{key:'name',direction:'desc'},personValue).map(person=>person.login),['ravi','mohit','anoop'],'no name stays last');
 const alerts=[{alert_key:'1',type:'still_open',sent_count:12,last_sent_at:'2026-11-30T03:00:00Z',recipients:['pm1']},{alert_key:'2',type:'not_created',sent_count:3,last_sent_at:null,recipients:[]},{alert_key:'3',type:'still_open',sent_count:120,last_sent_at:'2026-11-29T03:00:00Z',recipients:['pm2','head']}];
 assert.deepEqual(order(alerts,{key:'sent_count',direction:'asc'},alertValue).map(row=>row.alert_key),['2','1','3'],'3, 12, 120 as numbers');
 assert.deepEqual(order(alerts,{key:'last_sent_at',direction:'desc'},alertValue).map(row=>row.alert_key),['1','3','2']);
 assert.deepEqual(order(alerts,{key:'type',direction:'asc'},alertValue).map(row=>row.alert_key),['2','1','3'],'Batch not created before Batch still open');
 assert.deepEqual(order(alerts,{key:'recipients',direction:'asc'},alertValue).map(row=>row.alert_key),['1','3','2']);

 const {groupValue}=await compile('telegram-site-groups.jsx',['groupValue'],{beginDownload:()=>({success(){},error(){}})});
 const groups=[{site:'Majri OC',title:'',linkedUsers:9},{site:'Sasti OB',title:'Sasti site group',linkedUsers:31},{site:'Jayant OC',title:'Jayant site group',linkedUsers:4}];
 assert.deepEqual(order(groups,{key:'linkedUsers',direction:'asc'},groupValue).map(group=>group.site),['Jayant OC','Majri OC','Sasti OB']);
 assert.deepEqual(order(groups,{key:'title',direction:'asc'},groupValue).map(group=>group.site),['Jayant OC','Sasti OB','Majri OC'],'a site not linked yet stays last');
});

test('Organisation chart pop-up: each column sorts, counts as numbers and L2 before L10, "—" last',async()=>{
 const bindings={createPortal:node=>node,ORGANISATION_PAGES,ROLE_LABELS,organisationDetail,RefreshCw:Icon,AlertTriangle:Icon,X:Icon};
 const detail={kind:'designations',title:'Designations',columns:[['designation','Designation'],['level','Level'],['count','Holders'],['schedule','Schedule']],rows:[
  {designation:'Project Manager',level:'L10',count:2,schedule:'Daily'},{designation:'Director',level:'L2',count:12,schedule:'—'},{designation:'Supervisor',level:'L4',count:0,schedule:'Weekly'}]};
 const names=async(sort)=>{const {DetailTable}=await compile('organisation-chart.jsx',['DetailTable'],{...bindings,useState:openSorted(sort)});
  return [...renderToStaticMarkup(React.createElement(DetailTable,{detail,pickable:false})).matchAll(/<tr class=""><td>([^<]+)<\/td>/g)].map(match=>match[1]);};
 assert.deepEqual(await names({key:'',direction:'asc'}),['Project Manager','Director','Supervisor'],'opens in the order of the box');
 assert.deepEqual(await names({key:'count',direction:'asc'}),['Supervisor','Project Manager','Director']);
 assert.deepEqual(await names({key:'level',direction:'asc'}),['Director','Supervisor','Project Manager']);
 assert.deepEqual(await names({key:'schedule',direction:'desc'}),['Supervisor','Project Manager','Director'],'"—" stays last');
 const {DetailTable}=await compile('organisation-chart.jsx',['DetailTable'],bindings);
 const html=renderToStaticMarkup(React.createElement(DetailTable,{detail,pickable:false}));
 assert.equal((html.match(/<th scope="col" aria-sort="none"><button type="button" class="sort-header" data-sort-key="/g)||[]).length,4,'every column of the box has a sort button');
});

// Smart sorting on every table (owner, 30 Nov 2026, sorting audit), group A: the hand-drawn tables of the masters, HR and
// attendance screens sort on one click of a heading (SortableHeader + sortRows + nextSort). Buttons, inputs and Undo /
// Action / Link columns stay plain, a total line stays last, and the date columns of a people × dates register stay plain.
// The source of every table is checked for its sort keys; five of them are drawn or sorted to prove the order.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {SortableHeader,sortRows,nextSort} from './helpers/sortable-table-stub.mjs';
import {ActionsTable} from './helpers/actions-table-stub.mjs';
import {SITE_MOVE_HEADINGS,siteMoveCells,siteMoveSheets} from '../src/employee-site-move-sheet.mjs';

const source=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const escape=text=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
// ['key','Label'] entries of a heading list, in order, the label in either quote.
const entries=list=>new RegExp(list.map(([key,label])=>`\\['${key}',['"]${escape(label)}['"]\\]`).join(','));
const usesSortableTable=(file,text)=>assert.match(text,/import \{[^}]*\bSortableHeader\b[^}]*\} from '\.\/sortable-table\.jsx';/,file+' imports SortableHeader');

// A state seed by position, as the screen's useState calls come; anything not seeded takes its initial value.
const hooks=(seed={})=>{let slot=0;return {reset(){slot=0;},useState:initial=>{const i=slot++;return [seed[i]!==undefined?seed[i]:typeof initial==='function'?initial():initial,()=>{}];}};};
async function compile(file,scope,names,{from,to}={}){
 let code=source(file);
 if(from)code=code.slice(code.indexOf(from),to?code.indexOf(to):undefined);
 code=code.replace(/^import .*;\r?\n/gm,'').replace(/^export default function/gm,'function').replace(/^export /gm,'');
 const {code:js}=await transformWithOxc(code,file,{jsx:{runtime:'classic'}});
 return new Function(...Object.keys(scope),js+';return {'+names.join(',')+'};')(...Object.values(scope));
}

test('every table of group A sorts from its headings with the keys chosen for it',()=>{
 const tables=[
  // 1, 2 · A Form Master: the Excel preview by site (All sites line after the sorted sites) and the lines (Link plain).
  ['a-form-master.jsx',[entries([['site','Site'],['lines','Lines in the file'],['withForm','With A Form no.'],['added','New'],['changed','A Form no. changed'],['removed','Removed (not in the file)'],['unchanged','Already the same']]),
   /sortKey=\{key\} sort=\{importSort\} onSort=\{changeImportSort\}/,/sortRows\(s\.sites,importSort,cellOf,false\)\.map[\s\S]*?<tr className="hr-master-total"><td>All sites in the file<\/td>/,
   entries([['aFormNo','A Form no.'],['employeeId','CMLL id'],['site','Site'],['name','Name (Employee Master)'],['designation','Designation']]),/sort=\{lineSort\} onSort=\{changeLineSort\} filterIcon=\{false\}\/>\)\}<th>Link<\/th><th><\/th>/,/sortRows\(data\.lines,lineSort,cellOf,false\)/]],
  // 3 · Attendance approval › Who approves: a change or Remove on a sorted line edits that line (its index in rows), and the
  // order is taken when a heading is clicked, so a line being typed in does not jump away; Remove keeps the order of the rest.
  ['attendance-approval.jsx',[entries([['level','Level'],['scope','Sites'],['login','Login'],['name','Name']]),/sort=\{approverSort\} onSort=\{changeApproverSort\}/,
   /const changeApproverSort=key=>\{const next=nextSort\(approverSort,key\);setApproverSort\(next\);setApproverOrder\(orderBy\(rows,next\)\);\};/,
   /setApproverOrder\(order=>order&&order\.filter\(k=>k!==i\)\.map\(k=>k>i\?k-1:k\)\)/,/listed\.map\(\(\{index:i,\.\.\.r\}\)=><tr key=\{i\}>/,/onClick=\{\(\)=>removeLine\(i\)\}>Remove</]],
  // 4, 5, 6 · Attendance Sheet Mismatch: mismatch lines, per driver / operator, one person's days.
  ['attendance-sheet-check.jsx',[entries([['date','Date'],['employeeId','Employee ID'],['employeeName','Name'],['designation','Designation'],['label','Mismatch'],['sourceLabel','Bio source'],['punchSite','Punch site'],['inTime','Bio IN'],['outTime','Bio OUT'],['tripShift','Log book shift'],['tripSite','Log book site'],['equipment','Equipment'],['detail','Detail']]),
   /FINDING_HEADINGS\.map\(\(\[key,label\]\)=><SortableHeader key=\{key\} label=\{label\} sortKey=\{key\} sort=\{findingSort\}/,/shownFindings\.slice\(0,SHOW\)/,
   entries([['employeeId','Employee ID'],['name','Name'],['designation','Designation'],['bioDays','Biometric days'],['tripDays','Log book days'],['both','Both']]),/\.\.\.FINDINGS\.map\(f=>\[f\.key,f\.label\]\)\]\.map\(\(\[key,label\]\)=><SortableHeader key=\{key\} label=\{label\} sortKey=\{key\} sort=\{peopleSort\}/,/shownPeople\.slice\(0,SHOW\)/,
   entries([['date','Date'],['status','Status'],['sourceLabel','Bio source'],['punchSite','Punch site'],['inTime','Bio IN'],['outTime','Bio OUT'],['shift','Log book shift'],['tripSite','Log book site'],['equipment','Equipment'],['books','Card / book'],['detail','Detail']]),/sort=\{drillSort\} onSort=\{changeDrillSort\}/,/shownDays\.map\(r=>/]],
  // 12 · C-Directory › Project Manager Site Coverage: Rank moves with its manager.
  ['caliber-directory-page.jsx',[entries([['rank','Rank'],['name','Project Manager'],['site','Site'],['filled','Filled team'],['vacant','Vacant'],['total','Sanctioned']]),/sortRows\(managers,sort,leaderboardValue,false\)\.map\(entry=>/,/<td><b>\{entry\.rank\}<\/b><\/td>/]],
  // 13, 14 · Caliber ID Re-check › Corrections done and Cards confirmed right (Take back plain).
  ['caliber-recheck.jsx',[entries([['site','Site'],['date','Date'],['bookNo','Book NO'],['reason','Why'],['was','Was under'],['now','Now under'],['pickedBy','Chosen by'],['appliedBy','Corrected by'],['appliedAt','Corrected on']]),/sort=\{recordSort\} onSort=\{changeRecordSort\} filterIcon=\{false\}\/>\)\}<th>Take back<\/th>/,/sortRows\(record,recordSort,recordValue,false\)/,
   entries([['site','Site'],['date','Date'],['bookNo','Book NO'],['driver','Driver kept on the card'],['named','FORM A box names'],['by','Confirmed by'],['at','Confirmed on']]),/sort=\{confirmedSort\} onSort=\{changeConfirmedSort\} filterIcon=\{false\}\/>\)\}<th>Take back<\/th>/,/sortRows\(confirmedList,confirmedSort,confirmedValue,false\)/]],
  // 20 · Employee Master › Site moves approved by OTP; the Excel takes the order on the screen.
  ['employee-site-moves.jsx',[/const MOVE_KEYS=\['employeeId','name','designation','from','to','fromDate','requestedBy','approvedBy','approvedAt','door','cardNo'\];/,/<SortableHeader key=\{label\} label=\{label\} sortKey=\{MOVE_KEYS\[i\]\} sort=\{sort\} onSort=\{changeSort\}/,/siteMoveSheets\(listed\)/,/listed\.map\(move=>/]],
  // 24 · ERP masters › a Work Contract section's records (columns of the tab); 25 · the Master register already sorted.
  ['erp-masters.jsx',[/detail\.columns\.map\(\(\[k,l\]\)=><SortableHeader key=\{k\} label=\{l\} sortKey=\{k\} sort=\{tabSort\} onSort=\{changeDetailSort\}/,/shownDetailRows\.map\(\(r,i\)=>/,/rows=\{shownDetailRows\}/,/sort=\{registerSort\} onSort=\{changeRegisterSort\}/]],
  // 26, 27, 28 · Sync all masters › batches and site moves sent to HR Pulse, held employees (Action plain).
  ['hr-employee-copy-panel.jsx',[entries([['batch','Batch'],['site','Site'],['kind','What happened'],['createdAt','When'],['state','In HR Pulse']]),/headings\(BATCH_HEADINGS,sort,changeSort\)/,
   entries([['employeeId','Employee ID'],['name','Name'],['fromTo','From → To'],['fromDate','From date'],['state','In HR Pulse']]),/headings\(MOVE_HEADINGS,sort,changeSort\)/,
   entries([['employeeId','Employee ID'],['name','Name in HR Pulse'],['detail','Why it is held'],['since','Held since']]),/headings\(HELD_HEADINGS,heldSort,changeHeldSort\)\}<th>Action<\/th>/,/<SortableHeader key=\{key\} label=\{label\} sortKey=\{key\} sort=\{sort\} onSort=\{onSort\} filterIcon=\{false\}\/>/]],
  // 29, 30 · HR's master Excel › lines to correct, result by site (All sites stays last).
  ['hr-master-import.jsx',[entries([['line','Line in the sheet'],['employeeId','Employee ID'],['name','Name'],['site','Site'],['problem','What to correct']]),/sort=\{problemSort\} onSort=\{changeProblemSort\}/,/sortRows\(problems\.problems,problemSort,cellOf,false\)/,
   entries([['site','Site'],['listed',"On HR's list"],['added','New to Pulse-II'],['siteChanged','Site changed to this site'],['left','HR marks LEFT'],['notListed',"Listed here today, not on HR's list"]]),/sortRows\(s\.sites,siteSort,cellOf,false\)\.map[\s\S]*?<tr className="hr-master-total"><td>All sites<\/td>/]],
  // 31, 32 · Preview from HR › employee changes, transfers.
  ['hr-sync-preview.jsx',[entries([['employeeId','Employee ID'],['name','Name'],['label','Change'],['detail','Detail']]),/headings\(CHANGE_HEADINGS,sort,changeSort\)/,/sortRows\(lines,sort,changeValue,false\)/,
   entries([['code','HR transfer'],['employee','Employee'],['fromTo','From → To'],['transferDate','Transfer date'],['outcome','In Pulse-II']]),/headings\(TRANSFER_HEADINGS,sort,changeSort\)/,/sortRows\(data\.items,sort,transferValue,false\)/]],
  // 34 · Manpower › OT & Multiple Duties › Shift-wise OT drivers, Step 1 sites: its table is drawn by hand inside the
  // ReportSection (children take the table's place), so it sorts through stepSorter; All sites stays last.
  ['manpower-reports.jsx',[/const os1=stepSorter\(stepSorts,setStepSorts,'os-sites'\),sortedSiteRows=os1\.rows\(siteRows,row=>row\.siteKey===EVERY\);/,
   /\{os1\.head\('site','Site'\)\}\{os1\.head\('drivers','Drivers with OT','Red, orange or brown'\)\}\{otFlags\.map\(\(\[id,label,meaning\]\)=>os1\.head\(id,label,'Drivers',\{title:meaning\}\)\)\}\{os1\.head\('ot','OT duties','Red, orange, brown'\)\}\{os1\.head\('duties','Total duties','One driver, one shift'\)\}\{os1\.head\('redPct','Red OT %'\)\}\{os1\.head\('orangePct','Orange OT %'\)\}/,
   /<tbody>\{sortedSiteRows\.map\(siteLine\)\}<\/tbody>/,/otShiftOverview\(\{stepSorts,setStepSorts,report,/]],
  // 35 · MIS-HR OT Report Step 3: Caliber ID, Name, Site and the totals sort; the date columns stay plain.
  ['mis-hr-ot-report.jsx',[/\{sortHead\('caliberCode','Caliber ID','ar-sticky ar-id'\)\}\{sortHead\('employeeName','Name','ar-sticky ar-name'\)\}\{open==='\*'&&sortHead\('site','Site'\)\}/,
   /\{dates\.map\(d=><th key=\{d\} scope="col" className=\{'ar-day'/,/\{totals\.map\(\(\[key,label\]\)=>sortHead\(key,label,'ar-total-head'\)\)\}/,/rows=\{listed\} columns=\{exportColumns\}/,/<tbody>\{listed\.map\(p=>/]],
  // 36 · Attendance Month-wise Step 3 register: Caliber ID, Name and every total sort; the day columns stay plain.
  ['attendance-register.jsx',[/\{registerHead\('caliberCode','Caliber ID','ar-sticky ar-id'\)\}\{registerHead\('employeeName','Name','ar-sticky ar-name'\)\}/,
   /\{days\.map\(d=><th key=\{d\} scope="col" className=\{'ar-day'/,/\{totals\.map\(\(\[key,label\]\)=>registerHead\(key,label,'ar-total-head'\)\)\}/,/rows=\{listedPeople\} columns=\{exportColumns\}/,/<tbody>\{listedPeople\.map\(p=>/]],
 ];
 for(const [file,patterns] of tables){
  const text=source(file);
  usesSortableTable(file,text);
  // Low → high, high → low, then the opening order (Step 1 of the OT drivers keeps the report's own stepSorter).
  if(file!=='manpower-reports.jsx')assert.match(text,/nextSort\(/,file+' sorts by the one-click rule');
  for(const pattern of patterns)assert.match(text,pattern,file+': '+pattern);
 }
 // Every new sort is a hook at the top of its component, never inside a loop or a condition.
 for(const file of ['a-form-master.jsx','attendance-approval.jsx','attendance-sheet-check.jsx','caliber-recheck.jsx','employee-site-moves.jsx','erp-masters.jsx','hr-master-import.jsx','mis-hr-ot-report.jsx','attendance-register.jsx','hr-sync-preview.jsx','caliber-directory-page.jsx'])
  assert.match(source(file),/^ +const \[\w*[sS]ort,set\w*Sort\]=useState\(\{key:'',direction:'asc'/m,file);
 assert.match(source('hr-employee-copy-panel.jsx'),/const useHeadingSort=\(\)=>\{const \[sort,setSort\]=useState\(NO_SORT\);/);
});

test('Site moves approved by OTP: From date sorts by the date, low to high and back, a move with no date stays last',async()=>{
 const move=(id,name,fromDate)=>({id:'m'+id,employeeId:'CMLL'+id,name,designation:'Driver',from:'Jayant OC',to:'Sasti OC',fromDate,requestedBy:'site.user',approvedBy:['owner'],approvedAt:'2026-11-2'+id+'T05:00:00Z',card:{door:'V-'+id,cardNo:'C'+id}});
 const moves=[move(1,'Asha','2026-11-20'),move(2,'Bina','2026-11-03'),move(3,'Chand',''),move(4,'Dev','2026-11-11')];
 const draw=async sort=>{
  const h=hooks({0:moves,1:'',2:sort});
  const {EmployeeSiteMoves}=await compile('employee-site-moves.jsx',{React,useState:h.useState,useEffect:()=>{},buildXlsxSheetsWorkbook:()=>null,downloadBlob:()=>{},SITE_MOVE_HEADINGS,siteMoveCells,siteMoveSheets,SortableHeader,sortRows,nextSort,ActionsTable},['EmployeeSiteMoves']);
  return renderToStaticMarkup(React.createElement(EmployeeSiteMoves,{session:{token:'t'}}));
 };
 const names=html=>[...html.matchAll(/<tr><td>CMLL\d+<\/td><td>([^<]+)<\/td>/g)].map(m=>m[1]);
 assert.deepEqual(names(await draw(undefined)),['Asha','Bina','Chand','Dev'],'opens in the order the server gives');
 const asc=await draw({key:'fromDate',direction:'asc'});
 assert.deepEqual(names(asc),['Bina','Dev','Asha','Chand'],'03-11, 11-11, 20-11, then the move with no date');
 assert.match(asc,/<th aria-sort="ascending"><button[^>]*data-sort-key="fromDate"/);
 assert.deepEqual(names(await draw({key:'fromDate',direction:'desc'})),['Asha','Dev','Bina','Chand'],'high to low; no date still last');
 assert.deepEqual(nextSort({key:'fromDate',direction:'desc'},''),{key:'',direction:'asc'},'the third click is the opening order');
});

test('Preview from HR: transfers sort by date and by transfer number as a number; held changes by when they were held',async()=>{
 const transfer=(code,transferDate)=>({id:code,code,employeeId:'CMLL'+code.slice(3),name:'P'+code,from:'Jayant OC',to:'Sasti OC',transferDate,outcome:'Will move'});
 const preview={master:'Employee transfer',summary:{transfers:3,move:3,atSite:0,waiting:0,done:0},items:[transfer('TR-10','2026-11-21'),transfer('TR-2','2026-11-02'),transfer('TR-7','')]};
 const draw=async sort=>{
  const seeded=hooks({0:sort});
  const {HrSyncPreview:Screen}=await compile('hr-sync-preview.jsx',{React,useState:seeded.useState,SortableHeader,sortRows,nextSort,ActionsTable},['HrSyncPreview']);
  return renderToStaticMarkup(React.createElement(Screen,{preview,label:'Employee Transfer',working:false,onApply(){},onClose(){}}));
 };
 const codes=html=>[...html.matchAll(/<tr><td>(TR-\d+)<\/td>/g)].map(m=>m[1]);
 assert.deepEqual(codes(await draw({key:'transferDate',direction:'asc'})),['TR-2','TR-10','TR-7'],'02-11 before 21-11; no date last');
 assert.deepEqual(codes(await draw({key:'code',direction:'asc'})),['TR-2','TR-7','TR-10'],'TR-2, TR-7, TR-10, not TR-10 first');

 const copy={connected:true,started:true,lastRunAt:'2026-11-30T05:00:00Z',held:[
  {number:'1',reason:'other-name',employeeId:'CMLL1',name:'A',detail:'Name differs',since:'2026-11-25T10:00:00Z'},
  {number:'2',reason:'two-lines',employeeId:'CMLL2',name:'B',detail:'On two lines',since:'2026-11-21T10:00:00Z'},
  {number:'3',reason:'two-lines',employeeId:'CMLL3',name:'C',detail:'On two lines',since:''}]};
 const panel=async sort=>{
  const seeded=hooks({0:sort});
  const {HrEmployeeCopyPanel}=await compile('hr-employee-copy-panel.jsx',{React,useState:seeded.useState,SortableHeader,sortRows,nextSort,ActionsTable},['HrEmployeeCopyPanel']);
  return renderToStaticMarkup(React.createElement(HrEmployeeCopyPanel,{copy,working:'',onAccept(){},onMatch(){}}));
 };
 const held=html=>[...html.matchAll(/<tr><td>(CMLL\d)<\/td>/g)].map(m=>m[1]);
 const asc=await panel({key:'since',direction:'asc'});
 assert.deepEqual(held(asc),['CMLL2','CMLL1','CMLL3'],'held since 21-11, then 25-11, then the one with no time');
 assert.deepEqual(held(await panel({key:'since',direction:'desc'})),['CMLL1','CMLL2','CMLL3']);
 assert.match(asc,/<th>Action<\/th>/,'the Action column has no sort button');
});

test('Project Manager Site Coverage: sorted by Site, each manager keeps his Rank',async()=>{
 const clean=value=>String(value||'').trim(),statusOf=person=>clean(person.status).toUpperCase()||'ACTIVE',activePerson=person=>statusOf(person)!=='VACANT'&&Boolean(clean(person.name));
 const team=(siteId,siteLabel,manager,active,vacant)=>[{name:manager,designation:'Project Manager',siteId,siteLabel},
  ...Array.from({length:active},(_,i)=>({name:manager+' crew '+i,designation:'Operator',siteId,siteLabel})),...Array.from({length:vacant},()=>({name:'',status:'VACANT',designation:'Operator',siteId,siteLabel}))];
 const rows=[...team('j','Jayant OC','Ravi',3,1),...team('s','Sasti OC','Anil',1,2),...team('m','Majri OC','Kiran',5,0)];
 const draw=async sort=>{
  const h=hooks({0:sort});
  const {ProjectManagerLeaderboard}=await compile('caliber-directory-page.jsx',{React,useState:h.useState,SortableHeader,sortRows,nextSort,clean,statusOf,activePerson,TableSmartPrint:()=>null,ActionsTable},['ProjectManagerLeaderboard'],{from:'const LEADERBOARD_HEADINGS=',to:'function MatrixView('});
  return renderToStaticMarkup(React.createElement(ProjectManagerLeaderboard,{rows}));
 };
 const lines=html=>[...html.matchAll(/<tr><td><b>(\d+)<\/b><\/td><td><b>([^<]+)<\/b><\/td><td>([^<]+)<\/td>/g)].map(m=>[m[1],m[2],m[3]]);
 assert.deepEqual(lines(await draw(undefined)),[['1','Kiran','Majri OC'],['2','Ravi','Jayant OC'],['3','Anil','Sasti OC']],'opens ranked by filled team');
 assert.deepEqual(lines(await draw({key:'site',direction:'asc'})),[['2','Ravi','Jayant OC'],['1','Kiran','Majri OC'],['3','Anil','Sasti OC']],'A→Z by site; the rank goes with the manager');
 assert.deepEqual(lines(await draw({key:'vacant',direction:'desc'})).map(l=>l[1]),['Anil','Ravi','Kiran'],'Vacant high to low as numbers');
});

test('Attendance Sheet Mismatch and Corrections done read each column for what it holds',async()=>{
 const sheet=source('attendance-sheet-check.jsx'),from=sheet.indexOf('const FINDING_HEADINGS='),to=sheet.indexOf('const cellOf=');
 const {findingValue,drillValue}=new Function(sheet.slice(from,to)+';return {findingValue,drillValue};')();
 const findings=[{id:1,date:'2026-11-12',inTime:'10:30',doors:'V-12'},{id:2,date:'2026-11-03',inTime:'9:05',equipment:'Tipper'},{id:3,date:'2026-11-21',inTime:''},{id:4,date:'2026-11-09',inTime:'14:00'}];
 assert.deepEqual(sortRows(findings,{key:'inTime',direction:'asc'},findingValue,false).map(f=>f.id),[2,1,4,3],'Bio IN as a time of day: 9:05, 10:30, 14:00, then no punch');
 assert.deepEqual(sortRows(findings,{key:'date',direction:'desc'},findingValue,false).map(f=>f.id),[3,1,4,2],'dates newest first');
 assert.deepEqual(sortRows(findings,{key:'equipment',direction:'asc'},findingValue,false).map(f=>f.id),[2,1,3,4],'Equipment is the door, else the equipment; none last');
 const days=[{date:'2026-11-02',both:true},{date:'2026-11-03',findingLabel:'No punch'},{date:'2026-11-04',biometric:true}];
 assert.deepEqual(sortRows(days,{key:'status',direction:'asc'},drillValue,false).map(d=>d.date),['2026-11-04','2026-11-02','2026-11-03'],'Status sorts by the words shown');

 const recheck=source('caliber-recheck.jsx'),start=recheck.indexOf('const stamp='),end=recheck.indexOf('function OriginalCardPreview(');
 const {recordValue,confirmedValue}=new Function(recheck.slice(start,end)+';return {recordValue,confirmedValue};')();
 const record=[{id:'a',appliedAt:'2026-11-24T09:15:00.000Z',from:'CMLL20',fromName:'Ram'},{id:'b',appliedAt:'2026-11-23T18:40:00.000Z',from:'',fromName:''},{id:'c',appliedAt:'2026-11-24T08:00:00.000Z',from:'CMLL3',fromName:'Shyam'}];
 assert.deepEqual(sortRows(record,{key:'appliedAt',direction:'asc'},recordValue,false).map(r=>r.id),['b','c','a'],'Corrected on by the moment');
 assert.deepEqual(sortRows(record,{key:'was',direction:'asc'},recordValue,false).map(r=>r.id),['c','a','b'],'CMLL3 before CMLL20; a card that was under nobody last');
 assert.deepEqual(sortRows([{id:1,at:'2026-11-25T10:00:00Z'},{id:2,at:''},{id:3,at:'2026-11-22T10:00:00Z'}],{key:'at',direction:'desc'},confirmedValue,false).map(r=>r.id),[1,3,2],'Confirmed on newest first; none last');
});

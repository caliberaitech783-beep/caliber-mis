import {SortableHeader,sortRows,sortRowsBlanksLast,nextSort} from './helpers/sortable-table-stub.mjs';
import {TableSmartPrint} from './helpers/smart-print-stub.mjs';
import {ActionsTable} from './helpers/actions-table-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {MISMATCH_KINDS} from '../shared/equipment-pulse-mismatch.mjs';
import {displaySiteName} from '../shared/region-scope.mjs';

// Sorting audit of 30 Nov 2026, group B: hand-drawn tables whose headings now sort on one click
// (low to high, high to low, then the order the table opened in), blanks last, buttons and Sr. No. not sorting.
const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
async function compile(file,scope,names){
 const source=read(file).replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export function','function').replaceAll('export const','const');
 scope={PreviousReadings:()=>null,usePreviousReadings:()=>({loading:false,error:'',cards:[],previous:{},key:''}),useOpeningFromPrevious:()=>{},useGapReasons:()=>({reasons:[],other:'Other',limit:{hours:10,km:50}}),...scope};
 const {code}=await transformWithOxc(source,file,{jsx:{runtime:'classic'}});
 return new Function(...Object.keys(scope),code+';return {'+names.join(',')+'}')(...Object.values(scope));
}
const hooks=()=>{const slots=[];let cursor=0;const useState=initial=>{const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],value=>slots[i]=typeof value==='function'?value(slots[i]):value]};return {slots,useState,useRef:value=>useState(()=>({current:value}))[0],useEffect(){},useCallback:fn=>fn,useMemo:fn=>fn(),reset(){cursor=0}}};
const nodes=(tree,predicate)=>{const found=[];const visit=node=>{if(Array.isArray(node))return node.forEach(visit);if(!React.isValidElement(node))return;if(predicate(node))found.push(node);visit(node.props.children)};visit(tree);return found};
// A heading click as the real button makes it: the third click on a column sorted high to low asks for no sort.
const click=(tree,key)=>{const header=nodes(tree,node=>node.type===SortableHeader&&node.props.sortKey===key)[0];assert.ok(header,'a sortable heading for '+key);SortableHeader(header.props).props.children.props.onClick();};

// Audit number, file, the column list and the sort state each table now uses.
const tables=[
 [18,'drill-log-book.jsx','savedColumns','savedSort',[['bookNo','Book NO'],['bookDate','Date'],['location','Location'],['rigNo','Rig NO'],['operator','Operator'],['shift','Shift'],['compressor','Compressor HMR'],['machine','Machine HMR']]],
 [21,'equipment-alias-admin.jsx','letterRuleColumns','ruleSort',[['written','Written letter'],['target','Pulse letter'],['source','Learnt from'],['note','Note']]],
 [22,'equipment-pulse-mismatch.jsx','countColumns','countSort',[['equipment','Equipment'],['site','Site'],['pulseII','Pulse-II'],['pulse','Pulse'],['difference','Difference']]],
 [23,'equipment-pulse-mismatch.jsx','machineColumns','machineSort',[['machine','Machine'],['model','Make / model'],['kind','What differs'],['pulseIISide','In Pulse-II'],['pulseSide','In Pulse']]],
 [33,'log-book-dashboard.jsx','siteColumns','siteSort',[['site','Site'],['vehicle','VLB'],['equipment','ELB']]],
 [40,'previous-elb-entries.jsx','previousColumns','previousSort',[['bookNo','Book number'],['source','Source'],['operator','Operator'],['openingHmr','Opening HMR'],['closingHmr','Closing HMR'],['workingHmr','Working HMR']]],
 [41,'pulse-master-sync.jsx','masterColumns','masterSort',[['label','Master name'],['source','Sync source'],['count','Local records'],['lastSuccess','Last successful sync'],['status','Status']]],
 [42,'pulse-pending.jsx','pendingColumns','pendingSort',[['type','Type'],['reference','Reference'],['door','Asset'],['from','From'],['to','To'],['approvedBy','Approved by'],['requestedBy','Requested by'],['at','When']]],
 [44,'scan-card-backup.jsx','historyColumns','historySort',[['window','Scan dates'],['verified','Cards verified'],['bytes','Image size'],['status','Status'],['destination','SSD folder']]],
 [47,'vlb-batch-deletion.jsx','deletedColumns','deletedSort',[['name','Batch'],['cards','Cards / scans'],['deletedAt','Deleted by / when'],['restoreUntil','Restore deadline'],['status','Status']]],
 [48,'vlb-batch-governance.jsx','auditColumns','auditSort',[['time','Time'],['actor','User'],['action','Action'],['details','Details']]],
 [49,'vlb-batch-holds.jsx','holdColumns','holdSort',[['asset','Asset'],['site','Current site'],['cards','Cards'],['trips','Trips'],['roles','Named as']]],
 [50,'vlb-fleet-stepper.jsx','breakdownColumns','breakdownSort',[['reference','Pulse reference'],['description','Breakdown description'],['start','Start · IST'],['end','End · IST'],['status','Status'],['hours','Hours in shift']]],
];

test('every group B table draws its headings with SortableHeader and the one-click rule',()=>{
 for(const [number,file,list,sort,columns] of tables){
  const source=read(file),change='change'+sort[0].toUpperCase()+sort.slice(1),set='set'+sort[0].toUpperCase()+sort.slice(1);
  assert.match(source,/import \{SortableHeader,[^}]*nextSort[^}]*\} from '\.\/sortable-table\.jsx';/,number+' '+file+' imports the shared heading');
  assert.ok(source.includes('const '+list+'=['+columns.map(([key,label])=>"['"+key+"','"+label+"']").join(',')+'];'),number+' '+file+' sorts '+columns.map(([key])=>key).join(', '));
  assert.ok(source.includes(list+'.map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={'+sort+'} onSort={'+change+'} filterIcon={false}/>)'),number+' '+file+' draws the headings with SortableHeader');
  assert.ok(source.includes('['+sort+','+set+"]=useState({key:'',direction:'asc'})"),number+' '+file+' opens in the order served');
  assert.ok(source.includes(set+'(current=>nextSort(current,key))'),number+' '+file+' follows nextSort');
 }
});

test('buttons, Sr. No. and action columns stay plain; totals stay last',()=>{
 assert.match(read('equipment-pulse-mismatch.jsx'),/<th>Sr\. No\.<\/th>\{machineColumns\.map[\s\S]*?\.map\(\(machine,index\)=><tr key=\{index\}><td>\{index\+1\}<\/td>/,'Sr. No. counts 1..n in the sorted order');
 assert.match(read('previous-elb-entries.jsx'),/filterIcon=\{false\}\/>\)\}\{canDelete&&<th>Action<\/th>\}/);
 assert.match(read('pulse-master-sync.jsx'),/filterIcon=\{false\}\/>\)\}<th>Action<\/th>/);
 assert.match(read('pulse-pending.jsx'),/filterIcon=\{false\}\/>\)\}<th>Details<\/th><th><\/th>/);
 assert.match(read('vlb-batch-deletion.jsx'),/filterIcon=\{false\}\/>\)\}<th\/>/);
 assert.match(read('vlb-batch-holds.jsx'),/filterIcon=\{false\}\/>\)\}<th data-smart-print-skip="">Transfer<\/th>/);
 // 43: the printed report is a static page, so it takes the saved list's order; No. counts in that order, TOTAL last.
 const saved=read('saved-log-books.jsx');
 assert.match(saved,/<SavedLogBookReport records=\{unique\} filters=\{snapshot\} kind=\{kind\} sort=\{listSort\}\/>/);
 assert.match(saved,/ordered=sort\?\.key\?sortRowsBlanksLast\(records,sort,savedListValue\):records/);
 assert.match(saved,/\{ordered\.map\(\(r,i\)=><tr key=\{r\.id\}><td>\{i\+1\}<\/td>[\s\S]*?<tr className="totals">/);
});

test('saved Drill Log Books sort HMR as numbers and dates as dates, blanks last both ways',async()=>{
 const h=hooks();
 const {savedDlbValue}=await compile('drill-log-book.jsx',{React,...h,SortableHeader,sortRows,nextSort},['savedDlbValue']);
 const books=[{id:1,book_no:'DLB/003',data:{bookDate:'2026-11-29',compressorRunning:4.5}},{id:2,book_no:'DLB/010',data:{bookDate:'2026-11-03',compressorRunning:null}},{id:3,book_no:'DLB/002',data:{bookDate:'2026-12-01',compressorRunning:12}},{id:4,book_no:'DLB/001',data:{bookDate:'',compressorRunning:1.25}}];
 const ids=(sort)=>sortRows(books,sort,savedDlbValue,false).map(row=>row.id);
 assert.deepEqual(ids({key:'compressor',direction:'asc'}),[4,1,3,2],'1.25, 4.5, 12, then the blank');
 assert.deepEqual(ids({key:'compressor',direction:'desc'}),[3,1,4,2],'12, 4.5, 1.25, the blank still last');
 assert.deepEqual(ids({key:'bookDate',direction:'asc'}),[2,1,3,4],'3 Nov, 29 Nov, 1 Dec, then no date');
 assert.deepEqual(ids({key:'bookNo',direction:'asc'}),[4,3,1,2],'book numbers in number order');
 assert.deepEqual(ids({key:'',direction:'asc'}),[1,2,3,4],'unsorted is the order served');
});

test('Pulse breakdowns sort hours as numbers and an ongoing breakdown ends last',async()=>{
 const {breakdownValue}=await compile('vlb-fleet-stepper.jsx',{React,useState(){},useEffect(){},SortableHeader,sortRowsBlanksLast,nextSort},['breakdownValue']);
 const events=[{reference:'BD-3',start:'2026-11-02T05:00:00Z',end:null,hours:'0.5'},{reference:'BD-1',start:'2026-11-02T03:30:00Z',end:'2026-11-02T05:00:00Z',hours:1.5},{reference:'BD-2',start:'2026-11-02T01:00:00Z',end:'2026-11-02T02:15:00Z',hours:10.25}];
 const refs=sort=>sortRowsBlanksLast(events,sort,breakdownValue).map(event=>event.reference);
 assert.deepEqual(refs({key:'hours',direction:'asc'}),['BD-3','BD-1','BD-2'],'0.5 before 1.5 before 10.25, not as text');
 assert.deepEqual(refs({key:'hours',direction:'desc'}),['BD-2','BD-1','BD-3']);
 assert.deepEqual(refs({key:'end',direction:'asc'}),['BD-2','BD-1','BD-3'],'the ongoing one ends last');
 assert.deepEqual(refs({key:'end',direction:'desc'}),['BD-3','BD-1','BD-2'],'and first from latest to earliest');
 assert.deepEqual(refs({key:'start',direction:'asc'}),['BD-2','BD-1','BD-3']);
});

test('held machines: a heading click sorts trips low to high, then high to low, then back to the batch order',async()=>{
 const h=hooks();
 const {VlbBatchHolds}=await compile('vlb-batch-holds.jsx',{React,useState:h.useState,useEffect(){},fetch:async()=>({}),displaySiteName,TableSmartPrint,ActionsTable,SortableHeader,sortRowsBlanksLast,nextSort},['VlbBatchHolds']);
 const batch={id:'b1',name:'Batch 001',site:'Jayant OC',holds:[{assetId:'19',label:'VPC-019',assetSite:'Nigahi',roles:['vlb_loader'],cardCount:2,trips:17},{assetId:'7',label:'D-07',assetSite:'Amlohri',roles:['vlb_door'],cardCount:11,trips:3},{assetId:'8',label:'G-08',assetSite:'Dudhichua',roles:['elb_door'],cardCount:1,trips:120}]};
 const render=()=>{h.reset();return VlbBatchHolds({session:{token:'t'},batch})};
 const order=tree=>nodes(tree,node=>node.type==='tr'&&node.key!==null).map(node=>node.key);
 let tree=render();assert.deepEqual(order(tree),['19','7','8'],'opens in the order the batch holds them');
 click(tree,'trips');tree=render();assert.deepEqual(order(tree),['7','19','8'],'3, 17, 120 trips');
 assert.match(renderToStaticMarkup(tree),/aria-sort="ascending"><button type="button" class="sort-header active" data-sort-key="trips">Trips/);
 click(tree,'trips');tree=render();assert.deepEqual(order(tree),['8','19','7'],'120, 17, 3 trips');
 click(tree,'trips');tree=render();assert.deepEqual(order(tree),['19','7','8'],'third click: the opening order again');
 click(tree,'site');tree=render();assert.deepEqual(order(tree),['7','8','19'],'sites A to Z');
 assert.match(renderToStaticMarkup(tree),/<th data-smart-print-skip="">Transfer<\/th>/,'the Transfer column has no sort button');
});

test('machines that differ: sorting keeps Sr. No. counting 1, 2, 3 and the counts table sorts its difference as a number',async()=>{
 const h=hooks();
 const scope={React,useState:h.useState,useEffect(){},useCallback:fn=>fn,useRef:h.useRef,createPortal:node=>node,startVisiblePoll:()=>()=>{},MISMATCH_KINDS,TableSmartPrint,ActionsTable,SortableHeader,sortRows,nextSort,fetch:async()=>({})};
 const {EquipmentPulseMatch}=await compile('equipment-pulse-mismatch.jsx',scope,['EquipmentPulseMatch']);
 const machines=[{door:'TP-20',make:'Volvo',model:'FMX',kind:'site-differs',pulseIISite:'Jayant OC',pulseSite:'Nigahi'},{door:'DZ-03',make:'BEML',model:'D155',kind:'missing-in-pulse',pulseIISite:'Amlohri'},{door:'',registration:'MH34AB1234',kind:'missing-in-pulse-ii',pulseSite:'Dudhichua'}];
 const counts=[{equipment:'Tipper',site:'Jayant OC',siteKey:'j',pulseII:12,pulse:10,difference:2},{equipment:'Dozer',site:'Amlohri',siteKey:'a',pulseII:3,pulse:13,difference:-10},{equipment:'Grader',site:'Nigahi',siteKey:'n',pulseII:4,pulse:5,difference:-1}];
 const render=()=>{h.reset();return EquipmentPulseMatch({session:{token:'t'}})};
 render();h.slots[0]={settings:{enabled:true,intervalHours:6},run:{checkedAt:'2026-11-29T10:00:00Z',matches:false,machineCount:3,result:{pulseIITotal:19,pulseTotal:28,counts,machines}},canCheck:false};
 const machineRows=tree=>[...renderToStaticMarkup(nodes(tree,node=>node.type==='table'||node.type===ActionsTable)[1]).matchAll(/<tr><td>(\d+)<\/td><td>([^<]*)<\/td>/g)].map(match=>match[1]+' '+match[2]);
 let tree=render();assert.deepEqual(machineRows(tree),['1 TP-20','2 DZ-03','3 MH34AB1234']);
 click(tree,'machine');tree=render();assert.deepEqual(machineRows(tree),['1 DZ-03','2 MH34AB1234','3 TP-20'],'machines A to Z, Sr. No. still 1, 2, 3');
 click(tree,'machine');tree=render();assert.deepEqual(machineRows(tree),['1 TP-20','2 MH34AB1234','3 DZ-03']);
 const countRows=tree=>[...renderToStaticMarkup(nodes(tree,node=>node.type==='table'||node.type===ActionsTable)[0]).matchAll(/<tr><td>([^<]*)<\/td>/g)].map(match=>match[1]);
 click(tree,'difference');tree=render();assert.deepEqual(countRows(tree),['Dozer','Grader','Tipper'],'-10, -1, +2');
 assert.ok(!nodes(tree,node=>node.type===SortableHeader).some(node=>node.props.label==='Sr. No.'),'Sr. No. is a plain heading');
});

test('batch audit history sorts by time and previous ELBs by working HMR; the master list compiles with its headings',async()=>{
 const h=hooks();
 const {VlbBatchGovernance}=await compile('vlb-batch-governance.jsx',{React,useState:h.useState,TableSmartPrint,ActionsTable,SortableHeader,sortRows,nextSort},['VlbBatchGovernance']);
 const audit=[{id:'e2',occurred_at:'2026-11-29T10:00:00Z',actor:'bob',action:'batch_closed',detail:{}},{id:'e1',occurred_at:'2026-11-03T08:00:00Z',actor:'alice',action:'card_saved',detail:{reason:'New card'}},{id:'e3',occurred_at:'2026-11-30T01:00:00Z',actor:'carol',action:'batch_reopened',detail:{note:'Late card'}}];
 const renderAudit=()=>{h.reset();return VlbBatchGovernance({batch:{name:'B01',closed_at:'2026-11-29T10:00:00Z',audit}})};
 const auditOrder=tree=>nodes(tree,node=>node.type==='tr'&&node.key!==null).map(node=>node.key);
 let tree=renderAudit();assert.deepEqual(auditOrder(tree),['e2','e1','e3']);
 click(tree,'time');tree=renderAudit();assert.deepEqual(auditOrder(tree),['e1','e2','e3'],'oldest first');
 click(tree,'details');tree=renderAudit();assert.deepEqual(auditOrder(tree),['e3','e1','e2'],'Late card, New card, then the one with no details');
 const p=hooks();
 const {PreviousElbEntries}=await compile('previous-elb-entries.jsx',{React,useState:p.useState,useEffect(){},TableSmartPrint,ActionsTable,SortableHeader,sortRows,nextSort,LogBookDeletion:()=>null,cardOperatorsLabel:data=>data?.employeeName||'',vlbRecordShift:()=>'',bookShiftCode:()=>''},['PreviousElbEntries']);
 const renderPrevious=()=>{p.reset();return PreviousElbEntries({session:{token:'t'},batch:{site:'Jayant OC',report_date:'2026-11-29',shift:'S1'},assetId:'19',canDelete:true})};
 renderPrevious();p.slots[0]={loading:false,error:'',records:[{id:'a',book_no:'ELB/1',data:{totalWorkingHmr:'7.5'}},{id:'b',book_no:'ELB/2',data:{}},{id:'c',book_no:'ELB/3',data:{totalWorkingHmr:'11.25',scanCardId:'s1'}}]};
 const previousOrder=tree=>nodes(tree,node=>node.type==='tr'&&node.key!==null).map(node=>node.key);
 tree=renderPrevious();click(tree,'workingHmr');tree=renderPrevious();assert.deepEqual(previousOrder(tree),['a','c','b'],'7.5 before 11.25, the missing one last');
 assert.match(renderToStaticMarkup(tree),/Working HMR<\/button><\/th><th>Action<\/th>/,'Action stays a plain heading');
 const {PulseMasterSync}=await compile('pulse-master-sync.jsx',{React,useState(){},useEffect(){},ActionsTable,SortableHeader,sortRows,nextSort},['PulseMasterSync']);
 assert.equal(typeof PulseMasterSync,'function');
});

test('backup history, pending items and deleted batches read their dates and counts as values',async()=>{
 const {backupJobValue}=await compile('scan-card-backup.jsx',{React,useState(){},useEffect(){},useCallback:fn=>fn,SortableHeader,sortRows,nextSort},['backupJobValue']);
 const jobs=[{id:'a',window_start:'2026-11-20T00:00:00Z',bytes:5*1024**3,verified:900},{id:'b',window_start:'2026-11-02T00:00:00Z',bytes:750*1024**2,verified:12000},{id:'c',window_start:'2026-11-11T00:00:00Z',bytes:40*1024**3,verified:4}];
 assert.deepEqual(sortRows(jobs,{key:'window',direction:'asc'},backupJobValue,false).map(job=>job.id),['b','c','a']);
 assert.deepEqual(sortRows(jobs,{key:'bytes',direction:'asc'},backupJobValue,false).map(job=>job.id),['b','a','c'],'0.73 GiB, 5 GiB, 40 GiB');
 assert.deepEqual(sortRows(jobs,{key:'verified',direction:'desc'},backupJobValue,false).map(job=>job.id),['b','a','c']);
 const {pendingValue}=await compile('pulse-pending.jsx',{React,useState(){},useEffect(){},SortableHeader,sortRows,nextSort},['pendingValue']);
 const items=[{id:1,kind:'transfer',at:'2026-11-29T09:00:00Z'},{id:2,kind:'equipment',at:null},{id:3,kind:'transfer',at:'2026-11-03T18:30:00Z'}];
 assert.deepEqual(sortRows(items,{key:'at',direction:'asc'},pendingValue,false).map(item=>item.id),[3,1,2],'oldest first, no time last');
 assert.deepEqual(sortRows(items,{key:'at',direction:'desc'},pendingValue,false).map(item=>item.id),[1,3,2],'newest first, no time still last');
 const deletion=read('vlb-batch-deletion.jsx');
 assert.ok(!/export const/.test(deletion),'its UI test strips only export function, so the helpers stay unexported');
 assert.match(deletion,/key==='deletedAt'\?\(b\.deleted_at\?Date\.parse\(b\.deleted_at\):null\)/);
});

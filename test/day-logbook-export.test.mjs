import test from 'node:test';
import assert from 'node:assert/strict';
import {dayRegisterName,dayLogbookParams,dayLogbookHtml,dayLogbookSheets,downloadDayLogbookExcel,exportDayLogbooks,withLogbookTotals} from '../src/day-logbook-export.mjs';
import {stepItems,stepLevels} from '../src/saved-report-steps-model.mjs';
import {readFileSync} from 'node:fs';
import {transformWithOxc} from 'vite';

const date='2026-11-01',site='Jayant OC';
const columns=['Date','Site','Book','Door','Driver','ID','Shift','Trips'];
const rows=['Shift C','Night','Shift B','', 'Day','Shift A'].map((shift,i)=>[date,site,'B'+i,'V'+i,'Driver','ID',shift,5]);

test('day export requests all shifts and categories at exactly one date and site',()=>{
 const params=dayLogbookParams({date,site,shift:'Shift A',asset:'1'});
 assert.equal(params.get('from'),date);assert.equal(params.get('to'),date);
 assert.equal(params.get('slot'),'*');assert.equal(params.get('category'),'*');
 for(const key of ['shift','asset','employee','workOrder'])assert.equal(params.has(key),false);
 const report={columns,rows:[...rows,[date,'Majri OC','OTHER'],['2026-11-02',site,'TOMORROW']]};
 // The real Step 4 selection used by the endpoint, with the requested day's range.
 const inRange={...report,rows:report.rows.filter(r=>r[0]===params.get('from'))};
 const items=stepItems('vehicle',{report:inRange});
 const levels=stepLevels('vehicle',{items,report:inRange},{site:params.get('openSite'),slot:{key:params.get('slot')},category:params.get('category')});
 assert.deepEqual(levels.table.rows,rows);
});

test('one printable document contains every book in shift order with a page break per shift',()=>{
 const html=dayLogbookHtml({date,site,columns,rows});
 assert.equal((html.match(/<section>/g)||[]).length,6);
 const headings=[...html.matchAll(/<h2>(.*?)<\/h2>/g)].map(m=>m[1]);
 for(const [i,shift] of ['Day','Night','Shift A','Shift B','Shift C','Shift Not Recorded'].entries())assert.ok(headings[i].includes(shift));
 for(const row of rows)assert.equal((html.match(new RegExp('>'+row[2]+'<','g'))||[]).length,1);
 assert.match(html,/section\+section\{break-before:page\}/);
 assert.match(html,/6 logbooks/);
 assert.ok(!dayLogbookHtml({date,site:'<script>bad</script>',columns,rows:[[...rows[0].slice(0,4),'<img onerror=bad>']]}).includes('<script>'));
});

function browser(){
 const state={html:'',message:'',prints:0,alerts:[]};
 const buttons={'print-day':{},'excel-day':{},'export-status':{}};const button=buttons['print-day'];const document={body:{set textContent(value){state.message=value;}},open(){},write(value){state.html=value;},close(){},getElementById(id){return buttons[id];}};
 const preview={document,closed:false,focus(){},print(){state.prints++;}};
 return {state,button,buttons,preview,win:{open:()=>preview,alert:m=>state.alerts.push(m)}};
}

const drillTable={columns:[...columns.slice(0,7),'Machine running','Drill work','Equipment category'],
 rows:['Shift C','Shift A'].map((shift,i)=>[date,site,'DLB-'+i,'D'+i,'Operator','ID',shift,6,'12 holes','Drill'])};

test('LMV export prints the whole day and separates Day and Night in Excel',async()=>{
 const b=browser(),books=[rows[1],rows[4]];
 let report;
 await exportDayLogbooks({id:'lmv',date,site,token:'t'},{win:b.win,fetcher:async url=>{
  const params=new URL(url,'https://example.com').searchParams;
  assert.deepEqual(Object.fromEntries(params),{id:'lmv',from:date,to:date,openSite:'jayant ob',slot:'*',category:'*'});
  return {ok:true,json:async()=>({levels:{table:{columns,rows:books}}})};
 },excel:async data=>{report=data;return {saved:true};}});
 assert.match(b.state.html,/LMV Logbook Register/);
 assert.match(b.state.html,/Day · 1 logbooks[\s\S]*B4[\s\S]*Night · 1 logbooks[\s\S]*B1/);
 await b.buttons['excel-day'].onclick();
 const sheets=dayLogbookSheets(report);
 assert.deepEqual(sheets.map(s=>s.name),['Day','Night']);
 assert.deepEqual(sheets.map(s=>s.rows),[[rows[4]],[rows[1]]]);
});

test('DLB day export requests drills and keeps drill work in print and each Excel shift sheet',async()=>{
 const b=browser();let params,report;
 await exportDayLogbooks({id:'dlb',date,site,token:'t'},{win:b.win,fetcher:async url=>{
  params=new URL(url,'https://example.com').searchParams;
  return {ok:true,json:async()=>({levels:{table:drillTable}})};
 },excel:async data=>{report=data;return {saved:true};}});
 assert.deepEqual(Object.fromEntries(params),{id:'dlb',from:date,to:date,openSite:'jayant ob',slot:'*',category:'*'});
 assert.match(b.state.html,/DLB Logbook Register/);
 assert.match(b.state.html,/12 holes/);
 await b.buttons['excel-day'].onclick();
 const sheets=dayLogbookSheets(report);
 assert.deepEqual(sheets.map(s=>s.name),['Shift A','Shift C']);
 assert.deepEqual(sheets.flatMap(s=>s.rows),[...drillTable.rows].reverse());
 assert.ok(sheets.every(s=>s.title.startsWith('DLB Logbook Register')));
});

test('authorized day request loads full report before enabling print',async()=>{
 const b=browser();let request;
 await exportDayLogbooks({date,site,token:'test-token'},{win:b.win,fetcher:async(url,options)=>{request={url,options};return {ok:true,json:async()=>({levels:{table:{columns,rows}}})};}});
 assert.equal(request.options.headers.Authorization,'Bearer test-token');
 assert.match(request.url,/from=2026-11-01/);assert.match(b.state.html,/6 logbooks/);
 b.button.onclick();assert.equal(b.state.prints,1);
});

test('Excel workbook includes all six shifts once, with each book on its shift sheet',async()=>{
 const report={date,site,columns,rows},sheets=dayLogbookSheets(report);
 assert.deepEqual(sheets.map(s=>s.name),['Day','Night','Shift A','Shift B','Shift C','Shift Not Recorded']);
 assert.equal(sheets.reduce((n,s)=>n+s.rows.length,0),rows.length);
 let saved;
 await downloadDayLogbookExcel(report,{win:{document:{}},choose:async()=>null,save:async(target,blob,name)=>{saved={blob,name};return {name,saved:false};}});
 assert.match(saved.name,/\.xlsx$/);
 assert.equal(saved.blob.type,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
 const bytes=new Uint8Array(await saved.blob.arrayBuffer());assert.deepEqual([...bytes.slice(0,2)],[80,75]);
 const xml=await saved.blob.text();
 for(const shift of sheets.map(s=>s.name))assert.ok(xml.includes('name="'+shift+'"'));
 for(const row of rows)assert.equal(xml.split('>'+row[2]+'<').length-1,1);
});

test('preview Excel uses the loaded day report and reports download errors without losing print',async()=>{
 const b=browser();let exported;
 await exportDayLogbooks({date,site,token:'t'},{win:b.win,fetcher:async()=>({ok:true,json:async()=>({levels:{table:{columns,rows}}})}),excel:async(report)=>{exported=report;throw Error('Folder unavailable');}});
 assert.match(b.state.html,/Export Excel/);
 await b.buttons['excel-day'].onclick();
 assert.deepEqual(exported,{id:'vehicle',date,site,columns,rows});
 assert.equal(b.buttons['excel-day'].disabled,false);
 assert.match(b.buttons['export-status'].textContent,/Folder unavailable/);
 b.button.onclick();assert.equal(b.state.prints,1);
});

test('failed, empty or incomplete responses show a message and never print a partial report',async()=>{
 for(const response of [{ok:false,json:async()=>({error:'Access denied'})},{ok:true,json:async()=>({levels:{table:{columns,rows:[]}}})},{ok:true,json:async()=>({})}]){
  const b=browser();await exportDayLogbooks({date,site,token:'t'},{win:b.win,fetcher:async()=>response});
  assert.equal(b.state.html,'');assert.ok(b.state.message);assert.equal(b.state.prints,0);
 }
 const b=browser();b.win.open=()=>null;
 await exportDayLogbooks({date,site,token:'t'},{win:b.win,fetcher:()=>assert.fail('popup was blocked')});
 assert.equal(b.state.alerts.length,1);
});

test('Step 2 offers the day export on a date row, including All sites, and disables it while loading',async()=>{
 const React={createElement:(type,props,...children)=>({type,props:{...props,children}}),Fragment:'fragment'};
 const source=readFileSync(new URL('../src/saved-report-steps.jsx',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace('export default function','function').replace(/^export /gm,'');
 const {code}=await transformWithOxc(source,'saved-report-steps.jsx',{jsx:{runtime:'classic'}});
 const grid={lines:[]};let gridProps;
 const create=new Function('React','StepBackButton','DateShiftGrid','dateShiftGrid','dateShiftExport','dateLine','siteDateLine','EVERY','countLabel','withLogbookTotals',code+';return SavedReportSteps;');
 const Grid=()=>{};
 const Component=create(React,()=>{},Grid,()=>grid,()=>({rows:[],columns:[]}),()=>{},()=>{},'*',()=> 'Log books',withLogbookTotals);
 const chosen={date,site,key:date+'|Shift A|jayant ob',count:256};let exported,viewed;
 const props={id:'vehicle',title:'Vehicle Logbook Register',period:date,levels:{sites:{rows:[]},slots:{rows:[chosen]}},answered:{site:'*'},open:{site:'*'},onOpen(){},ReportSection:()=>{},dataReady:true,onExportDay:r=>{exported=r;},onViewDay:r=>{viewed=r;}};
 let step3,step4;
 const find=node=>{if(!node||typeof node!=='object')return;if(node.type===Grid)gridProps=node.props;if(node.props?.title?.startsWith('Step 3'))step3=node.props;if(node.props?.title?.startsWith('Step 4'))step4=node.props;for(const child of node.props?.children?.flat(Infinity)||[])find(child);};
 find(Component(props));
 const render=gridProps.dayColumns[0].render;
 const findButton=node=>node?.type==='button'?node:(node?.props?.children?.flat(Infinity)||[]).map(findButton).find(Boolean);
 const button=findButton(render({count:769},{list:[chosen]}));
 assert.equal(button.props.disabled,false);button.props.onClick();assert.equal(exported,chosen);
 const viewButton=gridProps.lineAction({list:[chosen]});
 assert.equal(viewButton.props.children[0],'View all categories');viewButton.props.onClick();assert.equal(viewed,chosen);
 assert.equal(findButton(render({count:769},null)),undefined,'All dates never exports a guessed date');
 find(Component({...props,busy:true}));
 assert.equal(findButton(gridProps.dayColumns[0].render({count:769},{list:[chosen]})).props.disabled,true);
 assert.equal(gridProps.lineAction({list:[chosen]}).props.disabled,true);
 for(const id of ['lmv','dlb']){
 find(Component({...props,id,title:dayRegisterName(id)+' Logbook Register'}));
 exported=viewed=null;
 gridProps.lineAction({list:[chosen]}).props.onClick();
 findButton(gridProps.dayColumns[0].render({count:5},{list:[chosen]})).props.onClick();
 assert.equal(viewed,chosen);assert.equal(exported,chosen);
 }
 find(Component({...props,id:'equipment',title:'Equipment Logbook Register'}));
 const equipmentButton=gridProps.lineAction({list:[chosen]});
 assert.equal(equipmentButton.props.children[0],'View all categories');
 assert.equal(equipmentButton.props.disabled,false);equipmentButton.props.onClick();assert.equal(viewed,chosen);
 const open={site,slot:{key:date+'|Shift A',label:'Shift A'},category:{key:'*',label:'All categories'}};
 const table={columns:['Date','Opening KMR','Closing KMR','KM','Running HRS','Trips'],rows:[
  [date,265160.7,265199.4,38.70000000001164,6,16],[date,93752.2,93849.6,97.40000000000873,6,10],[date,0,0,null,0,22],
 ]};
 const levels=stepLevels('vehicle',{report:table,items:table.rows.map(source=>({source,site,siteKey:site,date,shift:'Shift A',category:'Tipper'}))},{site,slot:open.slot});
 const shiftOpen={...open,category:null};
 find(Component({...props,open:shiftOpen,answered:shiftOpen,levels}));
 assert.match(step3.title,/Shift A/);
 assert.deepEqual(step3.columns.slice(-3).map(column=>column.label),['Total KM','Total running hours','Total trips']);
 assert.deepEqual(step3.columns.slice(-3).map(column=>column.value(step3.rows.at(-1))),[136.1,12,48]);
 assert.equal(step3.rows.at(-1).count,3);
 assert.equal(step4,undefined);
 find(Component({...props,open,answered:open,levels:{...levels,table}}));
 assert.match(step4.description,/3 log books/);
 const values=row=>step4.columns.map(column=>column.value(row));
 assert.equal(step4.rows.length,4);
 assert.equal(values(step4.rows[0])[3],38.7);
 assert.equal(step4.rows[3].isTotal,true);
 assert.deepEqual(values(step4.rows[3]),['Total (selection)',null,null,136.1,12,48]);
});

for(const id of ['vehicle','equipment','lmv','dlb'])test(id+' complete day view selects all 769 books across every shift and category, and no other date or site',()=>{
 const counts=[14,3,256,240,251,5],shifts=['Day','Night','Shift A','Shift B','Shift C',''];
 const books=counts.flatMap((count,shift)=>Array.from({length:count},(_,i)=>[date,site,'BOOK-'+shift+'-'+i,'V'+i,'ID','Driver',shifts[shift]]));
 const report={columns:columns.slice(0,7),rows:[...books,[date,'Majri OC','OTHER-SITE'],['2026-11-02',site,'OTHER-DATE']]};
 const items=stepItems(id,{report,assets:Array.from({length:256},(_,i)=>({id:i,site,door:'V'+i,group:i%2?'TIPPER':'WATER TANKER'}))});
 const selected=stepLevels(id,{items,report},{site:dayLogbookParams({date,site,id}).get('openSite'),slot:{key:date+'|*'},category:'*'}).table;
 assert.equal(selected.rows.length,769);
 assert.equal(selected.columns.at(-1),'Equipment category');
 assert.deepEqual(selected.rows.map(r=>r.slice(0,-1)),books);
 assert.ok(new Set(selected.rows.map(r=>r.at(-1))).size>1);
});

for(const reportId of ['vehicle','equipment','lmv','dlb'])test(reportId+' all-category view loads the complete day and provides the same rows to PDF and Excel controls',async()=>{
 const React={createElement:(type,props,...children)=>({type,props:{...props,children}})};
 const table=reportId==='dlb'?drillTable:reportId==='equipment'?
  {columns:['Date','Opening HMR','Closing HMR','Running HRS','Trips','Equipment category'],rows:[
   [date,100,104,4,40,'Excavator'],[date,50,52,'2','30','Excavator'],[date,10,10,0,0,'Dozer'],
  ]}:{columns:[...columns,'KM','Running HRS'],rows:[
   [...rows[4].slice(0,6),'Shift A',5,38.70000000001164,6],
   [...rows[4].slice(0,6),'Shift A',3,21,-27852.553],
   [...rows[2],-20,4],
   [...rows[0],17,5],
  ]};
 const source=readFileSync(new URL('../src/day-logbook-view.jsx',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace('export default function','function');
 const {code}=await transformWithOxc(source,'day-logbook-view.jsx',{jsx:{runtime:'classic'}});
 let state={table:null,error:'',busy:true},effect,request;
 const Component=new Function('React','useState','useEffect','dayRegisterName','dayLogbookParams','withLogbookTotals','fetch',code+';return DayLogbookView;')(React,()=>[state,next=>{state=next;}],fn=>{effect=fn;},dayRegisterName,dayLogbookParams,withLogbookTotals,async(url,options)=>{request={url,options};return {ok:true,json:async()=>({levels:{table}})};});
 const Section=()=>{},props={date,site,token:'test-token',reportId,ReportSection:Section,onClose(){}};
 Component(props);const cleanup=effect();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(request.options.headers.Authorization,'Bearer test-token');
 const params=new URL(request.url,'https://example.com').searchParams;
 assert.equal(params.get('id'),reportId);
 assert.equal(params.get('slot'),date+'|*');assert.equal(params.get('category'),'*');assert.equal(params.has('shift'),false);
 const tree=Component(props),section=tree.props.children.flat(Infinity).find(n=>n?.type===Section);
 assert.equal(section.props.exportLabel,'Export PDF / Excel');assert.equal(section.props.dataReady,true);
 assert.ok(section.props.title.includes(({lmv:'LMV',dlb:'DLB',equipment:'Equipment',vehicle:'Vehicle'}[reportId])+' Logbook Register'));
 assert.equal(section.props.category,'operations-'+reportId+'-day');
 if(reportId==='dlb'){
  assert.deepEqual(section.props.rows,drillTable.rows);
  assert.deepEqual(section.props.columns.map(c=>c.label),drillTable.columns);
 }else if(reportId==='equipment'){
  const values=row=>section.props.columns.map(c=>c.value(row));
  assert.equal(section.props.columns[5].label,'Avg trips / running hr');
  assert.deepEqual(section.props.rows.slice(0,-1).map(values),[
   [date,100,104,4,40,10,'Excavator'],[date,50,52,'2','30',15,'Excavator'],[date,10,10,0,0,null,'Dozer'],
  ]);
  const total=section.props.rows.at(-1);
  assert.equal(total.isTotal,true);
  assert.deepEqual(values(total),['Total (full day)',null,null,6,70,12.5,null]);
  assert.match(section.props.description,/· 3 logbooks\./);
 }else{
  const details=section.props.rows.filter(row=>!row.isTotal);
  assert.equal(details.length,4);
  assert.equal(details[1].at(-1),-27852.553);
  assert.match(section.props.description,/4 logbooks/);
  assert.match(section.props.description,/Negative meter differences excluded from totals \(2 logbooks\)/);
  assert.deepEqual(section.props.rows.filter(row=>row.isTotal).map(row=>row.slice(6)),[
   ['Shift A · 2 logbooks',8,59.7,6],
   ['Shift B · 1 logbooks',5,null,4],
   ['Shift C · 1 logbooks',5,17,5],
   ['All shifts · 4 logbooks',18,76.7,15],
  ]);
 }
 cleanup();assert.equal(request.options.signal.aborted,true);
});

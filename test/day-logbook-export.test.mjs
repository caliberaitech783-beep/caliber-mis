import test from 'node:test';
import assert from 'node:assert/strict';
import {dayLogbookParams,dayLogbookHtml,exportDayLogbooks} from '../src/day-logbook-export.mjs';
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
 const button={};const document={body:{set textContent(value){state.message=value;}},open(){},write(value){state.html=value;},close(){},getElementById(){return button;}};
 const preview={document,closed:false,focus(){},print(){state.prints++;}};
 return {state,button,preview,win:{open:()=>preview,alert:m=>state.alerts.push(m)}};
}

test('authorized day request loads full report before enabling print',async()=>{
 const b=browser();let request;
 await exportDayLogbooks({date,site,token:'test-token'},{win:b.win,fetcher:async(url,options)=>{request={url,options};return {ok:true,json:async()=>({levels:{table:{columns,rows}}})};}});
 assert.equal(request.options.headers.Authorization,'Bearer test-token');
 assert.match(request.url,/from=2026-11-01/);assert.match(b.state.html,/6 logbooks/);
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
 const create=new Function('React','StepBackButton','DateShiftGrid','dateShiftGrid','dateShiftExport','dateLine','siteDateLine','EVERY','countLabel',code+';return SavedReportSteps;');
 const Grid=()=>{};
 const Component=create(React,()=>{},Grid,()=>grid,()=>({rows:[],columns:[]}),()=>{},()=>{},'*',()=> 'Log books');
 const chosen={date,site,key:date+'|Shift A|jayant ob',count:256};let exported;
 const props={id:'vehicle',title:'Vehicle Logbook Register',period:date,levels:{sites:{rows:[]},slots:{rows:[chosen]}},answered:{site:'*'},open:{site:'*'},onOpen(){},ReportSection:()=>{},dataReady:true,onExportDay:r=>{exported=r;}};
 const find=node=>{if(!node||typeof node!=='object')return;if(node.type===Grid)gridProps=node.props;for(const child of node.props?.children?.flat(Infinity)||[])find(child);};
 find(Component(props));
 const render=gridProps.dayColumns[0].render;
 const findButton=node=>node?.type==='button'?node:(node?.props?.children?.flat(Infinity)||[]).map(findButton).find(Boolean);
 const button=findButton(render({count:769},{list:[chosen]}));
 assert.equal(button.props.disabled,false);button.props.onClick();assert.equal(exported,chosen);
 assert.equal(findButton(render({count:769},null)),undefined,'All dates never exports a guessed date');
 find(Component({...props,busy:true}));
 assert.equal(findButton(gridProps.dayColumns[0].render({count:769},{list:[chosen]})).props.disabled,true);
});

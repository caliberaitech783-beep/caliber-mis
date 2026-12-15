// Trip Timing & Gap and Loading (Chart) on screen (3 Dec 2026): the steps drawn from the server's answer are the steps the
// screen draws from the cards itself. Each screen is drawn twice for the same open steps, once from the cards (as before)
// and once from the answer the server gives through fetch, and the two pages must be the same, Step 1 to the trip card.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as ReactModule from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {createTimingEngine} from '../server/services/timing-steps-engine.mjs';
import {normalise,filterRecords,reportRecords} from '../src/operations-report-model.mjs';
import {MODES,GROUPS,BANDS,tripEntries} from '../shared/trip-timing-report.mjs';
import {EVERY} from '../shared/trip-timing-steps.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {askTimingSteps,timingStepsBody} from '../src/timing-steps-client.mjs';
import {reading,SITES,DATES,approvedStopsFor} from './helpers/report-steps-reading.mjs';

const React=ReactModule.default;
const NOW=Date.parse('2026-12-01T06:00:00.000Z');
const {rows,assets}=reading();
const FILTERS={from:DATES[0],to:DATES[2],site:'',shift:'',asset:'',employee:'',workOrder:'',loading:''};
const PULSE=[{ref:'BD-P1',site:SITES[0],siteKey:'sasti oc',door:'EX2',equipment:'SAMPLE EXCAVATOR',reg:'',chassis:'CH01',start:'2026-11-28T03:00:00.000Z',end:'2026-11-28T04:00:00.000Z',status:'Restored',reason:'Hose'}];

// The open steps, fed to each useState of the screens by its name (the screen's own presses).
let fed={};
const fedState=(name,initial)=>[Object.hasOwn(fed,name)?fed[name]:(typeof initial==='function'?initial():initial),()=>{}];
const stubReact={...ReactModule,default:React,useState:initial=>[typeof initial==='function'?initial():initial,()=>{}],useEffect:()=>{},useLayoutEffect:()=>{},useMemo:fn=>fn(),useRef:value=>({current:value}),useCallback:fn=>fn};

async function load(file,modules,names){
 const source=fs.readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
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

// The app's ReportSection, drawn as a plain table: its title, every line and whatever it holds.
const ReportSection=({title,rows=[],columns=[],children,headingControl})=>React.createElement('section',{'data-title':title},
 React.createElement('h2',null,title),headingControl||null,children||null,
 React.createElement('table',null,React.createElement('tbody',null,rows.map((r,i)=>React.createElement('tr',{key:i},columns.map(c=>React.createElement('td',{key:c.key},c.render?c.render(r):String(c.value?.(r)??''))))))));

let screens=null;
async function loadScreens(){
 if(screens)return screens;
 const shared=async path=>import(new URL(path,import.meta.url));
 const grid=await load('date-shift-grid.jsx',{react:ReactModule,'../shared/site-location.mjs':await shared('../shared/site-location.mjs'),'../shared/region-scope.mjs':await shared('../shared/region-scope.mjs')},
  ['DateShiftGrid','dateShiftGrid','dateShiftExport','dateLine','siteDateLine']);
 const back={StepBackButton:()=>null,StepHeadingBack:()=>null};
 const client=await shared('../src/timing-steps-client.mjs');
 const {default:TripTimingReport}=await load('trip-timing-report.jsx',{react:stubReact,'./step-back.jsx':back,'./date-shift-grid.jsx':grid,
  './table-layouts.mjs':{tableLayoutAccount:()=>{throw new Error('not signed in');}},'../shared/trip-timing-report.mjs':await shared('../shared/trip-timing-report.mjs'),
  '../shared/trip-timing-steps.mjs':await shared('../shared/trip-timing-steps.mjs'),'./timing-steps-client.mjs':client},['default:TripTimingReport']);
 const {default:BdHoursReport}=await load('bd-hours-report.jsx',{react:stubReact,'./step-back.jsx':back,'./date-shift-grid.jsx':grid,
  '../shared/loading-machine-steps.mjs':await shared('../shared/loading-machine-steps.mjs'),'../shared/bd-hours-report.mjs':await shared('../shared/bd-hours-report.mjs'),'./timing-steps-client.mjs':client},['default:BdHoursReport']);
 const {default:LoadingMachineReport}=await load('loading-machine-report.jsx',{react:stubReact,'./step-back.jsx':back,'./date-shift-grid.jsx':grid,
  '../shared/loading-machine-report.mjs':await shared('../shared/loading-machine-report.mjs'),'../shared/loading-machine-steps.mjs':await shared('../shared/loading-machine-steps.mjs'),
  '../shared/date-time-format.mjs':await shared('../shared/date-time-format.mjs'),'./request-timeline.jsx':{RequestTimelineContent:()=>null},'./bd-hours-report.jsx':{default:BdHoursReport},'./print-download-log.mjs':{notePrint:()=>{}},
  './timing-steps-client.mjs':client},['default:LoadingMachineReport']);
 screens={TripTimingReport,LoadingMachineReport};
 return screens;
}

// The server: the engine holding the reading of the dates, reached through fetch as the screens reach it.
function server(){
 const engine=createTimingEngine({now:()=>NOW});
 // The rules the server would read from the approved requests (the body carries none: only the screen's view).
 let approved=null;
 engine.load({key:'k',slot:'s',records:rows,assets,shifts:[],batches:[],fleet:[],scope:{sites:null},stats:{stored:9,built:0,readMs:4}});
 const fetchImpl=async(url,init)=>{
  const b=JSON.parse(init.body);
  const answer=engine.answer({key:'k',id:b.id,filters:{from:b.from,to:b.to,...b.filters},state:b.state,rules:approved,
   pulse:b.id==='loading'?{pulseBreakdowns:PULSE,pulseBreakdownsError:''}:null,pulseMark:'pulse',options:b.options===true,rows:b.rows===true});
  return {ok:true,status:200,json:async()=>JSON.parse(JSON.stringify(answer))};
 };
 // `view` is what the screen asks for; the Standard view gets no rules, as the route sends none.
 return state=>({id,filters,rules=null,view='approved'})=>{approved=view==='standard'?null:rules;
  return askTimingSteps(timingStepsBody({id,filters,state,view}),{token:'T',fetchImpl}).then(answer=>({...answer,exceptions:approved||[]}));};
}

const titles=html=>[...html.matchAll(/data-title="([^"]+)"/g)].map(m=>m[1]);
const selectedOf=(id,filters)=>reportRecords(id,filterRecords(normalise(rows),filters));

// Draws one screen for one set of open steps from the cards and from the server, and checks the two pages are the same.
// `view` 'approved' or 'standard' is fed to the screen's own state; `rules` are the approved stops the server would read, and
// the screen's local path gets the same ones as its `approvedRules` (it must ignore them in the Standard view).
async function same(Screen,{id,filters,state,lifted,rules=null,view='approved',extra={}}){
 const ask=server();
 const answer=await ask(lifted)({id,filters,rules,view});
 const common={loading:filters.loading,period:'28-11-26 to 30-11-26',ReportSection,dataReady:true,rowsView:null,...extra};
 fed=state;
 const local=renderToStaticMarkup(React.createElement(Screen,{...common,records:selectedOf(id,filters),assets,
  ...(id==='timing'?{approvedRules:rules||[]}:{}),
  ...(id==='loading'?{fleet:[],batches:[],pulseBreakdowns:PULSE,filters}:{})}));
 fed=state;
 const served=renderToStaticMarkup(React.createElement(Screen,{...common,served:{view:answer.view,answered:lifted,answeredView:view,exceptions:answer.exceptions},onState:()=>{}}));
 assert.equal(served,local,JSON.stringify(lifted));
 return {html:served,view:answer.view};
}

const timingState=s=>({mode:'load-unload',site:'',slot:null,category:null,group:'driver',item:null,band:'',card:'',...s});
const fedTiming=(s,view='approved')=>({...s,view});

test('Trip Timing drawn from the server is the same page as drawn from the cards, Step 1 to the trip card',async()=>{
 const {TripTimingReport}=await loadScreens();
 const rules=approvedStopsFor(tripEntries(normalise(rows),{assets}));
 let pages=0;
 for(const filters of [FILTERS,{...FILTERS,loading:'EX1'}])for(const view of ['approved','standard'])for(const mode of Object.keys(MODES)){
  const walk=async s=>{const state=timingState({mode,...s});pages++;
   return (await same(TripTimingReport,{id:'timing',filters,state:fedTiming(state,view),lifted:state,rules,view})).view;};
  const one=await walk({});
  for(const site of [EVERY,one.sites.rows[0].key]){
   const two=await walk({site});
   const row=two.shiftsListed[0];
   for(const slot of [{key:EVERY,label:'All dates and shifts'},...(row?[{key:row.key,label:row.date+' · '+row.shift}]:[])]){
    const three=await walk({site,slot});
    await walk({site,slot,band:BANDS[1].key});
    for(const category of [{key:EVERY,label:'All categories'},...(three.categoriesListed[0]?[{key:three.categoriesListed[0].key,label:'one'}]:[])]){
     const four=await walk({site,slot,category});
     for(const group of Object.keys(GROUPS)){
      const item={group,key:EVERY,label:'All delays'};
      const five=await walk({site,slot,category,group,item});
      if(five.delayed[0]){const six=await walk({site,slot,category,group,item,card:five.delayed[0].recordId});assert.equal(six.level,6);}
     }
     if(four.listed[0]){const item={group:'driver',key:four.listed[0].key,label:'one driver'};await walk({site,slot,category,item});}
    }
   }
  }
 }
 assert.ok(pages>150,'pages compared: '+pages);
});

test('Overlaps drawn from the server is the same page as drawn from the cards, Step 1 to the two cards',async()=>{
 const {TripTimingReport}=await loadScreens();
 let pages=0;
 for(const filters of [FILTERS,{...FILTERS,loading:'EX1'}]){
  const walk=async s=>{const state={mode:'overlaps',site:'',slot:null,box:'',pairId:'',...s};pages++;
   return (await same(TripTimingReport,{id:'timing',filters,state:fedTiming(state),lifted:state})).view;};
  const one=await walk({});
  assert.ok(one.sites.rows.length,'the made-up reading has overlaps');
  for(const site of [EVERY,one.sites.rows[0].key]){
   await walk({site});await walk({site,box:'driver'});
   const three=await walk({site,slot:{key:EVERY,label:'All dates and shifts'}});
   if(three.listed[0])assert.equal((await walk({site,slot:{key:EVERY,label:'All dates and shifts'},pairId:three.listed[0].id})).level,4);
  }
 }
 assert.ok(pages>=10);
});

const idleState=s=>({mode:'idle',site:'',slot:null,category:null,item:null,strip:'',only:'',chartAll:false,bdShift:'',card:'',...s});

test('Loading (Chart) drawn from the server is the same page as drawn from the cards, every tab and step',async()=>{
 const {LoadingMachineReport}=await loadScreens();
 let pages=0;
 for(const filters of [FILTERS,{...FILTERS,loading:'EX1'}]){
  const walk=async s=>{const state=idleState(s);pages++;
   return (await same(LoadingMachineReport,{id:'loading',filters,state,lifted:state,extra:{pulseBreakdownsError:'',token:''}})).view;};
  const one=await walk({});
  for(const site of [EVERY,one.sites.rows[0].key]){
   const two=await walk({site});await walk({site,only:'breakdown'});
   const row=two.shiftsListed[0];
   for(const slot of [null,...(row?[{key:row.key,label:row.date+' · '+row.shift}]:[])]){
    const three=await walk({site,slot,category:{key:EVERY,label:'All categories'}});
    await walk({site,slot,category:{key:EVERY,label:'All categories'},chartAll:true});
    await walk({site,slot,category:{key:EVERY,label:'All categories'},only:BANDS[0]?'b1':''});
    for(const machine of [{key:EVERY,label:'All machines'},...(three.machinesListed[0]?[{key:three.machinesListed[0].key,label:'Machine one'}]:[])]){
     const four=await walk({site,slot,category:{key:EVERY,label:'All categories'},item:machine});
     const strip=four.itemEntries?.[0]?.id||'';
     if(strip)await walk({site,slot,category:{key:EVERY,label:'All categories'},item:machine,strip});
     const loaded=four.lines?.find(l=>l.to?.recordId);
     if(loaded)await walk({site,slot,category:{key:EVERY,label:'All categories'},item:machine,card:loaded.to.recordId});
     const bd=four.notWorked?.[0];
     if(bd)await walk({site,slot,category:{key:EVERY,label:'All categories'},item:machine,bdShift:bd.id});
    }
   }
  }
  for(const mode of ['bd','mismatch']){
   const walkBd=async s=>{const state={mode,site:'',slot:null,category:null,item:null,line:'',only:'',...s};pages++;
    return (await same(LoadingMachineReport,{id:'loading',filters,state,lifted:state,extra:{pulseBreakdownsError:'',token:''}})).view;};
   await walkBd({});
   if(mode==='mismatch')await walkBd({only:'oneSide'});
   const two=await walkBd({site:EVERY});
   const row=two.shifts.rows[0];
   for(const slot of [null,...(row?[{key:row.key,label:'one shift'}]:[])]){
    await walkBd({site:EVERY,slot,category:{key:EVERY,label:'All categories'}});
    const four=await walkBd({site:EVERY,slot,category:{key:EVERY,label:'All categories'},item:{key:EVERY,label:'All machines'}});
    if(four.shiftLines[0]){const six=await walkBd({site:EVERY,slot,category:{key:EVERY,label:'All categories'},item:{key:EVERY,label:'All machines'},line:four.shiftLines[0].id});assert.ok(six.opened);}
   }
  }
 }
 assert.ok(pages>40,'pages compared: '+pages);
});

test('while the next answer is on its way the steps already answered stay and nothing deeper is drawn from the old answer',async()=>{
 const {TripTimingReport,LoadingMachineReport}=await loadScreens();
 const ask=server();
 const deep=timingState({site:EVERY,slot:{key:EVERY,label:'All dates and shifts'},category:{key:EVERY,label:'All categories'},item:{group:'driver',key:EVERY,label:'All delays'}});
 const answer=await ask(deep)({id:'timing',filters:FILTERS});
 const draw=(Screen,state,served)=>{fed=state;return renderToStaticMarkup(React.createElement(Screen,{loading:'',period:'p',ReportSection,dataReady:false,rowsView:null,served,onState:()=>{}}));};
 // Back to All sites: only Step 1 is drawn until the answer comes, from the answer on screen.
 assert.deepEqual(titles(draw(TripTimingReport,fedTiming(timingState({})),{view:answer.view,answered:deep})).map(t=>t.split(' · ')[0]),['Step 1']);
 // Another site opened: Step 1 stays; Step 2 waits for its answer.
 assert.deepEqual(titles(draw(TripTimingReport,fedTiming(timingState({site:SITES[1]})),{view:answer.view,answered:deep})).map(t=>t.split(' · ')[0]),['Step 1']);
 // Another driver line: Steps 1 to 4 stay.
 assert.deepEqual(titles(draw(TripTimingReport,fedTiming({...deep,item:{group:'driver',key:'x',label:'x'}}),{view:answer.view,answered:deep})).map(t=>t.split(' · ')[0]),['Step 1','Step 2','Step 3','Step 4']);
 // A delay view is never drawn as Overlaps, nor before the first answer: the tabs alone, the report's clock above them.
 assert.deepEqual(titles(draw(TripTimingReport,fedTiming({mode:'overlaps',site:'',slot:null,box:'',pairId:''}),{view:answer.view,answered:deep})),[]);
 assert.deepEqual(titles(draw(TripTimingReport,fedTiming(timingState({})),{view:null,answered:null})),[]);
 const idle=idleState({site:EVERY,category:{key:EVERY,label:'All categories'},item:{key:EVERY,label:'All machines'}});
 const loadingAnswer=await ask(idle)({id:'loading',filters:FILTERS});
 assert.deepEqual(titles(draw(LoadingMachineReport,idleState({}),{view:loadingAnswer.view,answered:idle})).map(t=>t.split(' · ')[0]),['Step 1']);
 assert.deepEqual(titles(draw(LoadingMachineReport,{mode:'bd',site:EVERY},{view:loadingAnswer.view,answered:idle})),[]);
});

// 6 Dec 2026 (owner: "Do this way"): Trip Timing & Gap went back to the browser; the same evening ("do the same old way
// for loading chart also and all the connected report") Loading (Chart) followed. No report is named in SERVED_STEPS, so
// none asks the server for a step; the lines below stay for a report that is named there again.
test('no report screen asks the server for its steps: Trip Timing and Loading (Chart) are worked out in the browser',()=>{
 const source=fs.readFileSync(new URL('../src/operations-reports.jsx',import.meta.url),'utf8');
 assert.ok(source.includes("const SERVED_STEPS=new Set();"));
 assert.ok(source.includes("const OPERATIONS_LOGBOOKS_ONLY=new Set(['timing','loading','shift-chart','marks','shift-edge']);"),'both read the cards of the dates once, without the scanned cards');
 assert.ok(source.includes("id==='loading'?<LoadingMachineReport records={selected} assets={data.assets} fleet={data.fleet} batches={data.batches} pulseBreakdowns={data.pulseBreakdowns??null} pulseBreakdownsError={data.pulseBreakdownsError||''}"),'Loading (Chart) is drawn from the cards downloaded');
 assert.match(source,/useTimingSteps\(\{id,filters,state:screenState\.state,view:screenState\.view,token:session\.token,reload,enabled:served&&valid\}\)/);
 // 6 Dec 2026: a step report within a month of dates (here) does read its reading; one that asks the server does not.
 assert.match(source,/if\(!valid\|\|stepped&&!here\|\|served\)\{setBusy\(false\);return;\}/,'no reading of every card for a report that asks the server for its steps');
 assert.match(source,/servedLoadText\(timing\.stats,timing\.loadMs\)/,'the header says loaded in N s and ready since or mine-days updated');
 assert.match(source,/<StepClock startedAt=\{timing\.startedAt\}\/>/,'"Loading the report… N s" while the answer is awaited');
 assert.match(source,/timing\.answeredView===screenState\.view;/,'ready only when the answer was built for the view pressed (R8)');
 // 6 Dec 2026: a step on its way says so at the foot of the window (the press on 281 showed nothing for 52 s on live).
 assert.ok(source.includes('{timing.busy&&timing.current&&stepKind(id,timing.answered)===stepKind(id,screenState.state)&&<StepWait startedAt={timing.startedAt}/>}'));
 assert.ok(source.includes('className="op-step-wait">Opening the step… {'));
 assert.ok(source.includes('{!timing.busy&&timing.error&&timing.view&&<p role="alert" className="op-step-wait op-step-wait-error">{timing.error}</p>}'),'a step that failed says why, where the eye is');
 const css=fs.readFileSync(new URL('../src/operations-reports.css',import.meta.url),'utf8');
 assert.ok(css.includes('.operations-reports .op-step-wait{position:sticky;bottom:14px;'));
});

// The panel under the Step headings (4 Dec 2026): the approved stops that touch the open step, and the two views.
test('the panel lists the approved stops touching the open step, and says so when there are none',async()=>{
 const {TripTimingReport}=await loadScreens();
 const ask=server(),site=SITES[0],siteKey=canonicalSiteName(site);
 const base=timingState({site});
 const two=(await ask(base)({id:'timing',filters:FILTERS})).view;
 const row=two.shiftsListed.find(r=>r.shift==='Shift B');
 assert.ok(row,'the made-up reading has a Shift B');
 const open=timingState({site,slot:{key:row.key,label:row.date+' · '+row.shift}});
 const blasting={kind:'stop',site:siteKey,siteLabel:site,shift:'II',date:row.date,from:'13:10',to:'13:40',reason:'Blasting',note:'',approvedBy:'dhruv',approverName:'Dhruv',approvedAt:'2026-11-28T07:30:00.000Z'};
 const morning={kind:'breakfast',site:siteKey,siteLabel:site,shift:'I',since:'2026-11-01',until:'',from:'09:00',to:'09:30',reason:'Breakfast',note:'',approvedBy:'mohitchadda',approverName:'Mohit',approvedAt:'2026-11-01T05:00:00.000Z'};
 const draw=(view,served)=>{fed={...open,view};return renderToStaticMarkup(React.createElement(TripTimingReport,{loading:'',period:'p',ReportSection,dataReady:true,rowsView:null,served:{answered:open,...served},onState:()=>{},canAskException:true}));};
 const answer=(await ask(open)({id:'timing',filters:FILTERS})).view;
 const html=draw('approved',{view:answer,answeredView:'approved',exceptions:[blasting,morning]});
 // The link is for logins that may open the page only (spec 5.5): the reports screen hands the screen one boolean.
 fed={...open,view:'approved'};
 const without=renderToStaticMarkup(React.createElement(TripTimingReport,{loading:'',period:'p',ReportSection,dataReady:true,rowsView:null,served:{answered:open,view:answer,answeredView:'approved',exceptions:[blasting,morning]},onState:()=>{}}));
 assert.equal(without.includes('tt-exception-link')||without.includes('href="?page=trip-exception-time"'),false,'no link for a login without the rights');
 assert.match(without,/Blasting 13:10–13:40 · approved by Dhruv/,'the approved stops still show');
 assert.match(html,/Blasting 13:10–13:40 · approved by Dhruv/);
 assert.equal(html.includes('Breakfast 09:00'),false,'the Shift A breakfast does not touch Shift B');
 assert.match(html,/<a [^>]*href="\?page=trip-exception-time"[^>]*>Ask for an exception time<\/a>/);
 // Shift A of the same date: the breakfast shows, the Shift B stop does not.
 const shiftA=two.shiftsListed.find(r=>r.shift==='Shift A'&&r.date===row.date);
 fed={...timingState({site,slot:{key:shiftA.key,label:'a'}}),view:'approved'};
 const aHtml=renderToStaticMarkup(React.createElement(TripTimingReport,{loading:'',period:'p',ReportSection,dataReady:true,rowsView:null,served:{answered:fed,view:answer,answeredView:'approved',exceptions:[blasting,morning]},onState:()=>{}}));
 assert.match(aHtml,/Breakfast 09:00–09:30 · approved by Mohit/);assert.equal(aHtml.includes('Blasting 13:10'),false);
 // No approved stop: the words the spec fixes; only in the approved view.
 assert.match(draw('approved',{view:answer,answeredView:'approved',exceptions:[]}),/No approved exception time yet for these dates\./);
 const standard=draw('standard',{view:answer,answeredView:'standard',exceptions:[]});
 assert.equal(standard.includes('No approved exception time yet'),false,'Standard view does not claim a lack of approvals');
 assert.match(standard,/Standard view · trips as written/);
 for(const label of ['With approved exceptions','Standard view · as written'])assert.ok(html.includes(label),label);
});

test('step titles name the view the shown answer was built for, not the button just pressed',async()=>{
 const {TripTimingReport}=await loadScreens();
 const ask=server(),state=timingState({site:EVERY});
 const answer=(await ask(state)({id:'timing',filters:FILTERS})).view;
 const draw=(pressed,answeredView)=>{fed={...state,view:pressed};return titles(renderToStaticMarkup(React.createElement(TripTimingReport,{loading:'',period:'p',ReportSection,dataReady:false,rowsView:null,served:{view:answer,answered:state,answeredView,exceptions:[]},onState:()=>{}})));};
 // Standard was pressed, but the answer on screen is still the approved one: its titles say so until the new answer comes.
 assert.ok(draw('standard','approved').every(t=>t.endsWith(' · With approved exceptions')));
 assert.ok(draw('approved','standard').every(t=>t.endsWith(' · Standard view')));
 assert.ok(draw('approved','approved').every(t=>t.endsWith(' · With approved exceptions')));
});

test('the same screen with approved stops differs from the Standard view only where a stop takes minutes',async()=>{
 const {TripTimingReport}=await loadScreens();
 const rules=approvedStopsFor(tripEntries(normalise(rows),{assets})),state=timingState({site:EVERY});
 const approved=await same(TripTimingReport,{id:'timing',filters:FILTERS,state:fedTiming(state,'approved'),lifted:state,rules,view:'approved'});
 const standard=await same(TripTimingReport,{id:'timing',filters:FILTERS,state:fedTiming(state,'standard'),lifted:state,rules,view:'standard'});
 assert.match(approved.html,/Approved exception · [0-9]/);assert.equal(standard.html.includes('Approved exception · '),false,'no extra column or chip in the Standard view');
 assert.ok(approved.view.sites.total.given>0,'the made-up stops move trips to a lower band');
 assert.equal(standard.view.sites.total.given,0);
});

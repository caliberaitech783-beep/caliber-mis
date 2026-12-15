import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {EDGE_ALLOWANCE,RETURN_ALLOWANCE,MIN_RETURNS,MIN_RATE_MINUTES,MIN_MATCH_LOADINGS,MATCHED,NEAR,RANK_KEY,toneOf,matchTone} from '../shared/shift-edge-report.mjs';
import {operationReports} from '../src/operations-report-model.mjs';
import {isDurationColumn} from '../src/duration-sort.mjs';

// Shift Loss & Tipper Match (owner, 15 Dec 2026; dashboard Sr 12): the columns of its steps and where it is registered.
const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const source=read('shift-edge-report.jsx');
async function screen(){
 const code=(await transformWithOxc(source.replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export function','function').replaceAll('export const','const'),'shift-edge-report.jsx',{jsx:{runtime:'classic'}})).code;
 const environment={React,useMemo:f=>f(),useState:v=>[typeof v==='function'?v():v,()=>{}],StepBackButton:()=>null,EDGE_ALLOWANCE,RETURN_ALLOWANCE,MIN_RETURNS,MIN_RATE_MINUTES,MIN_MATCH_LOADINGS,MATCHED,NEAR,RANK_KEY,toneOf,matchTone,IDLE_LIMIT:5,RED_AFTER:20};
 return new Function(...Object.keys(environment),code+';return {siteColumns,machineColumns,matchColumns,stopColumns,tipperColumns,rankingColumns,totalsLine,moveLine,ShiftBar}')(...Object.values(environment));
}

test('the report is on the list of Trips & Productivity and on the dashboard as Sr 12',()=>{
 assert.deepEqual(operationReports.find(r=>r.id==='shift-edge'),{id:'shift-edge',title:'Shift Loss & Tipper Match',group:'Trips & Productivity'});
 const dashboard=read('log-book-dashboard.jsx'),operations=read('operations-reports.jsx');
 assert.match(dashboard,/\{sr:12,name:'Shift Loss & Tipper Match'\}/);
 assert.match(dashboard,/<SrPanel sr=\{12\}[^\n]*reportId="shift-edge"[^\n]*initialFrom=\{datesOf\(12\)\.from\} initialTo=\{datesOf\(12\)\.to\}/);
 assert.match(operations,/const BROWSER_ONLY=new Set\(\['shift-chart','marks','shift-edge'\]\);/,'worked out in the browser only, a month at most');
 assert.ok(!/fetch\(|token/.test(source),'the screen asks the server nothing');
});
test('one machine line accounts for the whole shift: both ends, the idle stops split by the tipper due, breakdown, exception and loading',async()=>{
 const {machineColumns}=await screen();
 assert.deepEqual(machineColumns().map(c=>c.key),['rank','door','machineName','operator','status','shiftTiming','firstLoading','earlyStart','lateStart','lastLoading','earlyStop','noTipper','stopDue','tipperDue',
  'idleStops','idleShort','idleDue','idleUnknown','idleCommon','bd','exception','loading','operatorMin','supplyMin','trips','untimed','lostTrips']);
 assert.deepEqual(machineColumns({dated:true}).map(c=>c.key).slice(0,3),['date','shift','door'],'the shifts behind a ranking line say their date and shift, and have no rank');
 const by=key=>machineColumns().find(c=>c.key===key);
 const line={rank:1,judged:true,state:'running',shiftFrom:'05:00',shiftTo:'13:00',firstLoading:'05:25',lastLoading:'12:33',earlyStart:0,lateStart:25,earlyStop:27,lost:52,noTipper:9,stopDue:18,splitKnown:true,dueClock:'12:42',dueDoor:'V-700',lostTrips:13.12,idleShort:61.4,operatorMin:43};
 assert.equal(by('shiftTiming').value(line),'05:00 to 13:00');assert.equal(by('lateStart').value(line),25);assert.equal(by('tipperDue').value(line),'12:42 · V-700');assert.equal(by('lostTrips').value(line),'13.1');assert.equal(by('idleShort').value(line),61);
 assert.match(renderToStaticMarkup(by('lateStart').render(line)),/class="se-min se-red">25</);
 assert.match(renderToStaticMarkup(by('lateStart').render({...line,lateStart:10})),/se-orange/);assert.match(renderToStaticMarkup(by('earlyStop').render({...line,earlyStop:0})),/se-green/);
 assert.equal(by('tipperDue').value({...line,dueClock:'',dueDoor:''}),'After the shift');assert.equal(by('tipperDue').value({...line,splitKnown:false,dueClock:''}),'Not known');
 const down={rank:null,judged:false,state:'breakdown',reason:'Breakdown',lateStart:null,earlyStop:null,lost:null,counted:null,loading:null};
 assert.equal(by('rank').value(down),'—');assert.equal(by('status').value(down),'Breakdown');assert.equal(by('lateStart').value(down),'—');assert.equal(by('lateStart').render(down),'—');assert.equal(by('loading').value(down),'—');
});
test('the tipper match table gives the figures of the proposal, the match factor in its colour and why there is none',async()=>{
 const {matchColumns}=await screen();
 assert.deepEqual(matchColumns().map(c=>c.key),['door','machineName','tipperCount','attached','trips','interval','haul','usualReturn','quickReturn','cycle','matchFactor','needed','verdict','supplyMin','operatorMin','queue','bdWait']);
 assert.deepEqual(matchColumns({dated:true}).map(c=>c.key).slice(0,3),['date','shift','door']);
 const by=key=>matchColumns().find(c=>c.key===key);
 const line={judged:true,attached:8,interval:3,cycle:27,matchFactor:0.89,needed:9,verdict:'Too few tippers',matchReason:''};
 assert.equal(by('matchFactor').value(line),'0.89');assert.match(renderToStaticMarkup(by('matchFactor').render(line)),/class="se-min se-orange">0\.89</);
 assert.match(renderToStaticMarkup(by('matchFactor').render({...line,matchFactor:1.3})),/se-red/);assert.match(renderToStaticMarkup(by('matchFactor').render({...line,matchFactor:1})),/se-green/);
 assert.equal(by('verdict').value(line),'Too few tippers');assert.equal(by('cycle').value(line),'27.0');
 const none={judged:true,matchFactor:null,verdict:'',matchReason:'Fewer than 10 timed loadings'};
 assert.equal(by('matchFactor').value(none),'—');assert.equal(by('verdict').value(none),'Fewer than 10 timed loadings');assert.equal(by('verdict').render(none),'Fewer than 10 timed loadings');
});
test('one machine: its stops with their split, its tippers, and the shift as one bar',async()=>{
 const {stopColumns,tipperColumns,ShiftBar}=await screen();
 assert.deepEqual(stopColumns.map(c=>c.key),['kind','fromClock','toClock','minutes','short','due','unknown','common','bd','exception','tipperDue','door','driver']);
 assert.deepEqual(tipperColumns.map(c=>c.key),['door','driver','here','all','share','queue','bdWait']);
 assert.equal(stopColumns.find(c=>c.key==='tipperDue').value({dueClock:'09:05',dueDoor:'V21'}),'09:05 · V21');
 const html=renderToStaticMarkup(React.createElement(ShiftBar,{line:{door:'M1',shiftFrom:'05:00',shiftTo:'13:00',segments:[{kind:'load',from:0,to:360,minutes:360,fromClock:'05:00',toClock:'11:00'},{kind:'short',from:360,to:420,minutes:60,fromClock:'11:00',toClock:'12:00'},{kind:'stopdue',from:420,to:480,minutes:60,fromClock:'12:00',toClock:'13:00'}]}}));
 assert.match(html,/class="se-seg se-seg-load" style="width:75%" title="Loading · 05:00 to 11:00 · 360 min"/);
 assert.match(html,/aria-label="Machine M1: shift 05:00 to 13:00, Loading 360 min, Early stop · tipper due 60 min, Idle · short of tippers 60 min"/);
 assert.equal((html.match(/<span><i class="se-seg-/g)||[]).length,3,'the legend names only the colours on the bar');
});
test('no column is taken for a duration by the table, so the lines keep the order of the ranking',async()=>{
 const {siteColumns,machineColumns,matchColumns,stopColumns,tipperColumns,rankingColumns}=await screen();
 for(const c of [...siteColumns,...machineColumns(),...machineColumns({dated:true}),...matchColumns(),...stopColumns,...tipperColumns,...['operator','machine','shift'].flatMap(rankingColumns)])assert.ok(!isDurationColumn(c.label,c.key),c.key+' · '+c.label);
});
test('the three rankings: operators on the machine-side minutes, machines and shifts on the minutes not loading',async()=>{
 const {rankingColumns}=await screen();
 assert.deepEqual(rankingColumns('operator').map(c=>c.key).slice(0,7),['rank','label','caliberId','doorNos','judged','notJudged','avgOperator']);assert.equal(rankingColumns('operator')[1].label,'Operator');
 assert.deepEqual(rankingColumns('machine').map(c=>c.key).slice(0,6),['rank','label','machineName','judged','notJudged','avgAvoidable']);assert.equal(rankingColumns('machine')[1].label,'Door no.');
 assert.deepEqual(rankingColumns('shift').map(c=>c.key),['rank','label','judged','notJudged','avgAvoidable','avgLate','avgStop','lateStart','earlyStop','operatorMin','supplyMin','idleCommon','bd','exception','lateAbove','stopAbove','onTime','few','matched','many','avgMatch','queue','worstShift','lostTrips']);
 const worst=rankingColumns('shift').find(c=>c.key==='worstShift');
 assert.equal(worst.value({worst:{date:'2026-12-04',shift:'Shift A',door:'VPC12',avoidable:43}}),'04-12-26 · Shift A · VPC12 · 43 min');
});
test('the line above Step 3 says where the shift time went and how the tippers matched; a move is one plain line',async()=>{
 const {totalsLine,moveLine}=await screen();
 assert.equal(totalsLine({judged:7,machineShifts:8,shiftMinutes:3360,loading:2900,operatorMin:150,lateStart:48,stopDue:62,idleDue:40,supplyMin:205,idleShort:137,noTipper:68,idleUnknown:0,idleCommon:45,bd:35,exception:25,few:2,matched:4,many:1,noMatch:0,queue:130}),
  '7 of 8 machine shifts are judged: 56 h 00 of shift time. Loading 48 h 20 · machine-side 2 h 30 (late start 48 min, early stop with a tipper due 62 min, idle with a tipper due 40 min) · short of tippers 3 h 25 (idle 137 min, early stop 68 min) · common stop 45 min · breakdown 35 min · exception time 25 min. Tipper match: 2 too few, 4 matched, 1 too many; tipper queue 2 h 10.');
 assert.equal(moveLine({from:'B',to:'A',fromBefore:1.22,toBefore:0.89,fromAfter:1.11,toAfter:1}),'Consider moving 1 tipper from B to A: B 1.22 → 1.11, A 0.89 → 1.00.');
});

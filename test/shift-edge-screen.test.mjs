import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {EDGE_ALLOWANCE,RETURN_ALLOWANCE,MIN_RETURNS,MIN_RATE_MINUTES,toneOf} from '../shared/shift-edge-report.mjs';
import {operationReports} from '../src/operations-report-model.mjs';
import {isDurationColumn} from '../src/duration-sort.mjs';

// Shift Start & End Loss (owner, 15 Dec 2026; dashboard Sr 12): the columns of its steps and where it is registered.
const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const source=read('shift-edge-report.jsx');
async function screen(){
 const code=(await transformWithOxc(source.replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export function','function').replaceAll('export const','const'),'shift-edge-report.jsx',{jsx:{runtime:'classic'}})).code;
 const environment={React,useMemo:f=>f(),useState:v=>[typeof v==='function'?v():v,()=>{}],StepBackButton:()=>null,EDGE_ALLOWANCE,RETURN_ALLOWANCE,MIN_RETURNS,MIN_RATE_MINUTES,toneOf,IDLE_LIMIT:5,RED_AFTER:20};
 return new Function(...Object.keys(environment),code+';return {siteColumns,machineColumns,rankingColumns,totalsLine}')(...Object.values(environment));
}

test('the report is on the list of Trips & Productivity and on the dashboard as Sr 12',()=>{
 assert.deepEqual(operationReports.find(r=>r.id==='shift-edge'),{id:'shift-edge',title:'Shift Start & End Loss',group:'Trips & Productivity'});
 const dashboard=read('log-book-dashboard.jsx'),operations=read('operations-reports.jsx');
 assert.match(dashboard,/\{sr:12,name:'Shift Start & End Loss'\}/);
 assert.match(dashboard,/<SrPanel sr=\{12\}[^\n]*reportId="shift-edge"[^\n]*initialFrom=\{datesOf\(12\)\.from\} initialTo=\{datesOf\(12\)\.to\}/);
 assert.match(operations,/const BROWSER_ONLY=new Set\(\['shift-chart','marks','shift-edge'\]\);/,'worked out in the browser only, a month at most');
 assert.ok(!/fetch\(|token/.test(source),'the screen asks the server nothing');
});
test('one machine line shows the shift timing, both loadings, early start, late start, early stop and what is counted',async()=>{
 const {machineColumns}=await screen();
 assert.deepEqual(machineColumns().map(c=>c.key),['rank','door','machineName','operator','status','shiftTiming','firstLoading','earlyStart','lateStart','lastLoading','earlyStop','lost','noTipper','tipperDue','counted','bdOut','exceptionOut','trips','untimed','lostTrips']);
 assert.deepEqual(machineColumns({dated:true}).map(c=>c.key).slice(0,3),['date','shift','door'],'the shifts behind a ranking line say their date and shift, and have no rank');
 const by=key=>machineColumns().find(c=>c.key===key);
 const line={rank:1,judged:true,state:'running',shiftFrom:'05:00',shiftTo:'13:00',firstLoading:'05:25',lastLoading:'12:33',earlyStart:0,lateStart:25,earlyStop:27,lost:52,noTipper:9,counted:43,splitKnown:true,dueClock:'12:42',dueDoor:'V-700',lostTrips:13.12};
 assert.equal(by('shiftTiming').value(line),'05:00 to 13:00');assert.equal(by('lateStart').value(line),25);assert.equal(by('tipperDue').value(line),'12:42 · V-700');assert.equal(by('lostTrips').value(line),'13.1');
 assert.match(renderToStaticMarkup(by('lateStart').render(line)),/class="se-min se-red">25</);
 assert.match(renderToStaticMarkup(by('lateStart').render({...line,lateStart:10})),/se-orange/);assert.match(renderToStaticMarkup(by('earlyStop').render({...line,earlyStop:0})),/se-green/);
 assert.equal(by('tipperDue').value({...line,dueClock:'',dueDoor:''}),'After the shift');assert.equal(by('tipperDue').value({...line,splitKnown:false,dueClock:''}),'Not known');
 const down={rank:null,judged:false,state:'breakdown',reason:'Breakdown',lateStart:null,earlyStop:null,lost:null,counted:null};
 assert.equal(by('rank').value(down),'—');assert.equal(by('status').value(down),'Breakdown');assert.equal(by('lateStart').value(down),'—');assert.equal(by('lateStart').render(down),'—');
});
test('no column is taken for a duration by the table, so the lines keep the order of the ranking',async()=>{
 const {siteColumns,machineColumns,rankingColumns}=await screen();
 for(const c of [...siteColumns,...machineColumns(),...machineColumns({dated:true}),...['operator','machine','shift'].flatMap(rankingColumns)])assert.ok(!isDurationColumn(c.label,c.key),c.key+' · '+c.label);
});
test('the three rankings: operator with Caliber ID and doors, machine with its name, shift',async()=>{
 const {rankingColumns}=await screen();
 assert.deepEqual(rankingColumns('operator').map(c=>c.key).slice(0,4),['rank','label','caliberId','doorNos']);assert.equal(rankingColumns('operator')[1].label,'Operator');
 assert.deepEqual(rankingColumns('machine').map(c=>c.key).slice(0,3),['rank','label','machineName']);assert.equal(rankingColumns('machine')[1].label,'Door no.');
 assert.deepEqual(rankingColumns('shift').map(c=>c.key),['rank','label','judged','notJudged','avgLate','avgStop','avgCounted','lateStart','earlyStop','lost','noTipper','counted','lateAbove','stopAbove','onTime','worstShift','lostTrips']);
 const worst=rankingColumns('shift').find(c=>c.key==='worstShift');
 assert.equal(worst.value({worst:{date:'2026-12-04',shift:'Shift A',door:'VPC12',counted:43}}),'04-12-26 · Shift A · VPC12 · 43 min');
});
test('the line above Step 3 says what was lost, what had no tipper due and what was already taken out',async()=>{
 const {totalsLine}=await screen();
 assert.equal(totalsLine({judged:7,machineShifts:8,lateStart:48,earlyStop:178,lost:226,noTipper:68,counted:158,lostTrips:44.2,bdOut:35,exceptionOut:0}),
  "7 of 8 machine shifts are judged. Late start 48 min, early stop 178 min: 226 lost minutes, of which 68 had no tipper due back, so 158 are counted. About 44 trips at the machines' own rate. Already taken out: 35 min in breakdown in Pulse and 0 min of approved exception time.");
});

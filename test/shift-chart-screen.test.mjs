import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {checkedCommentary} from '../shared/shift-chart-report.mjs';
import {RED_AFTER,IDLE_LIMIT,idleText} from '../shared/loading-machine-report.mjs';
import {operationReports} from '../src/operations-report-model.mjs';

// Shift Chart (All Machines) (owner, 9 Dec 2026): the AI commentary block of Step 3 and the worst to best table.
const source=readFileSync(new URL('../src/shift-chart-report.jsx',import.meta.url),'utf8');
async function screen(){
 const code=(await transformWithOxc(source.replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export function','function').replaceAll('export const','const'),'shift-chart-report.jsx',{jsx:{runtime:'classic'}})).code;
 const environment={React,useEffect:()=>{},useMemo:f=>f(),useRef:()=>({current:null}),useState:v=>[v,()=>{}],StepBackButton:()=>null,StepHeadingBack:()=>null,checkedCommentary,RED_AFTER,IDLE_LIMIT,idleText,
  formatDisplayDateTime:v=>'on-'+v,BANDS:[],STATES:{},COMMON_STOP:15};
 return new Function(...Object.keys(environment),code+';return {CommentaryPanel,rankingColumns,rankTone}')(...Object.values(environment));
}
const ranking={site:'Majri OC',date:'2026-12-08',shift:'Shift A',ranked:[{rank:1,id:'a',door:'SPC42',redMinutes:59,idleMinutes:120},{rank:2,id:'b',door:'SPC40',redMinutes:0,idleMinutes:12}],notJudged:[],notRun:[]};
const idle={busy:false,error:'',data:null,startedAt:0,writeAgain(){}};

test('the report is on the list of Trips & Productivity',()=>{
 assert.deepEqual(operationReports.find(r=>r.id==='shift-chart'),{id:'shift-chart',title:'Shift Chart (All Machines) · AI commentary',group:'Trips & Productivity'});
});
test('the commentary names only machines of the ranking, each with its rank',async()=>{
 const {CommentaryPanel}=await screen();
 const data={commentary:{summary:'Two machines ran.',worst:[{door:'SPC42',remark:'Stood 79 minutes.'},{door:'GHOST1',remark:'Made up.'}],best:[{door:'SPC40',remark:'Steady.'}],common:'',actions:['Ask about 10:22.']},writtenAt:'2026-12-09T05:00:00Z',writtenBy:'Site Head'};
 const html=renderToStaticMarkup(React.createElement(CommentaryPanel,{where:'Majri OC · 08-12-26 · Shift A',ranking,commentary:{...idle,data}}));
 assert.match(html,/Step 3 · AI commentary · Majri OC · 08-12-26 · Shift A/);
 assert.match(html,/Worst performers[\s\S]*SPC42[\s\S]*Stood 79 minutes\.[\s\S]*Top performers[\s\S]*SPC40/);
 assert.ok(!html.includes('GHOST1'),'a machine the AI made up is not drawn');
 assert.match(html,/To check[\s\S]*Ask about 10:22\./);
 assert.match(html,/Written by AI \(Claude\)[\s\S]*first opened by Site Head[\s\S]*not by the AI/);
 assert.match(html,/Write again/);
});
test('while it is written, when it fails and when nothing can be ranked',async()=>{
 const {CommentaryPanel}=await screen();
 const draw=(commentary,r=ranking)=>renderToStaticMarkup(React.createElement(CommentaryPanel,{where:'x',ranking:r,commentary}));
 assert.match(draw({...idle,busy:true,startedAt:Date.now()}),/Writing the commentary of this shift/);
 const failed=draw({...idle,error:'AI commentary is not switched on for this server.'});
 assert.match(failed,/role="alert"[^>]*>AI commentary is not switched on/);
 const none=draw(idle,{...ranking,ranked:[]});
 assert.match(none,/nothing to rank or to comment on/);assert.ok(!none.includes('Write again'));
});
test('the worst to best table keeps clear of the duration sort and marks the not ranked',async()=>{
 const {rankingColumns,rankTone}=await screen();
 assert.deepEqual(rankingColumns.map(c=>c.key),['rank','door','machineName','operator','status','trips','hoursWorked','firstLoading','lastLoading','redTotal','redStops','stops','idleMinutes','longestStop','bdMinutes','exceptedMinutes']);
 const by=key=>rankingColumns.find(c=>c.key===key);
 const first={rank:1,redMinutes:59,idleMinutes:120,redStops:1,stops:4,longest:{minutes:79,fromClock:'09:10',toClock:'10:29'},bdMinutes:0,exceptedMinutes:30,state:'running'};
 const down={rank:null,state:'breakdown',statusLabel:'In BD',bdMinutes:480};
 assert.equal(by('redTotal').value(first),59);assert.equal(by('longestStop').value(first),'79 min · 09:10 to 10:29');assert.equal(by('exceptedMinutes').value(first),30);
 assert.equal(by('rank').value(down),'—');assert.equal(by('status').value(down),'In BD');assert.equal(by('redTotal').value(down),'—');
 assert.ok(rankingColumns.filter(c=>['rank','redTotal','idleMinutes','longestStop'].includes(c.key)).every(c=>typeof c.sortValue==='function'));
 assert.deepEqual([first,{redMinutes:0,idleMinutes:9},{redMinutes:0,idleMinutes:0}].map(rankTone),['red','orange','green']);
});

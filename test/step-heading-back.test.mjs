// Owner, 3 Dec 2026: "give a back button on each such [step heading], wherein if click back on Step 4, then it should
// guide us to Step 3". Every step heading from Step 2 onwards carries Back, beside Smart Print; it takes the page up to
// the step before and closes nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {STEP_SELECTOR,stepNumber,stepAbove,showStepAbove} from '../src/step-heading-back.js';

const read=path=>fs.readFileSync(new URL('../'+path,import.meta.url),'utf8');

// A page as the rule sees it: the steps in the order they are drawn, each with its number.
function page(numbers,{hidden=[]}={}){
 const scrolled=[];
 const steps=numbers.map((number,index)=>({
  name:'#'+index+' Step '+number,
  getAttribute:name=>name==='data-step-no'?String(number):null,
  getClientRects:()=>hidden.includes(index)?[]:[{}],
  scrollIntoView(options){scrolled.push([this.name,options]);},
 }));
 const document={querySelectorAll:selector=>{assert.equal(selector,STEP_SELECTOR);return steps;}};
 for(const step of steps)step.ownerDocument=document;
 return {steps,scrolled};
}

test('Back on Step 4 goes to Step 3, Back on Step 3 to Step 2, and Step 1 has nothing above it',()=>{
 const {steps,scrolled}=page([1,2,3,4]);
 assert.equal(stepNumber(steps[3]),4);
 assert.equal(stepAbove(steps[3]),steps[2]);
 assert.equal(stepAbove(steps[2]),steps[1]);
 assert.equal(stepAbove(steps[1]),steps[0]);
 assert.equal(stepAbove(steps[0]),null);
 assert.equal(showStepAbove(steps[3]),steps[2]);
 assert.deepEqual(scrolled,[['#2 Step 3',{block:'start'}]],'the step before comes to the top; no smooth scrolling');
});

test('the step before is the one this report drew above, also when a tab holds several reports',()=>{
 // Report A: Step 1, 2, 3. Report B under it: Step 1, 2, 3, then two tables that are both Step 3, then Step 4.
 const {steps}=page([1,2,3, 1,2,3,3,4]);
 assert.equal(stepAbove(steps[4]),steps[3],'B Step 2 goes to B Step 1, not to a step of report A');
 assert.equal(stepAbove(steps[7]),steps[6],'Step 4 goes to the Step 3 table right above it');
 assert.equal(stepAbove(steps[6]),steps[4],'a second Step 3 table goes to Step 2, past its twin');
 assert.equal(stepAbove(steps[3]),null,'Step 1 of report B has no Back target');
});

test('a step with a gap in the numbers goes to the nearest earlier step, and a step not on screen is never the target',()=>{
 const gap=page([1,3]);
 assert.equal(stepAbove(gap.steps[1]),gap.steps[0]);
 const tabs=page([1,2,3],{hidden:[1]});
 assert.equal(stepAbove(tabs.steps[2]),tabs.steps[0],'Step 2 sits in a tab that is not shown');
});

test('a report whose earlier step carries no number still goes up, to what stands right above the step',()=>{
 const scrolled=[];
 const above={getClientRects:()=>[{}],scrollIntoView:options=>scrolled.push(options)};
 const hiddenNote={getClientRects:()=>[],previousElementSibling:above};
 const section={getAttribute:name=>name==='data-step-no'?'2':null,ownerDocument:{querySelectorAll:()=>[section]},previousElementSibling:hiddenNote,parentElement:{}};
 assert.equal(showStepAbove(section),above);
 assert.deepEqual(scrolled,[{block:'start'}]);
 assert.equal(showStepAbove(null),null);
 assert.equal(showStepAbove({getAttribute:()=>'2',ownerDocument:{querySelectorAll:()=>[]}}),null,'nothing above: nothing moves');
});

test('the button reads "Back to Step 3" on Step 4 and is not drawn on Step 1',async()=>{
 const source=read('src/step-back.jsx');
 const {code}=await transformWithOxc(source.replace(/^import .*;\r?\n/gm,'').replace(/^export \{[^}]*\} from [^;]*;\r?\n/gm,'').replace(/^export /gm,''),'step-back.jsx',{jsx:{runtime:'classic'}});
 const shown=[];
 const load=hooks=>new Function('React','useState','useEffect','useRef','ArrowLeft','useIsInnermostStep','useStepBackTarget','STEP_SELECTOR','showStepAbove','stepAbove','stepNumber',code+';return StepHeadingBack;')
  (React,hooks.useState,hooks.useEffect,hooks.useRef,()=>null,()=>true,()=>({current:null}),STEP_SELECTOR,section=>shown.push(section),hooks.stepAbove||stepAbove,stepNumber);
 const StepHeadingBack=load(React);
 const html=renderToStaticMarkup(React.createElement(StepHeadingBack,{step:4}));
 assert.match(html,/^<button type="button" class="step-back-button step-heading-back" title="Go up to Step 3"><span>Back to Step 3<\/span><\/button>$/);
 assert.equal(renderToStaticMarkup(React.createElement(StepHeadingBack,{step:1})),'');
 assert.equal(renderToStaticMarkup(React.createElement(StepHeadingBack,{step:0})),'');
 // The press hands the step the button stands on to the rule.
 const section={name:'Step 4'},effects=[],named=[];
 const byHand={useState:first=>[first,value=>named.push(value)],useEffect:run=>effects.push(run),useRef:()=>({current:{closest:selector=>selector===STEP_SELECTOR?section:null}})};
 const button=load(byHand)({step:4});
 button.props.onClick({currentTarget:{closest:selector=>selector===STEP_SELECTOR?section:null}});
 assert.deepEqual(shown,[section]);
 // Salary Processing: the bank file is Step 5 and sits straight under Step 1, so its button reads "Back to Step 1".
 const stepOne={getAttribute:name=>name==='data-step-no'?'1':null};
 effects.length=0;load({...byHand,stepAbove:from=>from===section?stepOne:null})({step:5});
 effects[0]();
 assert.deepEqual(named,[1],'the button takes the number of the step it goes to');
 named.length=0;effects.length=0;load({...byHand,stepAbove:()=>({getAttribute:()=>'4'})})({step:5});
 effects[0]();
 assert.deepEqual(named,[],'the usual step before needs no second drawing');
 // It closes nothing, so the round arrow of the top bar (step-back-registry.mjs) does not learn of it.
 const own=source.slice(source.indexOf('export function StepHeadingBack('));
 assert.doesNotMatch(own,/useStepBackTarget|useIsInnermostStep/);
});

test('a step drawn by hand writes its own number and Back, and the screen without a "Step 1" table names its first step',()=>{
 const loading=read('src/loading-machine-report.jsx');
 assert.match(loading,/import \{StepBackButton,StepHeadingBack\} from '\.\/step-back\.jsx';/);
 assert.match(loading,/const stepNo=Number\(\/\^Step \(\\d\+\)\/\.exec\(step\)\?\.\[1\]\|\|0\);/);
 assert.match(loading,/<section className="lm-timeline" aria-label="Shift time-line" data-step-no=\{stepNo\|\|undefined\}>/);
 assert.match(loading,/<div className="lm-tl-head"><h3>\{step\}[^\n]*<\/h3>\{stepNo>1&&<StepHeadingBack step=\{stepNo\}\/>\}<\/div>/);
 assert.match(read('src/loading-machine-report.css'),/\.lm-report \.lm-tl-head\{display:flex;[^}]*justify-content:space-between;[^}]*flex-wrap:wrap\}/);
 // Trip Card vs Bio-punch: its first step is the boxes of the check (file, site, dates), so Step 2 goes back to them.
 assert.match(read('src/trip-card-biopunch.jsx'),/<div className="asc-steps" data-step-no="1">/);
});

test('every "Step N" heading of the shared report section carries its number and, from Step 2 on, Back beside Smart Print',()=>{
 const main=read('src/main.jsx');
 assert.match(main,/import \{ StepBackButton, StepHeadingBack, useStepBack \} from "\.\/step-back\.jsx";/);
 const section=main.slice(main.indexOf('function ReportSection('),main.indexOf('function withStageGapHighlights('));
 assert.match(section,/const stepNo = Number\(\/\^Step \(\\d\+\)\/\.exec\(String\(title\)\)\?\.\[1\] \|\| 0\), laterStep = stepNo > 1;/);
 assert.match(section,/data-step-no=\{stepNo \|\| undefined\}/);
 assert.match(section,/<div className="generated-report-heading-actions">\s*\{\/\*[^\n]*\*\/\}\s*\{laterStep && <StepHeadingBack step=\{stepNo\} \/>\}\s*\{headingControl\}/,'Back stands first among the heading buttons, before Smart Print');
});

test('Back stays on one line, lands the step under the top bar and is left out of print',()=>{
 const css=read('src/step-back.css');
 assert.match(css,/\.generated-report-heading-actions > \.step-heading-back \{ align-self: center; white-space: nowrap; \}/);
 assert.match(css,/\[data-step-no\] \{ scroll-margin-top: var\(--mis-top-stick, 0px\); \}/);
 assert.match(css,/@media print \{ \.step-back-button \{ display: none !important; \} \}/);
 assert.match(css,/\[data-printing\] \.step-back-button \{ display: none !important; \}/);
 assert.match(css,/@media \(max-width: 760px\) \{[\s\S]*?\[data-step-look\] \.generated-report-heading-actions > \.report-heading-table-actions:empty \{ display: none; \}/);
});

test('AGENTS.md keeps the rule',()=>{
 const rules=read('AGENTS.md');
 const style=rules.slice(rules.indexOf('# Report step style'),rules.indexOf('# Smart sorting on every table'));
 assert.match(style,/Back to Step/);
 assert.match(style,/StepHeadingBack/);
 assert.match(style,/data-step-no/);
});

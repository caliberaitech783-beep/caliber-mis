import test from 'node:test';import assert from 'node:assert/strict';
import {HR_PULSE_FRAME,inHrPulse,hrPulsePage,hrPulseAllows} from '../src/hr-embed.mjs';
import {readFile} from 'node:fs/promises';

// Owner, 3 Dec 2026: the roster and salary pages open inside HR Pulse, never in a Pulse-II window.
test('only the frame HR Pulse names is HR Pulse; Pulse-II itself and Caliber One are unchanged',()=>{
 const top={};top.top=top;top.self=top;top.name=HR_PULSE_FRAME;
 assert.equal(inHrPulse(top),false,'a window of its own is Pulse-II, even with the name');
 const framed=name=>{const w={name,top:{}};w.self=w;return w;};
 assert.equal(inHrPulse(framed(HR_PULSE_FRAME)),true);
 assert.equal(inHrPulse(framed('caliber-one-pulse-ii')),false,'Caliber One frames Pulse-II under another name');
 assert.equal(inHrPulse(framed('')),false);
 assert.equal(inHrPulse(undefined),false);
});
test('inside HR Pulse only its payroll pages open',()=>{
 assert.equal(hrPulsePage('Final Attendance Roster'),true);assert.equal(hrPulsePage('Salary Processing'),true);assert.equal(hrPulsePage('Payroll Dashboard'),true);assert.equal(hrPulsePage('Other Income & Deductions'),true);assert.equal(hrPulsePage('Dashboard'),false);
 assert.equal(hrPulseAllows('Dashboard',true),false);assert.equal(hrPulseAllows('Salary Processing',true),true);assert.equal(hrPulseAllows('Dashboard',false),true);
});
test('the shell leaves out the sidebar and the top bar inside HR Pulse',async()=>{
 const main=await readFile(new URL('../src/main.jsx',import.meta.url),'utf8');
 assert.match(main,/const hrPulseBare=hrPulseEmbed&&hrPulsePage\(active\)/);
 assert.match(main,/\{!hrPulseBare&&<ErpSidebar/);
 assert.match(main,/\{!hrPulseBare&&<div className="top"/);
 assert.match(main,/if \(!hrPulseAllows\(name,hrPulseEmbed\)\) return;/);
});

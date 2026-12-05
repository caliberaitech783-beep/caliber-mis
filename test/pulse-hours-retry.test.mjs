import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PULSE_HOURS_RETRY_DELAYS_MS,pulseHoursFailureIsTransient,pulseHoursRetryDelayMs} from '../src/pulse-hours-retry.mjs';

test('a Uptime gateway timeout is repeated, with a longer wait each time',()=>{
 assert.deepEqual(PULSE_HOURS_RETRY_DELAYS_MS.map((_,attempt)=>pulseHoursRetryDelayMs('Uptime request failed (504).',attempt)),PULSE_HOURS_RETRY_DELAYS_MS);
 assert.equal(pulseHoursRetryDelayMs('Uptime request failed (504).',PULSE_HOURS_RETRY_DELAYS_MS.length),null);
});

test('the messages the server gives for an unreachable Uptime count as passing failures',()=>{
 for(const message of ['Uptime request failed (502).','Uptime request failed (503).','Could not reach pulse.cmll.in. The connection will retry automatically.','Uptime is temporarily unavailable; automatic retry is pending.','Uptime connection update is still being applied; automatic retry is pending.'])assert.equal(pulseHoursFailureIsTransient(message),true,message);
});

test('failures that a repeat cannot cure are shown once and not repeated',()=>{
 for(const message of ['Uptime request failed (500).','Uptime request failed (400).','Uptime access expired or was denied. Reconnect an authorized Uptime administrator with MIS verification access to the card site.','Connect Uptime to fetch breakdown hours.','Select valid vehicle and shift masters.','Vehicle and shift must belong to this location.','',undefined])assert.equal(pulseHoursRetryDelayMs(message,0),null,String(message));
});

test('the server still words these failures the way the retry recognises',()=>{
 const sync=readFileSync(new URL('../server/routes/pulse-master-sync.mjs',import.meta.url),'utf8'),bridge=readFileSync(new URL('../server/services/pulse-signin-bridge.mjs',import.meta.url),'utf8');
 assert.match(sync,/`Uptime request failed \(\$\{response\.status\}\)\.`/);
 assert.match(sync,/Could not reach pulse\.cmll\.in/);
 assert.match(bridge,/Uptime is temporarily unavailable; automatic retry is pending\./);
});

test('the scan screen repeats the lookup and clears the warning when a repeat succeeds',()=>{
 const screen=readFileSync(new URL('../src/bulk-card-scanning.jsx',import.meta.url),'utf8');
 assert.match(screen,/const wait=pulseHoursRetryDelayMs\(e\.message,attempt\);if\(wait!==null\)timer=setTimeout\(\(\)=>read\(attempt\+1\),wait\)/);
 assert.match(screen,/\.then\(r=>\{if\(live\)\{setPulseHoursError\(''\);setPulseHours\(r\)/);
 assert.match(screen,/return\(\)=>\{live=false;clearTimeout\(timer\)\}/);
});

test('the yellow review line names why Uptime gave no BD hours',async()=>{
 const {pulseHoursReviewMessage,pulseHoursSiteMismatch}=await import('../src/pulse-hours-retry.mjs');
 const site=pulseHoursReviewMessage('Vehicle and shift must belong to this location.');
 assert.match(site,/does not show this machine at this site on this date/);assert.match(site,/Equipment review/);assert.equal(pulseHoursSiteMismatch('Vehicle and shift must belong to this location.'),true);
 assert.match(pulseHoursReviewMessage('Uptime request failed (504).',{retrying:true}),/did not answer in time \(Uptime request failed \(504\)\)\. Trying again automatically/);
 assert.match(pulseHoursReviewMessage('Uptime request failed (504).'),/Press Retry Uptime lookup/);
 assert.match(pulseHoursReviewMessage('Connect Uptime to fetch breakdown hours.'),/not connected/);
 assert.match(pulseHoursReviewMessage('Uptime request failed (500).'),/could not provide them \(Uptime request failed \(500\)\)/);
 assert.equal(pulseHoursSiteMismatch('Uptime request failed (504).'),false);
 const screen=readFileSync(new URL('../src/bulk-card-scanning.jsx',import.meta.url),'utf8');
 assert.doesNotMatch(screen,/because Uptime could not provide them/);
 assert.match(screen,/pulseHoursReviewMessage\(pulseHoursError,\{retrying:pulseHoursRetrying\}\)/);
});

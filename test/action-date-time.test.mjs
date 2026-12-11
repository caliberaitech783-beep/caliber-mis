import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {AUTOMATIONS} from '../server/rules/automation-catalogue.mjs';
import {fixesSheet,fixKey} from '../shared/site-sheet-fix.mjs';

// Owner, 8 Dec 2026: "there is no time written in it". Wherever Pulse-II says when something was done,
// it shows the time with the date, in India time.
const read=file=>readFile(new URL('../'+file,import.meta.url),'utf8');

test('the nightly HR trip card check is named with its date and time in India',()=>{
 const rule=AUTOMATIONS.find(item=>item.key==='hr-trip-card-days');
 const words=rule.trigger({hrDayWatch:{lastNight:{at:'2026-12-07T21:05:09Z',day:'2026-12-08',same:true}}});
 assert.match(words,/last check 08-12-26 02:35:09 AM: all the same$/);
 assert.match(rule.trigger({hrDayWatch:{lastNight:{day:'2026-12-08',same:true}}}),/last check 2026-12-08: all the same$/,'an old record with no time keeps its day');
});

test('Sheet corrections Excel: When is India time, also just after midnight',()=>{
 const key=fixKey('name',4);
 const sheet=fixesSheet({site:'Sasti OC'},{[key]:{by:'Site HR',at:'2026-12-07T19:10:00.000Z',name:'A'}});
 assert.equal(sheet.rows[0].at(-1),'08-12-26 12:40:00 AM');
});

test('the screens and messages format these moments with the time',async()=>{
 const telegram=await read('server/routes/mis-telegram.mjs');
 assert.match(telegram,/const shownDate=value=>\{[^\n]*formatDisplayDateTime\(date,''\)/,'/status: connected since date and time');
 assert.match(await read('server.mjs'),/generated:`\$\{formatDisplayDateTime\(new Date\(\)\)\} \(live from Masters\)`/);
 assert.match(await read('src/scan-card-backup.jsx'),/'Verified · '\+stamp\(job\.completed_at\)/);
 assert.match(await read('src/scan-batch-reports.jsx'),/new Date\(b\.created_at\)\.toLocaleString\('en-IN',\{timeZone:'Asia\/Kolkata'[^}]*hour:'2-digit',minute:'2-digit'/);
 assert.match(await read('src/automation-centre.jsx'),/<td>\{stamp\(row\.countedFrom\)\}<\/td>/);
});

test('today is the India day where a default date or a days-left count is made',async()=>{
 assert.match(await read('shared/iboss-report-merge.mjs'),/const today=\(\)=>indiaCalendarDateKey\(new Date\(\)\);/);
 assert.match(await read('server/routes/vehicle-transfer-express.mjs'),/transferDate:batch\?\.report_date\|\|indiaCalendarDateKey\(new Date\(\)\)/);
});

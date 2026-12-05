// Site Sheet vs Trip Card asks the register for one site and the sheet's people (owner, 6 Dec 2026: "taking lot of time
// to open"). The cut answer must give the same comparison, line for line, as the register of every site gave.
// Every ID and name is made up.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {parseAttendanceSheet} from '../shared/attendance-sheet-check.mjs';
import {SHEET_BOOKS} from '../shared/site-sheet-days.mjs';
import {cutAnswerToSheet,sheetCut} from '../shared/site-sheet-cut.mjs';
import {readSiteSheetData,siteSheetView} from '../src/site-sheet-run.mjs';

const day=n=>new Date(Date.UTC(2026,10,n));
const iso=n=>'2026-11-'+String(n).padStart(2,'0');
const SITE='Sasti OC',KEY='sasti ob',AWAY='Majri OC',AWAY_KEY='majri oc';
const SHEET=[
 ['SR NO','EMP. ID','NAME','DESIGNATION',day(1),day(2),day(3)],
 [1,'CMPL908001','RAM DRIVER','TIPPER DRIVER','P','P','P'],    // 2 Nov: his card is at the other site
 [2,'CMPL908002','SHYAM DRIVER','TIPPER DRIVER','P','A','P'],  // 2 Nov: a duty here, sheet A; 3 Nov: a card not counted
 [3,'CMPL908003','GOPAL OPERATOR','DOZER OPERATOR','P','P','P'],// ELB cards
];
const master=(number,name)=>({number:String(number),found:true,name,designation:'',siteLabel:SITE,atSite:true,working:true,left:false});
const PEOPLE=[master(908001,'RAM DRIVER'),master(908002,'SHYAM DRIVER'),master(908003,'GOPAL OPERATOR')];
const duty=(number,n,shift,o={})=>({date:iso(n),shift,site:SITE,siteKey:KEY,caliberCode:'CMLL'+number,employeeId:'CMLL'+number,employeeName:'N'+number,books:'TC'+number+'-'+n,doors:'V'+number%10,
 logBooks:['VLB'],source:'scanned',batches:'B'+n,...o});
const away={site:AWAY,siteKey:AWAY_KEY};
const DUTIES=[
 duty(908001,1,'S1'),duty(908001,2,'S1',away),duty(908001,3,'S1'),
 duty(908002,1,'S2'),duty(908002,2,'S2'),
 duty(908003,1,'S1',{logBooks:['ELB']}),duty(908003,2,'S1',{logBooks:['ELB']}),duty(908003,3,'S1',{logBooks:['ELB']}),
 duty(908009,2,'S3'),                                   // here, not in the sheet: "In Pulse-II, not in the sheet"
 ...[1,2,3].flatMap(n=>[908101,908102,908103,908104].map(number=>duty(number,n,'S1',away))),   // the other site's own people
];
const ZERO=[{date:iso(3),shift:'S1',site:AWAY,siteKey:AWAY_KEY,caliberCode:'CMLL908105',employeeId:'CMLL908105',employeeName:'N',equipment:'',doors:'',logBooks:[],source:'zero-trip',batches:'',machineBook:''}];
const EXCEPTIONS=[
 {date:iso(3),site:SITE,siteKey:KEY,shift:'S1',employeeId:'CMLL908002',employeeName:'SHYAM',book:'TC-X',door:'V2',logBook:'VLB',batches:'B3',reason:'Driver cannot be resolved to an employee master record'},
 {date:iso(1),site:AWAY,siteKey:AWAY_KEY,shift:'S1',employeeId:'CMLL908104',employeeName:'OTHER',book:'TC-Y',door:'V9',logBook:'VLB',batches:'B1',reason:'Driver cannot be resolved to an employee master record'},
];
const LOCKED=[...[1,2,3].map(n=>KEY+'|'+iso(n)),...[1,2,3].map(n=>AWAY_KEY+'|'+iso(n))];
const FULL={filters:{from:iso(1),to:iso(3)},lockedDays:LOCKED,otDuties:DUTIES,attendanceEquipment:ZERO,exceptions:EXCEPTIONS,attendanceShifts:[{siteKey:KEY}],otSites:[],attendanceSites:[],hrChanges:[],notes:[],generatedAt:'now'};

test('the cut keeps the site, the sheet people elsewhere, the site locked days, and nothing of the other sites',()=>{
 const sheet=parseAttendanceSheet(SHEET),cut=sheetCut(SITE,sheet.people.map(p=>p.id));
 assert.deepEqual(cut,{site:KEY,numbers:['908001','908002','908003']});
 assert.deepEqual(sheetCut(SITE,['CMPL908003','CMLL908001','908003','']).numbers,['908001','908003'],'one number once, in a fixed order');
 const small=cutAnswerToSheet(FULL,cut);
 assert.deepEqual(Object.keys(small).sort(),['attendanceEquipment','exceptions','filters','generatedAt','lockedDays','otDuties','sheetCut']);
 assert.equal(small.otDuties.length,9,'8 lines here and the one line of a sheet person at the other site');
 assert.ok(small.otDuties.some(l=>l.siteKey===AWAY_KEY&&l.caliberCode==='CMLL908001'));
 assert.ok(!small.otDuties.some(l=>/90810/.test(l.caliberCode)),'the other site\'s own people are not sent');
 assert.deepEqual(small.attendanceEquipment,[]);
 assert.deepEqual(small.lockedDays,[1,2,3].map(n=>KEY+'|'+iso(n)));
 assert.deepEqual(small.exceptions.map(e=>e.book),['TC-X']);
});

test('the comparison of the cut answer is the comparison of the whole register, for every log book tab',async()=>{
 const sheet=parseAttendanceSheet(SHEET),asked=[];
 const read=answer=>async(url,session,options)=>{asked.push([url,options?.method,options?.body]);return url.includes('/people')?{site:SITE,people:PEOPLE,sitePeople:[]}:answer;};
 const whole=await readSiteSheetData({sheet,site:SITE,session:{token:'T'},today:iso(23),read:read(FULL)});
 const small=await readSiteSheetData({sheet,site:SITE,session:{token:'T'},today:iso(23),read:read(cutAnswerToSheet(FULL,sheetCut(SITE,sheet.people.map(p=>p.id))))});
 assert.deepEqual(asked[0].slice(0,2),['/api/reports/manpower/attendance-sheet/duties','POST']);
 assert.deepEqual(JSON.parse(asked[0][2]),{site:SITE,from:iso(1),to:iso(3),ids:['CMPL908001','CMPL908002','CMPL908003']});
 for(const sheetBook of ['',...SHEET_BOOKS.map(b=>b.key)]){
  const a=siteSheetView({sheet,data:whole,site:SITE,sheetBook,today:iso(23)}),b=siteSheetView({sheet,data:small,site:SITE,sheetBook,today:iso(23)});
  assert.deepEqual(JSON.parse(JSON.stringify(b)),JSON.parse(JSON.stringify(a)),'tab '+(sheetBook||'all'));
 }
 const all=siteSheetView({sheet,data:small,site:SITE,today:iso(23)});
 assert.ok(all.result.corrections.some(c=>c.kind==='other-site'&&c.id==='CMPL908001'),'the card at another site is still found');
 assert.ok(all.result.corrections.some(c=>c.kind==='card-not-counted'&&c.id==='CMPL908002'));
 assert.ok(all.result.corrections.some(c=>c.kind==='not-in-sheet'));
});

test('the register answer is cut on the worker, under its own key, and the route checks the site',()=>{
 const api=fs.readFileSync(new URL('../server/routes/manpower-report-api.mjs',import.meta.url),'utf8'),rule=fs.readFileSync(new URL('../server/rules/attendance-read.mjs',import.meta.url),'utf8');
 assert.match(rule,/return sheet\?cutAnswerToSheet\(answer,sheet\):answer;/);
 const routes=fs.readFileSync(new URL('../server/routes/log-book.mjs',import.meta.url),'utf8');
 assert.match(routes,/app\.post\('\/api\/reports\/manpower\/attendance-sheet\/duties',\.\.\.protect,manpowerReports\.sheetDuties\);/);
 assert.match(api,/if\(!siteAllowed\(req\.logBookScope,site\)\)return res\.status\(403\)/);
 assert.match(api,/reportKey\('manpower-attendance',req,\{sheet\}\)/,'a cut read never shares the answer of a whole read');
 assert.match(api,/hrTimes,\.\.\.\(sheet\?\[sheet\]:\[\]\)\);/,'nor its kept answer');
 assert.match(api,/site:cutSite,hrTimes,sheet\}\)/);
});

// Site Sheet vs Trip Card for a login of some sites (owner, 17 Dec 2026, on a Dudhichua OC sheet: the P days of people who
// worked at another site were orange, "no trip card", for a login of that site, purple for a login of every site; "Yes,
// show them"). The check is read as for every site and cut to the login: a sheet person's duty at a site the login does
// not have keeps only its date, site, shift and kind of log book. Every ID and name is made up.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {parseAttendanceSheet} from '../shared/attendance-sheet-check.mjs';
import {cutAnswerToSheet,limitSheetAnswerToLogin,outsideLoginLine,sheetCut} from '../shared/site-sheet-cut.mjs';
import {siteAllowed} from '../shared/log-book-access.mjs';
import {siteSheetView} from '../src/site-sheet-run.mjs';
import {sheetLoginCut} from '../server/rules/site-sheet-login.mjs';

const day=n=>new Date(Date.UTC(2026,11,n));
const iso=n=>'2026-12-'+String(n).padStart(2,'0');
const SITE='Dudhichua OC',KEY='dudhichua ob',AWAY='Dudhichua OB East',AWAY_KEY='dudhichua east ob';
const SHEET=[
 ['SR NO','EMP. ID','NAME','DESIGNATION',day(1),day(2),day(3)],
 [1,'CMLL914094','NAND DRIVER','DIESEL BOWSER DRIVER','A','P','P'],   // 2 and 3 Dec: his cards are at the other site
 [2,'CMLL912752','MANU DRIVER','DIESEL BOWSER DRIVER','P','P','P'],   // 2 Dec: no card anywhere
];
const master=(number,name)=>({number:String(number),found:true,name,designation:'DIESEL BOWSER DRIVER',siteLabel:SITE,atSite:true,working:true,left:false});
const PEOPLE=[master(914094,'NAND DRIVER'),master(912752,'MANU DRIVER')];
const duty=(number,n,shift,o={})=>({id:'D'+number+n,date:iso(n),shift,site:SITE,siteKey:KEY,employeeKey:'k'+number,caliberCode:'CMLL'+number,employeeId:'CMLL'+number,employeeName:'N'+number,
 category:'Driver',equipment:'TANKER',doors:'DB-'+number%100,makeModel:'TATA',logBook:'VLB',flag:'',flagLabel:'',hours:8,trips:4,km:40,books:'TC'+number+'-'+n,
 logBooks:['VLB'],source:'scanned',batches:'B'+n,machineBook:'VLB',twelve:false,sched:{start:'06:00',end:'14:00'},...o});
const away={site:AWAY,siteKey:AWAY_KEY};
const WHOLE={filters:{from:iso(1),to:iso(3)},lockedDays:[1,2,3].flatMap(n=>[KEY+'|'+iso(n),AWAY_KEY+'|'+iso(n)]),
 otDuties:[duty(914094,2,'S1',away),duty(914094,3,'S2',away),duty(912752,1,'S1'),duty(912752,3,'S1'),duty(918888,2,'S1',away)],
 attendanceEquipment:[],
 exceptions:[{date:iso(2),site:AWAY,siteKey:AWAY_KEY,shift:'S1',employeeId:'CMLL914094',employeeName:'NAND',book:'TC-X',door:'V2',logBook:'VLB',batches:'B2',reason:'Driver cannot be resolved to an employee master record'}],
 generatedAt:'now'};
const sheet=parseAttendanceSheet(SHEET),cut=sheetCut(SITE,sheet.people.map(p=>p.id));
const login={sites:[KEY]},allowed=name=>siteAllowed(login,name);
const viewOf=answer=>siteSheetView({sheet,data:{range:{from:iso(1),to:iso(3)},attendance:answer,master:{site:SITE,people:PEOPLE,sitePeople:[]}},site:SITE,today:iso(17)});
const cellOf=(view,id,n)=>view.result.rows.find(r=>r.id===id).cells.find(c=>c.date===iso(n));

test('a sheet person\'s duty at a site the login does not have is kept with its date, site, shift and log book kind only',()=>{
 const answer=limitSheetAnswerToLogin(cutAnswerToSheet(WHOLE,cut),cut,allowed);
 const outside=answer.otDuties.filter(l=>l.outsideLogin);
 assert.equal(outside.length,2,'the two duties of the sheet person at the other site');
 assert.deepEqual(outside[0],{date:iso(2),shift:'S1',site:AWAY,siteKey:AWAY_KEY,employeeKey:'k914094',employeeId:'CMLL914094',caliberCode:'CMLL914094',employeeName:'N914094',source:'scanned',logBooks:['VLB'],outsideLogin:true});
 for(const line of outside)for(const field of ['books','doors','equipment','makeModel','batches','hours','trips','km','id','sched','logBook','machineBook'])assert.equal(line[field],undefined,field+' is not sent');
 assert.ok(!answer.otDuties.some(l=>l.employeeId==='CMLL918888'),'the other site\'s own people are not sent');
 assert.deepEqual(answer.exceptions,[],'the other site\'s review items are not sent');
 assert.deepEqual(answer.lockedDays,[1,2,3].map(n=>KEY+'|'+iso(n)));
 assert.equal(answer.sheetCut.outsideLogin,2);
 assert.deepEqual(answer.otDuties.filter(l=>!l.outsideLogin).map(l=>l.id),['D9127521','D9127523'],'lines at the login\'s site are sent as they are');
});

test('the duty at the other site is purple (another site), as for a login of every site, not orange (no trip card)',()=>{
 const before=viewOf(cutAnswerToSheet({...WHOLE,otDuties:WHOLE.otDuties.filter(l=>l.siteKey===KEY),exceptions:[]},cut));
 assert.equal(cellOf(before,'CMLL914094',2).state,'noDuty','what a login of one site got before: orange');
 const everySite=viewOf(cutAnswerToSheet(WHOLE,cut)),cutToLogin=viewOf(limitSheetAnswerToLogin(cutAnswerToSheet(WHOLE,cut),cut,allowed));
 for(const n of [2,3]){
  assert.equal(cellOf(cutToLogin,'CMLL914094',n).state,'site');
  assert.equal(cellOf(everySite,'CMLL914094',n).state,'site');
 }
 const line=cutToLogin.result.corrections.find(c=>c.kind==='other-site'&&c.date===iso(2));
 assert.equal(line.pulseSays,'Duty at '+AWAY+' (Shift A)');
 assert.equal(line.books,'','no trip card number of the other site');
 assert.equal(cellOf(cutToLogin,'CMLL912752',2).state,'noDuty','a P with no card anywhere stays orange');
 assert.deepEqual(cutToLogin.result.rows.map(r=>[r.sheetP,r.pulseP]),everySite.result.rows.map(r=>[r.sheetP,r.pulseP]));
});

test('the log book kind is read from logBooks, logBook or machineBook, and nothing else is kept',()=>{
 assert.deepEqual(outsideLoginLine({logBooks:[],logBook:'VLB + ELB'}).logBooks,['VLB','ELB']);
 assert.deepEqual(outsideLoginLine({logBooks:[],machineBook:'LMV'}).logBooks,['LMV']);
 assert.deepEqual(outsideLoginLine({logBook:'TC-1234'}).logBooks,[],'a card number is not a log book kind');
});

test('the route reads every site for a login of some sites and cuts the answer before it is sent',()=>{
 const sent={};
 const res={set(name,value){sent[name]=value;return res;},status(code){sent.status=code;return res;},json(body){sent.body=body;return res;}};
 const capture=sheetLoginCut(res,error=>{throw error;},cut,allowed);
 capture.set('Server-Timing','build;dur=5').set('Cache-Control','private, no-store').type('application/json').send(JSON.stringify(cutAnswerToSheet(WHOLE,cut)));
 assert.equal(sent['Server-Timing'],'build;dur=5');
 assert.equal(sent.body.otDuties.filter(l=>l.outsideLogin).length,2);
 assert.ok(!JSON.stringify(sent.body).includes('TC914094'),'no trip card number of the other site leaves the server');
 const refused={};
 const res2={status(code){refused.status=code;return {json(body){refused.body=body;}};}};
 sheetLoginCut(res2,()=>{},cut,allowed).status(400).json({error:'Select a shorter date range.'});
 assert.deepEqual(refused,{status:400,body:{error:'Select a shorter date range.'}});
 const api=fs.readFileSync(new URL('../server/routes/manpower-report-api.mjs',import.meta.url),'utf8');
 assert.match(api,/if\(req\.logBookScope\?\.sites===null\)return readAttendance\(false\)\(\{\.\.\.ask,logBookScope:req\.logBookScope\},res,next\);/,'a login of every site reads as before');
 assert.match(api,/readAttendance\(false\)\(\{\.\.\.ask,logBookScope:\{sites:null\},quiet:true\},sheetLoginCut\(res,next,cut,name=>siteAllowed\(req\.logBookScope,name\)\),next\)/);
 assert.match(api,/if\(!hr&&!req\.warm&&!req\.quiet\)scopes\?\.note/,'the wider read is not noted for the 4 a.m. warm');
});

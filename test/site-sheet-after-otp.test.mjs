// Owner, 6 Dec 2026, on Site Sheet vs Trip Card, with a photo of Step 3 still showing CMPL1695 on 01-11-2026 (Majri OC):
//   "I have done this. I have given OTP also, but still it is not getting removed."
// Looked up on live (read only): the OTP had made the Present entry and the register counted it. The screen had said
// "Compared with Pulse-II again" at once, while that read of the month was still running (about 90 seconds), so the
// line stayed on screen for that time under a note that said it was compared.
//   - the lines sent with the OTP leave the steps at once, as the register will give them (sheetAnswerAfterChange);
//   - the note says Pulse-II is being read again, and "Compared with Pulse-II again" only once that read has ended;
//   - that read is fresh: it never takes the answer the lane finished seconds before, nor joins a read already running.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildAttendanceWeek,attendanceAnswer} from '../server/rules/attendance-read.mjs';
import {manpowerFilters,lockedSiteDays} from '../server/rules/manpower-report.mjs';
import {registerManpowerReports} from '../server/routes/manpower-report-api.mjs';
import {createReportLane} from '../server/services/report-lane.mjs';
import {parseAttendanceSheet} from '../shared/attendance-sheet-check.mjs';
import {sheetCut} from '../shared/site-sheet-cut.mjs';
import {HR_PRESENT_REASON} from '../shared/hr-attendance-change.mjs';
import {sheetAnswerAfterChange} from '../shared/site-sheet-otp-change.mjs';
import {readSiteSheetData,siteSheetView} from '../src/site-sheet-run.mjs';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const SITE='Sasti OC',OTHER='Majri OC',date='2026-11-10',today='2026-12-06';
const shiftsOf=(site,first)=>[['A','05:00','13:00'],['B','13:00','21:00'],['C','21:00','05:00']].map(([shiftCode,startTime,endTime],i)=>({id:String(first+i),site,shiftCode,shiftName:'Shift '+shiftCode,startTime,endTime,status:'Active'}));
const shifts=[...shiftsOf(SITE,31),...shiftsOf(OTHER,41)];
const employees=[[21,101,'Driver One'],[22,102,'Driver Two'],[23,103,'Driver Three']].map(([id,n,name])=>({id:String(id),caliberId:'CMPL'+n,caliberCode:'CMLL'+n,name,designation:'TIPPER DRIVER',sourceMaster:'Employee master'}));
const assets=[{id:'1',door:'V1',site:SITE,category:'Vehicle',group:'Tipper',make:'Volvo',model:'FMX'},{id:'2',door:'V2',site:OTHER,category:'Vehicle',group:'Tipper',make:'Volvo',model:'FMX'}];
const batches=[SITE,OTHER].flatMap(site=>['S1','S2','S3'].map(code=>({id:site+code,name:site+' '+code,site,report_date:date,shift:code,closed_at:'2026-11-11T00:00:00Z',stage:'closed'})));
const card=(id,site,assetId,employeeId,n,shift,first)=>({id,book_no:'CARD-'+id,book_type:'vehicle',book_date:date,site,asset_id:assetId,batches:[{id:site+'S'+shift,name:site+' S'+shift,closed_at:'2026-11-11'}],
 data:{bookDate:date,location:site,assetId,employeeId,caliberId:'CMPL'+n,employeeName:'Driver',shiftId:first+shift-1,shiftName:'Shift '+'ABC'[shift-1],bookShiftCode:'S'+shift,masterShiftStart:['05:00','13:00','21:00'][shift-1],door:'V'+assetId,openingHmr:100,closingHmr:108,openingKmr:1000,closingKmr:1100,totalTrips:5,trips:[]}});
// Driver Two has a trip card here in Shift A; Driver Three has one at Majri OC in Shift B; Driver One has none.
const cards=[card(1,SITE,1,22,102,1,31),card(2,OTHER,2,23,103,2,41)];
// The sheet: Driver One P (orange: no trip card), Driver Two A (blue: trip card here), Driver Three P (purple: card at Majri OC).
const sheet=parseAttendanceSheet([['SITE ATTENDANCE NOV 2026'],['SR NO','EMP. ID','NAME','DESIGNATION',new Date(Date.UTC(2026,10,10)),'Present Total'],
 [1,'CMPL101','Driver One','TIPPER DRIVER','P',1],[2,'CMPL102','Driver Two','TIPPER DRIVER','A',0],[3,'CMPL103','Driver Three','TIPPER DRIVER','P',1]]);
const master={site:SITE,people:[[101,'Driver One'],[102,'Driver Two'],[103,'Driver Three']].map(([number,name])=>({number:String(number),found:true,name,designation:'TIPPER DRIVER',siteLabel:SITE,atSite:true,working:true,left:false})),sitePeople:[]};
const filters=manpowerFilters({from:date,to:date});
// The register's own answer for the sheet, as /attendance-sheet/duties sends it.
function registerAnswer({attendance=[],hrChanges=[]}={}){
 const report=buildAttendanceWeek({cards,links:null,masters:{assets,employees,shifts},attendance,batches,filters,scope:{sites:null},hrChanges,now:Date.parse('2026-12-06T06:00:00Z')});
 const answer=attendanceAnswer({parts:[{window:{from:date,to:date},report}],filters,scope:{sites:null},locked:lockedSiteDays(shifts,batches),sheet:sheetCut(SITE,sheet.people.map(p=>p.id)),generatedAt:'x'});
 return JSON.parse(JSON.stringify(answer));
}
const viewOf=attendance=>siteSheetView({sheet,data:{range:{from:date,to:date},attendance,master},site:SITE,today});
const linesOf=attendance=>viewOf(attendance).lines.map(l=>[l.kind,l.id,l.date,l.shift]).sort();
const entry=(employee,shift)=>({date,site:'sasti ob',shift,employee_id:String(employee),asset_id:null,reason:HR_PRESENT_REASON,remarks:'Site Sheet vs Trip Card · Asha · reason',recorded_by:'site-sheet:asha'});
const absent=(id,siteKey,shift,person)=>({id,siteKey,date,shift,person,by:'Asha',reason:'Site Sheet vs Trip Card: reason',at:'2026-12-06T06:00:00.000Z'});

test('the lines sent with the OTP leave the steps at once, exactly as the register gives them when it is read again',()=>{
 const before=registerAnswer(),view=viewOf(before);
 assert.deepEqual(linesOf(before),[['away','CMPL103',date,'B'],['card','CMPL102',date,'A'],['noCard','CMPL101',date,view.lines.find(l=>l.kind==='noCard').shift]]);
 const [orange,blue,purple]=['noCard','card','away'].map(kind=>view.lines.find(l=>l.kind===kind));

 // Orange and purple made Present: both lines are gone at once; the blue line stays.
 const atOnce=sheetAnswerAfterChange(before,{site:SITE,lines:[orange,purple,blue],to:'P'});
 const readAgain=registerAnswer({attendance:[entry(21,'S1'),entry(23,'S2')],hrChanges:[absent('c1','majri ob','S2','103')]});
 assert.deepEqual(linesOf(atOnce),[['card','CMPL102',date,'A']]);
 assert.deepEqual(linesOf(atOnce),linesOf(readAgain),'the screen at once and the register read again show the same lines');
 // The stand-in presence lines are the register's own, field for field.
 const mine=answer=>answer.attendanceEquipment.filter(l=>['CMPL101','CMPL103'].includes(l.employeeId)).map(l=>({...l,employeeName:''})).sort((a,b)=>a.employeeId.localeCompare(b.employeeId));
 assert.deepEqual(mine(atOnce),mine(readAgain));
 assert.equal(atOnce.otDuties.some(d=>d.employeeId==='CMPL103'),false,'the duty at the other site is not counted any more');
 assert.equal(readAgain.otDuties.some(d=>d.employeeId==='CMPL103'),false);
 assert.equal(before.otDuties.length,2,'what was read before is not changed in place');assert.equal(before.attendanceEquipment.length,0);
 assert.equal(viewOf(atOnce).result.rows.find(r=>r.id==='CMPL101').cells[0].state,'','the orange day is no mismatch any more');

 // Blue made Absent: its line is gone at once; orange and purple stay.
 const absentNow=sheetAnswerAfterChange(before,{site:SITE,lines:[blue,orange],to:'A'});
 const absentRead=registerAnswer({hrChanges:[absent('c2','sasti ob','S1','102')]});
 assert.deepEqual(linesOf(absentNow),linesOf(absentRead));
 assert.deepEqual(linesOf(absentNow).map(l=>l[0]),['away','noCard']);

 // Nothing sent, or a change taken back: the answer is as it was read.
 assert.deepEqual(sheetAnswerAfterChange(before,{site:SITE,lines:[],to:'P'}),before);
 assert.deepEqual(sheetAnswerAfterChange(before,{site:SITE,lines:[orange],to:'back'}),before);
});

test('the read after an OTP change is fresh: no answer the lane kept, no read already running',async()=>{
 // The screen asks with fresh:true only after a change.
 const asked=[],read=async(url,session,options)=>{asked.push([url,JSON.parse(options.body)]);return url.endsWith('/duties')?registerAnswer():master;};
 await readSiteSheetData({sheet,site:SITE,session:{token:'T'},today,read});
 await readSiteSheetData({sheet,site:SITE,session:{token:'T'},today,read,fresh:true});
 assert.deepEqual(asked.map(([url,body])=>[url.split('/').at(-1),body.fresh]),[['duties',undefined],['people',undefined],['duties',true],['people',undefined]]);

 // The route hands it to the lane as a refresh.
 const lane={runs:[],run(key,compute,options){this.runs.push({key,options});return Promise.resolve('{"ok":true}');}};
 const api=registerManpowerReports({get(){},post(){}},{pool:{},protect:[],ensureBooks:async()=>{},lane,answerCache:null,readyAnswers:null,dayPieces:null,otDays:null,today:()=>today,useDayStore:false,readPunches:async()=>[]});
 const send=body=>new Promise((resolve,reject)=>{const res={set(){return res;},type(){return res;},send(text){resolve({status:200,text});},status(code){return {json:error=>resolve({status:code,error})};}};
  Promise.resolve(api.sheetDuties({body,logBookScope:{sites:null}},res,reject)).catch(reject);});
 const ask={site:SITE,from:date,to:date,ids:['CMPL101']};
 assert.equal((await send(ask)).status,200);assert.equal((await send({...ask,fresh:true})).status,200);assert.equal((await send({...ask,fresh:'yes'})).status,200);
 assert.deepEqual(lane.runs.map(run=>run.options),[undefined,{refresh:true},undefined]);
 assert.equal(new Set(lane.runs.map(run=>run.key)).size,1,'the same request, so the fresh answer takes the place of the kept one');

 // What a refresh means on the lane: a read that began before the change is not joined, a kept answer is not taken.
 const real=createReportLane({cacheMs:15000});
 let state='before the change',release;
 const slow=real.run('k',()=>new Promise(resolve=>{release=()=>resolve(state==='before the change'?'old':'never');}).then(()=>'old'));
 state='after the change';
 const fresh=real.run('k',async()=>'new: '+state,{refresh:true});
 assert.equal(await fresh,'new: after the change');
 release();assert.equal(await slow,'old');
 assert.equal(await real.run('k',async()=>'built again'),'new: after the change','the older read never puts its answer back');
});

test('the screen: changed lines leave at once, and "Compared with Pulse-II again" is said only after the read',()=>{
 const page=source('src/site-sheet-trip-card.jsx');
 const after=page.slice(page.indexOf('const afterChange=async answer=>{'),page.indexOf('// The verdict is of the whole sheet'));
 assert.ok(after.length>200&&after.length<5000,'afterChange found');
 const at=text=>{const i=after.indexOf(text);assert.ok(i>=0,text+' is in afterChange');return i;};
 // First the lines leave and the note says Pulse-II is still being read; then the fresh read; only then "Compared".
 assert.ok(at('reading:true')<at('sheetAnswerAfterChange(')&&at('sheetAnswerAfterChange(')<at('readSiteSheetData('));
 assert.match(after,/readSiteSheetData\(\{sheet:sheetOfTab\(held\),site:held\.run\.done\.site,session,fresh:true\}\)/);
 assert.ok(at('readSiteSheetData(')<at('Compared with Pulse-II again.'));
 assert.equal(after.split('Compared with Pulse-II again.').length,2,'said in one place only: after the read');
 // Only the latest read of a tab is taken, and only for the sheet it was asked for.
 assert.match(after,/if\(rereads\.current\[key\]!==turn\)return;/);
 assert.match(after,/t\.file\.sheet===held\.file\.sheet&&t\.run\.done\.site===held\.run\.done\.site/);
 // Once the read is back, the saved check is told the counts, once for each read: the saved list follows the change.
 assert.match(after,/done:\{\.\.\.t\.run\.done,data:fresh,recount:turn\}/);
 assert.match(after,/if\(!recount\|\|recounted\.current\[book\]===recount\|\|!savedNow\|\|!view\)return;/);
 assert.match(after,/savedChecksApi\.checked\(session,id,checkCounts\(view,sortedLines,decisions,sheetFixes\)\)/);
 assert.ok(at('recount:turn')<at('savedChecksApi.checked('));
 // A change taken back has nothing to work out at once: the list of changes is read again at once instead.
 assert.match(after,/else setMadeTurn\(n=>n\+1\);/);
 assert.match(page,/\},\[data,doneSite,rangeFrom,rangeTo,session\.token,madeTurn\]\);/);
 assert.match(page,/role="status" aria-busy=\{changed\.reading\}>\{changed\.text\}\{changed\.reading&&<b> Pulse-II is being read again to confirm; a month can take a minute or two\./);
});

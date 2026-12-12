// Site Sheet vs Trip Card: the summary with a Sr. No., a list behind every figure, and the corrections made from the lists
// (owner, 6 Dec 2026: "give me drill down option in this", "give the option sheet correct or pulse-2 correct and then give
// 1 select or multiple correct and like wise for each point ... also give sr no", and of No EMP. ID · Give the ID: "give
// with mohit chadda otp"). Every ID and name is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {idLabel} from '../shared/trial-id.mjs';
import {PGlite} from '@electric-sql/pglite';
import {createSiteSheetChecks,registerSiteSheetChecks,storedSheet} from '../server/routes/site-sheet-checks.mjs';
import {parseAttendanceSheet,isTotalLine,dmy} from '../shared/attendance-sheet-check.mjs';
import {personDays,shiftName} from '../shared/site-sheet-days.mjs';
import {siteSheetView,siteSheetWorkbook} from '../src/site-sheet-run.mjs';
import {checkCounts,checkVerdict,fixDecisionKey,SAVED_COUNTS} from '../shared/site-sheet-saved.mjs';
import * as fix from '../shared/site-sheet-fix.mjs';
import {formatDisplayDateTime} from '../shared/date-time-format.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

const read=name=>fs.readFileSync(new URL(name,import.meta.url),'utf8');
const day=n=>new Date(Date.UTC(2026,10,n)),iso=n=>'2026-11-'+String(n).padStart(2,'0');
const SITE='Sasti OC',KEY='sasti ob';
const ROWS=[
 ['SR NO','EMP. ID','NAME','DESIGNATION',day(1),day(2),day(3)],
 [1,'CMPL902001','RAM DRIVER','TIPPER DRIVER','P','P','P'],        // row 2: Pulse-II has the fuller name
 [2,'CMPL902002','SHYAM DRIVAR','TIPPER DRIVER','P','P','P'],      // row 3: a spelling
 [3,'','MOHAN OPERATOR','DOZER OPERATOR','P','P','A'],             // row 4: no EMP. ID (he is 902005)
 [4,'CMPL902003','HARI HELPER','TIPPER HELPER','P','P','P'],       // row 5: not a driver, no duty: not compared
];
const master=(number,name,designation='')=>({number:String(number),found:true,name,designation,siteLabel:SITE,atSite:true,working:true,left:false});
const PEOPLE=[master(902001,'RAM KUMAR DRIVER'),master(902002,'SHYAM DRIVER'),master(902003,'HARI HELPER'),master(902005,'MOHAN OPERATOR','DOZER OPERATOR'),master(902006,'SITA DRIVER','TIPPER DRIVER')];
const SITE_PEOPLE=[{number:'902005',name:'MOHAN OPERATOR',designation:'DOZER OPERATOR'},{number:'902006',name:'SITA DRIVER',designation:'TIPPER DRIVER'},{number:'902001',name:'RAM KUMAR DRIVER',designation:'TIPPER DRIVER'}];
const duty=(number,n,shift='S1')=>({date:iso(n),shift,site:SITE,siteKey:KEY,caliberCode:'CMLL'+number,employeeId:'CMPL'+number,employeeName:PEOPLE.find(p=>p.number===String(number)).name,books:'TC'+number+'-'+n,doors:'V'+number%10,logBook:'VLB'});
const LINES=[...[1,2,3].flatMap(n=>[duty(902001,n),duty(902002,n),duty(902006,n,'S2')]),duty(902005,1),duty(902005,2)];
const DATA={range:{from:iso(1),to:iso(3)},attendance:{otDuties:LINES,attendanceEquipment:[],lockedDays:[1,2,3].map(n=>KEY+'|'+iso(n)),exceptions:[]},master:{site:SITE,people:PEOPLE,sitePeople:SITE_PEOPLE}};
const SHEET=parseAttendanceSheet(ROWS);
const viewOf=(fixes={})=>siteSheetView({sheet:fix.applySheetFixes(storedSheet(SHEET),fixes),data:DATA,site:SITE,today:iso(23)});
const who={by:'Site HR',login:'site.hr',at:'2026-12-06T10:00:00.000Z'};

test('every line of the summary has a Sr. No., and its list has exactly as many lines as its figure',()=>{
 const view=viewOf(),lines=fix.summaryLines(view.result,{name:'VLB + ELB + LMV + DLB',isAll:true});
 assert.deepEqual(lines.map(line=>line.sr),lines.map((_,index)=>index+1),'Sr. No. 1, 2, 3 … over the lines shown');
 assert.deepEqual(lines.map(line=>[line.key,line.count]),[['people',3],['judged',2],['notJudged',1],['dates',3],['pending',0],['kind:no-id',1],['kind:name-fuller',1],['kind:name-spelling',1],['kind:not-in-sheet',2]]);
 assert.equal(lines[0].label,'Employees in the VLB + ELB + LMV + DLB sheet');
 for(const line of lines)assert.equal(fix.summaryList(line.key,view).rows.length,line.count,line.key+': the list is the figure');
 // A sheet of one log book has the line of the people who belong to another log book; a kind not found is no line.
 assert.equal(fix.summaryLines(view.result,{name:'VLB',isAll:false,otherBook:4}).at(-1).key,'otherBook');
 assert.ok(!lines.some(line=>line.key==='kind:id-twice'));
 // What opens from a line, and what it offers.
 assert.deepEqual(['people','dates','pending','kind:no-id','kind:name-fuller','kind:not-in-sheet'].map(key=>fix.summaryList(key,view).opens),['person','date','','','person','duties']);
 assert.deepEqual(['people','kind:no-id','kind:name-fuller','kind:name-spelling','kind:name-other','kind:not-in-sheet','kind:site'].map(fix.summaryAction),['','id','names','names','names','absent','']);
 const notCompared=fix.summaryList('notJudged',view).rows[0];
 assert.match(notCompared.remark,/not a driver or operator/,'a person not compared says why');
 const dates=fix.summaryList('dates',view).rows;
 assert.deepEqual([dates[0].dateLabel,dates[0].sheetP,dates[0].withCard,dates[0].total],[dmy(iso(1)),2,2,0],'a clean date is listed too');
 // The duties of a person who is not in the sheet, as blue lines the Director OTP change takes.
 const duties=fix.dutyLinesOf(view,'902006');
 assert.deepEqual(duties.map(line=>[line.id,line.kind,line.date,line.shift]),[1,2,3].map(n=>['CMPL902006','card',iso(n),'S2']));
});

test('Pulse-II correct reads the sheet with the Pulse-II name; Sheet correct waits for HR Pulse and is not left',()=>{
 const before=viewOf(),counts=checkCounts(before);
 // 5 other corrections, and the 5 trip cards of the two people who are not in the sheet.
 assert.deepEqual([counts.other,counts.cardsAttention,counts.left,counts.otherWaiting],[5,5,10,0]);
 // Row 2: Pulse-II correct. The stored sheet is not changed; the line leaves the list by itself.
 const stored=storedSheet(SHEET),named={'name|ROW2':{name:'RAM KUMAR DRIVER',old:'RAM DRIVER',...who}};
 const read=fix.applySheetFixes(stored,named);
 assert.equal(stored.people[0].name,'RAM DRIVER','the stored sheet keeps the site\'s name');
 assert.equal(read.people[0].name,'RAM KUMAR DRIVER');
 const afterName=viewOf(named);
 assert.equal(afterName.result.counts['name-fuller'],0);
 assert.equal(checkCounts(afterName,{},{},named).left,9);
 // Row 3: Sheet correct. The name still differs (Pulse-II is not changed from here), but it waits and is not left.
 const both={...named,'hr|ROW3':{want:'SHYAM DRIVAR',now:'SHYAM DRIVER',...who}},afterHr=viewOf(both),kept=checkCounts(afterHr,{},{},both);
 assert.equal(afterHr.result.counts['name-spelling'],1);
 assert.deepEqual([kept.other,kept.otherWaiting,kept.left],[4,1,8]);
 assert.match(checkVerdict(kept).text,/8 problems left .* 4 other corrections .*1 waiting in HR Pulse/);
 assert.equal(checkVerdict(kept).left,8);
 // Passed as well: counted once, as passed.
 const spelling=afterHr.result.corrections.find(c=>c.kind==='name-spelling'),passed=checkCounts(afterHr,{},{[fixDecisionKey(spelling)]:{decision:'pass'}},both);
 assert.deepEqual([passed.otherPassed,passed.otherWaiting,passed.left],[1,0,8]);
 // Once HR Pulse has corrected the name, the mark counts nowhere.
 assert.equal(fix.hrWaitingKeys(viewOf({'hr|ROW2':{want:'RAM DRIVER',now:'x',...who},'name|ROW2':named['name|ROW2']}).result,{'hr|ROW2':{}}).size,0);
 assert.ok(SAVED_COUNTS.includes('otherWaiting'));
 // The Excel lists the corrections, and RESULT counts the waiting names.
 const sheets=[];siteSheetWorkbook(afterHr,{resultFirst:true,fixes:both,build:(title,list)=>{sheets.push(...list);return null;}});
 const made=sheets.find(sheet=>sheet.name==='Sheet corrections');
 assert.deepEqual(made.rows.map(row=>[row[0],row[1]]),[['Row 2','Name: Pulse-II correct'],['Row 3','Name: Sheet correct (for HR Pulse)']]);
 assert.ok(sheets[0].rows.some(row=>/waiting for HR Pulse/.test(row[0])&&row[1]==='1'));
 const plain=[];siteSheetWorkbook(before,{resultFirst:true,build:(title,list)=>{plain.push(...list);return null;}});
 assert.ok(!plain.some(sheet=>sheet.name==='Sheet corrections'),'no correction, no extra sheet');
});

test('a given ID is compared day by day, and a person read into the sheet leaves "not in the sheet"',()=>{
 const stored=storedSheet(SHEET);
 assert.deepEqual(stored.noId,[{row:4,name:'MOHAN OPERATOR',designation:'DOZER OPERATOR',marks:['P','P','A']}],'a line with no EMP. ID keeps its marks');
 const given={'id|ROW4':{id:'CMPL902005',pulseName:'MOHAN OPERATOR',...who}},view=viewOf(given);
 assert.deepEqual([view.result.counts['no-id'],view.result.counts['not-in-sheet'],view.result.totals.people,view.result.totals.judged],[0,1,4,3]);
 const mohan=view.result.rows.find(row=>row.number==='902005');
 assert.deepEqual([mohan.row,mohan.sheetP,mohan.pulseP,view.allLines.filter(line=>line.row===4).length],[4,2,2,0],'P P A against duties on the 1st and 2nd: the same');
 // An ID that is already a line of the sheet, and a line saved before marks were kept, change nothing.
 assert.equal(fix.applySheetFixes(stored,{'id|ROW4':{id:'CMPL902001'}}).noId.length,1);
 assert.equal(fix.applySheetFixes({...stored,noId:[{row:4,name:'MOHAN OPERATOR'}]},given).noId.length,1);
 // 902006 worked here on the three dates and is not in the sheet: Pulse-II correct.
 const added={...given,'add|902006':{id:'CMPL902006',name:'SITA DRIVER',designation:'TIPPER DRIVER',dates:[iso(1),iso(2),iso(3)],...who}},after=viewOf(added);
 assert.equal(after.result.counts['not-in-sheet'],0);
 const sita=after.result.rows.find(row=>row.number==='902006');
 assert.deepEqual([sita.row,sita.added,sita.marks,sita.corrections],[fix.ADDED_ROW+902006,true,['P','P','P'],0]);
 assert.deepEqual(after.allLines.filter(line=>line.row===sita.row),[],'no mismatch is made by it');
 assert.equal(checkCounts(after,{},{},added).left,2,'the two names are left');
 assert.deepEqual([fix.fixNeedsRead('id|ROW4'),fix.fixNeedsRead('add|902006'),fix.fixNeedsRead('name|ROW2'),fix.fixNeedsRead('hr|ROW2')],[true,true,false,false]);
 // The people offered for a line with no EMP. ID: of the site, a name alike, not in the sheet.
 assert.deepEqual(fix.idCandidates(viewOf(),'MOHAN OPERATOR',SITE_PEOPLE).map(p=>p.number),['902005']);
 assert.deepEqual(fix.idCandidates(viewOf(),'RAM DRIVER',SITE_PEOPLE).map(p=>p.number),['902006'],'902001 is in the sheet already');
});

// ---- The server ------------------------------------------------------------------------------------------------------
const sasti={sites:['sasti ob'],label:SITE},majri={sites:['majri ob'],label:'Majri OC'};
const user=(login,name=login)=>({login,name,role:'user',permissions:{}});
const fixture=({deliver}={})=>{
 const db=new PGlite();
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const clock={now:Date.parse('2026-12-06T10:00:00Z')},sent=[];
 const deliverOtp=deliver===undefined?async request=>{sent.push(request);return {sentTo:[...request.logins],channels:['telegram'],failures:[]};}:deliver;
 return {clock,sent,query,checks:createSiteSheetChecks({pool:{query},now:()=>clock.now,deliverOtp,readIndex:async()=>INDEX})};
};
// Employee Master as the server reads it: 902005 works here, 902007 too, 902008 is held at Majri OC, 902009 has LEFT.
const held=(number,name,designation,{site=SITE,key=KEY,left=false}={})=>[String(number),[{id:'m'+number,master:'Employee master',number:String(number),name,designation,siteLabel:site,siteKeys:[key],listed:!left,left}]];
const INDEX={byNumber:new Map([held(902005,'MOHAN OPERATOR','DOZER OPERATOR'),held(902006,'SITA DRIVER','TIPPER DRIVER'),held(902007,'GOPAL OPERATOR','SHOVEL OPERATOR'),
 held(902008,'KISHAN DRIVER','TIPPER DRIVER',{site:'Majri OC',key:'majri ob'}),held(902009,'OLD DRIVER','TIPPER DRIVER',{left:true})])};
const refused=(promise,status,words)=>assert.rejects(promise,error=>error.status===status&&words.test(error.message));
const body=(sheet=SHEET)=>({site:KEY,logBook:'ALL',from:iso(1),to:iso(3),fileName:'manual SASTI.xlsx',sheet,counts:{}});
const hr=user('site.hr','Site HR'),at={scope:sasti,session:hr};

test('corrections are kept with the saved check, one or many, all or none, and are taken back',async()=>{
 const {checks}=fixture(),saved=await checks.save({...at,body:body()}),id=saved.id;
 assert.deepEqual((await checks.open({...at,id})).fixes,{});
 const made=await checks.fix({...at,id,items:[{kind:'name',row:2,name:'RAM KUMAR DRIVER'},{kind:'hr',row:3,now:'SHYAM DRIVER'},{kind:'add',employeeId:'cmpl902006',name:'SITA DRIVER',designation:'TIPPER DRIVER',dates:[iso(3),iso(1),'2026-12-01','x']}],counts:{left:2,otherWaiting:1}});
 assert.deepEqual(Object.keys(made.fixes).sort(),['add|902006','hr|ROW3','name|ROW2']);
 assert.deepEqual([made.fixes['name|ROW2'].name,made.fixes['name|ROW2'].old,made.fixes['name|ROW2'].by,made.fixes['hr|ROW3'].want,made.fixes['hr|ROW3'].now],['RAM KUMAR DRIVER','RAM DRIVER','Site HR','SHYAM DRIVAR','SHYAM DRIVER']);
 assert.deepEqual(made.fixes['add|902006'].dates,[iso(1),iso(3)],'only dates of the sheet are kept');
 const opened=await checks.open({...at,id});
 assert.equal(opened.sheet.people[0].name,'RAM DRIVER','the stored sheet is not rewritten');
 assert.deepEqual([opened.counts.left,opened.counts.otherWaiting],[2,1]);
 // The other choice for the same row takes the place of the first.
 const swapped=await checks.fix({...at,id,items:[{kind:'hr',row:2,now:'RAM KUMAR DRIVER'}]});
 assert.deepEqual(Object.keys(swapped.fixes).sort(),['add|902006','hr|ROW2','hr|ROW3']);
 // All or none.
 await refused(checks.fix({...at,id,items:[{kind:'name',row:3,name:'SHYAM DRIVER'},{kind:'name',row:99,name:'X'}]}),400,/not a line of this sheet/);
 assert.ok(!(await checks.open({...at,id})).fixes['name|ROW3']);
 await refused(checks.fix({...at,id,items:[]}),400,/Tick at least one/);
 await refused(checks.fix({...at,id,items:[{kind:'name',row:2,name:''}]}),400,/name in Pulse-II/);
 await refused(checks.fix({...at,id,items:[{kind:'add',employeeId:'CMPL902001',name:'X',dates:[iso(1)]}]}),409,/already a line/);
 await refused(checks.fix({...at,id,items:[{kind:'add',employeeId:'CMPL902009',name:'X',dates:['2026-12-01']}]}),400,/no duty date/);
 await refused(checks.fix({...at,id,items:[{kind:'id',row:4,employeeId:'CMPL902005'}]}),400,/only with the OTP of Mohit Chadda\./);
 await refused(checks.fix({...at,id,items:Array.from({length:fix.FIX_BATCH_MAX+1},()=>({kind:'name',row:2,name:'X'}))}),400,/up to 200/);
 await refused(checks.fix({scope:majri,session:hr,id,items:[{kind:'name',row:2,name:'X'}]}),404,/not found/);
 // Taken back.
 const back=await checks.fixBack({...at,id,keys:['hr|ROW2','hr|ROW3']});
 assert.deepEqual(Object.keys(back.fixes),['add|902006']);
 await refused(checks.fixBack({...at,id,keys:['hr|ROW2']}),409,/already taken back/);
 await refused(checks.fixBack({...at,id,keys:['id|ROW4']}),400,/giving the ID again/);
 await refused(checks.fixBack({...at,id,keys:['drop table']}),400,/Tick the corrections/);
});

test('an EMP. ID is given only with the OTP of Mohit Chadda, alone',async()=>{
 const {checks,sent,clock,query}=fixture(),id=(await checks.save({...at,body:body()})).id;
 const ask=(extra={})=>checks.giveIdRequest({...at,id,row:4,employeeId:'cmpl 902005',pulseName:'MOHAN OPERATOR',reason:'Same man, ID missed in the sheet',...extra});
 await refused(ask({reason:'ok'}),400,/at least 10 letters/);
 await refused(ask({employeeId:'MOHAN'}),400,/Write the EMP. ID/);
 await refused(ask({employeeId:'CMPL902001'}),409,/already on row 2/);
 await refused(ask({row:2}),400,/not found among the lines with no EMP. ID/);
 await refused(ask({employeeId:'CMPL999999'}),400,/CMPL999999 is not in Pulse-II Employee Master/);
 assert.equal(sent.length,0,'nothing is sent for a refused request');
 const asked=await ask();
 assert.equal(sent.length,1);
 assert.deepEqual(sent[0].logins,['mohitchadda'],'Mohit Chadda alone, as Undo and Delete of this screen');
 assert.deepEqual([...fix.GIVE_ID_OTP_LOGINS],['mohitchadda']);
 assert.match(sent[0].eventKey,/^site-sheet-give-id-otp:/);
 for(const words of ['Give the EMP. ID','Row 4 of the sheet: MOHAN OPERATOR','EMP. ID to give: CMPL902005 (MOHAN OPERATOR in Pulse-II)','Asked by: Site HR','Why: Same man, ID missed in the sheet','saved check no. '+id,'Valid 60 minutes'])assert.ok(sent[0].message.includes(words),words);
 assert.ok(!JSON.stringify(asked).includes(sent[0].otp),'the OTP is not in the answer');
 assert.deepEqual((await checks.open({...at,id})).fixes,{},'nothing changes before the OTP');
 await refused(ask(),429,/less than a minute ago/);
 // A wrong OTP, another login, and the Undo door do not give it.
 await refused(checks.giveIdVerify({...at,id,request:asked.id,otp:'000000'===sent[0].otp?'111111':'000000'}),400,/Wrong OTP/);
 await refused(checks.giveIdVerify({scope:sasti,session:user('other.user'),id,request:asked.id,otp:sent[0].otp}),403,/Only the person who asked/);
 await refused(checks.undoVerify({...at,id,request:asked.id,otp:sent[0].otp}),400,/asked to give an EMP. ID/);
 await refused(checks.giveIdVerify({scope:sasti,session:user('manishchadda','Manish Chadda'),id,request:asked.id,otp:sent[0].otp}),403,/Only the person who asked, or Mohit Chadda,/);
 // Mohit Chadda, whom it was sent to, may enter it himself.
 const done=await checks.giveIdVerify({scope:sasti,session:user('mohitchadda','Mohit Chadda'),id,request:asked.id,otp:sent[0].otp});
 assert.deepEqual([done.line,done.given,done.fixes['id|ROW4'].id,done.fixes['id|ROW4'].by,done.fixes['id|ROW4'].otpBy],['id|ROW4','CMPL902005','CMPL902005','Site HR','mohitchadda']);
 await refused(checks.giveIdVerify({...at,id,request:asked.id,otp:sent[0].otp}),400,/./,'single use');
 const {rows}=await query('SELECT otp_hash,status FROM mis_site_sheet_undo_otps WHERE id=$1',[asked.id]);
 assert.ok(rows[0].status==='used'&&!rows[0].otp_hash.includes(sent[0].otp),'only the hash is kept');
 // The same ID for another line, an OTP past its 60 minutes, and a check saved before the marks were kept.
 const two=parseAttendanceSheet([...ROWS,[5,'','SECOND MAN','DRIVER','P','P','P']]),other=(await checks.save({...at,body:body(two)})).id;
 clock.now+=2*60000;
 const late=await checks.giveIdRequest({...at,id:other,row:6,employeeId:'CMPL902007',pulseName:'',reason:'Second man of the sheet'});
 clock.now+=61*60000;
 await refused(checks.giveIdVerify({...at,id:other,request:late.id,otp:sent.at(-1).otp}),400,/expired/i);
 const old=(await checks.save({...at,body:body({...SHEET,noId:[{row:4,name:'MOHAN OPERATOR'}]})})).id;
 await refused(checks.giveIdRequest({...at,id:old,row:4,employeeId:'CMPL902005',reason:'Same man, ID missed in the sheet'}),409,/saved before the marks/);
 const none=fixture({deliver:null}),noneId=(await none.checks.save({...at,body:body()})).id;
 await refused(none.checks.giveIdRequest({...at,id:noneId,row:4,employeeId:'CMPL902005',reason:'Same man, ID missed in the sheet'}),503,/OTP delivery is not set up/);
});

test('the routes are registered under Reports and audited; a given ID is an approval',()=>{
 const routes=[],app={get:(path,...h)=>routes.push(['GET',path]),post:(path,...h)=>routes.push(['POST',path,h.at(-1)])};
 registerSiteSheetChecks(app,{pool:{query:async()=>({rows:[]})},protect:[]});
 const base='/api/reports/manpower/site-sheet-checks/:id';
 for(const path of ['/fixes','/fixes/back','/give-id/lookup','/give-id/request','/give-id/verify']){
  assert.ok(routes.some(([method,at])=>method==='POST'&&at===base+path),path);
  assert.ok(misRequestAllowed('POST','/api/reports/manpower/site-sheet-checks/8'+path),path+' is open to the MIS');
 }
 const source=read('../server/routes/site-sheet-checks.mjs');
 assert.match(source,/approval\(req,'Give a line of the sheet its EMP\. ID with the Director OTP'/);
 assert.match(source,/audit\(req,'Correct lines of the sheet as it is read'/);
});

// Owner, 6 Dec 2026, with a photo of "Row 749 of the sheet · TOTAL": "fetch option not given", "no detail of driver given
// from the sheet or from pulse-2".
test('a total line of the sheet is not a line with no EMP. ID, in a new check and in a saved one',()=>{
 for(const name of ['TOTAL','Total','GRAND TOTAL','Sub-Total','TOTAL PRESENT','G. TOTAL','TOTALS'])assert.ok(isTotalLine({name}),name);
 for(const name of ['TOTARAM YADAV','MOHAN OPERATOR','','SUBHASH'])assert.ok(!isTotalLine({name}),name);
 assert.ok(isTotalLine({name:'',sr:'TOTAL'}),'TOTAL written in the Sr. No. column');
 const rows=[...ROWS,[5,'','TOTAL','','P','P','P'],['TOTAL','','','','P','P','A']];
 assert.deepEqual(parseAttendanceSheet(rows).noId.map(line=>line.name),['MOHAN OPERATOR'],'the reader passes the total rows over');
 // A check saved before this rule holds the total line: it is not listed, counted or stored again.
 const old={...storedSheet(SHEET),noId:[...storedSheet(SHEET).noId,{row:749,name:'TOTAL',designation:'',marks:['P','P','P']}]};
 const view=siteSheetView({sheet:old,data:DATA,site:SITE,today:iso(23)});
 assert.deepEqual(view.result.corrections.filter(c=>c.kind==='no-id').map(c=>c.row),[4]);
 assert.equal(view.result.counts['no-id'],1);
 assert.deepEqual(storedSheet({...SHEET,noId:old.noId}).noId.map(line=>line.row),[4]);
 // The list of lines with no EMP. ID says what the sheet says of each: designation, P days, A days.
 const line=fix.summaryList('kind:no-id',view).rows[0];
 assert.deepEqual([line.name,line.designation,line.sheetP,line.sheetA],['MOHAN OPERATOR','DOZER OPERATOR',2,1]);
 assert.deepEqual(fix.summaryList('kind:no-id',view).columns.map(c=>c.label),['Row in sheet','Name in sheet','Designation in sheet','P days in sheet','A days in sheet','Correction required']);
});

test('Fetch: the ID is read in Employee Master before any OTP, and an ID that is not there is never given',async()=>{
 const {checks,sent}=fixture(),id=(await checks.save({...at,body:body()})).id;
 const look=employeeId=>checks.giveIdLookup({...at,id,row:4,employeeId});
 const here=await look('cmpl 902005');
 assert.deepEqual(here.line,{row:4,name:'MOHAN OPERATOR',designation:'DOZER OPERATOR',marks:true,dates:3,present:2,absent:1,other:0,firstP:iso(1),lastP:iso(2)});
 assert.deepEqual([here.person.id,here.person.number,here.person.found,here.person.name,here.person.designation,here.person.siteLabel,here.person.atSite,here.person.left,here.refusal],
  ['CMPL902005','902005',true,'MOHAN OPERATOR','DOZER OPERATOR',SITE,true,false,'']);
 assert.equal(fix.personStatus(here.person),'Working at this site');
 // Another site and LEFT are shown, not refused: the Director decides with the facts before him.
 const away=await look('CMPL902008'),left=await look('CMPL902009');
 assert.deepEqual([fix.personStatus(away.person),away.person.siteLabel,away.refusal],['Held at another site','Majri OC','']);
 assert.deepEqual([fix.personStatus(left.person),left.refusal],['HR marks LEFT','']);
 // Not in Employee Master, already in the sheet: said by Fetch, refused by the OTP request.
 const none=await look('CMPL999999'),twice=await look('CMPL902001');
 assert.deepEqual([none.person.found,fix.personStatus(none.person)],[false,'Not in Employee Master']);
 assert.match(none.refusal,/CMPL999999 is not in Pulse-II Employee Master/);
 assert.match(twice.refusal,/already on row 2/);
 await refused(look('MOHAN'),400,/Write the EMP. ID/);
 await refused(checks.giveIdLookup({...at,id,row:2,employeeId:'CMPL902005'}),400,/not found among the lines/);
 await refused(checks.giveIdLookup({scope:majri,session:hr,id,row:4,employeeId:'CMPL902005'}),404,/not found/);
 assert.equal(sent.length,0,'Fetch sends nothing');
 // The name in the OTP message is Employee Master's, whatever the browser sends, with the sheet and the Pulse-II facts.
 await checks.giveIdRequest({...at,id,row:4,employeeId:'CMPL902005',pulseName:'SOMEBODY ELSE',reason:'Same man, ID missed in the sheet'});
 for(const words of ['EMP. ID to give: CMPL902005 (MOHAN OPERATOR in Pulse-II)','In the sheet: MOHAN OPERATOR · DOZER OPERATOR · P 2 days, A 1 day of 3 dates','In Pulse-II: MOHAN OPERATOR · DOZER OPERATOR · '+SITE+' · Working at this site'])assert.ok(sent[0].message.includes(words),words);
 assert.ok(!sent[0].message.includes('SOMEBODY ELSE'));
});

// ---- The screen ------------------------------------------------------------------------------------------------------
async function summaryScreen(){
 const source=read('../src/site-sheet-summary.jsx').replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'');
 const {code}=await transformWithOxc(source,'site-sheet-summary.jsx',{jsx:{runtime:'classic'}});
 const env={React,idLabel,dmy,personDays,shiftName,...fix,fixDecisionKey,formatDisplayDateTime,sheetApi:async()=>({}),SAVED_API:'/api'};
 const parts=new Function(...Object.keys(env),code+'\n;return {SummaryTable,SummaryDrill,GiveIdDialog,FixesMade};')(...Object.values(env));
 const h=React.createElement;
 // The stand-in keeps the app's rule: children are drawn in place of the table.
 const ReportSection=({title,description,rows=[],columns=[],controls=null,emptyMessage,children})=>h('section',{'data-title':title},h('h2',null,title),h('p',null,description),controls,
  children||h('table',null,h('tbody',null,rows.length?rows.map((row,index)=>h('tr',{key:index},columns.map(column=>h('td',{key:column.key,'data-col':column.key},column.render?column.render(row):String(column.value(row)))))):h('tr',null,h('td',null,emptyMessage)))));
 return {h,parts,ReportSection,draw:(part,props)=>renderToStaticMarkup(h(parts[part],{ReportSection,...props}))};
}
test('the summary as drawn: Sr. No., figures that open, tick buttons, Give the ID and the corrections made',async()=>{
 const {draw}=await summaryScreen(),view=viewOf(),lines=fix.summaryLines(view.result,{name:'VLB + ELB + LMV + DLB'}),saved={id:'8'};
 const table=draw('SummaryTable',{lines,open:'kind:no-id',onOpen(){}});
 assert.match(table,/<th scope="col" class="ssc-sum-sr">Sr\. No\.<\/th>/);
 assert.deepEqual([...table.matchAll(/<td class="ssc-sum-sr">(\d+)<\/td>/g)].map(m=>m[1]),lines.map(line=>String(line.sr)));
 assert.equal((table.match(/<button type="button" class="ssc-sum-num"/g)||[]).length,lines.length,'every figure is a button');
 assert.match(table,/<button type="button" class="ssc-sum-num" disabled=""[^>]*>0<\/button>/,'a figure of 0 does not open');
 assert.match(table,/<tr class="ssc-sum-open">/);
 const of=key=>lines.find(line=>line.key===key),drill=(key,extra={})=>draw('SummaryDrill',{line:of(key),view,saved,fixes:{},decisions:{},onFix(){},onBack(){},onGiveId(){},onAbsent(){},onOpenDate(){},...extra});
 // Names: a tick on every line, the two choices, and Tick all.
 const names=drill('kind:name-fuller');
 assert.match(names,/Summary · Sr\. 7 · Name differs: fuller name on one side · 1/);
 assert.doesNotMatch(names,/data-title="Step /,'not a second Step 2 on the page');
 for(const words of ['<input type="checkbox"','Pulse-II correct','Sheet correct','Tick all shown (1)','Clear ticks','RAM KUMAR DRIVER','Employee Master is changed only in HR Pulse'])assert.ok(names.includes(words),words);
 const waiting=drill('kind:name-spelling',{fixes:{'hr|ROW3':who}});
 assert.ok(waiting.includes('Sheet correct · waiting in HR Pulse')&&waiting.includes('Take back'));
 // No EMP. ID: Give the ID, with the OTP. A person not in the sheet: both choices, Sheet correct through the OTP.
 const noId=drill('kind:no-id');
 assert.match(noId,/<button type="button" class="ssc-saved-open">Give the ID \(OTP\)<\/button>/);
 assert.ok(noId.includes('only with the OTP of Mohit Chadda,'));
 const absent=drill('kind:not-in-sheet');
 for(const words of ['Pulse-II correct: the person worked here','Sheet correct: Make Absent (OTP)','Caliber ID Re-check'])assert.ok(absent.includes(words),words);
 // A plain list offers nothing; a check that is not saved only lists.
 assert.doesNotMatch(drill('people'),/type="checkbox"|ssc-change-bar/);
 assert.doesNotMatch(drill('kind:name-fuller',{saved:null}),/type="checkbox"|ssc-change-bar/);
 // The OTP window and the corrections made.
 const give=draw('GiveIdDialog',{session:{},checkId:'8',line:{row:4,name:'MOHAN OPERATOR'},candidates:fix.idCandidates(view,'MOHAN OPERATOR',SITE_PEOPLE),onDone(){},onCancel(){}});
 assert.match(give,/role="dialog" aria-modal="true" aria-label="Give the EMP\. ID with the OTP"/);
 assert.ok(give.includes('Row 4 of the sheet · MOHAN OPERATOR')&&give.includes('MOHAN OPERATOR · 902005')&&give.includes('Write at least 10 letters (0 so far).'));
 assert.match(give,/<button type="button" class="ssc-saved-open" disabled="" title="Fetch the ID first">Send OTP to Mohit Chadda<\/button>/,'no OTP without the ID fetched and the reason');
 assert.match(give,/<button type="button" class="ssc-saved-open" disabled="">Fetch<\/button>/,'Fetch beside the EMP. ID');
 const facts=draw('GiveIdDialog',{session:{},checkId:'8',line:fix.summaryList('kind:no-id',view).rows[0],onDone(){},onCancel(){}});
 assert.ok(facts.includes('From the sheet')&&facts.includes('Name: MOHAN OPERATOR · Designation: DOZER OPERATOR')&&facts.includes('Marks: P 2 days · A 1 day'),'the window says what the sheet says of the line');
 assert.ok(facts.includes('Write the ID and press Fetch'));
 const source=read('../src/site-sheet-summary.jsx');
 for(const words of ['From Pulse-II Employee Master','personStatus(person)','Trip cards / duties here on the compared dates','disabled={busy||short||!ready}',"giveLookup:(session,id,body)=>post(session,id,'/give-id/lookup',body)"])assert.ok(source.includes(words),words);
 assert.match(read('../src/site-sheet-trip-card.jsx'),/dutiesOf=\{number=>dutyLinesOf\(view,number\)\}/);
 const made=draw('FixesMade',{fixes:{'name|ROW2':{name:'RAM KUMAR DRIVER',old:'RAM DRIVER',...who},'id|ROW4':{id:'CMPL902005',...who}},onBack(){}});
 assert.ok(made.includes('Corrections made from the summary · 2')&&made.includes('Pulse-II correct: sheet name')&&made.includes('Give the ID again (OTP)'));
 assert.equal((made.match(/class="ssc-undo"/g)||[]).length,1,'a given ID has no plain Take back');
 assert.equal(draw('FixesMade',{fixes:{},onBack(){}}),'');
 assert.doesNotMatch(read('../src/site-sheet-summary.jsx'),/<\/ReportSection>/,'no section is given children: they would take the place of its table');
 // The page: the table and its lists, the sheet read through its corrections, and Pulse-II read again for a new person.
 const page=read('../src/site-sheet-trip-card.jsx');
 for(const pattern of [/<SummaryTable lines=\{sumLines\}/,/<SummaryDrill key=/,/<FixesMade key=/,/<GiveIdDialog key=/,/const sheetOfTab=tab=>applySheetFixes\(tab\.file\.sheet,tab\.run\.done\?\.fixes\)/,/readSiteSheetData\(\{sheet:applySheetFixes\(held\.file\.sheet,kept\)/,/onAbsent=\{picked=>setChange\(\{to:'A',lines:picked\}\)\}/])assert.match(page,pattern);
});

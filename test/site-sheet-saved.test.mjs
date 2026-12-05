// Saved checks of Site Sheet vs Trip Card (owner, 5 Dec 2026): every Check is saved with its site, log book, dates and
// time; a saved check is opened again, its mismatches ticked sorted, and deleted with a reason (kept, never erased).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {createSiteSheetChecks,registerSiteSheetChecks,storedSheet,storedCounts} from '../server/routes/site-sheet-checks.mjs';
import {SAVED_BOOKS,SAVED_COUNTS,SORTED_KEY,checkCounts,checkVerdict,lineSortKey,namesNotRead,resultSheet} from '../shared/site-sheet-saved.mjs';
import {parseAttendanceSheet} from '../shared/attendance-sheet-check.mjs';
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

const read=name=>fs.readFileSync(new URL(name,import.meta.url),'utf8');
const DATES=['2026-11-01','2026-11-02','2026-11-03'];
const SHEET={sheetName:'ALL PRESENT',headerRow:3,dates:DATES,filledDates:DATES,missingDates:[],noId:[],
 people:[{row:4,sr:'1',id:'CMPL901001',number:'x',name:'RAM KUMAR',designation:'TIPPER DRIVER',marks:['P','A','P'],salary:42270,bank:'123456'},
  {row:5,sr:'2',id:'cmll 901002',name:'SHYAM LAL',designation:'PC OPERATOR',marks:['P','P','PL']}],wageRate:[1387]};
const everySite={sites:null},sasti={sites:['sasti ob'],label:'Sasti OC'},majri={sites:['majri ob'],label:'Majri OC'};
const user=(login,name=login)=>({login,name,role:'user',permissions:{}});
const admin={login:'mis.admin',name:'MIS Admin',role:'super',permissions:{adminLevel:'admin'}};
const body=(extra={})=>({site:'sasti ob',logBook:'ALL',from:'2026-11-01',to:'2026-11-03',fileName:'manual SASTI.xlsx',sheet:SHEET,counts:{people:2,judged:2,mismatches:3,open:3,card:1,noCard:2,salary:99,datesCompared:3},...extra});

const fixture=()=>{
 const db=new PGlite();
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const clock={now:Date.parse('2026-12-05T13:30:00Z')};
 return {clock,checks:createSiteSheetChecks({pool:{query},now:()=>clock.now})};
};
const refused=(promise,status,words)=>assert.rejects(promise,error=>error.status===status&&words.test(error.message));

test('only the IDs, names, designations and marks of the sheet are stored',()=>{
 const stored=storedSheet(SHEET);
 assert.deepEqual(Object.keys(stored).sort(),['dates','filledDates','headerRow','missingDates','noId','people','sheetName']);
 assert.deepEqual(stored.people[0],{row:4,sr:'1',id:'CMPL901001',number:'901001',name:'RAM KUMAR',designation:'TIPPER DRIVER',marks:['P','A','P']},'salary and bank are dropped, the number is worked out here');
 assert.equal(stored.people[1].number,'901002');
 assert.throws(()=>storedSheet({...SHEET,people:[]}),/no employee line/);
 assert.throws(()=>storedSheet({...SHEET,people:[{...SHEET.people[0],marks:['P']}]}),/could not be read/,'a line must have one mark per date');
 assert.throws(()=>storedSheet({...SHEET,dates:['01-11-2026']}),/dates of this sheet/);
 assert.throws(()=>storedSheet({...SHEET,people:Array.from({length:5001},()=>SHEET.people[0])}),/up to 5000/);
 assert.deepEqual(Object.keys(storedCounts({people:2,salary:99,open:-1,card:'x'})),SAVED_COUNTS);
 assert.deepEqual([storedCounts({people:2}).people,storedCounts({salary:99}).salary,storedCounts({open:-1}).open,storedCounts({card:'x'}).card],[2,undefined,0,0]);
});

test('a check is saved with its site, log book, dates and time, and listed for the logins of its site',async()=>{
 const {checks,clock}=fixture();
 const saved=await checks.save({scope:sasti,session:user('site.hr','Site HR'),body:body()});
 assert.deepEqual([saved.site,saved.logBook,saved.from,saved.to,saved.fileName,saved.people,saved.by,saved.sorted,saved.deleted,saved.canDelete],
  ['Sasti OC','ALL','2026-11-01','2026-11-03','manual SASTI.xlsx',2,'Site HR',0,null,true]);
 assert.equal(new Date(saved.at).toISOString(),'2026-12-05T13:30:00.000Z');
 assert.deepEqual([saved.counts.mismatches,saved.counts.noCard,saved.counts.salary],[3,2,undefined]);
 assert.equal((await checks.list({scope:sasti,session:user('site.hr')})).length,1);
 assert.equal((await checks.list({scope:everySite,session:admin})).length,1);
 assert.equal((await checks.list({scope:majri,session:user('majri.hr')})).length,0,'another site does not see it');
 const other=(await checks.list({scope:sasti,session:user('other.hr')}))[0];
 assert.equal(other.canDelete,false,'only who ran it, or an MIS administrator');
 assert.equal((await checks.list({scope:everySite,session:admin}))[0].canDelete,true);
 clock.now+=60000;
 const second=await checks.save({scope:everySite,session:admin,body:body({logBook:'VLB'})});
 assert.deepEqual((await checks.list({scope:everySite,session:admin})).map(c=>c.id),[second.id,saved.id],'newest first');
 const opened=await checks.open({scope:sasti,session:user('other.hr'),id:saved.id});
 assert.deepEqual([opened.sheet.people.length,opened.sheet.people[0].salary,opened.sheet.wageRate,opened.sortedLines],[2,undefined,undefined,{}]);
});

test('what cannot be saved or opened is refused',async()=>{
 const {checks}=fixture(),by=user('site.hr');
 await refused(checks.save({scope:sasti,session:by,body:body({site:'Nowhere'})}),400,/Select the site/);
 await refused(checks.save({scope:majri,session:by,body:body()}),403,/not assigned to your login/);
 await refused(checks.save({scope:sasti,session:by,body:body({logBook:'XYZ'})}),400,/log book/);
 await refused(checks.save({scope:sasti,session:by,body:body({from:'2026-11-05',to:'2026-11-01'})}),400,/From and To/);
 await refused(checks.save({scope:sasti,session:by,body:body({sheet:null})}),400,/no employee line/);
 await refused(checks.save({scope:sasti,session:{},body:body()}),401,/Sign in again/);
 const saved=await checks.save({scope:sasti,session:by,body:body()});
 await refused(checks.open({scope:majri,session:user('majri.hr'),id:saved.id}),404,/not found/);
 await refused(checks.open({scope:sasti,session:by,id:'999'}),404,/not found/);
 await refused(checks.open({scope:sasti,session:by,id:'1; DROP'}),404,/not found/);
});

test('a mismatch is ticked sorted with a remark and the tick is taken off again',async()=>{
 const {checks}=fixture(),by=user('site.hr','Site HR');
 const saved=await checks.save({scope:sasti,session:by,body:body()});
 const key=lineSortKey({id:'cmpl 901001',date:'2026-11-02',shift:'A',kind:'card'});
 assert.equal(key,'CMPL901001|2026-11-02|A|card');
 const ticked=await checks.sort({scope:sasti,session:user('other.hr','Other HR'),id:saved.id,key,sorted:true,remark:'  Sheet corrected\n to P '});
 assert.deepEqual([ticked.sortedLines[key].by,ticked.sortedLines[key].remark],['Other HR','Sheet corrected to P']);
 const missing=lineSortKey({id:'CMPL901002',date:'2026-11-03',shift:'zz-not-in-sheet',kind:'noCard'});
 await checks.sort({scope:sasti,session:by,id:saved.id,key:missing,sorted:true,remark:''});
 assert.equal((await checks.list({scope:sasti,session:by}))[0].sorted,2);
 assert.deepEqual(Object.keys((await checks.open({scope:sasti,session:by,id:saved.id})).sortedLines).sort(),[key,missing].sort());
 const off=await checks.sort({scope:sasti,session:by,id:saved.id,key,sorted:false});
 assert.deepEqual(Object.keys(off.sortedLines),[missing]);
 await refused(checks.sort({scope:sasti,session:by,id:saved.id,key:'<script>',sorted:true}),400,/could not be ticked/);
 await refused(checks.sort({scope:majri,session:user('majri.hr'),id:saved.id,key,sorted:true}),404,/not found/);
});

test('comparing again keeps the new counts and the time; the ticks stay',async()=>{
 const {checks,clock}=fixture(),by=user('site.hr','Site HR');
 const saved=await checks.save({scope:sasti,session:by,body:body()});
 await checks.sort({scope:sasti,session:by,id:saved.id,key:'CMPL901001|2026-11-02|A|card',sorted:true,remark:'done'});
 clock.now+=3600000;
 const again=await checks.checked({scope:sasti,session:user('other.hr','Other HR'),id:saved.id,counts:{people:2,judged:2,mismatches:1,open:0,noCard:1,datesCompared:3}});
 assert.deepEqual([again.counts.mismatches,again.counts.open,again.checkedBy,again.by,again.sorted],[1,0,'Other HR','Site HR',1]);
 assert.equal(new Date(again.checkedAt).toISOString(),'2026-12-05T14:30:00.000Z');
 assert.equal(new Date(again.at).toISOString(),'2026-12-05T13:30:00.000Z','when it was saved does not move');
});

test('Delete keeps the check with who, when and why; only who ran it or an MIS administrator deletes',async()=>{
 const {checks}=fixture(),by=user('site.hr','Site HR');
 const saved=await checks.save({scope:sasti,session:by,body:body()});
 await refused(checks.remove({scope:sasti,session:user('other.hr'),id:saved.id,reason:'Checked and done'}),403,/Only Site HR, who ran this check, or an MIS administrator/);
 await refused(checks.remove({scope:sasti,session:by,id:saved.id,reason:'ok 12'}),400,/at least 5 letters/);
 const gone=await checks.remove({scope:sasti,session:by,id:saved.id,reason:'All corrected in Pulse-II'});
 assert.deepEqual([gone.deleted.by,gone.deleted.reason,gone.canDelete],['Site HR','All corrected in Pulse-II',false]);
 assert.equal((await checks.list({scope:sasti,session:by})).length,0,'gone from the list');
 const shown=await checks.list({scope:sasti,session:by,deleted:true});
 assert.deepEqual([shown.length,shown[0].deleted.reason],[1,'All corrected in Pulse-II'],'kept under Show deleted');
 await refused(checks.open({scope:sasti,session:by,id:saved.id}),409,/was deleted by Site HR/);
 await refused(checks.sort({scope:sasti,session:by,id:saved.id,key:'CMPL901001|2026-11-02|A|card',sorted:true}),409,/was deleted/);
 await refused(checks.checked({scope:sasti,session:by,id:saved.id,counts:{}}),409,/was deleted/);
 await refused(checks.remove({scope:sasti,session:by,id:saved.id,reason:'All corrected in Pulse-II'}),409,/was deleted/);
 const second=await checks.save({scope:sasti,session:by,body:body()});
 assert.equal((await checks.remove({scope:everySite,session:admin,id:second.id,reason:'Wrong file uploaded'})).deleted.by,'MIS Admin');
});

test('the routes sit under Reports and are registered with the log book routes',()=>{
 const routes=[];
 const app={get:(path,...h)=>routes.push('GET '+path),post:(path,...h)=>routes.push('POST '+path)};
 registerSiteSheetChecks(app,{pool:{query:async()=>({rows:[]})},protect:[]});
 const base='/api/reports/manpower/site-sheet-checks';
 assert.deepEqual(routes,['GET '+base,'POST '+base,'GET '+base+'/:id','POST '+base+'/:id/checked','POST '+base+'/:id/sorted','POST '+base+'/:id/delete']);
 const session=allowed=>({permissions:{separateMisCredentials:true,misDesktopAccess:allowed,misMobileAccess:[]}});
 for(const [path,method] of [[base,'GET'],[base,'POST'],[base+'/7/sorted','POST'],[base+'/7/delete','POST']]){
  assert.equal(misRequestAllowed(session(['Reports']),{path,method}),true,path);
  assert.equal(misRequestAllowed(session(['Dashboard']),{path,method}),false,path);
 }
 const book=read('../server/routes/log-book.mjs');
 assert.match(book,/registerSiteSheetChecks\(app,\{pool,protect\}\);/);
});

// ---- The verdict and the RESULT sheet --------------------------------------------------------------------------------
const view=(lines,{other=0,attention=0,names=true,pending=[]}={})=>({sheetBook:'',allLines:lines,summary:{ok:5,attention},
 result:{site:'Sasti OC',rows:[{name:names?'RAM KUMAR':''},{name:''}],listedOnly:[{},{}],counts:{'no-duty':lines.filter(l=>l.kind==='noCard').length,duty:lines.filter(l=>l.kind==='card').length,'name-other':other},
  totals:{people:10,judged:6,notJudged:4,corrections:lines.length+other},dates:{judged:DATES,pending,compared:DATES}}});
const LINES=[{id:'CMPL901001',date:'2026-11-02',shift:'A',kind:'card'},{id:'CMPL901002',date:'2026-11-03',shift:'zz-not-in-sheet',kind:'noCard'}];

test('the verdict is said first: no mismatch, mismatch with what is open, or all sorted',()=>{
 const clean=checkCounts(view([]));
 assert.deepEqual([clean.mismatches,clean.open,clean.other,clean.judged,clean.notJudged,clean.datesCompared,clean.cardsOk],[0,0,0,6,4,3,5]);
 assert.deepEqual(checkVerdict(clean),{tone:'ok',text:'NO MISMATCH: every compared day of the 6 drivers and operators agrees with the trip cards and log books.'});
 const open=checkCounts(view(LINES,{other:2}));
 assert.deepEqual([open.mismatches,open.sorted,open.open,open.card,open.noCard,open.other,open.corrections],[2,0,2,1,1,2,4]);
 assert.deepEqual(checkVerdict(open),{tone:'bad',text:'MISMATCH: 2 mismatches (one person on one date) · 0 sorted · 2 open · 2 other corrections (EMP. ID, name, site or mark)'});
 const ticks=Object.fromEntries(LINES.map(line=>[lineSortKey(line),{by:'Site HR'}]));
 const half=checkCounts(view(LINES),{[lineSortKey(LINES[0])]:{by:'Site HR'}});
 assert.deepEqual([half.sorted,half.open,checkVerdict(half).tone],[1,1,'bad']);
 assert.deepEqual(checkVerdict(checkCounts(view(LINES),ticks)),{tone:'done',text:'ALL SORTED: 2 mismatches (one person on one date) · 2 sorted · 0 open'});
 assert.equal(checkVerdict(checkCounts(view([],{attention:1}))).tone,'bad','a trip card that needs attention is not "no mismatch"');
 assert.equal(checkVerdict({...clean,datesCompared:0}).tone,'none','no locked date: not compared, never "no mismatch"');
 for(const line of LINES)assert.match(lineSortKey(line),SORTED_KEY);
 assert.deepEqual(SAVED_BOOKS,['VLB','ELB','LMV','DLB','ALL']);
 assert.deepEqual([namesNotRead(view([]).result),namesNotRead(view([],{names:false}).result),namesNotRead({rows:[]})],[false,true,false]);
});

test('the RESULT sheet opens the Excel with the verdict and every check with its count',()=>{
 const sheet=resultSheet(view(LINES,{names:false,pending:['2026-11-04']}),{fileName:'site.xlsx',checkedAt:'x'});
 assert.deepEqual([sheet.name,sheet.plainSerial,sheet.headerFills,sheet.columns.map(c=>c.label)],['RESULT',true,{1:'bad'},['Check','Count','Result','Open the sheet']]);
 assert.match(sheet.headerRows[0],/Sasti OC · All log books · Site sheet against trip cards · RESULT · 01-11-2026 to 03-11-2026 · file: site\.xlsx · checked x/);
 assert.match(sheet.headerRows[1],/^MISMATCH: 2 mismatches/);
 const row=label=>sheet.rows.find(r=>r[0].startsWith(label));
 assert.deepEqual(row('Trip card present, sheet not P'),['Trip card present, sheet not P','1','To correct','Trip card, sheet not P']);
 assert.deepEqual(row('Sheet P, no trip card'),['Sheet P, no trip card','1','To correct','Sheet P, no trip card']);
 assert.deepEqual(row('Sheet P, trip card at another site').slice(1,3),['0','OK · none']);
 assert.deepEqual(row('NOT compared day by day').slice(1,3),['4','Not checked: Pulse-II has no trip card attendance for them']);
 assert.deepEqual(row('Dates NOT compared').slice(1,3),['1','Not checked: lock the dates and check again']);
 assert.deepEqual(row('In Pulse-II Employee Master at this site, not in the sheet').slice(1,2),['2']);
 assert.match(row('Names')[2],/Not checked: no NAME column/);
 assert.ok(sheet.rows.every((r,i)=>sheet.highlightedRows.has(i)===(r[2]==='To correct')));
 const ok=resultSheet(view([]));
 assert.deepEqual([ok.headerFills,ok.highlightedRows.size,ok.rows.some(r=>r[0]==='Names')],[{1:'ok'},0,false]);
 assert.match(ok.headerRows[1],/^NO MISMATCH/);
});

test('EMPLOYEE\'S NAME is read as the name column (Dhoptala, 5 Dec 2026)',()=>{
 const rows=[['EMPLOYEE\'S SALARY SHEET'],['SL. No','Emp Id','EMPLOYEE\'S NAME','DESIGNATION',new Date(Date.UTC(2026,10,1)),new Date(Date.UTC(2026,10,2))],[1,'CMPL901001','RAM KUMAR','TIPPER DRIVER','P','A']];
 const sheet=parseAttendanceSheet(rows);
 assert.deepEqual([sheet.people[0].name,sheet.people[0].designation,sheet.people[0].marks],['RAM KUMAR','TIPPER DRIVER',['P','A']]);
});

test('the screen saves every Check, lists the saved checks first and says the verdict before the steps',()=>{
 const page=read('../src/site-sheet-trip-card.jsx'),list=read('../src/site-sheet-saved.jsx'),run=read('../src/site-sheet-run.mjs');
 const savedAt=page.indexOf('<SavedChecks '),tabs=page.indexOf('<div className="ssc-book-tabs" role="tablist"'),verdict=page.indexOf('<VerdictLine '),steps=page.indexOf("'Step 1 · '");
 assert.ok(savedAt>0&&savedAt<tabs,'the saved checks come before the upload');
 assert.ok(verdict>tabs&&verdict<steps,'the verdict is said before Step 1');
 assert.match(page,/savedChecksApi\.save\(session,\{site:at,logBook:key,from,to,fileName:held\.file\.name,sheet:held\.file\.sheet,counts:checkCounts\(first\)\}\)/);
 assert.match(page,/siteSheetWorkbook\(first,\{fileName:held\.file\.name,resultFirst:true\}\)/,'the downloaded Excel opens on RESULT');
 assert.match(page,/siteSheetWorkbook\(view,\{fileName:file\.name,resultFirst:true,sortedLines\}\)/);
 assert.match(page,/label:'Sorted out'/);
 assert.doesNotMatch(page,/window\.(prompt|confirm)\(/,'the reason and the remark are asked in the page\'s own window');
 assert.match(page,/<ReasonDialog key=\{'delete-'\+ask\.row\.id\} title="Delete this saved check\?"[^>]* min=\{DELETE_REASON_MIN\}[^>]* danger /);
 assert.match(page,/<ReasonDialog key=\{'sorted-'\+ask\.key\} title="Mark this mismatch sorted\?"/);
 assert.match(page,/if\(has\)return sendTick\(\{key,sorted:false,remark:'',tabKey,id\}\)/,'taking a tick off asks nothing');
 assert.match(list,/export function ReasonDialog\(/);assert.match(list,/role="dialog" aria-modal="true" aria-label=\{title\}/);
 assert.match(list,/disabled=\{busy\|\|short\}/,'Delete stays off until the reason is long enough');
 assert.match(page,/Nothing is changed in Pulse-II/);
 assert.match(list,/Show deleted/);assert.match(list,/title="Saved checks · Site Sheet vs Trip Card"/);
 assert.match(run,/const sheets=resultFirst\?\[resultSheet\(view,\{sortedLines,fileName,checkedAt\}\),\.\.\.detail\.map\(sheet=>\(\{\.\.\.sheet,backTo:'RESULT'\}\)\)\]:detail;/,'without resultFirst the workbook is as before');
});

// Owner, 5 Dec 2026: "I click on that, it should drill down". The names on RESULT open their sheets, and each sheet goes back.
const stored=async blob=>{
 const buffer=Buffer.from(await blob.arrayBuffer()),files=new Map();let offset=0;
 while(buffer.readUInt32LE(offset)===0x04034b50){
  const size=buffer.readUInt32LE(offset+18),nameLength=buffer.readUInt16LE(offset+26),extra=buffer.readUInt16LE(offset+28),start=offset+30+nameLength+extra;
  files.set(buffer.subarray(offset+30,offset+30+nameLength).toString('utf8'),buffer.subarray(start,start+size).toString('utf8'));offset=start+size;
 }
 return files;
};
test('the names on RESULT are links to their sheets and every sheet has a line back to RESULT',async()=>{
 const result=resultSheet(view(LINES),{fileName:'site.xlsx',checkedAt:'x'});
 const card=result.links.find(link=>link.sheet==='Trip card, sheet not P');
 assert.deepEqual([card.column,result.rows[card.row][0]],[3,'Trip card present, sheet not P']);
 assert.ok(result.links.every(link=>link.column===3&&result.rows[link.row][3]===link.sheet));
 assert.match(result.headerRows[2],/Click a name under "Open the sheet"/);
 const plain=name=>({name,title:name,plainSerial:true,columns:[{label:'Date'},{label:'EMP. ID'}],rows:[['01-11-2026','CMPL901001']]});
 const detail=['Attendance check','Trip card, sheet not P','Sheet P, no trip card','Date x shift','Summary'].map(plain);
 const files=await stored(buildXlsxSheetsWorkbook('Check',[result,...detail.map(sheet=>({...sheet,backTo:'RESULT'}))]));
 const first=files.get('xl/worksheets/sheet1.xml'),second=files.get('xl/worksheets/sheet3.xml');
 // RESULT has three lines above its headings, so its first check is on row 5; after the Sr. No. column "Open the sheet" is column E.
 assert.match(first,new RegExp('<hyperlinks>.*<hyperlink ref="E'+(5+card.row)+'" location="&#0?39;Trip card, sheet not P&#0?39;!A1" display="Trip card, sheet not P"/>.*</hyperlinks><printOptions','s'));
 assert.doesNotMatch(first,/location="[^"]*Corrections/,'a sheet this workbook does not hold gets no link');
 assert.doesNotMatch(first,/Back to RESULT/,'RESULT does not link to itself');
 assert.match(second,/&lt;&lt; Back to RESULT \(click here\)/);
 assert.match(second,/<mergeCell ref="A3:C3"\/><\/mergeCells><hyperlinks><hyperlink ref="A3" location="&#0?39;RESULT&#0?39;!A1" display="RESULT"\/><\/hyperlinks><printOptions/);
 assert.match(second,/<pane ySplit="4" topLeftCell="A5"/,'the back line is one more frozen line above the headings');
 // A workbook that asks for nothing is written exactly as before.
 const before=await stored(buildXlsxSheetsWorkbook('Check',[plain('Only')]));
 assert.doesNotMatch(before.get('xl/worksheets/sheet1.xml'),/hyperlink|Back to/);
 const lost=await stored(buildXlsxSheetsWorkbook('Check',[{...plain('Alone'),backTo:'RESULT',links:[{row:0,column:1,sheet:'Nowhere'},{row:9,column:0,sheet:'Alone'}]}]));
 assert.doesNotMatch(lost.get('xl/worksheets/sheet1.xml'),/hyperlink|Back to/,'links to a missing sheet, a missing row or the sheet itself are left out');
});

// V in a site sheet is VTC (owner, 6 Dec 2026: "yes v is vtc"). Gauri Pauni's November sheet had 145 V marks, all of
// them read as "mark not understood". Now:
//   V + a VTC Training (or OD) entry in Pulse-II at this site     the same in both
//   V + a trip card, log book or zero-trip entry                  blue: the sheet does not say P, Pulse-II has a duty
//   V + nothing of the kind                                       brown: sheet VTC, no VTC Training entry in Pulse-II
// A day the sheet marks P that Pulse-II holds only as VTC Training still agrees, as before. Every ID and name is made up.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {parseAttendanceSheet,attendanceSheetWorkbook,markKind,dmy,AWAY_SOURCES,CORRECTION_KINDS,SHEET_FILLS,SHEET_LEGEND,VTC_LEGEND,VTC_FILL,VTC_ADVICE} from '../shared/attendance-sheet-check.mjs';
import {UNKNOWN_SHIFT,DAY_KINDS,RARE_KINDS,DAY_SUM_KEYS,VTC_SHEET_NAME,kindLabel,selectDayLines,dayShiftRows,kindTotals,personDays,sheetDaySheets} from '../shared/site-sheet-days.mjs';
import {readSiteSheetData,siteSheetView,siteSheetWorkbook,linesOfBook} from '../src/site-sheet-run.mjs';
import {SAVED_COUNTS,SORTED_KEY,checkCounts,checkVerdict,lineSortKey,otherCorrections,resultSheet} from '../shared/site-sheet-saved.mjs';
import {summaryAction,summaryLines,summaryList} from '../shared/site-sheet-fix.mjs';
import {storedCounts} from '../server/routes/site-sheet-checks.mjs';
import {SHEET_CHANGE_KINDS,SHEET_NO_CHANGE,sheetLineOps,sheetChangePlan,sheetLineSide} from '../shared/site-sheet-otp-change.mjs';
import {cardAttendances,punchDays} from '../shared/trip-card-attendance.mjs';
import {sheetFromFile,personDays as threeWayDays,pulseSheet} from '../shared/three-way-attendance.mjs';
import {dayKind,HR_LEGEND} from '../shared/hr-sheet-biometric.mjs';
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';
import {TRAINING_SOURCE,OD_SOURCE,TRAINING_STATUS,OD_STATUS,VTC_TRAINING_REASON,OD_REASON,TRAINING_SHIFT} from '../shared/vtc-training.mjs';

const read=name=>fs.readFileSync(new URL(name,import.meta.url),'utf8');
const day=n=>new Date(Date.UTC(2026,10,n));
const iso=n=>'2026-11-'+String(n).padStart(2,'0');
const SITE='Sasti OC',KEY='sasti ob',MAJRI={site:'Majri OC',siteKey:'majri ob'};
const HEAD=['SR NO','EMP. ID','NAME','DESIGNATION',day(1),day(2),day(3)];
// Everyone is marked V on 1 Nov; what Pulse-II holds for that date differs line by line.
const SHEET=[
 ['SITE ATTENDANCE NOV 2026'],
 HEAD,
 [1,'CMPL903001','VTC ENTRY','TIPPER DRIVER','V','P','P'],        // a VTC Training entry here: the same in both
 [2,'CMPL903002','VTC CARD','TIPPER DRIVER','V','P','P'],         // a trip card here: blue
 [3,'CMPL903003','VTC NOTHING','TIPPER DRIVER','V','P','P'],      // nothing in Pulse-II: brown
 [4,'CMPL903004','VTC HELPER','TIPPER HELPER','V','V','V'],       // a helper with nothing in Pulse-II: not judged
 [5,'CMPL903005','VTC AWAY DUTY','TIPPER DRIVER','V','P','P'],    // a duty at another site: brown, the duty is named
 [6,'CMPL903006','VTC AWAY ENTRY','DOZER OPERATOR','V','P','P'],  // a VTC Training entry at another site: brown
 [7,'CMPL903007','VTC ON OD','TIPPER DRIVER','V','P','P'],        // an On Duty (OD) entry here: the same in both
 [8,'CMPL903008','VTC UNCOUNTED','TIPPER DRIVER','V','P','P'],    // a card saved here that attendance does not count: brown
 [9,'CMPL903009','P ON VTC','TIPPER DRIVER','P','P','P'],         // P in the sheet, a VTC Training entry here: agrees, as before
];
const NAMES=new Map(SHEET.slice(2).map(row=>[row[1].slice(4),row[2]]));
const master=(number,name)=>({number:String(number),found:true,name,designation:'',siteLabel:SITE,atSite:true,working:true,left:false});
const PEOPLE=[...NAMES].map(([number,name])=>master(number,name));
const duty=(number,n,shift='S1',o={})=>({date:iso(n),shift,site:SITE,siteKey:KEY,caliberCode:'CMLL'+number,employeeId:'E'+number,employeeName:NAMES.get(String(number))||'N'+number,
 books:'TC'+number+'-'+n,doors:'V'+number%10,logBooks:['VLB'],source:'scanned',batches:'',...o});
// A VTC Training entry as the attendance read sends it (server/rules/manpower-report.mjs): the day's presence in the
// first shift, with no machine, no card and so no log book of its own.
const entry=(number,n,o={})=>({date:iso(n),shift:TRAINING_SHIFT,site:SITE,siteKey:KEY,caliberCode:'CMLL'+number,employeeId:'E'+number,employeeName:NAMES.get(String(number))||'N'+number,
 equipment:VTC_TRAINING_REASON,doors:'',status:TRAINING_STATUS,flag:'training',reason:VTC_TRAINING_REASON,trips:null,logBooks:[],source:TRAINING_SOURCE,batches:'',machineBook:'',...o});
const onDuty={equipment:OD_REASON,status:OD_STATUS,flag:'od',reason:OD_REASON,source:OD_SOURCE};
const LINES=[
 entry(903001,1),duty(903001,2),duty(903001,3),
 duty(903002,1,'S1',{batches:'Batch 1'}),duty(903002,2),duty(903002,3),
 duty(903003,2,'S2'),duty(903003,3,'S2'),
 duty(903005,1,'S1',MAJRI),duty(903005,2),duty(903005,3),
 entry(903006,1,MAJRI),duty(903006,2,'S3',{logBooks:['ELB']}),duty(903006,3,'S3',{logBooks:['ELB']}),
 entry(903007,1,onDuty),duty(903007,2),duty(903007,3),
 duty(903008,2),duty(903008,3),
 entry(903009,1),duty(903009,2),duty(903009,3),
];
const AMBIGUOUS='Employee / Caliber ID mapping is ambiguous.';
const EXCEPTIONS=[{id:'c1:1',date:iso(1),site:SITE,siteKey:KEY,shift:'S2',door:'V8',employeeId:'CMPL903008',employeeName:'VTC UNCOUNTED',book:'TC903008-1',batches:'Batch 1',reason:AMBIGUOUS,logBook:'VLB'}];
const LOCKED=[1,2,3].map(n=>KEY+'|'+iso(n)).concat('majri ob|'+iso(1));
const reader=(lines,exceptions=[],people=PEOPLE)=>async url=>url.includes('/people')?{site:SITE,people,sitePeople:[]}:{otDuties:[],attendanceEquipment:lines,lockedDays:LOCKED,exceptions};
const viewOf=async({rows=SHEET,lines=LINES,exceptions=EXCEPTIONS,people=PEOPLE,...choice}={})=>{
 const sheet=parseAttendanceSheet(rows),data=await readSiteSheetData({sheet,site:SITE,session:{token:'T'},today:iso(23),read:reader(lines,exceptions,people)});
 return siteSheetView({sheet,data,site:SITE,today:iso(23),...choice});
};

test('V is its own mark: VTC, no longer "not understood"',()=>{
 for(const mark of ['V','v',' V ','VTC','vtc'])assert.equal(markKind(mark),'vtc',mark);
 for(const mark of ['VV','V1','VT','VL'])assert.equal(markKind(mark),'unknown',mark);
 assert.deepEqual(AWAY_SOURCES,[TRAINING_SOURCE,OD_SOURCE],'the entries a V day agrees with: VTC Training and On Duty');
 assert.equal(CORRECTION_KINDS['vtc-no-entry'],'VTC in the sheet, no VTC Training entry in Pulse-II');
 assert.deepEqual(Object.keys(CORRECTION_KINDS).slice(Object.keys(CORRECTION_KINDS).indexOf('other-site'),Object.keys(CORRECTION_KINDS).indexOf('other-site')+3),['other-site','vtc-no-entry','mark'],'listed with the day mismatches');
});

test('each V day is the same, a duty the sheet does not show, or a VTC day Pulse-II does not hold',async()=>{
 const {result}=await viewOf(),of=id=>result.rows.find(r=>r.id===id),first=id=>of(id).cells[0],fix=id=>result.corrections.filter(c=>c.id===id);
 // No V is "mark not understood" any more.
 assert.deepEqual([result.counts.mark,result.counts.blank],[0,0]);
 // 1. A VTC Training entry here: nothing to correct. The V day is neither a P day of the sheet nor a duty of Pulse-II.
 assert.deepEqual([first('CMPL903001').kind,first('CMPL903001').state,first('CMPL903001').pulse,fix('CMPL903001').length],['vtc','','P (A)',0]);
 assert.deepEqual([of('CMPL903001').sheetP,of('CMPL903001').pulseP,of('CMPL903001').difference],[2,2,0]);
 assert.equal(first('CMPL903001').duties[0].entry,VTC_TRAINING_REASON);
 // 2. A trip card here: the person worked. Blue, with the card.
 assert.deepEqual([first('CMPL903002').state,of('CMPL903002').sheetP,of('CMPL903002').pulseP,of('CMPL903002').difference],['duty',2,3,-1]);
 const worked=fix('CMPL903002');
 assert.deepEqual(worked.map(c=>[c.kind,c.label,c.date,c.sheetSays,c.pulseSays,c.books]),[['duty','Not P in the sheet, duty in Pulse-II',iso(1),'V','Duty in Shift A on V2','TC903002-1']]);
 assert.equal(worked[0].correction,'The sheet says VTC; Pulse-II has a duty saved for this date. Correct the sheet to P, or correct the Caliber ID on that card if another person worked.');
 // 3. Nothing in Pulse-II for a driver: brown.
 assert.deepEqual([first('CMPL903003').state,first('CMPL903003').pulse],['vtc','A']);
 assert.deepEqual(fix('CMPL903003').map(c=>[c.kind,c.label,c.date,c.sheetSays,c.pulseSays,c.books,c.pulseSite,c.correction]),
  [['vtc-no-entry','VTC in the sheet, no VTC Training entry in Pulse-II',iso(1),'V','No VTC Training entry','','',VTC_ADVICE]]);
 assert.match(VTC_ADVICE,/Save the entry on VLB Manual or ELB Manual > VTC Training, or correct the sheet\./);
 // 4. A helper has no trip card work: his V days are not judged, as his P days are not.
 assert.deepEqual([of('CMPL903004').judge,of('CMPL903004').cells.map(c=>c.state),fix('CMPL903004').length],[false,['','',''],0]);
 // 5. A duty at another site that date: he was not on VTC. Said with the duty.
 assert.deepEqual(fix('CMPL903005').map(c=>[c.kind,c.pulseSays,c.books,c.pulseSite]),[['vtc-no-entry','Duty at Majri OC (Shift A)','TC903005-1','Majri OC']]);
 // 6. The VTC Training entry is saved at another site.
 assert.deepEqual(fix('CMPL903006').map(c=>[c.kind,c.pulseSays,c.books,c.pulseSite]),[['vtc-no-entry','VTC Training entry at Majri OC','','Majri OC']]);
 // 7. On Duty (OD) is a presence away from the machine too: the same in both.
 assert.deepEqual([first('CMPL903007').state,first('CMPL903007').duties[0].entry,fix('CMPL903007').length],['',OD_REASON,0]);
 // 8. A card of the date is saved, but attendance does not count it: said with its reason, for Caliber ID Re-check.
 assert.deepEqual(fix('CMPL903008').map(c=>[c.kind,c.pulseSays,c.books,c.pulseSite]),[['vtc-no-entry','TC903008-1 (Shift B): '+AMBIGUOUS,'TC903008-1','Sasti OC']]);
 assert.deepEqual([first('CMPL903008').state,first('CMPL903008').uncounted.length],['vtc',1]);
 // 9. Left as it was: P in the sheet beside a VTC Training entry agrees.
 assert.deepEqual([first('CMPL903009').state,of('CMPL903009').sheetP,of('CMPL903009').pulseP,fix('CMPL903009').length],['',3,3,0]);
 assert.deepEqual(result.counts,{...Object.fromEntries(Object.keys(CORRECTION_KINDS).map(kind=>[kind,0])),duty:1,'vtc-no-entry':4});
 assert.deepEqual([result.totals.people,result.totals.judged,result.totals.notJudged,result.totals.corrections],[9,8,1,5]);
});

test('date by shift: a V with a trip card is a blue line on its shift, a V with no entry a brown line of its own',async()=>{
 const view=await viewOf(),lines=view.allLines;
 assert.deepEqual(lines.map(l=>[l.id,l.date,l.kind,l.shift,l.sheetSays,l.pulseSays,l.books,l.equipment,l.site,l.nearest]),[
  ['CMPL903002',iso(1),'card','A','V','Duty in Shift A on V2','TC903002-1','V2',SITE,''],
  ['CMPL903003',iso(1),'vtc',UNKNOWN_SHIFT,'V','No VTC Training entry','','','',''],
  ['CMPL903005',iso(1),'vtc',UNKNOWN_SHIFT,'V','Duty at Majri OC in Shift A','TC903005-1','V5','Majri OC',''],
  ['CMPL903006',iso(1),'vtc',UNKNOWN_SHIFT,'V','VTC Training entry at Majri OC','','','Majri OC',''],
  ['CMPL903008',iso(1),'vtc',UNKNOWN_SHIFT,'V','Card saved, not counted: '+AMBIGUOUS,'TC903008-1','V8',SITE,''],
 ],'V has no shift: one brown line for the date');
 assert.ok(lines.filter(l=>l.kind==='vtc').every(l=>l.correction===VTC_ADVICE&&!l.logBooks.length&&!l.batches.length));
 assert.deepEqual(kindTotals(lines),{card:{lines:1,people:1},noCard:{lines:0,people:0},away:{lines:0,people:0},uncounted:{lines:0,people:0},vtc:{lines:4,people:4},moreOt:{lines:0,people:0},lessOt:{lines:0,people:0}});
 assert.deepEqual(dayShiftRows(lines).map(r=>[r.date,r.shift,r.total,r.card,r.vtc]),[[iso(1),'A',1,1,0],[iso(1),UNKNOWN_SHIFT,4,0,4]]);
 assert.deepEqual(DAY_SUM_KEYS,['total','card','noCard','away','uncounted','vtc','moreOt','lessOt']);
 const brown=DAY_KINDS.find(k=>k.key==='vtc');
 // The two double duty kinds (15 Dec 2026) come after it.
 assert.deepEqual([DAY_KINDS.at(-3),kindLabel('vtc'),RARE_KINDS],[brown,'Sheet VTC, no VTC Training entry',['uncounted','vtc','moreOt','lessOt']]);
 assert.deepEqual(brown,{key:'vtc',label:'Sheet VTC, no VTC Training entry',short:'Sheet VTC, no VTC entry',tone:'brown'});
 // A brown line has no card, so no log book and no batch: it is shown when every log book and batch is, as "sheet P, no trip card" is.
 assert.deepEqual(selectDayLines(lines,{batch:'Batch 1'}).map(l=>[l.id,l.kind]),[['CMPL903002','card']]);
 assert.deepEqual(selectDayLines(lines,{logBook:'VLB'}).map(l=>l.kind),['card']);
 assert.equal(selectDayLines(lines).length,5);
 const batch=await viewOf({batch:'Batch 1'});
 assert.deepEqual([batch.lines.map(l=>l.kind),batch.allLines.length,checkCounts(batch).vtc],[['card'],5,4],'a batch chosen on screen does not change what the check counts');
});

test('one person day by day says what Pulse-II holds on a V day',async()=>{
 const {result}=await viewOf(),firstDay=id=>{const d=personDays(result.rows.find(r=>r.id===id))[0];return [d.sheetSays,d.pulseSays,d.result];};
 assert.deepEqual(firstDay('CMPL903001'),['V','VTC Training','Same in both'],'an entry is named as itself, not as a duty in Shift A');
 assert.deepEqual(firstDay('CMPL903002'),['V','Duty in Shift A','Trip card present, sheet not P']);
 assert.deepEqual(firstDay('CMPL903003'),['V','No VTC Training entry','Sheet VTC, no VTC Training entry']);
 assert.deepEqual(firstDay('CMPL903004'),['V','No duty','Not judged: not a driver or operator']);
 assert.deepEqual(firstDay('CMPL903005'),['V','Duty at Majri OC','Sheet VTC, no VTC Training entry']);
 assert.deepEqual(firstDay('CMPL903006'),['V','VTC Training entry at Majri OC','Sheet VTC, no VTC Training entry']);
 assert.deepEqual(firstDay('CMPL903007'),['V','On Duty (OD)','Same in both']);
 assert.deepEqual(firstDay('CMPL903008'),['V','Card saved, not counted: '+AMBIGUOUS,'Sheet VTC, no VTC Training entry']);
 assert.deepEqual(firstDay('CMPL903009'),['P','VTC Training','Same in both']);
 // The entry is no shift worked: it is not offered as the "nearest shift" of a missing card.
 const missing=await viewOf({rows:[HEAD,[1,'CMPL903001','VTC ENTRY','TIPPER DRIVER','V','P','P']],lines:[entry(903001,1),duty(903001,3,'S2')],exceptions:[]});
 assert.deepEqual(missing.allLines.map(l=>[l.date,l.kind,l.nearest]),[[iso(2),'noCard','Shift B on 03-11']]);
});

test('a sheet uploaded as one log book: the entry counts under every tab, a card in another log book is not a VTC mismatch',async()=>{
 const rows=[HEAD,
  [1,'CMPL904001','ELB THAT DAY','TIPPER DRIVER','V','P','P'],   // VLB cards on 2 and 3 Nov; on 1 Nov an ELB card
  [2,'CMPL904002','ALL IN ELB','DOZER OPERATOR','V','P','P'],    // every card of his is in ELB
  [3,'CMPL904003','ENTRY MAN','TIPPER DRIVER','V','P','P'],      // a VTC Training entry: it belongs to no log book
  [4,'CMPL904004','NOTHING MAN','TIPPER DRIVER','V','P','P'],    // nothing on 1 Nov
 ];
 const people=rows.slice(1).map(row=>master(row[1].slice(4),row[2]));
 const elb={logBooks:['ELB']};
 const lines=[duty(904001,1,'S1',elb),duty(904001,2),duty(904001,3),duty(904002,2,'S3',elb),duty(904002,3,'S3',elb),entry(904003,1),duty(904003,2),duty(904003,3),duty(904004,2),duty(904004,3)];
 const split=linesOfBook([entry(904003,1),duty(904003,2),duty(904001,1,'S1',elb)],'ELB');
 assert.deepEqual([split.own.map(l=>l.source+' '+l.date),split.other.length],[['training '+iso(1),'scanned '+iso(1)],1],'an entry has no log book: it is a presence under every log book tab');
 const vlb=await viewOf({rows,lines,people,exceptions:[],sheetBook:'VLB'}),of=(view,id)=>view.result.rows.find(r=>r.id===id),firstDay=(view,id)=>{const d=personDays(of(view,id))[0];return [d.pulseSays,d.result];};
 assert.deepEqual(vlb.allLines.map(l=>[l.id,l.kind,l.pulseSays]),[['CMPL904004','vtc','No VTC Training entry']],'only the V with nothing at all');
 assert.deepEqual(firstDay(vlb,'CMPL904001'),['ELB card in Shift A','Trip card in another log book: not compared here']);
 assert.deepEqual([of(vlb,'CMPL904002').elsewhere,firstDay(vlb,'CMPL904002')],[true,['No duty','Not compared here: belongs to another log book']]);
 assert.deepEqual(firstDay(vlb,'CMPL904003'),['VTC Training','Same in both']);
 assert.deepEqual(vlb.result.counts['vtc-no-entry'],1);
 // Under the ELB tab the same V of 1 Nov meets the ELB card: the person worked. The operator whose cards are all ELB
 // is compared here, and his V with nothing in Pulse-II is a brown line of this tab.
 const elbView=await viewOf({rows,lines,people,exceptions:[],sheetBook:'ELB'});
 assert.deepEqual(elbView.allLines.filter(l=>l.date===iso(1)).map(l=>[l.id,l.kind,l.sheetSays,l.pulseSays]),[['CMPL904001','card','V','Duty in Shift A on V1'],['CMPL904002','vtc','V','No VTC Training entry']]);
 assert.equal(of(elbView,'CMPL904002').elsewhere,false);
 assert.deepEqual(firstDay(elbView,'CMPL904003'),['VTC Training','Same in both']);
 assert.equal(of(elbView,'CMPL904004').elsewhere,true,'his cards are all VLB: he belongs to the VLB sheet');
});

const stored=async blob=>{
 const buffer=Buffer.from(await blob.arrayBuffer()),files=new Map();let offset=0;
 while(buffer.readUInt32LE(offset)===0x04034b50){
  const size=buffer.readUInt32LE(offset+18),nameLength=buffer.readUInt16LE(offset+26),extra=buffer.readUInt16LE(offset+28),start=offset+30+nameLength+extra;
  files.set(buffer.subarray(offset+30,offset+30+nameLength).toString('utf8'),buffer.subarray(start,start+size).toString('utf8'));offset=start+size;
 }
 return files;
};

test('the Excel: brown for a V with no entry, with its key line, day column and sheet only where the check found one',async()=>{
 const view=await viewOf(),sheets=siteSheetWorkbook(view,{fileName:'site.xlsx',checkedAt:'x',resultFirst:true,build:(title,list)=>list}).blob;
 const names=sheets.map(s=>s.name),named=name=>sheets.find(s=>s.name===name);
 assert.deepEqual(names,['RESULT','Attendance check','Needs attention','OK cards','Date x shift','Trip card, sheet not P','Sheet P, no trip card',VTC_SHEET_NAME,'Corrections','Not in sheet','Summary']);
 assert.equal(VTC_SHEET_NAME,'Sheet VTC, no VTC entry');
 // The site's own sheet again: the brown key line after the others, the V cell in brown, the V with a trip card in blue.
 const grid=named('Attendance check'),at=id=>grid.rows.findIndex(r=>r[2]===id);
 assert.deepEqual(grid.headerRows.slice(1),[...SHEET_LEGEND,VTC_LEGEND].map(([,line])=>line));
 assert.match(grid.headerRows.at(-1),/^BROWN on a date = the sheet says V \(VTC\) and Pulse-II has no VTC Training entry for that date at this site\./);
 assert.match(SHEET_LEGEND.find(([key])=>key==='duty')[1],/^BLUE on a date = the sheet says A, PL, V \(VTC\), - or blank, Pulse-II has a duty saved for that date\.$/);
 assert.deepEqual([grid.headerFills[SHEET_LEGEND.length+1],grid.fills.vtc],['vtc',VTC_FILL]);
 assert.deepEqual(['CMPL903001','CMPL903002','CMPL903003','CMPL903004','CMPL903007','CMPL903009'].map(id=>grid.cellFills[at(id)]),[{},{7:'duty'},{7:'vtc'},{},{},{}]);
 // Date by shift: the brown column of the shift and of the day, and the line that explains it.
 const days=named('Date x shift');
 assert.deepEqual(days.columns.map(c=>c.label),['Date','Shift A · Trip card, sheet not P','Shift not in sheet · Sheet VTC, no VTC entry','Day · Trip card, sheet not P','Day · Sheet P, no trip card','Day · Sheet P, card at another site','Day · Sheet VTC, no VTC entry','Day · all']);
 assert.deepEqual(days.rows.map(row=>row.join('|')),['01-11-2026|1|4|1|0|0|4|5','All dates|1|4|1|0|0|4|5']);
 assert.match(days.headerRows.at(-1),/^Sheet VTC, no VTC entry: the sheet says V \(VTC\) and Pulse-II has no VTC Training entry for that date at this site\..*A V with the entry is the same in both and is not listed\.$/);
 assert.match(days.headerRows[1],/the sheet says A, PL, V \(VTC\), - or blank/);
 // The sheet of the brown lines.
 const brown=named(VTC_SHEET_NAME);
 assert.equal(brown.title,'Sasti OC · Sheet VTC, no VTC Training entry in Pulse-II · 01-11-2026 to 03-11-2026');
 assert.deepEqual(brown.columns.map(c=>c.label),['Date','Shift','Row in sheet','EMP. ID','Name in sheet','Name in Pulse-II','Designation','Sheet says','Pulse-II says','Trip cards / log books','Equipment','Correction required']);
 assert.deepEqual(brown.rows.map(r=>[r[0],r[1],r[3],r[7],r[8]]),[['01-11-2026','Shift not in sheet','CMPL903003','V','No VTC Training entry'],['01-11-2026','Shift not in sheet','CMPL903005','V','Duty at Majri OC in Shift A'],
  ['01-11-2026','Shift not in sheet','CMPL903006','V','VTC Training entry at Majri OC'],['01-11-2026','Shift not in sheet','CMPL903008','V','Card saved, not counted: '+AMBIGUOUS]]);
 assert.ok(brown.rows.every(r=>r.at(-1)===VTC_ADVICE));
 assert.deepEqual(named('Trip card, sheet not P').rows.map(r=>[r[3],r[7],r[8]]),[['CMPL903002','V','Duty in Shift A on V2']]);
 // RESULT: the count, to correct, with a link to the sheet.
 const resultRows=named('RESULT'),vtcRow=resultRows.rows.findIndex(r=>r[0]==='Sheet VTC, no VTC Training entry');
 assert.deepEqual(resultRows.rows[vtcRow],['Sheet VTC, no VTC Training entry','4','To correct',VTC_SHEET_NAME]);
 assert.ok(resultRows.highlightedRows.has(vtcRow));assert.ok(resultRows.links.some(l=>l.row===vtcRow&&l.sheet===VTC_SHEET_NAME));
 // The workbook itself: the brown is in the styles, on its key line and on the cell.
 const book=attendanceSheetWorkbook(view.result),files=await stored(buildXlsxSheetsWorkbook(book.title,book.sheets)),styles=files.get('xl/styles.xml'),sheet1=files.get('xl/worksheets/sheet1.xml');
 const colours=[...Object.values(SHEET_FILLS),VTC_FILL],style=colour=>12+colours.indexOf(colour)*2;
 assert.match(styles,new RegExp('<fills count="'+(8+colours.length)+'">'));assert.ok(styles.includes('<fgColor rgb="'+VTC_FILL+'"/>'));
 assert.match(sheet1,new RegExp('<c r="A9" s="'+(style(VTC_FILL)+1)+'" t="inlineStr"><is><t xml:space="preserve">BROWN on a date'));
 assert.match(sheet1,new RegExp('<c r="I'+(at('CMPL903003')+11)+'" s="'+style(VTC_FILL)+'" t="inlineStr"><is><t xml:space="preserve">V<'),'9 lines above the headings, the headings, then the lines; 1 Nov is column I');
 assert.match(sheet1,new RegExp('<c r="I'+(at('CMPL903002')+11)+'" s="'+style(SHEET_FILLS.duty)+'" '));
 // A sheet where no V is left without its entry reads exactly as before: no brown key line, column or sheet.
 const clean=await viewOf({rows:SHEET.filter(row=>!['CMPL903003','CMPL903005','CMPL903006','CMPL903008'].includes(row[1]))});
 const plain=siteSheetWorkbook(clean,{fileName:'site.xlsx',checkedAt:'x',resultFirst:true,build:(title,list)=>list}).blob,plainGrid=plain.find(s=>s.name==='Attendance check');
 assert.deepEqual(plain.map(s=>s.name),names.filter(name=>name!==VTC_SHEET_NAME));
 assert.deepEqual([plainGrid.headerRows.slice(1),plainGrid.fills,Object.keys(plainGrid.headerFills).length],[SHEET_LEGEND.map(([,line])=>line),SHEET_FILLS,SHEET_LEGEND.length]);
 assert.equal(plain.find(s=>s.name==='Date x shift').columns.some(c=>/VTC/.test(c.label)),false);
 assert.equal(plain.find(s=>s.name==='Date x shift').headerRows.length,4);
 assert.deepEqual(sheetDaySheets(clean.result).map(s=>s.name),['Date x shift','Trip card, sheet not P','Sheet P, no trip card']);
});

test('a saved check counts the brown lines, they can be ticked sorted, and the verdict names them as mismatches',async()=>{
 const view=await viewOf(),counts=checkCounts(view);
 assert.deepEqual([counts.people,counts.judged,counts.notJudged,counts.mismatches,counts.open,counts.card,counts.noCard,counts.away,counts.uncounted,counts.vtc,counts.other,counts.corrections,counts.cardsAttention],[9,8,1,5,5,1,0,0,0,4,0,5,1]);
 assert.ok(SAVED_COUNTS.includes('vtc'));
 assert.equal(storedCounts(counts).vtc,4);
 assert.equal(storedCounts({people:9,mismatches:2}).vtc,0,'a check saved before 6 Dec 2026 has no such count: it reads as none');
 assert.deepEqual(checkVerdict(counts),{tone:'bad',left:6,text:'MISMATCH: 6 problems left · 5 mismatches (one person on one date) · 0 sorted · 5 open · 1 trip card needs attention'});
 const brown=view.allLines.find(l=>l.kind==='vtc');
 assert.equal(lineSortKey(brown),'CMPL903003|'+iso(1)+'|'+UNKNOWN_SHIFT+'|vtc');assert.match(lineSortKey(brown),SORTED_KEY);
 const ticked=checkCounts(view,Object.fromEntries(view.allLines.map(l=>[lineSortKey(l),{by:'Site HR'}])));
 assert.deepEqual([ticked.sorted,ticked.open],[5,0]);
 assert.deepEqual(resultSheet(view).rows.filter(r=>DAY_KINDS.some(k=>k.label===r[0])).map(r=>r[1]),['1','0','0','0','4']);
});

test('a brown line is never changed with the Director OTP: the entry is saved where VTC Training is saved',async()=>{
 const view=await viewOf(),no=SHEET_NO_CHANGE.vtc;
 assert.equal(no,'A VTC day is not changed here: save the VTC Training entry on VLB Manual or ELB Manual > VTC Training, or correct the sheet.');
 assert.equal(SHEET_CHANGE_KINDS.includes('vtc'),false);
 for(const to of ['P','A',''])for(const shift of [UNKNOWN_SHIFT,'A',''])assert.deepEqual(sheetLineOps({kind:'vtc',to,shift}),{error:no});
 const absent=sheetChangePlan(view.allLines,'A'),present=sheetChangePlan(view.allLines,'P');
 assert.deepEqual([absent.change.map(l=>[l.id,l.kind]),absent.skip.map(s=>[s.line.kind,s.why])],[[['CMPL903002','card']],Array(4).fill(['vtc',no])],'Make Absent takes the V with a trip card, as it takes an A with one');
 assert.deepEqual([present.change.length,present.skip.filter(s=>s.line.kind==='vtc').every(s=>s.why===no)],[0,true]);
 assert.equal(sheetLineSide('vtc'),'nil','no money is shown against a line that is not changed');
 // The server makes the same refusal from the same rule.
 assert.match(read('../server/routes/hr-attendance-change.mjs'),/const plan=sheetLineOps\(\{kind:item\.kind,to:item\.to,shift:item\.shift\}\);\s*if\(plan\.error\)throw fail\(400,at\+': '\+plan\.error\);/);
 assert.match(read('../src/site-sheet-otp-change.jsx'),/if\(SHEET_NO_CHANGE\[line\.kind\]\)return 'Not changed with the OTP';/);
});

test('trip card by trip card, and Trip Card vs Bio-punch: V beside a VTC Training or OD entry is the same; beside a trip card it is not',async()=>{
 const view=await viewOf(),card=number=>view.judged.find(c=>c.number===String(number)&&c.date===iso(1));
 assert.deepEqual(view.judged.filter(c=>!c.ok).map(c=>[c.number,c.date,c.sheetSays,c.issues]),[['903002',iso(1),'V',['sheet-not-p']]]);
 assert.deepEqual([903001,903007,903009].map(number=>[card(number).source,card(number).sheetSays,card(number).ok]),[['training','V',true],['od','V',true],['training','P',true]]);
 assert.deepEqual([view.summary.attention,view.summary.ok],[1,view.judged.length-1]);
 // Trip Card vs Bio-punch with the site's sheet: the three sources on 1 Nov, everyone with a full punch.
 const sheet=sheetFromFile(parseAttendanceSheet(SHEET)),cards=cardAttendances(LINES,{site:SITE});
 const punches=punchDays([903001,903002,903007,903009].map(number=>({caliberCode:String(number),date:iso(1),inTime:'08:00',outTime:'16:00'})),SITE);
 const lines=threeWayDays({cards,sheet,punches,people:PEOPLE,dates:[iso(1)],locked:new Set([iso(1)])}),of=number=>lines.find(l=>l.number===String(number));
 assert.deepEqual([903001,903007,903009].map(number=>[of(number).sheetSays,of(number).diffs,of(number).agree,of(number).result]),[['V',[],true,'All three agree'],['V',[],true,'All three agree'],['P',[],true,'All three agree']]);
 assert.deepEqual([of(903002).sheetSays,of(903002).diffs,of(903002).agree],['V',['cardNotP'],false]);
 assert.match(of(903001).cardSays,/VTC Training$/);
 // The sheet Pulse-II would have written: green where V meets the entry, blue where V meets a trip card, no colour where
 // V meets nothing.
 const written=pulseSheet({lines,sheet,dates:[iso(1)],locked:new Set([iso(1)]),title:'T'}),row=id=>written.rows.findIndex(r=>r[0]===id);
 assert.deepEqual(['CMPL903001','CMPL903002','CMPL903003','CMPL903007','CMPL903009'].map(id=>written.cellFills[row(id)]),[{4:'same'},{4:'extra'},{},{4:'same'},{4:'same'}]);
 // Without the punch the entry is still no "trip card, your sheet not P".
 const noPunch=threeWayDays({cards,sheet,punches:punchDays([],SITE),people:PEOPLE,dates:[iso(1)],locked:new Set([iso(1)])});
 assert.equal(noPunch.find(l=>l.number==='903001').diffs.includes('cardNotP'),false);
});

test('HR sheet vs Biometric: V is read like A or a leave, not as a mark that is not understood',()=>{
 const punch={inTime:'08:00',outTime:'16:00'};
 assert.deepEqual(['V','VTC','v'].map(mark=>dayKind(mark,{})),['','',''],'no punch on a VTC day: the same in both');
 assert.deepEqual(['V','A','PL'].map(mark=>dayKind(mark,{here:punch})),['punchNotP','punchNotP','punchNotP'],'a punch here on a day the sheet does not say P');
 assert.equal(dayKind('V',{away:punch}),'');
 assert.equal(dayKind('XX',{}),'skip');
 assert.ok(HR_LEGEND.some(line=>/V \(VTC\)/.test(Array.isArray(line)?line.join(' '):String(line))),'the key of the Excel says so');
 const hr=read('../src/hr-sheet-biometric.jsx'),bio=read('../src/trip-card-biopunch.jsx'),site=read('../src/site-sheet-trip-card.jsx');
 assert.match(hr,/V \(VTC\)/);assert.match(bio,/marked P, A, PL, WO or V \(VTC\)/);assert.match(site,/V is read as VTC training/);
});

test('the screen shows the brown kind only where the check found such a line',()=>{
 const page=read('../src/site-sheet-trip-card.jsx'),css=read('../src/site-sheet-trip-card.css');
 // Double duty (15 Dec 2026) is shown only where found, the same way.
 assert.match(page,/const kindsShown=useMemo\(\(\)=>DAY_KINDS\.filter\(k=>!\['vtc','moreOt','lessOt'\]\.includes\(k\.key\)\|\|totals\[k\.key\]\?\.lines>0\),\[totals\]\);/);
 assert.match(page,/vtc:'brown'/);assert.match(page,/brown:'#7a4a21'/);
 assert.match(page,/sumKeys:DAY_SUM_KEYS/);
 for(const rule of ['.ssc-num.ssc-brown{','.ssc-page tr.ssc-row-brown td{'])assert.ok(css.includes(rule),rule);
});

// ---- With the summary and Pass / Reject (other changes of 6 Dec 2026: shared/site-sheet-fix.mjs, the decisions of
// shared/site-sheet-saved.mjs). A VTC day with no entry is one person on one date: a mismatch line of Step 3. ----------
test('a brown line is left until it is ticked sorted; it is not an "other correction" to pass or reject',async()=>{
 const view=await viewOf(),{result}=view,counts=checkCounts(view);
 assert.equal(result.corrections.filter(fix=>fix.kind==='vtc-no-entry').length,4);
 assert.deepEqual(otherCorrections(result),[],'never listed under Other corrections: it would be counted twice');
 // Left: the five open lines of Step 3 (four of them brown) and the one trip card that needs attention (the V + card day).
 assert.deepEqual([counts.left,counts.open,counts.other,counts.cardsAttention,counts.otherPassed],[6,5,0,1,0]);
 const brown=view.allLines.filter(line=>line.kind==='vtc'),ticks=Object.fromEntries(brown.map(line=>[lineSortKey(line),{by:'Site HR'}]));
 const sorted=checkCounts(view,ticks);
 assert.deepEqual([sorted.sorted,sorted.open,sorted.left,sorted.vtc],[4,1,2,4],'ticked sorted, a brown line is no longer left; it is still counted');
 assert.deepEqual(checkVerdict(sorted),{tone:'bad',left:2,text:'MISMATCH: 2 problems left · 5 mismatches (one person on one date) · 4 sorted · 1 open · 1 trip card needs attention'});
});

test('the summary gives the brown lines a Sr. No. and a list, and its list of dates counts them',async()=>{
 const view=await viewOf(),lines=summaryLines(view.result,{name:'All sheets',isAll:true});
 assert.deepEqual(lines.map(line=>[line.sr,line.key,line.count]),[[1,'people',9],[2,'judged',8],[3,'notJudged',1],[4,'dates',3],[5,'pending',0],[6,'kind:duty',1],[7,'kind:vtc-no-entry',4]]);
 const line=lines.at(-1);
 assert.equal(line.label,CORRECTION_KINDS['vtc-no-entry']);
 assert.equal(summaryAction(line.key),'','a list only: nothing is corrected from the summary, the entry is saved where VTC Training is saved');
 const list=summaryList(line.key,view);
 assert.equal(list.opens,'person','a line opens that person day by day');
 assert.deepEqual(list.rows.map(row=>[row.rowLabel,row.id,row.name,row.dateLabel,row.sheetSays,row.pulseSays]),[
  ['5','CMPL903003','VTC NOTHING',dmy(iso(1)),'V','No VTC Training entry'],
  ['7','CMPL903005','VTC AWAY DUTY',dmy(iso(1)),'V','Duty at Majri OC (Shift A)'],
  ['8','CMPL903006','VTC AWAY ENTRY',dmy(iso(1)),'V','VTC Training entry at Majri OC'],
  ['10','CMPL903008','VTC UNCOUNTED',dmy(iso(1)),'V','TC903008-1 (Shift B): '+AMBIGUOUS],
 ]);
 assert.ok(list.rows.every(row=>row.correction===VTC_ADVICE));
 // The list of dates: one more column, and Mismatches adds up to the lines of Step 3.
 const dates=summaryList('dates',view);
 assert.deepEqual(dates.columns.map(c=>[c.key,c.label]).slice(-3),[['uncounted','Sheet P, card not counted'],['vtc','Sheet VTC, no VTC entry'],['total','Mismatches']]);
 assert.deepEqual(dates.rows.map(row=>[row.dateLabel,row.sheetP,row.card,row.vtc,row.total]),[[dmy(iso(1)),1,1,4,5],[dmy(iso(2)),8,0,0,0],[dmy(iso(3)),8,0,0,0]]);
 assert.equal(dates.rows.reduce((sum,row)=>sum+row.total,0),view.allLines.length);
 // The people lists: a V day is not a P day of the sheet; each brown line is one mismatch of its person.
 assert.deepEqual(summaryList('judged',view).rows.map(row=>[row.id,row.sheetP,row.mismatches]),[['CMPL903001',2,0],['CMPL903002',2,1],['CMPL903003',2,1],['CMPL903005',2,1],['CMPL903006',2,1],['CMPL903007',2,0],['CMPL903008',2,1],['CMPL903009',3,0]]);
 // A sheet with no unmatched V lists its dates exactly as before: no such column, no such key on a row.
 const clean=await viewOf({rows:SHEET.filter(row=>!['CMPL903003','CMPL903005','CMPL903006','CMPL903008'].includes(row[1]))}),plain=summaryList('dates',clean);
 assert.deepEqual(plain.columns.map(c=>c.key),['dateLabel','sheetP','withCard','card','noCard','away','uncounted','total']);
 assert.ok(plain.rows.every(row=>!('vtc' in row)));
 assert.equal(summaryLines(clean.result,{name:'All sheets',isAll:true}).some(row=>row.key==='kind:vtc-no-entry'),false,'no line in the summary either');
 // The person's day by day list of the summary draws the day brown, as Step 4 does.
 assert.match(read('../src/site-sheet-summary.jsx'),/const STATE_TONE=\{duty:'blue',noDuty:'orange',site:'purple',uncounted:'pink',vtc:'brown',double:'cyan',book:'teal',skip:'grey'\};/);
 assert.match(read('../shared/site-sheet-saved.mjs'),/const DAY_CORRECTIONS=\['no-duty','card-not-counted','duty','other-site','vtc-no-entry','double-one','one-double'\];/);
});

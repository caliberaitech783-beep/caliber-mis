// Owner's brief of 1 Dec 2026 (E3): the OT drivers export (Dhruv-2) and OT & Multiple Duties keep duty rows, people and
// REVIEW rows apart. Fixtures shaped like the owner's file: 1 Nov 97 duty rows, 96 people, 53 red + 26 orange + 18 brown;
// 2 Nov 102 duty rows, 101 people, 87 red + 10 orange + 5 brown.
import test from 'node:test';
import assert from 'node:assert/strict';
import {otDaySheets} from '../src/ot-day-sheets.mjs';
import {otDutyUnits,otShiftWord,otShiftText,otPayStatus,otReviewReason,otUnitsLine} from '../src/ot-duty-units.mjs';
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';

const SHIFTS=['S1','S2','S3','D','N'];
const REASON={red:'RED — Back-to-back OT',orange:'ORANGE — Shift A and Shift C with a shift gap',review:'REVIEW — Multiple duties; schedule or shift pattern needs confirmation',normal:'Normal duty'};
const line=(date,i,flag,number,extra={})=>({id:date+'-'+i,date,shift:SHIFTS[i%5],site:'Jayant OC',siteKey:'jayant ob',employeeId:typeof number==='string'?number:'CMPL'+number,caliberCode:typeof number==='string'?'':'CMLL'+number,
 employeeName:'DRIVER '+number,category:'TIPPER DRIVER',equipment:'Volvo Tippers',doors:'V'+i,makeModel:'VOLVO FMX',logBook:'VLB',logBooks:['VLB'],
 others:flag==='normal'?'':i%5===3?'Also worked S3 on 31-10-26':'Also worked D',flag,flagLabel:REASON[flag],books:'VLB-'+date.slice(5)+'-'+i,...extra});
// One date: the coloured rows, with every person once except the last row, which repeats the first person; then normal
// rows, two of them under the shared dummy ID 8856 (not a person).
function day(date,{red,orange,review,base}){
 const flags=[...Array(red).fill('red'),...Array(orange).fill('orange'),...Array(review).fill('review')];
 const rows=flags.map((flag,i)=>line(date,i,flag,i===flags.length-1?base:base+i));
 return [...rows,line(date,900,'normal',base+900),line(date,901,'normal','8856'),line(date,902,'normal','CMLL8856')];
}
const lines=[...day('2026-12-01',{red:53,orange:26,review:18,base:10000}),...day('2026-12-02',{red:87,orange:10,review:5,base:20000})];
const dates=['2026-12-01','2026-12-02'];
const sheets=otDaySheets({lines,dates,mode:'dhruv-2',siteLabel:'Jayant OC'});
const detailRows=sheet=>sheet.rows.filter(r=>/^\d+$/.test(r[0]));
const at=(sheet,label)=>sheet.columns.findIndex(c=>c.label===label);

test('E3: the units of a date: duty rows, people (dummy IDs are not people) and REVIEW rows apart',()=>{
 const coloured=lines.filter(r=>r.date==='2026-12-01'&&r.flag!=='normal');
 assert.deepEqual(otDutyUnits(coloured),{rows:97,people:96,normal:0,red:53,orange:26,yellow:0,lightyellow:0,review:18,reviewResolved:0,otPattern:79});
 assert.equal(otUnitsLine(otDutyUnits(coloured)),'97 duty rows · 96 people · 53 red · 26 orange · 18 REVIEW (brown, not confirmed OT)');
 // Every duty of 1 Nov: three normal rows more, one real person more; the two 8856 rows are nobody.
 const all=otDutyUnits(lines.filter(r=>r.date==='2026-12-01'));
 assert.deepEqual([all.rows,all.people,all.normal],[100,97,3]);
 const second=otDutyUnits(lines.filter(r=>r.date==='2026-12-02'&&r.flag!=='normal'));
 assert.deepEqual([second.rows,second.people,second.red,second.orange,second.review],[102,101,87,10,5]);
});

test('E3: Dhruv-2 reconciles: Summary heading, its shift line, the bulk rows and the count by date agree',()=>{
 assert.deepEqual(sheets.map(s=>s.name),['Summary','Count by date']);
 const [summary,count]=sheets,rows=detailRows(summary),status=at(summary,'Payroll status'),date=at(summary,'Duty date');
 assert.match(summary.headerRows[1][0],/199 duty rows · 197 people · 140 red · 36 orange · 23 brown REVIEW$/);
 assert.match(summary.headerRows[3][0],/REVIEW \(brown\) rows are duty rows outside confirmed OT, not payable until resolved; a colour is not a payroll approval/);
 assert.equal(rows.length,199,'one bulk row per duty row of both dates');
 assert.deepEqual(rows.map(r=>r[0]),rows.map((_,i)=>String(i+1)),'numbered 1 to 199 over the whole selection');
 for(const [day,u] of [['01-12-26',{rows:97,red:53,orange:26,review:18}],['02-12-26',{rows:102,red:87,orange:10,review:5}]]){
  const mine=rows.filter(r=>r[date]===day);
  assert.equal(mine.length,u.rows);
  assert.equal(mine.filter(r=>r[status].startsWith('REVIEW')).length,u.review);
  assert.equal(mine.filter(r=>r[status].startsWith('OT pattern')).length,u.red+u.orange);
 }
 // The shift line adds up to the whole selection.
 const shiftCounts=summary.headerRows[2][0].split(' | ').map(part=>Number(part.split(': ')[1].split(' ')[0]));
 assert.equal(shiftCounts.reduce((a,b)=>a+b,0),199);
 const cell=(label,i)=>count.rows[i][at(count,label)];
 const pick=i=>['Duty rows','People (distinct Employee IDs)','Red','Orange','Brown REVIEW (not confirmed OT)','Normal duty'].map(label=>cell(label,i));
 assert.deepEqual(pick(0),['97','96','53','26','18','0']);
 assert.deepEqual(pick(1),['102','101','87','10','5','0']);
 assert.deepEqual(pick(2),['199','197','140','36','23','0'],'All dates: people are distinct over both dates, not added');
 assert.equal(count.rows[2][1],'All dates');
 assert.match(count.headerRows[1][0],/199 duty rows · 197 people · 140 red · 36 orange · 23 REVIEW \(brown, not confirmed OT\)$/);
 assert.ok(buildXlsxSheetsWorkbook('Dhruv-2',sheets).size>5000);
});

test('E3: each bulk row carries its shift as Day / Night, its saved card, the pay meaning and the review reason',()=>{
 const sheet=sheets[0],rows=detailRows(sheet).filter(r=>r[at(sheet,'Duty date')]==='01-12-26'),shift=at(sheet,'Shift'),book=at(sheet,'Saved card (book no.)'),reason=at(sheet,'Review reason'),others=at(sheet,'Other shift worked');
 assert.deepEqual([...new Set(rows.map(r=>r[shift]))].sort(),['Day','Night','Shift A','Shift B','Shift C']);
 assert.ok(rows.every(r=>/^VLB-12-01-\d+$/.test(r[book])),'the book no. of the source card');
 const review=rows.filter(r=>r[at(sheet,'Payroll status')].startsWith('REVIEW'));
 assert.ok(review.every(r=>r[reason]==='Multiple duties; schedule or shift pattern needs confirmation'));
 assert.ok(rows.filter(r=>!r[at(sheet,'Payroll status')].startsWith('REVIEW')).every(r=>r[reason]==='—'));
 assert.ok(rows.every(r=>!/\b[DN]\b/.test(r[others])),'no bare D or N');
 assert.ok(rows.some(r=>r[others]==='Also worked Day'));
 assert.ok(rows.some(r=>r[others]==='Also worked Shift C on 31-10-26'));
 // Within the date the rows run Shift A, B, C, Day, Night.
 const order=['Shift A','Shift B','Shift C','Day','Night'],seen=rows.map(r=>order.indexOf(r[shift]));
 assert.ok(seen.every((v,i)=>i===0||v>=seen[i-1]));
});

test('E3: words for shifts and pay',()=>{
 assert.deepEqual(['S1','S2','S3','D','N','Shift Night','day'].map(otShiftWord),['Shift A','Shift B','Shift C','Day','Night','Night','Day']);
 assert.equal(otShiftText('Also worked S1, D on 02-11-26 at Majri OC, N'),'Also worked Shift A, Day on 02-11-26 at Majri OC, Night');
 assert.equal(otShiftText('Also worked S2 at DCH NORTH'),'Also worked Shift B at DCH NORTH','site names are left alone');
 assert.equal(otPayStatus({flag:'review'}),'REVIEW · outside confirmed OT · not payable until resolved');
 assert.equal(otPayStatus({flag:'red'}),'OT pattern on the cards · not a payroll approval');
 assert.equal(otPayStatus({flag:'yellow'}),'Two sites · not OT for HR');
 assert.equal(otPayStatus({flag:'normal'}),'Normal duty');
 assert.equal(otReviewReason({flag:'review',flagLabel:'REVIEW — Overnight duties; schedule continuity is unconfirmed'}),'Overnight duties; schedule continuity is unconfirmed');
 assert.equal(otReviewReason({flag:'red',flagLabel:REASON.red}),'');
});

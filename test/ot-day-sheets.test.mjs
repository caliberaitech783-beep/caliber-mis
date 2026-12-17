import test from 'node:test';
import assert from 'node:assert/strict';
import {otDaySheets,blockOf} from '../src/ot-day-sheets.mjs';
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';

const duty=(date,shift,name,flag='normal',extra={})=>({date,shift,siteKey:'majri',site:'Majri OC',employeeId:'CMPL'+(1000+name.charCodeAt(0)+name.length),caliberCode:'CMLL'+(1000+name.charCodeAt(0)+name.length),books:'VLB-'+date.slice(8)+'-'+shift+'-'+name.length,employeeName:name,category:'TIPPER DRIVER',equipment:'Volvo Tippers',doors:'V1 - MH34',makeModel:'VOLVO FMX500',logBook:'VLB',others:flag==='normal'?'':'Also worked S1',flag,flagLabel:flag==='normal'?'Normal duty':'RED — Back-to-back OT',...extra});
const lines=[
 duty('2026-11-01','S1','ARVIND'),duty('2026-11-01','S2','ARVIND','red'),duty('2026-11-01','S2','BABULAL'),
 duty('2026-11-01','S3','MD SHAMIM','orange'),duty('2026-11-01','D','MUKESH'),duty('2026-11-02','S1','GULZAR','review'),
];
const dates=['2026-11-01','2026-11-02','2026-11-03'];

test('Dhruv-1: one Summary sheet with every duty in bulk, then the count by date (owner, 3 Dec 2026)', ()=>{
 const sheets=otDaySheets({lines,dates,mode:'dhruv-1',siteLabel:'Majri OC'});
 assert.deepEqual(sheets.map(s=>s.name),['Summary','Count by date'],'no sheet per date any more');
 const [summary,count]=sheets;
 assert.equal(summary.headerRows[0][0],'OT AND MANPOWER · Dhruv-1 · Summary (every duty row of the dates)');
 assert.match(summary.headerRows[1][0],/^Majri OC · 01-11-2026 to 03-11-2026 · VLB, ELB, LMV and DLB · All categories · every duty, OT colour on the coloured ones · 6 duty rows · 5 people · 1 red · 1 orange · 1 brown REVIEW$/);
 assert.equal(summary.headerRows[2][0],'SHIFT A: 2 duty rows · 2 people · 1 brown REVIEW | SHIFT B: 2 duty rows · 2 people · 1 red | SHIFT C: 1 duty row · 1 person · 1 orange | DAY: 1 duty row · 1 person | NIGHT: 0 duty rows · 0 people');
 // Every duty once, numbered 1 to 6, by date, then Shift A, B, C, Day, Night, then colour; no bands or repeated headings.
 assert.deepEqual(summary.rows.map(r=>[r[0],r[1],r[12],r[4]]),[
  ['1','01-11-26','Shift A','ARVIND'],['2','01-11-26','Shift B','ARVIND'],['3','01-11-26','Shift B','BABULAL'],
  ['4','01-11-26','Shift C','MD SHAMIM'],['5','01-11-26','Day','MUKESH'],['6','02-11-26','Shift A','GULZAR']]);
 assert.equal(summary.rows[1][10],'Also worked Shift A');
 assert.equal(summary.cellFills[1][11],'red');
 assert.deepEqual(summary.cellFills[0],{},'a normal duty has no colour');
 assert.deepEqual(count.rows.map(r=>[r[1],r[2]]),[['01-11-2026 (Sun)','5'],['02-11-2026 (Mon)','1'],['03-11-2026 (Tue)','0'],['All dates','6']]);
});

test('Dhruv-2: only coloured duties, in bulk', ()=>{
 const [summary,count]=otDaySheets({lines,dates,mode:'dhruv-2',siteLabel:'Majri OC'});
 assert.equal(summary.headerRows[0][0],'OT DRIVERS ONLY · Dhruv-2 · Summary (every duty row of the dates)');
 assert.deepEqual(summary.rows.map(r=>[r[0],r[1],r[4]]),[['1','01-11-26','ARVIND'],['2','01-11-26','MD SHAMIM'],['3','02-11-26','GULZAR']]);
 assert.equal(summary.rows[2][11],'RED — Back-to-back OT');
 assert.equal(count.rows.at(-1)[2],'3');
});

test('a selection with no duty says so on the Summary', ()=>{
 const [summary]=otDaySheets({lines,dates:['2026-11-03'],mode:'dhruv-2',siteLabel:'Majri OC'});
 assert.equal(summary.rows.length,1);
 assert.equal(summary.rows[0][1],'No duty in these dates');
});

test('All sites adds a Site column; Day and Night codes find their blocks', ()=>{
 const [first]=otDaySheets({lines,dates:['2026-11-01'],mode:'dhruv-1',siteLabel:'All sites',allSites:true});
 assert.equal(first.columns[4].label,'Site');
 assert.equal(first.columns.length,17);
 assert.equal(first.rows[0][4],'Majri OC');
 assert.equal(blockOf('D'),'D');assert.equal(blockOf('Shift Night'),'N');assert.equal(blockOf('s2'),'S2');
});

test('the workbook builds with the Summary and the count by date', ()=>{
 const sheets=otDaySheets({lines,dates,mode:'dhruv-1',siteLabel:'Majri OC'});
 const blob=buildXlsxSheetsWorkbook('Dhruv-1',sheets);
 assert.ok(blob.size>2000);
});

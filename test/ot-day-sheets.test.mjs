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

test('Dhruv-1: one sheet per date, every duty, five shift blocks in order', ()=>{
 const sheets=otDaySheets({lines,dates,mode:'dhruv-1',siteLabel:'Majri OC'});
 assert.deepEqual(sheets.map(s=>s.name),['01-11-2026','02-11-2026','03-11-2026','Summary'],'one sheet per date, then the whole selection (E3)');
 const [first]=sheets;
 assert.equal(first.headerRows[0][0],'OT AND MANPOWER · Dhruv-1');
 assert.match(first.headerRows[3][0],/^SHIFT A · 1 duty row · 1 person$/);
 const bands=first.rows.filter(r=>/^(SHIFT [ABC]|DAY|NIGHT)$/.test(r[0])).map(r=>r[0]);
 assert.deepEqual(bands,['SHIFT B','SHIFT C','DAY','NIGHT']);
 // Shift B: the red duty first, then the normal one, numbered from 1 again.
 const b=first.rows.findIndex(r=>r[0].startsWith('SHIFT B'));
 assert.deepEqual(first.rows[b].slice(0,4),['SHIFT B','2 duty rows','2 people','1 red']);
 assert.equal(first.rows[b+1][0],'Sr. No.');
 assert.deepEqual([first.rows[b+2][0],first.rows[b+2][4],first.rows[b+3][0],first.rows[b+3][4]],['1','ARVIND','2','BABULAL']);
 assert.equal(first.rows[b+2][10],'Also worked Shift A');
 assert.equal(first.cellFills[b+2][11],'red');
 // Night has no duty and still has its block.
 const n=first.rows.findIndex(r=>r[0].startsWith('NIGHT'));
 assert.equal(first.rows[n+2][1],'No duty in this shift');
 // A date with no duty keeps its sheet.
 assert.equal(sheets[2].rows.filter(r=>r[1]==='No duty in this shift').length,5);
});

test('Dhruv-2: only coloured duties', ()=>{
 const [first,second]=otDaySheets({lines,dates,mode:'dhruv-2',siteLabel:'Majri OC'});
 assert.equal(first.headerRows[0][0],'OT DRIVERS ONLY · Dhruv-2');
 const names=first.rows.map(r=>r[4]).filter(v=>v&&v!=='Driver / operator'&&v!=='');
 assert.deepEqual(names,['ARVIND','MD SHAMIM']);
 assert.match(first.headerRows[3][0],/^SHIFT A · 0 duty rows · 0 people$/);
 assert.equal(second.rows.find(r=>r[4]==='GULZAR')[11],'RED — Back-to-back OT');
});

test('All sites adds a Site column; Day and Night codes find their blocks', ()=>{
 const [first]=otDaySheets({lines,dates:['2026-11-01'],mode:'dhruv-1',siteLabel:'All sites',allSites:true});
 assert.equal(first.columns[4].label,'Site');
 assert.equal(first.columns.length,17);
 assert.equal(blockOf('D'),'D');assert.equal(blockOf('Shift Night'),'N');assert.equal(blockOf('s2'),'S2');
});

test('the workbook builds with one worksheet per date and the Summary', ()=>{
 const sheets=otDaySheets({lines,dates,mode:'dhruv-1',siteLabel:'Majri OC'});
 const blob=buildXlsxSheetsWorkbook('Dhruv-1',sheets);
 assert.ok(blob.size>2000);
});

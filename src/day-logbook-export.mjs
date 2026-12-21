import {canonicalSiteName} from '../shared/site-location.mjs';
import {shiftDisplayName} from '../shared/shift-master.mjs';
import {compactLogBookLabel} from '../shared/log-book-labels.mjs';
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';
import {chooseSaveTarget,saveToTarget,saveOutcomeMessage} from './save-as.mjs';
import {downloadBlob} from './download-history.mjs';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shiftOrder=['Day','Night','Shift A','Shift B','Shift C','Shift Not Recorded'];

export function withLogbookTotals(table,label,{byShift=false}={}){
 const metrics=table.columns.flatMap((column,index)=>['KM','Running HRS','Trips'].includes(compactLogBookLabel(column))?[index]:[]);
 if(!metrics.length||!table.rows.length)return table;
 const round=value=>Number(value.toFixed(3));
 const km=table.columns.indexOf('KM');
 const trips=table.columns.indexOf('Trips');
 const shiftColumn=table.columns.indexOf('Shift');
 const numeric=value=>value!=null&&String(value).trim()!==''&&Number.isFinite(Number(value));
 const invalidMeter=(row,index)=>index!==trips&&numeric(row[index])&&Number(row[index])<0;
 const invalidMeterCount=table.rows.filter(row=>metrics.some(index=>invalidMeter(row,index))).length;
 const rows=table.rows.map(row=>{
  const detail=[...row];
  if(km>=0&&numeric(row[km]))detail[km]=round(Number(row[km]));
  return detail;
 });
 const totalRow=(books,title,shift)=>{
  const totals=Array(table.columns.length).fill(null);
  totals[0]=title;
  totals.isTotal=true;
  if(shiftColumn>=0&&byShift)totals[shiftColumn]=shift+' · '+books.length+' logbooks';
  for(const index of metrics){
   let sum=null;
   for(const row of books)if(numeric(row[index])&&!invalidMeter(row,index))sum=(sum??0)+Number(row[index]);
   totals[index]=sum==null?null:round(sum);
  }
  return totals;
 };
 const shifts=byShift&&shiftColumn>=0?dayLogbookGroups(rows,shiftColumn):[];
 const shiftTotals=shifts.map(([shift,books])=>totalRow(books,'Shift total',shift));
 return {...table,invalidMeterCount,rows:[...rows,...shiftTotals,totalRow(rows,label,'All shifts')]};
}

export function dayRegisterName(id='vehicle'){
 if(id==='lmv')return 'LMV';
 if(id==='dlb')return 'DLB';
 if(id==='equipment')return 'Equipment';
 if(id==='vehicle')return 'Vehicle';
 throw Error('Choose a vehicle, equipment, LMV or DLB logbook register.');
}

// Read the entire day through the same authorized report endpoint as Step 4.
// Deliberately omit the screen's shift, asset, employee and category filters.
export function dayLogbookParams({date,site,id='vehicle'}){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!site)throw Error('Choose a date and site to export.');
 dayRegisterName(id);
 return new URLSearchParams({id,from:date,to:date,openSite:canonicalSiteName(site)||site,slot:'*',category:'*'});
}

function dayLogbookGroups(rows,shiftColumn=6){
 const groups=new Map();
 for(const row of rows){const shift=shiftDisplayName(row[shiftColumn])||'Shift Not Recorded';if(!groups.has(shift))groups.set(shift,[]);groups.get(shift).push(row);}
 const rank=s=>shiftOrder.includes(s)?shiftOrder.indexOf(s):shiftOrder.length;
 return [...groups].sort(([a],[b])=>rank(a)-rank(b)||a.localeCompare(b));
}

export function dayLogbookSheets({id,date,site,columns,rows}){
 return dayLogbookGroups(rows).map(([shift,books])=>({name:shift,title:`${dayRegisterName(id)} Logbook Register · ${date} · ${site} · ${shift}`,columns:columns.map((label,index)=>({key:'column-'+index,label})),rows:books}));
}

export async function downloadDayLogbookExcel(report,{win=globalThis.window,choose=chooseSaveTarget,save=saveToTarget,download=downloadBlob}={}){
 const fileName=`${['lmv','dlb'].includes(report.id)?dayRegisterName(report.id)+' ':''}Day Logbooks ${report.date} ${report.site}`.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_')+'.xlsx';
 const target=await choose(fileName,win);
 const title=`${dayRegisterName(report.id)} Logbook Register · ${report.date} · ${report.site} · All shifts`;
 const workbook=buildXlsxSheetsWorkbook(title,dayLogbookSheets(report));
 return save(target,workbook,fileName,(blob,name)=>download(blob,name,{title,doc:win.document}),{title,win});
}

export function dayLogbookHtml({id,date,site,columns,rows}){
 const sections=dayLogbookGroups(rows);
 const title=`${dayRegisterName(id)} Logbook Register · ${date} · ${site} · All shifts`;
 return `<!doctype html><html><head><meta charset="utf-8"><title>${escape(title)}</title><style>
 @page{size:A3 landscape;margin:10mm}*{box-sizing:border-box}body{font:12px Arial,sans-serif;color:#222;margin:20px}h1{font-size:20px}h2{font-size:16px}p{margin:8px 0 16px}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10px}th,td{border:1px solid #ccc;padding:5px;overflow-wrap:anywhere;vertical-align:top}thead{display:table-header-group}th{background:#f1f3f7;text-align:left}tr{break-inside:avoid}tbody td:first-child{background:#15803d;color:white;print-color-adjust:exact}tbody tr:nth-child(-n+10) td:first-child{background:#ea580c}tbody tr:nth-child(-n+5) td:first-child{background:#dc2626}section{margin:24px 0}button{padding:10px 16px;cursor:pointer}nav{position:sticky;top:0;background:white;padding:12px 0} @media print{body{margin:0}nav{display:none}section+section{break-before:page}section{margin:0}}
 </style></head><body><nav><button id="print-day" type="button">Print / Save as PDF</button> <button id="excel-day" type="button">Export Excel</button><p id="export-status" role="status" aria-live="polite"></p></nav><h1>${escape(title)}</h1><p>${rows.length} logbooks · ${escape(sections.map(([shift])=>shift).join(', '))} · All equipment categories</p>
 ${sections.map(([shift,books])=>`<section><h2>${escape(date)} · ${escape(site)} · ${escape(shift)} · ${books.length} logbooks</h2><table><thead><tr><th>Sr. No.</th>${columns.map(c=>`<th>${escape(c)}</th>`).join('')}</tr></thead><tbody>${books.map((r,i)=>`<tr><td>${i+1}</td>${columns.map((_,j)=>`<td>${escape(r[j])}</td>`).join('')}</tr>`).join('')}</tbody></table></section>`).join('')}
 </body></html>`;
}

export async function exportDayLogbooks({id='vehicle',date,site,token},{win=globalThis.window,fetcher=globalThis.fetch,excel=downloadDayLogbookExcel}={}){
 // Open while the click is active, before the network request, so popup blockers allow it.
 const preview=win.open('about:blank','_blank');
 if(!preview){win.alert('Allow pop-ups to open the day logbook print preview.');return;}
 const message=text=>{if(preview.closed)return;preview.document.body.textContent=text;};
 message('Preparing all shifts for '+date+' · '+site+'…');
 try{
  const response=await fetcher('/api/reports/operations/steps?'+dayLogbookParams({id,date,site}),{headers:{Authorization:'Bearer '+token}});
  const body=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(body.error||'Day logbooks could not be loaded.');
  const table=body.levels?.table;
  if(!table||!Array.isArray(table.rows)||!Array.isArray(table.columns))throw Error('The day report was incomplete. Please try again.');
  if(!table.rows.length){message('No '+dayRegisterName(id)+' logbooks found for '+date+' · '+site+'.');return;}
  if(preview.closed)return;
  const report={...table,id,date,site};
  preview.document.open();preview.document.write(dayLogbookHtml(report));preview.document.close();
  preview.document.getElementById('print-day').onclick=()=>preview.print();
  const excelButton=preview.document.getElementById('excel-day'),status=preview.document.getElementById('export-status');
  excelButton.onclick=async()=>{
   if(excelButton.disabled)return;
   excelButton.disabled=true;status.textContent='Preparing Excel…';
   try{const result=await excel(report,{win:preview});status.textContent=saveOutcomeMessage(result,'Excel',{win:preview});}
   catch(error){status.textContent=error?.name==='AbortError'?'Excel export cancelled.':'Excel export failed: '+error.message+' Please try again.';}
   finally{excelButton.disabled=false;}
  };
  preview.focus();
 }catch(error){message('Export failed: '+error.message+' Close this preview and try Export Day Logbooks again.');}
}

// OT & Multiple Duties, Step 2 Smart Print: Dhruv-1 and Dhruv-2 (owner, 29 Nov 2026, "OT REPORT DOWNLOAD").
// One Excel file for the dates on screen, one sheet per date ("01-11-2026"), and on each sheet the duties in five
// blocks one under the other: SHIFT A, SHIFT B, SHIFT C, DAY, NIGHT, each with its own column headings.
//   Dhruv-1 · OT and manpower: every duty (one driver, one shift, one date), the OT colour written on the coloured ones.
//   Dhruv-2 · OT drivers only: only the coloured duties (red, orange, dark yellow, light yellow, brown).
// The rows are the duties Step 2 counts: the open site (or All sites), the log book and the equipment category picked.
// A shift with no duty keeps its block with "No duty", so every shift is always shown.
// Owner, 1 Dec 2026 (E3): every count says its unit. Duty rows, distinct people (dummy IDs are not people) and REVIEW rows
// (brown: duty rows outside confirmed OT, not payable until resolved) are written apart, for each date, each shift and the
// whole selection (a Summary sheet after the dates). Each row carries its shift (Day and Night, never D and N), its saved
// card (book no.), what it means for pay, and the review reason. A colour is not a payroll approval.
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';
import {downloadBlob} from './download-history.mjs';
import {otDutyUnits,otShiftWord,otShiftText,otPayStatus,otReviewReason,otUnitsLine} from './ot-duty-units.mjs';

export const DHRUV_MODES={
 'dhruv-1':{name:'Dhruv-1',title:'OT AND MANPOWER',about:'every duty, OT colour on the coloured ones',keep:()=>true},
 'dhruv-2':{name:'Dhruv-2',title:'OT DRIVERS ONLY',about:'only red, orange, dark yellow, light yellow and brown duties',keep:r=>Boolean(r.flag)&&r.flag!=='normal'}
};
const BLOCKS=[['S1','SHIFT A'],['S2','SHIFT B'],['S3','SHIFT C'],['D','DAY'],['N','NIGHT']];
const BLOCK_OF={S1:'S1',S2:'S2',S3:'S3',D:'D',N:'N','SHIFT A':'S1','SHIFT B':'S2','SHIFT C':'S3',DAY:'D',NIGHT:'N','SHIFT DAY':'D','SHIFT NIGHT':'N'};
const ORDER={red:0,orange:1,yellow:2,lightyellow:3,review:4,normal:5};
const COLOUR_NAME={red:'Red',orange:'Orange',yellow:'Dark yellow',lightyellow:'Light yellow',review:'Brown'};
// Pale fills, so the black text stays readable on paper.
export const DHRUV_FILLS={band:'FFB4C6E7',heading:'FFD9E2F3',red:'FFFCA5A5',orange:'FFFDBA74',yellow:'FFFACC15',lightyellow:'FFFEF08A',review:'FFD6B38A'};
// The owner's columns (29 Nov 2026) first, then the shift, the saved card, the pay meaning and the review reason (E3).
const LABELS=['Sr. No.','Duty date','Employee ID','Caliber ID','Driver / operator','Driver category','Equipment category','Door / equipment','Make / model','Log book','Other shift worked','OT colour / reason','Shift','Saved card (book no.)','Payroll status','Review reason'];
const COLOUR_LABEL='OT colour / reason';
const text=v=>v===null||v===undefined||v===''?'—':String(v);
const longDate=date=>date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(0,4);
const shortDate=date=>date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4);
const weekday=date=>new Date(date+'T00:00:00Z').toLocaleString('en-IN',{weekday:'short',timeZone:'UTC'});
export const blockOf=shift=>BLOCK_OF[String(shift||'').trim().toUpperCase()]||'';
// The units of a list in cells of their own: duty rows, people, then each colour found ("18 brown REVIEW").
const tallyParts=list=>{const u=otDutyUnits(list),parts=[u.rows+(u.rows===1?' duty row':' duty rows'),u.people+(u.people===1?' person':' people')];
 for(const [id,name] of Object.entries(COLOUR_NAME))if(u[id])parts.push(u[id]+' '+name.toLowerCase()+(id==='review'?' REVIEW':''));return parts;};
const tally=list=>tallyParts(list).join(' · ');
const REVIEW_NOTE='REVIEW (brown) rows are duty rows outside confirmed OT, not payable until resolved; a colour is not a payroll approval';

// lines: the duties (report.otDuties after the log book filter); dates: the dates of Step 2 in order.
export function otDaySheets({lines=[],dates=[],mode='dhruv-1',siteLabel='',allSites=false,filter='',books='VLB, ELB and LMV'}){
 const how=DHRUV_MODES[mode]||DHRUV_MODES['dhruv-1'];
 const labels=allSites?[...LABELS.slice(0,4),'Site',...LABELS.slice(4)]:LABELS;
 const colourAt=labels.indexOf(COLOUR_LABEL);
 const rowOf=(r,n)=>{const cells=[String(n),shortDate(r.date),text(r.employeeId),text(r.caliberCode),text(r.employeeName),text(r.category),text(r.equipment),text(r.doors),text(r.makeModel),text(r.logBook),text(otShiftText(r.others)),text(r.flagLabel),
  text(otShiftWord(r.shift)),text(r.books),otPayStatus(r),text(otReviewReason(r))];return allSites?[...cells.slice(0,4),text(r.site),...cells.slice(4)]:cells;};
 const sort=(a,b)=>(ORDER[a.flag]??9)-(ORDER[b.flag]??9)||String(a.equipment).localeCompare(String(b.equipment))||String(a.site).localeCompare(String(b.site))||String(a.employeeName).localeCompare(String(b.employeeName));
 const blank=()=>labels.map(()=>'');
 // The shift name alone in the first cell and each count in a cell of its own, so no column grows wider for it.
 const band=(title,list)=>{const row=blank();row[0]=title;tallyParts(list).forEach((part,i)=>{row[i+1]=part;});return row;};
 const fillAll=key=>Object.fromEntries(labels.map((_,i)=>[i,key]));
 const sheets=dates.map(date=>{
  const day=lines.filter(r=>r.date===date&&how.keep(r));
  const byBlock=new Map(BLOCKS.map(([code])=>[code,[]])),other=[];
  for(const r of day){const code=blockOf(r.shift);(code?byBlock.get(code):other).push(r);}
  const blocks=[...BLOCKS.map(([code,title])=>[title,byBlock.get(code)]),...(other.length?[['OTHER SHIFT',other]]:[])];
  const rows=[],cellFills=[];
  const put=(row,fills={})=>{rows.push(row);cellFills.push(fills);};
  blocks.forEach(([title,list],at)=>{
   const sorted=[...list].sort(sort);
   // The first block's heading line is the sheet's own heading row; every later block repeats it under its band.
   if(at>0){put(band(title,sorted),fillAll('band'));put([...labels],fillAll('heading'));}
   if(!sorted.length){const row=blank();row[1]='No duty in this shift';put(row);}
   sorted.forEach((r,i)=>put(rowOf(r,i+1),COLOUR_NAME[r.flag]?{[colourAt]:r.flag}:{}));
  });
  const where=[siteLabel,longDate(date)+' ('+weekday(date)+')',books,filter||'All categories'].filter(Boolean).join(' · ');
  const [firstTitle,firstList]=blocks[0];
  return {name:longDate(date),title:how.title+' · '+where,plainSerial:true,
   headerRows:[[how.title+' · '+how.name],[where+' · '+how.about+' · '+tally(day)],[REVIEW_NOTE],[firstTitle+' · '+tally(firstList)]],
   headerFills:{3:'band'},fills:DHRUV_FILLS,columns:labels.map(label=>({label})),rows,cellFills};
 });
 return [...sheets,summarySheet({lines:lines.filter(r=>dates.includes(r.date)&&how.keep(r)),dates,how,siteLabel,filter,books})];
}

// The whole selection after the date sheets: one line per date and a line for all dates, in the same units. People on the
// All dates line are distinct over every date, so they are not the sum of the date lines.
const SUMMARY_LABELS=['Sr. No.','Duty date','Duty rows','People (distinct Employee IDs)','Red','Orange','Dark yellow','Light yellow','Brown REVIEW (not confirmed OT)','Normal duty'];
export function summarySheet({lines,dates,how,siteLabel='',filter='',books=''}){
 const line=(label,list,n)=>{const u=otDutyUnits(list);return [n,label,String(u.rows),String(u.people),String(u.red),String(u.orange),String(u.yellow),String(u.lightyellow),String(u.review),String(u.normal)];};
 const rows=dates.map((date,i)=>line(longDate(date)+' ('+weekday(date)+')',lines.filter(r=>r.date===date),String(i+1)));
 rows.push(line('All dates',lines,''));
 const range=dates.length?longDate(dates[0])+(dates.length>1?' to '+longDate(dates[dates.length-1]):''):'';
 const where=[siteLabel,range,books,filter||'All categories'].filter(Boolean).join(' · ');
 return {name:'Summary',title:how.title+' · Summary · '+where,plainSerial:true,
  headerRows:[[how.title+' · '+how.name+' · Summary'],[where+' · '+otUnitsLine(otDutyUnits(lines))],[REVIEW_NOTE]],
  fills:DHRUV_FILLS,cellFills:rows.map((_,i)=>i===rows.length-1?Object.fromEntries(SUMMARY_LABELS.map((__,c)=>[c,'heading'])):{}),
  columns:SUMMARY_LABELS.map(label=>({label})),rows};
}

// Builds the file and saves it to Downloads; called only when Dhruv-1 or Dhruv-2 is pressed.
export function downloadOtDayFile({mode,from,to,...rest}){
 const how=DHRUV_MODES[mode]||DHRUV_MODES['dhruv-1'],site=rest.siteLabel||'';
 const sheets=otDaySheets({...rest,mode});
 const name=(how.name+'-'+how.title+'-'+site+'-'+from+'-to-'+to).replace(/[^A-Za-z0-9-]+/g,'-').replace(/-+/g,'-')+'.xlsx';
 downloadBlob(buildXlsxSheetsWorkbook(how.name+' · '+how.title+' · '+site,sheets),name,{title:how.name+' · '+site});
 return {name};
}

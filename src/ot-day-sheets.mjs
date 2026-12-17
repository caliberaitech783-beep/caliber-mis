// OT & Multiple Duties, Step 2 Smart Print: Dhruv-1 and Dhruv-2 (owner, 29 Nov 2026, "OT REPORT DOWNLOAD").
// One Excel file for the dates on screen. Until 3 Dec 2026 it had one sheet per date with the duties in Shift A, B, C,
// Day and Night blocks; now it is one Summary sheet with every duty row in bulk, then the count by date (see otDaySheets).
//   Dhruv-1 · OT and manpower: every duty (one driver, one shift, one date), the OT colour written on the coloured ones.
//   Dhruv-2 · OT drivers only: only the coloured duties (red, orange, dark yellow, light yellow, brown).
// The rows are the duties Step 2 counts: the open site (or All sites), the log book and the equipment category picked.
// Owner, 1 Dec 2026 (E3): every count says its unit. Duty rows, distinct people (dummy IDs are not people) and REVIEW rows
// (brown: duty rows outside confirmed OT, not payable until resolved) are written apart, for each shift, each date and the
// whole selection. Each row carries its shift (Day and Night, never D and N), its saved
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
// Owner, 3 Dec 2026, on the Dhruv-2 file of Majri OC (2 to 30 Nov, 29 date sheets): "instead of sharing the date-wise OT
// Report ... kindly provide the data in bulk in the Summary Sheet itself". So the file is now the Summary sheet with every
// duty row of the dates in one table (date, then Shift A, B, C, Day, Night, then colour), filterable in Excel, followed by
// the count by date. There is no sheet per date any more.
export function otDaySheets({lines=[],dates=[],mode='dhruv-1',siteLabel='',allSites=false,filter='',books='VLB, ELB, LMV and DLB'}){
 const how=DHRUV_MODES[mode]||DHRUV_MODES['dhruv-1'];
 const labels=allSites?[...LABELS.slice(0,4),'Site',...LABELS.slice(4)]:LABELS;
 const colourAt=labels.indexOf(COLOUR_LABEL);
 const rowOf=(r,n)=>{const cells=[String(n),shortDate(r.date),text(r.employeeId),text(r.caliberCode),text(r.employeeName),text(r.category),text(r.equipment),text(r.doors),text(r.makeModel),text(r.logBook),text(otShiftText(r.others)),text(r.flagLabel),
  text(otShiftWord(r.shift)),text(r.books),otPayStatus(r),text(otReviewReason(r))];return allSites?[...cells.slice(0,4),text(r.site),...cells.slice(4)]:cells;};
 const dateAt=new Map(dates.map((d,i)=>[d,i])),blockAt=r=>{const i=BLOCK_ORDER.indexOf(blockOf(r.shift));return i<0?BLOCK_ORDER.length:i;};
 const sort=(a,b)=>dateAt.get(a.date)-dateAt.get(b.date)||blockAt(a)-blockAt(b)||(ORDER[a.flag]??9)-(ORDER[b.flag]??9)||String(a.equipment).localeCompare(String(b.equipment))||String(a.site).localeCompare(String(b.site))||String(a.employeeName).localeCompare(String(b.employeeName));
 const chosen=lines.filter(r=>dateAt.has(r.date)&&how.keep(r)).sort(sort);
 const rows=chosen.map((r,i)=>rowOf(r,i+1)),cellFills=chosen.map(r=>COLOUR_NAME[r.flag]?{[colourAt]:r.flag}:{});
 if(!rows.length){const row=labels.map(()=>'');row[1]='No duty in these dates';rows.push(row);cellFills.push({});}
 const range=dateRange(dates),where=[siteLabel,range,books,filter||'All categories'].filter(Boolean).join(' · ');
 const byShift=[...BLOCKS,['','OTHER SHIFT']].map(([code,title])=>[title,chosen.filter(r=>blockOf(r.shift)===code)]).filter(([title,list])=>list.length||title!=='OTHER SHIFT').map(([title,list])=>title+': '+tally(list)).join(' | ');
 const summary={name:'Summary',title:how.title+' · Summary · '+where,plainSerial:true,
  headerRows:[[how.title+' · '+how.name+' · Summary (every duty row of the dates)'],[where+' · '+how.about+' · '+tally(chosen)],[byShift],[REVIEW_NOTE]],
  fills:DHRUV_FILLS,columns:labels.map(label=>({label})),rows,cellFills};
 return [summary,countSheet({lines:chosen,dates,how,siteLabel,filter,books})];
}
const BLOCK_ORDER=BLOCKS.map(([code])=>code);
const dateRange=dates=>dates.length?longDate(dates[0])+(dates.length>1?' to '+longDate(dates[dates.length-1]):''):'';

// The count by date after the Summary: one line per date and a line for all dates, in the same units. People on the
// All dates line are distinct over every date, so they are not the sum of the date lines.
const SUMMARY_LABELS=['Sr. No.','Duty date','Duty rows','People (distinct Employee IDs)','Red','Orange','Dark yellow','Light yellow','Brown REVIEW (not confirmed OT)','Normal duty'];
export function countSheet({lines,dates,how,siteLabel='',filter='',books=''}){
 const line=(label,list,n)=>{const u=otDutyUnits(list);return [n,label,String(u.rows),String(u.people),String(u.red),String(u.orange),String(u.yellow),String(u.lightyellow),String(u.review),String(u.normal)];};
 const rows=dates.map((date,i)=>line(longDate(date)+' ('+weekday(date)+')',lines.filter(r=>r.date===date),String(i+1)));
 rows.push(line('All dates',lines,''));
 const where=[siteLabel,dateRange(dates),books,filter||'All categories'].filter(Boolean).join(' · ');
 return {name:'Count by date',title:how.title+' · Count by date · '+where,plainSerial:true,
  headerRows:[[how.title+' · '+how.name+' · Count by date'],[where+' · '+otUnitsLine(otDutyUnits(lines))],[REVIEW_NOTE]],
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

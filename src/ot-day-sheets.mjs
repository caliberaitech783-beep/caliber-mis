// OT & Multiple Duties, Step 2 Smart Print: Dhruv-1 and Dhruv-2 (owner, 29 Nov 2026, "OT REPORT DOWNLOAD").
// One Excel file for the dates on screen, one sheet per date ("01-11-2026"), and on each sheet the duties in five
// blocks one under the other: SHIFT A, SHIFT B, SHIFT C, DAY, NIGHT, each with its own column headings.
//   Dhruv-1 · OT and manpower: every duty (one driver, one shift, one date), the OT colour written on the coloured ones.
//   Dhruv-2 · OT drivers only: only the coloured duties (red, orange, dark yellow, light yellow, brown).
// The rows are the duties Step 2 counts: the open site (or All sites), the log book and the equipment category picked.
// A shift with no duty keeps its block with "No duty", so every shift is always shown.
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';
import {downloadBlob} from './download-history.mjs';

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
const LABELS=['Sr. No.','Duty date','Employee ID','Caliber ID','Driver / operator','Driver category','Equipment category','Door / equipment','Make / model','Log book','Other shift worked','OT colour / reason'];
const text=v=>v===null||v===undefined||v===''?'—':String(v);
const longDate=date=>date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(0,4);
const shortDate=date=>date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4);
const weekday=date=>new Date(date+'T00:00:00Z').toLocaleString('en-IN',{weekday:'short',timeZone:'UTC'});
// "Also worked S1, S3" reads "Also worked Shift A, Shift C" in the file.
const shiftWords=value=>String(value||'').replace(/\bS([123])\b/g,(_,n)=>'Shift '+'ABC'[n-1]);
export const blockOf=shift=>BLOCK_OF[String(shift||'').trim().toUpperCase()]||'';
const duties=n=>n+(n===1?' duty':' duties');
const tallyParts=list=>{const parts=[duties(list.length)];for(const [id,name] of Object.entries(COLOUR_NAME)){const n=list.filter(r=>r.flag===id).length;if(n)parts.push(n+' '+name.toLowerCase());}return parts;};
const tally=list=>tallyParts(list).join(' · ');

// lines: the duties (report.otDuties after the log book filter); dates: the dates of Step 2 in order.
export function otDaySheets({lines=[],dates=[],mode='dhruv-1',siteLabel='',allSites=false,filter='',books='VLB, ELB and LMV'}){
 const how=DHRUV_MODES[mode]||DHRUV_MODES['dhruv-1'];
 const labels=allSites?[...LABELS.slice(0,4),'Site',...LABELS.slice(4)]:LABELS;
 const colourAt=labels.length-1;
 const rowOf=(r,n)=>{const cells=[String(n),shortDate(r.date),text(r.employeeId),text(r.caliberCode),text(r.employeeName),text(r.category),text(r.equipment),text(r.doors),text(r.makeModel),text(r.logBook),text(shiftWords(r.others)),text(r.flagLabel)];return allSites?[...cells.slice(0,4),text(r.site),...cells.slice(4)]:cells;};
 const sort=(a,b)=>(ORDER[a.flag]??9)-(ORDER[b.flag]??9)||String(a.equipment).localeCompare(String(b.equipment))||String(a.site).localeCompare(String(b.site))||String(a.employeeName).localeCompare(String(b.employeeName));
 const blank=()=>labels.map(()=>'');
 // The shift name alone in the first cell and each count in a cell of its own, so no column grows wider for it.
 const band=(title,list)=>{const row=blank();row[0]=title;tallyParts(list).forEach((part,i)=>{row[i+1]=part;});return row;};
 const fillAll=key=>Object.fromEntries(labels.map((_,i)=>[i,key]));
 return dates.map(date=>{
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
   headerRows:[[how.title+' · '+how.name],[where+' · '+how.about+' · '+tally(day)],[firstTitle+' · '+tally(firstList)]],
   headerFills:{2:'band'},fills:DHRUV_FILLS,columns:labels.map(label=>({label})),rows,cellFills};
 });
}

// Builds the file and saves it to Downloads; called only when Dhruv-1 or Dhruv-2 is pressed.
export function downloadOtDayFile({mode,from,to,...rest}){
 const how=DHRUV_MODES[mode]||DHRUV_MODES['dhruv-1'],site=rest.siteLabel||'';
 const sheets=otDaySheets({...rest,mode});
 const name=(how.name+'-'+how.title+'-'+site+'-'+from+'-to-'+to).replace(/[^A-Za-z0-9-]+/g,'-').replace(/-+/g,'-')+'.xlsx';
 downloadBlob(buildXlsxSheetsWorkbook(how.name+' · '+how.title+' · '+site,sheets),name,{title:how.name+' · '+site});
 return {name};
}

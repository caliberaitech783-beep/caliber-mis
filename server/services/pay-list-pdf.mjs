// The PDF of a change sanctioned with a critical OTP. First the No-PH / Mess exemption lists (owner, 5 Dec 2026: "also give
// me a PDF of 403 and like wise for every such OTP passed"); the same day the same look for every critical OTP's result
// (PH Master, Absent → Present: "once sanctioned ... should get the result of the message like the attached").
// A4: a navy heading, the sanction (who sanctioned, when, who asked, what changed), then the rows, on as many pages as they
// need. Compressed, with the logo stored once, so a list of a few hundred people stays well under Telegram's limit (the
// report-table PDF draws the logo again on every page and is not compressed: 19 MB for 403 people).
// Records: shared/pay-lists.mjs → payListRecord; shared/sanction-results.mjs → holidayResultRecord, correctionResultRecord.
import PDFDocument from 'pdfkit';
import {readFileSync} from 'node:fs';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {formatDisplayDateTime} from '../../shared/date-time-format.mjs';
import {reportPdfFont as fontFor,reportPdfText,registerReportPdfFonts} from './report-pdf-text.mjs';
import {laterMonthsNote} from '../../shared/salary-rerun.mjs';
import {sheetResultParts,sheetResultFooter} from '../../shared/site-sheet-change-result.mjs';

// The logo file is 594 KB; drawn 70 × 30 points it needs a few hundred pixels. Made once, the first time a PDF is built;
// without it (the picture cannot be drawn) the PDF has no logo rather than no PDF.
let smallLogo=null;
const logoForPdf=()=>smallLogo??=(async()=>{
 const picture=await loadImage(readFileSync(new URL('../../public/pulse-logo.png',import.meta.url)));
 const scale=Math.min(1,280/picture.width,120/picture.height),canvas=createCanvas(Math.max(1,Math.round(picture.width*scale)),Math.max(1,Math.round(picture.height*scale)));
 canvas.getContext('2d').drawImage(picture,0,0,canvas.width,canvas.height);
 return canvas.toBuffer('image/png');
})().catch(()=>null);
const C={navy:'#10284c',muted:'#65758b',line:'#9aa5b4',soft:'#eef2f7',white:'#ffffff',green:'#15803d',red:'#b91c1c'};
const MARGIN=36,ROW=16,FOOT=40;
const clean=value=>reportPdfText(value).replace(/\s+/g,' ').trim();
const when=value=>formatDisplayDateTime(value)+' IST';

function collect(doc){
 const chunks=[];doc.on('data',chunk=>chunks.push(chunk));
 return new Promise((resolve,reject)=>{doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject);});
}
// One line in its cell: a value too long for the column is cut with an ellipsis.
function fit(doc,value,width){
 const full=clean(value);
 if(doc.widthOfString(full)<=width)return full;
 let cut=full;
 while(cut.length>1&&doc.widthOfString(cut+'…')>width)cut=cut.slice(0,-1);
 return cut.trimEnd()+'…';
}

// The sanction lines every result shows first.
export function sanctionFacts(record){
 return [
  ['Sanctioned by',`The OTP of ${record.sanctionedBy}`],
  ['Sanctioned on',when(record.sanctionedAt)],
  ['OTP sent to',(record.sentTo||[]).join(', ')||'—'],
  ['OTP entered by',record.enteredBy||'—'],
  ['Asked by',`${record.askedBy}${record.askedLogin&&record.askedLogin!==record.askedBy?` (${record.askedLogin})`:''}${record.askedAt?` on ${when(record.askedAt)}`:''}`],
 ];
}

// title: the heading; subtitle: its second line; facts: [[label,value]]; notes: [text] written in full under the facts
// (a reason or remark too long for one line); tables: [{title,columns:[{label,width?,tone?}],rows:[[cells]]}] (a column
// without a width shares what is left); footer: the words before the page number.
// A cell may be {chip:[left,right],text}: two small squares in those colours before the text (Site Sheet vs Trip Card's two
// colours of a change). more: further parts [{title,subtitle,facts,notes,tables}], each starting on a new page with its own
// heading (the same result in Hindi after the English pages). A heading or label in Hindi is drawn in the Hindi font.
export async function buildSanctionPdf({title,subtitle,facts=[],notes=[],tables=[],more=[],footer,sanctionedAt,stampWord='sanctioned'}){
 const doc=new PDFDocument({size:'A4',margin:MARGIN,bufferPages:true,compress:true,info:{Title:clean(title),Author:'Caliber Pulse-II'}});
 registerReportPdfFonts(doc);
 const done=collect(doc),logo=await logoForPdf(),image=logo?doc.openImage(logo):null;
 const left=MARGIN,width=doc.page.width-2*MARGIN,bottom=()=>doc.page.height-MARGIN-FOOT;

 // The heading and the sanction, on the first page of a part.
 let y=MARGIN;
 // continued: the word a table's heading takes on its next pages, in the language of the part.
 function part({title,subtitle,facts=[],notes=[],tables=[],continued='continued'}){
 doc.roundedRect(left,y,width,54,6).fill(C.navy);
 if(image)doc.image(image,left+width-82,y+12,{fit:[70,30]});
 doc.fillColor(C.white).font(fontFor(title,true)).fontSize(16).text(fit(doc,title,width-110),left+14,y+10,{lineBreak:false});
 doc.fillColor('#dce8ff').font(fontFor(subtitle)).fontSize(10).text(fit(doc,subtitle,width-110),left+14,y+33,{lineBreak:false});
 y+=66;
 const factsHeight=facts.length*15+14;
 doc.roundedRect(left,y,width,factsHeight,5).fill(C.soft);
 facts.forEach(([label,value],i)=>{
  const row=y+8+i*15;
  doc.fillColor(C.muted).font(fontFor(label,true)).fontSize(9).text(label,left+12,row,{lineBreak:false});
  doc.fillColor(C.navy).font(fontFor(value)).fontSize(9).text(fit(doc,value,width-140),left+122,row,{lineBreak:false});
 });
 y+=factsHeight+12;
 for(const note of notes.map(clean).filter(Boolean)){
  doc.font(fontFor(note)).fontSize(9);
  const height=doc.heightOfString(note,{width});
  if(y+height>bottom()){doc.addPage();y=MARGIN;}
  doc.fillColor(C.navy).text(note,left,y,{width});
  y+=height+6;
 }
 y+=4;

 // A table that runs over as many pages as it needs, its column heading again at the top of each page.
 function table({title:heading,columns,rows}){
  const fixed=columns.reduce((sum,c)=>sum+(c.width||0),0),flexible=columns.filter(c=>!c.width).length;
  const widths=columns.map(c=>c.width||Math.max(40,(width-fixed)/Math.max(1,flexible)));
  let label=heading;
  const head=()=>{
   doc.fillColor(C.navy).font(fontFor(label,true)).fontSize(11).text(label,left,y,{lineBreak:false});y+=17;
   let x=left;
   columns.forEach((column,c)=>{doc.rect(x,y,widths[c],ROW+2).fill(C.navy);doc.fillColor(C.white).font(fontFor(column.label,true)).fontSize(8.5).text(fit(doc,column.label,widths[c]-10),x+5,y+5,{lineBreak:false});x+=widths[c];});
   y+=ROW+2;
  };
  if(y+60>bottom()){doc.addPage();y=MARGIN;}
  head();
  if(!rows.length){doc.fillColor(C.muted).font('Helvetica').fontSize(9).text('Nobody.',left+5,y+5,{lineBreak:false});y+=ROW+12;return;}
  rows.forEach((cells,index)=>{
   if(y+ROW>bottom()){doc.addPage();y=MARGIN;label=`${heading} (${continued})`;head();}
   let x=left;
   columns.forEach((column,c)=>{
    doc.rect(x,y,widths[c],ROW).fill(index%2?C.soft:C.white);
    doc.strokeColor(C.line).lineWidth(.4).rect(x,y,widths[c],ROW).stroke();
    const cell=cells[c],chip=cell&&typeof cell==='object'&&Array.isArray(cell.chip)?cell.chip:null,value=String((chip?cell.text:cell)??''),tone=value==='Added'?C.green:column.tone||C.navy;
    if(chip){doc.rect(x+5,y+4,8,8).fill(chip[0]);doc.rect(x+13,y+4,8,8).fill(chip[1]||chip[0]);doc.strokeColor(C.line).lineWidth(.4).rect(x+5,y+4,16,8).stroke();}
    const pad=chip?26:5;
    doc.fillColor(tone).font(fontFor(value,c===0)).fontSize(9).text(fit(doc,value,widths[c]-pad-5),x+pad,y+4,{lineBreak:false});
    x+=widths[c];
   });
   y+=ROW;
  });
  y+=14;
 }
 for(const one of tables)table(one);
 }
 part({title,subtitle,facts,notes,tables});
 for(const next of more){doc.addPage();y=MARGIN;part(next);}

 const pages=doc.bufferedPageRange();
 for(let n=0;n<pages.count;n++){
  doc.switchToPage(n);
  const keep=doc.page.margins.bottom;doc.page.margins.bottom=0;
  const foot=doc.page.height-MARGIN-12;
  doc.strokeColor(C.line).lineWidth(.5).moveTo(left,foot-8).lineTo(left+width,foot-8).stroke();
  doc.fillColor(C.muted).font('Helvetica').fontSize(7.5)
   .text(fit(doc,`Caliber Pulse-II · ${footer} · ${stampWord} ${formatDisplayDateTime(sanctionedAt)} · Page ${n+1} of ${pages.count}`,width),left,foot,{width,align:'center',lineBreak:false});
  doc.page.margins.bottom=keep;
 }
 doc.end();
 return done;
}

// A No-PH / Mess exemption list change: every person on the list after it, then who left it.
export function buildPayListPdf(record){
 const sr=34,id=82,change=96;
 return buildSanctionPdf({
  title:`Pulse-II · ${record.label}`,subtitle:`${clean(record.site)} · ${record.total} ${record.total===1?'person':'people'} on the list after this change`,
  facts:[...sanctionFacts(record),['Change',`${record.addedCount} added, ${record.removedCount} removed`],
   ['Effect',`For these people ${record.effect}, in every salary sheet worked out after the OTP.`],['Reference',String(record.requestId||'—')]],
  tables:[
   {title:`People on the ${record.label} (Employee ID order)`,columns:[{label:'Sr',width:sr},{label:'Employee ID',width:id},{label:'Name (Employee Master)'},{label:'Change',width:change}],
    rows:record.people.map((p,i)=>[i+1,p.employeeId,p.name,p.change])},
   ...(record.removed.length?[{title:'Removed from the list',columns:[{label:'Sr',width:sr},{label:'Employee ID',width:id},{label:'Name',tone:C.red}],
    rows:record.removed.map((p,i)=>[i+1,p.employeeId,p.name])}]:[]),
  ],
  footer:`${record.label} · ${record.site}`,sanctionedAt:record.sanctionedAt,
 });
}

// A PH Master change: the holiday, its dates and every site it covers.
export function buildHolidayResultPdf(record){
 const added=record.action!=='remove';
 return buildSanctionPdf({
  title:`Pulse-II · PH Master · holiday ${added?'added':'removed'}`,subtitle:`${clean(record.name)} · ${record.sites.length} site${record.sites.length===1?'':'s'}`,
  facts:[...sanctionFacts(record),['Change',added?'Added to the PH calendar':'Removed from the PH calendar'],
   ['Effect',added?'A paid public holiday on that date for the sites below (not for people on their No-PH list).':'No public holiday on that date any more for the sites below.'],
   ['Reference',String(record.requestId||'—')]],
  notes:record.reason?[`Reason: ${record.reason}`]:[],
  // One row per site, so a region or "All sites" line names every site in full (a list in one cell would be cut short).
  tables:[{title:'Holiday, site by site',columns:[{label:'Sr',width:34},{label:'Date',width:78},{label:'Holiday'},{label:'Entered for',width:110},{label:'Site'}],
   rows:record.holidays.flatMap(h=>(h.sites.length?h.sites:['—']).map(site=>[h.date,record.name,h.scopeLabel,site])).map((row,i)=>[i+1,...row])}],
  footer:`PH Master · ${record.name}`,sanctionedAt:record.sanctionedAt,
 });
}

// Absent → Present (the Final Attendance Roster, one day or many; HR Pulse's attendance change).
export function buildCorrectionResultPdf(record){
 const shift=record.items.some(item=>item.shift),times=record.items.some(item=>item.times);
 return buildSanctionPdf({
  title:`Pulse-II · Absent → Present`,subtitle:`${clean(record.site)} · ${record.items.length} day${record.items.length===1?'':'s'} · ${record.source}`,
  facts:[...sanctionFacts(record),['Change',`${record.items.length} day${record.items.length===1?'':'s'} made Present (P)`],['Reference',String(record.requestId||'—')]],
  notes:[...record.reasons.map(r=>`Reason: ${r}`),...record.remarks.map(r=>`Remark: ${r}`)],
  tables:[{title:'Days made Present',columns:[{label:'Sr',width:34},{label:'Date',width:72},...(shift?[{label:'Shift',width:44}]:[]),{label:'Employee ID',width:82},{label:'Name'},
   ...(times?[{label:'Duty times',width:84}]:[]),{label:'Change',width:56}],
   rows:record.items.map((item,i)=>[i+1,item.date,...(shift?[item.shift||'']:[]),item.employeeId,item.name,...(times?[item.times||'']:[]),'A → P'])}],
  footer:`Absent → Present · ${record.site}`,sanctionedAt:record.sanctionedAt,
 });
}

// The PDF that goes with the OTP of an Absent → Present request (owner, 7 Dec 2026: "also attach a pdf with this to read"):
// every day of the request (the OTP message names the first 25), each person's salary scheme and the tentative loss if it
// is passed. It holds no OTP. Record: server/routes/final-roster.mjs → requestRecord.
export function buildCorrectionRequestPdf(record){
 const money=record.money||{days:0,loss:0,unknown:0,schemes:[]},rs=value=>value?rupees(value):'—';
 const people=new Map();
 for(const item of record.items){const p=people.get(item.employeeId)||{...item,days:0,loss:0};p.days++;p.loss+=item.rate||0;people.set(item.employeeId,p);}
 return buildSanctionPdf({
  title:'Pulse-II · Absent → Present · waiting for the OTP',subtitle:`${clean(record.site)} · ${record.items.length} day${record.items.length===1?'':'s'} · ${people.size} ${people.size===1?'person':'people'} · tentative loss ${rupees(money.loss)}`,
  facts:[['Asked by',`${record.askedBy}${record.askedAt?` on ${when(record.askedAt)}`:''}`],['OTP sent to',(record.sentTo||[]).join(', ')||'—'],['OTP valid till',record.expiresAt?when(record.expiresAt):'—'],
   ['If passed',`${record.items.length} Absent day${record.items.length===1?'':'s'} become Present (P) and ${record.items.length===1?'is':'are'} paid`],
   ['Tentative loss',`${rupees(money.loss)} for ${money.days} day${money.days===1?'':'s'}${money.unknown?` · ${money.unknown} with no salary line, not counted`:''}`],
   ...money.schemes.map(s=>[s.label,`${s.days} day${s.days===1?'':'s'} · ${rupees(s.loss)}`]),['Reference',String(record.requestId||'—')]],
  notes:[...record.reasons.map(r=>`Reason: ${r}`),...record.remarks.map(r=>`Remark: ${r}`),"Tentative: one day at the person's own per-day rate. PF, OT, ex-gratia, mess and deductions are not counted.",
   'Nothing has changed yet. The days become Present only when the OTP in the Telegram message is entered. This PDF holds no OTP.'],
  tables:[
   {title:'Person-wise',columns:[{label:'Sr',width:30},{label:'Employee ID',width:82},{label:'Name'},{label:'Salary scheme',width:84},{label:'Days',width:40},{label:'Rate a day',width:70},{label:'Loss',width:76}],
    rows:[...[...people.values()].map((p,i)=>[i+1,p.employeeId,p.name,p.scheme,p.days,rs(p.rate),rs(p.loss)]),['','','Total','',money.days,'',rupees(money.loss)]]},
   {title:'Every day of the request',columns:[{label:'Sr',width:30},{label:'Date',width:72},{label:'Employee ID',width:82},{label:'Name'},{label:'Salary scheme',width:84},{label:'Loss',width:76}],
    rows:record.items.map((item,i)=>[i+1,item.date,item.employeeId,item.name,item.scheme,rs(item.rate)])}],
  footer:`Absent → Present, waiting for the OTP · ${record.site}`,sanctionedAt:record.askedAt,stampWord:'asked',
 });
}

// Site Sheet vs Trip Card: the lines changed with the Director OTP, the English pages first and the same in Hindi after
// them, each line with its two colours (owner, 6 Dec 2026). Record: shared/site-sheet-change-result.mjs → sheetResultRecord.
export function buildSheetChangeResultPdf(record){
 const {en,hi}=sheetResultParts(record);
 return buildSanctionPdf({...en,more:[hi],footer:sheetResultFooter(record),sanctionedAt:record.sanctionedAt});
}

// The salary re-run of a month (owner, 5 Dec 2026): the sanction, then Sr-wise per site each scheme's old sheet → new sheet with
// the people changed and the amount to pay before and after, the person lines of each site re-run, and the sites not re-run
// with why. Record: server/routes/salary-rerun.mjs → resultRecord.
const RERUN_FIELD_LABEL={payableDays:'Payable days',otDays:'OT days',phDays:'PH days',phWorkedDays:'PH worked',present:'Present',holidays:'Holidays',od:'OD',paidLeave:'Paid leave',
 absent:'Absent',gross:'Gross',mess:'Mess',deductions:'Deductions',net:'Net',exGratia:'Ex-gratia',toPay:'To pay'};
const rupees=value=>`Rs ${Math.round(Number(value)||0).toLocaleString('en-IN')}`;
const signed=value=>{const r=Math.round(Number(value)||0);return `${r>0?'+':r<0?'-':''}${rupees(Math.abs(r))}`;};
const figure=value=>value===null||value===undefined?'—':String(Math.round(Number(value)*100)/100);
export function buildRerunResultPdf(record){
 const results=record.siteResults||[],done=results.filter(s=>s.outcome==='done'),not=results.filter(s=>s.outcome!=='done');
 const OUTCOME={done:'Re-run',skipped:'Skipped',failed:'Failed','no-change':'No change','not-locked':'Not locked',skip:'Skipped',stopped:'Not reached','not-reached':'Not reached'};
 const money=[{label:'To pay before',width:74},{label:'To pay after',width:74},{label:'Difference',width:70}];
 return buildSanctionPdf({
  title:`Salary re-run · ${record.monthLabel}`,subtitle:`${done.length} site${done.length===1?'':'s'} re-run · ${record.people||0} ${record.people===1?'person':'people'} changed · ${signed(record.difference)}`,
  facts:[...sanctionFacts(record),['Sites re-run',done.map(s=>s.site).join(', ')||'None'],['Reference',String(record.id||'—')]],
  notes:[...(record.reason?[`Reason: ${record.reason}`]:[]),...(record.note?[record.note]:[]),
   // The later months each re-run site has locked or saved on this month's old figures: re-run next.
   ...done.filter(x=>laterMonthsNote(x.laterMonths)).map(x=>`${x.site}: ${laterMonthsNote(x.laterMonths)}`)],
  tables:[
   {title:'Sheets, Sr-wise per site',columns:[{label:'Sr',width:28},{label:'Site'},{label:'Scheme',width:70},{label:'Old sheet',width:58},{label:'New sheet',width:58},{label:'People',width:42},...money],
    rows:done.flatMap(s=>s.schemes.filter(x=>x.oldCalcNo).map(x=>[s.site,x.label,x.oldCalcNo,x.newCalcNo||'kept',x.people,rupees(x.oldToPay),rupees(x.newToPay),signed(x.newToPay-x.oldToPay)])).map((row,i)=>[i+1,...row])},
   ...done.map((s,n)=>({title:`Sr ${n+1} · ${s.site}: people whose pay changed`,columns:[{label:'Sr',width:28},{label:'Employee ID',width:72},{label:'Name',width:110},{label:'Scheme',width:56},{label:'Change'},{label:'To pay before',width:68},{label:'To pay after',width:68}],
    rows:(s.changes||[]).map((c,i)=>{const pay=c.fields.find(f=>f.field==='toPay')||{};return [i+1,c.employeeId,c.name,c.scheme,c.change==='changed'?c.fields.filter(f=>f.field!=='toPay').map(f=>`${RERUN_FIELD_LABEL[f.field]||f.field} ${figure(f.from)} → ${figure(f.to)}`).join('; '):c.change==='added'?'Added':'Removed',
     pay.from===null||pay.from===undefined?'—':rupees(pay.from),pay.to===null||pay.to===undefined?'—':rupees(pay.to)];})})),
   ...(not.length?[{title:'Sites not re-run',columns:[{label:'Sr',width:28},{label:'Site',width:120},{label:'Result',width:70},{label:'Why'}],rows:not.map((s,i)=>[i+1,s.site,OUTCOME[s.outcome]||s.outcome,s.reason||''])}]:[]),
  ],
  footer:`Salary re-run · ${record.monthLabel}`,sanctionedAt:record.sanctionedAt,
 });
}

// The PDF of a No-PH / Mess exemption list change sanctioned with its OTP (owner, 5 Dec 2026: "also give me a PDF of 403 and
// like wise for every such OTP passed"). A4: the sanction (who sanctioned, when, who asked, what changed), then every person on
// the list after it, then who left it. Compressed, with the logo stored once, so a list of a few hundred people stays well
// under Telegram's limit (the report-table PDF draws the logo again on every page and is not compressed: 19 MB for 403 people).
// record: shared/pay-lists.mjs → payListRecord.
import PDFDocument from 'pdfkit';
import {readFileSync} from 'node:fs';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {formatDisplayDateTime} from '../../shared/date-time-format.mjs';
import {reportPdfFont as fontFor,reportPdfText,registerReportPdfFonts} from './report-pdf-text.mjs';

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

function collect(doc){
 const chunks=[];doc.on('data',chunk=>chunks.push(chunk));
 return new Promise((resolve,reject)=>{doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject);});
}
// One line in its cell: a name too long for the column is cut with an ellipsis.
function fit(doc,value,width){
 const full=clean(value);
 if(doc.widthOfString(full)<=width)return full;
 let cut=full;
 while(cut.length>1&&doc.widthOfString(cut+'…')>width)cut=cut.slice(0,-1);
 return cut.trimEnd()+'…';
}

export async function buildPayListPdf(record){
 const doc=new PDFDocument({size:'A4',margin:MARGIN,bufferPages:true,compress:true,info:{Title:`${record.label} · ${record.site}`,Author:'Caliber Pulse-II'}});
 registerReportPdfFonts(doc);
 const done=collect(doc),logo=await logoForPdf(),image=logo?doc.openImage(logo):null;
 const left=MARGIN,width=doc.page.width-2*MARGIN,bottom=()=>doc.page.height-MARGIN-FOOT;
 const when=value=>formatDisplayDateTime(value)+' IST';

 // The heading and the sanction, on the first page.
 let y=MARGIN;
 doc.roundedRect(left,y,width,54,6).fill(C.navy);
 if(image)doc.image(image,left+width-82,y+12,{fit:[70,30]});
 doc.fillColor(C.white).font('Helvetica-Bold').fontSize(16).text(fit(doc,`Pulse-II · ${record.label}`,width-110),left+14,y+10,{lineBreak:false});
 doc.fillColor('#dce8ff').font('Helvetica').fontSize(10).text(`${clean(record.site)} · ${record.total} ${record.total===1?'person':'people'} on the list after this change`,left+14,y+33,{lineBreak:false});
 y+=66;
 const facts=[
  ['Sanctioned by',record.sanctionedBy==='Mohit Chadda'?"Mohit Chadda's OTP":`The OTP of the ${record.sanctionedBy}`],
  ['Sanctioned on',when(record.sanctionedAt)],
  ['OTP sent to',(record.sentTo||[]).join(', ')||'—'],
  ['OTP entered by',record.enteredBy||'—'],
  ['Asked by',`${record.askedBy}${record.askedLogin&&record.askedLogin!==record.askedBy?` (${record.askedLogin})`:''} on ${when(record.askedAt)}`],
  ['Change',`${record.addedCount} added, ${record.removedCount} removed`],
  ['Effect',`For these people ${record.effect}, in every salary sheet worked out after the OTP.`],
  ['Reference',String(record.requestId||'—')],
 ];
 const factsHeight=facts.length*15+14;
 doc.roundedRect(left,y,width,factsHeight,5).fill(C.soft);
 facts.forEach(([label,value],i)=>{
  const row=y+8+i*15;
  doc.fillColor(C.muted).font('Helvetica-Bold').fontSize(9).text(label,left+12,row,{lineBreak:false});
  doc.fillColor(C.navy).font(fontFor(value)).fontSize(9).text(fit(doc,value,width-140),left+122,row,{lineBreak:false});
 });
 y+=factsHeight+16;

 // A table that runs over as many pages as it needs, its column heading again at the top of each page.
 function table(title,columns,rows){
  const heading=()=>{
   doc.fillColor(C.navy).font('Helvetica-Bold').fontSize(11).text(title,left,y,{lineBreak:false});y+=17;
   let x=left;
   columns.forEach(column=>{doc.rect(x,y,column.width,ROW+2).fill(C.navy);doc.fillColor(C.white).font('Helvetica-Bold').fontSize(8.5).text(column.label,x+5,y+5,{lineBreak:false});x+=column.width;});
   y+=ROW+2;
  };
  if(y+60>bottom()){doc.addPage();y=MARGIN;}
  heading();
  if(!rows.length){doc.fillColor(C.muted).font('Helvetica').fontSize(9).text('Nobody.',left+5,y+5,{lineBreak:false});y+=ROW+12;return;}
  rows.forEach((cells,index)=>{
   if(y+ROW>bottom()){doc.addPage();y=MARGIN;title=title.replace(/( \(continued\))?$/,' (continued)');heading();}
   let x=left;
   columns.forEach((column,c)=>{
    doc.rect(x,y,column.width,ROW).fill(index%2?C.soft:C.white);
    doc.strokeColor(C.line).lineWidth(.4).rect(x,y,column.width,ROW).stroke();
    const value=String(cells[c]??''),tone=value==='Added'?C.green:column.tone||C.navy;
    doc.fillColor(tone).font(fontFor(value,c===0)).fontSize(9).text(fit(doc,value,column.width-10),x+5,y+4,{lineBreak:false});
    x+=column.width;
   });
   y+=ROW;
  });
  y+=14;
 }
 const sr=34,id=82,change=96,name=width-sr-id-change;
 table(`People on the ${record.label} (Employee ID order)`,[{label:'Sr',width:sr},{label:'Employee ID',width:id},{label:'Name (Employee Master)',width:name},{label:'Change',width:change}],
  record.people.map((p,i)=>[i+1,p.employeeId,p.name,p.change]));
 if(record.removed.length)table('Removed from the list',[{label:'Sr',width:sr},{label:'Employee ID',width:id},{label:'Name',width:name+change,tone:C.red}],
  record.removed.map((p,i)=>[i+1,p.employeeId,p.name]));

 const pages=doc.bufferedPageRange();
 for(let n=0;n<pages.count;n++){
  doc.switchToPage(n);
  const keep=doc.page.margins.bottom;doc.page.margins.bottom=0;
  const foot=doc.page.height-MARGIN-12;
  doc.strokeColor(C.line).lineWidth(.5).moveTo(left,foot-8).lineTo(left+width,foot-8).stroke();
  doc.fillColor(C.muted).font('Helvetica').fontSize(7.5)
   .text(fit(doc,`Caliber Pulse-II · ${record.label} · ${record.site} · sanctioned ${formatDisplayDateTime(record.sanctionedAt)} · Page ${n+1} of ${pages.count}`,width),left,foot,{width,align:'center',lineBreak:false});
  doc.page.margins.bottom=keep;
 }
 doc.end();
 return done;
}

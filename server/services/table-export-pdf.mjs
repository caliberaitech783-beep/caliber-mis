import PDFDocument from 'pdfkit';
import {readFileSync} from 'node:fs';
const pulseReportLogo=readFileSync(new URL('../../public/pulse-logo.png',import.meta.url));
import {reportTime12} from '../../shared/report-time-format.mjs';
import {reportPdfFont as fontFor,reportPdfText,registerReportPdfFonts,fittingReportText as fittingCellText} from './report-pdf-text.mjs';
import {formatDisplayDateTime} from '../../shared/date-time-format.mjs';
import {withSerialColumn,isSerialColumn,serialTone,SERIAL_TONE_COLOURS} from '../../shared/serial-column.mjs';

// Report tables match Excel TableStyleLight15 in both application themes;
// black cell outlines and existing red alert highlights remain explicit.
const COLORS={navy:'#10284c',muted:'#65758b',line:'#000000',soft:'#f2f2f2',white:'#ffffff',highlight:'#f8caca'};
const clean=(value,fallback='—')=>reportPdfText(value).split(/\r?\n/).map(line=>line.replace(/\s+/g,' ').trim()).filter(Boolean).join('\n')||fallback;

function collect(doc){
  const chunks=[];
  doc.on('data',(chunk)=>chunks.push(chunk));
  return new Promise((resolve,reject)=>{doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject)});
}

// A column's share of the page follows its heading and, since 16 Nov 2026, its text too (the longest line of most of its
// cells), so a long reason or breakdown column gets room to wrap in a few lines while dates and shifts stay narrow.
const typicalLength=(rows,index)=>{
  // Measured on the text as the PDF draws it (arrows written as -> and so on).
  const lengths=rows.slice(0,400).map(row=>Math.max(0,...clean(row[index],'').split('\n').map(line=>line.length))).sort((a,b)=>a-b);
  return lengths.length?lengths[Math.floor((lengths.length-1)*.9)]:0;
};
function columnWidths(columns,width,rows=[]){
  const minimum=Math.min(columns.length>16?39:48,width/Math.max(1,columns.length));
  const remaining=Math.max(0,width-(minimum*columns.length));
  const weights=columns.map((column,index)=>Math.max(.75,Math.min(3.2,Math.max(clean(column.label,'Field').length/12,typicalLength(rows,index)/14))));
  const total=weights.reduce((sum,value)=>sum+value,0);
  return weights.map((weight)=>minimum+(remaining*(weight/total)));
}

// Narrow reports have room for larger, easier-to-read text; wide ones keep the compact size so every column still fits.
function tableFontSize(columnCount){
  return columnCount<=7?10:columnCount<=10?9:columnCount<=13?8.2:columnCount<=17?7.4:6.6;
}

// Text size chosen in Smart Print (owner, 6 Dec 2026: "A3 page big font, fit to page"): the columns still share the page
// width, so a bigger text wraps into more lines and the report runs to more pages; nothing is cut off.
const FONT_SCALES={normal:1,big:1.25,extra:1.5};
export const tableExportFontScale=value=>FONT_SCALES[String(value??'').trim().toLowerCase()]||1;
const safeScale=value=>Math.min(1.5,Math.max(1,Number(value)||1));

function drawReportHeading(doc,title,count){
  const left=doc.page.margins.left,width=doc.page.width-doc.page.margins.left-doc.page.margins.right,y=doc.y;
  doc.font(fontFor(title,true)).fontSize(16);
  const titleHeight=doc.heightOfString(clean(title),{width:width-26});
  const headingHeight=Math.max(50,titleHeight+34);
  doc.roundedRect(left,y,width,headingHeight,6).fill(COLORS.navy);
  doc.fillColor(COLORS.white).text(clean(title),left+13,y+10,{width:width-26});
  doc.fillColor('#dce8ff').font('Helvetica').fontSize(8.5).text(`${count.toLocaleString('en-IN')} record${count===1?'':'s'} exported`,left+13,y+titleHeight+18,{width:width-26,lineBreak:false});
  doc.y=y+headingHeight+11;
}

function drawColumnHeader(doc,columns,widths,fontSize=6.6){
  const headerSize=fontSize+.1;
  const left=doc.page.margins.left,y=doc.y;
  doc.font('Helvetica-Bold').fontSize(headerSize);
  const height=Math.max(25,...columns.map((column,index)=>doc.font(fontFor(column.label,true)).heightOfString(clean(column.label,'Field'),{width:widths[index]-8,lineGap:1})+9));
  let x=left;
  // Owner, 16 Nov 2026: PDF, Excel and print styled alike. The heading row is navy with white bold text wrapped inside
  // its column and centred, as the Excel heading row is.
  columns.forEach((column,index)=>{
    doc.rect(x,y,widths[index],height).fill(COLORS.navy);
    doc.strokeColor(COLORS.line).lineWidth(.45).rect(x,y,widths[index],height).stroke();
    doc.fillColor(COLORS.white).font(fontFor(column.label,true)).fontSize(headerSize).text(clean(column.label,'Field'),x+4,y+4,{width:widths[index]-8,height:height-8,lineGap:1,align:'center'});
    x+=widths[index];
  });
  doc.y=y+height;
}

function drawTablePage(doc,drawHeading,columns,widths,fontSize){
  drawHeading();
  drawColumnHeader(doc,columns,widths,fontSize);
  return doc.y;
}

function footer(doc,generatedAt,light=false){
  // The logo is put into the file once and drawn on every page (28 Dec 2026: it was stored again on each page, about 0.7 MB a page).
  const pages=doc.bufferedPageRange(),logo=light?null:doc.openImage(pulseReportLogo);
  for(let index=0;index<pages.count;index++){
    doc.switchToPage(index);
    if(logo)doc.image(logo,doc.page.margins.left,doc.page.height-62,{fit:[72,28]});
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5).text(`Caliber Pulse | Generated ${formatDisplayDateTime(generatedAt??new Date())} | Page ${index+1} of ${pages.count}`,doc.page.margins.left,doc.page.height-47,{width:doc.page.width-doc.page.margins.left-doc.page.margins.right,align:'center',lineBreak:false});
  }
}

function drawTable(doc,{title,columns=[],rows=[],highlights=[],fontScale=1},drawHeading=()=>drawReportHeading(doc,title,rows.length)){
  ({columns,rows}=withSerialColumn(columns,rows.map(row=>row.map(reportTime12))));
  const highlighted=new Set(highlights);
  const fontSize=tableFontSize(columns.length)*safeScale(fontScale);
  const width=doc.page.width-doc.page.margins.left-doc.page.margins.right,widths=columnWidths(columns,width,rows),bottom=doc.page.height-68;// clear of the logo and page line at the foot (the logo starts 62 pt above the edge)
  let pageStart=drawTablePage(doc,drawHeading,columns,widths,fontSize),y=pageStart;
  const newTablePage=()=>{doc.addPage();pageStart=drawTablePage(doc,drawHeading,columns,widths,fontSize);y=pageStart;};
  if(!rows.length)doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(10).text('No records are available for this report.',doc.page.margins.left,y+16,{width});
  rows.forEach((row,rowIndex)=>{
    let remaining=columns.map((_,index)=>clean(row[index])),continuation=false;
    do{
      doc.font('Helvetica').fontSize(fontSize);
      const fullHeight=Math.max(25,...remaining.map((value,index)=>doc.font(fontFor(value)).heightOfString(value,{width:widths[index]-8,lineGap:1})+9));
      if(y>pageStart&&y+fullHeight>bottom)newTablePage();
      doc.font('Helvetica').fontSize(fontSize);
      const available=bottom-y;
      const pieces=remaining.map((value,index)=>fittingCellText(doc,value,widths[index]-8,available-9,fontSize));
      const values=pieces.map(([value])=>value);
      // Keep the serial number and a short job reference on continuation pages for identification.
      if(continuation)[0,1].forEach((index)=>{if(!values[index]&&String(row[index]??'').length<=80)values[index]=clean(row[index]);});
      const height=Math.min(available,Math.max(25,...values.map((value,index)=>doc.font(fontFor(value)).heightOfString(value,{width:widths[index]-8,lineGap:1})+9)));
      let x=doc.page.margins.left;
      columns.forEach((_,columnIndex)=>{
        // Owner, 17 Nov 2026: the Sr. No. cell is red for 1-5, orange for 6-10 and green after, in white bold figures.
        const serialColour=isSerialColumn(columns[columnIndex])?SERIAL_TONE_COLOURS[serialTone(row[columnIndex])]:undefined;
        doc.rect(x,y,widths[columnIndex],height).fill(serialColour||(highlighted.has(rowIndex)?COLORS.highlight:rowIndex%2===0?COLORS.white:COLORS.soft));
        if(serialColour)doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(fontSize).text(values[columnIndex],x+4,y+4,{width:widths[columnIndex]-8,height:height-8,lineGap:1,align:'center'});
        else doc.fillColor(columns[columnIndex].tone==='error'?'#b91c1c':columns[columnIndex].tone==='corrected'?'#15803d':COLORS.navy).font(fontFor(values[columnIndex])).fontSize(fontSize).text(values[columnIndex],x+4,y+4,{width:widths[columnIndex]-8,height:height-8,lineGap:1});
        doc.strokeColor(COLORS.line).lineWidth(.45).rect(x,y,widths[columnIndex],height).stroke();
        x+=widths[columnIndex];
      });
      remaining=pieces.map(([,rest])=>rest);
      y+=height;doc.y=y;
      if(remaining.some(Boolean)){newTablePage();continuation=true;}
    }while(remaining.some(Boolean));
  });
}

function createTableDocument(title,generatedAt,pageSize,light=false){
  const info={Title:clean(title),Author:'Caliber Pulse'};
  if(generatedAt!==undefined)info.CreationDate=new Date(generatedAt);
  // A3 stays the default; Smart Print exports may ask for A4 and the columns are fitted to that width.
  const doc=new PDFDocument({size:'A3',layout:'landscape',margin:28,bufferPages:true,compress:light,info,...(String(pageSize).toUpperCase()==='A4'?{size:'A4'}:{})});
  registerReportPdfFonts(doc);
  return doc;
}

export async function buildTableExportPdf({title='Caliber Pulse report',columns=[],rows=[],highlights=[],pageSize='A3',fontScale=1}={}){
  const doc=createTableDocument(title,undefined,pageSize),result=collect(doc);
  drawTable(doc,{title,columns,rows,highlights,fontScale});
  footer(doc);doc.end();return result;
}

/** One site PDF: title identifies the site; subtitle carries its reporting window. */
// light (owner, 28 Dec 2026: "remove the logo also and other unnecessary things ... make the data light"): a daily file sent on
// Telegram has no logo and no coloured title band, and is stored compressed. Other reports are unchanged.
export async function buildTableBundlePdf({title='Caliber Pulse report',subtitle='',tables=[],generatedAt=new Date(),pageSize='A3',fontScale=1,light=false}={}){
  const sections=tables.length?tables.filter((table,index)=>index===0||table.rows?.length):[{title:'Report',columns:[],rows:[]}];
  const doc=createTableDocument(title,generatedAt,pageSize,light),result=collect(doc);
  sections.forEach((table,index)=>{
    if(index)doc.addPage();
    drawTable(doc,{...table,fontScale},()=>{
      if(light){doc.fillColor(COLORS.navy).font(fontFor(title,true)).fontSize(13).text(clean(title),doc.page.margins.left,doc.y,{width:doc.page.width-doc.page.margins.left-doc.page.margins.right});doc.y+=4;}
      else drawReportHeading(doc,title,table.rows?.length||0);
      const left=doc.page.margins.left,width=doc.page.width-left-doc.page.margins.right;
      if(clean(subtitle,'')){
        doc.fillColor(COLORS.muted).font(fontFor(subtitle)).fontSize(9).text(clean(subtitle),left,doc.y,{width});
        doc.y+=8;
      }
      const sectionTitle=clean(table.title,'Report');
      doc.fillColor(COLORS.navy).font(fontFor(sectionTitle,true)).fontSize(11).text(sectionTitle,left,doc.y,{width});
      doc.y+=9;
    });
  });
  footer(doc,generatedAt,light);doc.end();return result;
}

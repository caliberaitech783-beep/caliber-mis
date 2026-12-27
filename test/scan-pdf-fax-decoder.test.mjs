// A black-and-white (fax-compressed) scan PDF must be drawn with its picture, never blank (27 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createCanvas} from '@napi-rs/canvas';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {SCAN_PDF_WASM_PATH,scanPdfWasmUrl,undecodedPdfImages,requireDecodedPdfPage,UNDECODED_PDF_PAGE} from '../shared/scan-pdf-render.mjs';
import {protectStaticFiles} from '../server/middleware/http-security.mjs';

const root=new URL('../',import.meta.url);
// One page whose only content is a CCITT Group 3 picture: 64 x 64, stripes of 8 white and 8 black.
function faxPdf(){
 let bits='';for(let row=0;row<64;row++)for(let i=0;i<4;i++)bits+='10011'+'000101';
 while(bits.length%8)bits+='0';
 const data=Buffer.from(bits.match(/.{8}/g).map(b=>parseInt(b,2)));
 const parts=[],offsets=[];let offset=0;
 const push=b=>{const buf=Buffer.isBuffer(b)?b:Buffer.from(b,'latin1');parts.push(buf);offset+=buf.length;};
 const obj=(n,body)=>{offsets[n]=offset;push(n+' 0 obj\n');push(body);push('\nendobj\n');};
 push('%PDF-1.4\n');
 obj(1,'<</Type/Catalog/Pages 2 0 R>>');
 obj(2,'<</Type/Pages/Kids[3 0 R]/Count 1>>');
 obj(3,'<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</Im0 4 0 R>>>>/Contents 5 0 R>>');
 offsets[4]=offset;push('4 0 obj\n<</Type/XObject/Subtype/Image/Width 64/Height 64/ColorSpace/DeviceGray/BitsPerComponent 1/Filter/CCITTFaxDecode/DecodeParms<</K 0/Columns 64/Rows 64>>/Length '+data.length+'>>\nstream\n');push(data);push('\nendstream\nendobj\n');
 const content='q 595 0 0 842 0 0 cm /Im0 Do Q';
 obj(5,'<</Length '+content.length+'>>\nstream\n'+content+'\nendstream');
 const xref=offset;push('xref\n0 6\n0000000000 65535 f \n');for(let n=1;n<=5;n++)push(String(offsets[n]).padStart(10,'0')+' 00000 n \n');
 push('trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n'+xref+'\n%%EOF\n');
 return Buffer.concat(parts);
}
// A text file checked out on Windows can have CRLF line ends; a .wasm file must be the same byte for byte.
const sameFile=(a,b,name)=>name.endsWith('.wasm')?a.equals(b):a.toString('latin1').replaceAll('\r\n','\n')===b.toString('latin1').replaceAll('\r\n','\n');
async function render(wasmUrl){
 const task=getDocument({data:new Uint8Array(faxPdf()),isEvalSupported:false,verbosity:0,...(wasmUrl?{wasmUrl}:{})});
 try{
  const doc=await task.promise,page=await doc.getPage(1),viewport=page.getViewport({scale:0.5});
  const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height)),ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
  await page.render({canvasContext:ctx,viewport}).promise;
  const px=ctx.getImageData(0,0,canvas.width,canvas.height).data;let dark=0;for(let i=0;i<px.length;i+=4)if(px[i]<128)dark++;
  let refused='';try{requireDecodedPdfPage(page);}catch(error){refused=error.message;}
  return {dark:dark/(px.length/4),undecoded:undecodedPdfImages(page),refused};
 }finally{await task.destroy();}
}

// This case runs first: once pdf.js has loaded a decoder in a process it keeps it.
test('without the decoder files the page is blank, and the guard refuses to upload it',async()=>{
 const page=await render(null);
 assert.equal(page.dark,0);
 assert.equal(page.undecoded,1);
 assert.equal(page.refused,UNDECODED_PDF_PAGE);
});

test('a fax-compressed scan page is drawn with its picture when the decoder files are given',async()=>{
 const page=await render('./public/scan-pdf-wasm/');
 assert.ok(page.dark>0.4&&page.dark<0.6,'half of the page is black stripes, got '+page.dark);
 assert.equal(page.undecoded,0);assert.equal(page.refused,'');
});

test('the guard passes a page with no pictures and a page it cannot inspect',()=>{
 assert.equal(undecodedPdfImages({objs:[['img_p0_1',{width:1}],['g_font',null]]}),0);
 assert.equal(undecodedPdfImages({objs:[['img_p0_1',null],['img_p0_2',{width:1}]]}),1);
 assert.equal(undecodedPdfImages({}),0);assert.equal(undecodedPdfImages(null),0);
 assert.doesNotThrow(()=>requireDecodedPdfPage({objs:[]}));
});

test('the browser is served the decoder files of the installed pdf.js, at an address with a trailing slash',()=>{
 const served=readdirSync(new URL('public/scan-pdf-wasm/',root)).sort();
 for(const name of ['jbig2.wasm','jbig2_nowasm_fallback.js','openjpeg.wasm','openjpeg_nowasm_fallback.js','qcms_bg.wasm']){
  assert.ok(served.includes(name),name+' is in public/scan-pdf-wasm');
  assert.ok(sameFile(readFileSync(new URL('public/scan-pdf-wasm/'+name,root)),readFileSync(new URL('node_modules/pdfjs-dist/wasm/'+name,root)),name),name+' is the file of the installed pdfjs-dist: copy node_modules/pdfjs-dist/wasm again after an upgrade');
 }
 assert.equal(SCAN_PDF_WASM_PATH,'/scan-pdf-wasm/');
 assert.equal(scanPdfWasmUrl('https://example.test'),'https://example.test/scan-pdf-wasm/');
 let passed=false;protectStaticFiles({path:SCAN_PDF_WASM_PATH+'jbig2.wasm'},{status(){return this},end(){},set(){return this}},()=>{passed=true;});
 assert.ok(passed,'the static file guard serves the decoder');
});

test('every PDF reader of scanned cards names the decoder folder and checks the page before using it',()=>{
 const screen=readFileSync(new URL('src/bulk-card-scanning.jsx',root),'utf8'),server=readFileSync(new URL('server/routes/local-document-scanning.mjs',root),'utf8');
 assert.match(screen,/getDocument\(\{[^}]*wasmUrl:scanPdfWasmUrl\(\)/);
 assert.match(screen,/\.promise;if\(signal\?\.aborted\)throw aborted\(\);requireDecodedPdfPage\(page\);blankRun\(pageLooksBlank\(canvas\)\);blob=await encodeScanCanvas/);
 assert.match(server,/getDocument\(\{[^}]*wasmUrl:path\.join\(import\.meta\.dirname,'\.\.\/\.\.\/node_modules\/pdfjs-dist\/wasm'\)/);
 assert.match(server,/viewport:vp\}\)\.promise;requireDecodedPdfPage\(p\);/);
});

// The nets that hold whatever the cause (28 Dec 2026: "This issue should not repeat again").
import {pageLooksBlank,blankPageRun,BLANK_PDF_PAGES,BLANK_PAGES_IN_A_ROW,repeatedOriginal,SAME_ORIGINAL_PAGES} from '../shared/scan-pdf-render.mjs';
const doc={createElement:()=>createCanvas(1,1)};
function sheet(draw){const canvas=createCanvas(1700,2267),ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,1700,2267);draw?.(ctx);return canvas;}

test('a white page is blank; a printed form, a few handwritten lines and a grey scan of an empty sheet are not',()=>{
 assert.equal(pageLooksBlank(sheet(),doc),true);
 assert.equal(pageLooksBlank(sheet(ctx=>{ctx.strokeStyle='black';ctx.lineWidth=3;for(let y=200;y<2200;y+=90){ctx.beginPath();ctx.moveTo(80,y);ctx.lineTo(1620,y);ctx.stroke();}}),doc),false,'a ruled form');
 assert.equal(pageLooksBlank(sheet(ctx=>{ctx.fillStyle='black';ctx.font='60px sans-serif';ctx.fillText('V-746  05:07  11:39',300,900);}),doc),false,'one written line');
 assert.equal(pageLooksBlank(sheet(ctx=>{ctx.fillStyle='rgb(236,236,232)';ctx.fillRect(0,0,1700,2267);}),doc),false,'paper tone of a grey scan');
 assert.equal(pageLooksBlank({},{createElement:()=>({getContext:()=>({})})}),false,'a canvas that cannot be read is never called blank');
});

test('one or two blank pages pass, three in a row stop the upload, and a drawn page starts the count again',()=>{
 assert.equal(BLANK_PAGES_IN_A_ROW,3);
 const run=blankPageRun();
 assert.doesNotThrow(()=>{run(true);run(false);run(true);run(true);run(false);run(true);run(true);});
 assert.throws(()=>run(true),{message:BLANK_PDF_PAGES});
 const backs=blankPageRun();assert.doesNotThrow(()=>{for(let i=0;i<120;i++)backs(i%2===1);},'blank backs of a two-sided scan');
});

test('several pages skipped as one single card are named; the same paper found once or twice is not',()=>{
 assert.equal(SAME_ORIGINAL_PAGES,3);
 const blank={cardId:'b',ordinal:1,entryName:'CMLL/LMV/2026-12-26/SASTI OB/S3/KULDEEP/B02'};
 assert.deepEqual(repeatedOriginal(Array(119).fill(blank)),{pages:119,ordinal:1,entryName:blank.entryName});
 assert.equal(repeatedOriginal([{cardId:'1'},{cardId:'2'},{cardId:'3'},{cardId:'1'}]),null,'a PDF uploaded twice: every page its own card');
 assert.equal(repeatedOriginal([]),null);assert.equal(repeatedOriginal([null,{}]),null);
});

test('the upload notice says so in words, and is unchanged when nothing repeats',async()=>{
 const source=readFileSync(new URL('src/scan-duplicate-list.jsx',root),'utf8');
 const body=source.slice(source.indexOf('export function scanUploadNotice'),source.indexOf('\n}',source.indexOf('export function scanUploadNotice'))+2).replace('export function','function');
 const scanUploadNotice=new Function(body+';return scanUploadNotice;')();
 const plain=scanUploadNotice({count:120,duplicateCount:120,duplicateEntries:['B02']});
 assert.equal(plain,'120 cards scanned. 120 duplicates of entry B02 skipped. No new cards. Create Batch collects all saved entries for the same date, location and shift.');
 const warned=scanUploadNotice({count:120,duplicateCount:120,duplicateEntries:['B02'],repeated:{pages:119,ordinal:1,entryName:'B02'}});
 assert.match(warned,/CHECK THIS: 119 pages were skipped as the same picture as one card \(card 1 of B02\)\. Different cards are never the same picture/);
 const screen=readFileSync(new URL('src/bulk-card-scanning.jsx',root),'utf8');
 assert.match(screen,/blankRun=blankPageRun\(\);try\{for\(let i=1;/,'one count per PDF');
 assert.match(screen,/repeated:repeatedOriginal\(attempt\.originals\)/);
});

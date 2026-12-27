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
 assert.match(screen,/\.promise;if\(signal\?\.aborted\)throw aborted\(\);requireDecodedPdfPage\(page\);blob=await encodeScanCanvas/);
 assert.match(server,/getDocument\(\{[^}]*wasmUrl:path\.join\(import\.meta\.dirname,'\.\.\/\.\.\/node_modules\/pdfjs-dist\/wasm'\)/);
 assert.match(server,/viewport:vp\}\)\.promise;requireDecodedPdfPage\(p\);/);
});

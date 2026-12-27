// PDF pages of a scan upload are drawn in the browser by pdf.js. Its decoders for fax-compressed
// (CCITT G3 / G4), JBIG2 and JPEG 2000 pictures are separate files: without `wasmUrl` such a picture
// is left out with only a console warning and the page is drawn blank. Every blank page of one size
// is the same picture byte for byte, so a black-and-white scan of 120 different cards was uploaded as
// one blank card and 119 "exact duplicates" of it, and every later black-and-white upload was skipped
// as a duplicate of that blank card (27 Dec 2026, Sasti OB, 26 Dec Shift C).
// The files are public/scan-pdf-wasm for the browser (copied from node_modules/pdfjs-dist/wasm; the server's own
// reader of saved scanner PDFs reads that folder itself). They must be the files of the installed pdfjs-dist
// (test/scan-pdf-fax-decoder.test.mjs compares them).
export const SCAN_PDF_WASM_PATH='/scan-pdf-wasm/';
export const scanPdfWasmUrl=(origin=globalThis.location?.origin)=>origin?new URL(SCAN_PDF_WASM_PATH,origin).href:SCAN_PDF_WASM_PATH;
// After a page is rendered: how many of its pictures pdf.js could not decode (it keeps them as null).
export function undecodedPdfImages(page){
 let count=0;
 try{for(const [id,data] of page?.objs||[])if(String(id).startsWith('img_')&&data==null)count++;}catch{return 0;}
 return count;
}
export const UNDECODED_PDF_PAGE='the scanned picture on this page could not be decoded, so the card would be uploaded blank. Reload this page (Ctrl+F5) and upload the PDF again.';
// Never upload a page whose picture is missing: it is not the card.
export function requireDecodedPdfPage(page){if(undecodedPdfImages(page))throw Error(UNDECODED_PDF_PAGE);}

// Second net, whatever the cause (owner's team, 28 Dec 2026: "This issue should not repeat again"): a page
// that comes out completely white is counted, and three in a row stop the upload. Scanned cards are printed
// forms, never white; one white page (the back of a sheet) is still uploaded as before.
export const BLANK_PAGES_IN_A_ROW=3;
export function pageLooksBlank(canvas,doc=globalThis.document){
 let small;
 try{
  small=doc.createElement('canvas');small.width=small.height=64;
  const ctx=small.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,64,64);ctx.drawImage(canvas,0,0,64,64);
  const px=ctx.getImageData(0,0,64,64).data;
  for(let i=0;i<px.length;i+=4)if(px[i]<250||px[i+1]<250||px[i+2]<250)return false;
  return true;
 }catch{return false;}finally{if(small)try{small.width=small.height=0;}catch{/* released with the page */}}
}
export const BLANK_PDF_PAGES='this page and the '+(BLANK_PAGES_IN_A_ROW-1)+' before it came out completely blank. A scanned card is never blank, so the PDF was not drawn correctly and nothing more was uploaded. Reload this page (Ctrl+F5) and upload the PDF again; delete the blank cards already received.';
// One per PDF: call it with each page's pageLooksBlank answer, in page order.
export function blankPageRun(limit=BLANK_PAGES_IN_A_ROW){
 let run=0;
 return blank=>{run=blank?run+1:0;if(run>=limit)throw Error(BLANK_PDF_PAGES);};
}
// Third net, on the upload's result: different cards are never the same picture, so several pages of one
// upload skipped as duplicates of ONE card are blank or undrawn pages, not cards scanned before.
export const SAME_ORIGINAL_PAGES=3;
export function repeatedOriginal(originals){
 const counts=new Map();
 for(const original of originals||[]){if(!original?.cardId)continue;const row=counts.get(original.cardId)||{pages:0,original};row.pages++;counts.set(original.cardId,row);}
 const worst=[...counts.values()].sort((a,b)=>b.pages-a.pages)[0];
 return worst&&worst.pages>=SAME_ORIGINAL_PAGES?{pages:worst.pages,ordinal:worst.original.ordinal??null,entryName:worst.original.entryName||worst.original.bookNo||''}:null;
}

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

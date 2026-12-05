import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {loadSourceScanPages,openSourceScanPages,sourceScanFileNames} from '../src/source-scan-pages.mjs';
import {compactLogBookLabel,tripSerialNumber} from '../shared/log-book-labels.mjs';
import {meterCorrectionReport} from '../shared/scan-meter-history.mjs';
import {machineSummary} from '../shared/trip-card-rules.mjs';
import {secondOperatorFields,conversionFields,cardOperatorsLabel} from '../shared/one-elb-card-per-person.mjs';
import {SortableHeader,sortRowsBlanksLast} from './helpers/sortable-table-stub.mjs';
import {ActionsTable} from './helpers/actions-table-stub.mjs';

// Owner's brief (1 Dec 2026), error 2, and his ruling: a card written on two sheets shows page 1 first, then page 2,
// whichever was saved first.
const response=(status,body)=>({ok:status<400,status,json:async()=>body,blob:async()=>new Blob([body],{type:'image/jpeg'})});
function fakeServer(pages){
 const calls=[];
 const fetcher=async url=>{calls.push(url);
  if(url.endsWith('/source-pages'))return pages?response(200,{pages}):response(404,{});
  const page=Number(new URL('http://x'+url).searchParams.get('page')||1);
  return page<=Math.max(1,pages?.length||0)?response(200,'image-'+page):response(404,'');
 };
 return {calls,fetcher};
}

test('every page is loaded in page order with its label',async()=>{
 const {calls,fetcher}=fakeServer([{page:1,pages:2,sheetNo:1,label:'Page 1 of 2'},{page:2,pages:2,sheetNo:2,label:'Page 2 of 2'}]);
 const pages=await loadSourceScanPages({kind:'vehicle',id:129665,token:'t',fetcher});
 assert.deepEqual(pages.map(page=>page.label),['Page 1 of 2','Page 2 of 2']);
 assert.deepEqual(await Promise.all(pages.map(page=>page.blob.text())),['image-1','image-2']);
 assert.deepEqual(calls,['/api/log-books/vehicle/129665/source-pages','/api/log-books/vehicle/129665/source-image?page=1','/api/log-books/vehicle/129665/source-image?page=2']);
 assert.ok(pages.every(page=>page.url.startsWith('blob:')));
});

test('a server without the page list still shows the single scan; no scan at all is an error',async()=>{
 const single=fakeServer(null);
 const pages=await loadSourceScanPages({kind:'vehicle',id:1,token:'t',fetcher:single.fetcher});
 assert.equal(pages.length,1);assert.equal(single.calls[1],'/api/log-books/vehicle/1/source-image');
 const none={fetcher:async()=>response(404,'')};
 await assert.rejects(()=>loadSourceScanPages({kind:'vehicle',id:1,token:'t',fetcher:none.fetcher}),/original scan is unavailable/);
});

test('one missing page is named while the other pages still show',async()=>{
 const list=[{page:1,pages:2,label:'Page 1 of 2'},{page:2,pages:2,label:'Page 2 of 2'}];
 const fetcher=async url=>url.endsWith('/source-pages')?response(200,{pages:list}):url.endsWith('page=2')?response(404,''):response(200,'image-1');
 const pages=await loadSourceScanPages({kind:'vehicle',id:1,token:'t',fetcher});
 assert.equal(pages[0].url.startsWith('blob:'),true);assert.equal(pages[1].url,'');assert.match(pages[1].error,/Page 2 of 2 could not be opened/);
});

test('opening several pages shows them one below the other; downloads name each page',()=>{
 const opened=[];const opener={open:(url,...rest)=>{opened.push([url,...rest]);return {}}};
 openSourceScanPages([{page:1,label:'Page 1 of 2',url:'blob:one'},{page:2,label:'Page 2 of 2',url:'blob:two'}],'Original scan · VLB/712',opener);
 assert.equal(opened.length,1);assert.match(opened[0][0],/^blob:/);assert.deepEqual(opened[0].slice(1),['_blank','noopener']);
 openSourceScanPages([{page:1,label:'Original scan',url:'blob:only'}],'x',opener);
 assert.equal(opened[1][0],'blob:only');
 const blob=new Blob(['x'],{type:'image/jpeg'}),ext=()=>'.jpg';
 assert.deepEqual(sourceScanFileNames([{page:1,blob},{page:2,blob}],'VLB_S-712',ext).map(row=>row.name),['VLB_S-712-page-1.jpg','VLB_S-712-page-2.jpg']);
 assert.deepEqual(sourceScanFileNames([{page:1,blob}],'VLB_S-712',ext).map(row=>row.name),['VLB_S-712.jpg']);
});

test('the saved card shows both pages, page 1 first, and where each trip was written',async()=>{
 const source=readFileSync(new URL('../src/saved-log-books.jsx',import.meta.url),'utf8');
 const {code}=await transformWithOxc(source.replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export function','function'),'saved-log-books.jsx',{jsx:{runtime:'classic'}});
 const calls=[],document={getElementById:id=>({scrollIntoView:o=>calls.push([id,'scroll',o]),focus:o=>calls.push([id,'focus',o])})};
 const scope={document,ActionsTable,secondOperatorFields,conversionFields,compactLogBookLabel,tripSerialNumber,meterCorrectionReport,machineSummary,SmartSelect:'select',React,useState:v=>[v,()=>{}],useRef:v=>({current:v}),useEffect:()=>{},LogBookSectionTabs:()=>null,PulseTripVerification:()=>null,SortableHeader,sortRowsBlanksLast};
 const {SavedLogBookDetails}=new Function(...Object.keys(scope),code+';return {SavedLogBookDetails}')(...Object.values(scope));
 const record={id:129665,book_no:'VLB_S/28TH-NOV26/S2/712',data:{scanCardId:'b',tripCardSheet:'2/2',timeMode:'with',trips:[
  {equipmentName:'PC1',loadingTime:'12:28',unloadingTime:'12:36',tripCount:1,sourceSheet:1,sourceRow:2},
  {equipmentName:'PC1',loadingTime:'19:59',unloadingTime:'20:06',tripCount:1},
 ]}};
 const scanPages=[{page:1,sheetNo:1,label:'Page 1 of 2',url:'blob:p1'},{page:2,sheetNo:2,label:'Page 2 of 2',url:'blob:p2'}];
 const html=renderToStaticMarkup(React.createElement(SavedLogBookDetails,{record,kind:'vehicle',imageUrl:'blob:p1',scanPages}));
 assert.ok(html.indexOf('blob:p1')<html.indexOf('blob:p2'),'page 1 is drawn above page 2');
 assert.match(html,/Page 1 of 2.*Page 2 of 2/s);
 assert.match(html,/Page · row/);assert.match(html,/Page 1 · row 2/);assert.match(html,/Unverified/);
 const single=renderToStaticMarkup(React.createElement(SavedLogBookDetails,{record:{...record,data:{...record.data,tripCardSheet:''}},kind:'vehicle',imageUrl:'blob:only',scanPages:[{page:1,label:'Original scan',url:'blob:only'}]}));
 // Pressing a trip's page and row brings that page into view.
 const nodes=(tree,found=[])=>{if(Array.isArray(tree))tree.forEach(n=>nodes(n,found));else if(React.isValidElement(tree)){if(tree.type==='button'&&tree.props.className==='saved-logbook-page-link')found.push(tree);nodes(tree.props.children,found);}return found;};
 const [link]=nodes(SavedLogBookDetails({record,kind:'vehicle',imageUrl:'blob:p1',scanPages}));
 link.props.onClick();assert.deepEqual(calls.map(c=>c.slice(0,2)),[['saved-scan-page-129665-1','scroll'],['saved-scan-page-129665-1','focus']]);
 assert.doesNotMatch(single,/Page · row/);assert.match(single,/src="blob:only"/);
});

test('the page list follows the same MIS access as the original scan itself',async()=>{
 const {misRequestAllowed}=await import('../shared/mis-application-access.mjs');
 const session=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages,misMobileAccess:[]}});
 for(const pages of [['Vehicle Log Book'],['Equipment Log Book'],['Trip Card Bulk Scan'],['Reports'],[]])
  for(const kind of ['vehicle','equipment','lmv']){
   const allowed=path=>misRequestAllowed(session(pages),{path:`/api/log-books/${kind}/5/${path}`,method:'GET'});
   assert.equal(allowed('source-pages'),allowed('source-image'),pages.join()+' '+kind);
  }
 assert.equal(misRequestAllowed(session(['Vehicle Log Book']),{path:'/api/log-books/vehicle/5/source-pages',method:'GET'}),true);
});

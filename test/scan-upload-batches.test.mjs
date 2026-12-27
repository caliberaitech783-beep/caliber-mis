import {MAX_SCAN_ENTRY_CARDS} from '../public/scan-entry-limit.mjs';
import {createPdfUploadSession,transferScanGroups} from '../src/scan-upload-pipeline.mjs';
import {uploadWithRetry} from '../src/scan-upload-retry.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {repeatedOriginal} from '../shared/scan-pdf-render.mjs';
test('each file selection creates its own batch instead of appending to the previously viewed batch',async()=>{
 const src=readFileSync(new URL('../src/bulk-card-scanning.jsx',import.meta.url),'utf8');
 const start=src.indexOf('const upload=async event=>'),end=src.indexOf('\n const update=',start);assert.ok(start>=0&&end>start);
 const memberships=new Map([['earlier-batch',[]]]),urls=[],created=[],reviewVisits=[];const activeRef={current:'earlier-batch'},addonUploadRef={current:false};const noop=()=>{};
 let fixtureCards=2;let loads=0;const scope={SmartSelect: "select",uploadWithRetry,MAX_SCAN_ENTRY_CARDS,SCAN_UPLOAD_CONCURRENCY:3,createPdfUploadSession,transferScanGroups,openUploadPdf:async()=>{throw Error('PDF loader is mocked by page fixtures');},contextSaving:false,awaitingContext:false,contextReady:()=>true,scanContext:{bookDate:"2026-10-30",location:"Sasti OC",cardShift:"I"},dirty:false,kind:'vehicle',reviewPage:true,navigateReview:open=>reviewVisits.push(open),pagesPerCard:1,batch:{id:'earlier-batch'},activeRef,addonUploadRef,uploadingRef:{current:false},uploadController:{current:null},uploadAttempt:{current:null},cards:[],duplicates:[],uploadStarted:{current:0},selectedRevision:{current:null},contextGate:null,
  window:{location:{href:'https://pulse-ll.cmll.in/?page=trip-scan&batch=earlier-batch&card=old-card'},history:{replaceState:(a,b,url)=>urls.push(url)}},
  api:async(url,config)=>{if(url==='/api/scan-batches'){const id='new-batch-'+(created.length+1);created.push(id);memberships.set(id,[]);return {id};}const id=url.split('/')[3];assert.ok(config.body instanceof Blob);assert.equal(config.headers['Content-Type'],'image/png');memberships.get(id).push(JSON.parse(decodeURIComponent(config.headers['X-Scan-Metadata'])));return {};},
  uploadPageCount:async()=>fixtureCards,pages:async function*(){for(let p=0;p<fixtureCards/2;p++){yield {blob:new Blob(['1'],{type:'image/png'}),name:'page 1',rendered:true};yield {blob:new Blob(['2'],{type:'image/png'}),name:'page 2',rendered:true};}},prepareScanImages:async()=>{throw Error('Rendered PDF pages must not be re-encoded');},load:async()=>{loads++;},list:async()=>{},
  setExpectedContext:noop,repeatedOriginal,setWorkflowTab:noop,setBusy:noop,setUploading:noop,setUploadElapsed:noop,setUploadedCount:noop,setUploadTotal:noop,setUploadStopped:noop,setUploadExtraction:noop,setError:noop,setNotice:noop,setCards:noop,setSelected:noop,setBatch:noop,setGroupFilter:noop,setFilter:noop,setArchiveResult:noop,setResults:noop,setProgress:noop,setDuplicates:noop,scanUploadNotice:()=>'',formatExtractionTime:()=>''};
 const upload=new Function(...Object.keys(scope),src.slice(start,end)+';return upload;')(...Object.values(scope));
 for(let i=0;i<2;i++)await upload({target:{files:[{name:'Trip cards.pdf',size:1000}],value:'Trip cards.pdf'}});
 assert.equal(loads,2,'one final batch refresh per upload instead of one for every page');
 assert.deepEqual(reviewVisits,[false,false],'uploads leave the review page for the status overview');
 assert.deepEqual(created,['new-batch-1','new-batch-2']);assert.equal(memberships.get('new-batch-1').length,2);assert.equal(memberships.get('new-batch-2').length,2);assert.equal(memberships.get('earlier-batch').length,0);
 assert.ok(urls[0].includes('batch=new-batch-1'));assert.ok(urls[1].includes('batch=new-batch-2'));assert.ok(urls.every(url=>!url.includes('card=')));
 addonUploadRef.current=true;await upload({target:{files:[{name:'Addon.pdf',size:1000}],value:'Addon.pdf'}});
 assert.deepEqual(created,['new-batch-1','new-batch-2'],'Addon does not create another batch');assert.equal(memberships.get('earlier-batch').length,2,'Addon appends to the selected batch');
 fixtureCards=50;await upload({target:{files:[{name:'50-cards.pdf',size:1000}],value:''}});
 assert.equal(memberships.get('new-batch-3').length,40);assert.equal(memberships.get('new-batch-4').length,10);
 assert.ok([...memberships.values()].every(cards=>cards.length<=40));
 scope.cards.push(...Array(38).fill({}));memberships.get('earlier-batch').push(...Array(36).fill({}));
 fixtureCards=6;addonUploadRef.current=true;await upload({target:{files:[{name:'addon.pdf',size:1000}],value:''}});
 assert.equal(memberships.get('earlier-batch').length,40,'Addon fills the entry to 40');
 assert.equal(memberships.get('new-batch-5').length,4,'Excess continues in a new entry');
 scope.cards.splice(0,scope.cards.length,{ordinal:1},{ordinal:4});memberships.set('earlier-batch',[{ordinal:1},{ordinal:4}]);
 fixtureCards=2;addonUploadRef.current=true;await upload({target:{files:[{name:'addon-after-duplicate.pdf',size:1000}],value:''}});
 assert.deepEqual(memberships.get('earlier-batch').map(card=>card.ordinal),[1,4,5,6],'Addon starts after the highest ordinal even when duplicates left gaps');

});
test('PDF uploads expose elapsed timing and a real abort controller',()=>{
 const src=readFileSync(new URL('../src/bulk-card-scanning.jsx',import.meta.url),'utf8');
 assert.match(readFileSync(new URL('../src/scan-upload-timer.jsx',import.meta.url),'utf8'),/className="scan-upload-timer" role="timer"/);
 assert.match(src,/Uploaded: \{uploadSent-matchedUploadCount\}\/\{uploadTotal\|\|'…'\}/);
 assert.match(src,/Extracted: \{uploadExtraction.extracted\}\/\{uploadTotal\}/);
 assert.match(src,/uploadStopped\?'Upload stopped'/);
 assert.match(src,/setUploadTotal\(Math\.ceil\(totalPages\/pagesPerCard\)\)/);
 assert.match(src,/\(uploading\|\|pending\.length>0\).*className="scan-abort" onClick=\{abortUpload\}>Abort/);
 assert.match(src,/signal:controller\.signal/);
 assert.match(src,/e\.name==='AbortError'/);
 const server=readFileSync(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');
 assert.match(server,/\/api\/scan-batches\/:id\/abort/);
 assert.match(server,/status IN\('queued','reading'\)/);
});
test('MIS header clock is kept on one line',()=>{
 const css=readFileSync(new URL('../src/erp-layout.css',import.meta.url),'utf8');
 assert.match(css,/\.top>\.header-clock\{[^}]*flex-wrap:nowrap;white-space:nowrap/);
 assert.match(css,/grid-template-columns:auto minmax\(240px,1fr\) auto auto;grid-template-rows:auto/);
 assert.match(css,/\.top>\.header-clock\{[^}]*position:absolute;left:50%;transform:translateX\(-50%\)/);
 assert.match(css,/min-height:64px;padding:8px 20px/);
});
test('MIS sidebar uses larger navigation labels',()=>{
 const css=readFileSync(new URL('../src/erp-layout.css',import.meta.url),'utf8');
 assert.match(css,/#admin-primary-navigation \.erp-group-toggle\{font-size:12px\}/);
 assert.match(css,/#admin-primary-navigation \.erp-page[^}]*font-size:14px/);
 assert.match(css,/#admin-primary-navigation \.erp-brand-copy strong\{font-size:19px\}/);
 assert.match(css,/#admin-primary-navigation,#admin-primary-navigation \*\{color:#fff!important\}/);
 assert.match(css,/\.erp-group-toggle\[aria-expanded=true\]\{background:transparent!important/);
});
test('scan workflow uses the compact requested controls',()=>{
 const src=readFileSync(new URL('../src/bulk-card-scanning.jsx',import.meta.url),'utf8'),css=readFileSync(new URL('../src/bulk-card-scanning.css',import.meta.url),'utf8');
 assert.match(src,/className="scan-workflow-row"><div className="scan-review-tabs">[\s\S]*className="scan-workflow-actions"/);
 assert.doesNotMatch(src,/GroqScanSettings/);
 assert.doesNotMatch(src,/Select PNG, JPG\/JPEG or PDF files/);
 assert.match(src,/className="scan-input-panels">[\s\S]*<LocalScannerPanel[\s\S]*className="scan-upload-panel scan-input-card"/);
 assert.match(src,/disabled=\{workflowTab!=='scan'\|\|busy\|\|dirty\|\|!contextReady\(\)/);
 assert.match(src,/disabled=\{workflowTab!=='upload'\|\|busy\|\|dirty\|\|scannerBusy\|\|!contextReady\(\)/);
 assert.match(src,/kind==='vehicle'&&<button type="button"[\s\S]*?title="Add cards only when card date, site and shift match this batch"[\s\S]*?>Addon<\/button>/);
 assert.match(src,/let id=addon\?batch\.id:null/);
 assert.match(css,/\.scan-hero h1,\.scan-hero h1 \*\{color:#fff!important\}/);
 assert.match(css,/\.scan-workflow-row\{display:grid;grid-template-columns:minmax\(0,1fr\) auto/);
});

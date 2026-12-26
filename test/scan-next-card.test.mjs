import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {nextScanReviewCard,scanReviewNeighbours} from '../src/scan-next-card.mjs';
import {remainingScanCards} from '../src/scan-review-queue.mjs';
import {applySavedScanCard} from '../shared/scan-batch-report.mjs';
import {mergeScanCorrections,saveScanCorrections} from '../shared/scan-draft-cache.mjs';
const card=(id,status='review')=>({id,status,ordinal:Number(id)});
test('next correction follows the visible queue and skips completed or processing cards',()=>{
 const rows=[card('1'),card('2','posted'),card('3','reading'),card('4','rejected'),card('5','approved'),card('6','error')];
 assert.equal(nextScanReviewCard(rows,'1').id,'6');
 assert.equal(nextScanReviewCard(rows,'6'),null);
 assert.equal(nextScanReviewCard(rows,'missing'),null);
 assert.equal(nextScanReviewCard([rows[0],rows[5]],'1',[rows[0],card('6','posted')]),null);
 assert.equal(nextScanReviewCard([rows[0],rows[5]],'1',[rows[0]]),null);
});
const source=readFileSync(new URL('../src/bulk-card-scanning.jsx',import.meta.url),'utf8');
const handler=source.slice(source.indexOf(' const review=async'),source.indexOf(' const posted=cards.filter',source.indexOf(' const review=async'))).trim().replace(/^const review=/,'').replace(/;$/,'');
const persistHandler=source.slice(source.indexOf(' const persistCorrections='),source.indexOf(' useEffect(()=>{',source.indexOf(' const persistCorrections=')));
function harness({ack=null,switchBatch=false,mismatch=false,busy=0,refreshFail=false,fail=false,postFail=false,autosaving=false,last=false,contextBlocked=false}={}){
 const current={...card('1'),revision:1,batch_id:'test'},next=card('2'),visible=last?[current]:[current,next],events=[];
 const location={href:'https://example.test/?batch=test&card=1&scanView=review#scan'};
 const dirtyRef={current:!ack},selectedRevision={current:'1:1'};
 const scope={savedCorrection:{current:ack},activeRef:{current:'test'},isBusyAutoSaveError,autoSaveWithBusyRetry:(fn,opts)=>autoSaveWithBusyRetry(fn,{...opts,sleep:async()=>{if(switchBatch)scope.activeRef.current="other"}}),setRefreshNotice:v=>events.push(['refresh',v]),SmartSelect: "select",contextBlocked,groupFilter:'brown',card:current,savingRef:{current:autosaving},autoSavingRef:{current:null},setNotice:v=>events.push(['notice',v]),setSavedCardId:()=>{},setBusy:v=>events.push(['busy',v]),setProgress:v=>events.push(['progress',v]),setError:v=>events.push(['error',v]),api:async(path,config)=>{events.push([config.method==='PUT'?'put':'post',path,JSON.parse(config.body)]);if(fail)throw Error('Save failed');if(config.method==='POST'){if(busy-->0)throw Object.assign(Error('Busy'),{transient:true});if(postFail)throw Error('Equipment is not assigned to this site');return {record:{id:9,book_no:'TEST/0001',data:{scanCardId:mismatch?"other":current.id,scanBatchId:'test'}},archive:null};}return {revision:2};},draft:{},draftRef:{current:{}},editBaseline:{current:{}},selectedCardRef:{current:current.id},setDraft:()=>{},mergeScanCorrections,saveScanCorrections,editRevision:{current:1},checked:false,noTrips:false,localStorage:{removeItem:()=>{}},draftKey:id=>id,setDirty:()=>{},dirtyRef,load:async()=>{events.push(['load']);if(refreshFail)throw Object.assign(Error('Busy'),{transient:true});return visible.map(row=>row.id===current.id&&!postFail&&!mismatch?{...row,status:'posted'}:row);},batch:{id:'test'},cardsView:{current:{cards:visible}},setConnectionError:v=>events.push(['connection',v]),list:async()=>events.push(['list']),nextScanReviewCard,remainingScanCards,applySavedScanCard,setCards:()=>{},setResults:()=>{},setArchiveResult:()=>{},filtered:visible,setAutosaveStatus:()=>{},selectedRevision,setSelected:id=>events.push(['selected',id]),window:{location,history:{replaceState:(_a,_b,url)=>{location.href=new URL(url,location.href).href;}}},reviewPage:true,navigateReview:()=>events.push(['overview'])};
 return {run:new Function(...Object.keys(scope),persistHandler+'return ('+handler+')')(...Object.values(scope)),events,location,selectedRevision,dirtyRef};
}
test('successful explicit save advances after persistence and updates the card link',async()=>{
 const h=harness();await h.run('save');
 assert.equal(h.events.find(e=>e[0]==='put')[2].posting,true);
 assert.ok(h.events.findIndex(e=>e[0]==='put')<h.events.findIndex(e=>e[0]==='selected'));
 assert.ok(h.events.findIndex(e=>e[0]==='put')<h.events.findIndex(e=>e[0]==='post'));
 assert.ok(h.events.findIndex(e=>e[0]==='post')<h.events.findIndex(e=>e[0]==='selected'));
 assert.deepEqual(h.events.find(e=>e[0]==='post'),['post','/api/scan-cards/1/auto-save',{revision:2,manualSave:true,deferArchive:true}]);
 // The next card opens from the saved log book; the entry is re-read behind the scenes afterwards.
 assert.ok(h.events.findIndex(e=>e[0]==='selected')<h.events.findIndex(e=>e[0]==='load'));
 assert.equal(h.events.filter(e=>e[0]==='load').length,1);
 assert.deepEqual(h.events.find(e=>e[0]==='selected'),['selected','2']);
 assert.equal(new URL(h.location.href).searchParams.get('card'),'2');
 assert.equal(h.selectedRevision.current,null);
 const progress=h.events.filter(([kind])=>kind==='progress').map(([,message])=>message);
 assert.match(progress[0],/Checking card 1/);assert.match(progress[1],/Validating card 1/);assert.equal(progress.at(-1),'');
});
test('failed or in-flight save never advances or closes the card',async()=>{
 for(const options of [{fail:true},{postFail:true},{autosaving:true}]){
  const h=harness(options);await h.run('save');
  assert.equal(h.events.some(e=>['selected','overview'].includes(e[0])),false);
 }
});

test('Save & next waits for the draft already saving, then posts its confirmed revision',async()=>{
 let finish;
 const pending=new Promise(resolve=>{finish=resolve;});
 const h=harness({autosaving:pending});
 const saving=h.run('save');
 assert.equal(h.events.some(([event])=>['put','post','selected'].includes(event)),false);
 h.dirtyRef.current=false;
 finish({saved:{revision:3},more:false,switched:false});
 await saving;
 assert.equal(h.events.some(([event])=>event==='put'),false);
 assert.deepEqual(h.events.find(([event])=>event==='post'),['post','/api/scan-cards/1/auto-save',{revision:3,manualSave:true,deferArchive:true}]);
 assert.deepEqual(h.events.find(([event])=>event==='selected'),['selected','2']);
});

test('Save & next retries an unconfirmed background draft before posting',async()=>{
 const h=harness({autosaving:Promise.resolve(null)});
 await h.run('save');
 assert.deepEqual(h.events.filter(([event])=>['put','post','selected'].includes(event)).map(([event])=>event),['put','post','selected']);
});

test('a blocked batch cannot save or advance, while rejecting a wrong card remains available',async()=>{
 const blocked=harness({contextBlocked:true});await blocked.run('save');
 assert.equal(blocked.events.some(event=>['put','post','selected'].includes(event[0])),false);
 assert.match(blocked.events.find(event=>event[0]==='error')?.[1],/Saving is blocked/);
 await blocked.run('reject');assert.equal(blocked.events.filter(event=>event[0]==='put').length,1);
});

test('failed validation retains the corrected draft without reporting a completed save',async()=>{
 const h=harness({postFail:true});await h.run('save');
 assert.match(h.events.find(e=>e[0]==='error'&&e[1])?.[1],/Corrections saved as a draft.*not assigned/);
 assert.deepEqual(h.events.filter(e=>e[0]==='progress').at(-1),['progress','']);
 assert.equal(h.events.some(e=>e[0]==='notice'&&e[1].startsWith('Card saved.')),false);
});

test('saving the last visible card can continue with earlier remaining cards',()=>{
 const rows=[card('1'),card('2'),card('3')];
 assert.equal(nextScanReviewCard(rows,'3',[rows[0],rows[1],card('3','posted')],{wrap:true}).id,'1');
});
test('last card and successful rejection return to status overview without selecting another card',async()=>{
 const last=harness({last:true});await last.run('save');assert.ok(last.events.some(e=>e[0]==='overview'));
 const rejected=harness();await rejected.run('reject');assert.equal(rejected.events.some(e=>e[0]==='selected'),false);assert.ok(rejected.events.some(e=>e[0]==='overview'));
});

test('repeated rejection clicks send one request for only the selected card',async()=>{
 const h=harness();await Promise.all([h.run('reject'),h.run('reject'),h.run('reject')]);
 const requests=h.events.filter(e=>e[0]==='put');
 assert.equal(requests.length,1);
 assert.equal(requests[0][1],'/api/scan-cards/1');
 assert.equal(requests[0][2].action,'reject');
 assert.equal(h.events.some(e=>e[0]==='selected'),false);
});
test('blank-card review advances through rejected cards only when that group is open',()=>{
 const rows=[card('1'),card('2','rejected')];
 assert.equal(nextScanReviewCard(rows,'1'),null);
 assert.equal(nextScanReviewCard(rows,'1',rows,{includeRejected:true}).id,'2');
 assert.equal(nextScanReviewCard(rows,'2',rows,{includeRejected:true}),null);
});

test('Previous and Next follow remaining cards and stop at either end without changing saved state',()=>{
 const rows=[card('5'),card('7'),card('10')],before=JSON.stringify(rows);
 assert.equal(scanReviewNeighbours(rows,'5').previous,null);assert.equal(scanReviewNeighbours(rows,'5').next.id,'7');
 assert.equal(scanReviewNeighbours(rows,'7').previous.id,'5');assert.equal(scanReviewNeighbours(rows,'7').next.id,'10');
 assert.equal(scanReviewNeighbours(rows,'10').next,null);assert.deepEqual(scanReviewNeighbours(rows,'missing'),{previous:null,next:null});
 assert.equal(JSON.stringify(rows),before);
});

test('card navigation preserves unsaved corrections and never calls save or reject',()=>{
 const line=source.split('\n').find(line=>line.startsWith(' const moveReview=')).trim().replace(/^const moveReview=/,'').replace(/;$/,'');
 for(const blocked of ['busy','dirty','saving','none']){
  const changes=[],location={href:'https://example.test/?scanView=review&card=5'},scope={busy:blocked==='busy',dirty:blocked==='dirty',savingRef:{current:blocked==='saving'},filtered:[card('5'),card('7')],selectedRevision:{current:'5:1'},setSelected:id=>changes.push(id),setError:()=>{},setNotice:()=>{},window:{location,history:{replaceState:(_a,_b,url)=>location.href=new URL(url,location.href).href}}};
  new Function(...Object.keys(scope),'return ('+line+')')(...Object.values(scope))('7');
  assert.deepEqual(changes,blocked==='none'?['7']:[]);assert.equal(new URL(location.href).searchParams.get('card'),blocked==='none'?'7':'5');
 }
});
import {autoSaveWithBusyRetry,isBusyAutoSaveError} from '../shared/scan-auto-save-retry.mjs';
test('a failed background refresh does not stop saving or reload every entry',async()=>{
 const h=harness({refreshFail:true});await h.run('save');
 assert.ok(h.events.some(([k,v])=>k==='refresh'&&v.startsWith('Card saved.')));
 assert.ok(h.events.some(([k])=>k==='selected'));
 assert.ok(!h.events.some(([k,v])=>k==='list'||k==='connection'||(k==='error'&&v)));
});
test('manual save retries only the locked post with the same revision',async()=>{
 const h=harness({busy:1});await h.run('save');
 assert.equal(h.events.filter(([k])=>k==='put').length,1);
 assert.deepEqual(h.events.filter(([k])=>k==='post').map(e=>e[2]),[{revision:2,manualSave:true,deferArchive:true},{revision:2,manualSave:true,deferArchive:true}]);
 assert.ok(h.events.some(([k])=>k==='selected'));
 assert.ok(!h.events.some(([k])=>k==='list'));
});
test('lost acknowledgements require server confirmation before advancing',async()=>{
 for(const confirmed of [true,false]){
  const h=harness({busy:5,postFail:!confirmed});await h.run('save');
  assert.equal(h.events.filter(([k])=>k==='post').length,3);
  assert.equal(h.events.filter(([k])=>k==='load').length,1);
  assert.equal(h.events.some(([k])=>k==='selected'),confirmed);
  assert.equal(h.events.some(([k,v])=>k==='error'&&v.includes('could not be confirmed')),!confirmed);
 }
});
test('validation refusal is never retried',async()=>{
 const h=harness({postFail:true});await h.run('save');
 assert.equal(h.events.filter(([k])=>k==='post').length,1);
 assert.ok(h.events.some(([k,v])=>k==='error'&&v.includes('Equipment')));
});
test('leaving the batch during retry prevents a second post and stale navigation',async()=>{
 const h=harness({busy:1,switchBatch:true});await h.run('save');
 assert.equal(h.events.filter(([k])=>k==='post').length,1);
 assert.ok(!h.events.some(([k])=>['selected','overview','load','list'].includes(k)));
 assert.deepEqual(h.events.at(-2),['busy',false]);
});
test('a mismatched record cannot confirm the selected card',async()=>{
 const h=harness({mismatch:true});await h.run('save');
 assert.equal(h.events.filter(([k])=>k==='load').length,1);
 assert.ok(h.events.some(([k,v])=>k==='error'&&v.includes('could not be confirmed')));
 assert.ok(!h.events.some(([k])=>['selected','overview'].includes(k)));
});

test('Save & Next reuses only the unchanged acknowledged correction and still waits for posting',async()=>{
 const ack={id:'1',revision:1,draft:'{}'};
 const h=harness({ack});await h.run('save');
 assert.deepEqual(h.events.filter(([k])=>['put','post','selected'].includes(k)).map(([k])=>k),['post','selected']);
 assert.equal(h.events.find(([k])=>k==='post')[2].revision,1);
 const refused=harness({ack,postFail:true});await refused.run('save');
 assert.ok(!refused.events.some(([k])=>k==='selected'));
 for(const change of [{id:'2'},{revision:2},{draft:'{"changed":true}'}]){
  const changed=harness({ack:{...ack,...change}});await changed.run('save');
  assert.ok(changed.events.some(([k])=>k==='put'));
 }
});

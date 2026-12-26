import test from 'node:test';import assert from 'node:assert/strict';
import {CARD_GROUPS,cardReviewGroup,reviewGroupSummary,cardIssueGroups,cardDisplayGroup,matchesCardGroup} from '../shared/scan-card-groups.mjs';
const draft={doorText:'S/14',bookDate:'2026-10-19',location:'Test site',assetId:'1',employeeId:'2',shiftId:'3',shiftHours:8,openingHmr:0,closingHmr:6,openingKmr:0,closingKmr:50,aFormNo:'75',timeMode:'with',trips:[{equipmentName:'V12',loadingTime:'01:03',unloadingTime:'01:12',tripCount:1}],scanMachineSummary:[{equipmentName:'V12',tripCount:1}]};
const card=(id,overrides={})=>({id,status:'review',draft:structuredClone(draft),raw_fields:{},checks:{errors:[]},...overrides});
test('colour groups count cards, distinguish partial from blank, and exclude pending from red',()=>{
 const rows=[card('okay'),card('manual',{draft:{...draft,employeeId:''}}),card('blank',{draft:{bookDateSource:'system-fallback',bookDate:'2026-10-24',shiftHours:8}}),card('failed',{status:'error'}),card('mismatch',{context_mismatch:['Site: Other OC; expected Test site']}),card('queued',{status:'queued',draft:{}}),card('reading',{status:'reading',draft:{}})];
 assert.deepEqual(rows.map(c=>cardReviewGroup(c,'vehicle')),['orange','brown','red','error','error','pending','pending']);const s=reviewGroupSummary(rows,'vehicle');assert.equal(s.orange,1);assert.equal(s.brown,0);assert.equal(s['wrong-caliber'],1);assert.equal(s.red,1);assert.equal(s.error,2);assert.equal(s.pending,2);assert.equal(s.total,7);assert.equal(s.canSaveAll,false);
 assert.equal(cardReviewGroup(card('zero',{draft:{...draft,openingKmr:0}}),'vehicle'),'orange');
 assert.equal(cardReviewGroup(card('conflict',{checks:{errors:['Duplicate card.']}}),'vehicle'),'brown');
 assert.equal(cardReviewGroup(card('confirm',{checks:{errors:['Confirm or correct the highlighted meter readings.']}}),'vehicle'),'brown');
});
test('Save all unlocks only after every card is complete and explicitly human-approved',()=>{
 const rows=[card('1'),card('2')];assert.equal(reviewGroupSummary(rows,'vehicle').ready,true);assert.equal(reviewGroupSummary(rows,'vehicle').canSaveAll,false);
 rows[0].status='approved';rows[0].checked_by='reviewer';assert.equal(reviewGroupSummary(rows,'vehicle').canSaveAll,false);
 rows[1].status='approved';assert.equal(reviewGroupSummary(rows,'vehicle').canSaveAll,false);rows[1].checked_by='reviewer';assert.equal(reviewGroupSummary(rows,'vehicle').canSaveAll,true);
 rows[1].draft.employeeId='';assert.equal(reviewGroupSummary(rows,'vehicle').canSaveAll,false);rows[1].draft.employeeId='2';rows.forEach(r=>r.status='posted');assert.equal(reviewGroupSummary(rows,'vehicle').canSaveAll,false);
 assert.equal(reviewGroupSummary([],'vehicle').canSaveAll,false);
});
test('ELB does not require KMR or vehicle trips',()=>{
 const equipment={...draft,openingKmr:'',closingKmr:'',trips:[],scanMachineSummary:[],jobCardNo:'ELB-1'};assert.equal(cardReviewGroup(card('elb',{draft:equipment}),'equipment'),'orange');
});
test('report-only blanks do not remove an otherwise complete card from All okay',()=>{
 const complete={...draft,bookNo:'',workOrderId:'',openingTrips:'',endingTrips:'',remark:''};
 assert.equal(cardReviewGroup(card('optional-report-fields',{draft:complete}),'vehicle'),'orange');
});

test('a VLB with readable header and meters but a blank trip table is Blank / no data',()=>{
 const blankTripCard=card('blank-trip-card',{draft:{...draft,trips:[],scanMachineSummary:[],doorText:'V/153',assetId:'153',employeeId:'5567',aFormNo:'965',openingHmr:'22664',closingHmr:'22665',openingKmr:'200700.7',closingKmr:'200705.7'}});
 assert.equal(cardReviewGroup(blankTripCard,'vehicle'),'red');
 assert.equal(cardDisplayGroup(blankTripCard,'vehicle'),'red');
 assert.equal(matchesCardGroup(blankTripCard,'red','vehicle'),true);
 assert.deepEqual(cardIssueGroups(blankTripCard,'vehicle'),[]);
 const withTrip=structuredClone(blankTripCard);withTrip.draft.trips=[{equipmentName:'V12',tripCount:1}];
 assert.notEqual(cardDisplayGroup(withTrip,'vehicle'),'red');
});

test('Needs attention contains only cards not already covered by a specific issue filter',()=>{
 const categorized=card('categorized',{draft:{...draft,doorText:'',assetId:'',employeeId:'',closingHmr:'bad',closingKmr:'bad',scanMachineSummary:[{equipmentName:'V12',tripCount:3}]}});
 const remaining=card('remaining',{draft:{...draft,shiftId:''}});
 const groups=['wrong-door','wrong-caliber','wrong-hmr','wrong-kmr','mws-ted'];
 assert.deepEqual(cardIssueGroups(categorized,'vehicle'),groups);
 const counts=reviewGroupSummary([categorized,remaining,card('good')],'vehicle');
 assert.equal(counts.brown,1);
 assert.equal(counts['wrong-door'],1);
 for(const group of groups.slice(1))assert.equal(counts[group],0);
 assert.equal(matchesCardGroup(categorized,'brown','vehicle'),false);
 assert.equal(matchesCardGroup(remaining,'brown','vehicle'),true);
 assert.equal(matchesCardGroup(categorized,'wrong-door','vehicle'),true);
 for(const group of groups.slice(1))assert.equal(matchesCardGroup(categorized,group,'vehicle'),false);
});

test('mixed 50-page batch keeps five wrong-site cards in the batch: the batch site is final, not an error',()=>{
 const context={bookDate:'2026-10-28',location:'Jayant OC',cardShift:'III'};
 const rows=Array.from({length:50},(_,i)=>{const d={...draft,...context,location:i<45?'Jayant OC':'Majri OC'};return card(String(i),{draft:d,raw_fields:{extractionDraft:d}})});
 const summary=reviewGroupSummary(rows,'vehicle',null,context);
 assert.equal(summary.total,50);assert.equal(summary.error,0);
 assert.equal(rows.filter(c=>cardReviewGroup(c,'vehicle',null,context)!=='error').length,50);
 assert.equal(cardReviewGroup({...rows[49],context_mismatch:['Choose the card date, site and shift in Scan setup.']},'vehicle',null,context),'error','an entry without Scan setup still reports the card');
 assert.equal(cardReviewGroup({...rows[49],status:'reading'},'vehicle',null,context),'pending');
 assert.equal(cardReviewGroup({...rows[49],status:'rejected'},'vehicle',null,context),'red');
 const changed={...rows[49],draft:{...rows[49].draft,location:'Jayant OC'}};
 assert.equal(cardReviewGroup(changed,'vehicle',null,context),'orange','a corrected header is an ordinary card');
});

test('a card with overlapping problems is counted in exactly one stable issue group',()=>{
 const bad=card('bad',{draft:{...draft,doorText:'',assetId:'',employeeId:'',closingHmr:'bad',closingKmr:'bad',scanMachineSummary:[{equipmentName:'V12',tripCount:3}]}});
 const groups=['wrong-door','wrong-caliber','wrong-hmr','wrong-kmr','mws-ted'];
 assert.deepEqual(cardIssueGroups(bad,'vehicle'),groups);
 assert.equal(cardDisplayGroup(bad,'vehicle'),'wrong-door');
 const counts=reviewGroupSummary([bad,card('good')],'vehicle');assert.equal(counts['wrong-door'],1);for(const group of groups.slice(1))assert.equal(counts[group],0);
 assert.equal(counts.total,2);
 for(const status of ['queued','reading','posted','rejected'])assert.deepEqual(cardIssueGroups({...bad,status},'vehicle'),[]);
 assert.deepEqual(cardIssueGroups(card('empty',{draft:{},raw_fields:{}}),'vehicle'),[]);
});

test('all status counts equal the uploaded-card total for small and large batches',()=>{
 for(const size of [1,20,120]){
  const rows=Array.from({length:size},(_,index)=>index%5===0?card(String(index),{draft:{...draft,doorText:'',assetId:'',closingHmr:'bad',scanMachineSummary:[{equipmentName:'V12',tripCount:3}]}}):index%5===1?card(String(index),{draft:{...draft,shiftId:''}}):index%5===2?card(String(index),{status:'error'}):index%5===3?card(String(index),{draft:{...draft,trips:[],scanMachineSummary:[]}}):card(String(index)));
  const counts=reviewGroupSummary(rows,'vehicle');
  assert.equal(CARD_GROUPS.reduce((sum,group)=>sum+counts[group.id],0)+counts.pending,size);
 }
});

test('a refused automatic save turns an All okay card into Needs attention with the server reason, until its revision changes',async()=>{
 const {withAutoSaveFailures,AUTO_SAVE_REFUSED}=await import('../shared/scan-card-groups.mjs');
 const okay={id:'c1',revision:2,status:'review',draft:{doorText:'V1',assetId:'1',openingHmr:1},raw_fields:{},checks:{errors:[],warnings:['Batch values applied.']}};
 const saved={id:'c2',revision:1,status:'posted',draft:{},raw_fields:{}};
 const failures=new Map([['c1:2','VLB is locked for batch B5.'],['c2:1','ignored for saved cards']]);
 const [card,posted]=withAutoSaveFailures([okay,saved],failures);
 assert.equal(card.autoSaveError,'VLB is locked for batch B5.');
 assert.deepEqual(card.checks.errors,[AUTO_SAVE_REFUSED+'VLB is locked for batch B5.']);
 assert.deepEqual(card.checks.warnings,['Batch values applied.']);
 assert.equal(posted,saved);
 assert.equal(withAutoSaveFailures([{...okay,revision:3}],failures)[0].autoSaveError,undefined,'an edited card gets a fresh attempt');
 const same=[okay];assert.equal(withAutoSaveFailures(same,new Map()),same,'no failures: the same array comes back');
 const summary=reviewGroupSummary([card,posted],'vehicle',null);
 assert.equal(summary.orange,1);assert.equal(summary.saved,1);assert.equal(summary.waiting,0);assert.equal(summary.attention,1);
});

test('direct correction queue waits for validation and excludes matched and rejected cards',()=>{
 const rows=[card('pending',{validationPending:true,draft:{...draft,assetId:''}}),card('matched'),
  card('warning',{checks:{warnings:['Check the marked shift.']}}),card('door',{draft:{...draft,assetId:''}}),card('rejected',{status:'rejected'})];
 assert.deepEqual(rows.filter(row=>matchesCardGroup(row,'actionable','vehicle')).map(row=>row.id),['warning','door']);
 assert.equal(reviewGroupSummary(rows,'vehicle').pending,1);
});
test('a corrected card stays under Needs attention until Save is pressed, then is All okay once saved',()=>{
 const pending={correctionPending:{by:'reviewer',at:'2026-12-07T10:00:00.000Z'}};
 const corrected=card('corrected',{raw_fields:pending});
 assert.equal(cardReviewGroup(corrected,'vehicle'),'brown');assert.equal(matchesCardGroup(corrected,'actionable','vehicle'),true);
 assert.equal(cardReviewGroup(card('untouched'),'vehicle'),'orange');
 assert.equal(cardReviewGroup(card('saved',{status:'posted',raw_fields:pending}),'vehicle'),'orange');
});

test('Auto-saved cards excludes corrections, manual saves and pending reviews',()=>{
 const saved=card('automatic',{status:'posted',draft:{...draft,scanSaveMode:'automatic-validation'}});
 const rows=[saved,{...saved,id:'corrected',raw_fields:{correctionPending:true}},
  {...saved,id:'manual',draft:{scanSaveMode:'manual'}},card('issue'),{...saved,id:'waiting',status:'review'}];
 assert.deepEqual(rows.filter(row=>matchesCardGroup(row,'auto-saved','vehicle')).map(row=>row.id),['automatic']);
});
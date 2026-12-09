// Pulse errors 6-10 (owner, 30 Nov 2026), case 10: Jayant V137, 15 Nov, Form 1724. One Shift B paper was saved twice,
// as Shift B (record 88545) and as Shift C (record 60432).
import test from 'node:test';
import assert from 'node:assert/strict';
import {paperShiftMismatch} from '../server/rules/scan-paper-shift.mjs';
import {findContentDuplicate} from '../server/services/scan-duplicates.mjs';

test('a scan whose paper is clearly marked Shift B is stopped in a Shift C entry',()=>{
 const raw={extractionDraft:{cardShift:'II'},shiftSelectionStatus:'clear'};
 assert.match(paperShiftMismatch('vehicle',false,{cardShift:'III'},raw),/This paper is marked Shift B, but this entry is Shift C\. Upload it to the Shift B entry/);
 assert.equal(paperShiftMismatch('vehicle',false,{cardShift:'II'},raw),'');
 assert.equal(paperShiftMismatch('vehicle',true,{cardShift:'III'},raw),'','LMV keeps the entry shift');
 assert.equal(paperShiftMismatch('vehicle',false,{cardShift:'III'},{...raw,shiftSelectionStatus:'unclear'}),'');
 assert.equal(paperShiftMismatch('vehicle',false,{cardShift:'III'},{extractionDraft:{cardShift:''}}),'');
 assert.equal(paperShiftMismatch('vehicle',false,{cardShift:'Day'},raw),'','an 8-hour mark in a 12-hour entry is left to the entry');
 assert.equal(paperShiftMismatch('equipment',false,{cardShift:'III'},raw),'');
});

// A fake database: two entries of the same date and site, Shift B and Shift C, and the Shift B copy still in review.
function db({siblingDraft}){
 const batches=[{id:'b-shift-b',name:'B entry',kind:'vehicle',expected_context:{bookDate:'2026-11-15',location:'Jayant OC',cardShift:'II'}},{id:'b-shift-c',name:'C entry',kind:'vehicle',expected_context:{bookDate:'2026-11-15',location:'Jayant OC',cardShift:'III'}}];
 return {query:async(sql,args)=>{
  if(/FROM mis_scan_batches/.test(sql))return {rows:/cardShift'/.test(sql)&&/COALESCE\(expected_context->>'cardShift'/.test(sql)?batches.filter(b=>b.expected_context.cardShift===(args[2]||'')):batches};
  if(/FROM mis_scan_cards c JOIN mis_scan_batches b/.test(sql))return {rows:args[0].includes('b-shift-b')?[{id:'card-b',batch_id:'b-shift-b',batch_name:'B entry',ordinal:4,raw_fields:{door:'V137'},draft:siblingDraft,book_no:null}]:[]};
  if(/FROM mis_log_books l/.test(sql))return {rows:[]};
  if(/pg_class|pg_index/.test(sql))return {rows:[]};
  return {rows:[]};
 }};
}
const card={id:'card-c',created_at:'2026-11-20T10:00:00Z',draft:{doorText:'V137',aFormNo:'1724'},raw_fields:{door:'V137'}};
const batchC={id:'b-shift-c',kind:'vehicle',expected_context:{bookDate:'2026-11-15',location:'Jayant OC',cardShift:'III'}};
const meters={openingHmr:100,closingHmr:108,openingKmr:500,closingKmr:560,employeeId:'7'};

test('the same card number and door waiting in the Shift B entry is a duplicate of the Shift C copy',async()=>{
 const found=await findContentDuplicate(db({siblingDraft:{doorText:'V137',aFormNo:'1724',...meters}}),'vehicle',card,batchC,{bookDate:'2026-11-15',door:'V137',number:'1724',current:{...meters,cardShift:'III'}});
 assert.equal(found?.kind,'card');assert.equal(found.cardId,'card-b');assert.equal(found.ordinal,4);
});

test('a real shift continuation on the same card number stays allowed, and the automatic rejection stays same-shift',async()=>{
 const continued=await findContentDuplicate(db({siblingDraft:{doorText:'V137',aFormNo:'1724',...meters}}),'vehicle',card,batchC,{bookDate:'2026-11-15',door:'V137',number:'1724',current:{...meters,openingHmr:108,closingHmr:116,cardShift:'III'}});
 assert.equal(continued,null);
 const sameShiftOnly=await findContentDuplicate(db({siblingDraft:{doorText:'V137',aFormNo:'1724',...meters}}),'vehicle',card,batchC,{bookDate:'2026-11-15',door:'V137',number:'1724',sameShiftOnly:true});
 assert.equal(sameShiftOnly,null);
});

// 9 Dec 2026, Jayant door 220, 1 Dec, Form 2943: Shift A ticked, Shift B ticked and scratched out, read as Shift B.
test('trip times that fit only the entry shift keep a paper with a second shift mark',async()=>{
 const {paperShiftWindow,tripTimesProveEntryShift,paperShiftKeptNote}=await import('../server/rules/scan-paper-shift.mjs');
 const {shiftWindowFor}=await import('../shared/trip-exception-rules.mjs');
 const master=[{site:'Jayant OC',shiftCode:'I',startTime:'05:00',endTime:'12:00',status:'Active'},{site:'Jayant OC',shiftCode:'II',startTime:'12:00',endTime:'21:00',status:'Active'}];
 const jayant=shift=>paperShiftWindow(shift,shiftWindowFor(master,'Jayant OC',shift,'2026-12-01'));
 assert.deepEqual(jayant('I'),{start:300,minutes:420});
 const card=[{unloadingTime:'5:07'},{loadingTime:'5:37',unloadingTime:'5:57'},{loadingTime:'8:57',unloadingTime:'9:15'},{loadingTime:'11:21',unloadingTime:'11:39'}];
 assert.equal(tripTimesProveEntryShift(card,jayant('I'),jayant('II')),true,'05:07 to 11:39 is Shift A at Jayant, never Shift B');
 // The case the stop was made for: a Shift B paper in a Shift C entry is still stopped.
 const std=shift=>paperShiftWindow(shift,null);
 const shiftB=[{loadingTime:'1:10',unloadingTime:'1:30'},{loadingTime:'4:40',unloadingTime:'5:05'},{loadingTime:'8:20',unloadingTime:'8:50'}];
 assert.equal(tripTimesProveEntryShift(shiftB,std('III'),std('II')),false);
 assert.equal(tripTimesProveEntryShift(shiftB.map(r=>({loadingTime:'1'+(Number(r.loadingTime[0])+2)+r.loadingTime.slice(1),unloadingTime:r.unloadingTime})),std('III'),std('II')),false,'24-hour times of Shift B too');
 // Times that fit both shifts on the 12-hour clock, too few times, and no times prove nothing.
 assert.equal(tripTimesProveEntryShift([{loadingTime:'5:30',unloadingTime:'6:00'},{loadingTime:'7:30',unloadingTime:'8:30'}],std('I'),std('II')),false);
 assert.equal(tripTimesProveEntryShift([{loadingTime:'11:21',unloadingTime:'11:39'}],std('I'),std('II')),false);
 assert.equal(tripTimesProveEntryShift([],std('I'),std('II')),false);
 assert.equal(tripTimesProveEntryShift(card,null,std('II')),false,'a Day or Night entry with no hours proves nothing');
 assert.match(paperShiftKeptNote('II','I'),/also carries a Shift B mark, but its trip times fit only Shift A/);
});

test('the note of a paper kept by its trip times does not stop the save',async()=>{
 const {blockingScanWarnings}=await import('../shared/scan-auto-save.mjs');
 const {paperShiftKeptNote}=await import('../server/rules/scan-paper-shift.mjs');
 assert.deepEqual(blockingScanWarnings([paperShiftKeptNote('II','I'),'Batch values applied. Card shows Shift: II; batch I.']),[]);
 assert.deepEqual(blockingScanWarnings(['Opening HMR differs.']),['Opening HMR differs.']);
});

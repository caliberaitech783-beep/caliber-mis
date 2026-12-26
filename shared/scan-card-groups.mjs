import {machineDiscrepancies} from './trip-card-rules.mjs';
import {blockingScanWarnings,awaitsSaveConfirmation} from './scan-auto-save.mjs';
import {manualScanIssues} from '../src/scan-manual-fields.mjs';

export const ISSUE_CARD_GROUPS=[
 {id:'wrong-door',label:'Wrong door no.',description:'Missing or invalid door / linked vehicle'},
 {id:'wrong-caliber',label:'Wrong Caliber ID',description:'Missing or unmatched driver / operator'},
 {id:'wrong-hmr',label:'Wrong HMR',description:'Missing, invalid or conflicting hour readings'},
 {id:'wrong-kmr',label:'Wrong KMR',description:'Missing, invalid or conflicting kilometre readings'},
 {id:'mws-ted',label:'MWS / TED mismatch',description:'Machine-wise summary differs from trip entry details'}
];
export const CARD_GROUPS=[
 {id:'orange',label:'All okay',description:'Values complete · saved automatically'},
 {id:'brown',label:'Needs attention',description:'Correct values or fill missing fields'},
 {id:'red',label:'Blank / no data',description:'No usable data or rejected card'},
 {id:'error',label:'Error',description:'Card could not be read · reason listed below'},
 ...ISSUE_CARD_GROUPS
];
const present=value=>value!==null&&value!==undefined&&String(value).trim()!=='';
export function hasCardData(card,kind){
 const d=card.draft||{},raw=card.raw_fields||{};
 const identified=['doorText','assetId','employeeId','aFormNo','jobCardNo','openingHmr','closingHmr','openingKmr','closingKmr'].some(k=>present(d[k]))||
  (present(d.bookDate)&&!['system-fallback','scan-unreadable'].includes(d.bookDateSource))||
  ['door','employeeCode','cardNo'].some(k=>present(raw[k]));
 if(kind!=='vehicle')return identified;
 return (d.trips||[]).some(r=>['equipmentName','loadingTime','unloadingTime','tripCount'].some(k=>present(r[k])))||
  (d.scanMachineSummary||[]).some(r=>['equipmentName','tripCount'].some(k=>present(r[k])));
}
export function cardReviewGroup(card,kind,options=null,context=null){
 if(card.validationPending||['queued','reading'].includes(card.status))return 'pending';
 if(card.status==='posted')return 'orange';
 if(card.status!=='rejected'&&card.context_mismatch?.length)return 'error';
 if(card.status==='error')return 'error';
 if(card.status==='rejected'||!hasCardData(card,kind))return 'red';
 if(Object.keys(manualScanIssues(card.draft,kind,card.raw_fields,options,context?.logBookKind==='lmv')).length||(card.checks?.errors||[]).length||blockingScanWarnings(card.checks?.warnings).length)return 'brown';
 // Corrected by a person and not saved yet: it stays under Needs attention until Save is pressed.
 if(awaitsSaveConfirmation(card))return 'brown';
 return 'orange';
}
export function reviewGroupSummary(cards,kind,options=null,context=null){
 const counts={orange:0,brown:0,red:0,error:0,pending:0,...Object.fromEntries(ISSUE_CARD_GROUPS.map(group=>[group.id,0]))};
 for(const card of cards)counts[cardDisplayGroup(card,kind,options,context)]++;
 const ready=cards.length>0&&counts.orange===cards.length;
 const approved=ready&&cards.every(c=>c.status==='posted'||(c.status==='approved'&&c.checked_by));
 const saved=cards.filter(c=>c.status==='posted').length,reading=cards.filter(c=>c.status==='reading').length;
 return {...counts,total:cards.length,saved,reading,waiting:counts.orange-saved,attention:cards.length-counts.orange-counts.pending,ready,canSaveAll:Boolean(approved&&cards.some(c=>c.status!=='posted'))};
}
// A card the server refused to save automatically is not "All okay": the refusal
// becomes a check error on that card, so the status tiles, the card list and the
// batch report all show it under Needs attention with the server's reason, until
// the card changes (new revision) or the operator retries automatic saving.
export const AUTO_SAVE_REFUSED='Automatic save refused: ';
export function withAutoSaveFailures(cards,failures){
 if(!failures||!failures.size)return cards;
 return cards.map(card=>{
  const message=failures.get(card.id+':'+card.revision);
  if(!message||card.status==='posted')return card;
  return {...card,autoSaveError:message,checks:{...(card.checks||{}),errors:[...(card.checks?.errors||[]),AUTO_SAVE_REFUSED+message],warnings:card.checks?.warnings||[]}};
 });
}

export function cardIssueGroups(card,kind,options=null,context=null){
 if(['queued','reading','posted','rejected'].includes(card.status)||!hasCardData(card,kind))return [];
 const draft=card.draft||{},issues=manualScanIssues(draft,kind,card.raw_fields,options,context?.logBookKind==='lmv'),errors=(card.checks?.errors||[]).join(' '),groups=[];
 if(issues.doorText||issues.assetId||/door number|linked equipment|vehicle.*not.*found/i.test(errors)||(card.raw_fields?.fleetReview?.issues||[]).some(issue=>issue.fields?.includes('doorText')))groups.push('wrong-door');
 if(issues.employeeId||/caliber|employee|driver|operator/i.test(errors))groups.push('wrong-caliber');
 if(issues.openingHmr||issues.closingHmr||issues.replacementHmr||/\bHMR\b/i.test(errors))groups.push('wrong-hmr');
 if(kind==='vehicle'&&(issues.openingKmr||issues.closingKmr||issues.replacementKmr||/\bKMR\b/i.test(errors)))groups.push('wrong-kmr');
 if(kind==='vehicle'&&machineDiscrepancies(draft.trips||[],draft.scanMachineSummary||[]).length)groups.push('mws-ted');
 return groups;
}
export function cardDisplayGroup(card,kind,options=null,context=null){
 const primary=cardReviewGroup(card,kind,options,context);
 return primary==='brown'?(cardIssueGroups(card,kind,options,context)[0]||primary):primary;
}
export function matchesCardGroup(card,group,kind,options=null,context=null){
 if(group==='all')return true;
 const display=cardDisplayGroup(card,kind,options,context);
 if(group==='auto-saved'){
  const mode=card.draft?.scanSaveMode??(card.saved_data?.scanCardId===card.id?card.saved_data?.scanSaveMode:null);
  return card.status==='posted'&&mode==='automatic-validation'&&!card.raw_fields?.correctionPending&&!card.logbook_deleted_at;
 }
 if(group==='actionable')return card.status!=='rejected'&&!['pending','orange'].includes(display);
 return display===group;
}

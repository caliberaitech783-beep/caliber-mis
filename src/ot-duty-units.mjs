// OT & Multiple Duties: the units a figure is counted in, kept apart (owner, 1 Dec 2026, E3).
//   Duty rows : one driver in one shift on one date (a REVIEW row is a duty row too).
//   People    : distinct Employee ID numbers (CMPL / CMLL / bare number are one person); a shared dummy ID is not a person
//               (shared/driver-identity.mjs, the rule the Trip Timing report counts drivers by).
//   REVIEW    : brown rows, a shift pattern that needs checking. They are outside confirmed OT and not payable until resolved;
//               which of the duties is the ordinary one is not guessed while the roster is unknown.
// A colour is the pattern found on the cards, not a payroll approval.
import {distinctPeople,earlierDriverKey} from '../shared/driver-identity.mjs';
import {newRulesApplyOn} from '../shared/duty-date-rules.mjs';

const FLAGS=['red','orange','yellow','lightyellow','review'];
// Owner, 1 Dec 2026 (cutoff): a duty dated before 1 December 2026, Shift A, is counted as the report always counted people
// (each distinct employee key, a dummy ID included); a later duty by the new rule (distinctPeople: a dummy ID is not a
// person). The two kinds are kept apart, so a November count is exactly what it was.
export function otPeople(lines=[]){
 const earlier=new Set(),later=lines.filter(r=>{if(newRulesApplyOn(r.date))return true;earlier.add(r.employeeKey?String(r.employeeKey):earlierDriverKey(r.employeeId||r.caliberCode,r.employeeName));return false;});
 return earlier.size+distinctPeople(later);
}
export function otDutyUnits(lines=[]){
 const units={rows:lines.length,people:otPeople(lines),normal:0};
 for(const flag of FLAGS)units[flag]=0;
 for(const r of lines){if(FLAGS.includes(r.flag))units[r.flag]++;else units.normal++;}
 // REVIEW rows checked and resolved (R6, server/routes/ot-review.mjs): still REVIEW rows, counted apart as resolved.
 units.reviewResolved=lines.filter(r=>r.flag==='review'&&r.reviewResolved).length;
 // Red and orange: an OT pattern on the cards. REVIEW stays apart from them.
 units.otPattern=units.red+units.orange;
 return units;
}

// Shift A, B and C, and Dudhichua East's 12-hour shifts as Day and Night, never the codes D and N.
const SHIFT_WORDS={S1:'Shift A',S2:'Shift B',S3:'Shift C',D:'Day',N:'Night'};
const SHIFT_CODES={'SHIFT A':'S1','SHIFT B':'S2','SHIFT C':'S3',DAY:'D',NIGHT:'N','SHIFT DAY':'D','SHIFT NIGHT':'N'};
export const otShiftCode=shift=>{const value=String(shift??'').trim().toUpperCase();return SHIFT_WORDS[value]?value:SHIFT_CODES[value]||'';};
export const otShiftWord=shift=>SHIFT_WORDS[otShiftCode(shift)]||String(shift??'').trim();
// "Also worked S1, D on 02-11-26 at Majri OC" reads "Also worked Shift A, Day on 02-11-26 at Majri OC".
export const otShiftText=value=>String(value??'')
 .replace(/\bS([123])\b/g,(_,n)=>'Shift '+'ABC'[n-1])
 .replace(/(^|worked |, )([DN])(?=$|,| on | at )/g,(_,lead,code)=>lead+SHIFT_WORDS[code]);

// What a row means for pay, in words, so a colour is never read as an approval.
export function otPayStatus(r={}){
 if(r.flag==='review'&&r.reviewResolved)return 'REVIEW resolved · separate duties verified by '+r.reviewResolved.by+' · not a payroll approval';
 if(r.flag==='review')return 'REVIEW · outside confirmed OT · not payable until resolved';
 if(r.flag==='red'||r.flag==='orange')return 'OT pattern on the cards · not a payroll approval';
 if(r.flag==='yellow'||r.flag==='lightyellow')return 'Two sites · not OT for HR';
 return 'Normal duty';
}
// The reason a REVIEW row needs checking, without the colour word ('' on any other row).
export function otReviewReason(r={}){
 if(r.flag!=='review')return '';
 // Reasons are joined with "; ", and a reason may hold "; " itself, so a new reason starts only at a colour word.
 const parts=String(r.flagLabel??'').split(/; (?=(?:RED|ORANGE|REVIEW|DARK YELLOW|LIGHT YELLOW)\b)/).filter(part=>/^REVIEW\b/i.test(part)).map(part=>part.replace(/^REVIEW\s*[—-]\s*/i,''));
 return parts.join('; ')||String(r.flagLabel??'');
}
const plural=(n,one,many)=>n+' '+(n===1?one:many);
// One line of the units, e.g. "97 duty rows · 96 people · 53 red · 26 orange · 18 REVIEW (brown, not confirmed OT)".
export function otUnitsLine(units){
 const parts=[plural(units.rows,'duty row','duty rows'),plural(units.people,'person','people')];
 for(const [key,word] of [['red','red'],['orange','orange'],['yellow','dark yellow'],['lightyellow','light yellow']])if(units[key])parts.push(units[key]+' '+word);
 if(units.review)parts.push(units.review+' REVIEW (brown, not confirmed OT'+(units.reviewResolved?'; '+units.reviewResolved+' checked and resolved':'')+')');
 return parts.join(' · ');
}

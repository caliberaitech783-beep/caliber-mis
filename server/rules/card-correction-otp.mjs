// Request correction OTP (owner, 28 Dec 2026): a saved card corrected from Request correction needs an OTP, and who
// gets it goes by how many times that card was already corrected with an OTP:
//   1st and 2nd correction: the site MIS team (the site's OTP number of card deletion, deletion-otp-routing.mjs);
//   3rd and 4th: Nitesh Tiwari; 5th onward: Dhruv Chachra.
// Corrections saved before this rule carry no OTP and are not counted.
import {deletionPhone,deletionPhonesForRecipient} from './deletion-otp-routing.mjs';

export const CORRECTION_OTP_HEAD='nitish';
export const CORRECTION_OTP_FINAL='dhruv';
export const CORRECTION_OTP_LEVELS=Object.freeze([
 {level:1,upTo:2,label:'the site MIS team'},
 {level:2,upTo:4,label:'Nitesh Tiwari'},
 {level:3,upTo:Infinity,label:'Dhruv Chachra'},
]);
export const otpCorrections=history=>(Array.isArray(history)?history:[]).filter(entry=>entry?.otp).length;
// The number this correction will be on its card (1, 2, 3 …) and the level that approves it.
export function correctionOtpLevel(history){
 const number=otpCorrections(history)+1;
 return {number,...CORRECTION_OTP_LEVELS.find(row=>number<=row.upTo)};
}
// The ten-digit numbers of the site MIS team.
export const siteTeamMobiles=site=>deletionPhonesForRecipient(deletionPhone([site])).map(phone=>String(phone).slice(-10));

const value=item=>item===null||item===undefined||item===''?'blank':typeof item==='object'?JSON.stringify(item):String(item);
export function correctionOtpMessage({otp,minutes,bookNo,book,site,date,shift,door,number,changes,reason,evidence,requestedBy}){
 return ['Caliber Pulse-II MIS: card correction approval',
  `OTP: ${otp}`,
  `Valid ${minutes} minutes. Share it only if you approve.`,'',
  `Card: ${[bookNo,book,site,date,shift&&'Shift '+shift,door].filter(Boolean).join(' · ')}`,
  `Correction no. ${number} of this card`,'',
  'Changes:',
  ...changes.slice(0,20).map((change,i)=>`${i+1}. ${change.field}: ${value(change.before).slice(0,120)} → ${value(change.after).slice(0,120)}`),
  ...(changes.length>20?[`… and ${changes.length-20} more`]:[]),'',
  `Reason: ${reason}`,
  `Source checked: ${evidence}`,
  `Asked by: ${requestedBy}`].join('\n');
}

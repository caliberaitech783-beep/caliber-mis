import {cardDutyShift} from './duty-shift.mjs';
import {formatVlbCardNumber} from './vlb-card-number.mjs';
import {shiftChoiceLabel} from './report-filter-options.mjs';

// A book number can outlive an edit. Only trust the exact generated format
// for this date, and never let it override another recorded shift.
export function vehicleRegisterShift(data,book='',master=null){
 const name=String(data.shiftName??'').trim().replace(/^[-–—]+$/,'');
 // A manual Day and Night duty can both be in the same S1 batch.
 // Use the attendance rule before consulting the batch number.
 const duty=cardDutyShift(data,master);
 if(duty.code==='D'||duty.code==='N'){
  return {name:duty.code==='D'?'Day':'Night',code:duty.code,conflict:false,missing:!name,numberOnly:false};
 }
 const match=/^VLB_([MS])\/[^/]+\/(S[123]|D|N)\/(\d+)$/.exec(book);
 let numbered='';
 if(match){
  try{
   if(formatVlbCardNumber(data.bookDate,match[2],match[3],match[1])===book)numbered=match[2];
  }catch{/* An invalid date or sequence cannot establish a shift. */}
 }
 const conflict=duty.conflict||Boolean(duty.code&&numbered&&duty.code!==numbered);
 const code=conflict?'':duty.code||numbered;
 const label=code==='D'?'Day':code==='N'?'Night':shiftChoiceLabel(code);
 return {name:name||label,code,conflict,missing:!name,numberOnly:Boolean(code&&!duty.code)};
}

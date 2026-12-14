import {bookShiftCode} from './trip-card-rules.mjs';
import {formatVlbCardNumber} from './vlb-card-number.mjs';
import {shiftChoiceLabel} from './report-filter-options.mjs';

// A book number can outlive an edit. Only trust the exact generated format
// for this date, and never let it override another recorded shift.
export function vehicleRegisterShift(data,book='',master=null){
 const name=String(data.shiftName??'').trim().replace(/^[-–—]+$/,'');
 const match=/^VLB_([MS])\/[^/]+\/(S[123]|D|N)\/(\d+)$/.exec(book);
 let numbered='';
 if(match){
  try{
   if(formatVlbCardNumber(data.bookDate,match[2],match[3],match[1])===book)numbered=match[2];
  }catch{/* An invalid date or sequence cannot establish a shift. */}
 }
 const saved=[data.bookShiftCode,data.cardShift,data.manualShift,name,master?.shiftCode||master?.shiftName].map(bookShiftCode).filter(Boolean);
 const codes=new Set([...saved,numbered].filter(Boolean));
 const conflict=codes.size>1;
 const code=conflict?'':saved[0]||numbered;
 return {name:name||shiftChoiceLabel(code),code,conflict,missing:!name,numberOnly:Boolean(code&&!saved.length)};
}

// A reading taken wrongly from the card, found from the machine's previous card.
// Owner's team, 7 Dec 2026, "MIS Discussion Points & Solutions", Sl. No. 3: "KMR / HMR read wrongly from the trip card
// (last digit taken as decimal, leading digit dropped, wrong or negative values)". Dhoptala, trip card 233: opening KMR
// 321367 read as 32136.7 and closing 321435 as 32143.5, so 68 km showed as 6.80 km. Dudhichua West, V633: 12126.7 and
// 12136.5 saved, "the leading 1 on the card is dropped". Discussed solution: "This error will be received continually;
// we will think on this." Built on 8 Dec 2026 as a suggestion, never a silent change.
// The anchor is the previous card's closing reading. When the opening on this card does not continue from it, but the
// SAME DIGITS do once the decimal point is moved or the leading digit(s) of the previous closing are put back, that
// reading is offered with one button. The closing is taken along by the same change when it then makes a sensible run.
// Without the anchor nothing is offered: moving the decimal point alone gave the right value on 1 card in 10
// (shared/scan-correction-suggestions.mjs).
const text=value=>String(value??'').trim();
const plain=value=>/^\d+(\.\d+)?$/.test(text(value));
const parts=value=>{const raw=text(value),at=raw.indexOf('.');return {digits:raw.replace('.',''),whole:at<0?raw.length:at};};
const place=(digits,whole)=>whole>=digits.length?Number(digits):Number(digits.slice(0,whole)+'.'+digits.slice(whole));
const round=value=>Number(value.toFixed(3));
// Opening and previous closing agree: HMR the same reading, KMR within 2 km (the continuity rule's own tolerance).
export const SUGGEST_TOLERANCE=Object.freeze({Hmr:0,Kmr:2});
// The longest run one card may show, so a closing is taken along only when it stays believable.
export const SUGGEST_RUN_LIMIT=Object.freeze({Hmr:24,Kmr:250});
const near=(a,b,tolerance)=>Math.abs(Math.round(a*1000)-Math.round(b*1000))<=tolerance*1000;
const sensibleRun=(opening,closing,limit)=>closing>=opening&&closing-opening<=limit;

// meter: 'Hmr' or 'Kmr'. Answers null, or {opening, closing (null when the closing stays as it is), how}.
export function readingSuggestion({meter,opening,closing,previousClosing}={}){
 const tolerance=SUGGEST_TOLERANCE[meter],limit=SUGGEST_RUN_LIMIT[meter];
 if(tolerance===undefined||!plain(opening)||!plain(previousClosing))return null;
 const previous=Number(previousClosing),own=Number(opening);
 if(near(own,previous,tolerance))return null;
 const read=parts(opening),before=parts(previousClosing);
 let best=null;
 // prefix: the leading digits of the previous closing that the reading may have lost (none, one or two).
 for(const lost of [0,1,2]){
  if(lost>=before.whole)continue;
  const prefix=before.digits.slice(0,lost),digits=prefix+read.digits;
  for(let whole=1;whole<=digits.length;whole++){
   // the whole part must be as long as the previous closing's: a meter does not gain or lose a digit between two cards
   if(whole!==before.whole||(lost===0&&whole===read.whole))continue;
   const value=place(digits,whole);
   if(!near(value,previous,tolerance))continue;
   const distance=Math.abs(value-previous);
   if(!best||distance<best.distance)best={value,distance,lost,prefix,shift:whole-lost-read.whole};
  }
 }
 if(!best)return null;
 const how=[best.lost?'the leading '+best.prefix+' of the previous closing put back':'',best.shift?'the decimal point moved':''].filter(Boolean).join(' and ');
 let nextClosing=null;
 if(plain(closing)&&!sensibleRun(best.value,Number(closing),limit)){
  const end=parts(closing),digits=best.prefix+end.digits,whole=end.whole+best.lost+best.shift;
  const value=whole>=1&&whole<=digits.length?place(digits,whole):null;
  if(value!==null&&sensibleRun(best.value,value,limit))nextClosing=String(round(value));
 }
 return {opening:String(round(best.value)),closing:nextClosing,how};
}

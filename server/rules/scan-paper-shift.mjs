// A paper clearly marked with another shift (Pulse errors 6-10, owner 30 Nov 2026). Jayant V137, 15 Nov, Form 1724: the
// paper is marked Shift B and both readings said B, but one copy was uploaded into the Shift C entry, took the entry's
// shift (shared/scan-batch-context.mjs applyScanContext) and was saved as a second card. A scan whose paper is clearly
// marked with a different shift of the same kind (8-hour I/II/III or 12-hour Day/Night) is stopped: it belongs to the
// entry of its own shift. When the reading is wrong and the paper really carries this entry's shift, the scan is
// rejected and the card entered by hand. An unclear or missing mark, and LMV entries, keep the entry's shift as before.
import {CARD_SHIFTS} from '../../shared/trip-card-rules.mjs';

const family=shift=>['Day','Night'].includes(shift)?'12':CARD_SHIFTS[shift]?'8':'';
const label=shift=>({I:'Shift A',II:'Shift B',III:'Shift C'}[shift]||shift);
export function paperShiftMismatch(kind,lmv,context,raw={}){
 if(kind!=='vehicle'||lmv||!context?.cardShift)return '';
 const read=raw?.extractionDraft?.cardShift;
 if(!CARD_SHIFTS[read]||read===context.cardShift||family(read)!==family(context.cardShift))return '';
 if(raw?.shiftSelectionStatus&&raw.shiftSelectionStatus!=='clear')return '';
 return `This paper is marked ${label(read)}, but this entry is ${label(context.cardShift)}. Upload it to the ${label(read)} entry of this date. If the paper is really marked ${label(context.cardShift)}, reject this scan and enter the card by hand.`;
}

// A second mark on the paper read as the shift (9 Dec 2026, Jayant door 220, 1 Dec, Form 2943: Shift A ticked, Shift B
// ticked and scratched out, read as "clearly Shift B", trips 05:07 to 11:39). The trip times decide such a card: when
// every written time lies inside this entry's shift and they cannot all lie inside the shift that was read, the paper
// belongs to this entry and is not stopped. Drivers write on a 12-hour clock, so each time is tried both ways (h and
// h + 12). Fewer than PROOF_TIMES times, a time outside the entry's shift, or times that fit both shifts prove nothing.
export const PROOF_TIMES=3;
const DAY=1440;
const clock=value=>{const m=String(value??'').trim().match(/^(\d{1,2})\s*[:.]\s*(\d{1,2})/);return m&&Number(m[1])<24&&Number(m[2])<60?[Number(m[1]),Number(m[2])]:null;};
const minutesOf=value=>{const c=clock(value);return c?c[0]*60+c[1]:null;};
const inside=([hour,minute],window)=>[hour%12,hour%12+12].some(h=>(h*60+minute-window.start+DAY)%DAY<=window.minutes);
// The shift's hours at the site: its Shift Master line (shiftWindowFor), else the standard start and hours.
export function paperShiftWindow(shift,master){
 const start=minutesOf(master?.start)??minutesOf(CARD_SHIFTS[shift]?.start);
 if(start===null)return null;
 return {start,minutes:Number(master?.minutes)>0?Number(master.minutes):(CARD_SHIFTS[shift]?.hours||8)*60};
}
export function tripTimesProveEntryShift(trips,entryWindow,readWindow){
 if(!entryWindow||!readWindow)return false;
 const times=(Array.isArray(trips)?trips:[]).flatMap(row=>[row?.loadingTime,row?.unloadingTime]).map(clock).filter(Boolean);
 return times.length>=PROOF_TIMES&&times.every(time=>inside(time,entryWindow))&&!times.every(time=>inside(time,readWindow));
}
export const paperShiftKeptNote=(read,entry)=>`The paper also carries a ${label(read)} mark, but its trip times fit only ${label(entry)}: kept in this ${label(entry)} entry. Check the shift boxes against the scan.`;

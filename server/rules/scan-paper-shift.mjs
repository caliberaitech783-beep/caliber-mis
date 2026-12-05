// A paper clearly marked with another shift (Uptime errors 6-10, owner 30 Nov 2026). Jayant V137, 15 Nov, Form 1724: the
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

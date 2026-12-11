import {scanFleetBlockingMessage} from './scan-fleet-assignment.mjs';
import {manualScanIssues} from '../src/scan-manual-fields.mjs';

// "Sheet 2/2 of this trip card: …" says where its trips go when saved; it is information, not a problem to fix.
// "Shift continuation: …" (owner's rule, 15 Nov 2026) says the driver continued from another shift, which
// is OT, not a duplicate; the card saves as it is.
// "The paper also carries a Shift B mark, but its trip times fit only Shift A…" (9 Dec 2026) says the card
// was kept in its entry by its trip times; it is information, and the card saves.
const OPTIONAL_WARNINGS=[/^The paper also carries a .+ mark, but its trip times fit only /,/^No Work Order selected\./,/^Batch values applied\./,/^Sheet \d+\/\d+ of this trip card: /,/^Shift continuation: /];
export const blockingScanWarnings=warnings=>(warnings||[]).filter(message=>!OPTIONAL_WARNINGS.some(pattern=>pattern.test(String(message))));

// A card a person corrected (raw_fields.correctionPending, written with the saved corrections) is not
// saved by the automatic save, even once its values pass: it stays open until Save is pressed.
export const awaitsSaveConfirmation=card=>Boolean(card?.raw_fields?.correctionPending)&&!['posted','rejected','approved'].includes(card.status);

export function canAutoSaveScanCard(card,kind,options=null,lmv=false){
 if(!card||!['review','approved'].includes(card.status)||!card.checks||card.context_mismatch?.length||card.raw_fields?.fleetBlock||card.raw_fields?.fleetRejection)return false;
 if(card.raw_fields?.fleetReview&&scanFleetBlockingMessage(card))return false;
 if(card.checks.errors?.length||blockingScanWarnings(card.checks.warnings).length)return false;
 return !Object.keys(manualScanIssues(card.draft,kind,card.raw_fields,options,lmv)).length;
}


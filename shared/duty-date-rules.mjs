// When the 1 December rules apply (owner, 1 Dec 2026, "Pulse rules from 1 December", R8): by the date of the work on
// the card, its book date, from 1 December 2026 (Shift A onwards), never by when the card was uploaded, saved or
// edited. A November paper stays a November paper when it is uploaded or corrected in December, and a 30 November
// Shift C that runs past midnight keeps its 30 November book date, so it stays under the earlier rules too.
// One decision for every check that follows these rules: save, scan review, approval, posting, edits and sheet joins.
export const NEW_RULES_FROM_BOOK_DATE='2026-12-01';
const ISO_DATE=/^\d{4}-\d{2}-\d{2}$/;
export function newRulesApply(card){
 const date=String(card?.bookDate??'').trim();
 return ISO_DATE.test(date)&&date>=NEW_RULES_FROM_BOOK_DATE;
}

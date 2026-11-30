// Owner, 30 Nov 2026: "if there is any doubt in c.id then it should ask it to check manually during the batch
// creation time". When the review page opens a card whose Caliber ID the scan held (raw.caliberCheck,
// shared/caliber-id-check.mjs) and no driver or operator has been chosen yet, a pop-up says why, once for each card
// in this browser tab. It is not opened over another pop-up (the equipment review or the machine mapping box), and
// never for a card that is already saved or still being read.
export function caliberPromptDue({card,draft,prompted,reviewPage,otherDialog=false}){
 if(!reviewPage||otherDialog||!card?.id||prompted?.has(card.id))return false;
 if(!['review','approved','error'].includes(card.status))return false;
 if(!card.raw_fields?.caliberCheck?.reason)return false;
 return !String(draft?.employeeId??'').trim();
}

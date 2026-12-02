// The save message for a Vehicle Log Book card. A card whose meters do not join a November neighbour saves with a
// warning (server/rules/vlb-meter-continuity.mjs, 2 Dec 2026, option B); the warning is shown with the save.
export function savedCardMessage(result={}){
 const warnings=Array.isArray(result?.data?.meterContinuityWarnings)?result.data.meterContinuityWarnings:[];
 const saved=`${result.book_no} saved successfully.`;
 return warnings.length?`${saved} ${warnings.map(warning=>warning.message).join(' ')}`:saved;
}

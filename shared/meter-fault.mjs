// Meter fault approval (owner, 1 Dec 2026, R2). When a vehicle's HMR, KMR or both are genuinely not working, one OTP
// from an eligible approver lets that card through the meter continuity check for the meter(s) it names, and only for
// them: every other check still applies. The approval is attached to the card by the server after the OTP is verified
// (server/rules/vlb-meter-fault.mjs); a value sent by the browser is never trusted.
export const FAULT_METERS=Object.freeze({Hmr:'HMR',Kmr:'KMR'});

// The meters ('Hmr', 'Kmr') whose continuity an approved fault waives on this saved card.
export function waivedMeters(data){
 const approval=data?.meterFaultApproval;
 if(!approval||!approval.id||!approval.verifiedAt||!Array.isArray(approval.meters))return new Set();
 return new Set(approval.meters.filter(meter=>Object.hasOwn(FAULT_METERS,meter)));
}

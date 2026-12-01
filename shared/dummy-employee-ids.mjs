// Shared dummy IDs, one per site, used on cards of temporary drivers and operators
// (owner, 15 November 2026). Many different people work under one of these IDs, in
// several shifts of one day, so no per-person check applies to them: no driver HMR
// limit across vehicles, no "same driver" duplicate card, no relief-operator refusal,
// and no OT / multiple-duty flags. Checks on the machine itself (asset HMR, KMR) stay.
export const DUMMY_EMPLOYEE_IDS=Object.freeze([
 {id:'CMLL18152',name:'DCH EAST',site:'DCH EAST OC'},
 {id:'CMLL12893',name:'DCH OB',site:'DCH WEST OC'},
 {id:'CMLL8856',name:'ABC',site:'JAYANT OC'},
 {id:'CMLL12238',name:'ABC',site:'SASTI OC'},
 {id:'CMLL17805',name:'ABC',site:'DHOPTALA OC'},
 {id:'CMLL15602',name:'TEASTING',site:'GAURI POUNI OC'},
 {id:'CMLL12227',name:'ABC',site:'MAJRI OC'},
]);

const DUMMY=new Set(DUMMY_EMPLOYEE_IDS.map(row=>row.id));

// The configured dummy ID ("CMLL8856") a written value names, or '' when it names none.
// An Employee ID (CMPL…) and its Caliber ID (CMLL…) share the number, so either spelling, with or without spaces or
// dashes ("CMLL 12238", "CMLL-12227"), names the dummy ID. Owner, 1 Dec 2026 (R4): a card may carry only the bare number
// ("8856"), and CMPL, CMLL and the bare number are one person everywhere else (shared/employee-identity.mjs, personKey),
// so the bare number of a dummy ID is the dummy ID too. Before this, "8856" was taken for one real person and the Trip
// Timing report joined different temporary drivers into one driver.
export function dummyEmployeeId(value){
 const match=String(value??'').toUpperCase().replace(/[\s/-]/g,'').match(/^(?:CMLL|CMPL)?(\d+)$/);
 return match&&DUMMY.has('CMLL'+match[1])?'CMLL'+match[1]:'';
}
export function isDummyEmployeeId(value){
 return Boolean(dummyEmployeeId(value));
}

// DCH OB is an MIS-only shared driver identity; it has no HR employee row. CMLL12893, CMPL12893 and the bare number.
export function isMisOnlyDriver(record={}){
 return [record.caliberId,record.employeeId,record.caliberCode].some(value=>dummyEmployeeId(value)==='CMLL12893');
}

// The card's main driver / operator is one of the dummy IDs.
export function cardHasDummyEmployee(data={}){
 return [data.caliberId,data.caliberCode,data.employeeCode].some(isDummyEmployeeId);
}

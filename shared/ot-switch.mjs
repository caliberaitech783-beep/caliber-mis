// OT is not calculated for now (owner, 2 Dec 2026: "FOR NOW WE NEED THE OT TO BE NOT CLCULATED ... PROCESS THE FINAL
// MUSTER AND SALARY WITHOUT OT"). While OT_PAID is false:
//   - the Final Attendance Roster gives every person 0 OT days (no extra shift of a trip card, no OT days entered by HR
//     for other staff) and its screen shows no OT;
//   - Salary Processing pays ex-gratia for public holidays worked only, also from a roster locked before this change;
//   - HR cannot enter OT days of other staff.
// Saved OT days entries are kept; set OT_PAID back to true to pay OT again from the next calculation.
// A live binding: setOtPaid is for the tests, which check the OT rules with OT on.
export let OT_PAID=false;
export const setOtPaid=on=>{OT_PAID=Boolean(on);};

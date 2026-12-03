// Owner, 3 Dec 2026 (HR Pulse): the payroll pages (Final Attendance Roster, Salary Processing…) are HR's menus now and must open "yahi"
// inside HR Pulse, "naya window pulse-ii me nahi jana chahiye". HR Pulse (hrpulse.cmll.in) shows the page in a frame
// named HR_PULSE_FRAME. Inside that frame Pulse-II shows only the page: no Pulse-II sidebar, no top bar, and the menu
// cannot move to another Pulse-II page. A frame's name stays through its own redirects (the Pulse sign-in), so the
// page stays bare after signing in. Caliber One's Pulse-II tab is another frame with another name and is unchanged.
export const HR_PULSE_FRAME='caliber-hr-pulse';
// The payroll pages HR Pulse › Payroll Management shows (caliber-hr src/PulseIIPayrollPages.tsx), and the Salary Tracker
// its pages link to.
export const HR_PULSE_PAGES=Object.freeze(['Payroll Dashboard','Final Attendance Roster','Salary Processing','Other Income & Deductions','Salary Tracker']);

export function inHrPulse(win=globalThis.window){
  try{return Boolean(win)&&win.name===HR_PULSE_FRAME&&win.self!==win.top;}catch{return false;}
}
export const hrPulsePage=name=>HR_PULSE_PAGES.includes(name);
// Inside HR Pulse only its own pages open; any other page keeps the one shown.
export const hrPulseAllows=(name,embedded)=>!embedded||hrPulsePage(name);

// A 12-hour Day / Night duty (any code but Shift A / B / C) whose hours fall on a Shift A / B / C duty of the same person
// and date is the same work written on two cards (owner, 2 Dec 2026, Majri OC CMLL1721: a water tanker entry of 12 hours
// beside his normal 8-hour duty showed PD+1, PN+3). The OT & Multiple Duties check holds such a day for review, the MIS-HR
// OT report and the Final Attendance Roster pay no OT for it, and the attendance register does not count it as a
// double-duty day. `sched` is the Shift Master [start, end] in ms (the duty lines of the attendance read; a Day / Night
// card at a site without Day / Night in the Shift Master takes the start and hours saved on it); without it, a 12-hour and
// an 8-hour duty of one date are taken as overlapping.
const EIGHT_HOUR=/^S[123]$/;
const code=duty=>String(duty?.shift??'').trim();
const overlaps=(a,b)=>{
 if(Array.isArray(a?.sched)&&Array.isArray(b?.sched)&&a.sched.every(Number.isFinite)&&b.sched.every(Number.isFinite))return a.sched[0]<b.sched[1]&&b.sched[0]<a.sched[1];
 return EIGHT_HOUR.test(code(a))!==EIGHT_HOUR.test(code(b));
};
// The duties of a day that are separate work: Shift A / B / C first, then a Day / Night duty only when it meets none of them.
export function separateDuties(duties){
 const kept=[];
 for(const d of [...(duties||[])].sort((a,b)=>Number(!EIGHT_HOUR.test(code(a)))-Number(!EIGHT_HOUR.test(code(b)))))
  if(!kept.some(k=>overlaps(k,d)))kept.push(d);
 return kept;
}

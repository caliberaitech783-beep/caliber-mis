// Which dates a report works its steps out for in the browser (owner, 6 Dec 2026: "do the same old way for loading chart
// also and all the connected report"): the reading of the dates is downloaded once when the report opens, and after that
// no press goes to the server, so every step opens at once.
//
// Dates longer than a month still ask the server for each step. That limit is the build's, not a ruling of the owner:
// 11 days of every site's trip cards are about 125 MB, a browser cannot read more than about 500 MB in one piece, and the
// server already keeps long readings for the step presses.
export const BROWSER_STEP_DAYS=31;
const DAY=86400000;
export const rangeDayCount=(from,to)=>Math.round((Date.parse(to)-Date.parse(from))/DAY)+1;
export function stepsInBrowser(from,to){
 const days=rangeDayCount(from,to);
 return Number.isFinite(days)&&days>=1&&days<=BROWSER_STEP_DAYS;
}

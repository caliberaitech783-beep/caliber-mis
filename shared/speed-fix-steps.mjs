// The steps of one Fix it request and how long each usually takes (owner, 12 Dec 2026: "how much time it will take
// to fix the bug should also be shown"). The minutes come from the runs so far: checks about 20 minutes, a release
// 36 to 53 minutes. Used by the server (Telegram messages) and the progress pop-up on the Speed report.
export const SPEED_FIX_STEPS=Object.freeze([
 {key:'waiting',name:'Waiting for Claude to start',minutes:10},
 {key:'working',name:'Claude is finding and writing the fix',minutes:20},
 {key:'checks',name:'Tests and speed gate',minutes:20},
 {key:'releasing',name:'Going live on Pulse-II',minutes:45},
]);
export const SPEED_FIX_FINAL=Object.freeze({live:'Resolved · live on Pulse-II','no-fix':'Not resolved · no safe fix found',failed:'Not resolved · could not be fixed',rejected:'Not resolved · rejected'});
// Older requests said "pr" for the step now called "checks".
export const stepKey=status=>status==='pr'?'checks':status;
export const isOpenFix=status=>SPEED_FIX_STEPS.some(s=>s.key===stepKey(status));

// Minutes still to go and the expected time it is resolved; null once the request has ended.
// ahead: requests waiting before this one (each takes the whole run, about 95 minutes).
export function fixEstimate(request,{now=Date.now(),ahead=0}={}){
 const index=SPEED_FIX_STEPS.findIndex(s=>s.key===stepKey(request?.status));
 if(index<0)return null;
 const total=SPEED_FIX_STEPS.reduce((sum,s)=>sum+s.minutes,0);
 const since=Date.parse(request.stageAt||request.claimedAt||request.requestedAt)||now;
 const spent=Math.max(0,(now-since)/60000);
 const left=Math.max(2,SPEED_FIX_STEPS[index].minutes-spent)+SPEED_FIX_STEPS.slice(index+1).reduce((sum,s)=>sum+s.minutes,0)+(index===0?ahead*total:0);
 const minutes=Math.round(left);
 return {minutes,readyAt:new Date(now+minutes*60000).toISOString()};
}
export const minutesText=minutes=>minutes>=60?`${Math.floor(minutes/60)} h ${String(minutes%60).padStart(2,'0')} min`:`${minutes} min`;
export const indiaClock=iso=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(iso));

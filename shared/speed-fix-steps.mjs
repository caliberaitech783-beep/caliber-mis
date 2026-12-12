// The steps of one Fix it request and how long each usually takes (owner, 12 Dec 2026: "how much time it will take
// to fix the bug should also be shown"). The minutes come from the runs so far: checks about 20 minutes, a release
// 36 to 53 minutes. Used by the server (Telegram messages) and the progress pop-up on the Speed report.
// A fix goes live as soon as every test and the speed gate pass, at any time of day (owner, 12 Dec 2026: "remove 2 am
// start and make it immediate"). Before that a fix ready in the day waited for the night window, 02:00 to 05:00.
export const SPEED_FIX_STEPS=Object.freeze([
 {key:'waiting',name:'Waiting for Claude to start',minutes:10},
 {key:'working',name:'Claude is finding and writing the fix',minutes:20},
 {key:'checks',name:'Tests and speed gate',minutes:20},
 {key:'releasing',name:'Going live on Pulse-II',minutes:45},
]);
export const SPEED_FIX_FINAL=Object.freeze({live:'Resolved · live on Pulse-II','no-fix':'Not resolved · no safe fix found',failed:'Not resolved · could not be fixed',rejected:'Not resolved · rejected'});
// Older requests said "pr" for the step now called "checks", and "ready" for a fix that passed and waited for the night
// window: it now goes live at the agent's next run.
export const stepKey=status=>status==='pr'?'checks':status==='ready'?'releasing':status;
export const isOpenFix=status=>SPEED_FIX_STEPS.some(s=>s.key===stepKey(status));

const DAY=86400000;

// Minutes still to go and the expected time it is resolved; null once the request has ended.
// ahead: requests waiting before this one (each takes Claude and the tests, about 50 minutes).
export function fixEstimate(request,{now=Date.now(),ahead=0}={}){
 const index=SPEED_FIX_STEPS.findIndex(s=>s.key===stepKey(request?.status));
 if(index<0)return null;
 const since=Date.parse(request.stageAt||request.claimedAt||request.requestedAt)||now;
 const spent=Math.max(0,(now-since)/60000);
 let at=now+(index===0?ahead*50*60000:0);
 SPEED_FIX_STEPS.forEach((step,i)=>{
  if(i<index)return;
  at+=(i===index?Math.max(2,step.minutes-spent):step.minutes)*60000;
 });
 const minutes=Math.round((at-now)/60000);
 return {minutes,readyAt:new Date(now+minutes*60000).toISOString()};
}
export const minutesText=minutes=>minutes>=60?`${Math.floor(minutes/60)} h ${String(minutes%60).padStart(2,'0')} min`:`${minutes} min`;
export const indiaClock=iso=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(iso));
// "14:05 IST" today, "02:45 IST tomorrow (13 Dec)" otherwise.
export function indiaWhen(iso,now=Date.now()){
 const day=ms=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date(ms));
 const at=Date.parse(iso),diff=Math.round((Date.parse(day(at))-Date.parse(day(now)))/DAY);
 const date=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'numeric',month:'short'}).format(new Date(at));
 return `${indiaClock(iso)} IST${diff===0?'':diff===1?` tomorrow (${date})`:` on ${date}`}`;
}

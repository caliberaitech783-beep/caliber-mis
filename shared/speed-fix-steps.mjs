// The steps of one Fix it request and how long each usually takes (owner, 12 Dec 2026: "how much time it will take
// to fix the bug should also be shown"). The minutes come from the runs so far: checks about 20 minutes, a release
// 36 to 53 minutes. Used by the server (Telegram messages) and the progress pop-up on the Speed report.
// A fix goes live only in the night window, 02:00 to 05:00 India time (owner, 12 Dec 2026), so no shift is slowed by
// the release: a fix ready during the day waits for it. The last release starts at 04:15, to be live by 05:00.
export const SPEED_FIX_STEPS=Object.freeze([
 {key:'waiting',name:'Waiting for Claude to start',minutes:10},
 {key:'working',name:'Claude is finding and writing the fix',minutes:20},
 {key:'checks',name:'Tests and speed gate',minutes:20},
 {key:'ready',name:'Waiting for the night release window (2–5 AM)',minutes:0},
 {key:'releasing',name:'Going live on Pulse-II',minutes:45},
]);
export const SPEED_FIX_FINAL=Object.freeze({live:'Resolved · live on Pulse-II','no-fix':'Not resolved · no safe fix found',failed:'Not resolved · could not be fixed',rejected:'Not resolved · rejected'});
export const RELEASE_WINDOW=Object.freeze({from:2*60,lastStart:4*60+15,to:5*60}); // minutes after midnight, India time
// Older requests said "pr" for the step now called "checks".
export const stepKey=status=>status==='pr'?'checks':status;
export const isOpenFix=status=>SPEED_FIX_STEPS.some(s=>s.key===stepKey(status));

const IST_MS=330*60000,DAY=86400000;
const istMinute=ms=>Math.floor(((ms+IST_MS)%DAY+DAY)%DAY/60000);
// May a release start now? 02:00 to 04:15 India time.
export const inReleaseWindow=ms=>{const m=istMinute(ms);return m>=RELEASE_WINDOW.from&&m<RELEASE_WINDOW.lastStart;};
// The moment a release may start: now when inside the window, else the next 02:00 India time.
export function nextReleaseStart(ms){
 if(inReleaseWindow(ms))return ms;
 const m=istMinute(ms),startOfDay=ms-m*60000-(ms%60000);
 return startOfDay+RELEASE_WINDOW.from*60000+(m>=RELEASE_WINDOW.from?DAY:0);
}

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
  if(step.key==='ready'){at=nextReleaseStart(at);return;}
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

// How far a fix has run (owner, 12 Dec 2026: "how much percentage it has run, tentatively how much time is left and
// how much percentage is left"). The work is Claude, the tests and the release (20 + 20 + 45 = 85 minutes); the wait for
// Claude to start and the wait for the night window are not work, so they move no percentage. A step counts by the time spent in it, at most 95% of the step until
// the next one starts, so the bar never says done before it is. The minutes left come from fixEstimate (night wait
// included). late: the step has run past twice its usual minutes (e.g. Claude has not started 20 minutes after Fix it).
const WAITS=new Set(['waiting','ready']);
const work=s=>WAITS.has(s.key)?0:s.minutes;
export const WORK_MINUTES=SPEED_FIX_STEPS.reduce((n,s)=>n+work(s),0);
export function fixProgress(request,{now=Date.now(),ahead=0}={}){
 const status=stepKey(request?.status);
 if(status==='live')return {percent:100,left:0,minutesLeft:0,late:null};
 const index=SPEED_FIX_STEPS.findIndex(s=>s.key===status);
 if(index<0)return null;
 const step=SPEED_FIX_STEPS[index];
 const since=Date.parse(request.stageAt||request.claimedAt||request.requestedAt)||now;
 const spent=Math.max(0,(now-since)/60000);
 const usual=step.minutes+(index===0?ahead*50:0);
 let done=SPEED_FIX_STEPS.slice(0,index).reduce((n,s)=>n+work(s),0);
 if(usual>0)done+=work(step)*Math.min(0.95,spent/usual);
 const percent=Math.max(0,Math.min(99,Math.floor(done*100/WORK_MINUTES)));
 const estimate=fixEstimate(request,{now,ahead});
 const late=usual>0&&spent>usual*2?{step:step.key,minutes:Math.round(spent),usual}:null;
 return {percent,left:100-percent,minutesLeft:estimate?.minutes??null,workMinutesLeft:Math.max(0,Math.round(WORK_MINUTES-done)),readyAt:estimate?.readyAt||null,late};
}

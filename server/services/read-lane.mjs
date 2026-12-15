// Read lane (owner, 12 Dec 2026: "4,000 calls every 2 hours" and "make sure existing work is not hurt").
//
// The batch screens ask for their page again every 10 to 15 s, whether anyone is working or not. On 12 Dec 2026,
// 14:00 to 16:00, those page reads took 6 to 33 s each and kept the 10 database connections full, so card auto-saves
// waited behind them (31 s on average, the worst cut off by the browser at 60 s).
//
// This lane lets at most `max` of those page reads run at once on this server. The others wait here, before they
// take any database connection, and run in arrival order as soon as one finishes. Saves, closes and every other
// action never enter the lane, so the connections the page reads cannot use stay free for them.
//
// What it does not change: what any page answers, which checks run, or what is saved. A page read that waits here
// is answered exactly as before, only later. A read whose browser gave up while it waited is dropped unread.
// Off switch: MIS_READ_LANE_MAX=off (or 0) and every page read runs at once, as before.
import {AsyncResource} from 'node:async_hooks';

const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
// The page reads the batch screens repeat by themselves: open scan batch, scan batch list, open VLB batch and the
// VLB batch list. A sub-page (report, fleet, card counts, approvals, preview) is not in the lane.
export const READ_LANE_ROUTES=Object.freeze([
 new RegExp(`^/api/scan-batches/${UUID}/?$`,'i'),
 /^\/api\/scan-batches\/?$/,
 new RegExp(`^/api/vlb-batches/${UUID}/?$`,'i'),
 /^\/api\/vlb-batches\/?$/,
]);
export const inReadLane=req=>req.method==='GET'&&READ_LANE_ROUTES.some(route=>route.test(req.path));

// How many page reads may run at once. Left unset: the pool less 4, at least 2. With the usual 10 connections that is
// 6 page reads, plus at most 2 side reads of one VLB page (server/services/vlb-page-steps.mjs): together they can never
// take the last 2 connections, which saves and the other screens share (a save needs one at a time). Chosen by test/busy-hour-load.test.mjs on 12 Dec 2026: with 16
// screens refreshing non-stop, 4 kept saves at 0.2 s but made the VLB page wait 1.0 s; 6 kept saves at 0.2 s with the
// VLB page at 0.76 s and the scan page faster than without the lane.
export function readLaneMax(env=process.env,poolMax=10){
 const raw=String(env.MIS_READ_LANE_MAX??'').trim().toLowerCase();
 if(['off','false','no','0'].includes(raw))return 0;
 const value=Number(raw);
 if(raw&&Number.isInteger(value)&&value>=1&&value<=50)return value;
 return Math.max(2,(Number(poolMax)||10)-4);
}

export function createReadLane({max=readLaneMax(),inLane=inReadLane}={}){
 let running=0,waitedMost=0,passed=0,waited=0;
 const queue=[];
 const admit=()=>{
  while(running<max&&queue.length){
   // Polls yield to an interactive open for up to two seconds. After that
   // serve the oldest waiter, so a busy site cannot starve another screen.
   const foreground=queue[0].background&&Date.now()-queue[0].since<2000
    ?queue.findIndex(w=>!w.background&&!w.gone):-1;
   const waiter=foreground>0?queue.splice(foreground,1)[0]:queue.shift();
   if(waiter.gone)continue;
   running++;waiter.start();
  }
 };
 const middleware=(req,res,next)=>{
  if(!max||!inLane(req))return next();
  let admitted=false,released=false;
  const waiter={background:req.headers?.['x-mis-background']==='1'||req.query?.progress==='1',gone:false,since:Date.now(),start:null};
  const release=()=>{
   if(released)return;released=true;
   if(admitted){running--;admit();}
   else waiter.gone=true; // the browser left while it waited: never read
  };
  res.once('finish',release);res.once('close',release);
  passed++;
  if(running<max&&!queue.length){running++;admitted=true;return next();}
  // Resumed later from another request's finish: keep this request's own context (its login and site scope).
  waiter.start=AsyncResource.bind(()=>{
   admitted=true;waited++;waitedMost=Math.max(waitedMost,Date.now()-waiter.since);
   if(released){running--;admit();return;} // closed in the same tick it was admitted
   next();
  });
  queue.push(waiter);
 };
 middleware.status=()=>({max,running,waiting:queue.filter(w=>!w.gone).length,passed,waited,waitedMostMs:waitedMost});
 return middleware;
}

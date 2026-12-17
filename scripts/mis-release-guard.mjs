import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
export const limits={list:2000,scan:3000,open:3000,save:3000,next:3000,report:5000,correction:3000,close:10000,lock:10000,reopen:3000};
export function evaluate(before,after){
 const failures=[],rows=[];
 for(const key of Object.keys(limits)){
  const samples=[before,after].map(result=>result?.times?.[key]);
  const required=['lock','close','correction','reopen'].includes(key)?3:90;
  if(samples.some(list=>!Array.isArray(list)||list.length<required||list.some(ms=>!Number.isFinite(ms)||ms<=0))||samples[0].length!==samples[1].length){
   failures.push(key+' missing or invalid measurements');continue;
  }
  const [baseline,candidate]=samples.map(list=>[...list].sort((a,b)=>a-b)[Math.ceil(list.length*.95)-1]);
  rows.push({key,count:samples[0].length,baseline,candidate,target:limits[key]});
  if(candidate>limits[key])failures.push(key+' missed target');
  // Account for scheduler jitter. Single batch operations have no reliable percentile.
  if(candidate>baseline+Math.max(50,baseline*.1))failures.push(key+' slower than baseline');
 }
 if([before,after].some(r=>r?.users!==10||r?.rounds!==9))failures.push('unexpected load');
 return {rows,failures};
}
export function ready(health,commit){
 const p=health?.performance?.databasePool;
 return /^[0-9a-f]{40}$/.test(commit)&&health?.commit===commit&&health.status==='ok'&&health.database==='connected'&&
  // Older releases combine scheduled priority work with pg's native queue. pg
  // dispatches waiting checkouts to idle connections, so >=2 idle connections
  // already proves physical headroom on those releases. New releases report
  // the native queue separately; a nonzero native queue always blocks.
  Number.isInteger(p?.waiting)&&p.waiting>=0&&
  (p.connectionWaiting===undefined||p.connectionWaiting===0)&&
  p.idle>=Math.min(2,p.total)&&Number.isInteger(p.idle)&&p.total>=p.idle&&Number.isInteger(p.total)&&p.total>=1;
}
// After the swap: a release needs a review only for what it made worse. A burst of server
// errors always does. A site action above its target does unless it was above its target
// before the release too (the last health read before the swap, the baseline) and is not
// more than SLOWER_BY slower now. With no baseline the target alone decides, as before.
export const SLOWER_BY={ms:500,share:.25};
export function afterReview(health,baseline){
 const perf=health?.performance||{};
 if(perf.rollbackReview===false)return {needed:false,reasons:[],known:[]};
 const actions=perf.rollbackActions,e=perf.rollbackErrors;
 if(!Array.isArray(actions)||!e||!Array.isArray(baseline?.actions)){
  const why=Array.isArray(perf.rollbackReasons)&&perf.rollbackReasons.length?perf.rollbackReasons:['reason not reported'];
  return {needed:true,reasons:why,known:[]};
 }
 const reasons=[],known=[];
 if(e.errors>=5&&e.errors/e.requests>=.01)reasons.push(e.errors+' of '+e.requests+' requests failed with a server error in the last 5 minutes');
 for(const s of actions){
  if(!(s.count>=20&&s.p95>s.target))continue;
  const was=baseline.actions.find(x=>x.name===s.name),line=s.name+': 95% within '+s.p95+' ms, target '+s.target+' ms';
  if(was&&was.count>=20&&was.p95>was.target&&s.p95<=was.p95+Math.max(SLOWER_BY.ms,was.p95*SLOWER_BY.share))
   known.push(line+', before the release '+was.p95+' ms');
  else reasons.push(line+(was&&was.count>=20?', before the release '+was.p95+' ms':', not slow before the release'));
 }
 return {needed:reasons.length>0,reasons,known};
}
// The site actions of a health read before the swap. The version of 16 Dec 2026 that gave
// only rollbackReasons is read from their fixed words (it names only the actions over target).
export function baselineActions(health){
 const perf=health?.performance||{};
 if(Array.isArray(perf.rollbackActions))return perf.rollbackActions;
 if(perf.rollbackReview===false)return [];
 if(!Array.isArray(perf.rollbackReasons))return null;
 const list=[];
 for(const line of perf.rollbackReasons){
  const m=String(line).match(/^(.+): 95% within (\d+) ms, target (\d+) ms \((\d+) in the last 30 minutes\)$/);
  if(m)list.push({name:m[1],count:Number(m[4]),p95:Number(m[2]),target:Number(m[3])});
 }
 return list;
}
// One line a health read, written to the release log, so a check that stops says why.
export function probeLine(health,commit,review){
 if(!health)return 'No health answer.';
 const p=health.performance?.databasePool,parts=[];
 parts.push('commit '+String(health.commit||'none').slice(0,8)+(health.commit===commit?'':' (expected '+String(commit).slice(0,8)+')'));
 parts.push('status '+health.status,'database '+health.database);
 parts.push(p?'pool '+p.total+' total, '+p.idle+' idle, '+p.waiting+' waiting'+(p.connectionWaiting===undefined?'':' ('+p.connectionWaiting+' for a connection)'):'pool not reported');
 if(review){
  parts.push(review.needed?'review needed: '+review.reasons.join('; '):'review not needed');
  if(review.known.length)parts.push('slow before the release too: '+review.known.join('; '));
 }
 return parts.join(' · ');
}
export async function guard(commit,probe,wait,attempts=12){
 let streak=0;
 for(let i=0;i<attempts;i++){
  let ok=false;
  try{ok=ready(await probe(),commit)}catch{}
  streak=ok?streak+1:0;
  if(streak>=3)return true;
  if(i+1<attempts)await wait();
 }
 return false;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [mode,a,b]=process.argv.slice(2);
 if(mode==='compare'){
  const result=evaluate(...await Promise.all([a,b].map(async path=>JSON.parse(await readFile(path,'utf8')))));
  console.table(result.rows);
  if(result.failures.length)throw Error(result.failures.join(', '));
 }else if(mode==='health'){
  // The baseline: written by the reads before the swap, read by the check after it.
  const baselineFile=process.env.RELEASE_BASELINE_FILE;
  let baseline=null;
  if(b==='after'&&baselineFile){
   try{
    baseline=JSON.parse(await readFile(baselineFile,'utf8'));
    console.log('Baseline before the release: '+(Array.isArray(baseline.actions)?baseline.actions.map(x=>x.name+' '+x.p95+' ms ('+x.count+')').join('; ')||'no site actions':'not reported by the earlier version'));
   }catch{console.log('No baseline from before the release: the targets alone decide.');}
  }
  const ok=await guard(a,async()=>{
   let health;
   try{
    const response=await fetch('https://pulse-ll.cmll.in/api/health',{signal:AbortSignal.timeout(6000),cache:'no-store'});
    if(!response.ok){console.log('Health answered '+response.status+'.');return;}
    health=await response.json();
   }catch(error){console.log('Health could not be read: '+error.message);return;}
   if(b!=='after'){
    console.log(probeLine(health,a));
    // A baseline that cannot be written never stops a release: the check after the swap then goes by the targets.
    if(baselineFile&&ready(health,a))await writeFile(baselineFile,JSON.stringify({commit:health.commit,actions:baselineActions(health)}))
     .catch(error=>console.log('The baseline could not be written: '+error.message));
    return health;
   }
   const review=afterReview(health,baseline);
   console.log(probeLine(health,a,review));
   return review.needed?null:health;
  },()=>new Promise(resolve=>setTimeout(resolve,5000)));
  if(!ok)throw Error('Production health, version or connection headroom could not be confirmed. '+(b==='after'?'Rollback review required.':'Release blocked.'));
 }else throw Error('Unknown guard mode');
}

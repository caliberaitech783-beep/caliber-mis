import {readFile} from 'node:fs/promises';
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
// One line a health read, written to the release log, so a check that stops says why.
export function probeLine(health,commit,after=false){
 if(!health)return 'No health answer.';
 const p=health.performance?.databasePool,parts=[];
 parts.push('commit '+String(health.commit||'none').slice(0,8)+(health.commit===commit?'':' (expected '+String(commit).slice(0,8)+')'));
 parts.push('status '+health.status,'database '+health.database);
 parts.push(p?'pool '+p.total+' total, '+p.idle+' idle, '+p.waiting+' waiting'+(p.connectionWaiting===undefined?'':' ('+p.connectionWaiting+' for a connection)'):'pool not reported');
 if(after){
  const review=health.performance?.rollbackReview,why=health.performance?.rollbackReasons;
  parts.push(review===false?'review not needed':'review needed: '+(Array.isArray(why)&&why.length?why.join('; '):'reason not reported'));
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
  const ok=await guard(a,async()=>{
   let health;
   try{
    const response=await fetch('https://pulse-ll.cmll.in/api/health',{signal:AbortSignal.timeout(6000),cache:'no-store'});
    if(!response.ok){console.log('Health answered '+response.status+'.');return;}
    health=await response.json();
   }catch(error){console.log('Health could not be read: '+error.message);return;}
   console.log(probeLine(health,a,b==='after'));
   if(b==='after'&&health.performance?.rollbackReview!==false)return null;
   return health;
  },()=>new Promise(resolve=>setTimeout(resolve,5000)));
  if(!ok)throw Error('Production health, version or connection headroom could not be confirmed. '+(b==='after'?'Rollback review required.':'Release blocked.'));
 }else throw Error('Unknown guard mode');
}

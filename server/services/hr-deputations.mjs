// Working at another site (HR Pulse, owner 8 Dec 2026; shared/hr-deputations.mjs): the entries in force, read from HR
// Pulse every minute and held for the card checks (employeeAtLocation) and the Final Attendance Roster. A read that fails
// keeps the list held before; until the first read the list is empty, so everything works as before.
import {setHrDeputations,hrDeputations} from '../../shared/hr-deputations.mjs';

export function createHrDeputationWatch({hr,now=()=>Date.now(),freshMs=60_000}={}){
 let readAt=-Infinity,reading=null,status={read:false,error:'',at:''};
 function refresh(){
  if(!hr?.configured?.())return Promise.resolve(hrDeputations());
  reading??=Promise.resolve().then(()=>hr.deputations()).then(body=>{
   if(!Array.isArray(body?.deputations))throw new Error('HR Pulse sent no list of entries.');
   setHrDeputations(body.deputations);readAt=now();status={read:true,error:'',at:new Date(now()).toISOString()};
  }).catch(error=>{status={...status,read:false,error:String(error?.message||error)};}).finally(()=>{reading=null;});
  return reading.then(()=>hrDeputations());
 }
 return {
  refresh,
  // The list, read again first when it is older than a minute (a failed read answers the list held before).
  current:()=>now()-readAt<freshMs?Promise.resolve(hrDeputations()):refresh(),
  status:()=>status,
  start(){void refresh();const timer=setInterval(()=>void refresh(),freshMs);timer.unref?.();return timer;},
 };
}

import {readSaveBreakdownRequests} from './log-book-save-deadline.mjs';
export function idleShiftHours(shiftHours,runningHours,breakdownHours){
 if(shiftHours==null||shiftHours===''||runningHours==null||runningHours==='')return null;
 const remaining=Number(shiftHours)-Number(runningHours)-Number(breakdownHours||0);
 return Number.isFinite(remaining)?Math.round(remaining*1000)/1000:null;
}

export function manualBreakdownHours(value,shiftHours){
 if(value===undefined||value===null||value==='')return null;
 if(!['number','string'].includes(typeof value)||typeof value==='string'&&!value.trim()||!Number.isFinite(Number(value))||Number(value)<0||Number(value)>Number(shiftHours))throw Object.assign(new Error('Manual BD hours must be between 0 and the selected shift hours.'),{status:400});
 return Math.round(Number(value)*1000)/1000;
}

export async function applyBreakdownHours(data,{readHours,actor='',now=()=>new Date().toISOString()}={}){
 const scheduled=data.scheduledHours==null?data.shiftHours:Math.round(data.scheduledHours*1000)/1000;
 const manual=manualBreakdownHours(data.manualBreakdownHours,scheduled);
 try{
  if(!readHours)throw Error('Pulse breakdown connection unavailable.');
  const hours=await readHours({...data,runningHours:data.totalWorkingHmr,actor});
  if(hours?.breakdownHours===null||hours?.breakdownHours===undefined||hours?.breakdownHours===''||!Number.isFinite(Number(hours.breakdownHours))||Number(hours.breakdownHours)<0||Number(hours.breakdownHours)>scheduled)throw Error('Pulse did not return valid BD hours for the selected shift.');
  Object.assign(data,{breakdownHours:Number(hours.breakdownHours),breakdownHoursSource:'pulse',manualBreakdownHours:null,hoursSource:hours});
  data.idleHours=idleShiftHours(scheduled,data.totalWorkingHmr,data.breakdownHours);
  delete data.hoursWarning;
 }catch(error){
  data.breakdownHours=manual;data.breakdownHoursSource=manual===null?null:'manual';data.hoursWarning=error.message||'Pulse breakdown hours unavailable.';
  data.idleHours=idleShiftHours(scheduled,data.totalWorkingHmr,manual);
  data.hoursSource=manual===null?null:{source:'manual',breakdownHours:manual,enteredBy:actor,enteredAt:now(),bookDate:data.bookDate,location:data.location,assetId:data.assetId,shiftId:data.shiftId,shiftHours:data.shiftHours,availabilityHours:data.availabilityHours,runningHours:data.totalWorkingHmr,idleHours:data.idleHours};
 }
 return data;
}

// The Pulse breakdown feed is fetched once, before any advisory lock is taken, so
// the remote call never runs while other users queue behind that lock. Inside the
// lock, readHours reuses the rows, or repeats the fetch failure, without a call.
export async function prefetchBreakdownRows(readBreakdownRows,actor){
 if(typeof readBreakdownRows!=='function')return null;
 try{return {rows:await readSaveBreakdownRequests(()=>readBreakdownRows(actor,{forSave:true}))}}catch(error){return {error}}
}
export function createBreakdownRowsPrefetchCache(readBreakdownRows,{ttlMs=300000,now=Date.now}={}){
 const cache=new Map();
 return async actor=>{
  const key=String(actor||''),current=cache.get(key),time=now();
  if(current&&current.expiresAt>time)return current.promise;
  const promise=prefetchBreakdownRows(readBreakdownRows,actor);
  cache.set(key,{expiresAt:time+ttlMs,promise});
  const result=await promise;
  if(result?.error&&cache.get(key)?.promise===promise)cache.delete(key);
  return result;
 };
}
export function lockedReadHours(readHours,prefetched){
 if(!prefetched||typeof readHours!=='function')return readHours;
 return async input=>{if(prefetched.error)throw prefetched.error;return readHours({...input,breakdownRows:prefetched.rows})};
}

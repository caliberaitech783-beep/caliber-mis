// Archiving follows a committed save. A slow storage provider must not delay
// the save acknowledgement; repeated requests share the same in-flight job.
export function createSaveArchive(archive,{timeoutMs=1000,pending={status:'pending'}}={}){
 const jobs=new Map();
 return async (batch,onComplete)=>{
  let job=jobs.get(batch.id);
  if(!job){
   job=Promise.resolve().then(()=>archive(batch)).then(result=>{onComplete?.(result);return result}).catch(()=>pending).finally(()=>jobs.delete(batch.id));
   jobs.set(batch.id,job);
  }
  let timer;
  try{return await Promise.race([job,new Promise(resolve=>{timer=setTimeout(()=>resolve(pending),timeoutMs)})]);}
  finally{clearTimeout(timer);}
 };
}

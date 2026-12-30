export async function fetchRegister(source,{headers,signal},read=fetch,delay=400){
 // Let quick edits of From and To settle before starting expensive reads.
 await new Promise((resolve,reject)=>{
  const cancel=()=>{clearTimeout(timer);reject(signal.reason);};
  const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve();},delay);
  if(signal.aborted)cancel();
  else signal.addEventListener('abort',cancel,{once:true});
 });
 for(let i=0;i<30;i++){
  signal.throwIfAborted();
  const response=await read(source,{signal,headers:{...headers,'X-Register-Wait':i?'continue':'start'}});
  if(response.status!==202)return response;
  if(!(await response.json()).pending)throw Error('Unable to check attendance. Press Refresh reports.');
 }
 throw Error('Attendance is still processing after five minutes. Press Refresh reports to check again.');
}

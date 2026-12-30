// Keep the build in the report lane when the browser's wait ends. The next
// request joins it or takes the lane's finished JSON (kept for 15 seconds).
export async function waitForRegister(job,ms=10_000){
 let timer;
 try{
  return await Promise.race([job,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),ms);})]);
 }finally{clearTimeout(timer);}
}

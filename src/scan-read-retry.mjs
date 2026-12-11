// Replay reads only. Saves, approvals and uploads keep their own revision and
// idempotency rules, and must never be replayed by this helper.
export const SCAN_READ_RETRY_DELAYS_MS=[1000,2000,3000,5000,8000,13000,13000,15000,15000];
const retryable=error=>error?.name!=='AbortError'&&error?.name!=='TimeoutError'&&(
  [502,503,504].includes(Number(error?.status))||
  error instanceof TypeError&&/fetch|network|load failed/i.test(error.message));

function wait(ms,signal){
  return new Promise((resolve,reject)=>{
    const abort=()=>{clearTimeout(timer);reject(signal.reason||new DOMException('Aborted','AbortError'));};
    const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted)abort();
  });
}

export async function scanReadWithRetry(send,{method='GET',signal,delays=SCAN_READ_RETRY_DELAYS_MS,sleep=wait,onRetry=()=>{}}={}){
  for(let attempt=0;;attempt++){
    signal?.throwIfAborted();
    try{return await send();}
    catch(error){
      if(signal?.aborted||method.toUpperCase()!=='GET'||attempt>=delays.length||!retryable(error))throw error;
      onRetry(error);
      await sleep(delays[attempt],signal);
    }
  }
}

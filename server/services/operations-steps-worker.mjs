// Worker thread of the step reading (operations-steps-engine.mjs): one engine, its readings kept between presses.
// The bytes of a reading made for a browser (download, 6 Dec 2026) are handed to the main thread, not copied.
import {parentPort} from 'node:worker_threads';
import {createStepsEngine} from './operations-steps-engine.mjs';

const engine=createStepsEngine();
// Readings older than three minutes are let go every minute, so an idle worker does not hold them.
setInterval(()=>engine.prune(),60000);
parentPort.on('message',({id,op,input})=>{
 try{
  const result=engine[op](input);
  parentPort.postMessage({id,result},result?.body instanceof Uint8Array?[result.body.buffer]:[]);
 }catch(error){parentPort.postMessage({id,error:error?.message||String(error),status:error?.status});}
});
